# V27 — Tenant Pool Registry Implementation (Server Wiring)

**Document ID:** LOT-SEC-V27-REGISTRY-IMPL-001 | **Version:** 1.0.0 | **Status:** Implemented (validated on a real SCRAM-sha-256 PostgreSQL cluster)
**Completes:** server-side wiring of the authenticated tenant path (session → registry → V26 pool → RLS)
**Related:** V4 provisioning, V25 issuance, V26 TenantCredentialPool, LOT-OPS-006

## 1. Contract

`TenantPoolRegistry` (`platform/src/tenants/pool-registry.ts`) — one registry per server process; lazily resolves → issues → connects → caches one authenticated pool per (tenant, product).

- `withTenantTransaction(fn)` — reads the AsyncLocalStorage tenant context; lazily opens the tenant's pool on first use (V4 fail-closed role resolution + V25 credential issuance + V26 two-gate pool) and reuses it afterwards.
- `invalidate(tenantId, productId, { reissue })` — closes the pool and drops the credential. **Default: the tenant is BLOCKED afterwards** (fail-closed — a revoked tenant cannot silently regain access). `reissue: true` allows the next checkout to mint a fresh credential (rotation).
- `closeAll()` — graceful shutdown drain.
- `size` — live pool count (observability).

## 2. Security properties

- Exactly-once issuance per registry lifetime per (tenant, product): checkouts reuse the cached pool; the issuance audit proves no silent re-minting.
- Revocation → `invalidate()` → BLOCKED by default; re-entry requires an explicit administrative `reissue: true`.
- Every transaction still runs inside the V26 two-identity-gate pool — the registry adds lifecycle management, never bypasses the gates.
- Management connections are used only for broker calls and are always released/closed.

## 3. What V27 does NOT change

- No route or server.ts change yet: the registry is the wiring primitive; mounting it into `authenticatedPlugins` is the follow-up integration slice (routes currently keep the shared `TenantPool` path).

## 4. Evidence (real SCRAM cluster)

- `platform/test/pool.registry.pg.test.ts` (skip-guarded via `TENANT_CRED_TEST_DATABASE_URL`):
  - P27-01 lazy per-tenant pool open + reuse (size stays 2 across repeat checkouts); concurrent A/B isolated with correct session_user per tenant — PASS
  - P27-02 exactly-once issuance; `invalidate()` default BLOCKS the tenant (re-issue without `reissue: true` is refused) — PASS
  - P27-03 `invalidate(reissue: true)` re-opens with a NEW credential; same role, old pool dropped — PASS
  - P27-04 context tenant with no provisioned binding fails closed (`no credential binding`) — PASS
- Regression: tenant.credential.pool + broker + pool suites 0 failures; PB suite 0 failures.
