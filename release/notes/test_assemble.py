#!/usr/bin/env python3
"""Tests of assemble.py: `python3 release/notes/test_assemble.py`.

Unit tests cover the Markdown rules it enforces: where ** opens and closes bold text on GitHub, bare
URLs that run into the next words, placeholders, and the body's size limit. Component tests run it
on made-up notes folders, one that passes in each mode and one per way the notes can be wrong. End
to end, every release's notes in this folder pass --check with the files that release carried
(release/lib.sh), and a body is written for the newest.
"""

from __future__ import annotations

import contextlib
import importlib.util
import io
import pathlib
import subprocess
import sys
import tempfile
import unittest
from unittest import mock

HERE = pathlib.Path(__file__).resolve().parent
REPO = HERE.parents[1]
sys.dont_write_bytecode = True  # no __pycache__ next to the code under test
spec = importlib.util.spec_from_file_location("assemble", HERE / "assemble.py")
assemble = importlib.util.module_from_spec(spec)
spec.loader.exec_module(assemble)

CODES = [code for code, _ in assemble.LANGUAGES]
ENGLISH = """\
> Also in 简体中文, 日本語, Español, Français and Deutsch, below.

## What's new

Run `crok upgrade` to get **{{VERSION}}**, built from {{COMMIT}}.

```sh
## not a heading: this is code
```

The disk image is Crok-Desktop-{{VERSION}}-arm64-macOS26-SDK.dmg; see https://example.com/crok for more.
"""
TRANSLATION = """\
{first}

### {heading}

`crok upgrade` — **{{{{VERSION}}}}**, {{{{COMMIT}}}}.
"""
FIRST = {"zh": "这是第一段。", "ja": "最初の段落です。", "es": "Primer párrafo.", "fr": "Premier paragraphe.", "de": "Erster Absatz."}


def files(version: str = "9.8.7") -> dict[str, str]:
    out = {"en": ENGLISH}
    for code in CODES[1:]:
        out[code] = TRANSLATION.format(first=FIRST[code], heading="Nouveautés" if code == "fr" else "Neu")
    return out


# ---------------------------------------------------------------------------------------------
# Unit
# ---------------------------------------------------------------------------------------------


