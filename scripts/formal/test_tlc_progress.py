import unittest

from tlc_progress import parse_last_progress


class ParseLastProgressTests(unittest.TestCase):
    def test_parses_current_tlc_format_with_throughput_rates(self):
        line = (
            "Progress(9) at 2026-12-15 07:41:25: 116,543 states generated "
            "(116,543 s/min), 29,048 distinct states found "
            "(29,048 ds/min), 18,388 states left on queue."
        )
        self.assertEqual(
            parse_last_progress(line),
            {
                "depth": 9,
                "generated_states": 116543,
                "distinct_states": 29048,
                "queued_states": 18388,
                "generated_rate_per_minute": 116543,
                "distinct_rate_per_minute": 29048,
            },
        )

    def test_parses_legacy_format_without_throughput_rates(self):
        line = (
            "Progress(12): 1,234 states generated, "
            "567 distinct states found, 89 states left on queue"
        )
        self.assertEqual(
            parse_last_progress(line),
            {
                "depth": 12,
                "generated_states": 1234,
                "distinct_states": 567,
                "queued_states": 89,
                "generated_rate_per_minute": None,
                "distinct_rate_per_minute": None,
            },
        )

    def test_returns_last_progress_record(self):
        log = (
            "Progress(1): 10 states generated, 8 distinct states found, "
            "2 states left on queue\n"
            "Progress(2): 20 states generated (10 s/min), "
            "15 distinct states found (7 ds/min), 5 states left on queue"
        )
        result = parse_last_progress(log)
        self.assertEqual(result["depth"], 2)
        self.assertEqual(result["generated_states"], 20)
        self.assertEqual(result["generated_rate_per_minute"], 10)
        self.assertEqual(result["distinct_rate_per_minute"], 7)

    def test_returns_none_when_no_progress_exists(self):
        self.assertIsNone(parse_last_progress("TLC parsing started; no progress yet"))


if __name__ == "__main__":
    unittest.main()
