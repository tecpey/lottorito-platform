# Lottorito Platform Skeleton

Implementation of the **Accepted** technology decisions in
`docs/en/engineering/adr-technology-landing.md` (LOT-TECH-ADR-002):

- **Fastify v5 + TypeScript** on Node.js LTS (ADR-009), plugin-encapsulated bounded contexts.
- **Tenant resolution only from the verified session** — never client headers/body (ADR-009 confirmation).
- **AsyncLocalStorage tenant context** + per-transaction `set_config('app.tenant_id', ..., true)` for PostgreSQL **RLS defense-in-depth** (ADR-002).
- **Bounded pools** with context-reset discipline (P-01 pool-broker pattern).
- **Negative cross-tenant tests are part of the definition of done** (10 tests, incl. forged-header and injection attempts).

## Layout
```
src/server.ts            Fastify app factory (healthz/readyz + authenticated scope)
src/tenants/context.ts   Session→tenant mapping + AsyncLocalStorage (fail-closed)
src/tenants/pool.ts      Tenant-scoped transaction pool (SET LOCAL RLS context)
db/migrations/V1__*.sql  Baseline schema: FORCE RLS, NOLOGIN non-BYPASSRLS role
test/                    Negative cross-tenant suite (node:test)
```

## Commands
```
npm ci && npm run build && npm test
```

## CI note (per ADR confirmations)
CI must run: build, the negative-tenant suite, an RLS integration slice
(P-02 pattern) with duplicate-effect and context-reset tests, and the
dependency-cycle check.
