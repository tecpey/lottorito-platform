# LOT-PAYOUT-001-BATCH-V11 — Execution Lane, Attempts and Fencing

**Document ID:** LOT-PAYOUT-001-BATCH-V11 | **Version:** 0.2.0 | **Status:** Runtime implementation CI-validated on a draft PR; not merged or production | **Date:** 2026-12-23

## 1. Purpose and authority

This document specifies the next reliability slice after V10. It does not claim implementation, verification, production readiness, provider approval, custody authority, or permission to execute real payouts.

The owner-approved policy is:

**NoNewBatchWhilePriorLaneIsUnresolved.** If a prior daily batch for the same Tenant/Product/Pipeline remains unresolved, a later daily batch must not start. If its worker lease expired, first record the expired attempt and safely recover that same logical batch with a new attempt and a higher fencing token. If safe recovery is impossible, only an authorized operator may resolve it with a recorded reason and evidence. No missed-day work may be silently skipped, replaced, or assumed successful.

The owner policy is accepted. The additive V11 schema and TypeScript Runtime service now exist together in Draft PR #143 and have passed the stated integrated CI checks; they remain an unmerged review candidate, not a production-enabled implementation. The Runtime is not wired to the scheduler/server, no production worker credential or pool boundary has been demonstrated, and no production cutover has occurred. Lease durations require explicit per-tenant/product/pipeline configuration and have no approved production defaults. Retry/waiver authority and workflow remain open under issue #145.

## 2. Verified V10 baseline and defects

Source inspected on `main` at commit `975c7f5022e6cedb89222403c310221605687c37`:

- `V10__payout_batch_runs.sql` defines a logical batch unique on `(tenant_id, product_id, run_date, kind)`; statuses are `running | succeeded | failed`.
- `start_payout_batch` returns an existing row without reclaiming it. It has no worker lease, heartbeat, or fencing token.
- `batch.ts` maps an existing `succeeded` row to `succeeded` and every other existing status to `failed`. Therefore an existing `running` batch is incorrectly reported to the caller as `failed`; this is an application result defect, not a database status transition.
- `sweeper.ts` selects stale payouts by Tenant/Product scope and does not constrain the candidate set by batch date.
- `V8` reconciliation scans the scoped `payout_instructions` population in `settled` and `in_transit`; it is not date-scoped to a single V10 batch.
- Sweep, reconciliation and finalization currently use separate transactions. No common execution owner is asserted inside each side-effecting transaction.
- `record_payout_recon_run` appends top-level keys to `stages` using JSONB concatenation. `finish_payout_batch` subsequently replaces `stages` with the stage-result object. The current TypeScript result also stores `runId` inside `stages.recon.detail`, so the Recon identity is not wholly lost; however, the top-level rule/count metadata is overwritten and the schema does not provide a typed, per-attempt foreign-key link.
- Test 5 in `payout.batch.test.ts` does not prove a Recon link: its fallback `Object.keys(stages).length >= 2` can pass without checking the actual run ID.

The current V10 batch tests are PGlite tests. They do not prove PostgreSQL multi-session locking or Worker race behavior.

## 3. Proposed data model

### 3.1 Logical batch

Keep `payout_batch_runs` as the stable logical identity:

`(tenant_id, product_id, run_date, kind)`

A retry/recovery must reuse the same logical batch ID. It must not create a replacement batch for a later date to bypass unresolved work.

### 3.2 Execution lane

Add `payout_execution_lanes`, unique by:

`(tenant_id, product_id, kind)`

Proposed fields:

- `active_batch_id`: the one logical batch currently owning or blocking this lane;
- `active_attempt_id`: the currently leased attempt, nullable while operator-blocked;
- `lease_owner`, `lease_expires_at`, `heartbeat_at`;
- monotonically increasing `fencing_token`;
- `last_resolved_run_date` (or equivalent explicitly defined progression marker);
- timestamps and integrity constraints.

The Lane is the serialization boundary. Different run dates for the same Tenant/Product/Pipeline must contend on the same row. A batch key containing `run_date` alone is not a sufficient concurrency boundary.

