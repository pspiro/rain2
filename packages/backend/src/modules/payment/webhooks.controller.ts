import { Controller, HttpCode, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import type { WebhookAck } from '@rain2/shared';
import { Public } from '../../auth/auth.decorators';
import { PaymentService } from './payment.service';
import { StripeProvider } from './providers/stripe.provider';
import { CoinbaseProvider } from './providers/coinbase.provider';

/** Raw body is captured in the app bootstrap (req.rawBody) for signature checks. */
type RawRequest = Request & { rawBody?: Buffer };

@Controller('webhooks')
export class WebhooksController {
  constructor(
    private readonly payments: PaymentService,
    private readonly stripe: StripeProvider,
    private readonly coinbase: CoinbaseProvider,
  ) {}

  @Public()
  @Post('stripe')
  @HttpCode(200)
  async stripeWebhook(@Req() req: RawRequest): Promise<WebhookAck> {
    const raw = (req.rawBody ?? Buffer.from(JSON.stringify(req.body ?? {}))).toString('utf8');
    const sig = header(req, 'stripe-signature');
    const parsed = this.stripe.parseWebhook(raw, sig);
    if (parsed) await this.payments.apply(parsed);
    return { received: true };
  }

  @Public()
  @Post('coinbase')
  @HttpCode(200)
  async coinbaseWebhook(@Req() req: RawRequest): Promise<WebhookAck> {
    const raw = (req.rawBody ?? Buffer.from(JSON.stringify(req.body ?? {}))).toString('utf8');
    const sig = header(req, 'x-cc-webhook-signature');
    const parsed = this.coinbase.parseWebhook(raw, sig);
    if (parsed) await this.payments.apply(parsed);
    return { received: true };
  }
}

function header(req: Request, name: string): string | undefined {
  const v = req.headers[name];
  return Array.isArray(v) ? v[0] : v;
}
