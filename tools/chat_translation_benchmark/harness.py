"""Offline-only benchmark orchestration harness. No network/provider SDK is implemented."""
from __future__ import annotations

import argparse
import copy
import hashlib
import json
import os
import platform
import re
import tempfile
import uuid
from collections import Counter
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Protocol


SCHEMA_VERSION = "1.0.0"
HARNESS_VERSION = "1.0.0"
RETRYABLE_CATEGORIES = {"rate_limit", "server_overloaded", "transient_timeout"}
ALLOWED_ERROR_CATEGORIES = RETRYABLE_CATEGORIES | {
    "authentication", "authorization", "quota", "billing", "invalid_request",
    "unsupported_configuration", "policy", "refusal", "unknown",
}
MAX_ALLOWED_ATTEMPTS = 3
MAX_DATASET_BYTES = 1_048_576
MAX_ARTIFACT_BYTES = 2_097_152
MAX_DESCRIPTION_CHARS = 2_000
MAX_TEXT_CHARS = 20_000
MAX_TOKEN_COUNT = 100
MAX_TOKEN_CHARS = 512
MAX_EVENT_COUNT = 10
MAX_IDENTIFIER_CHARS = 128
MAX_LOCALE_CHARS = 64
MAX_CASE_COUNT = 50
MAX_USAGE_TOKENS = 2_147_483_647
MAX_RETRY_AFTER_MS = 2_147_483_647
MAX_SEED = (1 << 64) - 1
CASE_ID_PATTERN = re.compile(r"(?:SMOKE|CASE)-[A-Z0-9]{1,32}(?:-[A-Z0-9]{1,16})*")
SCENARIO_ID_PATTERN = re.compile(r"(?:GEN|FIN|SEC|CTX|FMT|OPS)-[A-Z0-9]{1,32}(?:-[A-Z0-9]{1,16})*")


class HarnessError(ValueError):
    """Invalid or unsafe harness input or artifact operation."""


@dataclass(frozen=True)
class ProviderFailure(Exception):
    category: str
    retry_after_ms: int | None = None

    @property
    def retryable(self) -> bool:
        return self.category in RETRYABLE_CATEGORIES


class ProviderAdapter(Protocol):
    name: str
    version: str

    def translate(self, request: dict[str, Any]) -> dict[str, Any]:
        """Return {text, usage?}; raise ProviderFailure for classified failures."""


class MockProviderAdapter:
    """Consumes predeclared synthetic events; contains no network behavior."""

    name = "mock"
    version = "1.0.0"

    def __init__(self, cases: list[dict[str, Any]]) -> None:
        _validate_case_collection(cases)
        self._cases_fingerprint = _canonical_hash(cases)
        frozen_cases = copy.deepcopy(cases)
        self._sequences = {case["case_id"]: list(case["mock_sequence"]) for case in frozen_cases}
        self.calls: list[dict[str, Any]] = []

    def translate(self, request: dict[str, Any]) -> dict[str, Any]:
        case_id = request["case_id"]
        self.calls.append({
            "case_id": case_id,
            "attempt": request["attempt"],
            "idempotency_key": request["idempotency_key"],
        })
        sequence = self._sequences.get(case_id, [])
        if not sequence:
            raise ProviderFailure("unknown")
        event = sequence.pop(0)
        if event["type"] == "error":
            raise ProviderFailure(event["category"], event.get("retry_after_ms"))
        return {"text": event["text"], "usage": event.get("usage")}


def _sha256_bytes(value: bytes) -> str:
    return hashlib.sha256(value).hexdigest()


def _canonical_hash(value: Any) -> str:
    payload = json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode("utf-8")
    return _sha256_bytes(payload)


def _unique_object_pairs(pairs: list[tuple[str, Any]]) -> dict[str, Any]:
    result: dict[str, Any] = {}
    for key, value in pairs:
        if key in result:
            raise ValueError("duplicate JSON object key")
        result[key] = value
    return result


def _reject_json_constant(value: str) -> None:
    raise ValueError("non-standard JSON numeric constant")


def _strict_json_loads(value: str | bytes) -> Any:
    if isinstance(value, bytes):
        value = value.decode("utf-8", errors="strict")
    return json.loads(value, object_pairs_hook=_unique_object_pairs, parse_constant=_reject_json_constant)


def _require_bounded_string(value: Any, field: str, maximum: int, *, non_empty: bool = True) -> None:
    if not isinstance(value, str) or (non_empty and not value) or len(value) > maximum:
        raise HarnessError(f"{field} must be a valid string of at most {maximum} characters")
    try:
        value.encode("utf-8", errors="strict")
    except UnicodeEncodeError as exc:
        raise HarnessError(f"{field} contains invalid Unicode scalar values") from exc


def _read_limited(path: Path, maximum: int, field: str) -> bytes:
    try:
        with path.open("rb") as stream:
            raw = stream.read(maximum + 1)
    except OSError as exc:
        raise HarnessError(f"{field} cannot be read") from exc
    if len(raw) > maximum:
        raise HarnessError(f"{field} exceeds the maximum allowed byte size")
    return raw


