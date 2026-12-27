# Commission Engine — Design Contract v1 (g10)

**Document ID:** LOT-ENG-COMM-001 | **Version:** 1.0.0 | **Status:** Design accepted, implementation pending
**Research basis:** industry practice for affiliate/marketplace money movement (immutable fee events with
period-scoped idempotency, attribution snapshots at calculation time, double-entry ledger posting,
hold-don't-delete fraud handling, outbox delivery) — aligned with the platform's own verified primitives
(ledger V2/V4, outbox V16, session-identity RLS V32, maker-checker V18/V23, payout lanes V10/V11).

## 1. Scope

g10 is the first PRODUCT slice: computing and recording commissions for attributed conversions,
per (tenant, product), inside the existing isolation and ledger boundaries. It does NOT move real money;
payout remains the existing V6–V17 pipeline. Commission rows are the INPUT to payout, never a second money path.

## 2. Design decisions (D1–D8)

| # | Decision | Rationale (research + repo fit) |
|---|---|---|
| D1 | Money is integer minor units (`amount_minor bigint`) + ISO currency code; rounding happens ONCE at the event boundary | Floating-point commissions are a silent-corruption class; repo ledger already posts minor units |
| D2 | A commission is an immutable EVENT with lifecycle `draft -> earned -> applied -> (clawed_back)`, never a mutable balance | Applied events are untouchable; recalculation replaces drafts, never applied rows |
| D3 | Every event carries a deterministic `idempotency_key` = hash(tenant, product, attribution_id, rule_version, period_id, payee_ref) with a UNIQUE constraint — the database is the arbiter | Retries and duplicate webhooks are the norm; identical fees in DIFFERENT periods are not duplicates (period in key) |
| D4 | Attribution snapshot: the event stores the resolved payee entity AT calculation time (role + resolved ref + rule_version), so history answers for itself without re-running today's resolution | Audit requirement: partner/chains change; re-resolution corrupts history |
| D5 | Attribution rules are VERSIONED; `rule_version` is stamped on every event | Historical commissions stay explainable after the model changes |
| D6 | Posting is ledger-first: `earned -> applied` writes a BALANCED double-entry journal through the existing ledger (V2/V4) atomically in one transaction; commissions never mutate balances directly | The repo's ledger is the single money source of truth; a commission that did not post is not earned |
| D7 | Reversals are append-only `clawed_back` events linked to the original event id — no deletion, no edits | Refunds/chargebacks are money facts; the ledger preserves reversals with a link to the original |
| D8 | Fraud flags HOLD, never delete: a flagged commission stays visible but is excluded from payout until an admin resolves the flag (maker-checker, V18/V23 pattern) | Suspicious money is a human decision with an audit trail either way |

## 3. Data model (contract-level)

- `commission_events(id, tenant_id, product_id, attribution_id, rule_version, period_id,
  payee_role, payee_ref, amount_minor, currency_code, status, idempotency_key UNIQUE,
  origin_ref, created_at)` — RLS session-identity policies (the V32 shape), append-only trigger.
- `commission_transitions(event_id, from_status, to_status, actor, reason, occurred_at)` — audit,
  immutable (V18 audit pattern).
- `attribution_rules(id, tenant_id, product_id, version, definition jsonb, active)` — validated at every boundary.

## 4. Lifecycle and failure semantics

1. Ingest conversion (outbox V16 consumer) -> compute -> INSERT draft with idempotency key
   (unique violation = already computed: read and keep, never throw).
2. Review/approve (maker-checker) -> `earned`.
3. Apply: single transaction flips to `applied` AND posts the balanced ledger journal; any failure rolls back both.
4. Reversal: append `clawed_back` + compensating journal in one transaction, linked to the original.
5. Unknown/late events are unmatched items in a variance view — never silently matched.

## 5. Non-goals (v1)

Real money movement (payout owns it), multi-touch attribution models (v1 = last-reliable-touch with
versioned rules), currency conversion (commissions are single-currency per program).

## 6. Acceptance criteria for the implementation slice

- Duplicate ingest of the same conversion produces exactly ONE event (DB-verified).
- An applied event cannot be mutated or deleted (trigger-verified).
- Every applied event has a balanced journal (ledger-verified), reconstructable statements.
- Clawback produces a compensating journal linked to the original.
- A flagged commission is invisible to the payout query until resolved.
- All tables carry session-identity RLS (V32 shape) and tenant-identity GUCs are inert to forgery.
