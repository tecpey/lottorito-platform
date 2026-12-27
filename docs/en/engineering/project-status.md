# Verified Project Status and Continuation Point

**Document ID:** LOT-OPS-001 | **Version:** 1.182.0 | **Status:** Maintained verified baseline | **Reviewed:** 2026-12-23


## Current continuation — LOT-PAYOUT-001 V11 lane fencing and runtime (2026-12-23)

- Main remains unchanged at `975c7f5022e6cedb89222403c310221605687c37`. No migration was applied, no scheduler was switched, and no deployment or merge was performed.
- PR #138 is Draft/Open, based on main, head `d22cf0980300aa731b01d8d75819279127f4bbb6`. Exact-head Documentation Governance and bounded TLC workflow passed. TLC baseline outcome: `PASS_BOUNDED`; all three negative controls (no-fence, no prior-batch guard, different-batch recovery) produced their expected counterexamples. This is a bounded model result, not a SQL refinement proof or production proof.
- PR #140 is Draft/Open, stacked on PR #138, head `511d50fd12127f7e20cbc556cab33a0eece572a2`. Exact-head Node.js 26.13 build passed; PGlite suite: 136 tests (132 passed, 0 failed, 4 skipped); PostgreSQL 18.7 integration: 4/4 passed. It adds the V11 migration, Lane/Attempt/fencing functions, backfill preflight, typed Recon linkage, fail-closed lease configuration, and revokes V10 batch start/finish/recon-link entry points from PUBLIC and ledger_executor. Exact workflow runs: integration `51378161174`, Documentation Governance `51378160934`.
- PR #141 is Draft/Open, stacked on PR #140, exact head `4388a4f5b452802f76501355cd6e7ec4fb25e931`. Exact-head Node.js 26.13 build passed; PGlite-inclusive suite: 144 tests (138 passed, 0 failed, 6 skipped); PostgreSQL 18.7 integration: 6/6 passed, 0 failed, 0 skipped. The real-PostgreSQL suite now includes simultaneous independent-session claims, legacy same-batch recovery, exact bigint fencing-token transport, runtime completion with Recon linked to the exact Attempt, failed-lane blocking, and stale-worker rejection of a submitted-payout cancellation with zero payout/journal/outbox/Recon/escalation effects. Exact workflow runs: integration `51399291810` (PR) and `51399285253` (push); Documentation Governance `51399291995`.
- PR #139 was closed unmerged as superseded because it carried a competing V11 migration shape. The canonical stack is #138 → #140 → #141; do not revive or merge the old #139 branch.
- The V11 runtime exports PayoutBatchV11Service but does not instantiate it in the scheduler, routes, or production worker. The V11 migration revokes V10 batch entry points, so V10 workers must be stopped/drained before migration and the V11 composition must be ready for a separately approved cutover. No production migration or worker drain has occurred.
- **Accepted-policy gap / production blocker:** the current SQL guard checks only `requested_run_date > last_resolved_run_date`; it does not require the next calendar/business date. A later date can currently be claimed after an intervening date was missed. This does not yet satisfy the accepted no-silent-missed-day policy. Do not activate the production scheduler until an owner-approved business-calendar/next-due-date contract is represented and enforced in the database.
- Other open prerequisites: trusted worker-ID generation/registration; lease-config provisioning API and operational runbook; operator retry/waiver authorization and evidence; scheduler composition and controlled V10→V11 cutover; provider-side fencing and external rail idempotency. V11 SECURITY DEFINER functions continue to rely on the trusted-backend shared executor and transaction GUC tenant/product context; this does not remove the documented shared-executor/custom-GUC trust boundary. Never expose the executor credential to tenants.
- Scope-specific progress: bounded formal model + negative-control CI 100%; V11 DB migration/test slice 100% in Draft PR; opt-in runtime coordinator/test slice 100% in Draft PR; missed-date enforcement, operator retry/waiver, scheduler activation and production cutover 0%. These are deliverable completion figures, not a claim that the payout system is production-ready.

## Current continuation — LOT-005 ledger landing and platform skeleton (2026-12-23)

