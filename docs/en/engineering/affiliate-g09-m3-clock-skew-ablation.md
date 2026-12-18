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

Diagnostic experiment remains incomplete. Two screening runs exposed TLC formula/configuration errors in the ablated cases; all canonical cases timed out. No valid paired performance result or refinement proof exists. Canonical A0/A2 sources, the A0-to-A2 mapping and original negative-control configurations remain unchanged. The PR is Draft and is not an M3 acceptance change.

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