"""Parse TLC progress records from model-checking logs."""

import re

_PROGRESS_LINE = re.compile(
    r"Progress\\((?P<depth>\\d+)\\).*?:\\s*"
    r"(?P<generated>[\\d,]+)\\s+states generated(?:\\s+\\([^)]*\\))?,\\s*"
    r"(?P<distinct>[\\d,]+)\\s+distinct states found(?:\\s+\\([^)]*\\))?,\\s*"
    r"(?P<queued>[\\d,]+)\\s+states left on queue",
    re.MULTILINE,
)


def parse_last_progress(log_text: str) -> dict | None:
    """Return the last progress snapshot, accepting logs with or without rates."""
    matches = list(_PROGRESS_LINE.finditer(log_text))
    if not matches:
        return None
    match = matches[-1]
    return {
        "depth": int(match.group("depth")),
        "generated_states": int(match.group("generated").replace(",", "")),
        "distinct_states": int(match.group("distinct").replace(",", "")),
        "queued_states": int(match.group("queued").replace(",", "")),
    }
