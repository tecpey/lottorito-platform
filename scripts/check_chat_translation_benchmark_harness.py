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
    "vertexai", "google.cloud", "boto3", "botocore", "azure",
}


def scan_python_source(source, filename="<memory>"):
    """Return forbidden imports and dynamic execution calls found by AST."""
    try:
        tree = ast.parse(source, filename=filename)
    except SyntaxError as exc:
        return [f"{filename}: syntax error: {exc}"]
    findings = []
    dynamic_import_names = {"__import__"}
    dynamic_eval_names = {"eval", "exec"}
    importlib_names = {"importlib"}
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for alias in node.names:
                if alias.name == "importlib":
                    importlib_names.add(alias.asname or alias.name)
        elif isinstance(node, ast.ImportFrom):
            module = node.module or ""
            for alias in node.names:
                if module == "importlib" and alias.name == "import_module":
                    dynamic_import_names.add(alias.asname or alias.name)
                if module == "builtins" and alias.name == "__import__":
                    dynamic_import_names.add(alias.asname or alias.name)
                if module == "builtins" and alias.name in {"eval", "exec"}:
                    dynamic_eval_names.add(alias.asname or alias.name)
        if isinstance(node, ast.Import):
            modules = [alias.name for alias in node.names]
        elif isinstance(node, ast.ImportFrom):
            modules = [node.module or ""]
        else:
            modules = []
        for module in modules:
            if any(module == root or module.startswith(root + ".") for root in FORBIDDEN_IMPORT_ROOTS):
                findings.append(f"{filename}:{node.lineno}: forbidden import {module}")
        if isinstance(node, ast.Call):
            func = node.func
            if isinstance(func, ast.Name):
                if func.id in dynamic_import_names:
                    findings.append(f"{filename}:{node.lineno}: forbidden dynamic import {func.id}")
                if func.id in dynamic_eval_names:
                    findings.append(f"{filename}:{node.lineno}: forbidden dynamic execution {func.id}")
            elif isinstance(func, ast.Attribute):
                if func.attr == "import_module" and isinstance(func.value, ast.Name) and func.value.id in importlib_names:
                    findings.append(f"{filename}:{node.lineno}: forbidden dynamic import_module")
                if isinstance(func.value, ast.Name) and func.value.id == "builtins" and func.attr in {"__import__", "eval", "exec"}:
                    findings.append(f"{filename}:{node.lineno}: forbidden builtins dynamic execution/import")
            if (isinstance(func, ast.Name) and func.id == "getattr" and len(node.args) >= 2
                and isinstance(node.args[0], ast.Name) and node.args[0].id in {"builtins", "__builtins__", "importlib"}
                and isinstance(node.args[1], ast.Constant)
                and node.args[1].value in {"__import__", "eval", "exec", "import_module"}):
                findings.append(f"{filename}:{node.lineno}: forbidden indirect dynamic import/execution lookup")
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
for marker in ("not an execution sandbox", "`builtins.__dict__`", "customer_data_used=false"):
    if marker not in en:
        fail("English security/privacy boundary documentation missing: " + marker)
for marker in ("نه Sandbox اجرایی", "`builtins.__dict__`", "customer_data_used=false"):
    if marker not in fa:
        fail("Persian security/privacy boundary documentation missing: " + marker)
schema = json.loads(SCHEMA.read_text(encoding="utf-8"))
fixture = json.loads(FIXTURE.read_text(encoding="utf-8"))
if schema.get("$id") != "LOT-CHAT-BENCHMARK-HARNESS-INPUT-001":
    fail("input schema identity mismatch")
locale_properties = schema["properties"]["cases"]["items"]["properties"]
if schema["properties"]["description"].get("maxLength") != 2000:
    fail("description resource bound is missing from schema")
if locale_properties["source_text"].get("maxLength") != 20000:
    fail("source text resource bound is missing from schema")
if locale_properties["protected_tokens"].get("maxItems") != 100 or locale_properties["protected_tokens"]["items"].get("maxLength") != 512:
    fail("protected-token resource bounds are missing from schema")
if locale_properties["mock_sequence"].get("maxItems") != 10:
    fail("mock-event resource bound is missing from schema")
expected_error_categories = [
    "rate_limit", "server_overloaded", "transient_timeout", "authentication", "authorization",
    "quota", "billing", "invalid_request", "unsupported_configuration", "policy", "refusal", "unknown",
]
if locale_properties["mock_sequence"]["items"]["oneOf"][1]["properties"]["category"].get("enum") != expected_error_categories:
    fail("mock error category allow-list is missing or out of sync")
locale_pattern = "^[A-Za-z]{2,8}(-[A-Za-z0-9]{1,8})*$"
if any(locale_properties[key].get("pattern") != locale_pattern for key in ("source_locale", "target_locale")):
    fail("input schema locale-tag pattern mismatch")
if locale_properties["case_id"].get("pattern") != "^(SMOKE|CASE)-[A-Z0-9]{1,32}(-[A-Z0-9]{1,16})*$" or locale_properties["case_id"].get("minLength") != 6:
    fail("opaque synthetic case identifier pattern/minimum length is missing")
if locale_properties["scenario_id"].get("pattern") != "^(GEN|FIN|SEC|CTX|FMT|OPS)-[A-Z0-9]{1,32}(-[A-Z0-9]{1,16})*$" or locale_properties["scenario_id"].get("minLength") != 5:
    fail("synthetic scenario-family identifier pattern/minimum length is missing")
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
    "from importlib import import_module as load; load('requests')",
    "from builtins import __import__ as imp; imp('socket')",
    "import importlib as il; il.import_module('http.client')",
    "import importlib; getattr(importlib, 'import_module')('requests')",
    "import builtins; getattr(builtins, '__import__')('socket')",
)
if any(not scan_python_source(sample) for sample in negative_sources):
    fail("AST guard negative-control self-test failed")
print("PASS: LOT-CHAT-BENCHMARK-HARNESS-001 structural/governance checks")
print("LIMIT: no external API, model quality, semantic validity, tenant isolation, privacy or production behavior is proven")
