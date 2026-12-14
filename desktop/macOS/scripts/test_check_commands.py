#!/usr/bin/env python3
"""Tests of check-commands.py: `python3 desktop/macOS/scripts/test_check_commands.py`.

Unit tests cover how commands are read from the pager's Rust (`slash_meta!`, `fn name`, a name kept
in a constant, a constructor per command) and from the desktop's Swift catalog, and each way either
source can be unreadable. Component tests compare a made-up terminal and desktop: they pass when
commands-parity.json lists every difference with its reason, and fail on a missing command, other
aliases, and each kind of stale or unexplained entry. End to end, a copy of the script runs as a
program in a made-up checkout, and the real script on the real sources.
"""

from __future__ import annotations

import contextlib
import importlib.util
import io
import json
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
spec = importlib.util.spec_from_file_location("check_commands", HERE / "check-commands.py")
cc = importlib.util.module_from_spec(spec)
spec.loader.exec_module(cc)

GIT_ENV = {**os.environ, "GIT_CONFIG_GLOBAL": os.devnull, "GIT_CONFIG_NOSYSTEM": "1", "PYTHONDONTWRITEBYTECODE": "1"}
COMMANDS = "crates/codegen/xai-grok-pager/src/slash/commands"
CATALOG = "desktop/macOS/Sources/GrokDesktop/DesktopCommands.swift"
PARITY = "desktop/macOS/commands-parity.json"

# A terminal with five commands, written each way the script reads.
PAGER_FILES = {
    "mod.rs": """\
pub mod help;

pub fn builtin_commands() -> Vec<Arc<dyn SlashCommand>> {
    vec![
        Arc::new(help::HelpCommand),
        Arc::new(quit::QuitCommand),
        Arc::new(model::ModelCommand),
        Arc::new(screen::ScreenMode::full_screen()),
        Arc::new(loop_cmd::LoopCommand),
    ]
}
""",
    "help.rs": """\
impl SlashCommand for HelpCommand {
    slash_meta! {
        name: "help",
        description: "Browse commands",
        aliases: ["commands", "?"],
    }

    fn run(&self) {}
}
""",
    "quit.rs": """\
impl SlashCommand for QuitCommand {
    fn name(&self) -> &str {
        "quit"
    }

    fn aliases(&self) -> &[&str] {
        &["exit", "q"]
    }
}
""",
    "model.rs": """\
impl SlashCommand for ModelCommand {
    slash_meta! {
        name: MODEL_COMMAND,
        description: "Pick a model",
    }
}
""",
    "screen.rs": """\
impl ScreenMode {
    pub fn full_screen() -> Self {
        Self { name: "/full-screen" }
    }
}
""",
    "loop_cmd.rs": """\
impl SlashCommand for LoopCommand {
    slash_meta! {
        name: "loop",
        description: "Run a prompt on an interval",
    }
}
""",
}
CONSTANTS = ("crates/codegen/xai-grok-names/src/lib.rs", 'pub const MODEL_COMMAND: &str = "model";\n')
SWIFT = """\
enum DesktopCommands {
    static let catalog: [SlashCommand] = [
        // Getting around.
        command("help", "Browse commands", aliases: ["commands", "?"]),
        command("exit", "Quit Crok", aliases: ["q", "quit"]),
        command("model", "Pick a model"),
        command("full-screen", "Full screen", aliases: ["fs"]),
        command("browser", "Open the browser"),
    ]

    static func command(_ name: String, _ about: String, aliases: [String] = []) -> SlashCommand { fatalError() }
}
"""
PARITY_DOC = {
    "_": "Differences that are meant.",
    "renamed": {"quit": {"desktop": "exit", "why": "macOS calls it Quit"}},
    "terminal_only": {"loop": {"why": "needs a terminal", "gap": True}},
    "desktop_only": {"browser": {"why": "only the app has a browser"}},
    "aliases_differ": {},
}


