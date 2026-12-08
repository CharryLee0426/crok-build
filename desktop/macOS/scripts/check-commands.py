#!/usr/bin/env python3
"""Checks that Crok Desktop's command list follows the terminal's.

The terminal registers its slash commands in the pager (`builtin_commands()`); the desktop app keeps
its own catalog of the same commands (`DesktopCommands.catalog`). Nothing else ties the two, so a
command added to one was silently missing from the other. This compares names and aliases and
fails on any difference that `commands-parity.json` does not list with its reason. An entry of that
file that no longer describes a difference fails too, so the list cannot go stale.

Usage: check-commands.py          (from anywhere in the checkout; no build, reads the sources)
       check-commands.py --list   (prints both lists)
"""
from __future__ import annotations

import json
import pathlib
import re
import subprocess
import sys

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parents[2]
PAGER = ROOT / "crates/codegen/xai-grok-pager/src/slash/commands"
SWIFT = ROOT / "desktop/macOS/Sources/GrokDesktop/DesktopCommands.swift"
PARITY = HERE.parent / "commands-parity.json"


def strings(text: str) -> list[str]:
    return re.findall(r'"((?:[^"\\]|\\.)*)"', text)


def pager_commands() -> dict[str, set[str] | None]:
    """name -> aliases of every command `builtin_commands()` registers (None: not readable from the source)."""
    mod = (PAGER / "mod.rs").read_text()
    body = re.search(r"pub fn builtin_commands\(\)[^{]*\{(.*?)\n\}", mod, re.S)
    if not body:
        raise SystemExit(f"{PAGER / 'mod.rs'}: builtin_commands() not found")
    commands: dict[str, set[str] | None] = {}
    entries = re.findall(r"Arc::new\(\s*([a-z_0-9]+)::([A-Za-z0-9_]+)(?:::([a-z_0-9]+)\(\))?\s*\)", body.group(1))
    if not entries:
        raise SystemExit("builtin_commands() lists nothing this script can read")
    for module, struct, constructor in entries:
        source = (PAGER / f"{module}.rs").read_text()
        if constructor:
            # One type registered once per constructor (the screen-mode switchers): the command has the
            # constructor's name, and the type works its aliases out at run time, so they are not compared.
            name = constructor.replace("_", "-")
            if f'"/{name}"' not in source:
                raise SystemExit(f"{module}.rs: {struct}::{constructor}() does not seem to make a command named /{name}")
            commands[name] = None
            continue
        impl = re.search(rf"impl SlashCommand for {struct}\s*\{{(.*?)\n\}}", source, re.S)
        if not impl:
            raise SystemExit(f"{module}.rs: no `impl SlashCommand for {struct}`")
        meta = re.search(r"slash_meta!\s*\{(.*?)\n    \}", impl.group(1), re.S)
        text = meta.group(1) if meta else impl.group(1)
        name = re.search(r'name:\s*"([^"]+)"', text) if meta else re.search(r'fn name\(&self\)[^{]*\{\s*"([^"]+)"', text)
        if not name and meta:
            # `name: SOME_CONSTANT`: the constant's value, wherever the workspace declares it.
            constant = re.search(r"name:\s*([A-Z][A-Z0-9_]*),", text)
            if constant:
                declared = subprocess.run(
                    ["git", "grep", "-hE", rf"const {constant.group(1)}: &str = \"", "--", "crates/*.rs"],
                    cwd=ROOT, capture_output=True, text=True).stdout
                name = re.search(r'=\s*"([^"]+)"', declared)
        if not name:
            raise SystemExit(f"{module}.rs: cannot read the name of {struct}")
        aliases = re.search(r"aliases:\s*\[(.*?)\]", text, re.S) if meta else re.search(r"fn aliases\(&self\)[^{]*\{\s*&\[(.*?)\]", text, re.S)
        commands[name.group(1)] = set(strings(aliases.group(1))) if aliases else set()
    return commands


