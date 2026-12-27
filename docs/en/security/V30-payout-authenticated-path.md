# V30 — Payout Routes on the Authenticated Tenant Path + Tenant-Role Payout Access

**Document ID:** LOT-SEC-V30-PAYOUT-AUTH-PATH-001 | **Version:** 1.0.0 | **Status:** Implemented (validated on a real SCRAM-sha-256 PostgreSQL cluster, end-to-end over HTTP)
**Related:** V4 credential broker, V6 payout domain baseline, V25–V28, LOT-PAYOUT-001-API

## 1. What changed

| Piece | Behavior |
|---|---|
| `payoutRoutes` | New `makeService(request)` option: the `PayoutService` is built per request on THIS request's authenticated tenant pool (`request.tenantDb`) — every payout op runs under the tenant's own SCRAM identity with dual GUCs and RLS. The static `service` option remains for the shared-pool path (backward compatible). |
| Migration V30 | (a) per-tenant RLS policies on the payout tables (the V6 executor policies are `TO ledger_executor` only — a per-tenant role matches no policy and FORCE RLS denies access, fail-closed); (b) `provision_tenant_role` extended with the payout grants (tables + the two SECURITY DEFINER transition functions); (c) backfill for existing roles; (d) `creds_owner` receives the payout privileges WITH GRANT OPTION so provisioning can re-grant them. |

- Privilege shape mirrors what V6 gives `ledger_executor`: SELECT/INSERT/UPDATE on destinations and instructions, SELECT on the evidence tables (transitions, approvals). State transitions remain reachable ONLY through `private.apply_*_transition` (SECURITY DEFINER, owner `ledger_owner`) — the tenant role may EXECUTE, never own. The V6 immutable-state triggers still guard direct writes.
- Nothing granted to PUBLIC; no existing grant or policy removed or weakened. Tenant isolation stays with RLS keyed on the session identity (`resolve_tenant_id`/`resolve_product_id` from `session_user`), never a client-supplied GUC.

## 2. Security proofs (probe on a real SCRAM cluster, then e2e tests)

1. `session_user == current_user == lot_<tenant>_<product>` — the ops run under the tenant's own identity.
2. Tenant A creates a destination as its own role; tenant B CANNOT read it (404) while A still can (200) — RLS isolation through the authenticated path.
3. A session without GUCs sees zero payout rows (fail-closed).
4. A tenant role without an issued credential cannot log in at all (SCRAM 28P01).
5. The whole maker-checker lifecycle (verify → approve → payout → submit → ack → settle) runs over HTTP under the tenant identity, with the sufficiency gate returning 422 for unfunded submits.

## 3. Evidence

- `platform/test/payout.routes.e2e.pg.test.ts` (skip-guarded, fresh DB per run): P30-01 create + duplicate + network-difference → PASS · P30-02 cross-tenant isolation over HTTP → PASS · P30-03 full lifecycle with maker-checker and settle → PASS · P30-04 sufficiency gate 422 → PASS · P30-05 schema 400 pre-DB → PASS (5/5)
- Migration V30 applied on a fresh cluster over V1–V25 without error; probe proofs 1–5 above captured on the same cluster.
- Regression: payout unit suites 31/31; ledger e2e 4/4; server e2e 4/4; pool registry 4/4; credential pool 5/5; issuance 6/6; PB suite 0 failures.

## 4. Design note — maker-checker across tenants

The maker-checker guard compares ACTORS (session subjects) inside one tenant: two sessions of the same tenant act as maker and checker. A second tenant's session must never be able to approve another tenant's object — it cannot even see it (P30-02).
