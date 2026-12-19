import { Type } from "@fastify/type-provider-typebox";
import createError from "http-errors";
import { STATUS_CODES } from "node:http";
import { DatabaseError } from "pg";

export const ErrorResponse = {
  ...Type.Object(
    {
      error: Type.String(),
      message: Type.String(),
      statusCode: Type.Integer({ maximum: 599, minimum: 400 }),
    },
    { additionalProperties: false },
  ),
  headers: {
    "Cache-Control": {
      enum: ["no-store"],
      type: "string",
    },
  },
};

/**
 * @param {import("fastify").FastifyError} error
 * @param {import("fastify").FastifyRequest} request
 * @param {import("fastify").FastifyReply} reply
 */
export function errorHandler(error, request, reply) {
  const { code = "", statusCode } = error;
  const databaseError = error instanceof DatabaseError;
  let status = 500;

  if (databaseError) {
    // Connection errors, shutdown, startup and too many connections.
    if (code.startsWith("08") || ["57P01", "57P03", "53300"].includes(code)) {
      status = 503;
    }
  } else if (["ECONNREFUSED", "ECONNRESET", "ETIMEDOUT"].includes(code)) {
    status = 503;
  } else if (
    typeof statusCode === "number" &&
    statusCode >= 400 &&
    STATUS_CODES[statusCode]
  ) {
    status = statusCode;
  }

  if (status === 401) {
    const bearer = /^Bearer +\S+$/i.test(request.headers.authorization ?? "");
    reply.header(
      "WWW-Authenticate",
      bearer ? 'Bearer error="invalid_token"' : "Bearer",
    );
  }

  if (databaseError || status === 503) {
    request.log.error({ code, error: error.name }, "request failed");
  } else if (status >= 500) {
    request.log.error({ err: error }, "request failed");
  }

  const phrase = STATUS_CODES[status];
  return reply
    .header("Cache-Control", "no-store")
    .code(status)
    .send({ error: phrase, message: phrase, statusCode: status });
}

/**
 * @param {import("fastify").FastifyRequest} _request
 * @param {import("fastify").FastifyReply} reply
 */
export function notFoundHandler(_request, reply) {
  return reply.send(new createError.NotFound());
}
