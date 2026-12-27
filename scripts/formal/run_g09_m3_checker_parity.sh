#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
FORMAL_DIR="$ROOT/formal"
OUT_DIR="${PARITY_OUT_DIR:-$ROOT/build/formal/g09-m3-checker-parity}"
METADIR_ROOT="${PARITY_METADIR_ROOT:-${RUNNER_TEMP:-${TMPDIR:-/tmp}}/g09-m3-checker-parity-metadir}"
TLX_TIMEOUT_SECONDS="${TLX_TIMEOUT_SECONDS:-1800}"
TLC_TIMEOUT_SECONDS="${TLC_TIMEOUT_SECONDS:-1800}"
NEGATIVE_TIMEOUT_SECONDS="${NEGATIVE_TIMEOUT_SECONDS:-180}"
SYMMETRY_TIMEOUT_SECONDS="${SYMMETRY_TIMEOUT_SECONDS:-300}"
TLC_JAR="${TLA2TOOLS_JAR:?TLA2TOOLS_JAR must point to the verified TLC oracle jar}"
TLX_BIN="${TLX_BIN:-$(command -v tlx)}"
EXPECTED_TLC_SHA="b490f45c1de08e4ff9753259a00338981b9cf464f01ca9e9cd5f19f33cf0bb92"
EXPECTED_TLC_REV="1813307068bbc5759a441df820f3f548948d6b7a"

mkdir -p "$OUT_DIR" "$METADIR_ROOT"
for file in A0ToA2Refinement.tla A0ToA2Refinement.cfg A0ToA2HeartbeatGenerationNegative.cfg G09M3WorkerLeaseGeneration.tla A2WorkerLeaseGeneration.tla; do
  cp "$FORMAL_DIR/$file" "$OUT_DIR/"
done

git_blob_sha() {
  local file="$1" size
  size="$(wc -c < "$file" | tr -d ' ')"
  { printf 'blob %s\0' "$size"; cat "$file"; } | sha1sum | awk '{print $1}'
}

tlc_sha="$(sha256sum "$TLC_JAR" | awk '{print $1}')"
if [[ "$tlc_sha" != "$EXPECTED_TLC_SHA" ]]; then
  echo "TLC oracle SHA-256 mismatch: expected $EXPECTED_TLC_SHA, got $tlc_sha" >&2
  exit 2
fi
manifest="$(unzip -p "$TLC_JAR" META-INF/MANIFEST.MF)"
if ! grep -Fq "X-Git-Revision: $EXPECTED_TLC_REV" <<<"$manifest"; then
  echo "TLC oracle manifest revision mismatch" >&2
  exit 2
fi
tlc_version="$(grep -m1 '^Implementation-Version:' <<<"$manifest" | sed 's/^[^:]*: *//')"
tlx_help="$("$TLX_BIN" check -h 2>&1)"
if [[ $? -ne 0 || -z "$tlx_help" ]]; then
  echo "TLX CLI help check failed" >&2
  exit 2
fi

checkout_sha="$(git -C "$ROOT" rev-parse HEAD)"
a0_blob="$(git_blob_sha "$FORMAL_DIR/G09M3WorkerLeaseGeneration.tla")"
a2_blob="$(git_blob_sha "$FORMAL_DIR/A2WorkerLeaseGeneration.tla")"
wrapper_blob="$(git_blob_sha "$FORMAL_DIR/A0ToA2Refinement.tla")"
cfg_blob="$(git_blob_sha "$FORMAL_DIR/A0ToA2Refinement.cfg")"
negative_cfg_blob="$(git_blob_sha "$FORMAL_DIR/A0ToA2HeartbeatGenerationNegative.cfg")"
runner_blob="$(git_blob_sha "$ROOT/scripts/formal/run_g09_m3_checker_parity.sh")"
workflow_blob="$(git_blob_sha "$ROOT/.github/workflows/formal-g09-m3-checker-parity.yml")"
java_version="$(java -version 2>&1 | head -n 1)"
tlx_binary_sha="$(sha256sum "$TLX_BIN" | awk '{print $1}')"

