# G09 M3 — A0→A2 Refinement Proof-Obligation Register

**Document ID:** G09-M3-A0-A2-PROOF-OBLIGATIONS-EN-V1  
**Version:** 0.1.0  
**Status:** Design baseline; Draft; no proof or M3 acceptance claim  
**Scope:** `formal/G09M3WorkerLeaseGeneration.tla` (A0), `formal/A2WorkerLeaseGeneration.tla` (A2), `formal/A0ToA2Refinement.tla`  
**Parent work:** PR #93, A0→A2 diagnostic refinement wrapper

## 1. Purpose and proof boundary

This register turns the current candidate refinement mapping into explicit, traceable proof obligations before any further large TLC run.

The direction is **A0 concrete → A2 abstract**. The declared model configuration is finite and fixed:

- `Workers = {W0, W1}`
- `LeaseDuration = 2`
- `Mutation = "none"`
- source-defined `MaxGeneration = 2`, `MaxTime = 2`
- `SYMMETRY WorkerPermutations`

The obligations in this register apply only to that declared model unless a later change explicitly broadens the assumptions. In particular, they do not prove correctness for all mutation modes, arbitrary worker counts, unbounded generations, or production execution.

## 2. State mapping and key equations

Shared operational variables are mapped identically. The A2 summary variables are mapped from A0 as follows:

```tla
claimEventCount      <- Cardinality(claimEvents)
consumedClaimTokens  <- {e[6] : e \in claimEvents}
claimEventSequences  <- {e[15] : e \in claimEvents}
lastClaimEvent       <- IF claimEvents = {}
                        THEN A2NoClaimEvent
                        ELSE CHOOSE e \in claimEvents :
                               e[2] = claimGeneration
```

The event sequence expressions must also align:

```tla
A0.NextEventSequence ==
    Cardinality(acceptedHistory) + Cardinality(claimEvents) + 1

A2.NextEventSequence ==
    Cardinality(acceptedHistory) + claimEventCount + 1
```

Under the mapping, these expressions are equal. This equality is material: protected transitions append to `acceptedHistory` without appending a Claim Event, and the next Claim Event sequence must remain consistent in both models.

### Count-to-sequence strengthening

The sequence-field bounds in A0 `TypeOK` require an explicit inductive counting lemma. Use the stronger candidate:

```tla
AcceptedEventCountBound ==
    Cardinality(acceptedHistory) + Cardinality(claimEvents)
        <= mutationCount
```

This is a strengthening invariant, not a consequence of `TypeOK` alone. In the declared baseline, each successful claim action increments `mutationCount` and adds one claim event; `ApplyProtectedTransition` increments it and adds one accepted-history record; the other actions preserve both sides or only increase the right-hand side. No baseline rejection action increments `mutationCount` without an accepted record. Prove this from `Init` and every `Next` action before using it.

Prove `MutationCountRange == mutationCount \in 0..10` independently as a separate conjunct of A0 `TypeOK` (PO-COUNT-00); do not cite the full `TypeOK` theorem here. Together with PO-COUNT-00, it gives:

```tla
NextEventSequence <= mutationCount + 1
                  <= 11
```

For any action that actually inserts a record, its guard requires `mutationCount < 10`, so the inserted record's sequence is at most 10. This is within the existing A0/A2 sequence domains `1..12`. The proof must separately establish that each inserted record receives the current `NextEventSequence` and that no action removes history. The looser bound `Cardinality(acceptedHistory) <= mutationCount` is not enough by itself to justify the combined A0 sequence expression.

Two additional helper equalities are required for action correspondence:

- A0 `UsedClaimTokens` equals A2 `consumedClaimTokens`; consequently A0 and A2 `FreshTokenValues` are equal. This is required to show that both models enable the same claim-token choices.
- A0 `LifecycleEventSequences` equals A2 `LifecycleEventSequences` under the sequence-set mapping and shared `acceptedHistory`. This is required for the mapped sequence uniqueness/completeness invariants.

The mapping-definedness predicate is supported by the following candidate invariant:

```tla
ClaimEventGenerationRange ==
    {e[2] : e \in claimEvents} \subseteq 1..claimGeneration

ClaimEventGenerationInjective ==
    \A e1, e2 \in claimEvents :
        e1[2] = e2[2] => e1 = e2

ClaimEventGenerationCoverage ==
    {e[2] : e \in claimEvents} = 1..claimGeneration

MapInv ==
    /\ ClaimEventGenerationRange
    /\ ClaimEventGenerationInjective
    /\ ClaimEventCountMatchesGeneration
```

The preferred route is now **direct induction on `ClaimEventGenerationCoverage`**, not a finite-cardinality derivation. The theorem's context must explicitly be restricted to the baseline model with `Mutation = "none"`. At Init, the event-generation image is empty and so is `1..0`. In each of the three claim-producing actions, `claimGeneration` advances from `g` to `g+1`, and a new `ClaimEventRecord` whose second component is `g+1` is inserted into `claimEvents`. Given the previous coverage invariant, the old image is exactly `1..g`; therefore the new image is exactly `1..(g+1)`. Every other baseline action preserves both `claimGeneration` and `claimEvents`. This must be discharged explicitly for all 14 action families. The deliberate `heartbeat_generation` mutant is the critical exception: under that configuration, `ApplyProtectedTransition` increments the generation without inserting an event. It is therefore outside the baseline theorem context and must continue to violate the mapping in the negative-control run. After coverage, `ClaimEventGenerationRange` follows as a direct consequence. Injectivity is then proved using the fact that the new generation `g+1` is absent from the previous image `1..g`. The same freshness fact proves that the new record is not already in the old `claimEvents` set, enabling the inductive proof of `Cardinality(claimEvents) = claimGeneration`. Coverage establishes existence of the current-generation witness, and injectivity establishes uniqueness. For generation zero, coverage makes the image empty and therefore forces `claimEvents = {}`; close this case explicitly in the sentinel-identity proof. Do not assume coverage, injectivity, or count equality. PO-FINITE-01 remains available for finiteness/cardinality obligations, but it is not a prerequisite for direct coverage induction. `PO-HELPER-01`, `PO-HELPER-02`, and `PO-SEQ-01` remain separate definition-unfolding and mapping-rewrite obligations.

