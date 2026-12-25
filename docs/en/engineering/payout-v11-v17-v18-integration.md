# Payout V11/V17/V18 Integration — Forward Migration and Verification Contract

**Document ID:** LOT-PAYOUT-INT-001  
**Version:** 0.1.1  
**Status:** Draft candidate; exact-head CI verified; integration and release approval pending  
**Base:** `main` at `f9cc3886979385bf4adfdb7adf820a17b1fe5676`  
**Branch:** `integration/payout-v11-v17-v18`  
**Date:** 2026-12-25

## 1. Purpose and scope

This candidate reconciles the V11 execution-lane design with the current Main database baseline (V1–V10 and V12–V16), V17 atomic batch fencing, V18 reconciliation-audit preservation, and the P-12 eleven-function ACL finding.

It is a forward integration migration, not a second implementation of the Lane/Attempt model and not a production cutover. The standalone V11 DB migration and the standalone V17/V18 candidates remain unmerged design inputs. This branch introduces one next migration, `V17__payout_execution_lane_integration.sql`, because Main currently ends at V16 and does not contain V11, V17 or V18.

No scheduler activation, worker credential issuance, real payout, deployment, or merge is authorized by this candidate.

## 2. Migration sequence

The integration test applies the actual current Main migration set in this order:

1. V1–V10.
2. V12–V16, including V14's existing `payout_batch_runs.attempt` epoch.
3. `V17__payout_execution_lane_integration.sql`.

The integrated V17 migration installs the V11 Lane, Attempt, event, RLS and capability schema against that baseline, then installs the mandatory V17 finalizer with V18 audit preservation and closes the P-12 ACL surface.

There is deliberately no standalone V11 migration in this candidate's migration sequence. This avoids applying an old V11 revocation against the V14 schema where the five-argument finish function has already been replaced.

## 3. Three independent epoch values

The following values have different owners and meanings and must never be substituted for one another:

| Value | Owner | Meaning |
|---|---|---|
| `payout_batch_runs.attempt` | V14/V17 batch row | Integer epoch required by the atomic batch finalizer |
| `payout_batch_attempts.attempt_no` | V11 | Human/audit sequence for each worker acquisition of the same logical batch |
| `payout_execution_lanes.fencing_token` | V11 Lane | Monotonic 64-bit fencing capability for the current Lane owner |

For each V11 recovery of an existing running logical batch, the transaction locks the Lane and Batch, marks the previous V11 Attempt expired, increments the V14/V17 integer batch epoch exactly once, creates the next V11 Attempt, advances the Lane fencing token, and records the recovery event. All of these changes commit or roll back together.

A V10 backfill creates the first V11 audit Attempt with `attempt_no=1` independently of the pre-existing V14/V17 batch epoch; the two counters are not required to match. A new logical batch starts with the V14 default batch epoch of 1, V11 `attempt_no=1`, and the next Lane fencing token. A recovery advances both independent counters and the Lane fencing token according to their own domains.

The V11 finalizer reads the current batch integer epoch under the Batch row lock and passes that exact value to the V17 finalizer. It does not derive it from `attempt_no` or the bigint fencing token.

## 4. Atomic finalization and audit preservation

The integrated `private.finish_payout_batch` contract:

- requires a non-null positive integer `p_attempt`;
- locks the logical Batch row before comparing the epoch;
- rejects a stale epoch with SQLSTATE `40001`;
- updates only when the row remains `running` and `attempt = p_attempt`;
- requires exactly one updated row;
- preserves pre-finalization reconciliation audit keys using `COALESCE(p_stages, '{}'::jsonb) || v_row.stages`, so previously recorded audit values win on key collisions.

The V11 wrapper independently validates the Lane, Attempt UUID, Worker ID, bigint fencing token and live lease before and after the batch summary write. The Lane fence and integer batch epoch are separate checks in the same transaction.

## 5. P-12 function ACL closure

The migration enumerates the eleven private Payout SECURITY DEFINER function names identified by P-12 **plus the five new V11 Lane capability functions** and revokes execution from `PUBLIC`, `lottorito_app` and `outbox_executor` for all sixteen functions.

It then:
- revokes `ledger_executor` from the legacy unfenced batch start, batch finish and reconciliation-link entry points;
- preserves existing explicit `ledger_executor` grants for the eight governed Payout domain capabilities;
- grants `ledger_executor` only the five V11 Lane capabilities;
- does not grant `outbox_executor` any Payout capability.

The test must verify both catalog privileges and effective function callability. Schema `USAGE` alone is not proof of function EXECUTE; conversely, PUBLIC EXECUTE combined with schema `USAGE` is a real callable path.

## 6. Required PostgreSQL evidence

The integrated workflow is designed for Node.js 26.13 and PostgreSQL 18.7. It must run on the exact candidate HEAD and preserve its logs and manifest as an artifact.

Required assertions include:

1. Fresh installation of the complete current Main migration set plus integrated V17.
2. Legacy running-batch backfill and same-logical-batch recovery.
3. Exact advancement of the V14/V17 integer epoch on each V11 recovery.
4. Rejection of a stale integer epoch independently of the V11 Lane fence.
5. Rejection of stale V11 Attempt/Worker/token capabilities.
6. Concurrent first claims and recovery serialization on independent PostgreSQL sessions.
7. Successful V11 runtime completion and exact Recon-to-Attempt linkage.
8. V18 preservation of pre-existing reconciliation audit metadata while retaining current stage outcomes.
9. P-12 ACL checks across all eleven functions, including effective denial to `outbox_executor`.
10. Tenant/application/broker principals cannot cross the payout capability boundary by forging custom GUC context.
11. No direct writes to the V11 Lane/Attempt tables by `ledger_executor`.
12. Full TypeScript build, existing PGlite tests and V11 unit regressions.

A skipped PostgreSQL test, a PGlite-only result, or a successful migration parse is not a pass for the real-PostgreSQL requirements.

## 7. Explicit non-goals and remaining gates

This candidate does not prove or approve:

- production Worker identity, LOGIN credentials, credential broker issuance, or pool isolation;

**Shared-executor limitation:** The eight existing Payout domain functions retain explicit `ledger_executor` grants for current API operations. This migration therefore does not isolate a Worker from those domain operations at the database-principal level. A process holding the shared `ledger_executor` credential could invoke those operations without going through the V11 wrappers. This candidate proves that the new V11 Runtime path uses the Lane/Attempt/Batch fences; it does not prove that the Worker has a separately authenticated database identity or is technically unable to bypass that path. Issue #144 must close before a Worker credential is issued or the scheduler is enabled.
- scheduler/server wiring, operational lease defaults, or production cutover;
- Retry/Waiver authority, maker-checker identity provenance, or actor authentication;
- due-occurrence continuity for missed dates;
- provider execution, custody, real-money payout, legal eligibility, or jurisdiction.

Open issues remain:
- [#142 Due Occurrence Continuity](https://github.com/tecpey/lottorito-platform/issues/142)
- [#144 Trusted Worker Identity](https://github.com/tecpey/lottorito-platform/issues/144)
- [#145 Retry/Waiver Authority](https://github.com/tecpey/lottorito-platform/issues/145)

The migration requires a controlled stop-and-drain of every legacy V10 worker before application. A green candidate CI does not authorize applying it to a production database.

## 8. Change control

This is a Draft PR candidate only. Main remains unchanged. PRs #140, #143, #156 and #157 are not merged or modified by this integration branch. Merge, production migration, scheduler activation and payout execution each require separate explicit approval.
