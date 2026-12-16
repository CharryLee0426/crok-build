#!/usr/bin/env python3
"""Checks that what the fork's documents and code comments point at is still there.

A document that names a file, a make target or a relay function is right until the code moves; this
fails the moment it does, so the prose cannot drift from the tree unnoticed. `make check` and the CI
job "Checks" run it (.github/scripts/checks.sh). No build, no network.

In the fork's own Markdown (not upstream's crates, release notes, changelogs or fixtures):
  - a relative link target exists;
  - a path in backticks or in a code block exists, when it starts with a real top-level entry of the
    repository or of the document's folder (so `convex/schema.ts` in relay/ is checked, `x.ai/...` is not);
  - `make <target>` is a target of the root Makefile;
  - `module:function` names an exported function of relay/convex/<module>.ts, when that module exists.
In every tracked text file (code, comments, resources, the fork's documents; not records such as
release notes and changelogs, and not upstream's documents):
  - a path to one of the fork's documents (`mobile/DESIGN.md`) names a file that exists;
  - a citation of one of them by section (`README.md, "Building from source"`, `DESIGN.md §3`) points
    at a heading numbered N for "§N", and at a heading or a bold lead-in ("**Layout.**") for a title.

Usage: check-doc-refs.py            (from anywhere in the checkout; exit 1 and one line per finding)
"""
from __future__ import annotations

import pathlib
import re
import subprocess
import sys

ROOT = pathlib.Path(subprocess.run(["git", "rev-parse", "--show-toplevel"], cwd=pathlib.Path(__file__).resolve().parent,
                                   check=True, capture_output=True, text=True).stdout.strip())

# The fork's documents. Everything else that is Markdown is upstream's, a record, or a fixture.
# relay/content/docs/<lang>/ holds the online docs: the terminal's user guide (upstream's, under crates/)
# and its translations. Their links are the guide's, relative to its folder in the crate, and their
# paths are examples in a reader's project (`bin/verify.sh`); the relay's docs tests check that every
# link resolves on the site. relay/content/docs/TRANSLATING.md is the fork's and is checked here.
OWN = re.compile(
    r"^(?:[^/]+\.md"  # the root's
    r"|relay/(?!scripts/markdown-showcase\.md|content/docs/[^/]+/).+\.md"
    r"|mobile/(?!.*/demo/).+\.md"
    r"|desktop/.+\.md"
    r"|release/[^/]+\.md"
    r"|observability/.+\.md"
    r"|evals/[^/]+\.md"
    r"|\.github/.+\.md"
    r"|crates/codegen/(?:xai-grok-agento11y|crok-remote|crok-upgrade)/[^/]+\.md)$"
)
# Where citations are looked for: everything but records, upstream's documents and this script.
CITING = (".", ":(exclude)release/notes", ":(exclude,glob)**/CHANGELOG.md", ":(exclude,glob)crates/**/*.md",
          ":(exclude,glob)relay/content/docs/*/*.md",
          ":(exclude)third_party", ":(exclude).github/scripts/check-doc-refs.py")
PATH_WORD = re.compile(r"^[A-Za-z0-9_.@+\-/]+$")
FENCE = re.compile(r"^\s*(```|~~~)")
HEADING = re.compile(r"^#{1,6}\s+(.*?)\s*#*\s*$")


def tracked(*patterns: str) -> list[str]:
    out = subprocess.run(["git", "ls-files", "-z", "--", *patterns], cwd=ROOT, check=True, capture_output=True, text=True)
    return [p for p in out.stdout.split("\0") if p and (ROOT / p).exists()]  # not one deleted but still in the index


def ignored(paths: list[str]) -> set[str]:
    """The paths git ignores: build products and local files a document may rightly name."""
    if not paths:
        return set()
    out = subprocess.run(["git", "check-ignore", "--stdin", "-z"], cwd=ROOT, input="\0".join(paths),
                         capture_output=True, text=True)
    return {p for p in out.stdout.split("\0") if p}


def code_words(text: str) -> list[tuple[int, str, str]]:
    """(line number, word, the code it sits in) for every word inside backticks or a code block."""
    found = []
    fenced = False
    for number, line in enumerate(text.split("\n"), 1):
        if FENCE.match(line):
            fenced = not fenced
            continue
        spans = [line] if fenced else re.findall(r"`([^`\n]+)`", line)
        for span in spans:
            for word in span.split():
                found.append((number, word, span))
    return found


