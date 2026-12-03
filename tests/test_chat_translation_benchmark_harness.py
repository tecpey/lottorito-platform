import hashlib
import json
import tempfile
import unittest
from pathlib import Path

from tools.chat_translation_benchmark.harness import (
    HarnessError, MockProviderAdapter, _protected_tokens_match, _validate_response, execute_run, load_dataset, main, verify_artifacts, write_artifacts
)

ROOT = Path(__file__).resolve().parents[1]
FIXTURE = ROOT / "tests/fixtures/chat_translation_benchmark_smoke.json"


class HarnessTests(unittest.TestCase):
    def setUp(self):
        self.dataset, self.digest = load_dataset(FIXTURE)

    def test_smoke_fixture_expected_outcomes(self):
        adapter = MockProviderAdapter(self.dataset["cases"])
        manifest, results = execute_run(self.dataset, self.digest, adapter, run_id="run-fixed")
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
        manifest_a, _ = execute_run(self.dataset, self.digest, first, seed="same", run_id="a")
        manifest_b, _ = execute_run(self.dataset, self.digest, second, seed="same", run_id="b")
        self.assertEqual(manifest_a["case_order"], manifest_b["case_order"])

    def test_retry_uses_same_idempotency_key_and_is_bounded(self):
        adapter = MockProviderAdapter(self.dataset["cases"])
        _, _ = execute_run(self.dataset, self.digest, adapter, run_id="retry-test", max_attempts=2)
        calls = [call for call in adapter.calls if call["case_id"] == "SMOKE-002"]
        self.assertEqual(len(calls), 2)
        self.assertEqual(calls[0]["idempotency_key"], calls[1]["idempotency_key"])
        self.assertEqual([call["attempt"] for call in calls], [1, 2])

    def test_non_retryable_error_is_not_retried(self):
        adapter = MockProviderAdapter(self.dataset["cases"])
        _, results = execute_run(self.dataset, self.digest, adapter, run_id="no-retry")
        row = next(item for item in results if item["case_id"] == "SMOKE-003")
        self.assertEqual(row["attempt_count"], 1)
        self.assertEqual(row["status"], "MOCK_PROVIDER_FAILURE")

    def test_protected_token_mutation_is_rejected_without_retry(self):
        adapter = MockProviderAdapter(self.dataset["cases"])
        _, results = execute_run(self.dataset, self.digest, adapter, run_id="token-test")
        row = next(item for item in results if item["case_id"] == "SMOKE-004")
        self.assertEqual(row["status"], "MOCK_PROTECTED_TOKEN_REJECTED")
        self.assertEqual(row["attempt_count"], 1)

    def test_invalid_response_shape_is_rejected_without_retry(self):
        adapter = MockProviderAdapter(self.dataset["cases"])
        _, results = execute_run(self.dataset, self.digest, adapter, run_id="shape-test")
        row = next(item for item in results if item["case_id"] == "SMOKE-005")
        self.assertEqual(row["status"], "MOCK_RESPONSE_REJECTED")
        self.assertEqual(row["attempt_count"], 1)

    def test_duplicate_protected_tokens_are_counted_exactly(self):
        self.assertTrue(_protected_tokens_match(["USD", "USD"], "USD and USD"))
        self.assertFalse(_protected_tokens_match(["USD", "USD"], "USD only"))
        self.assertFalse(_protected_tokens_match(["+10.00"], "-10.00"))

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
            self.dataset, self.digest, MockProviderAdapter(self.dataset["cases"]), run_id="artifact-test"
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
            self.dataset, self.digest, MockProviderAdapter(self.dataset["cases"]), run_id="nested-privacy"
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
            self.dataset, self.digest, MockProviderAdapter(self.dataset["cases"]), run_id="nested-usage"
        )
        results[0]["usage"] = {"input_tokens": 1, "output_tokens": 2, "private": "unexpected"}
        with tempfile.TemporaryDirectory() as temp_dir:
            with self.assertRaises(HarnessError):
                write_artifacts(Path(temp_dir) / "run", manifest, results)

if __name__ == "__main__":
    unittest.main()
