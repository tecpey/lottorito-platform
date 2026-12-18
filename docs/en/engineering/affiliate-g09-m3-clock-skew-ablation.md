# G09 M3 Clock-Skew Transition Ablation

**Document ID:** LOT-AFFILIATE-G09-M3-CLOCK-SKEW-ABLATION-001  
**Version:** 0.1.2  
**Status:** Proposed diagnostic experiment; Draft; not an M3 acceptance change

## 1. Purpose and decision boundary

This experiment isolates the cost and behavioral contribution of the `SetWorkerClockSkew` transition in the finite G09 M3 model. It is a research-only restriction of the existing specification. It does not modify the canonical A0/A2 modules, their transition relation, the existing worker-clock negative control, or the A0-to-A2 mapping.

The experiment answers two separate questions:

1. **Transition inclusion:** are all non-stuttering transitions admitted by the ablated specification also admitted by the canonical specification?
2. **Diagnostic cost:** under identical finite constants, symmetry, TLC version, heap, worker count, seed, fingerprint and per-run budget, does the ablated model show a measurable change in state-generation throughput, distinct states, queue and depth?

A positive result for either question is not authorization to remove clock-skew behavior from the acceptance model or runtime.

## 2. Exact construction

The diagnostic wrapper is `formal/G09M3ClockSkewAblation.tla`:

```tla
ClockSkewAblatedNext ==
    Next /\ UNCHANGED workerClock

ClockSkewAblatedSpec ==
    Init /\ [][ClockSkewAblatedNext]_vars
```

The canonical `Next` is reused rather than copied. The additional conjunct restricts the relation to transitions that preserve `workerClock`. This avoids duplicating the 14-action disjunction and reduces the risk that a copied diagnostic relation silently drifts from the canonical source.

The wrapper also declares `ClockSkewPinned`, a state invariant stating that the worker-clock map remains all zero. TLC checks it in each ablated configuration. The action-level subset formula `ClockSkewAblationTransitionSubset == ClockSkewAblatedNext => Next` follows directly by propositional elimination from the definition; it is documented as a mathematical argument and is not submitted to TLC as a temporal `PROPERTY`. TLC 2.19 rejects general temporal formulas containing actions unless they have the supported forms `<>[]A` or `[]<>A`. The ablated behavior is a one-way restriction, not an equivalence: it intentionally excludes canonical behaviors in which a worker clock changes.

## 3. Source-level scope audit

The canonical A0 source at the experiment base is pinned by Git blob SHA:

- `formal/G09M3WorkerLeaseGeneration.tla`: `6aef3090e7a428c4e3bffa82a8ce9ebea1639a3a`;
- `formal/A2WorkerLeaseGeneration.tla`: `20144f914f725c4e40bd40d7e353604f9fa5a38d`;
- `formal/A0ToA2Refinement.tla`: `ea14db8316a07203a81059d927f971c939fd4c22`.

Source inspection identifies `SetWorkerClockSkew(w, skew)` as the only canonical action that primes `workerClock`. The other action definitions preserve it through `UNCHANGED workerClock` (or include it in a larger `UNCHANGED` tuple). The wrapper does not replace or edit those definitions.

All benchmark configurations set `Mutation = "none"`. This restriction is essential: the `worker_clock` and `prelock_time` mutation modes intentionally use clock/skew observations to test guard sensitivity. Results from the ablated baseline must not be generalized to those mutation configurations.

## 4. Benchmark design

Three diagnostic families are compared:

| Family | Canonical configuration | Ablated configuration |
|---|---|---|
| A0 invariants | `A0ToA2A0InvariantsDiagnostic.cfg` | `G09M3ClockSkewAblatedA0.cfg` |
| A2 mapped invariants | `A0ToA2A2InvariantsDiagnostic.cfg` | `G09M3ClockSkewAblatedA2.cfg` |
| A0-to-A2 refinement | `A0ToA2RefinementOnlyDiagnostic.cfg` | `G09M3ClockSkewAblatedRefinement.cfg` |

