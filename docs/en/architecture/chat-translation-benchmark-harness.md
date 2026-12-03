# Offline Live Chat Benchmark Harness

**Document ID:** LOT-CHAT-BENCHMARK-HARNESS-001 | **Decision:** LDR-046 | **Version:** 1.0.0  
**Status:** Offline mock harness only; no external provider adapter; no API call; no model or locale pair qualified.

## 1. Purpose and strict boundary

This package establishes a reproducible, provider-neutral execution contract and a local-only reference harness for testing benchmark orchestration. It deliberately implements **only a deterministic mock provider**. It is not the Live Chat translation runtime and is not an OpenAI integration.

The harness demonstrates input validation and synthetic-only gating, deterministic seeded case ordering, stable per-case idempotency key reuse across retries, explicit retry classification and bounded attempts, response-shape and overlap-aware protected-token multiset checks, strict response/usage validation, and schema-validated manifests and JSONL artifacts, and offline tests for success/transient/non-retryable/token-mutation paths.

It cannot demonstrate translation quality, semantic correctness, native-language naturalness, model/API availability, Provider behavior, tenant isolation in a running service, latency, billing, privacy compliance or production readiness.

## 2. Architectural separation

1. **Dataset loader:** accepts a versioned JSON input marked exactly SYNTHETIC; rejects other classifications and malformed cases.
2. **Runner/orchestrator:** orders cases deterministically from a recorded seed, enforces case/attempt limits, creates a run-scoped idempotency key and coordinates the adapter.
3. **Provider adapter contract:** exposes a narrow translate(request) interface. Only MockProviderAdapter is implemented. No HTTP client, SDK, credentials, DNS, socket or network code is present.
4. **Independent checks and artifact writer:** checks response shape and exact protected-token counts, records semantic evaluation as NOT_EVALUATED, and writes a manifest plus JSONL results atomically.

A future OpenAI adapter must be a separate, reviewed change. It must not be added by changing a provider name in a fixture or configuration file.

## 3. Input contract

The input document contains schema_version, data_classification=SYNTHETIC, and cases with stable IDs, source/target locale-tag strings, source text, explicit protected tokens, an offline mock response/error sequence and an expected harness outcome. The loader applies a syntactic BCP 47-shaped check, not full IANA registry canonicalization. Runtime limits now cover dataset bytes (1 MiB), aggregate text payload (512 KiB), description/source/response text length (2,000/20,000 characters), locale and identifier lengths, at most 100 protected tokens per case, token length (512 characters), and at most 10 mock events per case. The complete top-level dataset contract (required/allowed fields, schema version, SYNTHETIC classification and description length), case schema, text/token/event limits, bounded `retry_after_ms` (0–2,147,483,647), bounded usage counters (0–2,147,483,647 each), and aggregate text budget are re-applied to in-memory runner inputs; callers cannot bypass loader limits by constructing Python objects directly. The case-level contract is also enforced independently by `MockProviderAdapter`. The JSON Schema mirrors these numeric bounds. Direct Python entry points also require exact built-in JSON-compatible container and scalar types (rather than accepting custom subclasses). The mock adapter snapshots its input sequences and is fingerprint-bound to the exact case collection passed to `execute_run()`; mutated or mismatched case collections are rejected. Returned mock response text and usage are independently bounded before hashing or artifact creation. Input bytes are decoded as UTF-8 strictly (UTF-16/UTF-32 byte streams and unpaired Unicode surrogates are rejected); before parsing, a string-aware scanner caps JSON nesting at 64 levels (brackets inside quoted/escaped strings do not count), and parser recursion errors are converted to controlled HarnessError failures. The JSON parser also rejects duplicate object keys and non-standard numeric constants.

Mock sequences are test controls, not model outputs, gold translations or benchmark references. They must never be copied into a quality-evaluation corpus as model evidence.

