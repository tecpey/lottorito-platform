# Live Chat Qualification Assessment Package

**Document ID:** LOT-CHAT-QUALIFICATION-ASSESSMENT-001 | **Decision:** LDR-043 | **Version:** 1.0.0  
**Status:** Proposed assessment design; no candidates assessed, no test forms piloted, no thresholds approved.

## 1. Purpose and boundaries

This package turns LOT-CHAT-AUTHOR-QUALIFICATION-001 (LDR-042) into a controlled, role-specific performance-assessment design for:

- LSA — Locale Source Author
- SAR — Source Adequacy Reviewer
- TQE — Translation Quality Evaluator
- ADJ — Adjudicator

Qualification is scoped to the exact locale and regional variety, role, direction where applicable, domain, task family and authorization period. A pass in one scope does not transfer to another. The assessment is a project authorization mechanism, not a professional licence, academic credential, ISO/EMT/ATA certification or employment decision.

This specification does not claim that any person, locale, language direction, provider or translation has been qualified. It does not authorize production content creation or release.

## 2. Assessment validity model

The assessment programme must collect evidence for three distinct properties:

1. **Validity:** evidence and rationale support the interpretation and intended use of each assessment result. The construct is role-specific professional performance, not self-reported identity, general fluency alone or familiarity with the exposed project corpus.
2. **Reliability:** results are sufficiently consistent across assessors, tasks/forms and relevant administrations for the proposed decision. Report uncertainty and disagreement; do not hide them in a single average.
3. **Fairness:** candidates have a reasonable opportunity to demonstrate the intended competence. Avoid irrelevant barriers such as undisclosed tool restrictions, inaccessible formats, unfamiliar generic test conventions or dialect assumptions outside the declared locale scope.

These are ongoing evidence claims, not boxes satisfied by creating a rubric. Review validity, reliability and fairness whenever the intended use, locale, domain, rubric, tool policy or candidate population changes.

## 3. Four independent assessment instruments

Each role has its own form blueprint, scoring rubric, critical gates and evidence record. A candidate seeking multiple roles must complete each role's assessment separately.

### 3.1 LSA — Locale Source Author

**Performance task:** Independently realize natural, audience-appropriate Live Chat source messages from language-neutral semantic contracts. No English sentence template is supplied as the target wording.

Required evidence:
- semantic atom coverage without unsupported additions or omissions;
- naturalness, idiom, register, politeness and regional appropriateness for the declared locale/variety;
- faithful preservation of polarity, modality, conditions, temporal scope, quantities, entity-state links and uncertainty;
- correct handling of protected tokens, placeholders, structured payloads and mixed-script text;
- recognition and escalation of incomplete, contradictory or policy-underspecified briefs;
- transparent provenance and declared use of dictionaries, CAT tools, machine translation or LLM assistance.

**Critical failures:** invented policy or promises; changed financial sign/amount; reversed permission/prohibition; omitted security warning; guessed unresolved ambiguity; exposed restricted data; fabricated provenance.

### 3.2 SAR — Source Adequacy Reviewer

**Performance task:** Independently review newly authored source messages against semantic contracts and locale-specific expectations.

Required evidence:
- identify missing, altered or unsupported semantic atoms;
- distinguish source defects from intentional ambiguity and acceptable stylistic variation;
- assess naturalness, register, pragmatic force and regional suitability;
- verify protected spans and formatting without silently rewriting canonical content;
- give reproducible, evidence-linked findings and actionable correction requests;
- maintain independence from the source author and disclose conflicts.

**Critical failures:** approving a material semantic defect; inventing policy while repairing text; treating a valid regional variant as an error without evidence; self-review; failure to escalate consequential ambiguity.

### 3.3 TQE — Translation Quality Evaluator

**Performance task:** Evaluate target translations in one explicitly declared source→target direction against an accepted source, intent contract, context allow-list and project MQM-derived rubric.

Required evidence:
- detect omissions, additions, mistranslations, polarity/modality/condition changes and context leakage;
- classify errors consistently using the project taxonomy;
- assign severity by operational consequence, not stylistic preference;
- verify financial/security/account invariants, numbers, dates, currencies, identifiers, placeholders and structure;
- distinguish error from acceptable variant and explain uncertainty;
- provide traceable, reproducible annotations.

**Critical failures:** missing or misclassifying a critical semantic/security/financial error; accepting invented policy; using forbidden context; leaking restricted data; materially inconsistent severity without rationale.

### 3.4 ADJ — Adjudicator

**Performance task:** Resolve a controlled disagreement between independent reviewers using the source contract, accepted references, locale/domain evidence and the versioned rubric.

Required evidence:
- identify the precise point of disagreement and relevant evidence;
- distinguish factual/semantic error from acceptable variant or rubric ambiguity;
- explain the final disposition and severity;
- preserve both original annotations and record the adjudication as an additional event;
- identify when evidence is insufficient and escalate rather than force consensus;
- remain independent of the author and first reviewers.