The runner executes each canonical/ablated pair sequentially on the same hosted runner. Pair order is alternated across families to reduce simple order bias. Profiler/coverage is disabled for timing runs. Symmetry is retained for the invariant-only A0/A2 families; it is disabled for both canonical and ablated refinement configurations because TLC warns that symmetry during temporal-property checking can miss violations. The ablated A0/A2 configurations also check the extra `ClockSkewPinned` invariant, which the canonical model cannot satisfy. Therefore this screening is not an exactly matched invariant workload and must not be used to claim a pure performance delta. A follow-up benchmark must move `ClockSkewPinned` to a separate ablated-only full-state smoke configuration, then compare canonical/ablated A0/A2 with identical invariant sets. TLC is pinned to TLA+ Tools v1.7.4 / TLC 2.19, with the verified JAR SHA-256 `936a262061c914694dfd669a543be24573c45d5aa0ff20a8b96b23d01e050e88`.

The first execution is a **screening experiment**, not a benchmark-of-record: one paired sample per family, 180 seconds per case. It can identify a promising direction or a regression, but cannot establish statistical significance, median completion time, or a generally applicable speedup. If a material effect appears, follow-up must include a discarded warm-up and at least three completed paired samples per family on the same machine class. Incomplete samples are excluded from completion-time medians and must remain visible in the evidence set.

Record for each run:

- exact checkout, PR head/base, source, wrapper, configuration, runner, workflow and JAR identities;
- Java/runtime, hosted image, kernel, CPU model, logical CPU count and available memory;
- monotonic wall duration, TLC exit status and explicit classification;
- last progress snapshot: depth, generated states/rate, distinct states/rate and queue;
- raw TLC log and SHA-256 digest.

The screening workflow uses a fixed timeout. A timeout is an incomplete observation, not a pass and not a model counterexample. Profiling is excluded from timing because TLC documents profiling overhead and notes that its enumeration cost is not equivalent to sampled CPU time.

## 5. Correct interpretation

Ablation can show that a transition family contributes to the finite reachable-state graph or to exploration cost. It cannot show that the transition is semantically unnecessary in the complete protocol.

In particular:

- The ablated specification is a strict behavioral restriction, not an equivalence proof.
- A0/A2 finite-state results under `Mutation = "none"` do not validate the `worker_clock` or `prelock_time` negative controls.
- A lower state count or higher fixed-budget throughput is not, by itself, proof that the original model can safely omit clock skew.
- A completed finite TLC run remains bounded evidence for the recorded constants; a timeout remains inconclusive.
- The canonical model, original mutation configurations and existing negative-control path remain unchanged.

## 6. Acceptance gates

This research PR may be considered complete only when:

1. the wrapper and all three ablated configurations parse and run on the exact PR head; `ClockSkewPinned` is checked as a state invariant, and the action-subset implication is justified separately from its definition;
2. the three canonical/ablated pairs have hash-addressed raw evidence;
3. every run is classified as complete, counterexample, timeout/incomplete or tool/configuration error;
4. the source-level claim that only `SetWorkerClockSkew` changes `workerClock` is rechecked against the exact canonical source SHA;
5. the unchanged canonical negative-control workflow still detects the expected worker-clock and heartbeat-generation mutants;
6. Persian/English documentation has been reviewed for semantic parity.

No canonical model edit, M3 closure, merge or deployment follows automatically from this experiment.

## 7. Research references

