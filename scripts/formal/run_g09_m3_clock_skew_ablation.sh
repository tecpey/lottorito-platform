#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
FORMAL_DIR="$ROOT/formal"
OUT_DIR="${TLC_OUT_DIR:?TLC_OUT_DIR is required}"
JAR="${TLA2TOOLS_JAR:?TLA2TOOLS_JAR is required}"
TIMEOUT_SECONDS="${TLC_TIMEOUT_SECONDS:-180}"
WORKERS="${TLC_WORKERS:-4}"
HEAP="${TLC_HEAP:-1g}"
EXPECTED_JAR_SHA="936a262061c914694dfd669a543be24573c45d5aa0ff20a8b96b23d01e050e88"
EXPECTED_A0_BLOB_SHA="6aef3090e7a428c4e3bffa82a8ce9ebea1639a3a"
EXPECTED_A2_BLOB_SHA="20144f914f725c4e40bd40d7e353604f9fa5a38d"
EXPECTED_WRAPPER_BLOB_SHA="ea14db8316a07203a81059d927f971c939fd4c22"

mkdir -p "$OUT_DIR"
cd "$ROOT"

git_blob() { git hash-object "$1"; }
jar_sha="$(sha256sum "$JAR" | awk '{print $1}')"
a0_blob="$(git_blob "$FORMAL_DIR/G09M3WorkerLeaseGeneration.tla")"
a2_blob="$(git_blob "$FORMAL_DIR/A2WorkerLeaseGeneration.tla")"
wrapper_blob="$(git_blob "$FORMAL_DIR/A0ToA2Refinement.tla")"
ablation_blob="$(git_blob "$FORMAL_DIR/G09M3ClockSkewAblation.tla")"
runner_blob="$(git_blob "scripts/formal/run_g09_m3_clock_skew_ablation.sh")"
workflow_blob="$(git_blob ".github/workflows/formal-g09-m3-clock-skew-ablation.yml")"

[[ "$jar_sha" == "$EXPECTED_JAR_SHA" ]] || { echo "Pinned TLC JAR hash mismatch" >&2; exit 2; }
[[ "$a0_blob" == "$EXPECTED_A0_BLOB_SHA" ]] || { echo "Canonical A0 source changed" >&2; exit 2; }
[[ "$a2_blob" == "$EXPECTED_A2_BLOB_SHA" ]] || { echo "Canonical A2 source changed" >&2; exit 2; }
[[ "$wrapper_blob" == "$EXPECTED_WRAPPER_BLOB_SHA" ]] || { echo "Canonical refinement wrapper changed" >&2; exit 2; }

declare -A CONFIGS=(
  [a0_canonical]="A0ToA2A0InvariantsDiagnostic.cfg"
  [a0_ablated]="G09M3ClockSkewAblatedA0.cfg"
  [a2_canonical]="A0ToA2A2InvariantsDiagnostic.cfg"
  [a2_ablated]="G09M3ClockSkewAblatedA2.cfg"
  [refinement_canonical]="A0ToA2RefinementOnlyDiagnostic.cfg"
  [refinement_ablated]="G09M3ClockSkewAblatedRefinement.cfg"
)
for config in "${CONFIGS[@]}"; do
  [[ -f "$FORMAL_DIR/$config" ]] || { echo "Missing config: $config" >&2; exit 2; }
done

java_version="$(java -version 2>&1 | head -n 1)"
os_release="$(. /etc/os-release && printf '%s %s' "$NAME" "$VERSION_ID")"
cpu_model="$(lscpu | awk -F: '/Model name/ {sub(/^[ \t]+/, "", $2); print $2; exit}')"
logical_cpus="$(getconf _NPROCESSORS_ONLN)"
memory_bytes="$(awk '/MemTotal/ {print $2 * 1024}' /proc/meminfo)"
checkout_sha="$(git rev-parse HEAD)"
started_utc="$(date -u +%Y-%m-%dT%H:%M:%SZ)"

python3 - "$OUT_DIR/manifest.json" "$checkout_sha" "$a0_blob" "$a2_blob" "$wrapper_blob" "$ablation_blob" "$jar_sha" "$java_version" "$os_release" "$cpu_model" "$logical_cpus" "$memory_bytes" "$TIMEOUT_SECONDS" "$WORKERS" "$HEAP" "$runner_blob" "$workflow_blob" "$started_utc" <<'PY'
import hashlib, json, os, pathlib, platform, subprocess, sys
(path, checkout, a0, a2, wrapper, ablation, jar, java, os_release, cpu, cpus, memory, timeout, workers, heap, runner, workflow, started) = sys.argv[1:]
root = pathlib.Path.cwd()
configs = [
 "A0ToA2A0InvariantsDiagnostic.cfg", "G09M3ClockSkewAblatedA0.cfg",
 "A0ToA2A2InvariantsDiagnostic.cfg", "G09M3ClockSkewAblatedA2.cfg",
 "A0ToA2RefinementOnlyDiagnostic.cfg", "G09M3ClockSkewAblatedRefinement.cfg"
]
def digest(p):
    b = (root / p).read_bytes()
    return {"git_blob_sha": subprocess.check_output(["git","hash-object",p],text=True).strip(),
            "sha256": hashlib.sha256(b).hexdigest()}
