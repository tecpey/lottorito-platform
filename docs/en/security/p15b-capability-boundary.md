# P-15B Capability Boundary — Real PostgreSQL Diagnostic Harness

**Document ID:** LOT-SEC-P15B-001 | **Version:** 0.1.0 | **Status:** Implemented diagnostic harness; security acceptance not established

## Purpose

P-15B characterizes database capability boundaries on a fresh, disposable PostgreSQL cluster. It complements P-11/P-12/P-13 and the V18 hardening design. It is not a remediation change, production-readiness approval, or security certification.

The harness deliberately separates observed behavior from security acceptance. A completed diagnostic run may correctly report FAIL. A green test-runner exit means the probes completed and evidence was emitted; it does not mean the current schema is secure.

## Scope

The first executable slice:

1. Compares the actual SQL migration directory with the explicit Main manifest, fails closed if any migration is unlisted, then applies V1–V10 and V12–V19 to a run-scoped database. V11 is absent from Main and is not synthesized.
2. Captures PostgreSQL roles, role memberships, direct function/table ACLs, effective privileges, default privileges, RLS policies, and SECURITY DEFINER function settings.
3. Creates synthetic Tenant A and Tenant B Login roles through the existing credential-broker function, then enables LOGIN only inside the disposable test cluster.
4. Attempts direct Tenant financial-table INSERTs, account protection-flag mutation, and TRUNCATE inside a transaction that is rolled back.
5. Runs a same-tenant post_journal positive control, then tests whether Tenant A can invoke post_journal with Tenant B custom-GUC context and Tenant B accounts; it records whether an economic row was actually committed.
6. Creates a non-superuser synthetic Login that can SET ROLE outbox_executor, proves the permitted Outbox claim path with a positive control, then probes the Payout batch and Membership administration function boundaries.
7. Emits a JSON evidence report and a detached SHA-256 sidecar. Passwords and connection URLs are never written to the report.

## Explicit non-goals and limitations

- No Migration, production Runtime, ACL, Role, credential, or application source is modified.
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

- Harness source: added on the P-15B research branch.
- CI matrix: added as a diagnostic workflow.
- Real PostgreSQL execution: pending CI execution; no result is claimed by this document.
- Security remediation: explicitly out of scope.
- Acceptance status: not established.
