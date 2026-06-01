import {
  BadGatewayException,
  Injectable,
  Logger,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { CheckoutMethod, CheckoutResponse } from '@rain2/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { ProjectService } from '../project/project.service';
import { StripeProvider } from './providers/stripe.provider';
import { CoinbaseProvider } from './providers/coinbase.provider';
import { MetricsService } from '../../telemetry/metrics.service';
import { withSpan } from '../../telemetry/with-span';
import type { PaymentProviderPort } from './payment.types';
import type { AppConfiguration } from '../../config/configuration';

/**
 * Lazy checkout (§3): creates the Stripe session / Coinbase charge on demand for
 * the project's *current* outstanding balance, with project_id in provider
 * metadata. The project isn't pinned to a provider up front.
 */
@Injectable()
export class CheckoutService {
  private readonly logger = new Logger(CheckoutService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly projects: ProjectService,
    private readonly stripe: StripeProvider,
    private readonly coinbase: CoinbaseProvider,
    private readonly metrics: MetricsService,
    private readonly config: ConfigService<AppConfiguration, true>,
  ) {}

  async create(projectId: string, method: CheckoutMethod): Promise<CheckoutResponse> {
    return withSpan(
      'checkout.create',
      async () => {
        const project = await this.prisma.project.findUnique({ where: { id: projectId } });
        if (!project) {
          this.logger.warn(`checkout: project ${projectId} not found`);
          throw new NotFoundException('Project not found');
        }

        const balanceCents = await this.projects.getBalanceCents(projectId);
        if (balanceCents <= 0) {
          // State precondition (like /send-invoice's 422), not a schema error.
          this.logger.warn(`checkout rejected: project ${projectId} has no outstanding balance`);
          throw new UnprocessableEntityException('Project has no outstanding balance to pay');
        }

        const provider: PaymentProviderPort = method === 'card' ? this.stripe : this.coinbase;
        const appBaseUrl = this.config.get('appBaseUrl', { infer: true });

        let checkoutUrl: string;
        try {
          checkoutUrl = await provider.createCheckout({
            projectId,
            amountCents: balanceCents,
            successUrl: `${appBaseUrl}/pay/complete`,
            cancelUrl: `${appBaseUrl}/pay/${projectId}`,
          });
        } catch (err) {
          // Provider/network failure → 502, not a bare 500, so the pay page can
          // show "try again" rather than a generic server error.
          this.logger.error(
            `Provider ${provider.name} checkout failed for project ${projectId}`,
            err instanceof Error ? err.stack : String(err),
          );
          throw new BadGatewayException('Failed to create payment checkout with provider');
        }

        this.metrics.checkoutsCreated.add(1, { provider: provider.name, method });
        this.logger.log(
          `Checkout created for project ${projectId} via ${provider.name} (balance ${fromCentsDisplay(balanceCents)})`,
        );
        return { provider: provider.name, checkoutUrl };
      },
      { projectId, method },
    );
  }
}

/** Cents → "$x.xx" for logs only. */
function fromCentsDisplay(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}
