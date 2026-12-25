# P-15B Capability Boundary — Real PostgreSQL Diagnostic Harness

**Document ID:** LOT-SEC-P15B-001 | **Version:** 0.1.3 | **Status:** Real PostgreSQL baseline executed; security acceptance not established

## Purpose

P-15B characterizes database capability boundaries on a fresh, disposable PostgreSQL cluster. It complements P-11/P-12/P-13 and the V18 hardening design. It is not a remediation change, production-readiness approval, or security certification.

The harness deliberately separates observed behavior from security acceptance. A completed diagnostic run may correctly report FAIL. A green test-runner exit means the probes completed and evidence was emitted; it does not mean the current schema is secure.

## Scope

The first executable slice:

1. Compares the actual SQL migration directory with the explicit Main manifest, fails closed if any migration is unlisted, then applies V1–V10 and V12–V19 to a run-scoped database. V11 is absent from Main and is not synthesized.
2. Captures PostgreSQL role attributes (including whether a password hash is configured, without exposing it), role memberships, direct function/table ACLs, default privileges, RLS policies, and SECURITY DEFINER settings. Function reachability is reported separately from EXECUTE ACL: the effective callable check requires both schema USAGE and function EXECUTE.
3. Creates synthetic Tenant A and Tenant B Login roles through the existing credential-broker function, then enables LOGIN only inside the disposable test cluster.
4. Attempts direct Tenant financial-table INSERTs, account protection-flag mutation, and TRUNCATE inside a transaction that is rolled back.
5. Runs a same-tenant post_journal positive control. It then proves that a direct Tenant A SELECT remains scoped to A after forging Tenant B GUCs, and separately tests whether the SECURITY DEFINER post_journal path can create a Tenant B effect under those same forged GUCs. It records the persisted journal, line count, debit/credit totals and status.
6. Creates a non-superuser synthetic Login that can SET ROLE outbox_executor, proves the permitted Outbox claim path with a positive control, then probes the Payout batch and Membership administration function boundaries.
7. Emits a JSON evidence report and a detached SHA-256 sidecar. Passwords and connection URLs are never written to the report.

## Explicit non-goals and limitations

- No Migration, production Runtime, ACL, pre-existing/production Role, credential, or application source is modified. Synthetic roles are created and removed only inside the explicitly disposable cluster.
- No production database, production credential, customer/player record, payment, or external provider is used.
- This slice does not test HTTP Actor spoofing, production composition-root reachability, Secret Manager issuance, Pooler behavior, or every function's business semantics.
- The synthetic ALTER ROLE ... LOGIN step is a test-only adaptation of the current V4 NOLOGIN tenant role. It does not prove that the production credential broker can issue or rotate a usable password.
- A successful database function call from the synthetic Outbox Login proves database capability reachability under this fixture, not that a production Worker currently has those credentials.
- PostgreSQL roles are cluster-global. The harness therefore requires a fresh disposable cluster and refuses to run if migration-owned roles already exist.
- PostgreSQL 16 and 18 are the required CI matrix. Local runs must use an equally fresh disposable cluster.

## Safety contract

Required environment:

- P15B_ADMIN_URL: superuser connection URL to the postgres database of a disposable cluster.
- P15B_DISPOSABLE_CLUSTER=true: explicit operator opt-in.
- P15B_AUTH_METHOD: truthful authentication method label for the run, for example scram-sha-256.
- Optional P15B_ARTIFACT_DIR: evidence output directory.

The harness refuses to run without the opt-in, a superuser connection to postgres, and absence of the migration-owned cluster roles. It holds a cluster-scoped advisory lock for the full run so two harness instances cannot race over the fixed migration-owned Role names. It creates only one database named p15b_<run-id> and uniquely named synthetic tenant/worker roles. Cleanup targets only those exact resources. It never searches for or drops stale databases by a broad prefix.

If cleanup fails, the report records residual resource names and the run fails. Do not reuse a cluster after an incomplete cleanup until it has been inspected.

## Test modes and verdict semantics

| Mode | Meaning | Can report security PASS? |
|---|---|---:|
| Baseline Characterization | Records the behavior of the current Main migrations and identifies observed violations | No |
| Security Acceptance | A future post-remediation suite that requires every negative control to be denied for the correct reason and every positive control to succeed | Yes, only after full coverage |

overall_security_verdict is FAIL when any critical/high-risk probe is observed. Otherwise it remains NOT_ESTABLISHED; this initial slice never emits a security PASS.

DENIED_BY_PRIVILEGE, DENIED_BY_RLS, DENIED_SQLSTATE_42501_UNCLASSIFIED, ALLOWED, and other errors remain distinct. An FK error, trigger rejection, or unrelated SQL error must not be reported as ACL denial.

## Evidence contract

Each report records:

