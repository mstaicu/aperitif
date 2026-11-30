import credentialAddedSchema from "@mstaicu/identity-contracts-v2/schemas/identity.credential.added.v1.schema.json" with { type: "json" };
import principalRegisteredSchema from "@mstaicu/identity-contracts-v2/schemas/identity.principal.registered.v1.schema.json" with { type: "json" };
import { context, propagation } from "@opentelemetry/api";
import { verifyRegistrationResponse } from "@simplewebauthn/server";
import { decodeClientDataJSON } from "@simplewebauthn/server/helpers";
import { Ajv } from "ajv";
import formats from "ajv-formats";
import createError from "http-errors";
import { randomUUID } from "node:crypto";

import { createSession } from "../sessions/create.mjs";

const ajv = formats.default(new Ajv());
const validateCredentialAdded = ajv.compile(credentialAddedSchema);
const validatePrincipalRegistered = ajv.compile(principalRegisteredSchema);

/**
 * Creates a principal, its first passkey and a session atomically.
 * @param {{ pool: import("pg").Pool, origin: string }} resources
 * @param {{ registration: import("@simplewebauthn/server").RegistrationResponseJSON, name?: string }} args
 */
export async function completePasskeyRegistration(
  { origin, pool },
  { name = "Passkey", registration },
) {
  let challenge;

  try {
    ({ challenge } = decodeClientDataJSON(
      registration.response.clientDataJSON,
    ));
  } catch {
    throw new createError.BadRequest();
  }

  // Consume before the transaction so a failed registration cannot restore its proof.
  const {
    rows: [registrationChallenge],
  } = await pool.query(
    `
      DELETE FROM passkey_registration_challenges
      WHERE challenge = $1
        AND expires_at > NOW()
      RETURNING principal_id
    `,
    [challenge],
  );

  if (!registrationChallenge) {
    throw new createError.UnprocessableEntity();
  }

  const { hostname, origin: expectedOrigin } = new URL(origin);

  const verification = await verifyRegistrationResponse({
    expectedChallenge: challenge,
    expectedOrigin,
    expectedRPID: hostname,
    response: registration,
  }).catch(() => {
    throw new createError.UnprocessableEntity();
  });

  if (!verification.verified) {
    throw new createError.UnprocessableEntity();
  }

  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const {
      rows: [principal],
    } = await client.query(
      `
        INSERT INTO principals (id)
        VALUES ($1)
        RETURNING id, created_at
      `,
      [registrationChallenge.principal_id],
    );

    const verifiedCredential = verification.registrationInfo.credential;

    const {
      rows: [passkey],
    } = await client.query(
      `
        INSERT INTO passkey_credentials (principal_id, webauthn_credential_id, name, public_key, sign_count)
        VALUES ($1, $2, $3, $4, $5)
        ON CONFLICT (webauthn_credential_id) DO NOTHING
        RETURNING id, created_at
      `,
      [
        principal.id,
        verifiedCredential.id,
        name,
        verifiedCredential.publicKey,
        verifiedCredential.counter,
      ],
    );

    if (!passkey) {
      throw new createError.UnprocessableEntity();
    }

    const principalRegisteredEvent = {
      data: { principal_id: principal.id },
      id: randomUUID(),
      source: "/domains/identity",
      specversion: "1.0",
      time: principal.created_at.toISOString(),
      type: "identity.principal.registered.v1",
    };

    if (!validatePrincipalRegistered(principalRegisteredEvent)) {
      throw new Error("INVALID_PRINCIPAL_REGISTERED_EVENT");
    }

    const credentialAddedEvent = {
      data: { credential_id: passkey.id, principal_id: principal.id },
      id: randomUUID(),
      source: "/domains/identity",
      specversion: "1.0",
      time: passkey.created_at.toISOString(),
      type: "identity.credential.added.v1",
    };

    if (!validateCredentialAdded(credentialAddedEvent)) {
      throw new Error("INVALID_CREDENTIAL_ADDED_EVENT");
    }

    const headers = { "Content-Type": "application/cloudevents+json" };
    propagation.inject(context.active(), headers);

    await client.query(
      `
        INSERT INTO outbox_messages (id, subject, payload, headers)
        VALUES
          ($1, $2, $3::jsonb, $4::jsonb),
          ($5, $6, $7::jsonb, $4::jsonb)
      `,
      [
        principalRegisteredEvent.id,
        "identity.event.principal.registered.v1",
        principalRegisteredEvent,
        headers,
        credentialAddedEvent.id,
        "identity.event.credential.added.v1",
        credentialAddedEvent,
      ],
    );

    const session = await createSession(
      { client },
      { principalId: principal.id },
    );

    await client.query("COMMIT");

    return session;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}
