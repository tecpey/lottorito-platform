#!/usr/bin/env python3
"""Validate the 48 case-level Live Chat translation test contracts.

This checks catalogue structure and parity only. It does not execute translation,
establish linguistic quality, or qualify any language direction or provider.
"""
from __future__ import annotations

import csv
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "docs/en/architecture/chat-translation-challenge-cases.csv"
CONTRACTS = ROOT / "docs/en/architecture/chat-translation-test-contracts.csv"

SOURCE_COLUMNS = {
    "scenario_id", "risk_tier", "interaction_shape", "semantic_atoms",
    "protected_tokens", "critical_failure_examples", "expected_handling",
}
CONTRACT_COLUMNS = {
    "contract_id", "scenario_id", "contract_version", "risk_tier",
    "interaction_shape", "fixture_preconditions", "required_semantic_assertions",
    "prohibited_mutations", "protected_spans", "deterministic_oracles",
    "human_oracles", "hard_fail_policy", "expected_behavior", "execution_status",
}


def read_csv(path: Path, expected: set[str]) -> tuple[list[dict[str, str]], list[str]]:
    errors: list[str] = []
    try:
        with path.open("r", encoding="utf-8-sig", newline="") as handle:
            reader = csv.DictReader(handle, strict=True)
            headers = reader.fieldnames or []
            if len(headers) != len(set(headers)):
                errors.append(f"{path.relative_to(ROOT)}: duplicate column names")
            missing = expected - set(headers)
            if missing:
                errors.append(
                    f"{path.relative_to(ROOT)}: missing columns {sorted(missing)}"
                )
            rows = list(reader)
    except (OSError, UnicodeError, csv.Error) as exc:
        return [], [f"Cannot read {path.relative_to(ROOT)}: {exc}"]

    for number, row in enumerate(rows, start=2):
        if None in row:
            errors.append(
                f"{path.relative_to(ROOT)}:{number}: row has more fields than header"
            )
        if any(value is None for value in row.values()):
            errors.append(
                f"{path.relative_to(ROOT)}:{number}: row has fewer fields than header"
            )
    return rows, errors


def main() -> int:
    source_rows, errors = read_csv(SOURCE, SOURCE_COLUMNS)
    contract_rows, contract_errors = read_csv(CONTRACTS, CONTRACT_COLUMNS)
    errors.extend(contract_errors)

    if len(source_rows) != 48:
        errors.append(f"Expected 48 source challenge rows; found {len(source_rows)}")
    if len(contract_rows) != 48:
        errors.append(f"Expected 48 contract rows; found {len(contract_rows)}")

    source_by_id: dict[str, dict[str, str]] = {}
    for row in source_rows:
        case_id = row.get("scenario_id", "")
        if not case_id:
            errors.append("Source row has an empty scenario_id")
        elif case_id in source_by_id:
            errors.append(f"Duplicate source scenario_id: {case_id}")
        else:
            source_by_id[case_id] = row

    contract_by_id: dict[str, dict[str, str]] = {}
    for row in contract_rows:
        case_id = row.get("scenario_id", "")
        if not case_id:
            errors.append("Contract row has an empty scenario_id")
        elif case_id in contract_by_id:
            errors.append(f"Duplicate contract scenario_id: {case_id}")
        else:
            contract_by_id[case_id] = row
        if row.get("contract_id") != f"TC-{case_id}":
            errors.append(f"{case_id}: contract_id must be TC-{case_id}")
        if row.get("contract_version") != "1.0.0":
            errors.append(f"{case_id}: unexpected contract_version")
        if row.get("execution_status") != "SPECIFIED_NOT_EXECUTED":
            errors.append(f"{case_id}: documentation must not mark execution as complete")
        for field in (
            "fixture_preconditions", "required_semantic_assertions",
            "prohibited_mutations", "deterministic_oracles", "human_oracles",
            "hard_fail_policy", "expected_behavior",
        ):
            if not row.get(field, "").strip():
                errors.append(f"{case_id}: empty required contract field {field}")

    if set(source_by_id) != set(contract_by_id):
        missing = sorted(set(source_by_id) - set(contract_by_id))
        extra = sorted(set(contract_by_id) - set(source_by_id))
        if missing:
            errors.append(f"Missing contracts for source cases: {missing}")
        if extra:
            errors.append(f"Contracts without source cases: {extra}")

    for case_id in sorted(set(source_by_id) & set(contract_by_id)):
        source = source_by_id[case_id]
        contract = contract_by_id[case_id]
        for field in ("risk_tier", "interaction_shape"):
            if source.get(field) != contract.get(field):
                errors.append(f"{case_id}: {field} mismatch")
        if source.get("protected_tokens", "") != contract.get("protected_spans", ""):
            errors.append(f"{case_id}: protected span manifest mismatch")
        if source.get("semantic_atoms", "") != contract.get("required_semantic_assertions", ""):
            errors.append(f"{case_id}: semantic assertion seed mismatch")
        if source.get("interaction_shape") == "multi_turn" and (
            "exact_ordered_context_fixture_required"
            not in contract.get("fixture_preconditions", "")
        ):
            errors.append(f"{case_id}: multi-turn context fixture requirement missing")
        if source.get("risk_tier") == "CRITICAL" and not contract.get(
            "hard_fail_policy", ""
        ).startswith("NON_COMPENSATORY:"):
            errors.append(f"{case_id}: critical non-compensatory gate missing")

    required_special_oracles = {
        "OPS-006": "tenant_and_conversation_context_boundary_negative_test",
        "OPS-007": "tenant_scoped_glossary_positive_and_cross_tenant_negative_test",
        "OPS-008": "explicit_locale_preference_over_browser_detection_state_test",
        "FMT-007": "json_parse_success",
        "FMT-006": "bidi_render_and_logical_order",
        "OPS-004": "original_immutable_and_explicitly_labelled",
    }
    for case_id, oracle in required_special_oracles.items():
        row = contract_by_id.get(case_id)
        if row and oracle not in row.get("deterministic_oracles", ""):
            errors.append(f"{case_id}: required special oracle missing: {oracle}")

    if errors:
        print("Live Chat test-contract validation: FAILED")
        for error in errors:
            print(f" - {error}")
        return 1

    critical = sum(r.get("risk_tier") == "CRITICAL" for r in contract_rows)
    multi_turn = sum(r.get("interaction_shape") == "multi_turn" for r in contract_rows)
    print(
        "Live Chat test-contract validation: PASSED "
        f"({len(contract_rows)} unique contracts; {critical} critical gates; "
        f"{multi_turn} multi-turn context contracts; protected-span and semantic-seed parity)."
    )
    print(
        "Scope: structural catalogue validation only; no locale fixture, translation, "
        "human review, provider, pair qualification or runtime execution is implied."
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