The public fixture contains only synthetic smoke-test strings. The SYNTHETIC label is a caller assertion, not automated PII detection or proof of synthetic provenance; the loader cannot discover whether arbitrary free-text fields contain real personal/customer data. This package is not a secure data-ingestion boundary. Keep the public fixture fixed to approved synthetic examples. Do not add real customer/player transcripts, personal data, credentials, secure answer keys, seeded human-assessment mutants or private reviewer material. Case identifiers are restricted to `SMOKE-*`/`CASE-*`, scenario identifiers to the approved `GEN`/`FIN`/`SEC`/`CTX`/`FMT`/`OPS` families, run IDs to canonical UUIDs, and ordering seeds to unsigned 64-bit integers. These syntactic constraints reduce accidental identifier leakage but are not PII detection; never encode names, emails, phone numbers, account IDs or secrets in identifiers or free text.

## 4. Run identity and reproducibility

Each run records a canonical UUID run ID and UTC creation time, harness/protocol version and document ID, input schema ID, optional source revision (only a canonical 40- or 64-character lowercase hexadecimal Git commit SHA; any other environment value is omitted), canonical SHA-256 of the parsed dataset object (canonical UTF-8 JSON with sorted keys and compact separators, so whitespace/key-order changes do not alter the digest), Python version, an unsigned 64-bit ordering seed and resulting case order, adapter name/version, attempt limit and retry-policy version, explicit retryable categories, external-network/customer-data flags (both false), semantic evaluation state (NOT_EVALUATED) and artifact schema version. `customer_data_used=false` is a caller assertion under the declared synthetic-only contract, not an independently verified fact; the harness does not inspect free text for PII.

Order is derived by sorting on SHA-256 of the numeric seed plus case_id; the same input and seed yield the same order. The seed is deliberately numeric so arbitrary user text cannot be copied into the manifest. This seed is not statistical random sampling and does not create a representative corpus.

The loader returns the canonical dataset digest, and `execute_run()` recomputes and verifies it against the exact in-memory dataset before creating a manifest; a syntactically valid but unrelated digest is rejected. A per-case idempotency key is derived from run ID and case ID and reused across attempts. This tests local retry identity only; it does not promise exactly-once execution by an external provider.

## 5. Retry contract

The input contract accepts only a finite error-category allow-list: rate_limit, server_overloaded, transient_timeout, authentication, authorization, quota, billing, invalid_request, unsupported_configuration, policy, refusal and unknown. Only the first three are retryable: rate_limit, server_overloaded and transient_timeout. Unknown free-form provider error strings are rejected rather than copied into artifacts.

Authentication/authorization, invalid request or unsupported configuration, billing/quota hard limits, policy/refusal, response-schema/protected-token validation failures, and unknown/unclassified errors are non-retryable.

Attempts are bounded to 1–3. The mock harness records a retry-delay recommendation but does not sleep. A future live adapter must honor valid Retry-After as a minimum, add jitter, enforce an overall deadline and retry budget, and ensure SDK retries are disabled or included in the same total attempt budget. Do not nest independent retry loops. A timeout does not prove the provider did not process the request.

No semantic output failure is retried automatically. No model fan-out or silent fallback is implemented.

## 6. Validation contract

The current offline harness performs required response fields/non-empty UTF-8 text checks bounded to 20,000 characters, token-usage shape checks with each non-negative integer counter capped at 2,147,483,647 when usage is supplied, and exact protected-token multiset comparison including multiplicity. Oversized response text is rejected before UTF-8 encoding, whitespace normalization or hashing, and its output digest is null; the artifact verifier enforces that boundary. A supplied `usage` field must be an object containing both bounded integer counters, and a supplied `retry_after_ms` must be a bounded integer; explicit JSON `null` is rejected for either field, while omission means the value is unavailable.

It does **not** implement language identification, semantic-atom equivalence, polarity/condition/entity binding, MQM, RTL/Bidi safety, prompt-injection assessment, source adequacy or target naturalness. Those remain explicit future validators and human-evaluation work. Token preservation is necessary for some cases but is not semantic correctness.

