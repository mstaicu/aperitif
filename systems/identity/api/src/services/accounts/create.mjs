import accountCreatedSchema from "@mstaicu/identity-contracts/schemas/identity.account.created.v1.schema.json" with { type: "json" };
import membershipSnapshotSchema from "@mstaicu/identity-contracts/schemas/identity.membership.snapshot.v1.schema.json" with { type: "json" };
import { context, propagation } from "@opentelemetry/api";
import { Ajv } from "ajv";
import formats from "ajv-formats";
import { randomUUID } from "node:crypto";

const ajv = formats.default(new Ajv());
const validateAccountCreated = ajv.compile(accountCreatedSchema);
const validateMembershipSnapshot = ajv.compile(membershipSnapshotSchema);

/**
 * @param {{ pool: import("pg").Pool }} resources
 * @param {{ principalId: string, name: string }} args
 */
export const createAccount = async ({ pool }, { name, principalId }) => {
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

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
        INSERT INTO account_memberships (
          account_id,
          principal_id
        )
        VALUES ($1, $2)
        RETURNING id, created_at, version
      `,
      [account.id, principalId],
    );

    const defaultAccountRole = "account.owner";

    const {
      rows: [ownerRole],
    } = await client.query(
      `
        INSERT INTO account_membership_roles (
          membership_id,
          role_id
        )
        VALUES ($1, $2)
        RETURNING role_id
      `,
      [membership.id, defaultAccountRole],
    );

    const roles = [ownerRole.role_id];

    const accountCreated = {
      data: { account_id: account.id, principal_id: principalId },
      id: randomUUID(),
      source: "/domains/identity",
      specversion: "1.0",
      time: account.created_at.toISOString(),
      type: "identity.account.created.v1",
    };

    if (!validateAccountCreated(accountCreated)) {
      throw new Error("INVALID_ACCOUNT_CREATED_EVENT");
    }

    const membershipSnapshot = {
      data: {
        account_id: account.id,
        created_at: membership.created_at.toISOString(),
        id: membership.id,
        principal_id: principalId,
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
          ($1, $2, $3::jsonb, $4::jsonb),
          ($5, $6, $7::jsonb, $4::jsonb)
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

    return {
      created_at: account.created_at.toISOString(),
      id: account.id,
      name: account.name,
      roles,
    };
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
};
