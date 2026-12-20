# G09 M3 Apalache Bounded Cross-Check

**Document ID:** LOT-G09-M3-APALACHE-CROSSCHECK
**Version:** 0.2.6
**Status:** Bounded cross-check completed; limited evidence only

## Purpose

Run an independent symbolic bounded-safety check against the same G09 M3 Canonical and Reduced transition systems used in the TLC investigation. This is a diagnostic cross-check, not a replacement for TLC, TLAPS, or the projection-congruence proof.

## Toolchain identity

- Apalache release: v0.63.0
- Release asset: apalache-0.63.0.tgz
- SHA-256: a756e96af249bf33cd7629667a49472cb26ac8227c48583da139b414834d59df
- Runtime: Ubuntu 24.04 runner; Eclipse Temurin Java 21.0.13.1 (exact version recorded).
- Runtime installer: actions/setup-java v5.0.0 pinned to commit dded0888837ed1f317902acf8a20df0ad188d165.
- SMT backend: Apalache default Z3 backend; no experimental encoding override.
- Source of release identity: official Apalache GitHub release metadata.

## Why a separate preflight wrapper is required

The source model contains:

~~~tla
ASSUME
    /\ Cardinality(Workers) = 2
    /\ LeaseDuration = 2
    /\ Mutation \in Mutations
~~~

Apalache's supported-features documentation states that ASSUME is parsed but its constraints are not propagated to the SMT solver. Therefore, merely parsing the canonical module is insufficient to establish the intended parameter instance.

The two isolated wrapper modules define ApalacheConstInit explicitly:

- Workers = {"W0", "W1"}
- LeaseDuration = 2
- Mutation = "none"
- the original finite-domain assumptions are restated as constraints.

The source model and its ASSUME clause remain unchanged. The explicit constant initializer is used only by Apalache.

Apalache requires explicit type annotations for state variables. To preserve the canonical model byte-for-byte, the workflow uses an isolated mirror under formal/apalache. The worker model mirror adds only Apalache @type comments; CI removes those annotation lines and byte-compares the result with the canonical source. The other three imported modules are byte-for-byte copies, checked by CI. The canonical source Git blob remains 6aef3090e7a428c4e3bffa82a8ce9ebea1639a3a.

## What is checked

Both wrappers use the same combined invariant predicate, ApalacheInvariant, containing:

- TypeOK and VisibleLifecycleInvariant
- request/lock coherence and single-claim ownership
- accepted-mutation authorization and guard-failure accounting
- lease, generation, claim-token, claim-event and lifecycle-sequence invariants.

The Canonical wrapper checks Next; the Reduced wrapper checks ReducedNext. Both use the same constants, invariant conjunction, bounded length (6), Apalache version, and SMT backend.

The source invariant LifecycleEventSequenceComplete uses a dynamic integer range 1..N, which Apalache v0.63.0 currently rejects. The Apalache-only wrapper uses an equivalent characterization: for N equal to the sum of the two event-set cardinalities, the set of sequence IDs has cardinality N and every ID satisfies 1 <= id <= N. A set of N integers contained in {1,...,N} must equal that full range. The original canonical predicate is retained unchanged; the rewrite exists only in the Apalache wrappers.

Length 6 is selected because a shortest representative path can perform a claim, start a protected request, acquire serialization, and record an accepted protected mutation. It is still a finite bound: absence of a counterexample up to six transitions does not prove unbounded safety or equivalence.

## Verified run and negative controls

