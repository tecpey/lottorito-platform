# G09 M3 Apalache Bounded Cross-Check

**Document ID:** LOT-G09-M3-APALACHE-CROSSCHECK
**Version:** 0.2.1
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

## Verified run

- Workflow run: 50638817854
- Exact checkout: 2c361706354e01e6dccdcb047e9c257b58fbc66d
- Canonical A0 source blob: 6aef3090e7a428c4e3bffa82a8ce9ebea1639a3a
- Artifact ID: 17371226246
- Artifact SHA-256: f2f354e31371454857bcb0fc1fa65ff27ec9ab76646ee6ddc0502bc4258ba92b
- Canonical: exit 0; NoError through computation length 6; 7.98s elapsed; peak RSS 545,764 KiB.
- Reduced: exit 0; NoError through computation length 6; 8.07s elapsed; peak RSS 568,444 KiB.
- Both runs completed type checking and generated 105 verification conditions.

These are two successful bounded checks, not an unbounded proof. The reported runtimes are diagnostic and should not be interpreted as a performance comparison between Canonical and Reduced.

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

Documentation Governance passed for this branch in [push run 50639375141](https://github.com/tecpey/lottorito-platform/actions/runs/50639375141) and [PR run 50639379316](https://github.com/tecpey/lottorito-platform/actions/runs/50639379316).

Official references: [Apalache supported features](https://apalache-mc.org/docs/apalache/features.html), [type annotations HOWTO](https://apalache-mc.org/docs/HOWTOs/howto-write-type-annotations.html), and [Apalache bounded-checking overview](https://apalache-mc.org/docs/apalache/index.html).

## Current status

The first attempts exposed and corrected three compatibility issues: Java 21 was required by the Apalache binary; Apalache needed explicit type annotations; and the source's dynamic integer range required an equivalent Apalache-only wrapper formulation. The final run passed mirror parity, parsing, type checking, and both bounded checks. It found no counterexample for either model up to length 6. This remains bounded evidence only.
