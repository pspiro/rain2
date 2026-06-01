import { randomUUID } from 'node:crypto';
import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { type Payment, type PaymentMethod, fromCents } from '@rain2/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { EmailService } from '../email/email.service';
import { MetricsService } from '../../telemetry/metrics.service';
import { ProjectService } from '../project/project.service';
import { toPaymentDto } from '../../common/mappers';
import { isUniqueViolation } from '../../common/prisma-errors';
import { withSpan } from '../../telemetry/with-span';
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
    return withSpan(
      'payment.apply',
      async () => {
        const project = await this.prisma.project.findUnique({
          where: { id: parsed.projectId },
          include: { freelancer: true, client: true },
        });
        if (!project) {
          // Unattributable (bad/missing metadata). Retrying can't fix it, so we
          // treat it as handled (not a duplicate) and let the webhook 200 —
          // avoids a pointless provider retry storm.
          this.logger.error(
            `Payment ${parsed.providerEventId} references unknown project ${parsed.projectId}; acked without applying`,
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
          // Idempotency: UNIQUE(providerEventId) catches webhook replays AND the
          // race where reconciliation and a webhook insert the same event at once.
          if (isUniqueViolation(e)) {
            this.metrics.webhooksDuplicate.add(1, { provider: parsed.provider });
            this.logger.log(`Duplicate payment event ${parsed.providerEventId} skipped`);
            return { duplicate: true };
          }
          throw e;
        }

        const amount = fromCents(parsed.amountCents);
        this.metrics.paymentsProcessed.add(1, { provider: parsed.provider, method: parsed.method });
        this.metrics.paymentsAmount.record(amount, { provider: parsed.provider });
        this.logger.log(
          `Payment applied: project ${parsed.projectId} +${amount} via ${parsed.provider}/${parsed.method} (${parsed.providerEventId})`,
        );

        await this.notify(project, amount);
        return { duplicate: false };
      },
      { provider: parsed.provider, method: parsed.method, projectId: parsed.projectId },
    );
  }

  /**
   * Payment-received notifications, best-effort. The payment is already committed,
   * so a mail failure must NOT throw out of apply() — that would 500 the webhook
   * and trigger a provider replay that the idempotency guard then skips, meaning
   * the emails would never be retried anyway. Log and move on.
   */
  private async notify(
    project: { id: string; name: string; freelancer: { email: string }; client: { email: string } },
    amount: number,
  ): Promise<void> {
    try {
      const balance = fromCents(await this.projects.getBalanceCents(project.id));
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
    } catch (err) {
      this.logger.error(
        `Payment-received notifications failed for project ${project.id} (payment already recorded)`,
        err instanceof Error ? err.stack : String(err),
      );
    }
  }

  /** Payments for the calling freelancer, optionally filtered by client/project. */
  /**
   * Freelancer records an offline payment by hand. Stored in the same payment
   * table as webhook payments, so it credits the project balance identically.
   * provider='manual'; providerEventId is a synthetic unique id.
   */
  async createManual(
    freelancerId: string,
    input: { projectId: string; amount: number; method?: PaymentMethod; receivedAt?: string },
  ): Promise<Payment> {
    return withSpan(
      'payment.createManual',
      async () => {
        const project = await this.prisma.project.findFirst({
          where: { id: input.projectId, freelancerId },
        });
        if (!project) {
          this.logger.warn(
            `create-payment: project ${input.projectId} not found for freelancer ${freelancerId}`,
          );
          throw new NotFoundException('Project not found');
        }

        const row = await this.prisma.payment.create({
          data: {
            projectId: input.projectId,
            provider: 'manual',
            method: input.method ?? 'manual',
            amount: input.amount,
            currency: 'USD',
            providerEventId: `manual:${randomUUID()}`,
            receivedAt: input.receivedAt ? new Date(input.receivedAt) : undefined,
          },
        });
        this.metrics.paymentsProcessed.add(1, { provider: 'manual', method: input.method ?? 'manual' });
        this.metrics.paymentsAmount.record(input.amount, { provider: 'manual' });
        this.logger.log(`Manual payment recorded: project ${input.projectId} +${input.amount}`);
        return toPaymentDto(row);
      },
      { freelancerId, projectId: input.projectId },
    );
  }

  /** Single payment, scoped to the calling freelancer (via project), or 404. */
  async getForFreelancer(freelancerId: string, id: string): Promise<Payment> {
    const row = await this.prisma.payment.findFirst({
      where: { id, project: { freelancerId } },
    });
    if (!row) throw new NotFoundException('Payment not found');
    return toPaymentDto(row);
  }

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