class Checkout(unittest.TestCase):
    """Base: a git repository with the made-up sources at their real paths, and the script's paths pointed at it."""

    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = pathlib.Path(tmp.name)
        for name, text in PAGER_FILES.items():
            self.write(f"{COMMANDS}/{name}", text)
        self.write(*CONSTANTS)
        self.write(CATALOG, SWIFT)
        self.parity = json.loads(json.dumps(PARITY_DOC))
        subprocess.run(["git", "init", "-q", str(self.root)], check=True, env=GIT_ENV)
        subprocess.run(["git", "add", "-A"], cwd=self.root, check=True, env=GIT_ENV)
        for name, value in (("ROOT", self.root), ("PAGER", self.root / COMMANDS), ("SWIFT", self.root / CATALOG),
                            ("PARITY", self.root / PARITY)):
            patcher = mock.patch.object(cc, name, value)
            patcher.start()
            self.addCleanup(patcher.stop)

    def write(self, path: str, text: str) -> None:
        (self.root / path).parent.mkdir(parents=True, exist_ok=True)
        (self.root / path).write_text(text)

    def edit(self, path: str, old: str, new: str) -> None:
        text = (self.root / path).read_text()
        self.assertIn(old, text)
        self.write(path, text.replace(old, new, 1))

    def main(self, *args: str) -> tuple[int, list[str]]:
        self.write(PARITY, json.dumps(self.parity, indent=2))
        out = io.StringIO()
        with mock.patch.object(sys, "argv", ["check-commands.py", *args]), contextlib.redirect_stdout(out):
            code = cc.main()
        return code, out.getvalue().splitlines()

    def refused(self, read) -> str:
        with self.assertRaises(SystemExit) as raised:
            read()
        return str(raised.exception)


# ---------------------------------------------------------------------------------------------
# Unit: reading both sides
# ---------------------------------------------------------------------------------------------


class Reading(Checkout):
    def test_the_terminals_commands(self):
        self.assertEqual(cc.pager_commands(), {"help": {"commands", "?"}, "quit": {"exit", "q"}, "model": set(),
                                               "full-screen": None, "loop": set()})

    def test_the_desktops_commands(self):
        self.assertEqual(cc.desktop_commands(), {"help": {"commands", "?"}, "exit": {"q", "quit"}, "model": set(),
                                                 "full-screen": {"fs"}, "browser": set()})

    def test_strings_with_escapes(self):
        self.assertEqual(cc.strings(r'"a", "b \"c\"", x'), ["a", r'b \"c\"'])

    def test_an_unreadable_terminal(self):
        mod = f"{COMMANDS}/mod.rs"
        cases = [(mod, "pub fn builtin_commands()", "pub fn commands()", f"<root>/{mod}: builtin_commands() not found"),
                 (mod, "Arc::new(help::HelpCommand)", "Box::new(help::HelpCommand)", None),
                 (f"{COMMANDS}/help.rs", "impl SlashCommand for HelpCommand", "impl Command for HelpCommand",
                  "help.rs: no `impl SlashCommand for HelpCommand`"),
                 (f"{COMMANDS}/quit.rs", '        "quit"', "        QUIT", "quit.rs: cannot read the name of QuitCommand"),
                 (f"{COMMANDS}/screen.rs", '"/full-screen"', '"/fullscreen"',
                  "screen.rs: ScreenMode::full_screen() does not seem to make a command named /full-screen"),
                 (CONSTANTS[0], "MODEL_COMMAND", "MODEL_NAME", "model.rs: cannot read the name of ModelCommand")]
        for path, old, new, message in cases:
            with self.subTest(old=old):
                self.setUp()
                self.edit(path, old, new)
                if message is None:  # help is simply not registered any more
                    self.assertNotIn("help", cc.pager_commands())
                    continue
                self.assertEqual(self.refused(cc.pager_commands), message.replace("<root>", str(self.root)))

    def test_a_registry_that_lists_nothing_readable(self):
        self.write(f"{COMMANDS}/mod.rs", "pub fn builtin_commands() -> Vec<Arc<dyn SlashCommand>> {\n    vec![]\n}\n")
        self.assertEqual(self.refused(cc.pager_commands), "builtin_commands() lists nothing this script can read")

    def test_a_name_constant_must_be_tracked(self):
        self.write("crates/codegen/xai-grok-names/src/extra.rs", 'pub const LOOP_NAME: &str = "loop";\n')
        self.edit(f"{COMMANDS}/loop_cmd.rs", 'name: "loop",', "name: LOOP_NAME,")
        self.assertEqual(self.refused(cc.pager_commands), "loop_cmd.rs: cannot read the name of LoopCommand", "git grep reads tracked files")
        subprocess.run(["git", "add", "-A"], cwd=self.root, check=True, env=GIT_ENV)
        self.assertEqual(cc.pager_commands()["loop"], set())

    def test_an_unreadable_desktop(self):
        cases = [("static let catalog: [SlashCommand]", "static let commands: [SlashCommand]", f"<root>/{CATALOG}: DesktopCommands.catalog not found"),
                 ('command("model", "Pick a model"),', 'command(modelName, "Pick a model"),',
                  'DesktopCommands.swift: cannot read `command(modelName, "Pick a model"),`')]
        for old, new, message in cases:
            with self.subTest(old=old):
                self.setUp()
                self.edit(CATALOG, old, new)
                self.assertEqual(self.refused(cc.desktop_commands), message.replace("<root>", str(self.root)))
        self.setUp()
        self.write(CATALOG, "enum DesktopCommands {\n    static let catalog: [SlashCommand] = [\n        // Nothing yet.\n    ]\n}\n")
        self.assertEqual(self.refused(cc.desktop_commands), "DesktopCommands.swift: the catalog lists nothing this script can read")


