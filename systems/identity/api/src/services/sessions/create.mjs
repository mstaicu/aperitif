import { createHash, randomBytes } from "node:crypto";

/**
 * @param {{ pool: import("pg").Pool }} resources
 * @param {{ principalId: string }} args
 */
export async function createSession({ pool }, { principalId }) {
  const sessionToken = randomBytes(32).toString("base64url");
  const tokenHash = createHash("sha256").update(sessionToken).digest();

  const {
    rows: [session],
  } = await pool.query(
    `
      INSERT INTO sessions (principal_id, token_hash, created_at, expires_at)
      VALUES ($1, $2, now(), now() + INTERVAL '30 days')
      RETURNING EXTRACT(EPOCH FROM (expires_at - clock_timestamp()))::int AS expires_in
    `,
    [principalId, tokenHash],
  );

  return {
    expires_in: session.expires_in,
    session_token: sessionToken,
  };
}
