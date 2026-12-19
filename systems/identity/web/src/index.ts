import { HttpInstrumentation } from "@opentelemetry/instrumentation-http";
import { NodeSDK } from "@opentelemetry/sdk-node";

let otel: NodeSDK | undefined;

if (process.env.OTEL_EXPORTER_OTLP_ENDPOINT) {
  if (!process.env.OTEL_SERVICE_NAME) {
    throw new Error(
      "OTEL_SERVICE_NAME is required when OTEL_EXPORTER_OTLP_ENDPOINT is set",
    );
  }

  otel = new NodeSDK({
    instrumentations: [
      new HttpInstrumentation({
        disableOutgoingRequestInstrumentation: true,
        ignoreIncomingRequestHook: ({ url }) =>
          url === "/livez" || url === "/readyz",
      }),
    ],
  });

  otel.start();
}

try {
  await import("./server.ts");
} finally {
  await otel?.shutdown();
}
