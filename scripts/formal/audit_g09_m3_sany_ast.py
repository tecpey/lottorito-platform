#!/usr/bin/env python3
"""SANY-resolved dependency inventory for G09 M3; inventory is not a congruence proof."""
from __future__ import annotations

import argparse
import hashlib
import json
import sys
import xml.etree.ElementTree as ET
from pathlib import Path

EXPECTED_A0_BLOB = "6aef3090e7a428c4e3bffa82a8ce9ebea1639a3a"
HIDDEN = {"workerClock", "requestPreLockValid"}
ACTIONS = (
    "StartRequest",
    "AcquireSerializationPoint",
    "ReleaseSerializationPoint",
    "InitialClaim",
    "Reclaim",
    "RejectClaim",
    "CompetingReclaim",
    "ApplyProtectedTransition",
    "RejectProtectedTransition",
    "AcquireSerializationBlocker",
    "ReleaseSerializationBlocker",
    "AdvancePersistenceTime",
    "SetWorkerClockSkew",
    "AdvanceLifecycleVersion",
)
EXPECTED_READS = {
    "StartRequest": {"workerClock"},
    "AcquireSerializationPoint": set(),
    "ReleaseSerializationPoint": set(),
    "InitialClaim": set(),
    "Reclaim": set(),
    "RejectClaim": set(),
    "CompetingReclaim": set(),
    "ApplyProtectedTransition": {"workerClock", "requestPreLockValid"},
    "RejectProtectedTransition": {"workerClock", "requestPreLockValid"},
    "AcquireSerializationBlocker": set(),
    "ReleaseSerializationBlocker": set(),
    "AdvancePersistenceTime": set(),
    "SetWorkerClockSkew": {"workerClock"},
    "AdvanceLifecycleVersion": set(),
}
EXPECTED_WRITES = {
    "StartRequest": {"requestPreLockValid"},
    "AcquireSerializationPoint": set(),
    "ReleaseSerializationPoint": set(),
    "InitialClaim": set(),
    "Reclaim": set(),
    "RejectClaim": set(),
    "CompetingReclaim": set(),
    "ApplyProtectedTransition": set(),
    "RejectProtectedTransition": set(),
    "AcquireSerializationBlocker": set(),
    "ReleaseSerializationBlocker": set(),
    "AdvancePersistenceTime": set(),
    "SetWorkerClockSkew": {"workerClock"},
    "AdvanceLifecycleVersion": set(),
}
EXPECTED_UNCHANGED = {
    name: {"workerClock", "requestPreLockValid"} for name in ACTIONS
}
EXPECTED_UNCHANGED["StartRequest"] = {"workerClock"}
EXPECTED_UNCHANGED["SetWorkerClockSkew"] = {"requestPreLockValid"}


class AuditError(Exception):
    pass


def sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def load_symbols(root: ET.Element) -> dict[str, dict]:
    symbols: dict[str, dict] = {}
    for entry in root.findall("./context/entry"):
        uid = entry.findtext("UID")
        definitions = [child for child in entry if child.tag != "UID"]
        if not uid or not definitions:
            continue
        if uid in symbols:
            raise AuditError(f"duplicate SANY UID in context: {uid}")
        node = definitions[0]
        location = node.find("location")
        symbols[uid] = {
            "kind": node.tag,
            "name": node.findtext("uniquename"),
            "file": location.findtext("filename") if location is not None else None,
            "line": location.findtext("line/begin") if location is not None else None,
            "node": node,
        }
    if not symbols:
        raise AuditError("SANY XML contains no semantic context entries")
    return symbols


def find_builtin_uid(symbols: dict[str, dict], name: str) -> str:
    matches = [
        uid for uid, symbol in symbols.items()
        if symbol["kind"] == "BuiltInKind" and symbol["name"] == name
    ]
    if len(matches) != 1:
        raise AuditError(f"expected exactly one SANY builtin {name!r}, found {len(matches)}")
    return matches[0]