### 3.3 Attempts and audit events

Add `payout_batch_attempts`: one immutable attempt identity per worker acquisition, including attempt number, Worker ID, fencing token, start/heartbeat/end timestamps, outcome, failure classification, stage summary, and nullable Recon run reference.

Attempt outcomes must distinguish at least `running`, `succeeded`, `failed`, and `lease_expired`. Lease expiry is not a business failure.

Add append-only lane/decision events for claim, expiry, recovery, terminal outcomes, operator retry, and operator waiver/resolution. Heartbeat updates the current lane/attempt heartbeat timestamps only; do not append every heartbeat, to avoid unbounded high-frequency write amplification. Operator decisions must include authenticated actor identity, decision type, reason, evidence reference/digest, and timestamp. Never infer actor identity from a client-supplied free-form string.

The Recon reference must be bound to the exact attempt: `payout_recon_runs` carries `batch_id` and `attempt_id` with a composite foreign key to `payout_batch_attempts`, while the attempt's `recon_run_id` references `(tenant_id, product_id, attempt_id, run_id)` on the Recon row. A tenant/product-only link is insufficient.

## 4. State and recovery contract

1. **Unclaimed lane:** atomically create/read the lane, lock it, and claim the requested logical batch.
2. **Valid lease:** return `busy/running`; do not create another attempt or run the stages again.
3. **Expired lease:** mark the prior attempt `lease_expired`, append an event, increment the lane fencing token, and create a new attempt for the SAME logical batch in one transaction.
4. **Recovered attempt:** continue the same batch. Do not silently skip to a newer run date.
5. **Successful attempt:** record all required stage outcomes, finish the batch, mark the attempt successful, and release the lane atomically.
6. **Business failure:** preserve the failed attempt and block the lane. A later date cannot proceed until an authorized resolution.
7. **Operator retry:** create a new attempt for the same logical batch; retain all earlier attempts. If the V10 batch summary status must transition from `failed` to `running`, V11 must replace the guard with a narrowly controlled transition path. Never rewrite attempt history.
8. **Operator waiver/resolution:** release the lane only through an explicit audited decision. The batch remains recorded as failed/waived; it must never be relabeled successful merely to unblock the schedule.

The exact operator role, dual-control requirement, evidence format, and whether waiver requires a second checker remain open governance decisions. Until specified, implementation must fail closed rather than invent authority.

## 5. Lease and fencing protocol

- The database is the authority for lease ownership and fencing-token allocation.
- Claim and recovery run in a short transaction: create lane if absent; `SELECT ... FOR UPDATE`; inspect current batch/attempt; reject a valid active lease; or expire/reclaim the same batch with the next token.
- Use database time for expiry decisions. Evaluate `clock_timestamp()` after acquiring the Lane row lock; do not use a Worker clock or a transaction-start timestamp for lease expiry.
- Heartbeat is conditional on Tenant/Product/Lane, attempt, Worker ID, token and an unexpired lease. A stale heartbeat returns `LeaseLost`.
- Every batch-owned write must validate and lock the Lane in the SAME transaction as its effect. This includes payout transition + journal + outbox, escalation insertion, Recon run/break writes, attempt/stage audit writes and finalization.
- The lock order must be consistent: Lane → Batch → Attempt → payout/reconciliation rows → ledger posting rows. No path may acquire the Lane after holding a payout or ledger row lock.
- `LeaseLost` is a control-flow stop signal, not a domain rejection. It must bypass catch-and-escalate paths and terminate the stale Worker immediately.
- The fencing token must be checked by the database boundary that accepts the write. A process-side pre-check or heartbeat alone is insufficient.
- Lease TTL and heartbeat cadence must be injected from measured runtime configuration and validated. Do not choose arbitrary production defaults. If configuration is absent or invalid, the batch worker must not start.

PostgreSQL row locks are held until transaction end and block conflicting row-locking/writes to the same row; use `FOR UPDATE` on the known Lane row, not `SKIP LOCKED` (which deliberately skips locked rows and gives an inconsistent view intended for queue-like consumers). PostgreSQL's `clock_timestamp()` returns actual wall-clock time at the call, unlike transaction-start `now()`. See the references below.

