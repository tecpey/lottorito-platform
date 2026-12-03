#!/usr/bin/env python3
"""Structural governance checks only; execution tests live in unittest."""
import ast
import json
from pathlib import Path
ROOT = Path(__file__).resolve().parents[1]
EN = ROOT / "docs/en/architecture/chat-translation-benchmark-harness.md"
FA = ROOT / "docs/fa/architecture/chat-translation-benchmark-harness.md"
SCHEMA = ROOT / "docs/en/architecture/chat-translation-benchmark-input.schema.json"
FIXTURE = ROOT / "tests/fixtures/chat_translation_benchmark_smoke.json"
HARNESS = ROOT / "tools/chat_translation_benchmark/harness.py"
FORBIDDEN_IMPORT_ROOTS = {
    "socket", "http", "urllib", "requests", "httpx", "aiohttp",
    "websocket", "websockets", "openai", "anthropic", "cohere",
    "vertexai", "google.cloud.translate",
}


def scan_python_source(source, filename="<memory>"):
    """Return forbidden import/dynamic-execution findings from Python AST."""
    try:
        tree = ast.parse(source, filename=filename)
    except SyntaxError as exc:
        return [f"{filename}: syntax error: {exc}"]
    findings = []
    for node in ast.walk(tree):
        modules = []
        if isinstance(node, ast.Import):
            modules = [alias.name for alias in node.names]
        elif isinstance(node, ast.ImportFrom):
            modules = [node.module or ""]
        for module in modules:
            if any(module == root or module.startswith(root + ".") for root in FORBIDDEN_IMPORT_ROOTS):
                findings.append(f"{filename}:{node.lineno}: forbidden import {module}")
        if isinstance(node, ast.Call):
            func = node.func
            if isinstance(func, ast.Name) and func.id in {"__import__", "eval", "exec"}:
                findings.append(f"{filename}:{node.lineno}: forbidden dynamic execution/import {func.id}")
            if isinstance(func, ast.Attribute) and func.attr == "import_module":
                findings.append(f"{filename}:{node.lineno}: forbidden dynamic import_module")
    return findings


def fail(message):
    raise SystemExit("FAIL: " + message)
for path in (EN, FA, SCHEMA, FIXTURE, HARNESS):
    if not path.is_file():
        fail("missing " + str(path.relative_to(ROOT)))
en, fa = EN.read_text(encoding="utf-8"), FA.read_text(encoding="utf-8")
for marker in ("LOT-CHAT-BENCHMARK-HARNESS-001", "LDR-046", "NOT_EVALUATED", "SYNTHETIC"):
    if marker not in en or marker not in fa:
        fail("bilingual document marker missing: " + marker)
schema = json.loads(SCHEMA.read_text(encoding="utf-8"))
fixture = json.loads(FIXTURE.read_text(encoding="utf-8"))
if schema.get("$id") != "LOT-CHAT-BENCHMARK-HARNESS-INPUT-001":
    fail("input schema identity mismatch")
locale_properties = schema["properties"]["cases"]["items"]["properties"]
locale_pattern = "^[A-Za-z]{2,8}(-[A-Za-z0-9]{1,8})*$"
if any(locale_properties[key].get("pattern") != locale_pattern for key in ("source_locale", "target_locale")):
    fail("input schema locale-tag pattern mismatch")
if fixture.get("data_classification") != "SYNTHETIC" or len(fixture.get("cases", [])) != 5:
    fail("smoke fixture must contain five synthetic cases")
if any(c.get("expected_status") not in {"MOCK_RESPONSE_SHAPE_AND_TOKEN_CHECKS_PASS", "MOCK_PROVIDER_FAILURE", "MOCK_PROTECTED_TOKEN_REJECTED", "MOCK_RESPONSE_REJECTED"} for c in fixture["cases"]):
    fail("unexpected expected_status")
source = HARNESS.read_text(encoding="utf-8")
for marker in ("class MockProviderAdapter", "external_network_used", "NOT_EVALUATED", "RETRYABLE_CATEGORIES"):
    if marker not in source:
        fail("harness control missing: " + marker)
for path in (ROOT / "tools/chat_translation_benchmark").rglob("*.py"):
    findings = scan_python_source(path.read_text(encoding="utf-8"), str(path.relative_to(ROOT)))
    if findings:
        fail("; ".join(findings))
negative_sources = (
    "import socket as net",
    "from urllib.request import urlopen",
    "__import__('http.client')",
    "import importlib; importlib.import_module('requests')",
    "eval('1 + 1')",
)
if any(not scan_python_source(sample) for sample in negative_sources):
    fail("AST guard negative-control self-test failed")
print("PASS: LOT-CHAT-BENCHMARK-HARNESS-001 structural/governance checks")
print("LIMIT: no external API, model quality, semantic validity, tenant isolation, privacy or production behavior is proven")
