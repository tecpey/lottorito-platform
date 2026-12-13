#!/usr/bin/env python3
"""Deterministic WCAG 2.2 contrast regression check for the Lottorito brand palette."""
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parents[1]

def linear(channel: int) -> float:
    value = channel / 255
    return value / 12.92 if value <= 0.04045 else ((value + 0.055) / 1.055) ** 2.4

def luminance(color: str) -> float:
    value = color.removeprefix("#")
    if not re.fullmatch(r"[0-9A-Fa-f]{6}", value):
        raise ValueError(f"Invalid sRGB color: {color}")
    red, green, blue = (int(value[i:i + 2], 16) for i in (0, 2, 4))
    return 0.2126 * linear(red) + 0.7152 * linear(green) + 0.0722 * linear(blue)

def contrast(foreground: str, background: str) -> float:
    first, second = luminance(foreground), luminance(background)
    lighter, darker = max(first, second), min(first, second)
    return (lighter + 0.05) / (darker + 0.05)

pairs = {
    ("#00786C", "#FFFFFF"): 5.38,
    ("#00786C", "#F3F5F4"): 4.91,
    ("#00786C", "#161A29"): 3.22,
    ("#2BB3A4", "#161A29"): 6.66,
    ("#2BB3A4", "#FFFFFF"): 2.60,
    ("#161A29", "#FFFFFF"): 16.24,
    ("#161A29", "#F3F5F4"): 15.80,
}
for (foreground, background), expected in pairs.items():
    actual = contrast(foreground, background)
    if round(actual + 1e-12, 2) != expected:
        raise SystemExit(f"FAIL: {foreground} on {background}: {actual:.4f}, expected {expected:.2f}")

if not 4.5 <= contrast("#2BB3A4", "#161A29") < 7:
    raise SystemExit("FAIL: Mint on Ink must pass AA normal text but remain below AAA normal text.")
if contrast("#2BB3A4", "#FFFFFF") >= 3:
    raise SystemExit("FAIL: Mint on white must remain disallowed for meaningful non-text UI.")
if contrast("#00786C", "#161A29") < 3:
    raise SystemExit("FAIL: Teal on Ink no longer meets the 3:1 non-text threshold.")

for relative, tokens in {
    "docs/en/product/brand-and-visual-identity.md": ("5.38:1", "4.91:1", "3.22:1", "6.66:1", "2.60:1", "16.24:1", "15.80:1"),
    "assets/logo/README.md": ("5.38:1", "4.91:1", "3.22:1", "6.66:1", "2.60:1", "16.24:1", "15.80:1"),
    "docs/fa/product/brand-and-visual-identity.md": ("۵٫۳۸:۱", "۴٫۹۱:۱", "۳٫۲۲:۱", "۶٫۶۶:۱", "۲٫۶۰:۱", "۱۶٫۲۴:۱", "۱۵٫۸۰:۱"),
    "assets/logo/README.fa.md": ("۵٫۳۸:۱", "۴٫۹۱:۱", "۳٫۲۲:۱", "۶٫۶۶:۱", "۲٫۶۰:۱", "۱۶٫۲۴:۱", "۱۵٫۸۰:۱"),
}.items():
    content = (ROOT / relative).read_text(encoding="utf-8")
    for token in tokens:
        if token not in content:
            raise SystemExit(f"FAIL: {relative} missing {token}")

print("PASS: seven palette contrast pairs and bilingual documentation values")
print("LIMIT: this validates palette math and documented pairs only; it does not audit rendered UI or full WCAG conformance.")