## 6. Required integration points

- `batch.ts`: expose `busy/running/blocked/recovery_required` distinctly; never map a running row to failed. Carry a typed lease context through each stage and fence finalization.
- `service.ts`: provide a dedicated batch-worker payout-event path that asserts the Lane token before any payout read/transition/journal/outbox work in the same transaction. Preserve the existing governed human/API path; do not allow batch workers to silently fall back to an unfenced path.
- `sweeper.ts`: pass the lease context to cancellation and escalation; classify `LeaseLost` separately and stop immediately.
- `recon.ts` / V8 function boundary: run the reconciliation and bind its run ID to the current attempt under the same transaction and Lane fence. Preserve the read-only nature of payout-domain reconciliation.
- V11 SQL: own claim, heartbeat, assert, attempt completion, Recon linkage and operator resolution functions. Restrict execution grants. Security-definer functions must use a trusted, non-writable search path (prefer `pg_catalog, pg_temp` with application objects schema-qualified), and revoke default PUBLIC execution before granting exact roles.
- V10 compatibility: do not leave an old unfenced `start_payout_batch` path available after V11 activation. Rollout requires pausing and draining old batch workers before applying V11, then deploying the fenced worker before resuming the scheduler.

No provider/rail call is added by this slice. Any future external side effect needs its own idempotency and downstream fencing/authorization contract.

## 6.1 Verified runtime catch-path constraints

A fresh source review on `main` confirms additional integration details that must be treated as acceptance criteria:

- `PayoutBatchService.runDailyBatch` catches all errors from sweep and reconciliation, records a stage failure, and continues. A `LeaseLost` exception must be rethrown before this fault-isolation behavior; otherwise a stale Worker can continue into later stages.
- `PayoutSweeper.sweep` has both an inner catch around the submitted-payout cancellation and an outer per-item catch. Today either catch can convert an arbitrary exception into an escalation or a skipped item. Both must rethrow `LeaseLost` without escalation, fallback mutation, or continued processing.
- `PayoutService.payoutEvent` composes payout transition and journal posting in one transaction. The fence assertion must execute in that same transaction before the transition/journal/outbox effects; a separate preflight transaction is insufficient.
- `PayoutSweeper.escalate` uses its own transaction and calls `private.flag_payout_escalation`. That transaction needs its own lane-fence assertion before the escalation write.
- `PayoutReconService.runReconciliation` uses its own transaction and invokes `private.run_payout_reconciliation`, which writes recon runs and breaks. The fence must be asserted in the same transaction as those writes, and the resulting run ID must be attached to the exact attempt.
- Batch finalization already links Recon and finishes the V10 batch in one transaction. V11 must assert the current fence before either write in that transaction.
- `oldestStuck` is read-only. Statement ingestion is a separate evidence-ingestion operation, not automatically a batch-owned side effect; it must not be fenced merely because it shares the Recon service.
- Sweeper candidate selection and reconciliation are Tenant/Product scoped, not date-scoped. The Lane serializes the pipeline; it does not silently change the current population semantics into per-date processing.

The required control-flow rule is precise: `LeaseLost` is not a stage failure and must not be converted into a business failure, skipped item, or escalation. It aborts the current Worker attempt; the logical batch remains unresolved for lease expiry and safe recovery.

## 7. Migration and rollout safeguards

- Add V11; do not rewrite V10 history.
- Backfill Lane state from existing V10 rows without choosing arbitrarily among multiple unresolved batches. If a Tenant/Product/Pipeline has more than one unresolved V10 batch, fail the migration with an actionable diagnostic and require explicit reconciliation.
- Existing `running` rows must be treated as potentially in-flight. Stop and drain the old scheduler/workers before migration; the database cannot retroactively fence an old process that does not carry a token.
- Preserve all V10 batch IDs, statuses, and stage JSON. Backfill attempt/audit records with explicit provenance and mark unknown historical worker metadata as unknown, not invented.
- Revoke or disable legacy unfenced worker entry points as part of the controlled cutover.
- Do not claim production migration safety until upgrade, rollback/forward-recovery, and concurrent-session tests run against the supported PostgreSQL version.

