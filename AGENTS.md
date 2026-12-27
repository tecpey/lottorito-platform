# Lottorito — Agent Operating Guide

## Mission
Continue Lottorito from the repository's verified state. Do not restart planning, recreate existing files, or claim unfinished work is complete.

## Before every task
1. Read this guide, then follow docs/en/engineering/agent-operating-manual.md (LOT-AGENT-001) or its Persian counterpart for token-efficient task routing.
2. Read the relevant language versions of docs/en/engineering/project-status.md (LOT-OPS-001) and docs/en/engineering/decision-register.md (LOT-ADR-REG-001).
3. Inspect current branches, files, issues, pull requests, and implementation before editing.
4. Search for existing modules, tests, and documents before creating replacements.
5. State assumptions explicitly; unresolved business rules must remain open questions.
6. Read only the domain documents required by the task; do not load the entire documentation set by default.

## Mandatory bilingual documentation
- docs/fa and docs/en are equally authoritative.
- Every document has a counterpart at the same relative path and a stable document ID.
- Update both language versions in the same commit or pull request.
- Preserve semantic parity for amounts, formulas, constraints, statuses, examples, and acceptance criteria.
- File existence alone does not prove synchronization.
- A structural validator is available at scripts/check_docs.py and is run by .github/workflows/docs-governance.yml. It checks paired Markdown paths, stable/unique IDs, level-one titles, version/status metadata and local links; it does not prove semantic translation parity.
- Reviewers must continue manually comparing both versions for meaning, formulas, amounts, constraints and policy status.

## Live Chat localization qualification baseline
- Follow LOT-CHAT-AUTHOR-QUALIFICATION-001 and LDR-076 for all source author, source review, translation evaluation and adjudication work.
- Keep LSA, SAR, TQE and ADJ role scopes distinct. No self-review; preserve independent annotations and adjudication history.
- Qualification is locale/variety-, role- and domain-scoped. Never infer qualification from native-speaker claims, degrees, certificates or LLM scores alone.
- Critical semantic, financial, security, privacy and integrity failures are non-compensatory. Do not invent pass thresholds before pilot evidence and uncertainty analysis.
- Current baseline: no candidates assessed, no qualified people evidenced, no calibration run; no locale is authorized for native source production or release.



## Live Chat qualification assessment controls
- Follow LOT-CHAT-QUALIFICATION-ASSESSMENT-001 / LDR-077 alongside LDR-076 for candidate assessment design.
- Keep separate role instruments for LSA, SAR, TQE and ADJ; preserve independent raw ratings, annotations, disagreements and adjudication events.
- Treat validity, reliability and fairness as evidence requirements; do not infer them from the presence of a rubric or structural validator.
- Do not set pass marks, minimum sample sizes or reliability thresholds before pilot evidence and uncertainty analysis.
- The repository is public: never commit secure scored items, answer keys, seeded mutants, candidate responses, private assessor notes or personal dossiers. Use only an approved private controlled bank; no provider is currently selected.
- Current baseline remains blueprint only: no candidates assessed, no forms piloted, no calibration or measurement study, no qualified people evidenced and no locale approved.



## Live Chat AI translation engine controls
- Follow LOT-CHAT-AI-ENGINE-001 / LDR-078 alongside LDR-064–LDR-077.
- Treat every model ID as a dated candidate until exact API access, model snapshot, endpoint compatibility, region, pricing and lifecycle are verified.
- GPT-4.2 is unverified/not listed in the 2026-12-02 public API catalogue snapshot; do not claim it is available. Do not introduce deprecated GPT-4.x models into new runtime dependencies.
- Use a provider-neutral adapter; Responses API is an evaluation candidate only. No provider, model, region, contract, budget or runtime is approved.
- Preserve immutable canonical messages; validate protected tokens and semantic invariants deterministically; never trust model confidence as a release gate.
- Fail closed before external AI egress if authoritative policy or required cache/reuse storage is unavailable. Never convert database/cache errors into silent cache misses or mass model calls.
- Keep runtime translation separate from AI-assisted assessment. AI must not be sole gold author, evaluator, final adjudicator or qualification authority.
- Current baseline: no model API access tests, no benchmark runs, zero of 132 directions qualified, no runtime, no real-customer data authorization.



