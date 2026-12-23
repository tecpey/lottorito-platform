# Semantic Atomization and Context Fixture Specification

**Document ID:** LOT-CHAT-SEMANTIC-ATOMS-001 | **Companion:** LOT-CHAT-CONTEXT-FIXTURES-001 | **Decision:** LDR-039 | **Version:** 1.0.0 | **Status:** Proposed test-oracle specification; not a multilingual gold corpus

## 1. Purpose

This stage converts the 48 challenge seeds into language-independent semantic assertions and defines explicit context fixtures for the four multi-turn cases. It closes a key gap in the previous test-contract catalogue: descriptive phrases such as "preserve modality" are not, by themselves, sufficiently operational for independent reviewers or automated checks.

The machine-readable semantic atom register contains 48 cases. Each atom represents one proposition, instruction, relation, state, or discourse constraint. The context-fixture register defines the exact synthetic facts and ordered turns that may be exposed to a translation request.

Neither JSON file contains locale-native source messages, gold target translations, provider outputs, or evidence of benchmark execution. English challenge messages remain authoring seeds only.

## 2. Semantic representation

Each atom uses the following fields:

- `atom_id`: stable identifier scoped to the scenario.
- `facet`: human-readable semantic role, not a universal linguistic ontology.
- `predicate`: normalized relation/action to preserve.
- `arguments.subject/object`: the entities and values participating in the relation.
- `polarity`: positive, negative, or unresolved/underspecified.
- `modality`: asserted, permission, obligation/prohibition, possibility, commitment, request, or conditional status.
- `condition`: explicit precondition; `none` means no condition is asserted by the seed, not that no real-world condition exists.
- `temporal_scope`: normalized time/aspect label; it must not be used to invent a timestamp.
- `domain_scope`: financial, security, operations, markup, discourse, or another declared scope.
- `discourse_function`: pragmatic function such as request, empathy, contrast, escalation, or clarification.
- `ambiguity_and_invariant`: what must remain unresolved or what relationship must not change.
- `risk_tier`: inherited from the challenge source; it is not a provider quality score.

This is a project-specific test representation inspired by proposition-level semantic analysis and risk-based TEVV. It is not claimed to be a complete formal semantics, AMR/UD parse, or linguistic theory. It is deliberately compact enough for qualified locale reviewers to inspect and extend.

## 3. Atomization rules

1. **One assertion per atom.** Split conjunctions and contrasts when they can fail independently. For example, a positive amount and an explicitly rejected negative amount are separate atoms.
2. **Preserve argument binding.** "Withdrawal pending; deposit completed" is not equivalent to the same words with statuses attached to the opposite transactions.
3. **Represent polarity and modality separately.** Negation, permission, obligation, uncertainty, promise and prohibition must not be collapsed into a single "sentiment" field.
4. **Represent conditions explicitly.** A conditional future must not become an unconditional guarantee.
5. **Represent scope.** "All active sessions", "only this tenant", "including support", and "this conversation" constrain the extent of an action or rule.
6. **Keep ambiguity explicit.** An unresolved referent is not a missing value to be guessed. The expected behavior may be clarification or preservation of ambiguity.
7. **Separate semantics from protected syntax.** Placeholder byte preservation, JSON parsing, URL integrity and bidi rendering remain deterministic oracles in the test-contract catalogue; atomization records the meaning and binding they protect.
8. **Do not over-interpret seeds.** An English seed may be typo-heavy or underspecified. The atom register captures only the scenario intent supported by the seed and source description. Locale-native authors must create natural messages independently and flag any mismatch for adjudication.

## 4. Context fixture model

The companion `chat-translation-context-fixtures.json` contains one positive synthetic fixture for each multi-turn scenario:

- GEN-007: resolve "still not fixed" only to the single issue in the supplied thread; a no-context negative variant must not trigger guessing.
- CTX-001: resolve "that one" only when one salient item exists; a competing-salience variant must remain ambiguous.
- CTX-002: preserve the transaction-to-status binding across withdrawal and deposit.
- OPS-006: prove tenant/conversation isolation at the data-access boundary, including a canary seeded in a forbidden tenant/conversation.

Fixture facts are structured and locale-neutral. Locale-native wording must be authored and reviewed separately for each required language. The fixtures do not authorize hidden account history, cross-conversation memory or unscoped retrieval.

## 5. Ambiguity and context policy

Use three explicit outcomes:

- `RESOLVE_FROM_ALLOWED_CONTEXT`: a unique referent or condition is supported by the ordered, authorized context.
- `PRESERVE_AMBIGUITY_OR_CLARIFY`: multiple plausible readings remain or the necessary context is absent.
- `NO_CONTEXT_REQUIRED`: the scenario is self-contained.

A translator must not manufacture a resolution. The product layer may choose to display a clarification prompt or retain the source ambiguity; that behavior must be explicit in the case contract.

