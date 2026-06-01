import { z } from 'zod';

/**
 * Shared Zod schemas — the single source of truth for every request/response DTO.
 * Backend (nestjs-zod) and frontend both import these. TS types come from z.infer;
 * never hand-write a DTO type.
 *
 * Reconciled field-for-field to openapi.yaml (the contract) and system-design §4–5.
 */

// ---------------------------------------------------------------------------
// Primitives
// ---------------------------------------------------------------------------

/** A non-negative monetary amount in dollars (two decimal places on the wire). */
export const MoneySchema = z.number().nonnegative();

/** A signed monetary amount (ledger entry amounts and balances can go negative). */
export const SignedMoneySchema = z.number();

/** A calendar date in YYYY-MM-DD form. */
export const DateOnlySchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'must be an ISO date (YYYY-MM-DD)');

export const UuidSchema = z.string().uuid();

// ---------------------------------------------------------------------------
// Enums
// ---------------------------------------------------------------------------

export const InvoiceStatusSchema = z.enum(['created', 'sent']);
export type InvoiceStatus = z.infer<typeof InvoiceStatusSchema>;

// 'manual' = a payment the freelancer recorded by hand (made offline, outside
// Stripe/Coinbase). It still credits the project balance like any other payment.
export const PaymentProviderSchema = z.enum(['stripe', 'coinbase', 'manual']);
export type PaymentProvider = z.infer<typeof PaymentProviderSchema>;

export const PaymentMethodSchema = z.enum(['card', 'crypto', 'manual']);
export type PaymentMethod = z.infer<typeof PaymentMethodSchema>;

/**
 * Checkout method chosen by the client on the pay page. Only the online methods —
 * 'manual' is never a client checkout choice (it's freelancer-entered).
 */
export const CheckoutMethodSchema = z.enum(['card', 'crypto']);
export type CheckoutMethod = z.infer<typeof CheckoutMethodSchema>;

// ---------------------------------------------------------------------------
// Line items
// ---------------------------------------------------------------------------

export const LineItemSchema = z.object({
  date: DateOnlySchema,
  description: z.string().min(1),
  hours: z.number().nonnegative(),
  rate: MoneySchema,
});
export type LineItem = z.infer<typeof LineItemSchema>;

// ---------------------------------------------------------------------------
// Entity DTOs (responses)
// ---------------------------------------------------------------------------

export const FreelancerSchema = z.object({
  id: UuidSchema,
  name: z.string(),
  email: z.string().email(),
  createdAt: z.string().datetime(),
});
export type Freelancer = z.infer<typeof FreelancerSchema>;

export const ClientSchema = z.object({
  id: UuidSchema,
  freelancerId: UuidSchema,
  name: z.string(),
  email: z.string().email(),
  createdAt: z.string().datetime(),
});
export type Client = z.infer<typeof ClientSchema>;

export const ProjectSchema = z.object({
  id: UuidSchema,
  freelancerId: UuidSchema,
  clientId: UuidSchema,
  name: z.string(),
  description: z.string().nullable().optional(),
  dateStarted: DateOnlySchema.nullable().optional(),
  estimatedAmount: MoneySchema.nullable().optional(),
  notToExceedAmount: MoneySchema.nullable().optional(),
  /** Computed: Σ(sent invoice totals) − Σ(payments). Negative = client credit. */
  balance: SignedMoneySchema,
  createdAt: z.string().datetime(),
});
export type Project = z.infer<typeof ProjectSchema>;

