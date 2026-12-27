# V31 — Membership Routes on the Authenticated Tenant Path + Tenant-Role Membership Access

**Document ID:** LOT-SEC-V31-MEMBERSHIP-AUTH-PATH-001 | **Version:** 1.0.0 | **Status:** Implemented (validated on a real SCRAM-sha-256 PostgreSQL cluster, end-to-end over HTTP)
**Related:** V17/V18/V23/V24 membership baseline + hardening + cancel contract, V25–V31, LOT-OPS-006

## 1. What changed

| Piece | Behavior |
|---|---|
| `membershipRoutes` | New `makeService(request)` option: the `MembershipAdminService` is built per request on THIS request's authenticated tenant pool (`request.tenantDb`) — every membership op runs under the tenant's own SCRAM identity with dual GUCs and RLS. The static `service` option remains (shared-pool path, backward compatible). |
| Migration V31 | (a) per-tenant RLS policies on `tenant_member_changes` and `membership_change_audit` (the V18 executor policies are `TO ledger_executor` only — a per-tenant role matched no policy, fail-closed); (b) `provision_tenant_role` extended with the membership grants: EXECUTE on the five SECURITY DEFINER domain functions (propose/approve/apply/reject/cancel/list/member_ctx) + SELECT on the two evidence tables; (c) `creds_owner` receives the privileges WITH GRANT OPTION; (d) backfill for existing roles. |

- The V18/V23 guards (self-grant, maker violation, lockout, cancel contract) live INSIDE the domain functions and verify the actor via `private.member_ctx()` from the SESSION identity — the migration adds no bypass: the tenant role may EXECUTE, never own; state stays guarded.
- The HTTP admin gate (`requireMembership` via the read-only membership probe) still runs BEFORE any data access — a session without an ACTIVE admin membership is 403'd at the gate, regardless of what the DB would allow.

## 2. Contract findings captured by the e2e suite

1. **Isolation has two layers:** tenant B without an admin membership is 403'd at the gate (HTTP-layer); a seeded B-admin still sees none of A's changes (RLS-layer). Both are asserted.
2. **V24 cancel contract:** only PENDING changes can be withdrawn; a cancelled change can never be approved, applied, or rejected — asserted over HTTP.
3. **Self-grant guard:** an admin cannot propose a change for their OWN subject — asserted over HTTP.
4. Enum/schema violations are rejected before any DB access.

## 3. Evidence

- `platform/test/membership.routes.e2e.pg.test.ts` (skip-guarded, fresh DB per run): P31-01 propose → approve (maker-checker, same tenant) → apply → PASS · P31-02 two-layer isolation (gate 403 + RLS invisibility) → PASS · P31-03 self-grant guard → PASS · P31-04 schema rejection → PASS · P31-05 cancel contract → PASS (5/5)
- Regression: membership units 9 pass / 0 fail; V23 pg 3/3; V24 cancel pg 4/4 (on the real SCRAM cluster via PAYOUT_TEST_DATABASE_URL); payout e2e 5/5; ledger e2e 4/4; server e2e 4/4; registry 4/4; credential pool 5/5; issuance 6/6; PB suite 14/14.
- Migration V31 applied on a fresh cluster over V1–V30 without error.

## 4. Migration completeness milestone

With V31, ALL tenant-facing route families (ledger, payout, membership) now run on the authenticated tenant path — the shared TenantPool remains only for system/internal contexts (scheduler, sweeper, relay).
