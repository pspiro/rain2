import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { type Payment, fromCents } from '@rain2/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { EmailService } from '../email/email.service';
import { MetricsService } from '../../telemetry/metrics.service';
import { ProjectService } from '../project/project.service';
import { toPaymentDto } from '../../common/mappers';
import type { ParsedPayment } from './payment.types';

/**
 * Provider-agnostic payment application (§4). Idempotent on provider_event_id:
 * the same confirmed payment is inserted exactly once whether it arrives via a
 * webhook replay or the nightly reconciliation sweep. No status recompute, no
 * allocation — a payment is just a credit on the project.
 */
@Injectable()
export class PaymentService {
  private readonly logger = new Logger(PaymentService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly email: EmailService,
    private readonly metrics: MetricsService,
    private readonly projects: ProjectService,
  ) {}

  async apply(parsed: ParsedPayment): Promise<{ duplicate: boolean }> {
    const project = await this.prisma.project.findUnique({
      where: { id: parsed.projectId },
      include: { freelancer: true, client: true },
    });
    if (!project) {
      this.logger.warn(
        `Payment ${parsed.providerEventId} references unknown project ${parsed.projectId}; ignoring`,
      );
      return { duplicate: false };
    }

    try {
      await this.prisma.payment.create({
        data: {
          projectId: parsed.projectId,
          provider: parsed.provider,
          method: parsed.method,
          amount: fromCents(parsed.amountCents),
          currency: 'USD',
          providerEventId: parsed.providerEventId,
          txHash: parsed.txHash ?? null,
        },
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        // Already ingested (webhook replay or reconciliation overlap) — skip.
        this.metrics.webhooksDuplicate.add(1, { provider: parsed.provider });
        return { duplicate: true };
      }
      throw e;
    }

    const amount = fromCents(parsed.amountCents);
    this.metrics.paymentsProcessed.add(1, { provider: parsed.provider, method: parsed.method });
    this.metrics.paymentsAmount.record(amount, { provider: parsed.provider });

    const balance = fromCents(await this.projects.getBalanceCents(parsed.projectId));
    await Promise.all([
      this.email.sendPaymentReceivedToFreelancer(project.freelancer.email, {
        projectName: project.name,
        amount,
        balance,
      }),
      this.email.sendReceiptToClient(project.client.email, {
        projectName: project.name,
        amount,
        balance,
      }),
    ]);

    return { duplicate: false };
  }

  /** Payments for the calling freelancer, optionally filtered by client/project. */
  async listForFreelancer(
    freelancerId: string,
    filter: { clientId?: string; projectId?: string },
  ): Promise<Payment[]> {
    const rows = await this.prisma.payment.findMany({
      where: {
        project: {
          freelancerId,
          ...(filter.clientId ? { clientId: filter.clientId } : {}),
        },
        ...(filter.projectId ? { projectId: filter.projectId } : {}),
      },
      orderBy: { receivedAt: 'asc' },
    });
    return rows.map(toPaymentDto);
  }
}