- baseline/base commit, branch head commit, workflow commit, event type and branch;
- PostgreSQL server version and Node.js version;
- exact applied migration filenames and SHA-256 content hashes;
- session_user and current_user for the Tenant and Outbox sessions;
- role attributes and role membership options;
- function owner, SECURITY DEFINER, search_path settings, direct ACL and PUBLIC EXECUTE state;
- table owner, RLS/FORCE RLS, direct ACL and Tenant effective privileges;
- RLS policy definitions and default ACLs;
- probe result, SQLSTATE, bounded error text, and observed side effects;
- cleanup result and exact residual resource identifiers.

The detached .sha256 file hashes the exact JSON report bytes. Git Blob SHA and file-content SHA-256 are different identifiers and must not be conflated.

## Execution

From platform/:

    npm ci
    npm run build
    P15B_DISPOSABLE_CLUSTER=true \
    P15B_ADMIN_URL='postgres://postgres:<disposable-password>@localhost:5432/postgres' \
    P15B_AUTH_METHOD='scram-sha-256' \
    node --test --test-timeout=120000 test/p15b/p15b.real-pg.test.mjs

The CI workflow runs the diagnostic against PostgreSQL 16.16 and 18.7. The test runner may exit successfully while overall_security_verdict in the artifact is FAIL; this is intentional for a characterization run and must not be treated as a release gate.

## Current implementation state

- Harness and CI workflow are implemented on the isolated research branch.
- PR #173 remains **Draft/Open** and is not merged. The branch is based directly on Main `96e62dc7cab08725eb49808cff8737fce0a4bb60`, is 8 commits ahead and 0 behind, and points to `b9f04b10353a312fe79142c3315dc88e54a500ad`.
- Exact-head PostgreSQL matrix run 51826560426 completed successfully on PostgreSQL 16.16 and 18.7. Documentation Governance run 51826560418 also completed successfully. Green workflow status means characterization and evidence generation completed; both security verdicts are FAIL.
- PostgreSQL 16.16 artifact: ID 17864607389; ZIP SHA-256 `38816da1fd4f9bea178614a74228a9ce8d9277a654d7664b9057f639ef951177`; JSON SHA-256 `d281933c2aa2c6ae848601ff7c0bec11d8e6bf85670e559fd9070fc05820fd0c`.
- PostgreSQL 18.7 artifact: ID 17864811320; ZIP SHA-256 `3f26d0f7a6699dcae08301d101c087406ea02c2a04585eb5c30de14fe79a6f06`; JSON SHA-256 `24fba478a1f90825e5eac746bada0384ab32d60aca2dd1d0244ed676ae697cbd`. Both JSON sidecars match the exact report bytes.
- Both reports applied all 18 SQL migrations in the explicit Main manifest, recorded Node.js 22.16.0 and pg 8.23.1, used SCRAM-authenticated synthetic Tenant and Worker sessions, and completed cleanup with zero residual resources.
- **F-01 — Critical:** Tenant Login direct INSERT was allowed on ledger_accounts, financial_effects, posting_requests, ledger_journals and ledger_lines. Direct INSERT into ledger_outbox and TRUNCATE were denied. Direct UPDATE of allow_negative_balance and DELETE of an unreferenced account were allowed.
- **F-02 — Critical:** Tenant Login can directly alter account negative-balance protection configuration.
- **F-03 — Critical:** a direct SELECT by Tenant A with forged Tenant B GUC returned zero Tenant B rows, but calling SECURITY DEFINER post_journal under the same forged GUC persisted one Tenant B effect and one posted journal with two lines: debit 100 minor units and credit 100 minor units. The journal was balanced. This is a demonstrated cross-tenant financial write in the disposable migration fixture.
- **F-04 — High:** a non-superuser synthetic Worker able to SET ROLE outbox_executor called private.start_payout_batch. The Outbox Claim positive control also succeeded.
- **F-05 — Critical:** the same Outbox Executor called private.propose_member_change while supplying the fixture's active Admin subject as proposer. This demonstrates database-layer actor-parameter trust; it does not prove a production HTTP route or Worker credential is reachable.
- **F-06 — Critical:** private.finish_payout_batch accepted NULL for the fencing-attempt parameter against a Batch whose current attempt epoch was 2 and returned status=succeeded.
- Function reachability is evaluated as schema USAGE AND function EXECUTE. For the inspected Payout and Membership functions, outbox_executor and ledger_executor are callable; lottorito_app has effective EXECUTE ACL but lacks private-schema USAGE and is therefore not callable by that path.
- creds_owner is LOGIN + CREATEROLE in the disposable fixture, but has_password=false there. Production authentication, Secret Manager issuance, credential rotation and actual connection reachability remain untested.
- **Not established:** production exploitability, production Worker credential reachability, HTTP actor spoofing, production composition-root wiring, deployed DBA default ACLs, and real customer/financial impact.
- **No remediation was made.** No Main migration, runtime, ACL, existing role, production credential or deployment was changed. No merge or deployment is authorized by this diagnostic result.
- Security acceptance: **FAIL / NOT ACCEPTED**. Remediation and a separate post-fix Security Acceptance suite are required before any Tenant Login, payout worker, membership executor or real-money activation.
