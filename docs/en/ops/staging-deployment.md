# Lottorito — Staging Deployment

**Document ID:** LOT-OPS-STAGING-001 | **Version:** 1.0.0 | **Status:** Operational (validated end-to-end on a real SCRAM PostgreSQL 16/18 cluster)

**Status:** Operational (validated end-to-end on a real SCRAM PostgreSQL 16/18 cluster)
**Related:** LOT-OPS-DEPLOY-001 (deployment runbook), V25–V31

## 1. Contents

| File | Purpose |
|---|---|
| `deploy/migrate.mjs` | Idempotent migration runner (marker table `public.schema_migrations`, numeric V-ordering, transactional per migration) |
| `deploy/docker-compose.staging.yml` | Full staging stack: Postgres 16 (SCRAM) + app container, healthchecks, named volume |
| `deploy/Dockerfile` | Node 22 app image (build + production deps only) |
| `docs/{en,fa}/ops/staging-deployment.md` | Bilingual staging runbook |

## 2. Verified evidence (real cluster)

1. `migrate.mjs` applied **26/26 migrations** on a fresh database; second run: **0 applied** (idempotency proven).
2. Smoke test on staging: role provisioning + credential issuance + tenant SCRAM login (`session_user == current_user == lot_...`) + payout destination INSERT under RLS — **STAGING_SMOKE_PASS**.
3. Cluster state after staging bootstrap: 14 system/tenant roles, 63 RLS policies.

## 3. Staging quickstart

```bash
# one command brings up Postgres + migrations + app
docker compose -f deploy/docker-compose.staging.yml up --build
```

The compose file runs `deploy/migrate.mjs` as a one-shot migration service,
then starts the app. SCRAM is enforced via `POSTGRES_INITDB_ARGS`.

## 4. Notes

- `deploy/migrate.mjs` resolves `pg` from `platform/node_modules` — run from the repo root or via the compose migration service.
- The runner refuses duplicate V-numbers implicitly: a conflicting migration fails and the run aborts (V11 naming collision between the archived V11 variants was caught by exactly this check — see the archive note in the runbook).
- Secrets are NEVER in compose: the app container reads `DATABASE_URL` and the tenant-credential secret-manager binding at runtime (LOT-OPS-DEPLOY-001 §2).