## 7.1 V11 database implementation slice — draft, not production-ready

A separate stacked DB branch, `feat/payout-batch-v11-db-review`, contains the additive V11 migration and focused tests; that DB-only branch does not itself wire the migration into the TypeScript batch worker. The separate integrated candidate and its exact CI evidence are recorded in Section 7.2.

Implemented in this draft:
- Lane configuration, execution-lane, attempt, and append-only lane-event tables.
- Forced RLS and no direct table-write grants to `ledger_executor`; narrow `SECURITY DEFINER` functions use a trusted `pg_catalog, pg_temp` search path.
- Claim, heartbeat, in-transaction fence assertion, terminal finish, and a batch-attempt-bound reconciliation wrapper. Fencing tokens are serialized as decimal strings in JSON so JavaScript consumers cannot lose bigint precision. Claim responses include the actual logical `runDate` for claimed, recovered, busy, blocked, and already-succeeded batches; a recovery response therefore cannot be mistaken for the scheduler's newly requested date. Long reconciliation transactions revalidate and renew the still-live lease at transaction end; if the lease expired during the transaction, reconciliation rolls back. Finalization also revalidates at the end before commit.
- Exact attempt linkage for Recon: the reconciliation row carries the batch and attempt identity; composite foreign keys prevent attaching a run from another attempt. Important scope boundary: the wrapped V8 reconciliation still scans the Tenant/Product-wide settled/in-transit population; the V11 link is audit attribution to the claiming attempt, not a date-filtered subset of that logical batch.
- The migration takes transaction-scoped `SHARE ROW EXCLUSIVE` locks on `payout_recon_runs` and then `payout_batch_runs` before V10 preflight/backfill. This preserves the existing Recon→Batch lock order and prevents concurrent V10 row mutations from racing the snapshot. It does not drain workers or fence external work; the required stop/drain remains mandatory. V10 backfill preflight rejects multiple unresolved batches per lane and a succeeded batch after an unresolved batch. A legacy running row is represented by a running attempt with an already-expired lease and token 0; the first V11 claim records its expiry and recovers the same logical batch with token 1. Old workers must be stopped and drained before migration.
- No lease defaults are seeded. A claim fails closed until an explicit tenant/product/pipeline lease configuration exists. Config updates serialize on the same Lane row and are rejected while it is running or blocked, preventing TTL changes mid-attempt.
- **Tenant identity trust boundary:** V11 definer functions resolve tenant/product from the `app.tenant_id` / `app.product_id` transaction context used by the current trusted-backend executor path. This is not database-authenticated tenant identity and does not close the known shared-executor/custom-GUC trust boundary. V4 tenant LOGIN roles are deliberately not members of executor roles and do not receive V11 function grants; the current V11 path assumes only the trusted application backend holds the executor credential. Per-tenant credential issuance and dedicated tenant pools remain a separate owner-gated workstream. Do not expose the shared executor credential or these definer capabilities to tenants.

Explicitly not implemented in this slice:
- Operator retry/waiver authorization and audit workflow. A failed batch leaves the lane blocked; there is no bypass or silent release.
- The V11 migration revokes `ledger_executor` access to the legacy V10 `start_payout_batch`, `finish_payout_batch`, and `record_payout_recon_run` functions, while granting the V11 capability functions. This is a migration-time access cutover, not proof that the V11 runtime or scheduler has been deployed. A real-PostgreSQL privilege regression test must verify both sides of this boundary.
- Real PostgreSQL production concurrency proof, runtime cutover, merge, or deployment.

PGlite migration/state tests and a PostgreSQL 18.7 two-session integration suite are included, including a bigint precision boundary test above JavaScript's maximum safe integer. Their result is determined only by the workflow run on the exact branch HEAD; no test result is inferred from source inspection. This draft must remain separate from production until the runtime calls the V11 capability functions in the same transaction as each side effect and the old unfenced path is disabled during a controlled drain/cutover.

