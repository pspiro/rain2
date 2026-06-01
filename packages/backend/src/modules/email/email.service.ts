import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SESClient, SendEmailCommand } from '@aws-sdk/client-ses';
import { MetricsService } from '../../telemetry/metrics.service';
import { withSpan } from '../../telemetry/with-span';
import type { AppConfiguration } from '../../config/configuration';

type MailKind = 'invoice_link' | 'payment_received' | 'client_receipt';

interface Mail {
  to: string;
  subject: string;
  body: string;
  kind: MailKind;
}

/**
 * Transactional email via SES. Three messages exist: invoice link, freelancer
 * payment notice, client receipt. In dev mode (no real SES), emails are logged
 * rather than sent so the app is fully runnable offline.
 *
 * NOTE (open question N8): bounce/complaint handling and SES-sandbox setup are
 * not implemented — deferred. See IMPLEMENTATION_NOTES.md.
 */
@Injectable()
export class EmailService {
  private readonly logger = new Logger(EmailService.name);
  private readonly ses?: SESClient;
  private readonly from: string;
  private readonly devMode: boolean;

  constructor(
    private readonly config: ConfigService<AppConfiguration, true>,
    private readonly metrics: MetricsService,
  ) {
    this.from = this.config.get('sesFromEmail', { infer: true });
    this.devMode = this.config.get('devMode', { infer: true });
    if (!this.devMode) {
      this.ses = new SESClient({});
    }
  }

  private async send(mail: Mail): Promise<void> {
    if (this.devMode || !this.ses) {
      this.logger.log(`[DEV EMAIL] kind=${mail.kind} to=${mail.to} subject="${mail.subject}"\n${mail.body}`);
      this.metrics.emailsSent.add(1, { kind: mail.kind, mode: 'dev' });
      return;
    }
    try {
      await withSpan(
        'email.send',
        () =>
          this.ses!.send(
            new SendEmailCommand({
              Source: this.from,
              Destination: { ToAddresses: [mail.to] },
              Message: {
                Subject: { Data: mail.subject },
                Body: { Text: { Data: mail.body } },
              },
            }),
          ),
        { kind: mail.kind },
      );
      this.metrics.emailsSent.add(1, { kind: mail.kind });
      this.logger.log(`Sent ${mail.kind} email to ${mail.to}`);
    } catch (err) {
      // Count + log, then rethrow so callers apply their own best-effort policy
      // (invoice send blocks on it; payment notifications swallow it).
      this.metrics.emailsFailed.add(1, { kind: mail.kind });
      this.logger.error(
        `Failed to send ${mail.kind} email to ${mail.to}`,
        err instanceof Error ? err.stack : String(err),
      );
      throw err;
    }
  }

  private money(n: number): string {
    return `$${n.toFixed(2)}`;
  }

  async sendInvoiceLink(
    to: string,
    args: { projectName: string; payUrl: string; total: number },
  ): Promise<void> {
    await this.send({
      to,
      kind: 'invoice_link',
      subject: `Invoice for ${args.projectName}`,
      body:
        `You have a new invoice for "${args.projectName}" totalling ${this.money(args.total)}.\n\n` +
        `View and pay the project balance here:\n${args.payUrl}\n`,
    });
  }

  async sendPaymentReceivedToFreelancer(
    to: string,
    args: { projectName: string; amount: number; balance: number },
  ): Promise<void> {
    await this.send({
      to,
      kind: 'payment_received',
      subject: `Payment received — ${args.projectName}`,
      body:
        `A payment of ${this.money(args.amount)} was received for "${args.projectName}".\n` +
        `The project balance is now ${this.money(args.balance)}.\n`,
    });
  }

  async sendReceiptToClient(
    to: string,
    args: { projectName: string; amount: number; balance: number },
  ): Promise<void> {
    await this.send({
      to,
      kind: 'client_receipt',
      subject: `Payment received — ${args.projectName}`,
      body:
        `Thank you. We received your payment of ${this.money(args.amount)} for "${args.projectName}".\n` +
        `The remaining balance is ${this.money(args.balance)}.\n`,
    });
  }
}
