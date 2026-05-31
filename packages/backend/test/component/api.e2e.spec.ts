import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createApp } from '../../src/app';
import { PrismaService } from '../../src/prisma/prisma.service';
import { buildStripeSignature, buildCoinbaseSignature } from '../../src/common/signatures';

const STRIPE_SECRET = 'whsec_test_secret';
const COINBASE_SECRET = 'coinbase_test_secret';

describe('API (component, real Postgres)', () => {
  let app: INestApplication;
  let http: ReturnType<INestApplication['getHttpServer']>;
  let prisma: PrismaService;

  let freelancerKey: string;
  let clientKey: string;
  let clientId: string;
  let projectId: string;
  let invoiceId: string;

  beforeAll(async () => {
    app = await createApp();
    await app.init();
    http = app.getHttpServer();
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    await app.close();
  });

  it('creates a freelancer and returns a one-time key (public)', async () => {
    const res = await request(http)
      .post('/create-freelancer')
      .send({ name: 'Test Freelancer', email: `f${Date.now()}@example.com` })
      .expect(201);
    expect(res.body.apiKey).toBeDefined();
    expect(res.body.id).toMatch(/[0-9a-f-]{36}/);
    freelancerKey = res.body.apiKey;
  });

  it('rejects create-client without a key (401)', async () => {
    await request(http).post('/create-client').send({ name: 'X', email: 'x@e.com' }).expect(401);
  });

  it('creates a client (freelancer key) and returns a client key', async () => {
    const res = await request(http)
      .post('/create-client')
      .set('x-api-key', freelancerKey)
      .send({ name: 'Acme', email: `c${Date.now()}@example.com` })
      .expect(201);
    expect(res.body.apiKey).toBeDefined();
    clientKey = res.body.apiKey;
    clientId = res.body.id;
  });

  it('creates a project', async () => {
    const res = await request(http)
      .post('/create-project')
      .set('x-api-key', freelancerKey)
      .send({ clientId, name: 'Project One', notToExceedAmount: 5000 })
      .expect(201);
    expect(res.body.balance).toBe(0);
    projectId = res.body.id;
  });

  it('creates an invoice in created status with computed totals', async () => {
    const res = await request(http)
      .post('/create-invoice')
      .set('x-api-key', freelancerKey)
      .send({
        projectId,
        invoiceDate: '2026-05-01',
        lineItems: [{ date: '2026-04-30', description: 'Work', hours: 10, rate: 100 }],
      })
      .expect(201);
    expect(res.body.status).toBe('created');
    expect(res.body.subtotal).toBe(1000);
    expect(res.body.total).toBe(1000);
    invoiceId = res.body.id;
  });

  it('a created invoice does not count toward balance', async () => {
    const res = await request(http)
      .get(`/get-project/${projectId}`)
      .set('x-api-key', freelancerKey)
      .expect(200);
    expect(res.body.balance).toBe(0);
    expect(res.body.transactions).toHaveLength(0);
  });

  it('sends the invoice (created → sent) and 422s on re-send', async () => {
    const sent = await request(http)
      .post('/send-invoice')
      .set('x-api-key', freelancerKey)
      .send({ invoiceId })
      .expect(200);
    expect(sent.body.status).toBe('sent');

    await request(http)
      .post('/send-invoice')
      .set('x-api-key', freelancerKey)
      .send({ invoiceId })
      .expect(422);
  });

  it('reflects the sent invoice in balance and ledger (no running balance)', async () => {
    const res = await request(http)
      .get(`/get-project/${projectId}`)
      .set('x-api-key', freelancerKey)
      .expect(200);
    expect(res.body.balance).toBe(1000);
    expect(res.body.transactions).toHaveLength(1);
    expect(res.body.transactions[0].type).toBe('invoice');
    expect(res.body.transactions[0]).not.toHaveProperty('runningBalance');
  });

  it('exposes only name + amountOwed on the public pay summary', async () => {
    const res = await request(http).get(`/get-pay-summary/${projectId}`).expect(200);
    expect(res.body).toEqual({ id: projectId, name: 'Project One', amountOwed: 1000 });
  });

  it('creates a checkout for the outstanding balance (public)', async () => {
    const res = await request(http)
      .post('/checkout')
      .send({ projectId, method: 'card' })
      .expect(200);
    expect(res.body.provider).toBe('stripe');
    expect(res.body.checkoutUrl).toContain('http');
  });

  it('applies a Stripe webhook idempotently', async () => {
    const payload = JSON.stringify({
      type: 'checkout.session.completed',
      data: { object: { id: 'sess_1', amount_total: 100000, metadata: { project_id: projectId } } },
    });
    const sig = buildStripeSignature(payload, STRIPE_SECRET);

    await request(http)
      .post('/webhooks/stripe')
      .set('content-type', 'application/json')
      .set('stripe-signature', sig)
      .send(payload)
      .expect(200);

    // Replay — must not double-apply.
    await request(http)
      .post('/webhooks/stripe')
      .set('content-type', 'application/json')
      .set('stripe-signature', sig)
      .send(payload)
      .expect(200);

    const count = await prisma.payment.count({ where: { projectId } });
    expect(count).toBe(1);

    const summary = await request(http).get(`/get-pay-summary/${projectId}`).expect(200);
    expect(summary.body.amountOwed).toBe(0);
  });

  it('rejects a webhook with a bad signature (400)', async () => {
    const payload = JSON.stringify({ type: 'checkout.session.completed', data: { object: {} } });
    await request(http)
      .post('/webhooks/stripe')
      .set('content-type', 'application/json')
      .set('stripe-signature', 't=1,v1=bad')
      .send(payload)
      .expect(400);
  });

  it('422s checkout when the balance is settled', async () => {
    await request(http).post('/checkout').send({ projectId, method: 'crypto' }).expect(422);
  });

  it('lists payments for the freelancer', async () => {
    const res = await request(http)
      .get('/get-payments')
      .set('x-api-key', freelancerKey)
      .expect(200);
    expect(res.body).toHaveLength(1);
    expect(res.body[0].provider).toBe('stripe');
  });

  it('updates a sent invoice (recomputes total)', async () => {
    const res = await request(http)
      .post('/update-invoice')
      .set('x-api-key', freelancerKey)
      .send({ invoiceId, lineItems: [{ date: '2026-04-30', description: 'Work', hours: 20, rate: 100 }] })
      .expect(200);
    expect(res.body.total).toBe(2000);

    const proj = await request(http)
      .get(`/get-project/${projectId}`)
      .set('x-api-key', freelancerKey)
      .expect(200);
    expect(proj.body.balance).toBe(1000); // 2000 charged − 1000 paid
  });

  it('serves the client portal with the client key', async () => {
    const list = await request(http)
      .get('/get-projects-for-client')
      .set('x-api-key', clientKey)
      .expect(200);
    expect(list.body).toEqual([{ id: projectId, name: 'Project One' }]);

    const detail = await request(http)
      .get(`/get-project-for-client/${projectId}`)
      .set('x-api-key', clientKey)
      .expect(200);
    expect(detail.body.invoices).toHaveLength(1);
    expect(detail.body.payments).toHaveLength(1);
  });

  it('enforces principal type (freelancer key cannot use client portal → 403)', async () => {
    await request(http)
      .get('/get-projects-for-client')
      .set('x-api-key', freelancerKey)
      .expect(403);
    await request(http).get('/get-clients').set('x-api-key', clientKey).expect(403);
  });

  it('applies a Coinbase webhook (crypto sums with card at project level)', async () => {
    // Re-open a balance: add and send another invoice.
    const inv = await request(http)
      .post('/create-invoice')
      .set('x-api-key', freelancerKey)
      .send({
        projectId,
        invoiceDate: '2026-06-01',
        lineItems: [{ date: '2026-05-30', description: 'More', hours: 5, rate: 100 }],
      })
      .expect(201);
    await request(http).post('/send-invoice').set('x-api-key', freelancerKey).send({ invoiceId: inv.body.id }).expect(200);

    const payload = JSON.stringify({
      event: {
        type: 'charge:confirmed',
        data: { code: 'chg_1', metadata: { project_id: projectId }, pricing: { local: { amount: '500.00', currency: 'USD' } } },
      },
    });
    const sig = buildCoinbaseSignature(payload, COINBASE_SECRET);
    await request(http)
      .post('/webhooks/coinbase')
      .set('content-type', 'application/json')
      .set('x-cc-webhook-signature', sig)
      .send(payload)
      .expect(200);

    const payments = await prisma.payment.findMany({ where: { projectId } });
    expect(payments).toHaveLength(2);
    expect(payments.some((p) => p.provider === 'coinbase')).toBe(true);
  });

  it('404s a project that is not the caller’s', async () => {
    const other = await request(http)
      .post('/create-freelancer')
      .send({ name: 'Other', email: `o${Date.now()}@example.com` })
      .expect(201);
    await request(http)
      .get(`/get-project/${projectId}`)
      .set('x-api-key', other.body.apiKey)
      .expect(404);
  });
});
