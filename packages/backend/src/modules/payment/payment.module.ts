import { Module } from '@nestjs/common';
import { ProjectModule } from '../project/project.module';
import { PaymentController } from './payment.controller';
import { WebhooksController } from './webhooks.controller';
import { CheckoutService } from './checkout.service';
import { PaymentService } from './payment.service';
import { ReconciliationService } from './reconciliation.service';
import { StripeProvider } from './providers/stripe.provider';
import { CoinbaseProvider } from './providers/coinbase.provider';

@Module({
  imports: [ProjectModule],
  controllers: [PaymentController, WebhooksController],
  providers: [
    CheckoutService,
    PaymentService,
    ReconciliationService,
    StripeProvider,
    CoinbaseProvider,
  ],
  exports: [PaymentService, ReconciliationService],
})
export class PaymentModule {}
