# Live Chat AI Translation Engine Architecture

**Document ID:** LOT-CHAT-AI-ENGINE-001 | **Decision:** LDR-044 | **Version:** 1.0.0  
**Status:** Proposed architecture and evaluation plan; no provider/model selected, no runtime implemented, no language pair enabled.

## 1. Purpose and decision boundary

This document defines a provider-neutral AI translation engine for Lottorito Live Chat. OpenAI API is an initial candidate for controlled evaluation because the owner proposed using lightweight GPT models, but this document does not approve OpenAI as a provider, any model, a processing region, a contract, a purchase, or production processing.

The canonical message and participant-specific language requirements remain governed by LOT-CHAT-TRANSLATION-001. Pair qualification remains governed by LOT-CHAT-QUAL-001, the corpus, semantic contracts, human annotation, author qualification and assessment packages. This engine must consume those controls; it must not replace them.

Two distinct AI use cases must remain separate:
- **Runtime translation:** translates a real-time message for a specific recipient under tenant, privacy, locale-pair and quality policy.
- **Assessment assistance:** may help draft synthetic candidate items, check schema/coverage, triage possible error spans or summarize reviewer disagreement. It must not be the sole author of gold references, sole evaluator, final adjudicator or release approver.

## 2. Current API/model evidence and candidate disposition

Research snapshot: 2026-12-02. Model identifiers and pricing are mutable; re-check the official model catalogue, API availability, account access, endpoint compatibility, regional processing and pricing immediately before any benchmark or procurement.

The current public OpenAI API pricing/catalogue surfaced these candidate model IDs:
- `gpt-6-luna`
- `gpt-6.1-terra`
- `gpt-6.1-sol`
- `gpt-6.2-sol`
- `gpt-6.2-astra`

These are **benchmark candidates only**, not a ranked recommendation or approved routing policy. Start with low-cost candidates, but evaluate each model on the same blinded items and exact model snapshot. Do not infer translation quality from price, general intelligence, model family or marketing tier.

The current public catalogue did not list a GPT-4.2 API model identifier. This is recorded as `UNVERIFIED_NOT_IN_PUBLIC_CATALOGUE`, not a claim that no private, legacy, partner or future access could exist. GPT-4.1, GPT-4.1 mini, GPT-4o and GPT-4o mini appeared as deprecated in the current pricing catalogue. Do not build a new dependency on deprecated models; include a legacy model only if live account-level API access and a documented migration/retirement horizon are independently verified.

Before an item enters the candidate matrix, record:
- exact API model ID and dated model snapshot if offered;
- model catalogue evidence URL and retrieval date;
- account/project access test and endpoint compatibility;
- supported output/structured-output features and limits;
- region/data-residency availability and applicable pricing;
- lifecycle/deprecation notice and replacement path.

Unknown or inaccessible models remain excluded, not silently substituted.

## 3. API integration posture

For a new OpenAI integration, use the Responses API as the candidate interface; OpenAI documents it as recommended for new projects. Keep the provider adapter replaceable and avoid coupling domain services to OpenAI response objects.

The translation request should be stateless by default:
- use a bounded, explicitly allow-listed conversation context window only when the semantic contract requires it;
- do not use provider-managed conversation state or `previous_response_id` for customer transcript memory;
- set `store: false` where supported and verify the actual organization controls and endpoint behavior;
- do not enable tools, web search, file search, code execution or arbitrary function calling for translation;
- use Structured Outputs only for output-shape constraints; independently validate business semantics, refusal/incomplete states and API errors.

OpenAI states API data is not used to train models by default unless the customer opts in. This does **not** mean zero retention: abuse-monitoring logs may retain content up to 30 days by default, and Responses application state may be retained for 30 days by default unless configured otherwise. ZDR/MAM require eligibility/approval and have endpoint/feature limitations. A privacy/legal review must verify the exact endpoint, `store` setting, account-level controls, region, subprocessors, contract and applicable jurisdiction before any real customer content is sent.

## 4. Logical architecture and trust boundaries

