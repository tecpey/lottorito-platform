# G09 M3 — TLX compatibility spike

**Status:** Experimental diagnostic branch. Not a required CI gate, proof, or authorization to close M3.

## Purpose

Run the current A0-to-A2 refinement model with TLX 0.2.1 in its documented TLC-compatibility mode (-tlc), without modifying PR #94 or its TLC runner. The existing model is an integration fixture because it exercises:

- ASSUME and Cardinality in the A0/A2 modules;
- CHOOSE in the refinement wrapper;
- INSTANCE ... WITH substitutions in the A2 abstraction;
- the declared SYMMETRY WorkerPermutations configuration;
- the heartbeat_generation negative control.

## Provenance and compatibility boundary

- TLX release: v0.2.1, installed through the repository's checksum-verifying composite action pinned to commit 1a3635dc4134187f7f41c325c29901d5074e0eb1.
- The installer verifies the release archive against the published SHA256SUMS; the release tag itself is unsigned. Record this as a supply-chain limitation, and retain the executable digest.
- TLX's compatibility document identifies a newer TLC baseline than the repository-pinned TLC 2.19 (rev 5a47802). Therefore -tlc is a compatibility mode, not proof of exact compatibility with our pinned checker.
- In -tlc mode, TLX documents that a declared .cfg SYMMETRY is used verbatim. This does not prove that the symmetry declaration is sound for our specification; PO-SYM-01 remains open.

## Execution

The workflow runs the exact A0/A2/wrapper/configuration files from its checkout and records:

- commit and Git blob hashes for the model, wrapper, CFG, runner and workflow;
- TLX version and executable SHA-256;
- the baseline finite check with -tlc, four workers, fixed seed/fingerprint seed, five-minute action coverage and JSON statistics;
- the heartbeat-generation negative control, requiring both the expected mapping invariant violation and ApplyProtectedTransition inside the emitted counterexample trace;
- raw logs, result classifications, manifest and statistics as a retained artifact.

A negative-control PASS means only that the intended mutant is rejected by this checker and the causal action appears in its trace. It is not a baseline PASS.

## Comparison protocol

Do not compare runs unless model/wrapper/config blob hashes, baseline constants (Mutation = "none"), tool inputs, and worker count are identical. For a completed run:

1. Compare the verdict and violated property names.
2. Compare generated/distinct state counts and search depth only under the compatibility contract's applicable worker conditions. Prefer a single-worker paired run for strict reproducibility; the current TLC Run 22 used four workers.
3. Validate counterexamples against the specification; do not require byte-identical traces when worker scheduling permits multiple valid traces.
4. Investigate any mismatch. Never choose the faster result or majority result as the semantic oracle.

If TLX completes but TLC times out, this is a useful independent diagnostic result, not evidence that the TLC baseline passed. A finite TLX pass is still not an unbounded refinement proof.

## Explicit non-goals

This spike does not change PR #94, the production model, the TLC version, the symmetry declaration, or deployment configuration. It does not establish TLAPS proof obligations, unbounded refinement, M3 closure, A3 authorization, merge, or deployment.