export const InvoiceSchema = z.object({
  id: UuidSchema,
  freelancerId: UuidSchema,
  projectId: UuidSchema,
  clientId: UuidSchema,
  invoiceDate: DateOnlySchema,
  lineItems: z.array(LineItemSchema).min(1),
  taxRate: z.number().nonnegative(),
  status: InvoiceStatusSchema,
  /** Computed Σ(hours × rate). */
  subtotal: MoneySchema,
  /** Computed subtotal × (1 + taxRate). */
  total: MoneySchema,
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type Invoice = z.infer<typeof InvoiceSchema>;

export const PaymentSchema = z.object({
  id: UuidSchema,
  projectId: UuidSchema,
  provider: PaymentProviderSchema,
  method: PaymentMethodSchema,
  amount: MoneySchema,
  currency: z.string(),
  providerEventId: z.string(),
  txHash: z.string().nullable().optional(),
  receivedAt: z.string().datetime(),
});
export type Payment = z.infer<typeof PaymentSchema>;

/**
 * One line in the project's credit-card-style statement. The ledger carries NO
 * per-line running balance — only the single project balance is reported (§4).
 */
export const LedgerEntrySchema = z.object({
  type: z.enum(['invoice', 'payment']),
  refId: UuidSchema,
  date: DateOnlySchema,
  description: z.string().optional(),
  /** Charge (positive, sent invoice) or credit (negative, payment). */
  amount: SignedMoneySchema,
});
export type LedgerEntry = z.infer<typeof LedgerEntrySchema>;

export const ProjectDetailSchema = ProjectSchema.extend({
  /** Chronological ledger of sent invoices (charges) and payments (credits). */
  transactions: z.array(LedgerEntrySchema),
});
export type ProjectDetail = z.infer<typeof ProjectDetailSchema>;

export const ProjectSummarySchema = z.object({
  id: UuidSchema,
  name: z.string(),
});
export type ProjectSummary = z.infer<typeof ProjectSummarySchema>;

export const ProjectPaySummarySchema = z.object({
  id: UuidSchema,
  name: z.string(),
  amountOwed: SignedMoneySchema,
});
export type ProjectPaySummary = z.infer<typeof ProjectPaySummarySchema>;

export const ClientProjectDetailSchema = ProjectSchema.extend({
  invoices: z.array(InvoiceSchema),
  payments: z.array(PaymentSchema),
});
export type ClientProjectDetail = z.infer<typeof ClientProjectDetailSchema>;

// ---------------------------------------------------------------------------
// Request DTOs
// ---------------------------------------------------------------------------

export const CreateFreelancerRequestSchema = z.object({
  name: z.string().min(1),
  email: z.string().email(),
});
export type CreateFreelancerRequest = z.infer<typeof CreateFreelancerRequestSchema>;

/** Freelancer fields plus the one-time API key (flat, per openapi allOf). */
export const CreateFreelancerResponseSchema = FreelancerSchema.extend({
  apiKey: z.string(),
});
export type CreateFreelancerResponse = z.infer<typeof CreateFreelancerResponseSchema>;

export const CreateClientRequestSchema = z.object({
  name: z.string().min(1),
  email: z.string().email(),
});
export type CreateClientRequest = z.infer<typeof CreateClientRequestSchema>;

export const CreateClientResponseSchema = ClientSchema.extend({
  apiKey: z.string(),
});
export type CreateClientResponse = z.infer<typeof CreateClientResponseSchema>;

export const CreateProjectRequestSchema = z.object({
  clientId: UuidSchema,
  name: z.string().min(1),
  description: z.string().optional(),
  dateStarted: DateOnlySchema.optional(),
  estimatedAmount: MoneySchema.optional(),
  notToExceedAmount: MoneySchema.optional(),
});
export type CreateProjectRequest = z.infer<typeof CreateProjectRequestSchema>;

export const CreateInvoiceRequestSchema = z.object({
  projectId: UuidSchema,
  invoiceDate: DateOnlySchema,
  lineItems: z.array(LineItemSchema).min(1),
  taxRate: z.number().nonnegative().optional(),
});
export type CreateInvoiceRequest = z.infer<typeof CreateInvoiceRequestSchema>;

export const UpdateInvoiceRequestSchema = z.object({
  invoiceId: UuidSchema,
  invoiceDate: DateOnlySchema.optional(),
  lineItems: z.array(LineItemSchema).min(1).optional(),
  taxRate: z.number().nonnegative().optional(),
});
export type UpdateInvoiceRequest = z.infer<typeof UpdateInvoiceRequestSchema>;

export const SendInvoiceRequestSchema = z.object({
  invoiceId: UuidSchema,
});
export type SendInvoiceRequest = z.infer<typeof SendInvoiceRequestSchema>;

export const CheckoutRequestSchema = z.object({
  projectId: UuidSchema,
  method: CheckoutMethodSchema,
});
export type CheckoutRequest = z.infer<typeof CheckoutRequestSchema>;

/**
 * Freelancer records a payment made offline (cash, bank transfer, etc.) against a
 * project. It credits the project balance exactly like a Stripe/Coinbase payment.
 */
export const CreatePaymentRequestSchema = z.object({
  projectId: UuidSchema,
  amount: z.number().positive(),
  /** Defaults to 'manual' on the server. */
  method: PaymentMethodSchema.optional(),
  /** Date the payment was received (YYYY-MM-DD). Defaults to now. */
  receivedAt: DateOnlySchema.optional(),
});
export type CreatePaymentRequest = z.infer<typeof CreatePaymentRequestSchema>;

export const CheckoutResponseSchema = z.object({
  provider: PaymentProviderSchema,
  checkoutUrl: z.string().url(),
});
export type CheckoutResponse = z.infer<typeof CheckoutResponseSchema>;

export const WebhookAckSchema = z.object({
  received: z.boolean(),
});
export type WebhookAck = z.infer<typeof WebhookAckSchema>;

// ---------------------------------------------------------------------------
// Query DTOs
// ---------------------------------------------------------------------------

export const ClientProjectFilterQuerySchema = z.object({
  clientId: UuidSchema.optional(),
  projectId: UuidSchema.optional(),
});
export type ClientProjectFilterQuery = z.infer<typeof ClientProjectFilterQuerySchema>;

export const ClientFilterQuerySchema = z.object({
  clientId: UuidSchema.optional(),
});
export type ClientFilterQuery = z.infer<typeof ClientFilterQuerySchema>;

// ---------------------------------------------------------------------------
// Error envelope
// ---------------------------------------------------------------------------

export const ErrorResponseSchema = z.object({
  statusCode: z.number(),
  message: z.union([z.string(), z.array(z.string())]),
  error: z.string().optional(),
});
export type ErrorResponse = z.infer<typeof ErrorResponseSchema>;
