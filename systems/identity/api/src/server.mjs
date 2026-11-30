import { once } from "node:events";
import process from "node:process";
import { Pool } from "pg";

import { buildApp } from "./app.mjs";
import { loadJwtKeys } from "./jwks.mjs";

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  connectionTimeoutMillis: 3000,
  statement_timeout: 5000,
});

try {
  const jwt = await loadJwtKeys({
    jwksPath: /** @type {string} */ (process.env.JWKS_PATH),
    signingKid: /** @type {string} */ (process.env.JWT_SIGNING_KID),
  });

  await using app = buildApp({
    jwt,
    origin: /** @type {string} */ (process.env.ORIGIN),
    pool,
  });

  pool.on(
    "error",
    /** @param {NodeJS.ErrnoException} error */
    (error) =>
      app.log.error(
        { code: error.code, error: error.name },
        "database pool error",
      ),
  );

  const port = Number(process.env.PORT ?? 3000);
  await app.listen({ host: "0.0.0.0", port });

  const [signal] = await Promise.race(
    ["SIGINT", "SIGTERM", "SIGUSR2"].map((code) => once(process, code)),
  );

  app.log.info({ signal }, "closing server");
} finally {
  await pool.end();
}
