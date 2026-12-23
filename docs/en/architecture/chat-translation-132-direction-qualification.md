# 132-Direction Chat Translation Qualification and Benchmark Plan

**Document ID:** LOT-CHAT-QUAL-001 | **Decision:** LDR-037 | **Version:** 1.0.0 | **Status:** Proposed evaluation protocol; not executed

## 1. Purpose and non-claims

This plan turns the 12-locale requirement in LOT-CHAT-LANG-001 into a reproducible, risk-based qualification process for every directed, non-identity source→target pair. It does not select a provider, approve a model or region, set a commercial contract, authorize processing of customer data, or claim that any direction is ready.

The machine-readable companion `chat-translation-132-direction-matrix.csv` is the canonical tracking register for the 132 pair identities. Its initial statuses are deliberately unassessed. A row is not a pass merely because a provider lists both languages.

## 2. Scope and pair identity

The baseline locales are `en`, `zh-Hans`, `es`, `hi`, `ru`, `ar`, `fr`, `pt-BR`, `ja`, `de`, `fa`, and `tr`. For 12 locales, N × (N − 1) = 132 directed pairs. A→B and B→A are separate qualification units.

Pair identity is the exact canonical BCP 47 source tag plus target tag. Do not silently collapse script or region variants. Provider-specific codes are adapter mappings, not product identifiers. Future locales add N new outgoing and N incoming directions when added to a registry of N locales; adding the 13th locale to this 12-locale baseline therefore adds 24 directed pairs.

## 3. Three independent gates

Every pair is evaluated through three non-substitutable gates:

1. **Capability (CAPABILITY):** current official provider evidence and a controlled API probe establish that the exact source→target direction, model, API operation, feature, endpoint and region are supported. Source-language and target-language support must both be verified. Detection, transliteration, document translation, adaptive translation and text translation are not interchangeable capabilities.
2. **Quality qualification (QUALITY):** blinded human evaluation on a representative, held-out support corpus demonstrates that the exact provider/model/version/direction meets owner-approved, risk-specific criteria. A generic provider language list or aggregate multilingual score cannot satisfy this gate.
3. **Operational/privacy eligibility (OPERATIONAL):** privacy/legal/security review, region and data-flow approval, contract terms, latency/cost budgets, failure behavior, retention/deletion, auditability and tenant policy permit the exact route.

The pair is ENABLED only when all three gates pass for the same provider/model/API/feature/region/version tuple and the tenant policy allows it. A changed model, API version, glossary, prompt, routing policy, region or material provider change triggers impact assessment and potentially requalification.

## 4. Evidence states

Use explicit, non-ambiguous states:
- Capability: `NOT_ASSESSED`, `SUPPORTED_EVIDENCE_PENDING`, `PASS`, `FAIL`, `INCONCLUSIVE`.
- Quality: `NOT_RUN`, `SCREENING_ONLY`, `PASS`, `FAIL`, `INCONCLUSIVE`, `EXPIRED`.
- Privacy/operations: `NOT_ASSESSED`, `REVIEW_PENDING`, `PASS`, `FAIL`, `INCONCLUSIVE`.
- Enablement: `DISABLED`, `TENANT_ELIGIBLE`, `ENABLED`, `SUSPENDED`.

Never map missing evidence to PASS. A provider outage, rate limit, unsupported feature, reviewer disagreement or insufficient sample is not a quality pass. Keep the prior result and new candidate result separately versioned; do not overwrite historical evidence.

## 5. Provider capability discovery

For each candidate, record provider, product, model, API version/operation, feature (plain text, glossary, context/adaptive, streaming if applicable), source and target codes, endpoint, processing region, retrieval timestamp, official documentation URL, controlled-probe result, request/response contract version and limitations.

Official language discovery endpoints are useful for current capability inventory, but a capability list is only a discovery signal. Confirm exact direction and required feature with a controlled non-sensitive probe. Test the production-intended endpoint and region, not a global endpoint substituted for a regional one. Do not infer language-pair support from a UI list, model card, marketing page, or the presence of two language names.

## 6. Corpus design

Build a versioned, synthetic-first corpus. Do not place customer/player/support transcripts, credentials, personal data or production financial records into an evaluation provider without separate explicit legal, privacy and security authorization.

