#!/usr/bin/env python3
"""Writes Crok Desktop for Windows' translations from the macOS app's tables.

The two apps say the same things in the same six languages (English, 简体中文, 日本語, Español,
Français, Deutsch), so the Windows app does not keep tables of its own: this reads every
`static let <table>: [String: String] = [ ... ]` in desktop/macOS/Sources/GrokDesktop/L10n*.swift,
merges them per language the way `L10n.tables` does (the first table to name a key keeps it), and
writes src/shared/l10n-tables.json. `--check` fails when the committed file differs from what the
Swift sources give, which `make check` runs.

Usage: extract-l10n.py [--check]   (no build, no network)
"""
from __future__ import annotations

import json
import pathlib
import re
import sys

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parent.parent.parent
SOURCES = ROOT / "desktop/macOS/Sources/GrokDesktop"
OUTPUT = HERE.parent / "src/shared/l10n-tables.json"

# Table name prefix -> language code, in L10n.swift's order of merging.
LANGUAGES = [("english", "en"), ("chineseSimplified", "zh-Hans"), ("japanese", "ja"), ("spanish", "es"),
             ("french", "fr"), ("german", "de")]
# The table suffixes in merge order: L10n.swift's own, then Panels, Device, Phone and Remote.
SUFFIXES = ["", "Panels", "Device", "Phone", "Remote"]

TABLE = re.compile(r"static let (\w+): \[String: String\] = \[(.*?)\n    \]", re.S)
ENTRY = re.compile(r'"((?:[^"\\]|\\.)*)"\s*:\s*"((?:[^"\\]|\\.)*)"')


def unescape(text: str) -> str:
    """A Swift string literal's contents as the string it is."""
    out: list[str] = []
    index = 0
    while index < len(text):
        char = text[index]
        if char != "\\":
            out.append(char)
            index += 1
            continue
        nxt = text[index + 1] if index + 1 < len(text) else ""
        if nxt == "u" and text[index + 2:index + 3] == "{":
            end = text.index("}", index)
            out.append(chr(int(text[index + 3:end], 16)))
            index = end + 1
            continue
        out.append({"n": "\n", "t": "\t", "r": "\r", "0": "\0", '"': '"', "'": "'", "\\": "\\"}.get(nxt, nxt))
        index += 2
    return "".join(out)


def strip_comments(body: str) -> str:
    """Drops `// …` comments that are outside string literals."""
    lines = []
    for line in body.splitlines():
        in_string = False
        escaped = False
        cut = len(line)
        for position, char in enumerate(line):
            if escaped:
                escaped = False
                continue
            if char == "\\":
                escaped = True
            elif char == '"':
                in_string = not in_string
            elif not in_string and line.startswith("//", position):
                cut = position
                break
        lines.append(line[:cut])
    return "\n".join(lines)


def read_tables() -> dict[str, dict[str, str]]:
    tables: dict[str, dict[str, str]] = {}
    for path in sorted(SOURCES.glob("L10n*.swift")):
        for match in TABLE.finditer(path.read_text(encoding="utf-8")):
            entries: dict[str, str] = {}
            for key, value in ENTRY.findall(strip_comments(match.group(2))):
                entries.setdefault(unescape(key), unescape(value))
            tables[match.group(1)] = entries
    return tables


def build() -> dict[str, dict[str, str]]:
    tables = read_tables()
    merged: dict[str, dict[str, str]] = {}
    for prefix, code in LANGUAGES:
        language: dict[str, str] = {}
        for suffix in SUFFIXES:
            name = prefix + suffix
            if name not in tables:
                raise SystemExit(f"extract-l10n: no table {name} in {SOURCES.relative_to(ROOT)}")
            for key, value in tables[name].items():
                language.setdefault(key, value)
        merged[code] = dict(sorted(language.items()))
    return merged


def render(merged: dict[str, dict[str, str]]) -> str:
    return json.dumps(merged, ensure_ascii=False, indent=1, sort_keys=False) + "\n"


def main(argv: list[str]) -> int:
    text = render(build())
    if "--check" in argv:
        current = OUTPUT.read_text(encoding="utf-8") if OUTPUT.exists() else ""
        if current != text:
            print(f"{OUTPUT.relative_to(ROOT)} is out of date; run desktop/windows/scripts/extract-l10n.py")
            return 1
        print(f"{OUTPUT.relative_to(ROOT)} matches the macOS tables")
        return 0
    OUTPUT.write_text(text, encoding="utf-8")
    counts = ", ".join(f"{code} {len(values)}" for code, values in json.loads(text).items())
    print(f"wrote {OUTPUT.relative_to(ROOT)}: {counts}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
