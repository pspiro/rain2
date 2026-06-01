import { Controller, HttpCode, Logger, Post, Req } from '@nestjs/common';
import { ApiTags, ApiOkResponse } from '@nestjs/swagger';
import type { Request } from 'express';
import type { WebhookAck } from '@rain2/shared';
import { WebhookAckDto } from '../../common/dto';
import { Public } from '../../auth/auth.decorators';
import { PaymentService } from './payment.service';
import { StripeProvider } from './providers/stripe.provider';
import { CoinbaseProvider } from './providers/coinbase.provider';
import type { PaymentProviderPort } from './payment.types';
import { MetricsService } from '../../telemetry/metrics.service';
import { withSpan } from '../../telemetry/with-span';

/** Raw body is captured in the app bootstrap (req.rawBody) for signature checks. */
type RawRequest = Request & { rawBody?: Buffer };

@ApiTags('Webhooks')
@Controller('webhooks')
export class WebhooksController {
  private readonly logger = new Logger(WebhooksController.name);

  constructor(
    private readonly payments: PaymentService,
    private readonly stripe: StripeProvider,
    private readonly coinbase: CoinbaseProvider,
    private readonly metrics: MetricsService,
  ) {}

  @Public()
  @Post('stripe')
  @HttpCode(200)
  @ApiOkResponse({ type: WebhookAckDto })
  async stripeWebhook(@Req() req: RawRequest): Promise<WebhookAck> {
    return this.handle('stripe', this.stripe, req, 'stripe-signature');
  }

  @Public()
  @Post('coinbase')
  @HttpCode(200)
  @ApiOkResponse({ type: WebhookAckDto })
  async coinbaseWebhook(@Req() req: RawRequest): Promise<WebhookAck> {
    return this.handle('coinbase', this.coinbase, req, 'x-cc-webhook-signature');
  }

  /**
   * Shared webhook path: verify+parse, then idempotently apply. A bad/invalid
   * signature makes the provider throw — we count it (`webhooks.rejected`) and
   * rethrow so the caller still gets a 400 (which tells the provider to retry
   * with a correct signature). A genuine non-payment event parses to null and is
   * simply acked. The span roots the webhook→payment trace (§7).
   */
  private async handle(
    name: 'stripe' | 'coinbase',
    provider: PaymentProviderPort,
    req: RawRequest,
    sigHeader: string,
  ): Promise<WebhookAck> {
    return withSpan(`webhook.${name}`, async () => {
      const raw = (req.rawBody ?? Buffer.from(JSON.stringify(req.body ?? {}))).toString('utf8');
      const sig = header(req, sigHeader);

      let parsed;
      try {
        parsed = provider.parseWebhook(raw, sig);
      } catch (err) {
        this.metrics.webhooksRejected.add(1, { provider: name });
        this.logger.warn(`Rejected ${name} webhook: ${err instanceof Error ? err.message : String(err)}`);
        throw err;
      }

      if (parsed) {
        await this.payments.apply(parsed);
      } else {
        this.logger.debug(`Ignored non-payment ${name} webhook event`);
      }
      return { received: true };
    });
  }
}

function header(req: Request, name: string): string | undefined {
  const v = req.headers[name];
  return Array.isArray(v) ? v[0] : v;
}
