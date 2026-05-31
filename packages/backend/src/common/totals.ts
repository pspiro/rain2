import {
  type LineItem,
  computeSubtotalCents,
  computeTotalCents,
  fromCents,
} from '@rain2/shared';

export interface InvoiceTotals {
  subtotalCents: number;
  totalCents: number;
  subtotal: number;
  total: number;
}

/**
 * Invoice totals, computed (never stored):
 *   subtotal = Σ(hours × rate)
 *   total    = round_half_up(subtotal × (1 + taxRate), 2)
 * All arithmetic in integer cents to stay decimal-safe.
 */
export function invoiceTotals(lineItems: LineItem[], taxRate: number): InvoiceTotals {
  const subtotalCents = computeSubtotalCents(lineItems);
  const totalCents = computeTotalCents(subtotalCents, taxRate);
  return {
    subtotalCents,
    totalCents,
    subtotal: fromCents(subtotalCents),
    total: fromCents(totalCents),
  };
}
