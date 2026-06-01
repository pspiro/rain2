Content is user-generated and unverified.

# Freelancer Invoicing System — Design & Implementation Plan

This document holds the specification, the implementation plan, and the architecture decision records for a freelancer invoicing system where a freelancer sends invoices and clients pay online by card or crypto.  

---

## 1\. Core User Story

1. A freelancer creates an invoice for a client and sends it.  
2. The client receives the invoice by email.  
3. The client pays online by card (Stripe) or crypto (Coinbase).  
4. A payment is recorded against the **project** — never against an individual invoice — and reduces the project's balance. Invoices are never "paid": an invoice is only `created` or `sent`. The project behaves like a credit-card statement — a chronological ledger of invoices (charges) and payments (credits) with a single balance.  
5. The freelancer is notified by email when a payment is received, and the client receives a "payment received" receipt.

---

## 2\. Technical Decisions

| Area | Decision |
| ----- | ----- |
| Frontend | React \+ TypeScript (freelancer dashboard \+ client pay page); built to static files and served by **nginx on Amazon Lightsail** at `rain-spiro-demo.click`. No S3/CloudFront — the frontend is demo-only and intentionally light on infra |
| Backend | AWS API Gateway → single Lambda running a NestJS app (Express platform, wrapped via `@codegenie/serverless-express`) |
| Shared code | TypeScript monorepo; a `shared` package holds Zod schemas \+ inferred types used by *both* frontend and backend |
| Database | PostgreSQL on Aurora Serverless v2, accessed via Prisma |
| Payments | Cards via Stripe Checkout \+ crypto via Coinbase Commerce (USDC only, on Base — no FX slippage). Both hosted pages with signed webhooks — no card data touches the backend, no PCI scope |
| Cold starts | Keep one Lambda instance warm (provisioned concurrency \= 1\) |
| Auth model | Freelancer API key (no user login) via `x-api-key`, validated in a NestJS guard against the stored `api_key_hash` (app-managed — **not** API Gateway usage-plan keys), scoping management/list endpoints. The freelancer "connects" by pasting this key into the SPA, which stores it client-side (`localStorage`) and sends it on every call — no Register/Login (see Phase 8). The pay page is public: `/create-freelancer`, `/checkout`, and `GET /get-pay-summary/{id}` (name + amount owed only) need no key; the full-ledger `GET /get-project/{id}` is freelancer-scoped. A client key is minted on client creation and is required by the client-portal endpoints (`/get-projects-for-client`, `/get-project-for-client/{id}`), which return only that client's own projects. Webhook routes are signature-verified instead |
| Email | Real emails via SES, using the owned domain `rain-spiro-demo.click` (also the frontend + API domain) |
| Testing | Backend-only suite: Jest unit \+ component (Supertest \+ Testcontainers) |
| CI/CD | GitHub Actions, auto-deploy on every commit to `main` |
| API docs | OpenAPI 3 \+ Swagger UI, auto-generated from the code (`nestjs-zod` → OpenAPI) |
| Architecture diagram | C4 model via Structurizr DSL (`.dsl` file) |
| IaC | AWS CDK (TypeScript, one language across the whole repo) |
| Domain & DNS | `rain-spiro-demo.click`, a Route 53 hosted zone **owned by the CDK ApiStack**. The SPA is served at the apex `rain-spiro-demo.click` (nginx on Lightsail; the apex A record is added by the FrontendStack, which imports the zone); the API is at the `api.rain-spiro-demo.click` subdomain (API Gateway custom domain \+ ACM cert, in ApiStack). The SPA calls the API cross-origin, permitted by CORS |

### Shared code between frontend and backend

A TypeScript monorepo (pnpm workspaces) with four packages:  
`packages/`  
  `shared/     ← Zod schemas = single source of truth; TS types via z.infer`  
  `backend/    ← NestJS app (imports shared)`  
  `frontend/   ← React app (imports shared)`  
  `infra/      ← AWS CDK (TypeScript)`

* `shared` holds Zod schemas for every request/response DTO (invoice, line item, project, client, payment). Types are derived with `z.infer`, so there's one definition, not parallel copies.  
* Backend uses `nestjs-zod` to (a) validate incoming requests against those schemas and (b) generate the OpenAPI spec from them.  
* Frontend imports the same schemas for form validation and the same inferred types for a typed API client.

Prisma \+ Lambda: Prisma manages its own connection pool, which can exhaust Postgres connections under Lambda concurrency. RDS Proxy addresses this. If cold-start bundle size becomes a concern, Drizzle ORM is a lighter alternative that also pairs with Zod (`drizzle-zod`).

### Payments: cards \+ crypto

Both methods use the provider's hosted checkout page, so card/crypto data never touches the backend:

* Cards → Stripe Checkout. Create a Checkout Session, redirect the client to Stripe's page, confirm via the `checkout.session.completed` webhook.  
* Crypto → Coinbase Commerce, **USDC only** (no FX slippage — the settled fiat value equals the charge). Create a charge, redirect to Coinbase's hosted page, confirm via the `charge:confirmed` webhook.

