#!/usr/bin/env python3
"""Tests of gen-tutorial.py: `python3 desktop/macOS/scripts/test_gen_tutorial.py`.

Unit tests cover how a page becomes a Swift raw string and how titles are escaped, and that the
script's topic list is the terminal's (tutorial_docs.rs) with a page for each. Component tests run
a copy of the script in a made-up package: it writes the file, --check passes on it and fails once a
page changes, and a missing page or one Swift cannot hold stops it before anything is written. End
to end, generating from the real pages gives the committed TutorialContent.swift byte for byte.
"""

from __future__ import annotations

import ast
import pathlib
import re
import shutil
import subprocess
import sys
import tempfile
import unittest

HERE = pathlib.Path(__file__).resolve().parent
SCRIPT = HERE / "gen-tutorial.py"
REPO = HERE.parents[2]
PAGER = REPO / "crates/codegen/xai-grok-pager"
COMMITTED = HERE.parent / "Sources/GrokDesktop/TutorialContent.swift"
ENV = {"PYTHONDONTWRITEBYTECODE": "1", "PATH": "/usr/bin:/bin"}


def pieces() -> dict:
    """The script's imports, constants and functions, without running its generation."""
    tree = ast.parse(SCRIPT.read_text())
    keep = [node for node in tree.body if isinstance(node, (ast.Import, ast.FunctionDef))
            or isinstance(node, ast.Assign) and getattr(node.targets[0], "id", "") in ("INDENT", "TOPICS")]
    namespace: dict = {}
    exec(compile(ast.Module(body=keep, type_ignores=[]), str(SCRIPT), "exec"), namespace)
    return namespace


GEN = pieces()


def rust_topics() -> list[tuple]:
    """(file, title, blurb, go_deeper) of each `topic!` in tutorial_docs.rs."""
    source = (PAGER / "src/tutorial_docs.rs").read_text()
    text = r'"((?:[^"\\]|\\.)*)"'
    found = re.findall(rf"topic!\(\s*{text},\s*xai_grok_i18n::tlm\({text}\),\s*xai_grok_i18n::tlm\({text}\),\s*(?:None|Some\({text}\))\s*,?\s*\)",
                       source)
    return [(file, title, blurb, deeper or None) for file, title, blurb, deeper in found]


# ---------------------------------------------------------------------------------------------
# Unit
# ---------------------------------------------------------------------------------------------


class Literals(unittest.TestCase):
    def test_a_page_as_an_indented_raw_string(self):
        page = 'Hello "you" \\n\n\n  indented\n   \nlast\n\n'
        self.assertEqual(GEN["literal"](page), '#"""\n' + " " * 12 + 'Hello "you" \\n\n\n' + " " * 12 + "  indented\n\n"
                         + " " * 12 + "last\n" + " " * 12 + '"""#')

    def test_text_a_raw_string_cannot_hold_is_refused(self):
        for page in ('ends """# here', "a \\# b"):
            with self.subTest(page=page), self.assertRaises(AssertionError):
                GEN["literal"](page)

    def test_swift_strings_are_escaped(self):
        self.assertEqual(GEN["swift_string"]('Say "hi" \\ bye'), '"Say \\"hi\\" \\\\ bye"')
        self.assertEqual(GEN["swift_string"]("@files & /help"), '"@files & /help"')


class Topics(unittest.TestCase):
    def test_the_same_topics_as_the_terminal_in_its_order(self):
        topics = rust_topics()
        self.assertEqual(len(topics), 9, "every topic! of tutorial_docs.rs was read")
        self.assertEqual(GEN["TOPICS"], topics)

    def test_each_topic_has_a_page_and_each_page_a_topic(self):
        pages = sorted(p.name for p in (PAGER / "docs/tutorial").iterdir())
        self.assertEqual(sorted(file for file, *_ in GEN["TOPICS"]), pages)

    def test_every_page_fits_in_a_raw_string(self):
        for file, *_ in GEN["TOPICS"]:
            GEN["literal"]((PAGER / "docs/tutorial" / file).read_text())


# ---------------------------------------------------------------------------------------------
# Component: a copy of the script in a made-up package
# ---------------------------------------------------------------------------------------------


