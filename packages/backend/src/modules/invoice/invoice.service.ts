import {
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Invoice as PInvoice, Project as PProject } from '@prisma/client';
import type { Invoice, LineItem } from '@rain2/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { EmailService } from '../email/email.service';
import { MetricsService } from '../../telemetry/metrics.service';
import { toInvoiceDto } from '../../common/mappers';
import { invoiceTotals } from '../../common/totals';
import { isSendable, SENT } from '../../common/invoice-status';
import type { AppConfiguration } from '../../config/configuration';

/** Invoice rows no longer store freelancer/client — both are reached via project. */
type InvoiceWithProject = PInvoice & { project: PProject };

@Injectable()
export class InvoiceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly email: EmailService,
    private readonly metrics: MetricsService,
    private readonly config: ConfigService<AppConfiguration, true>,
  ) {}

  /** Invoice owned by the freelancer (scoped through its project), with project loaded. */
  private async ownedByFreelancer(freelancerId: string, id: string): Promise<InvoiceWithProject> {
    const invoice = await this.prisma.invoice.findFirst({
      where: { id, project: { freelancerId } },
      include: { project: true },
    });
    if (!invoice) throw new NotFoundException('Invoice not found');
    return invoice;
  }

  async create(
    freelancerId: string,
    input: { projectId: string; invoiceDate: string; lineItems: LineItem[]; taxRate?: number },
  ): Promise<Invoice> {
    const project = await this.prisma.project.findFirst({
      where: { id: input.projectId, freelancerId },
    });
    if (!project) throw new NotFoundException('Project not found');

    const row = await this.prisma.invoice.create({
      data: {
        projectId: project.id,
        status: 'created',
        invoiceDate: new Date(input.invoiceDate),
        taxRate: input.taxRate ?? 0,
        lineItems: input.lineItems as unknown as object[],
      },
    });
    return toInvoiceDto(row, project);
  }

  async get(freelancerId: string, id: string): Promise<Invoice> {
    const invoice = await this.ownedByFreelancer(freelancerId, id);
    return toInvoiceDto(invoice, invoice.project);
  }

  async list(
    freelancerId: string,
    filter: { clientId?: string; projectId?: string },
  ): Promise<Invoice[]> {
    const rows = await this.prisma.invoice.findMany({
      where: {
        project: {
          freelancerId,
          ...(filter.clientId ? { clientId: filter.clientId } : {}),
        },
        ...(filter.projectId ? { projectId: filter.projectId } : {}),
      },
      include: { project: true },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map((r) => toInvoiceDto(r, r.project));
  }

  /** created → sent; emails the project pay-page link. 422 if not `created`. */
  async send(freelancerId: string, invoiceId: string): Promise<Invoice> {
    const invoice = await this.ownedByFreelancer(freelancerId, invoiceId);
    if (!isSendable(invoice.status as Invoice['status'])) {
      throw new UnprocessableEntityException('Invoice is not in `created` status');
    }
    const updated = await this.prisma.invoice.update({
      where: { id: invoice.id },
      data: { status: SENT },
    });
    await this.emailPayLink(updated, invoice.project);
    this.metrics.invoicesSent.add(1);
    return toInvoiceDto(updated, invoice.project);
  }

  /**
   * Edit invoice date / line items / tax rate at any status (incl. after sent and
   * after payments). If already sent, the corrected invoice is auto-re-sent.
   */
  async update(
    freelancerId: string,
    input: { invoiceId: string; invoiceDate?: string; lineItems?: LineItem[]; taxRate?: number },
  ): Promise<Invoice> {
    const invoice = await this.ownedByFreelancer(freelancerId, input.invoiceId);
    const updated = await this.prisma.invoice.update({
      where: { id: invoice.id },
      data: {
        ...(input.invoiceDate ? { invoiceDate: new Date(input.invoiceDate) } : {}),
        ...(input.lineItems ? { lineItems: input.lineItems as unknown as object[] } : {}),
        ...(input.taxRate !== undefined ? { taxRate: input.taxRate } : {}),
      },
    });
    if (updated.status === SENT) {
      await this.emailPayLink(updated, invoice.project);
    }
    return toInvoiceDto(updated, invoice.project);
  }

  private async emailPayLink(invoice: PInvoice, project: PProject): Promise<void> {
    const client = await this.prisma.client.findUnique({ where: { id: project.clientId } });
    if (!client) return;
    const { total } = invoiceTotals(
      invoice.lineItems as unknown as LineItem[],
      Number(invoice.taxRate),
    );
    const appBaseUrl = this.config.get('appBaseUrl', { infer: true });
    await this.email.sendInvoiceLink(client.email, {
      projectName: project.name,
      payUrl: `${appBaseUrl}/pay/${project.id}`,
      total,
    });
  }
}