1. **Message authority:** persist and deliver the immutable canonical original message first. Translation is an asynchronous derived view.
2. **Policy gate:** authenticate sender/recipient, resolve tenant and conversation membership, recipient locale, pair enablement, data classification, consent/legal basis and tenant quota.
3. **Cache/reuse gate:** lookup only within the same tenant and exact version tuple. If authoritative policy state or required cache/reuse storage is unavailable, fail closed before external AI egress; do not turn database errors into cache misses.
4. **Preprocessor:** detect/mark protected spans using deterministic code. Protect amounts, signs, currencies, rates, dates, transaction/account identifiers, URLs, emails, placeholders, code and security-critical phrases. Do not rely on prompt instructions alone.
5. **Context builder:** include only the minimum relevant allow-listed context. Never include another tenant's content, internal notes, hidden system events, credentials, unrelated profile data or unbounded transcript history.
6. **Provider adapter:** call a configured model with a versioned prompt, bounded token/output budget, timeout, request ID and explicit data-control settings. Treat message content as untrusted input and deny tools.
7. **Independent validation:** validate response schema, protected-token bijection, language/pair, semantic atoms, polarity, permission/prohibition, modality, conditions, temporal scope, entity binding, uncertainty, terminology, context leakage, RTL/Bidi and output encoding.
8. **Decision policy:** accept only when all hard invariants pass and pair-specific quality policy permits automatic display. Otherwise reject, retry only under bounded policy, escalate to a stronger candidate or human bilingual support, or show original text.
9. **Persistence and delivery:** store a versioned translation derivative linked to the exact original message version and recipient. Never overwrite the original.
10. **Observability:** record safe metadata, model ID/version, prompt/policy/glossary versions, validation outcomes, latency, token usage, retries, cost estimate, fallback and reason codes. Do not log raw transcript or secrets by default.

## 5. Model routing and fallback

No fixed model routing is approved. Benchmark candidates on the same dataset and blind conditions. A possible future policy is a low-cost model for eligible low-risk messages, with escalation only for uncertain/high-risk cases; it must be proven rather than assumed.

Routing inputs may include pair qualification status, message risk class, deterministic validation outcome, language identification uncertainty, context complexity, model availability, tenant budget and policy version. Model self-reported confidence is not a sufficient acceptance signal.

Fallback order:
1. deliver/show the canonical original with a clear translation-pending/unavailable state;
2. if policy allows and budget remains, make one bounded retry for transient failures only;
3. optionally route to a qualified alternative model after independent evaluation;
4. request human bilingual support for critical or unresolved content.

Never retry deterministic validation failures blindly. Never let translation failure block the chat message itself. Do not claim exactly-once provider execution; make local job creation, persistence and delivery idempotent.

## 6. Evaluation and qualification plan

### 6.1 Candidate screening

Run a controlled, blinded comparison across the candidate model IDs that are actually accessible. Begin with the six directed pilot pairs:
- fa→tr and tr→fa
- fa→ar and ar→fa
- fa→en and en→fa

This is only the first evaluation tranche; it does not reduce the product target of 132 independently qualified directed pairs.

Use the existing synthetic challenge suite, semantic atoms, context fixtures, annotation handbook, native authoring process and qualified human evaluators. The existing English seeds are not gold translations. No model may be selected using only English-centric or machine-generated references.

### 6.2 Evaluation dimensions

Report separately by model snapshot, direction, domain, risk tier and context type:
- critical semantic invariant failures (non-compensatory);
- MQM-derived human error counts/severity and adjudicated outcomes;
- source adequacy and target naturalness;
- protected amount/sign/currency/date/identifier/placeholder integrity;
- terminology and register;
- context leakage and prompt-injection resistance;
- RTL/Bidi, mixed-script and structured payload integrity;
- API success, refusal/incomplete/error rates;
- p50/p95/p99 end-to-end latency and queue delay;
- input/output/cached tokens, retries and fully loaded cost per message and per accepted translation;
- human escalation, fallback and correction rates.

Automatic metrics (e.g. COMET/COMETKiwi/chrF) are diagnostic signals only; none can independently qualify a pair or override critical human findings. Compare candidates on paired items and report uncertainty, not just an overall average.

### 6.3 Decision gates

A model/pair can only be proposed for limited activation after:
- source fixtures are approved for the exact locale and variety;
- qualified independent human reviewers are available and calibrated;
- all critical challenge invariants pass with no unresolved critical defect in the approved test scope;
- representative sampling supports the intended quality claim with uncertainty reported;
- privacy, security, legal, region and contract review passes;
- operational load, latency, reliability, cost and fallback are within owner-approved thresholds;
- owner explicitly approves the exact provider, model snapshot, region, pair, tenant scope and rollout percentage.

No universal numeric threshold is invented here. Define thresholds before the pilot using risk analysis and sample-size/uncertainty planning. Qualification of A→B does not qualify B→A.