## 3. Source audit performed for this register

A source-level comparison of A0 and A2 confirms that their `Next` operators contain the same 14 action families. The action bodies differ where the A0 full event set is replaced by A2 summary updates, and in the corresponding `UNCHANGED` tuples. Under the baseline `Mutation = "none"`, `ApplyProtectedTransition` changes shared `acceptedHistory` but preserves `claimGeneration` and `claimEvents`. Under the deliberate `heartbeat_generation` mutant, the same action increments the generation without inserting an event; this difference must remain visible to the negative control. This is structural inspection only; it is not a proof of the action implications below.

The 14 action families are:

| ID | A0/A2 action | Expected abstract effect | Primary obligation |
|---|---|---|---|
| PO-STEP-01 | `StartRequest` | Request state changes; summary unchanged | A2 request transition; all four summary variables unchanged |
| PO-STEP-02 | `AcquireSerializationPoint` | Lock/request state changes; summary unchanged | A2 lock transition; summary unchanged |
| PO-STEP-03 | `ReleaseSerializationPoint` | Lock/request state changes; summary unchanged | A2 release transition; summary unchanged |
| PO-STEP-04 | `InitialClaim` | Add one Claim Event; update all four summaries | New generation, fresh token, next sequence, latest event |
| PO-STEP-05 | `Reclaim` | Add one Claim Event; update all four summaries | Same summary correspondence as InitialClaim |
| PO-STEP-06 | `RejectClaim` | Rejected request; summary unchanged | No Claim Event and no summary mutation |
| PO-STEP-07 | `CompetingReclaim` | Add one Claim Event; update all four summaries | Reclaim correspondence despite waiting request |
| PO-STEP-08 | `ApplyProtectedTransition` | Append accepted history; Claim Event summary unchanged | Preserve sequence arithmetic for the next Claim Event |
| PO-STEP-09 | `RejectProtectedTransition` | Rejected protected request; summary unchanged | Rejection and mutation-count behavior remain mapped |
| PO-STEP-10 | `AcquireSerializationBlocker` | External blocker/lock changes; summary unchanged | Lock-only transition |
| PO-STEP-11 | `ReleaseSerializationBlocker` | External blocker/lock changes; summary unchanged | Lock-only transition |
| PO-STEP-12 | `AdvancePersistenceTime` | Persistence clock changes; summary unchanged | Time transition preserves mapping |
| PO-STEP-13 | `SetWorkerClockSkew` | Worker clock changes; summary unchanged | Clock transition preserves mapping |
| PO-STEP-14 | `AdvanceLifecycleVersion` | Lifecycle version changes; summary unchanged | Lifecycle transition preserves mapping |

For each action family, the target theorem shape is:

```tla
A0Action_i
  => A2Abstract!Action_i
```

where `A2Abstract` is the existing A2 instance under the mapping. The proof must explicitly account for the A0 and A2 variable tuples; it must not rely on matching operator names as evidence.

For the three Claim Event-producing actions, prove each summary update:

- `claimEventCount' = claimEventCount + 1`
- `consumedClaimTokens' = consumedClaimTokens \cup {token}`
- `claimEventSequences' = claimEventSequences \cup {NextEventSequence}`
- `lastClaimEvent' = ClaimEventRecord(...)`

For the other eleven actions, prove that the mapped summary is unchanged. `ApplyProtectedTransition` is a special non-claim action: it changes `acceptedHistory`, but leaves Claim Event state unchanged. Its effect on the next sequence is captured through the shared `acceptedHistory` cardinality.

## 4. Required proof obligations

