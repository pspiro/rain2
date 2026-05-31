import { Injectable } from '@nestjs/common';
import { metrics, type Counter, type Histogram } from '@opentelemetry/api';

/**
 * Business metrics from §7. Backed by the OTEL Metrics API — a no-op meter when
 * no SDK is registered, so this is safe to inject everywhere unconditionally.
 */
@Injectable()
export class MetricsService {
  private readonly meter = metrics.getMeter('rain2-backend');

  readonly paymentsProcessed: Counter = this.meter.createCounter('payments.processed', {
    description: 'Confirmed payments applied, by provider and method',
  });
  readonly paymentsAmount: Histogram = this.meter.createHistogram('payments.amount', {
    description: 'Payment size distribution (USD)',
  });
  readonly invoicesSent: Counter = this.meter.createCounter('invoices.sent', {
    description: 'Invoice created → sent transitions',
  });
  readonly webhooksDuplicate: Counter = this.meter.createCounter('webhooks.duplicate', {
    description: 'Idempotent webhook replays caught',
  });
}
