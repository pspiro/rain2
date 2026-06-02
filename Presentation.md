# Freelancer Invoicing System for Rain

## 1. Tech Stack / Architecture

- **Language** - 
	- TypeScript end-to-end
	- Packaging: **pnpm workspace monorepo** with project references
- **Backend** - NestJS 10 (Express), `nestjs-zod`, Zod, Prisma 5, `@codegenie/serverless-express` (Lambda), Stripe & Coinbase SDKs, AWS SDK (SES, SSM).
- **Frontend** - React 18, Vite 5, React Router, typed API client + Zod-validated forms (shared schemas); for demo and testing purposes only
- **Database** - AWS Aurora (fully manage relational database similar to Postgres, scales infinitely)
- **Infra/Deployment** - AWS CDK; **infrastructure as code**, full deployment defined here
- **API Gateway** - does SSL termination, throttling, proxies all requests to Lambda
* **AWS Lambda** - the whole API resides here; provisioned concurrency 1, version/alias)
* **AWS SES** (simple email service) - for sending invoices and receipts by email
* **EventBridge Scheduler** - for nightly reconciliation with payment providers
* **Route 53 + ACM** - (AWS cert. mgr for custom domain)
- **Testing:** Jest unit tests (pure logic) + component tests via Supertest against `app.getHttpServer()` with Testcontainers PostgreSQL. No frontend tests by design.
- **CI/CD:** GitHub Actions - runs tests on PR, deploys on push to `main` via CDK + OIDC
- **Payment providers** - Stripe (credit card), Coinbase Commerce (crypto)

---
## 2. System Overview

This is a **project-based** freelancer invoicing & payments platform: a freelancer creates clients, projects, and invoices, emails invoices to clients, and clients pay online by **card (Stripe Checkout)** or **crypto (Coinbase Commerce)**. Every payment is applied to the **project**, and each project reads like a credit-card statement - a chronological ledger of invoices (charges) and payments (credits) with a single computed balance.

**Components**

