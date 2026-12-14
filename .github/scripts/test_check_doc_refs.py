#!/usr/bin/env python3
"""Tests of check-doc-refs.py: `python3 .github/scripts/test_check_doc_refs.py`.

Unit tests cover the pieces it reads documents with (code spans, headings, which Markdown is the
fork's own, which document a bare name means). Component tests run both checks on a small made-up
repository that passes, then break it one way at a time: a link, a path in backticks or a code
block, a make target, a relay function, a document path, a section number, a title in either
order. End to end, the script runs as a program in such a repository.

Fixture text is built with `MD` so that this file, once tracked, holds no literal citation the real
check would follow.
"""

from __future__ import annotations

import contextlib
import importlib.util
import io
import os
import pathlib
import shutil
import subprocess
import sys
import tempfile
import unittest
from unittest import mock

HERE = pathlib.Path(__file__).resolve().parent
sys.dont_write_bytecode = True  # no __pycache__ next to the code under test
spec = importlib.util.spec_from_file_location("check_doc_refs", HERE / "check-doc-refs.py")
refs = importlib.util.module_from_spec(spec)
spec.loader.exec_module(refs)

MD = ".md"
GIT_ENV = {**os.environ, "GIT_CONFIG_GLOBAL": os.devnull, "GIT_CONFIG_NOSYSTEM": "1", "PYTHONDONTWRITEBYTECODE": "1"}

# A repository in which every reference holds.
FIXTURE = {
    "Makefile": "build:\n\tcargo build\n.PHONY: check docs\n",
    ".gitignore": "build/out/\nmobile/build/\n",
    "build/keep.txt": "",
    "docs/guide.txt": f"Local notes go to mobile/build/NOTES{MD}; upstream's are in docs/GONE{MD}.\n",
    f"README{MD}": f"""# Crok

## Building from source

Run `make build`, `make check` or `cd x && make docs`. Read [the guide](docs/guide.txt), [upstream](https://example.com/x),
[top](#crok), [the design](mobile/DESIGN{MD}#1-layout) and [root](/etc/hosts); `[not a link](gone.txt)`.
The relay's functions: `sessions:list`. Code: `relay/convex/sessions.ts:3`, `src/main.py:1-2`, `(src/main.py)`,
and the test `mobile/iOS/CrokUITests/SomeTests/testLaunch`.
Not paths of ours: `x.ai/docs`, `--flag`, `~/.crok/config.toml`, `other:thing`, `build/out/app`, `.cache/x`.

```sh
python3 src/main.py
```

**Layout.** One crate per tool.
""",
    f"relay/README{MD}": "# Relay\n\nFunctions live in `convex/sessions.ts` (`sessions:list`).\n",
    "relay/convex/sessions.ts": 'import { query } from "./_generated/server";\n\nexport const list = query({ handler: async () => [] });\n',
    f"mobile/DESIGN{MD}": "# Design\n\n## 1. Layout\n\n## 2. Photos and files\n\n```\n## 3. Not a heading\n```\n\n**Sync.** The phones sync.\n",
    "mobile/iOS/App.swift": f'// The layout follows DESIGN{MD} §1 and mobile/DESIGN{MD}, "Photos and files".\n',
    "mobile/iOS/CrokUITests/SomeTests.swift": "final class SomeTests {}\n",
    "src/main.py": (f'# See mobile/DESIGN{MD} §2, README{MD}, "Building from source" and mobile/DESIGN{MD}, "Sync".\n'
                    f'# The photos are explained in "Photos and files" in\n# mobile/DESIGN{MD}.\n'
                    f'print(open("README{MD}").read())\n'),
    # Records, upstream's documents and vendored code are not checked.
    f"crates/tool/README{MD}": f"[gone](gone.txt) `src/gone.rs`, mobile/GONE{MD}, DESIGN{MD} §9\n",
    f"release/notes/v1.0.0/en{MD}": f"See mobile/GONE{MD} and DESIGN{MD} §9.\n",
    f"CHANGELOG{MD}": f"Moved mobile/GONE{MD}.\n",
    "third_party/lib/notes.txt": f"see mobile/GONE{MD}\n",
}


