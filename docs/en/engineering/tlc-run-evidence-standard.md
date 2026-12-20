# TLC Run Evidence Standard — G09 M3

**Document ID:** LOT-ENG-TLC-RUN-EVIDENCE
**Version:** 1.0.0
**Status:** Proposed; acceptance pending CI validation and inspection of real VIEW and Full-State artifacts.

## Purpose

This document defines the evidence-capture contract for G09 M3 lifecycle TLC experiments. The goal is to make each run reproducible and auditable, especially when TLC times out or exits unsuccessfully.

This change improves experiment observability only. It does not change any TLA+ definition, model constant, invariant, VIEW, SYMMETRY setting, or transition semantics.

## Required manifest data

For each execution mode (view and full-state), record:

- Exact checkout identity and expected/actual Git SHA.
- TLC configuration path and SHA-256 hashes for all relevant model files and the CFG.
- TLA+ Tools release and JAR SHA-256.
- Java version and JVM/GC/heap settings.
- Worker count and time budget.
- Workflow run ID, attempt, and job identity.
- Runner OS/architecture, CPU details, and memory information.
- Git working-tree status at execution time.
- TLC exit code and the last available progress-counter lines.

## Failure behavior

Create the manifest before TLC starts. After TLC exits or times out, append its exit code and the latest extractable progress lines. Upload the manifest and logs with an always condition so ordinary job failures still preserve the evidence.

This is not an absolute guarantee under complete runner loss or forced workflow cancellation. In those cases, missing artifacts must be recorded as an evidence gap, not interpreted as a successful or failed model result.

## Interpretation rules

- TLC_EXIT_CODE=0 is not sufficient by itself; the log must also contain TLC's successful model-checking completion message.
- A timeout (normally GNU timeout exit code 124) is INCONCLUSIVE, not PASS and not a counterexample.
- Tool failures, infrastructure errors, or a missing manifest must not be interpreted as logical model failures.
- VIEW versus Full-State comparisons are valid only when model SHA, constants, invariants, tool version, and execution resources are aligned.
- Progress data from an incomplete run supports performance comparison only up to the stopping point, not conclusions about the complete state space.

## Acceptance criteria

1. Both jobs create a manifest before TLC starts.
2. Model, CFG, and JAR hashes are present in the manifest.
3. Exit code and progress are recorded after a timeout as well as after success.
4. Manifest and logs are uploaded under an always condition.
5. Successful runs still require TLC's explicit successful completion message.
6. No semantic model or configuration file is changed.

## Status

This is a proposed evidence standard. Acceptance requires successful CI validation and inspection of real artifacts from both execution modes.
