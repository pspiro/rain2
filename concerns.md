# Spec Review — Concerns & Questions

A code-review pass over the current spec, cross-checking `system-design.md` (§), `openapi.yaml`, `workspace.dsl`, and `CLAUDE.md`. The project-ledger model is clean and internally consistent, the auth *model* is settled and now consistent across all artifacts (app-managed key in a NestJS guard; public pay-page = `/get-pay-summary`, `/checkout`, `/create-freelancer`; `get-project/{id}` freelancer-scoped; client-portal endpoints client-keyed), and throttling is settled (global stage throttle, 20 req/s burst 40). What remains below: the payment-robustness edges (M7/M9), a few concrete API/data gaps, and moderate consistency questions and nits — now including the recent **Lightsail + CORS + two-stack CDK** change.

Grouped by severity, tagged for reference. **Resolved/accepted items are removed as decisions land**, so gaps in the numbering (e.g. no M1–M6, no M10, no C5–C11, no N1–N4/N6/N7/N11/N12) are intentional — those are settled. Identifiers are kept stable so existing cross-references don't shift.

---

## Major — correctness, architecture, or a real contradiction

### M7. Double-payment via parallel or stale checkouts is unguarded
`/checkout` is public, charges the full outstanding balance, and can be created repeatedly — card *and* crypto, or twice in a row, or a stale session after the balance changed. Two confirmed payments produce two distinct `provider_event_id`s, so idempotency does **not** dedupe them; the project just goes to a negative (credit) balance. The ledger model tolerates this arithmetically, but a client can easily over-pay (e.g., pays an old card session, then a new crypto charge). The same unauthenticated, repeatable endpoint is also a cost/abuse vector (spamming Stripe session / Coinbase charge creation), only loosely bounded by the global stage throttle. Confirm this is acceptable, or add a guard (e.g., a single active checkout per project, or an amount-vs-current-balance check at webhook time). *(Linked to M9 — a `checkout`/session record would give both a home.)*

