#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
FORMAL_DIR="$ROOT/formal"
MODE="${1:-}"
OUT_ROOT="${TLC_OUT_DIR:-${RUNNER_TEMP:-$ROOT/build}/g09-m3-diagnostic-isolation}"
OUT_DIR="$OUT_ROOT/$MODE"
METADIR_ROOT="${TLC_METADIR_ROOT:-${RUNNER_TEMP:-${TMPDIR:-/tmp}}/g09-m3-diagnostic-isolation-$MODE}"
JAR="${TLA2TOOLS_JAR:?TLA2TOOLS_JAR must point to the pinned tla2tools.jar}"
TIMEOUT_SECONDS="${TLC_TIMEOUT_SECONDS:-900}"
NEGATIVE_TIMEOUT_SECONDS="${TLC_NEGATIVE_TIMEOUT_SECONDS:-180}"
WORKERS="${TLC_WORKERS:-4}"
HEAP="${TLC_HEAP:-1g}"
COVERAGE_MINUTES="${TLC_COVERAGE_MINUTES:-5}"
EXPECTED_JAR_SHA="936a262061c914694dfd669a543be24573c45d5aa0ff20a8b96b23d01e050e88"
EXPECTED_A0_BLOB_SHA="6aef3090e7a428c4e3bffa82a8ce9ebea1639a3a"
EXPECTED_A2_BLOB_SHA="20144f914f725c4e40bd40d7e353604f9fa5a38d"
NEGATIVE_CONFIG="A0ToA2HeartbeatGenerationNegative.cfg"
MODEL_MODULE="A0ToA2Refinement.tla"

case "$MODE" in
  full-refinement)
    CONFIG="A0ToA2Refinement.cfg"
    CHECK_KIND="property-and-invariants"
    ;;
  property-only)
    CONFIG="A0ToA2RefinementPropertyOnly.cfg"
    CHECK_KIND="temporal-property-only"
    ;;
  a0-invariants)
    CONFIG="G09M3A0InvariantsOnly.cfg"
    CHECK_KIND="concrete-A0-invariants"
    ;;
  a2-type)
    CONFIG="G09M3A2TypeOnly.cfg"
    CHECK_KIND="abstract-A2-type-invariant"
    ;;
  a2-summary)
    CONFIG="G09M3A2SummaryOnly.cfg"
    CHECK_KIND="abstract-A2-summary-invariants"
    ;;
  a2-lifecycle-unique)
    CONFIG="G09M3A2LifecycleUniqueOnly.cfg"
    CHECK_KIND="abstract-A2-lifecycle-sequence-uniqueness"
    ;;
  a2-lifecycle-complete)
    CONFIG="G09M3A2LifecycleCompleteOnly.cfg"
    CHECK_KIND="abstract-A2-lifecycle-sequence-completeness"
    ;;
  mapping)
    CONFIG="A0ToA2MappingOnly.cfg"
    CHECK_KIND="A0-to-A2-mapping-invariants"
    ;;
  mapping-obligations)
    CONFIG="A0ToA2MappingObligationsOnly.cfg"
    CHECK_KIND="A0-to-A2-finite-mapping-proof-obligations-without-symmetry"
    MODEL_MODULE="A0ToA2MappingObligations.tla"
    ;;
  *)
    echo "Unsupported diagnostic mode: $MODE" >&2
    echo "Allowed: full-refinement, property-only, a0-invariants, a2-type, a2-summary, a2-lifecycle-unique, a2-lifecycle-complete, mapping, mapping-obligations" >&2
    exit 2
    ;;
esac

mkdir -p "$OUT_DIR" "$METADIR_ROOT"
for file in A0ToA2Refinement.tla A0ToA2MappingObligations.tla G09M3WorkerLeaseGeneration.tla A2WorkerLeaseGeneration.tla "$CONFIG" "$NEGATIVE_CONFIG"; do
  cp "$FORMAL_DIR/$file" "$OUT_DIR/"
