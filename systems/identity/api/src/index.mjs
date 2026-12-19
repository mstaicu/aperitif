import { FastifyOtelInstrumentation } from "@fastify/otel";
import { HttpInstrumentation } from "@opentelemetry/instrumentation-http";
import { PgInstrumentation } from "@opentelemetry/instrumentation-pg";
import { PinoInstrumentation } from "@opentelemetry/instrumentation-pino";
import { NodeSDK } from "@opentelemetry/sdk-node";

let otel;

if (process.env.OTEL_EXPORTER_OTLP_ENDPOINT) {
  if (!process.env.OTEL_SERVICE_NAME) {
    throw new Error(
      "OTEL_SERVICE_NAME is required when OTEL_EXPORTER_OTLP_ENDPOINT is set",
    );
  }

  otel = new NodeSDK({
    instrumentations: [
      new HttpInstrumentation({
        ignoreIncomingRequestHook: ({ url }) =>
          url === "/livez" || url === "/readyz",
      }),
      new FastifyOtelInstrumentation({
        ignorePaths: ({ url }) => url === "/livez" || url === "/readyz",
        instrumentHooks: false,
        registerOnInitialization: true,
      }),
      new PgInstrumentation({ requireParentSpan: true }),
      new PinoInstrumentation({ disableLogSending: true }),
    ],
  });

  otel.start();
}

try {
  await import("./server.mjs");
} finally {
  await otel?.shutdown();
}