[Final workflow run 50639629007](https://github.com/tecpey/lottorito-platform/actions/runs/50639629007) used:
- Exact checkout: 5dc7763e3f671a5f07d499d0184b7c0b1be72f2b
- Canonical A0 source blob: 6aef3090e7a428c4e3bffa82a8ce9ebea1639a3a
- Artifact ID: 17371162633
- Artifact SHA-256: 64122c551e47c292fb3579fba17c7e0ee763b7d2a04a38ee92794422f9d82cba
- Apalache v0.63.0, archive SHA-256 a756e96af249bf33cd7629667a49472cb26ac8227c48583da139b414834d59df
- Eclipse Temurin Java 21.0.13.1; setup-java v5.0.0 pinned by commit.

### Baseline: Mutation = none, length 6

| Case | Outcome | Elapsed | Peak RSS |
|---|---|---:|---:|
| Canonical Next | NoError through length 6 | 11.45s | 545,132 KiB |
| ReducedNext | NoError through length 6 | 11.10s | 557,276 KiB |

Both passed parsing and type checking; each generated 105 verification conditions. These are bounded results only, not an unbounded proof or a performance comparison.

### Negative control: Mutation = worker_clock, length 10

| Case | Outcome | Elapsed | Peak RSS |
|---|---|---:|---:|
| Canonical Next | Counterexample found (exit 12) | 31.75s | 505,136 KiB |
| ReducedNext | NoError through length 10 | 59.70s | 588,692 KiB |

The Canonical counterexample changes worker W1's clock from 0 to -1, advances persistence time to 2 while the lease expires at 2, then accepts a heartbeat. The accepted-history record has acceptance time 2 and recorded lease expiry 2, so the strict condition acceptanceTime < leaseExpiry is false. This violates the lease-validity clauses in EveryAcceptedMutationWasAuthorized and LeaseNeverRenewedAfterExpiry.

The Reduced bounded run does not find this witness because ReducedNext omits SetWorkerClockSkew. Its NoError result is limited to length 10; it does not prove unbounded absence. The paired divergence is the expected negative-control result and independently supports keeping worker_clock outside the reduction scope.

## Interpretation rules


- Parse/type-check failure: toolchain or specification compatibility failure; classify the first failing pass.
- Counterexample: inspect the complete trace and compare the action sequence with TLC and TLAPS evidence. Do not automatically label a solver/tool error as a logical defect.
- Timeout/resource exhaustion: INCONCLUSIVE.
- Successful bounded run: report only **no counterexample found within length 6 for this fixed parameter instance**.
- Matching Canonical and Reduced bounded outcomes do not establish projection congruence, stuttering equivalence, or unbounded correctness. Those claims remain grounded in the separate TLAPS proof.

## Performance caution

The current model includes set cardinality and quantified predicates over history sets. Apalache documents that Cardinality(S) may generate O(n^2) SMT constraints for a set of size n. Consequently, this first run is a compatibility and bounded-safety diagnostic, not an Apalache-vs-TLC performance contest. Do not simplify or remove history invariants merely to obtain a green result.

## Reproducibility and artifacts

The workflow records:

- exact Git checkout and canonical source blob SHA
- Apalache archive SHA-256 and Java version
- wrapper and source file hashes
- exact command line, bounded length, and default SMT backend
- elapsed time, CPU/RSS metrics, logs, and intermediate Apalache output.

The workflow is isolated on branch research/g09-m3-apalache-crosscheck. It does not change PR #110, the Canonical model, production code, or deployment state.

Documentation Governance passed for synchronized version 0.2.2 in [push run 50640011191](https://github.com/tecpey/lottorito-platform/actions/runs/50640011191) and [PR run 50640013418](https://github.com/tecpey/lottorito-platform/actions/runs/50640013418).

Official references: [Apalache supported features](https://apalache-mc.org/docs/apalache/features.html), [type annotations HOWTO](https://apalache-mc.org/docs/HOWTOs/howto-write-type-annotations.html), and [Apalache bounded-checking overview](https://apalache-mc.org/docs/apalache/index.html).

## Controlled extension of baseline bound to length 10 — pending run

After Documentation Governance passed for PR #110 v0.8.2 and a review of the official Apalache documentation, the next experiment is defined on this isolated branch: rerun both Canonical and Reduced with `Mutation="none"` and the same wrappers, constants, invariant conjunction, tool version, and SMT backend, changing only `--length=6` to `--length=10`. The per-case timeout cap remains 10 minutes. The two `worker_clock` negative controls remain unchanged at length 10.

This only extends the bounded-checking horizon; length 10 is not an unbounded proof. A timeout is INCONCLUSIVE. Solver/tool errors must be classified separately from genuine counterexamples. No invariant is removed or weakened, and neither the canonical model nor the Reduced transition relation is changed. No new result will be recorded until the workflow and artifacts have been inspected.

## Current status

The first attempts exposed and corrected three compatibility issues: Java 21 was required by the Apalache binary; Apalache needed explicit type annotations; and the source's dynamic integer range required an equivalent Apalache-only wrapper formulation. The final run passed mirror parity, parsing, type checking, both baseline checks, and both negative controls. Under worker_clock, Canonical found the counterexample while Reduced did not find it through length 10; this supports the restricted reduction scope but is not an unbounded proof.


## Next step: inductiveness check for the complete invariant conjunction

After the length-10 BMC run, the next independent step checks inductiveness. For both Canonical and Reduced, the existing `ApalacheInvariant` operator (including TypeOK and every current invariant) is used as the candidate inductive invariant. No conjunct is removed or weakened.

Four independent obligations are run:

| Model | Obligation | Configuration |
|---|---|---|
| Canonical | IndInit | `Init => ApalacheInvariant`, length 0 |
| Canonical | IndNext | `ApalacheInvariant /\ Next => ApalacheInvariant'`, length 1 |
| Reduced | IndInit | `Init => ApalacheInvariant`, length 0 |
| Reduced | IndNext | `ApalacheInvariant /\ ReducedNext => ApalacheInvariant'`, length 1 |

All cases use `ApalacheConstInit` to fix Mutation=none, two Workers, and LeaseDuration=2. Apalache 0.63.0, Java 21.0.13, and Z3 are pinned. Each obligation has a 10-minute cap; logs, timing, intermediate artifacts, and source hashes are retained.

Interpretation:
- NoError on all four obligations: the complete `ApalacheInvariant` conjunction is inductive for both models under the fixed finite constants above.
- IndInit failure: the initial condition does not imply the candidate; identify the failing conjunct and trace.
- IndNext failure: the candidate is not closed over all states satisfying itself; classify the trace by failing conjunct and action family. This alone does not establish a safety violation from a reachable state.
- Timeout or solver/tool failure: INCONCLUSIVE or requires classification; neither PASS nor a counterexample until a genuine trace is validated.

This inductiveness check is independent of the length-10 BMC result. If the full conjunction is not inductive, no invariant is removed; first analyze the trace and failed conjunct, then propose only a justified, traceable strengthening.


## Length-10 BMC results and Inductiveness run classification

### Baseline BMC — Run 50642291671

- Exact commit: `9d3c76ab34c9c6f40f8c829a3303087939155b15`
- Canonical, `Mutation="none"`: `NoError` through length 10; 64.50 seconds elapsed; maximum RSS 592,708 KiB.
- Reduced, `Mutation="none"`: `NoError` through length 10; 59.49 seconds elapsed; maximum RSS 555,780 KiB.
- These are bounded-safety results through length 10 only; they are neither unbounded proofs nor proofs of equivalence between the two models.

### worker_clock negative control — same run

- Canonical with `Mutation="worker_clock"`: a genuine counterexample at State 9; the invariant forbidding heartbeat renewal after lease expiry is violated.
- In the trace, W0's clock changes to `-1`; a heartbeat is then accepted at `persistenceTime=2`, while the previous lease has already expired at `leaseExpiry=2`. The accepted record violates the strict condition `persistenceTime < leaseExpiry`.
- Reduced with the same Mutation and length 10: `NoError` through length 10. This only shows that the behavior was not found in the bounded Reduced model; absence of a bounded counterexample is not an unbounded safety proof.
- Conclusion: the negative control exhibits the expected divergence and reinforces that omission of `SetWorkerClockSkew` must remain restricted to `Mutation="none"`.

### Inductiveness diagnostic — Run 50642534611

- Exact commit: `ef9de19df97af597a5aa2504011e70fc79bcc59b`
- Canonical IndInit: `NoError`, approximately 5.38 seconds.
- Reduced IndInit: `NoError`, approximately 5.62 seconds.
- Both Canonical and Reduced IndNext stopped before SMT verification-condition solving, in `TransitionFinderPass`:
  `Assignment error: G09M3WorkerLeaseGeneration.tla:610:8-610:22: acceptedHistory' is used before it is assigned.`
- This is an Apalache assignment-extraction/modeling error; it is not a logical invariant counterexample, timeout, or Z3 failure. These two runs establish neither that the invariant conjunction is inductive nor that it is not.
- The artifact preserves logs, timing, and intermediate files. Both IndNext attempts stopped after approximately 4.6 seconds; the SMT solving stage was not reached.

### Next corrective action

Before changing any model, isolate assignment extraction by action family: run each action family independently with the same pinned toolchain and a neutral invariant, solely to identify which action or action composition causes the premature use of `acceptedHistory'`. Then investigate assignment ordering or annotations only in a diagnostic wrapper while preserving the transition relation's semantics. The original Canonical and Reduced models remain unchanged until semantic preservation is established.

No invariant is removed or weakened. Successful IndInit checks only discharge the initial-state obligation and do not replace IndNext.


## Action-family isolation for assignment extraction

To localize the IndNext assignment error, two independent diagnostic wrappers were added:

- `G09M3ApalacheCanonicalAssignmentIsolation.tla`
- `G09M3ApalacheReducedAssignmentIsolation.tla`

Workflow `.github/workflows/formal-g09-m3-apalache-assignment-isolation.yml` runs each action family independently with `Init`, the same fixed constants, `ApalacheNoInvariant == TRUE`, and length 1. The neutral invariant is intentional: this stage diagnoses only assignment extraction and symbolic-transition construction; it makes no Safety or Inductiveness claim.

Action families are tested separately for Canonical and Reduced; only Canonical includes `SetWorkerClockSkew`. The tool version and SHA remain pinned. Logs, timings, and intermediate artifacts are retained for every case. No result will be recorded until artifacts are inspected.

The goal is to find the smallest action family that reproduces the `acceptedHistory'` error. If every action passes TransitionFinder individually but the combined `Next` fails, the next hypothesis is an interaction/order issue in symbolic-transition construction; that remains a hypothesis until test output confirms it. No Canonical model, ReducedNext, or invariant was changed.


## Fixed-slot encoding investigation — diagnostic status

A separate prototype, `formal/apalache/G09M3HistorySlotsEncodingProbe.tla`, explores whether the two history sets can be represented as fixed-domain functions over slots 1..12, with explicit presence flags and structurally typed tuple payloads. This is an isolated encoding experiment; it does not replace or modify the canonical model, ReducedNext, or their invariants.

- First toolchain attempt, run [50644987468](https://github.com/tecpey/lottorito-platform/actions/runs/50644987468), failed in the shell checksum command because a literal escaped newline was passed as part of the archive path. The model was not parsed; this run says nothing about the encoding.
- Corrected harness run [50645100414](https://github.com/tecpey/lottorito-platform/actions/runs/50645100414), exact checkout `90d6b2a2f2e365eec9e7336b027f89bcc4763f02`: toolchain verification and TLA+ parse passed. The check then stopped in Apalache's type-input stage with `Expected a type annotation for VARIABLE claimRecord` (exit 255). It did not reach BoundedChecker or SMT solving. This is a prototype annotation defect, not a counterexample and not evidence against function encoding.
- The probe was then revised to use explicit structural tuple annotations for all four slot functions and to avoid constructing the enormous Cartesian-product record domains in TypeOK. The current diagnostic TypeOK constrains each function's domain to exactly SlotIndices; the tuple shapes are carried by Apalache annotations. Latest research commit: `8bbedbfb60db20e4e45b1828486c5026cbb42c90`.
- No exact-head CI result has yet been obtained for that corrected revision. Therefore symbolic feasibility remains unverified. No Bijection, invariant-preservation, action-family factorization, or refinement proof has been attempted or claimed.

The next gate is to run the corrected exact-head probe with the pinned Apalache 0.63.0 archive (SHA-256 `a756e96af249bf33cd7629667a49472cb26ac8227c48583da139b414834d59df`) and Java 21. A successful bounded probe would establish only that this small fixed-slot encoding is processable by the pinned toolchain; it would not prove semantic equivalence to the canonical histories. A failure must be classified from the exact phase and log, not treated as a model counterexample.

The invariant-derived cardinality limits (at most 2 claim events and at most 10 accepted-history events, with at most 12 combined sequence positions) are conditional on the existing lifecycle invariants. They must not be used as unconditional TypeOK assumptions. The final adapter must preserve the sequence-ID uniqueness and complete-prefix properties, and every action family must be checked for enabledness and projected-successor preservation.


### Repeated exact-source bounded cross-check — Run 50645100341

- Exact checkout: `90d6b2a2f2e365eec9e7336b027f89bcc4763f02`; Canonical A0 source blob and all checked mirrors passed the workflow's identity/parity gates.
- Pinned Apalache 0.63.0 archive SHA-256: `a756e96af249bf33cd7629667a49472cb26ac8227c48583da139b414834d59df`; Java 21.0.13.1; Z3.
- Canonical `Mutation="none"`: `NoError` through length 10 (about 37.5 s).
- Reduced `Mutation="none"`: `NoError` through length 10 (about 35.5 s).
- Canonical `worker_clock` negative control: expected counterexample found (exit 12). Reduced `worker_clock`: `NoError` through length 10. These are bounded checks only and do not establish unbounded safety or equivalence.
- Artifact ID 17373676966; digest `sha256:e3b023fbe43ccc6252ed00d05a3d21a6540c6f21fa1a55e9f542a1867727c055`.

This is a repeat bounded check of the unchanged Canonical/Reduced transition systems on a later research checkout. It does not resolve the IndNext assignment-extraction block or validate the fixed-slot prototype. The fixed-slot exact-head check remains pending on the corrected structural-annotation revision.