done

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
actual_config_blob_sha="$(git_blob_sha "$FORMAL_DIR/$CONFIG")"
actual_model_module_blob_sha="$(git_blob_sha "$FORMAL_DIR/$MODEL_MODULE")"
actual_negative_config_blob_sha="$(git_blob_sha "$FORMAL_DIR/$NEGATIVE_CONFIG")"
actual_runner_blob_sha="$(git_blob_sha "$ROOT/scripts/formal/run_g09_m3_diagnostic_isolation.sh")"
actual_workflow_blob_sha="$(git_blob_sha "$ROOT/.github/workflows/formal-g09-m3-diagnostic-isolation.yml")"
selected_symmetry="$(awk '/^[[:space:]]*SYMMETRY[[:space:]]+/ { sub(/^[[:space:]]*/, ""); print; found=1 } END { if (!found) print "disabled" }' "$FORMAL_DIR/$CONFIG")"
negative_control_symmetry="$(awk '/^[[:space:]]*SYMMETRY[[:space:]]+/ { sub(/^[[:space:]]*/, ""); print; found=1 } END { if (!found) print "disabled" }' "$FORMAL_DIR/$NEGATIVE_CONFIG")"

[[ "$actual_jar_sha" == "$EXPECTED_JAR_SHA" ]] || { echo "TLA+ JAR SHA mismatch: $actual_jar_sha" >&2; exit 2; }
[[ "$actual_a0_blob_sha" == "$EXPECTED_A0_BLOB_SHA" ]] || { echo "A0 source blob SHA mismatch: $actual_a0_blob_sha" >&2; exit 2; }
[[ "$actual_a2_blob_sha" == "$EXPECTED_A2_BLOB_SHA" ]] || { echo "A2 source blob SHA mismatch: $actual_a2_blob_sha" >&2; exit 2; }

checkout_sha="$(git -C "$ROOT" rev-parse HEAD)"
java_version="$(java -version 2>&1 | head -n 1)"
cpu_model="$(awk -F: '/model name/ {gsub(/^[ \t]+/, "", $2); print $2; exit}' /proc/cpuinfo 2>/dev/null || true)"
cpu_count="$(getconf _NPROCESSORS_ONLN 2>/dev/null || echo unknown)"
mem_total_kb="$(awk '/MemTotal/ {print $2; exit}' /proc/meminfo 2>/dev/null || echo unknown)"
os_name="$({ . /etc/os-release 2>/dev/null; printf '%s %s' "${ID:-unknown}" "${VERSION_ID:-unknown}"; } || echo unknown)"
runner_image="${ImageOS:-unknown}/${ImageVersion:-unknown}"
runner_name="${RUNNER_NAME:-unknown}"
github_ref="${GITHUB_REF:-unknown}"
github_event="${GITHUB_EVENT_NAME:-unknown}"
github_run_id="${GITHUB_RUN_ID:-unknown}"
github_run_attempt="${GITHUB_RUN_ATTEMPT:-unknown}"

python3 - "$OUT_DIR/manifest.json" "$MODE" "$CHECK_KIND" "$CONFIG" "$MODEL_MODULE" "$actual_model_module_blob_sha" "$checkout_sha" "$github_ref" "$github_event" "$github_run_id" "$github_run_attempt" "$actual_a0_blob_sha" "$actual_a2_blob_sha" "$actual_wrapper_blob_sha" "$actual_config_blob_sha" "$actual_negative_config_blob_sha" "$actual_runner_blob_sha" "$actual_workflow_blob_sha" "$selected_symmetry" "$negative_control_symmetry" "$actual_jar_sha" "$java_version" "$cpu_model" "$cpu_count" "$mem_total_kb" "$os_name" "$runner_image" "$runner_name" "$TIMEOUT_SECONDS" "$NEGATIVE_TIMEOUT_SECONDS" "$WORKERS" "$HEAP" "$COVERAGE_MINUTES" <<'PY'
import json, sys
(p, mode, check_kind, config, model_module, model_module_sha, checkout, ref, event, run_id, attempt,
 a0, a2, wrapper, config_sha, negative_config_sha, runner_sha, workflow_sha,
 symmetry_setting, negative_symmetry_setting, jar_sha, java, cpu, cores, mem_kb, os_name, image, runner, timeout,
 negative_timeout, workers, heap, coverage) = sys.argv[1:]