**Critical failures:** erasing original annotations; adjudicating own work or own first-pass review; unsupported override; changing canonical meaning to force agreement; concealing uncertainty or conflict.

## 4. Form architecture and task blueprint

The secure assessment programme uses multiple task families rather than one long translation test. Each form must include a balanced, role-relevant sample of the following constructs where applicable:

| Construct family | LSA | SAR | TQE | ADJ |
|---|---:|---:|---:|---:|
| Semantic invariants: polarity, modality, condition, time, quantity, entity binding | Create | Detect | Detect/classify | Resolve |
| Locale naturalness, register, pragmatics and dialect | Create | Review | Evaluate | Resolve |
| Domain cases: support, account/security, finance | Realize within scope | Validate within scope | Evaluate within scope | Adjudicate within scope |
| Ambiguity and escalation | Detect/escalate | Detect/escalate | Distinguish/escalate | Decide/escalate |
| Protected tokens, structured content, RTL/Bidi | Preserve | Verify | Verify | Resolve |
| Provenance, tool disclosure, privacy and conflicts | Demonstrate | Demonstrate | Demonstrate | Demonstrate |
| Rationale and traceability | Explain choices | Evidence findings | Annotate evidence | Preserve audit trail |

The machine-readable blueprint defines required task families and role mappings. It is a coverage contract, not an item list or answer key.

### Task design rules

- Derive new tasks from semantic constructs and risk models; do not recycle the 48 public challenge seeds or 12 public annotation anchors as scored candidate items.
- Use unseen, versioned variants. Keep candidate practice material separate from scored items.
- Create locale-native tasks independently; never translate an English seed and call it native source evidence.
- Include positive, negative, boundary and ambiguity/escalation cases.
- Use realistic but synthetic values, entities, account states and policy fragments. No real player, customer, credential, payment or personal data.
- Include enough context to assess the intended construct and explicitly withhold context that must not be used.
- Do not let task writers, candidate trainers or assessors expose secure answer keys to candidates.
- Each item must have a unique opaque ID, version, locale/variety, role, direction if applicable, domain, construct, risk tier, protected invariants, expected evidence, critical-failure rule, exposure status and provenance.
- A task is retired or replaced after material exposure, answer leakage, rubric change or evidence of item compromise.

## 5. Candidate-facing administration

Before the assessment, candidates receive:
- purpose, intended use, scope and limitations of the decision;
- exact locale/variety, role, domain and direction being assessed;
- permitted and prohibited tools, including whether dictionaries, CAT, MT or LLM tools are allowed;
- time, format, accessibility accommodations and submission requirements;
- privacy, retention, confidentiality and appeal/clarification process;
- notice that assessors may request rationale or a short follow-up performance sample.

Candidates must not be penalized for a tool policy that was not disclosed in advance. If tool use is allowed, the candidate must declare tools and independently validate output. If tool use is prohibited for a task, the prohibition must be explicit and consistently administered.

## 6. Assessor rubric and scoring protocol

Assessors score each dimension independently using behaviorally anchored evidence:

- **0 — Not demonstrated / materially incorrect**
- **1 — Partially demonstrated; material gaps or inconsistent rationale**
- **2 — Demonstrated for the tested construct with adequate evidence**
- **3 — Strong, consistent and well-justified performance**

These are descriptive pilot labels, not approved pass thresholds. A dimension may be marked **Not Observed** only when the form did not validly elicit it; it must not be silently treated as zero or pass.

For each judgment, record:
- item/version and construct;
- candidate response or annotation;
- rubric dimension and observed behavior;
- severity and critical-gate result;
- evidence/rationale and uncertainty;
- assessor ID, timestamp and conflict declaration.

Two qualified assessors independently score each candidate's role-specific form. A third qualified assessor adjudicates material disagreement. Preserve raw ratings, annotations, disagreement, adjudication and final decision separately. Do not overwrite or average away a critical failure.

### Decision logic

1. Confirm form validity and administration integrity.
2. Check each non-compensatory critical gate.
3. Review dimension-level evidence and assessor agreement.
4. Adjudicate material disagreement.
5. Evaluate uncertainty, task coverage and any missing construct evidence.
6. Make a scoped human authorization decision under LDR-042.

No numeric pass mark, weighted average, minimum sample size or reliability threshold is approved by this document. Those values require pilot data, task analysis, uncertainty analysis and accountable governance approval. A critical failure results in hold/fail for the relevant scope pending review and remediation; it cannot be offset by high fluency elsewhere.

## 7. Calibration, pilot and measurement study

Run the programme in controlled stages:

**A. Content/construct review:** qualified language and domain experts review the blueprint for construct coverage, omissions, irrelevant difficulty and locale bias.

