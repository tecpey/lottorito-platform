#!/usr/bin/env python3
"""Structural guard for LOT-CHAT-AI-ENGINE-001; not a quality/security audit."""
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
EN = ROOT / "docs/en/architecture/chat-ai-translation-engine.md"
FA = ROOT / "docs/fa/architecture/chat-ai-translation-engine.md"
REG = ROOT / "docs/en/architecture/chat-ai-translation-engine.json"

def fail(message: str) -> None:
    raise SystemExit(f"FAIL: {message}")

for path in (EN, FA, REG):
    if not path.is_file():
        fail(f"missing required artifact: {path.relative_to(ROOT)}")

en = EN.read_text(encoding="utf-8")
fa = FA.read_text(encoding="utf-8")
data = json.loads(REG.read_text(encoding="utf-8"))

for marker in ("LOT-CHAT-AI-ENGINE-001", "LDR-044", "no provider/model selected", "GPT-4.2"):
    if marker not in en:
        fail(f"English architecture missing marker: {marker}")
for marker in ("LOT-CHAT-AI-ENGINE-001", "LDR-044", "هیچ Provider یا مدلی انتخاب نشده", "GPT-4.2"):
    if marker not in fa:
        fail(f"Persian architecture missing marker: {marker}")

if data.get("document_id") != "LOT-CHAT-AI-ENGINE-001":
    fail("wrong document_id")
if data.get("decision_id") != "LDR-044":
    fail("wrong decision_id")
if data.get("status") != "PROPOSED_NOT_APPROVED":
    fail("status must remain proposed")
if data.get("provider_selection", {}).get("selected") is not None:
    fail("a provider must not be preselected")
if data.get("provider_selection", {}).get("approved") is not False:
    fail("provider approval must remain false")
if data.get("runtime_implemented") is not False or data.get("real_customer_data_authorized") is not False:
    fail("runtime/data authorization non-claims must remain false")

expected = {"gpt-6-luna", "gpt-6.1-terra", "gpt-6.1-sol", "gpt-6.2-sol", "gpt-6.2-astra"}
actual = {x.get("id") for x in data.get("model_candidates", [])}
if actual != expected:
    fail("candidate model inventory differs from approved research snapshot")
excluded = {x.get("id"): x.get("status") for x in data.get("model_exclusions", [])}
if excluded.get("GPT-4.2") != "UNVERIFIED_NOT_IN_PUBLIC_CATALOGUE":
    fail("GPT-4.2 must remain unverified, not represented as available")
if any(excluded.get(x) != "DEPRECATED_IN_CATALOGUE_NOT_SELECTED" for x in ("gpt-4.1", "gpt-4.1-mini", "gpt-4o", "gpt-4o-mini")):
    fail("legacy deprecated-model disposition mismatch")
if len(data.get("pilot_pairs", [])) != 6 or data.get("target_pairs") != 132:
    fail("pilot tranche must remain six directions and full target 132")
if data.get("qualified_pairs") != 0 or data.get("benchmark_runs") != 0 or data.get("api_access_tests") != 0:
    fail("baseline evidence counts must remain zero")
if data.get("ai_assessment_boundary", {}).get("final_adjudicator") is not False:
    fail("AI must not become final adjudicator")

print("PASS: LOT-CHAT-AI-ENGINE-001 bilingual structural and governance checks")
print("LIMIT: no model quality, API access, legal, privacy, security or runtime behavior is proven")
