#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
FORMAL_DIR="$ROOT/formal"
OUT_DIR="${TLC_OUT_DIR:-$ROOT/build/formal/g09-m3-a0-a2-cost-diagnostics}"
METADIR_ROOT="${TLC_METADIR_ROOT:-${RUNNER_TEMP:-${TMPDIR:-/tmp}}/g09-m3-a0-a2-cost-diagnostics-metadir}"
WORKFLOW_FILE="$ROOT/.github/workflows/formal-g09-m3-a0-a2-cost-diagnostics.yml"
JAR="${TLA2TOOLS_JAR:?TLA2TOOLS_JAR must point to the pinned tla2tools.jar}"
TIMEOUT_SECONDS="${TLC_DIAGNOSTIC_TIMEOUT_SECONDS:-480}"
WORKERS="${TLC_WORKERS:-4}"
HEAP="${TLC_HEAP:-1g}"
COVERAGE_MINUTES="${TLC_COVERAGE_MINUTES:-2}"
EXPECTED_JAR_SHA="936a262061c914694dfd669a543be24573c45d5aa0ff20a8b96b23d01e050e88"
EXPECTED_A0_BLOB_SHA="6aef3090e7a428c4e3bffa82a8ce9ebea1639a3a"
EXPECTED_A2_BLOB_SHA="20144f914f725c4e40bd40d7e353604f9fa5a38d"
EXPECTED_WRAPPER_BLOB_SHA="ea14db8316a07203a81059d927f971c939fd4c22"

mkdir -p "$OUT_DIR" "$METADIR_ROOT"
cp "$FORMAL_DIR/G09M3WorkerLeaseGeneration.tla" "$OUT_DIR/"
cp "$FORMAL_DIR/A2WorkerLeaseGeneration.tla" "$OUT_DIR/"
cp "$FORMAL_DIR/A0ToA2Refinement.tla" "$OUT_DIR/"
cp "$FORMAL_DIR/A0ToA2A0InvariantsDiagnostic.cfg" "$OUT_DIR/"
cp "$FORMAL_DIR/A0ToA2A2InvariantsDiagnostic.cfg" "$OUT_DIR/"
cp "$FORMAL_DIR/A0ToA2RefinementOnlyDiagnostic.cfg" "$OUT_DIR/"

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
actual_runner_blob_sha="$(git_blob_sha "$ROOT/scripts/formal/run_g09_m3_a0_a2_cost_diagnostics.sh")"
actual_workflow_blob_sha="$(git_blob_sha "$WORKFLOW_FILE")"

[[ "$actual_jar_sha" == "$EXPECTED_JAR_SHA" ]] || { echo "TLA+ JAR SHA mismatch"; exit 2; }
[[ "$actual_a0_blob_sha" == "$EXPECTED_A0_BLOB_SHA" ]] || { echo "A0 source blob SHA mismatch"; exit 2; }
[[ "$actual_a2_blob_sha" == "$EXPECTED_A2_BLOB_SHA" ]] || { echo "A2 source blob SHA mismatch"; exit 2; }
[[ "$actual_wrapper_blob_sha" == "$EXPECTED_WRAPPER_BLOB_SHA" ]] || { echo "Refinement wrapper blob SHA mismatch"; exit 2; }

checkout_sha="$(git -C "$ROOT" rev-parse HEAD)"
started_utc="$(date -u +%Y-%m-%dT%H:%M:%SZ)"

python3 - "$OUT_DIR/manifest.json" "$checkout_sha" "$actual_a0_blob_sha" "$actual_a2_blob_sha" "$actual_wrapper_blob_sha" "$actual_runner_blob_sha" "$actual_workflow_blob_sha" "$actual_jar_sha" "$TIMEOUT_SECONDS" "$WORKERS" "$HEAP" "$COVERAGE_MINUTES" <<'PY'
import json, sys
(path, checkout, a0, a2, wrapper, runner, workflow, jar, timeout, workers, heap, coverage) = sys.argv[1:]
data = {
    "experiment": "G09_M3_A0_A2_REFINEMENT_COST_DIAGNOSTICS",
    "classification": "DIAGNOSTIC_ONLY_NOT_PROOF_OR_ACCEPTANCE",
    "checkout_sha": checkout,
    "a0_git_blob_sha": a0,
    "a2_git_blob_sha": a2,
    "refinement_wrapper_git_blob_sha": wrapper,
    "runner_git_blob_sha": runner,
    "workflow_git_blob_sha": workflow,
    "tla_tools_jar_sha256": jar,
    "constants": {"Workers": ["W0", "W1"], "LeaseDuration": 2, "Mutation": "none"},
    "symmetry": "WorkerPermutations",
    "seed": 1,
    "fingerprint": 0,
    "workers": int(workers),
    "heap": heap,
    "timeout_seconds_per_case": int(timeout),
    "coverage_interval_minutes": int(coverage),
    "cases": [
        {"name": "a0_invariants", "config": "A0ToA2A0InvariantsDiagnostic.cfg"},
        {"name": "a2_invariants", "config": "A0ToA2A2InvariantsDiagnostic.cfg"},
        {"name": "refinement_only", "config": "A0ToA2RefinementOnlyDiagnostic.cfg"}
    ]
}
with open(path, "w", encoding="utf-8") as f:
    json.dump(data, f, indent=2, sort_keys=True)
    f.write("\n")
