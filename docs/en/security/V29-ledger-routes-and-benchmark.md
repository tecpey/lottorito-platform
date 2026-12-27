# V29 — Ledger Routes on the Authenticated Tenant Path + Pool Benchmark

**Document ID:** LOT-SEC-V29-LEDGER-WIRE-IMPL-001 | **Version:** 1.0.0 | **Status:** Implemented (validated on a real SCRAM-sha-256 PostgreSQL cluster, end-to-end over HTTP)
**First route family migrated onto:** request.tenantDb (V28 wiring)
**Related:** V2 ledger baseline, V25–V28, LOT-OPS-006

## 1. Routes

| Route | Behavior |
|---|---|
| `GET /ledger/accounts` | Lists the tenant's ledger accounts — RLS-filtered by the authenticated session identity |
| `POST /ledger/journals` | Posts a double-entry journal via the V2 `post_journal` SECURITY DEFINER function; idempotency-key replay returns duplicate/409 |

- Schema validation on every route (fastify JSON-schema): money is `amount_minor` NUMERIC(38,0) string (never a JS number), `line_no` 1..100, ISO-4217 currency, idempotency key `^[A-Za-z0-9._:-]{1,128}$`. Bad input is 400 before any DB access.
- Error mapping: duplicate idempotency → 409, unbalanced → 422, unknown account → 404.
- Tenant identity comes ONLY from the authenticated pool (`session_user` → `resolve_tenant_id`) — never from the body.

## 2. Fix included — `app.product_id` GUC (two-GUC contract)

`post_journal` (V2) reads BOTH `app.tenant_id` AND `app.product_id`; the V26 pool set only the tenant GUC, so posting failed with 42501. `TenantCredentialPool.withTenantTransaction` now sets BOTH GUCs from the verified session context (`productScope`):
`set_config('app.tenant_id', …) + set_config('app.product_id', …)`. This completes the V2 two-GUC contract for the authenticated path (the shared TenantPool path already set both).

## 3. Benchmark — shared vs authenticated pool (same workload, same cluster)

`SELECT` inside a tenant transaction; sequential 120/path + concurrent 12 workers × 10 ops/path:

| Path | seq p50 | seq p95 | conc p50 | conc p95 |
|---|---|---|---|---|
| Shared TenantPool | 3.89 ms | 11.54 ms | 49.92 ms | 286.5 ms |
| TenantCredentialPool | 7.40 ms | 15.10 ms | 53.45 ms | 512.35 ms |

**Concurrent p50 overhead: ×1.07** — the authenticated path (real SCRAM identity, two identity gates, dual GUCs) costs ~7% at the median under concurrency. Sequential p50 overhead ×1.9 reflects the per-connection identity-gate queries, amortized away under load. Artifact: `test/artifacts/bench-pool-*.json`.

## 4. Evidence

- `platform/test/ledger.routes.e2e.pg.test.ts` (skip-guarded): P29-01 RLS-isolated account listing per tenant — PASS · P29-02 balanced journal posts, replay flagged duplicate — PASS · P29-03 unbalanced → 422 — PASS · P29-04 schema validation → 400 pre-DB — PASS
- Regression: pool.registry 4/4, tenant.credential.pool 5/5, e2e 4/4 on fresh SCRAM databases; issuance 6/6; PB suite 0 failures.
