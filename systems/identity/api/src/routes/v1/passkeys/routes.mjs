import {
  beginPasskeyAuthentication,
  completePasskeyAuthentication,
} from "../../../services/passkeys/authentication.mjs";
import {
  beginPasskeyRegistration,
  completePasskeyRegistration,
} from "../../../services/passkeys/registration.mjs";
import { ErrorResponse } from "../../errors.mjs";
import {
  AuthenticationBody,
  AuthenticationOptions,
  RegistrationBody,
  RegistrationOptions,
  SessionResponse,
} from "./schemas.mjs";

/**
 * @type {import("@fastify/type-provider-typebox").FastifyPluginAsyncTypebox<{
 *   pool: import("pg").Pool,
 *   webUrl: URL,
 * }>}
 */
export default async function passkeyRoutes(fastify, { pool, webUrl }) {
  fastify.post(
    "/passkeys/registration/options",
    {
      schema: {
        operationId: "beginPasskeyRegistration",
        response: {
          "4xx": ErrorResponse,
          "5xx": ErrorResponse,
          200: RegistrationOptions,
        },
        summary: "Request options for a new discoverable passkey",
        tags: ["passkeys"],
      },
    },
    async (_, reply) => {
      reply.header("Cache-Control", "no-store");
      return beginPasskeyRegistration({ pool, webUrl });
    },
  );

  fastify.post(
    "/passkeys/registration",
    {
      schema: {
        body: RegistrationBody,
        operationId: "completePasskeyRegistration",
        response: {
          "4xx": ErrorResponse,
          "5xx": ErrorResponse,
          201: SessionResponse,
        },
        summary: "Register a principal and start a session",
        tags: ["passkeys"],
      },
    },
    async (request, reply) => {
      reply.header("Cache-Control", "no-store").code(201);
      return completePasskeyRegistration({ pool, webUrl }, request.body);
    },
  );

  fastify.post(
    "/passkeys/authentication/options",
    {
      schema: {
        operationId: "beginPasskeyAuthentication",
        response: {
          "4xx": ErrorResponse,
          "5xx": ErrorResponse,
          200: AuthenticationOptions,
        },
        summary: "Request options for passkey sign-in",
        tags: ["passkeys"],
      },
    },
    async (_, reply) => {
      reply.header("Cache-Control", "no-store");
      return beginPasskeyAuthentication({ pool, webUrl });
    },
  );

  fastify.post(
    "/passkeys/authentication",
    {
      schema: {
        body: AuthenticationBody,
        operationId: "completePasskeyAuthentication",
        response: {
          "4xx": ErrorResponse,
          "5xx": ErrorResponse,
          200: SessionResponse,
        },
        summary: "Verify a passkey and start a session",
        tags: ["passkeys"],
      },
    },
    async (request, reply) => {
      reply.header("Cache-Control", "no-store");
      return completePasskeyAuthentication({ pool, webUrl }, request.body);
    },
  );
}
