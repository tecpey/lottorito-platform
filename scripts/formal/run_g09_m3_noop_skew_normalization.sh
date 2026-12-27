#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
FORMAL_DIR="$ROOT/formal"
OUT_DIR="${TLC_OUT_DIR:-$ROOT/build/formal/g09-m3-a0-a2-refinement}"
METADIR_ROOT="${TLC_METADIR_ROOT:-${RUNNER_TEMP:-${TMPDIR:-/tmp}}/g09-m3-a0-a2-refinement-metadir}"
WORKFLOW_FILE="$ROOT/.github/workflows/formal-g09-m3-noop-skew-normalization.yml"
JAR="${TLA2TOOLS_JAR:?TLA2TOOLS_JAR must point to pinned tla2tools.jar}"
TIMEOUT_SECONDS="${TLC_TIMEOUT_SECONDS:-1800}"
NEGATIVE_TIMEOUT_SECONDS="${TLC_NEGATIVE_TIMEOUT_SECONDS:-180}"
WORKERS="${TLC_WORKERS:-4}"
HEAP="${TLC_HEAP:-1g}"
COVERAGE_MINUTES=5
EXPECTED_JAR_SHA="936a262061c914694dfd669a543be24573c45d5aa0ff20a8b96b23d01e050e88"
EXPECTED_A0_BLOB_SHA="43548a1348f8cab3be188467334da40efdbb7675"
EXPECTED_A2_BLOB_SHA="5c503060b059dd6d57d8a014688e61f09a20f502"

mkdir -p "$OUT_DIR" "$METADIR_ROOT"
cp "$FORMAL_DIR/A0ToA2Refinement.tla" "$OUT_DIR/"
cp "$FORMAL_DIR/A0ToA2Refinement.cfg" "$OUT_DIR/"
cp "$FORMAL_DIR/A0ToA2HeartbeatGenerationNegative.cfg" "$OUT_DIR/"
cp "$FORMAL_DIR/G09M3WorkerLeaseGeneration.tla" "$OUT_DIR/"
cp "$FORMAL_DIR/A2WorkerLeaseGeneration.tla" "$OUT_DIR/"

git_blob_sha() {
  local file="$1"
  local size
  size="$(wc -c < "$file" | tr -d ' ')"
  { printf 'blob %s\0' "$size"; cat "$file"; } | sha1sum | awk '{print $1}'
}

actual_jar_sha="$(sha256sum "$JAR" | awk '{print $1}')"
actual_a0_blob_sha="$(git_blob_sha "$FORMAL_DIR/G09M3WorkerLeaseGeneration.tla")"
actual_a2_blob_sha="$(git_blob_sha "$FORMAL_DIR/A2WorkerLeaseGeneration.tla")"
actual_wrapper_blob_sha="$(git_blob_sha "$FORMAL_DIR/A0ToA2Refinement.tla")"
actual_baseline_cfg_blob_sha="$(git_blob_sha "$FORMAL_DIR/A0ToA2Refinement.cfg")"
actual_negative_cfg_blob_sha="$(git_blob_sha "$FORMAL_DIR/A0ToA2HeartbeatGenerationNegative.cfg")"
actual_runner_blob_sha="$(git_blob_sha "$ROOT/scripts/formal/run_g09_m3_a0_to_a2_refinement.sh")"
actual_workflow_blob_sha="$(git_blob_sha "$WORKFLOW_FILE")"

if [[ "$actual_jar_sha" != "$EXPECTED_JAR_SHA" ]]; then
  echo "TLA+ JAR SHA-256 mismatch: expected $EXPECTED_JAR_SHA, got $actual_jar_sha" >&2
  exit 2
fi
if [[ "$actual_a0_blob_sha" != "$EXPECTED_A0_BLOB_SHA" ]]; then
  echo "A0 source Git blob SHA mismatch: expected $EXPECTED_A0_BLOB_SHA, got $actual_a0_blob_sha" >&2
  exit 2
fi
if [[ "$actual_a2_blob_sha" != "$EXPECTED_A2_BLOB_SHA" ]]; then
  echo "A2 source Git blob SHA mismatch: expected $EXPECTED_A2_BLOB_SHA, got $actual_a2_blob_sha" >&2
  exit 2
fi

checkout_sha="$(git -C "$ROOT" rev-parse HEAD)"
pr_head_sha="${PR_HEAD_SHA:-}"
pr_base_sha="${PR_BASE_SHA:-}"
github_sha="${GITHUB_SHA:-}"
github_ref="${GITHUB_REF:-}"
github_event_name="${GITHUB_EVENT_NAME:-}"
java_version="$(java -version 2>&1 | head -n 1)"