class Markdown(unittest.TestCase):
    def test_prose_lines_and_code_spans(self):
        text = "a `x`\n```\n`y`\n```\n`z` and `w`"
        self.assertEqual(list(assemble.prose_lines(text)), [(1, "a `x`"), (5, "`z` and `w`")])
        self.assertEqual(assemble.code_spans(text), {"x", "z", "w"})

    def test_punctuation(self):
        for char in "!.,(“」，。—":
            self.assertTrue(assemble.is_punctuation(char), char)
        for char in "a中é 9":
            self.assertFalse(assemble.is_punctuation(char), char)

    def test_bold_that_github_reads(self):
        fine = ["a **b** c", "**Bold.** text", "(**b**)", "**b**, c", "これは **“引用”** です", "`**` and **x**", "a ***b*** c",
                "```\n**open\n```"]
        for text in fine:
            with self.subTest(text=text):
                self.assertEqual(assemble.bold_problems(text), [])

    def test_bold_next_to_cjk_punctuation(self):
        self.assertEqual(assemble.bold_problems("这是**“引用”**测试"), [
            "line 1: the ** at column 3 does not open bold text on GitHub (put a space on its outer side, or move it past the "
            "punctuation): 这是**“引用”**测试",
            "line 1: the ** at column 9 does not close bold text on GitHub (put a space on its outer side, or move it past the "
            "punctuation): 这是**“引用”**测试"])
        self.assertEqual(assemble.bold_problems("x\n**a ** b"), ["line 2: the ** at column 5 does not close bold text on GitHub "
                                                                 "(put a space on its outer side, or move it past the punctuation): **a ** b"])

    def test_a_pair_left_open(self):
        self.assertEqual(assemble.bold_problems("one **two"), ["line 1: a ** without its pair: one **two"])

    def test_bare_urls_running_into_text(self):
        self.assertEqual(assemble.url_problems("See https://example.com/x。下一步\nhttps://example.com/y next"),
                         ["line 1: the link https://example.com/x。下一步 runs into the text after it; put a space after the URL"])
        self.assertEqual(assemble.url_problems("[链接](https://example.com/中)、<https://example.com/z>。`https://x.y/中`"), [])
        self.assertEqual(assemble.url_problems("https://example.com/a b"), ["line 1: the link https://example.com/a b runs into "
                                                                                 "the text after it; put a space after the URL"])

    def test_placeholders(self):
        problems: list[str] = []
        filled = assemble.fill("{{VERSION}} {{COMMIT}} {{NOPE}}", {"VERSION": "1.2.3"}, problems, "en.x", True)
        self.assertEqual(filled, "1.2.3 {{COMMIT}} {{NOPE}}")
        self.assertEqual(problems, ["en.x: unknown placeholder {{NOPE}} (known: " + ", ".join(assemble.PLACEHOLDERS) + ")"])
        problems.clear()
        assemble.fill("{{COMMIT}}", {}, problems, "en.x", False)
        self.assertEqual(problems, ["en.x: no value for {{COMMIT}} (the released commit, abbreviated); pass --set COMMIT=…"])

    def test_the_body(self):
        texts = {code: f"text {code}" for code in CODES}
        body = assemble.join_body(texts, "abc  file")
        self.assertTrue(body.startswith("text en\n\n---\n\n## Translations\n"))
        self.assertEqual(body.count("<details>"), 5)
        self.assertIn("\n<details>\n<summary><b>日本語</b></summary>\n\ntext ja\n\n</details>\n", body)
        self.assertTrue(body.endswith("SHA-256, also attached as `SHA256SUMS.txt`:\n\n```\nabc  file\n```\n"))

    def test_the_size_limit(self):
        texts = {code: "x" * (10 if code == "en" else 2) for code in CODES}
        self.assertIsNone(assemble.size_problem(texts, 100, 100))
        self.assertEqual(assemble.size_problem(texts, 125_001, 120_000),
                         "the release body would be 125,001 characters, over the 120,000 this check allows (GitHub refuses more "
                         "than 125,000): shorten the notes (en.md 10, zh.md 2, ja.md 2, es.md 2, fr.md 2, de.md 2)")


# ---------------------------------------------------------------------------------------------
# Component: main() on made-up notes
# ---------------------------------------------------------------------------------------------