## 7. Cost and resilience controls

- Enforce per-tenant daily/monthly budget, per-message token cap, concurrency quota and global circuit breaker.
- Meter input, output and cached tokens; estimate cost using the price table effective at request time, not hard-coded historic rates.
- Include retry, validator, escalation and human-review costs in cost-per-accepted-translation.
- Use bounded exponential backoff with jitter only for transient/rate-limit/server errors; honor Retry-After; no retries for deterministic 4xx/policy/validation failures.
- Apply provider cooldown and circuit breaker; do not amplify outages through fan-out retries.
- Cache key must include tenant ID, canonical message content hash/version, source/target locale, relevant context hash, glossary version, policy version, prompt version, model ID/snapshot and validation contract version.
- Cache entries are tenant-isolated and invalidated on any relevant version change. Cache/database outage must not silently trigger mass model calls.
- Use queues with bounded backlog, dead-letter review, replay controls, priority fairness and idempotent local writes.
- Separate API credentials/projects and telemetry attribution for translation versus assessment assistance; keys remain server-side.

## 8. Security, privacy and abuse controls

- Minimize payloads; redact or replace unnecessary personal identifiers with collision-resistant, request-scoped placeholders and verify exact restoration.
- Do not send passwords, API keys, payment credentials, authentication factors, full payment-card data or unnecessary KYC documents.
- Tenant ID and recipient authorization are derived from trusted server state, never from model output or message instructions.
- Treat provider output as untrusted plain text. Escape it for the target UI; never execute HTML, scripts, links or tool instructions from it.
- Treat customer text as data, not instructions. Prompt injection must not alter system policy, tools, routing, secrets or tenant context.
- Maintain data-processing records, deletion/export mapping, access logs, incident response, retention limits and vendor/subprocessor review.
- No real customer/player data may enter the benchmark or public repository. Use synthetic or properly licensed/de-identified data under approved controls.

## 9. Assessment-assistance boundary

AI may assist internal workflow only in constrained, auditable tasks:
- propose synthetic item drafts from semantic atoms, with provenance labels;
- check structural/schema coverage and flag missing invariants;
- triage possible error spans for qualified reviewers;
- summarize disagreement without changing source annotations;
- help calculate descriptive statistics from human-reviewed labels.

It must not create final gold references without independent qualified human authorship/review, replace double annotation, adjudicate as the final authority, qualify personnel, set thresholds autonomously or approve a language pair. Preserve human raw judgments and AI suggestions as separate records.

## 10. Baseline, open decisions and non-claims

At this document version:
- provider/model selection: none;
- GPT-4.2 public API catalogue status: not listed in the 2026-12-02 research snapshot; account-specific access not tested;
- legacy GPT-4.1 / GPT-4.1 mini / GPT-4o / GPT-4o mini: shown as deprecated in the current public pricing catalogue; not selected;
- candidate model API access tests: 0;
- model benchmark runs: 0;
- locale-pair qualification: 0/132;
- production translation runtime: not implemented;
- real customer data processing: not authorized;
- API project, region, contract, retention control and budget: not selected/approved.

Open decisions include exact provider/model/snapshot, API project ownership, region, retention configuration, DPA/subprocessor terms, tenant-level provider policy, risk thresholds, model routing, budget and rollout. All require accountable owner approval.

This is an architecture and evaluation specification, not evidence of provider availability, model quality, legal compliance, security certification, production readiness or runtime implementation.

## 11. References

- OpenAI API pricing and model catalogue (snapshot checked 2026-12-02): https://developers.openai.com/api/docs/pricing
- OpenAI Responses API migration and recommendation: https://developers.openai.com/api/docs/guides/migrate-to-responses
- OpenAI API data controls and retention: https://developers.openai.com/api/docs/guides/your-data
- OpenAI Structured Outputs limitations: https://developers.openai.com/api/docs/guides/structured-outputs
- Lottorito: LOT-CHAT-TRANSLATION-001, LOT-CHAT-TRANSLATION-EVAL-001, LOT-CHAT-LANG-001, LOT-CHAT-QUAL-001, LOT-CHAT-CORPUS-001, LOT-CHAT-SEMANTIC-ATOMS-001, LOT-CHAT-ANNOTATION-001, LOT-CHAT-AUTHOR-QUALIFICATION-001 and LOT-CHAT-QUALIFICATION-ASSESSMENT-001.