data = {
  "experiment": "G09_M3_A0_TO_A2_DIAGNOSTIC_ISOLATION",
  "mode": mode,
  "check_kind": check_kind,
  "config_file": config,
  "model_module": model_module,
  "model_module_git_blob_sha": model_module_sha,
  "checkout_sha": checkout,
  "github_ref": ref,
  "github_event_name": event,
  "github_run_id": run_id,
  "github_run_attempt": attempt,
  "a0_git_blob_sha": a0,
  "a2_git_blob_sha": a2,
  "refinement_wrapper_git_blob_sha": wrapper,
  "diagnostic_config_git_blob_sha": config_sha,
  "negative_config_git_blob_sha": negative_config_sha,
  "runner_git_blob_sha": runner_sha,
  "workflow_git_blob_sha": workflow_sha,
  "tla_tools_jar_sha256": jar_sha,
  "java_version": java,
  "jvm_gc": "UseParallelGC",
  "heap": heap,
  "workers": int(workers),
  "seed": 1,
  "coverage_interval_minutes": int(coverage),
  "timeout_seconds": int(timeout),
  "negative_control_timeout_seconds": int(negative_timeout),
  "runner_image": image,
  "runner_name": runner,
  "os": os_name,
  "cpu_model": cpu or "unknown",
  "logical_cpu_count": cores,
  "memory_total_kb": mem_kb,
  "model_constants": {"Workers": ["W0", "W1"], "LeaseDuration": 2, "Mutation": "none", "MaxGeneration": 2, "MaxTime": 2},
  "symmetry": symmetry_setting,
  "negative_control_symmetry": negative_symmetry_setting,
  "scope": "Finite bounded diagnostic only; not an unbounded proof, M3 acceptance, A3 authorization, or production assurance"
}
with open(p, "w", encoding="utf-8") as f:
  json.dump(data, f, indent=2, sort_keys=True)
  f.write("\n")
PY
python3 -m json.tool "$OUT_DIR/manifest.json" >/dev/null

NEGATIVE_LOG="$OUT_DIR/heartbeat-generation-negative.log"
set +e
(
  cd "$FORMAL_DIR"
  timeout --signal=INT --kill-after=15s "${NEGATIVE_TIMEOUT_SECONDS}s" \
    java "-Xmx${HEAP}" -cp "$JAR" tlc2.TLC \
      -workers 1 -seed 1 -fp 0 \
      -metadir "$METADIR_ROOT/negative-control-metadir" \
      -config "$NEGATIVE_CONFIG" A0ToA2Refinement.tla
) > "$NEGATIVE_LOG" 2>&1
negative_tlc_status=$?
set -e

negative_log_sha="$(sha256sum "$NEGATIVE_LOG" | awk '{print $1}')"
if python3 - "$NEGATIVE_LOG" "$negative_tlc_status" <<'PY'
import re, sys
log = open(sys.argv[1], encoding="utf-8", errors="replace").read()
marker = "Error: The behavior up to this point is:"
if "Error: Invariant A0ToA2MappingWellDefined is violated." not in log or marker not in log:
    raise SystemExit(1)
trace = log.split(marker, 1)[1]
actions = re.findall(r"^State \d+: <([^>]+)>", trace, flags=re.MULTILINE)
if not any(re.match(r"ApplyProtectedTransition\b", action) for action in actions):
    raise SystemExit(1)
if int(sys.argv[2]) != 12:
    raise SystemExit(1)
PY
then
  negative_outcome="EXPECTED_MAPPING_VIOLATION"
else
  negative_outcome="NEGATIVE_CONTROL_NOT_CONFIRMED"
fi

python3 - "$OUT_DIR/negative-control-result.json" "$negative_outcome" "$negative_tlc_status" "$negative_log_sha" <<'PY'
import json, sys
path, status, exit_status, log_sha = sys.argv[1:]
with open(path, "w", encoding="utf-8") as f:
  json.dump({"status": status, "tlc_exit_status": int(exit_status),
             "log_sha256": log_sha, "mutation": "heartbeat_generation",
             "expected_invariant": "A0ToA2MappingWellDefined",
             "required_trace_action": "ApplyProtectedTransition"}, f, indent=2, sort_keys=True)
  f.write("\n")