PY

run_case() {
  local name="$1" config="$2"
  local log="$OUT_DIR/$name.log"
  local result="$OUT_DIR/$name-result.json"
  local started ended elapsed status reason tlc_status

  started="$(date +%s)"
  set +e
  (
    cd "$FORMAL_DIR"
    timeout --signal=INT --kill-after=30s "${TIMEOUT_SECONDS}s" \
      java -XX:+UseParallelGC "-Xmx${HEAP}" -cp "$JAR" tlc2.TLC \
        -coverage "$COVERAGE_MINUTES" -workers "$WORKERS" -seed 1 -fp 0 \
        -metadir "$METADIR_ROOT/$name" -config "$config" A0ToA2Refinement.tla
  ) > "$log" 2>&1
  tlc_status=$?
  set -e
  ended="$(date +%s)"
  elapsed=$((ended - started))

  if [[ "$tlc_status" -eq 0 ]] && grep -Fq "Model checking completed. No error has been found." "$log"; then
    status="COMPLETE_NO_VIOLATION"
    reason="This diagnostic configuration completed; it is not a full refinement acceptance result."
  elif [[ "$tlc_status" -eq 124 || "$tlc_status" -eq 130 || "$tlc_status" -eq 137 ]]; then
    status="TIME_BUDGET_EXHAUSTED_INCOMPLETE"
    reason="Diagnostic exploration did not complete within the per-case budget; the final progress snapshot is comparative evidence only."
  elif grep -Eq "Temporal properties were violated|Invariant .* is violated" "$log"; then
    status="COUNTEREXAMPLE_OR_VIOLATION"
    reason="TLC emitted a counterexample or invariant violation; preserve and inspect the trace."
  else
    status="TOOL_OR_CONFIGURATION_ERROR"
    reason="TLC did not produce a recognized complete result, timeout, or model counterexample."
  fi

  local log_sha
  log_sha="$(sha256sum "$log" | awk '{print $1}')"
  python3 - "$result" "$name" "$config" "$status" "$reason" "$tlc_status" "$elapsed" "$log_sha" "$log" <<'PY'
import json, re, sys
(path, name, config, status, reason, exit_code, elapsed, log_sha, log_path) = sys.argv[1:]
log = open(log_path, encoding="utf-8", errors="replace").read()
matches = re.findall(
    r"Progress\((\d+)\).*?: ([\d,]+) states generated.*?, ([\d,]+) distinct states found.*?, ([\d,]+) states left on queue",
    log
)
last = None
if matches:
    depth, generated, distinct, queued = matches[-1]
    last = {
        "depth": int(depth),
        "generated_states": int(generated.replace(",", "")),
        "distinct_states": int(distinct.replace(",", "")),
        "queued_states": int(queued.replace(",", ""))
    }
data = {
    "case": name,
    "config": config,
    "status": status,
    "reason": reason,
    "tlc_exit_status": int(exit_code),
    "wall_seconds": int(elapsed),
    "log_sha256": log_sha,
    "last_progress": last
}
with open(path, "w", encoding="utf-8") as f:
    json.dump(data, f, indent=2, sort_keys=True)
    f.write("\n")
print(f"{name}: {status}; wall={elapsed}s; progress={last}")
PY

  if [[ "$status" == "COUNTEREXAMPLE_OR_VIOLATION" || "$status" == "TOOL_OR_CONFIGURATION_ERROR" ]]; then
    return 1
  fi
  return 0
}

overall=0
run_case "a0_invariants" "A0ToA2A0InvariantsDiagnostic.cfg" || overall=1
run_case "a2_invariants" "A0ToA2A2InvariantsDiagnostic.cfg" || overall=1
run_case "refinement_only" "A0ToA2RefinementOnlyDiagnostic.cfg" || overall=1

python3 - "$OUT_DIR/diagnostic-summary.json" "$OUT_DIR" <<'PY'
import json, pathlib, sys
out = pathlib.Path(sys.argv[2])
cases = [json.loads(p.read_text()) for p in sorted(out.glob("*-result.json"))]
summary = {
    "classification": "DIAGNOSTIC_ONLY_NOT_PROOF_OR_ACCEPTANCE",
    "cases": cases,
    "interpretation": "Compare cost and progress only across these controlled configurations. A timeout is incomplete, not a pass. No individual case establishes A0-to-A2 refinement."
}
(out / "diagnostic-summary.json").write_text(json.dumps(summary, indent=2, sort_keys=True) + "\n")
PY

echo "DIAGNOSTIC_CLASSIFICATION=DIAGNOSTIC_ONLY_NOT_PROOF_OR_ACCEPTANCE"
echo "DIAGNOSTIC_SUMMARY=$OUT_DIR/diagnostic-summary.json"
exit "$overall"
