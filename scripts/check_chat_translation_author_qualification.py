#!/usr/bin/env python3
"""Structural validation only; never qualifies a person or evaluates competence."""
import json
from pathlib import Path

EXPECTED_ROLES = {"LSA", "SAR", "TQE", "ADJ"}
EXPECTED_STATES = {"NOT_ASSESSED","EVIDENCE_PENDING","ASSESSMENT_SCHEDULED","ASSESSED","QUALIFIED_SCOPED","PROVISIONAL_SUPERVISED","REMEDIATION_REQUIRED","NOT_QUALIFIED","SUSPENDED","EXPIRED"}

def main() -> int:
    data = json.loads(Path("docs/en/architecture/chat-translation-author-qualification.json").read_text(encoding="utf-8"))
    assert data["document_id"] == "LOT-CHAT-AUTHOR-QUALIFICATION-001"
    assert data["decision_id"] == "LDR-042"
    roles = data["roles"]
    ids = [r["role"] for r in roles]
    assert len(ids) == len(set(ids)) and set(ids) == EXPECTED_ROLES
    for role in roles:
        assert role["name"].strip() and role["must_pass"]
        assert all(x in data["competency_domains"] or x in {"source_target_language_competence","translation_evaluation","source_review_method","independence","mqm_error_severity","adjudication_method","intent_first_authoring"} for x in role["must_pass"])
    assert set(data["decision_states"]) == EXPECTED_STATES
    assert data["baseline"]["candidate_assessments"] == 0
    assert data["baseline"]["qualified_people_evidenced"] == 0
    assert data["baseline"]["calibration_runs"] == 0
    assert data["baseline"]["locale_production_approved"] is False
    assert data["thresholds"]["status"] == "NOT_SET_PENDING_PILOT_AND_UNCERTAINTY_ANALYSIS"
    assert data["thresholds"]["critical_gates_non_compensatory"] is True
    assert len(data["critical_gates"]) >= 6
    print("PASS: role separation, qualification states, critical gates and zero-approval baseline are structurally valid.")
    return 0

if __name__ == "__main__":
    raise SystemExit(main())