def semantic_refs(
    node: ET.Element, unchanged_uid: str, prime_uid: str, primed: bool = False
) -> tuple[set[str], set[str], set[str], set[str], bool]:
    """Return operator refs, unprimed reads, primed writes, UNCHANGED refs, and LET-IN flag."""
    op_refs: set[str] = set()
    reads: set[str] = set()
    writes: set[str] = set()
    unchanged_refs: set[str] = set()
    has_letin = node.tag == "LetInNode"

    if node.tag == "OpApplNode":
        builtin = node.find("./operator/BuiltInKindRef/UID")
        if builtin is not None and builtin.text == unchanged_uid:
            for ref in node.iter("OpDeclNodeRef"):
                uid = ref.findtext("UID")
                if not uid:
                    raise AuditError("SANY OpDeclNodeRef under UNCHANGED is missing UID")
                unchanged_refs.add(uid)
            return op_refs, reads, writes, unchanged_refs, has_letin
        if builtin is not None and builtin.text == prime_uid:
            for child in node:
                child_primed = primed or child.tag == "operands"
                a, b, d, e, f = semantic_refs(
                    child, unchanged_uid, prime_uid, child_primed
                )
                op_refs.update(a); reads.update(b); writes.update(d)
                unchanged_refs.update(e); has_letin = has_letin or f
            return op_refs, reads, writes, unchanged_refs, has_letin

    if node.tag == "UserDefinedOpKindRef":
        uid = node.findtext("UID")
        if not uid:
            raise AuditError("SANY UserDefinedOpKindRef is missing UID")
        op_refs.add(uid)
    elif node.tag == "OpDeclNodeRef":
        uid = node.findtext("UID")
        if not uid:
            raise AuditError("SANY OpDeclNodeRef is missing UID")
        (writes if primed else reads).add(uid)

    for child in node:
        a, b, d, e, f = semantic_refs(child, unchanged_uid, prime_uid, primed)
        op_refs.update(a); reads.update(b); writes.update(d)
        unchanged_refs.update(e); has_letin = has_letin or f
    return op_refs, reads, writes, unchanged_refs, has_letin


def operator_index(symbols: dict[str, dict], module_name: str) -> dict[str, str]:
    result: dict[str, str] = {}
    for uid, symbol in symbols.items():
        if symbol["kind"] != "UserDefinedOpKind" or symbol["file"] != module_name:
            continue
        name = symbol["name"]
        if not name:
            continue
        if name in result:
            raise AuditError(f"duplicate module operator name: {name}")
        result[name] = uid
    return result


def dependency_closure(
    name: str, module_name: str, symbols: dict[str, dict],
    operators: dict[str, str], unchanged_uid: str, prime_uid: str,
) -> dict:
    if name not in operators:
        raise AuditError(f"operator not found in SANY module {module_name}: {name}")

    todo = [operators[name]]
    seen: set[str] = set()
    closure: list[dict] = []
    hidden_reads: set[str] = set()
    hidden_writes: set[str] = set()
    hidden_unchanged: set[str] = set()
    unresolved: set[str] = set()
    has_letin: set[str] = set()

    while todo:
        uid = todo.pop()
        if uid in seen:
            continue
        seen.add(uid)
        symbol = symbols.get(uid)
        if symbol is None:
            unresolved.add(uid)
            continue
        if symbol["kind"] != "UserDefinedOpKind" or symbol["file"] != module_name:
            continue

        closure.append({"name": symbol["name"], "line": symbol["line"]})
        body = symbol["node"].find("body")
        if body is None:
            raise AuditError(f"operator has no SANY body: {symbol['name']}")

        op_refs, read_refs, write_refs, unchanged_refs, contains_letin = semantic_refs(
            body, unchanged_uid, prime_uid
        )
        if contains_letin:
            has_letin.add(symbol["name"])

        for ref_set, target_set in (
            (read_refs, hidden_reads),
            (write_refs, hidden_writes),
            (unchanged_refs, hidden_unchanged),
        ):
            for decl_uid in ref_set:
                decl = symbols.get(decl_uid)
                if decl is None:
                    unresolved.add(decl_uid)
                elif decl["kind"] == "OpDeclNode" and decl["name"] in HIDDEN:
                    target_set.add(decl["name"])

        for op_uid in op_refs:
            target = symbols.get(op_uid)
            if target is None:
                unresolved.add(op_uid)
            elif target["kind"] == "UserDefinedOpKind" and target["file"] == module_name:
                if op_uid not in seen:
                    todo.append(op_uid)

    if unresolved:
        raise AuditError(f"{name}: unresolved semantic symbol UIDs: {sorted(unresolved)}")
    if has_letin:
        raise AuditError(f"{name}: LET-IN closure requires explicit local-definition handling: {sorted(has_letin)}")

    closure.sort(key=lambda item: (item["line"] or "", item["name"] or ""))
    return {
        "helper_closure": closure,
        "hidden_state_reads": sorted(hidden_reads),
        "hidden_state_writes": sorted(hidden_writes),
        "hidden_unchanged_constraints": sorted(hidden_unchanged),
    }