def _validate_case_collection(cases: Any) -> None:
    """Apply the same structural and resource bounds to every in-memory entry point."""
    if not isinstance(cases, list) or not 1 <= len(cases) <= MAX_CASE_COUNT:
        raise HarnessError(f"cases must contain between 1 and {MAX_CASE_COUNT} entries")
    allowed_expected = {
        "MOCK_RESPONSE_SHAPE_AND_TOKEN_CHECKS_PASS",
        "MOCK_PROVIDER_FAILURE",
        "MOCK_PROTECTED_TOKEN_REJECTED",
        "MOCK_RESPONSE_REJECTED",
    }
    seen: set[str] = set()
    aggregate_text = 0
    required = {
        "case_id", "scenario_id", "source_locale", "target_locale", "source_text",
        "protected_tokens", "mock_sequence", "expected_status",
    }
    locale_pattern = r"[A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8})*"
    for case in cases:
        if not isinstance(case, dict) or set(case) != required:
            raise HarnessError("case fields do not match the strict input contract")
        case_id = case["case_id"]
        scenario_id = case["scenario_id"]
        _require_bounded_string(case_id, "case_id", MAX_IDENTIFIER_CHARS)
        _require_bounded_string(scenario_id, "scenario_id", MAX_IDENTIFIER_CHARS)
        if not CASE_ID_PATTERN.fullmatch(case_id) or not SCENARIO_ID_PATTERN.fullmatch(scenario_id):
            raise HarnessError("case/scenario identifiers must use approved opaque synthetic formats")
        if case_id in seen:
            raise HarnessError("case identifiers must be unique")
        seen.add(case_id)
        for field in ("source_locale", "target_locale"):
            _require_bounded_string(case[field], field, MAX_LOCALE_CHARS)
            if not re.fullmatch(locale_pattern, case[field]):
                raise HarnessError(f"{field} must be a BCP 47-shaped language tag")
        _require_bounded_string(case["source_text"], "source_text", MAX_TEXT_CHARS)
        if (not isinstance(case["protected_tokens"], list)
            or len(case["protected_tokens"]) > MAX_TOKEN_COUNT):
            raise HarnessError("protected_tokens must contain bounded non-empty strings")
        for token in case["protected_tokens"]:
            _require_bounded_string(token, "protected_token", MAX_TOKEN_CHARS)
        if (not isinstance(case["mock_sequence"], list) or not 1 <= len(case["mock_sequence"]) <= MAX_EVENT_COUNT):
            raise HarnessError("mock_sequence must contain between 1 and 10 events")
        if not isinstance(case["expected_status"], str) or case["expected_status"] not in allowed_expected:
            raise HarnessError("unsupported expected_status")
        aggregate_text += len(case["source_text"].encode("utf-8"))
        aggregate_text += sum(len(token.encode("utf-8")) for token in case["protected_tokens"])
        for event in case["mock_sequence"]:
            if not isinstance(event, dict) or not isinstance(event.get("type"), str) or event["type"] not in {"response", "error"}:
                raise HarnessError("invalid mock event")
            if event["type"] == "response":
                if set(event) - {"type", "text", "usage"} or not {"type", "text"}.issubset(event):
                    raise HarnessError("response event fields do not match the input schema")
                _require_bounded_string(event.get("text"), "mock response text", MAX_TEXT_CHARS, non_empty=False)
                aggregate_text += len(event["text"].encode("utf-8"))
                usage = event.get("usage")
                if usage is not None and (
                    not isinstance(usage, dict) or set(usage) != {"input_tokens", "output_tokens"}
                    or any(type(usage.get(key)) is not int or not 0 <= usage[key] <= MAX_USAGE_TOKENS for key in ("input_tokens", "output_tokens"))
                ):
                    raise HarnessError("usage must contain non-negative integer input_tokens/output_tokens")
            else:
                if not {"type", "category"}.issubset(event) or set(event) - {"type", "category", "retry_after_ms"}:
                    raise HarnessError("error event fields do not match the input schema")
                if not isinstance(event["category"], str) or event["category"] not in ALLOWED_ERROR_CATEGORIES:
                    raise HarnessError("mock error category is not in the explicit allow-list")
                delay = event.get("retry_after_ms")
                if delay is not None and (type(delay) is not int or not 0 <= delay <= MAX_RETRY_AFTER_MS):
                    raise HarnessError("retry_after_ms must be a bounded non-negative integer")
    if aggregate_text > MAX_DATASET_BYTES // 2:
        raise HarnessError("dataset text payload exceeds the aggregate byte budget")


