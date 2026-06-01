import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { PaymentService } from './payment.service';
import { StripeProvider } from './providers/stripe.provider';
import { CoinbaseProvider } from './providers/coinbase.provider';
import { MetricsService } from '../../telemetry/metrics.service';
import { withSpan } from '../../telemetry/with-span';
import type { PaymentProviderPort } from './payment.types';

const DEFAULT_LOOKBACK_MS = 2 * 24 * 60 * 60 * 1000; // 2 days

/**
 * Nightly reconciliation sweep (§4, webhook fallback). Lists each provider's
 * recent confirmed payments since a stored cursor and replays any not already
 * recorded through the same idempotent insert path. Stores only the cursor.
 */
@Injectable()
export class ReconciliationService {
  private readonly logger = new Logger(ReconciliationService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly payments: PaymentService,
    private readonly stripe: StripeProvider,
    private readonly coinbase: CoinbaseProvider,
    private readonly metrics: MetricsService,
  ) {}

  async run(): Promise<{ inserted: number; skipped: number }> {
    return withSpan('reconciliation.run', async () => {
      // Providers are isolated: one failing (network/API error) must not abort the
      // other. Each keeps its own cursor, so a failed provider simply re-lists its
      // window next run (idempotency dedupes anything already applied).
      const results = await Promise.allSettled([
        this.runProvider(this.stripe),
        this.runProvider(this.coinbase),
      ]);

      const totals = { inserted: 0, skipped: 0 };
      for (const r of results) {
        if (r.status === 'fulfilled') {
          totals.inserted += r.value.inserted;
          totals.skipped += r.value.skipped;
        } else {
          this.logger.error(
            'A provider reconciliation failed; its window will be retried next run',
            r.reason instanceof Error ? r.reason.stack : String(r.reason),
          );
        }
      }
      this.logger.log(
        `Reconciliation complete: inserted=${totals.inserted} skipped=${totals.skipped}`,
      );
      return totals;
    });
  }

  async runProvider(provider: PaymentProviderPort): Promise<{ inserted: number; skipped: number }> {
    return withSpan(
      `reconciliation.${provider.name}`,
      async () => {
        const since = await this.cursorFor(provider.name);
        const runAt = new Date();
        const recent = await provider.listRecentPayments(since);

        let inserted = 0;
        let skipped = 0;
        for (const payment of recent) {
          const { duplicate } = await this.payments.apply(payment);
          if (duplicate) {
            skipped++;
          } else {
            inserted++;
            this.metrics.reconciliationRecovered.add(1, { provider: provider.name });
          }
        }

        // Advance the cursor only after the whole window applied without throwing,
        // so a mid-loop failure re-lists the window next run rather than skipping it.
        await this.prisma.reconciliationCursor.upsert({
          where: { provider: provider.name },
          create: { provider: provider.name, lastRun: runAt },
          update: { lastRun: runAt },
        });

        this.logger.log(
          `Reconciliation[${provider.name}]: inserted=${inserted} skipped=${skipped} since=${since.toISOString()}`,
        );
        return { inserted, skipped };
      },
    );
  }

  private async cursorFor(provider: string): Promise<Date> {
    const row = await this.prisma.reconciliationCursor.findUnique({ where: { provider } });
    return row?.lastRun ?? new Date(Date.now() - DEFAULT_LOOKBACK_MS);
  }
}
