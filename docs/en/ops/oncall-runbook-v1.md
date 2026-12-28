# On-Call Runbook & Incident Protocol v1

**Document ID:** LOT-OPS-014 | **Version:** 1.0.0 | **Status:** Implemented | **Migration:** none

## Purpose

Deployment-checklist item 5 of the Production Readiness Review (LOT-OPS-011). Research basis: Google SRE Book ch.14 (Managing Incidents) & ch.15 (Postmortem Culture), SRE Workbook ch.9-10, the 2026 incident-runbook template guide (actionable/accessible/authoritative principles: every step is a command or decision; the alert links DIRECTLY to the runbook; one canonical versioned owner with a last-reviewed date).

## Alert → runbook binding (LOT-OPS-012 metrics + LDR-103 alerts)

Every page links here. Severity defaults; the on-call may upgrade but never silently downgrade.

| Alert signal (metric / evaluator) | Meaning | Default severity | Runbook section |
|---|---|---|---|
| `lottorito_outbox_oldest_pending_seconds` age above page threshold | relay stalled; deliveries not leaving | SEV-1 (money movement delayed) | RB-1 |
| outbox dead-letter count rising | deliveries exhausted retry window | SEV-2 | RB-1 |
| `failed_count` of `pg_stat_archiver` rising (5m) | WAL archiving erroring | SEV-2 | RB-2 |
| `now() - last_archived_time` > 2× archive_timeout | archiving silently stopped — recovery chain at risk | SEV-1 | RB-2 |
| `pg_wal` directory > 60% of filesystem | WAL accumulation | SEV-1 | RB-2 |
| SLO fast burn (page) | error/latency budget burning fast | SEV-2 | RB-3 |
| SLO slow burn (ticket) | budget leak, no page | SEV-3 | RB-3 |
| delivery breaker open count > 0 sustained > 15m | a tenant endpoint dead for 15+ minutes | SEV-3 (tenant-impacting) | RB-4 |
| `lottorito_rail_*` stale counts | rail state machine stuck | SEV-1 (funds in flight) | RB-5 |
| scheduler liveness gauge stale | background loop dead | SEV-2 | RB-5 |

## RB-1: Outbox relay stalled / dead letters rising

1. Confirm scope: `SELECT status, count(*), min(created_at) FROM platform.outbox GROUP BY status;` — how old is `oldest pending`?
2. Is the relay process alive? Scheduler liveness gauge; recent deploy? (roll back FIRST if the change is recent)
3. Single endpoint failing vs everything: check delivery breaker snapshot + per-endpoint outcomes. One endpoint → RB-4.
4. DB unreachable/migration drift → check `pg_stat_activity`, connection pool saturation.
5. Mitigation: restart relay; if backlog huge, raise batch size cautiously (never exceed pool capacity).
6. NEVER mark events delivered manually — replay/reconciliation only, or money lies.

## RB-2: WAL archiving / backup chain

1. `SELECT failed_count, last_failed_wal, last_archived_time FROM pg_stat_archiver;`
2. Archive destination reachable? Disk full? Fix the DESTINATION first — never disable archiving to silence the alert.
3. WAL pressure: do NOT delete WAL segments by hand. If the destination is broken for >1h, declare SEV-1 (PITR chain at risk).
4. After recovery, run `ops/backup-drill.sh` as the correctness proof of the chain.

## RB-3: SLO burn

1. Identify which SLO (availability / latency p95/p99) and which route-pattern via `/metrics`.
2. Correlate with recent deploys; roll back the suspect change first, investigate after.
3. Slow burn: file a ticket, do not page again — investigate within the business day.

## RB-4: Delivery breaker open (tenant endpoint dead)

1. Snapshot shows which (tenant, product, endpoint). Is the receiver down or misconfigured?
2. The relay retry schedule owns the backlog — no action needed for correctness.
3. Contact the tenant; after their fix, the breaker closes on the first successful probe (controlled redrive). Admin reset only for configuration fixes, never to force traffic at a dead receiver.

## RB-5: Background loops / rail stuck

1. Scheduler liveness stale → process or thread died; check for unhandled rejection in logs.
2. Rail stale counts (funds in flight): identify the transition stuck (`rail state machine` docs); NEVER force-advance state without the provider outcome — unknown outcome is NOT success.

## Incident state document (open at SEV-1/2, keep at top of the doc)

```
Incident: INC-YYYYMMDD-NN | Severity: SEV-1/2/3
Incident commander: [name] | Ops lead: [name] | Comms: [name] | Scribe: [name]
Status page updated: [Y/N + time]
[HH:MM] alert fired / detected → [HH:MM] ack → [HH:MM] severity declared
[HH:MM] mitigation attempted/applied ... [HH:MM] restored → [HH:MM] closed
Current hypothesis / next action: [one line, always kept current]
```

Roles: SEV-1 requires commander + ops + comms + scribe; SEV-2 commander + ops; SEV-3 single on-call handles all roles. Escalation: on-call → senior engineer → owner (TecPey). Stop the bleeding first, preserve evidence second, root-cause third.

## Postmortem (blameless, Google SRE ch.15)

Triggers: any SEV-1, any data-loss risk, any on-call intervention, monitor failure. SEV-1 postmortem within 48h; SEV-2 within 5 business days. Template sections: summary (written last), timeline (copied from the state doc, never reconstructed from memory), root cause (one specific technical cause — never "human error"), contributing factors, what went well / went poorly, action items (specific + owner + due date; "improve monitoring" is NOT an action item), blameless declaration. Every completed postmortem is reviewed before filing; action items tracked to closure.

## Maintenance rules

- The alert links directly to this runbook (never a wiki homepage). One canonical version-controlled copy. `Last reviewed:` date below is updated after every incident and every drill.
- After every page the responding on-call updates the affected RB section with fresh information (SRE Workbook rule).

**Last reviewed:** 2026-12-28 | **Owner:** platform engineering (TecPey)
