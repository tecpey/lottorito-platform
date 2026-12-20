# G09 M3 Lifecycle Accounting Proof — Candidate

**Document ID:** LOT-ENG-G09-M3-LIFECYCLE-ACCOUNTING  
**Version:** 0.6.0  
**Status:** TLAPS lifecycle accounting and projection-congruence proofs passed on exact head `32061d6cbb4f3188e9baca29a43d060cd5a69c81`; the candidate VIEW TLC run timed out at 25 minutes (TIMEOUT / INCONCLUSIVE). A same-SHA paired VIEW versus Full-State benchmark is the next research gate. Candidate research evidence only; not M3 acceptance.

## Scope and source boundary

PR [#107](https://github.com/tecpey/lottorito-platform/pull/107) is Draft and stacked on PR #106 (research/g09-m3-heartbeat-guard-proof). The proof is pinned to canonical formal/G09M3WorkerLeaseGeneration.tla, Git blob 6aef3090e7a428c4e3bffa82a8ce9ebea1639a3a.

All lifecycle and projection claims in this candidate are scoped to Mutation = "none" and LeaseDuration = 2. Negative mutation modes remain separate controls. No canonical model, canonical TLC configuration, refinement mapping, or canonical VIEW setting has been changed.

## Candidate invariant

The lifecycle invariant is assembled from TypeOK, LifecycleAccounting, LifecycleEventSequenceBound, LifecycleEventSequenceTyped, and LifecycleEventSetsFinite.

~~~tla
LifecycleAccounting ==
  mutationCount =
    Cardinality(acceptedHistory) + Cardinality(claimEvents)

LifecycleEventSequenceBound ==
  /\ \A e \in claimEvents : e[15] <= mutationCount
  /\ \A e \in acceptedHistory : e[20] <= mutationCount
~~~

The sequence fields are 15 for claim-event records and 20 for protected-mutation records. Freshness follows from NextEventSequence = mutationCount + 1, derived from the accounting relation. The four event-producing actions are InitialClaim, Reclaim, CompetingReclaim, and ApplyProtectedTransition; the other ten Next action families preserve the lifecycle sets and counter under the baseline mutation mode.

## Exact-head TLAPS evidence

Exact-head workflow run **50592807249**, commit 42de0053d221a8eb1a1ef6d13d0190f595fd61e0, completed successfully. Preserved artifact: g09-m3-lifecycle-accounting-50592807249-1 (artifact ID 17352701772).

| Proof unit | Result |
|---|---:|
| Generic sequence freshness | 1/1 |
| Fresh-singleton cardinality and empty-set facts | 4/4 |
| Lifecycle initialization and record freshness | 30/30 |
| Standalone arithmetic lemmas | 3/3 |
| Lifecycle action induction | 463/463 |
| Visible TypeOK and record well-typedness | 578/578 |
| Inductive and temporal invariant assembly | 163/163 |

The action induction comprises 158 SMT-proved and 305 trivial obligations. TypeOK comprises 179 SMT-proved and 399 trivial obligations. The invariant assembly comprises 44 SMT-proved and 119 trivial obligations; its temporal closure obligation was proved by LS4/PTL. The exact checkout SHA and canonical A0 source blob were verified.

The strict negative control is expected to fail: its single obligation fails, the process exits with code 10, and the false-result marker is present. The positive proof commands exit successfully. An earlier run with all generated obligations proved but one missing SUFFICES justification correctly returned TLAPS exit code 11 (incomplete proof). The missing justification was added, and the exact-head run above completed with all 163 obligations proved and no incomplete-proof report.

## Projection-congruence evidence and VIEW boundary

Workflow run **50598464363** on exact head `336ac156628ea338c46d0f7d86fd053bbd69fa36` executed all six factorization/projection modules in strict mode and proved **74/74 obligations**. The manifest records `PROJECTION_CONGRUENCE_ALL_MODULES=PASS`. These 74 obligations are part of **1,322/1,322 proved obligations** across the TLAPS run. This is a count of discharged proof obligations, not a runtime-correctness guarantee or a completed model-checking result.

The source audit on that head confirms a 31-variable full state tuple: 29 variables in `VisibleVars` and exactly two hidden variables, `workerClock` and `requestPreLockValid`. Under `Mutation = "none"`, Heartbeat Guard specialization reduces the visible guard to `LeaseGuard(persistenceTime)`; this result does not generalize to negative Mutation modes. Full `TypeOK` also covers the two hidden variables, so the VIEW configuration must check `VisibleTypeOK`, while hidden-state typing is supported by the formal proof.

**Candidate VIEW TLC result, run 50598464363:** the exact-head run exited with code **124** at the 25-minute cutoff. Its last counters were **292,564,884 generated states, 40,829,871 distinct states, and 13,160,362 queued states**. The log reported no invariant counterexample, but the exploration did not complete. The official status is **TIMEOUT / INCONCLUSIVE**—neither PASS nor a model-correctness failure. Artifact **17356235365** preserves the log; digest: `sha256:3d13428288415db8e452e95e6ef6ee87b8fa1854ec89e9b5fdb6b59a4d13b25b`.

After that run, the explicit theorem `VisibleNextExistentialProjection` was added to equate the existential elimination of `workerClock'` and `requestPreLockValid'` from `Next` directly with `ProjectedNext`. It was committed as **a9262edc10ef362b32110c74083fdf1f9b32bd31**. At the time of this document update, no exact-head TLAPS evidence for this new theorem is available; it remains unproved/pending for acceptance purposes.

No corresponding Full-State baseline has yet been run and preserved with the same tool version, constants, JVM, worker count, and time budget. Therefore no state-space-reduction percentage or speedup claim is justified. The canonical TLC configuration and canonical VIEW setting remain unchanged.

## Remaining gates

1. Complete strict TLAPS validation of `VisibleNextExistentialProjection` on the exact current head and retain its log/manifest.
2. Independently audit that `ProjectedNext` has no dependency on hidden current-state variables and that every action family has a total, well-typed hidden extension.
3. Run a corresponding Full-State baseline with the same source, constants, tool version, JVM, worker count, and time budget; compare generated/distinct/queued states, elapsed time, memory, and fingerprints.
4. Investigate visible-state cardinality and model-checking bottlenecks separately. The current timeout shows that removing two hidden variables alone was not enough to complete TLC within 25 minutes.
5. Obtain independent review of the complete proof, documentation, and artifacts before deciding the next M3 gate.

## Explicit non-claims

This candidate does not establish production/runtime correctness, A0-to-A2 refinement, real financial settlement correctness, or M3 acceptance. It does not authorize merge, deployment, canonical-model changes, or VIEW activation in the canonical TLC configuration. PR #107 remains Draft/Open.

## Method references

- [TLAPS hierarchical proofs tutorial](https://proofs.tlapl.us/doc/web/content/Documentation/Tutorial/Hierarchical_proofs.html)
- [Lamport — Proving Safety Properties](https://lamport.azurewebsites.net/tla/proving-safety.pdf)
- [TLAPS advanced options and strict exit codes](https://proofs.tlapl.us/doc/web/content/Documentation/Tutorial/Advanced_options.html)


## Latest exact-head evidence — 20 December 2026

- Pre-correction evidence head: `dab9f6f84abd6287f887d16fc39811e345b90877`; exact checkout and canonical A0 Git blob were verified.
- Workflow **50594522835**: the lifecycle proof job passed; artifact **17353545588** contains the manifest and logs. Invariant assembly: **169/169** (47 SMT, 122 trivial); action induction: **463/463**; TypeOK: **578/578**.
- The candidate TLC job exited with code **124** at the 25-minute limit. This is a timeout, not PASS and not a counterexample.
- The workflow correction is now committed to the PR branch: all six factorization/projection modules run in strict mode in dependency order, with per-module logs and a manifest retained in the artifact. This gate can only be reported after the new run on the corrected head completes.

## Latest exact-run result — Run #152, 20 December 2026

- Workflow: [Run #152](https://github.com/tecpey/lottorito-platform/actions/runs/50621676878), on exact head `32061d6cbb4f3188e9baca29a43d060cd5a69c81`.
- TLAPS lifecycle and projection proof jobs completed successfully. The manifest records all six modules passing and the assembly module at 74/74 obligations. This is proof evidence only, not TLC completion.
- The candidate VIEW TLC run exited with code **124** at the configured 25-minute timeout. The final progress line reported **399,185,009 generated states**, **53,614,336 distinct states**, and **15,445,742 states remaining in the queue** at depth 25. No counterexample or invariant violation was reported.
- Official classification: **TIMEOUT / INCONCLUSIVE**. It is neither a TLC PASS nor evidence of a logical counterexample.
- TLC artifact **17365277310**, `g09-m3-lifecycle-view-tlc-50621676878-1.zip`, SHA-256 `ef6705fdb53b430e2be5a0701f84e6f3c2d699217e21e3ba081d2ab36cb3f0f3`. The artifact checkout identity matches the exact head and canonical A0 Git blob.
- The next gate is a controlled paired benchmark: run VIEW and Full-State with identical constants, invariants, TLA+ Tools/JVM settings, workers, and timeout on the same exact commit. The Full-State configuration must differ only by omission of `VIEW VisibleVars`; do not import the canonical config's `SYMMETRY WorkerPermutations`, because that would confound the comparison.
- No state-space reduction percentage or speedup is claimed until both runs complete or produce comparable censored measurements. The 25-minute cutoff is a resource limit, not a semantic bound.
