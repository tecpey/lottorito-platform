#!/usr/bin/env python3
"""Structural blueprint validator only; it cannot validate test quality or qualify people."""
import json
from pathlib import Path

PATH = Path("docs/en/architecture/chat-translation-qualification-assessment.json")
ROLES = {"LSA", "SAR", "TQE", "ADJ"}
REQUIRED_FIELDS = {
    "opaque_item_id", "item_version", "locale", "regional_variety", "role",
    "direction_if_applicable", "domain", "construct", "risk_tier",
    "protected_invariants", "expected_evidence", "critical_failure_rule",
    "exposure_status", "provenance",
}

def main() -> int:
    data = json.loads(PATH.read_text(encoding="utf-8"))
    assert data["document_id"] == "LOT-CHAT-QUALIFICATION-ASSESSMENT-001"
    assert data["decision_id"] == "LDR-043"
    assert data["version"] == "1.0.0"
    assert data["status"] == "proposed_blueprint_not_piloted"
    assert set(data["validity_model"]) == {"validity", "reliability", "fairness"}
    roles = data["roles"]
    ids = [r["role"] for r in roles]
    assert len(ids) == len(set(ids)) and set(ids) == ROLES
    for role in roles:
        assert role["task_families"] and role["critical_gates"]
    assert REQUIRED_FIELDS == set(data["common_item_fields"])
    assert data["rubric_scale"] == [0, 1, 2, 3]
    assert len(data["rubric_labels"]) == 4
    assert data["thresholds"]["status"] == "NOT_SET_PENDING_PILOT_AND_UNCERTAINTY_ANALYSIS"
    assert data["thresholds"]["pass_mark"] is None
    assert data["thresholds"]["minimum_sample_size"] is None
    assert data["thresholds"]["reliability_threshold"] is None
    assert data["thresholds"]["critical_gates_non_compensatory"] is True
    assert data["security"]["repository_visibility"] == "PUBLIC"
    assert "answer_keys" in data["security"]["prohibited_public_artifacts"]
    assert data["security"]["operational_item_bank"] == "PRIVATE_CONTROLLED_SYSTEM_NOT_SELECTED"
    baseline = data["baseline"]
    assert baseline["forms_piloted"] == 0
    assert baseline["candidates_assessed"] == 0
    assert baseline["assessor_calibrations"] == 0
    assert baseline["measurement_studies"] == 0
    assert baseline["qualified_people_evidenced"] == 0
    assert baseline["locales_approved_for_source_or_release"] == []
    print("PASS: assessment blueprint structure, role separation, secure-bank boundary and non-approval baseline.")
    print("Scope: structural validation only; no test validity, reliability, fairness, language quality or candidate competence is established.")
    return 0

if __name__ == "__main__":
    raise SystemExit(main())
