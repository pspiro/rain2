import {
  Injectable,
  Logger,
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
import { withSpan } from '../../telemetry/with-span';
import type { AppConfiguration } from '../../config/configuration';

/** Invoice rows no longer store freelancer/client — both are reached via project. */
type InvoiceWithProject = PInvoice & { project: PProject };

@Injectable()
export class InvoiceService {
  private readonly logger = new Logger(InvoiceService.name);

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
    if (!invoice) {
      this.logger.warn(`Invoice ${id} not found for freelancer ${freelancerId}`);
      throw new NotFoundException('Invoice not found');
    }
    return invoice;
  }

  async create(
    freelancerId: string,
    input: { projectId: string; invoiceDate: string; lineItems: LineItem[]; taxRate?: number },
  ): Promise<Invoice> {
    return withSpan(
      'invoice.create',
      async () => {
        const project = await this.prisma.project.findFirst({
          where: { id: input.projectId, freelancerId },
        });
        if (!project) {
          this.logger.warn(
            `create-invoice: project ${input.projectId} not found for freelancer ${freelancerId}`,
          );
          throw new NotFoundException('Project not found');
        }

        const row = await this.prisma.invoice.create({
          data: {
            projectId: project.id,
            status: 'created',
            invoiceDate: new Date(input.invoiceDate),
            taxRate: input.taxRate ?? 0,
            lineItems: input.lineItems as unknown as object[],
          },
        });
        this.metrics.invoicesCreated.add(1);
        this.logger.log(`Invoice created: ${row.id} (project ${project.id})`);
        return toInvoiceDto(row, project);
      },
      { freelancerId, projectId: input.projectId },
    );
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
    return withSpan(
      'invoice.send',
      async () => {
        const invoice = await this.ownedByFreelancer(freelancerId, invoiceId);
        if (!isSendable(invoice.status as Invoice['status'])) {
          this.logger.warn(`send-invoice rejected: ${invoice.id} is ${invoice.status}, not 'created'`);
          throw new UnprocessableEntityException('Invoice is not in `created` status');
        }

        // Email BEFORE flipping status: if SES fails the invoice stays `created`
        // and is safely resendable, rather than being marked `sent` with no email
        // delivered (and then un-resendable via /send-invoice, which 422s on sent).
        await this.emailPayLink(invoice, invoice.project);

        const updated = await this.prisma.invoice.update({
          where: { id: invoice.id },
          data: { status: SENT },
        });
        this.metrics.invoicesSent.add(1);
        this.logger.log(`Invoice sent: ${updated.id} (project ${invoice.project.id})`);
        return toInvoiceDto(updated, invoice.project);
      },
      { freelancerId, invoiceId },
    );
  }

  /**
   * Edit invoice date / line items / tax rate at any status (incl. after sent and
   * after payments). If already sent, the corrected invoice is auto-re-sent.
   */
  async update(
    freelancerId: string,
    input: { invoiceId: string; invoiceDate?: string; lineItems?: LineItem[]; taxRate?: number },
  ): Promise<Invoice> {
    return withSpan(
      'invoice.update',
      async () => {
        const invoice = await this.ownedByFreelancer(freelancerId, input.invoiceId);
        const updated = await this.prisma.invoice.update({
          where: { id: invoice.id },
          data: {
            ...(input.invoiceDate ? { invoiceDate: new Date(input.invoiceDate) } : {}),
            ...(input.lineItems ? { lineItems: input.lineItems as unknown as object[] } : {}),
            ...(input.taxRate !== undefined ? { taxRate: input.taxRate } : {}),
          },
        });
        this.logger.log(`Invoice updated: ${updated.id}`);

        // Auto-re-send is best-effort: the edit is already persisted, so a mail
        // failure must not roll it back (or fail the request). Log and continue.
        if (updated.status === SENT) {
          try {
            await this.emailPayLink(updated, invoice.project);
          } catch (err) {
            this.logger.error(
              `Auto-resend failed for invoice ${updated.id}; the edit was saved`,
              err instanceof Error ? err.stack : String(err),
            );
          }
        }
        return toInvoiceDto(updated, invoice.project);
      },
      { freelancerId, invoiceId: input.invoiceId },
    );
  }

  private async emailPayLink(invoice: PInvoice, project: PProject): Promise<void> {
    const client = await this.prisma.client.findUnique({ where: { id: project.clientId } });
    if (!client) {
      // A project always has a client; a missing one means data corruption.
      this.logger.error(`Cannot email pay link: client ${project.clientId} missing for project ${project.id}`);
      return;
    }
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
