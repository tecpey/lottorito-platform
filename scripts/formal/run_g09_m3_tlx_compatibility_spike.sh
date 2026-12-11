#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
FORMAL_DIR="$ROOT/formal"
OUT_DIR="${TLX_OUT_DIR:-$ROOT/build/formal/g09-m3-tlx-compatibility}"
METADIR_ROOT="${TLX_METADIR_ROOT:-${RUNNER_TEMP:-${TMPDIR:-/tmp}}/g09-m3-tlx-compatibility-metadir}"
TIMEOUT_SECONDS="${TLX_TIMEOUT_SECONDS:-1800}"
NEGATIVE_TIMEOUT_SECONDS="${TLX_NEGATIVE_TIMEOUT_SECONDS:-180}"
WORKERS="${TLX_WORKERS:-4}"
COVERAGE_MINUTES=5

mkdir -p "$OUT_DIR" "$METADIR_ROOT"
for file in A0ToA2Refinement.tla A0ToA2Refinement.cfg A0ToA2HeartbeatGenerationNegative.cfg G09M3WorkerLeaseGeneration.tla A2WorkerLeaseGeneration.tla; do
  cp "$FORMAL_DIR/$file" "$OUT_DIR/"
done

checkout_sha="$(git -C "$ROOT" rev-parse HEAD)"
tlx_version="$(tlx --version 2>&1 | head -n 1 || true)"
tlx_path="$(command -v tlx)"
tlx_sha256="$(sha256sum "$tlx_path" | awk '{print $1}')"
runner_blob_sha="$(git -C "$ROOT" hash-object "$ROOT/scripts/formal/run_g09_m3_tlx_compatibility_spike.sh")"
workflow_blob_sha="$(git -C "$ROOT" hash-object "$ROOT/.github/workflows/formal-g09-m3-tlx-compatibility-spike.yml")"
wrapper_blob_sha="$(git -C "$ROOT" hash-object "$FORMAL_DIR/A0ToA2Refinement.tla")"
a0_blob_sha="$(git -C "$ROOT" hash-object "$FORMAL_DIR/G09M3WorkerLeaseGeneration.tla")"
a2_blob_sha="$(git -C "$ROOT" hash-object "$FORMAL_DIR/A2WorkerLeaseGeneration.tla")"
cfg_blob_sha="$(git -C "$ROOT" hash-object "$FORMAL_DIR/A0ToA2Refinement.cfg")"
negative_cfg_blob_sha="$(git -C "$ROOT" hash-object "$FORMAL_DIR/A0ToA2HeartbeatGenerationNegative.cfg")"

NEGATIVE_LOG="$OUT_DIR/heartbeat-generation-negative.log"
set +e
(
  cd "$FORMAL_DIR"
  timeout --signal=INT --kill-after=15s "${NEGATIVE_TIMEOUT_SECONDS}s" \
    tlx check A0ToA2Refinement.tla \
      -config A0ToA2HeartbeatGenerationNegative.cfg \
      -tlc -workers 1 -seed 1 -fp 0 \
      -metadir "$METADIR_ROOT/negative" \
      -stats "json=$OUT_DIR/negative-stats.json"
) >"$NEGATIVE_LOG" 2>&1
negative_status=$?
set -e
negative_log_sha="$(sha256sum "$NEGATIVE_LOG" | awk '{print $1}')"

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
else
  negative_outcome="NEGATIVE_CONTROL_NOT_CONFIRMED"
fi

python3 - "$OUT_DIR/negative-control-result.json" "$negative_outcome" "$negative_status" "$negative_log_sha" <<'PY'
import json, sys
path, status, code, log_sha = sys.argv[1:]
with open(path, "w", encoding="utf-8") as f:
    json.dump({
        "status": status,
        "tlx_exit_status": int(code),
        "mutation": "heartbeat_generation",
        "expected_invariant": "A0ToA2MappingWellDefined",
        "required_trace_action": "ApplyProtectedTransition",
        "log_sha256": log_sha,
    }, f, indent=2, sort_keys=True)
    f.write("\n")
PY

python3 - "$OUT_DIR/manifest.json" "$checkout_sha" "$tlx_version" "$tlx_path" "$tlx_sha256" "$runner_blob_sha" "$workflow_blob_sha" "$wrapper_blob_sha" "$a0_blob_sha" "$a2_blob_sha" "$cfg_blob_sha" "$negative_cfg_blob_sha" "$WORKERS" "$TIMEOUT_SECONDS" "$negative_outcome" "$negative_log_sha" <<'PY'
import json, sys
(path, checkout, version, binary, binary_sha, runner, workflow, wrapper,
 a0, a2, cfg, negative_cfg, workers, timeout, negative, negative_sha) = sys.argv[1:]