def load_dataset(path: Path) -> tuple[dict[str, Any], str]:
    raw = _read_limited(path, MAX_DATASET_BYTES, "dataset")
    try:
        dataset = _strict_json_loads(raw)
    except (UnicodeDecodeError, json.JSONDecodeError, ValueError) as exc:
        raise HarnessError("dataset is not valid strict UTF-8 JSON") from exc
    if not isinstance(dataset, dict) or dataset.get("schema_version") != SCHEMA_VERSION:
        raise HarnessError("unsupported dataset schema_version")
    if set(dataset) - {"schema_version", "data_classification", "description", "cases"}:
        raise HarnessError("dataset contains fields not allowed by the input schema")
    if "description" in dataset:
        _require_bounded_string(dataset["description"], "description", MAX_DESCRIPTION_CHARS, non_empty=False)
    if dataset.get("data_classification") != "SYNTHETIC":
        raise HarnessError("only data_classification=SYNTHETIC is accepted")
    cases = dataset.get("cases")
    if not isinstance(cases, list) or not cases or len(cases) > 50:
        raise HarnessError("cases must contain between 1 and 50 entries")
    seen: set[str] = set()
    allowed_expected = {
        "MOCK_RESPONSE_SHAPE_AND_TOKEN_CHECKS_PASS",
        "MOCK_PROVIDER_FAILURE",
        "MOCK_PROTECTED_TOKEN_REJECTED",
        "MOCK_RESPONSE_REJECTED",
    }
    for case in cases:
        required = {
            "case_id", "scenario_id", "source_locale", "target_locale", "source_text",
            "protected_tokens", "mock_sequence", "expected_status",
        }
        if not isinstance(case, dict) or not required.issubset(case):
            raise HarnessError("case is missing required fields")
        if set(case) != required:
            raise HarnessError("case contains fields not allowed by the input schema")
        case_id = case["case_id"]
        if not isinstance(case_id, str) or not case_id or case_id in seen:
            raise HarnessError("case_id must be non-empty and unique")
        seen.add(case_id)
        _require_bounded_string(case_id, "case_id", MAX_IDENTIFIER_CHARS)
        _require_bounded_string(case["scenario_id"], "scenario_id", MAX_IDENTIFIER_CHARS)
        if not CASE_ID_PATTERN.fullmatch(case_id):
            raise HarnessError("case_id must be an opaque synthetic CASE/SMOKE identifier")
        if not SCENARIO_ID_PATTERN.fullmatch(case["scenario_id"]):
            raise HarnessError("scenario_id must use an approved synthetic scenario-family prefix")
        for field in ("source_locale", "target_locale"):
            _require_bounded_string(case[field], field, MAX_LOCALE_CHARS)
        _require_bounded_string(case["source_text"], "source_text", MAX_TEXT_CHARS)
        locale_pattern = r"[A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8})*"
        for field in ("source_locale", "target_locale"):
            if not re.fullmatch(locale_pattern, case[field]):
                raise HarnessError(f"{field} must be a BCP 47-shaped language tag")
        if (not isinstance(case["protected_tokens"], list)
            or len(case["protected_tokens"]) > MAX_TOKEN_COUNT):
            raise HarnessError("protected_tokens must contain bounded non-empty strings")
        for token in case["protected_tokens"]:
            _require_bounded_string(token, "protected_token", MAX_TOKEN_CHARS)
        if (not isinstance(case["mock_sequence"], list) or not case["mock_sequence"]
            or len(case["mock_sequence"]) > MAX_EVENT_COUNT):
            raise HarnessError("mock_sequence must contain between 1 and 10 events")
        if not isinstance(case["expected_status"], str) or case["expected_status"] not in allowed_expected:
            raise HarnessError("unsupported expected_status")
        for event in case["mock_sequence"]:
            if not isinstance(event, dict) or event.get("type") not in {"response", "error"}:
                raise HarnessError("invalid mock event")
            if event["type"] == "response":
                if not {"type", "text"}.issubset(event) or set(event) - {"type", "text", "usage"}:
                    raise HarnessError("response event fields do not match the input schema")
                _require_bounded_string(event.get("text"), "mock response text", MAX_TEXT_CHARS, non_empty=False)
                usage = event.get("usage")
                if usage is not None and (
                    not isinstance(usage, dict)
                    or set(usage) != {"input_tokens", "output_tokens"}
                    or any(
                        not isinstance(usage.get(key), int)
                        or isinstance(usage.get(key), bool)
                        or not 0 <= usage[key] <= MAX_USAGE_TOKENS
                        for key in ("input_tokens", "output_tokens")
                    )
                ):
                    raise HarnessError("usage must contain non-negative integer input_tokens/output_tokens")
            else:
                if not {"type", "category"}.issubset(event) or set(event) - {"type", "category", "retry_after_ms"}:
                    raise HarnessError("error event fields do not match the input schema")
                category = event.get("category")
                if not isinstance(category, str) or category not in ALLOWED_ERROR_CATEGORIES:
                    raise HarnessError("mock error category is not in the explicit allow-list")
                delay = event.get("retry_after_ms")
                if delay is not None and (
                    not isinstance(delay, int) or isinstance(delay, bool) or not 0 <= delay <= MAX_RETRY_AFTER_MS
                ):
                    raise HarnessError("retry_after_ms must be a non-negative integer")
    aggregate_text = sum(
        len(case["source_text"].encode("utf-8"))
        + sum(len(token.encode("utf-8")) for token in case["protected_tokens"])
        + sum(len(event.get("text", "").encode("utf-8")) for event in case["mock_sequence"] if event["type"] == "response")
        for case in cases
    )
    if aggregate_text > MAX_DATASET_BYTES // 2:
        raise HarnessError("dataset text payload exceeds the aggregate byte budget")
    return dataset, _sha256_bytes(raw)


def _count_overlapping_occurrences(text: str, token: str) -> int:
    """Count all exact occurrences, including character-overlapping matches."""
    if not token:
        raise ValueError("protected tokens must be non-empty")
    count, start = 0, 0
    while True:
        index = text.find(token, start)
        if index < 0:
            return count
        count += 1
        start = index + 1


def _protected_tokens_match(expected: list[str], output: str) -> bool:
    expected_counts = Counter(expected)
    actual_counts = Counter({
        token: _count_overlapping_occurrences(output, token)
        for token in expected_counts
    })
    return expected_counts == actual_counts


