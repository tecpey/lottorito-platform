# G09 M3 Verification and Performance Research Strategy

**Document ID:** LOT-AFFILIATE-G09-M3-VERIFICATION-STRATEGY-001  
**Version:** 0.1.3  
**Status:** Proposed research strategy; not an acceptance decision

## 1. Decision

Keep canonical A0/A2 and all negative controls unchanged. Separate three evidence planes: (1) semantic correctness and safety invariants, (2) A0-to-A2 refinement correctness, and (3) performance diagnosis. A successful CI workflow is not a completed proof; classify from TLC output and preserved artifacts.

## 2. Verified evidence

**PR #94:** exact inspected head `d1a772eb605b42e0b2d663cc8707b0359873c008`; Run `49480981105` exhausted 1,800 seconds with `TIME_BUDGET_EXHAUSTED_INCOMPLETE_NOT_A_PASS`. It is neither PASS nor a counterexample. Its negative control detected the expected `A0ToA2MappingWellDefined` violation through `ApplyProtectedTransition`; this demonstrates sensitivity, not baseline correctness.

**PR #96:** Run `50048205361`, artifact `17114773473`, checkout `43922d76b13997b24532b1be86a75ac60738e34d`, TLC 2.19 / TLA+ Tools v1.7.4, pinned JAR SHA-256 `936a262061c914694dfd669a543be24573c45d5aa0ff20a8b96b23d01e050e88`, four workers, 1 GiB heap, seed 1, fingerprint seed 0, 480 seconds per case. All three cases timed out:

| Case | Generated | Distinct | Queue | Depth |
|---|---:|---:|---:|---:|
| A0 invariants | 91,318,757 | 14,164,883 | 5,640,820 | 19 |
| A2 mapped invariants | 87,842,690 | 13,654,621 | 5,464,878 | 19 |
| Refinement only | 36,514,577 | 5,706,288 | 2,300,595 | 18 |

These are last-progress snapshots, not completed state totals. Coverage was enabled every two minutes. TLC documents profiling overhead and defines enumeration cost as an abstract operation count, not sampled CPU time. The cases also have different workloads: 17 A0 invariants, 10 A2 invariants, and the temporal `Refinement` property. There is no no-property control. The lower refinement-only progress is a signal for further measurement, not a standalone cost attribution or benchmark result. The manifest also omitted exact Java/runtime and host resource metadata.

**PR #97:** Draft head `09059ee6cef582509b2bdb727c20d3dbcf1844fc` (branch `research/g09-m3-clock-skew-ablation`). Two immutable screening attempts are classified: Run `50224299893` / artifact `17195540345` failed before ablated exploration on malformed temporal syntax; Run `50236349433` / artifact `17199244569` failed before ablated exploration because TLC rejected the general action-containing temporal property. All six canonical cases across the two runs timed out at 180 seconds. Neither run provides a paired comparison, counterexample, speedup or proof. The latest corrected run `50345646268` is in progress, alongside unchanged M3 baseline/negative-controls Run `50345646285`, cost-diagnostics Run `50345646198`, and repeated benchmark Run `50345646225`. The ablation wrapper remains a strict behavior restriction, not observational equivalence.

## 3. Source-level finding

In A0 and A2, `Init` sets `workerClock` to zero; `SetWorkerClockSkew` is in `Next` regardless of Mutation; `StartRequest` computes `requestPreLockValid` from `persistenceTime + workerClock[w] < leaseExpiry`. `HeartbeatGuard` reads `requestPreLockValid` only in `prelock_time` mode and `workerClock` only in `worker_clock` mode. With `Mutation=none`, the guard uses `LeaseGuard(persistenceTime)`. Thus both variables can create internal state variation without determining the operational guard outcome in this one configuration. This is a source-level observation, not a proof of behavioral equivalence. Keep both variables active in their respective negative-control modes.

## 4. Recommended semantic spike: projection, not deletion