def clean(word: str) -> str:
    word = word.strip("\"'()[],;")
    word = re.sub(r"(?::\d+(?:-\d+)?)+$", "", word)  # file.rs:12, file.rs:12-20
    return word.rstrip(".:,")


def headings(path: pathlib.Path) -> tuple[list[str], list[str]]:
    """A document's headings, and its bold lead-ins (a paragraph or list item that opens with **Title**)."""
    heads, leads, fenced = [], [], False
    for line in path.read_text().split("\n"):
        if FENCE.match(line):
            fenced = not fenced
        elif not fenced:
            m = HEADING.match(line)
            if m:
                heads.append(m.group(1))
            leads += re.findall(r"\*\*([^*\n]{3,80})\*\*", line)
    return heads, leads


def plain(text: str) -> str:
    return re.sub(r"[`*_“”\"'‘’]", "", text).casefold().strip()


def check_documents(problems: list[str]) -> None:
    files = tracked()
    top = {p.split("/", 1)[0] for p in files}
    makefile = (ROOT / "Makefile").read_text()
    targets = set(re.findall(r"^([A-Za-z][A-Za-z0-9_-]*):", makefile, re.M))
    for phony in re.findall(r"^\.PHONY:(.*)$", makefile, re.M):
        targets |= set(phony.split())
    convex = {pathlib.PurePosixPath(p).stem: p for p in files
              if re.fullmatch(r"relay/convex/[A-Za-z0-9]+\.ts", p)}
    exported: dict[str, set[str]] = {}

    candidates: list[tuple[str, int, str, list[str]]] = []
    for doc in (p for p in files if OWN.match(p)):
        text = (ROOT / doc).read_text()
        folder = pathlib.PurePosixPath(doc).parent
        local_top = {p[len(str(folder)) + 1:].split("/", 1)[0] for p in files if str(folder) != "." and p.startswith(f"{folder}/")}

        fenced = False
        for number, line in enumerate(text.split("\n"), 1):
            if FENCE.match(line):
                fenced = not fenced
            if fenced:
                continue
            for target in re.findall(r"\]\(([^)\s]+)(?:\s+\"[^\"]*\")?\)", re.sub(r"`[^`\n]+`", "", line)):
                if re.match(r"^(?:[a-z][a-z0-9+.-]*:|#|/)", target):
                    continue
                rel = target.split("#", 1)[0].split("?", 1)[0]
                if rel and not (ROOT / folder / rel).exists():
                    problems.append(f"{doc}:{number}: link to {target}, which does not exist")

        for number, raw, span in code_words(text):
            word = clean(raw)
            m = re.fullmatch(r"([A-Za-z][A-Za-z0-9]*):([A-Za-z][A-Za-z0-9]*)", word)
            if m and m.group(1) in convex:
                module, function = m.groups()
                if module not in exported:
                    source = (ROOT / convex[module]).read_text()
                    exported[module] = set(re.findall(r"^export const ([A-Za-z0-9_]+)\s*=", source, re.M))
                if function not in exported[module]:
                    problems.append(f"{doc}:{number}: `{word}`, but relay/convex/{module}.ts exports no `{function}`")
                continue
            if not word or not PATH_WORD.match(word) or word.startswith(("-", "/", "~", ".", "@")) and not word.startswith(".github/"):
                continue
            if "/" in word:
                first = word.split("/", 1)[0]
                tries = []
                if first in top:
                    tries.append(word)
                if first in local_top:
                    tries.append(str(folder / word))
                if tries:
                    candidates.append((doc, number, word, tries))

        for number, line in enumerate(text.split("\n"), 1):
            for span in re.findall(r"`([^`\n]+)`", line):
                for target in re.findall(r"(?:^|[\s;&|(])make\s+([a-z][a-z0-9-]*)\b", span):
                    if target not in targets:
                        problems.append(f"{doc}:{number}: `make {target}`, but the Makefile has no such target")

    def there(path: str) -> bool:
        """The path, or the source file of the test it names (CrokUITests/SomeTests[/testMethod])."""
        target = ROOT / path.rstrip("/")
        if target.exists():
            return True
        if "." in target.name:
            return False
        for stem in (target, target.parent):
            if stem.parent.is_dir() and any(stem.parent.glob(stem.name + ".*")):
                return True
        return False

    skip = ignored(sorted({t for _, _, _, tries in candidates for t in tries}))
    for doc, number, word, tries in candidates:
        if any(there(t) for t in tries) or any(t in skip for t in tries):
            continue
        problems.append(f"{doc}:{number}: `{word}`, which does not exist")


