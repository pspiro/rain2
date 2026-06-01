# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Current State

**The system is fully implemented and verified locally (not deployed).** All four packages build; backend typechecks strict, unit + component tests pass against a real DB. Nothing has been committed yet — the working tree holds the build for review. CDK is written and `synth`s but has never been `deploy`ed (no AWS calls made). When extending, the spec is still the contract: keep code, `openapi.yaml`, and `workspace.dsl` reconciled to the project-ledger model.

The repo is also an Obsidian vault (`.obsidian/` holds editor config, not project config — ignore it).

### Authoritative documents (read before changing behavior)

- `system-design.md` — **the source of truth.** Full spec: requirements, architecture, data model, API surface, build order, ADRs.
- `openapi.yaml` — OpenAPI 3 contract. **Generated from the NestJS code** (`pnpm --filter @rain2/backend generate:openapi`); CI gates breaking changes with `oasdiff`. Don't hand-edit drift — regenerate.
- `workspace.dsl` — C4 model (Structurizr DSL). (`workspace.json` is the generated export — a build artifact, not hand-edited.)
- `concerns.md` — living spec-review log of open questions/accepted risks, tagged by severity (M#/C#/N#). **Resolved items are deleted as decisions land**, so numbering gaps are intentional. Open items (e.g. M7 double-payment guard, C12 money-as-`double`) are unsettled, not oversights.
- `IMPLEMENTATION_NOTES.md` — judgement calls made during the build that still need Peter's sign-off (e.g. M7 left unguarded, money done in integer cents internally per C12, 422 on settled `/checkout`, invoice table normalized but API contract unchanged). Check here before "fixing" something that looks deliberate.

### The payment model (read this once — it's the thing most easily gotten wrong)

**Payments apply to the *project*, never to an invoice.** An invoice has only two statuses — `created` and `sent` — and these reflect *delivery only*, never payment. There is no `partially_paid`/`paid`, no allocation of a payment to invoices, no status recompute. Each project is a **credit-card-style ledger**: a chronological list of its `sent` invoices (charges) and payments (credits) with a single balance = `Σ(sent invoice totals) − Σ(payments)`. That project balance is the only payment-derived number, and it's computed on read, never stored. All four design artifacts above agree on this model.

## What's Being Built

A freelancer invoicing system: a freelancer creates and emails invoices; clients pay online by card (Stripe Checkout) or crypto (Coinbase Commerce); each payment is recorded against the **project** and lowers the project's balance; the freelancer is emailed when a payment is received, and the client receives a "payment received" receipt. The project presents like a credit-card statement (invoices + payments + balance). Invoices themselves are only `created` or `sent`.

## Architecture

A **pnpm-workspace TypeScript monorepo** (`@rain2/*`) with four packages. One language (TypeScript) across the whole stack. **Build `shared` first** — `backend` and `frontend` resolve its types via TS project references (`pnpm build:shared`, or the root `pnpm build` chains them in order).

- `packages/shared/` — **Zod schemas are the single source of truth** (`src/schemas.ts`; `src/money.ts` holds the cents helpers). Every request/response DTO is a Zod schema; TS types come from `z.infer`. Both backend and frontend import these. Never define a DTO type twice — derive it.
- `packages/backend/` — **NestJS app** (Express platform), one feature module per domain under `src/modules/{freelancer,client,project,invoice,payment,email,health}/` plus cross-cutting `src/auth/`, `src/prisma/`, `src/telemetry/`, `src/common/` (pure logic: `totals.ts`, `ledger.ts`, `invoice-status.ts`, `signatures.ts`, `mappers.ts`). Wiring lives in `src/app.module.ts`: a global `ZodValidationPipe` and a global `ApiKeyGuard`. `src/main.ts` is the local HTTP entry; `src/lambda.ts` wraps the same app via `@codegenie/serverless-express` for AWS. Prisma → PostgreSQL (RDS Proxy in prod). The payment module splits into `checkout.service.ts` (lazy session/charge creation), `webhooks.controller.ts` (signature-verified, idempotent insert), `reconciliation.service.ts` (nightly sweep), and `providers/{stripe,coinbase}.provider.ts`.
- `packages/frontend/` — **React + TypeScript + Vite** SPA (`react-router-dom`). `src/pages/` holds the freelancer dashboard + invoice/payment screens and the public `PayPage`/`PayComplete`/`Connect`. `src/api.ts` is the typed client (imports shared schemas); `src/auth.ts` holds the API key client-side. Served by nginx on Lightsail in prod; calls the API cross-origin via CORS. **No frontend tests, by design.**
- `packages/infra/` — **AWS CDK (TypeScript)**, one app (`bin/app.ts`), two stacks (`lib/api-stack.ts`, `lib/frontend-stack.ts`). **ApiStack:** API Gateway (proxy integration; auth is the NestJS guard, **not** usage plans), the Nest Lambda (provisioned concurrency = 1, version/alias), RDS Proxy, SES, an EventBridge nightly cron → same Lambda for reconciliation, the Route 53 hosted zone for `rain-spiro-demo.click`, an ACM cert, and the `api.rain-spiro-demo.click` custom domain. **FrontendStack:** imports the zone and adds the apex A record → the Lightsail static IP. Lambda secrets (`DATABASE_URL`, Stripe/Coinbase) come from SSM params (`/rain/api/*`) set out-of-band. The nginx/Lightsail host is provisioned outside CDK.

**Dev mode** (`DEV_MODE=true`, the default in `.env`): SES emails are logged not sent, and Stripe/Coinbase are stubbed (checkout returns a stub URL), so the whole app runs offline. Webhook signature verification still works against the configured secrets. Real providers engage only when `DEV_MODE=false` and creds are set.

## Critical Invariants (easy to get wrong)

- **Invoice has only two statuses: `created` and `sent`** — delivery only, never payment. The only transition is `created → sent` (via `/send-invoice`). Payments never touch invoice status. There is no `partially_paid`/`paid`.
- **Invoice total is never stored — always computed.** `subtotal = Σ(hours × rate)` over the JSONB `line_items`, then `total = subtotal × (1 + tax_rate)` (`tax_rate` defaults to 0; `total` rounded to cents, half-up). These computed totals feed the project balance — nothing dollar-valued is persisted on invoice or project.
- **Balance lives on the project, not the invoice.** No per-invoice balance exists. Project balance = `Σ(sent invoice totals) − Σ(payments)`, computed not stored (negative = client credit). Only `sent` invoices count — a `created` draft contributes nothing until sent. That project number is the headline figure and drives the credit-card-style ledger (`GET /get-project/{id}` returns balance + chronological transactions).
- **Payments apply only to the project — no allocation, no recompute.** A payment is *made for* and *applied to* the project (`project_id`); the webhook resolves the project from `project_id` in provider metadata. A payment is a plain credit on the project; applying one is just an idempotent insert (no per-project lock needed, since the balance is computed on read, not a stored mutable total).
- **Card and crypto payments sum together** at the project level. Payment application is provider-agnostic — every confirmed payment lands in the same `payment` table and lowers the same project balance.
- **Invoices are editable by the freelancer at any time.** Line items, tax rate, and invoice date can change while `created`, after `sent`, and even after payments — via `POST /update-invoice`. If the invoice is already `sent`, updating it automatically re-sends the corrected invoice. There is no immutability and no 409.
- **Not-to-exceed (NTE) is display-only.** A project has a `not_to_exceed_amount` shown in the UI as a soft target; it is **not enforced** — the freelancer may bill past it, and there is no 422.
- **Webhooks must be idempotent.** Dedupe on `payment.provider_event_id` (UNIQUE). Providers replay webhooks; insert exactly once. Verify the provider signature before doing anything; webhook routes are exempt from api-key auth.
- **Webhooks are the fast path, not the only path.** A **nightly reconciliation sweep** (EventBridge cron → the same Nest Lambda) lists each provider's recent transactions since a stored last-run cursor (an SSM param / one-row table — **no** stored session/charge id) and replays any payment not already recorded through the *same* idempotent insert path. `provider_event_id` guarantees a missed webhook is picked up exactly once and an already-ingested one is skipped. This does **not** address over-payment from duplicate checkouts (M7) — that's a separate open concern.
- **Auth is a freelancer API key** via `x-api-key`, validated in a NestJS guard against the stored `api_key_hash` (app-managed — **not** API Gateway usage-plan keys); GET list endpoints are scoped to the calling freelancer. The guard exempts the public pay-page routes and the signature-verified `/webhooks/*` routes. The pay page is **public** — `POST /create-freelancer`, `POST /checkout`, and `GET /get-pay-summary/{id}` (project name + amount owed only) require no key (anyone can pay any project); the full-ledger `GET /get-project/{id}` is freelancer-scoped, not public. A client key is minted on client creation (`client.api_key_hash`) and is required by the client-portal endpoints (`GET /get-projects-for-client`, `GET /get-project-for-client/{id}`), scoped to that client. Keys are shown once; only the hash is stored. Rate-limiting is a **global API Gateway stage throttle (20 req/s, burst 40)** applied to all routes — not per-key (usage plans are gone).
- **Checkout is created lazily.** `POST /send-invoice` (body `{invoiceId}`) only emails the pay-page link. The Stripe session / Coinbase charge is created on demand by `POST /checkout` (body `{projectId, method}`) when the client picks a method; it charges the project's current outstanding balance, with `project_id` attached as provider metadata for webhook correlation. The project isn't pinned to one provider up front.
- **Path-parameter convention (always follow):** a path parameter appears only at the **end** of a URL (`/get-invoice/{id}`, `/get-project/{id}`) — never in the middle. What would be a mid-path segment becomes a query parameter on GETs (`/get-invoices?clientId=`, `/get-payments?projectId=`) or a body field on POSTs (`/send-invoice`, `/checkout`). When adding endpoints, keep to this.

## Data Model

Five tables — `freelancer`, `client`, `project`, `invoice`, `payment` — detailed in `system-design.md` §4. Cardinality: freelancer 1—N client, client 1—N project, project 1—N invoice, **project 1—N payment**. A payment FKs to `project_id` only. Line items live inline as a JSONB array on `invoice`; payments carry no inline allocation. All freelancer and client emails are unique across the system. API surface is in §5.

## Commands

Run from the repo root (scripts fan out to packages via pnpm filters). On Windows the backend dev script is flaky — see the note below.

```bash
pnpm install
pnpm build:shared          # ALWAYS build shared first when types are stale
pnpm build                 # shared → backend → frontend → infra, in order
pnpm typecheck             # tsc --noEmit across all packages (-r)
pnpm lint                  # frontend eslint (only package with a lint script)

# Tests (backend only — no frontend tests by design)
pnpm test                  # unit + component
pnpm test:unit             # pure logic, no I/O — fast
pnpm test:component        # every endpoint vs a real DB (Testcontainers; needs Docker), runInBand

# Run a single test
pnpm --filter @rain2/backend exec jest --config jest.unit.config.cjs totals          # by file/name substring
pnpm --filter @rain2/backend exec jest --config jest.component.config.cjs -t "webhook"  # by test name

# Database (local Postgres, DB name `rain2`)
pnpm --filter @rain2/backend prisma:deploy    # apply migrations (prisma/migrations/0001_init is hand-authored, no shadow DB)
pnpm seed                                      # seed demo data — prints fixed demo API keys (e.g. demo-freelancer-key)

# Local run
pnpm dev:backend           # NestJS on :3000, Swagger at /docs  (⚠ see note)
pnpm dev:frontend          # Vite SPA on :5173

# Contract + infra
pnpm --filter @rain2/backend generate:openapi   # regenerate openapi.yaml from code
pnpm --filter @rain2/infra synth                # cdk synth (never deployed yet)
```

> **`pnpm dev:backend` is broken on this machine** (`tsx watch` mis-resolves NestJS DI). To run locally, build and run the compiled output instead: `pnpm --filter @rain2/backend build` then `node packages/backend/dist/main.js`.

CI (`.github/workflows/ci.yml`): tests on every PR; on push to `main`, an `oasdiff` contract gate then `cdk deploy` via GitHub OIDC. The deploy job `needs:` the test jobs, so a failed test blocks deploy, and an unbumped breaking API change fails the `oasdiff` gate.

## Observability

End-to-end OpenTelemetry (OTLP, vendor-neutral). ADOT Lambda layer runs an in-process collector; the Nest app uses the OTEL Node SDK with auto-instrumentations (HTTP/Express, nestjs-core, Prisma, AWS SDK). Per-endpoint server spans plus business metrics (`payments.processed`, `invoices.sent`, `webhooks.duplicate`). The webhook→payment path is the key trace. See §7.

## Key Decisions (ADRs in §12)

- **ADR-001:** Compute is API Gateway + Lambda (not ALB + ECS/Fargate) — chosen for cost and simplicity at demo scale; accepts a cold-start p99 tail. (Auth is app-managed in Nest, so it's not a deciding factor — see M1.)
- **ADR-002:** Endpoints are *code, not config* (proxy integration). Normal releases publish an immutable Lambda version and repoint a stable alias. Breaking changes freeze the old major as a pinned alias (`v1`) and route via custom-domain base-path mappings; the repo keeps only the latest major. **The DB is shared and not frozen** — schema-breaking changes require expand/contract migrations regardless of API versioning.
- **ADR-003:** IaC is CDK (not SAM) — one language across the repo and first-class constructs for the non-Lambda infra (RDS Proxy, SES, Route 53, ACM, the `api.rain-spiro-demo.click` custom domain).
