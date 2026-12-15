import { createPasskeyRegistrationOptions } from "../../../services/passkeys/registration-options.mjs";
import { completePasskeyRegistration } from "../../../services/passkeys/registration.mjs";
import { createSession } from "../../../services/sessions/create.mjs";
import { ErrorResponse } from "../../errors.mjs";
import { SessionResponse } from "../sessions/schemas.mjs";
import { PasskeyRegistrationBody } from "./schemas.mjs";
import { RegistrationOptionsResponse } from "./webauthn.schemas.mjs";

/**
 * @type {import("@fastify/type-provider-typebox").FastifyPluginAsyncTypebox<{
 *   pool: import("pg").Pool,
 *   origin: string,
 * }>}
 */
export default async function registrationRoutes(fastify, { origin, pool }) {
  fastify.post(
    "/passkeys/registration",
    {
      schema: {
        body: PasskeyRegistrationBody,
        description:
          "Registers a principal and first passkey, then starts a session. If the outcome is uncertain, including after a 422 on retry, try logging in with the saved passkey before starting a new registration.",
        operationId: "completePasskeyRegistration",
        response: {
          "4xx": ErrorResponse,
          201: SessionResponse,
          400: ErrorResponse,
          422: ErrorResponse,
          500: ErrorResponse,
          503: ErrorResponse,
        },
        security: [],
        summary: "Complete passkey registration",
        tags: ["passkeys"],
      },
    },
    async function (request, reply) {
      reply.header("Cache-Control", "no-store");

      const { principalId } = await completePasskeyRegistration(
        { origin, pool },
        request.body,
      );
      const session = await createSession({ pool }, { principalId });

      return reply.code(201).send(session);
    },
  );

  fastify.post(
    "/passkeys/registration/options",
    {
      schema: {
        description:
          "Creates single-use registration options for a new principal.",
        operationId: "createPasskeyRegistrationOptions",
        response: {
          "4xx": ErrorResponse,
          200: RegistrationOptionsResponse,
          500: ErrorResponse,
          503: ErrorResponse,
        },
        security: [],
        summary: "Create passkey registration options",
        tags: ["passkeys"],
      },
    },
    async function (request, reply) {
      reply.header("Cache-Control", "no-store");

      return reply
        .code(200)
        .send(await createPasskeyRegistrationOptions({ origin, pool }));
    },
  );
}
