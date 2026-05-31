import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// Per-worker env: point Prisma at the Testcontainers DB and run in dev mode so
// providers/SES are stubbed. Webhook secrets are fixed so tests can sign bodies.
process.env.DATABASE_URL = readFileSync(resolve(__dirname, '.db-url'), 'utf8').trim();
process.env.DEV_MODE = 'true';
process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test_secret';
process.env.COINBASE_WEBHOOK_SECRET = 'coinbase_test_secret';
process.env.STRIPE_SECRET_KEY = '';
process.env.COINBASE_API_KEY = '';
process.env.APP_BASE_URL = 'http://localhost:5173';
process.env.API_BASE_URL = 'http://localhost:3000';
process.env.CORS_ORIGIN = 'http://localhost:5173';
process.env.SES_FROM_EMAIL = 'invoices@rain-spiro-demo.click';