The client's pay page shows two buttons. Payment is **project-scoped**: the chosen method's checkout is created lazily when the button is clicked (so the project isn't pinned to one provider up front), charges the project's **current outstanding balance**, and attaches `project_id` as provider metadata so the webhook can resolve which **project** the payment belongs to. The money is applied to the project.  

Payment application is provider-agnostic: every confirmed payment — card or crypto — is recorded in the same `payment` table against the **project** and simply reduces the project's balance (§4). There is no per-invoice application, no allocation, and no status recompute. Both card and crypto payments just sum into the project balance. A future provider is one more webhook adapter feeding the same logic.  

---

## 3\. Invoice Status Model

**Two states only.** Status reflects *delivery*, not payment:  
`created  ──send──▶  sent`

| Status | Meaning |
| ----- | ----- |
| `created` | Invoice exists, not yet emailed (a draft) |
| `sent` | Emailed to client; counts toward the project balance |

The only transition is `created → sent`, set by `POST /send-invoice` (body `{invoiceId}`). **Payments never change invoice status** — there is no `partially_paid` or `paid`. An invoice has no dollar balance of its own. Whether a client owes money is a property of the **project**, expressed as the project balance (§4), not of any single invoice. A `sent` invoice's computed total contributes to the project balance; a `created` (draft) invoice contributes nothing until it is sent. **Invoices remain editable by the freelancer at any time, including after `sent` and even after payments have been recorded** — see §4. Editing a `sent` invoice changes its computed total and therefore the project balance; updating it automatically re-sends the corrected invoice to the client.  

---

## 4\. Data Model

Five tables: freelancer, client, project, invoice, payment.

### `freelancer`

| Column | Type | Notes |
| ----- | ----- | ----- |
| `id` | UUID PK |  |
| `name` | text |  |
| `email` | text UNIQUE | where payment-received notifications go (sent on every payment); unique across the system |
| `api_key_hash` | text | hash of the freelancer's API key (key shown once on creation) |
| `created_at` | timestamptz |  |

### `client`

| Column          | Type                          | Notes                                                     |
| --------------- | ----------------------------- | --------------------------------------------------------- |
| `id`            | UUID PK                       |                                                           |
| `freelancer_id` | UUID FK → freelancer NOT NULL | each client belongs to exactly one freelancer             |
| `name`          | text                          |                                                           |
| `email`         | text UNIQUE                   | where invoices are sent; unique across the system                                   |
| `api_key_hash`  | text                          | hash of the client's API key (key shown once on creation) |
| `created_at`    | timestamptz                   |                                                           |

### `project`

| Column | Type | Notes |
| ----- | ----- | ----- |
| `id` | UUID PK |  |
| `freelancer_id` | UUID FK → freelancer NOT NULL | denormalized for freelancer-scoped queries |
| `client_id` | UUID FK → client NOT NULL | each project is tied to exactly one client |
| `name` | text NOT NULL | human-facing project name (required) |
| `description` | text |  |
| `date_started` | date, nullable | when work on the project began (display only; optional on create) |
| `estimated_amount` | numeric(18,2) | expected total for the project (display only) |
| `not_to_exceed_amount` | numeric(18,2), nullable | optional soft target shown in the UI (display only — not enforced; omit to leave unset) |
| `created_at` | timestamptz |  |

A project groups invoices for a client. The not-to-exceed (NTE) amount is **display-only** — a soft target shown in the UI; it is not enforced, and the freelancer may bill past it.

The **project is where balance lives** (computed, never stored, like invoice totals): `balance = Σ(sent invoice totals) − Σ(payment amounts)`. Only `sent` invoices count — a `created` draft contributes nothing until sent. A positive balance is owed; zero is settled; negative is client credit (overpayment). This project-level number is the headline figure; individual invoices carry a delivery status only and never a balance.

**The project reads like a credit-card statement.** The UI (and the `GET /get-project/{id}` response) shows a single chronological **transaction ledger** that interleaves the project's `sent` invoices (charges, +total) and payments (credits, −amount), with the current balance shown. The ledger lists charges and credits but carries no per-line running balance — only the single project balance is reported (it is order-independent). Invoices and payments are independent ledger entries — no line links a payment to an invoice. **Display sort:** entries are ordered ascending by date (invoice `invoice_date`, payment `received_at`, compared by calendar date); when an invoice and a payment fall on the **same date, the invoice sorts before the payment**. Remaining ties break by the entry's underlying timestamp (invoice `created_at` / payment `received_at`) then by `id`, so the order is deterministic. This is display only — it never affects the balance.

### `invoice`

| Column                      | Type                          | Notes                                                       |
| --------------------------- | ----------------------------- | ----------------------------------------------------------- |
| `id`                        | UUID PK                       |                                                             |
| `project_id`                | UUID FK → project NOT NULL    | each invoice is tied to exactly one project; freelancer and client are reached via the project (not stored on the invoice) |
| `invoice_date`              | date NOT NULL                 | the date on the invoice                                     |
| `line_items`                | JSONB NOT NULL                | array of line items (see below); ≥ 1 required               |
| `tax_rate`                  | numeric(6,4) NOT NULL DEFAULT 0 | applied to the pre-tax total (e.g. `0.0825`); defaults to 0 |
| `status`                    | text/enum                     | `created` / `sent` (delivery only — never reflects payment) |
| `created_at` / `updated_at` | timestamptz                   |                                                             |

Line items are stored inline as a JSONB array — no separate table. Each element:  
json  
`{ "date": "2026-05-12", "description": "Backend API work", "hours": 6.5, "rate": 150.00 }`  
Billing is hourly; flat-fee or expense lines are expressed via the `hours`/`rate` fields (e.g. `hours: 1`, `rate: <amount>`).  
Amount is not stored. The invoice total is computed on demand: `subtotal = Σ(hours × rate)` over line items, then `total = subtotal × (1 + tax_rate)`. A CHECK or application-level validation enforces at least one line item. `tax_rate` defaults to 0 when omitted. All amounts are in **USD** — the system is single-currency. Each invoice `total` is rounded to cents (2 dp, half-up) before it contributes to the project balance.  
Invoices are editable at any time. Line items, tax rate, and invoice date can be edited by the freelancer whenever — while `created`, after `sent`, and even after payments have been recorded against the project — via `POST /update-invoice` (§5). Editing recomputes the invoice total and therefore the project balance. If the invoice has already been sent, updating it automatically re-sends the corrected invoice to the client.

### `payment`

| Column | Type | Notes |
| ----- | ----- | ----- |
| `id` | UUID PK |  |
| `project_id` | UUID FK → project NOT NULL | the payment lands on the project and reduces its balance |
| `provider` | text | `stripe` or `coinbase` |
| `method` | text | `card` or `crypto` |
| `amount` | numeric(18,2) | gross amount received |
| `currency` | text | always `USD` (single-currency system) |
| `provider_event_id` | text UNIQUE | for idempotency — dedupes webhook replays (both providers) |
| `tx_hash` | text nullable | on-chain reference (crypto only) |
| `received_at` | timestamptz |  |

A payment is **made for and applied to the project**: it links to `project_id` and reduces the project's balance. There is no allocation, no oldest-first fill, and no per-invoice balance — a payment is just a credit on the project.  

**The only derived number is the project balance**, a pure function of the project's `sent` invoices and its payments:  
`balance = Σ(sent invoice totals) − Σ(payment amounts)`  
where `Σ payments` is a single `SELECT SUM(amount) FROM payment WHERE project_id = ?` and `Σ(sent invoice totals)` is computed from each sent invoice's line items. A negative balance is client credit (overpayment); a later invoice naturally consumes it because it is just another term in the same sum. Nothing is recomputed or written when a payment arrives beyond inserting the payment row.  

Freelancer-views-client-payments query: join `payment → project → client`, filter by `client_id`, scoped to the freelancer.  

Payment-applied logic (provider-agnostic). On either provider's webhook → verify signature → idempotent check (`provider_event_id`, dedupe replays) → resolve the project (via `project_id` in provider metadata) → insert the payment row against `project_id` → email the freelancer (payment received) and the client (a "payment received" receipt). That's it: no status recompute, no allocation pass. Card and crypto payments simply sum into the project balance. **Refunds, chargebacks, and disputes are not modeled yet (known TODO);** when added, a reversing negative `payment` row would raise the balance.

**Reconciliation (webhook fallback).** Webhooks are the *fast* path, not the *only* path. A **nightly scheduled job** (EventBridge cron → the same Nest app) lists each provider's recent transactions — Stripe `checkout.session.completed` events / charges and Coinbase confirmed charges, since a stored last-run cursor — and feeds any payment **not already recorded** through the *same* idempotent application path (resolve `project_id` from metadata → insert → email), deduped on `provider_event_id`. So a webhook that was missed or permanently failed is picked up on the next run and inserted **exactly once**; a payment already recorded by webhook is simply skipped. This needs **no** stored `stripe_session_id` / `coinbase_charge_id` — the provider list APIs return the event id and the `project_id` metadata — only a small last-run cursor (e.g. an SSM parameter or a one-row table). Cadence is tunable (more frequent if the missed-payment window must be tighter); nightly is the baseline.  

> **Concurrency.** Because a payment is a plain idempotent insert and the balance is computed on read (never stored), two webhooks for the same project need no serialization — there is no shared mutable total to protect. The `UNIQUE (provider_event_id)` constraint alone guarantees exactly-once ingest under replays and races.  

Cardinality: freelancer 1—N client, client 1—N project, project 1—N invoice, **project 1—N payment**. A payment belongs to a project. Each client belongs to exactly one freelancer; each project to exactly one client; each invoice to exactly one project. Line items live inside the invoice as JSONB; payments carry no inline allocation.  

---

## 5\. API Surface (OpenAPI)

| Method | Path                             | Auth                             | Purpose                                                                                                                                          | My Notes                              |
| ------ | -------------------------------- | -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------- |
| POST | `/create-freelancer` | none (public) | create freelancer, returns one-time API key |  |
| POST | `/create-client` | freelancer key | create client, returns one-time API key |  |
| GET | `/get-clients` | freelancer key | clients for the calling freelancer (no API key in the projection) |  |
| POST | `/create-project` | freelancer key | create project (tied to a client) |  |
| POST | `/create-invoice` | freelancer key | create invoice under a project (`created`) |  |
| POST | `/send-invoice` | freelancer key | body `{invoiceId}`; email client the pay-page link, → `sent` |  |
| POST | `/update-invoice` | freelancer key | body `{invoiceId, …}`; edit invoice date / line items / tax rate at any status (incl. after `sent`/paid); auto-re-sends if already `sent` |  |
| POST | `/checkout` | none (public) | body `{projectId, method}`; charges the project's current outstanding balance (requires balance > 0); lazily creates the Stripe session or Coinbase charge, returns hosted-checkout URL |  |
| GET | `/get-invoice/{id}` | freelancer key | invoice detail \+ status (`created`/`sent`) \+ computed total |  |
| GET | `/get-invoices?clientId=&projectId=` | freelancer key | invoices for the freelancer; optional `clientId` and/or `projectId` filters |  |
| GET | `/get-projects` | freelancer key | projects for the freelancer (each with computed balance); optional `?clientId=` filter |  |
| GET | `/get-project/{id}` | freelancer key | the freelancer's own project: computed balance \+ the credit-card-style transaction ledger (sent invoices \+ payments, chronological); 404 if not theirs |  |
| GET | `/get-pay-summary/{id}` | none (public) | pay-page summary: **project name \+ amount owed only** (no ledger, no ids, no description) |  |
| GET | `/get-projects-for-client` | client key | the calling client's projects (id \+ name only) |  |
| GET | `/get-project-for-client/{id}` | client key | the client's own project with full `invoices` \+ `payments` arrays; verifies the project belongs to the client (else 404) |  |
| GET | `/get-payments?clientId=&projectId=` | freelancer key | payments for the freelancer; optional `clientId` and/or `projectId` filters |  |
| POST | `/webhooks/stripe` | signature-verified (not api-key) | card payment notification |  |
| POST | `/webhooks/coinbase` | signature-verified (not api-key) | crypto payment notification |  |

**Path-parameter convention:** a path parameter only ever appears at the **end** of the URL (`/get-invoice/{id}`, `/get-project/{id}`). Anything that would otherwise be a mid-path segment is instead a query parameter (`?clientId=`, `?projectId=`) for GETs or a field in the POST body (`{invoiceId}` for `/send-invoice` and `/checkout`). No endpoint has a parameter in the middle of its path.  
The freelancer `GET` list endpoints are implicitly scoped to the calling freelancer (derived from the API key), so a freelancer only sees their own clients, projects, invoices, and payments. The optional `clientId`/`projectId` filters narrow within that scope. The two **client-portal** endpoints (`/get-projects-for-client`, `/get-project-for-client/{id}`) are scoped to the calling **client** via the *client* API key — a client sees only its own projects, and `/get-project-for-client/{id}` returns 404 if the project belongs to a different client. List endpoints return the full set — there is **no pagination**, by design (not now or later).  
Both webhook routes verify the provider's signature header, are idempotent, resolve the **project** via `project_id` in provider metadata, and return 200 fast. `/send-invoice` emails a link to the project pay page; the actual checkout is created on demand by `/checkout` when the client picks a method. `/checkout` and `GET /get-pay-summary/{id}` are public (no api-key), so the pay page works without a credential. The public summary exposes only the project name and amount owed — not the full ledger, which is freelancer-scoped on `/get-project/{id}`.

---

## 6\. Component Architecture

`React SPA ──HTTPS──▶ API Gateway (proxy integration — forwards everything; api-key auth is a Nest guard)`  
                          `│`  
                          `▼`  
              `┌───────────────────────────┐`  
              `│  Lambda: NestJS app        │   (one function, provisioned concurrency = 1)`  
              `│  ┌─────────────────────┐   │`  
              `│  │ Controllers/Modules │   │──▶ PostgreSQL (via Prisma + RDS Proxy)`  
              `│  │  - clients          │   │──▶ Stripe Checkout API (card session)`  
              `│  │  - projects         │   │──▶ Coinbase Commerce API (crypto charge)`  
              `│  │  - invoices         │   │──▶ SES (email client on send)`  
              `│  │  - payments         │   │──▶ SES (email freelancer + client on payment received)`  
              `│  │  - webhooks ◀────────────── Stripe + Coinbase signed callbacks`  
              `│  └─────────────────────┘   │`  
              `└───────────────────────────┘`

* The entire Nest app runs in one Lambda behind an API Gateway proxy integration; routing happens inside Nest. Provisioned concurrency \= 1 keeps the whole app warm.  
* API-key auth is an app-managed hashed key validated in a NestJS guard inside the Lambda (`x-api-key` checked against `api_key_hash`) — there are no API Gateway usage-plan keys. The guard exempts the public pay-page routes (`/create-freelancer`, `/checkout`, `GET /get-pay-summary/{id}`) and the `/webhooks/*` routes (verified by provider signature instead); CORS preflight `OPTIONS` requests are answered before the guard runs. The full-ledger `GET /get-project/{id}` is **freelancer-scoped, not public** — it requires the freelancer key and 404s for non-owners. The two client-portal endpoints (`GET /get-projects-for-client`, `GET /get-project-for-client/{id}`) require the *client* key and are scoped to that client. Because usage plans are gone, rate-limiting is no longer keyed to api-keys. Instead a **stage-level default throttle** on API Gateway applies to **every request across the whole API** — a steady-state **20 req/s with a burst of 40** (tunable). This is a single global ceiling shared by all callers (authenticated and public alike), not a per-key quota; it protects the one warm Lambda and caps the public abuse vectors (`/create-freelancer`, `/checkout`). A per-IP WAF rate rule can be layered on later for fairness, but the baseline limit is the global stage throttle.  
* DB access via Prisma; RDS Proxy fronts Postgres to avoid connection exhaustion under concurrency.  
* **Hosting & origins (CORS).** The SPA is static files served by **nginx on an Amazon Lightsail instance** at `https://rain-spiro-demo.click` (TLS via Let's Encrypt); the API is at `https://api.rain-spiro-demo.click` (an API Gateway custom domain). The two are **different origins**, so the Nest app enables **CORS** (`app.enableCors`, in Nest — not at the gateway) with this allowlist:
  * **Allowed origin:** `https://rain-spiro-demo.click` (the SPA's exact origin; not `*`).
  * **Allowed methods:** `GET, POST, OPTIONS` (the only verbs the API uses).
  * **Allowed request headers:** `x-api-key`, `Content-Type`.
  * **Credentials:** not used — the key travels in the `x-api-key` header, not a cookie, so `Access-Control-Allow-Credentials` stays off.
  * **Preflight:** browsers send an `OPTIONS` preflight with **no** `x-api-key`; the CORS layer answers it (204) and **short-circuits before the api-key guard**, so preflights are never 401'd. The guard only runs on the actual `GET`/`POST`.
  The webhook callbacks (server-to-server) and the provider hosted-page redirects are not browser XHR, so they need no CORS.

---

## 7\. Observability (OpenTelemetry)

End-to-end OTEL tracing \+ metrics, vendor-neutral via OTLP so the backend is pluggable (CloudWatch \+ X-Ray, or New Relic / Grafana / Tempo).

### Wiring on Lambda

* The ADOT (AWS Distro for OpenTelemetry) Lambda layer runs an in-process collector that batches and exports spans/metrics over OTLP, so the handler doesn't block on export.  
* The Nest app uses the OpenTelemetry Node SDK with auto-instrumentations: HTTP/Express (server spans), `@opentelemetry/instrumentation-nestjs-core` (controller/handler spans), Prisma (`@prisma/instrumentation`), and AWS SDK \+ outbound HTTP (Stripe/Coinbase/SES calls).  
* Flush-before-freeze: because Lambda freezes between invocations, the layer flushes on each invocation boundary (cf. ADR-001).

### Tracing — spans per endpoint

Every request produces a trace rooted at a server span named by route (e.g. `POST /checkout`), with child spans for the work inside:  
`POST /checkout`  
 `└─ CheckoutController.create            (nestjs span)`  
     `├─ CheckoutService.createSession     (internal span)`  
     `├─ prisma:query project              (db span)`  
     `└─ HTTP POST api.stripe.com          (outbound span)`  
The webhook → payment path is the key trace: `POST /webhooks/stripe → verify signature → prisma insert payment (against project) → SES send (payment-received email + client receipt)`. There is no status-recompute step. Stripe/Coinbase don't propagate W3C trace context, so each webhook roots a new trace.

### Metrics

Standard HTTP metrics plus business metrics, emitted via the OTEL Metrics API:

| Metric | Type | Notes |
| ----- | ----- | ----- |
| `http.server.requests` | counter | request rate ("messages/sec") derived backend-side, sliced by route \+ status |
| `http.server.duration` | histogram | per-endpoint latency (p50/p95/p99), `route` attribute |
| `http.server.errors` | counter | 4xx / 5xx by route |
| `payments.processed` | counter | by `provider` (stripe/coinbase) and `method` (card/crypto) |
| `payments.amount` | histogram | payment size distribution |
| `invoices.sent` | counter | invoice `created → sent` transitions |
| `webhooks.duplicate` | counter | idempotent replays caught |

Rate metrics on Lambda: "messages per second" is computed in the metrics backend by rating the `http.server.requests` counter across the fleet of short-lived envs, rather than held in-process (cf. ADR-001).

### Testing observability

A test can register an in-memory span exporter to assert that the webhook handler emits the expected spans and increments `payments.processed`.  

---

## 8\. CI/CD — How Auto-Deploy Works

Trigger: every push to `main` deploys; PRs run tests only (no deploy).  
Gating: the deploy job `needs:` the test jobs. Any failed test fails the workflow and the deploy never runs — the "tests stop the deployment" guarantee is enforced by job dependencies, not a manual check.  
GitHub Actions pipeline stages:

1. Checkout \+ setup Node (single toolchain for the whole monorepo).  
2. Install \+ build — `pnpm install`, then build `shared` first so backend and frontend resolve its types.  
3. Unit tests — `jest` across `shared` \+ `backend`. Fails fast.  
4. Component tests — every endpoint against the Nest app in-process via Supertest (`app.getHttpServer()`), with a Testcontainers PostgreSQL. No Lambda/AWS needed.  
5. API-change gate (`oasdiff`) — guards the API contract so it can't break by accident. **`oasdiff` is a CLI tool that compares two versions of an OpenAPI spec and classifies every difference as either *breaking* or *non-breaking*.** A *breaking* change is anything that could break an existing caller (frontend or third party): a removed or renamed endpoint or field, a newly-required parameter, a changed type. A *non-breaking* (additive) change is safe: a new endpoint, or a new optional field. In CI we regenerate the spec from the code (`nestjs-zod` produces it from the Zod schemas) and run `oasdiff` against the committed `openapi.yaml`:
   * a non-breaking change → **passes**;
   * a breaking change → **fails the build**, *unless* the API **major** version was bumped — the leading number of `info.version` (e.g. `1.4.2 → 2.0.0`). Bumping the major is how you say "yes, this break is intentional, and it ships as a new major" (`/v2`, per ADR-002). A patch or minor bump (`1.4.2 → 1.4.3` or `→ 1.5.0`) does **not** clear the gate; only a major bump does.

   The point: you can't silently ship a contract break — CI forces you to either keep it backward-compatible or explicitly declare a new major version.  
6. Package — bundle the Nest Lambda (esbuild) and synth CDK.  
7. Deploy — `cdk deploy` via GitHub Actions OIDC (assume-role, no long-lived keys). This:  
   * publishes a new immutable Lambda version,  
   * shifts the `live` alias to it (provisioned concurrency rides the alias, so the warm instance follows the release),  
   * applies any API Gateway diff — usually none, because endpoints live in Nest, not API Gateway (see below).  
8. Smoke test (optional) — hit a health route on the deployed alias; on failure, repoint the alias to the previous version (instant rollback).  
9. Frontend — build React, then deploy the static bundle to the **nginx web root on the Lightsail instance** (rsync/scp over SSH) and reload nginx. There is no CDN cache-invalidation step — nginx serves the files directly, and cache-busting comes from hashed asset filenames.

### Lambda versions & alias

Every deploy publishes a numbered, immutable version; API Gateway integrates with a stable alias (`live`) rather than a version. Rollback is repointing the alias; provisioned concurrency attaches to the alias (not `$LATEST`), so the warm instance always tracks the current release. A CodeDeploy canary (10% → 100% with auto-rollback on CloudWatch alarms) can be layered on later.

### How API Gateway fits in

With the proxy integration, API Gateway is a thin front door: one catch-all route forwards everything to the Lambda, and Nest does the routing. Consequences:

* Adding or changing an endpoint \= pure Nest code. API Gateway's definition doesn't change, so there's nothing to "deploy to API Gateway" and nothing to flag at check-in. Ship the Lambda; the endpoint exists.  
* The API Gateway deploy is declarative — `cdk deploy` derives the diff from your code. If you only touched Nest, that diff is empty.  
* API Gateway's definition changes only for cross-cutting front-door concerns: custom domains, stage-level throttling, or WAF rules — still code, in the infra package. (Auth lives in Nest, so adding a public or auth-exempt path is pure Nest code, not a gateway change.)

### API versioning (breaking vs non-breaking)

* Non-breaking (additive): new endpoint, new optional field/param. Stays within the current major. Code-only in the proxy model.  
* Breaking: removed/renamed field or endpoint, changed required params, changed semantics/shape. Introduce a new major (`/v2`) so existing clients keep working; deprecate the old major later.  
* Major versions are frozen as immutable artifacts (see ADR-002): publish the new code as a new Lambda version \+ alias (`v2`), and leave the old alias (`v1`) pinned to its old version. The repo keeps only the latest major. Custom-domain base-path mappings route `/v1` → v1 alias and `/v2` → v2 alias, stripping the prefix so each frozen Lambda serves the paths it was built for. The deprecated alias runs at PC=0.  
* NestJS URI versioning stays available for cheap non-breaking coexistence inside a major, or for a major that needs ongoing maintenance rather than freezing.  
* Watch the database: freezing code doesn't freeze the shared schema. Contract-shaped breaks are handled by the version split; schema-breaking changes still require expand/contract migrations (ADR-002).

Secrets (documented in README): AWS role ARN, Stripe secret key \+ webhook signing secret, Coinbase Commerce API key \+ webhook shared secret, SES-verified domain, DB connection params, and the Lightsail SSH host \+ deploy key used to publish the frontend bundle.  

---

## 9\. Deliverables Checklist

*  TypeScript monorepo with shared Zod-schema package  
*  React \+ TS frontend (dashboard \+ pay page) consuming shared schemas  
*  NestJS backend on a single warm Lambda  
*  PostgreSQL schema \+ migrations (Prisma)  
*  Stripe Checkout (cards) \+ Coinbase Commerce (crypto) \+ signature-verified, idempotent webhooks  
*  SES email: invoice send \+ payment-received notification  
*  Backend test suite: Jest unit \+ component (every endpoint, in-process via Supertest \+ Testcontainers)  
*  OpenTelemetry tracing \+ metrics (ADOT layer, per-endpoint spans, request-rate \+ business metrics)  
*  AWS CDK (TypeScript) infra incl. provisioned concurrency \+ RDS Proxy  
*  GitHub Actions CI/CD \+ teardown  
*  Auto-generated OpenAPI 3 \+ Swagger UI  
*  C4 Structurizr DSL diagram  
*  README: zip → repo → secrets → deployed

---

## 10\. Implementation Plan (build order)

### Phase 0 — Repo scaffold

* pnpm-workspace monorepo: `packages/shared`, `packages/backend` (NestJS), `packages/frontend` (React), `packages/infra` (CDK TS), plus `/docs` (OpenAPI export, C4 DSL, ADRs).  
* TypeScript project references so `backend`/`frontend` consume `shared`. Add Jest, Supertest, Testcontainers, Prisma, `nestjs-zod`, `@codegenie/serverless-express`, Coinbase Commerce \+ Stripe SDKs, OpenTelemetry Node SDK \+ auto-instrumentations.

### Phase 1 — Shared schemas \+ database

* Define Zod schemas in `shared` for every DTO (line item, invoice, project, client, payment) → export inferred types.  
* Prisma schema \+ migration for the five tables \+ indexes (FK indexes, unique on `provider_event_id`).  
* Local PostgreSQL via Docker for dev.

### Phase 2 — Core domain \+ modules

* Invoice send transition (`created → sent`) and invoice-total computation as pure, unit-tested functions (framework-agnostic). Invoices stay editable after send (`POST /update-invoice`). No payment-driven states exist.  
* Nest modules \+ controllers: freelancers and clients (one-time key generation \+ hashing on creation), projects, invoices.  
* Invoice-total computation and project-balance computation (`Σ sent invoice totals − Σ payments`) as injectable, unit-tested services.  
* Prisma repository/service layer.

### Phase 3 — Send \+ checkout

* `POST /send-invoice` (body `{invoiceId}`): email client the pay-page link via SES, transition → `sent`.  
* `POST /checkout` (body `{projectId, method}`): for the project's current outstanding balance, create the Stripe Checkout session or Coinbase charge (with `project_id` in metadata), return the hosted URL. The server sets the provider success/return URL to the static `/pay/complete` confirmation page and the cancel URL back to the project pay page (no balance refresh on return — the webhook records the payment).

### Phase 4 — Webhooks \+ payment application

* `POST /webhooks/stripe` and `POST /webhooks/coinbase`: verify signature → resolve the project via metadata → idempotent insert of the payment against `project_id` (provider-agnostic) → email the freelancer (payment received) and the client (payment receipt). No allocation, no status recompute.  
* **Nightly reconciliation sweep:** an EventBridge-scheduled job lists each provider's recent transactions (since a stored cursor) and replays any **missed** payments through the same idempotent insert path — the webhook fallback. Stores only a last-run cursor; relies on `provider_event_id` for exactly-once, so it never double-counts a payment a webhook already recorded.
* Test hardest: replays (dedupe on `provider_event_id`), multiple payments summing into the project balance, overpayment leaving negative (credit) balance, mixed card+crypto, both providers, concurrent webhooks on one project (no lost inserts), and **reconciliation re-inserting a missed payment exactly once / skipping ones already ingested**.

### Phase 5 — Infra (CDK TypeScript)

* One CDK **app** with **two stacks**, deployable independently (`cdk deploy ApiStack` / `cdk deploy FrontendStack`):
  * **ApiStack** — all API-side infra: API Gateway (proxy integration) with a **stage-level default throttle (20 req/s, burst 40)** applied to all routes as a global rate limit, single Nest Lambda, provisioned concurrency \= 1 (version/alias), RDS Proxy, SES, and an **EventBridge (Scheduler) nightly cron** that triggers the payment-reconciliation sweep (invokes the same Lambda). **This stack owns the shared Route 53 hosted zone for `rain-spiro-demo.click`**, the **ACM cert**, and the **API Gateway custom domain `api.rain-spiro-demo.click`**. Api-key auth is a NestJS guard (validates `x-api-key` against `api_key_hash`), not API Gateway usage plans; the Nest app enables **CORS** for the SPA origin.
  * **FrontendStack** — **imports the hosted zone from ApiStack** (a cross-stack reference, auto-wired by CDK since they share one app) and adds the **apex A record `rain-spiro-demo.click` → the Lightsail static IP**. The Lightsail instance + nginx that actually serve the React bundle are provisioned **outside CDK** (the frontend is demo-only and intentionally light on infra). There is **no S3/CloudFront**.

**Operational notes (two-stack wiring):**

* **Deploy / teardown order.** Because `FrontendStack` imports the hosted zone from `ApiStack`, CDK enforces the dependency: deploy **ApiStack first**, then FrontendStack; tear down in **reverse** (FrontendStack first). CloudFormation refuses to delete ApiStack while FrontendStack still references the exported zone, so there's no accidental zone deletion out from under the apex record.
* **Lightsail static IP is an out-of-band input.** The instance is provisioned outside CDK, so FrontendStack must not hardcode its IP. The manual provisioning step **writes the Lightsail static IP to an SSM Parameter** (e.g. `/rain/frontend/lightsail-ip`); FrontendStack reads it at synth/deploy and builds the apex A record from it. Re-running FrontendStack after an IP change repoints DNS — no code edit.
* **ACM cert: regional, in `us-east-1`.** The `api.rain-spiro-demo.click` custom domain uses a **regional** API Gateway endpoint with its ACM cert **in the API's region (`us-east-1`)** — deliberately *not* edge-optimized, since an edge-optimized custom domain is CloudFront-backed and we removed CloudFront on purpose. The cert is **DNS-validated** via records ApiStack adds to the zone it owns (self-contained — no manual validation step).
* **Registrar → Route 53 delegation (one-time, manual).** `rain-spiro-demo.click` is a registered domain; ApiStack creates the **hosted zone**, which mints a set of name servers on first deploy. The **registrar's NS records must be pointed at that zone's name servers** once, by hand, after the first ApiStack deploy. (Automatic only if the domain is registered in Route 53 Registrar; otherwise update NS at whatever registrar holds the `.click` domain.) Until delegation propagates, neither the API cert validation nor public DNS resolves.

### Phase 6 — Tests

* Unit (Jest): send transition, key hashing, project-balance math, invoice-total math, Stripe \+ Coinbase signature verification.  
* Component (Supertest \+ Testcontainers Postgres): every endpoint in-process against a real DB; webhook idempotency and project-balance changes after payments, for both providers.

### Phase 7 — Observability (OpenTelemetry)

* Wire the OTEL Node SDK \+ auto-instrumentations (HTTP, nestjs-core, Prisma, AWS SDK) into the Nest bootstrap.  
* Add the ADOT Lambda layer \+ OTLP exporter (target CloudWatch/X-Ray or New Relic).  
* Emit business metrics (`payments.processed`, `invoices.sent`, `webhooks.duplicate`); confirm per-endpoint spans \+ request-rate appear in the backend.  
* Add an in-memory-exporter test asserting the webhook path emits the expected spans/metrics.

### Phase 8 — Frontend

* **Connect (no login):** there is no username/password and no Register/Login screen — the freelancer's API key *is* the credential. A **Connect** button opens a small screen where the freelancer pastes their key; the SPA stores it in `localStorage` and the typed API client attaches it as the `x-api-key` header on every subsequent backend call. A **Disconnect** action clears it. The key is shown once at `/create-freelancer` time, so first-run onboarding is: create freelancer → copy the one-time key → Connect. (Storing the key in `localStorage` is an accepted XSS trade-off at demo scale — it's a bearer credential, so anyone holding it can act as the freelancer.) The SPA is served from `https://rain-spiro-demo.click` and targets the API at `https://api.rain-spiro-demo.click` (configured via build-time env); the calls are cross-origin and rely on the API's CORS allowance for the SPA origin.  
* Dashboard: create client, **pick an existing client from the `/get-clients` list** when creating a project/invoice, create/send invoice, and a per-project **credit-card-style statement** — the chronological ledger of sent invoices and payments with the balance at the bottom.  
* Pay page: two buttons (Pay with card / Pay with crypto) → call `/checkout` → redirect to the provider's hosted page. The checkout's **success/return URL is a static confirmation page** (`/pay/complete`, served by nginx) that simply says *"Payment received — you may now close this page."* — no redirect back into the dashboard, no `get-pay-summary` lookup, no refresh. (The cancel URL returns to the project pay page so the client can retry or switch method.) The payment itself is recorded by the **async provider webhook** — the source of truth — so the freelancer sees it land in their dashboard and the client gets an emailed receipt; the confirmation page deliberately does **not** try to show the updated balance, which sidesteps the async race entirely. No polling, websocket, or "pending" state.

### Phase 9 — CI/CD \+ docs

* GitHub Actions workflow (test on PR, deploy on main, OIDC).  
* Swagger UI from the auto-generated OpenAPI spec (export the spec to `/docs` in CI).  
* Structurizr `.dsl` C4 diagram (System Context \+ Container levels).  
* ADRs (Section 12): ADR-001 (compute), ADR-002 (API change management \+ versioning \+ deployment), ADR-003 (IaC: CDK vs SAM).  
* README with full deploy \+ teardown.

---

## 11\. Test Plan (backend only)

Two layers: unit (pure logic, no I/O) and component (every API endpoint exercised against the Nest app in-process via Supertest \+ a Testcontainers PostgreSQL — no Lambda, no AWS). Both run in CI and gate deployment.

| Layer | Tool | Covers |
| ----- | ----- | ----- |
| Unit | Jest | send transition, project-balance math, key hashing, invoice-total math, signature verification |
| Component | Jest \+ Supertest \+ Testcontainers (PostgreSQL) | every endpoint end-to-end against a real DB, in-process |
| Idempotency | component | duplicate `provider_event_id` inserts once (Stripe \+ Coinbase) |
| Payment math | unit \+ component | single, multi-payment, overpayment, mixed card+crypto → correct project balance |
| Project balance | unit \+ component | balance = Σ(sent invoice totals) − Σ(payments); a `created` draft does not count until sent; overpayment → negative (credit) balance; balance is order-independent (no fill, no allocation) |
| Invoice total | unit | Σ(hours×rate) × (1+tax\_rate), rounded to cents half-up; ≥1 line item enforced |
| Invoice update | component | `POST /update-invoice` edits date/line items/tax rate at any status (incl. after `sent`/paid); recomputes total; auto-re-sends if already `sent` |
| Contract | OpenAPI validation | responses match the auto-generated spec; shared Zod schemas validate request/response shapes |
| API-change gate | `oasdiff` in CI | breaking spec change fails the build unless the **major** version was bumped |
| Telemetry | in-memory OTEL exporter | webhook path emits expected spans \+ increments `payments.processed` |

---

## 12\. Architecture Decision Records

### ADR-001 — Compute: API Gateway \+ Lambda vs ALB \+ ECS/Fargate

Status: Accepted — API Gateway \+ Lambda.  
Context. Demo deployment. Priorities, in order: low latency, low cost. Throughput is explicitly *not* a goal. The backend is a NestJS app using Prisma against Postgres, with API-key auth and Stripe/Coinbase webhooks. Two hosting options were weighed.  
Options.

| Dimension | API Gateway \+ Lambda | ALB \+ ECS/Fargate |
| ----- | ----- | ----- |
| Warm latency (p50) | Low once warm (provisioned concurrency \= 1\) | Low and consistent — always booted |
| Tail latency (p99) | Cold-start tail under concurrency; Prisma \+ Nest cold starts are heavy (\~1–3s) | No cold-start tail; bootstrap paid once |
| DB connections | Re-established per cold env; leans on RDS Proxy | Persistent warm pool in the container |
| Cost at rest (demo) | \~$5–12/mo (provisioned concurrency); requests are pennies | \~$25–35/mo: ALB \~$16/mo fixed \+ task \~$9–18/mo |
| API-key auth | App-managed hashed key in a NestJS guard (same either way); global rate-limit via stage throttle | App-managed hashed key in a NestJS guard; rate-limit via WAF |
| Infra to build | Minimal | Image, ECR, task def, service, target group, health checks |
| Websockets / long jobs | More complex | Native (but not needed — no live updates; the pay page is refreshed manually) |

*(Approximate us-east-1 figures, demo-scale, excluding the shared Aurora cost.)*  
Decision rationale.

1. Cost. Lambda's "scale to zero" advantage is partly neutralized by the low-latency requirement (which pushes toward provisioned concurrency), but ALB's \~$16/mo fixed floor makes Fargate structurally more expensive at demo traffic. Lambda still wins.  
2. Auth fit. Neutral. Auth is an app-managed hashed key validated in a NestJS guard (M1 resolution), identical on either platform — it no longer favors API Gateway. (Earlier drafts leaned on native usage-plan keys; that approach was dropped.)  
3. Simplicity. Far less infrastructure to build and tear down.

Consequences / accepted trade-offs.

* Fargate would give more consistent p99 latency (no cold-start tail, warm Prisma pool) and is the better call if traffic becomes bursty/concurrent.  
* OTEL rate metrics ("messages/sec") and in-process metric aggregation are more natural on a long-lived task; on Lambda they're rated backend-side across short-lived envs (Section 7).  
* Cost lever: for a controlled live demo, provisioned concurrency can be dropped in favor of a pre-demo warm-up request (or EventBridge ping), cutting compute to \~$0–1/mo while keeping the demo path warm.  
* App Runner is a cheaper container alternative than ALB \+ Fargate if a container path is ever preferred.

### ADR-002 — API change management, Lambda versioning, and deployment

Status: Accepted.  
Context. The API will evolve (new endpoints, occasional breaking changes). CI/CD must (a) block deployment on any failed test, (b) deploy a new Lambda version on success, and (c) handle API changes without manual, error-prone steps.  
Decision.

1. Proxy integration makes endpoints code, not config. API Gateway forwards `ANY /{proxy+}` to the Lambda; NestJS routes internally. Adding/changing endpoints within a version changes no API Gateway resources — no separate "deploy to API Gateway" step; `cdk deploy` derives an (empty) API Gateway diff from the code.  
2. Versions \+ alias for normal releases. Each deploy publishes an immutable numbered version; the current API integrates with a stable alias. Rollback \= repoint the alias. Provisioned concurrency attaches to the alias so the warm instance tracks the release.  
3. Test gating. The deploy job depends on the unit \+ component jobs; a failed test fails the workflow and blocks deploy.  
4. Breaking-change detection. CI diffs the regenerated OpenAPI spec against the committed one with `oasdiff` (see §8 for the full explanation); a breaking change fails the build unless the **major** component of `info.version` was bumped — a patch/minor bump does not clear the gate. A major bump ties to the `/vN` base-path major below.  
5. Major versions via immutable snapshots. On a breaking change, freeze the old major version as a deployed artifact rather than carrying it forward in source: publish the new code as a new Lambda version, point a new alias (`v2`) at it, and leave the prior alias (`v1`) pinned to its old immutable version. The repo then contains only the latest major. API Gateway routes each major to its alias via custom-domain base-path mappings (`/v1` → v1 alias, `/v2` → v2 alias); the base path is stripped before the integration, so each frozen Lambda serves the unversioned paths it was built for. The deprecated alias runs at provisioned concurrency \= 0\. NestJS URI versioning remains available for cheap non-breaking coexistence within a version.

Consequences / accepted trade-offs.

* The common case (additive change) is a one-step code deploy with zero API Gateway churn. A new *major* version adds one base-path mapping \+ alias — infrequent, still declarative in CDK.  
* Single latest codebase: old majors live only as frozen artifacts (and in git history), so day-to-day there's no parallel-version maintenance burden.  
* Patching a frozen version is deliberate friction: a fix to a sunsetting `v1` means checking the old code out of git, rebuilding, publishing a new version, and repointing the `v1` alias. Fine for deprecated versions; if a major must receive *ongoing* fixes, in-code coexistence (Nest URI versioning) is the better fit.  
* Frozen ≠ forever: a pinned version also pins its Lambda runtime, which AWS eventually deprecates — a non-issue over a months-long sunset, a forcing function over years.  
* The database is shared and is *not* frozen — the real constraint. Snapshot versioning handles *contract-shaped* breaks (renamed/removed fields, restructured responses). It does not by itself handle *schema-breaking* changes, because the frozen old code hits the same migrated Postgres as the new code. Schema changes must follow the expand/contract pattern (add additively, keep old columns/tables until the old version is retired). "Is this change contract-only or does it touch the schema?" governs safety.  
* CodeDeploy canary traffic-shifting can be layered on the active alias if gradual rollouts are ever wanted.

### ADR-003 — Infrastructure as Code: AWS CDK vs AWS SAM

Status: Accepted — AWS CDK (TypeScript).  
Context. The infrastructure (API Gateway, single Nest Lambda \+ version/alias, RDS Proxy, SES, Route 53 \+ ACM \+ the `api.rain-spiro-demo.click` custom domain, custom-domain base-path mappings) must be defined as code and deployed by CI. It's organized as one CDK app with two stacks: **ApiStack** owns the API infra and the Route 53 hosted zone; **FrontendStack** imports the zone and adds the apex DNS record (the frontend's host — nginx on Lightsail — is itself provisioned outside CDK; it's demo-only and kept light on infra). AWS SAM is the serverless-native alternative and was weighed against CDK. The decision is genuinely close for a stack of this size.  
Options.

| Dimension | AWS CDK (TypeScript) | AWS SAM |
| ----- | ----- | ----- |
| Language | TypeScript — same as the rest of the repo | CloudFormation YAML/JSON \+ serverless macro |
| Code sharing | Can import shared constants/types (env var names, route paths, table names) from the monorepo | Values duplicated in template |
| Non-Lambda infra | First-class L2 constructs for RDS Proxy, SES, Route 53, ACM, base-path mappings | Optimized for the serverless core; surrounding infra drops to raw CloudFormation |
| Logic (loops/conditionals) | Native in TypeScript | Awkward in YAML |
| Local Lambda emulation | None native | `sam local invoke` / `start-api` (Docker runtime emulation) |
| Transparency | Synthesizes to CloudFormation; occasionally need to inspect generated output | Template ≈ deployed CloudFormation, thinner abstraction |

Decision rationale.

1. One language across the repo. The project is a TypeScript monorepo (React, NestJS, shared Zod schemas). CDK keeps IaC in TypeScript, sharing toolchain and types and avoiding a separate YAML dialect. SAM would be the only place in the repo outside TypeScript.  
2. Stack is "Lambda plus a lot of surrounding infra." RDS Proxy, SES, Route 53 / ACM / the custom domain, and the version/alias \+ base-path-mapping wiring from ADR-002 are modeled naturally by CDK's higher-level constructs. SAM shines when the stack is Lambda-centric; this one isn't.

Consequences / accepted trade-offs.

* Lost SAM's local Lambda emulation (`sam local`). Softened here because endpoints live in NestJS behind a proxy: the whole app is tested in-process via Supertest (the component tests, Section 11\) without emulating Lambda. If logic were spread across many discrete Lambdas, SAM's local story would weigh more heavily.  
* Lost SAM's thinner abstraction. CDK synthesizes to CloudFormation, so debugging occasionally means reading generated output. Accepted in exchange for the single-language and construct-coverage benefits.  
* This is a defensible-either-way call. SAM would be the better pick for a Lambda-centric stack with minimal surrounding infra where local emulation is valued.
