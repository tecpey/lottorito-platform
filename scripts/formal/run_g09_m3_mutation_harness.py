#!/usr/bin/env python3
"""Fail-closed, action-level mutation harness for G09 M3 A2 Claim Events."""

from __future__ import annotations

import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import time
from pathlib import Path
from typing import Any

EXPECTED_JAR_SHA256 = "936a262061c914694dfd669a543be24573c45d5aa0ff20a8b96b23d01e050e88"
EXPECTED_A2_GIT_BLOB_SHA = "20144f914f725c4e40bd40d7e353604f9fa5a38d"
DEFAULT_CASE_TIMEOUT = 90

ACTIONS = {
    "InitialClaim": ("InitialClaim(w, token) ==", "\nReclaim(w, token) =="),
    "Reclaim": ("Reclaim(w, token) ==", "\nRejectClaim(w) =="),
    "CompetingReclaim": ("CompetingReclaim(w, token) ==", "\nInitialClaimGuard(w) =="),
    "RejectClaim": ("RejectClaim(w) ==", "\nAdvancePersistenceTime =="),
    "RejectProtectedTransition": ("RejectProtectedTransition(w) ==", "\nNext =="),
}

HELPERS = r'''
ClaimEventSummaryVars ==
    <<claimEventCount,
      consumedClaimTokens,
      claimEventSequences,
      lastClaimEvent>>

NoRejectedOperationReached ==
    ~lastGuardFailed

RejectSnapshotTypeOK ==
    /\ rejectionSummarySnapshot[1] \in (0..MaxGeneration)
    /\ rejectionSummarySnapshot[2] \subseteq TokenValues
    /\ rejectionSummarySnapshot[3] \subseteq (1..(MaxGeneration + 10))
    /\ (rejectionSummarySnapshot[1] = 0 =>
          rejectionSummarySnapshot[4] = NoClaimEvent)
    /\ (rejectionSummarySnapshot[1] > 0 =>
          rejectionSummarySnapshot[4] # NoClaimEvent)

RejectPreservesSummary ==
    lastGuardFailed =>
        rejectionSummarySnapshot = ClaimEventSummaryVars
'''

def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()

def git_blob_sha(data: bytes) -> str:
    header = b"blob " + str(len(data)).encode("ascii") + b"\0"
    return hashlib.sha1(header + data).hexdigest()

def replace_exactly_once(text: str, old: str, new: str, label: str) -> str:
    count = text.count(old)
    if count != 1:
        raise ValueError(f"{label}: expected exactly one anchor, found {count}")
    return text.replace(old, new, 1)

def replace_action_block(source: str, action: str, transform) -> str:
    if action not in ACTIONS:
        raise ValueError(f"Unknown action block: {action}")
    start_anchor, end_anchor = ACTIONS[action]
    start_match = re.search(r"(?m)^" + re.escape(start_anchor), source)
    if start_match is None:
        raise ValueError(f"Missing action start anchor: {action}")
    end_anchor_line = end_anchor.lstrip()
    tail = source[start_match.end():]
    end_match = re.search(r"(?m)^" + re.escape(end_anchor_line), tail)
    if end_match is None:
        raise ValueError(f"Missing action end anchor: {action}")
    start, end = start_match.start(), start_match.end() + end_match.start()
    block = source[start:end]
    updated = transform(block)
    if updated == block:
        raise ValueError(f"Mutation did not change action block: {action}")
    return source[:start] + updated + source[end:]

def action_mutation(action: str, old: str, new: str, label: str):
    def transform(block: str) -> str:
        return replace_exactly_once(block, old, new, label)
    return lambda source: replace_action_block(source, action, transform)

def duplicate_sequence_mutation(action: str, label: str):
    def transform(block: str) -> str:
        block = replace_exactly_once(
            block,
            r"claimEventSequences' = claimEventSequences \cup {NextEventSequence}",
            r"claimEventSequences' = claimEventSequences \cup {lastClaimEvent[15]}",
            label + " sequence-set update"
        )
        block = replace_exactly_once(
            block,
            "lastClaimEvent' = ClaimEventRecord(w, \"reclaim\", token)",
            "lastClaimEvent' = [ClaimEventRecord(w, \"reclaim\", token) EXCEPT ![15] = lastClaimEvent[15]]",
            label + " latest-event sequence"
        )
        return block
    return lambda source: replace_action_block(source, action, transform)

