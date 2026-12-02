# Chat Translation Provider Evaluation and Benchmark Protocol

**Document ID:** LOT-CHAT-TRANSLATION-EVAL-001 | **Decision:** LDR-035 | **Version:** 1.0.0 | **Status:** Research baseline; no provider approved

## 1. Purpose and decision boundary

This document defines a reproducible, risk-based method to evaluate engines for LOT-CHAT-TRANSLATION-001. The objective is not to select the provider with the best generic benchmark score. It is to select an operationally acceptable service for Lottorito support conversations, required language directions, financial terminology, privacy obligations, latency and cost.

**Current research disposition:** Google Cloud Translation and Microsoft Azure Translator are primary candidates for controlled evaluation. DeepL API is conditional until its current API language/feature matrix confirms Persian and all other target locales. NLLB-200 is research-only unless counsel confirms commercial rights for a specific artifact: its published model card identifies CC-BY-NC licensing. No provider, model, region, contract or production route is selected.

This is research and evaluation planning, not proof of API access, benchmark execution, procurement, legal approval or runtime implementation.

## 2. Candidate findings

### Google Cloud Translation

Official documentation lists Persian (fa), Turkish (tr), Arabic (ar), and the other LOT-I18N-001 locales in the Translation LLM language list. Google documents NMT, Translation LLM, glossaries and Adaptive Translation. Its data-usage FAQ says submitted text is used only to provide the API, is briefly held in memory for processing, and is not used to train or improve Google Translation. It distinguishes regionalized Advanced endpoints from global endpoints; Basic and global Advanced endpoints do not provide a configurable regional processing boundary.

Evaluation implications: test NMT and Translation LLM/adaptive as separate candidates; verify every exact direction and method by controlled calls; confirm regional endpoint, model, region and contract before relying on data-location claims; benchmark glossary/context behavior on the same held-out set.

Official references:
- https://docs.cloud.google.com/translate/docs/languages
- https://docs.cloud.google.com/translate/docs/overview
- https://docs.cloud.google.com/translate/data-usage
- https://cloud.google.com/products/translate/pricing

### Microsoft Azure Translator

Microsoft's current matrix lists Persian, Turkish and Arabic for cloud text translation, language detection and custom translation; its table identifies LLM/adaptive support per language. Feature columns must be checked for all 12 Lottorito locales: cloud NMT support does not imply LLM or custom-model support. Microsoft says text-translation customer content is not persisted. Regional behavior differs by capability and endpoint; global endpoints may route outside the originating geography. Verify region/data-zone and model availability for the exact path.

Evaluation implications: primary challenger to Google for NMT and LLM; verify feature-level coverage for all target locales and directions; compare terminology customization, context, latency and price on identical data.

Official references:
- https://learn.microsoft.com/azure/ai-services/Translator/language-support
- https://learn.microsoft.com/azure/ai-services/Translator/data-privacy-security
- https://learn.microsoft.com/azure/ai-services/Translator/region-support
- https://learn.microsoft.com/azure/ai-services/Translator/secure-deployment

### DeepL API

DeepL documents a dynamic /v3/languages endpoint returning language support by resource and feature, including glossary and auto-detection. The currently accessible public API language page does not expose a directly verifiable Persian entry in its rendered content. Do not infer Persian API support from product reputation or assume API feature parity with its consumer translator.

Disposition: conditional candidate only. Capture the live /v3/languages response, plan, exact feature availability, data-residency and deletion terms. If Persian is absent for the required API feature, exclude DeepL from Persian-involved paths; do not introduce an undocumented English pivot.

Official references:
- https://github.com/DeepL/api-docs/blob/main/docs/getting-started/supported-languages.mdx
- https://support.deepl.com/hc/en-us/articles/26380849099932-DeepL-infrastructure-and-data-protection
- https://support.deepl.com/hc/en-us/articles/360021200939-DeepL-API-plans

### NLLB-200 and open models

NLLB-200 and FLORES-200 are useful research assets for multilingual baselines and error analysis. The published NLLB model card identifies CC-BY-NC licensing. Treat it as non-commercial research-only unless counsel verifies a different license for the exact artifact and use. Self-hosting does not remove licensing, model quality, GPU, patching, abuse, security, operations or support obligations.

