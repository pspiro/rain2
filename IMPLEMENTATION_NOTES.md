# Implementation Notes — questions & decisions to review with Peter

This file is the running log the build keeps of anything that was ambiguous or
where a judgement call was made. Nothing here blocks the build; it's for us to
review together afterward.

## Big-picture decisions

1. **Followed the project's own spec, not the generic `implement` skill template.**
   The `/implement` skill that fired carries a generic playbook for a *different*
   project (Express + JWT register/login, a lending domain with
   brokers/borrowers/underwriters/investors, `docs/ overview.md/messaging.md/
   pages.md`, `wireframes/`, `frontend/backend/shared/database` folders, a
   `/console` log-forwarding endpoint, magic-link borrower flow, etc.). None of
   that exists in this repo. This project's authoritative spec is
   `system-design.md` + `openapi.yaml` + `workspace.dsl` + `CLAUDE.md`, and the
   project ground rule is "implement only what is in the spec." So I built the
   pnpm/NestJS/CDK monorepo the spec describes and ignored the skill's
   domain- and structure-specific steps.
   - In particular I did **not** add: JWT register/login/logout, a `/console`
     endpoint, file uploads, WebSockets, React Router "pages.md" pages, or the
     lending-domain browser tests — none are in this spec.
   - **Question for Peter:** confirm this was the right call (build the actual
     spec, not the generic template).

## Open spec concerns I made calls on (from concerns.md, still unresolved there)

2. **M7 — double-payment via parallel/stale checkouts is unguarded.** Left it
   unguarded, as the spec currently describes (checkout always charges the full
   current balance; two confirmed payments both land and the balance just goes
   negative/credit). Did NOT add a single-active-checkout guard. Flag to decide.

3. **C12 — money as JSON `double`.** The wire/DB contract is `number` (double) /
   `numeric(18,2)`. To avoid float drift I do all balance/total arithmetic in
   integer **cents** internally (`packages/shared/src/money.ts`) and only convert
   to a `number` at the edge. Wire format still matches openapi (`number`).

4. **C13 — "email unique across the system."** Implemented literally as two
   separate UNIQUE constraints (`freelancer.email`, `client.email`), matching the
   schema. This does mean the same client email can't exist under two freelancers
   (a second insert 409s). Flag if you want per-freelancer scoping instead.

5. **N10 — `/checkout` balance-must-be-> 0.** openapi lists only 400/404 for
   `/checkout`. I return **422** when the balance is ≤ 0 (a state precondition,
   matching `/send-invoice`'s 422 convention). This is technically one status
   code beyond what openapi enumerates for that path — calling it out.

## Smaller judgement calls

6. **Coinbase SDK.** The official `coinbase-commerce-node` package is old/CJS and
   poorly typed. I implemented Coinbase charge creation + webhook HMAC
   verification directly over `fetch` + Node `crypto` instead (no extra dep).
   Stripe uses the official `stripe` SDK.

7. **Dev mode.** With `DEV_MODE=true` (default), SES emails are logged instead of
   sent and the payment providers are stubbed so the app runs fully offline.
   Real Stripe/Coinbase/SES engage when `DEV_MODE=false` and creds are set.

8. **Local DB.** Uses the locally-installed PostgreSQL 16 (not Aurora). The
   Prisma migration under `prisma/migrations/0001_init` is hand-authored so it
   applies without a shadow DB. RDS Proxy/Aurora only matter at deploy time.

9. **Not deployed.** Per instruction: CDK files are written and `cdk synth` is the
   furthest I take infra. No `cdk deploy`, no AWS calls.

10. **ADOT Lambda layer (OTEL).** The in-process OTEL Node SDK is wired in code.
    The ADOT *layer* itself is referenced in CDK but is an AWS-managed layer ARN
    that must be set per-region at deploy time (CDK context `adotLayerArn`).

11. **OTEL metric reader cast.** `tracing.ts` casts the metric reader to `any`
    when passing it to `NodeSDK` — pnpm can resolve two copies of
    `@opentelemetry/sdk-metrics` whose types differ by a private field. Harmless.

12. **CDK Lambda env via SSM.** `ApiStack` reads `DATABASE_URL` and the
    Stripe/Coinbase secrets from SSM params (`/rain/api/*`) set out-of-band before
    deploy (documented in README), rather than composing them from the RDS secret.

## Schema change — invoice normalized (Option B, 2026-05-31)

Removed `freelancer_id` and `client_id` from the **invoice** table (both were
functionally dependent on `project_id`). Chose **Option B**: dropped the columns
from the DB but **kept `freelancerId`/`clientId` in the API response**, derived
from the owning project — so the OpenAPI contract is unchanged (non-breaking, no
major bump). Invoice ownership/listing now scopes through the `project` relation
(`where: { project: { freelancerId } }`) and reads load `include: { project }`.
`project` still keeps its own denormalized `freelancer_id` (only invoice was
changed, per request) — minor remaining asymmetry, flagged for awareness.

## Verification status (all green locally, 2026-05-31)

- `shared` builds; `backend` typechecks (strict) + builds; `frontend` typechecks
  (strict) + lints clean + builds; `infra` typechecks; full `pnpm build` succeeds.
- **Unit tests:** 6 suites / 22 tests pass.
- **Component tests:** the endpoint suite passes against a Testcontainers
  PostgreSQL (Docker) — webhook idempotency, balance math, client portal, auth.
- **Live smoke test** vs `node dist/main.js` + seeded data: all assertions pass —
  seeded Website balance = $5118.75 = Σ(sent totals) − Σ(payments); ledger has no
  per-line running balance; pay-summary exposes only `{id,name,amountOwed}`;
  Stripe webhook idempotent on replay; bad sig → 400; settled → 422 on checkout.
- **OpenAPI** regenerates from code; **CDK** `synth` emits both stack templates.
- **Not deployed** (per instruction). Nothing committed — working tree left for review.

## First AWS deployment — done 2026-06-01 (supersedes note #9)

The system is now **deployed and verified live** in account `770351143817` / `us-east-1`.
Frontend: `https://rain-spiro-demo.click`. API: `https://api.rain-spiro-demo.click/v1`.
The build was never deploy-ready as-written; the following changes were needed.
None are committed yet — review before pushing.

**Code/config changes made to deploy:**
1. **Prisma Linux engine.** Added `binaryTargets = ["native", "rhel-openssl-3.0.x"]`
   to `schema.prisma` — the Lambda (nodejs20 / AL2023) needs the rhel engine; the
   local build only produced the Windows one.
2. **Deployable Lambda asset.** `tsc` `dist/` is not deployable (no node_modules,
   no engine). Added `packages/backend/scripts/build-lambda-asset.sh`, which builds
   a self-contained, symlink-free package at `packages/backend/lambda-pkg/`
   (flat/hoisted prod node_modules + materialized `.prisma` Linux engine + the init
   migration SQL) and **prunes to stay under Lambda's 250 MB unzipped limit** (drops
   the Prisma CLI, `@types`, `swagger-ui-dist`, and all `*.d.ts`/`*.md`/`*.map`).
   Unzipped 310 MB → 117.5 MB. `ApiStack` now points `Code.fromAsset` at `lambda-pkg`
   and the handler is `dist/lambda.handler`.