python3 - "$OUT_DIR/manifest.json" "$checkout_sha" "$tlc_version" "$tlc_sha" "$EXPECTED_TLC_REV" "$java_version" "$tlx_binary_sha" "$a0_blob" "$a2_blob" "$wrapper_blob" "$cfg_blob" "$negative_cfg_blob" "$runner_blob" "$workflow_blob" <<'PY'
import json, sys
(path, checkout, tlc_version, tlc_sha, tlc_rev, java, tlx_sha,
 a0, a2, wrapper, cfg, negative_cfg, runner, workflow) = sys.argv[1:]
with open(path, "w", encoding="utf-8") as f:
    json.dump({
        "experiment": "G09_M3_A0_TO_A2_TLC_TLX_PARITY",
        "status": "EXPERIMENTAL_NOT_A_PROOF",
        "checkout_sha": checkout,
        "tlx_binary_sha256": tlx_sha,
        "tlx_version_expected": "0.2.1",
        "tlx_mode": "-tlc",
        "tlc_version": tlc_version,
        "tlc_revision": tlc_rev,
        "tlc_jar_sha256": tlc_sha,
        "java_version": java,
        "workers": 1,
        "seed": 1,
        "tlc_fingerprint_seed": 0,
        "tlx_fingerprint_mode": "TLX fixed fp 0; -fp option intentionally omitted because unsupported",
        "coverage_interval_minutes": 5,
        "baseline_mutation": "none",
        "mapping_direction": "A0 concrete -> A2 abstract",
        "a0_git_blob_sha": a0,
        "a2_git_blob_sha": a2,
        "wrapper_git_blob_sha": wrapper,
        "baseline_config_git_blob_sha": cfg,
        "negative_config_git_blob_sha": negative_cfg,
        "runner_git_blob_sha": runner,
        "workflow_git_blob_sha": workflow,
        "scope": "Single-worker finite checker parity experiment only; not an unbounded refinement proof or M3 closure."
    }, f, indent=2, sort_keys=True)
    f.write("\n")
PY

run_negative() {
  local checker="$1" log="$2" status_file="$3"
  local rc
  set +e
  if [[ "$checker" == "tlx" ]]; then
    (
      cd "$FORMAL_DIR"
      timeout --signal=INT --kill-after=15s "${NEGATIVE_TIMEOUT_SECONDS}s" \
        "$TLX_BIN" check A0ToA2Refinement.tla -config A0ToA2HeartbeatGenerationNegative.cfg \
          -tlc -workers 1 -seed 1 -metadir "$METADIR_ROOT/tlx-negative"
    ) >"$log" 2>&1
  else
    (
      cd "$FORMAL_DIR"
      timeout --signal=INT --kill-after=15s "${NEGATIVE_TIMEOUT_SECONDS}s" \
        java -Xmx1g -cp "$TLC_JAR" tlc2.TLC -workers 1 -seed 1 -fp 0 \
          -metadir "$METADIR_ROOT/tlc-negative" \
          -config A0ToA2HeartbeatGenerationNegative.cfg A0ToA2Refinement.tla
    ) >"$log" 2>&1
  fi
  rc=$?
  set -e
  python3 - "$log" "$status_file" "$rc" <<'PY'
import json, re, sys
log_path, out_path, rc = sys.argv[1:]
log = open(log_path, encoding="utf-8", errors="replace").read()
marker = "Error: The behavior up to this point is:"
trace = log.split(marker, 1)[1] if marker in log else ""
actions = re.findall(r"^State \d+: <([^>]+)>", trace, flags=re.MULTILINE)
expected = "Error: Invariant A0ToA2MappingWellDefined is violated." in log
causal = any(re.match(r"ApplyProtectedTransition\b", action) for action in actions)
status = "EXPECTED_MAPPING_VIOLATION" if expected and causal else "NEGATIVE_CONTROL_NOT_CONFIRMED"
with open(out_path, "w", encoding="utf-8") as f:
    json.dump({"status": status, "exit_status": int(rc),
               "expected_invariant_violation": expected,
               "causal_action_in_trace": causal,
               "trace_actions": actions,
               "log_sha256": __import__("hashlib").sha256(open(log_path,"rb").read()).hexdigest()},
              f, indent=2, sort_keys=True)
    f.write("\n")
PY
}

