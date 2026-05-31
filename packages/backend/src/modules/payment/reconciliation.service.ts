import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { PaymentService } from './payment.service';
import { StripeProvider } from './providers/stripe.provider';
import { CoinbaseProvider } from './providers/coinbase.provider';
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
  ) {}

  async run(): Promise<{ inserted: number; skipped: number }> {
    const results = await Promise.all([
      this.runProvider(this.stripe),
      this.runProvider(this.coinbase),
    ]);
    return results.reduce(
      (acc, r) => ({ inserted: acc.inserted + r.inserted, skipped: acc.skipped + r.skipped }),
      { inserted: 0, skipped: 0 },
    );
  }

  async runProvider(provider: PaymentProviderPort): Promise<{ inserted: number; skipped: number }> {
    const since = await this.cursorFor(provider.name);
    const runAt = new Date();
    const recent = await provider.listRecentPayments(since);

    let inserted = 0;
    let skipped = 0;
    for (const payment of recent) {
      const { duplicate } = await this.payments.apply(payment);
      if (duplicate) skipped++;
      else inserted++;
    }

    await this.prisma.reconciliationCursor.upsert({
      where: { provider: provider.name },
      create: { provider: provider.name, lastRun: runAt },
      update: { lastRun: runAt },
    });

    this.logger.log(
      `Reconciliation[${provider.name}]: inserted=${inserted} skipped=${skipped} since=${since.toISOString()}`,
    );
    return { inserted, skipped };
  }

  private async cursorFor(provider: string): Promise<Date> {
    const row = await this.prisma.reconciliationCursor.findUnique({ where: { provider } });
    return row?.lastRun ?? new Date(Date.now() - DEFAULT_LOOKBACK_MS);
  }
}
