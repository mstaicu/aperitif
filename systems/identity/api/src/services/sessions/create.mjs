import sessionEstablishedSchema from "@mstaicu/identity-contracts-v2/schemas/identity.session.established.v1.schema.json" with { type: "json" };
import { context, propagation } from "@opentelemetry/api";
import { Ajv } from "ajv";
import formats from "ajv-formats";
import { createHash, randomBytes, randomUUID } from "node:crypto";

const ajv = formats.default(new Ajv());
const validateSessionEstablished = ajv.compile(sessionEstablishedSchema);

/**
 * Uses the caller's active transaction. The principal must be newly inserted
 * or locked by the caller until commit.
 * @param {{ client: import("pg").PoolClient }} resources
 * @param {{ principalId: string }} args
 */
export async function createSession({ client }, { principalId }) {
  const sessionToken = randomBytes(32).toString("base64url");
  const tokenHash = createHash("sha256").update(sessionToken).digest();

  const {
    rows: [session],
  } = await client.query(
    `
      WITH mutation AS MATERIALIZED (
        SELECT clock_timestamp() AS occurred_at
      )
      INSERT INTO sessions (principal_id, token_hash, created_at, expires_at)
      SELECT $1, $2, occurred_at, occurred_at + INTERVAL '30 days'
      FROM mutation
      RETURNING id, created_at,
        EXTRACT(EPOCH FROM (expires_at - clock_timestamp()))::int AS expires_in
    `,
    [principalId, tokenHash],
  );

  const event = {
    data: {
      principal_id: principalId,
      session_id: session.id,
    },
    id: randomUUID(),
    source: "/domains/identity",
    specversion: "1.0",
    time: session.created_at.toISOString(),
    type: "identity.session.established.v1",
  };

  if (!validateSessionEstablished(event)) {
    throw new Error("INVALID_SESSION_ESTABLISHED_EVENT");
  }

  const headers = { "Content-Type": "application/cloudevents+json" };
  propagation.inject(context.active(), headers);

  await client.query(
    `
      INSERT INTO outbox_messages (id, subject, payload, headers)
      VALUES ($1, $2, $3::jsonb, $4::jsonb)
    `,
    [event.id, "identity.event.session.established.v1", event, headers],
  );

  return {
    expires_in: session.expires_in,
    session_token: sessionToken,
  };
}