**Exact-head evidence (2026-12-23):** PostgreSQL Integration run `51425688318` and push run `51425673296` both completed successfully on `0985702a69df4424e0526f611e78cbb73d6eb381`. The job ran Node.js 26.13 and PostgreSQL 18.7. Build/compile passed; the PGlite-inclusive suite reported 137 tests (132 passed, 0 failed, 5 skipped); the real PostgreSQL multi-session suite reported 5 tests (5 passed, 0 failed, 0 skipped). The five real-PostgreSQL checks cover legacy-row recovery/stale-attempt fencing, bigint token precision, two-session concurrent first claims, blocking a later date behind a recorded failed batch, and the V10-to-V11 executor privilege boundary. This is database-slice CI evidence only: it is not a combined DB+Runtime candidate, schedule-continuity proof, production migration rehearsal, runtime cutover, or production-readiness approval.

## 7.2 Integrated DB + Runtime candidate — Draft, CI-validated, not production-ready

An isolated integration candidate is tracked in PR #143 (integration/payout-batch-v11-db-runtime-candidate). It is based on DB branch head 2661a4e5b9b42967f96228b44c4be54cc3533cad and ports Runtime source from PR #141 head 3959888bf8ee3ef875d6e2aba216d91b43bd1416. The candidate branch head used for CI was 4fec2a8046bd9575aecc932bdec882d6ba66d0ea.

**Latest exact integration evidence:** PostgreSQL Integration run 51430344209 completed PASS on candidate branch head 8dd0ca136a96b200fb73abaccfeef51a8e47788f. GitHub Actions checked out merge commit e17a8e8e57a644ff439b64dd8ee3a46d6dfa4fa6, with parents 2661a4e5b9b42967f96228b44c4be54cc3533cad (DB branch) and 8dd0ca136a96b200fb73abaccfeef51a8e47788f (candidate branch). Documentation Governance run 51430344025 also passed on the same head. Environment: Node.js 26.13 and PostgreSQL 18.7. Build/compile passed; PGlite-inclusive suite: 145 tests (138 passed, 0 failed, 7 skipped); real PostgreSQL multi-session suite: 7/7 passed, 0 failed, 0 skipped. The evidence artifact SHA-256 is 34a195abed84cd33d97ca532f8832ff5f03b8ea86bd60eb82277d7a2f7c5d12d and its manifest records POSTGRES_TEST_EXIT_CODE=0 and POSTGRES_TEST_OUTCOME=PASS.

The seven real-PostgreSQL tests cover legacy recovery/stale-attempt fencing, bigint fencing-token precision, simultaneous first claims on independent sessions, full Runtime completion with exact Recon-attempt linkage, stale-worker rejection across payout/journal/outbox/escalation effects, failed-lane blocking, and the expanded V10/V11 privilege boundary. The last test verifies all five V11 capability grants, revocation of the three V10 entry points, no PUBLIC EXECUTE on the eight relevant functions, no direct lane-table privileges for ledger_executor, and NOLOGIN/NOSUPERUSER/NOBYPASSRLS on ledger_owner and ledger_executor.

**Latest exact-head revalidation (documentation-updated candidate):** PostgreSQL Integration run 51430970484 completed PASS with expected candidate HEAD `7adb0e7cece5bf4a4d4175cbf84b951d1401a33e`. The job checked out merge commit `38866783c815f16fe33375125c6cf6247ed44cad`, whose parents are DB base `2661a4e5b9b42967f96228b44c4be54cc3533cad` and candidate `7adb0e7cece5bf4a4d4175cbf84b951d1401a33e`. Documentation Governance run 51430970815 passed on the exact candidate HEAD. Environment: Node.js 26.13 and PostgreSQL 18.7; Build/Compile passed; PGlite-inclusive suite: 145 tests (138 passed, 0 failed, 7 skipped); real PostgreSQL multi-session suite: 7/7 passed, 0 failed, 0 skipped. The workflow artifact ZIP digest is `sha256:d2bbcdea1c8e718f328a8b41939cfff053de994622e3860ed3bfe39f7404dda6`. The six commits from the earlier code-tested candidate `8dd0ca136a96b200fb73abaccfeef51a8e47788f` to this head change only the six bilingual documentation files; no Runtime or test source changed in that delta. This remains CI evidence for a Draft candidate only.