| ID | Obligation | Candidate statement / evidence | Status |
|---|---|---|---|
| PO-INIT-01 | Initial-state mapping | `A0.Init => A2Abstract!Init` under the mapping; empty A0 event set maps to A2 count 0, empty token/sequence sets and `NoClaimEvent` | Not proved |
| PO-MAP-01 | Generation range | Derived from coverage: `{e[2] : e \in claimEvents} \subseteq 1..claimGeneration` | Derived theorem; not yet proved |
| PO-MAP-02 | Generation injectivity | Prove using coverage and freshness of the generation assigned by each event insertion | Inductive obligation; not yet proved |
| PO-MAP-03 | Event-count/generation equality | Prove inductively using coverage and explicit non-membership of the newly inserted record in the old set | Existing TLC invariant; deductive proof not established |
| PO-MAP-04 | Generation coverage | Induct directly on `{e[2] : e \in claimEvents} = 1..claimGeneration` from Init and all baseline actions under `Mutation = "none"` | Preferred inductive strengthening; not yet proved |
| PO-MAP-05 | Mapping well-definedness | Use coverage and injectivity to establish the current-generation witness and its uniqueness; derive empty-history/current-generation consistency and discharge `A0ToA2MappingWellDefined` | TLC config checks it; inductive proof not established |
| PO-MAP-06 | Empty-event identity | `A2NoClaimEvent = A2Abstract!NoClaimEvent` | TLC invariant configured; deductive proof not established |
| PO-HELPER-01 | Fresh-token equivalence | Prove A0 `UsedClaimTokens = A2.consumedClaimTokens` and therefore equality of `FreshTokenValues` under the mapping | Not proved |
| PO-HELPER-02 | Lifecycle-sequence equivalence | Prove A0/A2 `LifecycleEventSequences` equality under the sequence-set mapping and shared `acceptedHistory` | Not proved |
| PO-COUNT-00 | Mutation-count range | Prove `mutationCount \in 0..10` inductively from A0 `Init` and all `Next` actions under `Mutation = "none"` | Type component of A0 `TypeOK`; not separately proved |
| PO-COUNT-01 | Accepted-event count bound | Prove `Cardinality(acceptedHistory) + Cardinality(claimEvents) <= mutationCount` inductively from A0 `Init` and all `Next` actions | Proposed strengthening; not proved |
| PO-TYPE-01 | A0 type invariant | Prove A0 `TypeOK` inductively; discharge event-sequence tuple bounds using PO-COUNT-01 and the insertion guards | TLC checks configured; inductive proof not established |
| PO-SEQ-01 | Sequence-expression equivalence | Under `claimEventCount = Cardinality(claimEvents)`, prove A0/A2 `NextEventSequence` equality | Not proved |
| PO-NEXT-01 | Next disjunction coverage | Establish that all 14 A0 disjuncts are covered by the corresponding A2 action and no A0 disjunct is omitted | Source-level correspondence inspected; proof pending |
| PO-STEP-01…14 | Action simulation | Prove the 14 action implications in §3 individually | Not proved |
| PO-INV-01 | A2 summary invariants | Prove mapped A2 type, summary coherence, event well-formedness, initial-claim origin, token uniqueness, generation/count, sequence uniqueness/completeness, latest-token obligations | TLC checks configured; inductive proof not established |
| PO-STUTTER-01 | Stuttering preservation | Show A0 stuttering maps to A2 stuttering under the state mapping | Not proved |
| PO-SYM-01 | Symmetry soundness | Establish that worker permutation preserves A0 actions, A2 actions, invariants, and the mapping | Assumed by TLC symmetry configuration; independent proof/review pending |
| PO-ASSUME-01 | Assumption boundary | Record and enforce the fixed constants and `Mutation="none"`; any broader claim requires a new proof configuration | Configuration recorded; broader modes excluded |
| PO-ASSUME-02 | Mutation negative control | Show why the mapping is not claimed for `Mutation="heartbeat_generation"`; preserve this as a deliberate negative-control boundary | Mapping-specific config and runner check added; CI evidence pending |

### Why PO-MAP-01 and PO-MAP-02 are explicit

The current wrapper uses `CHOOSE e \in claimEvents : e[2] = claimGeneration`. A total and unique choice must be justified in every reachable state. The proof route is deliberately split into action-local inductive facts and a derived finite-set theorem:

1. Generation range: each recorded generation is positive and no greater than the current `claimGeneration`.
2. Generation injectivity: two distinct Claim Events cannot share a generation.
3. Existing count equality: `Cardinality(claimEvents) = claimGeneration`.
4. Finite event domain: PO-FINITE-01 establishes that `claimEvents` is finite from the finite record domain, independently of the full `TypeOK` proof.

Prove coverage directly by induction. In each of the three claim-producing actions, the new record has generation component `g+1` while the previous image is `1..g` by the induction hypothesis; hence the new image is `1..(g+1)`. All other baseline actions preserve the generation and event set. This theorem is valid only under the explicit assumption `Mutation = "none"`: the deliberate `heartbeat_generation` mutant in `ApplyProtectedTransition` increments the generation without inserting an event and must remain outside the positive theorem context. Then derive range from coverage; prove injectivity from the fresh generation's difference from all prior generations; and prove count equality from explicit freshness and the one-element cardinality increase on each insertion. These are separate theorems, not assumptions.

The deliberate `heartbeat_generation` mutant increments `claimGeneration` without appending to `claimEvents`; it violates the count equality and must remain outside the baseline theorem context `Mutation = "none"`. The new range/injectivity facts must be proved action-by-action for all 14 baseline actions, not inferred from TLC's finite run.
## 5. Proof decomposition and tool allocation

