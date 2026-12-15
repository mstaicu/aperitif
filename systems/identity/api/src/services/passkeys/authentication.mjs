import { verifyAuthenticationResponse } from "@simplewebauthn/server";
import { decodeClientDataJSON } from "@simplewebauthn/server/helpers";
import createError from "http-errors";

/**
 * Verifies the passkey and updates its signature counter.
 * @param {{ origin: string, pool: import("pg").Pool }} resources
 * @param {import("@simplewebauthn/server").AuthenticationResponseJSON} authentication
 */
export async function completePasskeyAuthentication(
  { origin, pool },
  authentication,
) {
  let challenge;

  try {
    ({ challenge } = decodeClientDataJSON(
      authentication.response.clientDataJSON,
    ));
  } catch {
    throw new createError.BadRequest();
  }

  // Consume before the transaction so a failed authentication cannot restore its proof.
  const { rowCount } = await pool.query(
    `
      DELETE FROM passkey_authentication_challenges
      WHERE challenge = $1
        AND expires_at > NOW()
    `,
    [challenge],
  );

  if (!rowCount) {
    throw new createError.UnprocessableEntity();
  }

  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const {
      rows: [storedCredential],
    } = await client.query(
      `
        SELECT principal_id, public_key, sign_count
        FROM passkey_credentials
        WHERE webauthn_credential_id = $1
        FOR NO KEY UPDATE
      `,
      [authentication.id],
    );

    if (
      !storedCredential ||
      authentication.response.userHandle !==
        Buffer.from(storedCredential.principal_id).toString("base64url")
    ) {
      throw new createError.UnprocessableEntity();
    }

    const { hostname, origin: expectedOrigin } = new URL(origin);

    const authenticationVerification = await verifyAuthenticationResponse({
      credential: {
        counter: Number(storedCredential.sign_count),
        id: authentication.id,
        publicKey: storedCredential.public_key,
      },
      expectedChallenge: challenge,
      expectedOrigin,
      expectedRPID: hostname,
      response: authentication,
    }).catch(() => {
      throw new createError.UnprocessableEntity();
    });

    if (!authenticationVerification.verified) {
      throw new createError.UnprocessableEntity();
    }

    await client.query(
      `
        UPDATE passkey_credentials
        SET sign_count = $2
        WHERE webauthn_credential_id = $1
      `,
      [
        authentication.id,
        authenticationVerification.authenticationInfo.newCounter,
      ],
    );

    await client.query("COMMIT");

    return { principalId: storedCredential.principal_id };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}
