import createError from "http-errors";
import { hash } from "node:crypto";

import { createAccount } from "../../../services/accounts/create.mjs";
import { listAccounts } from "../../../services/accounts/list.mjs";
import { ErrorResponse } from "../../errors.mjs";
import {
  AccountsResponse,
  CreateAccountBody,
  CreateAccountResponse,
} from "./schemas.mjs";

const UnauthorizedResponse = {
  ...ErrorResponse,
  description: "A live session is required.",
  headers: {
    ...ErrorResponse.headers,
    "WWW-Authenticate": {
      enum: ["Bearer", 'Bearer error="invalid_token"'],
      type: "string",
    },
  },
};

/**
 * @type {import("@fastify/type-provider-typebox").FastifyPluginAsyncTypebox<{
 *   pool: import("pg").Pool,
 * }>}
 */
export default async function accountsRoutes(fastify, { pool }) {
  fastify.post(
    "/accounts",
    {
      schema: {
        body: CreateAccountBody,
        operationId: "createAccount",
        response: {
          "4xx": ErrorResponse,
          "5xx": {
            ...ErrorResponse,
            description:
              "Account creation may have succeeded. Check before retrying.",
          },
          201: CreateAccountResponse,
          401: UnauthorizedResponse,
        },
        security: [{ sessionTokenAuth: [] }],
        summary: "Create an account with the caller as its first owner",
        tags: ["accounts"],
      },
    },
    async (request, reply) => {
      const token = request.headers.authorization?.match(
        /^Bearer +([\w-]{43})$/i,
      )?.[1];
      if (!token) throw new createError.Unauthorized();

      const account = await createAccount(pool, {
        name: request.body.name,
        tokenHash: hash("sha256", token, "buffer"),
      });

      reply.header("Cache-Control", "no-store").code(201);
      return { account };
    },
  );

  fastify.get(
    "/accounts",
    {
      schema: {
        operationId: "listAccounts",
        response: {
          "4xx": ErrorResponse,
          "5xx": ErrorResponse,
          200: AccountsResponse,
          401: UnauthorizedResponse,
        },
        security: [{ sessionTokenAuth: [] }],
        summary: "List caller accounts",
        tags: ["accounts"],
      },
    },
    async (request, reply) => {
      const token = request.headers.authorization?.match(
        /^Bearer +([\w-]{43})$/i,
      )?.[1];
      if (!token) throw new createError.Unauthorized();

      const tokenHash = hash("sha256", token, "buffer");
      const accounts = await listAccounts(pool, tokenHash);
      reply.header("Cache-Control", "no-store");
      return { accounts };
    },
  );
}
