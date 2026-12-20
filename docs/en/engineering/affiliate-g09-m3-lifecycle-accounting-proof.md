# G09 M3 Lifecycle Accounting Proof — Candidate

**Document ID:** LOT-ENG-G09-M3-LIFECYCLE-ACCOUNTING  
**Version:** 0.3.0  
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

The stacked base branch contains source-pinned factorizations for all 14 Next action families. Exact-head workflow run **50440234704**, commit 7e4a3f2b4263a350bcb26605b173eebe2cc026ff, completed successfully with **52/52** projection-assembly obligations proved (19 SMT, 33 trivial). Its artifact is g09-m3-hidden-state-action-proofs-50440234704-1 (artifact ID 17289887192). A Git comparison from that proof commit to base head ce11b12aaf40b7710d7638530474ac84c0f304b1 shows only documentation commits; the factorization source remained unchanged.

The assembly proves the full Next relation factors into each action's visible projection and its hidden-state extension, and proves the projected-step characterization under Mutation = "none". Hidden extensions are explicit and total for the StartRequest, stutter, and worker-clock-skew families. This is not generalized to negative Mutation modes.

A source audit confirms that the full state tuple has 31 variables: 29 in VisibleVars, with exactly two hidden variables, workerClock and requestPreLockValid. The 16 non-TypeOK invariants in the canonical config reference only visible state. TypeOK itself also covers the two hidden variables, so a VIEW-based TLC candidate must check VisibleTypeOK (not silently treat full TypeOK as view-invariant); hidden TypeOK is covered by the formal proof.

**VIEW is eligible only for a separately identified candidate TLC configuration with the exact baseline constants and visible-only properties.** The canonical TLC configuration remains unchanged. The candidate VIEW config and its TLC run have not yet been created or validated.

## Remaining gates

1. Create a separate candidate TLC module/configuration using VisibleVars and visible-only invariants; preserve the canonical config unchanged.
2. Run TLC with the pinned TLA+ Tools artifact and retain full state counts, fingerprints, and logs. A timeout or incomplete run is not a pass.
3. Obtain independent review of the full factorization, lifecycle proof, assumptions, and artifacts.
4. Only then assess whether the evidence is sufficient for the next M3 acceptance gate.

## Explicit non-claims

This candidate does not establish production/runtime correctness, A0-to-A2 refinement, real financial settlement correctness, or M3 acceptance. It does not authorize merge, deployment, canonical-model changes, or VIEW activation in the canonical TLC configuration. PR #107 remains Draft/Open.

## Method references

- [TLAPS hierarchical proofs tutorial](https://proofs.tlapl.us/doc/web/content/Documentation/Tutorial/Hierarchical_proofs.html)
- [Lamport — Proving Safety Properties](https://lamport.azurewebsites.net/tla/proving-safety.pdf)
- [TLAPS advanced options and strict exit codes](https://proofs.tlapl.us/doc/web/content/Documentation/Tutorial/Advanced_options.html)
