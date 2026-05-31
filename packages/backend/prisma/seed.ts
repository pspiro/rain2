/**
 * Seed realistic demo data and print the (fixed, demo-only) API keys.
 *
 * NOTE: real keys are shown once and only hashed at rest. For local convenience
 * the seed uses *fixed* demo keys so you can reconnect after reseeding. Never use
 * these values in a real deployment. (Flagged in IMPLEMENTATION_NOTES.md.)
 */
import { PrismaClient } from '@prisma/client';
import { createHash } from 'node:crypto';

const prisma = new PrismaClient();
const hash = (key: string): string => createHash('sha256').update(key, 'utf8').digest('hex');

const KEYS = {
  freelancer: 'demo-freelancer-key',
  acme: 'demo-client-acme-key',
  globex: 'demo-client-globex-key',
};

async function main(): Promise<void> {
  // Clean slate (FK-safe order).
  await prisma.payment.deleteMany();
  await prisma.invoice.deleteMany();
  await prisma.project.deleteMany();
  await prisma.client.deleteMany();
  await prisma.freelancer.deleteMany();
  await prisma.reconciliationCursor.deleteMany();

  const freelancer = await prisma.freelancer.create({
    data: { name: 'Peter Spiro', email: 'peteraspiro@gmail.com', apiKeyHash: hash(KEYS.freelancer) },
  });

  const acme = await prisma.client.create({
    data: {
      freelancerId: freelancer.id,
      name: 'Acme Corp',
      email: 'billing@acme.example.com',
      apiKeyHash: hash(KEYS.acme),
    },
  });
  const globex = await prisma.client.create({
    data: {
      freelancerId: freelancer.id,
      name: 'Globex Inc',
      email: 'ap@globex.example.com',
      apiKeyHash: hash(KEYS.globex),
    },
  });

  const website = await prisma.project.create({
    data: {
      freelancerId: freelancer.id,
      clientId: acme.id,
      name: 'Website Redesign',
      description: 'Full marketing-site rebuild',
      dateStarted: new Date('2026-04-01'),
      estimatedAmount: 12000,
      notToExceedAmount: 15000,
    },
  });
  const mobile = await prisma.project.create({
    data: {
      freelancerId: freelancer.id,
      clientId: globex.id,
      name: 'Mobile App',
      description: 'iOS + Android MVP',
      dateStarted: new Date('2026-05-01'),
      estimatedAmount: 30000,
    },
  });

  // Website: two sent invoices + one draft.
  await prisma.invoice.create({
    data: {
      projectId: website.id,
      status: 'sent',
      invoiceDate: new Date('2026-04-15'),
      taxRate: 0.0825,
      lineItems: [
        { date: '2026-04-10', description: 'Design system', hours: 20, rate: 150 },
        { date: '2026-04-12', description: 'Home page build', hours: 12, rate: 150 },
      ],
    },
  });
  await prisma.invoice.create({
    data: {
      projectId: website.id,
      status: 'sent',
      invoiceDate: new Date('2026-05-01'),
      taxRate: 0.0825,
      lineItems: [{ date: '2026-04-28', description: 'CMS integration', hours: 18, rate: 150 }],
    },
  });
  await prisma.invoice.create({
    data: {
      projectId: website.id,
      status: 'created',
      invoiceDate: new Date('2026-05-20'),
      taxRate: 0.0825,
      lineItems: [{ date: '2026-05-18', description: 'Analytics setup', hours: 6, rate: 150 }],
    },
  });

  // Mobile: one sent invoice.
  await prisma.invoice.create({
    data: {
      projectId: mobile.id,
      status: 'sent',
      invoiceDate: new Date('2026-05-10'),
      lineItems: [{ date: '2026-05-05', description: 'Sprint 1', hours: 40, rate: 175 }],
    },
  });

  // A card payment on the Website project (partial).
  await prisma.payment.create({
    data: {
      projectId: website.id,
      provider: 'stripe',
      method: 'card',
      amount: 3000,
      currency: 'USD',
      providerEventId: 'demo_stripe_session_0001',
    },
  });

  /* eslint-disable no-console */
  console.log('\nSeed complete. Demo API keys (fixed for local dev):');
  console.log('  Freelancer (Peter Spiro):  x-api-key:', KEYS.freelancer);
  console.log('  Client Acme Corp:          x-api-key:', KEYS.acme);
  console.log('  Client Globex Inc:         x-api-key:', KEYS.globex);
  console.log('\nProjects:');
  console.log('  Website Redesign:', website.id, '(pay page: /pay/' + website.id + ')');
  console.log('  Mobile App:      ', mobile.id, '(pay page: /pay/' + mobile.id + ')');
  /* eslint-enable no-console */
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