MUTANTS = {
    "NC01_TOKEN_REUSE": {
        "family": "NC-01",
        "target": "ClaimTokenNeverReused",
        "property_kind": "invariant",
        "scenario": "reclaim",
        "apply": lambda s: replace_exactly_once(
            s,
            r"FreshTokenValues ==" + "\n" + r"    TokenValues \ UsedClaimTokens",
            "FreshTokenValues ==\n    TokenValues",
            "NC01 FreshTokenValues"
        ),
    },
    "NC02_INITIAL_OMIT_SEQUENCE": {
        "family": "NC-02",
        "target": "ClaimEventSummaryCoherence",
        "property_kind": "invariant",
        "scenario": "initial",
        "apply": action_mutation(
            "InitialClaim",
            r"claimEventSequences' = claimEventSequences \cup {NextEventSequence}",
            "claimEventSequences' = claimEventSequences",
            "NC02 InitialClaim sequence update"
        ),
    },
    "NC02_RECLAIM_OMIT_SEQUENCE": {
        "family": "NC-02",
        "target": "ClaimEventSummaryCoherence",
        "property_kind": "invariant",
        "scenario": "reclaim",
        "apply": action_mutation(
            "Reclaim",
            r"claimEventSequences' = claimEventSequences \cup {NextEventSequence}",
            "claimEventSequences' = claimEventSequences",
            "NC02 Reclaim sequence update"
        ),
    },
    "NC02_COMPETING_OMIT_SEQUENCE": {
        "family": "NC-02",
        "target": "ClaimEventSummaryCoherence",
        "property_kind": "invariant",
        "scenario": "competing",
        "apply": action_mutation(
            "CompetingReclaim",
            r"claimEventSequences' = claimEventSequences \cup {NextEventSequence}",
            "claimEventSequences' = claimEventSequences",
            "NC02 CompetingReclaim sequence update"
        ),
    },
    "NC03_RECLAIM_DUPLICATE_SEQUENCE": {
        "family": "NC-03",
        "target": "LifecycleEventSequenceUnique",
        "property_kind": "invariant",
        "scenario": "reclaim",
        "apply": duplicate_sequence_mutation("Reclaim", "NC03 Reclaim"),
    },
    "NC03_COMPETING_DUPLICATE_SEQUENCE": {
        "family": "NC-03",
        "target": "LifecycleEventSequenceUnique",
        "property_kind": "invariant",
        "scenario": "competing",
        "apply": duplicate_sequence_mutation("CompetingReclaim", "NC03 CompetingReclaim"),
    },
    "NC04_WRONG_LATEST_TOKEN": {
        "family": "NC-04",
        "target": "ClaimTokenIsLatest",
        "property_kind": "invariant",
        "scenario": "initial",
        "apply": lambda s: replace_exactly_once(
            s,
            "claimToken, token, persistenceTime, leaseExpiry,",
            "claimToken, WrongToken(token), persistenceTime, leaseExpiry,",
            "NC04 ClaimEventRecord token field"
        ),
    },
    "NC05_REJECT_CLAIM_SUMMARY_MUTATION": {
        "family": "NC-05",
        "target": "RejectPreservesSummary",
        "property_kind": "invariant",
        "scenario": "reject_claim",
        "apply": lambda s: replace_action_block(
            s,
            "RejectClaim",
            lambda b: replace_exactly_once(
                replace_exactly_once(
                    b,
                    "lastFailureMutationCount' = mutationCount\n    /\\ UNCHANGED",
                    "lastFailureMutationCount' = mutationCount\n"
                    "    /\\ claimEventCount' = claimEventCount + 1\n"
                    "    /\\ UNCHANGED",
                    "NC05a add summary mutation"
                ),
                "acceptedHistory, claimEventCount, consumedClaimTokens",
                "acceptedHistory, consumedClaimTokens",
                "NC05a remove count from UNCHANGED"
            )
        ),
    },
    "NC05_REJECT_PROTECTED_SUMMARY_MUTATION": {
        "family": "NC-05",
        "target": "RejectPreservesSummary",
        "property_kind": "invariant",
        "scenario": "reject_protected",
        "apply": lambda s: replace_action_block(
            s,
            "RejectProtectedTransition",
            lambda b: replace_exactly_once(
                replace_exactly_once(
                    b,
                    "lastFailureMutationCount' = mutationCount\n    /\\ UNCHANGED",
                    "lastFailureMutationCount' = mutationCount\n"
                    "    /\\ claimEventCount' = claimEventCount + 1\n"
                    "    /\\ UNCHANGED",
                    "NC05b add summary mutation"
                ),
                "acceptedHistory, claimEventCount, consumedClaimTokens",
                "acceptedHistory, consumedClaimTokens",
                "NC05b remove count from UNCHANGED"
            )
        ),
    },
    "NC06_INITIAL_NO_EVENT_COUNT": {
        "family": "NC-06",
        "target": "ClaimEventCountMatchesGeneration",
        "property_kind": "invariant",
        "scenario": "initial",
        "apply": action_mutation(
            "InitialClaim",
            "claimEventCount' = claimEventCount + 1",
            "claimEventCount' = claimEventCount",
            "NC06 InitialClaim count update"
        ),
    },
    "NC06_RECLAIM_NO_EVENT_COUNT": {
        "family": "NC-06",
        "target": "ClaimEventCountMatchesGeneration",
        "property_kind": "invariant",
        "scenario": "reclaim",
        "apply": action_mutation(
            "Reclaim",
            "claimEventCount' = claimEventCount + 1",
            "claimEventCount' = claimEventCount",
            "NC06 Reclaim count update"
        ),
    },
    "NC06_COMPETING_NO_EVENT_COUNT": {
        "family": "NC-06",
        "target": "ClaimEventCountMatchesGeneration",
        "property_kind": "invariant",
        "scenario": "competing",
        "apply": action_mutation(
            "CompetingReclaim",
            "claimEventCount' = claimEventCount + 1",
            "claimEventCount' = claimEventCount",
            "NC06 CompetingReclaim count update"
        ),
    },
}

