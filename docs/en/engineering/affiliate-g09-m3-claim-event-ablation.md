# G09 M3 A0/A2 Claim-Event Representation Ablation

**Document ID:** LOT-AFFILIATE-G09-M3-CLAIM-EVENT-ABLATION-001  
**Version:** 0.1.0  
**Status:** Diagnostic research only; not an M3 acceptance change.

## Purpose

Measure the isolated state-space and throughput effect of replacing the full claimEvents record set while keeping the PR #81 A0 transition relation, full acceptedHistory, constants, worker/request/lock interleavings, guards, mutation cases, and TLC toolchain unchanged.

A2 is derived directly from the immutable PR #81 baseline SHA a0e89d11012aeef6bd25959bdf38dc92eae29654, not from A1. A0 versus A2 therefore changes only the representation of Claim Event history.

## Representation

A2 replaces the set of full Claim Event tuples with four compact state components:

- claimEventCount: monotonic number of accepted claim/reclaim events;
- consumedClaimTokens: set of every committed claim token, preserving non-reuse fencing;
- claimEventSequences: set of event sequence numbers, preserving sequence uniqueness/completeness checks;
- lastClaimEvent: complete latest Claim Event record, sufficient for event-local predicates checked in every reached TLC state.

The event sequence formula becomes:

Cardinality(acceptedHistory) + claimEventCount + 1

The three event-producing actions (InitialClaim, Reclaim, CompetingReclaim) update all four components atomically. All other actions leave them unchanged.

## Preserved obligations

The A2 model retains:
- claim generation advances exactly once;
- claim/reclaim event well-formedness and source-state requirements;
- token non-reuse;
- claim-event count equals generation;
- lifecycle sequence uniqueness and completeness against the unchanged full accepted history;
- latest claim token consistency.

Event-local predicates are checked against lastClaimEvent. TLC checks invariants on every reached state, so each newly emitted event is checked before a later event can overwrite the snapshot. The summary-coherence invariant also requires the latest record's token and sequence to be present in their compact sets. This does not reconstruct the complete historical event payload; the compact token and sequence projections preserve only the historical facts needed by the listed Core invariants.

## Experimental protocol

- Baseline: PR #81 head a0e89d11012aeef6bd25959bdf38dc92eae29654.
- One-factor comparison: A0 versus A2; A0 model/config are byte-for-byte from the baseline.
- TLA+ Tools v1.7.4 / TLC 2.19, pinned JAR SHA-256 936a262061c914694dfd669a543be24573c45d5aa0ff20a8b96b23d01e050e88.
- Java 17, 1 GiB heap, one TLC worker, seed 1, fingerprint seed 0.
- Sequential execution on the same GitHub-hosted runner; 600-second diagnostic budget per variant.
- Capture exact model/config/runner hashes, last TLC progress line, depth if completed, exit status, and raw logs/artifact.

A 10-minute sample is a performance diagnostic only. Timeout/cancellation is incomplete, never PASS. A single pair is a screening result, not a statistical performance claim. If a material difference appears, repeat paired runs under the same pinned environment before making a performance decision.

## Explicit non-goals

A2 does not replace A0, prove refinement, prove complete audit reconstruction, approve A3, authorize merge/deployment, or close M3. No semantic bound is reduced. No claim-event payload history is silently discarded from the acceptance model.

## Runner instrumentation note

The previous A0/A1 runner attempted to match a TLC progress line as if generated and distinct-state counts were adjacent. Actual TLC output inserts throughput fields between them, leaving the TSV summary empty even though the raw logs contain progress. The A0/A2 runner records the complete final Progress line verbatim to avoid brittle parsing and preserve source evidence.

## A0/A2 relation: information loss and proof strategy

A direct functional refinement mapping from an A2 state to an A0 state cannot reconstruct the full A0 `claimEvents` set from the four A2 summaries. A0 records retain the complete payload of every claim/reclaim event (including worker, principal, prior token, timestamps, lifecycle version, source state, tenant, installation, event kind, and sequence). A2 retains only the latest full record plus historical token and sequence projections and a count. Earlier full payloads are irrecoverable from an arbitrary A2 state.