Do not encode hiding with temporal existential quantification (`\EE`) in a TLC-checked property. Lamport's *Specifying Systems*, Chapter 14, explicitly states that TLC cannot check temporal existential quantification directly; the standard TLC route is to use a refinement mapping and check the mapped specification. Do not edit canonical `Next`, force hidden variables into constants, or call a TLC `VIEW` equivalent to temporal hiding.

A separate, narrowly scoped experiment may use TLC `VIEW` as a quotient for **state-invariant safety checks only**. A `VIEW` merges states with equal view, so it is sound for a chosen invariant set only after proving projection congruence: for any reachable states with the same visible projection, each action has matching enabledness and produces the same set of successor projections. The initial proof obligation is per action, not merely a comparison of state counts. Start with no symmetry and no temporal `PROPERTY` in the quotient model. Keep `TypeOK` in a separate full-state run because it constrains both hidden variables; exclude only invariants that actually mention hidden variables from the projected run. The A0-to-A2 mapping currently maps `workerClock` and `requestPreLockValid` by identity, so the full-state `Refinement` check must remain unprojected.

Source audit identifies only three relevant action families: `StartRequest` reads `workerClock` but writes its derived `requestPreLockValid` value only into hidden state; `SetWorkerClockSkew` changes only `workerClock`; `HeartbeatGuard` reads either hidden value only in `prelock_time` or `worker_clock` mutation modes. Under `Mutation=none`, its guard reduces to the normal persistence-time lease check. The other actions do not read either hidden value. This is a promising congruence argument, but it must be made explicit in a 14-action transition matrix and checked against exact source blob SHAs. Keep the projection disabled in both negative-control mutation modes.

### 4.1. Source-pinned 14-action projection matrix

| Canonical action | Hidden-variable interaction under `Mutation=none` | Required projected-step argument |
|---|---|---|
| `StartRequest` | Reads `workerClock` only to compute hidden `requestPreLockValid'`; visible request updates and enabledness do not depend on that value. | Same visible guard and visible successor; hidden write is abstracted. |
| `AcquireSerializationPoint` | No hidden-variable read or write. | Same visible transition. |
| `ReleaseSerializationPoint` | No hidden-variable read or write. | Same visible transition. |
| `InitialClaim` | No hidden-variable read or write. | Same visible transition. |
| `Reclaim` | No hidden-variable read or write. | Same visible transition. |
| `RejectClaim` | No hidden-variable read or write. | Same visible transition. |
| `CompetingReclaim` | No hidden-variable read or write. | Same visible transition. |
| `ApplyProtectedTransition` | Reaches `HeartbeatGuard`; with `Mutation=none`, the hidden-value branches are inactive. | Same visible guard and successor. |
| `RejectProtectedTransition` | Reaches `HeartbeatGuard`; with `Mutation=none`, the hidden-value branches are inactive. | Same visible guard and successor. |
| `AcquireSerializationBlocker` | No hidden-variable read or write. | Same visible transition. |
| `ReleaseSerializationBlocker` | No hidden-variable read or write. | Same visible transition. |
| `AdvancePersistenceTime` | No hidden-variable read or write. | Same visible transition. |
| `SetWorkerClockSkew` | Changes only hidden `workerClock`. | Stuttering step in the visible projection. |
| `AdvanceLifecycleVersion` | No hidden-variable read or write. | Same visible transition. |

Check this matrix against the exact A0/A2 Git blob SHAs before using it as a proof artifact. For every row, prove both enabledness preservation and equality of successor projections; “the visible invariant passed under VIEW” is not a substitute for this congruence obligation. The matrix is scoped to `Mutation=none` only.

Use TLC for finite counterexample search and state-invariant checking; use TLAPS for the non-temporal inductive and step-simulation obligations it supports; keep full-state temporal refinement separate. Do not claim that a VIEW benchmark alone proves semantic equivalence.

## 5. Benchmark protocol