Stratify each direction across:
- ordinary support language and short conversational turns;
- colloquial speech, spelling variation, typos and incomplete sentences;
- domain terminology: account, verification, commission, revenue, balance, deposit, withdrawal, refund, chargeback, settlement and dispute;
- negation, modality, conditions, uncertainty, warnings and escalation;
- amounts, signs, decimal/thousands separators, percentages, currencies, dates, time zones and calendars;
- identifiers, usernames, ticket references, URLs, email-like strings and opaque tokens;
- placeholders, interpolation variables, HTML/Markdown, emoji and punctuation;
- mixed-language/code-switched messages and borrowed words;
- ambiguous source messages requiring context or clarification;
- Arabic RTL and mixed-script rendering; Persian/Arabic character distinctions; Simplified Chinese script; Brazilian Portuguese conventions; Japanese scripts and honorific/register choices; Hindi script; Russian morphology; and Turkish morphology/agglutination.

For each item preserve source text, intended meaning, scenario/risk tags, expected invariant tokens, locale-specific notes, reference translation(s), author/reviewer provenance and corpus version. Separate development/calibration items from the sealed hold-out set. Prevent leakage of reference translations into prompts or adaptive examples used to score the same hold-out set.

Do not treat synthetic paraphrases of one template as independent samples. Diversify intent, wording, context, speaker, message length and linguistic construction. Include adversarial contrast pairs where one token (negation, decimal point, sign, currency, direction or time) changes the meaning.

## 7. Human evaluation protocol

Use MQM as the primary analytic framework, selecting and documenting the error subtypes relevant to live support. At minimum annotate:
- Accuracy: mistranslation, omission, addition, negation reversal, hallucinated instruction and changed intent;
- Terminology: incorrect or inconsistent domain term, especially financial and account terms;
- Locale conventions: number, currency, date, time, punctuation, script and direction;
- Fluency/linguistic conventions and style/register;
- Audience appropriateness and design/markup/placeholder integrity.

Classify severity with a documented, calibrated rubric. Critical errors are non-compensatory: a high overall score cannot cancel a critical mistranslation. Examples include reversing deposit/withdrawal, changing positive/negative amount, changing a fee/commission rate, reversing a negation, changing recipient/account identity, fabricating a support instruction, or corrupting an authentication/security warning.

Use at least two independent qualified reviewers for each pair's qualification sample, blind to provider identity and candidate ordering where practical. Reviewers must demonstrate source comprehension and native or equivalent professional target-language competence for the exact locale/register. Calibrate on shared anchor items, adjudicate material disagreements with a third qualified reviewer, record inter-annotator agreement and retain rationale for critical/high findings. A single fluent reviewer or automated score is insufficient for release qualification.

## 8. Sample size and statistical discipline

Do not assign one arbitrary sample count to all pairs. Determine sample size per direction from:
- risk tier and consequence of an error;
- expected error prevalence and the maximum tolerable upper confidence bound;
- desired confidence/power and comparison objective;
- diversity/stratification and clustering/design effect;
- reviewer capacity and the cost of false acceptance.

For zero observed events in n independent trials, the one-sided 95% upper confidence bound is approximately 3/n (rule of three). Thus about 300 independent observations with zero events only supports an approximate upper bound of 1%; about 3,000 supports approximately 0.1%. These are illustrations, not approved Lottorito thresholds or a substitute for an exact binomial interval. Correlated templates reduce effective sample size. Report numerator, denominator, confidence interval, strata and exclusions; never report only a percentage.

Recommended staged design:
- **Stage A — inventory:** all 132 rows; no quality claim.
- **Stage B — smoke/screening:** a small balanced challenge set for every direction to expose unsupported routes, gross errors and script/format failures. Mark `SCREENING_ONLY`; it cannot authorize release.
- **Stage C — qualification:** direction-specific, risk-stratified, adequately powered human-reviewed hold-out set, with critical-domain oversampling and predeclared acceptance criteria.
- **Stage D — shadow/limited rollout:** only after all gates pass; tenant-scoped opt-in, visible original text, operational monitoring and immediate disable switch.
- **Stage E — continuous assurance:** sample ongoing traffic only under approved privacy policy; monitor drift, new terminology, critical errors, latency, cost and provider/model changes; periodically renew qualification.

The owner, product, support, finance, security and privacy/legal stakeholders must approve tolerances, risk tiers and sample plans before Stage C. This document intentionally does not invent a universal MQM score or critical-error tolerance.

## 9. Automatic diagnostics and metric use

Use COMET/XCOMET, quality-estimation models and lexical/structural checks as secondary diagnostics for triage, regression detection and candidate ranking. Pin exact model/version, code, preprocessing, language tags, precision and runtime. Validate metric behavior against human judgements for each evaluated language/domain. WMT research shows metric rankings can vary and that challenge sets plus human assessment remain necessary.

