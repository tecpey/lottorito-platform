# Dispatch-only decision for P-11/P-12/P-15B (LDR-129)

**Document ID:** LOT-OPS-CI-129 | **Version:** 1.0.0 | **Status:** Implemented (PR #202)

## Context

The three legacy research-branch workflows (P-11 Platform Role Reachability, P-12 Executor Capability Isolation, P-15B Capability Boundary) ran against research branches that were archived when the TLA+ research PRs were merged. After archival they failed every ordinary PR and every push to main:

- PR path: completed=failure on #196..#200 (visible in check-run lists)
- Main push path: completed=failure on 6d7a111 and 6f9f087

## Decision chain

1. PR #199: pull_request triggers retired (dispatch + push kept).
2. PR #200: push triggers retired (dispatch only) — but GitHub still evaluated the stale trigger definitions on the following main pushes (propagation lag).
3. PR #202 (this one): the workflow files are removed from main entirely. Their definitions remain in the archive branches and can be restored on demand with `git checkout archive/... -- .github/workflows/<file>`.

## Result

PR gates are exactly two: the PB suite (16.16 + 18.7) and Docs Governance. No legacy check runs on PRs or pushes.
