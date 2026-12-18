#!/usr/bin/env python3
"""Conservative G09 M3 lexical dependency inventory; not a TLA+ proof checker."""
from __future__ import annotations
import argparse, hashlib, json, re, sys, subprocess
from pathlib import Path

HIDDEN=("workerClock","requestPreLockValid")
ACTIONS=("StartRequest","AcquireSerializationPoint","ReleaseSerializationPoint","InitialClaim","Reclaim","RejectClaim","CompetingReclaim","ApplyProtectedTransition","RejectProtectedTransition","AcquireSerializationBlocker","ReleaseSerializationBlocker","AdvancePersistenceTime","SetWorkerClockSkew","AdvanceLifecycleVersion")
EXPECTED={
 "A0":"6aef3090e7a428c4e3bffa82a8ce9ebea1639a3a",
 "A2":"20144f914f725c4e40bd40d7e353604f9fa5a38d",
 "MAPPING":"ea14db8316a07203a81059d927f971c939fd4c22",
 "A0_CONFIG":"b50881e4e4b86dd0854a9c2f6c75d11bd6555570",
 "A2_CONFIG":"320e3cbd55ed71a15a5f529bc2028f77515dcead",
 "REFINEMENT_CONFIG":"7fdd38823f08f34b8ad461e6403c77a08f77cba3",
}
HEADER=re.compile(r"(?m)^[ \t]*([A-Za-z][A-Za-z0-9_]*)(?:[ \t]*\([^=\n]*\))?[ \t]*==[ \t]*(.*)$")
IDENT=re.compile(r"[A-Za-z_][A-Za-z0-9_]*")
UNCHANGED=re.compile(r"\bUNCHANGED\s*<<.*?>>",re.S)

def mask_source(s):
    out=list(s); i=0; n=len(s)
    while i<n:
        if s.startswith("(*",i):
            depth=1; out[i]=out[i+1]=" "; i+=2
            while i<n and depth:
                if s.startswith("(*",i): out[i]=out[i+1]=" "; depth+=1; i+=2
                elif s.startswith("*)",i): out[i]=out[i+1]=" "; depth-=1; i+=2
                else:
                    if s[i]!="\n": out[i]=" "
                    i+=1
        elif s.startswith("\\*",i):
            while i<n and s[i]!="\n": out[i]=" "; i+=1
        elif s[i]=='"':
            out[i]=" "; i+=1
            while i<n:
                if s[i]=='"': out[i]=" "; i+=1; break
                if s[i]!="\n": out[i]=" "
                i+=1
        else: i+=1
    return "".join(out)

def definitions(source):
    masked=mask_source(source); matches=list(HEADER.finditer(masked)); result={}
    for i,m in enumerate(matches):
        name=m.group(1); end=matches[i+1].start() if i+1<len(matches) else len(masked)
        if name in result: raise ValueError(f"duplicate definition: {name}")
        result[name]={"line":masked.count("\n",0,m.start())+1,"body":(m.group(2) or "") + masked[m.end():end]}
    return result

def clean(body): return UNCHANGED.sub(" ",body)
def ids(body): return set(IDENT.findall(body))
def closure(root, defs):
    seen=set(); todo=[root]
    while todo:
        name=todo.pop()
        if name in seen or name not in defs: continue
        seen.add(name); todo.extend(sorted((ids(clean(defs[name]["body"])) & defs.keys())-seen,reverse=True))
    return sorted(seen)

def hidden_refs(ops,defs):
    result={}
    for h in HIDDEN:
        mentions=[]; writes=[]
        for op in ops:
            body=clean(defs[op]["body"])
            if re.search(rf"\b{h}\b",body): mentions.append(op)
            if re.search(rf"\b{h}\s*'",body): writes.append(op)
        if mentions: result[h]={"operators":mentions,"prime_mentions":writes}
    return result

def blob(data): return hashlib.sha1(f"blob {len(data)}\0".encode()+data).hexdigest()
def config(path):
    raw=path.read_text(encoding="utf-8"); masked=mask_source(raw)
    m=re.search(r'(?m)^\s*Mutation\s*=\s*"([^"]+)"\s*$',raw)
    section=re.search(r"(?ms)^\s*INVARIANTS\s*\n(.*?)(?=^\s*[A-Z][A-Z_]*\s*(?:\n|$)|\Z)",masked)
    inv=[]
    if section:
        inv=[x.strip() for x in section.group(1).splitlines() if re.fullmatch(r"[A-Za-z][A-Za-z0-9_]*",x.strip())]
    return {"git_blob_sha":blob(path.read_bytes()),"mutation":m.group(1) if m else None,"invariants":inv}