# ---------------------------------------------------------------------------------------------
# Component: the comparison
# ---------------------------------------------------------------------------------------------


class Comparison(Checkout):
    def test_every_difference_listed_with_its_reason_passes(self):
        self.assertEqual(self.main(), (0, ["The desktop catalog follows the terminal's 5 commands (1 terminal-only, 1 desktop-only, "
                                           "0 with other aliases).", "Not built on the desktop yet: /loop"]))

    def test_the_lists(self):
        code, lines = self.main("--list")
        self.assertEqual(code, 0)
        self.assertEqual(lines, ["terminal (5):", "  /full-screen", "  /help  (?, commands)", "  /loop", "  /model", "  /quit  (exit, q)",
                                 "desktop (5):", "  /browser", "  /exit  (q, quit)", "  /full-screen  (fs)", "  /help  (?, commands)", "  /model"])

    def test_a_terminal_command_the_desktop_lacks(self):
        self.edit(CATALOG, '        command("model", "Pick a model"),\n', "")
        self.assertEqual(self.main(), (1, ["/model is a terminal command the desktop catalog lacks: add it to DesktopCommands.catalog, "
                                           "or to terminal_only in commands-parity.json with the reason"]))

    def test_a_desktop_command_the_terminal_lacks(self):
        self.edit(CATALOG, '        command("browser"', '        command("share", "Share"),\n        command("browser"')
        self.assertEqual(self.main(), (1, ["/share is a desktop command the terminal lacks: add it to desktop_only in "
                                           "commands-parity.json with the reason"]))

    def test_aliases_that_differ(self):
        self.edit(CATALOG, 'aliases: ["commands", "?"]', 'aliases: ["commands"]')
        self.assertEqual(self.main(), (1, ["/help: aliases differ (terminal ['?', 'commands'], desktop ['commands']): make them the same, "
                                           "or list the command in aliases_differ in commands-parity.json with the reason"]))
        self.parity["aliases_differ"]["help"] = {"why": "? is a key binding on the desktop"}
        self.assertEqual(self.main()[0], 0)

    def test_a_renamed_commands_aliases_include_the_other_name(self):
        self.edit(CATALOG, 'aliases: ["q", "quit"]', 'aliases: ["q"]')
        code, lines = self.main()
        self.assertEqual(code, 1)
        self.assertEqual(lines, ["/quit: aliases differ (terminal ['exit', 'q', 'quit'], desktop ['exit', 'q']): make them the same, "
                                 "or list the command in aliases_differ in commands-parity.json with the reason"])

    def test_entries_that_went_stale(self):
        self.edit(CATALOG, '        command("browser"', '        command("loop", "Loop"),\n        command("browser"')
        self.parity["renamed"]["gone"] = {"desktop": "went", "why": "w"}
        self.parity["terminal_only"]["gone"] = {"why": "w"}
        self.parity["desktop_only"]["vanished"] = {"why": "w"}
        self.parity["aliases_differ"].update({"model": {"why": "w"}, "gone": {"why": "w"}})
        code, lines = self.main()
        self.assertEqual(code, 1)
        self.assertEqual(lines, [
            "/loop is listed as terminal-only in commands-parity.json, but the desktop has it now: remove the entry",
            "/model is listed in aliases_differ in commands-parity.json, but its aliases are the same now: remove the entry",
            "renamed lists /gone, which the terminal no longer has: remove the entry",
            "terminal_only lists /gone, which the terminal no longer has: remove the entry",
            "desktop_only lists /vanished, which the desktop no longer has: remove the entry",
            "aliases_differ lists /gone, which the terminal no longer has: remove the entry"])

    def test_a_desktop_only_command_the_terminal_has_now(self):
        self.edit(f"{COMMANDS}/mod.rs", "        Arc::new(loop_cmd::LoopCommand),\n",
                  "        Arc::new(loop_cmd::LoopCommand),\n        Arc::new(browser::BrowserCommand),\n")
        self.write(f"{COMMANDS}/browser.rs", 'impl SlashCommand for BrowserCommand {\n    fn name(&self) -> &str {\n        "browser"\n    }\n}\n')
        code, lines = self.main()
        self.assertEqual((code, lines), (1, ["/browser is listed as desktop-only in commands-parity.json, but the terminal has it now: "
                                             "remove the entry"]))

    def test_an_entry_without_a_reason(self):
        self.parity["terminal_only"]["loop"] = {"gap": True}
        self.parity["desktop_only"]["browser"]["why"] = "  "
        self.assertEqual(self.main(), (1, ["terminal_only lists /loop without saying why", "desktop_only lists /browser without saying why"]))

    def test_aliases_of_a_constructed_command_are_not_compared(self):
        self.edit(CATALOG, 'aliases: ["fs"]', 'aliases: ["fs", "zen"]')
        self.assertEqual(self.main()[0], 0)


