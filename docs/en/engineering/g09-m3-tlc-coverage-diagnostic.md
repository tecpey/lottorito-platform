# G09 M3 TLC Action-Coverage Diagnostic

**Document ID:** LOT-ENG-G09-M3-TLC-COVERAGE
**Version:** 1.0.0
**Status:** Proposed diagnostic; interpretation requires review of the preserved TLC artifact.

## Objective

Identify which top-level action conjuncts are exercised while TLC generates new states in the G09 M3 VIEW model. This is a diagnostic follow-up to the paired VIEW/Full-State timeout experiment, not a correctness proof or a substitute for model checking.

## Method

- Use the exact canonical A0 model source blob and pinned TLA+ Tools v1.7.4 JAR.
- Run only the existing G09M3LifecycleAccountingView.cfg; do not alter constants, invariants, VIEW, or model operators.
- Keep the existing two TLC workers, 4 GiB heap, and Parallel GC.
- Add TLC's -coverage 1 option and cap the diagnostic at ten minutes.
- Preserve the exact checkout, model/config/JAR hashes, runner details, exit code, progress, and coverage output in an always-uploaded artifact.

## What the data means

TLC coverage reports how often action conjuncts that assign variable values are used to construct new states. It can reveal rarely exercised or dominant action families and help prioritize inspection.

Coverage is not a complete expression-cost profiler. The TLA+ coverage documentation notes that Next itself is not reported as one operator because TLC internally splits its disjuncts into sub-actions. The counts also do not prove semantic completeness, action fairness, or correctness.

For expression-level invocation and enumeration-cost analysis, the TLA+ Toolbox Profiler provides richer statistics. If action coverage does not isolate the bottleneck, use that profiler in a separately controlled experiment.

## Interpretation safeguards

- A ten-minute timeout is expected to be classified as INCONCLUSIVE, not PASS or a counterexample.
- This diagnostic is non-gating: workflow success means the diagnostic artifact was captured, not that TLC completed model checking.
- Do not compare its raw throughput directly with uninstrumented TLC runs; coverage instrumentation changes the measurement conditions.
- Do not remove or weaken invariants based on coverage counts.
- Any state abstraction or VIEW change still requires action-family factorization and projection-congruence proof before it is used.

## Acceptance criteria

1. Exact checkout and canonical A0 source blob are verified.
2. Pinned TLA+ Tools JAR hash is verified.
3. The only TLC behavioral option added is -coverage 1.
4. The existing VIEW config and model source are unchanged.
5. Coverage output and diagnostic status survive the bounded run.
6. The resulting artifact is reviewed before proposing any model optimization.
