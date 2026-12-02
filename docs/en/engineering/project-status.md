# Verified Project Status and Continuation Point

**Document ID:** LOT-OPS-001 | **Version:** 0.6.5 | **Status:** Maintained verified baseline | **Reviewed:** 2026-12-02

## Verified repository state
- Repository: tecpey/lottorito-platform; default branch main; public visibility by owner decision.
- PR #19 is open and Draft, based on main. PR #20 is open and Draft, based on PR #19's head branch. Neither is merged.
- PR #20's current head must be read from live PR metadata; historical SHAs in this document are not authoritative.
- The repository work remains documentation-first. No runtime application, physical schema, provider integration, sandbox, financial posting, payout or production deployment is verified.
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
- LOT-CHAT-TRANSLATION-001: owner-directed bidirectional live-chat translation requirement; each customer and support agent selects an independent conversation language, with immutable canonical messages and recipient-language translations. Provider, language-pair quality, privacy approval and runtime remain unverified.
- LOT-CHAT-LANG-001: owner-directed target for all 12 product locales and all 132 directed non-identity pairs, with a data-driven BCP 47 registry and future-locale onboarding. Pair-level quality, provider capability, privacy and runtime remain unverified.
- LOT-CHAT-TRANSLATION-EVAL-001: research baseline and proposed controlled benchmark protocol. Google Cloud Translation and Azure Translator are primary candidates; DeepL remains conditional on live API feature/language evidence; NLLB-200 is research-only pending commercial-license review. No benchmark has been run and no provider is approved.
- LOT-CHAT-QUAL-001: proposed pair-level qualification plan using MQM human evaluation, risk-based sample design, capability/quality/operational gates and a reproducible 132-direction register. All 132 CSV rows are enumerated and begin unassessed/not run/disabled; no benchmark or provider qualification has been executed.
- LOT-CHAT-CORPUS-001: proposed intent-first corpus specification with 48 synthetic scenario seeds in six families. The challenge inventory is not yet localized across 12 locales; no human gold references, reviewer annotations or benchmark outputs exist. Challenge-set results must remain separate from representative-sample estimates.

The finance, security, API and technology/deployment references are proposals, not approved policies or implemented controls. LOT-TECH-ADR-001 compares architecture, database, queues/workflows, hosting, observability, recovery, security and data-residency decision criteria. No technology vendor or stack is approved by that document.


### Live Chat translation assurance — current documentation branch
- Branch: `docs/chat-bidirectional-translation-v1`; consult live PR #84 metadata for the current head. This is a documentation work branch; no merge or deployment is claimed.
- LOT-CHAT-TEST-CONTRACT-001: 48 case-level contracts are specified and cross-checked against the 48 source challenge IDs, risk tiers, interaction shapes and protected-span manifests.
- LOT-CHAT-SEMANTIC-ATOMS-001: 84 structured, language-independent semantic atoms cover all 48 cases. Risk tiers were reconciled to the source inventory and rechecked.
- LOT-CHAT-CONTEXT-FIXTURES-001: four ordered synthetic fixtures cover all four multi-turn cases (GEN-007, CTX-001, CTX-002, OPS-006), including ambiguity variants and forbidden-context rules.
- Added structural validators `scripts/check_chat_translation_contracts.py` and `scripts/check_chat_translation_semantics.py`; both are wired into Documentation Governance. The workflow has no confirmed run on the latest exact branch head; do not claim CI pass until a matching run is observed.
- LOT-CHAT-ANNOTATION-001 / LOT-CHAT-CALIBRATION-001: a bilingual annotator handbook defines source-validity gating, project MQM-Core categories, severity, blind double annotation, adjudication, second-pass re-annotation and reliability reporting. A 12-row anchor-specification CSV is present; case risk tier and potential error severity are separate fields. No locale-native anchor, reviewer calibration, reliability result or human benchmark is claimed.
- These artefacts are test specifications, not locale-native source realizations, target-language gold references, provider outputs, translation benchmarks, runtime behavior or release qualification. No provider, model, route or production processing is approved.

## Not verified
No application implementation, physical database schema/migrations, exact-head CI pass for the current documentation branch, automated semantic bilingual parity check, partner API connection, sandbox certification, financial calculation/posting, payout, penetration test or production deployment has been verified.