def desktop_commands() -> dict[str, set[str]]:
    text = SWIFT.read_text()
    catalog = re.search(r"static let catalog: \[SlashCommand\] = \[(.*?)\n    \]", text, re.S)
    if not catalog:
        raise SystemExit(f"{SWIFT}: DesktopCommands.catalog not found")
    commands: dict[str, set[str]] = {}
    for line in catalog.group(1).splitlines():
        entry = re.match(r'\s*command\("([^"]+)"', line)
        if not entry:
            if "command(" in line:
                raise SystemExit(f"{SWIFT.name}: cannot read `{line.strip()[:60]}`")
            continue
        aliases = re.search(r"aliases:\s*\[(.*?)\]", line)
        commands[entry.group(1)] = set(strings(aliases.group(1))) if aliases else set()
    if not commands:
        raise SystemExit(f"{SWIFT.name}: the catalog lists nothing this script can read")
    return commands


def main() -> int:
    pager, desktop = pager_commands(), desktop_commands()
    if "--list" in sys.argv:
        for label, commands in (("terminal", pager), ("desktop", desktop)):
            print(f"{label} ({len(commands)}):")
            for name in sorted(commands):
                print(f"  /{name}" + (f"  ({', '.join(sorted(commands[name]))})" if commands[name] else ""))
        return 0
    parity = json.loads(PARITY.read_text())
    renamed: dict[str, str] = {terminal: entry["desktop"] for terminal, entry in parity["renamed"].items()}
    terminal_only, desktop_only, alias_notes = parity["terminal_only"], parity["desktop_only"], parity["aliases_differ"]
    problems = []
    for section in ("renamed", "terminal_only", "desktop_only", "aliases_differ"):
        for name, entry in parity[section].items():
            if not str(entry.get("why", "")).strip():
                problems.append(f"{section} lists /{name} without saying why")

    # The desktop's command for each of the terminal's, by name, by an alias the terminal knows, or renamed.
    for name, aliases in sorted(pager.items()):
        if name in terminal_only:
            if name in desktop:
                problems.append(f"/{name} is listed as terminal-only in {PARITY.name}, but the desktop has it now: remove the entry")
            continue
        other = renamed.get(name, name)
        if other not in desktop:
            problems.append(f"/{name} is a terminal command the desktop catalog lacks: add it to DesktopCommands.catalog, "
                            f"or to terminal_only in {PARITY.name} with the reason")
            continue
        if aliases is None:
            continue
        theirs = desktop[other] | ({other} - {name})
        mine = aliases | ({name} - {other})
        if theirs != mine:
            if name not in alias_notes:
                problems.append(f"/{name}: aliases differ (terminal {sorted(mine)}, desktop {sorted(theirs)}): make them "
                                f"the same, or list the command in aliases_differ in {PARITY.name} with the reason")
        elif name in alias_notes:
            problems.append(f"/{name} is listed in aliases_differ in {PARITY.name}, but its aliases are the same now: remove the entry")
    for name in sorted(renamed):
        if name not in pager:
            problems.append(f"renamed lists /{name}, which the terminal no longer has: remove the entry")
    for name in sorted(terminal_only):
        if name not in pager:
            problems.append(f"terminal_only lists /{name}, which the terminal no longer has: remove the entry")
    known = set(pager) | set(renamed.values())
    for name in sorted(desktop):
        if name in desktop_only:
            if name in pager:
                problems.append(f"/{name} is listed as desktop-only in {PARITY.name}, but the terminal has it now: remove the entry")
        elif name not in known:
            problems.append(f"/{name} is a desktop command the terminal lacks: add it to desktop_only in {PARITY.name} with the reason")
    for name in sorted(desktop_only):
        if name not in desktop:
            problems.append(f"desktop_only lists /{name}, which the desktop no longer has: remove the entry")
    for name in sorted(alias_notes):
        if name not in pager:
            problems.append(f"aliases_differ lists /{name}, which the terminal no longer has: remove the entry")

    for problem in problems:
        print(problem)
    if problems:
        return 1
    gaps = sorted(name for name, entry in terminal_only.items() if entry.get("gap"))
    print(f"The desktop catalog follows the terminal's {len(pager)} commands "
          f"({len(terminal_only)} terminal-only, {len(desktop_only)} desktop-only, {len(alias_notes)} with other aliases).")
    if gaps:
        print("Not built on the desktop yet: " + ", ".join("/" + name for name in gaps))
    return 0


if __name__ == "__main__":
    sys.exit(main())
