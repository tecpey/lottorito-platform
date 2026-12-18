#!/usr/bin/env bash
set -euo pipefail
ROOT="$(git rev-parse --show-toplevel)"
cd "$ROOT"
: "${TLA2TOOLS_JAR:?TLA2TOOLS_JAR must point to the pinned tla2tools.jar}"
EXPECTED_TLA_SHA256="936a262061c914694dfd669a543be24573c45d5aa0ff20a8b96b23d01e050e88"
EXPECTED_A0_BLOB="6aef3090e7a428c4e3bffa82a8ce9ebea1639a3a"
EXPECTED_CFG_BLOB=""

actual_tla_sha="$(sha256sum "$TLA2TOOLS_JAR" | awk '{print $1}')"
[[ "$actual_tla_sha" == "$EXPECTED_TLA_SHA256" ]] || {
  echo "TLA+ tools SHA mismatch: $actual_tla_sha" >&2; exit 1;
}
actual_a0_blob="$(git hash-object formal/G09M3WorkerLeaseGeneration.tla)"
[[ "$actual_a0_blob" == "$EXPECTED_A0_BLOB" ]] || {
  echo "A0 source blob drift: $actual_a0_blob" >&2; exit 1;
}
actual_cfg_blob="$(git hash-object formal/G09M3ProjectionGuardReduction.cfg)"
if [[ -n "$EXPECTED_CFG_BLOB" && "$actual_cfg_blob" != "$EXPECTED_CFG_BLOB" ]]; then
  echo "Guard config blob drift: $actual_cfg_blob" >&2; exit 1
fi

OUT_DIR="${TLC_OUT_DIR:-$ROOT/build/formal/g09-m3-projection-guard}"
mkdir -p "$OUT_DIR"
printf 'TLA2TOOLS_SHA256=%s\nA0_BLOB=%s\nCONFIG_BLOB=%s\n' \
  "$actual_tla_sha" "$actual_a0_blob" "$actual_cfg_blob" | tee "$OUT_DIR/manifest.txt"
java -XX:+UseParallelGC -Xmx1g -cp "$TLA2TOOLS_JAR" \
  tlc2.TLC -workers 1 -seed 1 -fp 0 \
  -config formal/G09M3ProjectionGuardReduction.cfg \
  formal/G09M3ProjectionGuardReduction.tla 2>&1 | tee "$OUT_DIR/tlc.log"
grep -Fq 'Model checking completed. No error has been found.' "$OUT_DIR/tlc.log"
grep -Fq '270 distinct states found' "$OUT_DIR/tlc.log"
echo "EXPECTED_GUARD_REDUCTION_EQUIVALENCE_CONFIRMED"