The following projection is useful, but is not a complete functional mapping to A0:

- `claimEventCount = Cardinality(claimEvents)`;
- `consumedClaimTokens = {e[6] : e ∈ claimEvents}`;
- `claimEventSequences = {e[15] : e ∈ claimEvents}`;
- `lastClaimEvent` is `NoClaimEvent` when the set is empty; otherwise it is the event with the greatest sequence;
- all non-Claim-Event variables, including `acceptedHistory`, map identically.

It must be treated as a candidate relation/projection, not as proof of full state equivalence.

### Separate proof model with an auxiliary history variable

Keep two models with different purposes:

1. **A2 Performance Model:** the current compact A2 model, unchanged for paired state-space and throughput diagnostics.
2. **A2 Proof Model:** a separate proof-only augmentation of A2 with a ghost/history variable `ghostClaimEvents`. It records the full event record whenever `lastClaimEvent` changes and is unchanged on every other A2 action.

The intended construction is:

- `InitH == Init /\\ ghostClaimEvents = {}`;
- `NextH == Next /\\ ghostClaimEvents' = IF lastClaimEvent' # lastClaimEvent THEN ghostClaimEvents ∪ {lastClaimEvent'} ELSE ghostClaimEvents`;
- `varsH == <<vars, ghostClaimEvents>>`;
- `SpecH == InitH /\\ [][NextH]_varsH`.

This update rule is admissible only after action review confirms that (a) exactly the three claim-event-producing actions change `lastClaimEvent`, (b) every such action creates a fresh, distinct event record, and (c) all other actions leave it unchanged. Those conditions must be checked against the complete action definitions, not assumed from the action names.

The proof obligations are:

1. **History-variable conservativity:** hiding `ghostClaimEvents` from `SpecH` yields the original A2 behavior; the ghost variable must not influence guards or actual state transitions.
2. **Projection relation:** prove count, consumed-token set, sequence set, and latest-record projections equal the corresponding projections of `ghostClaimEvents`.
3. **A0 correspondence:** relate `ghostClaimEvents` to A0's complete `claimEvents`; prove Init and every corresponding next-state action preserve the relation, including rejected operations and all protected mutations.
4. **Historical invariants:** check the A0 universal properties over `ghostClaimEvents`, not merely over `lastClaimEvent`.
5. **Behavioral refinement:** establish step simulation/refinement under an explicit mapping or relation, including stuttering behavior and the event-sequence calculation.

The proof-only full-history model is implemented in `formal/A2WorkerLeaseGenerationHistory.tla`, configured by `formal/A2WorkerLeaseGenerationHistory.cfg`, and run by `scripts/formal/run_g09_m3_a2_history_proof.sh`. After correcting the initial declaration-order issue (`NoClaimEvent` before `Init`), TLC parsed and semantically processed both modules and entered breadth-first model checking. On run `47103686770` at head SHA `87a47dd7af90394e39f5ccb63ddca2af8dfa956c`, it reached depth 19 after 600 seconds with 72,124,422 generated states, 11,311,975 distinct states, and 4,599,707 states remaining in the queue. The runner correctly recorded `TIME_BUDGET_EXHAUSTED_INCOMPLETE_NOT_A_PASS`; no invariant violation was reported before timeout, but no completion or PASS was established. The TLC log and metadata were preserved in artifact `15716234707` (181,570,339 bytes; SHA-256 `725dee613f3c1f8d024aba3ae14741e1b858b5d67c67aba322957a910c6ed6d5`).

The full-history model remains a diagnostic reference. A compact sticky-monitor experiment was subsequently run, but the latest evidence does not justify keeping those monitors in the acceptance path. TLC checks configured invariants in every reachable state. Each of the three event-producing A2 actions atomically changes `lastClaimEvent`, while the other actions leave it unchanged; therefore the state immediately after each emitted event is checked against the event-local invariants before a later event can replace the snapshot. For the three predicates already expressed as invariants over `lastClaimEvent`, sticky Boolean monitors duplicate that coverage while adding auxiliary state. This conclusion is limited to those event-local predicates; it does not reconstruct earlier full event payloads or prove the A0/A2 refinement relation.

