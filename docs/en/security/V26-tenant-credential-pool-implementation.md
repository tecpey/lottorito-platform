# V26 — Tenant Credential Pool Implementation

**Document ID:** LOT-SEC-V26-TENANT-POOL-IMPL-001 | **Version:** 1.0.0 | **Status:** Implemented (validated on a real SCRAM-sha-256 PostgreSQL cluster)
**Completes:** the identity loop — authenticated session → tenant DB role → RLS, end-to-end
**Related:** V4 provisioning, V25 issuance, LOT-OPS-006

## 1. Contract

`TenantCredentialPool` (`platform/src/tenants/tenant-credential-pool.ts`) — one dedicated pg Pool per tenant, logging in AS the tenant's own DB role with its V25-issued credential.

- `withTenantTransaction(fn)` — BEGIN READ COMMITTED, then TWO identity gates before any caller query:
  1. `session_user` AND `current_user` must equal the pool's role (a misrouted or compromised connection fails closed);
  2. `private_creds.resolve_tenant_id()` must resolve to the pool's tenant (credential-binding gate).
- Then sets `app.tenant_id` via `SET LOCAL` (dies with the transaction) for GUC-keyed defense-in-depth paths.
- Context check: the AsyncLocalStorage tenant must equal the pool's tenant BEFORE checkout — a tenant B context on pool A throws.
- `close()` — drops every pooled connection; the REQUIRED remedy after `revokeTenantCredential` (NOLOGIN stops new authentications; open sessions end naturally).
- `healthy()` — liveness probe that verifies the credential still authenticates.

## 2. Security properties

- `session_user` is a database-authenticated identity: RLS keyed on it cannot be crossed by SET ROLE or forged GUCs (proven by tests, not asserted).
- Password is held in pool config only — never logged, never returned after construction.
- Pool is tenant-bound at construction; no shared pool can serve two tenants.

## 3. What V26 does NOT change

- The existing `TenantPool` (shared executor path) and its tests remain untouched — V26 adds the per-tenant authenticated path alongside it.

## 4. Evidence (real SCRAM cluster)

- `platform/test/tenant.credential.pool.pg.test.ts` (skip-guarded via `TENANT_CRED_TEST_DATABASE_URL`):
  - P26-01 dedicated pools log in as tenant roles; CONCURRENT tenant A/B transactions return each tenant's own rows only — PASS
  - P26-02 cross-context mismatch (tenant B context on pool A) fails closed — PASS
  - P26-03 writes run under RLS with the real session identity; cross-tenant row stamping rejected by WITH CHECK — PASS
  - P26-04 revoke → new checkouts with the revoked secret fail (`healthy() === false`); close() is the documented remedy — PASS
  - P26-05 12 sequential checkouts keep `session_user` stable — no context bleed — PASS
- Regression: credential.broker + tenant.pool + issuance suites 0 failures; PB suite 0 failures (on the shared real cluster).