### Stage A — state-level lemmas
1. Prove PO-FINITE-01 from the finite record domains, independently of full A0 `TypeOK`.
2. Prove PO-MAP-04 (`ClaimEventGenerationCoverage`) directly by induction from Init and all 14 baseline actions. The theorem context must explicitly assume `Mutation = "none"`. For the three claim actions, use the second component of `ClaimEventRecord`, namely `claimGeneration + 1`; for all other actions, establish preservation of `claimGeneration` and `claimEvents`.
3. Prove PO-MAP-01 (generation range) as a consequence of coverage.
4. Prove PO-MAP-02 (generation injectivity) using coverage and the freshness of generation `g+1` on every event insertion.
5. Prove PO-MAP-03 (`Cardinality(claimEvents) = claimGeneration`) inductively using coverage and an explicit proof that the new record is not a member of the old set.
6. Establish `MapInv == ClaimEventGenerationRange /\ ClaimEventGenerationInjective /\ ClaimEventCountMatchesGeneration`; do not assume any conjunct or `A0ToA2MappingWellDefined`.
7. Prove PO-COUNT-00 (`MutationCountRange`) as a standalone inductive component, without citing the full A0 `TypeOK` theorem.
8. Prove PO-COUNT-01 (`AcceptedEventCountBound`) inductively from A0 `Init` and every A0 action; account explicitly for the three claim-producing actions, `ApplyProtectedTransition`, and `RejectProtectedTransition` under the declared baseline.
9. Prove the relevant generation type bound and PO-TYPE-01 (full A0 `TypeOK`) from `Init` and every action, using PO-COUNT-00 and PO-COUNT-01 for event-sequence tuple bounds; then derive A2 `TypeOK` under the mapping.
10. Prove PO-MAP-05 (mapping definedness) from coverage and injectivity; explicitly close current-generation witness existence/uniqueness and the generation-zero/empty-history case.
11. Prove PO-MAP-06 (empty-event identity), PO-HELPER-01 and PO-HELPER-02 by unfolding the mapping and source definitions.
12. Prove PO-SEQ-01 by unfolding `NextEventSequence` and using the mapped event-count equality.
13. Prove PO-INIT-01.
### Stage B — action simulation

Prove PO-STEP-01…14. Start with the three claim-producing actions because they exercise all four mapped summary variables. Then prove the eleven summary-preserving actions. Treat `ApplyProtectedTransition` separately because it changes `acceptedHistory` and therefore the next event sequence.

### Stage C — invariants and behavior refinement

Prove PO-INV-01 and PO-STUTTER-01, then assemble the behavior-level refinement argument. The intended theorem tree is:

1. `A0.Init => A2Abstract!Init` under the mapping.
2. `MapInv /\ A0.Next => A2Abstract!Next` under the mapping.
3. `MapInv` is inductive and is preserved by stuttering.
4. Use the supported `PTL` backend for the final temporal implication `A0.Spec => A2Abstract!Spec`, if the exact theorem reduces to the propositional-temporal fragment supported by the pinned TLAPS release.

The proof must explicitly state whether each result is an invariant, an action implication, or a temporal theorem. For `A2LastClaimEvent`, discharge the `CHOOSE` obligations explicitly: prove existence of a current-generation event, prove uniqueness, and prove the required property for every event satisfying the selection predicate. `Mutation = "none"` must appear in the theorem's formal context (or be derived from an explicit assumption theorem); a TLC `.cfg` value alone is not a deductive assumption. If the PTL backend cannot discharge the final step, report that limitation and keep the final temporal implication as a separately reviewed mathematical argument; do not mark the whole proof mechanically checked.

### Tool policy