Official references:
- https://huggingface.co/facebook/nllb-200-3.3B
- https://www.nature.com/articles/s41586-024-07335-x
- https://huggingface.co/datasets/facebook/flores

## 2.5 Published language capability snapshot

A document-level check of the current official language matrices gives this preliminary result for the 12 LOT-I18N-001 locales:

| Candidate / capability | Published coverage of target locales | Qualification |
|---|---:|---|
| Google Cloud NMT | 12/12 | Official language list states translation between supported languages; verify exact API method and directions at runtime |
| Google Translation LLM | 12/12 | All 12 target locales appear in the official LLM-supported list; this is capability evidence, not quality evidence |
| Azure Cloud Text Translation | 12/12 | All 12 target locales appear in the Cloud text-translation column |
| Azure LLM translation | 12/12 | Current feature matrix lists LLM translation for the 12 target locales; do not extend this conclusion to Adaptive Custom Translation |
| DeepL API | Not verified | Use live API /v3/languages output and feature flags; the public glossary-language list does not list Persian |
| NLLB-200 | Research coverage | Model coverage is not commercial authorization; published model card is CC-BY-NC |

For Azure, the published language table uses code pt for Portuguese (Brazil) and explicitly states that pt defaults to pt-br. Preserve the project's pt-BR locale and implement a verified provider-code mapping rather than changing the canonical product locale. Google lists pt-BR and zh-Hans explicitly.

This snapshot was checked on 2026-12-02. Provider language tables can change; re-fetch them at E0 and store the response/hash. A 12/12 capability result does not establish all-pair translation quality, dialect suitability, glossary behavior, SLA, regional processing eligibility or production readiness.

Official evidence:
- Google: https://docs.cloud.google.com/translate/docs/languages
- Azure: https://learn.microsoft.com/azure/ai-services/Translator/language-support
- DeepL glossary languages: https://support.deepl.com/hc/en-us/articles/360021634540-About-the-glossary

## 3. Evidence hierarchy

Provider claims and public leaderboards are discovery inputs, not acceptance evidence. Apply this hierarchy:
1. Live API capability response and successful controlled calls for the exact product, model, endpoint, locale and direction.
2. Contractual/privacy/security evidence for the exact plan, region, endpoint and processing path.
3. Reproducible Lottorito domain benchmark with frozen dataset, provider/model configuration and cost/latency telemetry.
4. Blinded bilingual human assessment using an explicit error taxonomy and adjudication.
5. Automatic metrics as scalable diagnostics, not sole release authority.
6. Marketing pages and generic language-count claims as preliminary discovery evidence only.

Each result must record retrieval date, API/version, model, endpoint/region, locale codes, request settings, dataset version, metric implementation/version, evaluator protocol and immutable artifact hashes.

## 4. Language and direction coverage

LOT-I18N-001 target locales: en, zh-Hans, es, hi, ru, ar, fr, pt-BR, ja, de, fa, tr. Full target coverage is all 132 directed non-identity pairs, with independent qualification in each direction. The initial six-direction tranche is sequencing only.

Coverage is a matrix, not a count. Record separately: UI locale; source detection; source and target translation; exact source-target pair; glossary/customization; LLM/adaptive; regional endpoint; and quality evidence by pair and domain.

**Full product target:** all 12 LOT-I18N-001 locales and all 132 directed non-identity source→target pairs. The six Persian/Turkish/Arabic/English directions are only the first evaluation tranche; they do not narrow the product requirement, the architecture contract or the final acceptance matrix.

The 132 directions must each have an explicit record for provider capability, model/API/feature, region, quality evidence, glossary behavior, privacy eligibility and enablement status. A→B and B→A are separate results. No aggregate score can qualify an untested direction. See LOT-CHAT-LANG-001 for the registry, pair lifecycle and future-locale onboarding contract.

The initial screening corpus may start with 1,200 utterances across the six priority directions, but this is not sufficient to qualify the remaining 126 directions. Expand the corpus and native-review program to cover every direction before claiming complete 12-locale translation coverage. Where evidence is missing, show the pair as unavailable or explicitly fallback-only; never imply universal coverage.