SCENARIOS = {
    "initial": [
        r'    \/ \E w \in Workers : StartRequest(w, "initial_claim")',
        r'    \/ \E w \in Workers : AcquireSerializationPoint(w)',
        r'    \/ \E w \in Workers : \E token \in FreshTokenValues : InitialClaim(w, token)',
    ],
    "reclaim": [
        r'    \/ \E w \in Workers : StartRequest(w, "initial_claim")',
        r'    \/ \E w \in Workers : AcquireSerializationPoint(w)',
        r'    \/ \E w \in Workers : \E token \in FreshTokenValues : InitialClaim(w, token)',
        r'    \/ AdvancePersistenceTime',
        r'    \/ \E w \in Workers : StartRequest(w, "reclaim")',
        r'    \/ \E w \in Workers : AcquireSerializationPoint(w)',
        r'    \/ \E w \in Workers : \E token \in FreshTokenValues : Reclaim(w, token)',
    ],
    "competing": [
        r'    \/ \E w \in Workers : StartRequest(w, "initial_claim")',
        r'    \/ \E w \in Workers : AcquireSerializationPoint(w)',
        r'    \/ \E w \in Workers : \E token \in FreshTokenValues : InitialClaim(w, token)',
        r'    \/ AcquireSerializationBlocker',
        r'    \/ \E w \in Workers : StartRequest(w, "reclaim")',
        r'    \/ AdvancePersistenceTime',
        r'    \/ ReleaseSerializationBlocker',
        r'    \/ \E w \in Workers : \E token \in FreshTokenValues : CompetingReclaim(w, token)',
    ],
    "reject_claim": [
        r'    \/ \E w \in Workers : StartRequest(w, "initial_claim")',
        r'    \/ \E w \in Workers : AcquireSerializationPoint(w)',
        r'    \/ \E w \in Workers : \E token \in FreshTokenValues : InitialClaim(w, token)',
        r'    \/ \E w \in Workers : StartRequest(w, "initial_claim")',
        r'    \/ \E w \in Workers : AcquireSerializationPoint(w)',
        r'    \/ \E w \in Workers : RejectClaim(w)',
    ],
    "reject_protected": [
        r'    \/ \E w \in Workers : StartRequest(w, "initial_claim")',
        r'    \/ \E w \in Workers : AcquireSerializationPoint(w)',
        r'    \/ \E w \in Workers : \E token \in FreshTokenValues : InitialClaim(w, token)',
        r'    \/ \E w \in Workers : StartRequest(w, "heartbeat")',
        r'    \/ \E w \in Workers : AcquireSerializationPoint(w)',
        r'    \/ \E w \in Workers : RejectProtectedTransition(w)',
    ],
}

CASES = [
    ("NC01_RECLAIM", "NC01_TOKEN_REUSE", "reclaim"),
    ("NC01_COMPETING", "NC01_TOKEN_REUSE", "competing"),
    ("NC02_INITIAL", "NC02_INITIAL_OMIT_SEQUENCE", "initial"),
    ("NC02_RECLAIM", "NC02_RECLAIM_OMIT_SEQUENCE", "reclaim"),
    ("NC02_COMPETING", "NC02_COMPETING_OMIT_SEQUENCE", "competing"),
    ("NC03_RECLAIM", "NC03_RECLAIM_DUPLICATE_SEQUENCE", "reclaim"),
    ("NC03_COMPETING", "NC03_COMPETING_DUPLICATE_SEQUENCE", "competing"),
    ("NC04_INITIAL", "NC04_WRONG_LATEST_TOKEN", "initial"),
    ("NC04_RECLAIM", "NC04_WRONG_LATEST_TOKEN", "reclaim"),
    ("NC04_COMPETING", "NC04_WRONG_LATEST_TOKEN", "competing"),
    ("NC05_REJECT_CLAIM", "NC05_REJECT_CLAIM_SUMMARY_MUTATION", "reject_claim"),
    ("NC05_REJECT_PROTECTED", "NC05_REJECT_PROTECTED_SUMMARY_MUTATION", "reject_protected"),
    ("NC06_INITIAL", "NC06_INITIAL_NO_EVENT_COUNT", "initial"),
    ("NC06_RECLAIM", "NC06_RECLAIM_NO_EVENT_COUNT", "reclaim"),
    ("NC06_COMPETING", "NC06_COMPETING_NO_EVENT_COUNT", "competing"),
]