with open(path, "w", encoding="utf-8") as f:
    json.dump({
        "experiment": "G09_M3_A0_TO_A2_TLX_COMPATIBILITY_SPIKE",
        "status": "EXPERIMENTAL_NOT_A_PROOF",
        "checkout_sha": checkout,
        "tlx_version": version,
        "tlx_binary_path": binary,
        "tlx_binary_sha256": binary_sha,
        "tlx_mode": "-tlc",
        "mapping_direction": "A0 concrete -> A2 abstract",
        "baseline_mutation": "none",
        "workers": int(workers),
        "seed": 1,
        "fingerprint_seed": 0,
        "coverage_interval_minutes": 5,
        "timeout_seconds": int(timeout),
        "runner_git_blob_sha": runner,
        "workflow_git_blob_sha": workflow,
        "wrapper_git_blob_sha": wrapper,
        "a0_git_blob_sha": a0,
        "a2_git_blob_sha": a2,
        "baseline_config_git_blob_sha": cfg,
        "negative_config_git_blob_sha": negative_cfg,
        "negative_control": negative,
        "negative_log_sha256": negative_sha,
        "scope": "Finite bounded model-checking cross-check only; not an unbounded refinement proof or M3 closure.",
        "compatibility_note": "TLX v0.2.1 documents TLC compatibility against a newer TLC baseline; compare this run against the repository-pinned TLC 2.19 evidence before drawing compatibility conclusions."
    }, f, indent=2, sort_keys=True)
    f.write("\n")
PY

if [[ "$negative_outcome" != "EXPECTED_MAPPING_VIOLATION" ]]; then
  echo "NEGATIVE_CONTROL_RESULT=$negative_outcome"
  tail -n 100 "$NEGATIVE_LOG"
  exit 2
fi

LOG="$OUT_DIR/tlx.log"
set +e
(
  cd "$FORMAL_DIR"
  timeout --signal=INT --kill-after=30s "${TIMEOUT_SECONDS}s" \
    tlx check A0ToA2Refinement.tla \
      -config A0ToA2Refinement.cfg \
      -tlc -workers "$WORKERS" -seed 1 -fp 0 \
      -coverage "$COVERAGE_MINUTES" \
      -metadir "$METADIR_ROOT/baseline" \
      -stats "json=$OUT_DIR/tlx-stats.json"
) >"$LOG" 2>&1
tlx_status=$?
set -e

if [[ "$tlx_status" -eq 0 ]] && grep -Fq "Model checking completed. No error has been found." "$LOG"; then
  outcome="TLX_FINITE_CHECK_PASS"
  exit_status=0
  reason="TLX completed the finite A0-to-A2 model check with no error in -tlc mode."
elif [[ "$tlx_status" -eq 124 || "$tlx_status" -eq 130 || "$tlx_status" -eq 137 ]]; then
  outcome="TIME_BUDGET_EXHAUSTED_INCOMPLETE_NOT_A_PASS"
  exit_status=1
  reason="TLX did not complete the finite model check within the configured time budget."
elif grep -Eq "Temporal properties were violated|Invariant .* is violated" "$LOG"; then
  outcome="FINITE_MODEL_COUNTEREXAMPLE"
  exit_status=1
  reason="TLX reported a finite counterexample; compare it with TLC and inspect the trace."
else
  outcome="INVALID_OR_INCOMPLETE"
  exit_status=2
  reason="TLX did not produce a recognized complete result or classified counterexample."
fi

log_sha="$(sha256sum "$LOG" | awk '{print $1}')"
python3 - "$OUT_DIR/final-result.json" "$outcome" "$tlx_status" "$reason" "$log_sha" <<'PY'
import json, sys
path, status, code, reason, log_sha = sys.argv[1:]
with open(path, "w", encoding="utf-8") as f:
    json.dump({
        "status": status,
        "tlx_exit_status": int(code),
        "reason": reason,
        "log_sha256": log_sha,
        "scope": "Finite bounded A0-to-A2 cross-check only; no unbounded proof or M3 closure."
    }, f, indent=2, sort_keys=True)
    f.write("\n")
PY

echo "NEGATIVE_CONTROL_RESULT=$negative_outcome"
echo "TLX_RESULT=$outcome"
echo "TLX_EXIT_STATUS=$tlx_status"
echo "TLX_LOG_SHA256=$log_sha"
tail -n 100 "$LOG"
exit "$exit_status"