## Live Chat model benchmark controls — LDR-079
- Follow LOT-CHAT-MODEL-BENCHMARK-001 and preserve the distinction between the fixed diagnostic challenge suite and the separately sampled representative corpus.
- Keep all 132 directed pairs as independent qualification units; the six fa/tr/ar/en directions are screening scope only.
- Freeze exact model ID/snapshot, API/SDK, prompt, glossary, policy, preprocessing, validators and corpus before a run; never silently substitute models.
- Blind model identity, randomize run order, use paired comparisons and retain reproducibility manifests.
- Critical semantic/token/security/tenant failures are non-compensatory; human adjudication is required. No single automatic metric or LLM judge may approve release.
- Use two independent qualified human annotators plus a third adjudicator for material disagreements/critical cases; report agreement and uncertainty.
- Challenge-suite scores are not prevalence estimates. Representative sample size must be risk/power/uncertainty-based; do not invent fixed N or universal thresholds.
- Current baseline remains zero API eligibility tests, zero benchmark runs, zero qualified directions, no representative corpus approval, no model selection, no production data authorization, no runtime/shadow/canary.


## Live Chat offline benchmark harness controls — LDR-080
- Keep the harness local-only and synthetic-only. Do not add a live provider/network adapter under this decision.
- Never put real customer/player data, credentials, secure assessment keys, private reviewer notes or seeded human-assessment mutants in public fixtures.
- Preserve exact model-independent run manifests, input digests, deterministic case order, run-scoped idempotency keys and bounded retry policy.
- Retry only explicitly classified transient failures; authentication, quota/billing, invalid request, policy/refusal, unknown and output-validation failures are non-retryable.
- Never retry protected-token or semantic validation failures automatically.
- Treat token-preservation checks as a narrow integrity control, not semantic translation quality. Keep semantic_evaluation=NOT_EVALUATED until independently implemented and validated.
- Every artifact must state whether network/customer data was used; this mock implementation must keep both false.
- Adding a live adapter requires a separate reviewed PR, API/privacy/security review and explicit owner authorization.

## Engineering rules
- Prefer small, reviewable, independently testable changes.
- Use feature branches and pull requests; do not push unfinished work directly to main once CI and branch protections are available.
- Do not merge, deploy, rotate secrets, change repository visibility, or perform destructive data operations without explicit owner approval.
- Never commit credentials, tokens, personal data, real player data, or production exports.
- Use parameterized SQL, strict input validation, authorization at every boundary, tenant scoping, idempotency for event ingestion, and audit logs for privileged actions.
- Financial correctness is a release blocker. Use an immutable double-entry ledger; never use direct balance mutation as the source of truth.
- Test happy paths, boundaries, duplicate/replayed events, concurrency, tenant isolation, reversals, and failure recovery.
- Report exact commands, results, skipped checks, and limitations. Never fabricate test or CI evidence.

