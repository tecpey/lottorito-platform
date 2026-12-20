# G09 M3 Lifecycle Accounting Proof — Candidate

**Document ID:** LOT-ENG-G09-M3-LIFECYCLE-ACCOUNTING  
**Version:** 0.4.0  
**Status:** Exact-head TLAPS proof complete for the declared baseline scope. Candidate evidence only; not M3 acceptance.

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

A prior CI run, **50440234704** on commit `7e4a3f2b4263a350bcb26605b173eebe2cc026ff`, passed the projection assembly with **52/52 obligations** (19 SMT, 33 trivial); its artifact is `17289887192`. This is historical evidence for the earlier module layout.

This PR refactors shared `VisibleVars` and TypeOK definitions into `G09M3LifecycleModelPredicates.tla` and changes the factorization modules' EXTENDS chain. The current workflow does not yet execute the six projection proof modules on the current head; therefore the historical 52/52 result is not exact-head evidence for the current SHA. This corrective commit adds strict, per-module execution and artifact retention for all six modules in dependency order.

The proof structure covers all 14 action families: each action factors into a visible relation and a hidden-state extension; hidden extensions are explicit and total for StartRequest, stuttering, and worker-clock-skew families. `ProjectedStepCharacterization` assembles this relation under `Mutation = "none"`. The claim does not generalize to negative Mutation modes. Acceptance requires the new strict run on the exact head and inspection of its logs and artifact.

A source audit confirms that the full state tuple has 31 variables: 29 in VisibleVars, with exactly two hidden variables, workerClock and requestPreLockValid. The 16 non-TypeOK invariants in the canonical config reference only visible state. TypeOK itself also covers the two hidden variables, so a VIEW-based TLC candidate must check VisibleTypeOK (not silently treat full TypeOK as view-invariant); hidden TypeOK is covered by the formal proof.

**A separate candidate VIEW configuration has been created; however, its TLC run (workflow 50594522835 on the current SHA) ended by timeout, not PASS and not an invariant violation.** At the 25-minute cutoff TLC reported 257,794,214 generated states, 35,844,780 distinct states, and 11,420,447 states left on the queue. Artifact 17354610089 preserves the log. These are intermediate counts at timeout, not an estimate of the complete state space.

The canonical TLC configuration remains unchanged. VIEW can only be evaluated for the isolated candidate after exact-head projection-congruence proofs are confirmed. The current run is not VIEW acceptance evidence because the projection proof modules were not executed on that same head.

## Remaining gates

1. Run all six factorization/projection modules in strict mode on the exact head; record per-module obligation counts and preserve logs and manifest. A failed proof or missing artifact blocks progression.
2. Run candidate TLC with the pinned TLA+ Tools artifact and retain state counts, fingerprints, elapsed time, and full logs. A timeout or incomplete run is not a pass.
3. Run a corresponding Full-State baseline with the same source, constants, tool version, JVM, worker count, and time budget. Do not report a state-space reduction or speedup percentage before this comparison.
4. Obtain independent review of factorization, lifecycle proof, assumptions, documentation, and artifacts.
5. Only then assess whether the evidence is sufficient for the next M3 acceptance gate.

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

