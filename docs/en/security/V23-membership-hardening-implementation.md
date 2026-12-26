# V23 — Membership Security Hardening Implementation

**Document ID:** LOT-SEC-V23-HARDENING-IMPL-001 | **Version:** 1.0.0 | **Status:** Implemented (validated on real PostgreSQL)
**Implements:** LOT-SEC-V18-HARDENING-001 (owner design doc, PR #172) — partial scope, see below
**Related:** P-13 characterization, PR #169, Issues #170/#171/#144

## 1. What V23 closes

| Finding | Gap | Fix in V23 |
|---|---|---|
| P13-01 | proposer could reject their own pending change (`reject_member_change` never compared `proposed_by` with the actor) | Four-eyes on reject: rejector must differ from proposer, mirroring approve |
| P13-03 | lockout guard counted active admins without a shared lock; two concurrent applies could revoke every admin | Deterministic per-(tenant, product) transaction advisory lock (`private.membership_lock_key`) taken in `propose_member_change` and `apply_member_change` before guard + effect; guard re-checked under the lock |
| P13-02 | actor is a text parameter; an executor-capable LOGIN can claim another admin as actor | **Detection, not prevention:** every mutating call records `session_user` alongside the claimed actor in `membership_change_audit` |

## 2. What V23 does NOT claim

- Full Actor→Principal binding (design doc §2.3) requires credential-broker session identity work — still open.
- Cancel contract (#171) is not implemented here.
- `reject_member_change` still accepts a rejection of an `approved` change (V18 behavior preserved).

## 3. Implementation notes

- Additive only: `CREATE OR REPLACE` on V18 functions + one new immutable helper; signatures unchanged; schema unchanged; grants mirrored exactly.
- Lock key: `abs(hashtextextended(...))::numeric % 2^61-1` — positive, distinct per (tenant, product), inside bigint range (early mask variant collapsed keys; corrected and verified distinct).
- `list_member_change` audit detail now carries `session_user` (e.g. `postgres` in tests) so forged-actor forensics are possible.

## 4. Evidence

- Full stack V1–V21 + V23 applies cleanly on a fresh real PostgreSQL 16.2 database.
- `platform/test/membership.v23.pg.test.ts` (self-contained; applies the stack itself, skip-guarded without `PAYOUT_TEST_DATABASE_URL`):
  - P23-01 proposer self-reject refused, other admin's reject succeeds — PASS
  - P23-02 two concurrent applies of approved revokes: exactly one succeeds, exactly one hits the lockout guard, exactly one active admin remains — PASS
  - P23-03 `session_user` recorded in audit detail; reject without reason still refused — PASS
- Full PGlite regression: 0 failures across all groups; PB suite 14/14; lane pg 8/8; batch-lease pg 4/4.

## 5. Operational notes

- The advisory lock serializes membership mutations per tenant/product — throughput impact is negligible for admin operations.
- Forensic query for forged-actor review:
  `SELECT change_id, event, actor, detail->>'session_user' FROM membership_change_audit WHERE actor <> (detail->>'session_user');` (indicative, not proof — actors are opaque subject strings, not DB roles.)
