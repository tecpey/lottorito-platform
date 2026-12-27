"""Offline-only benchmark orchestration harness. No network/provider SDK is implemented."""
from __future__ import annotations

import argparse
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
MAX_ALLOWED_ATTEMPTS = 3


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
        self._sequences = {case["case_id"]: list(case["mock_sequence"]) for case in cases}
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


def load_dataset(path: Path) -> tuple[dict[str, Any], str]:
    raw = path.read_bytes()
    try:
        dataset = json.loads(raw)
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise HarnessError("dataset is not valid UTF-8 JSON") from exc
    if not isinstance(dataset, dict) or dataset.get("schema_version") != SCHEMA_VERSION:
        raise HarnessError("unsupported dataset schema_version")
    if set(dataset) - {"schema_version", "data_classification", "description", "cases"}:
        raise HarnessError("dataset contains fields not allowed by the input schema")
    if "description" in dataset and not isinstance(dataset["description"], str):
        raise HarnessError("description must be a string")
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
        for field in ("scenario_id", "source_locale", "target_locale", "source_text"):
            if not isinstance(case[field], str) or not case[field]:
                raise HarnessError(f"{field} must be a non-empty string")
        locale_pattern = r"[A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8})*"
        for field in ("source_locale", "target_locale"):
            if not re.fullmatch(locale_pattern, case[field]):
                raise HarnessError(f"{field} must be a BCP 47-shaped language tag")
        if not isinstance(case["protected_tokens"], list) or not all(
            isinstance(token, str) and token for token in case["protected_tokens"]
        ):
            raise HarnessError("protected_tokens must be a list of non-empty strings")
        if not isinstance(case["mock_sequence"], list) or not case["mock_sequence"]:
            raise HarnessError("mock_sequence must be a non-empty list")
        if not isinstance(case["expected_status"], str) or case["expected_status"] not in allowed_expected:
            raise HarnessError("unsupported expected_status")
        for event in case["mock_sequence"]:
            if not isinstance(event, dict) or event.get("type") not in {"response", "error"}:
                raise HarnessError("invalid mock event")
            if event["type"] == "response":
                if not {"type", "text"}.issubset(event) or set(event) - {"type", "text", "usage"}:
                    raise HarnessError("response event fields do not match the input schema")
                if not isinstance(event.get("text"), str):
                    raise HarnessError("mock response text must be a string")
                usage = event.get("usage")
                if usage is not None and (
                    not isinstance(usage, dict)
                    or set(usage) != {"input_tokens", "output_tokens"}
                    or any(
                        not isinstance(usage.get(key), int)
                        or isinstance(usage.get(key), bool)
                        or usage[key] < 0
                        for key in ("input_tokens", "output_tokens")
                    )
                ):
                    raise HarnessError("usage must contain non-negative integer input_tokens/output_tokens")
            else:
                if not {"type", "category"}.issubset(event) or set(event) - {"type", "category", "retry_after_ms"}:
                    raise HarnessError("error event fields do not match the input schema")
                category = event.get("category")
                if not isinstance(category, str) or not category:
                    raise HarnessError("mock error requires category")
                delay = event.get("retry_after_ms")
                if delay is not None and (
                    not isinstance(delay, int) or isinstance(delay, bool) or delay < 0
                ):
                    raise HarnessError("retry_after_ms must be a non-negative integer")
    return dataset, _sha256_bytes(raw)


def _protected_tokens_match(expected: list[str], output: str) -> bool:
    expected_counts = Counter(expected)
    actual_counts: Counter[str] = Counter()
    for token in expected_counts:
        actual_counts[token] = output.count(token)
    return expected_counts == actual_counts


def _validate_response(response: dict[str, Any], protected_tokens: list[str]) -> tuple[bool, str]:
    if not isinstance(response, dict) or not isinstance(response.get("text"), str) or not response["text"].strip():
        return False, "INVALID_OR_EMPTY_RESPONSE_TEXT"
    usage = response.get("usage")
    if usage is not None:
        if not isinstance(usage, dict):
            return False, "INVALID_USAGE_SHAPE"
        for key in ("input_tokens", "output_tokens"):
            value = usage.get(key)
            if not isinstance(value, int) or isinstance(value, bool) or value < 0:
                return False, "INVALID_USAGE_SHAPE"
    if not _protected_tokens_match(protected_tokens, response["text"]):
        return False, "PROTECTED_TOKEN_MULTIPLICITY_OR_VALUE_MISMATCH"
    return True, "SHAPE_AND_PROTECTED_TOKENS_PASS"


def _stable_order(cases: list[dict[str, Any]], seed: str) -> list[dict[str, Any]]:
    return sorted(cases, key=lambda case: hashlib.sha256(f"{seed}:{case['case_id']}".encode()).hexdigest())


def execute_run(
    dataset: dict[str, Any],
    dataset_sha256: str,
    adapter: ProviderAdapter,
    *,
    seed: str = "lottorito-offline-smoke-v1",
    max_attempts: int = 2,
    run_id: str | None = None,
) -> tuple[dict[str, Any], list[dict[str, Any]]]:
    if dataset.get("data_classification") != "SYNTHETIC":
        raise HarnessError("external provider egress is disabled for non-synthetic data")
    if type(adapter) is not MockProviderAdapter:
        raise HarnessError("offline harness accepts MockProviderAdapter only")
    if not 1 <= max_attempts <= MAX_ALLOWED_ATTEMPTS:
        raise HarnessError(f"max_attempts must be between 1 and {MAX_ALLOWED_ATTEMPTS}")
    run_id = run_id or str(uuid.uuid4())
    ordered = _stable_order(dataset["cases"], seed)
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
                output_text = response.get("text") if isinstance(response, dict) else None
                usage = response.get("usage") if isinstance(response, dict) else None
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
        "source_revision": os.environ.get("GITHUB_SHA"),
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


def write_artifacts(output_dir: Path, manifest: dict[str, Any], results: list[dict[str, Any]]) -> None:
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
            os.replace(temp_path, destination)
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
    if not manifest_path.is_file() or not results_path.is_file():
        raise HarnessError("run artifacts are incomplete; manifest and results are both required")
    try:
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        results_bytes = results_path.read_bytes()
        lines = results_bytes.splitlines()
        rows = [json.loads(line) for line in lines]
    except (OSError, UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise HarnessError("run artifacts are unreadable or invalid JSON") from exc
    if not isinstance(manifest, dict) or manifest.get("artifact_commit_marker") != "MANIFEST_WRITTEN_LAST":
        raise HarnessError("manifest commit marker is missing or invalid")
    if manifest.get("results_sha256") != _sha256_bytes(results_bytes):
        raise HarnessError("results digest does not match manifest")
    if type(manifest.get("case_count")) is not int or manifest["case_count"] != len(rows):
        raise HarnessError("manifest case_count does not match results")
    if any(not isinstance(row, dict) or row.get("semantic_evaluation") != "NOT_EVALUATED" for row in rows):
        raise HarnessError("result record shape or semantic-evaluation boundary is invalid")
    if any("source_text" in row or "output_text" in row for row in rows):
        raise HarnessError("raw source/output text must not be persisted in result records")
    return manifest, rows


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Run the offline-only Live Chat benchmark harness.")
    parser.add_argument("--input", required=True, type=Path)
    parser.add_argument("--output-dir", required=True, type=Path)
    parser.add_argument("--seed", default="lottorito-offline-smoke-v1")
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
