# G09 M3: Proof of Experimental SetWorkerClockSkew Elimination from the Projection

**Document ID:** LOT-G09-M3-CLOCKSKEW-ELIMINATION-EN
**Version:** 0.2.0
**Status:** Research — in progress


## Current evidence status

- Type: research and formal proof; canonical model unchanged
- Permitted scope: only `Mutation = "none"`
- Reference model: `G09M3WorkerLeaseGeneration.tla`
- Canonical source SHA: `6aef3090e7a428c4e3bffa82a8ce9ebea1639a3a`
- TLAPS: **PASS, all 27 obligations proved** in an exact-head run using pinned tools; 8 SMT-proved and 19 trivial.
- Mutation negative controls: completed, with one INCONCLUSIVE case; details below.
- Paired Canonical VIEW versus Reduced VIEW benchmark: still running; no performance conclusion has been made.

## Question and scope

Can the action that changes `workerClock` be removed from an experimental VIEW model without changing its observable behaviors under a restricted configuration?

This decision is restricted to `Mutation = "none"`. In `prelock_time` and `worker_clock` modes, hidden variables may affect guards of later transitions; eliminating the action in those modes is not permitted.

## Source evidence and formalization

- `VisibleVars` excludes `workerClock` and `requestPreLockValid`.
- `SetWorkerClockSkew` changes only `workerClock`.
- `SetWorkerClockSkewProjected` is exactly `UNCHANGED VisibleVars`.
- Under `Mutation = "none"`, guard branches depending on `workerClock` and `requestPreLockValid` are inactive.
- `StartRequest` computes `requestPreLockValid` from `workerClock`, but this value is not consumed by a visible transition guard in this Mutation mode.

The TLC-safe shared model defines `ReducedNext` with only `SetWorkerClockSkew` removed; the proof module imports the same definition to prevent proof/model drift.

The main observable-level theorem is equality of stuttering closures:

`[ProjectedNext]_VisibleVars = [ProjectedNextWithoutClockSkew]_VisibleVars`

## Formal proof result

[TLAPS run 50633549193](https://github.com/tecpey/lottorito-platform/actions/runs/50633549193) passed on the exact checkout, using TLA+ Tools v1.7.4 and the pinned JAR hash:

- `PROOF_STATUS=PASS`
- `OBLIGATIONS=27`
- `PROVED=8`
- `TRIVIAL=19`

This supports factorization of the 13 remaining actions, inclusion of ReducedNext in canonical Next, preservation of HiddenTypeOK, hidden-extension existence for the reduced projection, and equality of observable stuttering closures. This proof does not replace TLC model checking or benchmarking.

## Mutation negative-control results

[Negative-control run 50633762142](https://github.com/tecpey/lottorito-platform/actions/runs/50633762142) completed with verified checkout and JAR hashes:

| Mode | Canonical | Reduced | Interpretation |
|---|---|---|---|
| `worker_clock` | Detected violation of `EveryAcceptedMutationWasAuthorized` | Timed out after 4 minutes | INCONCLUSIVE; neither PASS nor evidence of absence of a violation |
| `prelock_time` | Detected the same violation | Detected the same violation | The reduced run did not hide this counterexample |

Therefore:
- Canonical reproduced the expected sensitivity in both modes.
- Reduced still exposed the violation in `prelock_time`.
- Reduced `worker_clock` has no conclusive result because it timed out.
- Neither mode is admitted into the reduction's permitted scope. A more targeted control is needed for `worker_clock`; timeout must not be interpreted as proof of failure or success.

## Paired benchmark and performance criteria

[Paired TLC run 50633588815](https://github.com/tecpey/lottorito-platform/actions/runs/50633588815) runs Canonical VIEW and Reduced VIEW sequentially on the same runner, with identical tool version, resources, worker count, heap, GC, seed, and fingerprint index, and a 10-minute cap per case.

At the time of this revision, the paired run has not completed and its final artifact is not yet available. No claim of elapsed-time or throughput improvement is justified.

Performance acceptance requires:
1. Both initial runs to produce comparable, classifiable evidence.
2. Multiple repetitions with alternating Canonical/Reduced order and multiple seeds on a controlled runner class.
3. Recording source SHA, config hash, JAR hash, Java, heap, GC, workers, seed, fp index, runner, and elapsed time.
4. Actual elapsed time and throughput—not state counts alone—as decision metrics.
5. If either side times out, that pair is insufficient to claim a performance advantage.

## Acceptance criteria

This research may be accepted as a restricted optimization only when:
- TLAPS passes with pinned tools; **complete**.
- Mutation scope and negative-control results are documented; **documented, with one INCONCLUSIVE case**.
- Reduced TLC is checked with the same invariants; **under evaluation**.
- Paired and controlled repeated benchmarks demonstrate real elapsed-time/throughput improvement; **not yet complete**.

## Non-negotiable boundaries

- The canonical file, constants, source actions, and invariants remain unchanged.
- `Mutation = "worker_clock"` and `Mutation = "prelock_time"` remain outside the elimination scope.
- TLAPS success is not TLC PASS.
- A TLC timeout is INCONCLUSIVE.
- Fewer states alone do not prove a performance improvement.
- This research does not establish runtime correctness, integration correctness, or production readiness.

## Outputs

- Isolated `G09M3ClockSkewEliminationProof.tla` module
- Shared `G09M3ClockSkewReducedTLC.tla` model used by proof and TLC
- Independently traceable TLAPS run
- Synchronized Persian and English documentation
- Separate Canonical/Reduced configurations and negative controls
- Paired benchmark, with no changes to the canonical model

