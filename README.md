# Rain — Freelancer Invoicing System

A freelancer invoicing & payment system. A freelancer creates and emails invoices;
clients pay online by card (Stripe Checkout) or crypto (Coinbase Commerce); each
payment is recorded against the **project** and lowers the project's balance. The
project reads like a credit-card statement (sent invoices + payments + balance).
Invoices themselves are only `created` or `sent`.

This is a pnpm + TypeScript monorepo. The authoritative spec is
[`system-design.md`](./system-design.md); the API contract is
[`openapi.yaml`](./openapi.yaml); the C4 model is [`workspace.dsl`](./workspace.dsl).

## Packages

| Package | What |
| --- | --- |
| `packages/shared` | Zod schemas = single source of truth; TS types via `z.infer`. |
| `packages/backend` | NestJS app (one Lambda behind API Gateway via serverless-express), Prisma → Postgres. |
| `packages/frontend` | React + TS SPA: freelancer dashboard, client pay page. |
| `packages/infra` | AWS CDK (TypeScript): `ApiStack` + `FrontendStack`. |

## Prerequisites

- Node 20+ and pnpm 10
- PostgreSQL 16 (local) — installed at `C:\Program Files\PostgreSQL\16` on this machine
- Docker (only for the component test suite — Testcontainers)

## Local setup

```bash
pnpm install
pnpm --filter @rain2/shared build          # build shared first (others resolve its types)

# Backend env + database
cp packages/backend/.env.example packages/backend/.env   # edit DATABASE_URL if needed
createdb rain2                                            # or: psql -U postgres -c "CREATE DATABASE rain2;"
pnpm --filter @rain2/backend prisma:generate
pnpm --filter @rain2/backend prisma:deploy               # apply migrations
pnpm --filter @rain2/backend seed                        # seed demo data (prints demo API keys)

# Run
pnpm --filter @rain2/backend start:dev                   # API on :3000 (Swagger at /docs)
cp packages/frontend/.env.example packages/frontend/.env
pnpm --filter @rain2/frontend dev                        # SPA on :5173
```

> **Windows note:** `start:dev` (tsx watch) can mis-resolve NestJS DI on Windows.
> If it crashes, run the compiled build instead:
> `pnpm --filter @rain2/backend build` then `node packages/backend/dist/main.js`.

In **dev mode** (`DEV_MODE=true`, the default) Stripe/Coinbase/SES are stubbed:
checkout returns a stub URL and emails are logged to the backend console, so the
whole app runs offline. Webhook signature verification still works against the
configured webhook secrets.

### Demo credentials (after seeding)

The seed prints fixed demo API keys, e.g. freelancer `demo-freelancer-key`. Paste
it into the SPA's **Connect** screen.

## Tests (backend only, by design)

```bash
pnpm --filter @rain2/backend test:unit        # pure logic — no I/O
pnpm --filter @rain2/backend test:component    # every endpoint vs a real DB (Testcontainers; needs Docker)
```

## Deploy (CDK — not run automatically)

```bash
# One-time: set out-of-band SSM params the stacks read
#   /rain/api/database-url, /rain/api/stripe-secret-key, /rain/api/stripe-webhook-secret,
#   /rain/api/coinbase-api-key, /rain/api/coinbase-webhook-secret, /rain/frontend/lightsail-ip
pnpm build
pnpm --filter @rain2/infra synth
pnpm --filter @rain2/infra deploy -- --require-approval never   # ApiStack first, then FrontendStack
```

After the first `ApiStack` deploy, point the registrar's NS records at the new
Route 53 hosted zone's name servers (one-time, manual — §5 operational notes).

CI (`.github/workflows/ci.yml`): tests on every PR; on push to `main`, the
`oasdiff` contract gate runs and then `cdk deploy` via GitHub OIDC. A failed test
blocks the deploy.

## Notes

Open questions and judgement calls made during the build are logged in
[`IMPLEMENTATION_NOTES.md`](./IMPLEMENTATION_NOTES.md); open spec-review items
(accepted risks, unsettled concerns) live in [`concerns.md`](./concerns.md).