No silent English pivot is allowed. Any pivot route must be declared, benchmarked end-to-end and approved; it must not be presented as direct translation.

## 5. Benchmark corpus

Create a project-owned, versioned synthetic or properly licensed corpus. Do not export production customer transcripts without separate legal basis, minimization, approval and consent/notice analysis.

Proposed screening pilot: 200 source utterances per direction across the six Persian/Turkish/Arabic/English directions, 1,200 total. This is a practical screening set, not a universal statistical sample size; expand after variance and confidence-interval analysis.

Each item records a stable case ID, source/target locale, source message, permitted preceding context, domain/risk label, expected intent, protected-token manifest, reference translation where feasible, dialect/script metadata, ambiguity notes, provenance/license and dataset version.

Stratify across:
- greetings, short informal messages and ordinary support;
- deposits, withdrawals, payment status, fees, refunds and transaction disputes;
- account access, authentication, profile and security terms;
- affiliate, commission, referral and reporting terminology;
- dates, amounts, currency codes, percentages, IDs, URLs and structured references;
- typos, missing punctuation, transliteration, code-switching and mixed scripts;
- ambiguous short messages requiring context;
- polite, frustrated, urgent and sensitive tone;
- Modern Standard Arabic plus selected target-market dialects;
- colloquial Persian and Turkish variants relevant to target users.

Include multi-turn slices. Evaluate a message without context and with permitted context separately. Context must be minimal and bounded; do not send the full transcript by default.

Separate development/tuning data from a sealed test set; prevent duplicate/near-duplicate leakage; freeze references before provider comparison. Use at least one independent native bilingual reviewer per direction and a second reviewer for high-risk items; adjudicate disagreements. Evaluators are blind to provider identity and outputs are randomized.

## 6. Evaluation framework

### Human evaluation

Use ISO 5060:2024 guidance for evaluator competence, sampling and analytic error evaluation. Use an MQM-style taxonomy:
- accuracy: mistranslation, omission, addition, unresolved ambiguity;
- terminology: domain, product, payment and financial terms;
- fluency: grammar, syntax, spelling and punctuation;
- locale conventions: script, date/number conventions, dialect and register;
- pragmatic quality: politeness, urgency, empathy and intent preservation;
- formatting: RTL/LTR, mixed-script readability and protected tokens.

Record severity as critical, major, minor or neutral. Define project-specific weights and adjudication rules before scoring; do not describe local weights as ISO-prescribed.

### Automatic metrics

Where model support is valid, use COMET or COMETKiwi, chrF, BLEU only as a historical/diagnostic comparator, exact terminology/token checks, and task-specific semantic/intent checks on a curated contrastive set.

Pin exact metric model, package version, precision, reference strategy and configuration. Store metric signatures and artifact hashes. Do not compare scores across different configurations as interchangeable. Automatic scores must never override a critical human-identified financial or semantic error.

### Operational measurements

Measure by language direction and message-length band:
- p50/p95/p99 end-to-end translation latency;
- queue wait, provider response time and timeout rate;
- availability/error rate, retries and fallback rate;
- cost per 1,000 messages and per million billable characters;
- input/output character ratio and detection overhead;
- glossary/context effect on quality and cost;
- rate limits, concurrency limits and quota behavior.

Use the same load profile and region assumptions for every candidate.

## 7. Proposed release gates

These are proposed Lottorito gates, to be ratified after baseline review:
1. **Protected data integrity:** 100% exact preservation of transaction IDs, account references, URLs, currency codes and typed numeric placeholders after restoration. Any unapproved mutation blocks release.
2. **Critical semantic errors:** zero unresolved critical errors in the financial/security challenge set. Every critical error requires root-cause analysis, a regression test and re-evaluation.
3. **Meaning and intent:** no material omission, negation reversal, changed instruction, altered transaction state or invented fact in accepted release samples.
4. **Human quality:** set a minimum per direction through blinded bilingual review; do not pool a strong pair to hide a weak one.
5. **Coverage:** enable only verified directions and dialects. Others remain unavailable or explicitly fallback-only.
6. **Privacy/security:** signed provider terms, approved processing region/endpoint, data minimization, secret redaction, tenant isolation and retention/deletion controls.
7. **Reliability:** original chat delivery continues when translation fails; bounded retry, idempotency, ordering and safe fallback pass fault-injection tests.
8. **Cost/latency:** p95/p99 and unit-cost budgets are approved from measured workload and commercial assumptions before production activation.

