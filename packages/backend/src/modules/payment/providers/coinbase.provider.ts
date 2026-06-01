import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AppConfiguration } from '../../../config/configuration';
import { verifyCoinbaseSignature } from '../../../common/signatures';
import type { CheckoutArgs, ParsedPayment, PaymentProviderPort } from '../payment.types';

const COINBASE_API = 'https://api.commerce.coinbase.com';

/**
 * Coinbase Commerce (crypto, USDC). Implemented directly over fetch + HMAC (the
 * official SDK is stale/CJS). Dev mode returns a stub checkout and an empty list.
 */
@Injectable()
export class CoinbaseProvider implements PaymentProviderPort {
  readonly name = 'coinbase' as const;
  private readonly logger = new Logger(CoinbaseProvider.name);
  private readonly apiKey: string;
  private readonly webhookSecret: string;
  private readonly appBaseUrl: string;
  private readonly devMode: boolean;

  constructor(private readonly config: ConfigService<AppConfiguration, true>) {
    this.apiKey = this.config.get('coinbaseApiKey', { infer: true });
    this.webhookSecret = this.config.get('coinbaseWebhookSecret', { infer: true });
    this.appBaseUrl = this.config.get('appBaseUrl', { infer: true });
    this.devMode = this.config.get('devMode', { infer: true });
  }

  async createCheckout(args: CheckoutArgs): Promise<string> {
    if (this.devMode || !this.apiKey) {
      return `${this.appBaseUrl}/pay/complete?provider=coinbase&demo=1`;
    }
    const res = await fetch(`${COINBASE_API}/charges`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-CC-Api-Key': this.apiKey,
        'X-CC-Version': '2018-03-22',
      },
      body: JSON.stringify({
        name: 'Project balance',
        description: 'Project balance payment',
        pricing_type: 'fixed_price',
        local_price: { amount: (args.amountCents / 100).toFixed(2), currency: 'USD' },
        metadata: { project_id: args.projectId },
        redirect_url: args.successUrl,
        cancel_url: args.cancelUrl,
      }),
    });
    if (!res.ok) throw new Error(`Coinbase charge creation failed: ${res.status}`);
    const json = (await res.json()) as { data?: { hosted_url?: string } };
    const url = json.data?.hosted_url;
    if (!url) throw new Error('Coinbase did not return a hosted_url');
    return url;
  }

  parseWebhook(rawBody: string, signature: string | undefined): ParsedPayment | null {
    if (!verifyCoinbaseSignature(rawBody, signature, this.webhookSecret)) {
      this.logger.warn('Rejected Coinbase webhook: invalid signature');
      throw new BadRequestException('Invalid Coinbase signature');
    }
    let body: { event?: { type?: string; data?: CoinbaseCharge } };
    try {
      body = JSON.parse(rawBody);
    } catch {
      this.logger.error('Coinbase webhook passed signature check but body is not valid JSON');
      return null;
    }
    if (body.event?.type !== 'charge:confirmed') return null;
    return this.toParsed(body.event.data);
  }

  async listRecentPayments(since: Date): Promise<ParsedPayment[]> {
    if (this.devMode || !this.apiKey) return [];
    this.logger.log(`Listing Coinbase charges since ${since.toISOString()} for reconciliation`);
    const res = await fetch(`${COINBASE_API}/charges`, {
      headers: { 'X-CC-Api-Key': this.apiKey, 'X-CC-Version': '2018-03-22' },
    });
    if (!res.ok) {
      this.logger.error(`Coinbase list charges failed: ${res.status}`);
      return [];
    }
    const json = (await res.json()) as { data?: CoinbaseCharge[] };
    const out: ParsedPayment[] = [];
    for (const charge of json.data ?? []) {
      if (!isConfirmed(charge)) continue;
      if (new Date(charge.confirmed_at ?? 0) < since) continue;
      const parsed = this.toParsed(charge);
      if (parsed) out.push(parsed);
    }
    return out;
  }

  private toParsed(charge: CoinbaseCharge | undefined): ParsedPayment | null {
    if (!charge) return null;
    const projectId = charge.metadata?.project_id;
    const amount = charge.pricing?.local?.amount;
    if (!projectId || amount == null) return null;
    return {
      provider: 'coinbase',
      method: 'crypto',
      providerEventId: charge.code,
      projectId,
      amountCents: Math.round(Number(amount) * 100),
      txHash: charge.payments?.[0]?.transaction_id ?? null,
    };
  }
}

interface CoinbaseCharge {
  code: string;
  confirmed_at?: string;
  metadata?: { project_id?: string };
  pricing?: { local?: { amount?: string; currency?: string } };
  timeline?: { status?: string }[];
  payments?: { transaction_id?: string }[];
}

function isConfirmed(charge: CoinbaseCharge): boolean {
  return (charge.timeline ?? []).some((t) => t.status === 'COMPLETED' || t.status === 'CONFIRMED');
}
