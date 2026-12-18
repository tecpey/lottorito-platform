#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
FORMAL_DIR="$ROOT/formal"
OUT_DIR="${VIEW_SANITY_OUT_DIR:?VIEW_SANITY_OUT_DIR is required}"
JAR="${TLA2TOOLS_JAR:?TLA2TOOLS_JAR is required}"
EXPECTED_JAR_SHA="936a262061c914694dfd669a543be24573c45d5aa0ff20a8b96b23d01e050e88"
MODULE="G09M3ViewAbstractionSanity.tla"

mkdir -p "$OUT_DIR"
cd "$ROOT"
jar_sha="$(sha256sum "$JAR" | awk '{print $1}')"
[[ "$jar_sha" == "$EXPECTED_JAR_SHA" ]] || { echo "Pinned TLC JAR hash mismatch" >&2; exit 2; }
module_blob="$(git hash-object "$FORMAL_DIR/$MODULE")"
runner_blob="$(git hash-object "scripts/formal/run_g09_m3_view_abstraction_sanity.sh")"
workflow_blob="$(git hash-object ".github/workflows/formal-g09-m3-view-abstraction-sanity.yml")"
started_utc="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
checkout_sha="$(git rev-parse HEAD)"

python3 - "$OUT_DIR/manifest.json" "$module_blob" "$runner_blob" "$workflow_blob" "$jar_sha" "$started_utc" "$checkout_sha" <<'PY'
import hashlib, json, pathlib, subprocess, sys
out, module, runner, workflow, jar, started, checkout = sys.argv[1:]
root=pathlib.Path.cwd()
names=["G09M3ViewSanityFull.cfg","G09M3ViewSanityView.cfg",
       "G09M3ViewSanityNonCongruentFull.cfg","G09M3ViewSanityNonCongruentView.cfg"]
def digest(name):
    p=root/"formal"/name; b=p.read_bytes()
    return {"git_blob_sha":subprocess.check_output(["git","hash-object",str(p)],text=True).strip(),
            "sha256":hashlib.sha256(b).hexdigest()}
data={"experiment":"G09_M3_TLC_VIEW_ABSTRACTION_SANITY_V1",
 "classification":"TOOL_SEMANTICS_SANITY_ONLY_NOT_PROTOCOL_PROOF",
 "checkout_sha":checkout,"started_utc":started,
 "source":{"module":module,"runner_script":runner,"workflow":workflow,"tla_tools_jar_sha256":jar},
 "configs":{n:digest(n) for n in names},
 "environment":{"java_version":subprocess.check_output(["java","-version"],stderr=subprocess.STDOUT,text=True).splitlines()[0],
                "os_release":pathlib.Path("/etc/os-release").read_text().splitlines()[0:3]},
 "expected":{"congruent_full":"COMPLETE_NO_VIOLATION","congruent_view":"COMPLETE_NO_VIOLATION",
             "noncongruent_full":"EXPECTED_INVARIANT_VIOLATION",
             "noncongruent_view":"EXPECTED_FALSE_NEGATIVE_DEMONSTRATION"}}
pathlib.Path(out).write_text(json.dumps(data,indent=2,sort_keys=True)+"\n")
PY

run_case() {
  local name="$1" config="$2" expectation="$3"
  local log="$OUT_DIR/$name.log" rc=0
  set +e
  (cd "$FORMAL_DIR" && java -XX:+UseParallelGC -Xmx1g -cp "$JAR" tlc2.TLC -workers 1 -seed 1 -fp 0 -config "$config" "$MODULE") >"$log" 2>&1
  rc=$?
  set -e
  case "$expectation" in
    no_error)
      [[ "$rc" -eq 0 ]] || { echo "$name: expected TLC success, got $rc" >&2; cat "$log"; return 1; }
      grep -q "Model checking completed. No error has been found." "$log" || { echo "$name: missing no-error marker" >&2; cat "$log"; return 1; }
      ;;
    violation)
      [[ "$rc" -ne 0 ]] || { echo "$name: expected invariant violation, got success" >&2; cat "$log"; return 1; }
      grep -q "Invariant VisibleBounded is violated" "$log" || { echo "$name: expected invariant counterexample not found" >&2; cat "$log"; return 1; }
      ;;
    *) echo "Unknown expectation: $expectation" >&2; return 2 ;;
  esac
  python3 - "$OUT_DIR/$name-result.json" "$OUT_DIR/manifest.json" "$log" "$rc" "$name" "$expectation" <<'PY'
import datetime,hashlib,json,pathlib,sys
out,manifest,log,rc,name,expect=sys.argv[1:]
p=pathlib.Path(log)
data={"case":name,"expectation":expect,"observed_exit_status":int(rc),
      "classification":"EXPECTED_TOOL_SEMANTICS_OBSERVATION",
      "finished_utc":datetime.datetime.now(datetime.timezone.utc).isoformat(),
      "log_sha256":hashlib.sha256(p.read_bytes()).hexdigest(),
      "manifest_sha256":hashlib.sha256(pathlib.Path(manifest).read_bytes()).hexdigest()}
pathlib.Path(out).write_text(json.dumps(data,indent=2,sort_keys=True)+"\n")
PY
}

run_case congruent_full G09M3ViewSanityFull.cfg no_error
run_case congruent_view G09M3ViewSanityView.cfg no_error
run_case noncongruent_full G09M3ViewSanityNonCongruentFull.cfg violation
run_case noncongruent_view G09M3ViewSanityNonCongruentView.cfg no_error

python3 - "$OUT_DIR/summary.json" "$OUT_DIR" <<'PY'
import json,pathlib,sys
out=pathlib.Path(sys.argv[2])
names=["congruent_full","congruent_view","noncongruent_full","noncongruent_view"]
results=[json.loads((out/f"{name}-result.json").read_text()) for name in names]
data={"classification":"TOOL_SEMANTICS_SANITY_ONLY_NOT_PROTOCOL_PROOF",
 "status":"EXPECTED_OUTCOMES_OBSERVED","results":results,
 "interpretation":"The congruent toy model is safe under VIEW for the checked visible invariant. The deliberately non-congruent mutant violates the invariant in the full model but is hidden by VIEW. This confirms that TLC VIEW can suppress reachable behavior when projection congruence is absent; it does not establish congruence for G09 M3."}
(out/"summary.json").write_text(json.dumps(data,indent=2,sort_keys=True)+"\n")
PY
echo "VIEW_SANITY=EXPECTED_OUTCOMES_OBSERVED"