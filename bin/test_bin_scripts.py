#!/usr/bin/env python3
"""Tests of the launcher and import scripts in bin/: `python3 bin/test_bin_scripts.py`.

crok-test runs in a made-up workspace with a stand-in TUI binary: it must start that binary (through
any chain of links to the launcher, with the updater off, arguments and exit code passed through)
only from inside its own workspace, and say what to do when the binary is not built.

crok-import-grok runs with HOME in a temp folder, never the real ~/.grok or ~/.crok. It copies with
/usr/bin/rsync; where that is missing (as on many Linux images) the tests run a copy of the script
whose rsync is a stand-in for the options it passes, and the test with the real rsync is skipped.
"""

from __future__ import annotations

import os
import pathlib
import shutil
import stat
import subprocess
import tempfile
import unittest

HERE = pathlib.Path(__file__).resolve().parent
MD = ".md"
RSYNC = "/usr/bin/rsync"

# The rsync options crok-import-grok passes: -a --ignore-existing --exclude PATTERN... SRC/ DST/
FAKE_RSYNC = '''\
#!/usr/bin/env python3
import fnmatch, os, shutil, sys
args = sys.argv[1:]
excludes = [args[i + 1] for i, a in enumerate(args) if a == "--exclude"]
src, dst = [a for i, a in enumerate(args) if not a.startswith("-") and (i == 0 or args[i - 1] != "--exclude")]
assert args[:2] == ["-a", "--ignore-existing"] and src.endswith("/") and dst.endswith("/"), args
def excluded(rel, is_dir):
    for pattern in excludes:
        anchored, pattern = pattern.startswith("/"), pattern.lstrip("/")
        dir_only, pattern = pattern.endswith("/"), pattern.rstrip("/")
        if dir_only and not is_dir:
            continue
        if fnmatch.fnmatch(rel if anchored else os.path.basename(rel), pattern):
            return True
    return False
for root, dirs, files in os.walk(src):
    base = os.path.relpath(root, src)
    base = "" if base == "." else base + "/"
    dirs[:] = [d for d in dirs if not excluded(base + d, True)]
    os.makedirs(os.path.join(dst, base), exist_ok=True)
    for name in files:
        rel = base + name
        if not excluded(rel, False) and not os.path.lexists(os.path.join(dst, rel)):
            shutil.copy2(os.path.join(src, rel), os.path.join(dst, rel), follow_symlinks=False)
'''


def run(argv, cwd, env) -> subprocess.CompletedProcess:
    return subprocess.run(argv, cwd=cwd, env=env, capture_output=True, text=True, timeout=60)


# ---------------------------------------------------------------------------------------------
# crok-test
# ---------------------------------------------------------------------------------------------

FAKE_TUI = """\
#!/bin/sh
printf 'args:%s\\n' "$*"
printf 'cwd:%s\\n' "$(pwd -P)"
printf 'autoupdater:%s\\n' "${CROK_DISABLE_AUTOUPDATER:-unset}"
exit "${FAKE_TUI_EXIT:-0}"
"""


class CrokTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.tmp = pathlib.Path(tmp.name).resolve()
        self.ws = self.tmp / "ws"
        (self.ws / "bin").mkdir(parents=True)
        (self.ws / "crates/x").mkdir(parents=True)
        shutil.copy2(HERE / "crok-test", self.ws / "bin/crok-test")
        self.binary = self.ws / "target/test-builds/tui/crok-test"
        self.binary.parent.mkdir(parents=True)
        self.binary.write_text(FAKE_TUI)
        self.binary.chmod(0o755)
        self.env = {"PATH": os.environ["PATH"], "HOME": str(self.tmp)}

    def launch(self, launcher: pathlib.Path, cwd: pathlib.Path, *args: str, **env: str) -> subprocess.CompletedProcess:
        return run([str(launcher), *args], cwd, {**self.env, **env})

    def test_inside_the_workspace_it_runs_the_test_tui(self):
        proc = self.launch(self.ws / "bin/crok-test", self.ws / "crates/x", "--resume", "a b")
        self.assertEqual((proc.returncode, proc.stderr), (0, ""))
        self.assertEqual(proc.stdout.splitlines(), ["args:--resume a b", f"cwd:{self.ws / 'crates/x'}", "autoupdater:1"])
        self.assertEqual(self.launch(self.ws / "bin/crok-test", self.ws).returncode, 0, "the workspace root itself")

    def test_the_exit_code_is_the_tuis(self):
        self.assertEqual(self.launch(self.ws / "bin/crok-test", self.ws, FAKE_TUI_EXIT="3").returncode, 3)

    def test_outside_the_workspace_it_refuses(self):
        sibling = self.tmp / "ws2"
        sibling.mkdir()
        for cwd in (self.tmp, sibling):
            with self.subTest(cwd=cwd.name):
                proc = self.launch(self.ws / "bin/crok-test", cwd)
                self.assertEqual((proc.returncode, proc.stdout), (2, ""))
                self.assertEqual(proc.stderr, f"crok-test: this test TUI can run only inside {self.ws}\n")

    def test_without_a_build_it_says_how_to_make_one(self):
        self.binary.unlink()
        proc = self.launch(self.ws / "bin/crok-test", self.ws)
        self.assertEqual((proc.returncode, proc.stderr), (127, f"crok-test: test TUI is missing. Run `make build-test-tui` in {self.ws}\n"))
        self.binary.write_text(FAKE_TUI)
        self.binary.chmod(0o644)
        self.assertEqual(self.launch(self.ws / "bin/crok-test", self.ws).returncode, 127, "not executable")

    def test_through_links_to_the_launcher(self):
        links = self.tmp / "links"
        (links / "deeper").mkdir(parents=True)
        os.symlink(self.ws / "bin/crok-test", links / "absolute")
        os.symlink("../absolute", links / "deeper/relative")
        os.symlink("deeper/relative", links / "chain")
        for link in ("absolute", "deeper/relative", "chain"):
            with self.subTest(link=link):
                proc = self.launch(links / link, self.ws / "crates")
                self.assertEqual(proc.returncode, 0, proc.stderr)
        proc = self.launch(links / "chain", links)
        self.assertEqual(proc.returncode, 2, "the workspace is the launcher's, not the link's")

    def test_a_linked_path_into_the_workspace_counts_as_inside(self):
        os.symlink(self.ws, self.tmp / "ws-link")
        proc = self.launch(self.tmp / "ws-link/bin/crok-test", self.tmp / "ws-link/crates", CDPATH="/")
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertIn(f"cwd:{self.ws / 'crates'}", proc.stdout)


# ---------------------------------------------------------------------------------------------
# crok-import-grok
# ---------------------------------------------------------------------------------------------