# ---------------------------------------------------------------------------------------------
# End to end
# ---------------------------------------------------------------------------------------------


class Program(Checkout):
    def run_copy(self, *args: str) -> subprocess.CompletedProcess:
        script = self.root / "desktop/macOS/scripts/check-commands.py"
        script.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(HERE / "check-commands.py", script)
        self.write(PARITY, json.dumps(self.parity, indent=2))
        return subprocess.run([sys.executable, str(script), *args], cwd=tempfile.gettempdir(), capture_output=True, text=True,
                              env=GIT_ENV, timeout=60)

    def test_a_copy_in_a_made_up_checkout(self):
        proc = self.run_copy()
        self.assertEqual((proc.returncode, proc.stderr), (0, ""))
        self.assertTrue(proc.stdout.startswith("The desktop catalog follows the terminal's 5 commands"))
        self.edit(CATALOG, '        command("model", "Pick a model"),\n', "")
        proc = self.run_copy()
        self.assertEqual(proc.returncode, 1)
        self.assertTrue(proc.stdout.startswith("/model is a terminal command the desktop catalog lacks"))

    def test_an_unreadable_source_exits_with_its_message(self):
        self.write(f"{COMMANDS}/mod.rs", "// nothing\n")
        proc = self.run_copy()
        self.assertEqual(proc.returncode, 1)
        self.assertEqual(proc.stderr.strip(), f"{self.root / COMMANDS / 'mod.rs'}: builtin_commands() not found")

    def test_the_real_sources(self):
        proc = subprocess.run([sys.executable, str(HERE / "check-commands.py")], capture_output=True, text=True, env=GIT_ENV, timeout=60)
        self.assertEqual(proc.returncode, 0, proc.stdout + proc.stderr)
        listed = subprocess.run([sys.executable, str(HERE / "check-commands.py"), "--list"], capture_output=True, text=True, env=GIT_ENV,
                                timeout=60)
        self.assertEqual(listed.returncode, 0)
        terminal = int(listed.stdout.split("terminal (", 1)[1].split(")", 1)[0])
        self.assertIn(f"follows the terminal's {terminal} commands", proc.stdout)
        self.assertGreater(terminal, 20)


if __name__ == "__main__":
    unittest.main()
