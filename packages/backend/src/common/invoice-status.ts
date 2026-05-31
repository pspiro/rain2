import type { InvoiceStatus } from '@rain2/shared';

/**
 * The invoice has exactly two delivery states and one transition: created → sent.
 * Payments never touch status. These pure helpers are unit-tested directly.
 */
export const isSendable = (status: InvoiceStatus): boolean => status === 'created';

/** The status produced by /send-invoice. */
export const SENT: InvoiceStatus = 'sent';
export const CREATED: InvoiceStatus = 'created';