def _validate_response(response: dict[str, Any], protected_tokens: list[str]) -> tuple[bool, str]:
    if not isinstance(response, dict) or set(response) not in ({"text"}, {"text", "usage"}):
        return False, "INVALID_RESPONSE_SHAPE"
    if (not isinstance(response.get("text"), str) or not response["text"].strip()
        or len(response["text"]) > MAX_TEXT_CHARS):
        return False, "INVALID_OR_EMPTY_OR_OVERSIZED_RESPONSE_TEXT"
    try:
        response["text"].encode("utf-8", errors="strict")
    except UnicodeEncodeError:
        return False, "INVALID_RESPONSE_UNICODE"
    usage = response.get("usage")
    if usage is not None:
        if not isinstance(usage, dict):
            return False, "INVALID_USAGE_SHAPE"
        if set(usage) != {"input_tokens", "output_tokens"}:
            return False, "INVALID_USAGE_SHAPE"
        for key in ("input_tokens", "output_tokens"):
            value = usage.get(key)
            if not isinstance(value, int) or isinstance(value, bool) or not 0 <= value <= MAX_USAGE_TOKENS:
                return False, "INVALID_USAGE_SHAPE"
    if not _protected_tokens_match(protected_tokens, response["text"]):
        return False, "PROTECTED_TOKEN_MULTIPLICITY_OR_VALUE_MISMATCH"
    return True, "SHAPE_AND_PROTECTED_TOKENS_PASS"


def _stable_order(cases: list[dict[str, Any]], seed: int) -> list[dict[str, Any]]:
    return sorted(cases, key=lambda case: hashlib.sha256(f"{seed}:{case['case_id']}".encode()).hexdigest())


def execute_run(
    dataset: dict[str, Any],
    dataset_sha256: str,
    adapter: ProviderAdapter,
    *,
    seed: int = 1,
    max_attempts: int = 2,
    run_id: str | None = None,
) -> tuple[dict[str, Any], list[dict[str, Any]]]:
    if not isinstance(dataset, dict) or dataset.get("data_classification") != "SYNTHETIC":
        raise HarnessError("external provider egress is disabled for non-synthetic data")
    cases = dataset.get("cases")
    _validate_case_collection(cases)
    _validate_case_collection(cases)
    if type(seed) is not int or not 0 <= seed <= MAX_SEED:
        raise HarnessError("seed must be an unsigned 64-bit integer")
    run_id = run_id or str(uuid.uuid4())
    try:
        if str(uuid.UUID(run_id)) != run_id:
            raise ValueError("non-canonical UUID")
    except (ValueError, AttributeError, TypeError) as exc:
        raise HarnessError("run_id must be a canonical UUID") from exc
    if type(adapter) is not MockProviderAdapter:
        raise HarnessError("offline harness accepts MockProviderAdapter only")
    if getattr(adapter, "_cases_fingerprint", None) != _canonical_hash(cases):
        raise HarnessError("mock adapter is not bound to this exact case collection")
    if type(max_attempts) is not int or not 1 <= max_attempts <= MAX_ALLOWED_ATTEMPTS:
        raise HarnessError(f"max_attempts must be an integer between 1 and {MAX_ALLOWED_ATTEMPTS}")
    if not isinstance(dataset_sha256, str) or not re.fullmatch(r"[0-9a-f]{64}", dataset_sha256):
        raise HarnessError("dataset_sha256 must be a lowercase SHA-256 digest")
    ordered = _stable_order(cases, seed)
    results: list[dict[str, Any]] = []
    for case in ordered:
        case_id = case["case_id"]
        idempotency_key = _canonical_hash({"run_id": run_id, "case_id": case_id})
        attempt_records: list[dict[str, Any]] = []
        final_status = "MOCK_PROVIDER_FAILURE"
        reason = "NO_RESPONSE"
        output_text: str | None = None
        usage: dict[str, int] | None = None
        for attempt in range(1, max_attempts + 1):
            request_id = f"mock-{run_id}-{case_id}-{attempt}"
            request = {
                "case_id": case_id,
                "scenario_id": case["scenario_id"],
                "source_locale": case["source_locale"],
                "target_locale": case["target_locale"],
                "source_text": case["source_text"],
                "protected_tokens": list(case["protected_tokens"]),
                "attempt": attempt,
                "request_id": request_id,
                "idempotency_key": idempotency_key,
                "tools_enabled": False,
                "data_classification": "SYNTHETIC",
            }
            try:
                response = adapter.translate(request)
            except ProviderFailure as exc:
                attempt_records.append({
                    "attempt": attempt,
                    "request_id": request_id,
                    "error_category": exc.category,
                    "retryable": exc.retryable,
                    "retry_after_ms_recorded": exc.retry_after_ms,
                })
                if not exc.retryable or attempt == max_attempts:
                    reason = f"PROVIDER_ERROR:{exc.category}"
                    break
                continue
            valid, validation_reason = _validate_response(response, case["protected_tokens"])
            attempt_records.append({
                "attempt": attempt,
                "request_id": request_id,
                "response_received": True,
                "validation": validation_reason,
            })
            if not valid:
                final_status = (
                    "MOCK_PROTECTED_TOKEN_REJECTED"
                    if validation_reason.startswith("PROTECTED_TOKEN")
                    else "MOCK_RESPONSE_REJECTED"
                )
                reason = validation_reason
                candidate_text = response.get("text") if isinstance(response, dict) else None
                output_text = candidate_text if isinstance(candidate_text, str) else None
                usage = None  # Invalid response metadata is never persisted.
                break
            final_status = "MOCK_RESPONSE_SHAPE_AND_TOKEN_CHECKS_PASS"
            reason = validation_reason
            output_text = response["text"]
            usage = response.get("usage")
            break
        results.append({
            "case_id": case_id,
            "scenario_id": case["scenario_id"],
            "source_locale": case["source_locale"],
            "target_locale": case["target_locale"],
            "status": final_status,
            "expected_status": case["expected_status"],
            "expectation_met": final_status == case["expected_status"],
            "reason_code": reason,
            "attempt_count": len(attempt_records),
            "attempts": attempt_records,
            "request_id": attempt_records[-1].get("request_id") if attempt_records else None,
            "idempotency_key": idempotency_key,
            "source_sha256": _canonical_hash(case["source_text"]),
            "output_sha256": _canonical_hash(output_text) if output_text is not None else None,
            "usage": usage,
            "protected_tokens_passed": final_status == "MOCK_RESPONSE_SHAPE_AND_TOKEN_CHECKS_PASS",
            "semantic_evaluation": "NOT_EVALUATED",
        })
    manifest = {
        "artifact_schema_version": SCHEMA_VERSION,
        "harness_version": HARNESS_VERSION,
        "protocol_document_id": "LOT-CHAT-MODEL-BENCHMARK-001",
        "protocol_version": "1.0.0",
        "input_schema_id": "LOT-CHAT-BENCHMARK-HARNESS-INPUT-001",
        "source_revision": (os.environ.get("GITHUB_SHA") if re.fullmatch(r"(?:[0-9a-f]{40}|[0-9a-f]{64})", os.environ.get("GITHUB_SHA", "")) else None),
        "run_id": run_id,
        "created_at_utc": datetime.now(timezone.utc).isoformat(),
        "python_version": platform.python_version(),
        "dataset_sha256": dataset_sha256,
        "dataset_classification": "SYNTHETIC",
        "case_count": len(results),
        "seed": seed,
        "case_order": [result["case_id"] for result in results],
        "adapter": {"name": adapter.name, "version": adapter.version},
        "max_attempts": max_attempts,
        "retry_policy": "explicit_transient_categories_only_v1",
        "retryable_categories": sorted(RETRYABLE_CATEGORIES),
        "external_network_used": False,
        "customer_data_used": False,
        "semantic_evaluation": "NOT_EVALUATED",
        "model_selection_authorized": False,
        "production_data_authorized": False,
        "total_usage": {
            "input_tokens": sum((result["usage"] or {}).get("input_tokens", 0) for result in results),
            "output_tokens": sum((result["usage"] or {}).get("output_tokens", 0) for result in results),
        },
        "cost_usd": None,
        "cost_status": "NOT_APPLICABLE_MOCK_PROVIDER",
        "expectations_met": all(result["expectation_met"] for result in results),
    }
    return manifest, results