try:
    event = json.loads(pathlib.Path(os.environ["GITHUB_EVENT_PATH"]).read_text())
except (KeyError, OSError, ValueError):
    event = {}
pr = event.get("pull_request") or {}
data = {
 "experiment": "G09_M3_CLOCK_SKEW_ABLATION_SCREENING_V1",
 "classification": "DIAGNOSTIC_ONLY_NOT_PROOF_OR_ACCEPTANCE",
 "checkout_sha": checkout, "started_utc": started,
 "github": {
  "repository": os.getenv("GITHUB_REPOSITORY"), "run_id": os.getenv("GITHUB_RUN_ID"),
  "run_attempt": os.getenv("GITHUB_RUN_ATTEMPT"), "event_name": os.getenv("GITHUB_EVENT_NAME"),
  "ref": os.getenv("GITHUB_REF"), "sha": os.getenv("GITHUB_SHA"),
  "pr_number": pr.get("number"), "pr_head_sha": (pr.get("head") or {}).get("sha"),
  "pr_base_sha": (pr.get("base") or {}).get("sha"),
  "runner_name": os.getenv("RUNNER_NAME"), "runner_os": os.getenv("RUNNER_OS"),
  "runner_arch": os.getenv("RUNNER_ARCH"), "image_os": os.getenv("ImageOS"),
  "image_version": os.getenv("ImageVersion"), "kernel_platform": platform.platform()
 },
 "source": {"a0_git_blob_sha": a0, "a2_git_blob_sha": a2,
  "refinement_wrapper_git_blob_sha": wrapper, "ablation_wrapper_git_blob_sha": ablation,
   "runner_script_git_blob_sha": runner, "workflow_git_blob_sha": workflow,
  "tla_tools_jar_sha256": jar,
  "configs": {p: digest("formal/"+p) for p in configs}},
 "environment": {"java_version": java, "os_release": os_release, "cpu_model": cpu,
  "logical_cpus": int(cpus), "memory_total_bytes": int(memory)},
 "model": {"Workers":["W0","W1"],"LeaseDuration":2,"Mutation":"none",
  "symmetry":"WorkerPermutations","seed":1,"fingerprint":0},
 "resources": {"timeout_seconds_per_case":int(timeout),"workers":int(workers),"heap":heap,
  "profiler_enabled":False,"pairing":"same-runner-sequential","sample_classification":"SCREENING_ONLY"}
}
pathlib.Path(path).write_text(json.dumps(data,indent=2,sort_keys=True)+"\n")
PY

