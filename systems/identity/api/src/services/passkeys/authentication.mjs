import {
  generateAuthenticationOptions,
  verifyAuthenticationResponse,
} from "@simplewebauthn/server";
import { decodeClientDataJSON } from "@simplewebauthn/server/helpers";
import createError from "http-errors";
import { hash, randomBytes } from "node:crypto";

/**
 * @param {{ pool: import("pg").Pool, webUrl: URL }} resources
 */
export async function beginPasskeyAuthentication({ pool, webUrl }) {
  const options = await generateAuthenticationOptions({
    rpID: webUrl.hostname,
    userVerification: "required",
  });

  await pool.query("INSERT INTO passkey_challenges (challenge) VALUES ($1)", [
    options.challenge,
  ]);

  return options;
}

/**
 * @param {{ pool: import("pg").Pool, webUrl: URL }} resources
 * @param {{ challenge: string, credential: import("@simplewebauthn/server").AuthenticationResponseJSON }} body
 */
export async function completePasskeyAuthentication(
  { pool, webUrl },
  { challenge, credential: authentication },
) {
  let clientData;
  try {
    clientData = decodeClientDataJSON(authentication.response.clientDataJSON);
  } catch {
    throw new createError.UnprocessableEntity();
  }

  if (clientData?.challenge !== challenge) {
    throw new createError.UnprocessableEntity();
  }

  // Consume once, even if verification fails or the session rolls back.
  const consumed = await pool.query(
    `
      DELETE FROM passkey_challenges
      WHERE challenge = $1
        AND principal_id IS NULL
        AND expires_at > clock_timestamp()
    `,
    [challenge],
  );

  if (!consumed.rowCount) throw new createError.UnprocessableEntity();

  // Only same-origin ceremonies are supported.
  const { crossOrigin = false, topOrigin } = clientData;
  if (crossOrigin !== false || topOrigin !== undefined) {
    throw new createError.UnprocessableEntity();
  }

  const {
    rows: [passkey],
  } = await pool.query(
    `
      SELECT id, principal_id, public_key, sign_count
      FROM passkey_credentials
      WHERE webauthn_credential_id = $1
    `,
    [authentication.id],
  );

  if (!passkey) throw new createError.UnprocessableEntity();

  if (
    authentication.response.userHandle !==
    Buffer.from(passkey.principal_id).toString("base64url")
  ) {
    throw new createError.UnprocessableEntity();
  }

  const verification = await verifyAuthenticationResponse({
    credential: {
      counter: Number(passkey.sign_count),
      id: authentication.id,
      publicKey: passkey.public_key,
    },
    expectedChallenge: challenge,
    expectedOrigin: webUrl.origin,
    expectedRPID: webUrl.hostname,
    response: authentication,
  }).catch(() => null);

  if (!verification?.verified) throw new createError.UnprocessableEntity();

  const { newCounter } = verification.authenticationInfo;
  const sessionToken = randomBytes(32).toString("base64url");
  const tokenHash = hash("sha256", sessionToken, "buffer");
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    // Another login may have advanced the counter. Some keys always report 0.
    const { rowCount } = await client.query(
      `
        UPDATE passkey_credentials
        SET sign_count = $2
        WHERE id = $1
          AND (sign_count = 0 OR sign_count < $2)
      `,
      [passkey.id, newCounter],
    );

    if (!rowCount) throw new createError.UnprocessableEntity();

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
