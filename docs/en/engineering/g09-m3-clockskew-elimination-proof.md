# G09 M3: Proof of Experimental SetWorkerClockSkew Elimination from the Projection

**Document ID:** LOT-G09-M3-CLOCKSKEW-ELIMINATION
**Version:** 0.7.0
**Status:** Research — in progress

## Current evidence status

- Type: research and formal proof; canonical model unchanged
- Permitted scope: only `Mutation = "none"`
- Reference model: `G09M3WorkerLeaseGeneration.tla`
- Canonical source SHA: `6aef3090e7a428c4e3bffa82a8ce9ebea1639a3a`
- TLAPS: **PASS, all 27 obligations proved** in an exact-head run using pinned tools; 8 SMT-proved and 19 trivial.
- Mutation negative controls: Canonical showed the expected sensitivity; Reduced did not produce a conclusive result in the two clock-related controls; details below.
- Paired Canonical VIEW versus Reduced VIEW benchmark: the first pair completed, but both cases timed out at the 10-minute cap; the data is an encouraging initial signal, not a performance proof.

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

### Targeted worker_clock follow-up

[Targeted run 50634890644](https://github.com/tecpey/lottorito-platform/actions/runs/50634890644) preserved the required two-worker constant domain and used a state constraint to limit effective activity to at most one worker. This is not a one-worker model and does not change the source assumption `Cardinality(Workers)=2`.

Result, with exact checkout `c42ba03b43dcdd96408575e9e294f9e4a971f59c`, TLA+ Tools v1.7.4, pinned JAR hash, Java 17, two TLC workers, 4 GiB heap, seed=1, and fp=0:

- Canonical: found the `EveryAcceptedMutationWasAuthorized` counterexample in about 2 seconds at depth 10; 94,336 generated states and 19,558 distinct states.
- The Canonical trace includes `SetWorkerClockSkew` for W0, changing its clock from 0 to -1, followed by `ApplyProtectedTransition`. In the final state, `persistenceTime=2`, `workerClock[W0]=-1`, `requestPreLockValid=TRUE`, and a heartbeat event is recorded in `acceptedHistory`, violating the authorization invariant.
- Reduced: timed out at the 6-minute cap; the last recorded progress was 45,249,949 generated states, 15,613,832 distinct states, 4,601,513 queued states, and depth 24.
- The Reduced result remains **INCONCLUSIVE**; timeout does not prove that the counterexample is absent from Reduced. However, this experiment shows Canonical finds the counterexample quickly within the targeted subset, while Reduced did not find it within the same budget.

This evidence makes extending elimination to `Mutation="worker_clock"` unjustified. In that mode, the removed action is not merely an inert stutter with respect to future observable behavior: changing the hidden variable affects a later observable transition guard. The successful proof remains restricted to `Mutation="none"`.

### Negative-control conclusion

- Canonical showed the expected sensitivity in both clock-dependent modes.
- Reduced continued to expose the violation in `prelock_time`.
- Reduced `worker_clock` timed out in both controls; no PASS or absence of violation has been proved.
- Both `worker_clock` and `prelock_time` remain outside the permitted reduction scope.

## Paired benchmark and performance criteria

[Paired TLC run 50633588815](https://github.com/tecpey/lottorito-platform/actions/runs/50633588815) ran Canonical VIEW and then Reduced VIEW on the same runner, using TLA+ Tools v1.7.4, the pinned JAR hash, Java 17, two workers, 4 GiB heap, Parallel GC, seed=1, fp=0, and a 10-minute cap per case. Both cases timed out; neither is a TLC PASS.

The last progress sample for each case was recorded after approximately 9 minutes and 3 seconds:

| Metric | Canonical VIEW | Reduced VIEW |
|---|---:|---:|
| Generated | 161,536,637 | 112,547,360 |
| Distinct | 23,142,996 | 36,289,220 |
| Queue | 7,867,777 | 11,708,151 |
| Depth | 23 | 24 |
| Generated/min | 17.85M | 12.44M |
| Distinct/min | 2.56M | 4.01M |

This observation is directionally consistent with the earlier Action Coverage diagnostic: in [run 50631302697](https://github.com/tecpey/lottorito-platform/actions/runs/50631302697), `SetWorkerClockSkew` had a count of zero and a cost of 32,242,542. Per the [TLC Coverage definition](https://www.docs.tlapl.us/using%3Acoverage), count is the number of distinct states discovered after an action, while cost is the number of operations used to enumerate sets; cost is not elapsed time or CPU-seconds.

At the same-time snapshot (~9:03), Reduced had 30.3% fewer generated states, 56.8% more distinct states, and one additional depth level. We also compared the first progress sample at which each run had reached the same depth, 23:

| Metric at first observed depth-23 sample | Canonical VIEW | Reduced VIEW |
|---|---:|---:|
| Progress sample elapsed time | 8:03 | 5:03 |
| Generated | 143,885,420 | 63,915,105 |
| Distinct | 20,583,733 | 21,252,542 |
| Queue | 6,895,661 | 7,150,820 |

At this same-depth comparison, Reduced reached the first observed depth-23 sample about three minutes earlier, with 55.6% fewer generated states and 3.2% more distinct states. TLC reports progress at one-minute intervals, so the exact time of reaching that depth is not known; the samples only bound it to an interval.

This pattern is consistent with removing redundant enumeration associated with the hidden action. However, both runs timed out, Canonical always ran first, queue/frontier positions differed, and only one pair is available; this is not yet proof of elapsed-time improvement or stable performance gain.

The six model/configuration files in the benchmark checkout were compared byte-for-byte with the current branch and were identical. The next step is a reversed-order pair (Reduced-first), followed by multiple independent repetitions with alternating order.

**Methodological note:** the official TLC documentation defines `-seed` for the pseudo-random generator used in simulation. These experiments use BFS model checking, so changing `-seed` is not treated as meaningful randomization of BFS. Independent repetitions and order reversal are used to control execution-order and runner variance. [TLA+ current tools](https://github.com/tlaplus/tlaplus/blob/master/general/docs/current-tools.md).

Performance acceptance requires:
1. Both initial runs to produce comparable, classifiable evidence.
2. Multiple independent repetitions with alternating Canonical/Reduced order on a controlled runner class. Do not treat `-seed` variation as BFS randomization; TLC documents it for simulation.
3. Recording source SHA, config hash, JAR hash, Java, heap, GC, workers, seed, fp index, runner, and elapsed time.
4. Actual elapsed time and throughput—not state counts alone—as decision metrics.
5. If either side times out, that pair is insufficient to claim a performance advantage.

## Acceptance criteria

This research may be accepted as a restricted optimization only when:
- TLAPS passes with pinned tools; **complete**.
- Mutation scope and negative-control results are documented; **documented; targeted worker_clock control remains INCONCLUSIVE**.
- Reduced TLC is checked with the same invariants; **under evaluation; clock-dependent controls are inconclusive**.
- The first paired run is complete but both cases timed out; its initial signal is encouraging. Reversed-order and repeated-run evidence needed to establish stable elapsed-time/throughput improvement is **not yet complete**.

## Non-negotiable boundaries

- The canonical file, constants, source actions, and invariants remain unchanged.
- `Mutation = "worker_clock"` and `Mutation = "prelock_time"` remain outside the elimination scope.
- TLAPS success is not TLC PASS.
- A TLC timeout is INCONCLUSIVE.
- Fewer states alone do not prove a performance improvement.
- The targeted state constraint is only for witness reproduction; its result is not equivalent to exhaustive checking of the unconstrained model.
- This research does not establish runtime correctness, integration correctness, or production readiness.

## Outputs

- Isolated `G09M3ClockSkewEliminationProof.tla` module
- Shared `G09M3ClockSkewReducedTLC.tla` model used by proof and TLC
- Independently traceable TLAPS run
- Synchronized Persian and English documentation
- Separate Canonical/Reduced configurations and negative controls
- Paired benchmark, with no changes to the canonical model
