import type { Invoice as PInvoice, Payment as PPayment } from '@prisma/client';
import { buildLedger, computeBalanceCents } from '../../src/common/ledger';

// Minimal Prisma-row fakes (only the fields the ledger reads).
function inv(args: { id: string; invoiceDate: Date }): PInvoice {
  return {
    id: args.id,
    invoiceDate: args.invoiceDate,
    createdAt: args.invoiceDate,
    status: 'sent',
    taxRate: 0,
    lineItems: [{ date: '2026-01-01', description: 'x', hours: 1, rate: 100 }],
  } as unknown as PInvoice;
}
function pay(args: { id: string; amount: number; receivedAt: Date }): PPayment {
  return {
    id: args.id,
    amount: args.amount,
    receivedAt: args.receivedAt,
    provider: 'stripe',
    method: 'card',
    currency: 'USD',
  } as unknown as PPayment;
}

describe('project ledger & balance', () => {
  it('balance = Σ sent invoice totals − Σ payments', () => {
    const invoices = [inv({ id: 'i1', invoiceDate: new Date('2026-04-01') })]; // 100
    const payments = [pay({ id: 'p1', amount: 30, receivedAt: new Date('2026-04-05') })];
    expect(computeBalanceCents(invoices, payments)).toBe(7000); // 100 - 30 = 70.00
  });

  it('overpayment yields a negative (credit) balance', () => {
    const invoices = [inv({ id: 'i1', invoiceDate: new Date('2026-04-01') })]; // 100
    const payments = [pay({ id: 'p1', amount: 150, receivedAt: new Date('2026-04-05') })];
    expect(computeBalanceCents(invoices, payments)).toBe(-5000);
  });

  it('orders invoices before payments on the same date; no running balance field', () => {
    const invoices = [inv({ id: 'i1', invoiceDate: new Date('2026-04-01') })];
    const payments = [pay({ id: 'p1', amount: 10, receivedAt: new Date('2026-04-01') })];
    const { transactions } = buildLedger(invoices, payments);
    expect(transactions.map((t) => t.type)).toEqual(['invoice', 'payment']);
    expect(transactions[0]).not.toHaveProperty('runningBalance');
  });

  it('is order-independent for the balance', () => {
    const invoices = [
      inv({ id: 'a', invoiceDate: new Date('2026-04-03') }),
      inv({ id: 'b', invoiceDate: new Date('2026-04-01') }),
    ];
    const payments = [pay({ id: 'p', amount: 50, receivedAt: new Date('2026-04-02') })];
    expect(computeBalanceCents(invoices, payments)).toBe(15000); // 200 - 50
  });
});
