#!/usr/bin/env bash
set -euo pipefail

ROOT="$(git rev-parse --show-toplevel)"
cd "$ROOT"
: "${TLA2TOOLS_JAR:?TLA2TOOLS_JAR must point to the pinned tla2tools.jar}"
OUT_DIR="${TLC_OUT_DIR:-$ROOT/build/formal/g09-m3-a0-a1}"
EXPECTED_SHA256="936a262061c914694dfd669a543be24573c45d5aa0ff20a8b96b23d01e050e88"
TIME_BUDGET_SECONDS="${TLC_TIME_BUDGET_SECONDS:-600}"
mkdir -p "$OUT_DIR"

actual_sha256="$(sha256sum "$TLA2TOOLS_JAR" | awk '{print $1}')"
if [[ "$actual_sha256" != "$EXPECTED_SHA256" ]]; then
  printf 'TLA2TOOLS SHA-256 mismatch: expected %s, got %s\n' "$EXPECTED_SHA256" "$actual_sha256" >&2
  exit 1
fi

{
  printf 'EXPERIMENT=A0_VS_A1_ONE_FACTOR_ACCEPTED_HISTORY_ABLATION\n'
  printf 'GIT_SHA=%s\n' "$(git rev-parse HEAD)"
  printf 'TIME_BUDGET_SECONDS_PER_VARIANT=%s\n' "$TIME_BUDGET_SECONDS"
  printf 'TLA2TOOLS_SHA256=%s\n' "$actual_sha256"
  printf 'TLA+ Tools pin: v1.7.4 (TLC 2.19)\n'
  java -version 2>&1
  sha256sum \
    formal/G09M3WorkerLeaseGeneration.tla \
    formal/G09M3WorkerLeaseGeneration.cfg \
    formal/A1WorkerLeaseGeneration.tla \
    formal/A1WorkerLeaseGeneration.cfg
} | tee "$OUT_DIR/experiment-manifest.txt"

summary="$OUT_DIR/summary.tsv"
printf 'variant\tmodel\tconfig\texit_status\toutcome\tlast_state_stats\tdepth\n' > "$summary"
hard_failure=0

run_case() {
  local variant="$1" model="$2" config="$3"
  local case_dir="$OUT_DIR/$variant"
  local meta="$case_dir/metadir"
  local log="$case_dir/tlc.log"
  local status=0 outcome stats depth

  mkdir -p "$case_dir"
  rm -rf "$meta"
  mkdir -p "$meta"

  printf '\n===== %s: %s / %s (budget=%ss) =====\n' "$variant" "$model" "$config" "$TIME_BUDGET_SECONDS"
  set +e
  timeout --signal=TERM --kill-after=30s "${TIME_BUDGET_SECONDS}s" \
    java -XX:+UseParallelGC -Xmx1g -cp "$TLA2TOOLS_JAR" \
      tlc2.TLC -workers 1 -seed 1 -fp 0 \
      -metadir "$meta" -config "$config" "$model" >"$log" 2>&1
  status=$?
  set -e

  cat "$log"
  stats="$(grep -E '[0-9]+ states generated, [0-9]+ distinct states found' "$log" | tail -1 || true)"
  depth="$(grep -F 'The depth of the complete state graph search is' "$log" | tail -1 || true)"

  if [[ "$status" -eq 0 ]] && grep -Fq 'Model checking completed. No error has been found.' "$log"; then
    outcome="COMPLETED_NO_INVARIANT_VIOLATION"
  elif [[ "$status" -eq 124 || "$status" -eq 137 ]]; then
    outcome="TIME_BUDGET_EXHAUSTED_INCOMPLETE_NOT_A_PASS"
  else
    outcome="FAILED_OR_COUNTEREXAMPLE_EXIT_$status"
    hard_failure=1
  fi

  printf '%s\t%s\t%s\t%s\t%s\t%s\t%s\n' \
    "$variant" "$model" "$config" "$status" "$outcome" "$stats" "$depth" >> "$summary"
  printf '%s_OUTCOME=%s\n%s_EXIT_STATUS=%s\n' "$variant" "$outcome" "$variant" "$status"
}

# Sequential execution keeps A0 and A1 on the same runner class and prevents
# concurrent TLC processes from competing for memory/CPU within this experiment.
run_case A0 formal/G09M3WorkerLeaseGeneration.tla formal/G09M3WorkerLeaseGeneration.cfg
run_case A1 formal/A1WorkerLeaseGeneration.tla formal/A1WorkerLeaseGeneration.cfg

printf '\n===== A0/A1 paired diagnostic summary =====\n'
cat "$summary"
if [[ "$hard_failure" -ne 0 ]]; then
  exit 1
fi