**Latest exact security-regression candidate:** PostgreSQL Integration run 51434632378 completed PASS on candidate HEAD `ae351460f319703ec5d7fc13a2c5dfaa0c7daefd`. GitHub Actions checked out merge commit `a5b7b84b946b844b51314ca4663c74f12937505f`, parents: DB base `2661a4e5b9b42967f96228b44c4be54cc3533cad` and candidate `ae351460f319703ec5d7fc13a2c5dfaa0c7daefd`. Documentation Governance run 51434632393 passed on the same candidate HEAD. Environment: Node.js 26.13 / PostgreSQL 18.7; PGlite 145 tests (138 passed, 0 failed, 7 skipped); real PostgreSQL multi-session 7/7 passed, 0 failed, 0 skipped. The expanded seventh test checks all three role predicates (`MEMBER`, `USAGE`, `SET`) for both `ledger_executor` and `ledger_owner`, across two V4-provisioned tenant roles, `lottorito_app`, and `creds_owner`; it also checks no `private` schema USAGE and no direct table privileges across all 17 V6–V11 payout tables for those principals. Artifact ZIP digest: `sha256:2efa80a984744a51998b3f1ca5e7e1b2b439d9e10baf9fd795507161d9a17fcd`. This is a migration-created role-graph regression only; it does not prove out-of-band production grants, worker LOGIN/secret/pool isolation, or adversarial forged-GUC behavior under a deployed worker identity.

**Latest exact adversarial session proof:** PostgreSQL Integration run 51436577484 passed on candidate HEAD `2b84fb4ec6bdae5607afee4a271aae9e922c40e5`; checked-out merge commit `5d39924070a224ff57b1484b0a8b2e52b29a3fe4`, parents DB `2661a4e5b9b42967f96228b44c4be54cc3533cad` and candidate `2b84fb4ec6bdae5607afee4a271aae9e922c40e5`. Documentation Governance run 51436577381 passed on the same candidate HEAD. Node.js 26.13 / PostgreSQL 18.7; PGlite 146 tests (138 passed, 0 failed, 8 skipped); real PostgreSQL multi-session 8/8 passed, 0 failed, 0 skipped. The new eighth test emulates authenticated `session_user` for two V4-provisioned tenant roles, `lottorito_app`, and `creds_owner`, sets tenant B's forged GUC context, then confirms SQLSTATE `42501` for SET ROLE ledger_executor, representative V6/V7 payout transition, V8 reconciliation, V9 break resolution, V10 legacy batch start, V11 lane claim, and direct payout-instruction read. Artifact digest: `sha256:1e1d4b00cdacd0a8d31289a5036ba89b99d148da971bd167516cbbde8cd30322`. This closes the tested migration-state path for those principals only; actual production worker LOGIN/secret/pool isolation and forged-GUC behavior under an authorized executor login remain unproven.**Security boundary still open across payout V6–V11:** V4 tenant-login policies resolve identity from `session_user` for six ledger tables; they do not automatically cover payout-domain tables. V6–V11 payout tables use GUC-scoped owner policies and their `SECURITY DEFINER` functions operate as `ledger_owner` using transaction-local `app.tenant_id` / `app.product_id`. The V11 ACL test does not prove which production LOGIN roles can assume `ledger_executor`, and the repository does not yet demonstrate a production worker credential/pool path. Issue #144 now covers the full V6–V11 payout trust boundary.

