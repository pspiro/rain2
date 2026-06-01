import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Stripe from 'stripe';
import type { AppConfiguration } from '../../../config/configuration';
import { verifyStripeSignature } from '../../../common/signatures';
import type { CheckoutArgs, ParsedPayment, PaymentProviderPort } from '../payment.types';

/**
 * Stripe Checkout (cards). In dev mode (no secret key) checkout returns a stub
 * URL and the list API returns nothing, so the app runs offline; webhook
 * signature verification still works against the configured webhook secret.
 */
@Injectable()
export class StripeProvider implements PaymentProviderPort {
  readonly name = 'stripe' as const;
  private readonly logger = new Logger(StripeProvider.name);
  private readonly stripe?: Stripe;
  private readonly webhookSecret: string;
  private readonly appBaseUrl: string;
  private readonly devMode: boolean;

  constructor(private readonly config: ConfigService<AppConfiguration, true>) {
    this.webhookSecret = this.config.get('stripeWebhookSecret', { infer: true });
    this.appBaseUrl = this.config.get('appBaseUrl', { infer: true });
    this.devMode = this.config.get('devMode', { infer: true });
    const key = this.config.get('stripeSecretKey', { infer: true });
    if (key) this.stripe = new Stripe(key);
  }

  async createCheckout(args: CheckoutArgs): Promise<string> {
    if (this.devMode || !this.stripe) {
      return `${this.appBaseUrl}/pay/complete?provider=stripe&demo=1`;
    }
    const session = await this.stripe.checkout.sessions.create({
      mode: 'payment',
      success_url: args.successUrl,
      cancel_url: args.cancelUrl,
      metadata: { project_id: args.projectId },
      line_items: [
        {
          quantity: 1,
          price_data: {
            currency: 'usd',
            unit_amount: args.amountCents,
            product_data: { name: 'Project balance' },
          },
        },
      ],
    });
    if (!session.url) throw new Error('Stripe did not return a checkout URL');
    return session.url;
  }

  parseWebhook(rawBody: string, signature: string | undefined): ParsedPayment | null {
    if (!verifyStripeSignature(rawBody, signature, this.webhookSecret)) {
      this.logger.warn('Rejected Stripe webhook: invalid signature');
      throw new BadRequestException('Invalid Stripe signature');
    }
    let event: { type?: string; data?: { object?: Record<string, unknown> } };
    try {
      event = JSON.parse(rawBody);
    } catch {
      // Authenticated but unparseable — nothing to retry; ack and drop.
      this.logger.error('Stripe webhook passed signature check but body is not valid JSON');
      return null;
    }
    if (event.type !== 'checkout.session.completed') return null;

    const obj = event.data?.object ?? {};
    const projectId = (obj['metadata'] as Record<string, string> | undefined)?.['project_id'];
    const sessionId = obj['id'] as string | undefined;
    const amountTotal = obj['amount_total'] as number | undefined;
    if (!projectId || !sessionId || amountTotal == null) {
      this.logger.warn(
        `Stripe checkout.session.completed missing fields (projectId/sessionId/amount_total); session=${sessionId ?? 'n/a'}`,
      );
      return null;
    }

    return {
      provider: 'stripe',
      method: 'card',
      providerEventId: sessionId,
      projectId,
      amountCents: amountTotal,
    };
  }

  async listRecentPayments(since: Date): Promise<ParsedPayment[]> {
    if (this.devMode || !this.stripe) return [];
    const sessions = await this.stripe.checkout.sessions.list({
      created: { gte: Math.floor(since.getTime() / 1000) },
      limit: 100,
    });
    const out: ParsedPayment[] = [];
    for (const s of sessions.data) {
      if (s.payment_status !== 'paid') continue;
      const projectId = s.metadata?.['project_id'];
      if (!projectId || s.amount_total == null) continue;
      out.push({
        provider: 'stripe',
        method: 'card',
        providerEventId: s.id,
        projectId,
        amountCents: s.amount_total,
      });
    }
    return out;
  }
}