## Verified baseline at 2026-11-24
- Repository: tecpey/lottorito-platform; default branch: main; visibility: public by owner decision.
- The repository contains paired Persian/English product, architecture, commission, finance, partner, security, glossary, roadmap and status documents.
- Agent operating manual (LOT-AGENT-001), decision register (LOT-ADR-REG-001), Lottery discovery PRD (LOT-LOTTERY-001), Lottery provider contract (LOT-LOTINT-001), finance posting (LOT-FIN-POST-001), threat model (LOT-SEC-TM-001), API resource specification (LOT-API-001), technology/deployment ADRs (LOT-TECH-ADR-001), and architecture quality attributes (LOT-QA-001), architecture prototype evidence plan (LOT-PROT-001), global localization standard (LOT-I18N-001), live chat architecture (LOT-COMMS-001), growth/content automation (LOT-GROWTH-001), and smart notification architecture (LOT-NOTIF-001), embeddable chat module architecture (LOT-CHAT-WIDGET-001), future regulated gaming domains and provider strategy (LOT-GAMING-STRATEGY-001), and cross-product provider evaluation/RFI standard (LOT-PROVIDER-EVAL-001), wallet domain and balance contract (LOT-WALLET-001), payment orchestration and provider adapter contract (LOT-PAYMENT-001), payout and withdrawal contract (LOT-PAYOUT-001), first-party B2C application PRD (LOT-B2C-PRD-001), API platform and developer experience (LOT-API-PLATFORM-001), Affiliate & Agent API capability contract (LOT-AFFILIATE-API-001) are maintained in documentation work branches pending review. The 12-language target is owner-directed; locale shortlist, quality gates, provider choices and implementations remain subject to review and approval. LOT-PROVIDER-EVAL-001 is a proposed evaluation process, not provider selection or approval; apply it to exact product/entity/jurisdiction decision units and retain all hard gates.
- LOT-CUSTOMER-PILOT-001 records the owner-directed initial RaidenBet customer scope: Advanced Affiliate & Agent plus Live Chat Widget only; the customer reviews and explicitly approves the versioned integration contract before its existing script is connected. It does not establish a signed contract, API compatibility, implementation or production approval.
- The README refinement remains in open Draft PR #19; it has not been merged.
- No production application, production database schema, partner API integration, sandbox, or production deployment has been verified. A disposable P-01 HTTP/PostgreSQL RLS slice is present on PR #36; its 20 defined CI tests passed in run 45412556456 on code head f53caa4e801c9eeed94dfe706e03c6dfcf02a660 using a committed npm lockfile and SHA-pinned GitHub Actions, including asynchronous job isolation, atomic outbox writes, concurrent dispatcher claims, Ed25519 envelopes, worker-side membership re-authorization and a comparative per-tenant LOGIN-role/session_user RLS model tested across records, membership and jobs, including SECURITY DEFINER owner/search_path and temporary-schema shadowing checks, plus deterministic two-connection proof that membership revocation waits behind an in-flight FOR SHARE transaction; the shared-role GUC bypass remains an explicit trust-boundary finding and the per-tenant credential broker/pool scaling remain untested; full P-01 remains partial/inconclusive. The report documents the shared-role custom-GUC trust boundary; consult the bilingual LOT-PROT-P01-001 report before making any security claim. Follow-on PR #39 (branch spike/p01-support-breakglass-v2) is stacked on the latest PR #36 head and adds a synthetic read-only support-grant/audit experiment; its latest 26-test CI run 45418177150 passed on head d2e9fc81a17036e5d6e63c07ee1e64fa055a24eb. It verifies active/expired/revoked/mismatched grants, metadata-only support role, no tenant payload access, append-only audit permissions and FOR SHARE grant-revocation serialization. Known gaps: shared support_authorizer sees grant metadata across synthetic tenants; support payload read inherits app_runtime custom-GUC trust; production identity/MFA, metadata minimization, endpoint race stress, failure injection and production break-glass operations are not implemented. PR #37 was closed as superseded; review PR #39. Follow-on PR #42 (branch spike/p01-data-plane-isolation) is stacked on PR #39 and adds synthetic tenant-derived cache keys, tenant-prefixed object keys, server-injected search filters and RLS-protected reporting. Its 30-test CI run 45422429667 passed on head 82fda92768e2f57b987e5005d63fd56b3de10c91; Documentation Governance run 45422429766 also passed. Cache/object/search use in-memory adapters only; Redis/S3/OpenSearch/warehouse behavior, invalidation/TTL, CDN/export, provider enforcement, load and recovery remain unverified. Full P-01 remains partial/inconclusive. Follow-on PR #45 (branch spike/p01-tenant-pool-broker-v2) is rebuilt on the latest PR #42 head and adds a synthetic tenant credential/pool registry: server-side credential resolution, DB identity verification before pool publication, bounded pools, pending-lease reservations, idle-only eviction, TTL, revocation drain and shutdown. Its rebuilt PR #45 P-01 run 45424342187 passed 40 tests (0 failed, 0 skipped) on code head 153fc8974c9c620acd8d509afdea0341669e5c; Documentation Governance run 45424793114 passed. Stale PR #43 was closed unmerged. No production secret manager, rotation, fleet-wide quota, PgBouncer, TLS policy, failover or scale proof is included. Follow-on PR #46 (branch spike/p02-ledger-posting) is stacked on PR #45 and adds the first synthetic double-entry posting slice: database-session tenant identity, SECURITY DEFINER boundary, NOLOGIN non-BYPASSRLS executor, FORCE RLS, immutable request/journal/line/outbox records, NUMERIC(38,0) integer minor units, per-currency balancing, tenant-scoped idempotency, concurrent duplicate convergence and one-statement transactional outbox. Its P-02 CI run 45428017700 passed 20 tests (0 failed, 0 skipped) on head 009ccb5e7066ab4e22fd070d679da4cb8e8f939f; Documentation Governance 45428017847 passed. It does not define commissions/NGR, wallet balances, FX, reversal policy, payouts, external reconciliation or production accounting. No production readiness is claimed. A structural documentation CI workflow exists and has passed; it checks paired paths, stable IDs and local links, not semantic translation parity.

## Definition of done
A task is done only when implementation exists, relevant tests pass, documentation is synchronized in both languages, security and tenant implications are reviewed, and commit/PR/CI evidence is linked.