**B. Assessor calibration:** assessors train on a separate calibration set that is never reused as scored candidate material. Discuss disagreements and refine rubric anchors before live scoring.

**C. Small supervised pilot:** test administration, timing, instructions, accessibility, item clarity, scoring workflow and evidence capture using synthetic tasks. The pilot is not a production qualification decision unless the governance owner explicitly approves the pilot design for that use.

**D. Measurement analysis:** examine item-level performance, category/severity agreement, assessor drift, form differences, missingness, task difficulty, floor/ceiling effects and uncertainty. Use raw agreement and a suitable chance-corrected statistic where assumptions fit (for example, weighted Cohen's kappa for suitable two-rater ordinal ratings, or Krippendorff's alpha for an appropriate design). Report confidence intervals and prevalence; do not rely on one coefficient.

**E. Threshold proposal:** only after adequate pilot evidence, propose role- and scope-specific decision rules. Analyze false-acceptance and false-rejection risks, especially for rare critical constructs. Require accountable human approval before use.

A small pilot cannot establish universal reliability across 12 locales, 132 translation directions, all domains or all future task types. Evidence must be stratified by the scope to which the decision will apply.

## 8. Security, privacy and item-bank governance

The repository is public. Therefore:
- publish blueprint, schemas, validators and non-sensitive governance rules only;
- do not publish secure items, scored variants, answer keys, seeded mutants, candidate submissions, private assessor notes or personal dossiers;
- store the operational item bank in an approved private system with least-privilege access, encryption, access logging, versioning, backup and retention/deletion controls;
- separate item authors, custodians, candidate administrators and scorers where practical;
- use opaque IDs in reports and keep candidate identity mapping outside the item bank;
- watermark or otherwise track controlled exports where proportionate;
- log access, edits, exposure, retirement and incident response;
- rotate compromised items and investigate suspected leakage;
- never use production customer/player data to create assessment items.

This document does not select a storage provider or authorize collection of candidate identity documents. Privacy/legal review is required before collecting personal data.

## 9. Fairness, accessibility and language scope

- Declare locale and regional variety before assessment; do not silently substitute one dialect standard for another.
- Review items for cultural assumptions, register mismatch and construct-irrelevant knowledge.
- Provide reasonable accessible formats and accommodations without changing the construct being measured.
- Avoid speed as a proxy for competence unless time-critical performance is part of the role and has been justified.
- Report results only for the tested locale/variety, role, direction and domain.
- Do not infer Arabic locale competence from Persian/Arabic script familiarity, or one direction's translation competence from the reverse direction.
- Conduct human semantic parity review of Persian and English assessment documentation; structural CI cannot establish meaning equivalence.

## 10. Decision states, records and appeals

Assessment records link to LOT-CHAT-AUTHOR-QUALIFICATION-001 and use its states. Keep separate records for:
- candidate eligibility and declared scope;
- form/version and administration conditions;
- assessor assignments and conflicts;
- raw item-level responses and scores;
- critical-gate results;
- disagreements and adjudication;
- measurement evidence and decision rationale;
- authorization scope, restrictions, review date and appeal outcome.

A candidate may request clarification or appeal a procedural error, conflict, accessibility failure or evidence misinterpretation. An appeal must be reviewed by someone independent of the original decision. It does not permit rewriting the original record.

## 11. Baseline and non-claims

At this specification's creation:
- assessment instruments: blueprint specified, not piloted;
- secure item bank: not created or populated;
- candidate-facing forms: not administered;
- assessor calibration: not run;
- pilot/measurement analysis: not run;
- candidates assessed: 0;
- qualified people evidenced: 0;
- thresholds: not set;
- locales approved for native source production or release: none.

The validator checks structure and declared status only. It cannot judge linguistic quality, test validity, candidate competence, fairness, assessor calibration or qualification.

## 12. References and project dependencies

- AERA, APA and NCME, *Standards for Educational and Psychological Testing* (2014): validity, reliability, fairness and responsible test use. https://www.apa.org/science/programs/testing/standards
- International Test Commission / Association of Test Publishers, *Guidelines for Technology-Based Assessment*, updated July 2025. https://www.intestcom.org/page/16
- ISO 5060:2024, *Translation services — Evaluation of translation output — General guidance*. https://www.iso.org/standard/80701.html
- LOT-CHAT-AUTHOR-QUALIFICATION-001 / LDR-042 — role and competency qualification framework.
- LOT-CHAT-ANNOTATION-001 / LOT-CHAT-CALIBRATION-001 — human annotation and calibration.
- LOT-CHAT-LOCALE-AUTHORING-001 — locale-native source authoring.
- LOT-CHAT-SEMANTIC-ATOMS-001 and LOT-CHAT-CONTEXT-FIXTURES-001 — semantic constructs and controlled context.
- LOT-CHAT-CORPUS-001 and LOT-CHAT-TEST-CONTRACT-001 — challenge corpus and case contracts.
