# Commission Engine — Implementation Slice 1 (g10)

**Document ID:** LOT-ENG-COMM-002 | **Version:** 1.0.0 | **Status:** Implemented and verified (5/5 e2e + 4/4 consumer tests, real SCRAM cluster)
**Implements:** LOT-ENG-COMM-001 v1 (design contract) — D1–D8

## 1. Components

| Component | File | Role |
|---|---|---|
| V33 migration | `platform/db/migrations/V33__commission_engine.sql` | Tables (append-only events, transitions audit, versioned rules), RLS (session-identity, V32 shape), `private_commission.set_status` with cross-tenant guard, provision extension |
| Service | `platform/src/commission/service.ts` | Ingest (read-and-keep), earned/applied/clawback, apply = status flip + balanced journal in ONE transaction |
| Routes | `platform/src/commission/routes.ts` | `/commission/events`, `/commission/events/:id/{earned,apply,clawback}`, `/commission/convert`, GET by id |
| Consumer | `platform/src/commission/consumer.ts` | Outbox ingest path with the same D3 idempotency key shape |

## 2. Design decisions realized (evidence)

- **D2/D7 (append-only):** UPDATE rejected by the invoker-rights trigger (`append-only`), DELETE fail-closed by privilege (tenant roles hold no DELETE grant). Probe-proven in G10-03.
- **D3 (DB as arbiter):** UNIQUE idempotency key = sha256(tenant|product|attribution|rule_version|period|payee); duplicate ingest returns the SAME event id (G10-01, CX-01); same fee in a different period is a DIFFERENT event (G10-01, CX-02); key shape cross-module identical (CX-03).
- **D6 (ledger-first):** apply flips status and posts the balanced journal in ONE transaction; the balance was ledger-verified (G10-02); re-apply is 409.
- **Cross-tenant guard (probe-driven hardening):** `set_status` is SECURITY DEFINER (owner bypasses RLS), so it verifies `private_creds.resolve_tenant_id()/resolve_product_id()` against the event owner — the V32 forged-GUC lesson applied inside the domain path. G10-05 proves B cannot read or transition A's events (404) and the forged-GUC read returns 0 rows.
- **Session-actor audit:** transitions record the claimed actor AND the real `session_user` in separate columns (V23 pattern), one row per transition.

## 3. Defects found and fixed during the slice (probe-proven)

1. Trigger as SECURITY DEFINER would never fire for tenant roles (current_user always ledger_owner) → invoker-rights.
2. Missing RLS enable on the new tables → fixed (ENABLE, no FORCE — V18 owner pattern).
3. SECURITY DEFINER domain function bypassed RLS for cross-tenant transitions → explicit identity guard added.
4. Duplicate transition rows → single row with a dedicated `session_actor` column.

## 4. Regression evidence (all on fresh real-SCRAM DBs)

payout e2e 5/5 · membership e2e 5/5 · credential pool 5/5 · ledger e2e 4/4 · commission e2e 5/5 · consumer 4/4. V33 applied on the staging database (28 migrations total).