run_negative tlx "$OUT_DIR/tlx-negative.log" "$OUT_DIR/tlx-negative-result.json"
run_negative tlc "$OUT_DIR/tlc-negative.log" "$OUT_DIR/tlc-negative-result.json"

# Bounded symmetry diagnostic. A clean bounded sample is not a proof.
set +e
(
  cd "$FORMAL_DIR"
  timeout --signal=INT --kill-after=15s "${SYMMETRY_TIMEOUT_SECONDS}s" \
    "$TLX_BIN" check A0ToA2Refinement.tla -config A0ToA2Refinement.cfg \
      -workers 1 -checksymmetry -symmetrystates 5000 -symmetrydepth 8
) >"$OUT_DIR/symmetry-diagnostic.log" 2>&1
symmetry_rc=$?
set -e
if [[ "$symmetry_rc" -eq 0 ]] && grep -Fq "No symmetry violation found within bounds" "$OUT_DIR/symmetry-diagnostic.log"; then
  symmetry_status="NO_VIOLATION_IN_BOUNDED_SAMPLE_NOT_A_PROOF"
elif [[ "$symmetry_rc" -eq 1 ]]; then
  symmetry_status="SYMMETRY_COUNTEREXAMPLE"
elif [[ "$symmetry_rc" -eq 124 || "$symmetry_rc" -eq 130 || "$symmetry_rc" -eq 137 ]]; then
  symmetry_status="SYMMETRY_DIAGNOSTIC_INCOMPLETE"
else
  symmetry_status="SYMMETRY_DIAGNOSTIC_UNCLASSIFIED"
fi

# Run both complete finite checks sequentially with identical model, CFG,
# one worker, seed and coverage interval. TLC's -fp 0 corresponds to TLX's
# fixed fp 0; TLX rejects the -fp option, so it is deliberately omitted there.
set +e
(
  cd "$FORMAL_DIR"
  timeout --signal=INT --kill-after=30s "${TLX_TIMEOUT_SECONDS}s" \
    "$TLX_BIN" check A0ToA2Refinement.tla -config A0ToA2Refinement.cfg \
      -tlc -workers 1 -seed 1 -coverage 5 \
      -metadir "$METADIR_ROOT/tlx-baseline" \
      -stats "json=$OUT_DIR/tlx-stats.json"
) >"$OUT_DIR/tlx-baseline.log" 2>&1
tlx_rc=$?
(
  cd "$FORMAL_DIR"
  timeout --signal=INT --kill-after=30s "${TLC_TIMEOUT_SECONDS}s" \
    java -XX:+UseParallelGC -Xmx1g -cp "$TLC_JAR" tlc2.TLC \
      -workers 1 -seed 1 -fp 0 -coverage 5 \
      -metadir "$METADIR_ROOT/tlc-baseline" \
      -config A0ToA2Refinement.cfg A0ToA2Refinement.tla
) >"$OUT_DIR/tlc-baseline.log" 2>&1
tlc_rc=$?
set -e

classify() {
  local tool="$1" rc="$2" log="$3"
  if [[ "$rc" -eq 0 ]] && grep -Fq "Model checking completed. No error has been found." "$log"; then
    echo "FINITE_CHECK_PASS"
  elif [[ "$rc" -eq 124 || "$rc" -eq 130 || "$rc" -eq 137 ]]; then
    echo "TIME_BUDGET_EXHAUSTED_INCOMPLETE_NOT_A_PASS"
  elif grep -Eq "Temporal properties were violated|Invariant .* is violated|Deadlock reached" "$log"; then
    echo "FINITE_COUNTEREXAMPLE"
  else
    echo "INVALID_OR_INCOMPLETE"
  fi
}
tlx_status="$(classify tlx "$tlx_rc" "$OUT_DIR/tlx-baseline.log")"
tlc_status="$(classify tlc "$tlc_rc" "$OUT_DIR/tlc-baseline.log")"
tlx_negative_status="$(python3 -c 'import json,sys;print(json.load(open(sys.argv[1]))["status"])' "$OUT_DIR/tlx-negative-result.json")"
tlc_negative_status="$(python3 -c 'import json,sys;print(json.load(open(sys.argv[1]))["status"])' "$OUT_DIR/tlc-negative-result.json")"
tlx_version_reported="$(head -n 1 "$OUT_DIR/tlx-baseline.log" | sed -n 's/^tlx version //p')"
if [[ "$tlx_version_reported" != "0.2.1" ]]; then
  tlx_status="INVALID_OR_INCOMPLETE"