def make_next(scenario: str) -> str:
    if scenario not in SCENARIOS:
        raise ValueError(f"Unknown scenario: {scenario}")
    return "Next ==\n" + "\n".join(SCENARIOS[scenario]) + "\n\n"

def build_module(base: str, scenario: str, mutant_id: str | None = None) -> str:
    source = base
    if mutant_id is not None:
        source = MUTANTS[mutant_id]["apply"](source)

    source = replace_exactly_once(
        source,
        "    claimEventSequences,\n    lastClaimEvent\n\nvars ==",
        "    claimEventSequences,\n    lastClaimEvent,\n    rejectionSummarySnapshot\n\nvars ==",
        "add rejection summary monitor variable"
    )
    source = replace_exactly_once(
        source,
        "      acceptedHistory, claimEventCount, consumedClaimTokens, claimEventSequences, lastClaimEvent>>\n\nNoClaimEvent ==",
        "      acceptedHistory, claimEventCount, consumedClaimTokens, claimEventSequences, lastClaimEvent>>\n\nmonitoredVars == <<vars, rejectionSummarySnapshot>>\n\nNoClaimEvent ==",
        "define monitoredVars"
    )
    source = replace_exactly_once(
        source,
        "    /\\ lastClaimEvent = NoClaimEvent\n",
        "    /\\ lastClaimEvent = NoClaimEvent\n"
        "    /\\ rejectionSummarySnapshot = <<0, {}, {}, NoClaimEvent>>\n",
        "initialize rejection summary monitor"
    )

    pattern = re.compile(r"(?ms)^Next ==\n.*?(?=^Spec ==)")
    source, count = pattern.subn(lambda _match: make_next(scenario), source)
    if count != 1:
        raise ValueError(f"Next slice replacement expected once, found {count}")

    monitored_spec = (
        "MonitoredNext ==\n"
        "    /\\ Next\n"
        "    /\\ rejectionSummarySnapshot' =\n"
        "         IF lastGuardFailed' /\\ ~lastGuardFailed\n"
        "         THEN <<claimEventCount, consumedClaimTokens,\n"
        "                 claimEventSequences, lastClaimEvent>>\n"
        "         ELSE rejectionSummarySnapshot\n\n"
        "Spec == Init /\\ [][MonitoredNext]_monitoredVars"
    )
    source = replace_exactly_once(
        source,
        "Spec == Init /\\ [][Next]_vars",
        monitored_spec,
        "replace Spec with monitor-preserving extension"
    )

    divider = "\n=============================================================================\n"
    if divider not in source:
        raise ValueError("Missing final module divider")
    prefix, suffix = source.rsplit(divider, 1)
    return prefix + "\n\n" + HELPERS.strip() + divider + suffix

def make_config(target: str, property_kind: str, mutation: str) -> str:
    lines = [
        "SPECIFICATION Spec",
        "CONSTANTS",
        "    Workers = {W0, W1}",
        "    LeaseDuration = 2",
        f'    Mutation = "{mutation}"',
        "",
        "INVARIANTS",
        "    TypeOK",
        "    RejectSnapshotTypeOK",
    ]
    if property_kind == "invariant":
        lines.append(f"    {target}")
    elif property_kind == "temporal":
        lines.extend(["", "PROPERTIES", f"    {target}"])
    elif property_kind == "reachability":
        lines.append("    NoRejectedOperationReached")
    else:
        raise ValueError(f"Unknown property kind: {property_kind}")
    lines.extend(["", "CHECK_DEADLOCK FALSE", ""])
    return "\n".join(lines)

def split_tla_values(text: str) -> list[str]:
    parts: list[str] = []
    start = 0
    quoted = False
    escaped = False
    angle_depth = 0
    brace_depth = 0
    bracket_depth = 0
    for index, char in enumerate(text):
        if quoted:
            if escaped:
                escaped = False
            elif char == "\\":
                escaped = True
            elif char == '"':
                quoted = False
            continue
        if char == '"':
            quoted = True
        elif text[index:index + 2] == "<<":
            angle_depth += 1
        elif text[index:index + 2] == ">>":
            angle_depth = max(0, angle_depth - 1)
        elif char == "{":
            brace_depth += 1
        elif char == "}":
            brace_depth = max(0, brace_depth - 1)
        elif char == "[":
            bracket_depth += 1
        elif char == "]":
            bracket_depth = max(0, bracket_depth - 1)
        elif char == "," and angle_depth == 0 and brace_depth == 0 and bracket_depth == 0:
            parts.append(text[start:index].strip())
            start = index + 1
    final = text[start:].strip()
    if final:
        parts.append(final)
    return parts