## Continuation rules
1. Read AGENTS.md and this status record.
2. Read the relevant English and Persian canonical documents.
3. Inspect current PR head, changed files, branch ancestry, statuses and repository tree before editing.
4. Search for existing work before creating a new file or issue.
5. Keep proposals, owner directions, decisions, implementation and verification evidence distinct.
6. Update both languages in the same change; validate links, IDs, content parity and scope.
7. Do not merge, deploy, alter settings or perform destructive actions without explicit owner approval.

## Next sequence
1. Review LOT-QA-001 with product, engineering/SRE, security, finance, legal/privacy and owner stakeholders; define workload profiles and approve thresholds only with accountable owners.
2. Review the proposed finance, threat and API baselines with the owner and domain reviewers.
3. Review LOT-TECH-ADR-001 and LOT-PROT-001; approve experiment scope and accountable owners, then run P-01 through P-08 in isolated synthetic environments before accepting technology choices.
4. Extend documentation governance with metadata validation and reviewer-owned semantic parity checks; current CI covers paired paths, IDs and local links only.
5. Review and approve the 12-language portfolio/locale variants, then define native-review coverage and quality gates.
6. Review live-chat, content/channel automation and smart-notification policies; evaluate providers and integration contracts without enabling campaigns.
7. Complete cross-product architecture and product-specific release gates.
8. Decide jurisdiction, operating model, provider due diligence and commercial/financial policies.
9. Only after decisions, scaffold the platform and implement isolated vertical slices with tests.

## Owner decisions still required
Legal entity and operating model; initial jurisdiction; provider and source-of-truth rules; USD 100 illustrative agent credit; commission/NGR and network progression; account mapping and funding/custody; payout permissions; technology and deployment choices; data residency and retention; official logo source asset.

## Evidence discipline
This record summarizes repository inspection, not an external audit. Re-fetch PR metadata and commit statuses before relying on a head SHA or CI state.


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


## Live Chat AI translation engine — LDR-044

- LOT-CHAT-AI-ENGINE-001 added as a proposed bilingual architecture and benchmark plan.
- OpenAI Responses API is an evaluation candidate only; no provider/model/region/contract is selected.
- Public catalogue snapshot (2026-12-02): GPT-6 Luna, GPT-6.1 Terra/Sol and GPT-6.2 Sol/Astra are benchmark candidates; GPT-4.2 is not listed and remains unverified; GPT-4.1/mini and GPT-4o/mini are marked deprecated.
- Model API access tests: 0; benchmark runs: 0; qualified directions: 0/132; runtime: not implemented; real-customer data processing: not authorized.
- Six fa/tr/ar/en directions are an initial evaluation tranche only. AI-assisted assessment cannot replace qualified human authors, reviewers or adjudicators.
- Structural validator: `scripts/check_chat_ai_translation_engine.py`; structural success is not quality or runtime evidence.



## Live Chat model benchmark protocol — LDR-045

- LOT-CHAT-MODEL-BENCHMARK-001 added bilingually as a proposed, unexecuted protocol.
- Five public-catalogue candidate IDs remain unbenchmarked; GPT-4.2 remains unverified.
- Fixed 48-case challenge suite is diagnostic only; representative corpus requires a separately justified sampling frame and locale-native source authoring.
- Six initial directions are screening scope only; 0/132 directions qualified.
- No API eligibility tests or benchmark runs; no thresholds/sample size/model/provider selection approved; no production data, runtime, shadow or canary authorized.
- Structural validator: scripts/check_chat_model_benchmark.py; no CI pass or quality evidence claimed.


## Offline benchmark harness — LDR-046

- LOT-CHAT-BENCHMARK-HARNESS-001 added bilingually with a local-only MockProviderAdapter.
- Synthetic-only fixture: 5 cases covering success, transient retry, non-retryable authentication failure, protected-token rejection and empty-response rejection.
- Offline runner, input JSON Schema, result manifest/JSONL writer, unit tests and structural validator added.
- No external API adapter/network code, live API calls, customer data or semantic translation evaluation.
- Current quality baseline unchanged: 0 benchmark model runs; 0/132 qualified directions; no model/provider selected.
- Exact-head CI must be checked before claiming tests passed.
