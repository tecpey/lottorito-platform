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
- Agent operating manual (LOT-AGENT-001), decision register (LOT-ADR-REG-001), Lottery discovery PRD (LOT-LOTTERY-001), Lottery provider contract (LOT-LOTINT-001), finance posting (LOT-FIN-POST-001), threat model (LOT-SEC-TM-001), API resource specification (LOT-API-001), technology/deployment ADRs (LOT-TECH-ADR-001), and architecture quality attributes (LOT-QA-001), architecture prototype evidence plan (LOT-PROT-001), global localization standard (LOT-I18N-001), live chat architecture (LOT-COMMS-001), growth/content automation (LOT-GROWTH-001), and smart notification architecture (LOT-NOTIF-001), embeddable chat module architecture (LOT-CHAT-WIDGET-001) and bidirectional chat translation architecture (LOT-CHAT-TRANSLATION-001) and its provider evaluation protocol (LOT-CHAT-TRANSLATION-EVAL-001), language registry and extensibility contract (LOT-CHAT-LANG-001), 132-direction qualification plan (LOT-CHAT-QUAL-001), intent-first reference corpus specification (LOT-CHAT-CORPUS-001), 48-case challenge inventory, case-level translation test-contract catalogue (LOT-CHAT-TEST-CONTRACT-001), 48-case semantic atom register (LOT-CHAT-SEMANTIC-ATOMS-001), four multi-turn context fixtures (LOT-CHAT-CONTEXT-FIXTURES-001), annotator handbook (LOT-CHAT-ANNOTATION-001), 12 anchor specifications (LOT-CHAT-CALIBRATION-001), 12-locale source-authoring briefs and registry (LOT-CHAT-LOCALE-AUTHORING-001), and their structural validators, plus the machine-readable 132-pair matrix are maintained in documentation work branches pending review. The 12-locale target and future-locale extensibility are owner-directed; all 132 directed pairs require independent qualification. Provider choices and implementations remain subject to evidence and approval.
- The README refinement remains in open Draft PR #19; it has not been merged.
- No application code, physical database schema, partner API integration, sandbox, or production deployment has been verified. A documentation-governance CI workflow exists. Its exact-head status must be checked before claiming a pass; its validators check document structure, contract/atom/fixture integrity, not translation quality or semantic bilingual parity.

## Definition of done
A task is done only when implementation exists, relevant tests pass, documentation is synchronized in both languages, security and tenant implications are reviewed, and commit/PR/CI evidence is linked.

## Live Chat localization qualification baseline
- Follow LOT-CHAT-AUTHOR-QUALIFICATION-001 and LDR-042 for all source author, source review, translation evaluation and adjudication work.
- Keep LSA, SAR, TQE and ADJ role scopes distinct. No self-review; preserve independent annotations and adjudication history.
- Qualification is locale/variety-, role- and domain-scoped. Never infer qualification from native-speaker claims, degrees, certificates or LLM scores alone.
- Critical semantic, financial, security, privacy and integrity failures are non-compensatory. Do not invent pass thresholds before pilot evidence and uncertainty analysis.
- Current baseline: no candidates assessed, no qualified people evidenced, no calibration run; no locale is authorized for native source production or release.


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

## Stacked pull-request verification controls
- Every stacked PR must declare its exact parent PR/base branch and the parent head SHA from which the child was authored.
- A parent branch update invalidates prior child merge-ref CI evidence. Re-check the child against the current base; never reuse a green result from an earlier merge commit.
- A CI pass is attributable only when the workflow run is tied to the exact current PR head and the merge ref includes the current base head. Record both SHAs and the run ID.
- Confirm every required job and step completed successfully. A skipped downstream validation after an earlier failure is not a pass.
- Do not weaken, bypass, or remove a failing validation merely to obtain a green check. Fix the root cause at the owning layer, then rerun the complete required workflow.
- If the integration cannot trigger or retrieve exact-head CI, state CI as unverified and keep the PR Draft.

## Live Chat offline benchmark harness controls — LDR-046
- Keep the harness local-only and synthetic-only. Do not add a live provider/network adapter under this decision.
- Never put real customer/player data, credentials, secure assessment keys, private reviewer notes or seeded human-assessment mutants in public fixtures.
- Preserve exact model-independent run manifests, input digests, deterministic case order, run-scoped idempotency keys and bounded retry policy.
- Retry only explicitly classified transient failures; authentication, quota/billing, invalid request, policy/refusal, unknown and output-validation failures are non-retryable.
- Never retry protected-token or semantic validation failures automatically.
- Treat token-preservation checks as a narrow integrity control, not semantic translation quality. Keep semantic_evaluation=NOT_EVALUATED until independently implemented and validated.
- Every artifact must state whether network/customer data was used; this mock implementation must keep both false.
- Adding a live adapter requires a separate reviewed PR, API/privacy/security review and explicit owner authorization.