def parse_tla_value(value: str) -> Any:
    value = value.strip()
    if value in {"TRUE", "FALSE"}:
        return value == "TRUE"
    if re.fullmatch(r"-?\d+", value):
        return int(value)
    if value.startswith('"') and value.endswith('"'):
        return json.loads(value)
    if value.startswith("<<") and value.endswith(">>"):
        inner = value[2:-2].strip()
        return [parse_tla_value(part) for part in split_tla_values(inner)] if inner else []
    if value.startswith("{") and value.endswith("}"):
        inner = value[1:-1].strip()
        return [parse_tla_value(part) for part in split_tla_values(inner)] if inner else []
    return value

def read_text_trace(log_path: Path) -> tuple[list[dict[str, Any]], str]:
    if not log_path.is_file():
        raise ValueError("TLC log is missing")
    output = log_path.read_text(encoding="utf-8", errors="replace")
    headers = list(re.finditer(r"(?m)^State \d+:", output))
    if not headers:
        raise ValueError("TLC textual counterexample contains no State records")
    decoded: list[dict[str, Any]] = []
    for index, header in enumerate(headers):
        block_end = headers[index + 1].start() if index + 1 < len(headers) else len(output)
        block = output[header.end():block_end]
        assignments = list(re.finditer(r"(?m)^/\\ ([A-Za-z][A-Za-z0-9_]*) = (.*)$", block))
        state: dict[str, Any] = {}
        for assignment_index, assignment in enumerate(assignments):
            value_end = assignments[assignment_index + 1].start() if assignment_index + 1 < len(assignments) else len(block)
            raw_value = assignment.group(2) + block[assignment.end():value_end]
            raw_value = raw_value.strip()
            state[assignment.group(1)] = parse_tla_value(raw_value)
        if not state:
            raise ValueError(f"TLC state {index + 1} contains no parseable assignments")
        decoded.append(state)
    trace_text = output[headers[0].start():]
    return decoded, trace_text

def event_kind(state: dict[str, Any]) -> str | None:
    event = state.get("lastClaimEvent")
    if isinstance(event, list) and len(event) >= 14:
        return event[13]
    return None

def validate_rejection_trace(states: list[dict[str, Any]], expected_op: str, require_summary_delta: bool) -> bool:
    keys = ("claimEventCount", "consumedClaimTokens", "claimEventSequences", "lastClaimEvent")
    for before, after in zip(states, states[1:]):
        if before.get("requestOp") != expected_op or before.get("requestState") != "locked":
            continue
        if after.get("lastGuardFailed") is not True:
            continue
        if after.get("requestState") != "idle" or after.get("requestOp") != "none":
            continue
        if require_summary_delta:
            if all(before.get(k) == after.get(k) for k in keys):
                continue
            if before.get("claimEventCount") == after.get("claimEventCount"):
                continue
        return True
    return False

def validate_mutant_trace(mutant_id: str, scenario: str, states: list[dict[str, Any]]) -> bool:
    if not states:
        return False
    final = states[-1]
    count = final.get("claimEventCount")
    generation = final.get("claimGeneration")
    sequences = final.get("claimEventSequences")
    tokens = final.get("consumedClaimTokens")
    event = final.get("lastClaimEvent")
    kind = event_kind(final)

    if mutant_id == "NC01_TOKEN_REUSE":
        if not isinstance(count, int) or count < 2 or not isinstance(tokens, list):
            return False
        if len(tokens) >= count or kind != "reclaim":
            return False
        if scenario == "competing":
            return (
                final.get("requestState") == "waiting"
                and final.get("requestWorker") != event[2]
                and final.get("persistenceTime", -1) >= event[7]
            )
        return final.get("requestState") == "idle"

    if mutant_id.startswith("NC02_"):
        expected_kind = "claim" if scenario == "initial" else "reclaim"
        return (
            isinstance(count, int)
            and isinstance(sequences, list)
            and count >= 1
            and len(sequences) < count
            and kind == expected_kind
        )

    if mutant_id.startswith("NC03_"):
        return (
            isinstance(count, int)
            and isinstance(sequences, list)
            and count >= 2
            and len(sequences) < count
            and kind == "reclaim"
            and isinstance(event, list)
            and event[14] in sequences
        )

    if mutant_id == "NC04_WRONG_LATEST_TOKEN":
        return (
            isinstance(event, list)
            and len(event) >= 6
            and kind in {"claim", "reclaim"}
            and event[5] != final.get("claimToken")
        )

    if mutant_id.startswith("NC05_"):
        expected_op = "initial_claim" if scenario == "reject_claim" else "heartbeat"
        return validate_rejection_trace(states, expected_op, require_summary_delta=True)

    if mutant_id.startswith("NC06_"):
        return (
            isinstance(count, int)
            and isinstance(generation, int)
            and count != generation
            and kind == ("claim" if scenario == "initial" else "reclaim")
        )

    return False

