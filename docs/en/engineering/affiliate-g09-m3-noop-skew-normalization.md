# G09 M3 — No-op Clock-Skew Transition Normalization

**Status:** Isolated performance experiment; not merged into PR #94.  
**Scope:** A0→A2 finite TLC check under the existing constants and `Mutation = "none"`.  
**Model files:** `formal/G09M3WorkerLeaseGeneration.tla`, `formal/A2WorkerLeaseGeneration.tla`.

## 1. Evidence motivating the experiment

TLX v0.2.1 run [48778470478](https://github.com/tecpey/lottorito-platform/actions/runs/48778470478) completed as `TIME_BUDGET_EXHAUSTED_INCOMPLETE_NOT_A_PASS` after the 1,800-second budget. It used TLX `-tlc`, four checker workers, seed 1, and the same bounded model/configuration; it is an independent diagnostic, not a parity result against TLC 2.19 or the exact TLX oracle.

Its preserved artifact is [16521438463](https://github.com/tecpey/lottorito-platform/actions/runs/48778470478/artifacts/16521438463), ZIP SHA-256 `03824a1e321a00e2610d5ac2b07779c161cb7b0658b5723c08d21da3669d3c34`. The final progress line reports:
- 2,240,953,204 generated states;
- 294,851,190 distinct states;
- 10,804,645 states queued at depth 26.

The structured `tlx-stats.json` reports six lowered `SetWorkerClockSkew` action regions (two modeled Workers × three skew values), each evaluated 215,651,185 times. At every state, one of the three values for each worker equals its current clock, so two of the six parameterized action evaluations are guaranteed to produce no state change. This is approximately one third of this action family's evaluated successors; it is not one third of the entire model's runtime.

The same run's negative control was **EXPECTED_MAPPING_VIOLATION** (TLX exit 12), with `A0ToA2MappingWellDefined` violated through `ApplyProtectedTransition`; log SHA-256 `cd407936a830143ab3e41bf4cb06dac59467ee97c653beccd1c0539e4625ab51`.

## 2. Exact semantic argument

The original action is:

```tla
SetWorkerClockSkew(w, skew) ==
    /\ w \in Workers
    /\ skew \in (-1)..1
    /\ workerClock' = [workerClock EXCEPT ![w] = skew]
    /\ UNCHANGED otherVariables
```

If `skew = workerClock[w]`, then every variable is unchanged. The old action's same-value case is therefore exactly a stuttering step.

The experiment adds:

```tla
/\ skew # workerClock[w]
```

to both A0 and A2. Thus:

```tla
SetWorkerClockSkew_old
  = SetWorkerClockSkew_new \/ UNCHANGED vars
```

Consequently:

```tla
[Next_old]_vars = [Next_new]_vars
```

because the TLA+ bracket action already includes `UNCHANGED vars`. Therefore the behavior specification `Init /\ [][Next]_vars` is unchanged by this normalization. This argument is exact for the current model; it does not rely on a bounded state sample. The model has no `WF` or `SF` fairness clauses that would make the removal of an action-labelled stuttering transition observable.

Both A0 and A2 receive the same guard. The abstraction mapping and all other transition branches remain unchanged. The heartbeat-generation negative control must continue to fail through `ApplyProtectedTransition`.

## 3. Measurement protocol

The dedicated workflow uses the same checker/toolchain and performance controls as Run 22:
- TLC 2.19, revision `5a47802`, JAR SHA-256 `936a262061c914694dfd669a543be24573c45d5aa0ff20a8b96b23d01e050e88`;
- Java 17.0.21.1, four checker workers, 1 GiB heap, seed 1, fingerprint seed 0;
- 1,800-second baseline budget, five-minute coverage interval, and `-XX:+UseParallelGC`;
- same A0/A2 refinement wrapper and baseline/negative configurations.

The unmodified comparison point is Run 22 [48775287436](https://github.com/tecpey/lottorito-platform/actions/runs/48775287436): 77,672,403 generated / 12,163,032 distinct / 4,929,852 queued at depth 19 after 1,800 seconds. Its negative control passed. The two runs are performance samples, not proof; multi-worker early-stop counts can vary with scheduling.

Acceptance for this experiment:
1. Both A0 and A2 source blob hashes match the manifest's exact expected values.
2. The negative control still reports the expected mapping violation and its actual trace contains `ApplyProtectedTransition`.
3. The normalized baseline is classified from the explicit TLC completion marker or as timeout/counterexample/invalid; no timeout is reported as PASS.
4. Compare generated/distinct counts, queue, depth, and action coverage against Run 22. Confirm that no new state or invariant violation appears.
5. Keep this change experimental until independent review confirms the semantic argument and the measured result.

## 4. Limits and non-claims

This optimization removes only same-value clock assignments already represented by stuttering in `Spec`. It does not reduce the set of reachable states and does not establish A0→A2 refinement, an unbounded theorem, M3 closure, A3 authorization, merge, or deployment. No state-space constraint, action deletion beyond redundant self-loops, or symmetry assumption is introduced.
