import {
  generateRegistrationOptions,
  verifyRegistrationResponse,
} from "@simplewebauthn/server";
import { decodeClientDataJSON } from "@simplewebauthn/server/helpers";
import createError from "http-errors";
import { hash, randomBytes, randomUUID } from "node:crypto";

/**
 * @param {{ pool: import("pg").Pool, webUrl: URL }} resources
 */
export async function beginPasskeyRegistration({ pool, webUrl }) {
  const principalId = randomUUID();

  const options = await generateRegistrationOptions({
    authenticatorSelection: {
      residentKey: "required",
      userVerification: "required",
    },
    rpID: webUrl.hostname,
    rpName: webUrl.hostname,
    userID: Buffer.from(principalId),
    userName: `Passkey ${principalId.slice(0, 8)}`,
  });

  await pool.query(
    `
      INSERT INTO passkey_challenges (challenge, principal_id)
      VALUES ($1, $2)
    `,
    [options.challenge, principalId],
  );

  return options;
}

/**
 * @param {{ pool: import("pg").Pool, webUrl: URL }} resources
 * @param {{ challenge: string, credential: import("@simplewebauthn/server").RegistrationResponseJSON }} body
 */
export async function completePasskeyRegistration(
  { pool, webUrl },
  { challenge, credential: registration },
) {
  let clientData;
  try {
    clientData = decodeClientDataJSON(registration.response.clientDataJSON);
  } catch {
    throw new createError.UnprocessableEntity();
  }

  if (clientData?.challenge !== challenge) {
    throw new createError.UnprocessableEntity();
  }

  // Consume once, even if verification fails or the session rolls back.
  const {
    rows: [pendingChallenge],
  } = await pool.query(
    `
      DELETE FROM passkey_challenges
      WHERE challenge = $1
        AND principal_id IS NOT NULL
        AND expires_at > clock_timestamp()
      RETURNING principal_id
    `,
    [challenge],
  );

  if (!pendingChallenge) throw new createError.UnprocessableEntity();

  // Only same-origin ceremonies are supported.
  const { crossOrigin = false, topOrigin } = clientData;
  if (crossOrigin !== false || topOrigin !== undefined) {
    throw new createError.UnprocessableEntity();
  }

  const verification = await verifyRegistrationResponse({
    expectedChallenge: challenge,
    expectedOrigin: webUrl.origin,
    expectedRPID: webUrl.hostname,
    response: registration,
  }).catch(() => null);

  if (!verification?.verified) throw new createError.UnprocessableEntity();

  const { credential } = verification.registrationInfo;
  if (
    credential.id !== registration.id ||
    Buffer.byteLength(credential.id, "base64url") > 1023
  ) {
    throw new createError.UnprocessableEntity();
  }

  const sessionToken = randomBytes(32).toString("base64url");
  const tokenHash = hash("sha256", sessionToken, "buffer");
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    await client.query("INSERT INTO principals (id) VALUES ($1)", [
      pendingChallenge.principal_id,
    ]);

    const {
      rows: [passkey],
    } = await client.query(
      `
        INSERT INTO passkey_credentials (
          principal_id,
          webauthn_credential_id,
          public_key,
          sign_count
        )
        VALUES ($1, $2, $3, $4)
        ON CONFLICT (webauthn_credential_id) DO NOTHING
        RETURNING id
      `,
      [
        pendingChallenge.principal_id,
        credential.id,
        credential.publicKey,
        credential.counter,
      ],
    );

    if (!passkey) throw new createError.UnprocessableEntity();

    const {
      rows: [session],
    } = await client.query(
      `
        INSERT INTO sessions (token_hash, credential_id)
        VALUES ($1, $2)
        RETURNING EXTRACT(EPOCH FROM expires_at - statement_timestamp())::int AS expires_in
      `,
      [tokenHash, passkey.id],
    );

    await client.query("COMMIT");

    return { expires_in: session.expires_in, session_token: sessionToken };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release(client.getTransactionStatus() !== "I");
  }
}