def run_tlc(
    run_dir: Path,
    module_text: str,
    config_text: str,
    jar: Path,
    budget: int,
    expected: str,
    target: str,
    mutant_id: str | None = None,
    scenario: str | None = None,
) -> dict[str, Any]:
    if run_dir.exists():
        shutil.rmtree(run_dir)
    run_dir.mkdir(parents=True)

    module_path = run_dir / "A2WorkerLeaseGeneration.tla"
    config_path = run_dir / "A2WorkerLeaseGeneration.cfg"
    log_path = run_dir / "tlc.log"
    module_path.write_text(module_text, encoding="utf-8")
    config_path.write_text(config_text, encoding="utf-8")
    (run_dir / "source.sha256").write_text(sha256_bytes(module_text.encode()), encoding="ascii")
    (run_dir / "config.sha256").write_text(sha256_bytes(config_text.encode()), encoding="ascii")

    command = [
        "java", "-XX:+UseParallelGC", "-Xmx1g", "-cp", str(jar),
        "tlc2.TLC", "-workers", "1", "-seed", "1", "-fp", "0",
        "-metadir", "metadir",
        "-config", config_path.name, module_path.name,
    ]
    started = time.time()
    timed_out = False
    try:
        proc = subprocess.run(
            command, cwd=run_dir, capture_output=True, text=True,
            timeout=budget, check=False
        )
        status = proc.returncode
        output = (proc.stdout or "") + (proc.stderr or "")
    except subprocess.TimeoutExpired as exc:
        timed_out = True
        status = None
        out = exc.stdout or ""
        err = exc.stderr or ""
        if isinstance(out, bytes):
            out = out.decode("utf-8", errors="replace")
        if isinstance(err, bytes):
            err = err.decode("utf-8", errors="replace")
        output = out + err + f"\nHARNESS_TIMEOUT_SECONDS={budget}\n"

    log_path.write_text(output, encoding="utf-8")
    elapsed = round(time.time() - started, 3)
    result: dict[str, Any] = {
        "expected": expected,
        "target": target,
        "mutant_id": mutant_id,
        "scenario": scenario,
        "exit_status": status,
        "timed_out": timed_out,
        "elapsed_seconds": elapsed,
        "log_sha256": sha256_bytes(output.encode()),
        "module_sha256": sha256_bytes(module_text.encode()),
        "config_sha256": sha256_bytes(config_text.encode()),
        "trace_sha256": None,
        "outcome": "INVALID_OR_INCOMPLETE",
        "trace_validated": False,
    }

    if timed_out:
        result["reason"] = "TIMEOUT_NOT_A_PASS"
        return result

    completed_marker = "Model checking completed. No error has been found."
    if expected == "BASELINE":
        if status == 0 and completed_marker in output:
            result["outcome"] = "BASELINE_COMPLETED"
        else:
            result["reason"] = "BASELINE_DID_NOT_COMPLETE_CLEANLY"
        return result

    if expected == "REACHABILITY":
        marker = f"Error: Invariant NoRejectedOperationReached is violated."
        if status is None or status == 0 or marker not in output:
            result["reason"] = "EXPECTED_REJECTION_REACHABILITY_WITNESS_MISSING"
            return result
        try:
            states, trace_text = read_text_trace(log_path)
            result["trace_sha256"] = sha256_bytes(trace_text.encode())
            expected_op = "initial_claim" if scenario == "reject_claim" else "heartbeat"
            valid = validate_rejection_trace(states, expected_op, require_summary_delta=False)
        except Exception as exc:
            result["reason"] = f"TRACE_VALIDATION_ERROR: {exc}"
            return result
        result["trace_validated"] = valid
        result["outcome"] = "REACHABILITY_WITNESS" if valid else "INVALID_OR_INCOMPLETE"
        if not valid:
            result["reason"] = "TRACE_DID_NOT_REACH_THE_INTENDED_REJECTION_FAMILY"
        return result

    if expected == "MUTANT_INVARIANT":
        marker = f"Error: Invariant {target} is violated."
        if status == 0 and completed_marker in output:
            result["outcome"] = "SURVIVED"
            result["reason"] = "MUTANT_COMPLETED_WITHOUT_TARGET_VIOLATION"
            return result
        if status is None or status == 0 or marker not in output:
            result["reason"] = "EXPECTED_TARGET_INVARIANT_VIOLATION_MISSING"
            return result
    elif expected == "MUTANT_TEMPORAL":
        temporal_marker = re.search(
            r"Temporal properties were violated|Temporal property .* is violated",
            output, flags=re.IGNORECASE
        )
        if status == 0 and completed_marker in output:
            result["outcome"] = "SURVIVED"
            result["reason"] = "MUTANT_COMPLETED_WITHOUT_TARGET_VIOLATION"
            return result
        if status is None or status == 0 or temporal_marker is None:
            result["reason"] = "EXPECTED_TEMPORAL_PROPERTY_VIOLATION_MISSING"
            return result
    else:
        result["reason"] = f"UNKNOWN_EXPECTED_OUTCOME: {expected}"
        return result

    try:
        states, trace_text = read_text_trace(log_path)
        result["trace_sha256"] = sha256_bytes(trace_text.encode())
        valid = validate_mutant_trace(mutant_id or "", scenario or "", states)
    except Exception as exc:
        result["reason"] = f"TRACE_VALIDATION_ERROR: {exc}"
        return result

    result["trace_validated"] = valid
    result["outcome"] = "MUTANT_KILLED" if valid else "INVALID_OR_INCOMPLETE"
    if not valid:
        result["reason"] = "TRACE_DID_NOT_CONFIRM_EXPECTED_MUTATION_AND_PATH"
    return result