### Action correspondence inventory

The source-level action inventory is below. “Operational primed variables” lists the state updated by the action apart from the event-history representation; all variables not primed by an action are constrained by its `UNCHANGED` clauses. The A0 and A2 action guards and operational updates are intended to be identical.

| Action | Operational primed variables | A0 event history | A2 event summaries | Proof-model ghost update |
|---|---|---|---|---|
| `StartRequest` | request fields; `lastGuardFailed` | unchanged | unchanged | unchanged |
| `AcquireSerializationBlocker` | `lockOwner`, `blockerAvailable` | unchanged | unchanged | unchanged |
| `ReleaseSerializationBlocker` | `lockOwner` | unchanged | unchanged | unchanged |
| `AcquireSerializationPoint` | `lockOwner`, `requestState`, `lockAcquireTime` | unchanged | unchanged | unchanged |
| `ReleaseSerializationPoint` | `lockOwner`, `requestState`, `requestWorker`, `requestOp` | unchanged | unchanged | unchanged |
| `CompetingReclaim` | claim owner/token/generation/expiry/state; worker claim arrays; `mutationCount`; `lastGuardFailed` | append `ClaimEventRecord(w, "reclaim", token)` | increment count; add token and sequence; replace latest record | append post-state `lastClaimEvent` |
| `InitialClaim` | claim owner/token/generation/expiry/state; worker claim arrays; `mutationCount`; request and lock release fields; `lastGuardFailed` | append `ClaimEventRecord(w, "claim", token)` | increment count; add token and sequence; replace latest record | append post-state `lastClaimEvent` |
| `Reclaim` | claim owner/token/generation/expiry/state; worker claim arrays; `mutationCount`; request and lock release fields; `lastGuardFailed` | append `ClaimEventRecord(w, "reclaim", token)` | increment count; add token and sequence; replace latest record | append post-state `lastClaimEvent` |
| `RejectClaim` | request release fields; `lastGuardFailed`; `lastFailureMutationCount` | unchanged | unchanged | unchanged |
| `AdvancePersistenceTime` | `persistenceTime` | unchanged | unchanged | unchanged |
| `SetWorkerClockSkew` | `workerClock` | unchanged | unchanged | unchanged |
| `AdvanceLifecycleVersion` | `lifecycleVersion` | unchanged | unchanged | unchanged |
| `ApplyProtectedTransition` | work state/claim ownership fields; possibly `claimGeneration` under the designated mutation; `mutationCount`; `acceptedHistory`; request and lock release fields; `lastGuardFailed` | unchanged | unchanged | unchanged |
| `RejectProtectedTransition` | request and lock release fields; possibly `mutationCount` under `guard_mutates`; `lastGuardFailed`; `lastFailureMutationCount` | unchanged | unchanged | unchanged |

For the three event-producing actions, A0 and A2 use the same `ClaimEventRecord` constructor. Their only event-sequence expression difference is `Cardinality(claimEvents)` versus `claimEventCount`; the projection obligation equates these values. Likewise, A0's `UsedClaimTokens` comprehension over `claimEvents` must equal A2's `consumedClaimTokens`, making `FreshTokenValues` equivalent. The four A2 summary updates are atomic in each of the three actions. The generic ghost update records the new `lastClaimEvent` on exactly those transitions, conditional on the verified fact that no other action changes that variable.

A source-level normalized comparison has now been performed for all 14 actions and `Next`: after replacing the A0/A2 history-specific updates with a common history placeholder, their guards, operational primed variables, and `UNCHANGED` clauses are identical. The `ClaimEventRecord` constructor is byte-for-byte identical. The remaining representation substitutions are explicit: A0 `UsedClaimTokens` derives token values from `claimEvents`, while A2 reads `consumedClaimTokens`; A0 `NextEventSequence` uses `Cardinality(claimEvents)`, while A2 uses `claimEventCount`; and A0 appends one full record while A2 atomically updates its four summaries. These substitutions are equivalent only under the projection relation already stated. This is source-level action correspondence evidence, not yet an inductive proof or a completed TLC proof. Rejected claim/protected-transition actions must not append an event or mutate any summary.