_MANIFEST_KEYS = {
    "artifact_schema_version", "harness_version", "protocol_document_id", "protocol_version",
    "input_schema_id", "source_revision", "run_id", "created_at_utc", "python_version",
    "dataset_sha256", "dataset_classification", "case_count", "seed", "case_order", "adapter",
    "max_attempts", "retry_policy", "retryable_categories", "external_network_used",
    "customer_data_used", "semantic_evaluation", "model_selection_authorized",
    "production_data_authorized", "total_usage", "cost_usd", "cost_status", "expectations_met",
    "results_sha256", "artifact_commit_marker",
}
_RESULT_KEYS = {
    "case_id", "scenario_id", "source_locale", "target_locale", "status", "expected_status",
    "expectation_met", "reason_code", "attempt_count", "attempts", "request_id",
    "idempotency_key", "source_sha256", "output_sha256", "usage",
    "protected_tokens_passed", "semantic_evaluation",
}
_ATTEMPT_KEYS = {
    "attempt", "request_id", "error_category", "retryable", "retry_after_ms_recorded",
    "response_received", "validation",
}
_SENSITIVE_RAW_KEYS = {
    "source_text", "output_text", "raw_text", "prompt", "completion",
    "api_key", "authorization", "secret", "credential", "transcript",
}


def _reject_sensitive_keys(value: Any) -> None:
    if isinstance(value, dict):
        for key, child in value.items():
            if key.casefold() in _SENSITIVE_RAW_KEYS:
                raise HarnessError("artifact contains a prohibited raw-content or secret field")
            _reject_sensitive_keys(child)
    elif isinstance(value, list):
        for child in value:
            _reject_sensitive_keys(child)


