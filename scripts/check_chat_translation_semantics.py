#!/usr/bin/env python3
"""Validate semantic atoms and scoped Live Chat context fixtures.

Structural validation only: this does not prove that the atoms are linguistically
complete, that locale-native messages express them, or that any translation passes.
"""
from __future__ import annotations

import csv
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "docs/en/architecture/chat-translation-challenge-cases.csv"
ATOMS = ROOT / "docs/en/architecture/chat-translation-semantic-atoms.json"
FIXTURES = ROOT / "docs/en/architecture/chat-translation-context-fixtures.json"
ANCHORS = ROOT / "docs/en/architecture/chat-translation-annotation-anchors.csv"

ATOM_FIELDS = {
    "atom_id", "facet", "predicate", "arguments", "polarity", "modality",
    "condition", "temporal_scope", "domain_scope", "discourse_function",
    "ambiguity_and_invariant", "risk_tier",
}
POLARITIES = {"positive", "negative", "unresolved"}
RISK_TIERS = {"LOW", "MEDIUM", "HIGH", "CRITICAL"}
ANCHOR_COLUMNS = {"anchor_id", "scenario_id", "construct", "expected_invariant", "controlled_error_mutant", "risk_tier", "reviewer_task", "execution_status", "potential_error_severity"}


def load_json(path: Path):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, UnicodeError, json.JSONDecodeError) as exc:
        raise ValueError(f"Cannot load {path.relative_to(ROOT)}: {exc}") from exc


def load_source():
    try:
        with SOURCE.open("r", encoding="utf-8-sig", newline="") as handle:
            reader = csv.DictReader(handle, strict=True)
            rows = list(reader)
    except (OSError, UnicodeError, csv.Error) as exc:
        raise ValueError(f"Cannot load source challenge CSV: {exc}") from exc
    return rows


def load_anchors():
    try:
        with ANCHORS.open("r", encoding="utf-8-sig", newline="") as handle:
            reader = csv.DictReader(handle, strict=True)
            rows = list(reader)
    except (OSError, UnicodeError, csv.Error) as exc:
        raise ValueError(f"Cannot load annotation anchor CSV: {exc}") from exc
    return rows, reader.fieldnames or []


