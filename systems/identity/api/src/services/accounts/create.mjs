import accountCreatedSchema from "@mstaicu/identity-contracts/schemas/identity.account.created.v1.schema.json" with { type: "json" };
import membershipSnapshotSchema from "@mstaicu/identity-contracts/schemas/identity.membership.snapshot.v1.schema.json" with { type: "json" };
import { context, propagation } from "@opentelemetry/api";
import { Ajv } from "ajv";
import formats from "ajv-formats";
import createError from "http-errors";
import { randomUUID } from "node:crypto";

const ajv = formats.default(new Ajv());
const validateAccountCreated = ajv.compile(accountCreatedSchema);
const validateMembershipSnapshot = ajv.compile(membershipSnapshotSchema);

/**
 * @param {import("pg").Pool} pool
 * @param {{ name: string, tokenHash: Buffer }} args
 */
export async function createAccount(pool, { name, tokenHash }) {
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    // Logout must wait for this transaction to finish.
    const {
      rows: [session],
    } = await client.query(
      `
        SELECT credential.principal_id
        FROM sessions
        JOIN passkey_credentials AS credential ON credential.id = sessions.credential_id
        WHERE sessions.token_hash = $1
          AND sessions.expires_at > clock_timestamp()
        FOR KEY SHARE OF sessions
      `,
      [tokenHash],
    );
    if (!session) throw new createError.Unauthorized();

    const {
      rows: [account],
    } = await client.query(
      `
        INSERT INTO accounts (name)
        VALUES ($1)
        RETURNING id, name, created_at
      `,
      [name],
    );

    const {
      rows: [membership],
    } = await client.query(
      `
        INSERT INTO account_memberships (account_id, principal_id)
        VALUES ($1, $2)
        RETURNING id, created_at, version
      `,
      [account.id, session.principal_id],
    );

    const ownerRole = "account.owner";
    await client.query(
      `
        INSERT INTO account_membership_roles (membership_id, role_id)
        VALUES ($1, $2)
      `,
      [membership.id, ownerRole],
    );

    const accountCreated = {
      data: { account_id: account.id, principal_id: session.principal_id },
      id: randomUUID(),
      source: "/domains/identity",
      specversion: "1.0",
      time: account.created_at.toISOString(),
      type: "identity.account.created.v1",
    };
    if (!validateAccountCreated(accountCreated)) {
      throw new Error("INVALID_ACCOUNT_CREATED_EVENT");
    }

    const roles = [ownerRole];
    const membershipSnapshot = {
      data: {
        account_id: account.id,
        created_at: membership.created_at.toISOString(),
        id: membership.id,
        principal_id: session.principal_id,
        roles,
        version: Number(membership.version),
      },
      id: randomUUID(),
      source: "/domains/identity",
      specversion: "1.0",
      type: "identity.membership.snapshot.v1",
    };
    if (!validateMembershipSnapshot(membershipSnapshot)) {
      throw new Error("INVALID_MEMBERSHIP_SNAPSHOT_EVENT");
    }

    const headers = { "Content-Type": "application/cloudevents+json" };
    propagation.inject(context.active(), headers);

    await client.query(
      `
        INSERT INTO outbox_messages (id, subject, payload, headers)
        VALUES
          ($1, $2, $3, $4),
          ($5, $6, $7, $4)
      `,
      [
        accountCreated.id,
        "identity.event.account.created.v1",
        accountCreated,
        headers,

        membershipSnapshot.id,
        "identity.snapshot.membership.v1",
        membershipSnapshot,
      ],
    );

    await client.query("COMMIT");

    return { ...account, roles };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release(client.getTransactionStatus() !== "I");
  }
}