- Run profiler/coverage separately to find hotspots. Do not use profiled elapsed time as benchmark time.
- Timing runs must disable coverage; record monotonic wall time, process CPU time, peak RSS, and actual resource limits.
- Use identical source, constants, symmetry, TLC/Java versions, workers, heap and timeout. Include a no-invariant/property baseline, A0 invariants, A2 invariants, optional combined invariants, refinement-only, and projected refinement only after semantic review. Each config needs its own hash.
- The first one-pair run is screening only. For a benchmark-of-record, discard a warm-up, obtain at least five completed paired samples per comparison on the same runner class, balance/randomize order, and report every sample, median, IQR and paired ratios. Keep timeouts separate; never include them in completion-time medians. Do not claim significance from a small sample without appropriate analysis.
- Manifest: repository/PR/event/run/attempt; PR head/base and checkout SHAs; blob SHA and SHA-256 for A0/A2/wrappers/configs/runner/workflow; TLC JAR hash/version; Java vendor/version/JVM args; runner image/OS/kernel/CPU/cgroup quotas/memory limits; model constants, Mutation, symmetry, seed, fingerprint, workers, heap, timeout, profiler mode; wall/CPU time, peak RSS, exit/classification, final progress and raw-log SHA-256.
- Compare completion times only for completed runs. For timeouts compare progress at the same elapsed budget and label it incomplete. Do not tune worker count or heap until actual quotas are known. Tool upgrades require a separate integrity/compatibility experiment.

SPEC's published run rules use repeated executions and medians (or the slower of two runs) and require performance-relevant conditions to be reported. Adopt the reproducibility principle; do not claim SPEC compliance.

## 6. A0-to-A2 proof obligations

Keep contract/transition matrix, canonical modules, TLC exploration, negative controls, inductive safety lemmas, refinement mapping, exact-head CI evidence, and later runtime/history proof separate. Prove independently: generation is natural; coverage is initialized and preserved by all 14 actions; injectivity; event-set finiteness; cardinality equality only after coverage/injectivity/finiteness; existence and uniqueness of the `CHOOSE` witness; explicit generation-zero sentinel. Coverage alone does not imply injectivity. The mutant that increments generation without appending a claim event must remain a counterexample.

Use hierarchical TLAPS proofs with small local contexts for safety. Current TLAPS is suitable for non-trivial safety proofs but does not provide general temporal reasoning. Apalache may be evaluated for supported bounded/invariant obligations; it is experimental and must not replace pinned evidence or be called an unbounded proof unless an inductiveness check succeeds.


### Symmetry and CHOOSE soundness

The configs use `WorkerPermutations`, but TLC does not prove that a declared symmetry set is valid. The refinement wrapper also defines `A2LastClaimEvent` with `CHOOSE` over `claimEvents`. TLC documentation warns that `CHOOSE` can turn a symmetric expression into a non-symmetric one. Before relying on symmetry in the refinement proof, establish that the latest-generation witness is unique in every reachable state covered by the model and that every checked property/mapping is invariant under worker permutation. Until this obligation is discharged, run a small no-symmetry control and do not treat symmetry-reduced refinement as the sole evidence.

## 7. Gates and current decision

| Gate | Required evidence |
|---|---|
| G0 | exact hashes, config validation, toolchain integrity |
| G1 | canonical baseline and all expected negative controls |
| G2 | mutual observable simulation / stuttering refinement under `Mutation=none` |
| G3 | repeated paired uninstrumented benchmark and complete manifest |
| G4 | mapping, witness, inductive obligations and exact-head evidence |
| G5 | separate implementation/history proof; never inferred from TLA+ alone |

PR #94/#96/#97 remain Draft. Do not merge/deploy as M3 acceptance, change canonical A0/A2, or weaken negative controls. PR #96's three timeouts remain incomplete. Review PR #97 and M3 artifacts before deciding. Next priority: the small temporal-hiding/projection spike and corrected uninstrumented benchmark—not another speculative canonical optimization.

