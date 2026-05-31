import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SESClient, SendEmailCommand } from '@aws-sdk/client-ses';
import type { AppConfiguration } from '../../config/configuration';

interface Mail {
  to: string;
  subject: string;
  body: string;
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

  constructor(private readonly config: ConfigService<AppConfiguration, true>) {
    this.from = this.config.get('sesFromEmail', { infer: true });
    this.devMode = this.config.get('devMode', { infer: true });
    if (!this.devMode) {
      this.ses = new SESClient({});
    }
  }

  private async send(mail: Mail): Promise<void> {
    if (this.devMode || !this.ses) {
      this.logger.log(`[DEV EMAIL] to=${mail.to} subject="${mail.subject}"\n${mail.body}`);
      return;
    }
    await this.ses.send(
      new SendEmailCommand({
        Source: this.from,
        Destination: { ToAddresses: [mail.to] },
        Message: {
          Subject: { Data: mail.subject },
          Body: { Text: { Data: mail.body } },
        },
      }),
    );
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
      subject: `Payment received — ${args.projectName}`,
      body:
        `Thank you. We received your payment of ${this.money(args.amount)} for "${args.projectName}".\n` +
        `The remaining balance is ${this.money(args.balance)}.\n`,
    });
  }
}
