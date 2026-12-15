#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
FORMAL_DIR="$ROOT/formal"
OUT_DIR="${TLC_OUT_DIR:?TLC_OUT_DIR is required}"
JAR="${TLA2TOOLS_JAR:?TLA2TOOLS_JAR is required}"
CASE="${1:?case: a0|a2|refinement}"
REPEAT="${2:?repeat number is required}"
MODE="${3:?mode: benchmark|profile}"
TIMEOUT_SECONDS="${TLC_TIMEOUT_SECONDS:-180}"
WORKERS="${TLC_WORKERS:-4}"
HEAP="${TLC_HEAP:-1g}"
COVERAGE_MINUTES="${TLC_COVERAGE_MINUTES:-2}"

EXPECTED_JAR_SHA="936a262061c914694dfd669a543be24573c45d5aa0ff20a8b96b23d01e050e88"
EXPECTED_A0_BLOB_SHA="6aef3090e7a428c4e3bffa82a8ce9ebea1639a3a"
EXPECTED_A2_BLOB_SHA="20144f914f725c4e40bd40d7e353604f9fa5a38d"
EXPECTED_WRAPPER_BLOB_SHA="ea14db8316a07203a81059d927f971c939fd4c22"

case "$CASE" in
  a0) CONFIG="A0ToA2A0InvariantsDiagnostic.cfg" ;;
  a2) CONFIG="A0ToA2A2InvariantsDiagnostic.cfg" ;;
  refinement) CONFIG="A0ToA2RefinementOnlyDiagnostic.cfg" ;;
  *) echo "Unknown case: $CASE" >&2; exit 2 ;;
esac
[[ "$MODE" == "benchmark" || "$MODE" == "profile" ]] || { echo "Unknown mode: $MODE" >&2; exit 2; }

mkdir -p "$OUT_DIR"
cd "$ROOT"

jar_sha="$(sha256sum "$JAR" | awk '{print $1}')"
a0_blob="$(git hash-object "$FORMAL_DIR/G09M3WorkerLeaseGeneration.tla")"
a2_blob="$(git hash-object "$FORMAL_DIR/A2WorkerLeaseGeneration.tla")"
wrapper_blob="$(git hash-object "$FORMAL_DIR/A0ToA2Refinement.tla")"
config_blob="$(git hash-object "$FORMAL_DIR/$CONFIG")"
config_sha="$(sha256sum "$FORMAL_DIR/$CONFIG" | awk '{print $1}')"
runner_blob="$(git hash-object "$ROOT/scripts/formal/run_g09_m3_a0_a2_benchmark_v2.sh")"
workflow_blob="$(git hash-object "$ROOT/.github/workflows/formal-g09-m3-a0-a2-benchmark-v2.yml")"

[[ "$jar_sha" == "$EXPECTED_JAR_SHA" ]] || { echo "TLA+ JAR SHA mismatch" >&2; exit 2; }
[[ "$a0_blob" == "$EXPECTED_A0_BLOB_SHA" ]] || { echo "A0 source blob SHA mismatch" >&2; exit 2; }
[[ "$a2_blob" == "$EXPECTED_A2_BLOB_SHA" ]] || { echo "A2 source blob SHA mismatch" >&2; exit 2; }
[[ "$wrapper_blob" == "$EXPECTED_WRAPPER_BLOB_SHA" ]] || { echo "Refinement wrapper blob SHA mismatch" >&2; exit 2; }

java_version="$(java -version 2>&1 | head -n 1)"
os_release="$(. /etc/os-release && printf '%s %s' "$NAME" "$VERSION_ID")"
cpu_model="$(lscpu | awk -F: '/Model name/ {sub(/^[ \t]+/, "", $2); print $2; exit}')"
logical_cpus="$(getconf _NPROCESSORS_ONLN)"
memory_bytes="$(awk '/MemTotal/ {print $2 * 1024}' /proc/meminfo)"
checkout_sha="$(git rev-parse HEAD)"
started_utc="$(date -u +%Y-%m-%dT%H:%M:%SZ)"

python3 - "$OUT_DIR/manifest.json" "$CASE" "$REPEAT" "$MODE" "$CONFIG" "$config_blob" "$config_sha" "$checkout_sha" "$a0_blob" "$a2_blob" "$wrapper_blob" "$runner_blob" "$workflow_blob" "$jar_sha" "$java_version" "$os_release" "$cpu_model" "$logical_cpus" "$memory_bytes" "$TIMEOUT_SECONDS" "$WORKERS" "$HEAP" "$COVERAGE_MINUTES" "$started_utc" <<'PY'
import json, os, platform, sys
try:
  with open(os.environ.get('GITHUB_EVENT_PATH', ''), encoding='utf-8') as event_file:
    event_payload = json.load(event_file)
except (OSError, ValueError):
  event_payload = {}
