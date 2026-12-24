# P-12 — Executor Capability Isolation

**Document ID:** LOT-PROT-P12-001 | **Version:** 0.1.0 | **Status:** Diagnostic harness, Phase A only; CI verification pending | **Review date:** 2026-12-25

**Experiment:** LOT-PROT-P12-001  
**Status:** Diagnostic harness, Phase A only  
**Base:** `f9cc3886979385bf4adfdb7adf820a17b1fe5676`  
**Migration baseline:** V1–V10 and V12–V16 (15 files), pinned to the SHA-256 manifest emitted by the P-11 PostgreSQL 18.7 run.  
**Database:** PostgreSQL 18.7; **Node.js:** 26.13.0; **node-postgres:** 8.23.1.

## Purpose

P-12 attributes effective PostgreSQL capabilities to their actual grant sources. It separates:

- function ACL entries, including grants to `PUBLIC`;
- effective `EXECUTE` privilege for application, executor and synthetic tenant roles;
- schema `USAGE`;
- role attributes and membership edges;
- function ownership and SECURITY DEFINER configuration;
- function default privileges.

The diagnostic deliberately does not modify platform migrations or attempt remediation.

## Phase A implemented

The workflow creates a fresh disposable PostgreSQL 18.7 database, applies only the 15 migration files pinned to P-11 evidence, and verifies each file's SHA-256 before applying it. It then snapshots PostgreSQL catalogs using `pg_proc.proacl`, `aclexplode`, `acldefault`, `pg_default_acl`, `pg_roles`, `pg_auth_members`, `has_function_privilege`, `has_schema_privilege` and `pg_has_role`.

The harness asserts that the 11 identified private Payout SECURITY DEFINER functions have a PUBLIC EXECUTE grant, that this yields effective EXECUTE for `outbox_executor`, `lottorito_app` and synthetic Tenant A/B roles, and that `outbox_executor` has USAGE on the `private` schema. These assertions are diagnostic expectations against the frozen Main baseline; they are not security acceptance criteria.

## Expected diagnostic result

A successful CI run means the pinned Main ACL exposure was reproduced and its grant provenance was captured. It does **not** mean the platform is secure, that a production worker can authenticate as `outbox_executor`, or that a payout function was invoked against business data.

## Phase B — not yet implemented

A separate adversarial execution phase must test real LOGIN sessions in a disposable database, function entry and SQLSTATE, valid synthetic business fixtures, transaction/savepoint rollback, and negative controls. It must distinguish direct function EXECUTE from SET ROLE and must not infer runtime reachability from catalog privilege checks alone.

## Reproduction

```bash
cd platform
npm ci --ignore-scripts --no-audit --no-fund
ADMIN_DATABASE_URL='postgres://postgres:<disposable-test-password>@127.0.0.1:5432/lottorito_p12' \
  node ../prototypes/p12-executor-capability-isolation/run.mjs
```

The target database must be fresh PostgreSQL 18.7. The migration checksum gate intentionally fails closed if any pinned file differs.

## Safety boundary

- Synthetic roles only; no production credential or database.
- No platform migration, runtime, financial data, deployment or production configuration is changed.
- No branch merge is requested.
- CI success is evidence of reproducibility, not a remediation approval.