def cited_document(source: str, cited: str) -> str | None:
    """The document a file means: a bare name is the nearest one above the file, a path starts at the root."""
    nearest = next((str(pathlib.PurePosixPath(parent / cited)) for parent in pathlib.PurePosixPath(source).parents
                    if (ROOT / parent / cited).is_file()), None)
    if "/" in cited and (ROOT / cited).is_file():
        return cited
    return nearest


def check_citations(problems: list[str]) -> None:
    top = {p.split("/", 1)[0] for p in tracked()}
    out = subprocess.run(["git", "grep", "-I", "-nE", r"\.md", "--", *CITING], cwd=ROOT, capture_output=True, text=True).stdout
    cache: dict[str, tuple[list[str], list[str]]] = {}
    missing: list[tuple[str, str, str]] = []
    for hit in out.splitlines():
        source, number, line = hit.split(":", 2)
        # A path that starts at a top-level folder names a file that is there.
        for m in re.finditer(r"(?<![\w/.@-])((?:[\w.-]+/)+[\w.-]+\.md)\b", line):
            path = m.group(1)
            if OWN.match(path) and not (ROOT / path).is_file():  # upstream's code names documents it never shipped
                missing.append((source, number, path))
        for m in re.finditer(r"(?<![\w/.@-])((?:[\w.-]+/)*[\w.-]+\.md)\b(?=(.{0,160}))", line):
            cited, rest = m.group(1), m.group(2)
            design = bool(re.search(r"(?:^|/)(?:DESIGN|COMMANDS)\.md$", cited))
            doc = cited_document(source, cited)
            if doc is None:
                if design and ("/" not in cited or cited.split("/", 1)[0] not in top):
                    problems.append(f"{source}:{number}: cites {cited}, which does not exist")
                continue  # a full path that is missing is reported once, below
            if not OWN.match(doc):
                continue
            if not design and not re.match(r"`?(?:\s*§\s*\d|,\s*[\"“][A-Z])", rest):
                continue  # "README.md" in a string, or named without a section: only `x.md §N` and `x.md, "Title"` cite one
            if doc not in cache:
                cache[doc] = headings(ROOT / doc)
            heads, leads = cache[doc]
            # Only what directly follows the path: "§4", '§2, "Photos and files"', ', "An info result"'.
            lead = re.match(r"`?[\s,;:(]*((?:§\s*\d+(?:\s*(?:,|and|&)\s*§?\s*\d+)*)?)[\s,;:(]*(?:[\"“]([^\"”]{3,80})[\"”])?", rest)
            sections = re.findall(r"\d+", lead.group(1)) if lead else []
            for section in sections:
                if not any(re.match(rf"{section}\.\s", h) for h in heads):
                    problems.append(f"{source}:{number}: cites {doc} §{section}, but it has no section {section}")
            title = lead.group(2) if lead else None
            if title and not any(plain(title).rstrip(".") in plain(h) for h in heads + leads):
                problems.append(f"{source}:{number}: cites {doc} \"{title}\", but it has no such heading")
    # The other order, which may break across comment lines: See "Releases" in release/README.md.
    gap = r"\s+(?:(?://[/!]?|#|\*)\s+)?"
    backward = re.compile(r"[\"“]([^\"”\n]{3,80})[\"”]" + gap + "in" + gap + r"((?:[\w.-]+/)*[\w.-]+\.md)\b")
    for source in sorted({hit.split(":", 1)[0] for hit in out.splitlines()}):
        text = (ROOT / source).read_text(errors="replace")
        for m in backward.finditer(text):
            title, cited = m.groups()
            doc = cited_document(source, cited)
            if doc is None or not OWN.match(doc):
                continue
            if doc not in cache:
                cache[doc] = headings(ROOT / doc)
            heads, leads = cache[doc]
            if not any(plain(title).rstrip(".") in plain(h) for h in heads + leads):
                number = text.count("\n", 0, m.start()) + 1
                problems.append(f"{source}:{number}: cites \"{title}\" in {doc}, but it has no such heading")
    skip = ignored(sorted({path for _, _, path in missing}))
    for source, number, path in missing:
        if path not in skip:
            problems.append(f"{source}:{number}: names {path}, which does not exist")


def main() -> int:
    problems: list[str] = []
    check_documents(problems)
    check_citations(problems)
    for problem in problems:
        print(problem)
    if problems:
        print(f"\n{len(problems)} reference(s) point at something that is not there. Fix the reference, or delete the "
              "sentence if the code says it already.")
        return 1
    print("Every file, target, relay function and section the documents and comments name exists.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
