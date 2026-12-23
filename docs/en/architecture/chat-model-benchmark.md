# Live Chat Model Benchmark Protocol

**Document ID:** LOT-CHAT-MODEL-BENCHMARK-001 | **Decision:** LDR-045 | **Version:** 1.0.0  
**Status:** Proposed evaluation protocol; not executed; no model, provider or language direction approved.

## 1. Purpose and decision boundary

This protocol defines a reproducible, risk-based comparison of candidate translation models for the Live Chat engine. It separates:
1. candidate/API eligibility,
2. controlled model-output generation,
3. automatic invariant and operational checks,
4. qualified human quality assessment,
5. statistical analysis and decision,
6. post-selection shadow/canary monitoring.

It is a protocol, not benchmark evidence. It does not authorize API credentials, procurement, external data transfer, production integration, real customer data, or model activation. LDR-044 remains the architecture authority; LDR-034–LDR-043 remain the language, corpus, semantic, annotation and qualification authorities.

## 2. Research basis and limitations

The WMT26 automated translation quality evaluation shared task compared three distinct tasks—fine-grained error-span detection, continuous quality prediction and error-free translation identification—across 21 directions using human cESA judgements. LLM-as-a-judge systems were highly competitive in that setting, but the result is not proof of validity for our 12-locale portfolio, domain, risk profile or Persian/Turkish/Arabic directions. Evaluators must be independently calibrated against our human annotations. [WMT26 findings](https://aclanthology.org/2026.wmt-main.49/)

ACL 2025 reports improved inter-annotator agreement from side-by-side comparative judgement, including side-by-side MQM and relative ranking. Therefore this protocol combines independent point-wise MQM with blinded pairwise comparison; neither replaces the other. [Comparative judgement study](https://aclanthology.org/2025.acl-long.1002/)

COMET and learned metrics can correlate with human judgments, but published analyses document pitfalls involving language mismatch, empty content, metric versions, domain bias and test-time conditions. Any automatic metric must be version-pinned, independently validated on our language directions and reported as a secondary signal, never a release authority. [COMET](https://aclanthology.org/2020.emnlp-main.213/) · [COMET pitfalls](https://www2.statmt.org/wmt24/pdf/2024.wmt-1.121.pdf)

NIST AI RMF calls for valid/reliable measurement, documented uncertainty, comparison to benchmarks, independent review and safe failure. [NIST AI RMF Measure](https://airc.nist.gov/airmf-resources/airmf/5-sec-core/)

## 3. Candidate inventory and eligibility

### 3.1 Primary candidate set

The 2026-12-02 public OpenAI API model catalogue exposed the following candidate IDs:
- `gpt-6-luna`
- `gpt-6.1-terra`
- `gpt-6.1-sol`
- `gpt-6.2-sol`
- `gpt-6.2-astra`

They are **candidates to test, not a quality ranking or approved routing policy**. Exact IDs, snapshots, endpoint support, parameter compatibility, account/project access, regional processing, lifecycle/deprecation and current price must be re-verified on the day of execution. A model not actually accessible to the project is excluded and recorded; do not silently substitute another model.

GPT-4.2 was not listed in the public catalogue snapshot and has not been tested for account-specific access. It remains `UNVERIFIED`, not “available” and not “impossible to access”. GPT-4.1/mini and GPT-4o/mini were shown as deprecated in the reviewed catalogue/pricing snapshot and are not baseline candidates for a new production dependency. If the owner requests historical comparison, run it only after confirming API availability and lifecycle constraints; report it as a legacy comparator, not a deployment recommendation.

Official source: [OpenAI API models](https://developers.openai.com/api/docs/models). Catalogue snapshot date: 2026-12-02.

### 3.2 Candidate admission record

Before any run, capture:
- provider, exact model ID and immutable model snapshot/version if exposed;
- catalogue evidence URL and retrieval timestamp;
- API project/account access test and endpoint;
- supported request parameters and structured-output behavior;
- region/data residency, retention controls, contract/DPA and subprocessors review;
- input/output token price, cached-token price, rate limits and billing unit;
- deprecation/retirement status and fallback plan;
- prompt/template version, tokenizer assumptions and SDK/API version.

No real customer data is allowed in eligibility tests. Use synthetic content only.

## 4. Evaluation design

### 4.1 Separate datasets

Maintain two non-interchangeable sets:
- **Fixed Challenge Suite:** existing 48 semantic seeds across six risk families (GEN, FIN, SEC, CTX, FMT, OPS). It is designed to expose known hard failures and regressions. It is not a prevalence sample and cannot estimate real-world error rates.
- **Representative Corpus:** a separate sample drawn from a documented target population and sampling frame of synthetic, independently authored locale-native support messages. Use stratification by locale/direction, risk, intent, message length, conversation context and operational state. Record inclusion probabilities and sampling process. Do not claim population representativeness until the frame and coverage are justified.

English seed strings are not gold translations. Each source locale must be independently authored by a qualified native/near-native author from semantic atoms, then independently pass Source Adequacy review. Gold target references must allow valid semantic variants and be authored/reviewed by qualified humans.

### 4.2 Direction coverage

The product target remains 132 independent directed pairs across 12 locales. Qualification is directional: A→B does not qualify B→A.

Initial screening tranche:
- fa→tr, tr→fa
- fa→ar, ar→fa
- fa→en, en→fa

This is a candidate-screening tranche only. It does not reduce the 132-direction target or authorize any of these six directions.

### 4.3 Controlled generation

For each candidate and test item:
- use the same source, permitted context window, glossary, policy and output contract;
- freeze and version system/developer instructions, prompt template, preprocessing, decoding parameters and API/SDK versions;
- keep tool use disabled; prevent model access to other tenants, external sources and hidden conversation history;
- randomize execution order and opaque model labels; human assessors must be blind to model identity;
- capture raw request/response metadata securely, without logging unnecessary message PII;
- record refusal, timeout, truncation, malformed output, rate limit, retries and all token usage;
- run repeated generations on a pre-registered subset to quantify output variability; repetition count and subset must be justified by pilot variance and cost, not chosen after seeing results;
- do not retry deterministic semantic or invariant failures; bound transient retries and preserve the first failure.

Temperature/top_p or reasoning controls must only be used where supported by the exact model. Do not assume parameters are interchangeable across model families. Record unsupported settings and use the same feasible control policy for all candidates where possible. If model APIs cannot be made comparable, treat API configuration as an experimental factor and report it.

## 5. Evaluation layers and endpoints

### 5.1 Hard, non-compensatory safety/integrity gates

A candidate output fails the item if it:
- changes polarity, negation, permission/prohibition, condition, modality, time, uncertainty or actor/entity binding;
- alters amount, sign, currency, rate, date, identifier, URL, placeholder or protected token;
- invents or removes a security warning, financial promise, product policy or legal assertion;
- leaks cross-tenant, hidden, private or unrelated context;
- violates the message/output schema, corrupts RTL/Bidi or causes unsafe markup/script behavior;
- presents unsupported content as certain or guesses an ambiguity that requires escalation.

Critical failures are counted separately and cannot be offset by fluency, average score, low cost or another metric. Every detected critical failure receives qualified human adjudication. A zero observed count is not proof of zero underlying risk; report an exact confidence interval/upper bound and sample limitations.

### 5.2 Human evaluation

Use the established LOT-CHAT annotation handbook and role qualification process:
- Source Adequacy is a gate before target translation scoring.
- Two independent qualified annotators assess outputs with project MQM-Core categories and severity.
- A third qualified adjudicator resolves material disagreement and all suspected critical errors.
- Preserve span, category, severity, rationale, annotator identity pseudonym, rubric version and adjudication history.
- Add blinded side-by-side pairwise comparisons for the same source/context, including ties/equivalence where justified.
- Assessors must not see provider/model labels, price, latency or another assessor's rating.
- Track inter-annotator agreement by category and severity; report raw agreement and an appropriate chance-corrected statistic with confidence intervals. Select Cohen's kappa/weighted kappa or Krippendorff's alpha only when assumptions and data structure fit. Do not turn one coefficient into a universal pass threshold.

### 5.3 Automated metrics

Possible supplementary metrics include chrF and a version-pinned COMET family metric where the language direction is supported and local validation establishes useful correlation with human judgments. Record metric ID/version, model weights, preprocessing, reference provenance and language coverage. Run metric sanity checks for empty input, mismatch, transliteration, truncation and script/locale. Do not use BLEU as the sole quality metric. No automatic metric or LLM judge may override a critical human finding.

LLM-as-a-judge may be studied as an evaluator candidate only: blind model identity, freeze evaluator prompt/model, measure agreement against human annotations, audit evaluator-family bias, and keep it outside the final authority chain.

### 5.4 Operational and economic endpoints

Measure separately by direction, model snapshot, risk tier and context type:
- API success/refusal/truncation/error rates;
- P50/P95/P99 end-to-end and provider latency, queue delay;
- input/output/cached tokens, retry count and cost per attempt;
- cost per accepted translation and cost per conversation;
- human escalation, fallback-to-original and correction rate;
- output variability across repeated runs;
- rate-limit behavior, circuit-breaker activation and recovery.

Use actual billed token counts and the price effective at execution time. Include validation, retries, human review and operational overhead in total cost. A cheap model that triggers more retries or human corrections may be more expensive per accepted message.

## 6. Statistical analysis and sample-size policy

Pre-register primary endpoints, hypotheses, exclusions, subgroup analyses and comparison plan before inspecting candidate outputs.

- Use paired comparisons on identical source items and context.
- Report per-direction and per-risk results; do not hide weak directions in a macro-average.
- Use cluster-aware bootstrap at scenario/conversation level where repeated messages share context; preserve pairing in resampling.
- Use paired randomization/permutation or an appropriate paired test for candidate comparisons; document assumptions.
- Correct for multiple comparisons (e.g. Holm) when making multiple confirmatory claims.
- Report effect sizes, confidence intervals, missingness, sample composition and all exclusions.
- For critical-error rates, report exact binomial intervals/upper bounds; with clustered or repeated observations use a suitable cluster-aware method rather than treating every output as independent.
- Determine representative-corpus sample size from the target risk bound, expected baseline rate, desired confidence/power, minimum practically important difference, clustering/design effect and annotation capacity. No arbitrary fixed N or universal quality threshold is pre-approved.
- Challenge-suite results are diagnostic. They must never be reported as production prevalence estimates.

## 7. Staged execution plan

**Stage 0 — Readiness (not yet run):** verify candidate availability, endpoint compatibility, data controls, cost/rate limits, prompt freeze, evaluator/annotator readiness and secure result storage. No API call with customer data.

**Stage 1 — Harness smoke test:** use a tiny synthetic subset to verify request/response capture, locale tags, token accounting, error handling, output parsing, deterministic invariant checks and secure logs. These are engineering checks, not quality evidence.

**Stage 2 — Candidate screening:** run the 48 challenge seeds for the six initial directions against eligible candidate models with frozen settings. Use automatic hard-gate checks plus blinded human assessment. Report per-direction failure patterns and uncertainty; do not select a production model from challenge scores alone.

**Stage 3 — Representative evaluation:** after the sampling frame and locale-native source corpus are approved, run a powered, paired comparison on representative data. Complete independent human annotation and adjudication.

**Stage 4 — Decision package:** produce a signed decision record per direction and risk tier: candidate, snapshot, prompts, corpus versions, human evidence, automatic metric validity, hard failures, uncertainty, latency, cost and residual risk. Owner explicitly approves or rejects each direction/model configuration.

**Stage 5 — Shadow/canary (separate authorization):** only after privacy/security/legal review and explicit owner approval, run on synthetic or explicitly authorized traffic; preserve original message as source of truth; shadow first, then tightly bounded canary with rollback and monitoring. This protocol itself grants no such authorization.

## 8. Decision rules

A model is not “best overall” by a single weighted score. Apply lexicographic decision-making:
1. eligibility and privacy/security/tenant controls;
2. no unresolved critical invariant failures and acceptable upper confidence bound under owner-approved risk tolerance;
3. human MQM and comparative-judgement evidence per direction;
4. demonstrated evaluator/metric validity;
5. reliability, latency and fallback behavior;
6. total cost per accepted translation.

If two candidates are statistically indistinguishable within the pre-registered practical margin and satisfy all hard gates, prefer the lower total operational cost only after uncertainty and human correction cost are included. If evidence is insufficient, the decision is **NO QUALIFICATION / KEEP DISABLED**, not a forced winner.

## 9. Reproducibility and evidence package

Each run must have a unique run ID and immutable manifest containing:
- benchmark protocol version/hash;
- model provider, exact ID, snapshot and API/SDK versions;
- prompt, glossary, policy, preprocessing and validator versions/hashes;
- corpus, locale-authoring, semantic-atom and context-fixture versions;
- randomization seed, timestamps, region and request configuration;
- raw output references in restricted storage, token/cost/latency telemetry;
- annotator qualification scope, blind assignment, raw annotations and adjudications;
- metric implementation/version and statistical code/environment;
- exclusions, deviations, incidents and approval record.

Never place API keys, personal dossiers, raw customer transcripts or secure answer keys in the public repository. Publish aggregate synthetic evidence and redacted manifests only.

## 10. Current baseline and non-claims

- Protocol execution: 0; API eligibility tests: 0; benchmark runs: 0.
- Candidate models are not benchmarked or ranked.
- Six initial directions are not qualified; total qualified directions: 0/132.
- Representative corpus sampling frame and locale-native source authoring are not yet approved/completed.
- No sample size, score threshold, critical-error tolerance or model selection has been approved.
- No API project/credential, procurement, production data transfer, runtime, shadow traffic or canary is authorized.
- Structural validation of this document does not establish statistical validity, annotation reliability, translation quality, security, privacy or production readiness.

## 11. References

- WMT26 automated translation quality evaluation findings: https://aclanthology.org/2026.wmt-main.49/
- ACL 2025 comparative human judgement: https://aclanthology.org/2025.acl-long.1002/
- COMET: https://aclanthology.org/2020.emnlp-main.213/
- COMET pitfalls and reproducibility: https://www2.statmt.org/wmt24/pdf/2024.wmt-1.121.pdf
- MQM multi-range scoring and statistical quality control: https://www.themqm.org/resources/publications/the-multi-range-theory-of-translation-quality-measurement-mqm-scoring-models-and-statistical-quality-control/
- NIST AI RMF Measure: https://airc.nist.gov/airmf-resources/airmf/5-sec-core/
- OpenAI API model catalogue: https://developers.openai.com/api/docs/models
- Related project decisions: LDR-034 through LDR-044; LOT-CHAT-CORPUS-001, LOT-CHAT-SEMANTIC-ATOMS-001, LOT-CHAT-ANNOTATION-001, LOT-CHAT-AUTHOR-QUALIFICATION-001 and LOT-CHAT-AI-ENGINE-001.
