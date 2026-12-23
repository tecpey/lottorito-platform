import hashlib
import json
import os
import tempfile
import unittest
from unittest.mock import patch
from pathlib import Path

from tools.chat_translation_benchmark.harness import (
    HarnessError,
    MAX_RETRY_AFTER_MS,
    MAX_USAGE_TOKENS,
    MAX_CASE_COUNT,
    MAX_TEXT_CHARS,
    MockProviderAdapter,
    _count_overlapping_occurrences,
    _protected_tokens_match,
    _validate_response,
    execute_run,
    load_dataset,
    main,
    verify_artifacts,
    write_artifacts,
)

ROOT = Path(__file__).resolve().parents[1]
FIXTURE = ROOT / "tests/fixtures/chat_translation_benchmark_smoke.json"


class HarnessTests(unittest.TestCase):
    def setUp(self):
        self.dataset, self.digest = load_dataset(FIXTURE)

    def test_smoke_fixture_expected_outcomes(self):
        adapter = MockProviderAdapter(self.dataset["cases"])
        manifest, results = execute_run(self.dataset, self.digest, adapter, run_id="00000000-0000-4000-8000-000000000001")
        self.assertTrue(manifest["expectations_met"])
        self.assertEqual(len(results), 5)
        self.assertEqual({row["semantic_evaluation"] for row in results}, {"NOT_EVALUATED"})
        self.assertFalse(manifest["external_network_used"])
        self.assertFalse(manifest["customer_data_used"])
        self.assertIsNone(manifest["cost_usd"])
        self.assertEqual(manifest["protocol_document_id"], "LOT-CHAT-MODEL-BENCHMARK-001")
        self.assertEqual(manifest["input_schema_id"], "LOT-CHAT-BENCHMARK-HARNESS-INPUT-001")
        self.assertEqual(manifest["retryable_categories"], ["rate_limit", "server_overloaded", "transient_timeout"])

    def test_order_is_deterministic_for_seed(self):
        first = MockProviderAdapter(self.dataset["cases"])
        second = MockProviderAdapter(self.dataset["cases"])
        manifest_a, _ = execute_run(self.dataset, self.digest, first, seed=42, run_id="00000000-0000-4000-8000-000000000002")
        manifest_b, _ = execute_run(self.dataset, self.digest, second, seed=42, run_id="00000000-0000-4000-8000-000000000003")
        self.assertEqual(manifest_a["case_order"], manifest_b["case_order"])

    def test_retry_uses_same_idempotency_key_and_is_bounded(self):
        adapter = MockProviderAdapter(self.dataset["cases"])
        _, _ = execute_run(self.dataset, self.digest, adapter, run_id="00000000-0000-4000-8000-000000000004", max_attempts=2)
        calls = [call for call in adapter.calls if call["case_id"] == "SMOKE-002"]
        self.assertEqual(len(calls), 2)
        self.assertEqual(calls[0]["idempotency_key"], calls[1]["idempotency_key"])
        self.assertEqual([call["attempt"] for call in calls], [1, 2])

    def test_non_retryable_error_is_not_retried(self):
        adapter = MockProviderAdapter(self.dataset["cases"])
        _, results = execute_run(self.dataset, self.digest, adapter, run_id="00000000-0000-4000-8000-000000000005")
        row = next(item for item in results if item["case_id"] == "SMOKE-003")
        self.assertEqual(row["attempt_count"], 1)
        self.assertEqual(row["status"], "MOCK_PROVIDER_FAILURE")

    def test_protected_token_mutation_is_rejected_without_retry(self):
        adapter = MockProviderAdapter(self.dataset["cases"])
        _, results = execute_run(self.dataset, self.digest, adapter, run_id="00000000-0000-4000-8000-000000000006")
        row = next(item for item in results if item["case_id"] == "SMOKE-004")
        self.assertEqual(row["status"], "MOCK_PROTECTED_TOKEN_REJECTED")
        self.assertEqual(row["attempt_count"], 1)

    def test_invalid_unicode_response_is_rejected_without_hashing_surrogate(self):
        for response in ({"text": "\ud800"}, {"text": "\ud800", "unexpected": "field"}):
            adapter = MockProviderAdapter(self.dataset["cases"])
            with patch.object(adapter, "translate", return_value=response):
                manifest, results = execute_run(self.dataset, self.digest, adapter)
            result = next(row for row in results if row["case_id"] == "SMOKE-001")
            self.assertEqual(result["reason_code"], "INVALID_RESPONSE_UNICODE")
            self.assertEqual(result["status"], "MOCK_RESPONSE_REJECTED")
            self.assertIsNone(result["output_sha256"])
            self.assertIsNone(result["usage"])
            with tempfile.TemporaryDirectory() as temp_dir:
                output_dir = Path(temp_dir) / "invalid-unicode"
                write_artifacts(output_dir, manifest, results)
                verified_manifest, verified_results = verify_artifacts(output_dir)
                self.assertEqual(verified_manifest["run_id"], manifest["run_id"])
                self.assertEqual(len(verified_results), len(results))

    def test_response_usage_rejects_int_subclasses(self):
        class IntegerSubclass(int):
            pass

        valid, reason = _validate_response(
            {"text": "translated", "usage": {"input_tokens": IntegerSubclass(1), "output_tokens": 1}},
            [],
        )
        self.assertFalse(valid)
        self.assertEqual(reason, "INVALID_USAGE_SHAPE")

    def test_json_nesting_scanner_ignores_brackets_inside_strings(self):
        dataset = dict(self.dataset)
        dataset["description"] = 'quoted \\\"text\\\" with ' + ("[{" * 200) + " and escaped \\\\"
        with tempfile.TemporaryDirectory() as temp_dir:
            dataset_path = Path(temp_dir) / "brackets-in-string.json"
            dataset_path.write_text(json.dumps(dataset, ensure_ascii=True), encoding="utf-8")
            loaded, digest = load_dataset(dataset_path)
            self.assertEqual(loaded["description"], dataset["description"])
            self.assertEqual(digest, hashlib.sha256(
                json.dumps(dataset, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode("utf-8")
            ).hexdigest())

    def test_deeply_nested_json_is_rejected_as_harness_error(self):
        nested = "[" * 1500 + "0" + "]" * 1500
        with tempfile.TemporaryDirectory() as temp_dir:
            dataset_path = Path(temp_dir) / "deep-dataset.json"
            dataset_path.write_text(
                '{"schema_version":"1.0.0","data_classification":"SYNTHETIC","cases":[],"extra":'
                + nested + "}",
                encoding="utf-8",
            )
            with self.assertRaises(HarnessError):
                load_dataset(dataset_path)

            artifact_dir = Path(temp_dir) / "deep-artifact"
            artifact_dir.mkdir()
            (artifact_dir / "manifest.json").write_text(nested, encoding="utf-8")
            (artifact_dir / "results.jsonl").write_text("{}\\n", encoding="utf-8")
            with self.assertRaises(HarnessError):
                verify_artifacts(artifact_dir)

    def test_invalid_response_shape_is_rejected_without_retry(self):
        adapter = MockProviderAdapter(self.dataset["cases"])
        _, results = execute_run(self.dataset, self.digest, adapter, run_id="00000000-0000-4000-8000-000000000007")
        row = next(item for item in results if item["case_id"] == "SMOKE-005")
        self.assertEqual(row["status"], "MOCK_RESPONSE_REJECTED")
        self.assertEqual(row["attempt_count"], 1)

    def test_duplicate_protected_tokens_are_counted_exactly(self):
        self.assertTrue(_protected_tokens_match(["USD", "USD"], "USD and USD"))
        self.assertFalse(_protected_tokens_match(["USD", "USD"], "USD only"))
        self.assertFalse(_protected_tokens_match(["+10.00"], "-10.00"))

    def test_in_memory_runner_reapplies_text_and_event_bounds(self):
        oversized = dict(self.dataset)
        oversized["cases"] = [dict(self.dataset["cases"][0])]
        oversized["cases"][0]["source_text"] = "x" * 20_001
        with self.assertRaises(HarnessError):
            execute_run(oversized, self.digest, MockProviderAdapter(self.dataset["cases"]))

    def test_mock_adapter_rejects_unbounded_in_memory_event_sequences(self):
        oversized_cases = [dict(self.dataset["cases"][0])]
        oversized_cases[0]["mock_sequence"] = oversized_cases[0]["mock_sequence"] * 11
        with self.assertRaises(HarnessError):
            MockProviderAdapter(oversized_cases)

    def test_in_memory_runner_rejects_unbounded_protected_token_lists(self):
        oversized = dict(self.dataset)
        oversized["cases"] = [dict(self.dataset["cases"][0])]
        oversized["cases"][0]["protected_tokens"] = ["TOKEN"] * 101
        with self.assertRaises(HarnessError):
            execute_run(oversized, self.digest, MockProviderAdapter(self.dataset["cases"]))

    def test_in_memory_contract_rejects_python_type_subclasses(self):
        class StringSubclass(str):
            pass

        bad_dataset = dict(self.dataset)
        bad_dataset["schema_version"] = StringSubclass("1.0.0")
        with self.assertRaises(HarnessError):
            execute_run(bad_dataset, self.digest, MockProviderAdapter(self.dataset["cases"]))

        bad_cases = json.loads(json.dumps(self.dataset["cases"]))
        bad_cases[0]["expected_status"] = StringSubclass(bad_cases[0]["expected_status"])
        with self.assertRaises(HarnessError):
            MockProviderAdapter(bad_cases)

    def test_in_memory_runner_reapplies_top_level_dataset_schema(self):
        bad_description = dict(self.dataset)
        bad_description["description"] = "x" * 2_001
        with self.assertRaises(HarnessError):
            execute_run(bad_description, self.digest, MockProviderAdapter(self.dataset["cases"]))

        bad_metadata = dict(self.dataset)
        bad_metadata["unexpected_metadata"] = "must not be silently accepted"
        with self.assertRaises(HarnessError):
            execute_run(bad_metadata, self.digest, MockProviderAdapter(self.dataset["cases"]))

        bad_version = dict(self.dataset)
        bad_version["schema_version"] = "2.0.0"
        with self.assertRaises(HarnessError):
            execute_run(bad_version, self.digest, MockProviderAdapter(self.dataset["cases"]))

    def test_mock_adapter_defensively_copies_and_binds_cases(self):
        mutable_cases = json.loads(json.dumps(self.dataset["cases"]))
        response_case = next(
            case for case in mutable_cases
            if any(event["type"] == "response" for event in case["mock_sequence"])
        )
        response_event = next(event for event in response_case["mock_sequence"] if event["type"] == "response")
        original_text = response_event["text"]
        adapter = MockProviderAdapter(mutable_cases)
        response_event["text"] = "x" * 20_001
        returned = adapter.translate({
            "case_id": response_case["case_id"], "attempt": 1, "idempotency_key": "test-key"
        })
        self.assertEqual(returned["text"], original_text)

        different = json.loads(json.dumps(self.dataset["cases"]))
        different[0]["source_text"] = "different source"
        mismatched_adapter = MockProviderAdapter(different)
        with self.assertRaises(HarnessError):
            execute_run(self.dataset, self.digest, mismatched_adapter)

    def test_response_and_usage_bounds_are_enforced(self):
        valid, reason = _validate_response({"text": "x" * 20_001}, [])
        self.assertFalse(valid)
        self.assertEqual(reason, "RESPONSE_TEXT_TOO_LARGE")
        valid, reason = _validate_response({
            "text": "bounded",
            "usage": {"input_tokens": 2_147_483_648, "output_tokens": 0},
        }, [])
        self.assertFalse(valid)
        self.assertEqual(reason, "INVALID_USAGE_SHAPE")

    def test_explicit_null_usage_is_rejected_but_absent_usage_is_omitted(self):
        valid, reason = _validate_response({"text": "translated", "usage": None}, [])
        self.assertFalse(valid)
        self.assertEqual(reason, "INVALID_USAGE_SHAPE")
        cases = json.loads(json.dumps(self.dataset["cases"]))
        response_case = next(
            case for case in cases if case["mock_sequence"][0]["type"] == "response"
        )
        response_event = response_case["mock_sequence"][0]
        response_event.pop("usage", None)
        adapter = MockProviderAdapter(cases)
        response = adapter.translate({
            "case_id": response_case["case_id"],
            "attempt": 1,
            "idempotency_key": "test-idempotency-key",
        })
        self.assertNotIn("usage", response)

        null_cases = json.loads(json.dumps(self.dataset["cases"]))
        null_event = next(
            event for case in null_cases for event in case["mock_sequence"]
            if event["type"] == "response"
        )
        null_event["usage"] = None
        with self.assertRaises(HarnessError):
            MockProviderAdapter(null_cases)

        invalid_dataset = dict(self.dataset)
        invalid_dataset["cases"] = null_cases
        with tempfile.TemporaryDirectory() as temp_dir:
            path = Path(temp_dir) / "null-usage.json"
            path.write_text(json.dumps(invalid_dataset), encoding="utf-8")
            with self.assertRaises(HarnessError):
                load_dataset(path)

    def test_oversized_adapter_response_is_rejected_before_hashing(self):
        adapter = MockProviderAdapter(self.dataset["cases"])
        adapter._sequences["SMOKE-001"][0]["text"] = "x" * (MAX_TEXT_CHARS + 1)
        manifest, results = execute_run(
            self.dataset, self.digest, adapter,
            run_id="00000000-0000-4000-8000-000000000031",
        )
        row = next(item for item in results if item["case_id"] == "SMOKE-001")
        self.assertEqual(row["status"], "MOCK_RESPONSE_REJECTED")
        self.assertEqual(row["reason_code"], "RESPONSE_TEXT_TOO_LARGE")
        self.assertIsNone(row["output_sha256"])
        self.assertIsNone(row["usage"])
        with tempfile.TemporaryDirectory() as temp_dir:
            output_dir = Path(temp_dir) / "oversized-response"
            write_artifacts(output_dir, manifest, results)
            _, verified = verify_artifacts(output_dir)
            verified_row = next(item for item in verified if item["case_id"] == "SMOKE-001")
            self.assertIsNone(verified_row["output_sha256"])

    def test_in_memory_usage_and_retry_delay_match_loader_bounds(self):
        bad_cases = json.loads(json.dumps(self.dataset["cases"]))
        response_event = next(
            event for case in bad_cases for event in case["mock_sequence"]
            if event["type"] == "response"
        )
        response_event["usage"] = {"input_tokens": 2_147_483_648, "output_tokens": 0}
        with self.assertRaises(HarnessError):
            MockProviderAdapter(bad_cases)

        retry_cases = json.loads(json.dumps(self.dataset["cases"]))
        error_event = next(
            event for case in retry_cases for event in case["mock_sequence"]
            if event["type"] == "error"
        )
        error_event["retry_after_ms"] = 2_147_483_648
        with self.assertRaises(HarnessError):
            MockProviderAdapter(retry_cases)
        null_retry_cases = json.loads(json.dumps(self.dataset["cases"]))
        null_error_event = next(
            event for case in null_retry_cases for event in case["mock_sequence"]
            if event["type"] == "error"
        )
        null_error_event["retry_after_ms"] = None
        with self.assertRaises(HarnessError):
            MockProviderAdapter(null_retry_cases)
        null_retry_dataset = dict(self.dataset)
        null_retry_dataset["cases"] = null_retry_cases
        with tempfile.TemporaryDirectory() as temp_dir:
            null_path = Path(temp_dir) / "null-retry-delay.json"
            null_path.write_text(json.dumps(null_retry_dataset), encoding="utf-8")
            with self.assertRaises(HarnessError):
                load_dataset(null_path)

        with tempfile.TemporaryDirectory() as temp_dir:
            path = Path(temp_dir) / "oversized-retry-delay.json"
            bad_dataset = dict(self.dataset)
            bad_dataset["cases"] = retry_cases
            path.write_text(json.dumps(bad_dataset), encoding="utf-8")
            with self.assertRaises(HarnessError):
                load_dataset(path)

    def test_artifact_metadata_values_are_finite_and_non_pii(self):
        manifest, results = execute_run(
            self.dataset, self.digest, MockProviderAdapter(self.dataset["cases"]),
            run_id="00000000-0000-4000-8000-000000000021"
        )
        changed = [dict(row) for row in results]
        changed[0]["reason_code"] = "person@example.com"
        with tempfile.TemporaryDirectory() as temp_dir:
            with self.assertRaises(HarnessError):
                write_artifacts(Path(temp_dir) / "freeform-reason", manifest, changed)

        changed = [dict(row) for row in results]
        successful = next(row for row in changed if row["status"] == "MOCK_RESPONSE_SHAPE_AND_TOKEN_CHECKS_PASS")
        successful["reason_code"] = "NO_RESPONSE"
        with tempfile.TemporaryDirectory() as temp_dir:
            with self.assertRaises(HarnessError):
                write_artifacts(Path(temp_dir) / "contradictory-reason", manifest, changed)

        for field, value in (
            ("created_at_utc", "person@example.com"),
            ("python_version", "3.13.0person"),
            ("python_version", "٣.١٣.٠"),
            ("harness_version", "person@example.com"),
            ("protocol_document_id", "person@example.com"),
        ):
            altered = dict(manifest)
            altered[field] = value
            with tempfile.TemporaryDirectory() as temp_dir:
                with self.subTest(field=field), self.assertRaises(HarnessError):
                    write_artifacts(Path(temp_dir) / f"bad-{field}", altered, results)

    def test_json_schema_numeric_caps_match_runtime_contract(self):
        schema_path = ROOT / "docs/en/architecture/chat-translation-benchmark-input.schema.json"
        schema = json.loads(schema_path.read_text(encoding="utf-8"))
        variants = schema["properties"]["cases"]["items"]["properties"]["mock_sequence"]["items"]["oneOf"]
        response = next(item for item in variants if item["properties"]["type"].get("const") == "response")
        error = next(item for item in variants if item["properties"]["type"].get("const") == "error")
        usage = response["properties"]["usage"]["properties"]
        self.assertEqual(usage["input_tokens"]["maximum"], MAX_USAGE_TOKENS)
        self.assertEqual(usage["output_tokens"]["maximum"], MAX_USAGE_TOKENS)
        self.assertEqual(error["properties"]["retry_after_ms"]["maximum"], MAX_RETRY_AFTER_MS)

    def test_artifact_writer_enforces_usage_and_retry_numeric_caps(self):
        manifest, results = execute_run(
            self.dataset, self.digest, MockProviderAdapter(self.dataset["cases"]),
            run_id="00000000-0000-4000-8000-000000000020"
        )
        changed = [dict(row) for row in results]
        success = next(row for row in changed if row["status"] == "MOCK_RESPONSE_SHAPE_AND_TOKEN_CHECKS_PASS")
        success["usage"] = {"input_tokens": MAX_USAGE_TOKENS + 1, "output_tokens": 0}
        with tempfile.TemporaryDirectory() as temp_dir:
            with self.assertRaises(HarnessError):
                write_artifacts(Path(temp_dir) / "oversized-result-usage", manifest, changed)

        changed = [dict(row) for row in results]
        retrying = next(row for row in changed if row["attempt_count"] > 1)
        retrying["attempts"] = [dict(attempt) for attempt in retrying["attempts"]]
        retrying["attempts"][0]["retry_after_ms_recorded"] = MAX_RETRY_AFTER_MS + 1
        with tempfile.TemporaryDirectory() as temp_dir:
            with self.assertRaises(HarnessError):
                write_artifacts(Path(temp_dir) / "oversized-attempt-delay", manifest, changed)

        bad_manifest = dict(manifest)
        bad_manifest["total_usage"] = dict(manifest["total_usage"])
        bad_manifest["total_usage"]["input_tokens"] = MAX_USAGE_TOKENS * MAX_CASE_COUNT + 1
        with tempfile.TemporaryDirectory() as temp_dir:
            with self.assertRaises(HarnessError):
                write_artifacts(Path(temp_dir) / "oversized-manifest-usage", bad_manifest, results)

    def test_source_revision_rejects_non_sha_environment_values(self):
        with patch.dict(os.environ, {"GITHUB_SHA": "person@example.com"}):
            manifest, _ = execute_run(
                self.dataset, self.digest, MockProviderAdapter(self.dataset["cases"]),
                run_id="00000000-0000-4000-8000-000000000019"
            )
        self.assertIsNone(manifest["source_revision"])

        manifest["source_revision"] = "person@example.com"
        with tempfile.TemporaryDirectory() as temp_dir:
            with self.assertRaises(HarnessError):
                write_artifacts(Path(temp_dir) / "bad-source-revision", manifest, [])

    def test_runner_and_writer_enforce_case_count_limit(self):
        oversized = dict(self.dataset)
        oversized["cases"] = self.dataset["cases"] * 11
        with self.assertRaises(HarnessError):
            execute_run(oversized, self.digest, MockProviderAdapter(oversized["cases"]))
        with tempfile.TemporaryDirectory() as temp_dir:
            with self.assertRaises(HarnessError):
                write_artifacts(Path(temp_dir) / "too-many", {}, [{}] * 51)

    def test_case_and_scenario_ids_must_be_opaque_synthetic_identifiers(self):
        bad = dict(self.dataset)
        bad["cases"] = [dict(self.dataset["cases"][0])]
        bad["cases"][0]["case_id"] = "person@example.com"
        with tempfile.TemporaryDirectory() as temp_dir:
            path = Path(temp_dir) / "pii-id.json"
            path.write_text(json.dumps(bad), encoding="utf-8")
            with self.assertRaises(HarnessError):
                load_dataset(path)

    def test_mock_manifest_rejects_non_null_cost_metadata(self):
        manifest, results = execute_run(
            self.dataset, self.digest, MockProviderAdapter(self.dataset["cases"]),
            run_id="00000000-0000-4000-8000-000000000017"
        )
        manifest["cost_usd"] = "must-not-be-persisted"
        with tempfile.TemporaryDirectory() as temp_dir:
            with self.assertRaises(HarnessError):
                write_artifacts(Path(temp_dir) / "bad-cost", manifest, results)

    def test_non_synthetic_dataset_is_rejected(self):
        data = dict(self.dataset)
        data["data_classification"] = "CUSTOMER"
        with self.assertRaises(HarnessError):
            execute_run(data, self.digest, MockProviderAdapter(data["cases"]))

    def test_non_mock_adapter_is_rejected_before_execution(self):
        class ExternalLookingAdapter:
            name = "external"
            version = "test"
            called = False
            def translate(self, request):
                self.called = True
                raise AssertionError("must never be called")
        adapter = ExternalLookingAdapter()
        with self.assertRaises(HarnessError):
            execute_run(self.dataset, self.digest, adapter)
        self.assertFalse(adapter.called)

    def test_attempt_cap_is_enforced(self):
        with self.assertRaises(HarnessError):
            execute_run(self.dataset, self.digest, MockProviderAdapter(self.dataset["cases"]), max_attempts=4)

    def test_artifacts_are_parseable_and_output_not_overwritten(self):
        manifest, results = execute_run(
            self.dataset, self.digest, MockProviderAdapter(self.dataset["cases"]), run_id="00000000-0000-4000-8000-000000000008"
        )
        with tempfile.TemporaryDirectory() as temp_dir:
            output_dir = Path(temp_dir) / "run"
            write_artifacts(output_dir, manifest, results)
            parsed_manifest, parsed_results = verify_artifacts(output_dir)
            self.assertEqual(parsed_manifest["dataset_sha256"], self.digest)
            self.assertEqual(
                parsed_manifest["results_sha256"],
                hashlib.sha256((output_dir / "results.jsonl").read_bytes()).hexdigest(),
            )
            self.assertEqual(parsed_manifest["artifact_commit_marker"], "MANIFEST_WRITTEN_LAST")
            self.assertEqual(len(parsed_results), 5)
            self.assertNotIn("source_text", parsed_results[0])
            self.assertNotIn("output_text", parsed_results[0])
            with self.assertRaises(HarnessError):
                write_artifacts(output_dir, manifest, results)
            with (output_dir / "results.jsonl").open("a", encoding="utf-8") as stream:
                stream.write("{}\n")
            with self.assertRaises(HarnessError):
                verify_artifacts(output_dir)

    def test_artifact_verifier_rejects_missing_commit_marker(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            output_dir = Path(temp_dir) / "partial"
            output_dir.mkdir()
            (output_dir / "results.jsonl").write_text("{}\n", encoding="utf-8")
            with self.assertRaises(HarnessError):
                verify_artifacts(output_dir)

    def test_artifact_writer_rejects_symlink_destination(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            root = Path(temp_dir)
            target = root / "target"
            target.mkdir()
            link = root / "link"
            link.symlink_to(target, target_is_directory=True)
            with self.assertRaises(HarnessError):
                write_artifacts(link, {}, [])

    def test_cli_writes_offline_smoke_artifacts(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            output_dir = Path(temp_dir) / "cli-run"
            exit_code = main(["--input", str(FIXTURE), "--output-dir", str(output_dir)])
            self.assertEqual(exit_code, 0)
            self.assertTrue((output_dir / "manifest.json").is_file())
            self.assertTrue((output_dir / "results.jsonl").is_file())

    def test_dataset_rejects_unknown_top_level_and_case_fields(self):
        bad = dict(self.dataset)
        bad["unexpected"] = True
        with tempfile.TemporaryDirectory() as temp_dir:
            path = Path(temp_dir) / "bad-top-level.json"
            path.write_text(json.dumps(bad), encoding="utf-8")
            with self.assertRaises(HarnessError):
                load_dataset(path)
        bad = dict(self.dataset)
        bad["cases"] = [dict(self.dataset["cases"][0])]
        bad["cases"][0]["unexpected"] = True
        with tempfile.TemporaryDirectory() as temp_dir:
            path = Path(temp_dir) / "bad-case.json"
            path.write_text(json.dumps(bad), encoding="utf-8")
            with self.assertRaises(HarnessError):
                load_dataset(path)

    def test_dataset_rejects_invalid_locale_tag_shape(self):
        bad = dict(self.dataset)
        bad["cases"] = [dict(self.dataset["cases"][0])]
        bad["cases"][0]["source_locale"] = "english_US"
        with tempfile.TemporaryDirectory() as temp_dir:
            path = Path(temp_dir) / "bad-locale.json"
            path.write_text(json.dumps(bad), encoding="utf-8")
            with self.assertRaises(HarnessError):
                load_dataset(path)

    def test_dataset_rejects_duplicate_case_ids(self):
        bad = dict(self.dataset)
        bad["cases"] = list(self.dataset["cases"]) + [dict(self.dataset["cases"][0])]
        with tempfile.TemporaryDirectory() as temp_dir:
            path = Path(temp_dir) / "bad.json"
            path.write_text(json.dumps(bad), encoding="utf-8")
            with self.assertRaises(HarnessError):
                load_dataset(path)


    def test_overlapping_protected_token_occurrences_are_counted(self):
        self.assertTrue(_protected_tokens_match(["aba"], "aba"))
        self.assertFalse(_protected_tokens_match(["aba"], "ababa"))
        self.assertTrue(_protected_tokens_match(["aba", "aba"], "ababa"))
        self.assertFalse(_protected_tokens_match(["aa"], "aaa"))

    def test_overlapping_token_counting_is_not_non_overlapping_count(self):
        self.assertEqual(_protected_tokens_match(["aba"], "ababa"), False)
        self.assertEqual(_protected_tokens_match(["aba", "aba"], "ababa"), True)

    def test_protected_token_count_stops_after_excess_multiplicity(self):
        text = "a" * 20_000
        token = "a" * 413
        self.assertEqual(
            _count_overlapping_occurrences(text, token, stop_after=1),
            2,
        )
        tokens = ["a" * size for size in range(413, 513)]
        self.assertFalse(_protected_tokens_match(tokens, text))

    def test_protected_token_count_rejects_invalid_early_exit_cap(self):
        with self.assertRaises(ValueError):
            _count_overlapping_occurrences("aaaa", "aa", stop_after=True)
        with self.assertRaises(ValueError):
            _count_overlapping_occurrences("aaaa", "aa", stop_after=-1)

    def test_response_usage_rejects_unknown_metadata(self):
        valid, reason = _validate_response(
            {"text": "plain response", "usage": {
                "input_tokens": 1, "output_tokens": 2, "unexpected": {"raw": "value"}
            }},
            [],
        )
        self.assertFalse(valid)
        self.assertEqual(reason, "INVALID_USAGE_SHAPE")

    def test_artifact_verifier_rejects_nested_raw_content_and_unknown_fields(self):
        manifest, results = execute_run(
            self.dataset, self.digest, MockProviderAdapter(self.dataset["cases"]), run_id="00000000-0000-4000-8000-000000000009"
        )
        with tempfile.TemporaryDirectory() as temp_dir:
            output_dir = Path(temp_dir) / "run"
            write_artifacts(output_dir, manifest, results)
            rows_path = output_dir / "results.jsonl"
            rows = [json.loads(line) for line in rows_path.read_text(encoding="utf-8").splitlines()]
            rows[0]["unexpected_metadata"] = {"source_text": "must never persist"}
            rows_path.write_text("".join(json.dumps(row) + "\n" for row in rows), encoding="utf-8")
            manifest_path = output_dir / "manifest.json"
            committed = json.loads(manifest_path.read_text(encoding="utf-8"))
            committed["results_sha256"] = hashlib.sha256(rows_path.read_bytes()).hexdigest()
            manifest_path.write_text(json.dumps(committed), encoding="utf-8")
            with self.assertRaises(HarnessError):
                verify_artifacts(output_dir)

    def test_artifact_writer_rejects_unknown_nested_usage_fields(self):
        manifest, results = execute_run(
            self.dataset, self.digest, MockProviderAdapter(self.dataset["cases"]), run_id="00000000-0000-4000-8000-000000000010"
        )
        results[0]["usage"] = {"input_tokens": 1, "output_tokens": 2, "private": "unexpected"}
        with tempfile.TemporaryDirectory() as temp_dir:
            with self.assertRaises(HarnessError):
                write_artifacts(Path(temp_dir) / "run", manifest, results)


    def test_dataset_rejects_duplicate_json_keys_at_any_depth(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            path = Path(temp_dir) / "duplicate.json"
            path.write_text('{"schema_version":"1.0.0","schema_version":"1.0.0"}', encoding="utf-8")
            with self.assertRaises(HarnessError):
                load_dataset(path)

    def test_dataset_enforces_byte_and_text_limits(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            path = Path(temp_dir) / "oversized.json"
            path.write_text(" " * (1_048_577), encoding="utf-8")
            with self.assertRaises(HarnessError):
                load_dataset(path)
        bad = dict(self.dataset)
        bad["cases"] = [dict(self.dataset["cases"][0])]
        bad["cases"][0]["source_text"] = "x" * 20_001
        with tempfile.TemporaryDirectory() as temp_dir:
            path = Path(temp_dir) / "oversized-field.json"
            path.write_text(json.dumps(bad), encoding="utf-8")
            with self.assertRaises(HarnessError):
                load_dataset(path)

    def test_writer_rejects_expectation_and_manifest_usage_contradictions(self):
        manifest, results = execute_run(
            self.dataset, self.digest, MockProviderAdapter(self.dataset["cases"]), run_id="00000000-0000-4000-8000-000000000011"
        )
        with tempfile.TemporaryDirectory() as temp_dir:
            changed = [dict(row) for row in results]
            changed[0]["expectation_met"] = not changed[0]["expectation_met"]
            with self.assertRaises(HarnessError):
                write_artifacts(Path(temp_dir) / "bad-expectation", manifest, changed)
            changed = [dict(row) for row in results]
            changed[0]["usage"] = {"input_tokens": 999, "output_tokens": 999}
            with self.assertRaises(HarnessError):
                write_artifacts(Path(temp_dir) / "bad-usage", manifest, changed)

    def test_writer_rejects_usage_for_a_rejected_response(self):
        manifest, results = execute_run(
            self.dataset, self.digest, MockProviderAdapter(self.dataset["cases"]),
            run_id="00000000-0000-4000-8000-000000000018"
        )
        rejected = next(row for row in results if row["status"] == "MOCK_PROTECTED_TOKEN_REJECTED")
        rejected["usage"] = {"input_tokens": 10, "output_tokens": 5}
        with tempfile.TemporaryDirectory() as temp_dir:
            with self.assertRaises(HarnessError):
                write_artifacts(Path(temp_dir) / "rejected-usage", manifest, results)

    def test_writer_rejects_attempts_above_manifest_limit(self):
        manifest, results = execute_run(
            self.dataset, self.digest, MockProviderAdapter(self.dataset["cases"]), run_id="00000000-0000-4000-8000-000000000012"
        )
        manifest["max_attempts"] = 1
        with tempfile.TemporaryDirectory() as temp_dir:
            with self.assertRaises(HarnessError):
                write_artifacts(Path(temp_dir) / "bad-limit", manifest, results)

    def test_writer_rejects_case_order_not_reproducible_from_seed(self):
        manifest, results = execute_run(
            self.dataset, self.digest, MockProviderAdapter(self.dataset["cases"]),
            run_id="00000000-0000-4000-8000-000000000022", seed=42,
        )
        reordered = [dict(row) for row in reversed(results)]
        altered_manifest = dict(manifest)
        altered_manifest["case_order"] = [row["case_id"] for row in reordered]
        with tempfile.TemporaryDirectory() as temp_dir:
            with self.assertRaisesRegex(HarnessError, "reproduced from the manifest seed"):
                write_artifacts(Path(temp_dir) / "seed-order-mismatch", altered_manifest, reordered)

    def test_writer_rejects_string_subclasses_in_optional_output_digest(self):
        class StringSubclass(str):
            pass

        manifest, results = execute_run(
            self.dataset, self.digest, MockProviderAdapter(self.dataset["cases"]),
            run_id="00000000-0000-4000-8000-000000000023",
        )
        changed = [dict(row) for row in results]
        successful = next(row for row in changed if row["output_sha256"] is not None)
        successful["output_sha256"] = StringSubclass(successful["output_sha256"])
        with tempfile.TemporaryDirectory() as temp_dir:
            with self.assertRaises(HarnessError):
                write_artifacts(Path(temp_dir) / "string-subclass-digest", manifest, changed)

    def test_writer_rejects_request_id_not_bound_to_attempt(self):
        manifest, results = execute_run(
            self.dataset, self.digest, MockProviderAdapter(self.dataset["cases"]), run_id="00000000-0000-4000-8000-000000000013"
        )
        changed = [dict(row) for row in results]
        target = next(row for row in changed if row["attempt_count"] > 1)
        target["attempts"] = [dict(attempt) for attempt in target["attempts"]]
        target["attempts"][0]["request_id"] = "mock-forged-request"
        target["request_id"] = target["attempts"][-1]["request_id"]
        with tempfile.TemporaryDirectory() as temp_dir:
            with self.assertRaises(HarnessError):
                write_artifacts(Path(temp_dir) / "bad-request-id", manifest, changed)

    def test_verifier_rejects_untracked_artifact_directory_entries(self):
        manifest, results = execute_run(
            self.dataset, self.digest, MockProviderAdapter(self.dataset["cases"]),
            run_id="00000000-0000-4000-8000-000000000024",
        )
        with tempfile.TemporaryDirectory() as temp_dir:
            output_dir = Path(temp_dir) / "extra-entry"
            write_artifacts(output_dir, manifest, results)
            (output_dir / "transcript.txt").write_text("untracked raw content", encoding="utf-8")
            with self.assertRaisesRegex(HarnessError, "only the two regular benchmark artifacts"):
                verify_artifacts(output_dir)

    def test_verifier_rejects_duplicate_keys_and_symlink_artifact_files(self):
        manifest, results = execute_run(
            self.dataset, self.digest, MockProviderAdapter(self.dataset["cases"]), run_id="00000000-0000-4000-8000-000000000014"
        )
        with tempfile.TemporaryDirectory() as temp_dir:
            output_dir = Path(temp_dir) / "run"
            write_artifacts(output_dir, manifest, results)
            manifest_path = output_dir / "manifest.json"
            manifest_path.write_text('{"artifact_schema_version":"1.0.0","artifact_schema_version":"1.0.0"}', encoding="utf-8")
            with self.assertRaises(HarnessError):
                verify_artifacts(output_dir)
        with tempfile.TemporaryDirectory() as temp_dir:
            root = Path(temp_dir)
            target = root / "target"
            target.mkdir()
            (target / "manifest.json").write_text("{}", encoding="utf-8")
            (target / "results.jsonl").write_text("{}\\n", encoding="utf-8")
            output_dir = root / "linked"
            output_dir.mkdir()
            (output_dir / "manifest.json").symlink_to(target / "manifest.json")
            (output_dir / "results.jsonl").write_text("{}\\n", encoding="utf-8")
            with self.assertRaises(HarnessError):
                verify_artifacts(output_dir)


    def test_response_rejects_unknown_top_level_fields(self):
        valid, reason = _validate_response({"text": "translated", "unexpected": "sensitive"}, [])
        self.assertFalse(valid)
        self.assertEqual(reason, "INVALID_RESPONSE_SHAPE")

    def test_execute_run_rejects_non_string_run_id_values(self):
        for invalid_run_id in ("", False, 0):
            with self.subTest(run_id=repr(invalid_run_id)):
                with self.assertRaises(HarnessError):
                    execute_run(
                        self.dataset, self.digest, MockProviderAdapter(self.dataset["cases"]),
                        run_id=invalid_run_id,
                    )

    def test_execute_run_rejects_boolean_attempt_limit_and_bad_dataset_digest(self):
        adapter = MockProviderAdapter(self.dataset["cases"])
        with self.assertRaises(HarnessError):
            execute_run(self.dataset, self.digest, adapter, max_attempts=True)
        with self.assertRaises(HarnessError):
            execute_run(self.dataset, "not-a-sha256", MockProviderAdapter(self.dataset["cases"]))
        with self.assertRaises(HarnessError):
            execute_run(self.dataset, "0" * 64, MockProviderAdapter(self.dataset["cases"]))

    def test_dataset_rejects_unclassified_mock_error_category(self):
        bad = dict(self.dataset)
        bad["cases"] = [dict(case) for case in self.dataset["cases"]]
        target = next(case for case in bad["cases"] if case["case_id"] == "SMOKE-003")
        target["mock_sequence"] = [{"type": "error", "category": "secret-bearing-unclassified-error"}]
        with tempfile.TemporaryDirectory() as temp_dir:
            path = Path(temp_dir) / "bad-error-category.json"
            path.write_text(json.dumps(bad), encoding="utf-8")
            with self.assertRaises(HarnessError):
                load_dataset(path)


    def test_writer_failure_between_file_publications_fails_closed(self):
        manifest, results = execute_run(
            self.dataset, self.digest, MockProviderAdapter(self.dataset["cases"]), run_id="00000000-0000-4000-8000-000000000015"
        )
        with tempfile.TemporaryDirectory() as temp_dir:
            output_dir = Path(temp_dir) / "interrupted"
            real_replace = os.replace
            calls = {"count": 0}

            def fail_manifest_publish(source, destination):
                calls["count"] += 1
                if calls["count"] == 2:
                    raise OSError("injected manifest publication failure")
                return real_replace(source, destination)

            with patch("tools.chat_translation_benchmark.harness.os.replace", side_effect=fail_manifest_publish):
                with self.assertRaises(OSError):
                    write_artifacts(output_dir, manifest, results)
            self.assertTrue((output_dir / "results.jsonl").is_file())
            self.assertFalse((output_dir / "manifest.json").exists())
            with self.assertRaises(HarnessError):
                verify_artifacts(output_dir)


    def test_dataset_requires_utf8_and_rejects_unpaired_surrogates(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            utf16_path = Path(temp_dir) / "utf16.json"
            utf16_path.write_bytes(json.dumps(self.dataset).encode("utf-16"))
            with self.assertRaises(HarnessError):
                load_dataset(utf16_path)
            surrogate_path = Path(temp_dir) / "surrogate.json"
            bad = dict(self.dataset)
            bad["description"] = chr(0xD800)
            surrogate_path.write_text(json.dumps(bad), encoding="utf-8")
            with self.assertRaises(HarnessError):
                load_dataset(surrogate_path)


    def test_rejects_unpaired_surrogates_in_tokens_seed_and_run_id(self):
        bad = dict(self.dataset)
        bad["cases"] = [dict(case) for case in self.dataset["cases"]]
        bad["cases"][0]["protected_tokens"] = [chr(0xD800)]
        with tempfile.TemporaryDirectory() as temp_dir:
            path = Path(temp_dir) / "surrogate-token.json"
            path.write_text(json.dumps(bad), encoding="utf-8")
            with self.assertRaises(HarnessError):
                load_dataset(path)
        with self.assertRaises(HarnessError):
            execute_run(self.dataset, self.digest, MockProviderAdapter(self.dataset["cases"]), seed=chr(0xD800))
        with self.assertRaises(HarnessError):
            execute_run(self.dataset, self.digest, MockProviderAdapter(self.dataset["cases"]), run_id=chr(0xD800))


    def test_verifier_enforces_artifact_byte_budget(self):
        manifest, results = execute_run(
            self.dataset, self.digest, MockProviderAdapter(self.dataset["cases"]), run_id="00000000-0000-4000-8000-000000000016"
        )
        with tempfile.TemporaryDirectory() as temp_dir:
            output_dir = Path(temp_dir) / "oversized-artifacts"
            write_artifacts(output_dir, manifest, results)
            with (output_dir / "results.jsonl").open("ab") as stream:
                stream.write(b" " * (2_097_153))
            with self.assertRaises(HarnessError):
                verify_artifacts(output_dir)


if __name__ == "__main__":
    unittest.main()
