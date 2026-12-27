# V28 — Server Integration of the Authenticated Tenant Path

**Document ID:** LOT-SEC-V28-SERVER-WIRE-IMPL-001 | **Version:** 1.0.0 | **Status:** Implemented (validated on a real SCRAM-sha-256 PostgreSQL cluster, end-to-end over HTTP)
**Completes:** HTTP request → verified session → registry-backed authenticated pool → RLS writes
**Related:** V4, V25, V26, V27, LOT-OPS-006

## 1. Contract

`tenantDbPlugin` (`platform/src/tenants/tenant-db-plugin.ts`) — mounted INSIDE the authenticated scope; decorates every request with `request.tenantDb(fn)`, the registry-backed authenticated transaction runner for the CONTEXT tenant.

- Handlers never construct pools and can never target another tenant's connection: the registry reads the AsyncLocalStorage context itself.
- `makeTenantDbPlugin(opts)` — options-carrying factory for direct use in `authenticatedPlugins`.
- **Registration rule (tested):** the plugin (or its factory) must be registered DIRECTLY in the `authenticatedPlugins` array — wrapping it in another async plugin loses fastify-plugin's skip-encapsulation and sibling route plugins see `request.tenantDb === undefined`.
- `closeTenantDbs(app)` — drains the server's registry (graceful shutdown).
- New dependency: `fastify-plugin` (the canonical Fastify way to share request decoration across sibling plugins).

## 2. Security properties

- Session is verified first; unauthenticated requests are 401'd before any pool exists (P28-04).
- Per-tenant isolation holds over HTTP: A writes, B sees nothing (P28-01) — RLS keyed on the authenticated session_user.
- Exactly one credential mint per app lifetime per tenant; repeat requests reuse the cached pool (P28-02, proven via the issuance audit counter).
- Malformed input is rejected before the DB is touched (P28-03).

## 3. What V28 does NOT change

- The existing shared `TenantPool` executor path and `server.ts` skeleton stay untouched; existing route plugins are unaffected. Migration of concrete route families onto `tenantDb` is a per-service follow-up, not part of this slice.

## 4. Evidence (real SCRAM cluster, HTTP-level)

- `platform/test/server.tenant.db.e2e.pg.test.ts` (skip-guarded via `TENANT_CRED_TEST_DATABASE_URL`):
  - P28-01 HTTP → authenticated pool → RLS write; tenant A writes `A-CASH`, tenant B's list is empty, A sees `["A-CASH"]`; `session_user` is the tenant role — PASS
  - P28-02 six repeat requests after the first: issuance audit delta = 0 (pool reused, no per-request re-mint) — PASS
  - P28-03 invalid input → 400 before any DB access — PASS
  - P28-04 missing/invalid bearer → 401 with no pool touched — PASS
- Regression: pool.registry + tenant.credential.pool + broker + pool suites 0 failures; PB suite 14/14.
