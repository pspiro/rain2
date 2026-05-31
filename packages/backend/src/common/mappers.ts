import type {
  Freelancer as PFreelancer,
  Client as PClient,
  Project as PProject,
  Invoice as PInvoice,
  Payment as PPayment,
} from '@prisma/client';
import type {
  Freelancer,
  Client,
  Project,
  Invoice,
  Payment,
  LineItem,
} from '@rain2/shared';
import { fromCents } from '@rain2/shared';
import { invoiceTotals } from './totals';

const iso = (d: Date): string => d.toISOString();
const dateOnly = (d: Date): string => d.toISOString().slice(0, 10);
const num = (d: { toString(): string } | null): number | null =>
  d === null ? null : Number(d);

export function toFreelancerDto(f: PFreelancer): Freelancer {
  return { id: f.id, name: f.name, email: f.email, createdAt: iso(f.createdAt) };
}

export function toClientDto(c: PClient): Client {
  return {
    id: c.id,
    freelancerId: c.freelancerId,
    name: c.name,
    email: c.email,
    createdAt: iso(c.createdAt),
  };
}

/** Project DTO. Balance is computed by the caller (cents → dollars here). */
export function toProjectDto(p: PProject, balanceCents: number): Project {
  return {
    id: p.id,
    freelancerId: p.freelancerId,
    clientId: p.clientId,
    name: p.name,
    description: p.description,
    dateStarted: p.dateStarted ? dateOnly(p.dateStarted) : null,
    estimatedAmount: num(p.estimatedAmount),
    notToExceedAmount: num(p.notToExceedAmount),
    balance: fromCents(balanceCents),
    createdAt: iso(p.createdAt),
  };
}

export function parseLineItems(value: PInvoice['lineItems']): LineItem[] {
  return (value as unknown as LineItem[]) ?? [];
}

/**
 * Invoice DTO. `freelancerId` and `clientId` are not stored on the invoice row
 * (normalized away) — they're derived from the owning project, which the caller
 * supplies.
 */
export function toInvoiceDto(
  i: PInvoice,
  owner: { freelancerId: string; clientId: string },
): Invoice {
  const lineItems = parseLineItems(i.lineItems);
  const taxRate = Number(i.taxRate);
  const { subtotal, total } = invoiceTotals(lineItems, taxRate);
  return {
    id: i.id,
    freelancerId: owner.freelancerId,
    projectId: i.projectId,
    clientId: owner.clientId,
    invoiceDate: dateOnly(i.invoiceDate),
    lineItems,
    taxRate,
    status: i.status as Invoice['status'],
    subtotal,
    total,
    createdAt: iso(i.createdAt),
    updatedAt: iso(i.updatedAt),
  };
}

export function toPaymentDto(p: PPayment): Payment {
  return {
    id: p.id,
    projectId: p.projectId,
    provider: p.provider as Payment['provider'],
    method: p.method as Payment['method'],
    amount: Number(p.amount),
    currency: p.currency,
    providerEventId: p.providerEventId,
    txHash: p.txHash,
    receivedAt: iso(p.receivedAt),
  };
}