pull_request = event_payload.get('pull_request') or {}
(path, case, repeat, mode, config, config_blob, config_sha, checkout,
 a0, a2, wrapper, runner, workflow, jar, java, os_release, cpu, cpus,
 memory, timeout, workers, heap, coverage, started) = sys.argv[1:]
data = {
  "experiment": "G09_M3_A0_A2_BENCHMARK_V2",
  "classification": "DIAGNOSTIC_ONLY_NOT_PROOF_OR_ACCEPTANCE",
  "case": case,
  "repeat": int(repeat),
  "mode": mode,
  "checkout_sha": checkout,
  "github": {
    "repository": os.getenv("GITHUB_REPOSITORY"),
    "run_id": os.getenv("GITHUB_RUN_ID"),
    "run_attempt": os.getenv("GITHUB_RUN_ATTEMPT"),
    "event_name": os.getenv("GITHUB_EVENT_NAME"),
    "ref": os.getenv("GITHUB_REF"),
    "head_ref": os.getenv("GITHUB_HEAD_REF"),
    "base_ref": os.getenv("GITHUB_BASE_REF"),
    "sha": os.getenv("GITHUB_SHA"),
    "runner_name": os.getenv("RUNNER_NAME"),
    "runner_os": os.getenv("RUNNER_OS"),
    "runner_arch": os.getenv("RUNNER_ARCH"),
    "image_os": os.getenv("ImageOS"),
    "image_version": os.getenv("ImageVersion"),
    "kernel_platform": platform.platform(),
    "event_before_sha": event_payload.get("before"),
    "event_after_sha": event_payload.get("after"),
    "pull_request_number": pull_request.get("number"),
    "pull_request_head_sha": (pull_request.get("head") or {}).get("sha"),
    "pull_request_base_sha": (pull_request.get("base") or {}).get("sha")
  },
  "source": {
    "a0_git_blob_sha": a0,
    "a2_git_blob_sha": a2,
    "refinement_wrapper_git_blob_sha": wrapper,
    "runner_git_blob_sha": runner,
    "workflow_git_blob_sha": workflow,
    "config": config,
    "config_git_blob_sha": config_blob,
    "config_sha256": config_sha,
    "tla_tools_jar_sha256": jar
  },
  "environment": {
    "java_version": java,
    "os_release": os_release,
    "cpu_model": cpu,
    "logical_cpus": int(cpus),
    "memory_total_bytes": int(memory)
  },
  "model": {
    "Workers": ["W0", "W1"],
    "LeaseDuration": 2,
    "Mutation": "none",
    "symmetry": "WorkerPermutations",
    "seed": 1,
    "fingerprint": 0
  },
  "resources": {
    "timeout_seconds": int(timeout),
    "workers": int(workers),
    "heap": heap,
    "coverage_interval_minutes": int(coverage) if mode == "profile" else None,
    "profiling_enabled": mode == "profile"
  },
  "started_utc": started
}
with open(path, "w", encoding="utf-8") as f:
  json.dump(data, f, indent=2, sort_keys=True)
  f.write("\n")
PY

tlc_args=(-workers "$WORKERS" -seed 1 -fp 0 -metadir "$RUNNER_TEMP/tlc-metadir-$CASE-$MODE-$REPEAT" -config "$CONFIG")
if [[ "$MODE" == "profile" ]]; then
  tlc_args+=(-coverage "$COVERAGE_MINUTES")
fi

set +e
python3 - "$OUT_DIR/run.log" "$OUT_DIR/resources.txt" "$TIMEOUT_SECONDS" "$JAR" "$FORMAL_DIR" "$CONFIG" "$MODE" "$WORKERS" "$HEAP" "$RUNNER_TEMP/tlc-metadir-$CASE-$MODE-$REPEAT" "$COVERAGE_MINUTES" <<'PY'
import os, resource, signal, subprocess, sys, time
(log_path, resource_path, timeout, jar, formal_dir, config, mode,
 workers, heap, metadir, coverage) = sys.argv[1:]
cmd = ["java", "-XX:+UseParallelGC", f"-Xmx{heap}", "-cp", jar, "tlc2.TLC",
       "-workers", workers, "-seed", "1", "-fp", "0",
       "-metadir", metadir, "-config", config]
if mode == "profile":
    cmd += ["-coverage", coverage]
cmd += ["A0ToA2Refinement.tla"]
start = time.monotonic_ns()
timed_out = False
with open(log_path, "w", encoding="utf-8") as log:
    p = subprocess.Popen(cmd, cwd=formal_dir, stdout=log, stderr=subprocess.STDOUT,
                         start_new_session=True)
    try:
        process_rc = p.wait(timeout=float(timeout))
    except subprocess.TimeoutExpired:
        timed_out = True
        try:
            os.killpg(p.pid, signal.SIGINT)
        except ProcessLookupError:
            pass
        try:
            process_rc = p.wait(timeout=30)
        except subprocess.TimeoutExpired:
            try:
                os.killpg(p.pid, signal.SIGKILL)
            except ProcessLookupError:
                pass
            process_rc = p.wait()
