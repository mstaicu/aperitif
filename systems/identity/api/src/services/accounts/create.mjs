import accountCreatedSchema from "@mstaicu/identity-contracts-v2/schemas/identity.account.created.v1.schema.json" with { type: "json" };
import accountSnapshotSchema from "@mstaicu/identity-contracts-v2/schemas/identity.account.snapshot.v1.schema.json" with { type: "json" };
import membershipCreatedSchema from "@mstaicu/identity-contracts-v2/schemas/identity.membership.created.v1.schema.json" with { type: "json" };
import membershipSnapshotSchema from "@mstaicu/identity-contracts-v2/schemas/identity.membership.snapshot.v1.schema.json" with { type: "json" };
import { context, propagation } from "@opentelemetry/api";
import { Ajv } from "ajv";
import formats from "ajv-formats";
import { randomUUID } from "node:crypto";

const ajv = formats.default(new Ajv());
const validateAccountCreated = ajv.compile(accountCreatedSchema);
const validateAccountSnapshot = ajv.compile(accountSnapshotSchema);
const validateMembershipCreated = ajv.compile(membershipCreatedSchema);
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
        RETURNING id, name, created_at, version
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

    const {
      rows: [ownerRole],
    } = await client.query(
      `
        INSERT INTO account_membership_roles (
          membership_id,
          role_id
        )
        VALUES ($1, 'account.owner')
        RETURNING role_id
      `,
      [membership.id],
    );
    const roles = [ownerRole.role_id];

    const accountSnapshotEvent = {
      data: {
        created_at: account.created_at.toISOString(),
        id: account.id,
        name: account.name,
        version: Number(account.version),
      },
      id: randomUUID(),
      source: "/domains/identity",
      specversion: "1.0",
      type: "identity.account.snapshot.v1",
    };

    if (!validateAccountSnapshot(accountSnapshotEvent)) {
      throw new Error("INVALID_ACCOUNT_SNAPSHOT_EVENT");
    }

    const membershipSnapshotEvent = {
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

    if (!validateMembershipSnapshot(membershipSnapshotEvent)) {
      throw new Error("INVALID_MEMBERSHIP_SNAPSHOT_EVENT");
    }

    const accountCreatedEvent = {
      data: {
        account_id: account.id,
        principal_id: principalId,
      },
      id: randomUUID(),
      source: "/domains/identity",
      specversion: "1.0",
      time: account.created_at.toISOString(),
      type: "identity.account.created.v1",
    };

    if (!validateAccountCreated(accountCreatedEvent)) {
      throw new Error("INVALID_ACCOUNT_CREATED_EVENT");
    }

    const membershipCreatedEvent = {
      data: {
        account_id: account.id,
        membership_id: membership.id,
        principal_id: principalId,
        roles,
      },
      id: randomUUID(),
      source: "/domains/identity",
      specversion: "1.0",
      time: membership.created_at.toISOString(),
      type: "identity.membership.created.v1",
    };

    if (!validateMembershipCreated(membershipCreatedEvent)) {
      throw new Error("INVALID_MEMBERSHIP_CREATED_EVENT");
    }

    const headers = {
      "Content-Type": "application/cloudevents+json",
    };

    propagation.inject(context.active(), headers);

    await client.query(
      `
        INSERT INTO outbox_messages (id, subject, payload, headers)
        VALUES
          ($1, $2, $3::jsonb, $4::jsonb),
          ($5, $6, $7::jsonb, $4::jsonb),
          ($8, $9, $10::jsonb, $4::jsonb),
          ($11, $12, $13::jsonb, $4::jsonb)
      `,
      [
        accountSnapshotEvent.id,
        "identity.snapshot.account.v1",
        accountSnapshotEvent,
        headers,
        membershipSnapshotEvent.id,
        "identity.snapshot.membership.v1",
        membershipSnapshotEvent,
        accountCreatedEvent.id,
        "identity.event.account.created.v1",
        accountCreatedEvent,
        membershipCreatedEvent.id,
        "identity.event.membership.created.v1",
        membershipCreatedEvent,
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