def _validate_manifest(manifest: Any) -> None:
    if not isinstance(manifest, dict) or set(manifest) != _MANIFEST_KEYS:
        raise HarnessError("manifest shape does not match the strict artifact contract")
    _reject_sensitive_keys(manifest)
    if manifest.get("artifact_commit_marker") != "MANIFEST_WRITTEN_LAST":
        raise HarnessError("manifest commit marker is missing or invalid")
    if manifest.get("artifact_schema_version") != SCHEMA_VERSION:
        raise HarnessError("unsupported artifact schema version")
    for field in ("harness_version", "protocol_document_id", "protocol_version", "input_schema_id",
                  "run_id", "created_at_utc", "python_version", "retry_policy", "cost_status"):
        _require_bounded_string(manifest.get(field), f"manifest.{field}", 256)
    try:
        if str(uuid.UUID(manifest["run_id"])) != manifest["run_id"]:
            raise ValueError("non-canonical UUID")
    except (ValueError, AttributeError, TypeError) as exc:
        raise HarnessError("manifest run_id must be a canonical UUID") from exc
    if type(manifest.get("seed")) is not int or not 0 <= manifest["seed"] <= MAX_SEED:
        raise HarnessError("manifest seed must be an unsigned 64-bit integer")
    for field in ("dataset_sha256", "results_sha256"):
        if not isinstance(manifest.get(field), str) or not re.fullmatch(r"[0-9a-f]{64}", manifest[field]):
            raise HarnessError(f"manifest {field} is invalid")
    if manifest.get("source_revision") is not None and (
        not isinstance(manifest["source_revision"], str)
        or not re.fullmatch(r"(?:[0-9a-f]{40}|[0-9a-f]{64})", manifest["source_revision"])
    ):
        raise HarnessError("manifest source_revision must be a canonical hexadecimal Git commit SHA")
    if type(manifest.get("expectations_met")) is not bool:
        raise HarnessError("manifest expectations_met is invalid")
    if manifest.get("retry_policy") != "explicit_transient_categories_only_v1":
        raise HarnessError("manifest retry policy is unsupported")
    if manifest.get("retryable_categories") != sorted(RETRYABLE_CATEGORIES):
        raise HarnessError("manifest retryable category allow-list is invalid")
    if manifest.get("dataset_classification") != "SYNTHETIC" or manifest.get("semantic_evaluation") != "NOT_EVALUATED":
        raise HarnessError("manifest classification or semantic boundary is invalid")
    for field in ("external_network_used", "customer_data_used", "model_selection_authorized", "production_data_authorized"):
        if manifest.get(field) is not False:
            raise HarnessError("manifest safety/authorization flags are invalid")
    if type(manifest.get("case_count")) is not int or not 1 <= manifest["case_count"] <= MAX_CASE_COUNT:
        raise HarnessError("manifest case_count is invalid")
    if type(manifest.get("max_attempts")) is not int or not 1 <= manifest["max_attempts"] <= MAX_ALLOWED_ATTEMPTS:
        raise HarnessError("manifest max_attempts is invalid")
    if not isinstance(manifest.get("case_order"), list) or len(manifest["case_order"]) != manifest["case_count"]:
        raise HarnessError("manifest case_order is invalid")
    if (not all(isinstance(item, str) and CASE_ID_PATTERN.fullmatch(item) for item in manifest["case_order"])
        or len(set(manifest["case_order"])) != len(manifest["case_order"])):
        raise HarnessError("manifest case_order contains invalid or duplicate identifiers")
    adapter = manifest.get("adapter")
    if not isinstance(adapter, dict) or set(adapter) != {"name", "version"} or adapter.get("name") != "mock":
        raise HarnessError("manifest adapter identity is invalid")
    if adapter.get("version") != "1.0.0":
        raise HarnessError("manifest adapter version is invalid")
    if manifest.get("cost_status") != "NOT_APPLICABLE_MOCK_PROVIDER" or manifest.get("cost_usd") is not None:
        raise HarnessError("mock-provider cost metadata must remain not applicable and null")
    usage = manifest.get("total_usage")
    if not isinstance(usage, dict) or set(usage) != {"input_tokens", "output_tokens"}:
        raise HarnessError("manifest total_usage shape is invalid")
    if any(type(usage[key]) is not int or not 0 <= usage[key] <= MAX_USAGE_TOKENS * MAX_CASE_COUNT for key in usage):
        raise HarnessError("manifest total_usage values are invalid")
    digest = manifest.get("results_sha256")
    if not isinstance(digest, str) or not re.fullmatch(r"[0-9a-f]{64}", digest):
        raise HarnessError("manifest results digest is invalid")