## 8. References

- TLC profiling and overhead: https://tla.msr-inria.inria.fr/tlatoolbox/ci/doc/model/profiling.html
- TLC options: https://tla.msr-inria.inria.fr/tlatoolbox/doc/model/tlc-options-page.html
- TLC symmetry and `CHOOSE`: https://tla.msr-inria.inria.fr/tlatoolbox/doc/model/model-values.html
- TLAPS scope and hierarchical proofs: https://proofs.tlapl.us/
- Apalache approaches: https://apalache-mc.org/docs/apalache/index.html
- Lamport, *Auxiliary Variables in TLA+*: https://arxiv.org/abs/1703.05121
- Lamport, *Specifying Systems*: https://lamport.azurewebsites.net/tla/book-02-02-28.pdf
- SPEC CPU 2026 run rules: https://www.spec.org/cpu2026/docs/runrules.html
- ACM Artifact Review and Badging: https://www.acm.org/publications/policies/artifact-review-and-badging-current

### PR #97 clock-skew screening — classified
- Run `50224299893`, artifact `17195540345`: all three ablated TLC cases failed semantic analysis at the malformed temporal subset formula before state exploration; all three canonical cases timed out at 180 seconds. This is not a speedup comparison and not a model counterexample.
- The ablation syntax was corrected on the PR #97 branch. No successful rerun on the corrected head is yet verified. The separate M3 baseline/negative-control run `50224298896` was cancelled, so it supplies no negative-control result.
- Research correction: TLC cannot model-check specifications written using temporal existential `\EE`; TLC `VIEW` is suitable only for carefully justified safety-state quotient checks, not temporal refinement checks. Full-state refinement remains mandatory.

## 7. PR #96 Benchmark V2 — heterogeneous-runner limitation

Run `50345646225` uses 15 independent matrix jobs on separate hosted runners (five repeats each for A0, A2 and refinement), plus three profiling jobs. The first three A0 artifacts (`17249316841`, `17249270994`, `17249596214`) all timed out at 180 seconds. Their last-progress generated/distinct counts were 60.29M/9.53M, 54.99M/8.65M and 36.70M/5.75M. The manifests identify three different CPU models: AMD EPYC 9V45, Intel Xeon 6975P-C and AMD EPYC 7763. These are incomplete observations, not completed state totals. Because each repeat is assigned to an independent runner and hardware differs, this matrix is not a within-host paired benchmark; raw cross-run throughput differences are confounded by host variation. The three profiling jobs are separate and also incomplete at 180 seconds. Retain these results as diagnostic screening only.

Two more artifacts are now available: A0 repeat 4 (`17248367663`) ran on the same Xeon 6975P-C class as repeat 2 and reached 53.40M generated / 8.39M distinct states; A0 repeat 5 (`17248048453`) ran on the same EPYC 7763 class as repeat 3 and reached 37.90M / 5.94M. Both timed out. Within these two repeated CPU classes, the generated/distinct snapshot coefficient of variation is approximately 2.1–2.3%, while the different CPU classes show materially different throughput. A2 repeat 1 (`17248023519`) is also incomplete: EPYC 9V45, 47.79M generated / 7.49M distinct. This strengthens the case for stratifying by CPU model; it still does not yield completion medians or paired A0/A2/refinement comparisons.

### Benchmark acceptance correction

For a benchmark-of-record, discard a warm-up and run at least five completed A/B pairs sequentially within the same runner job and physical runner instance (or a demonstrably identical fixed machine). Balance or randomize order and report every sample, median, IQR and paired ratios. A matrix of independent jobs on different hosted runners is useful for broad screening, but is not a paired benchmark; stratify by actual CPU model and do not compare unpaired throughput as if hardware were controlled. This follows the reproducibility principle in SPEC CPU run rules: repeat measurements, select a median from three runs (or the slower of two), and disclose performance-relevant conditions. We do not claim SPEC compliance.