PY
python3 -m json.tool "$OUT_DIR/negative-control-result.json" >/dev/null

if [[ "$negative_outcome" != "EXPECTED_MAPPING_VIOLATION" ]]; then
  python3 - "$OUT_DIR/final-result.json" "$negative_outcome" <<'PY'
import json, sys
with open(sys.argv[1], "w", encoding="utf-8") as f:
  json.dump({"status": sys.argv[2], "scope": "No diagnostic run started because the negative control was not confirmed."}, f, indent=2)
  f.write("\n")
PY
  echo "NEGATIVE_CONTROL_RESULT=$negative_outcome"
  exit 2
fi

LOG="$OUT_DIR/tlc.log"
set +e
(
  cd "$FORMAL_DIR"
  timeout --signal=INT --kill-after=30s "${TIMEOUT_SECONDS}s" \
    java -XX:+UseParallelGC "-Xmx${HEAP}" -cp "$JAR" tlc2.TLC \
      -coverage "$COVERAGE_MINUTES" -workers "$WORKERS" -seed 1 -fp 0 \
      -metadir "$METADIR_ROOT/diagnostic-metadir" \
      -config "$CONFIG" "$MODEL_MODULE"
) > "$LOG" 2>&1
tlc_status=$?
set -e

if [[ "$tlc_status" -eq 0 ]] && grep -Fq "Model checking completed. No error has been found." "$LOG"; then
  outcome="FINITE_DIAGNOSTIC_PASS"
  exit_status=0
  reason="TLC completed this isolated finite diagnostic with no reported error."
elif [[ "$tlc_status" -eq 124 || "$tlc_status" -eq 130 || "$tlc_status" -eq 137 ]]; then
  outcome="TIME_BUDGET_EXHAUSTED_INCOMPLETE_NOT_A_PASS"
  exit_status=1
  reason="The isolated finite diagnostic did not complete within the configured time budget."
elif grep -Fq "Temporal properties were violated" "$LOG"; then
  outcome="PROPERTY_COUNTEREXAMPLE_REQUIRES_REVIEW"
  exit_status=1
  reason="TLC reported a temporal-property counterexample; inspect the trace and exact mode."
elif grep -Eq "Invariant .* is violated" "$LOG"; then
  outcome="INVARIANT_COUNTEREXAMPLE_REQUIRES_REVIEW"
  exit_status=1
  reason="TLC reported an invariant counterexample; inspect the trace and exact mode."
else
  outcome="INVALID_OR_INCOMPLETE"
  exit_status=2
  reason="TLC did not produce a recognized complete result or classified counterexample."
fi

log_sha="$(sha256sum "$LOG" | awk '{print $1}')"
python3 - "$OUT_DIR/final-result.json" "$outcome" "$tlc_status" "$reason" "$log_sha" "$MODE" <<'PY'
import json, sys
path, status, tlc_status, reason, log_sha, mode = sys.argv[1:]
data = {
  "status": status,
  "mode": mode,
  "tlc_exit_status": int(tlc_status),
  "reason": reason,
  "log_sha256": log_sha,
  "negative_control": "EXPECTED_MAPPING_VIOLATION",
  "scope": "Finite bounded diagnostic only; not an unbounded proof, M3 acceptance, A3 authorization, or production assurance"
}
with open(path, "w", encoding="utf-8") as f:
  json.dump(data, f, indent=2, sort_keys=True)
  f.write("\n")
PY
python3 -m json.tool "$OUT_DIR/final-result.json" >/dev/null

echo "MODE=$MODE"
echo "NEGATIVE_CONTROL_RESULT=$negative_outcome"
echo "DIAGNOSTIC_RESULT=$outcome"
echo "TLC_EXIT_STATUS=$tlc_status"
echo "TLC_LOG_SHA256=$log_sha"
tail -n 100 "$LOG"
exit "$exit_status"
