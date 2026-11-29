# G09 M3 Core/Audit Separation and Controlled State-Space Ablation

**Document ID:** LOT-AFFILIATE-G09-M3-CORE-AUDIT-ABLATION-001  
**Version:** 0.1.2  
**Status:** Diagnostic research specification; not an acceptance change
- Baseline: PR #81 head `a0e89d11012aeef6bd25959bdf38dc92eae29654`
- Diagnostic branch: `research/g09-m3-core-audit-ablation`

## 1. Purpose and non-goals

Run a reproducible, one-factor-at-a-time investigation of the M3 TLC state-space cost, then evaluate whether safety-state reasoning and audit-history reasoning can be separated without weakening the accepted M3 contract.

This document does **not** change PR #81, approve a new M3 semantics, or claim any TLC result. It does not authorize merge or deployment. The PR #81 baseline remains the acceptance reference until a separately reviewed model revision is approved.

## 2. Verified baseline facts

The current model has four work states: `ready`, `claimed`, `completed`, `quarantined`; two workers; lease duration 2; token domain of three symbolic values; generation bound 2; persistence-time bound 2. The current state vector includes operational/request/lock variables plus two history sets:

- `acceptedHistory`: records accepted protected mutations, including worker, owner, generation/token snapshots, timing, lifecycle, request values, operation, mutation count, and sequence.
- `claimEvents`: records claim/reclaim event snapshots and sequence.

The base configuration checks type/lock/ownership/lease/generation properties and history-dependent properties including token non-reuse, claim-event count vs generation, claim-event well-formedness, shared event sequence uniqueness/completeness, and latest-token consistency.

The runner uses TLC with one worker and a 1 GiB Java heap, and persists `-metadir` output. The current runner does not pass `-recover`. Run #102 on the baseline SHA was cancelled; it is not a completed proof. Its artifact existence does not establish that a recoverable checkpoint was preserved.

## 3. Non-negotiable semantic invariants

No diagnostic variant may silently alter:
1. The four-state domain and the approved operation matrix.
2. Initial Claim: READY → CLAIMED, generation +1.
3. Reclaim: expired CLAIMED → CLAIMED, generation +1, atomic owner/token/generation/lease replacement.
4. Heartbeat: CLAIMED → CLAIMED, generation unchanged, valid owner/token/generation/lifecycle/tenant/installation and unexpired authoritative lease.
5. Complete: CLAIMED → COMPLETED, generation unchanged.
6. Schedule Retry: CLAIMED → READY, generation unchanged.
7. Worker Park: CLAIMED → QUARANTINED, generation unchanged.
8. Serialization/competing-worker behavior, stale request fencing, and the guard-specific source-state requirements.
9. The exact protected tuple and zero-mutation requirement once Stage 2 is introduced.

Any reduction of workers, token values, clock/timing possibilities, request interleavings, mutation cases, or generation bounds is a separate semantic-bound change. It must not be presented as a performance-only ablation.

## 4. Controlled experiment matrix

Every experiment is derived from the same immutable baseline SHA and toolchain. Use the same Java/TLC version, heap, worker count, seed, symmetry setting, machine class, and time budget. Do not run variants concurrently on a constrained runner.

| ID | Variant | Single factor changed | Purpose |
|---|---|---|---|
| A0 | Baseline | None | Reference measurements; incomplete baseline remains incomplete |
| A1 | Accepted-history ablation | Stop storing full `acceptedHistory` payloads; retain only the smallest explicitly defined summary needed by Core checks | Quantify accepted-mutation history cost |
| A2 | Claim-event ablation | Stop storing full `claimEvents` payloads; retain compact claim count and consumed-token summary | Quantify claim-event history cost |
| A3 | Combined compact Core | Apply A1 and A2 together, only after each isolated result is recorded | Estimate compact Core cost |
| A4 | Audit-only | Preserve event-level checks and record shape while removing unrelated worker/request state only if a sound input trace boundary is specified | Measure audit checker independently; not a substitute for integrated proof |

A1/A2/A3 are diagnostic models until their refinement and trace-equivalence obligations are met. Their PASS cannot replace A0 or prove the original full contract.

## 5. Required compact Core state (candidate, subject to review)

The Core candidate may use compact summaries such as:
- `claimEventCount` (must equal current generation under the approved bounded semantics);
- `consumedClaimTokens` (must include every token ever committed by Initial Claim/Reclaim; membership prevents reuse);
- a bounded `lastAcceptedMutation` record sufficient to check the most recent accepted operation's authorization and generation effect;
- a monotonic `eventSequence` counter if Core needs to expose event ordering.

These are not automatically equivalent to full histories. For each removed history predicate, record exactly which compact state and transition invariant replaces it, or classify it as Audit-only. Never claim that a last-event snapshot proves a universal property over all past events.