def main() -> int:
    root = Path(__file__).resolve().parents[2]
    source_path = root / "formal" / "A2WorkerLeaseGeneration.tla"
    if not source_path.is_file():
        raise SystemExit(f"Missing A2 source: {source_path}")

    source_bytes = source_path.read_bytes()
    actual_blob_sha = git_blob_sha(source_bytes)
    if actual_blob_sha != EXPECTED_A2_GIT_BLOB_SHA:
        raise SystemExit(
            "A2 source Git blob SHA mismatch: "
            f"expected {EXPECTED_A2_GIT_BLOB_SHA}, got {actual_blob_sha}. "
            "Review and deliberately update the pin before running."
        )

    jar_value = os.environ.get("TLA2TOOLS_JAR")
    if not jar_value:
        raise SystemExit("TLA2TOOLS_JAR must point to the pinned tla2tools.jar")
    jar = Path(jar_value).resolve()
    if not jar.is_file():
        raise SystemExit(f"TLA2TOOLS_JAR does not exist: {jar}")
    actual_jar_sha = sha256_bytes(jar.read_bytes())
    if actual_jar_sha != EXPECTED_JAR_SHA256:
        raise SystemExit(
            f"TLA+ JAR SHA-256 mismatch: expected {EXPECTED_JAR_SHA256}, got {actual_jar_sha}"
        )

    budget = int(os.environ.get("TLC_CASE_TIMEOUT_SECONDS", str(DEFAULT_CASE_TIMEOUT)))
    if budget < 1:
        raise SystemExit("TLC_CASE_TIMEOUT_SECONDS must be positive")

    out_value = os.environ.get("TLC_OUT_DIR", str(root / "build/formal/g09-m3-mutation-harness"))
    out_dir = Path(out_value).resolve()
    out_dir.mkdir(parents=True, exist_ok=True)

    java_version = subprocess.run(
        ["java", "-version"], capture_output=True, text=True, check=False
    )
    git_sha = subprocess.run(
        ["git", "rev-parse", "HEAD"], cwd=root, capture_output=True, text=True, check=False
    ).stdout.strip()

    manifest = {
        "experiment": "G09_M3_A2_CLAIM_EVENT_MUTATION_SENSITIVITY",
        "git_sha": git_sha,
        "a2_git_blob_sha": actual_blob_sha,
        "a2_source_sha256": sha256_bytes(source_bytes),
        "tla_tools_jar_sha256": actual_jar_sha,
        "java_version": (java_version.stdout or "") + (java_version.stderr or ""),
        "case_timeout_seconds": budget,
        "workers": ["W0", "W1"],
        "lease_duration": 2,
        "max_generation": 2,
        "max_time": 2,
        "distinct_mutant_variants": len(MUTANTS),
        "path_specific_executions": len(CASES),
    }
    (out_dir / "experiment-manifest.json").write_text(
        json.dumps(manifest, indent=2, sort_keys=True), encoding="utf-8"
    )

    all_results: list[dict[str, Any]] = []
    invalid = 0
    survived = 0

    for case_id, mutant_id, scenario in CASES:
        spec = MUTANTS[mutant_id]
        mutation = "wrong_token" if scenario == "reject_protected" else "none"
        base_module = build_module(source_bytes.decode("utf-8"), scenario)
        mutant_module = build_module(source_bytes.decode("utf-8"), scenario, mutant_id)
        target = spec["target"]
        property_kind = spec["property_kind"]
        case_dir = out_dir / case_id

        print(f"\n===== {case_id}: {mutant_id} / {scenario} =====", flush=True)

        reachability_result = None
        if scenario in {"reject_claim", "reject_protected"}:
            reachability_result = run_tlc(
                case_dir / "reachability",
                base_module,
                make_config("NoRejectedOperationReached", "reachability", mutation),
                jar, budget, "REACHABILITY", "NoRejectedOperationReached",
                mutant_id, scenario
            )
            all_results.append({"case_id": case_id, "phase": "reachability", **reachability_result})
            if reachability_result["outcome"] != "REACHABILITY_WITNESS":
                invalid += 1
                log_file = case_dir / "reachability" / "tlc.log"
                if log_file.is_file():
                    print("REACHABILITY_LOG_TAIL:", log_file.read_text(encoding="utf-8")[-5000:], flush=True)

        baseline = run_tlc(
            case_dir / "baseline",
            base_module,
            make_config(target, property_kind, mutation),
            jar, budget, "BASELINE", target, mutant_id, scenario
        )
        all_results.append({"case_id": case_id, "phase": "baseline", **baseline})
        if baseline["outcome"] != "BASELINE_COMPLETED":
            log_file = case_dir / "baseline" / "tlc.log"
            if log_file.is_file():
                print("BASELINE_LOG_TAIL:", log_file.read_text(encoding="utf-8")[-5000:], flush=True)

        mutant_expected = "MUTANT_TEMPORAL" if property_kind == "temporal" else "MUTANT_INVARIANT"
        mutant = run_tlc(
            case_dir / "mutant",
            mutant_module,
            make_config(target, property_kind, mutation),
            jar, budget, mutant_expected, target, mutant_id, scenario
        )
        all_results.append({"case_id": case_id, "phase": "mutant", **mutant})
        if mutant["outcome"] not in {"MUTANT_KILLED", "SURVIVED"}:
            log_file = case_dir / "mutant" / "tlc.log"
            if log_file.is_file():
                print("MUTANT_LOG_TAIL:", log_file.read_text(encoding="utf-8")[-5000:], flush=True)

        if baseline["outcome"] != "BASELINE_COMPLETED":
            invalid += 1
        if mutant["outcome"] == "SURVIVED":
            survived += 1
        elif mutant["outcome"] != "MUTANT_KILLED":
            invalid += 1

        case_result = {
            "case_id": case_id,
            "mutant_id": mutant_id,
            "family": spec["family"],
            "scenario": scenario,
            "target": target,
            "baseline": baseline["outcome"],
            "mutant": mutant["outcome"],
            "reachability": reachability_result["outcome"] if reachability_result else "NOT_REQUIRED",
        }
        (case_dir / "case-result.json").parent.mkdir(parents=True, exist_ok=True)
        (case_dir / "case-result.json").write_text(
            json.dumps(case_result, indent=2, sort_keys=True), encoding="utf-8"
        )
        print(json.dumps(case_result, sort_keys=True), flush=True)

    (out_dir / "all-results.json").write_text(
        json.dumps(all_results, indent=2, sort_keys=True), encoding="utf-8"
    )

    lines = ["case_id\tphase\toutcome\ttarget\telapsed_seconds\texit_status\ttrace_validated"]
    for item in all_results:
        lines.append(
            "\t".join(str(item.get(k, "")) for k in (
                "case_id", "phase", "outcome", "target", "elapsed_seconds",
                "exit_status", "trace_validated"
            ))
        )
    (out_dir / "summary.tsv").write_text("\n".join(lines) + "\n", encoding="utf-8")

    case_mutants_killed = sum(
        1 for item in all_results if item.get("phase") == "mutant" and item.get("outcome") == "MUTANT_KILLED"
    )
    baseline_completed = sum(
        1 for item in all_results if item.get("phase") == "baseline" and item.get("outcome") == "BASELINE_COMPLETED"
    )
    reachability_witnesses = sum(
        1 for item in all_results if item.get("phase") == "reachability" and item.get("outcome") == "REACHABILITY_WITNESS"
    )
    final = {
        "status": "MUTATION_SENSITIVITY_PASS" if (
            case_mutants_killed == len(CASES)
            and baseline_completed == len(CASES)
            and reachability_witnesses == 2
            and invalid == 0
            and survived == 0
        ) else "MUTATION_SENSITIVITY_INCOMPLETE_OR_FAILED",
        "mutant_variants_declared": len(MUTANTS),
        "path_specific_executions": len(CASES),
        "mutant_path_kills": case_mutants_killed,
        "baseline_completions": baseline_completed,
        "rejection_reachability_witnesses": reachability_witnesses,
        "invalid_or_incomplete_runs": invalid,
        "survived_runs": survived,
        "scope": "Declared mutations and finite focused scenarios only; not proof of invariant completeness, A0/A2 refinement, production correctness, or M3 closure.",
    }
    (out_dir / "final-result.json").write_text(
        json.dumps(final, indent=2, sort_keys=True), encoding="utf-8"
    )
    print(json.dumps(final, indent=2, sort_keys=True), flush=True)
    return 0 if final["status"] == "MUTATION_SENSITIVITY_PASS" else 1

if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as exc:
        print(f"HARNESS_FATAL: {type(exc).__name__}: {exc}", file=sys.stderr)
        raise SystemExit(2)
