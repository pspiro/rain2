import {
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { CheckoutMethod, CheckoutResponse } from '@rain2/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { ProjectService } from '../project/project.service';
import { StripeProvider } from './providers/stripe.provider';
import { CoinbaseProvider } from './providers/coinbase.provider';
import type { PaymentProviderPort } from './payment.types';
import type { AppConfiguration } from '../../config/configuration';

/**
 * Lazy checkout (§3): creates the Stripe session / Coinbase charge on demand for
 * the project's *current* outstanding balance, with project_id in provider
 * metadata. The project isn't pinned to a provider up front.
 */
@Injectable()
export class CheckoutService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly projects: ProjectService,
    private readonly stripe: StripeProvider,
    private readonly coinbase: CoinbaseProvider,
    private readonly config: ConfigService<AppConfiguration, true>,
  ) {}

  async create(projectId: string, method: CheckoutMethod): Promise<CheckoutResponse> {
    const project = await this.prisma.project.findUnique({ where: { id: projectId } });
    if (!project) throw new NotFoundException('Project not found');

    const balanceCents = await this.projects.getBalanceCents(projectId);
    if (balanceCents <= 0) {
      // State precondition (like /send-invoice's 422), not a schema error.
      throw new UnprocessableEntityException('Project has no outstanding balance to pay');
    }

    const provider: PaymentProviderPort = method === 'card' ? this.stripe : this.coinbase;
    const appBaseUrl = this.config.get('appBaseUrl', { infer: true });

    const checkoutUrl = await provider.createCheckout({
      projectId,
      amountCents: balanceCents,
      successUrl: `${appBaseUrl}/pay/complete`,
      cancelUrl: `${appBaseUrl}/pay/${projectId}`,
    });

    return { provider: provider.name, checkoutUrl };
  }
}