## 6. Core vs Audit responsibilities

### Core Safety Model
Retains all operational behavior and nondeterminism relevant to safety:
- four-state machine and operation-specific guards;
- worker/request/serialization state and competing reclaim;
- owner, token, generation, lease, lifecycle, tenant and installation fencing;
- persistence time and worker clock skew;
- successful and rejected operations;
- compact summaries only where their preservation argument is explicit.

### Audit Model
Retains the event semantics that require historical evidence:
- claim/reclaim event shape and source-state correctness;
- accepted-operation authorization evidence;
- event sequence uniqueness and completeness;
- claim count/generation relationship;
- token non-reuse and latest-token reconstruction;
- cross-event lifecycle/event ordering constraints.

Audit must consume the same transition semantics or a precisely specified event alphabet. A separately invented event producer is not acceptable.


## 6A. Initial invariant allocation (working map)

This is an allocation map, not a claim that the candidate replacement has been implemented or proved.

| Existing invariant / property | Proposed owner | Required compact evidence or proof boundary |
|---|---|---|
| `TypeOK` | Core | Types and bounds for the compact operational state |
| `RequestLockCoherence` | Core | Request/lock protocol remains unchanged |
| `SingleClaimOwner` | Core | Current state, owner, token and lease relation |
| `GenerationHighWaterNeverRegresses` | Core | Current generation equals monotonic high-water value |
| `NewClaimHasCurrentOwnerAndToken` | Core | Current-state consistency |
| `InitialClaimOnlyFromReady` | Core + Audit | Guard/transition source-state check plus event source-state reconstruction |
| `ClaimTokenNeverReused` | Core + Audit | Core consumed-token set; Audit independently checks the event stream |
| `ClaimEventCountMatchesGeneration` | Core + Audit | Core scalar claim counter; Audit event cardinality compared with final generation |
| `ClaimTokenIsLatest` | Core + Audit | Core current-token consistency; Audit reconstructs latest committed token |
| `HeartbeatDoesNotAdvanceGeneration` | Core + Audit | Core last-transition summary/action check; Audit verifies every heartbeat event |
| `EveryAcceptedMutationWasAuthorized` | Audit + bridge | Full accepted-event evidence; Core guard semantics and event correspondence |
| `LeaseNeverRenewedAfterExpiry` | Core + Audit | Core authoritative-time guard; Audit verifies every heartbeat record |
| `LifecycleEventSequenceUnique` | Audit | Full event sequence uniqueness |
| `LifecycleEventSequenceComplete` | Audit | No gaps/duplicates across the accepted event stream |
| `GuardFailureHasZeroMutation` | Core | Must be upgraded in Stage 2 to compare the full protected tuple, not only mutationCount |

The cross-model bridge must prove that the Core's consumed-token set, claim counter, current token/generation and event sequence are exactly the projection of accepted events emitted by the same transition relation. If this cannot be established, the relevant property remains in the integrated model and is not considered discharged by the split.

## 7. Refinement and consistency obligations

Separate Core and Audit PASS results are insufficient. Before treating the decomposition as evidence, establish:

1. **State mapping:** define a total mapping from each integrated/reference state to Core state; state which audit variables are intentionally abstracted away.
2. **Initial-state correspondence:** every allowed reference initial state maps to an allowed Core initial state.
3. **Step simulation:** every reference transition maps either to the corresponding Core transition or to stuttering, with operation labels and relevant parameters preserved.
4. **Event correspondence:** every accepted or rejected protected operation has an unambiguous event interpretation; rejected operations cannot appear as accepted audit events.
5. **Invariant preservation:** each original invariant is assigned to Core, Audit, or a cross-model obligation. No invariant may disappear merely because it is expensive.
6. **Trace replay:** feed Core-produced operation traces into the Audit checker and require identical event interpretation. The audit checker must reject malformed, missing, duplicated, reordered, or unauthorized events.
7. **Cross-model negative controls:** include at least one mutation that changes Core behavior but should be detected by Audit, and one event corruption that Audit rejects while Core's operational projection remains unchanged.

The implementation may use a combined TLA+ refinement model, a trace-conformance model, or both. The chosen proof boundary must be explicit. If TLC cannot exhaust the combined relation, report that limitation; do not infer refinement from two unrelated PASS results.

## 8. Measurement protocol

For each run capture:
- exact Git commit SHA and hashes of model/config/runner/tool JAR;
- TLC version, Java version, heap, workers, seed, fingerprint/symmetry options;
- generated states, distinct states, queue size, maximum depth, elapsed time;
- peak RSS/heap if the runner can measure it reliably;
- completion/cancellation/timeout/exception status;
- invariant checked and exact counterexample trace for every mutant;
- artifact ID, file list, archive size, and SHA-256.