def analyze(xml_path: Path, source_report_path: Path) -> dict:
    source_report = json.loads(source_report_path.read_text(encoding="utf-8"))
    source_blob = source_report.get("source_blobs", {}).get("A0")
    if source_blob != EXPECTED_A0_BLOB:
        raise AuditError(f"A0 source blob mismatch: {source_blob!r}")
    if source_report.get("status") != "STATIC_INVENTORY_COMPLETE_REQUIRES_FORMAL_PROOF":
        raise AuditError("lexical source inventory did not complete cleanly")

    tree = ET.parse(xml_path)
    root = tree.getroot()
    if root.tag != "modules":
        raise AuditError(f"unexpected SANY XML root: {root.tag}")
    module_name = root.findtext("RootModule")
    if module_name != "G09M3WorkerLeaseGeneration":
        raise AuditError(f"unexpected SANY root module: {module_name!r}")

    symbols = load_symbols(root)
    unchanged_uid = find_builtin_uid(symbols, "UNCHANGED")
    prime_uid = find_builtin_uid(symbols, "'")
    operators = operator_index(symbols, module_name)

    actions: dict[str, dict] = {}
    failures: list[str] = []
    for action in ACTIONS:
        try:
            actions[action] = dependency_closure(
                action, module_name, symbols, operators, unchanged_uid, prime_uid
            )
            observed_reads = set(actions[action]["hidden_state_reads"])
            observed_writes = set(actions[action]["hidden_state_writes"])
            observed_unchanged = set(actions[action]["hidden_unchanged_constraints"])
            for label, observed, expected in (
                ("reads", observed_reads, EXPECTED_READS[action]),
                ("writes", observed_writes, EXPECTED_WRITES[action]),
                ("UNCHANGED", observed_unchanged, EXPECTED_UNCHANGED[action]),
            ):
                if observed != expected:
                    failures.append(
                        f"{action}: hidden {label} mismatch; expected "
                        f"{sorted(expected)}, got {sorted(observed)}"
                    )
        except AuditError as exc:
            failures.append(str(exc))

    invariants = source_report.get("configs", {}).get("A0_CONFIG", {}).get("invariants", [])
    invariant_report: dict[str, dict] = {}
    for invariant in invariants:
        try:
            result = dependency_closure(
                invariant, module_name, symbols, operators, unchanged_uid, prime_uid
            )
            invariant_report[invariant] = result
            observed = set(result["hidden_state_reads"]) | set(result["hidden_state_writes"])
            expected = HIDDEN if invariant == "TypeOK" else set()
            writes = set(result["hidden_state_writes"])
            unchanged = set(result["hidden_unchanged_constraints"])
            if observed != expected or writes or unchanged:
                failures.append(
                    f"invariant {invariant}: hidden state reference mismatch; expected "
                    f"reads={sorted(expected)}, writes=[], UNCHANGED=[], got "
                    f"reads={sorted(observed)}, writes={sorted(writes)}, "
                    f"UNCHANGED={sorted(unchanged)}"
                )
        except AuditError as exc:
            failures.append(str(exc))

    if sorted(actions) != sorted(ACTIONS):
        failures.append("semantic action inventory is incomplete")
    if "TypeOK" not in invariant_report:
        failures.append("TypeOK semantic dependency closure missing")

    return {
        "experiment": "G09_M3_SANY_SEMANTIC_DEPENDENCY_INVENTORY_V1",
        "classification": "SANY_RESOLVED_DEPENDENCY_INVENTORY_NOT_CONGRUENCE_PROOF",
        "sany_xml_sha256": sha256(xml_path),
        "a0_source_blob": source_blob,
        "sany_root_module": module_name,
        "unchanged_builtin_uid": unchanged_uid,
        "prime_builtin_uid": prime_uid,
        "action_dependency_inventory": actions,
        "selected_invariant_dependency_inventory": invariant_report,
        "expected_hidden_state_roles": {
            name: {
                "reads": sorted(EXPECTED_READS[name]),
                "writes": sorted(EXPECTED_WRITES[name]),
                "unchanged": sorted(EXPECTED_UNCHANGED[name]),
            } for name in ACTIONS
        },
        "failures": failures,
        "status": "SANY_SEMANTIC_INVENTORY_COMPLETE_REQUIRES_FORMAL_PROOF" if not failures
                  else "SANY_SEMANTIC_INVENTORY_FAILURE",
        "limitations": [
            "This is a semantic dependency inventory over SANY-resolved symbol UIDs, not a proof of projection congruence.",
            "SANY-resolved unprimed reads, primed writes, and UNCHANGED constraints are reported separately.",
            "References nested under the SANY UNCHANGED operator are recorded as unchanged constraints, not reads.",
            "The inventory is conservative and does not prove that a primed hidden write admits a well-typed extension.",
            "LET-IN closures fail closed and require explicit local-definition handling.",
            "The report does not prove enabledness equivalence, successor matching, hidden-extension totality, TypeOK preservation, or VIEW soundness.",
            "The lexical inventory and SANY parse/export must both remain bound to the exact pinned A0 source blob.",
        ],
    }


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--a0-xml", required=True, type=Path)
    parser.add_argument("--source-report", required=True, type=Path)
    parser.add_argument("--output", required=True, type=Path)
    args = parser.parse_args()
    try:
        result = analyze(args.a0_xml, args.source_report)
    except (AuditError, ET.ParseError, OSError, json.JSONDecodeError) as exc:
        print(f"SANY AST audit failed: {exc}", file=sys.stderr)
        return 1
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(result, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    print(json.dumps({
        "status": result["status"],
        "action_count": len(result["action_dependency_inventory"]),
        "invariant_count": len(result["selected_invariant_dependency_inventory"]),
        "failures": result["failures"],
    }, indent=2))
    return 0 if not result["failures"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
