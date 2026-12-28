# Backup / PITR Runbook & Restore Drill v1

**Document ID:** LOT-OPS-013 | **Version:** 1.0.0 | **Status:** Implemented | **Migration:** none

## Purpose

Deployment-checklist item 1 of the Production Readiness Review (LOT-OPS-011): WAL archiving + base backup + a TESTED restore drill with measured RTO. Research basis: PostgreSQL docs ch. 25.3 (Continuous Archiving and PITR), the pgdba.dev DR playbook (RPO/RTO, restore-drill checklist, archiver-health alerts), EDB HA/DR best practices.

## Architecture (per PostgreSQL docs + playbook)

- `wal_level = replica`, `archive_mode = on`, error-checked `archive_command` (a FAILED archive step must FAIL — silently skipped WAL breaks the recovery chain), `archive_timeout = 300s` → **RPO ≈ 5 minutes** bounded by archiving health.
- Base backup: `pg_basebackup -X stream` (physical; PITR-capable — `pg_dump` is NOT).
- Recovery: `restore_command` + `recovery_target_time`/named restore point + `recovery_target_action = pause` + `recovery.signal`.

## The drill (`ops/backup-drill.sh`)

Implements the playbook's restore-drill checklist end-to-end on a THROWAWAY scratch cluster (production data never touched):

1. initdb scratch cluster with WAL archiving enabled (error-checked archive_command)
2. `pg_basebackup -Fp -X stream` base backup
3. pre-target marker rows + named restore point + timestamp capture
4. POST-target rows (must NOT survive) + `pg_switch_wal` (docs: force the last segment into the archive)
5. restore base backup to a fresh data dir; configure `restore_command` + `recovery_target_time` + pause; `recovery.signal`; start
6. wait for the recovery pause; verify: 2 pre-target rows PRESENT, post-target row ABSENT
7. stopwatch around the whole drill = the reported RTO; full teardown

**Verified evidence (2026-12-28, real PostgreSQL binaries):**

```
DRILL PASSED: PITR restored to the named target —
2 pre-target rows present, post-target row absent. RTO=103s
```

## Archiver-health alerts (playbook, priority order)

1. `pg_stat_archiver.failed_count` increasing over 5m → warn (archiving is erroring)
2. `now() - last_archived_time` > 2× `archive_timeout` → **page** (archiving silently stopped — the dangerous state)
3. `pg_wal` size above 60% of its filesystem or 4× steady-state → page
4. Oldest successful full backup older than 10 days → warn
5. These map onto the LOT-OPS-012 metrics endpoint + burn-rate SLO alerting.

## Operational rules

- Drill runs MONTHLY minimum (playbook: monthly when RTO < 1h); the drill script is the evidence artifact each run.
- Recovery targets picked at RANDOM within retention — not "last night" (random targets catch gaps).
- Two independent WAL archive copies for geographic redundancy (local + off-site) before the first production deploy.
- Backups contain sensitive financial data: encrypt at rest (deployment task).

## Residual (deployment-owned, not code)

- Production archive destination (off-site/object storage) + encryption — chosen at infra provisioning
- Cron scheduling of base backups + drill (deployment config)