A token mismatch is a hard harness rejection and is not retried. Overlapping exact string occurrences are counted (the search advances one character after each match); each token scan stops as soon as its observed count exceeds the expected multiplicity, avoiding unnecessary full-text scans on excess matches. Unicode normalization, punctuation rewriting or approximate matching cannot hide a mutation.

## 7. Artifacts and privacy

A successful offline run writes manifest.json (recorded run metadata and dataset digest) and results.jsonl (one record per case, including outcome, attempts, request IDs, idempotency key, source hash, output hash when the response text is valid UTF-8, protected-token result and semantic_evaluation=NOT_EVALUATED). Invalid Unicode response text is rejected and deliberately receives no output digest.

Each file is staged and atomically replaced; results.jsonl is published before manifest.json, which is the final commit marker and contains the results digest. The writer and verifier enforce exact allow-listed manifest/result/attempt/usage shapes and cross-record invariants: status/expectation consistency, finite reason codes bound to the final attempt outcome and error/validation enums, fixed protocol identity, canonical UTC timestamp and restricted Python release-version grammar, response/error attempt sequencing, retry-category consistency, run/case/attempt binding of idempotency and request IDs, unique case ordering independently recomputed from the manifest seed, attempt ceilings and aggregate usage. Free-form strings are not accepted in persisted metadata fields. The verifier also requires the artifact directory to contain exactly the two expected regular files (manifest.json and results.jsonl), rejecting untracked entries. The writer/verifier reject duplicate JSON keys, non-standard numeric constants, symlink artifact files, oversized artifacts, unknown nested fields and prohibited raw-content/secret keys recursively. SHA-256 detects byte changes relative to the manifest; because the manifest is not signed or anchored in an independent trust store, this is not a cryptographic authenticity guarantee. Consumers must reject a run without a valid manifest and matching results hash. The output directory must be new or empty; existing artifacts are not silently overwritten. Staged files are fsynced and the directory is fsynced where the platform supports it after manifest-last publication. This is not a multi-file transactional filesystem primitive and does not eliminate hostile concurrent path races. The CLI operator must choose an output directory (and parent path) not writable by untrusted concurrent local processes; the harness is not designed to defend a shared attacker-writable directory. If that threat enters scope, use an isolated per-run directory with OS-enforced permissions or a descriptor-relative, no-follow filesystem implementation and adversarial race tests before deployment. Neither raw source text nor output text is copied into result records. The offline runner also rejects every adapter type except the exact MockProviderAdapter class. The smoke fixture itself is synthetic and version-controlled.

A future live adapter must separately specify server-side secret injection/rotation, no API key or Authorization header in logs, payload minimization/redaction, endpoint/region/retention/store and contractual privacy review, tenant/policy/cache authorization before external egress, provider request ID/internal trace ID correlation, usage/rate-limit/billing telemetry, cancellation/deadline/retry/circuit-breaker/budget behavior.

OpenAI's API reference recommends keeping API keys out of client-side code and documents request IDs and rate-limit headers. Its rate-limit guidance requires bounded retries, honoring Retry-After, adding jitter and avoiding nested SDK/application retry multiplication. These are future-adapter requirements, not behavior proven by this mock. [API reference](https://developers.openai.com/api/reference/overview) · [Rate limits](https://developers.openai.com/api/docs/guides/rate-limits)

## 8. Test strategy and acceptance

Run the offline smoke CLI and suite:

    python -m tools.chat_translation_benchmark.harness --input tests/fixtures/chat_translation_benchmark_smoke.json --output-dir /tmp/lottorito-chat-benchmark-smoke
    python -m unittest discover -s tests -p "test_chat_translation_benchmark_harness.py" -v
    python scripts/check_chat_translation_benchmark_harness.py

