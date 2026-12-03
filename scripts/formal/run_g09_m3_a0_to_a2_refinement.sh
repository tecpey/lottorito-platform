#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
FORMAL_DIR="$ROOT/formal"
OUT_DIR="${TLC_OUT_DIR:-$ROOT/build/formal/g09-m3-a0-a2-refinement}"
JAR="${TLA2TOOLS_JAR:?TLA2TOOLS_JAR must point to pinned tla2tools.jar}"
TIMEOUT_SECONDS="${TLC_TIMEOUT_SECONDS:-1800}"
WORKERS="${TLC_WORKERS:-4}"
HEAP="${TLC_HEAP:-1g}"
EXPECTED_JAR_SHA="936a262061c914694dfd669a543be24573c45d5aa0ff20a8b96b23d01e050e88"
EXPECTED_A0_BLOB_SHA="6aef3090e7a428c4e3bffa82a8ce9ebea1639a3a"
EXPECTED_A2_BLOB_SHA="20144f914f725c4e40bd40d7e353604f9fa5a38d"

mkdir -p "$OUT_DIR"
cp "$FORMAL_DIR/A0ToA2Refinement.tla" "$OUT_DIR/"
cp "$FORMAL_DIR/A0ToA2Refinement.cfg" "$OUT_DIR/"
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

git_sha="$(git -C "$ROOT" rev-parse HEAD)"
java_version="$(java -version 2>&1 | head -n 1)"
cat > "$OUT_DIR/manifest.json" <<EOF
{
  "experiment": "G09_M3_A0_TO_A2_REFINEMENT",
  "git_sha": "$git_sha",
  "a0_git_blob_sha": "$actual_a0_blob_sha",
  "a2_git_blob_sha": "$actual_a2_blob_sha",
  "tla_tools_jar_sha256": "$actual_jar_sha",
  "java_version": "$java_version",
  "timeout_seconds": $TIMEOUT_SECONDS,
  "workers": $WORKERS,
  "heap": "$HEAP",
  "workers_symmetry": "WorkerPermutations",
  "mutation": "none",
  "mapping_direction": "A0 concrete -> A2 abstract"
}
EOF

LOG="$OUT_DIR/tlc.log"
set +e
(
  cd "$FORMAL_DIR"
  timeout --signal=INT --kill-after=30s "${TIMEOUT_SECONDS}s" \
    java "-Xmx${HEAP}" -cp "$JAR" tlc2.TLC \
      -workers "$WORKERS" -seed 1 -fp 0 \
      -metadir "$OUT_DIR/metadir" \
      -config A0ToA2Refinement.cfg A0ToA2Refinement.tla
) > "$LOG" 2>&1
tlc_status=$?
set -e

if grep -Fq "Model checking completed. No error has been found." "$LOG"; then
  outcome="REFINEMENT_PASS"
  exit_status=0
  reason="A0 behaviors satisfy the mapped A2 abstract specification within the declared finite model."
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
cat > "$OUT_DIR/final-result.json" <<EOF
{
  "status": "$outcome",
  "tlc_exit_status": $tlc_status,
  "reason": "$reason",
  "log_sha256": "$log_sha",
  "scope": "Finite bounded A0-to-A2 refinement check only; no unbounded proof or M3 closure."
}
EOF

echo "REFINEMENT_RESULT=$outcome"
echo "TLC_EXIT_STATUS=$tlc_status"
echo "TLC_LOG_SHA256=$log_sha"
tail -n 100 "$LOG"

exit "$exit_status"
