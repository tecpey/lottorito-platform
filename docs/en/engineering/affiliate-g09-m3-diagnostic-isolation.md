# G09 M3 — Isolated TLC Diagnostic Protocol

**Document ID:** G09-M3-DIAGNOSTIC-ISOLATION-EN-V1  
**Version:** 1.0.0  
**Status:** Diagnostic protocol; no proof or M3 acceptance claim  
**Parent baseline:** PR #94, head `a6b8209fb4e7883a8f4470cd1410bc14c5bb6b42`  
**Execution branch:** `research/g09-m3-diagnostic-isolation`

## 1. Purpose and non-goals

The current full A0→A2 TLC configuration checks the temporal refinement property and a broad set of A0, A2, and mapping invariants in one state-space exploration. A timeout therefore does not identify which check dominates runtime.

This branch adds isolated configurations and a manually dispatched runner. It does not change either TLA+ model, the existing full-refinement configuration, or PR #94. The purpose is attribution and reproducible diagnostics—not reducing the model until CI turns green.

This protocol does **not** establish an unbounded refinement theorem, M3 acceptance, A3 authorization, production correctness, or a runtime implementation.

## 2. Diagnostic modes

Every invocation runs exactly one mode. All modes use the same declared constants, pinned TLC JAR, seed, worker count, heap, JVM GC, coverage interval, and timeout unless a run manifest explicitly records otherwise.

| Mode | Configuration | Isolated check |
|---|---|---|
| `full-refinement` | Existing `A0ToA2Refinement.cfg` | Existing combined temporal property and invariant set; reference mode |
| `property-only` | `A0ToA2RefinementPropertyOnly.cfg` | `PROPERTY Refinement` only; no invariant list |
| `a0-invariants` | `G09M3A0InvariantsOnly.cfg` | Concrete A0 invariant set |
| `a2-type` | `G09M3A2TypeOnly.cfg` | `A2TypeOK` only |
| `a2-summary` | `G09M3A2SummaryOnly.cfg` | A2 summary coherence, event well-formedness, initial-claim origin, token uniqueness, count/generation equality, and latest-token invariants |
| `a2-lifecycle-unique` | `G09M3A2LifecycleUniqueOnly.cfg` | `A2LifecycleEventSequenceUnique` only |
| `a2-lifecycle-complete` | `G09M3A2LifecycleCompleteOnly.cfg` | `A2LifecycleEventSequenceComplete` only |
| `mapping` | `A0ToA2MappingOnly.cfg` | Mapping well-definedness and no-event identity only; legacy partial diagnostic |
| `mapping-obligations` | `A0ToA2MappingObligationsOnly.cfg` with top-level module `A0ToA2MappingObligations.tla` | Finite event-domain membership, generation range, injectivity, count/generation equality, finite-set coverage implication, CHOOSE witness/uniqueness, empty-event identity, A0 TypeOK, and mapped A2 TypeOK; no symmetry reduction |

The existing full-refinement configuration is read-only in this experiment. The new configs use `SPECIFICATION Spec` and the same finite model constants as the current baseline. The negative control remains separate and has no symmetry reduction.

## 3. Controlled execution profile

The workflow runs on `ubuntu-24.04` and pins the same TLA+ Tools 1.7.4 JAR by SHA-256 used by the existing baseline. Defaults are:

- TLC 2.19, verified by the pinned JAR digest;
- Java runtime recorded in the manifest;
- four TLC workers, seed 1, 1 GiB heap, ParallelGC;
- five-minute TLC coverage sampling;
- 900-second diagnostic budget and 180-second negative-control budget;
- `Workers = {W0, W1}`, `LeaseDuration = 2`, `Mutation = "none"`;
- the selected configuration's exact `SYMMETRY` directive, recorded in the run manifest; `mapping-obligations` has symmetry disabled, and the heartbeat-generation negative control also has symmetry disabled.

The runner records the checkout SHA, model/config/runner/workflow Git blob hashes, JAR SHA-256, Java version, runner image, OS, CPU model, logical CPU count, and total memory. The negative control must still produce the expected `A0ToA2MappingWellDefined` violation with `ApplyProtectedTransition` present in the parsed TLC counterexample trace before the selected diagnostic begins.

## 4. Execution protocol

1. In this isolated branch, set the single mode in `formal/G09M3DiagnosticMode.txt` to one allowed value and commit that change. The branch-scoped `push` trigger runs exactly that mode. The current selector is `mapping-obligations`.
2. Do not launch multiple modes concurrently: contention would invalidate runtime comparisons. The `workflow_dispatch` input is retained for future use after the workflow is present on the default branch; it is not relied on for this isolated branch.
3. Preserve the complete artifact for each run. Do not compare runs with different source/config/tool hashes or materially different runner fingerprints.
4. For initial attribution, run each mode once to identify whether it completes, times out, or produces a counterexample. A counterexample is a finding to inspect, not automatically a defect in the abstract model.
5. For performance claims, collect at least five paired observations per compared mode, alternate/interleave the order, and record runner fingerprints. This workflow is profile-assisted; do not use its wall times as clean throughput benchmarks. If a hotspot is identified, run a separate unprofiled benchmark protocol with the same pinned toolchain.
6. Keep the full-refinement baseline and all isolated runs separate in reporting. Isolated invariant success is not refinement success.

## 5. Result interpretation

- `FINITE_DIAGNOSTIC_PASS`: TLC completed the selected finite check with no reported error. This is bounded evidence only.
- `TIME_BUDGET_EXHAUSTED_INCOMPLETE_NOT_A_PASS`: no completion claim is permitted.
- `INVARIANT_COUNTEREXAMPLE_REQUIRES_REVIEW`: inspect the exact invariant, trace, configuration, and source hashes.
- `PROPERTY_COUNTEREXAMPLE_REQUIRES_REVIEW`: inspect the temporal trace and refinement mapping.
- `NEGATIVE_CONTROL_NOT_CONFIRMED`: the diagnostic is not started; the experiment is invalid until the negative control is repaired or explained.
- `INVALID_OR_INCOMPLETE`: tool/setup/result classification failed; do not interpret as a model result.

A successful isolated check does not establish the conjunction of checks omitted from that configuration. In particular, a property-only pass does not prove the separately omitted invariants, and an invariant-only pass does not prove the temporal refinement property. Because the mapping uses a bounded `CHOOSE` expression for the latest Claim Event, a property-only result must not be treated as a valid abstraction result unless the separate mapping diagnostics also complete without error. The new `mapping-obligations` mode intentionally omits `SYMMETRY WorkerPermutations` and checks the finite-set derivation implication as a state invariant over the declared finite TLC model. This is diagnostic evidence, not a deductive proof of the set-theoretic lemma for arbitrary finite sets or unbounded constants. Its `POFiniteClaimEventDomain` predicate makes the finite event-record domain explicit; the independent mathematical argument remains required.

## 6. Evidence and acceptance boundary

Each artifact must contain `manifest.json`, `negative-control-result.json`, `heartbeat-generation-negative.log`, `final-result.json`, the exact selected configuration, the A0/A2/wrapper sources, and the TLC log. The manifest binds the run to exact Git blob hashes and tool/runtime metadata.

The experiment does not authorize changes to PR #94, main, the formal model, or the proof-obligation route. No state-space reduction, symmetry change, constraint, action deletion, or model mutation may be introduced merely to improve a diagnostic result. Any future optimization requires a separate semantic-preservation argument and review.

## 7. Current status

The isolated branch and protocol are separate from PR #94. Until the workflow has executed and its artifacts have been independently inspected, this protocol is implementation only—not new TLC evidence. M3 remains open; M4 remains stopped.