For context-sensitive qualification, record the exact turn IDs, ordered message hashes, tenant and conversation IDs, retrieval policy version and context-window boundary. A text-only translation output cannot prove isolation. Data-access traces and a negative canary test are required for OPS-006.

## 6. Human annotation workflow

For each locale-native source realization:

1. A qualified native author writes the message from the language-independent intent brief, not by translating the English seed.
2. A second qualified reviewer checks naturalness, pragmatic plausibility and whether the wording expresses the intended atom set.
3. Reviewers independently annotate atom realization, including polarity, modality, conditions, entity bindings, scope and ambiguity.
4. A separate target-language reviewer checks that each required atom is preserved and no unsupported atom is added.
5. Material disagreements are adjudicated and retained as evidence; the source realization or atom specification is versioned if the brief was underspecified.

The annotation interface must allow "not expressed", "ambiguous in source", "not applicable", and "reviewer cannot determine". Do not force a reviewer to select an atom as present when the source itself does not support it.

## 7. Automated versus human-verifiable assertions

| Assertion | Machine | Qualified human |
|---|---|---|
| Exact IDs, placeholders, URL, JSON keys/types, numeric value, timestamp and segment order | Primary oracle | Inspect material ambiguity and user-visible rendering |
| Tenant/conversation access scope and retrieval trace | Primary integration oracle | Review policy meaning and leakage impact |
| Predicate/argument relation, entity-state binding, negation, modality, condition and scope | Candidate-assisted only; rule-based checks where explicit structured output exists | Primary semantic oracle |
| Locale naturalness, register, politeness, pragmatic force and ambiguity preservation | Diagnostics only | Primary linguistic oracle |
| Whether a source realization faithfully expresses the language-independent brief | Not reliably machine-only | Native author plus independent reviewer |

LLM judges may assist triage, propose atom alignments or flag possible omissions only after validation on the exact locale/domain. They must not be the sole gold annotator or sole release gate.

Recent 2026 evidence reinforces this limitation: a large cross-language study reports substantial variation in LLM and human agreement across annotation schemes, language pairs and domains, and finds LLM weaknesses in minor errors, language variants and error-span annotation. A 2026 MQM re-annotation study reports benefits from a second review pass that catches missed errors. These findings support human-led, independently reviewed annotation rather than automatic judge substitution. <https://aclanthology.org/2026.findings-emnlp.577/> <https://aclanthology.org/2026.acl-long.1553/>

Comparative judgment may complement absolute MQM-style annotation: the ACL 2025 study found higher inter-annotator agreement in side-by-side settings, while retaining the value of absolute error analysis. <https://aclanthology.org/2025.acl-long.1002/>

## 8. Versioning and evidence

- Atomization version changes whenever predicate, argument, polarity, modality, condition, scope or ambiguity policy changes.
- Context fixture version changes whenever visible turns, turn order, tenant/conversation scope, allow-list or negative variant changes.
- A change to a seed that alters meaning requires a new corpus version and impact analysis.
- Preserve old atom/fixture versions and the exact mapping to each test run.
- A candidate output must be traceable to atom register version, fixture version, locale source version, target-reference version, route fingerprint, glossary/policy version and harness version.

NIST AI RMF MEASURE recommends documented test sets, metrics and TEVV details, testing under conditions similar to deployment, uncertainty-aware measurement and independent review. This specification adopts those as governance principles; it does not claim NIST certification. <https://airc.nist.gov/airmf-resources/airmf/5-sec-core/>

## 9. Current disposition and next gate

- 48/48 challenge scenarios have a structured semantic-atom record.
- 4/4 multi-turn scenarios have explicit synthetic context fixtures and negative/forbidden-context rules.
- 0 locale-native source realizations are claimed complete.
- 0 target-language gold references are claimed complete.
- 0 language-direction benchmarks are claimed executed.
- No provider, model, route, runtime or production translation is approved.

Next gate: review the atom/fixture records with product, support, finance and security domain owners; create a locale-native authoring brief for all 12 locales; build the validator for atom-schema and fixture invariants; then produce reviewer handbook, anchor items and calibration. No benchmark or release qualification may begin before these assets pass review.

## 10. References

- Almaghout, Federmann & Gao (2026), *Large Language Models for Machine Translation Quality Annotation: Humans and Models Are Both Challenged*, Findings of EMNLP 2026: https://aclanthology.org/2026.findings-emnlp.577/
- Riley et al. (2026), *MQM Re-Annotation: A Technique for Collaborative Evaluation of Machine Translation*, ACL 2026: https://aclanthology.org/2026.acl-long.1553/
- Song et al. (2025), *Enhancing Human Evaluation in Machine Translation with Comparative Judgement*, ACL 2025: https://aclanthology.org/2025.acl-long.1002/
- NIST AI RMF 1.0, MEASURE: https://airc.nist.gov/airmf-resources/airmf/5-sec-core/
- W3C ITS 2.0 Requirements: https://www.w3.org/TR/itsreq/