def _validate_result(row: Any) -> None:
    if not isinstance(row, dict) or set(row) != _RESULT_KEYS:
        raise HarnessError("result record shape does not match the strict artifact contract")
    _reject_sensitive_keys(row)
    for field, maximum in (("case_id", MAX_IDENTIFIER_CHARS), ("scenario_id", MAX_IDENTIFIER_CHARS),
                           ("source_locale", MAX_LOCALE_CHARS), ("target_locale", MAX_LOCALE_CHARS),
                           ("status", 64), ("expected_status", 64), ("reason_code", 128),
                           ("idempotency_key", 64), ("source_sha256", 64)):
        _require_bounded_string(row.get(field), f"result.{field}", maximum)
    if not CASE_ID_PATTERN.fullmatch(row["case_id"]) or not SCENARIO_ID_PATTERN.fullmatch(row["scenario_id"]):
        raise HarnessError("result case/scenario identifiers are not approved opaque synthetic identifiers")
    allowed_statuses = {"MOCK_RESPONSE_SHAPE_AND_TOKEN_CHECKS_PASS", "MOCK_PROVIDER_FAILURE",
                        "MOCK_PROTECTED_TOKEN_REJECTED", "MOCK_RESPONSE_REJECTED"}
    if row["status"] not in allowed_statuses or row["expected_status"] not in allowed_statuses:
        raise HarnessError("result status is unsupported")
    if not re.fullmatch(r"[0-9a-f]{64}", row["idempotency_key"]):
        raise HarnessError("result idempotency_key is invalid")
    for field in ("expectation_met", "protected_tokens_passed"):
        if type(row.get(field)) is not bool:
            raise HarnessError("result record contains an invalid boolean field")
    if type(row.get("attempt_count")) is not int or not 1 <= row["attempt_count"] <= MAX_ALLOWED_ATTEMPTS:
        raise HarnessError("result attempt_count is invalid")
    if row.get("semantic_evaluation") != "NOT_EVALUATED":
        raise HarnessError("result semantic-evaluation boundary is invalid")
    for field in ("source_sha256", "output_sha256"):
        value = row.get(field)
        if value is not None and (not isinstance(value, str) or not re.fullmatch(r"[0-9a-f]{64}", value)):
            raise HarnessError("result digest is invalid")
    locale_pattern = r"[A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8})*"
    if any(not re.fullmatch(locale_pattern, row[field]) for field in ("source_locale", "target_locale")):
        raise HarnessError("result locale tag shape is invalid")
    _require_bounded_string(row.get("request_id"), "result.request_id", 512)
    usage = row.get("usage")
    if usage is not None and (
        not isinstance(usage, dict) or set(usage) != {"input_tokens", "output_tokens"}
        or any(type(usage[key]) is not int or not 0 <= usage[key] <= MAX_USAGE_TOKENS for key in usage)
    ):
        raise HarnessError("result usage shape is invalid")
    attempts = row.get("attempts")
    if not isinstance(attempts, list) or len(attempts) != row["attempt_count"]:
        raise HarnessError("result attempts collection is invalid")
    for attempt in attempts:
        error_shape = {"attempt", "request_id", "error_category", "retryable", "retry_after_ms_recorded"}
        response_shape = {"attempt", "request_id", "response_received", "validation"}
        if not isinstance(attempt, dict) or set(attempt) not in (error_shape, response_shape):
            raise HarnessError("attempt record does not match an allowed exact shape")
        if type(attempt.get("attempt")) is not int or not 1 <= attempt["attempt"] <= MAX_ALLOWED_ATTEMPTS:
            raise HarnessError("attempt number is invalid")
        _require_bounded_string(attempt.get("request_id"), "attempt.request_id", 512)
        if set(attempt) == error_shape:
            if (not isinstance(attempt["error_category"], str) or attempt["error_category"] not in ALLOWED_ERROR_CATEGORIES
                or type(attempt["retryable"]) is not bool
                or attempt["retryable"] != (attempt["error_category"] in RETRYABLE_CATEGORIES)):
                raise HarnessError("attempt error metadata is invalid")
            delay = attempt["retry_after_ms_recorded"]
            if delay is not None and (type(delay) is not int or not 0 <= delay <= MAX_RETRY_AFTER_MS):
                raise HarnessError("attempt retry delay is invalid")
        else:
            if (attempt["response_received"] is not True or attempt["validation"] not in {
                "SHAPE_AND_PROTECTED_TOKENS_PASS", "INVALID_OR_EMPTY_RESPONSE_TEXT",
                "INVALID_USAGE_SHAPE", "INVALID_RESPONSE_SHAPE",
                "PROTECTED_TOKEN_MULTIPLICITY_OR_VALUE_MISMATCH"}):
                raise HarnessError("attempt response metadata is invalid")
        _reject_sensitive_keys(attempt)
    if [attempt["attempt"] for attempt in attempts] != list(range(1, len(attempts) + 1)):
        raise HarnessError("attempt sequence is not contiguous")
    if row.get("request_id") != attempts[-1]["request_id"]:
        raise HarnessError("result request_id does not match final attempt")
    if row["expectation_met"] != (row["status"] == row["expected_status"]):
        raise HarnessError("result expectation flag contradicts status fields")
    passed = row["status"] == "MOCK_RESPONSE_SHAPE_AND_TOKEN_CHECKS_PASS"
    if row["protected_tokens_passed"] is not passed:
        raise HarnessError("result protected-token flag contradicts status")
    if not passed and row["usage"] is not None:
        raise HarnessError("non-success result must not persist response usage")
    response_attempts = [a for a in attempts if "response_received" in a]
    if response_attempts:
        if len(response_attempts) != 1 or response_attempts[0] is not attempts[-1]:
            raise HarnessError("a response must be the final and only response attempt")
        validation = response_attempts[0]["validation"]
        expected_status = ("MOCK_RESPONSE_SHAPE_AND_TOKEN_CHECKS_PASS" if validation == "SHAPE_AND_PROTECTED_TOKENS_PASS"
                           else "MOCK_PROTECTED_TOKEN_REJECTED" if validation.startswith("PROTECTED_TOKEN")
                           else "MOCK_RESPONSE_REJECTED")
        if row["status"] != expected_status:
            raise HarnessError("result status contradicts final response validation")
        if row["output_sha256"] is None:
            raise HarnessError("response result is missing its output digest")
    else:
        if row["status"] != "MOCK_PROVIDER_FAILURE" or row["output_sha256"] is not None or row["usage"] is not None:
            raise HarnessError("provider-failure result contains contradictory response fields")
    for previous in attempts[:-1]:
        if previous.get("retryable") is not True:
            raise HarnessError("non-retryable attempt cannot be followed by another attempt")


def _validate_run_consistency(manifest: dict[str, Any], rows: list[dict[str, Any]]) -> None:
    if len(rows) != manifest["case_count"]:
        raise HarnessError("manifest case_count does not match results")
    case_ids = [row["case_id"] for row in rows]
    if case_ids != manifest["case_order"] or len(set(case_ids)) != len(case_ids):
        raise HarnessError("manifest case_order does not match unique result records")
    if manifest["expectations_met"] is not all(row["expectation_met"] for row in rows):
        raise HarnessError("manifest expectations_met contradicts result records")
    totals = {
        "input_tokens": sum((row["usage"] or {}).get("input_tokens", 0) for row in rows),
        "output_tokens": sum((row["usage"] or {}).get("output_tokens", 0) for row in rows),
    }
    if totals != manifest["total_usage"]:
        raise HarnessError("manifest total_usage contradicts result records")
    for row in rows:
        if row["attempt_count"] > manifest["max_attempts"]:
            raise HarnessError("result attempts exceed manifest max_attempts")
        expected_key = _canonical_hash({"run_id": manifest["run_id"], "case_id": row["case_id"]})
        if row["idempotency_key"] != expected_key:
            raise HarnessError("result idempotency key does not bind run and case")
        for attempt in row["attempts"]:
            expected_request_id = f"mock-{manifest['run_id']}-{row['case_id']}-{attempt['attempt']}"
            if attempt["request_id"] != expected_request_id:
                raise HarnessError("attempt request ID does not bind run, case and attempt")


