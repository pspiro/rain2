import type {
  Client,
  CreateFreelancerResponse,
  CreateClientResponse,
  Project,
  ProjectDetail,
  ProjectPaySummary,
  Invoice,
  Payment,
  PaymentMethod,
  CheckoutResponse,
  CheckoutMethod,
  LineItem,
} from '@rain2/shared';
import { getKey } from './auth';

const BASE = import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:3000';

async function call<T>(
  method: 'GET' | 'POST',
  path: string,
  body?: unknown,
  withKey = true,
): Promise<T> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (withKey) {
    const key = getKey();
    if (key) headers['x-api-key'] = key;
  }
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) {
    let message = `${res.status} ${res.statusText}`;
    try {
      const err = await res.json();
      if (err?.message) message = Array.isArray(err.message) ? err.message.join(', ') : err.message;
    } catch {
      /* ignore */
    }
    throw new Error(message);
  }
  return (await res.json()) as T;
}

export const api = {
  // public
  createFreelancer: (name: string, email: string) =>
    call<CreateFreelancerResponse>('POST', '/create-freelancer', { name, email }, false),
  getPaySummary: (projectId: string) =>
    call<ProjectPaySummary>('GET', `/get-pay-summary/${projectId}`, undefined, false),
  checkout: (projectId: string, method: CheckoutMethod) =>
    call<CheckoutResponse>('POST', '/checkout', { projectId, method }, false),

  // freelancer
  createClient: (name: string, email: string) =>
    call<CreateClientResponse>('POST', '/create-client', { name, email }),
  getClients: () => call<Client[]>('GET', '/get-clients'),
  createProject: (input: { clientId: string; name: string; description?: string; notToExceedAmount?: number }) =>
    call<Project>('POST', '/create-project', input),
  getProjects: (clientId?: string) =>
    call<Project[]>('GET', `/get-projects${clientId ? `?clientId=${clientId}` : ''}`),
  getProject: (id: string) => call<ProjectDetail>('GET', `/get-project/${id}`),
  createInvoice: (input: { projectId: string; invoiceDate: string; lineItems: LineItem[]; taxRate?: number }) =>
    call<Invoice>('POST', '/create-invoice', input),
  getInvoices: (projectId: string) =>
    call<Invoice[]>('GET', `/get-invoices?projectId=${projectId}`),
  getInvoice: (id: string) => call<Invoice>('GET', `/get-invoice/${id}`),
  updateInvoice: (input: { invoiceId: string; invoiceDate?: string; lineItems?: LineItem[]; taxRate?: number }) =>
    call<Invoice>('POST', '/update-invoice', input),
  sendInvoice: (invoiceId: string) => call<Invoice>('POST', '/send-invoice', { invoiceId }),
  getPayments: (projectId: string) =>
    call<Payment[]>('GET', `/get-payments?projectId=${projectId}`),
  getPayment: (id: string) => call<Payment>('GET', `/get-payment/${id}`),
  createPayment: (input: { projectId: string; amount: number; method?: PaymentMethod; receivedAt?: string }) =>
    call<Payment>('POST', '/create-payment', input),
};
