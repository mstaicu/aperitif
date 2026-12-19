import createError from "http-errors";

/**
 * @param {import("pg").Pool} pool
 * @param {Buffer} tokenHash
 */
export async function listAccounts(pool, tokenHash) {
  const {
    rows: [session],
  } = await pool.query(
    `
      SELECT credential.principal_id
      FROM sessions
      JOIN passkey_credentials AS credential ON credential.id = sessions.credential_id
      WHERE sessions.token_hash = $1
        AND sessions.expires_at > clock_timestamp()
    `,
    [tokenHash],
  );
  if (!session) throw new createError.Unauthorized();

  const { rows } = await pool.query(
    `
      SELECT
        account.id,
        account.name,
        account.created_at,
        ARRAY(
          SELECT role_id
          FROM account_membership_roles
          WHERE membership_id = membership.id
          ORDER BY role_id
        ) AS roles
      FROM account_memberships AS membership
      JOIN accounts AS account ON account.id = membership.account_id
      WHERE membership.principal_id = $1
      ORDER BY account.name, account.id
    `,
    [session.principal_id],
  );

  return rows;
}