### Required negative controls

The proof harness must include mutation-specific negative controls and demonstrate that the expected invariant catches each defect:

- NC-01: reuse a consumed token → token non-reuse fails;
- NC-02: omit a claim-event sequence → sequence completeness fails;
- NC-03: duplicate a lifecycle sequence → sequence uniqueness fails;
- NC-04: make latest record/token disagree → latest-token coherence fails;
- NC-05: mutate summaries during a rejected operation → rejected-operation non-mutation fails;
- NC-06: append an event without advancing generation/count → event-count/generation coherence fails.

Each control must produce a reproducible counterexample against the intended invariant. A control that does not fail is evidence of a gap in the invariant or test harness, not a pass.

The paired A0/A2 TLC run remains a performance diagnostic only. It does not prove this relation, refinement, or complete audit reconstruction. A2 remains diagnostic only; no A3, merge, deployment, or M3 closure is authorized by this experiment.

## Latest CI evidence and monitor reassessment

Run: [47106633210](https://github.com/tecpey/lottorito-platform/actions/runs/47106633210)  
PR head SHA: `d75550dff2d5a724b4997d24ccdda844c089179f`  
TLC toolchain: TLA+ Tools v1.7.4 / TLC 2.19; JAR SHA-256 `936a262061c914694dfd669a543be24573c45d5aa0ff20a8b96b23d01e050e88`.

The paired A0/A2 job completed its diagnostic wrapper successfully, but **both TLC variants exhausted their 600-second budgets**. The runner explicitly classified both as `TIME_BUDGET_EXHAUSTED_INCOMPLETE_NOT_A_PASS`:

| Metric at timeout | A0 | A2 |
|---|---:|---:|
| Generated states | 92,548,050 | 93,150,721 |
| Distinct states | 14,341,186 | 14,433,014 |
| Queue remaining | 5,700,599 | 5,738,315 |
| Last reported depth | 19 | 19 |

This single incomplete pair shows no material A2 performance advantage. It is not a completed model-checking result and must not be described as PASS.

The compact Event Monitor job also timed out after 600 seconds: depth 19, 86,706,837 generated states, 13,496,426 distinct states, and 5,417,289 states remaining in the queue. Its outcome was `TIME_BUDGET_EXHAUSTED_INCOMPLETE_NOT_A_PASS`; no invariant violation was reported before timeout, but completion was not established.

### Decision on the sticky Event Monitor

The three sticky monitors duplicate the existing state-invariant checks for:
- generation advances exactly once;
- the current emitted Claim Event is well formed;
- an initial Claim originates from `ready`.

Because TLC checks invariants on every reachable state, and each event-producing action atomically updates `lastClaimEvent`, a malformed event is checked in the state created by its emission. A later event cannot erase the earlier counterexample before TLC has checked that state. The sticky monitors therefore add state-space overhead without adding coverage for these three event-local properties. The monitor job is removed from the main CI workflow; its TLA+ module and runner remain as a non-gating diagnostic artifact for reproducibility. This does not remove the need for the six negative controls, nor does it prove full historical-payload equivalence or A0/A2 refinement.

### Next verification step

Build an isolated mutation harness with six transition-semantic mutants. For NC-05, check the rejected-operation non-mutation obligation as an action/temporal property, separately for `RejectClaim` and `RejectProtectedTransition`; do not infer it solely from `GuardFailureHasZeroMutation`, which checks `mutationCount` rather than all four event-summary variables. Each mutant must produce a counterexample against its named target property, while the unmutated baseline must satisfy the same property within the selected finite model bounds. A timeout, parser failure, or unrelated invariant failure is not a killed mutant.