## P-04 continuation — 2026-11-24
- Draft PR #51: spike/p04-schema-evolution, based on P-03 head 45b37700cb2b9ad633158ba8d5f00b8c7f0553d5; integration run 45471750215 passed 7 tests on head 15c536e5be2f61b1805191f5977a46b17eaf1971; Documentation Governance run 45471750133 passed.
- Read both docs/en/engineering/prototypes/p04-schema-evolution.md and its Persian counterpart before editing.
- Synthetic data and credentials only. PostgreSQL 18.7 / Node.js 26.13.0 / pg 8.23.1 are experiment inputs, not approved platform choices.
- Contract rehearsal is non-destructive. Do not drop/rename legacy columns or run migrations against production; destructive steps require explicit owner approval.
- Preserve P-01 → P-02 → P-03 → P-04 ancestry. Do not merge or alter main without explicit approval.


## Live Chat qualification assessment controls
- Follow LOT-CHAT-QUALIFICATION-ASSESSMENT-001 / LDR-043 alongside LDR-042 for candidate assessment design.
- Keep separate role instruments for LSA, SAR, TQE and ADJ; preserve independent raw ratings, annotations, disagreements and adjudication events.
- Treat validity, reliability and fairness as evidence requirements; do not infer them from the presence of a rubric or structural validator.
- Do not set pass marks, minimum sample sizes or reliability thresholds before pilot evidence and uncertainty analysis.
- The repository is public: never commit secure scored items, answer keys, seeded mutants, candidate responses, private assessor notes or personal dossiers. Use only an approved private controlled bank; no provider is currently selected.
- Current baseline remains blueprint only: no candidates assessed, no forms piloted, no calibration or measurement study, no qualified people evidenced and no locale approved.


## Live Chat AI translation engine controls
- Follow LOT-CHAT-AI-ENGINE-001 / LDR-044 alongside LDR-034–LDR-043.
- Treat every model ID as a dated candidate until exact API access, model snapshot, endpoint compatibility, region, pricing and lifecycle are verified.
- GPT-4.2 is unverified/not listed in the 2026-12-02 public API catalogue snapshot; do not claim it is available. Do not introduce deprecated GPT-4.x models into new runtime dependencies.
- Use a provider-neutral adapter; Responses API is an evaluation candidate only. No provider, model, region, contract, budget or runtime is approved.
- Preserve immutable canonical messages; validate protected tokens and semantic invariants deterministically; never trust model confidence as a release gate.
- Fail closed before external AI egress if authoritative policy or required cache/reuse storage is unavailable. Never convert database/cache errors into silent cache misses or mass model calls.
- Keep runtime translation separate from AI-assisted assessment. AI must not be sole gold author, evaluator, final adjudicator or qualification authority.
- Current baseline: no model API access tests, no benchmark runs, zero of 132 directions qualified, no runtime, no real-customer data authorization.


## Live Chat model benchmark controls — LDR-045
- Follow LOT-CHAT-MODEL-BENCHMARK-001 and preserve the distinction between the fixed diagnostic challenge suite and the separately sampled representative corpus.
- Keep all 132 directed pairs as independent qualification units; the six fa/tr/ar/en directions are screening scope only.
- Freeze exact model ID/snapshot, API/SDK, prompt, glossary, policy, preprocessing, validators and corpus before a run; never silently substitute models.
- Blind model identity, randomize run order, use paired comparisons and retain reproducibility manifests.
- Critical semantic/token/security/tenant failures are non-compensatory; human adjudication is required. No single automatic metric or LLM judge may approve release.
- Use two independent qualified human annotators plus a third adjudicator for material disagreements/critical cases; report agreement and uncertainty.
- Challenge-suite scores are not prevalence estimates. Representative sample size must be risk/power/uncertainty-based; do not invent fixed N or universal thresholds.
- Current baseline remains zero API eligibility tests, zero benchmark runs, zero qualified directions, no representative corpus approval, no model selection, no production data authorization, no runtime/shadow/canary.


## Live Chat offline benchmark harness controls — LDR-046
- Keep the harness local-only and synthetic-only. Do not add a live provider/network adapter under this decision.
- Never put real customer/player data, credentials, secure assessment keys, private reviewer notes or seeded human-assessment mutants in public fixtures.
- Preserve exact model-independent run manifests, input digests, deterministic case order, run-scoped idempotency keys and bounded retry policy.
- Retry only explicitly classified transient failures; authentication, quota/billing, invalid request, policy/refusal, unknown and output-validation failures are non-retryable.
- Never retry protected-token or semantic validation failures automatically.
- Treat token-preservation checks as a narrow integrity control, not semantic translation quality. Keep semantic_evaluation=NOT_EVALUATED until independently implemented and validated.
- Every artifact must state whether network/customer data was used; this mock implementation must keep both false.
- Adding a live adapter requires a separate reviewed PR, API/privacy/security review and explicit owner authorization.
