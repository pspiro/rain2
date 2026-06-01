import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import type { Invoice as PInvoice, Payment as PPayment, Project as PProject } from '@prisma/client';
import type {
  Project,
  ProjectDetail,
  ProjectSummary,
  ProjectPaySummary,
  ClientProjectDetail,
} from '@rain2/shared';
import { fromCents } from '@rain2/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { toProjectDto, toInvoiceDto, toPaymentDto } from '../../common/mappers';
import { buildLedger, computeBalanceCents } from '../../common/ledger';
import { withSpan } from '../../telemetry/with-span';

@Injectable()
export class ProjectService {
  private readonly logger = new Logger(ProjectService.name);

  constructor(private readonly prisma: PrismaService) {}

  // -- helpers --------------------------------------------------------------

  private async sentInvoices(projectId: string): Promise<PInvoice[]> {
    return this.prisma.invoice.findMany({ where: { projectId, status: 'sent' } });
  }

  private async payments(projectId: string): Promise<PPayment[]> {
    return this.prisma.payment.findMany({ where: { projectId } });
  }

  /** Σ(sent invoice totals) − Σ(payments), in cents. */
  async getBalanceCents(projectId: string): Promise<number> {
    const [invoices, payments] = await Promise.all([
      this.sentInvoices(projectId),
      this.payments(projectId),
    ]);
    return computeBalanceCents(invoices, payments);
  }

  /** Project owned by this freelancer, or 404. */
  private async ownedByFreelancer(freelancerId: string, id: string): Promise<PProject> {
    const project = await this.prisma.project.findFirst({ where: { id, freelancerId } });
    if (!project) {
      this.logger.warn(`Project ${id} not found for freelancer ${freelancerId}`);
      throw new NotFoundException('Project not found');
    }
    return project;
  }

  // -- freelancer endpoints -------------------------------------------------

  async create(
    freelancerId: string,
    input: {
      clientId: string;
      name: string;
      description?: string;
      dateStarted?: string;
      estimatedAmount?: number;
      notToExceedAmount?: number;
    },
  ): Promise<Project> {
    return withSpan(
      'project.create',
      async () => {
        // The client must belong to the calling freelancer.
        const client = await this.prisma.client.findFirst({
          where: { id: input.clientId, freelancerId },
        });
        if (!client) {
          this.logger.warn(
            `create-project: client ${input.clientId} not found for freelancer ${freelancerId}`,
          );
          throw new NotFoundException('Client not found');
        }

        const row = await this.prisma.project.create({
          data: {
            freelancerId,
            clientId: input.clientId,
            name: input.name,
            description: input.description ?? null,
            dateStarted: input.dateStarted ? new Date(input.dateStarted) : null,
            estimatedAmount: input.estimatedAmount ?? null,
            notToExceedAmount: input.notToExceedAmount ?? null,
          },
        });
        this.logger.log(`Project created: ${row.id} (client ${input.clientId})`);
        return toProjectDto(row, 0);
      },
      { freelancerId, clientId: input.clientId },
    );
  }

  async listForFreelancer(freelancerId: string, clientId?: string): Promise<Project[]> {
    const projects = await this.prisma.project.findMany({
      where: { freelancerId, ...(clientId ? { clientId } : {}) },
      orderBy: { createdAt: 'asc' },
    });
    if (projects.length === 0) return [];

    const ids = projects.map((p) => p.id);
    const [invoices, payments] = await Promise.all([
      this.prisma.invoice.findMany({ where: { projectId: { in: ids }, status: 'sent' } }),
      this.prisma.payment.findMany({ where: { projectId: { in: ids } } }),
    ]);

    const invByProject = groupBy(invoices, (i) => i.projectId);
    const payByProject = groupBy(payments, (p) => p.projectId);

    return projects.map((p) =>
      toProjectDto(p, computeBalanceCents(invByProject[p.id] ?? [], payByProject[p.id] ?? [])),
    );
  }

  async getForFreelancer(freelancerId: string, id: string): Promise<ProjectDetail> {
    const project = await this.ownedByFreelancer(freelancerId, id);
    const [invoices, payments] = await Promise.all([
      this.sentInvoices(id),
      this.payments(id),
    ]);
    const { transactions, balanceCents } = buildLedger(invoices, payments);
    return { ...toProjectDto(project, balanceCents), transactions };
  }

  // -- public pay page ------------------------------------------------------

  async getPaySummary(id: string): Promise<ProjectPaySummary> {
    return withSpan(
      'project.getPaySummary',
      async () => {
        const project = await this.prisma.project.findUnique({ where: { id } });
        if (!project) {
          this.logger.warn(`get-pay-summary: project ${id} not found`);
          throw new NotFoundException('Project not found');
        }
        const balanceCents = await this.getBalanceCents(id);
        return { id: project.id, name: project.name, amountOwed: fromCents(balanceCents) };
      },
      { projectId: id },
    );
  }

  // -- client portal --------------------------------------------------------

  async listForClient(clientId: string): Promise<ProjectSummary[]> {
    const projects = await this.prisma.project.findMany({
      where: { clientId },
      orderBy: { createdAt: 'asc' },
    });
    return projects.map((p) => ({ id: p.id, name: p.name }));
  }

  async getForClient(clientId: string, id: string): Promise<ClientProjectDetail> {
    const project = await this.prisma.project.findFirst({ where: { id, clientId } });
    if (!project) throw new NotFoundException('Project not found');

    const [allInvoices, payments] = await Promise.all([
      this.prisma.invoice.findMany({ where: { projectId: id }, orderBy: { invoiceDate: 'asc' } }),
      this.prisma.payment.findMany({ where: { projectId: id }, orderBy: { receivedAt: 'asc' } }),
    ]);
    const sent = allInvoices.filter((i) => i.status === 'sent');
    const balanceCents = computeBalanceCents(sent, payments);

    return {
      ...toProjectDto(project, balanceCents),
      invoices: allInvoices.map((i) => toInvoiceDto(i, project)),
      payments: payments.map(toPaymentDto),
    };
  }
}

function groupBy<T>(items: T[], key: (t: T) => string): Record<string, T[]> {
  const out: Record<string, T[]> = {};
  for (const item of items) {
    const k = key(item);
    (out[k] ??= []).push(item);
  }
  return out;
}
