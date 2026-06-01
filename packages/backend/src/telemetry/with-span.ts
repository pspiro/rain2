import { SpanStatusCode, trace, type Attributes, type Span } from '@opentelemetry/api';

/**
 * Manual child spans (§7) layered on top of the auto-instrumentation. Wraps a
 * unit of work in an active span so it nests under the HTTP/Nest server span,
 * records exceptions, and sets ERROR status before rethrowing.
 *
 * Use for business operations worth seeing in a trace (checkout, payment apply,
 * invoice send, reconciliation, outbound provider/SES calls).
 */
const tracer = trace.getTracer('rain2-backend');

export async function withSpan<T>(
  name: string,
  fn: (span: Span) => Promise<T>,
  attributes: Attributes = {},
): Promise<T> {
  return tracer.startActiveSpan(name, { attributes }, async (span) => {
    try {
      const result = await fn(span);
      span.setStatus({ code: SpanStatusCode.OK });
      return result;
    } catch (err) {
      span.recordException(err as Error);
      span.setStatus({
        code: SpanStatusCode.ERROR,
        message: err instanceof Error ? err.message : String(err),
      });
      throw err;
    } finally {
      span.end();
    }
  });
}