elapsed_ns = time.monotonic_ns() - start
usage = resource.getrusage(resource.RUSAGE_CHILDREN)
wrapper_rc = 124 if timed_out else process_rc
with open(resource_path, "w", encoding="utf-8") as f:
    f.write(f"wall_seconds_monotonic={elapsed_ns / 1_000_000_000:.6f}\\n")
    f.write(f"user_cpu_seconds={usage.ru_utime:.6f}\\n")
    f.write(f"system_cpu_seconds={usage.ru_stime:.6f}\\n")
    f.write(f"max_rss_kb={usage.ru_maxrss}\\n")
    f.write(f"timeout_triggered={str(timed_out).lower()}\\n")
    f.write(f"process_exit_status={process_rc}\\n")
    f.write(f"wrapper_exit_status={wrapper_rc}\\n")
sys.exit(wrapper_rc if wrapper_rc >= 0 else 1)
PYtlc_status=$?
set -e

python3 - "$OUT_DIR/result.json" "$OUT_DIR/manifest.json" "$OUT_DIR/run.log" "$OUT_DIR/resources.txt" "$tlc_status" "$MODE" "$CASE" "$REPEAT" <<'PY'
import hashlib, json, pathlib, re, sys
(result_path, manifest_path, log_path, resource_path, rc, mode, case, repeat) = sys.argv[1:]
log = pathlib.Path(log_path).read_text(encoding="utf-8", errors="replace")
resources = pathlib.Path(resource_path).read_text(encoding="utf-8", errors="replace") if pathlib.Path(resource_path).exists() else ""
def metric(name, cast=float):
    m = re.search(rf"^{re.escape(name)}=([0-9.]+)$", resources, re.M)
    return cast(m.group(1)) if m else None
progress = re.findall(
  r"Progress\((\d+)\).*?:\s*([\d,]+) states generated,\s*([\d,]+) distinct states found,\s*([\d,]+) states left on queue",
  log
)
last = None
if progress:
  depth, generated, distinct, queued = progress[-1]
  last = {
    "depth": int(depth),
    "generated_states": int(generated.replace(",", "")),
    "distinct_states": int(distinct.replace(",", "")),
    "queued_states": int(queued.replace(",", ""))
  }
complete = "Model checking completed. No error has been found." in log
violation = bool(re.search(r"Invariant .* is violated|Temporal properties were violated|Error: The invariant", log))
if int(rc) == 0 and complete:
  status = "COMPLETE_NO_VIOLATION_DIAGNOSTIC_ONLY"
elif violation:
  status = "COUNTEREXAMPLE_OR_VIOLATION"
elif int(rc) in (124, 130, 137) or metric("timeout_triggered", lambda x: x == "true"):
  status = "TIME_BUDGET_EXHAUSTED_INCOMPLETE"
else:
  status = "TOOL_OR_CONFIGURATION_ERROR"
manifest = json.loads(pathlib.Path(manifest_path).read_text())
result = {
  "classification": "DIAGNOSTIC_ONLY_NOT_PROOF_OR_ACCEPTANCE",
  "case": case,
  "repeat": int(repeat),
  "mode": mode,
  "finished_utc": __import__("datetime").datetime.now(__import__("datetime").timezone.utc).isoformat(),
  "measurement_method": "Python time.monotonic_ns plus GNU time CPU and max-RSS metrics",
  "status": status,
  "tlc_exit_status": int(rc),
  "wall_seconds_monotonic": metric("wall_seconds_monotonic"),
  "user_cpu_seconds": metric("user_cpu_seconds"),
  "system_cpu_seconds": metric("system_cpu_seconds"),
  "process_exit_status": metric("process_exit_status", int),
  "timeout_triggered": metric("timeout_triggered", lambda x: x == "true"),
  "max_rss_kb": metric("max_rss_kb", int),
  "last_progress": last,
  "log_sha256": hashlib.sha256(pathlib.Path(log_path).read_bytes()).hexdigest(),
  "resource_file_sha256": hashlib.sha256(pathlib.Path(resource_path).read_bytes()).hexdigest(),
  "manifest_sha256": hashlib.sha256(pathlib.Path(manifest_path).read_bytes()).hexdigest()
}
pathlib.Path(result_path).write_text(json.dumps(result, indent=2, sort_keys=True) + "\n")
print(json.dumps(result, sort_keys=True))
if status in ("COUNTEREXAMPLE_OR_VIOLATION", "TOOL_OR_CONFIGURATION_ERROR"):
  sys.exit(1)
PY
