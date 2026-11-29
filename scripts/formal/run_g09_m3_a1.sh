#!/usr/bin/env bash
set -euo pipefail

ROOT="$(git rev-parse --show-toplevel)"
cd "$ROOT"
: "${TLA2TOOLS_JAR:?TLA2TOOLS_JAR must point to the pinned tla2tools.jar}"
OUT_DIR="${TLC_OUT_DIR:-$ROOT/build/formal/g09-m3-a1}"
MODEL="formal/A1WorkerLeaseGeneration.tla"
CONFIG="formal/A1WorkerLeaseGeneration.cfg"
EXPECTED_SHA256="936a262061c914694dfd669a543be24573c45d5aa0ff20a8b96b23d01e050e88"
TIME_BUDGET_SECONDS="${TLC_TIME_BUDGET_SECONDS:-600}"

mkdir -p "$OUT_DIR"
actual_sha256="$(sha256sum "$TLA2TOOLS_JAR" | awk '{print $1}')"
if [[ "$actual_sha256" != "$EXPECTED_SHA256" ]]; then
  printf 'TLA2TOOLS SHA-256 mismatch: expected %s, got %s\n' "$EXPECTED_SHA256" "$actual_sha256" >&2
  exit 1
fi

{
  printf 'EXPERIMENT=A1_ACCEPTED_HISTORY_COMPACTION\n'
  printf 'GIT_SHA=%s\n' "$(git rev-parse HEAD)"
  printf 'MODEL=%s\nCONFIG=%s\n' "$MODEL" "$CONFIG"
  printf 'TIME_BUDGET_SECONDS=%s\n' "$TIME_BUDGET_SECONDS"
  printf 'TLA2TOOLS_SHA256=%s\n' "$actual_sha256"
  printf 'TLA+ Tools pin: v1.7.4 (TLC 2.19)\n'
  java -version 2>&1
  sha256sum "$MODEL" "$CONFIG"
} | tee "$OUT_DIR/experiment-manifest.txt"

meta="$OUT_DIR/metadir-a1"
log="$OUT_DIR/a1-tlc.log"
rm -rf "$meta"
mkdir -p "$meta"

set +e
timeout --signal=TERM --kill-after=30s "${TIME_BUDGET_SECONDS}s" \
  java -XX:+UseParallelGC -Xmx1g -cp "$TLA2TOOLS_JAR" \
    tlc2.TLC -workers 1 -seed 1 -fp 0 \
    -metadir "$meta" -config "$CONFIG" "$MODEL" >"$log" 2>&1
status=$?
set -e

cat "$log"
if [[ "$status" -eq 0 ]] && grep -Fq 'Model checking completed. No error has been found.' "$log"; then
  outcome="COMPLETED_NO_INVARIANT_VIOLATION"
elif [[ "$status" -eq 124 || "$status" -eq 137 ]]; then
  outcome="TIME_BUDGET_EXHAUSTED_INCOMPLETE_NOT_A_PASS"
else
  outcome="FAILED_OR_COUNTEREXAMPLE_EXIT_$status"
fi
printf 'A1_OUTCOME=%s\nA1_EXIT_STATUS=%s\n' "$outcome" "$status" | tee "$OUT_DIR/outcome.txt"

if [[ "$outcome" == FAILED_OR_COUNTEREXAMPLE_EXIT_* ]]; then
  exit "$status"
fi
