# P-13 — Membership Security Characterization on Real PostgreSQL

**Document ID:** LOT-SEC-P13-001 | **Version:** 0.1.4 | **Status:** Three behaviors reproduced on real PostgreSQL; no security remediation applied


**Status:** Diagnostic candidate; no runtime or migration remediation  
**Baseline:** Main at branch creation, `96e62dc7cab08725eb49808cff8737fce0a4bb60`  
**Branch:** `research/p13-membership-security-characterization`  
**Scope:** Main migrations V1–V19, excluding V11 because V11 is not present in Main's migration chain.

## Objective and claim boundary

P-13 reproduces three sensitive behaviors in the Membership lifecycle on real PostgreSQL:

1. Can a proposer reject their own membership change?
2. Can an Executor Login supply another actor through a function parameter?
3. Can two concurrent admin revocations both pass the lockout guard and remove the last active admins?

These are **characterization tests**, not security-acceptance tests. A PASS does not mean the system is secure; it means the current behavior was observed reproducibly. After a separately reviewed remediation, the assertions must be inverted to require secure behavior.

## Baseline findings from Main

### P13-01 — Proposer self-rejection

The V18 contract comment for `reject_member_change` says any admin except the proposer may reject a change. The function reads the status and `proposed_by`, but does not compare `p_actor` with `proposed_by`. Therefore, active Admin membership for the supplied Actor parameter is sufficient.

### P13-02 — Caller-supplied Actor and missing DB identity binding

Membership functions accept text parameters such as `p_actor` and `p_proposer`, then use `member_has_role` to check the supplied subject's membership. That check alone does not prove that the supplied subject is the authenticated database principal.

The test uses a synthetic non-superuser Login that is granted membership in `ledger_executor` inside the isolated test database. It then demonstrates that the function can record a different Admin as Actor. This **does not prove that such a membership or credential exists in Production**; the real Worker path and out-of-migration memberships remain within Issue #144.

### P13-03 — Lockout-guard race

V18's `apply_member_change` counts active Admins other than the target, but no shared lock for the Tenant/Product scope is visible around this check. The test uses two real database connections and a temporary test-only Trigger to pause both transactions after the count and before the update. It then releases both, deterministically exposing the race window.

The Trigger and Advisory Lock exist only in the synthetic test database; no product migration is modified.

## Method

- A separate database is created for each scenario.
- Main's existing migrations V1–V10 and V12–V19 are applied in order.
- Two synthetic Admins are created for the same Tenant/Product.
- Calls run as `ledger_executor` with transaction-local Tenant/Product GUCs.
- The race test uses two independent connections, distinct Application Names, an Advisory-Lock barrier, and `pg_stat_activity` observation.
- CI runs against PostgreSQL 16 and 18.7.
- Tests use synthetic data only and do not connect to Production credentials or payment services.

## Real execution evidence and artifact provenance

**Tested PR head:** `9821bec8b3aa4e48bbd47b41fea4576b05968c80`  
**CI merge commit:** `832867f6a381a26ebaa39e2769fd7fa66d15e937`  
**Workflow run:** [51789874543](https://github.com/tecpey/lottorito-platform/actions/runs/51789874543) — success  
**Documentation Governance:** [51789874347](https://github.com/tecpey/lottorito-platform/actions/runs/51789874347) — success

| Component | PostgreSQL 16.16 | PostgreSQL 18.7 |
|---|---:|---:|
| PB + P-13 tests | 14/14 passed | 14/14 passed |
| Failed | 0 | 0 |
| Node.js | v22.24.0 | v22.24.0 |
| npm | 10.9.9 | 10.9.9 |
| node-postgres | 8.23.1 | 8.23.1 |

All three characterizations, P13-01, P13-02, and P13-03, were reproduced on both PostgreSQL versions. Tests ran successfully with `npm ci` and the build.

**P13-02 detail:** In CI, the test opens a real PostgreSQL TCP connection using a synthetic non-superuser Login; the test service uses trust authentication. The Login is granted `ledger_executor` membership only inside the isolated test environment, then assumes Executor with `SET ROLE` and supplies a different Actor to the function. The test separately asserts `session_user` and `current_user`. Local Unix-socket execution has a `SET SESSION AUTHORIZATION` fallback for compatibility with Peer Authentication. This does not prove that the same membership or credential exists in Production.

**TAP artifacts for this PR head:**

- PostgreSQL 16.16 — ID `17850680186` — SHA-256: `bc83ee9ff01ec30bbf74ab734406071b1d0312a6df157f147a9b137d55eb759a`
- PostgreSQL 18.7 — ID `17850511005` — SHA-256: `9f6f7c5c4aeea7ef436946514f4d2a7d521d7475729ba975ff2d642c526ce415`

These TAP artifacts were generated from the CI merge commit above, which combines the recorded PR head with its Main base. They remain available until GitHub's artifact expiry.

## Scenarios and result interpretation

| ID | Candidate behavior under observation | Meaning of PASS |
|---|---|---|
| P13-01 | Proposer can reject their own change | Reproduction of a contract gap |
| P13-02 | Synthetic Executor Login can supply another Actor | Proves missing binding in the DB function; does not prove Production reachability |
| P13-03 | Both concurrent transactions can revoke both Admins | Reproduction of the lockout-guard race |

If a test does not reach its expected result because of PostgreSQL version or lock-order differences, do not weaken the assertion. Inspect the logs, wait events, SQLSTATE, and actual scheduling.

## P-13 exit criteria

- All three scenarios execute on real PostgreSQL and produce reviewable logs.
- PostgreSQL, Node, node-postgres versions, exact Candidate SHA, and per-job results are recorded.
- Each behavior is reported as Confirmed, Refuted, or Unknown.
- Diagnostic tests remain separate from security-acceptance tests.
- No runtime or migration remediation is included in this diagnostic candidate.

## Remediation path after P-13

1. Enforce Four-Eyes for rejection; a proposer must not reject their own change.
2. Serialize admin membership changes atomically within each Tenant/Product; design the lock to respect existing lock order and verify it with two real sessions.
3. Bind Actor identity to the authenticated principal at the trusted boundary; membership of a caller-supplied subject is insufficient.
4. Add negative tests for wrong Tenant, wrong Role, forged Actor, replay, rollback, and concurrency.
5. Then revisit Payout Lane/Attempt integration in a later migration while preserving V17–V19.

## References

- PostgreSQL 18 — Transaction Isolation: https://www.postgresql.org/docs/18/transaction-iso.html
- PostgreSQL 18 — Explicit Locking / Advisory Locks: https://www.postgresql.org/docs/18/explicit-locking.html
- PostgreSQL 18 — pg_locks: https://www.postgresql.org/docs/18/view-pg-locks.html
- PostgreSQL 18 — Safe SECURITY DEFINER Functions: https://www.postgresql.org/docs/18/sql-createfunction.html
- OWASP — Multi-Tenant Security Cheat Sheet: https://cheatsheetseries.owasp.org/cheatsheets/Multi_Tenant_Security_Cheat_Sheet.html

**Limitation:** This document and these tests are not Production security approval, Worker credential approval, merge authorization, or authorization for real payouts.
