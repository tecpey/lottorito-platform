#!/usr/bin/env python3
"""Validate the 12-locale source-authoring registry without asserting linguistic quality."""
import json
from pathlib import Path

EXPECTED = {"en","zh-Hans","es","hi","ru","ar","fr","pt-BR","ja","de","fa","tr"}
REQUIRED = {"locale","script","direction","regional_scope","register","authoring_focus","watchouts"}
ALLOWED_DIRECTIONS = {"ltr","rtl"}

def main() -> int:
    path = Path("docs/en/architecture/chat-translation-locale-authoring.json")
    data = json.loads(path.read_text(encoding="utf-8"))
    assert data["document_id"] == "LOT-CHAT-LOCALE-AUTHORING-001"
    assert data["decision_id"] == "LDR-041"
    assert data["version"] == "1.0.0"
    assert data["status"] == "proposed_authoring_specification_not_locale_content"
    locales = data["locales"]
    ids = [item.get("locale") for item in locales]
    assert len(ids) == len(set(ids)), "duplicate locale identifiers"
    assert set(ids) == EXPECTED, f"locale coverage mismatch: {set(ids) ^ EXPECTED}"
    for item in locales:
        missing = REQUIRED - set(item)
        assert not missing, f"{item.get('locale')}: missing {sorted(missing)}"
        assert item["direction"] in ALLOWED_DIRECTIONS
        assert item["script"].strip()
        assert item["regional_scope"].strip()
        assert item["register"].strip()
        assert item["authoring_focus"] and item["watchouts"]
    assert data["authoring_status"] == "NOT_STARTED"
    assert data["native_review_status"] == "NOT_STARTED"
    assert data["approval_status"] == "NOT_APPROVED"
    assert len(data["constraints"]) >= 8
    print(f"PASS: {len(locales)} unique locale briefs; no authored or approved locale content asserted.")
    return 0

if __name__ == "__main__":
    raise SystemExit(main())