3. **Schema migration path.** Aurora sits in a private VPC, unreachable from a dev
   box. Added a `rain.migrate` branch to `lambda.ts` that applies
   `prisma/migrations/0001_init/migration.sql` statement-by-statement (idempotent —
   "already exists" skipped). Run once via `aws lambda invoke --payload
   '{"source":"rain.migrate"}'`. **Verified:** first run applied 19 statements,
   re-run skipped 19.
4. **Hosted zone imported, not created.** Per the deploy decision, `ApiStack` now
   imports the existing (already-registrar-delegated) public zone
   `Z0397286CMVHNVWOXQX9` instead of `new PublicHostedZone(...)`. Creating a new zone
   would mint un-delegated nameservers and ACM validation would hang. `hostedZone`
   field is now `IPublicHostedZone`.
5. **`DEV_MODE='true'`** in the Lambda env (was `'false'`) — demo deploy, so
   Stripe/Coinbase/SES are stubbed. No real provider creds needed; SSM holds
   placeholders. Flip to `'false'` + real creds to go live.
6. **SG rule bug fixed.** `fn.connections.allowToDefaultPort(proxy)` throws at synth
   ("other resource has no default port"); replaced with
   `allowTo(proxy, ec2.Port.tcp(5432), '...')`. (The description must be ASCII — an
   earlier Unicode `→` failed the EC2 ingress create and rolled the stack back.)
7. **`CONFIG_REV` env marker.** Added so CDK publishes a new immutable Lambda version
   and moves the `live` alias onto it when an **SSM-backed** env value changes. Without
   it, the unresolved SSM token doesn't change `currentVersion`'s hash, so the alias
   kept serving the first version (which had snapshotted the placeholder
   `DATABASE_URL=localhost`). **Bump `CONFIG_REV` whenever `/rain/api/*` values change.**

**Out-of-band / manual state (not in CDK):**
- SSM params set by hand: `/rain/api/database-url` (composed from the RDS cluster
  secret + the RDS Proxy endpoint, `sslmode=require&connection_limit=1`),
  `/rain/api/{stripe,coinbase}-*` (placeholders, DEV_MODE), `/rain/frontend/lightsail-ip`.
- Frontend published to the pre-existing **Lightsail `raindemo`** box (Ubuntu 24.04,
  nginx + Let's Encrypt already configured) at `/home/ubuntu/rain-demo/frontend/dist`,
  built with `VITE_API_BASE_URL=https://api.rain-spiro-demo.click/v1`. The box is not
  in CDK (by design). SSH key pulled via `aws lightsail download-default-key-pair`.
- A throwaway **`deploytest@example.com`** freelancer row exists from end-to-end
  verification (no delete endpoint; harmless on a demo DB).

**Deployment-order gotcha:** a failed first-create rollback gets stuck deleting the
ACM cert ("in use"); `delete-stack` then succeeds and clears it. Two clean tries hit
this before the size fix landed.

**Verified live (2026-06-01):** SPA home + deep route 200, www serves, API health
`{"status":"ok"}`, `create-freelancer` 201 (real Aurora write via RDS Proxy),
authed `get-clients` 200, missing-key 401, unknown pay-summary 404, CORS allows the
SPA origin. Both stacks `*_COMPLETE`; `live` alias → Version 2 (PC=1).