| Component                                | What it is                                                                                                                                                                                                                                     |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/backend (api)`                 | **NestJS** API (Express platform) running as a **single AWS Lambda** behind API Gateway via `@codegenie/serverless-express`. Prisma → PostgreSQL (RDS Proxy). `nestjs-zod` validates against shared schemas and generates the OpenAPI spec.    |
| `packages/frontend`                      | **React + TypeScript** SPA (Vite): freelancer dashboard, project statement, invoice/payment detail screens, and the public client pay page. Served by nginx on Amazon Lightsail.                                                               |
| `packages/shared`                        | Zod schemas - the single source of truth for every request/response DTO; TS types via `z.infer`. Imported by both backend and frontend.                                                                                                        |
| `packages/infra`                         | **AWS CDK** (TypeScript) - two stacks: **ApiStack** (API Gateway, Lambda, RDS Proxy, SES, EventBridge nightly reconciliation cron, Route 53 zone, ACM cert, `api.` custom domain) and **FrontendStack** (apex A record → Lightsail static IP). |
| Database: Aurora<br>(PostgreSQL)         | Five domain tables + a reconciliation cursor (see §3).                                                                                                                                                                                         |
| Payment Providers<br>(Stripe & Coinbase) | External payment providers; confirmed payments arrive via signed webhooks.                                                                                                                                                                     |
| Amazon SES                               | Transactional email: invoice link, freelancer payment notice, client receipt.                                                                                                                                                                  |

---
## 3. Database Schema

* PostgreSQL, managed by Prisma (`packages/backend/prisma/schema.prisma`). 
* Dollar amounts are stored as `numeric(18,2)`
* All private keys are `uuid` (`gen_random_uuid()`). 
* No dollar value is ever stored on invoice or project - invoice totals and the project balance are always computed on read.

![[Pasted image 20260531214031.png]]

| Table | Key columns | Notes |
| --- | --- | --- |
| `freelancer` | `id`, `email` (unique), `name`, `api_key_hash` | Only the API-key hash is stored; the key is shown once. |
| `client` | `id`, `freelancer_id` (FK), `email` (unique), `name`, `api_key_hash` | Client key gates the client-portal endpoints. |
| `project` | `id`, `freelancer_id` (FK), `client_id` (FK), `name`, `description`, `date_started`, `estimated_amount`, `not_to_exceed_amount` | NTE is **display-only** (not enforced). Balance is computed, not stored. |
| `invoice` | `id`, `project_id` (FK), `status` (`created`\|`sent`), `invoice_date`, `tax_rate`, `line_items` (JSONB) | Status reflects **delivery only**, never payment. Total computed from line items. |
| `payment` | `id`, `project_id` (FK), `provider` (`stripe`\|`coinbase`\|`manual`), `method` (`card`\|`crypto`\|`manual`), `amount`, `currency`, `provider_event_id` (unique), `tx_hash`, `received_at` | `provider_event_id` UNIQUE → idempotent ingestion. `manual` = freelancer-recorded offline payment. |
| `reconciliation_cursor` | `provider` (PK), `last_run` | One row per provider for the nightly sweep - no stored session/charge ids. |

**Balance rule:** `project balance = Σ(sent invoice totals) − Σ(payments)` (negative = client credit). Only `sent` invoices count; `created` drafts contribute nothing.

#### Relationships
* freelancer 1-N client
* freelancer 1-N project
* client 1-N project
* project 1-N invoice
* project 1-N payment
* payment 1-1 project

---
## 4. API

View the [API with Swagger](http://localhost:3000/docs#/)

NestJS controllers; proxy-integrated through API Gateway. Auth is an app-managed API key in the `x-api-key` header (a NestJS guard, not API Gateway usage plans). Path params appear only at the **end** of a URL.

| Method & path                      | Auth       | Purpose                                                                     |
| ---------------------------------- | ---------- | --------------------------------------------------------------------------- |
| `POST /create-freelancer`          | public     | Create a freelancer; returns the API key once.                              |
| `POST /create-client`              | freelancer | Create a client; returns the client key once.                               |
| `GET /get-clients`                 | freelancer | List the caller's clients.                                                  |
| `POST /create-project`             | freelancer | Create a project.                                                           |
| `GET /get-projects`                | freelancer | List projects (optional `?clientId=`).                                      |
| `GET /get-project/{id}`            | freelancer | Project + chronological ledger + balance.                                   |
| `POST /create-invoice`             | freelancer | Create an invoice (draft).                                                  |
| `GET /get-invoices`                | freelancer | List invoices (`?projectId=` / `?clientId=`).                               |
| `GET /get-invoice/{id}`            | freelancer | One invoice with line items & totals.                                       |
| `POST /send-invoice`               | freelancer | `created → sent`; emails the pay-page link.                                 |
| `POST /update-invoice`             | freelancer | Edit line items/tax/date; re-sends if already sent.                         |
| `POST /create-payment`             | freelancer | **Record an offline (manual) payment** - credits the project.               |
| `GET /get-payments`                | freelancer | List payments (`?projectId=` / `?clientId=`).                               |
| `GET /get-payment/{id}`            | freelancer | One payment's detail.                                                       |
| `GET /get-pay-summary/{id}`        | public     | Pay page: project name + amount owed only.                                  |
| `POST /checkout`                   | public     | Lazily create a Stripe session / Coinbase charge for the project's balance. |
| `GET /get-projects-for-client`     | client     | Client portal: the client's own projects.                                   |
| `GET /get-project-for-client/{id}` | client     | Client portal: one project's invoices + payments.                           |
| `POST /webhooks/stripe`            | signature  | Verify signature → idempotently apply payment.                              |
| `POST /webhooks/coinbase`          | signature  | Verify signature → idempotently apply payment.                              |
| `GET /health`                      | public     | Liveness check.                                                             |

The committed contract is in [`openapi.yaml`](./openapi.yaml).

---
## 5. Testing

All automated tests live in the **backend** package - there are **no frontend tests by design** (the SPA is a thin client over schema-validated DTOs). The suite has two layers, each with its own Jest config, plus a CI contract gate.

**Layer 1 - Unit tests** (`jest.unit.config.cjs`, `test/unit/*.spec.ts`)
Pure logic, no I/O, fast. `ts-jest` runs them directly against TypeScript, with `@rain2/shared` mapped to the shared source so schema changes are picked up without a separate build. Covered:

| Spec | What it verifies |
| --- | --- |
| `money.spec.ts` | cents↔dollars conversion, half-up rounding. |
| `totals.spec.ts` | invoice math - `subtotal = Σ(hours × rate)`, `total = subtotal × (1 + taxRate)`. |
| `invoice-status.spec.ts` | the only legal transition, `created → sent`. |
| `ledger.spec.ts` | project ledger & balance - `Σ(sent invoice totals) − Σ(payments)`, overpayment → negative (credit) balance, invoices ordered before payments on a tie, order-independent. |
| `auth.spec.ts` | API-key hashing / verification. |
| `signatures.spec.ts` | Stripe & Coinbase webhook signature verification (valid, tampered, wrong secret, missing header). |

**Layer 2 - Component tests** (`jest.component.config.cjs`, `test/component/*.e2e.spec.ts`)
Every endpoint is exercised **in-process** against the real Nest application via **Supertest** on `app.getHttpServer()` - no Lambda, no API Gateway, no AWS. The app talks to a **real PostgreSQL** spun up by **Testcontainers**:

- `global-setup.ts` starts a `postgres:16-alpine` container and runs `prisma db push --force-reset` against it so the schema is real, then writes the connection URI to a file.
- `setup-env.ts` (a per-worker `setupFiles`) reads that URI into `DATABASE_URL` and sets `DEV_MODE=true` so Stripe/Coinbase/SES are stubbed; webhook secrets are fixed so tests can sign their own request bodies.
- `global-teardown.ts` stops the container.
- Tests run `--runInBand` (one shared DB) with a 180 s timeout to absorb container startup.

The single `api.e2e.spec.ts` drives ~21 sequential cases across the whole surface - request → validation (Zod pipe) → service → Prisma → Postgres. It covers: one-time key issuance, auth rejection (401), the `created → sent` flow and 422-on-re-send, "a `created` invoice doesn't count toward balance", balance/ledger after sending (no running-balance field), the public pay summary exposing only name + amount owed, lazy checkout (and 422 when settled), **idempotent Stripe and Coinbase webhooks with self-signed signatures** (card + crypto summing at the project level), bad-signature rejection (400), updating a sent invoice (recomputed total), the client portal with the client key, principal-type enforcement (freelancer key on a client route → 403), and cross-tenant 404s.

**Running them**

```bash
pnpm test            # unit + component (from repo root or backend)
pnpm test:unit       # fast logic only - no Docker needed
pnpm test:component  # Testcontainers Postgres - Docker must be running
```

---
## 6. Observability

End-to-end **OpenTelemetry**, vendor-neutral over **OTLP** so the telemetry backend is pluggable. The app uses the **OTEL Node SDK** with auto-instrumentations: HTTP/Express (server spans), `nestjs-core` (controller/handler spans), Prisma (DB query spans), and AWS SDK + outbound HTTP (Stripe/Coinbase/SES). Telemetry boots **before** the Nest app so instrumentations can patch (`packages/backend/src/telemetry/tracing.ts`); it only wires exporters when `OTEL_EXPORTER_OTLP_ENDPOINT` is set, so local dev/test stay quiet and dependency-light.

- **On Lambda:** the **ADOT** (AWS Distro for OpenTelemetry) layer runs an in-process collector that batches and exports over OTLP and flushes on each invocation boundary (Lambda freezes between invocations).
- **Traces:** every request is a trace rooted at a route-named server span (e.g. `POST /checkout`) with child spans for controller → service → `prisma:query` → outbound HTTP. The **webhook → payment** path is the key trace: `verify signature → insert payment → SES receipt emails` (no status recompute). Internal work is wrapped in explicit spans via a `withSpan` helper (e.g. `payment.apply`, `payment.createManual`, `webhook.stripe`).
- **Business metrics** (OTEL Metrics API): `payments.processed` (by provider/method), `payments.amount` (histogram), `invoices.sent`, `webhooks.duplicate`, plus standard `http.server.*` request/duration/error metrics.

**New Relic:** OTLP makes the backend exporter-agnostic - point `OTEL_EXPORTER_OTLP_ENDPOINT` at New Relic's OTLP ingest (`https://otlp.nr-data.net`) with the license key in the OTLP headers and the same traces and metrics flow into New Relic with no app code change. In the C4 model the telemetry sink is modeled as the external **New Relic** system ("Receives OTLP traces and metrics"); CloudWatch + X-Ray is the alternate target. Because everything is OTLP, swapping vendors (New Relic / Grafana+Tempo / CloudWatch) is config, not code.

---
## 7. Other Notes Worth Calling Out

- **Payment model:** payments apply to the **project**, never to an invoice. No allocation, no per-invoice balance, no `paid`/`partially_paid` status. Card, crypto, and manual payments all land in one `payment` table and lower the same computed project balance.
- **Manual payments:** the freelancer can record an offline payment (cash, bank transfer) via `POST /create-payment`; it credits the project exactly like an online payment. (Unlike webhook payments, it does **not** currently send receipt emails - easy to add if wanted.)
- **Idempotent webhooks + nightly reconciliation:** providers replay webhooks; `provider_event_id` UNIQUE guarantees exactly-once insertion. A nightly EventBridge cron re-lists recent provider transactions since a stored cursor and replays any missed payment through the same idempotent path (webhooks are the fast path, not the only path).
- **Checkout:** `send-invoice` emails the pay link; the Stripe session / Coinbase charge is created on demand by `checkout` when the client picks a method, charging the project's current balance with `project_id` in provider metadata for webhook correlation.
- **Invoices are always editable** (even after sending / after payments); editing a `sent` invoice auto-re-sends it. There is no immutability and no 409.
- **API versioning (ADR-002):** normal releases publish an immutable Lambda version and repoint a stable alias. Breaking changes freeze the old major behind a pinned alias
- **Living documents:** [`system-design.md`](./system-design.md) is the source-of-truth spec (with ADRs); [`concerns.md`](./concerns.md) is the open-questions / accepted-risks log.
