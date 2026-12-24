# P-12 — Executor Capability Isolation

**Document ID:** LOT-PROT-P12-001 | **Version:** 0.3.0 | **Status:** Diagnostic harness, Phases A and B1 verified; function EXECUTE vs schema USAGE and negative resolution controls distinguished (not a security pass) | **Review date:** 2026-12-25

**Experiment:** LOT-PROT-P12-001  
**Status:** Diagnostic harness, Phases A and B1 verified; remaining Phase B coverage open  
**Base:** `f9cc3886979385bf4adfdb7adf820a17b1fe5676`  
**Migration baseline:** V1–V10 and V12–V16 (15 files), pinned to the SHA-256 manifest emitted by the P-11 PostgreSQL 18.7 run.  
**Database:** PostgreSQL 18.7; **Node.js:** 26.13.0; **node-postgres:** 8.23.1.

## Verification record — 2026-12-25

### Callability distinction completed — 2026-12-25

- PR run: [51679883329 — success](https://github.com/tecpey/lottorito-platform/actions/runs/51679883329), on exact commit `b13fdb0cf44f33dd52c5a63a4c67165401cee83a`.
- Artifact: [p12-executor-capability-isolation-51679883329-1](https://github.com/tecpey/lottorito-platform/actions/runs/51679883329/artifacts/17806184127), ZIP SHA-256 `1da4996d09b80a8f8437d848a5f37b38d1513f7d192ab3008b731c125669c0ac`.
- Runner source SHA-256: `35d2ab7c38b484511bbb2fac5d3394f2a241c15d0f76c5155020ffed1088807b`; PostgreSQL 18.7, Node.js v26.13.0 and node-postgres 8.23.1.
- All 15 migrations matched their P-11 hashes. All 11 private Payout functions have PUBLIC EXECUTE and function-level EXECUTE for the inspected roles; however, private.USAGE is present only for ledger_executor and outbox_executor.
- Independent test-only LOGIN sessions for lottorito_app and p12_tenant_a were denied when resolving private.start_payout_batch, with SQLSTATE 42501. Function EXECUTE alone therefore does not imply callability.
- B1 direct invocation by outbox_executor still succeeded; the two synthetic Tenant A/B contexts each created a batch, replay returned the same ID, and rollback left no persisted batch.

- GitHub Actions PR run: [51679357612 — success](https://github.com/tecpey/lottorito-platform/actions/runs/51679357612), on exact source commit `84a66fa2e19c9d36630da2a0d6abea33ff2ece87`.
- Evidence artifact: [p12-executor-capability-isolation-51679357612-1](https://github.com/tecpey/lottorito-platform/actions/runs/51679357612/artifacts/17805984075), SHA-256 `692e90d10a70ce83bb593e09f69d1895c5de27bde9f1eac1937eab4986461d5a`.
- Runner source SHA-256: `d292e221ad88aa06468d9b82098b198461c4be96938ac434989b13b0658474ce`.
- PostgreSQL 18.7 (server_version_num 180007), Node.js v26.13.0, node-postgres 8.23.1; all 15 pinned migration hashes matched.
- All 11 identified private Payout SECURITY DEFINER functions have PUBLIC EXECUTE; effective EXECUTE was confirmed for `outbox_executor`, `lottorito_app` and synthetic Tenant A/B roles. `outbox_executor` also has USAGE on `private`.
- P12-B1 directly invoked `private.start_payout_batch(date,text,text)` from a disposable LOGIN session as `outbox_executor`. With synthetic Tenant A and B GUC contexts, each call created a running batch; replay returned the same batch ID with `existing=true`. `SET ROLE ledger_executor` and direct SELECT on `payout_batch_runs` were denied with SQLSTATE `42501`. The transaction was rolled back and the post-rollback query confirmed zero persisted rows.
- This proves direct SQL invocation of this one Payout function in the disposable database. It does not prove a production worker can authenticate as `outbox_executor`, and does not test the remaining ten Payout functions.

- GitHub Actions PR run: [51678755986 — success](https://github.com/tecpey/lottorito-platform/actions/runs/51678755986), on exact source commit `309eef42ab3333459518fa1f0a95882338a8ad27`.
- Evidence artifact: [p12-executor-capability-isolation-51678755986-1](https://github.com/tecpey/lottorito-platform/actions/runs/51678755986/artifacts/17805554587), SHA-256 `06a0e6612b6af443f113e142679fc386e28845419270dbe20ffc18584313d2da`.
- Runner source SHA-256: `598122bcc654b57112c576ada440835fb71333bdb825ed4f8e0b3d6a7e16514b`.
- PostgreSQL 18.7 (server_version_num 180007), Node.js v26.13.0, node-postgres 8.23.1.
- All 15 migration files matched their pinned P-11 SHA-256 values.
- Result: all 11 identified private Payout SECURITY DEFINER functions have a PUBLIC EXECUTE ACL entry; effective EXECUTE was confirmed for `outbox_executor`, `lottorito_app` and synthetic Tenant A/B roles. `outbox_executor` also has USAGE on schema `private`.
- Interpretation: this confirms a database ACL exposure in the frozen Main baseline. It does not prove a production worker can authenticate as `outbox_executor`. P12-B1 invokes only `start_payout_batch` with synthetic Tenant A/B contexts; the remaining ten Payout functions and complete business workflows remain untested. Phase B remains partially open.

## Critical distinction: function EXECUTE vs direct callability

In PostgreSQL, function-level EXECUTE alone is not sufficient to call a function; the caller must also have USAGE on the containing schema. The P-12 artifact records these two requirements separately:

- All 11 private Payout functions have an ACL entry for PUBLIC EXECUTE.
- outbox_executor and ledger_executor have USAGE on schema private; the combination of function EXECUTE and schema USAGE makes direct resolution/callability available to these two roles.
- lottorito_app and the synthetic Tenant A/B roles do not have USAGE on private schema in this baseline. Thus, although has_function_privilege reports EXECUTE=true for them, this alone does not provide a direct invocation path.
- Negative controls using disposable test-only LOGIN sessions for lottorito_app and synthetic p12_tenant_a reject direct resolution of private.start_payout_batch with SQLSTATE 42501.

The precise finding is therefore: **PUBLIC EXECUTE exists on all 11 functions; direct callability after including schema USAGE exists for outbox_executor and ledger_executor.** Do not generalize this as “all tenants or the shared backend can directly invoke these private functions.” Successful B1 invocation is demonstrated only for outbox_executor and one specific function.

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

The harness asserts that all 11 identified private Payout SECURITY DEFINER functions have PUBLIC EXECUTE and keeps function-level EXECUTE separate from schema USAGE. The combined result shows direct resolution is available to outbox_executor and ledger_executor; lottorito_app and synthetic Tenant A/B lack USAGE on private and therefore do not have a direct call path. These assertions characterize the frozen Main baseline; they are not security acceptance criteria.

## Expected diagnostic result

A successful CI run means the pinned Main ACL entries were reproduced, grant provenance was captured, and function EXECUTE was distinguished from schema USAGE. It does **not** mean the platform is secure, that a production worker can authenticate as `outbox_executor`, or that a payout function was invoked against business data.

## Phase B — partially implemented

Phase B1 now tests a real LOGIN session in the disposable database as outbox_executor for one valid Payout batch operation, with idempotent replay, negative controls and rollback. New negative controls also prove that lottorito_app and a synthetic Tenant role without schema USAGE are denied at name resolution with SQLSTATE 42501, despite function-level EXECUTE. Remaining work is to test the other ten Payout functions with valid domain fixtures, record each function's state transition and SQLSTATE, and verify all effects are rolled back. Production worker authentication and runtime wiring remain unverified. Direct function EXECUTE must remain distinct from SET ROLE; catalog privileges alone are not proof of runtime reachability.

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