def make_repo(test: unittest.TestCase, files: dict[str, str]) -> pathlib.Path:
    tmp = tempfile.TemporaryDirectory()
    test.addCleanup(tmp.cleanup)
    root = pathlib.Path(tmp.name)
    for path, text in files.items():
        (root / path).parent.mkdir(parents=True, exist_ok=True)
        (root / path).write_text(text, encoding="utf-8")
    subprocess.run(["git", "init", "-q", str(root)], check=True, env=GIT_ENV)
    subprocess.run(["git", "add", "-A"], cwd=root, check=True, env=GIT_ENV)
    return root


# ---------------------------------------------------------------------------------------------
# Unit
# ---------------------------------------------------------------------------------------------


class Reading(unittest.TestCase):
    def test_code_words(self):
        text = "a `b c` d `e`\n```sh\nmake build x/y\n```\n`f`"
        self.assertEqual(refs.code_words(text), [(1, "b", "b c"), (1, "c", "b c"), (1, "e", "e"), (3, "make", "make build x/y"),
                                                 (3, "build", "make build x/y"), (3, "x/y", "make build x/y"), (5, "f", "f")])

    def test_clean(self):
        for raw, word in (('"src/a.rs:12",', "src/a.rs"), ("(src/a.rs:12-20)", "src/a.rs"), ("src/a.rs.", "src/a.rs"),
                          ("[x/y];", "x/y"), ("x/y:", "x/y"), ("'x/y'", "x/y")):
            with self.subTest(raw=raw):
                self.assertEqual(refs.clean(raw), word)

    def test_headings_and_lead_ins(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = pathlib.Path(tmp, "d")
            path.write_text("# Title #\n\n## 2. Two\n```\n# not one\n**Not a lead**\n```\n- **Lead in.** text\n**ab**\n")
            self.assertEqual(refs.headings(path), (["Title", "2. Two"], ["Lead in."]))

    def test_plain(self):
        self.assertEqual(refs.plain(' “**`Photos` and _files_**” '), "photos and files")

    def test_which_markdown_is_the_forks(self):
        own = [f"README{MD}", f"relay/docs/x{MD}", f"mobile/iOS/README{MD}", f"desktop/a/b{MD}", f"release/x{MD}",
               f"observability/a/b{MD}", f"evals/x{MD}", f".github/x/y{MD}", f"crates/codegen/crok-remote/README{MD}"]
        not_own = [f"relay/scripts/markdown-showcase{MD}", f"mobile/Android/app/src/main/resources/demo/x{MD}",
                   f"release/notes/v1/en{MD}", f"evals/suites/x{MD}", f"crates/codegen/other/README{MD}",
                   f"crates/codegen/crok-remote/docs/x{MD}", f"third_party/x{MD}", "README.txt"]
        for path in own:
            self.assertTrue(refs.OWN.match(path), path)
        for path in not_own:
            self.assertFalse(refs.OWN.match(path), path)

    def test_a_bare_name_is_the_nearest_document_above(self):
        root = make_repo(self, {f"mobile/DESIGN{MD}": "", f"DESIGN{MD}": "", f"relay/README{MD}": ""})
        with mock.patch.object(refs, "ROOT", root):
            self.assertEqual(refs.cited_document("mobile/iOS/App.swift", f"DESIGN{MD}"), f"mobile/DESIGN{MD}")
            self.assertEqual(refs.cited_document("src/a.py", f"DESIGN{MD}"), f"DESIGN{MD}")
            self.assertEqual(refs.cited_document("src/a.py", f"relay/README{MD}"), f"relay/README{MD}", "a path starts at the root")
            self.assertEqual(refs.cited_document("relay/x/a.ts", f"README{MD}"), f"relay/README{MD}")
            self.assertIsNone(refs.cited_document("src/a.py", f"COMMANDS{MD}"))


# ---------------------------------------------------------------------------------------------
# Component: both checks on a made-up repository
# ---------------------------------------------------------------------------------------------


class Repository(unittest.TestCase):
    def setUp(self):
        self.files = dict(FIXTURE)

    def findings(self) -> list[str]:
        root = make_repo(self, self.files)
        problems: list[str] = []
        with mock.patch.object(refs, "ROOT", root):
            refs.check_documents(problems)
            refs.check_citations(problems)
        return problems

    def add(self, path: str, text: str) -> int:
        """Append a line to a fixture file (or start one); its line number."""
        before = self.files.get(path, "")
        self.files[path] = before + text + "\n"
        return before.count("\n") + 1

    def test_the_fixture_passes(self):
        self.assertEqual(self.findings(), [])

    # The fork's documents.

    def test_a_broken_relative_link(self):
        n = self.add(f"README{MD}", "Also [old notes](docs/old.txt#top) and [the guide](docs/guide.txt?raw=1).")
        self.assertEqual(self.findings(), [f"README{MD}:{n}: link to docs/old.txt#top, which does not exist"])

    def test_a_missing_path_in_backticks(self):
        n = self.add(f"README{MD}", "See `relay/convex/gone.ts:12`.")
        self.assertEqual(self.findings(), [f"README{MD}:{n}: `relay/convex/gone.ts`, which does not exist"])

    def test_a_missing_path_relative_to_the_documents_folder(self):
        n = self.add(f"relay/README{MD}", "And `convex/gone.ts`.")
        self.assertEqual(self.findings(), [f"relay/README{MD}:{n}: `convex/gone.ts`, which does not exist"])

    def test_a_missing_path_in_a_code_block(self):
        self.add(f"README{MD}", "```sh")
        n = self.add(f"README{MD}", "python3 src/gone.py --fast")
        self.add(f"README{MD}", "```")
        self.assertEqual(self.findings(), [f"README{MD}:{n}: `src/gone.py`, which does not exist"])

    def test_a_missing_make_target(self):
        n = self.add(f"mobile/DESIGN{MD}", "Run `make deploy` (or `remake all`).")
        self.assertEqual(self.findings(), [f"mobile/DESIGN{MD}:{n}: `make deploy`, but the Makefile has no such target"])

    def test_a_relay_function_that_is_not_exported(self):
        n = self.add(f"README{MD}", "Call `sessions:remove`.")
        self.assertEqual(self.findings(), [f"README{MD}:{n}: `sessions:remove`, but relay/convex/sessions.ts exports no `remove`"])

    def test_documents_that_are_not_the_forks_are_not_read(self):
        self.add(f"crates/tool/README{MD}", "`make gone` `sessions:gone` [x](y.txt)")
        self.add(f"release/notes/v1.0.0/en{MD}", "`src/gone.rs` [x](y.txt)")
        self.assertEqual(self.findings(), [])

    # Citations in any tracked file.

    def test_a_path_to_a_missing_document(self):
        n = self.add("src/main.py", f"# Background: mobile/GONE{MD} and relay/x/y{MD}.")
        self.assertEqual(self.findings(), [f"src/main.py:{n}: names mobile/GONE{MD}, which does not exist",
                                           f"src/main.py:{n}: names relay/x/y{MD}, which does not exist"])

    def test_a_missing_section(self):
        n = self.add("src/main.py", f"# mobile/DESIGN{MD} §1 and §7, `DESIGN{MD} §8`")
        # The bare name has no document above src/, so it is reported as missing rather than by section.
        self.assertEqual(self.findings(), [f"src/main.py:{n}: cites mobile/DESIGN{MD} §7, but it has no section 7",
                                           f"src/main.py:{n}: cites DESIGN{MD}, which does not exist"])

    def test_a_heading_inside_a_code_block_is_no_section(self):
        n = self.add("mobile/iOS/App.swift", f"// mobile/DESIGN{MD} §3")
        self.assertEqual(self.findings(), [f"mobile/iOS/App.swift:{n}: cites mobile/DESIGN{MD} §3, but it has no section 3"])

    def test_a_missing_title(self):
        n = self.add("mobile/iOS/App.swift", f'// README{MD}, "Installing" and mobile/DESIGN{MD}, "Sync" and README{MD}, "Building"')
        self.assertEqual(self.findings(), [f'mobile/iOS/App.swift:{n}: cites README{MD} "Installing", but it has no such heading'])

    def test_a_design_document_that_is_not_above(self):
        n = self.add("src/tool.rs", f"// The commands are listed in COMMANDS{MD}.")
        self.assertEqual(self.findings(), [f"src/tool.rs:{n}: cites COMMANDS{MD}, which does not exist"])

    def test_a_title_before_the_document_across_comment_lines(self):
        n = self.add("src/main.py", '# Read "Gone section" in')
        self.add("src/main.py", f"# mobile/DESIGN{MD} first.")
        self.assertEqual(self.findings(), [f'src/main.py:{n}: cites "Gone section" in mobile/DESIGN{MD}, but it has no such heading'])

    def test_a_second_citation_on_one_line(self):
        n = self.add("src/main.py", f"# mobile/DESIGN{MD} §1 and mobile/DESIGN{MD} §9")
        self.assertEqual(self.findings(), [f"src/main.py:{n}: cites mobile/DESIGN{MD} §9, but it has no section 9"])

    def test_records_and_upstream_are_not_read_for_citations(self):
        for path in (f"release/notes/v1.0.0/en{MD}", f"CHANGELOG{MD}", f"crates/tool/README{MD}", "third_party/lib/notes.txt"):
            self.add(path, f"mobile/DESIGN{MD} §9, mobile/GONE{MD}")
        self.assertEqual(self.findings(), [])

    def test_untracked_and_deleted_files(self):
        root = make_repo(self, self.files)
        (root / "src/scratch.py").write_text(f"# mobile/GONE{MD}\n")
        (root / "docs/guide.txt").unlink()
        problems: list[str] = []
        with mock.patch.object(refs, "ROOT", root):
            refs.check_documents(problems)
            refs.check_citations(problems)
        self.assertEqual(problems, [f"README{MD}:5: link to docs/guide.txt, which does not exist"],
                         "an untracked file is not read; a tracked one deleted from the tree is missing")


# ---------------------------------------------------------------------------------------------
# End to end
# ---------------------------------------------------------------------------------------------


class Program(unittest.TestCase):
    def run_in(self, files: dict[str, str]) -> subprocess.CompletedProcess:
        root = make_repo(self, files)
        script = root / ".github/scripts/check-doc-refs.py"
        script.parent.mkdir(parents=True)
        shutil.copy2(HERE / "check-doc-refs.py", script)
        return subprocess.run([sys.executable, str(script)], cwd=tempfile.gettempdir(), capture_output=True, text=True, env=GIT_ENV, timeout=60)

    def test_a_repository_that_passes(self):
        proc = self.run_in(FIXTURE)
        self.assertEqual((proc.returncode, proc.stderr), (0, ""))
        self.assertEqual(proc.stdout, "Every file, target, relay function and section the documents and comments name exists.\n")

    def test_one_line_per_finding_and_a_count(self):
        files = dict(FIXTURE)
        files[f"README{MD}"] += "[x](gone.txt) `make gone`\n"
        files["src/main.py"] += f"# mobile/DESIGN{MD} §5\n"
        proc = self.run_in(files)
        n = FIXTURE[f"README{MD}"].count("\n") + 1
        self.assertEqual(proc.returncode, 1)
        self.assertEqual(proc.stdout.splitlines(), [
            f"README{MD}:{n}: link to gone.txt, which does not exist",
            f"README{MD}:{n}: `make gone`, but the Makefile has no such target",
            f"src/main.py:5: cites mobile/DESIGN{MD} §5, but it has no section 5",
            "",
            "3 reference(s) point at something that is not there. Fix the reference, or delete the sentence if the code says it already."])

    def test_outside_a_git_repository_it_stops(self):
        with tempfile.TemporaryDirectory() as tmp:
            script = pathlib.Path(tmp, "check-doc-refs.py")
            shutil.copy2(HERE / "check-doc-refs.py", script)
            env = {**GIT_ENV, "GIT_CEILING_DIRECTORIES": str(pathlib.Path(tmp).parent)}
            proc = subprocess.run([sys.executable, str(script)], capture_output=True, text=True, env=env, timeout=60)
        self.assertNotEqual(proc.returncode, 0)
        self.assertIn("CalledProcessError", proc.stderr)

    def test_main_in_process(self):
        root = make_repo(self, FIXTURE)
        out = io.StringIO()
        with mock.patch.object(refs, "ROOT", root), contextlib.redirect_stdout(out):
            self.assertEqual(refs.main(), 0)
        self.assertIn("name exists", out.getvalue())


if __name__ == "__main__":
    unittest.main()
