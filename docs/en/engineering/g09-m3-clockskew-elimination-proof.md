# G09 M3: Proof of Experimental SetWorkerClockSkew Elimination from the Projection

**Document ID:** LOT-G09-M3-CLOCKSKEW-ELIMINATION
**Version:** 0.8.2
**Status:** Research — in progress

## Current evidence status

- Type: research and formal proof; canonical model unchanged
- Permitted scope: only `Mutation = "none"`
- Reference model: `G09M3WorkerLeaseGeneration.tla`
- Canonical source SHA: `6aef3090e7a428c4e3bffa82a8ce9ebea1639a3a`
- TLAPS: **PASS, all 27 obligations proved** in an exact-head run using pinned tools; 8 SMT-proved and 19 trivial.
- Mutation negative controls: Canonical showed the expected sensitivity; Reduced did not produce a conclusive result in the two clock-related controls; details below.
- Paired Canonical VIEW versus Reduced VIEW benchmark: initial, reversed-order, and two balanced-order repetitions completed; all eight TLC cases timed out. Reduced consistently reached one additional depth under the equal time budget and generated fewer total states, but CPU/RSS were essentially unchanged. This is a search-progress signal, not proof of elapsed-time speedup or exhaustive completion.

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

## Paired benchmark and performance interpretation

The follow-up experiments are now complete. All cases below used the same canonical A0 source blob, TLA+ Tools v1.7.4/JAR SHA, Java 17, two TLC workers, 4 GiB heap, Parallel GC, fp=0, and the same Canonical/Reduced VIEW configurations. Every TLC process reached its time cap; **all results are INCONCLUSIVE, not TLC PASS**.

### Order-reversal pair

[Reversed-order run 50635828998](https://github.com/tecpey/lottorito-platform/actions/runs/50635828998) ran Reduced first, then Canonical, with a 10-minute cap per case.

At the first observed sample at depth 22:

| Metric | Reduced VIEW | Canonical VIEW |
|---|---:|---:|
| Elapsed at sample | 4:04 | 7:03 |
| Generated | 40,274,118 | 99,701,308 |
| Distinct | 13,770,519 | 14,568,303 |
| Queue | 4,996,031 | 5,094,760 |

The first observed depth-22 sample appeared about three minutes earlier for Reduced, with 59.6% fewer generated states, 5.5% fewer distinct states, and 1.9% fewer queued states. TLC reports progress at one-minute intervals, so these are sample times, not exact depth-arrival times. Both cases timed out at 10 minutes.

### Two repeated pairs with balanced order

[Balanced-order run 50635927294](https://github.com/tecpey/lottorito-platform/actions/runs/50635927294) executed two 6-minute pairs on one runner:
- Pair A: Reduced then Canonical.
- Pair B: Canonical then Reduced.

The workflow used command-line seed labels 2 and 3 to identify the repetitions. Per the official TLC documentation, the -seed option controls simulation randomness; it is **not** treated as randomization of BFS model checking. These are repeated same-configuration pairs with balanced execution order, not independent random BFS samples.

| Pair / model | Depth | Generated | Distinct | Queue |
|---|---:|---:|---:|---:|
| A — Reduced | 22 | 38,425,837 | 13,210,721 | 4,900,105 |
| A — Canonical | 21 | 56,574,408 | 8,606,882 | 3,288,046 |
| B — Canonical | 21 | 57,366,692 | 8,700,684 | 3,303,663 |
| B — Reduced | 22 | 36,876,978 | 12,740,615 | 4,780,444 |

At the last recorded progress sample (about 5:03 after each case started; each case had a 6-minute timeout cap), Reduced had reached one additional depth level in both orderings. Pairwise, it had generated 32.1% and 35.7% fewer states (mean reduction 33.9%), while recording 53.5% and 46.4% more distinct states (mean increase 50.0%) and 49.0% and 44.7% more queued states (mean increase 46.9%). These are the last logged progress samples, not exact final counts at timeout.

Resource measurements do **not** show lower CPU or memory use:
- User CPU time was about 0.5% and 1.1% higher for Reduced (mean +0.8%).
- Maximum RSS was about 0.1% and 0.2% higher (mean +0.2%).
- Each case consumed approximately 6 minutes of wall time by design.

### Interpretation

Across the initial pair, reversed-order pair, and two order-balanced repetitions, the signal is consistent: Reduced produces fewer total states and reaches one additional BFS depth level under the same time budget. The same-depth reversed-order sample also shows substantially fewer generated states for Reduced.

This is evidence of improved search-progress efficiency / reduced enumeration, **not** evidence of lower elapsed time, CPU consumption, memory use, or a completed exhaustive check. The higher distinct-state and queue counts are material and must remain visible in the interpretation. Profiler cost is set-enumeration operations, not CPU-seconds or wall time; it cannot substitute for the resource measurements above.

The initial pair, reversed pair, and both repeated pairs all timed out. No TLC PASS is claimed. The next performance step, if needed, is a longer-cap, order-balanced comparison with completion as the primary outcome and CPU/RSS as secondary outcomes—not more seed variation or tuning the existing conditions.

**Methodological note:** the official [TLC current-tools documentation](https://github.com/tlaplus/tlaplus/blob/master/general/docs/current-tools.md) defines -seed for simulation. We therefore use order reversal and repeated pairs to control order effects; we do not claim that changing -seed randomizes BFS. The [TLC Coverage definition](https://www.docs.tlapl.us/using%3Acoverage) defines count as distinct states discovered after an action and cost as set-enumeration operations, not time.
## Acceptance criteria

This research may be accepted as a restricted optimization only when:
- TLAPS passes with pinned tools; **complete**.
- Mutation scope and negative-control results are documented; **documented; targeted worker_clock control remains INCONCLUSIVE**.
- Reduced TLC is checked with the same invariants; **benchmark cases all timed out and remain INCONCLUSIVE; clock-dependent controls are also inconclusive**.
- The initial pair, reversed-order pair, and two balanced-order repeated pairs are complete; all eight TLC cases timed out. Search-progress evidence is consistent, but elapsed-time/throughput superiority and exhaustive completion are **not proved**.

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