class ImportGrok(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.tmp = pathlib.Path(tmp.name).resolve()
        self.home = self.tmp / "home"
        self.grok = self.home / ".grok"
        self.crok = self.home / ".crok"
        self.home.mkdir()
        self.script = self.script_with_rsync()
        self.env = {"PATH": os.environ["PATH"], "HOME": str(self.home)}

    def script_with_rsync(self, stand_in: bool = False) -> pathlib.Path:
        """The script itself where /usr/bin/rsync exists, else (or when asked) a copy that runs the stand-in."""
        if os.access(RSYNC, os.X_OK) and not stand_in:
            return HERE / "crok-import-grok"
        tools = self.tmp / ("stand-in" if stand_in else "tools")
        tools.mkdir(exist_ok=True)
        (tools / "rsync").write_text(FAKE_RSYNC)
        (tools / "rsync").chmod(0o755)
        text = (HERE / "crok-import-grok").read_text()
        self.assertEqual(text.count(RSYNC), 1)
        script = tools / "crok-import-grok"
        script.write_text(text.replace(RSYNC, str(tools / "rsync")))
        script.chmod(0o755)
        return script

    def make_grok(self) -> None:
        files = {
            "config.toml": f'skills = "~/.grok/skills/"\nhooks = "$HOME/.grok/hooks/"\nlogs = "{self.home}/.grok/plugins/"\nother = "~/.grokx/"\n',
            "pager.toml": 'theme = "~/.grok/themes/dark.toml"\n',
            "hooks/pre.json": '{"command": "~/.grok/hooks/pre.sh"}\n',
            "hooks/pre.sh": "echo ~/.grok/hooks/\n",
            "sessions/s1.json": '{"cwd": "~/.grok/x/"}\n',
            f"sessions/README{MD}": "kept: only the top-level one is grok's\n",
            "auth.json": '{"token": "t"}\n',
            "bin/grok": "binary", "downloads/grok.tar": "x", "completions/grok.zsh": "x", "docs/a.txt": "x", "logs/grok.log": "x",
            "memtrace/m": "x", "version.json": "{}", f"README{MD}": "x", f"CHANGELOG{MD}": "x", "CHANGELOG.json": "{}",
            "active_sessions.json": "{}", "sessions/s1.lock": "", "agent.sock": "",
        }
        for name, text in files.items():
            (self.grok / name).parent.mkdir(parents=True, exist_ok=True)
            (self.grok / name).write_text(text)
        (self.grok / "auth.json").chmod(0o600)

    def run_import(self, **env: str) -> subprocess.CompletedProcess:
        return run([str(self.script)], self.tmp, {**self.env, **env})

    def listing(self, root: pathlib.Path) -> list[str]:
        return sorted(str(p.relative_to(root)) for p in root.rglob("*") if p.is_file())

    def test_nothing_to_import(self):
        proc = self.run_import()
        self.assertEqual((proc.returncode, proc.stdout), (1, ""))
        self.assertEqual(proc.stderr, f"crok-import-grok: nothing to import, {self.grok} does not exist\n")
        self.assertFalse(self.crok.exists())

    def test_settings_are_copied_and_follow_the_new_home(self):
        self.make_grok()
        proc = self.run_import()
        self.assertEqual((proc.returncode, proc.stderr), (0, ""))
        self.assertEqual(proc.stdout, f"Imported {self.grok} into {self.crok}\n")
        self.assertEqual(self.listing(self.crok), ["auth.json", "config.toml", "hooks/pre.json", "hooks/pre.sh", "pager.toml",
                                                   f"sessions/README{MD}", "sessions/s1.json"])
        self.assertEqual((self.crok / "config.toml").read_text(),
                         f'skills = "~/.crok/skills/"\nhooks = "$HOME/.crok/hooks/"\nlogs = "{self.crok}/plugins/"\nother = "~/.grokx/"\n')
        self.assertEqual((self.crok / "pager.toml").read_text(), 'theme = "~/.crok/themes/dark.toml"\n')
        self.assertEqual((self.crok / "hooks/pre.json").read_text(), '{"command": "~/.crok/hooks/pre.sh"}\n')
        self.assertEqual((self.crok / "hooks/pre.sh").read_text(), "echo ~/.grok/hooks/\n", "only settings files are rewritten")
        self.assertEqual((self.crok / "sessions/s1.json").read_text(), '{"cwd": "~/.grok/x/"}\n')
        self.assertEqual(stat.S_IMODE((self.crok / "auth.json").stat().st_mode), 0o600)
        self.assertEqual(self.listing(self.grok).count("config.toml"), 1)
        self.assertIn("~/.grok/skills/", (self.grok / "config.toml").read_text(), "grok's own files are untouched")
        self.assertFalse((self.home / "Library").exists(), "the macOS part runs on macOS only")

    def test_existing_crok_files_are_kept(self):
        self.make_grok()
        self.crok.mkdir()
        (self.crok / "config.toml").write_text('mine = "~/.grok/kept/"\n')
        (self.crok / "auth.json").write_text("crok's own\n")
        self.assertEqual(self.run_import().returncode, 0)
        self.assertEqual((self.crok / "config.toml").read_text(), 'mine = "~/.crok/kept/"\n')
        self.assertEqual((self.crok / "auth.json").read_text(), "crok's own\n")

    def test_running_again_changes_nothing(self):
        self.make_grok()
        self.run_import()
        before = {name: (self.crok / name).read_text() for name in self.listing(self.crok)}
        proc = self.run_import()
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertEqual({name: (self.crok / name).read_text() for name in self.listing(self.crok)}, before)

    def test_other_homes(self):
        self.make_grok()
        source, target = self.tmp / "elsewhere/.grok", self.tmp / "custom-crok"
        shutil.move(str(self.grok), source)
        proc = self.run_import(GROK_SOURCE_HOME=str(source), CROK_HOME=str(target))
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertEqual(proc.stdout, f"Imported {source} into {target}\n")
        self.assertIn(f'logs = "{target}/plugins/"', (target / "config.toml").read_text())
        self.assertFalse(self.crok.exists())

    def test_settings_without_hooks(self):
        (self.grok).mkdir()
        (self.grok / "config.toml").write_text('a = "~/.grok/a/"\n')
        proc = self.run_import()
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertEqual(self.listing(self.crok), ["config.toml"])

    @unittest.skipUnless(os.access(RSYNC, os.X_OK), "/usr/bin/rsync is not installed here")
    def test_the_real_rsync_copies_what_the_stand_in_does(self):
        self.make_grok()
        self.assertEqual(self.run_import().returncode, 0)
        other = self.tmp / "with-stand-in"
        proc = run([str(self.script_with_rsync(stand_in=True))], self.tmp, {**self.env, "CROK_HOME": str(other)})
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertEqual(self.listing(other), self.listing(self.crok))
        for name in ("pager.toml", "hooks/pre.json"):
            self.assertEqual((other / name).read_text(), (self.crok / name).read_text())

if __name__ == "__main__":
    unittest.main()