fi
tlx_sha="$(sha256sum "$OUT_DIR/tlx-baseline.log" | awk '{print $1}')"
tlc_log_sha="$(sha256sum "$OUT_DIR/tlc-baseline.log" | awk '{print $1}')"

python3 - "$OUT_DIR/final-result.json" "$tlx_status" "$tlc_status" "$tlx_rc" "$tlc_rc" "$symmetry_status" "$tlx_sha" "$tlc_log_sha" "$tlx_negative_status" "$tlc_negative_status" "$tlx_version_reported" <<'PY'
import json, sys
(path, tlx, tlc, tlx_rc, tlc_rc, symmetry, tlx_sha, tlc_sha,
 tlx_negative, tlc_negative, tlx_version) = sys.argv[1:]
parity = "NOT_COMPARABLE_INCOMPLETE"
if (tlx == "FINITE_CHECK_PASS" and tlc == "FINITE_CHECK_PASS"
        and tlx_negative == "EXPECTED_MAPPING_VIOLATION"
        and tlc_negative == "EXPECTED_MAPPING_VIOLATION"
        and symmetry != "SYMMETRY_COUNTEREXAMPLE"):
    parity = "BOTH_FINITE_CHECKS_AND_NEGATIVE_CONTROLS_PASS_COMPARE_COUNTS_DEPTH_AND_ACTION_COVERAGE"
elif tlx == "FINITE_COUNTEREXAMPLE" or tlc == "FINITE_COUNTEREXAMPLE":
    parity = "COUNTEREXAMPLE_REQUIRES_SEMANTIC_TRIAGE"
elif tlx_negative != "EXPECTED_MAPPING_VIOLATION" or tlc_negative != "EXPECTED_MAPPING_VIOLATION" or symmetry == "SYMMETRY_COUNTEREXAMPLE":
    parity = "NEGATIVE_CONTROL_OR_SYMMETRY_GATE_FAILED"
with open(path, "w", encoding="utf-8") as f:
    json.dump({
        "tlx_status": tlx, "tlc_status": tlc,
        "tlx_version_reported": tlx_version,
        "tlx_negative_control": tlx_negative,
        "tlc_negative_control": tlc_negative,
        "tlx_exit_status": int(tlx_rc), "tlc_exit_status": int(tlc_rc),
        "symmetry_diagnostic": symmetry,
        "tlx_log_sha256": tlx_sha, "tlc_log_sha256": tlc_sha,
        "parity_status": parity,
        "scope": "Finite single-worker parity experiment only; no unbounded proof, no M3 closure."
    }, f, indent=2, sort_keys=True)
    f.write("\n")
PY

echo "TLX_NEGATIVE=$tlx_negative_status"
echo "TLC_NEGATIVE=$tlc_negative_status"
echo "TLX_VERSION=$tlx_version_reported"
echo "SYMMETRY_DIAGNOSTIC=$symmetry_status"
echo "TLX_BASELINE=$tlx_status"
echo "TLC_BASELINE=$tlc_status"
echo "PARITY_RESULT=$(python3 -c 'import json,sys;print(json.load(open(sys.argv[1]))["parity_status"])' "$OUT_DIR/final-result.json")"
tail -n 60 "$OUT_DIR/tlx-baseline.log"
tail -n 60 "$OUT_DIR/tlc-baseline.log"

[[ "$tlx_status" == "FINITE_CHECK_PASS" && "$tlc_status" == "FINITE_CHECK_PASS" \
   && "$tlx_negative_status" == "EXPECTED_MAPPING_VIOLATION" \
   && "$tlc_negative_status" == "EXPECTED_MAPPING_VIOLATION" \
   && "$symmetry_status" != "SYMMETRY_COUNTEREXAMPLE" ]]