run_one() {
  local case_name="$1" variant="$2" config="$3" module="$4"
  local stem="${case_name}-${variant}"
  local log="$OUT_DIR/$stem.log" result="$OUT_DIR/$stem-result.json"
  local metadir="$RUNNER_TEMP/tlc-clock-skew-$stem"
  local rc=0

  set +e
  python3 - "$log" "$OUT_DIR/$stem-resource.json" "$TIMEOUT_SECONDS" "$JAR" "$FORMAL_DIR" "$config" "$module" "$WORKERS" "$HEAP" "$metadir" <<'PY'
import json, os, pathlib, signal, subprocess, sys, time
log_path, resource_path, timeout, jar, formal_dir, config, module, workers, heap, metadir = sys.argv[1:]
cmd = ["java","-XX:+UseParallelGC",f"-Xmx{heap}","-cp",jar,"tlc2.TLC",
       "-workers",workers,"-seed","1","-fp","0","-metadir",metadir,
       "-config",config,module]
start = time.monotonic_ns()
timed_out = False
with open(log_path,"w",encoding="utf-8") as log:
    p = subprocess.Popen(cmd,cwd=formal_dir,stdout=log,stderr=subprocess.STDOUT,start_new_session=True)
    try:
        process_rc = p.wait(timeout=float(timeout))
    except subprocess.TimeoutExpired:
        timed_out = True
        try: os.killpg(p.pid,signal.SIGINT)
        except ProcessLookupError: pass
        try: process_rc = p.wait(timeout=30)
        except subprocess.TimeoutExpired:
            try: os.killpg(p.pid,signal.SIGKILL)
            except ProcessLookupError: pass
            process_rc = p.wait()
elapsed = (time.monotonic_ns()-start)/1_000_000_000
pathlib.Path(resource_path).write_text(json.dumps({
 "wall_seconds_monotonic":round(elapsed,6),"timeout_triggered":timed_out,
 "process_exit_status":process_rc,"wrapper_exit_status":124 if timed_out else process_rc
},indent=2,sort_keys=True)+"\n")
sys.exit(124 if timed_out else (process_rc if process_rc >= 0 else 1))
PY
  rc=$?
  set -e

  python3 - "$result" "$OUT_DIR/manifest.json" "$log" "$OUT_DIR/$stem-resource.json" "$rc" "$case_name" "$variant" "$config" "$stem" <<'PY'
import datetime,hashlib,json,pathlib,re,sys
result_path,manifest_path,log_path,resource_path,rc,case_name,variant,config,stem=sys.argv[1:]
log=pathlib.Path(log_path).read_text(encoding="utf-8",errors="replace")
resource=json.loads(pathlib.Path(resource_path).read_text())
sys.path.insert(0,str(pathlib.Path.cwd()/"scripts"/"formal"))
from tlc_progress import parse_last_progress
complete="Model checking completed. No error has been found." in log
violation=bool(re.search(r"Invariant .* is violated|Temporal properties were violated|Error: The invariant",log))
if int(rc)==0 and complete: status="COMPLETE_NO_VIOLATION_DIAGNOSTIC_ONLY"
elif violation: status="COUNTEREXAMPLE_OR_VIOLATION"
elif resource["timeout_triggered"] or int(rc) in (124,130,137): status="TIME_BUDGET_EXHAUSTED_INCOMPLETE"
else: status="TOOL_OR_CONFIGURATION_ERROR"
data={"classification":"DIAGNOSTIC_ONLY_NOT_PROOF_OR_ACCEPTANCE","case":case_name,
 "variant":variant,"config":config,"status":status,"tlc_exit_status":int(rc),
 "finished_utc":datetime.datetime.now(datetime.timezone.utc).isoformat(),
 "wall_seconds_monotonic":resource["wall_seconds_monotonic"],
 "last_progress":parse_last_progress(log),
 "log_sha256":hashlib.sha256(pathlib.Path(log_path).read_bytes()).hexdigest(),
 "resource_sha256":hashlib.sha256(pathlib.Path(resource_path).read_bytes()).hexdigest(),
 "manifest_sha256":hashlib.sha256(pathlib.Path(manifest_path).read_bytes()).hexdigest()}
pathlib.Path(result_path).write_text(json.dumps(data,indent=2,sort_keys=True)+"\n")
print(json.dumps(data,sort_keys=True))
if status in ("COUNTEREXAMPLE_OR_VIOLATION","TOOL_OR_CONFIGURATION_ERROR"): sys.exit(1)
PY
}

overall=0
# Alternating pair order limits simple warm-cache/order bias. Each pair stays on this runner.
run_one a0 canonical "${CONFIGS[a0_canonical]}" A0ToA2Refinement.tla || overall=1
run_one a0 ablated "${CONFIGS[a0_ablated]}" G09M3ClockSkewAblation.tla || overall=1
run_one a2 ablated "${CONFIGS[a2_ablated]}" G09M3ClockSkewAblation.tla || overall=1
run_one a2 canonical "${CONFIGS[a2_canonical]}" A0ToA2Refinement.tla || overall=1
run_one refinement canonical "${CONFIGS[refinement_canonical]}" A0ToA2Refinement.tla || overall=1
run_one refinement ablated "${CONFIGS[refinement_ablated]}" G09M3ClockSkewAblation.tla || overall=1

python3 - "$OUT_DIR/summary.json" "$OUT_DIR" <<'PY'
import json,pathlib,sys
out=pathlib.Path(sys.argv[2])
results=[json.loads(p.read_text()) for p in sorted(out.glob("*-result.json"))]
summary={"classification":"DIAGNOSTIC_ONLY_NOT_PROOF_OR_ACCEPTANCE",
 "sample_classification":"ONE_PAIRED_SCREENING_SAMPLE_PER_FAMILY_NOT_BENCHMARK_OF_RECORD",
 "results":results,
 "interpretation":"Timeouts are incomplete and excluded from completion-time medians. One paired sample cannot establish statistical significance or a general speedup. Canonical and negative-control sources are not modified."}
(out/"summary.json").write_text(json.dumps(summary,indent=2,sort_keys=True)+"\n")
PY

echo "SCREENING_CLASSIFICATION=DIAGNOSTIC_ONLY_NOT_PROOF_OR_ACCEPTANCE"
echo "SCREENING_SUMMARY=$OUT_DIR/summary.json"
exit "$overall"
