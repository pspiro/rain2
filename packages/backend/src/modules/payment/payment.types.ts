import type { PaymentMethod, PaymentProvider } from '@rain2/shared';

/** Normalised payment extracted from a provider webhook or list API. */
export interface ParsedPayment {
  provider: PaymentProvider;
  method: PaymentMethod;
  /** Stable id used for idempotent ingest (session id / charge code). */
  providerEventId: string;
  projectId: string;
  amountCents: number;
  txHash?: string | null;
}

export interface CheckoutArgs {
  projectId: string;
  amountCents: number;
  successUrl: string;
  cancelUrl: string;
}

export interface PaymentProviderPort {
  readonly name: PaymentProvider;
  /** Create a hosted checkout; returns the URL to redirect the client to. */
  createCheckout(args: CheckoutArgs): Promise<string>;
  /** Verify signature + parse; returns the payment, or null if not a payment event. Throws on bad signature. */
  parseWebhook(rawBody: string, signature: string | undefined): ParsedPayment | null;
  /** List confirmed payments since `since` (reconciliation sweep). */
  listRecentPayments(since: Date): Promise<ParsedPayment[]>;
}
