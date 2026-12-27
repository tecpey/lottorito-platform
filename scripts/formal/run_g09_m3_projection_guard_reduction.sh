#!/usr/bin/env bash
set -euo pipefail
ROOT="$(git rev-parse --show-toplevel)"
cd "$ROOT"
: "${TLA2TOOLS_JAR:?TLA2TOOLS_JAR must point to the pinned tla2tools.jar}"
EXPECTED_TLA_SHA256="936a262061c914694dfd669a543be24573c45d5aa0ff20a8b96b23d01e050e88"
EXPECTED_A0_BLOB="6aef3090e7a428c4e3bffa82a8ce9ebea1639a3a"
EXPECTED_MODULE_BLOB="d49826b8ac61f8d69b234fc347eacdab4bee02ba"
EXPECTED_CFG_BLOB="c38258b4b8b00a1fc0f875d9cd40734dbf656780"

actual_tla_sha="$(sha256sum "$TLA2TOOLS_JAR" | awk '{print $1}')"
[[ "$actual_tla_sha" == "$EXPECTED_TLA_SHA256" ]] || {
  echo "TLA+ tools SHA mismatch: $actual_tla_sha" >&2; exit 1;
}
actual_a0_blob="$(git hash-object formal/G09M3WorkerLeaseGeneration.tla)"
[[ "$actual_a0_blob" == "$EXPECTED_A0_BLOB" ]] || {
  echo "A0 source blob drift: $actual_a0_blob" >&2; exit 1;
}
actual_module_blob="$(git hash-object formal/G09M3ProjectionGuardReduction.tla)"
[[ "$actual_module_blob" == "$EXPECTED_MODULE_BLOB" ]] || {
  echo "Guard module blob drift: $actual_module_blob" >&2; exit 1;
}
actual_cfg_blob="$(git hash-object formal/G09M3ProjectionGuardReduction.cfg)"
[[ "$actual_cfg_blob" == "$EXPECTED_CFG_BLOB" ]] || {
  echo "Guard config blob drift: $actual_cfg_blob" >&2; exit 1;
}
actual_workflow_blob="$(git hash-object .github/workflows/formal-g09-m3-projection-guard-reduction.yml)"

OUT_DIR="${TLC_OUT_DIR:-$ROOT/build/formal/g09-m3-projection-guard}"
mkdir -p "$OUT_DIR"
actual_runner_blob="$(git hash-object scripts/formal/run_g09_m3_projection_guard_reduction.sh)"
printf 'CHECKOUT_SHA=%s\nTLA2TOOLS_SHA256=%s\nA0_BLOB=%s\nMODULE_BLOB=%s\nCONFIG_BLOB=%s\nWORKFLOW_BLOB=%s\nRUNNER_BLOB=%s\n' \
  "$(git rev-parse HEAD)" "$actual_tla_sha" "$actual_a0_blob" "$actual_module_blob" \
  "$actual_cfg_blob" "$actual_workflow_blob" "$actual_runner_blob" | tee "$OUT_DIR/manifest.txt"
java -XX:+UseParallelGC -Xmx1g -cp "$TLA2TOOLS_JAR" \
  tlc2.TLC -workers 1 -seed 1 -fp 0 \
  -config formal/G09M3ProjectionGuardReduction.cfg \
  formal/G09M3ProjectionGuardReduction.tla 2>&1 | tee "$OUT_DIR/tlc.log"
grep -Fq 'Model checking completed. No error has been found.' "$OUT_DIR/tlc.log"
grep -Fq '270 distinct states found' "$OUT_DIR/tlc.log"
echo "EXPECTED_GUARD_REDUCTION_EQUIVALENCE_CONFIRMED"