# First prove that the declared abstraction boundary is intentional:
# the heartbeat_generation mutant advances claimGeneration without adding a
# Claim Event, so the A0 -> A2 latest-event mapping must be rejected.
NEGATIVE_LOG="$OUT_DIR/heartbeat-generation-negative.log"
set +e
(
  cd "$FORMAL_DIR"
  timeout --signal=INT --kill-after=15s "${NEGATIVE_TIMEOUT_SECONDS}s" \
    java "-Xmx${HEAP}" -cp "$JAR" tlc2.TLC \
      -workers 1 -seed 1 -fp 0 \
      -metadir "$METADIR_ROOT/heartbeat-generation-negative-metadir" \
      -config A0ToA2HeartbeatGenerationNegative.cfg A0ToA2Refinement.tla
) > "$NEGATIVE_LOG" 2>&1
negative_tlc_status=$?
set -e

negative_log_sha="$(sha256sum "$NEGATIVE_LOG" | awk '{print $1}')"
# Parse only TLC's emitted counterexample trace; a matching name elsewhere
# in the log is not evidence that the trace traversed that action.
if python3 - "$NEGATIVE_LOG" <<'PY'
import re
import sys

log = open(sys.argv[1], encoding="utf-8", errors="replace").read()
marker = "Error: The behavior up to this point is:"
if "Error: Invariant A0ToA2MappingWellDefined is violated." not in log or marker not in log:
    raise SystemExit(1)
trace = log.split(marker, 1)[1]
actions = re.findall(r"^State \d+: <([^>]+)>", trace, flags=re.MULTILINE)
if not any(re.match(r"ApplyProtectedTransition\b", action) for action in actions):
    raise SystemExit(1)
PY
then
  negative_outcome="EXPECTED_MAPPING_VIOLATION"
  negative_reason="The heartbeat_generation mutant violated A0ToA2MappingWellDefined, and the parsed counterexample state trace includes ApplyProtectedTransition."
else
  negative_outcome="NEGATIVE_CONTROL_NOT_CONFIRMED"
  negative_reason="The expected invariant violation and ApplyProtectedTransition action were not both found in TLC's parsed counterexample trace."
fi

python3 - "$OUT_DIR/negative-control-result.json" "$negative_outcome" "$negative_tlc_status" "$negative_reason" "$negative_log_sha" <<'PY'
import json
import sys

path, status, exit_status, reason, log_sha = sys.argv[1:]
with open(path, "w", encoding="utf-8") as stream:
    json.dump({
        "status": status,
        "tlc_exit_status": int(exit_status),
        "reason": reason,
        "log_sha256": log_sha,
        "mutation": "heartbeat_generation",
        "expected_invariant": "A0ToA2MappingWellDefined",
    }, stream, indent=2, sort_keys=True)
    stream.write("\n")
PY
python3 -m json.tool "$OUT_DIR/negative-control-result.json" >/dev/null

python3 - "$OUT_DIR/manifest.json" "$checkout_sha" "$pr_head_sha" "$pr_base_sha" "$github_sha" "$github_ref" "$github_event_name" "$actual_a0_blob_sha" "$actual_a2_blob_sha" "$actual_wrapper_blob_sha" "$actual_baseline_cfg_blob_sha" "$actual_negative_cfg_blob_sha" "$actual_runner_blob_sha" "$actual_workflow_blob_sha" "$actual_jar_sha" "$java_version" "$TIMEOUT_SECONDS" "$NEGATIVE_TIMEOUT_SECONDS" "$WORKERS" "$HEAP" "$negative_outcome" "$negative_log_sha" <<'PY'
import json
import sys

(path, checkout_sha, pr_head_sha, pr_base_sha, github_sha, github_ref,
 event_name, a0_sha, a2_sha, wrapper_sha, baseline_cfg_sha, negative_cfg_sha,
 runner_sha, workflow_sha, jar_sha, java_version, timeout_seconds,
 negative_timeout_seconds, workers, heap, negative_status, negative_log_sha) = sys.argv[1:]
