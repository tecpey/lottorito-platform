#!/usr/bin/env python3
"""Fail-closed validation for Lottorito's static SVG brand assets."""
from pathlib import Path
import re
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]
ASSET_DIR = ROOT / "assets" / "logo"
EXPECTED_FILES = {"favicon.svg", "mark.svg", "wordmark-dark.svg", "wordmark.svg"}
SVG_NS = "http://www.w3.org/2000/svg"
XLINK_NS = "http://www.w3.org/1999/xlink"
ALLOWED_ELEMENTS = {"svg", "title", "path", "g", "use"}
ALLOWED_ATTRIBUTES = {
    "viewBox", "role", "aria-labelledby", "fill", "d", "id",
    "fill-rule", "x", "y", "href",
}
HEX_COLOR = re.compile(r"#[0-9A-Fa-f]{6}")
VIEWBOX = re.compile(r"\s*-?\d+(?:\.\d+)?(?:\s+-?\d+(?:\.\d+)?){3}\s*")

def local_name(name: str) -> str:
    return name.rsplit("}", 1)[-1]

def validate(path: Path) -> None:
    raw = path.read_bytes()
    if re.search(rb"<!\s*(DOCTYPE|ENTITY)", raw, re.IGNORECASE):
        raise SystemExit(f"FAIL: DTD/entity declarations are forbidden: {path.name}")

    try:
        root = ET.fromstring(raw)
    except ET.ParseError as error:
        raise SystemExit(f"FAIL: invalid SVG XML in {path.name}: {error}") from error

    if root.tag != f"{{{SVG_NS}}}svg":
        raise SystemExit(f"FAIL: root must be an SVG-namespace <svg>: {path.name}")

    ids: set[str] = set()
    references: list[str] = []
    title_ids: set[str] = set()

    for node in root.iter():
        tag = local_name(node.tag)
        if tag not in ALLOWED_ELEMENTS:
            raise SystemExit(f"FAIL: forbidden SVG element <{tag}> in {path.name}")

        for raw_name, value in node.attrib.items():
            name = local_name(raw_name)
            if name.lower().startswith("on"):
                raise SystemExit(f"FAIL: event-handler attribute {name} in {path.name}")
            if name not in ALLOWED_ATTRIBUTES:
                raise SystemExit(f"FAIL: unsupported SVG attribute {name} in {path.name}")
            if name == "href":
                if raw_name not in {"href", f"{{{XLINK_NS}}}href"}:
                    raise SystemExit(f"FAIL: unexpected href namespace in {path.name}")
                if not value.startswith("#") or len(value) < 2:
                    raise SystemExit(f"FAIL: only local fragment hrefs are allowed in {path.name}")
                references.append(value[1:])
            elif name == "id":
                if value in ids:
                    raise SystemExit(f"FAIL: duplicate SVG id {value!r} in {path.name}")
                ids.add(value)
                if tag == "title":
                    title_ids.add(value)
            elif name == "fill" and not HEX_COLOR.fullmatch(value):
                raise SystemExit(f"FAIL: only explicit six-digit hex fills are allowed in {path.name}")
            elif name == "viewBox" and not VIEWBOX.fullmatch(value):
                raise SystemExit(f"FAIL: invalid viewBox in {path.name}")
            elif name == "aria-labelledby":
                references.extend(value.split())

    unresolved = sorted(set(references) - ids)
    if unresolved:
        raise SystemExit(f"FAIL: unresolved local SVG references in {path.name}: {unresolved}")

    if path.name != "favicon.svg":
        labelled_by = root.attrib.get("aria-labelledby")
        if not labelled_by or not set(labelled_by.split()).issubset(title_ids):
            raise SystemExit(f"FAIL: accessible title reference is required in {path.name}")

    print(f"PASS: {path.relative_to(ROOT)} (static allowlist, local references, no active/external content)")

def main() -> None:
    actual = {path.name for path in ASSET_DIR.glob("*.svg")}
    if actual != EXPECTED_FILES:
        raise SystemExit(
            f"FAIL: expected exactly {sorted(EXPECTED_FILES)}, found {sorted(actual)}"
        )
    for name in sorted(EXPECTED_FILES):
        validate(ASSET_DIR / name)

if __name__ == "__main__":
    main()
