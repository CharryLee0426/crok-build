#!/usr/bin/env python3
"""Regenerates src/shared/tutorial.json from the terminal's tutorial pages (the macOS app's
scripts/gen-tutorial.py makes TutorialContent.swift from the same pages).

Usage: scripts/gen-tutorial.py [--check] [path/to/crok-build]

--check writes nothing and fails when the file is not what the pages give now. CI runs it.
"""
import argparse, json, pathlib, sys

PACKAGE = pathlib.Path(__file__).resolve().parent.parent
parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
parser.add_argument("--check", action="store_true", help="fail when the generated file is out of date")
parser.add_argument("repo", nargs="?", type=pathlib.Path, default=PACKAGE.parent.parent)
args = parser.parse_args()
PAGES = args.repo / "crates/codegen/xai-grok-pager/docs/tutorial"
OUT = PACKAGE / "src/shared/tutorial.json"

# (file, title, blurb, go_deeper) exactly as in xai-grok-pager/src/tutorial_docs.rs.
TOPICS = [
    ("01-coming-from-another-tool.md", "Coming from Claude, Cursor, or Codex?", "your settings, rules & skills carry over", "Project Rules (AGENTS.md)"),
    ("02-first-prompt.md", "Your First Prompt", "send, queue, cancel", "Getting Started"),
    ("03-attach-and-paste.md", "Attach Files, Images & Paste", "@files, line ranges, screenshots", "Getting Started"),
    ("04-navigation.md", "Finding Your Way Around", "focus, scrollback, panes", "Keyboard Shortcuts"),
    ("05-slash-commands.md", "Slash Commands", "/help  /model  /resume  and Ctrl+P", "Slash Commands"),
    ("06-worktrees.md", "Parallel Work: Worktrees", "isolated sessions on one repo", "Session Management"),
    ("07-plan-and-permissions.md", "Plan Mode & Permissions", "review the approach before it acts", "Plan Mode"),
    ("08-make-it-yours.md", "Make It Yours", "just ask: AGENTS.md, memory, themes", "Project Rules (AGENTS.md)"),
    ("09-where-next.md", "Where to Go Next", "guides, feedback, and good habits", None),
]

topics = [
    {"id": file[:-3], "title": title, "blurb": blurb, "goDeeper": deeper,
     "content": (PAGES / file).read_text(encoding="utf-8").rstrip("\n") + "\n"}
    for file, title, blurb, deeper in TOPICS
]
text = json.dumps(topics, indent=2, ensure_ascii=False) + "\n"
if args.check:
    if not OUT.exists() or OUT.read_text(encoding="utf-8") != text:
        sys.exit(f"{OUT.relative_to(PACKAGE)} is out of date: run scripts/gen-tutorial.py")
    print("tutorial.json is up to date")
else:
    OUT.write_text(text, encoding="utf-8")
    print(f"wrote {OUT.relative_to(PACKAGE)} ({len(topics)} topics)")
