import { once } from "node:events";
import * as http from "node:http";
import { createRequestListener } from "remix/node-fetch-server";

import { app, assets } from "./app.ts";

try {
  const port = Number(process.env.PORT ?? 3000);
  await using server = http.createServer(createRequestListener(app.fetch));

  server.listen(port);
  await once(server, "listening");

  await Promise.race([
    once(server, "close"),
    once(process, "SIGINT"),
    once(process, "SIGTERM"),
    once(process, "SIGUSR2"),
  ]);
} finally {
  await assets.close();
}
