import sessionRevokedSchema from "@mstaicu/identity-contracts-v2/schemas/identity.session.revoked.v1.schema.json" with { type: "json" };
import { context, propagation } from "@opentelemetry/api";
import { Ajv } from "ajv";
import formats from "ajv-formats";
import createError from "http-errors";
import { createHash, randomUUID } from "node:crypto";

const ajv = formats.default(new Ajv());
const validateSessionRevoked = ajv.compile(sessionRevokedSchema);

/**
 * @param {{ pool: import("pg").Pool }} resources
 * @param {{ session_token: string }} args
 */
export const revokeSession = async ({ pool }, { session_token }) => {
  if (!session_token || typeof session_token !== "string")
    throw new createError.Unauthorized();

  const tokenHash = createHash("sha256").update(session_token).digest();
  const client = await pool.connect();

  try {
    await client.query("BEGIN");
    const {
      rows: [session],
    } = await client.query(
      `
        DELETE FROM sessions
        WHERE token_hash = $1
          AND expires_at > clock_timestamp()
        RETURNING id, principal_id, clock_timestamp() AS occurred_at
      `,
      [tokenHash],
    );

    if (!session) throw new createError.Unauthorized();

    const event = {
      data: {
        principal_id: session.principal_id,
        session_id: session.id,
      },
      id: randomUUID(),
      source: "/domains/identity",
      specversion: "1.0",
      time: session.occurred_at.toISOString(),
      type: "identity.session.revoked.v1",
    };

    if (!validateSessionRevoked(event)) {
      throw new Error("INVALID_SESSION_REVOKED_EVENT");
    }

    const headers = { "Content-Type": "application/cloudevents+json" };
    propagation.inject(context.active(), headers);

    await client.query(
      `
        INSERT INTO outbox_messages (id, subject, payload, headers)
        VALUES ($1, $2, $3::jsonb, $4::jsonb)
      `,
      [event.id, "identity.event.session.revoked.v1", event, headers],
    );

    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
};