Suggested initial human-review target: at least 95% of sampled messages rated acceptable for intended meaning and support use, with no critical error in the challenge set. This is a proposed product threshold, not an external standard; calibrate it by language pair and risk class before it becomes binding.

## 8. Provider decision method

Do not choose by a single weighted average that can hide critical failures. Apply hard gates first, then compare eligible candidates on human quality by direction/risk, terminology and token integrity, privacy and regional processing, contract suitability, latency/reliability, low/expected/peak cost, pair breadth/dialect behavior, glossary/context adaptation, observability, support, rate limits and exit/export risk.

A candidate failing any hard gate is ineligible regardless of aggregate score. Publish a scorecard with confidence intervals and an explicit trade-off narrative. Keep a second eligible provider where practical, but do not implement automatic cross-provider fallback until privacy, quality consistency, cost and data-boundary behavior are approved.

## 9. Execution plan

- **E0 — Capability verification:** retrieve exact language/feature matrices; make minimal non-sensitive test calls; capture endpoint/region, model, quotas and contract evidence.
- **E1 — Corpus and rubric:** create the 1,200-item pilot dataset, references, challenge set, reviewer instructions and sealed split.
- **E2 — Offline bake-off:** run Google NMT, Google Translation LLM/adaptive where available, Azure NMT and Azure LLM where available; include DeepL only if its API capability gate passes.
- **E3 — Blind human evaluation:** MQM-style annotation, pairwise preferences, adjudication and error analysis by direction.
- **E4 — Operational benchmark:** concurrency, p95/p99 latency, timeout/retry behavior, cost and regional endpoint checks.
- **E5 — Independent review and decision:** publish evidence bundle, exceptions, residual risks and provider recommendation for owner approval.
- **E6 — Only after approval:** implement provider-neutral adapter and shadow-mode integration; do not show translations to customers until runtime security, privacy, QA and rollback gates pass.

## 10. Governance and open questions

Explicit owner/legal/security decisions remain required for initial production locales and dialects; approved processing jurisdictions and data residency; customer notice/consent and retention/deletion of source and derived text; tenant-selected versus platform-approved providers; glossary authoring roles; agent confirmation or bilingual escalation for high-risk categories; monthly budget, tenant quota and p95/p99 SLO; and fallback behavior when a pair/provider is unavailable.

## 11. Research references and limitations

- LOT-CHAT-LANG-001, Chat Translation Language Registry and Extensibility Contract: `chat-translation-language-registry.md`
- IETF RFC 5646 / BCP 47: https://www.rfc-editor.org/rfc/rfc5646
- IETF RFC 4647: https://www.rfc-editor.org/rfc/rfc4647
- Unicode CLDR: https://www.unicode.org/reports/tr35/

- ISO 5060:2024: https://www.iso.org/standard/80701.html
- Freitag et al., Experts, Errors, and Context: https://research.google/pubs/experts-errors-and-context-a-large-scale-study-of-human-evaluation-for-machine-translation/
- Zouhar et al., Pitfalls and Outlooks in Using COMET, WMT 2024: https://www2.statmt.org/wmt24/pdf/2024.wmt-1.121.pdf
- WMT24 Metrics Shared Task: https://research.google/pubs/are-llms-breaking-mt-metrics-results-of-the-wmt24-metrics-shared-task/
- Taguchi et al., Languages Still Left Behind, EMNLP 2025: https://aclanthology.org/2025.emnlp-main.1018/
- NLLB-200 / FLORES-200: https://www.nature.com/articles/s41586-024-07335-x

**Release constraint:** this protocol authorizes research and controlled evaluation only. It does not approve a provider, purchase, integration, production processing or customer-facing translation.
