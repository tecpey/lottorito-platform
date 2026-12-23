#!/usr/bin/env python3
"""Structural/governance validation only; not statistical or translation-quality evidence."""
import json
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
EN=ROOT/"docs/en/architecture/chat-model-benchmark.md"
FA=ROOT/"docs/fa/architecture/chat-model-benchmark.md"
REG=ROOT/"docs/en/architecture/chat-model-benchmark.json"
def fail(m): raise SystemExit("FAIL: "+m)
for p in (EN,FA,REG):
 if not p.is_file(): fail("missing "+str(p.relative_to(ROOT)))
en,fa=EN.read_text(encoding="utf-8"),FA.read_text(encoding="utf-8")
d=json.loads(REG.read_text(encoding="utf-8"))
for m in ("LOT-CHAT-MODEL-BENCHMARK-001","LDR-045","GPT-4.2","Fixed Challenge Suite","Representative Corpus","NO QUALIFICATION / KEEP DISABLED"):
 if m not in en: fail("English doc missing "+m)
for m in ("LOT-CHAT-MODEL-BENCHMARK-001","LDR-045","GPT-4.2","Fixed Challenge Suite","Representative Corpus","NO QUALIFICATION / KEEP DISABLED"):
 if m not in fa: fail("Persian doc missing "+m)
if d.get("document_id")!="LOT-CHAT-MODEL-BENCHMARK-001" or d.get("decision_id")!="LDR-045": fail("document identity mismatch")
if d.get("status")!="PROPOSED_NOT_EXECUTED": fail("status must remain proposed/not executed")
if d.get("target_directions")!=132 or d.get("qualified_directions")!=0: fail("direction baseline mismatch")
if any(d.get(k)!=0 for k in ("protocol_execution_count","api_eligibility_tests","benchmark_runs")): fail("execution baseline must remain zero")
expected={"gpt-6-luna","gpt-6.1-terra","gpt-6.1-sol","gpt-6.2-sol","gpt-6.2-astra"}
if {x.get("id") for x in d.get("candidate_models",[])}!=expected: fail("candidate inventory mismatch")
if d.get("gpt_4_2",{}).get("status")!="UNVERIFIED_NOT_LISTED_IN_PUBLIC_CATALOGUE_SNAPSHOT": fail("GPT-4.2 disposition mismatch")
if d.get("representative_corpus",{}).get("approved") is not False: fail("representative corpus must not be approved")
if d.get("approval",{}).get("model_selected") is not False or d.get("approval",{}).get("runtime_authorized") is not False or d.get("approval",{}).get("real_customer_data_authorized") is not False: fail("approval boundary mismatch")
if d.get("challenge_suite",{}).get("case_count")!=48 or d.get("challenge_suite",{}).get("usage")!="DIAGNOSTIC_NOT_PREVALENCE": fail("challenge suite boundary mismatch")
if len(d.get("initial_directions",[]))!=6: fail("initial tranche mismatch")
if d.get("human_evaluation",{}).get("independent_annotators")!=2 or d.get("human_evaluation",{}).get("third_adjudicator_required_for_material_disagreement_and_critical_errors") is not True: fail("human review controls mismatch")
if d.get("metrics",{}).get("hard_critical_gates_non_compensatory") is not True or d.get("metrics",{}).get("llm_judge")!="EVALUATOR_CANDIDATE_ONLY; MUST BE CALIBRATED AGAINST HUMAN": fail("metric authority boundary mismatch")
if d.get("statistics",{}).get("sample_size")!="POWER_AND_RISK_BASED; NO FIXED_N": fail("sample size must not be arbitrary")
print("PASS: LOT-CHAT-MODEL-BENCHMARK-001 bilingual structural/governance checks")
print("LIMIT: no benchmark execution, statistical validity, human annotation, model quality, API access, privacy, security or runtime behavior is proven")