class Notes(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.tmp = pathlib.Path(tmp.name)
        self.notes = self.write(files())
        (self.tmp / "SHA256SUMS.txt").write_text("0123abcd  Crok-Desktop-9.8.7-arm64-macOS26-SDK.dmg\n")

    def write(self, texts: dict[str, str], folder: str = "v9.8.7") -> pathlib.Path:
        notes = self.tmp / folder
        notes.mkdir(exist_ok=True)
        for code, text in texts.items():
            (notes / f"{code}.md").write_text(text)
        return notes

    def edit(self, code: str, old: str, new: str) -> None:
        path = self.notes / f"{code}.md"
        text = path.read_text()
        self.assertIn(old, text)
        path.write_text(text.replace(old, new, 1))

    def main(self, *args: str) -> tuple[int, str]:
        out = io.StringIO()
        with mock.patch.object(sys, "argv", ["assemble.py", *args]), contextlib.redirect_stdout(out):
            try:
                assemble.main()
            except SystemExit as stop:
                return (stop.code if isinstance(stop.code, int) else 1), (out.getvalue() + (stop.code if isinstance(stop.code, str) else ""))
        return 0, out.getvalue()

    def check(self, *extra: str) -> tuple[int, str]:
        return self.main(str(self.notes), "--check", *extra)

    def test_complete_notes_pass(self):
        self.assertEqual(self.check("--expect", "Crok-Desktop-9.8.7-arm64-macOS26-SDK.dmg"),
                         (0, f"{self.notes}: notes of 9.8.7 in 6 languages are complete\n"))

    def test_writing_the_body(self):
        out = self.tmp / "body.txt"
        code, said = self.main(str(self.notes), "--out", str(out), "--sums", str(self.tmp / "SHA256SUMS.txt"), "--set", "COMMIT=abc1234",
                               "--set", "VERSION=9.8.7")
        self.assertEqual(code, 0, said)
        body = out.read_text()
        self.assertEqual(said, f"wrote {out}: {len(body.splitlines())} lines\n")
        self.assertTrue(body.startswith("> Also in"))
        self.assertIn("Run `crok upgrade` to get **9.8.7**, built from abc1234.", body)
        self.assertIn("`crok upgrade` — **9.8.7**, abc1234.", body)
        self.assertNotIn("{{", body)
        self.assertEqual((body.count("<details>"), body.count("</details>")), (5, 5))
        self.assertTrue(body.endswith("```\n0123abcd  Crok-Desktop-9.8.7-arm64-macOS26-SDK.dmg\n```\n"))

    def test_arguments_that_stop_it(self):
        sums = str(self.tmp / "SHA256SUMS.txt")
        cases = [((str(self.write(files(), "notes")), "--check"), f"{self.tmp / 'notes'}: the folder is named v<version>, such as v2.0.0, not notes"),
                 ((str(self.notes), "--check", "--set", "COMMIT"), "--set COMMIT: expected KEY=VALUE with KEY one of " + ", ".join(assemble.PLACEHOLDERS)),
                 ((str(self.notes), "--check", "--set", "NOPE=1"), "--set NOPE=1: expected KEY=VALUE with KEY one of " + ", ".join(assemble.PLACEHOLDERS)),
                 ((str(self.notes), "--check", "--set", "VERSION=1.0.0"), "--set VERSION=1.0.0, but these are the notes of 9.8.7"),
                 ((str(self.notes), "--out", str(self.tmp / "body.txt")), "--out needs --sums"),
                 ((str(self.notes), "--out", str(self.tmp / "body.txt"), "--sums", sums),
                  "en.md: no value for {{COMMIT}} (the released commit, abbreviated); pass --set COMMIT=…")]
        for args, message in cases:
            with self.subTest(message=message):
                code, said = self.main(*args)
                self.assertEqual(code, 1)
                self.assertIn(message, said)
        self.assertFalse((self.tmp / "body.txt").exists())

    def test_missing_or_empty_files(self):
        (self.notes / "ja.md").unlink()
        (self.notes / "de.md").write_text("  \n")
        code, said = self.check()
        self.assertEqual((code, said), (1, f"{self.notes / 'ja.md'}: missing or empty\n{self.notes / 'de.md'}: missing or empty"))

    def test_each_way_the_notes_can_be_wrong(self):
        cases = [
            (("en", "> Also in", "Also in"), [], "en.md: start with the blockquote naming the translations (see the last release's notes)"),
            (None, ["--expect", "Crok-iOS-9.8.7-unsigned.ipa"], "en.md: never names Crok-iOS-9.8.7-unsigned.ipa, a file this release carries"),
            (("es", "Primer párrafo.", "> Primer párrafo."), [], "es.md: starts with a blockquote; the English one covers every language"),
            (("fr", "### Nouveautés", "## Nouveautés"), [], "fr.md line 3: a level-2 heading; translations go one level down"),
            (("ja", "`crok upgrade`", "`crok update`"), [], "ja.md (日本語) lacks code from en.md: `crok upgrade`"),
            (("zh", "这是第一段。", "这是**“第一段”**。"), [], "zh.md line 1: the ** at column 3 does not open bold text on GitHub"),
            (("de", "Erster Absatz.", "Siehe https://example.com/de。"), [], "de.md line 1: the link https://example.com/de。 runs into the text after it"),
            (("en", "{{COMMIT}}", "{{COMMIT_SHA}}"), [], "en.md: unknown placeholder {{COMMIT_SHA}}"),
        ]
        for change, args, message in cases:
            with self.subTest(message=message):
                self.setUp()
                if change:
                    self.edit(*change)
                code, said = self.check(*args)
                self.assertEqual(code, 1)
                self.assertIn(message, said)

    def test_a_code_block_may_hold_a_level_2_heading(self):
        self.edit("fr", "### Nouveautés", "### Nouveautés\n\n```\n## Exemple\n```")
        self.assertEqual(self.check()[0], 0)

    def test_notes_too_long_for_a_release(self):
        self.edit("de", "Erster Absatz.", "Erster Absatz. " + "lang " * 24_000)
        code, said = self.check()
        self.assertEqual(code, 1)
        self.assertRegex(said, r"^the release body would be 1[\d,]+ characters, over the 118,500 this check allows \(GitHub refuses more "
                               r"than 125,000\): shorten the notes \(en\.md \d+, zh\.md \d+, ja\.md \d+, es\.md \d+, fr\.md \d+, de\.md 120,\d+\)$")

    def test_the_check_leaves_room_for_what_is_filled_in_later(self):
        # Over the limit less the allowance, under the limit itself: --check refuses, writing does not. (The
        # 200 covers {{VERSION}} being shorter once filled.)
        body = len(assemble.join_body({code: (self.notes / f"{code}.md").read_text().strip() for code in CODES}, ""))
        self.edit("de", "Erster Absatz.", "Erster Absatz." + "x" * (assemble.MAX_BODY - assemble.CHECK_ALLOWANCE - body + 200))
        self.assertEqual(self.check()[0], 1)
        code, said = self.main(str(self.notes), "--out", str(self.tmp / "body.txt"), "--sums", str(self.tmp / "SHA256SUMS.txt"), "--set", "COMMIT=a")
        self.assertEqual(code, 0, said)


# ---------------------------------------------------------------------------------------------
# End to end: the real notes
# ---------------------------------------------------------------------------------------------


def release_files(version: str) -> list[str]:
    out = subprocess.run(["bash", "-c", 'source release/lib.sh && release_files "$1"', "bash", version], cwd=REPO, check=True,
                         capture_output=True, text=True).stdout
    return out.split()


class Released(unittest.TestCase):
    def folders(self) -> list[pathlib.Path]:
        found = sorted(p for p in HERE.iterdir() if p.is_dir() and p.name.startswith("v"))
        self.assertGreater(len(found), 5)
        return found

    def test_every_releases_notes_pass(self):
        for folder in self.folders():
            with self.subTest(folder=folder.name):
                expect = [arg for name in release_files(folder.name[1:]) for arg in ("--expect", name)]
                proc = subprocess.run([sys.executable, "-I", str(HERE / "assemble.py"), str(folder), "--check", *expect],
                                      capture_output=True, text=True, timeout=60)
                self.assertEqual(proc.returncode, 0, proc.stderr)
                self.assertEqual(proc.stdout, f"{folder}: notes of {folder.name[1:]} in 6 languages are complete\n")

    def test_a_body_for_the_newest_release(self):
        folder = self.folders()[-1]
        with tempfile.TemporaryDirectory() as tmp:
            sums = pathlib.Path(tmp, "SHA256SUMS.txt")
            sums.write_text("".join(f"{'0' * 64}  {name}\n" for name in release_files(folder.name[1:])))
            values = [arg for key in assemble.PLACEHOLDERS if key != "VERSION" for arg in ("--set", f"{key}=<{key}>")]
            out = pathlib.Path(tmp, "body.txt")
            proc = subprocess.run([sys.executable, "-I", str(HERE / "assemble.py"), str(folder), "--out", str(out), "--sums", str(sums),
                                   *values], capture_output=True, text=True, timeout=60)
            self.assertEqual(proc.returncode, 0, proc.stderr)
            body = out.read_text()
        self.assertNotIn("{{", body)
        self.assertLess(len(body), assemble.MAX_BODY)
        self.assertEqual(body.count("<details>"), 5)


if __name__ == "__main__":
    unittest.main()