- [TLC Options and model-checking modes](https://tla.msr-inria.inria.fr/tlatoolbox/doc/model/tlc-options-page.html): state-space exploration and behavior-checking modes.
- [TLC Profiling](https://tla.msr-inria.inria.fr/tlatoolbox/doc/model/profiling.html): expression/action metrics, enumeration cost and profiling overhead.
- [Learn TLA+ — Optimizing Model Checking](https://learntla.com/topics/optimization.html): bounded model size, symmetry and separating safety/liveness checks.
- [Lamport and Merz, Auxiliary Variables in TLA+](https://arxiv.org/abs/1703.05121): behavior-preserving extensions and stuttering variables.

## 8. Current status

The third screening run parsed and explored all six cases without a counterexample in the explored prefixes, but every case timed out at 180 seconds. This is not a completed invariant check or a valid performance comparison: each ablated configuration checked one additional ClockSkewPinned invariant, so the workloads were not matched. A0/A2 ablated runs reached depth 22 versus canonical depths 18/19, but had slightly fewer distinct states at the timeout snapshot; the refinement ablated run had more distinct states than its canonical counterpart at the snapshot. These partial counts are traversal-progress observations, not final state-space sizes or speedup evidence. A separate five-repeat benchmark used heterogeneous concurrent hosted runners; all 15 unprofiled runs timed out, so completion-time medians do not exist and cross-runner throughput comparisons are not controlled. The three profiler runs are diagnostic only. The original M3 baseline/negative-control workflow and cost-diagnostics workflow were cancelled; their artifacts are not acceptance evidence. Canonical A0/A2 sources, the A0-to-A2 mapping and original negative-control configurations remain unchanged. PR #97 remains Draft and is not an M3 acceptance change.

## 9. Run 50224299893 — immutable screening result

- Artifact ID: `17195540345`; ZIP SHA-256: `75d8b9f5945088bade1b5f3e097741b92ef0de5a624b1354734557ba9192fb01`.
- Checkout: `7ddfc1a207bb24dd3df6d1d65390de1b876fd96d`; PR head: `89a2dd4e8154456201f9acc8550d463a804936de`; pinned TLC JAR SHA-256: `936a262061c914694dfd669a543be24573c45d5aa0ff20a8b96b23d01e050e88`.
- All three ablated cases failed during TLC semantic analysis, before state exploration, with `[] followed by action not of form [A]_v` at line 20 of `G09M3ClockSkewAblation.tla`. Exit status 150; elapsed times 0.57–0.62 seconds. These are tool/configuration errors, not counterexamples.
- Canonical cases reached the 180-second budget and remained incomplete: A0 36,893,592 generated / 5,784,559 distinct / depth 18; A2 30,133,011 / 4,747,652 / depth 17; refinement 9,629,260 / 1,582,066 / depth 15. These are last-progress snapshots, not completed state totals.
- No valid canonical/ablated comparison, speedup, state-space reduction, equivalence, or proof conclusion can be drawn from this run.
- The separate M3 baseline/negative-control run `50224298896` was cancelled; its artifact was not used to claim a negative-control result.
- First corrective change: the malformed temporal subset formula was replaced by the action-level implication `ClockSkewAblatedNext => Next`. The next run exposed that this action formula must not be checked as a general TLC temporal property. The runner manifest records runner-script and workflow Git blob hashes and experiment start time. The original artifact remains immutable.

## 10. Run 50236349433 — immutable second screening result

- Artifact ID: `17199244569`; ZIP SHA-256: `3ac1f2866037428fb87920237b7ed75e593898d81deda877ae5584ebb09a7dcc`.
- Checkout: `fe3afbd04f9104624569b485e66c6911d394d61f`; PR head: `234927e44684346bcbc4354d0ed6f698c19ad4d7`; PR base: `1be9cc142d5da97ac3f94fbb2387050693ed8be5`; TLC JAR SHA-256: `936a262061c914694dfd669a543be24573c45d5aa0ff20a8b96b23d01e050e88`.
- All three ablated cases exited 255 in 0.66–0.72 seconds before state exploration. TLC reported `Temporal formulas containing actions must be of forms <>[]A or []<>A.` The invalid construct was the general temporal implication used to assert transition inclusion. This is a TLC property-form restriction, not a protocol counterexample.
- All three canonical cases reached the 180-second budget and remained incomplete: A0 35,384,064 generated / 5,537,311 distinct / queue 2,238,504 / depth 17; A2 29,720,701 / 4,693,218 distinct / queue 1,937,598 / depth 17; refinement 9,298,927 generated / 1,527,219 distinct / queue 668,850 / depth 15. These are last-progress snapshots, not completion totals.
- The manifest records checkout and PR SHAs, all six config Git blob/content hashes, wrapper, runner-script and workflow Git blob hashes, TLC JAR hash, Java version, OS/kernel, CPU, memory, worker count, seed, symmetry and timeout.
- Corrective design for the next run: do not submit an arbitrary action-containing temporal implication as a TLC `PROPERTY`. The subset relation follows immediately by propositional elimination from `ClockSkewAblatedNext == Next /\ UNCHANGED workerClock`; retain it as a documented proof argument. Add `ClockSkewPinned` as a state invariant in each ablated model. Remove symmetry from both refinement diagnostic configurations because TLC warns that symmetry during temporal checking can miss violations. The two invariant-only families retain symmetry.
- This run provides no valid canonical/ablated comparison, speedup, state-space reduction, equivalence or completed refinement result.

## 11. Run 50345646268 — third screening result (immutable)

- Artifact ID: 17250760860; run URL: https://github.com/tecpey/lottorito-platform/actions/runs/50345646268. PR head used by the run: 09059ee6cef582509b2bdb727c20d3dbcf1844fc; checkout merge SHA: 11d6e2b034364de0b90454051b60387387bb7ae0. TLC JAR SHA-256: 936a262061c914694dfd669a543be24573c45d5aa0ff20a8b96b23d01e050e88.
- All six cases parsed and began state exploration. All six ended TIME_BUDGET_EXHAUSTED_INCOMPLETE at 180 seconds (TLC exit 124). No counterexample was reported in the explored prefixes; no run completed, so this is not a PASS.
- A0: canonical 52,989,024 generated / 8,323,079 distinct / queue 3,407,852 / depth 18; ablated 33,531,995 / 7,843,163 / queue 2,702,091 / depth 22.
- A2: canonical 43,332,246 generated / 6,783,222 distinct / queue 2,748,782 / depth 19; ablated 27,938,243 / 6,605,345 / queue 2,402,352 / depth 22.
- Refinement-only: canonical 13,090,107 generated / 2,192,020 distinct / queue 978,201 / depth 15; ablated 13,667,223 / 3,381,420 / queue 1,297,519 / depth 18.
- The ablated A0/A2/refinement configs each add ClockSkewPinned; their invariant workloads are therefore not identical to canonical. The wrapper is a strict transition subset, but the additional check confounds throughput. These last-progress counts cannot establish a smaller reachable state space or a speedup.
- The run is a single sequential screening sample on one runner (Intel Xeon 6975P-C, 4 logical CPUs, 1g heap, 4 TLC workers, seed 1). Manifest records source/config/runner/workflow/JAR hashes. It is not a benchmark-of-record.

## 12. Run 50345646225 — benchmark V2 result (immutable)

- The workflow completed successfully as a harness, but all 15 unprofiled runs (five per family: A0, A2, refinement-only) ended TIME_BUDGET_EXHAUSTED_INCOMPLETE at 180 seconds. No completion-time median or completion-time speedup can be computed.
- The five repetitions were dispatched as separate concurrent matrix jobs, not sequentially paired on one fixed runner. Manifests show heterogeneous CPU models (AMD EPYC 7763/9V45/9V74 and Intel Xeon 6975P-C/8573C), despite the same 4 logical CPU count, TLC 2.19 JAR, Java 17.0.21.1, 4 workers and 1g heap. Therefore raw throughput across these runners is not a controlled comparison.
- Three separate profiling jobs (A0, A2, refinement-only) also timed out at 180 seconds. Their TLC coverage counts are useful for locating hot expressions but are not elapsed CPU time and must not be mixed into timing statistics.
- Artifact IDs for unprofiled runs: A0 17249316841, 17249270994, 17249596214, 17248367663, 17248048453; A2 17248023519, 17247609497, 17249012324, 17248952697, 17250236449; refinement 17248284780, 17249414707, 17250850382, 17249519336, 17249677385. Profiling artifacts: A0 17249641715, A2 17248149649, refinement 17247903057.
- This run is harness evidence only. It does not show a model counterexample, completed proof, performance improvement or M3 closure.
