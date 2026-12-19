import swagger from "@fastify/swagger";
import swaggerUI from "@fastify/swagger-ui";
import { TypeBoxValidatorCompiler } from "@fastify/type-provider-typebox";
import Fastify, { LogController } from "fastify";

import { errorHandler, notFoundHandler } from "./routes/errors.mjs";
import probes from "./routes/probes.mjs";
import accounts from "./routes/v1/accounts/routes.mjs";
import passkeys from "./routes/v1/passkeys/routes.mjs";
import sessions from "./routes/v1/sessions/routes.mjs";

/**
 * @param {{ pool: import("pg").Pool, webUrl: URL }} dependencies
 */
export function buildApp({ pool, webUrl }) {
  const app = Fastify({
    logController: new LogController({ disableRequestLogging: true }),
    logger: true,
  }).setValidatorCompiler(TypeBoxValidatorCompiler);

  app.setNotFoundHandler(notFoundHandler);
  app.setErrorHandler(errorHandler);

  app.register(probes, { pool });

  app.register(swagger, {
    openapi: {
      components: {
        securitySchemes: {
          sessionTokenAuth: {
            description: "Opaque session token",
            scheme: "bearer",
            type: "http",
          },
        },
      },
      info: { title: "Identity", version: "v1" },
    },
  });

  app.register(passkeys, { pool, prefix: "/identity/v1", webUrl });
  app.register(sessions, { pool });
  app.register(accounts, { pool, prefix: "/identity/v1" });
  app.register(swaggerUI, { routePrefix: "/identity/v1/docs" });

  return app;
}