**Scope limits:** This is a CI-validated integrated code candidate, not a production migration rehearsal or deployment. It does not prove due-occurrence continuity (D success / D+1 scheduled-but-unstarted / D+2 request; issue #142), does not close the shared-executor/custom-GUC tenant-identity trust boundary (issue #144), and does not implement operator retry/waiver authority (issue #145) or production scheduler cutover. PR #143 remains Draft; no merge or deployment occurred.
## 8. Acceptance test matrix

The decisive suite must run against real PostgreSQL using at least two independent connections (PGlite remains supplemental):

1. Two simultaneous claims for the same Lane: exactly one lease owner.
2. Two dates for one Tenant/Product/Pipeline: the second date is blocked while the first is unresolved.
3. Active lease cannot be stolen; expired lease recovers the SAME batch with a strictly higher token.
4. Heartbeat succeeds only for the current unexpired owner/token.
5. Old token cannot cancel/settle a payout or create any Journal/Outbox effect.
6. Old token cannot create an escalation, Recon run/break, stage record, or finalize.
7. Lease loss during a Sweeper catch path causes immediate stop; no fallback escalation.
8. Crash after claim, sweep, Recon, alerts, and before finish can be recovered without duplicate financial effects.
9. Recon run ID and metrics are linked to the exact Attempt by composite tenant/product FK.
10. Failed Batch blocks later dates until retry or an audited operator resolution.
11. Cross-tenant and cross-product token/link attempts fail closed.
12. A mutation test removing one fence must make the negative-control test fail.

Record exact PostgreSQL version, isolation level, schema/migration checksum, connection count, test command, CI run ID and tested commit SHA. A timeout, skipped integration test, or PGlite-only result is not a pass.

## 9. Due-occurrence continuity — required follow-up (not implemented in V11)

The V11 lane serializes tracked batches and blocks a later date while a tracked prior batch is unresolved. It does **not** prove that every date that should have been due is represented. The current claim function accepts a requested date greater than `last_resolved_run_date`; if date D succeeded and no row was ever created for D+1, a caller can request D+2. The existing PostgreSQL test for a failed tracked batch does not cover this omission case.

### Proposed database contract (design only)

Treat a due occurrence as a first-class, immutable scheduling obligation, separate from a payout Batch and separate from a worker Attempt:

- A versioned schedule definition belongs to exactly one Tenant/Product/Pipeline and records the approved calendar-policy version, IANA timezone identifier when local civil time is relevant, generator/build identity, and the effective date range.
- A materialization record attests that a specific schedule version was completely evaluated over a bounded date range. It records the range, generator version, timezone-database release where applicable, source/input digest, output digest, and completion time. A mere maximum date is not a completeness proof.
- Each materialized due occurrence has a stable ID, logical due date (and due instant/cutoff if the approved policy requires one), schedule-version reference, and lifecycle state. Batch and Attempt references are attached atomically when claimed; success or an authorized waiver resolves that occurrence. Failed or expired work remains unresolved.
- Claim locks the Lane first, then the schedule coverage/occurrence records in one transaction. It may claim only the earliest eligible unstarted occurrence inside a verified materialization range. If coverage is absent, stale, discontinuous, or inconsistent, fail closed; do not accept a caller-supplied later date as authority.
- A schedule-policy change must not rewrite claimed or historical occurrences. Future unclaimed occurrences require an explicit versioned supersession event with actor, reason, and evidence. Never infer historical missing occurrences from V10 Batch rows: those rows record starts, not obligations that were never started.

The materializer is a trust boundary: a coverage manifest proves which generator/input produced the listed set, not that the calendar policy itself is correct. Its recurrence rules, holiday sources, exceptions, and change-control therefore need independent tests and owner approval. Do not silently equate “daily” with either every Gregorian date or business days.

### Required PostgreSQL acceptance tests

1. Materialize due slots D, D+1, D+2; complete D; request D+2 while D+1 is pending/unstarted. Claim must return a blocked/not-due outcome and create no Batch or Attempt for D+2.
2. Missing or incomplete coverage must fail closed even if the caller supplies a later date.
3. Duplicate materialization of the same version/range/digest is idempotent; conflicting output for the same immutable version/range is rejected and audited.
4. A schedule-version change cannot mutate claimed, failed, succeeded, or waived occurrences; future unclaimed supersession is explicit and auditable.
5. Lease expiry recovers the same occurrence and logical Batch with a higher fencing token; it does not create a replacement occurrence.
6. Cross-tenant/product reads, materialization, claims, and supersession fail closed.
7. Test local cutoff generation across DST gaps/folds and timezone-rule updates only after the owner has selected the calendar policy and IANA timezone semantics.

### Calendar and timezone boundary

The formal model's finite ordered due-slot set is an input, not a calendar algorithm. IANA's timezone database records civil-time transitions and notes that timezone rules and even offsets can change; a fixed UTC offset is therefore not a durable substitute for an IANA zone when local civil time matters. RFC 5545 provides a standard recurrence representation using DTSTART/RRULE/RDATE/EXDATE and TZID, but it does not choose this product's business-day or holiday policy. PostgreSQL uses IANA timezone data for named zones and documents the DST implications of fixed offsets. These sources inform implementation mechanics; they do not decide the owner policy.

## 10. Open decisions and explicit non-claims

Still open: lease TTL/heartbeat values; Worker identity source; operator role and four-eyes policy; retry/waiver evidence schema; business timezone/calendar and missed-date policy; supported PostgreSQL version and deployment cutover procedure.

This design does not establish a production scheduler, production database, real payout rail, custody, jurisdictional approval, or production readiness.

## 11. References

- PostgreSQL 18, `SELECT` locking clauses: https://www.postgresql.org/docs/18/sql-select.html
- PostgreSQL 18, explicit row-level locking: https://www.postgresql.org/docs/18/explicit-locking.html
- PostgreSQL date/time functions (`clock_timestamp` vs transaction timestamp): https://www.postgresql.org/docs/18/functions-datetime.html
- PostgreSQL `CREATE FUNCTION`, safe `SECURITY DEFINER` search path and PUBLIC grants: https://www.postgresql.org/docs/18/sql-createfunction.html
- Martin Kleppmann, “How to do distributed locking” (fencing tokens): https://martin.kleppmann.com/2016/02/08/how-to-do-distributed-locking.html


## 11. Implementation and verification snapshot — 2026-12-23

**Implementation branch:** `feat/payout-batch-v11-runtime`  
**Draft PR:** [#139](https://github.com/tecpey/lottorito-platform/pull/139), stacked on documentation PR #138  
**Exact tested commit:** `112a3f9b5ad76d0a178b65186ba49c51819cd122`  
**CI run:** [51351283739 — PASS](https://github.com/tecpey/lottorito-platform/actions/runs/51351283739)

Verified on that exact SHA:

- Strict TypeScript build passed.
- Complete platform test suite: **131/131 passed, 0 failed**.
- Real PostgreSQL integration ran against **PostgreSQL 18.7**, default isolation `READ COMMITTED`; worker transactions explicitly used `READ COMMITTED`.
- Two independent PostgreSQL sessions demonstrated Lane-row lock serialization. A later-date claim was blocked while the prior batch remained unresolved; a same-date concurrent claim returned busy.
- After database-side lease expiry, recovery reused the same logical Batch with Attempt 2 and fencing token 2. The old token was rejected. Successful finish released the Lane.
- PGlite regression tests covered V10 backfill, ambiguous-backfill rejection, attempt/stage history, typed Recon linkage, stale payout mutation rejection with unchanged journal/outbox counts, and stale Recon rejection.
- Direct table reads of Lane/Attempt/Event/fencing metadata are revoked from `ledger_executor`; scoped definer functions are the access boundary.

**Important limits:** this is a branch-level synthetic test result, not a production migration or release. No live scheduler, external payout rail, provider call, custody operation, or production database was exercised. Operator retry/waiver resolution remains intentionally unimplemented; a failed batch remains blocked. Worker identity authority, business calendar/missed-date handling, production TTL selection and cutover remain open. No TLA+ proof has yet been completed for the V11 state machine.

The first CI attempt failed on test/schema assumptions and an invalid constraint that prevented representing an expired lease. Those issues were corrected; only the subsequent exact-head run above is the passing evidence.