def analyze(a):
    files={"A0":Path(a.a0),"A2":Path(a.a2),"MAPPING":Path(a.mapping)}
    cfgs={"A0_CONFIG":Path(a.a0_config),"A2_CONFIG":Path(a.a2_config),"REFINEMENT_CONFIG":Path(a.refinement_config)}
    source={k:p.read_text(encoding="utf-8") for k,p in files.items()}
    defs={k:definitions(v) for k,v in source.items()}
    hashes={k:blob(p.read_bytes()) for k,p in files.items()}
    cfg={k:config(p) for k,p in cfgs.items()}
    failures=[]
    for k,want in EXPECTED.items():
        got=hashes[k] if k in hashes else cfg[k]["git_blob_sha"]
        if got!=want: failures.append(f"{k} blob mismatch: expected {want}, got {got}")
    a0=defs["A0"]; a2=defs["A2"]; mapping=defs["MAPPING"]
    if "Next" not in a0: failures.append("A0 Next definition missing"); next_actions=[]
    else: next_actions=sorted(ids(clean(a0["Next"]["body"])) & set(ACTIONS))
    if next_actions!=sorted(ACTIONS): failures.append(f"Next action inventory mismatch: {next_actions}")
    action_report={}
    for name in ACTIONS:
        if name not in a0: failures.append(f"missing A0 action {name}"); continue
        chain=closure(name,a0)
        action_report[name]={"line":a0[name]["line"],"helper_closure":chain,"hidden_dependencies":hidden_refs(chain,a0)}
    for k,v in cfg.items():
        if v["mutation"]!="none": failures.append(f"{k} must pin Mutation = none")
    if "TypeOK" not in cfg["A0_CONFIG"]["invariants"]: failures.append("A0 config omits TypeOK")
    if "A2TypeOK" not in cfg["A2_CONFIG"]["invariants"]: failures.append("A2 config omits A2TypeOK")
    for label,d in (("A0",a0),("A2",a2)):
        if "TypeOK" not in d: failures.append(f"{label} TypeOK definition missing"); continue
        missing=set(HIDDEN)-set(hidden_refs(closure("TypeOK",d),d))
        if missing: failures.append(f"{label} TypeOK omits hidden variables: {sorted(missing)}")
    invariant_report={}
    for label,d in (("A0",a0),("A2",a2)):
        key=label+"_CONFIG"
        for selected in cfg[key]["invariants"]:
            if label=="A0":
                op=selected
                owner=d
            elif selected=="A2TypeOK":
                op="TypeOK"
                owner=a2
            elif selected=="A2NoClaimEventMatches":
                op=selected
                owner=mapping
            else:
                op=selected[2:] if selected.startswith("A2") else selected
                owner=a2
            if op not in owner:
                failures.append(f"{label} invariant cannot be resolved: {selected} (candidate {op})"); continue
            chain=[op] if selected=="A2NoClaimEventMatches" else closure(op,owner)
            refs=hidden_refs(chain,owner)
            invariant_report[f"{label}.{selected}"]={"source_operator":op,"module":"A0ToA2Refinement" if owner is mapping else label,"helper_closure":chain,"hidden_dependencies":refs}
            if selected not in ("TypeOK","A2TypeOK") and refs:
                failures.append(f"{label} non-TypeOK invariant {selected} mentions hidden state: {refs}")
    maptext=mask_source(source["MAPPING"])
    for h in HIDDEN:
        if not re.search(rf"(?m)^\s*{h}\s*<-\s*{h}\s*,?\s*$",maptext):
            failures.append(f"refinement mapping does not preserve {h} by identity")
    return {
      "experiment":"G09_M3_PROJECTION_SOURCE_AUDIT_V1",
      "classification":"STATIC_INVENTORY_ONLY_NOT_CONGRUENCE_PROOF",
      "checkout_sha":subprocess.check_output(["git","rev-parse","HEAD"],text=True).strip(),
      "implementation_blobs":{
        "audit_script":blob(Path(__file__).read_bytes()),
        "unit_tests":blob(Path(__file__).with_name("test_audit_g09_m3_projection_source.py").read_bytes()),
        "workflow":blob(Path(".github/workflows/formal-g09-m3-projection-source-audit.yml").read_bytes()),
      },
      "source_blobs":hashes,"configs":cfg,"next_action_inventory":next_actions,
      "action_dependency_inventory":action_report,
      "selected_invariant_dependency_inventory":invariant_report,
      "identity_mapping_checks":{h:True for h in HIDDEN},
      "failures":failures,
      "status":"STATIC_INVENTORY_COMPLETE_REQUIRES_FORMAL_PROOF" if not failures else "SOURCE_OR_CONFIG_DRIFT_OR_AUDIT_FAILURE",
      "limitations":[
       "Conservative lexical inventory only; this is not a complete TLA+ parser.",
       "Absence of a lexical reference does not prove semantic independence.",
       "Mutation=none must be used to prove the conditional clock/pre-lock branches of HeartbeatGuard are disabled.",
       "No enabledness equivalence, visible-successor congruence, bisimulation, refinement, or VIEW soundness theorem is proved.",
       "TypeOK and A2TypeOK remain full-state obligations; do not remove them from full-state checks."
      ]
    }

def main():
    p=argparse.ArgumentParser()
    for x in ("a0","a2","mapping","a0_config","a2_config","refinement_config","output"): p.add_argument("--"+x.replace("_","-"),dest=x,required=True)
    a=p.parse_args(); result=analyze(a); out=Path(a.output); out.parent.mkdir(parents=True,exist_ok=True)
    out.write_text(json.dumps(result,indent=2,sort_keys=True)+"\n",encoding="utf-8")
    print(json.dumps({k:result[k] for k in ("status","source_blobs","next_action_inventory","failures")},indent=2))
    return 0 if not result["failures"] else 1
if __name__=="__main__": sys.exit(main())