Required tests cover overlapping protected-token occurrences, strict nested artifact rejection, response usage allow-listing, synthetic-only gating, deterministic ordering, successful mock response, bounded transient retry, non-retryable failure, idempotency-key stability, token omission/mutation/duplication rejection, semantic status NOT_EVALUATED, parseable artifacts/hash matching, overwrite protection and absence of external adapters.

A passing local test suite establishes only tested offline orchestration behavior. It does not qualify a translation model or locale direction.

## 9. Staged extension gates

1. **Offline mock harness:** this package; no network.
2. **Provider contract review:** exact API schema, model snapshot, auth, timeout, cancellation, retry, usage and request-ID mapping; still no live credential.
3. **API eligibility smoke test:** separate authorization, synthetic-only payload, hard request/cost cap, restricted credentials, explicit region and retention review.
4. **Controlled candidate benchmark:** only after LDR-045 readiness, locale-native sources, reviewer qualification and run-manifest freeze.
5. **Production/shadow/canary:** separate privacy/security/legal review and explicit owner authorization; not authorized here.

## 10. Current baseline and non-claims

- Offline mock harness code: present in this PR.
- External API adapters: 0; network calls: 0.
- Real customer data: 0 and not authorized.
- Model benchmark runs: 0; semantic translation evaluation: not implemented by this harness.
- Qualified directions: 0/132.
- Provider/model selection and runtime authorization: none.

The AST guard is a static source check, not an execution sandbox or a security boundary. It detects direct imports, common aliases and selected getattr-based lookups, but does not perform complete data-flow/taint analysis and cannot prove the absence of every reflective or indirect import (for example, alias chains, `builtins.__dict__`/`__builtins__` subscription, or `vars()`-based lookup), native extension, subprocess-mediated behavior or runtime network path. The guard is useful as a narrow regression tripwire only; isolation must come from process/container/OS controls if a future threat model requires it. Structural checks and mock tests do not establish translation quality, statistical validity, human annotation reliability, privacy compliance, security certification or production readiness.

## 11. References

- OpenAI API reference: https://developers.openai.com/api/reference/overview
- OpenAI rate limits: https://developers.openai.com/api/docs/guides/rate-limits
- OpenAI deployment checklist: https://developers.openai.com/api/docs/guides/deployment-checklist
- OWASP Input Validation Cheat Sheet: https://cheatsheetseries.owasp.org/cheatsheets/Input_Validation_Cheat_Sheet.html (pre-parse size/depth bounds, nested schema validation, strict decoding and rejection of malformed Unicode)
- OWASP Secrets Management Cheat Sheet: https://cheatsheetseries.owasp.org/cheatsheets/Secrets_Management_Cheat_Sheet.html
- Python Unicode HOWTO: https://docs.python.org/3/howto/unicode.html (strict decoding/encoding and Unicode string handling)
- Python JSON decoder: https://docs.python.org/3/library/json.html (object_pairs_hook and parse_constant behavior)
- Python filesystem APIs: https://docs.python.org/3/library/os.html (flush/fsync, dir_fd-relative operations, hard links and replace semantics)
- MITRE CWE-367: https://cwe.mitre.org/data/definitions/367.html (time-of-check/time-of-use race conditions)
- OWASP Path Traversal Prevention Cheat Sheet: https://cheatsheetseries.owasp.org/cheatsheets/Path_Traversal_Prevention_Cheat_Sheet.html (symlink races and descriptor/root-constrained opening)
- Go Traversal-resistant file APIs: https://go.dev/blog/osroot (OS-backed root directory handles and platform caveats)
- OWASP Logging Cheat Sheet: https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html
- NIST AI RMF 1.0, MEASURE: https://nvlpubs.nist.gov/nistpubs/ai/NIST.AI.100-1.pdf
- Related: LOT-CHAT-AI-ENGINE-001/LDR-044 and LOT-CHAT-MODEL-BENCHMARK-001/LDR-045.