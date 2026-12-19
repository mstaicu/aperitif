import { Type } from "@fastify/type-provider-typebox";
import createError from "http-errors";
import { hash } from "node:crypto";

import { ErrorResponse } from "../../errors.mjs";

/**
 * @type {import("@fastify/type-provider-typebox").FastifyPluginAsyncTypebox<{
 *   pool: import("pg").Pool,
 * }>}
 */
export default async function sessionsRoutes(fastify, { pool }) {
  // Traefik calls the Service directly. Public routes only expose /identity.
  fastify.get(
    "/session/check",
    { schema: { hide: true } },
    async (request, reply) => {
      const token = request.headers.authorization?.match(
        /^Bearer +([\w-]{43})$/i,
      )?.[1];
      if (!token) throw new createError.Unauthorized();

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
        [hash("sha256", token, "buffer")],
      );
      if (!session) throw new createError.Unauthorized();

      return reply
        .header("Cache-Control", "no-store")
        .header("X-Principal-Id", session.principal_id)
        .code(204)
        .send();
    },
  );

  fastify.delete(
    "/identity/v1/session",
    {
      schema: {
        operationId: "deleteSession",
        response: {
          "5xx": ErrorResponse,
          204: Type.Null({ description: "Session ended." }),
          401: ErrorResponse,
        },
        security: [{ sessionTokenAuth: [] }],
        summary: "End the current session",
        tags: ["sessions"],
      },
    },
    async (request, reply) => {
      const token = request.headers.authorization?.match(
        /^Bearer +([\w-]{43})$/i,
      )?.[1];
      if (!token) throw new createError.Unauthorized();

      await pool.query("DELETE FROM sessions WHERE token_hash = $1", [
        hash("sha256", token, "buffer"),
      ]);

      return reply.header("Cache-Control", "no-store").code(204).send(null);
    },
  );
}