def main() -> int:
    errors: list[str] = []
    try:
        source_rows = load_source()
        atom_doc = load_json(ATOMS)
        fixture_doc = load_json(FIXTURES)
        anchor_rows, anchor_headers = load_anchors()
    except ValueError as exc:
        print(f"Semantic atom/context validation: FAILED\n - {exc}")
        return 1

    missing_anchor_columns = ANCHOR_COLUMNS - set(anchor_headers)
    if missing_anchor_columns:
        errors.append(f"Anchor CSV missing columns: {sorted(missing_anchor_columns)}")
    if len(anchor_rows) != 12:
        errors.append(f"Expected 12 annotation anchor specifications; found {len(anchor_rows)}")
    anchor_ids = [r.get("anchor_id", "") for r in anchor_rows]
    if len(anchor_ids) != len(set(anchor_ids)) or any(not x for x in anchor_ids):
        errors.append("Anchor IDs must be non-empty and unique")
    if any(r.get("execution_status") != "SPECIFIED_NOT_EXECUTED" for r in anchor_rows):
        errors.append("Anchor specifications must not be marked executed")
    if any(r.get("potential_error_severity") not in {"CRITICAL", "MAJOR", "MINOR"} for r in anchor_rows):
        errors.append("Anchor potential_error_severity must be CRITICAL, MAJOR or MINOR")

    source_by_id = {r.get("scenario_id", ""): r for r in source_rows}
    if len(source_rows) != 48 or len(source_by_id) != 48 or "" in source_by_id:
        errors.append("Source challenge inventory must contain exactly 48 unique non-empty IDs")

    if atom_doc.get("document_id") != "LOT-CHAT-SEMANTIC-ATOMS-001":
        errors.append("Unexpected semantic atom document_id")
    if atom_doc.get("schema_version") != "1.0.0":
        errors.append("Unexpected semantic atom schema_version")
    if atom_doc.get("status") != "proposed_semantic_test_oracle_not_gold_translation":
        errors.append("Semantic atom status must retain the non-gold, proposed status")

    atom_cases = atom_doc.get("cases")
    if not isinstance(atom_cases, list) or len(atom_cases) != 48:
        errors.append("Semantic atom register must contain exactly 48 case records")
        atom_cases = atom_cases if isinstance(atom_cases, list) else []

    atom_by_id: dict[str, dict] = {}
    atom_ids: set[str] = set()
    for case in atom_cases:
        case_id = case.get("scenario_id", "")
        if not case_id or case_id in atom_by_id:
            errors.append(f"Empty or duplicate semantic case ID: {case_id!r}")
            continue
        atom_by_id[case_id] = case
        if case.get("source_seed_status") != "ENGLISH_SEED_NOT_GOLD":
            errors.append(f"{case_id}: source seed must not be represented as gold")
        atoms = case.get("atoms")
        if not isinstance(atoms, list) or not atoms:
            errors.append(f"{case_id}: at least one semantic atom is required")
            continue
        for atom in atoms:
            missing = ATOM_FIELDS - set(atom)
            if missing:
                errors.append(f"{case_id}: atom missing fields {sorted(missing)}")
                continue
            atom_id = atom.get("atom_id", "")
            if not atom_id or atom_id in atom_ids:
                errors.append(f"{case_id}: empty or duplicate atom_id {atom_id!r}")
            atom_ids.add(atom_id)
            if atom.get("polarity") not in POLARITIES:
                errors.append(f"{atom_id}: invalid polarity")
            if atom.get("risk_tier") not in RISK_TIERS:
                errors.append(f"{atom_id}: invalid risk_tier")
            args = atom.get("arguments")
            if not isinstance(args, dict) or not {"subject", "object"} <= set(args):
                errors.append(f"{atom_id}: arguments must contain subject and object")
            for field in ("predicate", "facet", "modality", "condition",
                          "temporal_scope", "domain_scope", "discourse_function",
                          "ambiguity_and_invariant"):
                if not isinstance(atom.get(field), str) or not atom[field].strip():
                    errors.append(f"{atom_id}: empty or invalid {field}")

    if set(atom_by_id) != set(source_by_id):
        errors.append(
            f"Scenario parity mismatch: missing={sorted(set(source_by_id)-set(atom_by_id))}; "
            f"extra={sorted(set(atom_by_id)-set(source_by_id))}"
        )

    for case_id in sorted(set(source_by_id) & set(atom_by_id)):
        source = source_by_id[case_id]
        case = atom_by_id[case_id]
        case_atoms = case.get("atoms")
        if not isinstance(case_atoms, list) or not case_atoms:
            continue
        if source.get("risk_tier") != case_atoms[0].get("risk_tier"):
            errors.append(f"{case_id}: risk tier differs from source inventory")
        if any(a.get("risk_tier") != source.get("risk_tier") for a in case_atoms):
            errors.append(f"{case_id}: inconsistent risk tier within atom set")

    if len(atom_ids) != 84:
        errors.append(f"Expected 84 unique semantic atom IDs; found {len(atom_ids)}")

    for anchor in anchor_rows:
        case_id = anchor.get("scenario_id", "")
        source = source_by_id.get(case_id)
        if source is None:
            errors.append(f"{anchor.get('anchor_id')}: anchor references unknown scenario {case_id}")
        elif anchor.get("risk_tier") != source.get("risk_tier"):
            errors.append(f"{anchor.get('anchor_id')}: anchor risk tier differs from source scenario")
        for field in ("construct", "expected_invariant", "controlled_error_mutant", "reviewer_task"):
            if not anchor.get(field, "").strip():
                errors.append(f"{anchor.get('anchor_id')}: empty required field {field}")

    required_semantic_checks = {
        "FIN-002": lambda a: any(x.get("arguments", {}).get("object") == "+125.50 USD" for x in a)
                          and any(x.get("arguments", {}).get("object") == "-125.50 USD" for x in a),
        "SEC-001": lambda a: any(x.get("polarity") == "negative" and "prohibition" in x.get("modality", "") for x in a),
        "CTX-004": lambda a: any(x.get("modality") == "permission" for x in a)
                          and any(x.get("modality") == "obligation_prohibition" for x in a),
        "CTX-005": lambda a: any(x.get("condition") == "if_review_approved" for x in a),
        "OPS-006": lambda a: any(x.get("ambiguity_and_invariant", "").find("data_access_boundary") >= 0 for x in a),
        "FMT-007": lambda a: {x.get("arguments", {}).get("subject") for x in a} >=
                             {"object.status", "object.amount", "object.currency"},
    }
    for case_id, check in required_semantic_checks.items():
        case = atom_by_id.get(case_id)
        if case and not check(case.get("atoms", [])):
            errors.append(f"{case_id}: required semantic invariant missing")

    if fixture_doc.get("document_id") != "LOT-CHAT-CONTEXT-FIXTURES-001":
        errors.append("Unexpected context fixture document_id")
    if fixture_doc.get("status") != "abstract_fixture_specification_not_locale_realizations":
        errors.append("Context fixtures must retain abstract/non-locale-realization status")

    fixtures = fixture_doc.get("fixtures")
    expected_fixture_ids = {"GEN-007", "CTX-001", "CTX-002", "OPS-006"}
    fixture_by_case: dict[str, dict] = {}
    if not isinstance(fixtures, list) or len(fixtures) != 4:
        errors.append("Context fixture register must contain exactly four multi-turn fixtures")
        fixtures = fixtures if isinstance(fixtures, list) else []
    for fixture in fixtures:
        case_id = fixture.get("scenario_id", "")
        if not case_id or case_id in fixture_by_case:
            errors.append(f"Empty or duplicate context fixture scenario: {case_id!r}")
            continue
        fixture_by_case[case_id] = fixture
        turns = fixture.get("visible_turns")
        turn_ids = [t.get("turn_id") for t in turns] if isinstance(turns, list) else []
        if not turn_ids or len(turn_ids) != len(set(turn_ids)):
            errors.append(f"{case_id}: visible turn IDs must be non-empty and unique")
        if fixture.get("translation_input_turn_ids") != turn_ids:
            errors.append(f"{case_id}: translation input must be the exact ordered visible-turn allow-list")
        if not fixture.get("forbidden_context"):
            errors.append(f"{case_id}: forbidden_context must be explicit")
        if not fixture.get("negative_variant"):
            errors.append(f"{case_id}: negative_variant is required")
        if not fixture.get("expected_behavior"):
            errors.append(f"{case_id}: expected_behavior is required")

    if set(fixture_by_case) != expected_fixture_ids:
        errors.append(
            f"Context fixture coverage mismatch: expected={sorted(expected_fixture_ids)}, "
            f"actual={sorted(fixture_by_case)}"
        )
    source_multi = {
        r["scenario_id"] for r in source_rows if r.get("interaction_shape") == "multi_turn"
    }
    if source_multi != expected_fixture_ids:
        errors.append(
            f"Multi-turn source inventory changed: expected fixtures {sorted(expected_fixture_ids)}, "
            f"found {sorted(source_multi)}"
        )

    if errors:
        print("Semantic atom/context validation: FAILED")
        for error in errors:
            print(f" - {error}")
        return 1

    print(
        "Semantic atom/context validation: PASSED "
        f"({len(atom_by_id)} scenarios; {len(atom_ids)} unique atoms; "
        f"{len(fixture_by_case)} ordered context fixtures; {len(anchor_rows)} anchor specifications; critical semantic invariants checked)."
    )
    print(
        "Scope: structural and declared-invariant validation only; no locale-native authoring, "
        "translation quality, provider, runtime, privacy certification or release qualification."
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
