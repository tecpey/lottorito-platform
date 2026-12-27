# G09 M3 — Single-worker TLC/TLX parity experiment

**Status:** Isolated diagnostic branch; not a required PR #94 gate, proof, or M3 closure.

## Why this experiment exists

The earlier TLC run used TLC 2.19 / revision 5a47802 (TLA+ Tools 1.7.4), while TLX v0.2.1 defines its semantic-compatibility oracle as TLC 2026.10.02 / revision 1813307068bbc5759a441df820f3f548948d6b7a. A direct parity claim across those versions would confound checker differences with model differences.

This experiment therefore pins the exact TLC oracle declared by TLX v0.2.1:
- TLC jar SHA-256: `b490f45c1de08e4ff9753259a00338981b9cf464f01ca9e9cd5f19f33cf0bb92`
- Manifest revision: `1813307068bbc5759a441df820f3f548948d6b7a`
- Reported build: `2026-10-02T16:35:56.5Z`
- TLX release: v0.2.1, installed by checksum-verifying action pinned to commit `1a3635dc4134187f7f41c325c29901d5074e0eb1`.

The mutable TLC v1.8.0 release asset returned bytes that did not match the pinned SHA-256 in the first attempt (Run 48779497520). That run correctly failed closed before model execution. The workflow now retrieves the exact oracle jar committed in TLX v0.2.1 at commit `1a3635dc4134187f7f41c325c29901d5074e0eb1`, then verifies the declared SHA-256 and manifest revision. The source tag is unsigned, so the immutable commit identifier plus content digest are both recorded; the content digest is the decisive byte-level identity.

## Comparison contract

- Both tools receive the exact same A0/A2/wrapper/CFG bytes from one checkout.
- Both use the same baseline config with `Mutation = "none"`.
- Both run in single-worker mode, seed 1, with the same five-minute action-coverage interval.
- TLX uses `-tlc`, its documented TLC-compatibility mode. TLX fixes fingerprint mode at fp 0 and rejects TLC's `-fp` option; therefore `-fp 0` is passed only to TLC.
- TLC is the exact version TLX v0.2.1 declares as its oracle, not the older TLC 2.19 runner.
- Negative controls run on both tools and require the expected mapping invariant violation plus `ApplyProtectedTransition` in the actual trace.
- A bounded TLX symmetry diagnostic is run without treating a clean bounded sample as proof.

The TLX compatibility contract says verdicts and names must match exactly; completed single-worker state counts and search depth must also match. Counterexample traces are compared semantically; exact choice among equally short traces is not a universal acceptance criterion. See the upstream v0.2.1 `docs/compat.md`.

## Result interpretation

1. Both baseline checks complete with no error: compare generated/distinct states, depth, and action coverage. Do not compare incidental output ordering.
2. One tool finds a counterexample: preserve both logs and trace; independently replay the counterexample and identify whether the cause is model semantics, unsupported feature, symmetry, or checker defect.
3. Either run times out or fails to classify: parity is incomplete, not a pass.
4. A bounded symmetry diagnostic finds no witness: this is only evidence within the configured state/depth bounds. It does not replace a proof that Init, Next, checked invariants, and the abstraction mapping are equivariant under Worker permutations.

## Explicit limits

This is finite explicit-state checker parity, not an unbounded refinement proof. It does not discharge TLAPS obligations, prove the Worker symmetry declaration, authorize A3, close M3, merge PR #94, or deploy.