def write_artifacts(output_dir: Path, manifest: dict[str, Any], results: list[dict[str, Any]]) -> None:
    if not isinstance(results, list) or not 1 <= len(results) <= MAX_CASE_COUNT:
        raise HarnessError(f"results must contain between 1 and {MAX_CASE_COUNT} records")
    for row in results:
        _validate_result(row)
    if output_dir.is_symlink():
        raise HarnessError("output directory must not be a symbolic link")
    output_dir = output_dir.resolve()
    if output_dir.exists() and any(output_dir.iterdir()):
        raise HarnessError("output directory must be new or empty; refusing overwrite")
    output_dir.mkdir(parents=True, exist_ok=True)
    results_bytes = b"".join(
        (json.dumps(row, ensure_ascii=False, sort_keys=True) + "\n").encode()
        for row in results
    )
    committed_manifest = dict(manifest)
    committed_manifest["results_sha256"] = _sha256_bytes(results_bytes)
    committed_manifest["artifact_commit_marker"] = "MANIFEST_WRITTEN_LAST"
    _validate_manifest(committed_manifest)
    _validate_run_consistency(committed_manifest, results)
    manifest_bytes = (
        json.dumps(committed_manifest, ensure_ascii=False, indent=2, sort_keys=True) + "\n"
    ).encode()
    staged: list[tuple[Path, Path]] = []
    try:
        # Publish results first. The manifest is the final commit marker and binds
        # the exact JSONL bytes; consumers must reject runs without a valid manifest.
        for name, payload in (("results.jsonl", results_bytes), ("manifest.json", manifest_bytes)):
            fd, temp_name = tempfile.mkstemp(prefix=".staged-", dir=output_dir)
            temp_path = Path(temp_name)
            with os.fdopen(fd, "wb") as stream:
                stream.write(payload)
                stream.flush()
                os.fsync(stream.fileno())
            staged.append((temp_path, output_dir / name))
        for temp_path, destination in staged:
            if destination.is_symlink() or destination.exists():
                raise HarnessError("artifact destination already exists or is a symbolic link")
            os.replace(temp_path, destination)
        if hasattr(os, "O_DIRECTORY"):
            directory_fd = os.open(output_dir, os.O_RDONLY | os.O_DIRECTORY)
            try:
                os.fsync(directory_fd)
            finally:
                os.close(directory_fd)
    except Exception:
        for temp_path, _ in staged:
            temp_path.unlink(missing_ok=True)
        raise


def verify_artifacts(output_dir: Path) -> tuple[dict[str, Any], list[dict[str, Any]]]:
    """Verify the manifest commit marker, JSONL digest, and privacy-safe record shape."""
    if output_dir.is_symlink():
        raise HarnessError("artifact directory must not be a symbolic link")
    output_dir = output_dir.resolve()
    manifest_path = output_dir / "manifest.json"
    results_path = output_dir / "results.jsonl"
    if (manifest_path.is_symlink() or results_path.is_symlink()
        or not manifest_path.is_file() or not results_path.is_file()):
        raise HarnessError("run artifacts must be regular non-symlink files")
    try:
        manifest_bytes = _read_limited(manifest_path, 64_000, "manifest")
        results_bytes = _read_limited(results_path, MAX_ARTIFACT_BYTES, "results")
        manifest = _strict_json_loads(manifest_bytes)
        lines = results_bytes.splitlines()
        if not lines or len(lines) > 50 or any(not line.strip() for line in lines):
            raise HarnessError("results JSONL has an invalid line count or blank record")
        rows = [_strict_json_loads(line) for line in lines]
    except (OSError, UnicodeDecodeError, json.JSONDecodeError, ValueError) as exc:
        raise HarnessError("run artifacts are unreadable or invalid strict JSON") from exc
    _validate_manifest(manifest)
    if manifest.get("results_sha256") != _sha256_bytes(results_bytes):
        raise HarnessError("results digest does not match manifest")
    for row in rows:
        _validate_result(row)
    _validate_run_consistency(manifest, rows)
    return manifest, rows


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Run the offline-only Live Chat benchmark harness.")
    parser.add_argument("--input", required=True, type=Path)
    parser.add_argument("--output-dir", required=True, type=Path)
    parser.add_argument("--seed", type=int, default=1)
    parser.add_argument("--max-attempts", type=int, default=2)
    args = parser.parse_args(argv)
    dataset, digest = load_dataset(args.input)
    adapter = MockProviderAdapter(dataset["cases"])
    manifest, results = execute_run(
        dataset, digest, adapter, seed=args.seed, max_attempts=args.max_attempts
    )
    write_artifacts(args.output_dir, manifest, results)
    verify_artifacts(args.output_dir)
    print(json.dumps({
        "run_id": manifest["run_id"],
        "case_count": manifest["case_count"],
        "expectations_met": manifest["expectations_met"],
        "external_network_used": manifest["external_network_used"],
        "semantic_evaluation": manifest["semantic_evaluation"],
        "artifacts": ["manifest.json", "results.jsonl"],
    }, sort_keys=True))
    return 0 if manifest["expectations_met"] else 2


if __name__ == "__main__":
    raise SystemExit(main())
