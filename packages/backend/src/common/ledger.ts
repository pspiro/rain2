import type { Invoice as PInvoice, Payment as PPayment } from '@prisma/client';
import { type LedgerEntry, fromCents } from '@rain2/shared';
import { invoiceTotals } from './totals';
import { parseLineItems } from './mappers';

/** total cents of one invoice (computed from its line items + tax). */
function invoiceTotalCents(inv: PInvoice): number {
  return invoiceTotals(parseLineItems(inv.lineItems), Number(inv.taxRate)).totalCents;
}

/** Σ(sent invoice totals) − Σ(payments), in integer cents. */
export function computeBalanceCents(
  sentInvoices: PInvoice[],
  payments: PPayment[],
): number {
  const charges = sentInvoices.reduce((sum, inv) => sum + invoiceTotalCents(inv), 0);
  const credits = payments.reduce((sum, p) => sum + Math.round(Number(p.amount) * 100), 0);
  return charges - credits;
}

interface Sortable {
  entry: LedgerEntry;
  sortDay: string; // YYYY-MM-DD
  order: number; // 0 = invoice, 1 = payment (invoices first on a tie)
  ts: number; // underlying timestamp epoch ms
  id: string;
}

/**
 * Build the credit-card-style project ledger from its *sent* invoices and
 * payments. The ledger has NO per-line running balance (§4) — only the single
 * project balance is returned alongside.
 *
 * Sort: ascending by date; on the same date invoices (charges) sort before
 * payments (credits); then by underlying timestamp; then by id.
 */
export function buildLedger(
  sentInvoices: PInvoice[],
  payments: PPayment[],
): { transactions: LedgerEntry[]; balanceCents: number } {
  const rows: Sortable[] = [];

  for (const inv of sentInvoices) {
    const items = parseLineItems(inv.lineItems);
    const totalCents = invoiceTotals(items, Number(inv.taxRate)).totalCents;
    rows.push({
      entry: {
        type: 'invoice',
        refId: inv.id,
        date: inv.invoiceDate.toISOString().slice(0, 10),
        description: items[0]?.description,
        amount: fromCents(totalCents),
      },
      sortDay: inv.invoiceDate.toISOString().slice(0, 10),
      order: 0,
      ts: inv.createdAt.getTime(),
      id: inv.id,
    });
  }

  for (const pay of payments) {
    const cents = Math.round(Number(pay.amount) * 100);
    rows.push({
      entry: {
        type: 'payment',
        refId: pay.id,
        date: pay.receivedAt.toISOString().slice(0, 10),
        description: `${pay.method} via ${pay.provider}`,
        amount: fromCents(-cents),
      },
      sortDay: pay.receivedAt.toISOString().slice(0, 10),
      order: 1,
      ts: pay.receivedAt.getTime(),
      id: pay.id,
    });
  }

  rows.sort((a, b) => {
    if (a.sortDay !== b.sortDay) return a.sortDay < b.sortDay ? -1 : 1;
    if (a.order !== b.order) return a.order - b.order;
    if (a.ts !== b.ts) return a.ts - b.ts;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });

  const balanceCents = computeBalanceCents(sentInvoices, payments);
  return { transactions: rows.map((r) => r.entry), balanceCents };
}
