import { once } from "node:events";
import process from "node:process";
import { Pool } from "pg";

import { buildApp } from "./app.mjs";

const { DATABASE_URL, WEB_ORIGIN } = process.env;

if (!DATABASE_URL) throw new Error("DATABASE_URL is required");
if (!WEB_ORIGIN) throw new Error("WEB_ORIGIN is required");

const webUrl = new URL(WEB_ORIGIN);
if (webUrl.origin !== WEB_ORIGIN)
  throw new Error("WEB_ORIGIN must be an origin");

const localHttp =
  process.env.NODE_ENV === "development" &&
  webUrl.protocol === "http:" &&
  (webUrl.hostname === "localhost" || webUrl.hostname.endsWith(".localhost"));
if (webUrl.protocol !== "https:" && !localHttp)
  throw new Error("WEB_ORIGIN must use HTTPS or local development HTTP");

const pool = new Pool({
  connectionString: DATABASE_URL,
  connectionTimeoutMillis: 3000,
  statement_timeout: 5000,
});

try {
  await using app = buildApp({ pool, webUrl });

  // The pool handles idle connections. Transactions check out a client.
  pool.on("connect", (client) => {
    client.on("error", (error) => {
      app.log.error({ error: error.name }, "database connection error");
    });
  });

  pool.on(
    "error",
    /** @param {NodeJS.ErrnoException} error */
    (error) => {
      app.log.error(
        { code: error.code, error: error.name },
        "database pool error",
      );
    },
  );

  await app.listen({ host: "0.0.0.0", port: Number(process.env.PORT ?? 3000) });

  const [signal] = await Promise.race([
    once(process, "SIGINT"),
    once(process, "SIGTERM"),
    once(process, "SIGUSR2"),
  ]);

  app.log.info({ signal }, "closing server");
} finally {
  await pool.end();
}
