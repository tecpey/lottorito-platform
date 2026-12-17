"""Parse TLC progress records from model-checking logs."""

import re

_PROGRESS_LINE = re.compile(
    r"Progress\\((?P<depth>\\d+)\\).*?:\\s*"
    r"(?P<generated>[\\d,]+)\\s+states generated"
    r"(?:\\s+\\((?P<generated_rate>[\\d,]+)\\s+s/min\\))?,\\s*"
    r"(?P<distinct>[\\d,]+)\\s+distinct states found"
    r"(?:\\s+\\((?P<distinct_rate>[\\d,]+)\\s+ds/min\\))?,\\s*"
    r"(?P<queued>[\\d,]+)\\s+states left on queue",
    re.MULTILINE,
)


def parse_last_progress(log_text: str) -> dict | None:
    """Return the last TLC progress snapshot, including rates when present."""
    matches = list(_PROGRESS_LINE.finditer(log_text))
    if not matches:
        return None
    match = matches[-1]
    return {
        "depth": int(match.group("depth")),
        "generated_states": int(match.group("generated").replace(",", "")),
        "distinct_states": int(match.group("distinct").replace(",", "")),
        "queued_states": int(match.group("queued").replace(",", "")),
        "generated_rate_per_minute": (
            int(match.group("generated_rate").replace(",", ""))
            if match.group("generated_rate") else None
        ),
        "distinct_rate_per_minute": (
            int(match.group("distinct_rate").replace(",", ""))
            if match.group("distinct_rate") else None
        ),
    }