- **TLAPS:** primary candidate for mechanically checked state/action safety lemmas. Pin a released version and run a compatibility spike before writing the full proof. The latest numbered stable release is 1.5.0; the official project also publishes the rolling 1.6.0-pre build. The 1.6.0-pre tag is mutable, so pin its resolved commit and platform asset digest. At the 2026-12-05 audit, the tag resolved to commit 290e5f01c849f285b2ef9d6e119545dec750b76f and the x86_64 Linux asset digest was sha256:9483aa49a31973412c742c7a5db6797c6aede77fef1ddf30bdb8e7f6aba1b16a. This build includes --strict (merged TLAPS PR #278): exit 10 for failed obligations, 11 for incomplete proofs, and 12 for empty explicit targets. CI must invoke --strict, check the expected obligation count, and inspect structured failure markers; exit status alone is insufficient until the compatibility fixtures pass. TLAPS does not perform general temporal reasoning, but its `PTL` backend can discharge suitable propositional-temporal assembly steps after the state/action obligations have been proved. The target decomposition is: inductive mapping invariant; initialization mapping; next-step simulation under that invariant; stuttering preservation; then a final behavior implication using `PTL` where supported.
- **TLC:** retain for finite counterexample discovery and regression on scoped configurations. A complete finite run is bounded evidence only.
- **Apalache:** the official documentation is internally inconsistent about bounded `CHOOSE`. The Supported Features table marks `CHOOSE x \in S : p` unsupported and recommends `Some`, `ApaFoldSet`, or `ApaFoldSeqLeft`; the separate Logic page describes bounded-choice semantics and says Apalache selects a satisfying element. Do not infer tool support from the semantics page alone. Conservatively treat the current `A2LastClaimEvent` expression as unsupported until a pinned Apalache 0.63.0 compatibility fixture demonstrates otherwise. If adapted, preserve the singleton-witness semantics and prove equivalence. Also test the documented `ASSUME` propagation limitation, `INSTANCE ... WITH` partial support, and O(n²) SMT encoding cost of `Cardinality`.

## 6. Evidence-integrity correction

The refinement runner previously interpolated the quoted output of `java -version` directly into JSON, which could make `manifest.json` invalid. The runner now emits `manifest.json`, `negative-control-result.json`, and `final-result.json` through Python's standard JSON serializer and validates each with `python3 -m json.tool`. This repairs the serialization path; it does not retroactively validate the manifest from the earlier timed-out run.

## 7. Acceptance gates for this work item

This register is accepted as an engineering design artifact only when:

- all 14 action families are traceable to source operators;
- every mapping variable and every changed/unchanged clause has an assigned obligation;
- proposed strengthening invariants are tested for inductiveness, not merely added to a TLC config;
- the exact tool versions and supported syntax are verified before CI integration;
- FA and EN versions remain semantically synchronized.

This register does **not** establish refinement, close M3, authorize A3, merge, or deploy. The PR must remain Draft until actual proof artifacts and independent review exist.

## 8. Research basis

- [Abadi and Lamport, The Existence of Refinement Mappings (LICS 1988)](https://www.microsoft.com/en-us/research/publication/the-existence-of-refinement-mappings/): a refinement mapping maps implementation states and steps to the abstract specification; auxiliary variables may be needed under the paper's assumptions.
- [TLAPS official documentation](https://proofs.tlapl.us/): TLAPS mechanically checks hierarchical TLA+ proofs; it does not perform general temporal reasoning.
- [TLAPS tutorial — hierarchical proofs](https://proofs.tlapl.us/doc/web/content/Documentation/Tutorial/Hierarchical_proofs.html): shows the separation between inductive initialization/next-step obligations and the final `PTL` temporal step.
- [TLAPS 1.4.5 release notes](https://github.com/tlaplus/tlapm/releases/tag/v1.4.5): the 1.4.5 release fixes a soundness bug; the 1.4.4 release must not be used.
- [Apalache Getting Started](https://apalache-mc.org/docs/apalache/index.html): symbolic model checking versus explicit-state TLC and finite bounded executions.
- [Apalache Supported Features](https://apalache-mc.org/docs/apalache/features.html): current syntax compatibility, including unsupported `CHOOSE` and limitations around `ASSUME` and module instances.
- [Lamport and Merz, Auxiliary Variables in TLA+](https://lamport.org/pubs/auxiliary.pdf): history, prophecy, and stuttering variables, and behavior-preserving specification extensions.


## 9. Latest execution evidence (2026-12-03)

The refinement workflow was executed on PR head `1d3f439a48aabc6c4a8e814f99b1139070f10ded`:

- Workflow run: [47198402811](https://github.com/tecpey/lottorito-platform/actions/runs/47198402811), attempt 1; job `144582917504`.
- Toolchain: TLC 2.19 from the pinned TLA+ Tools 1.7.4 JAR; JAR SHA-256 `936a262061c914694dfd669a543be24573c45d5aa0ff20a8b96b23d01e050e88`.
- Negative control: **EXPECTED_MAPPING_VIOLATION**. The runner observed the expected `A0ToA2MappingWellDefined` violation through `ApplyProtectedTransition`. Negative-control log SHA-256: `b651ac4bad2e18dd4841365b16eb633f56135ec72a29a4044be436e06827a400`.
- Baseline: **TIME_BUDGET_EXHAUSTED_INCOMPLETE_NOT_A_PASS**; TLC exit status `124` after the configured 1,800-second budget. TLC log SHA-256: `fa129bb34c795340a25d1bd240d82859e09c4f94ee58d5ef8d34aa1aa5e98024`.
- At the final progress report, TLC had generated 154,319,971 states, found 23,609,303 distinct states, and had 9,165,508 states queued at depth 20. The run used four workers and a 1 GiB heap.
- Preserved artifact: [artifact 15773503280](https://github.com/tecpey/lottorito-platform/actions/runs/47198402811/artifacts/15773503280), SHA-256 `017152d86b58e898429793546d3539fd2ced5bd5666bb249434862e445e9bc21` (474,355,755 bytes).
- Documentation Governance run [47198402836](https://github.com/tecpey/lottorito-platform/actions/runs/47198402836) succeeded on the same head.

Interpretation: the negative control is validated for its declared mutation and finite configuration. The baseline refinement did **not** complete; the timeout is neither a counterexample nor a PASS. The state-space growth is now the immediate TLC scalability issue. Do not treat a longer timeout alone as a proof strategy. The next diagnostic should separate (a) A0 safety-invariant checking, (b) mapped A2 summary-invariant checking, and (c) the temporal `Refinement` property, recording completion and resource use for each. In parallel, proceed with the deductive proof path: first the inductive strengthening invariants and A0 `TypeOK`, then mapping definedness and per-action simulation. Keep the theorem context explicitly scoped to `Mutation = "none"`.

This evidence supersedes earlier wording in this register that described the latest negative-control result as pending or the baseline run as still in progress. It does not establish refinement, unbounded correctness, M3 closure, or A3 authorization.


## 10. Follow-up execution and audit findings (2026-12-05)

Refinement workflow run 47287111858 (job 144886349572) on PR head 2d4a6df9cf895f20d1c6a979fd8e4a2e0b7a1a70 also ended in timeout. Documentation Governance run 47287111852 succeeded.

- Negative control: EXPECTED_MAPPING_VIOLATION; log SHA-256 6b359ef7ea6362b95839e7f74e1f0ca8fcaa737a46aa49294a95154cd4e63fca.
- Baseline: TIME_BUDGET_EXHAUSTED_INCOMPLETE_NOT_A_PASS; TLC exit 124; log SHA-256 1933676022ff07fedaf32568bfc03ce4b6def80e530b4eaeff20d2bdbefcb60c.
- At timeout: 140,697,076 generated states, 21,683,260 distinct states, 8,512,740 queued at depth 19. This is not a refinement PASS.
- Artifact 15820200679 was 450,322,942 bytes (digest 43b4ad19566390a8c2150438af155081883b7fc8d1d2e3b491c4c3b4d2589d16), containing 1,142 files.

### Corrected proof dependency order

The proof register must explicitly include these independent obligations:

- PO-FINITE-01: prove IsFiniteSet(claimEvents) and IsFiniteSet(acceptedHistory) from empty initialization and closure of finite sets under singleton insertion. This must not depend on Cardinality, full TypeOK, or the accepted-event count bound.
- PO-SEQ-02: prove LifecycleEventSequenceUnique and LifecycleEventSequenceComplete as one combined inductive invariant. Do not attempt a sequential proof in which either is assumed to establish the other.
- PO-FRESH-01: for each history-appending action, use old sequence completeness to show the new sequence N+1 is absent from 1..N; then prove the new record is not already in its history set. This is essential because S' = S union {record} does not imply Cardinality(S') = Cardinality(S)+1 unless record is fresh.
- Keep PO-SEQ-01 for the separate A0/A2 NextEventSequence arithmetic equality; it is not the combined history invariant.

Recommended dependency order: PO-FINITE-01; PO-COUNT-00; PO-SEQ-02 together with the explicit freshness reasoning in PO-FRESH-01; PO-COUNT-01; PO-TYPE-01; mapping definedness; helper equalities; initialization; 14 action simulations; stuttering and behavior refinement. The exact proof tree may refine this order, but it must remain acyclic and may not assume the invariant it is proving.

### Symmetry finding

The refinement property has the syntactic form A2Abstract!Spec, where Spec is Init / [][Next]_vars. TLC treats this as implied-initial and implied-action checking, not as a separate liveness property. Symmetry is valid for those checks only if the concrete specification and all mapped properties are symmetric after substitution. The mapping's CHOOSE is equivariant on baseline-reachable states if the selected current-generation event is proven unique. The heartbeat-generation mutant deliberately breaks that condition; its negative-control configuration must therefore run without WorkerPermutations. See Lamport, Specifying Systems, §14.3.4.

### CI evidence hardening committed for follow-up validation

The runner now records the checkout SHA, PR head SHA, PR base SHA, GitHub event/ref, and Git blob hashes for A0, A2, the wrapper, both configs, runner, and workflow. TLC metadata directories are moved outside the uploaded evidence directory so normal artifacts contain logs/configs/results rather than hundreds of megabytes of internal state. The workflow path filter now includes both A0 and A2 source modules. Worker symmetry has been removed from the heartbeat-generation negative-control config.

These code changes are committed on the PR branch after run 18; their behavior is not yet validated by a subsequent CI run. No refinement proof, unbounded result, M3 closure, A3 authorization, merge, or deployment is established.


## 11. Run 20 diagnosis and next verification design (2026-12-05)

Run 20 (`47560551501`) completed with a classified timeout, not a pass. The baseline log hash is `c6b83e5770482abad8f9e35a2b6b886a84a76ee6abc43b9cc3cd509d7fede343`; `final-result.json` reports TLC exit 124 and `TIME_BUDGET_EXHAUSTED_INCOMPLETE_NOT_A_PASS`. The final progress line at 1,800 seconds reports 143,625,352 generated states, 22,090,417 distinct states, and 8,650,075 queued at depth 20. The negative control is confirmed (exit 12; log hash `673e61f81d7345fd597a3c9170035087e882a80f5383a37c5051bf1f2a22117e`); the actual emitted State Trace contains `ApplyProtectedTransition`. Artifact `15950437332` is 16,094 bytes.

### Findings and corrections

- The baseline's queue continued growing materially at timeout; simply increasing the timeout is not an evidence-led optimization. First collect action/operator coverage and profile the state-space contributors.
- The runner's previous negative-control predicate searched the whole log for `ApplyProtectedTransition`. Although Run 20's actual trace does contain that action, the acceptance predicate was weaker than the evidence. The runner now parses only the text following TLC's counterexample-trace marker and checks a `State N: <ApplyProtectedTransition ...>` heading.
- The runner now requests TLC coverage every five minutes and uses `-XX:+UseParallelGC`, matching the throughput recommendation printed by the JVM/TLC log. These are diagnostic/performance settings, not correctness assumptions.
- Keep the TLC version fixed while measuring these changes. Run 20 reports `TLC2 Version 2.19 ... rev 5a47802`; changing the checker version at the same time would confound the performance comparison. The separate TLA+ Tools 1.8.0 prerelease can be benchmarked later in an isolated matrix after baseline profiling.
- Clarify tool names: TLC is the model checker inside `tla2tools.jar`; TLAPS is a separate proof system. The TLAPS 1.6.0-pre pin and `--strict` policy apply only to a future TLAPS proof job, not to the TLC runner. No TLAPS proof has yet been executed.
- Apalache documentation conflicts on bounded `CHOOSE`: the Supported Features table marks it unsupported, while the Logic page describes its semantics. Treat it as unsupported for this wrapper until an executable compatibility fixture on a pinned release resolves the discrepancy. The exact model also requires tests for `ASSUME`, `INSTANCE ... WITH`, and the O(n²) `Cardinality` encoding cost.

### Next gates

1. Review the new coverage output and identify high-cost/high-frequency actions and expressions.
2. Run a separately pinned Apalache 0.63.0 compatibility spike on isolated bounded-CHOOSE, INSTANCE, ASSUME, and Cardinality fixtures; do not alter the TLC baseline yet.
3. Build proof-oriented decomposition around PO-FINITE-01, PO-SEQ-02, PO-FRESH-01, count bounds, generation coverage/injectivity, and the 14 action simulations. TLC remains a finite counterexample finder; a finite PASS alone is not the unbounded theorem.
4. Any state-space reduction (VIEW, state/action constraints, action pruning, worker reduction) must carry an explicit preservation argument for the property under test. Never add a constraint merely to force a green run.

The runner instrumentation and documentation correction are committed for validation; they are not yet validated by a subsequent workflow run. M3 remains open; no unbounded proof, A3 authorization, merge, or deployment is established.


## 12. Run 22 and checker-parity audit (2026-12-11)

### Run 22 — TLC 2.19 baseline

Workflow [48775287436](https://github.com/tecpey/lottorito-platform/actions/runs/48775287436), job `149949645836`, ran on PR head `9e467780258d019478fe03f30dd07e8a4707a1b3` (GitHub merge checkout `a3fd4be91074829826ed0c9dd2748307cd6a1ee3`). Tool identity: TLC 2.19, revision `5a47802`, TLA+ Tools 1.7.4 JAR SHA-256 `936a262061c914694dfd669a543be24573c45d5aa0ff20a8b96b23d01e050e88`.

- Negative control: **EXPECTED_MAPPING_VIOLATION**, TLC exit 12; the result records `A0ToA2MappingWellDefined` and `ApplyProtectedTransition`. Log SHA-256: `f9d6b999605c991babe0093610a3c57b7104ebd9c93c89b5372c49efd46c14b9`.
- Baseline: **TIME_BUDGET_EXHAUSTED_INCOMPLETE_NOT_A_PASS**, TLC exit 124 after 1,800 seconds. Log SHA-256: `da2915bd83640752f127c56f573ed44276756b20ffdde9bfb18c21788d8b14b5`.
- Final progress: 77,672,403 generated states, 12,163,032 distinct states, 4,929,852 queued at depth 19. The queue was still growing; no completed state-graph exploration or refinement PASS was obtained.
- Artifact [16520610474](https://github.com/tecpey/lottorito-platform/actions/runs/48775287436/artifacts/16520610474), ZIP size 58,985 bytes, SHA-256 `337018181ce4b1904e9f749484aa3c2cf7001fd01cfa82a237432b3542496c73`. The extracted evidence includes the exact configs, A0/A2/wrapper sources, manifest, negative-control trace, and TLC log.
- Documentation Governance run [48775287409](https://github.com/tecpey/lottorito-platform/actions/runs/48775287409) succeeded.

Interpretation: this is another baseline timeout, not a counterexample and not a PASS. The negative-control evidence is valid for its declared mutant and finite model. Run 22's lower throughput and queue growth do not justify simply extending the time budget. The next performance study must isolate invariant checking from the temporal refinement property and use TLC coverage to identify expensive operators/actions; any partitioned run remains diagnostic and must not be misrepresented as the full refinement check.

### TLX compatibility spike — supply-chain gate

The first paired-parity attempt, [48779497520](https://github.com/tecpey/lottorito-platform/actions/runs/48779497520), failed before model execution. TLX v0.2.1 installed and verified successfully, but the TLC v1.8.0 release URL returned bytes that did not match the pinned TLX oracle SHA-256 `b490f45c1de08e4ff9753259a00338981b9cf464f01ca9e9cd5f19f33cf0bb92`. The official TLX v0.2.1 dependency pin explicitly warns that the v1.8.0 release asset was re-uploaded with another revision; the observed GitHub release asset digest is `f2f243b0a8207e164e7291ef14d0c1fae7be9c7ff00f3b613a72fc407ac4e22a`. The workflow correctly failed closed; no model result or artifact exists for this attempt.

A corrected isolated run, [48782248658](https://github.com/tecpey/lottorito-platform/actions/runs/48782248658), now retrieves the pinned JAR from the immutable TLX v0.2.1 source commit `1a3635dc4134187f7f41c325c29901d5074e0eb1` at `tests/deps/tla2tools.jar`, then verifies the pinned SHA-256 and manifest revision. At the time this register was updated, TLX installation and TLC oracle verification had succeeded and the paired single-worker model run was in progress. No parity result is claimed yet.

The exact pinned TLC oracle is the one TLX v0.2.1 declares, not the mutable release asset currently served by the TLA+ v1.8.0 URL. A completed single-worker pair must compare verdict/property names, generated/distinct counts, depth, and semantic counterexample validity under the upstream compatibility contract. This is still finite checker parity, not an unbounded refinement proof or M3 closure.


## 11. Execution-profile findings and revised diagnostic plan (2026-12-15)

### Latest PR-head execution

The current PR-head run is [48783274739](https://github.com/tecpey/lottorito-platform/actions/runs/48783274739), on PR head `a6b8209fb4e7883a8f4470cd1410bc14c5bb6b42` (workflow checkout/merge SHA `b47a58046197a2c67effbb05141bfb678e2fc75d`).

- Pinned TLC JAR SHA-256 verification succeeded: `936a262061c914694dfd669a543be24573c45d5aa0ff20a8b96b23d01e050e88`.
- Negative control: `EXPECTED_MAPPING_VIOLATION`; log SHA-256 `6358e383984e3728080164b2f475967dcb80b04bf55e6f092158c328b3598661`.
- Baseline: `TIME_BUDGET_EXHAUSTED_INCOMPLETE_NOT_A_PASS`; TLC exit `124` at 1,800 seconds; log SHA-256 `d624647ef340c5c79a465ebb2243000531145638f6f7d06d3b11f29919e3588d`.
- Artifact: [16522953831](https://github.com/tecpey/lottorito-platform/actions/runs/48783274739/artifacts/16522953831), SHA-256 `bdc6725d8bdfad3f82115e79f79da59041fdc670c1affe7dcf2b73601fae9aa9`.

### Coverage evidence and interpretation

The run used the existing five-minute TLC coverage instrumentation. Its final expression-evaluation counts include:

| Expression location | Evaluations |
|---|---:|
| A0ToA2Refinement.tla, line 30 (`requestState` substitution in the instance mapping) | 465,961,097 |
| A0ToA2Refinement.tla, line 11 (`e[2] = claimGeneration` predicate inside `CHOOSE`) | 455,526,361 |
| A0ToA2Refinement.tla, line 51 (`A2LastClaimEvent` mapping expression) | 286,009,271 |
| A2WorkerLeaseGeneration.tla, lines 679–683 (`ClaimTokenIsLatest`) | 15,865,510 |

These values are evaluation counts, not elapsed CPU time and not the profiler's enumeration-cost values. TLC's coverage documentation distinguishes invocation counts from enumeration costs. The counts make repeated mapping evaluation a concrete optimization hypothesis; they do not prove that `CHOOSE` alone dominates wall time. The next experiment must isolate its causal contribution without changing the canonical models.

References: [TLC coverage semantics](https://docs.tlapl.us/using%3Acoverage), [TLC profiling documentation](https://tla.msr-inria.inria.fr/tlatoolbox/ci/doc/model/profiling.html).

### Independent normalization experiment

The isolated branch `research/g09-m3-noop-skew-normalization`, commit `0f5a02d2bf0c9a62b08a1e1447b0d63c7914c5e2`, completed run [48783692093](https://github.com/tecpey/lottorito-platform/actions/runs/48783692093) with the expected negative control, but its baseline also timed out at 1,800 seconds (TLC exit `124`; log SHA-256 `7aadfeb99e9f6f6893d430444fee309767d9a74fb691ca556e8b22063d77b4ff`). It supplies no demonstrated performance improvement and no refinement proof. Do not merge this experiment into PR #94.

### Revised next-step protocol

1. **No further global TLC rerun yet.** The current timeout and evaluation profile justify targeted diagnosis, not a longer timeout.
2. **Use diagnostic configurations against unchanged canonical A0/A2 sources.** Compare: (a) A0 invariants only, (b) mapped A2 invariants only, and (c) the `Refinement` property in isolation. Keep constants, worker symmetry, seed, toolchain, heap and worker count fixed; capture state counts, queue/depth, wall time and expression counts. These runs diagnose cost; none independently proves refinement.
3. **Run a bounded proof-cost spike for generation coverage.** The direct-induction route is a hypothesis, not an established result: the three claim-producing actions advance generation and insert the corresponding event together, while the other baseline actions preserve both. Prove the coverage predicate from `Init` and all 14 actions in a small hierarchical proof before choosing it as the primary route. Retain the finite-cardinality derivation as a fallback/cross-check until the spike succeeds.
4. **Use TLAPS for inductive safety and action obligations; retain TLC for finite counterexample discovery.** TLAPS's official hierarchical-proof tutorial demonstrates the separation of initialization, inductive next-step preservation, stuttering preservation, and a final PTL step where supported. The current official TLAPS web page still displays 1.4.5, while the official GitHub releases page now publishes a mutable 1.6.0 rolling pre-release from commit `3d9a552eaa963ed13473bdbe2313bc5dfdb31833`. Its x86_64 Linux asset currently has SHA-256 `3a9ab65b423faaa59bdd21190db76f6861df8f220a8201e80707804634a83785`. The previously recorded `290e5f...` build remains a reproducible older pin; do not silently replace it. Compare both only through positive, negative, incomplete and empty-target compatibility fixtures, with the exact asset digest and source revision pinned. The rolling tag itself is mutable.
5. **Treat Apalache as a later compatibility candidate, not the immediate checker.** Its current Supported Features page marks bounded `CHOOSE` unsupported and warns that `Cardinality` may produce O(n²) SMT constraints. The present wrapper uses both `CHOOSE` and cardinality-derived mapping fields.
6. **Treat TLX as an independent cross-check only after exact tool identity and completed parity are established.** The paired run [48782248658](https://github.com/tecpey/lottorito-platform/actions/runs/48782248658) verified TLX 0.2.1 and the pinned TLC oracle JAR identity (SHA-256 `b490f45c1de08e4ff9753259a00338981b9cf464f01ca9e9cd5f19f33cf0bb92`; embedded revision `1813307068bbc5759a441df820f3f548948d6b7a`). Both negative controls reported `EXPECTED_MAPPING_VIOLATION`; both baselines ended `TIME_BUDGET_EXHAUSTED_INCOMPLETE_NOT_A_PASS` at 1,800 seconds, so the result was `PARITY_RESULT=NOT_COMPARABLE_INCOMPLETE`. Artifact SHA-256: `c97bd801f1576c674a8f376c92e24f267a935273e9263a8a2bc0261c2c95510e`. This is a useful identity/negative-control result, not a performance comparison or proof. TLX's public benchmark reports a 9.27× median speedup on a particular 184-configuration cohort; that is not a prediction for this model and does not replace a correctness proof.

References: [TLAPS hierarchical proofs](https://proofs.tlapl.us/doc/web/content/Documentation/Tutorial/Hierarchical_proofs.html), [official TLAPS releases](https://github.com/tlaplus/tlapm/releases), [Apalache supported features](https://apalache-mc.org/docs/apalache/features.html), [TLX benchmark methodology and results](https://github.com/tlaplus-x/tlx).

### Disposition

M3 remains open. No refinement PASS, unbounded proof, A3 authorization, merge, or deployment is claimed. No canonical TLA+ module, existing model configuration, or proof assumption was changed by this analysis.