### M9. Reconciliation depends entirely on webhooks — no fallback
We dropped `stripe_session_id` / `coinbase_charge_id`, so the app keeps **no handle** on the provider session/charge. If a webhook is missed or fails permanently, the payment is simply never recorded and there is no stored id to reconcile against (only the provider's own dashboard). For a payments system that's a real operational gap. Options: keep the session/charge id (write-only, for reconciliation), add a periodic provider-reconciliation sweep (list events/charges since a cursor → the same idempotent insert), or explicitly state that permanently-missed webhooks are out of scope. *(A new `checkout` table created at `/checkout` time is the cleanest option and also resolves M7. Raised in discussion; no decision recorded yet.)*

*(M10 — the §6/`CLAUDE.md` "`get-project/{id}` is public" contradiction — has been **resolved**: §6 now marks it freelancer-scoped and names `get-pay-summary` as the public read; `CLAUDE.md` and OpenAPI already agreed. Removed.)*

---

## Moderate — clarity & consistency

### C1. Per-invoice email vs. project-scoped, full-balance payment is confusing
`/send-invoice` emails the client about **one** invoice, but the pay page is **project-scoped** and `/checkout` charges the **whole project balance**. A client emailed "Invoice #2 — $500" lands on a page asking for the full project balance (say $1,500 across invoices), with no way to pay just the invoice they received (partial pay was dropped). Clarify the email + pay-page UX, and confirm clients are expected to always pay the aggregate.

### C2. Auto-re-send on every edit, including after payment
`/update-invoice` auto-re-sends whenever a `sent` invoice changes — even a typo fix, even on a fully-paid project. The client gets a fresh "corrected invoice" email for something already paid, with no suppress option and no audit trail of what changed. Consider a "re-send?" flag, or only re-send on material (amount) changes. (Also note: there is no plain "re-send" path — to re-send you must edit, since `/send-invoice` 422s once `sent`.)

### C3. Mutable invoices with no number and no audit trail
Invoices are editable anytime (even post-payment) with no version history, and there is **no human-facing invoice number** (only a UUID). For a billing/accounting product this is a real risk — issued invoices are normally immutable + corrected via credit notes, and sequential invoice numbers are often a legal requirement. This was a deliberate decision; flagging it as a standing risk and noting the missing `invoice_number`.

### C4. No way to express a discount or credit line
`LineItem.rate` and `hours` are both `minimum: 0` and `rate` is `Money` (`minimum: 0`), so a negative/discount line is impossible. Discounts/credits can't be expressed. Relatedly, `Payment.amount` is `Money` (`minimum: 0`), which will block the future negative refund row that §4's refund TODO assumes.

*(C9 — undefined ledger sort key — has been **resolved**: §4 / `ProjectDetail` now specify ascending by date, invoices before payments on the same date, then underlying timestamp then id. Removed.)*

*(C10 — undefined checkout return flow — has been **resolved**: the server sets the provider success/return URL to a **static `/pay/complete` confirmation page** ("Payment received — you may now close this page"), with no redirect back into the app and no balance refresh; the cancel URL returns to the pay page; the webhook remains the source of truth. Captured in §8 Phase 8, §10 Phase 3, and the OpenAPI `/checkout` description. Removed.)*

*(C11 — no way to list clients — has been **resolved**: added `GET /get-clients` (freelancer-scoped, returns the `Client` projection without the one-time key) to OpenAPI and §5; the Phase 8 dashboard picks a client from that list. A `get-client/{id}` was deemed unnecessary. Removed.)*

### C12. Money is modeled as a JSON `double`
`Money` is `type: number, format: double`, and `Project.balance` / `amountOwed` are `number/double`. Balances are computed (`Σ sent invoice totals − Σ payments`) partly in app code (JS `number` = IEEE-754 double), where decimal sums drift (`0.1 + 0.2`). The DB uses `numeric(18,2)` and the spec says "round half-up to cents," but the wire format and JS arithmetic are the exposure. For a payments system, consider integer cents or decimal strings on the wire, and decimal-safe math (or compute balance in SQL with `numeric`). At minimum, state the rounding/aggregation contract precisely.

### C13. "Email unique across the system" overstates the schema, and blocks legitimate reuse
§4 / CLAUDE.md say *"All freelancer and client emails are unique across the system,"* but the schema has only **two separate** `UNIQUE` constraints (`freelancer.email`, `client.email`) — they don't enforce cross-table uniqueness, so the prose and schema disagree. Separately, a global client-email constraint means **the same person can't be a client of two different freelancers** (second add → 409), which is surprising for a multi-tenant invoicing tool. Clarify the intended scope (per-freelancer vs. global) and reconcile prose with constraints.

---

## Nits

### N5. Inconsistent timestamps across tables
`invoice` has `created_at` + `updated_at`; `freelancer`, `client`, `project`, `payment` have only `created_at`. If `/update-invoice` bumps `updated_at`, consider the same convention elsewhere (or document why invoice is special).

### N8. SES bounce/complaint handling still unaddressed
Three transactional emails now (invoice, freelancer payment notice, client receipt) and no bounce/complaint/dead-letter path or SES-sandbox note. Fine to defer, but say so.

### N9. `apiApp -> ses` container-edge label omits the client receipt
`workspace.dsl`: `apiApp -> ses "Sends invoice and payment-received emails via"` still doesn't mention the **client receipt** (the `ses -> client` edge was updated; this one wasn't). Minor label drift.

### N10. `/checkout` "balance must be > 0" has no error-code home
`/checkout` requires outstanding balance > 0 but lists only `400` and `404` responses — no `422`. A non-positive balance is a *state* precondition (like `/send-invoice`, which uses `422`), not a schema-validation failure (`400`). Pick one convention and apply it consistently (likely `422` here).

*(N11 — CORS preflight must bypass the api-key guard — has been **resolved**: §6 and the OpenAPI description now pin the CORS allowlist (origin, methods `GET/POST/OPTIONS`, headers `x-api-key`/`Content-Type`, credentials off) and state that `OPTIONS` preflights are answered before the guard runs. Removed.)*

*(N12 — two-stack / zone-ownership operational details — has been **resolved**: §10 Phase 5 now has an "Operational notes" block covering deploy/teardown order, the Lightsail IP via SSM parameter, a regional ACM cert in `us-east-1` (DNS-validated), and the one-time registrar→Route 53 NS delegation. Removed.)*

### N13. No API-key rotation or recovery
Keys are shown once and only the hash is stored, with no rotate/reissue endpoint. If a freelancer loses their key they're locked out, and `create-freelancer` can't help (email is `UNIQUE` → 409). Fine for a demo, but worth an explicit "no rotation by design" note or a small reissue path.

---

## Biggest levers
1. **Payment robustness (M7 + M9).** Double-payment via parallel/stale checkouts (M7) and webhook-only reconciliation with no fallback (M9) are where the payment path is fragile — a `checkout`/session-id record would address both at once.
2. **Payment-flow completeness (C10 + C11).** Missing checkout return URLs and a missing list-clients endpoint are gaps that block a working end-to-end demo.
3. **Issued-invoice integrity (C3).** No invoice number, no audit trail, mutable post-payment — a standing accounting risk to consciously accept or design around.
