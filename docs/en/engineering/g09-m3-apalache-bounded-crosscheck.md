# G09 M3 Apalache Bounded Cross-Check

**Document ID:** LOT-G09-M3-APALACHE-CROSSCHECK
**Version:** 0.1.0
**Status:** Experimental research — execution pending

## Purpose

Run an independent symbolic bounded-safety check against the same G09 M3 Canonical and Reduced transition systems used in the TLC investigation. This is a diagnostic cross-check, not a replacement for TLC, TLAPS, or the projection-congruence proof.

## Toolchain identity

- Apalache release: v0.63.0
- Release asset: apalache-0.63.0.tgz
- SHA-256: a756e96af249bf33cd7629667a49472cb26ac8227c48583da139b414834d59df
- Runtime: Ubuntu 24.04 runner; Java major version must be at least 17 and the exact version is recorded.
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

## What is checked

Both wrappers use the same combined invariant predicate, ApalacheInvariant, containing:

- TypeOK and VisibleLifecycleInvariant
- request/lock coherence and single-claim ownership
- accepted-mutation authorization and guard-failure accounting
- lease, generation, claim-token, claim-event and lifecycle-sequence invariants.

The Canonical wrapper checks Next; the Reduced wrapper checks ReducedNext. Both use the same constants, invariant conjunction, bounded length (6), Apalache version, and SMT backend.

Length 6 is selected because a shortest representative path can perform a claim, start a protected request, acquire serialization, and record an accepted protected mutation. It is still a finite bound: absence of a counterexample up to six transitions does not prove unbounded safety or equivalence.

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

## Current status

The first two CI attempts stopped before parsing or type checking: Apalache v0.63.0 requires Java 21 bytecode support, while the runner initially provided Java 17. The first runtime-install attempt also rejected a four-component SemVer string. The workflow has since been corrected to use a SHA-pinned setup-java v5.0.0 action and the SemVer-compatible Temurin 21.0.13 selector. The corrected run is pending. No model result is claimed until parsing, type checking, bounded checks, and artifact hash verification complete.