- Technology decisions were landed as Accepted (LOT-TECH-ADR-002 via PR #118, register LDR-081, v2.10.0): modular monolith + workers; PostgreSQL 18.x system of record with RLS defense-in-depth; Stage-A transactional outbox only; managed-container pilot without Kubernetes; Fastify v5 + TypeScript on Node.js LTS (weighted decision matrix 4.55 vs NestJS 4.20). LOT-003 closed with evidence.
- Platform skeleton landed via PR #119 (`platform/`): Fastify v5 + TypeScript strict build, session-only tenant resolution (AsyncLocalStorage), tenant-scoped transaction pool with per-transaction `SET LOCAL` RLS context, negative cross-tenant suite (10 tests).
- LOT-005 first slice landed via PR #120: planned extraction of P-02 into `platform/` — V1 restored (was missing from the #119 landing, honest-fix noted), V2 ledger baseline (`NUMERIC(38,0)` minor units, per-currency balancing, two-layer idempotency, transactional outbox, immutability triggers, FORCE RLS, NOLOGIN non-BYPASSRLS roles; documented GUC-based identity deviation), LedgerService TS wrapper (money as strings), and 18/18 local tests including 8 ledger integration tests on real PostgreSQL semantics via PGlite (balanced posting + outbox, idempotent duplicates, fingerprint-reuse rejection, unbalanced rejection, immutability, GUC fail-closed, tenant-B invisibility, wrong-product rejection). Landing record: `docs/en/engineering/ledger-landing-lot005.md` (LOT-OPS-005).
- Outbox delivery worker landed via PR #122 (V3 migration + OutboxRelay TS worker; lease + fencing token + dead-letter + consumer-inbox idempotency extracted from P-03D; 28/28 local tests via PGlite). ADR-003 Stage A is now complete end-to-end; broker/workflow engine remain explicitly not selected. Landing record LOT-OPS-005 v1.1.0 lands in this PR after being accidentally omitted from #121 (honest-fix noted in the record).
- Credential broker landed via this PR (LOT-OPS-006 v1.0.0): V4 migration adds per-tenant DB roles keyed on session_user through STABLE SECURITY DEFINER resolvers — database-authenticated identity replaces the shared GUC label for tenant-facing access (P-01 hardening gate). 8/8 broker tests incl. forged-GUC, SET ROLE cross-tenant, tamper protection and WITH CHECK negatives; 36/36 total suite green via PGlite. Production credential issuance and per-tenant PgBouncer pools are owner-gated.
- DORA stage-1 instrumentation landed via this PR (LOT-OPS-007 v1.0.0): five-metric computation layer (2024/2025 model — recovery time on throughput side, rework rate included, 2025-range positioning instead of fixed tiers) + read-only GitHub collector; first live report computed from this repo (13 deployments/30d, median lead time ~2 min, CFR/rework 0 — small-sample caveat recorded). 7/7 DORA tests, 43/43 total suite green. Stage-2 runtime OTel is owner-gated on the observability vendor decision per ADR-004.
- Withdrawal-path negative suite + V5 sufficiency gate landed via this PR (LOT-OPS-008 v1.0.0, LOT-PAYOUT-001 precondition): the attack matrix exposed that post_journal had NO balance-sufficiency gate (single overdraw and concurrent double-spend both possible) — closed at the database level with a statement-level advisory-lock trigger (deterministic global lock order, derived non-negativity, opt-in via allow_negative_balance so existing flows stay byte-identical; LOT-PAYOUT-001 requires payout accounts to set FALSE). 9/9 negative tests incl. concurrent double-spend exactly-one-winner; 52/52 total suite green via PGlite.
- Payout domain baseline landed via this PR (LOT-PAYOUT-001-IMPL v1.0.0): the three-object obligation/instruction/outcome model on the ledger primitives — V6 adds the payout destination allowlist (default-deny, SHA-256 fingerprint, verify->approve), payout instructions + binding approvals (destination/amount/currency + expiry) and machine-as-data transition rules with a SECURITY DEFINER apply function (maker-checker, destination binding on approve/submit/ack/settle, settle requires trace_ref — ack != paid, settled->returned documented exception, return auto-revokes the destination); a hardening constraint makes gate-open PAYOUT* accounts uncreatable; 13/13 domain negative tests incl. the V5 sufficiency gate rejecting holds above the obligation and exactly-one-winner concurrent transitions; 65/65 total suite green via PGlite.
- Payout HTTP API landed via this PR (LOT-PAYOUT-001-API v1.0.0): the service is the ONLY place lifecycle transitions compose with money journals — hold-at-submit/settle/fail/return journals run in the SAME transaction as the V6 transition (a payout can never enter submitted unfunded; unknown-outcome restores the obligation exactly; return is a new posting beside the original), journal idempotency keys derive from the obligation (payout:{id}:{phase}), product scope fail-closed; routes map domain errors to 409/422/403 with the actor bound server-side to the session subject; server gains authenticatedPlugins so bounded contexts register INSIDE the authenticated scope; 11/11 API tests incl. maker-checker over HTTP and submit-unfunded 422 with atomic rollback; 76/76 total suite green via PGlite.
- Payout outbox events + sweeper landed via this PR (LOT-PAYOUT-001-SWEEP v1.0.0): versioned contract events inserted INSIDE the V6 transition functions (same transaction — a refused transition leaves no event; minimal payloads with no holder data; monotone per-aggregate seq under a partial unique index), a visible payout_escalations queue (one open row per payout, flagging via a GUC-tenant-confined SECURITY DEFINER function, executor SELECT-only), and a one-job sweeper with per-state age policies (submitted-stale 10min -> cancel with the atomic hold reversal; in_transit-stale 30min -> escalation ONLY, never a guess — the rail may have paid; oldestStuck() age-based alerting); 10/10 sweep tests; 86/86 total suite green via PGlite.
- Read-only three-way payout reconciliation landed via this PR (LOT-PAYOUT-001-RECON v1.0.0): checksummed idempotent statement ingestion with control totals validated before matching; a SECURITY DEFINER run function that is SELECT-only over the payout domain and writes only its own recon tables (statements/entries/runs/breaks); a finite five-reason break taxonomy with partial open-per-payout+reason uniqueness (replay idempotent, resolution creates a NEW row); rule_version recorded on every run and break; the self-check equation (matched + pending + breaks = scoped) stored and proven; in_transit + bank evidence recorded as status_mismatch evidence for a human decision — never auto-resolved; owner policies included (FORCE RLS lesson); 12/12 recon tests; 98/98 total suite green via PGlite.
- Human break resolution with maker-checker landed via this PR (LOT-PAYOUT-001-RESOLVE v1.0.0): content-immutable resolution intents (guard trigger; a correction is a NEW row — the four-eyes checker sees the exact version that runs), DB-enforced maker-checker refusal, single-use consumption (approved -> consumed inside the locked transaction), approval expiry (positive TTL), and a partial one-open-resolution-per-break uniqueness; money decisions (settle/fail/return) pass through the SAME governed apply_payout_transition as any other actor — no side doors; a refused transition rolls back the whole resolution (fail-closed); journals compose on the same transaction with identical idempotency keys (posting_requests dedupe); dismiss resolves the break only; evidence mandatory on propose; the break row keeps the full decision record (maker/checker/operator); 11/11 resolve tests; 109/109 total suite green via PGlite.
- Break resolution HTTP surface landed via this PR (LOT-PAYOUT-001-RESOLVE-API v1.0.0): five routes (propose/approve/apply/get/list) with full schemas, session-bound actor identity (maker/checker/operator come ONLY from the verified session — client fields ignored), a location header on propose, and precise 4xx error mapping (state conflicts/maker-checker/uniqueness -> 409; semantic rules -> 422; scope -> 403; schema -> 400 by the framework); contract-identical with the payout routes: same transactional runner, same scope requirements; 10/10 HTTP tests on PGlite with the real Fastify app; 119/119 total suite green.
- Daily batch coordinator with freshness alerts landed via this PR (LOT-PAYOUT-001-BATCH v1.0.0): V10 `payout_batch_runs` with a (run_date, kind) UNIQUE idempotency key (a re-run reports the existing batch and does no work), a finish-only guard (running -> succeeded/failed once; the operational no-op transition while running for the recon link; identity fields immutable), and three SECURITY DEFINER functions owned by ledger_owner (the V7 FORCE-RLS pattern); the coordinator runs three fault-isolated stages (sweep -> recon -> alert evaluation on the AGE of the oldest stuck item) — a failed stage does not abort the others, the batch finishes 'failed' only when a required stage failed, and alerts never fail the batch; stages/counters/oldest_stuck recorded and the recon run linked in the same finishing transaction; 6/6 batch tests; 125/125 total suite green via PGlite.
- All evidence remains synthetic-only; no production access, real money flow or deployment occurred. Next recorded slices: outbox worker (P-03C/D pattern), credential broker (P-01 hardening gate), DORA/OTel instrumentation (ADR-005).

> Landing note (2026-12-23): the six Live-Chat continuation sections below were authored on the docs-chain lineage (PRs #84–#89, dated 2026-12-02) and are appended as historical status at chain landing; LDR IDs renumbered (044→078, 045→079, 046→080).

## Live Chat locale source-authoring status — 2026-12-02
- Added LOT-CHAT-LOCALE-AUTHORING-001 in English and Persian, a machine-readable 12-locale brief registry, and `scripts/check_chat_translation_locale_authoring.py`.
- The package requires intent-first independent source realization for en, zh-Hans, es, hi, ru, ar, fr, pt-BR, ja, de, fa and tr; English challenge seeds are not gold source wording.
- Source adequacy is a separate gate before translation adequacy. Provenance, locale variety, author/reviewer qualification references, version tuple and state transitions are specified.
- The registry baseline is 12/12 locale briefs structurally specified; 0/12 locale-native source realizations, native approvals, gold references or calibration outcomes are claimed. Authoring/review remain NOT_STARTED; approval NOT_APPROVED.
- The new validator is wired into Documentation Governance. CI for the resulting exact PR head must be checked independently; validator integration is not itself evidence of a passing run.
- No runtime, provider, market/dialect selection, language-pair enablement or deployment is approved.



## Live Chat author/reviewer qualification — 2026-12-02
- Added LOT-CHAT-AUTHOR-QUALIFICATION-001 in English/Persian, a machine-readable role/competency matrix, and `scripts/check_chat_translation_author_qualification.py`.
- Four roles are separated: Locale Source Author (LSA), Source Adequacy Reviewer (SAR), Translation Quality Evaluator (TQE), and Adjudicator (ADJ). Item-level author/reviewer/adjudicator independence is mandatory.
- Qualification is scoped to locale/variety, role and domain; evidence dossier, blind synthetic work samples, independent assessment, supervised pilot, critical non-compensatory gates and monitoring are specified.
- No universal score threshold is set before pilot evidence and uncertainty analysis. Native-speaker status, degrees, certificates or LLM scores alone do not qualify a person.
- Baseline: zero candidate assessments, zero evidenced qualified personnel and zero calibration runs; no locale approved for source production or release. This is not ISO/EMT/ATA certification or conformity evidence.
- Validator is wired into Documentation Governance; exact-head CI must be checked separately. No people were assessed and no runtime/provider/deployment scope changed.



## Live Chat qualification assessment package — 2026-12-02
- Added LOT-CHAT-QUALIFICATION-ASSESSMENT-001 (EN/FA), machine-readable role/task blueprint and `scripts/check_chat_translation_qualification_assessment.py`; LDR-043 records the proposed assessment design.
- Four separate performance instruments are specified for LSA, SAR, TQE and ADJ, with construct coverage, candidate administration, behaviorally anchored pilot rubric, independent scoring, critical non-compensatory gates, adjudication, fairness and measurement analysis.
- The programme explicitly treats validity, reliability and fairness as evidence claims. No pass mark, minimum sample size or reliability threshold is approved before pilot data and uncertainty analysis.
- The repository is public; secure scored items, answer keys, seeded mutants, candidate responses, private assessor notes and personal dossiers are excluded from public files. A private operational item-bank system has not been selected or created.
- Baseline: blueprint only; no forms administered, secure item bank created, assessor calibration, pilot or measurement study; zero candidates assessed and zero qualified people evidenced; no locale approved. Validator is structural only; exact-head CI must be checked separately.



## Live Chat AI translation engine — LDR-0078

- LOT-CHAT-AI-ENGINE-001 added as a proposed bilingual architecture and benchmark plan.
- OpenAI Responses API is an evaluation candidate only; no provider/model/region/contract is selected.
- Public catalogue snapshot (2026-12-02): GPT-6 Luna, GPT-6.1 Terra/Sol and GPT-6.2 Sol/Astra are benchmark candidates; GPT-4.2 is not listed and remains unverified; GPT-4.1/mini and GPT-4o/mini are marked deprecated.
- Model API access tests: 0; benchmark runs: 0; qualified directions: 0/132; runtime: not implemented; real-customer data processing: not authorized.
- Six fa/tr/ar/en directions are an initial evaluation tranche only. AI-assisted assessment cannot replace qualified human authors, reviewers or adjudicators.
- Structural validator: `scripts/check_chat_ai_translation_engine.py`; structural success is not quality or runtime evidence.




## Live Chat model benchmark protocol — LDR-0079

- LOT-CHAT-MODEL-BENCHMARK-001 added bilingually as a proposed, unexecuted protocol.
- Five public-catalogue candidate IDs remain unbenchmarked; GPT-4.2 remains unverified.
- Fixed 48-case challenge suite is diagnostic only; representative corpus requires a separately justified sampling frame and locale-native source authoring.
- Six initial directions are screening scope only; 0/132 directions qualified.
- No API eligibility tests or benchmark runs; no thresholds/sample size/model/provider selection approved; no production data, runtime, shadow or canary authorized.
- Structural validator: scripts/check_chat_model_benchmark.py; no CI pass or quality evidence claimed.



## Offline benchmark harness — LDR-0080

- LOT-CHAT-BENCHMARK-HARNESS-001 added bilingually with a local-only MockProviderAdapter.
- Synthetic-only fixture: 5 cases covering success, transient retry, non-retryable authentication failure, protected-token rejection and empty-response rejection.
- Offline runner, input JSON Schema, result manifest/JSONL writer, unit tests and structural validator added.
- No external API adapter/network code, live API calls, customer data or semantic translation evaluation.
- Current quality baseline unchanged: 0 benchmark model runs; 0/132 qualified directions; no model/provider selected.
- Exact-head CI must be checked before claiming tests passed.

## Current continuation — P-01→P-10F chain landed on main, repo triage executed (2026-12-23)

- Integration PR #112 (`integration/p01-p10f-landing` from `spike/p10f-operational-readiness-verification`) was merged to `main` as commit `da1e143dc541135f6eb901e8d86a75fb5d6e89c6` under explicit owner delegation recorded in the PR body (2026-12-22). It lands the full prototype chain (13 executable prototypes under `prototypes/`, Node.js + PostgreSQL + Docker Compose with integration tests), the bilingual contract set (domain model/ERD, wallet, payment orchestration, payout, affiliate API capability/wire contracts, chat widget, B2C PRD, provider evaluation, quality attributes, 12-language localization) and the P-10A–P-10F readiness series — 1,407 commits of previously unmerged stacked work.
- Merge-conflict resolution evidence: only `docs/{en,fa}/engineering/decision-register.md` conflicted. The prototype-chain register (containing LDR-045, referenced by this document) was kept as base; main-only records LDR-046…LDR-056 were renumbered to LDR-057…LDR-067 and appended (verified safe: no external references to the old IDs exist on `main` outside the register). Bilingual ID parity verified programmatically: 57 identical record IDs per language. Register version bumped to 2.9.0.
- CI evidence: first CI run on PR #112 failed the `Documentation Governance` gate on a broken local link — `adr-002-atomic-ingress-acceptance-reconciliation.md` referenced `affiliate-g09-a11-adr002-adversarial-review.md`, which the main-branch hardening commits (22c3660b, b45d2c81) linked but never added. The bilingual A11 review document (LOT-AFFILIATE-G09-A11-001 v0.1.0, identical content verified across two source branches) was restored in the same PR; after the fix all 14 check runs were green (deployment-proof, contract, trust-boundaries, recovery, failover, observability, integration, product-composition, independent-lifecycle, outbox/ledger/provider integration jobs) and the merge was executed.
- Repository hygiene executed the same day (triage report LOT-OPS-002 method): 56 superseded chain PRs (#17, #19–#75) were closed with an auditable bilingual superseded-by-#112 comment and their head branches deleted (56/56 succeeded, 0 failures); 30 open formal-research draft PRs were deliberately kept open as active research; tracking issue #113 records the sequential merge plan and the CI-budget concern (~30 formal workflows dominate 6,176 recorded workflow runs). Issues LOT-001, LOT-002 and LOT-004 were closed as completed with linked evidence. Enabling `delete_branch_on_merge` and branch protection requires repository-administration permission not granted to the current fine-grained token (403); both remain open owner actions.
- Verified state after landing: `main` HEAD `da1e143d` passes its checks; remaining remote branches are `main`, the integration branch, one brand PR branch (#95) and the formal-research/docs branches retained for the research track.
- The prototype chain remains synthetic-only evidence: no production system, real partner, real source database, custody, real-money flow or deployment was accessed or performed. P-10B execution, LDR-009 technology ADR and LOT-003 remain the next owner-gated continuations.

## Current continuation — P-10 remediation commit and G09 M3 CI finding (2026-11-30)

- Remediation commit `5897d14597c7da56841110f8bd56862f1cab1c3b` was pushed without force to `spike/p10f-operational-readiness-verification`. It clarifies the P-10B inventory transaction isolation (`REPEATABLE READ READ ONLY` with MVCC-snapshot and concurrent-DDL limitations documented for the DBA), tightens the P-10C C5/C5 freeze/fence and C6 promote rows (source authority during freeze, single authorized delta applier, atomic authority transfer, stale-writer fencing verification), and re-anchors the LOT-OPS-001 header in both languages. Local `git diff --check` passed; `python3 scripts/check_docs.py` passed with 64 bilingual Markdown pairs and 150 local links. Documentation Governance passed on the new exact head in [run 46300439712](https://github.com/tecpey/lottorito-platform/actions/runs/46300439712). PR #74 remains Open/Draft/unmerged on this head.
- G09 M3 CI finding: on PR #76 head `97ce1249`, the historical red check traces to commit `72560c0a`, which deleted the `ApplyProtectedTransition`/`RejectProtectedTransition` definitions while `Next` still referenced them (TLC "Unknown operator"); follow-up commit `97ce1249` restored both definitions, so the current head is semantically intact. A workflow_dispatch rerun ([run 46496949944](https://github.com/tecpey/lottorito-platform/actions/runs/46496949944)) was cancelled by the job's own 20-minute `timeout-minutes` while still inside the first TLC case (`baseline`, expected PASS); no semantic error was reported. All recent G09 M3 workflow runs are cancelled (35) or failed (5) with no recorded success; the M3 model has not yet completed within the 20-minute job budget. Resolving this requires an owner decision between increasing the job budget with measured state-space evidence or reducing the model scope; no change was made to the model or workflow in this repository state.
- P-10B local readiness rehearsal (2026-11-30): an embedded PostgreSQL 19.0 instance (npm `embedded-postgres` 19.0.0-beta.20, darwin-arm64, data dir under `/tmp`, port 55432, persistent=false) was booted with a synthetic `ledger.entries`/`ledger.accounts` seed. The Section 4 metadata-only query template was executed inside a `BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY` transaction: server version, database size, relation catalog (`pg_class` with size/owner estimates), `information_schema.columns` (9 columns), `pg_constraint` (12 constraints) and `pg_extension` all returned successfully against the synthetic catalog. Output is explicitly labeled `synthetic-local-embedded; estimates only; no business rows read`. This validates query syntax and snapshot fencing only; it does NOT constitute P-10B source-inventory execution, which still requires the named source environment and scoped read-only authorization. No real endpoint was contacted.
- No source inventory of a real source, no external database connection, no merge, deployment or production access occurred. P-10B execution remains blocked until a named source environment and scoped read-only authorization exist.

## Previous continuation — P-10F operational readiness and verification framework (2026-11-26)

- P-10F defines a bilingual, source-neutral assurance framework on branch spike/p10f-operational-readiness-verification, stacked on P-10E head 33274ea5b8e48d861167d27474b074b4d206738c. It separates design, implementation, automated test, environment, production operational and independent-assurance evidence; defines control maturity states, evidence records, cross-framework mapping, G0–G6 release gates, high-risk domain acceptance, exceptions, RACI and post-release observation.
- No implementation, production control, release gate, compliance claim or certification is asserted. No production system, customer/player/payment data, credentials, deployment pipeline or live operational evidence was accessed. No tests, scans, deploys, migrations or production actions were run.
- P-10A–P-10E remain at their previously recorded evidence boundaries. P-10F defines how future claims are to be verified; it does not close prior implementation blockers or authorize production release.

## Current continuation — P-10E reliability and disaster recovery architecture (2026-11-26)

- P-10E adds a bilingual, source-neutral reliability/resilience/DR design baseline on branch spike/p10e-reliability-dr-architecture, stacked directly on P-10D PR #72 head f183e8838474ffc53fee448044e1fc0dab48f5d6. It defines business-owned RTO/RPO (all values TBD), data authority/recoverability, backup protection, PostgreSQL PITR/WAL, Redis/queue durability, cross-system consistency, financial recovery fencing, tenant-scoped restore, failover/failback, SLI/SLO, capacity, DR exercises and acceptance evidence.
- Design-only: no live backup, production topology, database/Redis/queue/object/KMS configuration, restore, failover, DR exercise or production data was inspected or accessed. No RTO/RPO is approved; no vendor/topology is selected; no merge, deployment or production operation is authorized.
- P-10B remains an unexecuted source-inventory protocol; P-10C remains source-neutral migration architecture; P-10D remains source-neutral security/governance design. P-10E does not approve financial recovery or migration.

## Current continuation — P-10D security and governance architecture (2026-11-26)

- P-10D bilingual source-neutral security/governance architecture is added on branch spike/p10d-security-governance. It defines Zero Trust, scoped RBAC/ABAC/object authorization, tenant isolation across all data planes, RLS/role/pool controls, human and workload identities, secrets/key lifecycle, audit, privacy, threat modeling, verification gates and incident governance.
- P-10B remains an unexecuted read-only inventory protocol; no source endpoint or database was accessed. P-10C remains a source-neutral migration framework. No production system, credentials or personal data were inspected.
- No authentication/authorization/RLS/KMS implementation, production access, DDL/DML, migration, penetration test, legal review, certification, merge or deployment was performed.
- Jurisdiction, legal applicability, provider contracts, KMS vendor, deployed IAM/RLS, data classification and operational control owners remain unverified. These are explicit implementation blockers, not assumptions.

## Current continuation — P-10C migration architecture framework (2026-11-26)

- P-10A baseline remains in PR #69 and P-10B read-only inventory protocol remains in PR #70; both are Open/Draft/unmerged. P-10B is still a protocol only: no source endpoint or database was accessed, and no inventory execution is claimed.
- P-10C is added in this branch as a bilingual, source-neutral migration architecture framework. It defines candidate migration patterns, single-writer coexistence, expand/backfill/validate/cutover/contract, idempotent resumable backfill, financial reconciliation, fencing, state-dependent rollback/forward-fix, security controls and source-specific approval gates.
- No source/target technology, production schema, RPO/RTO, volume, downtime target, dual-write, CDC implementation or accounting policy is selected. No production access, DDL/DML, backfill, replication, merge or deployment was performed.
- P-10C does not remove the P-10B execution gate. A named environment and explicit owner-approved scoped read-only authorization are still required before inventory execution. A source-specific migration plan remains blocked until P-10B evidence and owner adjudication exist.


## Current continuation — P-10A verified baseline (2026-11-26)

- Default branch `main` latest observed commit: [94999b9](https://github.com/tecpey/lottorito-platform/commit/94999b9890581f56995c1e7050f02974522f0871). This is not the integration candidate.
- PR #67 remains Open/Draft/unmerged; its candidate branch `integration/p03d-p04-p08-candidate` is at `c7f9ffa1f499fbd34d260b2aa6d3122d32e1ac7f`.
- PR #68 remains Open/Draft/unmerged and is stacked on PR #67. Its exact current head is `cd3ce2862868ac340e65562e5146449663a1fb16`; GitHub reported it mergeable, but no merge is authorized. Ten relevant workflows passed on this exact head: P-02, P-03C/P-03D, P-04, P-05, P-05C, P-06, P-07B, P-08, P-09 and Documentation Governance. See [P-10A evidence matrix](prototypes/p10a-production-readiness-baseline.md).
- P-10 work is on `spike/p10-production-migration-readiness`, created from the exact PR #68 head to preserve the stacked ancestry. P-10A's bilingual repository-baseline report is added; P-10B is not a production-data exercise until a named source environment, read-only authorization and data-minimization controls are explicitly approved.
- Existing governance workstreams are reused: [LOT-011 SRE/operational readiness (#14)](https://github.com/tecpey/lottorito-platform/issues/14) and [LOT-009 threat model/data governance (#12)](https://github.com/tecpey/lottorito-platform/issues/12). No duplicate issue was created.
- P-01 remains partial/inconclusive; P-02–P-09 evidence is synthetic. There is no verified production application, physical production schema, provider integration, production secret/key system, production RPO/RTO, or production deployment. Historical `shared` ownership is unresolved and must not be automatically mapped to Affiliate or Lottery.
- No PR has been merged, no default-branch change was made, no production data was accessed, and no migration or deployment was executed.

## Next sequence — P-10
1. P-10B: define and approve one named source-environment inventory protocol; start read-only, minimize evidence and classify tenant/product/legacy ambiguity without copying row-level sensitive data into Git or CI.
2. P-10C: design a staged migration and compatibility plan only after inventory and owner adjudication; include deterministic/idempotent backfill, financial reconciliation, lock/replication budgets, cutover and forward-fix/restore strategy.
3. P-10D: close production trust-boundary, workload identity, RLS/BYPASSRLS, secret/key, retention and audit gaps with security/privacy/legal review.
4. P-10E: define workload profiles and propose SLO/RPO/RTO; validate backup, restore, alerting and incident runbooks. Numeric targets require accountable approval and measured evidence.
5. P-10F: perform a controlled non-production rehearsal and produce a residual-risk register and owner-reviewed Go/No-Go evidence bundle.
6. Reconcile the stacked PR chain (#67 → #68 → P-10) without retargeting or merging until dependencies, review and exact-head CI are verified.





## Current continuation — P-10B protocol ready; source access not authorized (2026-11-26)

- P-10A repository baseline is maintained in [PR #69](https://github.com/tecpey/lottorito-platform/pull/69), Open/Draft/unmerged, stacked on PR #68. Its exact-head Documentation Governance passed in [run 45868466680](https://github.com/tecpey/lottorito-platform/actions/runs/45868466680): 59 bilingual pairs and 140 local links.
- P-10B's read-only source/legacy inventory protocol is maintained in [PR #70](https://github.com/tecpey/lottorito-platform/pull/70), Open/Draft/unmerged, stacked on the P-10A branch. It defines source authorization, metadata-only PostgreSQL catalog queries, lineage/ambiguity registers, financial/event inventory and stop conditions. The SQL is a template only and has not been executed against any source.
- Documentation Governance passed on the initial exact PR #70 head in [run 45868720755](https://github.com/tecpey/lottorito-platform/actions/runs/45868720755): 60 bilingual pairs and 142 local links. Re-fetch the live PR head and CI after any subsequent commit.
- No source endpoint, production database, partner sandbox, credential, row-level data or production export was accessed. P-10B execution remains blocked until the owner names a source environment and explicitly authorizes a scoped read-only inventory with an accountable owner/DBA and approved evidence handling.
- No DDL/DML, backfill, data repair, merge, default-branch update or deployment occurred. Legacy `shared` and other ambiguous identities remain unresolved and quarantined; no automatic mapping is permitted.

## Next action — P-10B execution gate
Obtain one named source environment and explicit owner-approved read-only authorization. If unavailable, keep P-10B at protocol readiness and continue only with source-neutral migration design questions; do not invent a source schema or fabricate inventory evidence.


## P-08 validation — 2026-11-25

- P-08 is open as Draft PR [#59](https://github.com/tecpey/lottorito-platform/pull/59) on `spike/p08-deployment-health-rollback`, stacked on P-07C PR #58. Its base is `7d349789ae8e57225dd67eaa8685685e71577fb8`; neither PR #58 nor #59 is merged.
- Current implementation and test commit: `ac85d7389f5638c80d3ec4db582bb0d4d15eb0ee`. Artifact-store ownership refactors in `bb6347b1ad078283beac12d1eee28480cccb749a` and `08f9ec4f2956954302d3a46f8df118280e41ba39` were reviewed.
- Integration on that commit passed in [run 45603600162](https://github.com/tecpey/lottorito-platform/actions/runs/45603600162): Python compile, deterministic byte-for-byte double-build and 48/48 tests, with zero failures and zero skips. Documentation Governance also passed in [run 45603600069](https://github.com/tecpey/lottorito-platform/actions/runs/45603600069).
- Production-denial coverage now explicitly exercises all four state-changing operations: promotion, rollback, rollback-target retirement and schema migration. Each must be rejected while release pointers, schema, traffic/worker activation and audit remain unchanged.
- Both independent builds produced the same SHA-256: `f02fe8ad957ab9cf6b19c64d7f57cdac66edc86744b01dd9c5c2384c3c1c076c`. The Persian/English scope, acceptance criteria (including P08-15) and limitations were reviewed for semantic parity.
- This result validates only the synthetic P-08 fixture. The artifact store and deployment state are in-memory; provenance is unsigned; migration and financial fingerprint are not real. No production technology is selected, and no merge or deployment has occurred. PR #59 remains Draft/open because it depends on P-07C.

## P-07C initial validation — 2026-11-25

- P-07C is open as Draft PR [#58](https://github.com/tecpey/lottorito-platform/pull/58), stacked on P-07B PR #57. It is not merged.
- Exact validated P-07C head: `f488f34c69af115ca1b4ed23e799a25732ccafb7`.
- P-07C Integration [run 45571477383](https://github.com/tecpey/lottorito-platform/actions/runs/45571477383) passed; all 41 tests passed, including registry JSON and Python syntax validation.
- Documentation Governance [run 45571477357](https://github.com/tecpey/lottorito-platform/actions/runs/45571477357) passed on the same PR head.
- The fixture proves independent tenant-level product toggles without sibling/shared-service state changes; preservation of records and ledger counters; product/tenant configuration namespaces and secret-reference-only handling; product-owned logical migration boundaries; expand/contract gating against active and rollback releases; provenance field consistency; compare-and-swap release promotion; independent rollback; staging-only controls; and metadata-only white-label traceability.
- These are synthetic in-memory state transitions. No real database migration, deployment, secret manager, signed provenance verification, production rollback, RLS or immutable audit is proven.
- **Default-branch correction:** commit [52c672e](https://github.com/tecpey/lottorito-platform/commit/52c672e6e4b3d6b8faae709218c5d247a935d7d8) accidentally added the P-07C lifecycle source file to the default branch because the target branch argument was omitted. Follow-up commit [94999b9](https://github.com/tecpey/lottorito-platform/commit/94999b9890581f56995c1e7050f02974522f0871) removed that file. The current default-branch head is `94999b9890581f56995c1e7050f02974522f0871`; its repository tree was checked and the P-07C source file is absent. Both commits remain in Git history. No other file was changed by this correction, and no merge or deployment occurred.
- No production architecture, physical database topology or release vendor is approved.

## P-07B initial validation — 2026-11-25

- P-07B is open as Draft PR [#57](https://github.com/tecpey/lottorito-platform/pull/57), stacked on P-07A PR #56. It is not merged.
- Exact validated P-07B head: `42083a21b8d9df3b125dee30e141e298adb15158`.
- P-07B Integration [run 45570485750](https://github.com/tecpey/lottorito-platform/actions/runs/45570055150) passed on the exact PR head; registry JSON validation, Python syntax validation and all 33 tests passed. Push validation [run 45570037120](https://github.com/tecpey/lottorito-platform/actions/runs/45570037120) also passed.
- Documentation Governance [run 45570485718](https://github.com/tecpey/lottorito-platform/actions/runs/45570055148) passed on the same PR head.
- The fixture proves explicit operation-level ownership and grants for shared Identity, Tenant, Finance, Notifications and Audit capabilities; product-owned resource isolation; independent service-to-tenant scope and product entitlement checks; deny-by-default/fail-closed decisions; authenticated producer/source binding; explicit consumer contracts; CloudEvents profile and dataschema checks; event classification; sensitive-key/extension rejection; and audit redaction.
- The cross-product Affiliate-to-Lottery event is test-only and synthetic. No production integration is approved. Static service tokens, JSON registries, local PDP/PEP functions and an in-memory audit list are not production controls.
- No cryptographic identity, OAuth/OIDC, AuthZEN protocol, event broker, delivery/replay guarantees, database/RLS, real tenant isolation, immutable audit, merge or deployment is proven/performed.

## P-07A initial validation — 2026-11-25

- P-07A is open as Draft PR [#56](https://github.com/tecpey/lottorito-platform/pull/56), stacked on P-06 PR #55. It is not merged. PR #55 and the preceding P-04/P-05 chain remain unmerged.
- Exact validated P-07A head: `3932c1fa44fed1a5f48e1a10805bb7527b0c533b`.
- P-07A Integration [run 45569616972](https://github.com/tecpey/lottorito-platform/actions/runs/45569336694) passed on that exact PR head. Python syntax validation passed and all 11 tests passed.
- Documentation Governance [run 45569616782](https://github.com/tecpey/lottorito-platform/actions/runs/45569336699) also passed on the same PR head.
- The synthetic fixture independently built and launched Affiliate & Agent and Lottery artifacts in fresh processes. Each artifact contained only the selected product entrypoint, the synthetic shared-platform port, its manifest and runner. Negative tests rejected direct, package-qualified, relative and dynamic sibling imports; manifests rejected product dependencies; stale/non-empty output directories were rejected; synthetic audit attribution remained product-scoped.
- This proves only the P-07A composition/build/runtime fixture. It does not prove actual Affiliate referral/commission journeys, Lottery ticket/draw/prize workflows, shared-capability authorization, tenant RLS, event contracts, product disablement, independent migrations/deployments or production readiness. Shared identity/tenant/audit ports are synthetic stubs.
- At the time of the initial P-07A validation snapshot, P-07B and P-07C had not yet been implemented; the later P-07B and P-07C validation sections above supersede that historical statement.
- No merge, deployment, production data, real credentials or real funds were used. No production architecture or microservice/database topology is approved.

## Final P-06 validation update — 2026-11-25

- P-06 PR #55 remains open, Draft and unmerged, stacked on P-05C PR #54. P-05C #54, P-05B #53, P-05A #52 and P-04 #51 remain open Draft/unmerged.
- P-06 PR Integration [run 45535315659](https://github.com/tecpey/lottorito-platform/actions/runs/45535315659) and Documentation Governance [run 45535315503](https://github.com/tecpey/lottorito-platform/actions/runs/45535315503) passed on PR head 9f30a2966ce77aca8a7df6acf8e803733bd723dd.
- The run posted a real synthetic P-02 balanced journal and linked it through nine spans from partner ingress to reconciliation. It generated 500 unique synthetic tenant references while retaining four bounded metric series.
- Secret/PII canary absence, sensitive-baggage filtering, CR/LF event-name normalization, tenant RLS, audited forensic mapping access, least privilege, append-only audit, metric cardinality and alert owner/severity/runbook assertions all passed.
- An earlier harness assertion compared PostgreSQL boolean text false with psql display f; the comparison was corrected. The final PR-head integration passed.
- This remains a policy/schema fixture, not application-wide OpenTelemetry SDK/Collector integration or production telemetry authorization. No production retention, encryption, residency, sampling, alert delivery, legal/privacy approval or production readiness is implied. Telemetry is not the ledger.
- No merge, deployment, production data, live credentials or real funds were used.



## Latest continuation update — 2026-11-25 (P-06)

- P-06 is Draft PR #55, stacked on P-05C PR #54. It remains open and unmerged. P-05C #54, P-05B #53, P-05A #52 and P-04 #51 remain open Draft/unmerged.
- P-06 reuses the existing P-02 ledger schema and posts one real synthetic balanced journal under Tenant A's runtime role. Nine linked W3C Trace Context-compatible spans correlate partner ingress, authentication, inbox, attribution, commission, outbox, worker, ledger and reconciliation.
- The experiment adds HMAC-derived opaque references, tenant-scoped RLS for spans/logs, audited forensic access to raw correlation mapping, append-only privileged audit, secret/PII canary scans, CR/LF log-injection normalization, sensitive-baggage rejection, bounded metrics across 500 synthetic tenants, and alert owner/severity/runbook checks.
- Initial P-06 CI exposed a harness assertion bug: PostgreSQL boolean-to-text output is "false", not the psql display form "f". The assertion was corrected. Latest PR Integration and Documentation Governance must pass on the final documentation head before the phase is closed.
- The harness does not integrate an OpenTelemetry SDK/Collector and does not prove production retention, encryption, residency, sampling, alert delivery, legal/privacy compliance or production authorization. Telemetry is not the ledger.
- No production data, real credentials, real funds, merge or deployment are involved. No production instrumentation or vendor is approved.



## Final P-05C validation update — 2026-11-25

- P-05C PR #54 remains open, Draft and unmerged, stacked on P-05B PR #53. P-05B #53, P-05A #52 and P-04 #51 also remain open Draft/unmerged.
- P-05C PR Integration [run 45533992674](https://github.com/tecpey/lottorito-platform/actions/runs/45533992674), P-05B regression Integration [run 45533992779](https://github.com/tecpey/lottorito-platform/actions/runs/45533992779), and Documentation Governance [run 45533992863](https://github.com/tecpey/lottorito-platform/actions/runs/45533992863) passed on PR head 194c565c1471474a1d908efb3dfda89035d9d4cc.
- P-05C proved two actual divergent timelines. pg_rewind copied 35 MB during failover rejoin and 67 MB during controlled failback. Both intentionally unreplicated synthetic tails were absent after the receiving node was promoted; final epoch 4 and active writer node A were confirmed on both nodes.
- P-05C still does not prove production fencing, quorum behavior, network-partition safety, watchdog, regional failover, or RPO/RTO. Its process stop is local CI simulation and its epoch/lease authority is a replicated database row, not an independent consensus-backed DCS. RPO/RTO remain TBD.
- No merge, deployment, production data, live credentials or real funds were used. PRs remain Draft until the owner explicitly approves any next action.



## Latest continuation update — 2026-11-25 (P-05C execution)

- P-05C remains Draft PR #54, stacked on P-05B PR #53; it is open and unmerged. PR #53 is stacked on #52; #52 is stacked on #51. No PR in this recovery chain has been merged.
- The P-05C executable integration passed on branch-push [run 45533778752](https://github.com/tecpey/lottorito-platform/actions/runs/45533778752) at code head 4884a3c38d2da8ea9ab9961dc095eb0ddd469f4d.
- The test ran two PostgreSQL 18.7 clusters, physical streaming replication, promotion refusal while the old primary was alive, local process fencing, epoch 1→2, stale-writer rejection, expired-lease rejection and a concurrent epoch-3 compare-and-swap with exactly one winner.
- The first real pg_rewind copied 35 MB and rejoined the former primary as a read-only standby; the intentionally unreplicated first tail was absent.
- Controlled failback created a second intentionally unreplicated tail, promoted the returning node, and performed a second real pg_rewind that copied 67 MB. The second tail was absent, the failback marker was present, and epoch 4/active writer node A was confirmed on both nodes.
- The PR-head Integration and Documentation Governance for the latest documentation commit are still required before calling P-05C closed. The experiment is not production fencing: process stop is local CI simulation, and the epoch row is not an independent quorum-backed DCS. Both intentionally unreplicated tails demonstrate asynchronous replication loss exposure; RPO/RTO remain TBD.
- No production data, real credentials, real funds, cloud resources, merge or deployment were involved. No HA vendor, topology or production readiness is approved.



## Latest continuation update — 2026-11-25 (P-05C)

- P-05C is open as Draft PR #54, stacked on P-05B PR #53. It remains unmerged. P-05B #53, P-05A #52 and P-04 #51 remain open Draft/unmerged.
- The new synthetic experiment creates two PostgreSQL 18.7 clusters and tests physical streaming replication, promotion refusal while the old primary is alive, local process fencing, epoch/lease write rejection, concurrent compare-and-swap promotion claims, pg_rewind, and a controlled switchover back.
- The fixture intentionally commits one synthetic event on the old primary while the standby is disconnected, then fails over without that event. Its absence is expected and demonstrates the asynchronous replication loss window; it is not a zero-RPO assertion.
- P-05C is explicitly not a production fencing proof: the process stop is local CI simulation, and the epoch/lease state is replicated PostgreSQL application data rather than an independent quorum-backed DCS. A partitioned old primary could still accept local writes without external fencing.
- CI validation is pending on the latest P-05C head. No production data, live credentials, funds, cloud resources, merge or deployment are involved. RPO/RTO remain TBD.
- P-05C pass criteria include one writable node, stale-writer and expired-lease rejection, exactly one concurrent epoch claimant, rewind/rejoin of the former primary, controlled failback and a final single-writer topology. Any failure will be diagnosed and corrected before the phase is called complete.



## Latest continuation update — 2026-11-25 (P-05A negative recovery + P-05B)
- The positive PITR path now waits until `pg_is_in_recovery()` returns `false` before writable financial/RLS assertions. This fixes a CI race where `pg_ctl` readiness occurred while PostgreSQL still accepted only read-only recovery connections; that earlier run was not counted as an RLS pass. The missing-WAL test now also rejects any writable startup before the requested target.

- P-05B remains Draft PR #53, open and unmerged, stacked on P-05A PR #52; P-05A remains Draft/open/unmerged on P-04 PR #51. The validated executable-code head for the combined recovery tests is 146a9bc635e3b03db568c423fb0958b62bc31c7b. Re-fetch PR metadata for the current documentation head before relying on it.
- Final combined P-05A/P-05B Integration [run 45532825694](https://github.com/tecpey/lottorito-platform/actions/runs/45532825694) and Documentation Governance [run 45532825916](https://github.com/tecpey/lottorito-platform/actions/runs/45532825916) passed on executable-code head 146a9bc635e3b03db568c423fb0958b62bc31c7b.
- P-05A positive PITR, PostgreSQL 18.7 base-backup manifest verification/tamper rejection, named restore point, pre/post-target assertions, tenant RLS and synthetic ledger/source reconciliation passed.
- P-05A negative drills passed: an incomplete restore staging directory was rejected by pg_verifybackup and PostgreSQL startup; the exact target WAL segment was removed from isolated archive and base-backup copies, and the recovery server did not become ready at the requested target. The absent segment was found in the recovery log. This is a synthetic incomplete-staging/missing-WAL drill, not a live production restore interruption.
- P-05B recovered a 4,409-byte synthetic object and matched SHA-256 2db4a9b021abba0ce01480ceda665284f023310ce909c0b0b9bcb084f771eaca to the restored PostgreSQL reference. Missing key, corrupted ciphertext and corrupted wrapped DEK failed closed. Ordered replay, duplicate collapse, sequence-gap blocking, atomic rollback/retry, exactly two balanced effects, no-op replay, source-to-ledger reconciliation and tenant isolation passed.
- Still unproven: production KMS/HSM and key custody/rotation, external object-store/broker/provider recovery, immutable/off-site retention, regional recovery, high-concurrency behavior, RPO/RTO, and P-05C failover/writer fencing/failback. RPO/RTO remain TBD; no production data, live secrets, real funds, merge or deployment was used.
- Next proposed experiment: P-05C, with explicit writer-epoch fencing, lease expiry, stale-writer rejection, split-brain fault injection, controlled promotion and failback. It must remain synthetic and must not define production RPO/RTO or vendor choices without owner/domain approval.
- This update supersedes earlier P-04/P-05 continuation statements below where they conflict; older entries remain historical snapshots. Do not merge or deploy without explicit owner approval.



## Continuation update — 2026-11-25

- P-04 PR #51 remains open, Draft and unmerged; head d143c213a4c3cedcf64fcbe2edb17f21ad2b3a85. Integration run [45523886859](https://github.com/tecpey/lottorito-platform/actions/runs/45523886859) and Documentation Governance run [45523886920](https://github.com/tecpey/lottorito-platform/actions/runs/45523886920) passed.
- P-05A PR #52 is open, Draft and unmerged, stacked on P-04; head f2303a647aefd5bd8d48ba9d2e1830c881f60041. Integration run [45524388676](https://github.com/tecpey/lottorito-platform/actions/runs/45524388676) and Documentation Governance run [45524388734](https://github.com/tecpey/lottorito-platform/actions/runs/45524388734) passed.
- P-05A used a disposable PostgreSQL 18.7 container. The run verified physical base backup, pg_verifybackup, rejection of a tampered manifest, archived WAL, named PITR with pre/post-target assertions, tenant RLS read/write isolation and synthetic journal/source reconciliation. Observed CI backup+verification time was 12–13 seconds (latest final-head run: 13 seconds) and restore startup was 1 second; these are not production RPO/RTO targets.
- P-05A does not yet test missing-WAL/interrupted-restore negative drills, object-byte/key recovery, event replay, regional recovery, failover, split-brain fencing or failback. P-05B/P-05C remain not run. RPO/RTO remain TBD; no production data, credentials, funds, deployment or merge was involved.
- Earlier project-status entries below are dated historical snapshots; this continuation update supersedes their P-04/P-05 status statements where they conflict. Re-fetch live PR/run metadata before any merge decision.

## Continuation update — 2026-11-25 (P-05B)

- P-05B PR #53 is open, Draft and unmerged; it is stacked on P-05A PR #52. The branch contains further bilingual evidence/status-only commits after the executable-code test head; fetch live PR/branch metadata for the current SHA. The current validated branch head is `e4820884194ecf1ab3acd539d77145904f14ab73`; combined P-05A+P-05B Integration [45526975173](https://github.com/tecpey/lottorito-platform/actions/runs/45526975173) and Documentation Governance [45526975222](https://github.com/tecpey/lottorito-platform/actions/runs/45526975222) passed on that head.
- Combined P-05A/P-05B Integration (PR) [45526975173](https://github.com/tecpey/lottorito-platform/actions/runs/45526975173) and Documentation Governance [45526975222](https://github.com/tecpey/lottorito-platform/actions/runs/45526975222) are the latest successful validations on the tested branch head.
- The combined disposable CI job first reran P-05A PostgreSQL 18.7 base backup, manifest verification, named PITR, RLS and financial assertions, then ran P-05B against the restored database. Object restore recovered 4,409 bytes and matched SHA-256 `2db4a9b021abba0ce01480ceda665284f023310ce909c0b0b9bcb084f771eaca` to the database reference. Missing key, corrupt ciphertext and corrupt wrapped DEK were rejected; tenant object isolation passed.
- Event replay delivered sequence 2 before 1, tested a sequence gap, duplicate source-event delivery and duplicate economic-effect identity, injected a transaction failure before commit, verified rollback of journal/inbox/cursor, retried exactly two balanced effects, reconciled source totals to ledger cash, proved a subsequent replay was a no-op and denied cross-tenant inbox access/write.
- P-05A missing-WAL/interrupted-restore negative drills remain open. Live KMS/HSM, production key custody/rotation, external object-store/broker/provider recovery, regional recovery and P-05C failover/fencing/failback remain untested. RPO/RTO remain TBD. No production data, live credentials, provider, real funds, merge or deployment was involved.
- This update supersedes earlier P-05 status statements below where they conflict; older entries remain dated historical snapshots. Re-fetch live PR/run metadata before any merge decision.

- Repository: tecpey/lottorito-platform; default branch main; public visibility by owner decision.
- Current engineering stack: P-01 PR #45 → P-02 PR #46 → P-03 PR #50 → P-04 PR #51. All remain open Draft/unmerged. P-01 run [45425284220](https://github.com/tecpey/lottorito-platform/actions/runs/45425284220) passed 40 tests; P-02 run [45466918625](https://github.com/tecpey/lottorito-platform/actions/runs/45466918625) passed 25; P-03 run [45469172124](https://github.com/tecpey/lottorito-platform/actions/runs/45469172124) passed 10. P-04 integration run [45471750215](https://github.com/tecpey/lottorito-platform/actions/runs/45471750215) passed 7 tests (0 failed, 0 skipped) on head 15c536e5be2f61b1805191f5977a46b17eaf1971; push-triggered duplicate run [45471737779](https://github.com/tecpey/lottorito-platform/actions/runs/45471737779) also passed. Documentation Governance run [45471750133](https://github.com/tecpey/lottorito-platform/actions/runs/45471750133) passed on the same head. PR #51 is stacked on #50. PRs #48/#49 remain separate P-01 export/pool candidates requiring ancestry and CI reconciliation before integration. Re-fetch live PR metadata before merge planning.
- PR #25 is six commits behind the latest PR #24 head; PR #27–#35 inherit that stale upstream ancestry. PR #28 adds unified B2B2C, IAM and dashboard proposals; PR #29 adds LOT-WALLET-001; PR #30 adds LOT-PAYMENT-001; PR #31 adds LOT-PAYOUT-001; PR #32 adds LOT-B2C-PRD-001; PR #33 adds LOT-API-PLATFORM-001 on top of #32; PR #34 adds LOT-AFFILIATE-API-001 on top of #33; PR #35 adds LOT-CUSTOMER-PILOT-001 on top of #34 and clarifies the owner-directed RaidenBet scope as Advanced Affiliate & Agent plus Live Chat Widget only. Synchronize the upstream stack and rerun CI before merge consideration. Always read live PR metadata; this is a dated status snapshot.
- No production runtime application, production physical schema/migration, provider integration, sandbox certification, commission calculation, real-money financial posting/payout, penetration test or production deployment is verified. P-01/P-02/P-03 are synthetic experiments with only the specific CI evidence listed below; they are not production capabilities. P-04 remains unverified pending CI.
- Added scripts/check_docs.py and .github/workflows/docs-governance.yml for bilingual path/ID and local-link structure checks. The first run correctly exposed that the two language indexes use EN/FA-qualified IDs; normalization was added. The Documentation Governance workflow then passed on PR head 78e47168e67b14ccc2be9df7ceae79fbf56eb59e (run 45345429559). This validates structure and local links only, not semantic translation parity.
- The Documentation Governance workflow passed on PR head 71b527be77f8df03cb179c378a020c58716c4e7c (run 45347911477): 21 bilingual Markdown pairs and 47 local links checked, including title and version/status metadata checks. This is structural validation only; semantic translation parity still requires human review.

## Documentation baseline
The branch docs/agent-ready-foundation-v1 contains proposed bilingual references:
- LOT-AGENT-001: low-context agent operating manual.
- LOT-ADR-REG-001: decision authority and unresolved-decision register.
- LOT-LOTTERY-001 and LOT-LOTINT-001: Lottery discovery PRD and provider-neutral lifecycle contract.
- LOT-DOM-001, LOT-TEN-001 and LOT-EVENT-001: proposed domain model, tenant isolation and canonical event contract.
- LOT-FIN-POST-001: proposed financial posting, account ownership, balance semantics and reconciliation.
- LOT-SEC-TM-001: proposed system threat model and minimum security verification matrix.
- LOT-API-001: proposed resource, authorization, error, pagination, idempotency and webhook conventions.
- LOT-TECH-ADR-001: proposed technology, deployment, reliability, observability and data-lifecycle decision framework; no stack/provider approved.
- LOT-QA-001: proposed measurable quality scenarios, cross-cutting invariants, evidence strategy and release gates; numeric thresholds remain TBD.
- LOT-PROT-001: proposed eight-prototype experiment plan with pass/fail criteria and evidence templates; no prototype execution is verified.
- LOT-I18N-001: owner-directed 12-language launch target (ten-language shortlist proposed) with equal product/content/support quality gates; no locale implementation is verified.
- LOT-COMMS-001: proposed multilingual live-chat and customer-communications architecture; no provider/runtime is verified.
- LOT-GROWTH-001: proposed multilingual content, SEO/GEO/AEO and channel-automation workflow; no publishing integration is verified.
- LOT-NOTIF-001: proposed policy-gated smart-notification architecture; no notification runtime/provider is verified. TecPey notification source was inspected as a reference: policy-only creation, transactional outbox, replay protection and runtime copy safety are useful patterns; its in-app-only, fa/en, single-tenant pilot and delivered-only frequency counter are not Lottorito-ready.
- LOT-PROVIDER-EVAL-001: proposed cross-product provider evaluation, evidence, RFI, hard-gate, controlled-test and approval standard; no provider is selected or approved by it.

The finance, security, API and technology/deployment references are proposals, not approved policies or implemented controls. LOT-TECH-ADR-001 compares architecture, database, queues/workflows, hosting, observability, recovery, security and data-residency decision criteria. No technology vendor or stack is approved by that document.

- **LOT-PLATFORM-001:** proposed unified B2B2C architecture covering the first-party B2C tenant, operator, white-label, affiliate/agent, role dashboards, wallet/ledger, deposits/withdrawals, payment adapters, chat/widget, security and work packages; none is verified as implemented runtime.

- **LOT-IAM-TENANT-001:** proposed tenant/identity/membership/authorization contract with 17 sections, role/workspace access matrix, lifecycle, isolation invariants and 12 threat-test scenarios; not an implemented IAM or tenant-isolation service.

- **LOT-DASH-001:** proposed role-based workspace blueprint with 12 sections, detailed Platform/Tenant/White-Label/Affiliate/Support/Finance/Compliance/B2C experiences, KPI governance and 12 acceptance tests; no dashboard implementation claimed.
- **LOT-WALLET-001:** proposed wallet-domain contract covering ownership/classes, typed units, balance projections, holds, transfers, ledger boundaries, authorization and 15 adversarial acceptance scenarios; it does not approve custody, stored value, payments, transfers, withdrawals or any wallet runtime.
- **LOT-PAYMENT-001:** proposed provider-neutral payment orchestration contract covering intents/attempts, merchant and tenant isolation, adapters, webhook trust, idempotency, routing, refunds, settlement and reconciliation; no provider, merchant account, licence, payment runtime or real-money flow is approved.
- **LOT-PAYOUT-001:** proposed disbursement contract separating customer withdrawals, Affiliate/Agent commission payouts, Lottery prize disbursements and treasury movements; covers beneficiary verification, reservations, maker-checker, provider execution, ambiguous outcomes, returns and reconciliation; no custody, banking, payout runtime or real-money disbursement is approved.
- **LOT-B2C-PRD-001:** proposed product requirements for the dedicated first-party B2C tenant, consuming approved shared modules through common contracts; covers customer journeys, entitlement/jurisdiction gates, wallet, payment, payout, chat, support, notifications, localization, privacy, accessibility and 20 acceptance scenarios. No B2C app launch or runtime is claimed.
- **LOT-API-PLATFORM-001:** proposed API platform and developer-experience contract extending LOT-API-001/LOT-EVENT-001 with control/data planes, app/client registration, entitlement catalog, credential lifecycle, webhook subscriptions, SDK generation, Developer Portal, isolated sandbox, metering/quotas and lifecycle governance. No API gateway, portal, SDK, sandbox or production API access is claimed.
- **LOT-CUSTOMER-PILOT-001:** owner-directed RaidenBet initial-customer scope and proposed delivery/acceptance plan for Advanced Affiliate & Agent plus Live Chat Widget; it defines customer review before controlled API connection and does not verify a contract, customer API, sandbox, implementation or production approval.
- **LOT-AFFILIATE-API-001:** proposed provider-neutral Affiliate & Agent API capability inventory for programs, memberships, hierarchy, campaigns, referral links, attribution, partner event intake, commission statements and reporting. Financial mutations remain in wallet/ledger/payment/payout domains; no partner, commercial formula, endpoint or integration is approved.

## Owner-directed initial customer scope

- **RaidenBet is the initial customer** for exactly two modules: Advanced Affiliate & Agent and Live Chat Widget. This owner clarification supersedes the historical LDR-014 wording that described RaidenBet only as a possible Affiliate partner; current authority is LDR-045.
- The customer receives only the two approved modules, not the whole Lottorito platform or Lottery/Casino/Sportsbook/E-Gaming. The customer's existing script remains customer-controlled and is intended to connect through a controlled, versioned API after its support/technical team reviews and explicitly approves the handoff contract.
- LOT-CUSTOMER-PILOT-001 records the proposed customer review, API/widget handoff, sandbox, acceptance and production gates. The customer API, legal entity, jurisdiction, sandbox, credentials, commercial contract and technical compatibility are not yet verified. No database/source-code access is assumed.
- This is an owner-directed scope and planning baseline, not evidence of signed commercial terms, implementation, customer acceptance or production authorization.

## Current executable experiment
- PR #36, [P-01 Tenant Isolation](https://github.com/tecpey/lottorito-platform/pull/36), is an open Draft stacked directly on PR #35. Branch: spike/p01-tenant-isolation. Re-fetch the live PR head before relying on a SHA.
- A disposable Node.js HTTP + PostgreSQL RLS slice exists with synthetic tenants, server-resolved test principals, transaction-local tenant context, a least-privilege runtime role, and integration tests for spoofing, cross-tenant object access and pooled-connection reuse.
- Candidate versions are Node.js 26.13.0, PostgreSQL 18.7 and node-postgres 8.23.1. They remain experiment inputs, not accepted technology decisions.
- GitHub Actions run [45412556456](https://github.com/tecpey/lottorito-platform/actions/runs/45412556456) passed on Node.js 26.13.0 + PostgreSQL 18.7 with committed npm lockfile and SHA-pinned Actions: 20 tests passed, 0 failed, 0 skipped on code head `f53caa4e801c9eeed94dfe706e03c6dfcf02a660`. In addition to HTTP/RLS and async outbox/dispatcher/Ed25519 job tests, the slice compares per-tenant LOGIN roles bound to PostgreSQL session_user across records, membership and jobs; GUC spoofing, cross-role SET ROLE/SET SESSION AUTHORIZATION, identity-map reads and cross-tenant writes are denied in that variant. The SECURITY DEFINER function's NOLOGIN/non-BYPASSRLS owner and fixed search_path are verified, including a temporary-schema shadowing attempt. Local execution has not been performed in this environment. The red-team test explicitly confirms the shared-role GUC trust limitation; the per-tenant credential broker and pool-scaling model remain untested.
- Overall P-01 remains partial/inconclusive: PR #39 adds a synthetic, scoped read-only support-grant and append-only audit slice. Its 26-test CI run covers grant subject/tenant/scope/expiry/revocation, denial audit, role privileges, no payload access, and grant-row lock serialization. Production per-tenant credential brokering and fleet-wide pool scaling, endpoint-level race stress/failure injection, support metadata minimization, provider-specific cache/object/search/warehouse behavior, cache invalidation/TTL, CDN/signed URLs, export delivery, credential rotation, PgBouncer, TLS policy, failover and recovery remain untested.

## Not verified
No production application, production physical schema/migrations, provider API connection, sandbox certification, production ledger, commission calculation, payout, penetration test or production deployment has been verified. The disposable P-01 slice on PR #36 passed 20 CI tests. Support follow-on PR #39 passed 26 tests in run [45418177150](https://github.com/tecpey/lottorito-platform/actions/runs/45418177150) on code head `d2e9fc81a17036e5d6e63c07ee1e64fa055a24eb`. Secondary data-plane PR #42 passed 30 tests (0 failed, 0 skipped) in run [45422429667](https://github.com/tecpey/lottorito-platform/actions/runs/45422429667) on head `82fda92768e2f57b987e5005d63fd56b3de10c91`, covering cache/object/search contracts and reporting RLS. Documentation Governance run [45422429766](https://github.com/tecpey/lottorito-platform/actions/runs/45422429766) also passed on that head. Tenant credential/pool follow-on PR #45 was rebuilt on the latest PR #42 head after closing stale PR #43 unmerged. Its current integration run [45424792886](https://github.com/tecpey/lottorito-platform/actions/runs/45424792886) passed 40 tests (0 failed, 0 skipped) on code head `153fc8974c9c620acd8d509afdea0341669e5c`; Documentation Governance run [45424793114](https://github.com/tecpey/lottorito-platform/actions/runs/45424793114) also passed. The PR remains Draft and unmerged. These are synthetic experiments, not production software; full P-01 remains partial/inconclusive. P-02 ledger posting PR #46 passed 25 tests (0 failed, 0 skipped) in run [45466918625](https://github.com/tecpey/lottorito-platform/actions/runs/45466918625) on code head `76d1f421ecdf8e921c7e8a116e2c23dcdaef4b7b`; Documentation Governance run [45466918755](https://github.com/tecpey/lottorito-platform/actions/runs/45466918755) also passed. The P-02 job used PostgreSQL 18.7, Node.js 26.13.0 and `npm ci` with the committed lockfile; logs show all 25 named integration tests passed. The PR remains Draft, open and unmerged. The synthetic slice now separates immutable financial effects from immutable request-key aliases, proves an accepted alias cannot later be reused for another effect, propagates effect_id through the outbox, and tests concurrent duplicate convergence, content-mismatch rollback, RLS and SECURITY DEFINER owner/search_path/grant controls. P-02 remains a synthetic journal-posting invariant test only; it does not establish commission/NGR policy, wallet balances, reversals, payouts, FX conversion, external reconciliation or production accounting correctness. Documentation Governance CI exists and has passed structural checks on selected PR heads; it does not prove semantic bilingual parity, runtime behavior, legal eligibility or security.

P-03 outbox delivery PR #50 is an open Draft stacked on P-02 PR #46. Its current synthetic slice separates immutable source events from mutable delivery state; uses tenant-bound SECURITY DEFINER functions and FORCE RLS; claims via SKIP LOCKED with expiring lease tokens; fences stale acknowledgements; supports bounded retry/dead-letter; and uses an immutable consumer inbox with atomic synthetic effect deduplication. It models at-least-once delivery and the publish-before-ack crash window, not exactly-once delivery or real broker durability. The latest P-03 integration run [45469172124](https://github.com/tecpey/lottorito-platform/actions/runs/45469172124) passed 10 tests (0 failed, 0 skipped) on head 45b37700cb2b9ad633158ba8d5f00b8c7f0553d5; Documentation Governance run [45469171778](https://github.com/tecpey/lottorito-platform/actions/runs/45469171778) also passed on that head. PR #50 remains Draft/open/unmerged. No external broker, provider, cross-tenant relay authority, production retention/replay or operational SLO is approved.

## Continuation rules
1. Read AGENTS.md and this status record.
2. Read the relevant English and Persian canonical documents.
3. Inspect current PR head, changed files, branch ancestry, statuses and repository tree before editing.
4. Search for existing work before creating a new file or issue.
5. Keep proposals, owner directions, decisions, implementation and verification evidence distinct.
6. Update both languages in the same change; validate links, IDs, content parity and scope.
7. Do not merge, deploy, alter settings or perform destructive actions without explicit owner approval.

## Historical next sequence — superseded by P-10 on 2026-11-26
1. Execute the P-03D synthetic provider-inbox-to-ledger integration described above, then close the remaining P-01/P-02 gaps with explicit acceptance evidence.
2. Reconcile the complete P-01–P-08 evidence matrix, resolve parallel PR ancestry (including P-01 export/pool work and P-03 provider/outbox slices), and review LOT-QA-001 with product, engineering/SRE, security, finance, legal/privacy and owner stakeholders; define workload profiles and approve thresholds only with accountable owners.
3. Review the proposed finance, threat and API baselines with the owner and domain reviewers.
4. Review LOT-TECH-ADR-001 and LOT-PROT-001; approve accountable owners and scope, then make technology decisions only after P-01/P-02/P-03 gaps are closed and the evidence matrix is reviewed.
5. Extend documentation governance with metadata validation and reviewer-owned semantic parity checks; current CI covers paired paths, IDs and local links only.
6. Review and approve the 12-language portfolio/locale variants, then define native-review coverage and quality gates.
7. Review live-chat, content/channel automation and smart-notification policies; evaluate providers and integration contracts without enabling campaigns.
8. Review and approve LOT-PROVIDER-EVAL-001 with accountable owner, legal/compliance, security, finance, product and engineering reviewers; confirm proposed weights before any binding procurement use.
9. Apply the standard first to a named Affiliate pilot decision unit and a separate Lottery research decision unit; establish jurisdiction and operating model before issuing RFIs or testing.
10. Review LOT-GAMING-STRATEGY-001 as a future horizon; run Sportsbook, Live Casino and RNG/E-Gaming provider RFIs only after Affiliate and Lottery priorities, with separate jurisdiction, provider, finance, security and certification gates.
11. Complete cross-product architecture and product-specific release gates.
12. Decompose the wallet direction into LOT-WALLET-001; resolve ownership, unit classes, accounting mapping and legal treatment before any wallet implementation.
13. Specify payment orchestration (LOT-PAYMENT-001) and payout/withdrawal controls (LOT-PAYOUT-001) as separate provider-neutral domains; do not combine wallet credit, payment authorization, settlement and payout into one state machine.
14. Define product-specific payout eligibility and treasury/funding controls through LOT-PAYOUT-001; do not activate withdrawal or disbursement before jurisdiction, liability, provider, beneficiary and funding approvals.
15. Review LOT-B2C-PRD-001 with owner/product/legal/finance/security/privacy/accessibility/operations; approve the first-party tenant, staged eligible modules and customer journeys before implementation.
16. Review LOT-API-PLATFORM-001 with architecture/security/finance/legal/operations; approve API audiences, app/credential model, sandbox, webhook and lifecycle gates before building the Developer Portal or publishing APIs.
17. Review LOT-AFFILIATE-API-001 against the actual first-pilot partner contract and sandbox; approve the narrow event/resource allowlist, attribution and commission semantics before implementing an adapter or exposing production APIs.
18. Only after decisions, scaffold the platform and implement isolated vertical slices with tests.

The 2026-11-24 sequence is retained in Git history and superseded by the ordered 2026-11-25 sequence above.

## Owner decisions still required
Legal entity and operating model; initial jurisdiction; provider and source-of-truth rules; USD 100 illustrative agent credit; commission/NGR and network progression; account mapping and funding/custody; payout permissions; technology and deployment choices; data residency and retention; official logo source asset.

## Evidence discipline
This record summarizes repository inspection, not an external audit. Re-fetch PR metadata and commit statuses before relying on a head SHA or CI state.


## Historical continuation snapshot — 2026-11-24 (superseded by the 2026-11-25 reconciliation above)

The current verified engineering stack is P-01 PR #45 → P-02 PR #46 → P-03 PR #50. All remain Draft/open/unmerged. P-01 run [45425284220](https://github.com/tecpey/lottorito-platform/actions/runs/45425284220) passed 40 tests; P-02 run [45466918625](https://github.com/tecpey/lottorito-platform/actions/runs/45466918625) passed 25 tests; P-03 run [45469172124](https://github.com/tecpey/lottorito-platform/actions/runs/45469172124) passed 10 tests. Documentation Governance run [45469171778](https://github.com/tecpey/lottorito-platform/actions/runs/45469171778) passed on P-03 head 45b37700cb2b9ad633158ba8d5f00b8c7f0553d5. P-04 is Draft PR #51 on branch spike/p04-schema-evolution, stacked on P-03. Integration run [45471750215](https://github.com/tecpey/lottorito-platform/actions/runs/45471750215) passed 7 tests (0 failed, 0 skipped) on head 15c536e5be2f61b1805191f5977a46b17eaf1971; Documentation Governance run [45471750133](https://github.com/tecpey/lottorito-platform/actions/runs/45471750133) passed on the same head. The PR remains open/unmerged and synthetic-only. Do not merge, deploy, run destructive contract migrations or modify main without explicit owner approval. PRs #48 and #49 remain separate P-01 export/pool work requiring ancestry and CI reconciliation before integration.

## Current continuation and evidence — 2026-11-25

- PR #60 (P-03C) remains Draft/open/unmerged on P-03 PR #50 head 45b37700cb2b9ad633158ba8d5f00b8c7f0553d5; P-03C head is 32b34f4c7c67b12874cdf6a14a2788d9a2f4c6dc. Integration [45576594884](https://github.com/tecpey/lottorito-platform/actions/runs/45576594884) passed 15 tests; Documentation Governance [45576594868](https://github.com/tecpey/lottorito-platform/actions/runs/45576594868) passed.
- PR #61 (P-03D) is stacked on PR #60 and remains Draft/open/unmerged. Current exact head: b75a2e128c4289f18366a52bbb50c07f6b62c136. P-02 [45620428866](https://github.com/tecpey/lottorito-platform/actions/runs/45620428866) passed 25 tests; combined P-03C/P-03D [45620428553](https://github.com/tecpey/lottorito-platform/actions/runs/45620428553) passed P-03C 15/15 and P-03D 22/22 (37 total, 0 failures, 0 skips); Documentation Governance [45620428404](https://github.com/tecpey/lottorito-platform/actions/runs/45620428404) passed on the same exact head.
- Additional P-03D regression coverage rejects partial processed markers, attempt-count overflow, non-canonical Base64 signatures and invalid replay-window/body-size configuration. Database constraints require processed_at and journal_id to be both present only for processed rows and enforce attempt_count no greater than max_attempts.
- P-04 PR #51 remains based on P-03 PR #50, not on #60/#61. Current head 016695c0b8b6f06fb91c563338f1e0fd6d928f72; P-04 Integration [45620775017](https://github.com/tecpey/lottorito-platform/actions/runs/45620775017) passed 8/8 and Documentation Governance [45620774995](https://github.com/tecpey/lottorito-platform/actions/runs/45620774995) passed.
- PRs #51–#59 form a separate P-04–P-08 stack, diverged from the P-03C/P-03D family at common P-03 head 45b37700cb2b9ad633158ba8d5f00b8c7f0553d5. P-04 has its own disposable schema/database and does not import P-02/P-03 schema, but shared governance/status files overlap. Reconcile branch ancestry and shared docs deliberately; do not blindly retarget/rebase or claim integrated regression. The next gate is a single-candidate regression across P-02/P-03C/P-03D/P-04–P-08.
- PR #41 is an older provider-event fixture on a different P-02 model; use it only as research input, never cherry-pick its shared custom-GUC tenant/product model into the current session_user-derived identity model.
- No PR merge, main update, production provider, KMS, transport, accounting policy, destructive migration or deployment is authorized. All evidence above is synthetic only.


## Current continuation — LOT-PAYOUT-001-BATCH-V11 runtime validation (2026-12-23)

- Draft PR [#139](https://github.com/tecpey/lottorito-platform/pull/139), branch `feat/payout-batch-v11-runtime`, is stacked on the bilingual design PR #138. Latest tested head: `112a3f9b5ad76d0a178b65186ba49c51819cd122`.
- CI [run 51351283739](https://github.com/tecpey/lottorito-platform/actions/runs/51351283739) passed on that exact SHA: strict TypeScript build; **131/131 platform tests, 0 failures**; real PostgreSQL **18.7** multi-session test under READ COMMITTED.
- The PostgreSQL test held the Lane lock in one session and observed a competing session wait. The later-date request returned blocked; a same-date concurrent request returned busy. After DB-side expiry, the same logical batch was recovered as Attempt 2 with fencing token 2; the old token was rejected; successful finish released the Lane.
- PGlite tests additionally verify V10 legacy import, migration refusal when a lane has multiple unresolved batches, stage/attempt audit events, typed per-attempt Recon linkage, and that stale Payout/Reconciliation calls have no Payout state, Journal, or Outbox effect.
- V11 denies `ledger_executor` direct reads of Lane/Attempt/Event/fencing metadata; scoped SECURITY DEFINER functions use `search_path = pg_catalog, pg_temp`, explicit schema qualification and selective execute grants. V10 unfenced batch entry points are revoked during the migration; rollout requires old workers stopped and drained first.
- Boundaries: PR remains Draft and unmerged. V11 has not been applied to production. There is no live scheduler, provider rail, real disbursement, custody operation or production readiness claim. Operator retry/waiver resolution is not implemented; a failed batch remains blocked. Worker identity authority, business calendar/missed-date policy, production TTL/cutover, and TLA+ proof remain open.
- Next gate: build the canonical TLA+ state machine and prove the lane/fencing invariants with TLC plus negative controls. Do not use TLC VIEW unless projection congruence is proven for each action family.
