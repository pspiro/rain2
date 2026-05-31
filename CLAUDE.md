# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Current State

**This is a greenfield repo: only design artifacts exist, no code has been written yet.** When you scaffold or implement, follow the build order in `system-design.md` §10 (Phase 0 → Phase 9).

The repo is also an Obsidian vault (`.obsidian/` holds editor config, not project config — ignore it).

### Files in the repo (all design, no code yet)

- `system-design.md` — **the source of truth.** Full spec: requirements, architecture, data model, API surface, build order, ADRs. Read it before doing anything.
- `openapi.yaml` — OpenAPI 3 spec for the API. Reconciled to the project-ledger model.
- `workspace.dsl` — C4 model (Structurizr DSL): context, container, component, dynamic, and deployment views. Reconciled to the project-ledger model. (`workspace.json` is the generated Structurizr export — a build artifact, not hand-edited.)
- `concerns.md` — a living spec-review log: open questions and accepted risks, tagged by severity (M#/C#/N#). **Resolved items are deleted as decisions land**, so numbering gaps are intentional. Check it before changing the spec — open items (e.g. M7 double-payment guard, C12 money-as-`double`) are unsettled, not oversights.

### The payment model (read this once — it's the thing most easily gotten wrong)

**Payments apply to the *project*, never to an invoice.** An invoice has only two statuses — `created` and `sent` — and these reflect *delivery only*, never payment. There is no `partially_paid`/`paid`, no allocation of a payment to invoices, no status recompute. Each project is a **credit-card-style ledger**: a chronological list of its `sent` invoices (charges) and payments (credits) with a single balance = `Σ(sent invoice totals) − Σ(payments)`. That project balance is the only payment-derived number, and it's computed on read, never stored. All four design artifacts above agree on this model.

## What's Being Built

A freelancer invoicing system: a freelancer creates and emails invoices; clients pay online by card (Stripe Checkout) or crypto (Coinbase Commerce); each payment is recorded against the **project** and lowers the project's balance; the freelancer is emailed when a payment is received, and the client receives a "payment received" receipt. The project presents like a credit-card statement (invoices + payments + balance). Invoices themselves are only `created` or `sent`.

## Planned Architecture

A **pnpm-workspace TypeScript monorepo** with four packages. One language (TypeScript) across the whole stack:

- `packages/shared/` — **Zod schemas are the single source of truth.** Every request/response DTO is a Zod schema; TS types come from `z.infer`. Both backend and frontend import these. Never define a DTO type twice — derive it.
- `packages/backend/` — **NestJS app** (Express platform) running as a **single AWS Lambda** behind API Gateway, wrapped via `@codegenie/serverless-express`. Routing happens inside Nest, not API Gateway. Uses `nestjs-zod` to validate requests against shared schemas and auto-generate the OpenAPI spec. Prisma → PostgreSQL (RDS Proxy fronts Postgres to avoid connection exhaustion under Lambda concurrency).
- `packages/frontend/` — **React + TypeScript** SPA: freelancer dashboard + client pay page. Imports shared schemas for form validation and a typed API client. Built to static files and served by **nginx on Amazon Lightsail** at `rain-spiro-demo.click` (no S3/CloudFront — demo-only, kept light on infra).
- `packages/infra/` — **AWS CDK (TypeScript)**, one app with **two stacks**. **ApiStack:** API Gateway (proxy integration; api-key auth is a NestJS guard, **not** usage plans), the Nest Lambda with provisioned concurrency = 1, version/alias, RDS Proxy, SES, an **EventBridge Scheduler nightly cron** that invokes the same Lambda for the payment-reconciliation sweep, and — **owned here** — the **Route 53 hosted zone for `rain-spiro-demo.click`**, an **ACM cert**, and the **API Gateway custom domain `api.rain-spiro-demo.click`**. **FrontendStack:** imports the hosted zone from ApiStack and adds the apex `rain-spiro-demo.click` A record → the Lightsail static IP. The nginx/Lightsail host itself is provisioned **outside CDK**; the SPA calls the API cross-origin via **CORS**.

Build `shared` first so `backend` and `frontend` resolve its types (use TypeScript project references).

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

## Commands (once scaffolded — none exist yet)

The spec implies these; create them as you build (§8, §10–11):

- `pnpm install` then build `shared` before `backend`/`frontend`.
- Backend tests are the whole suite — there are **no frontend tests by design**. Two layers:
  - **Unit (Jest):** send transition + invoice update, project-balance math (`Σ sent invoice totals − Σ payments`), key hashing, invoice-total math, Stripe/Coinbase signature verification — pure logic, no I/O.
  - **Component (Jest + Supertest + Testcontainers PostgreSQL):** every endpoint in-process against `app.getHttpServer()` with a real DB — no Lambda, no AWS.
- CI (GitHub Actions): test on PR, deploy on push to `main` via CDK + OIDC. The deploy job `needs:` the test jobs, so a failed test blocks deploy. CI also diffs the regenerated OpenAPI spec (e.g. `oasdiff`) — a breaking change fails the build unless the API major version was bumped.

## Observability

End-to-end OpenTelemetry (OTLP, vendor-neutral). ADOT Lambda layer runs an in-process collector; the Nest app uses the OTEL Node SDK with auto-instrumentations (HTTP/Express, nestjs-core, Prisma, AWS SDK). Per-endpoint server spans plus business metrics (`payments.processed`, `invoices.sent`, `webhooks.duplicate`). The webhook→payment path is the key trace. See §7.

## Key Decisions (ADRs in §12)

- **ADR-001:** Compute is API Gateway + Lambda (not ALB + ECS/Fargate) — chosen for cost and simplicity at demo scale; accepts a cold-start p99 tail. (Auth is app-managed in Nest, so it's not a deciding factor — see M1.)
- **ADR-002:** Endpoints are *code, not config* (proxy integration). Normal releases publish an immutable Lambda version and repoint a stable alias. Breaking changes freeze the old major as a pinned alias (`v1`) and route via custom-domain base-path mappings; the repo keeps only the latest major. **The DB is shared and not frozen** — schema-breaking changes require expand/contract migrations regardless of API versioning.
- **ADR-003:** IaC is CDK (not SAM) — one language across the repo and first-class constructs for the non-Lambda infra (RDS Proxy, SES, Route 53, ACM, the `api.rain-spiro-demo.click` custom domain).