class Package(unittest.TestCase):
    """tmp/desktop/macOS/scripts/gen-tutorial.py, with nine made-up pages where the default repository has them."""

    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = pathlib.Path(tmp.name)
        self.script = self.root / "desktop/macOS/scripts/gen-tutorial.py"
        self.script.parent.mkdir(parents=True)
        shutil.copy2(SCRIPT, self.script)
        self.out = self.root / "desktop/macOS/Sources/GrokDesktop/TutorialContent.swift"
        self.out.parent.mkdir(parents=True)
        self.pages = self.make_pages(self.root)

    def make_pages(self, repo: pathlib.Path) -> pathlib.Path:
        pages = repo / "crates/codegen/xai-grok-pager/docs/tutorial"
        pages.mkdir(parents=True, exist_ok=True)
        for n, (file, *_) in enumerate(GEN["TOPICS"], 1):
            (pages / file).write_text(f"# Page {n}\n\nPress `Ctrl+P`, then \"go\".\n\n    code \\n\n")
        return pages

    def run_script(self, *args: str) -> subprocess.CompletedProcess:
        return subprocess.run([sys.executable, str(self.script), *args], capture_output=True, text=True, env=ENV, timeout=60)

    def test_it_writes_every_topic(self):
        proc = self.run_script()
        self.assertEqual((proc.returncode, proc.stdout), (0, f"wrote {self.out}\n"), proc.stderr)
        text = self.out.read_text()
        self.assertTrue(text.startswith("// Generated from crates/codegen/xai-grok-pager/docs/tutorial/*.md by scripts/gen-tutorial.py.\n"))
        self.assertTrue(text.endswith("    ]\n}\n"))
        self.assertEqual(text.count("        GrokTutorialTopic("), 9)
        self.assertIn('            id: "01-coming-from-another-tool",\n            title: "Coming from Claude, Cursor, or Codex?",\n', text)
        self.assertIn('            goDeeper: nil,\n', text)
        self.assertIn('            goDeeper: "Project Rules (AGENTS.md)",\n', text)
        self.assertIn('            content: #"""\n            # Page 9\n\n            Press `Ctrl+P`, then "go".\n\n                code \\n\n'
                      '            """#\n        ),\n', text)

    def test_check_passes_on_what_it_wrote_and_writes_nothing(self):
        self.run_script()
        before = self.out.stat().st_mtime_ns
        proc = self.run_script("--check")
        self.assertEqual((proc.returncode, proc.stdout), (0, "Sources/GrokDesktop/TutorialContent.swift matches the tutorial pages\n"))
        self.assertEqual(self.out.stat().st_mtime_ns, before)

    def test_check_fails_after_a_page_changes(self):
        self.run_script()
        written = self.out.read_text()
        with open(self.pages / "04-navigation.md", "a") as page:
            page.write("One more line.\n")
        proc = self.run_script("--check")
        self.assertEqual(proc.returncode, 1)
        self.assertEqual(proc.stderr, "Sources/GrokDesktop/TutorialContent.swift is not what the tutorial pages give now; run "
                                      "desktop/macOS/scripts/gen-tutorial.py and commit the result\n")
        self.assertEqual(self.out.read_text(), written, "--check writes nothing")
        self.assertEqual(self.run_script().returncode, 0)
        self.assertIn("One more line.", self.out.read_text())

    def test_a_repository_given_on_the_command_line(self):
        other = self.root / "elsewhere"
        pages = self.make_pages(other)
        (pages / "02-first-prompt.md").write_text("Elsewhere.\n")
        proc = self.run_script(str(other))
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertIn("            Elsewhere.\n", self.out.read_text())
        self.assertEqual(self.run_script("--check").returncode, 1, "the default repository's pages differ")
        self.assertEqual(self.run_script("--check", str(other)).returncode, 0)

    def test_a_missing_page_stops_before_writing(self):
        (self.pages / "09-where-next.md").unlink()
        proc = self.run_script()
        self.assertNotEqual(proc.returncode, 0)
        self.assertIn("FileNotFoundError", proc.stderr)
        self.assertIn("09-where-next.md", proc.stderr)
        self.assertFalse(self.out.exists())

    def test_a_page_swift_cannot_hold_stops_before_writing(self):
        (self.pages / "05-slash-commands.md").write_text('Close a raw string with """#.\n')
        proc = self.run_script()
        self.assertNotEqual(proc.returncode, 0)
        self.assertIn("AssertionError", proc.stderr)
        self.assertFalse(self.out.exists())

    def test_check_without_a_generated_file(self):
        proc = self.run_script("--check")
        self.assertNotEqual(proc.returncode, 0)
        self.assertIn("FileNotFoundError", proc.stderr)


# ---------------------------------------------------------------------------------------------
# End to end: the real pages
# ---------------------------------------------------------------------------------------------


class Committed(unittest.TestCase):
    def test_the_real_pages_give_the_committed_file(self):
        with tempfile.TemporaryDirectory() as tmp:
            script = pathlib.Path(tmp, "desktop/macOS/scripts/gen-tutorial.py")
            script.parent.mkdir(parents=True)
            shutil.copy2(SCRIPT, script)
            out = pathlib.Path(tmp, "desktop/macOS/Sources/GrokDesktop/TutorialContent.swift")
            out.parent.mkdir(parents=True)
            proc = subprocess.run([sys.executable, str(script), str(REPO)], capture_output=True, text=True, env=ENV, timeout=60)
            self.assertEqual(proc.returncode, 0, proc.stderr)
            self.assertEqual(out.read_bytes(), COMMITTED.read_bytes())

    def test_check_in_the_checkout(self):
        proc = subprocess.run([sys.executable, str(SCRIPT), "--check"], capture_output=True, text=True, env=ENV, timeout=60)
        self.assertEqual(proc.returncode, 0, proc.stderr)


if __name__ == "__main__":
    unittest.main()