Use a fixed diagnostic time window (initially 10 minutes per variant) to compare progress when full exhaustion is not feasible. A time-window sample is **not** a proof or PASS. Record periodic TLC statistics from logs. Then run any promising variant to completion under a separately stated budget. Keep all runs isolated and preserve raw logs.

Do not compare measurements from different machines, tool versions, seeds, heaps, or worker counts as if they were controlled experiments.

## 9. Acceptance gates

No Core/Audit replacement is eligible for acceptance until:
- the baseline reference is preserved and its incomplete status is stated;
- every ablation has a one-factor change and a documented semantic-difference analysis;
- all original invariants are accounted for;
- refinement/trace-conformance obligations pass on the exact SHA;
- Core baseline completes without invariant violation;
- Audit baseline completes without invariant violation;
- all intended negative controls produce their exact expected counterexamples;
- counterexample traces are independently reviewed;
- Persian and English documents are synchronized.

No merge, deployment, or production-readiness claim follows from this diagnostic work.

## 10. Current finding and next actions

The history sets are credible state-space cost candidates because they store many-field records as set-valued state variables, but this remains a hypothesis until A1 and A2 are measured independently.

Next:
1. Build a diagnostic-only Core candidate on this branch, without editing PR #81.
2. Implement A1 first; keep the transition relation and every non-history state dimension unchanged.
3. Record the exact semantic obligations that move to Audit before removing any history predicate from Core.
4. Implement A2 as a separate branch commit only after A1's source diff and measurements are recorded.
5. Add the explicit mapping/trace-conformance checker before considering A3.


## 10A. A1 implementation boundary (diagnostic candidate)

A1 is now represented by `formal/A1WorkerLeaseGeneration.tla` and `formal/A1WorkerLeaseGeneration.cfg`. The source was derived from the PR #81 baseline model. Its operational actions, guards, constants, workers, timing bounds, request/lock interleavings, and claim-event records are intended to remain unchanged.

The sole history-representation change is:
- replace the unbounded-in-shape `acceptedHistory` set of full records with `acceptedMutationCount` and one `lastAcceptedMutation` record;
- increment the count exactly once on each accepted protected mutation;
- overwrite the last-record snapshot on that same transition;
- preserve event-sequence allocation as `acceptedMutationCount + Cardinality(claimEvents) + 1`.


### Required A0-to-A1 state relation

The candidate refinement relation must be proved, not assumed:

- `acceptedMutationCount = Cardinality(acceptedHistory)` in the reference state;
- if the reference history is empty, A1 stores `NoAcceptedMutation`;
- otherwise `lastAcceptedMutation` equals the unique reference record with the greatest event sequence;
- `claimEvents` is identical in both projections;
- all non-history state variables map identically.

Because each accepted record's sequence is allocated from the current accepted count plus claim-event cardinality plus one, and each claim event increments the latter cardinality exactly once, the mapping has a plausible inductive basis. The proof still must cover every action, especially competing reclaim, accepted protected mutations, and rejected guards. A1's TLC run alone does not discharge this refinement obligation.

The latest-record snapshot is sufficient for event-local safety invariants only because TLC checks invariants on every reached state: a violating accepted mutation creates a violating successor state before a later transition can overwrite the snapshot. This argument does **not** establish reconstruction of the complete historical event stream.

A1 retains compact-state checks for:
- accepted mutation authorization fields;
- heartbeat generation non-advancement;
- heartbeat lease non-renewal after expiry;
- observed claim-event sequence uniqueness and sequence bounds.

Full historical sequence completeness, reconstruction of every accepted operation, and independent replay remain Audit/bridge obligations. The A1 configuration is diagnostic, not an acceptance replacement.

Runner and workflow:
- `scripts/formal/run_g09_m3_a1.sh`
- `.github/workflows/formal-g09-m3-a1.yml`

The runner now executes A0 and A1 sequentially on the same GitHub-hosted runner, with a 600-second budget per variant and identical pinned TLA+ Tools v1.7.4/TLC 2.19, Java heap, worker count, seed, and fingerprint settings. It records last observed state statistics, depth, exit status, and outcome in a TSV summary. A timeout is recorded as incomplete and is never reported as PASS. Sequential execution avoids A0/A1 CPU and memory contention within the paired experiment. The dedicated workflow avoids triggering the 45-minute integrated M3 baseline workflow.

**Execution status:** model and runner committed to the diagnostic branch; TLC execution result is pending. No A1 performance claim or proof result is made yet.

## 11. References

- Leslie Lamport, *Specifying Systems* (TLA+ state machines, refinement, invariants).
- TLA+ Tools / TLC official documentation: https://github.com/tlaplus/tlaplus
- TLC command-line options and checkpoint/recovery documentation in the pinned TLA+ Tools release.
