/**
 * OpenTelemetry bootstrap (§7). Must be imported/started BEFORE the Nest app so
 * auto-instrumentations can patch http/express/nestjs/prisma/aws-sdk.
 *
 * Vendor-neutral OTLP. On Lambda the ADOT layer runs the in-process collector;
 * locally this only exports if OTEL_EXPORTER_OTLP_ENDPOINT is set, so dev/test
 * stay quiet and dependency-light.
 */
import { NodeSDK } from '@opentelemetry/sdk-node';
import { getNodeAutoInstrumentations } from '@opentelemetry/auto-instrumentations-node';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { OTLPMetricExporter } from '@opentelemetry/exporter-metrics-otlp-http';
import { PeriodicExportingMetricReader } from '@opentelemetry/sdk-metrics';

let sdk: NodeSDK | undefined;

export function startTelemetry(): void {
  if (sdk) return;
  // Only wire exporters when an OTLP endpoint is configured (prod/Lambda).
  if (!process.env.OTEL_EXPORTER_OTLP_ENDPOINT) return;

  // Cast: pnpm can resolve two @opentelemetry/sdk-metrics copies (sdk-node's vs
  // ours); the reader is structurally identical, so a cast keeps types happy.
  const metricReader = new PeriodicExportingMetricReader({
    exporter: new OTLPMetricExporter(),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  }) as any;

  sdk = new NodeSDK({
    traceExporter: new OTLPTraceExporter(),
    metricReader,
    instrumentations: [
      getNodeAutoInstrumentations({
        '@opentelemetry/instrumentation-fs': { enabled: false },
      }),
    ],
  });
  sdk.start();
}

export async function shutdownTelemetry(): Promise<void> {
  await sdk?.shutdown();
  sdk = undefined;
}