with open(path, "w", encoding="utf-8") as stream:
    json.dump({
        "experiment": "G09_M3_NOOP_SKEW_NORMALIZATION",
        "semantic_normalization": "SetWorkerClockSkew excludes same-value assignments; these are stuttering steps already included by [Next]_vars. No fairness clauses apply in this model.",
        "checkout_sha": checkout_sha,
        "git_sha": checkout_sha,
        "github_sha": github_sha,
        "github_ref": github_ref,
        "github_event_name": event_name,
        "pr_head_sha": pr_head_sha or None,
        "pr_base_sha": pr_base_sha or None,
        "a0_git_blob_sha": a0_sha,
        "a2_git_blob_sha": a2_sha,
        "refinement_wrapper_git_blob_sha": wrapper_sha,
        "baseline_config_git_blob_sha": baseline_cfg_sha,
        "negative_config_git_blob_sha": negative_cfg_sha,
        "runner_git_blob_sha": runner_sha,
        "workflow_git_blob_sha": workflow_sha,
        "tla_tools_jar_sha256": jar_sha,
        "java_version": java_version,
        "timeout_seconds": int(timeout_seconds),
        "negative_control_timeout_seconds": int(negative_timeout_seconds),
        "coverage_interval_minutes": 5,
        "jvm_gc": "UseParallelGC",
        "workers": int(workers),
        "heap": heap,
        "workers_symmetry": "WorkerPermutations (baseline only)",
        "negative_control_symmetry": "disabled; mutant violates mapping uniqueness",
        "mutation": "none",
        "mapping_direction": "A0 concrete -> A2 abstract",
        "heartbeat_generation_negative_control": negative_status,
        "heartbeat_generation_negative_log_sha256": negative_log_sha,
    }, stream, indent=2, sort_keys=True)
    stream.write("\n")
PY
python3 -m json.tool "$OUT_DIR/manifest.json" >/dev/null

if [[ "$negative_outcome" != "EXPECTED_MAPPING_VIOLATION" ]]; then
  echo "NEGATIVE_CONTROL_RESULT=$negative_outcome"
  echo "NEGATIVE_CONTROL_LOG_SHA256=$negative_log_sha"
  tail -n 100 "$NEGATIVE_LOG"
  exit 2
fi

LOG="$OUT_DIR/tlc.log"
set +e
(
  cd "$FORMAL_DIR"
  timeout --signal=INT --kill-after=30s "${TIMEOUT_SECONDS}s" \
    java -XX:+UseParallelGC "-Xmx${HEAP}" -cp "$JAR" tlc2.TLC \
      -coverage "$COVERAGE_MINUTES" -workers "$WORKERS" -seed 1 -fp 0 \
      -metadir "$METADIR_ROOT/baseline-metadir" \
      -config A0ToA2Refinement.cfg A0ToA2Refinement.tla
) > "$LOG" 2>&1
tlc_status=$?
set -e

if [[ "$tlc_status" -eq 0 ]] \
  && grep -Fq "Model checking completed. No error has been found." "$LOG"; then
  outcome="REFINEMENT_PASS"
  exit_status=0
  reason="TLC exited successfully and reported complete model checking with no error within the declared finite model."
elif [[ "$tlc_status" -eq 124 || "$tlc_status" -eq 130 || "$tlc_status" -eq 137 ]]; then
  outcome="TIME_BUDGET_EXHAUSTED_INCOMPLETE_NOT_A_PASS"
  exit_status=1
  reason="TLC did not complete the refinement check within the configured time budget."
elif grep -Eq "Temporal properties were violated|Invariant .* is violated" "$LOG"; then
  outcome="REFINEMENT_OR_INVARIANT_VIOLATION"
  exit_status=1
  reason="TLC produced a counterexample; inspect the preserved trace before classifying the mapping defect."
else
  outcome="INVALID_OR_INCOMPLETE"
  exit_status=2
  reason="TLC did not produce a recognized complete result or a classified counterexample."
fi

log_sha="$(sha256sum "$LOG" | awk '{print $1}')"
python3 - "$OUT_DIR/final-result.json" "$outcome" "$tlc_status" "$reason" "$log_sha" <<'PY'
import json
import sys

path, status, exit_status, reason, log_sha = sys.argv[1:]
with open(path, "w", encoding="utf-8") as stream:
    json.dump({
        "status": status,
        "tlc_exit_status": int(exit_status),
        "reason": reason,
        "log_sha256": log_sha,
        "scope": "Finite bounded A0-to-A2 refinement check of a stuttering-equivalent transition normalization; no unbounded proof or M3 closure.",
    }, stream, indent=2, sort_keys=True)
    stream.write("\n")
PY
python3 -m json.tool "$OUT_DIR/final-result.json" >/dev/null

echo "NEGATIVE_CONTROL_RESULT=$negative_outcome"
echo "NEGATIVE_CONTROL_LOG_SHA256=$negative_log_sha"
echo "REFINEMENT_RESULT=$outcome"
echo "TLC_EXIT_STATUS=$tlc_status"
echo "TLC_LOG_SHA256=$log_sha"
tail -n 100 "$LOG"

exit "$exit_status"