BLEU, chrF or exact-match checks can help detect regressions or protected-token damage, but they do not establish semantic adequacy. Back-translation is not independent proof of correctness: two translation errors can cancel or a fluent round trip can preserve a wrong meaning. No automatic metric can waive human review of critical-risk cases.

## 10. Runtime and operational measurements

For the exact intended route measure:
- end-to-end translation latency from message acceptance to recipient-visible translation, including queueing and retries; report p50/p95/p99 and sample count;
- provider processing latency separately from internal queue/serialization latency;
- timeout, rate-limit, retry, fallback, partial/streaming and permanent-failure behavior;
- cost per message and per normalized character/token, including retries, glossary/context features and cache effects;
- throughput and concurrency under representative tenant workloads;
- availability and circuit-breaker behavior;
- privacy region, subprocessors, retention, deletion, training-use terms and audit evidence;
- tenant isolation, data minimization, access controls and secret handling.

Latency/cost thresholds remain TBD until workload, geography, contract and service expectations are approved. Fallback is permitted only to another independently qualified and privacy-eligible route for the same exact direction. Otherwise show the immutable original and an explicit translation-unavailable state; never silently send source text as if it were translated.

## 11. Pair-level release decision

A pair may be enabled only when the evidence bundle contains:
1. exact pair and locale-registry version;
2. provider/model/API/feature/endpoint/region/version tuple;
3. official capability evidence and controlled probe;
4. corpus version, split, sample design and sealed hold-out manifest;
5. reviewer qualifications, calibration, annotations, adjudication and agreement;
6. MQM score distribution by severity/type, critical-error count and confidence intervals;
7. automatic metric versions and their human-correlation caveats;
8. latency/cost/reliability report under stated workload;
9. privacy/security/legal approvals and data-flow/retention terms;
10. owner-approved acceptance criteria, reviewer sign-off and expiry/requalification triggers.

The enablement decision is conjunctive, pair-specific and tenant-scoped. No portfolio-wide average can conceal a failed direction. A single critical error blocks the affected candidate pending root-cause analysis, correction and a fresh independent hold-out evaluation. A fail in one direction does not automatically fail its reverse direction, but it does prohibit symmetric claims.

## 12. Change control and future locales

When adding a locale:
1. register a canonical BCP 47 tag and metadata (script, direction, display name, matching rules and locale formats);
2. complete UI/product localization and native linguistic review;
3. discover provider source/target and feature support without changing the product canonical tag;
4. create all new directed pair identities with `NOT_ASSESSED` states;
5. create a locale-specific corpus, reviewer plan and risk assessment;
6. qualify each new direction independently;
7. approve privacy/region/operations and tenant enablement;
8. monitor and periodically requalify.

A new locale must not alter existing pair evidence unless a shared provider/model/registry change materially affects it. Registry version, corpus version, provider/model/API version, glossary and policy versions must be retained for reproducibility.

## 13. Normative and research references

- ISO 5060:2024, *Translation services — Evaluation of translation output — General guidance*: https://www.iso.org/standard/80701.html
- MQM Council, *Error Typology*: https://www.themqm.org/mqm-pillars/typology/
- MQM Council, *Scoring Models*: https://www.themqm.org/mqm-pillars/the-mqm-scoring-models/
- Freitag et al., *Are LLMs Breaking MT Metrics? Results of the WMT24 Metrics Shared Task*, WMT 2024: https://www2.statmt.org/wmt24/pdf/2024.wmt-1.2.pdf
- Zouhar et al., *Pitfalls and Outlooks in Using COMET*, WMT 2024: https://www2.statmt.org/wmt24/pdf/2024.wmt-1.121.pdf
- Google Cloud Translation, supported languages API: https://docs.cloud.google.com/translate/docs/reference/rest/v3/SupportedLanguages
- Microsoft Translator documentation: https://learn.microsoft.com/en-us/azure/ai-services/translator/
- BCP 47 / RFC 5646 and RFC 4647: https://www.rfc-editor.org/rfc/rfc5646 and https://www.rfc-editor.org/rfc/rfc4647

## 14. Current disposition

The 132 pair identities are enumerated in the companion CSV. All rows start `NOT_ASSESSED` / `NOT_RUN` / `DISABLED`. No provider capability, human benchmark, privacy/legal review, operational measurement, production integration or customer-facing availability is claimed. This is a proposed design and evaluation protocol only.
