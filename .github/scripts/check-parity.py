#!/usr/bin/env python3
"""Checks that a value kept in several places is the same in all of them.

The relay's web app, its Convex functions, crok's bridge and the two phone apps each keep their own
copy of what they share: the release version, the relay URLs, the languages, the session themes, the
limits on photos and files, the transcript and connection numbers, the o11y colours, a few stored keys
and two fixtures.
Nothing else ties the copies together. This reads the sources and fails on any difference `ALLOWED`
does not list with its reason; an entry of `ALLOWED` that no longer describes a difference fails too.
A value this cannot find or read also fails, so a renamed constant never passes by matching nothing.

Usage: check-parity.py   (from anywhere in the checkout; no build, no network; exit 1 and one line per finding)
"""
from __future__ import annotations

import hashlib
import json
import pathlib
import re
import subprocess
import sys
import xml.etree.ElementTree as ET

ROOT = pathlib.Path(subprocess.run(["git", "rev-parse", "--show-toplevel"], cwd=pathlib.Path(__file__).resolve().parent,
                                   check=True, capture_output=True, text=True).stdout.strip())

WEB, CONVEX, PAGES, IOS = "relay/lib/", "relay/convex/", "relay/components/", "mobile/iOS/Crok/"
KT, RES = "mobile/Android/app/src/main/java/dev/chenli/crok/mobile/", "mobile/Android/app/src/main/res/"
W_FILES, R_FILES, I_FILES, K_FILES = WEB + "attachments.ts", CONVEX + "files.ts", IOS + "Core/Attachments.swift", KT + "logic/Attachments.kt"
BRIDGE, REMOTE = "crates/codegen/xai-grok-shell/src/remote_control/attachments.rs", "crates/codegen/crok-remote/src/files.rs"
W_PHOTO, K_PHOTO, K_BUBBLE = WEB + "photo.ts", KT + "data/PhotoImport.kt", KT + "ui/session/Attachments.kt"
W_THEMES, I_THEMES, K_THEMES = WEB + "themes.ts", IOS + "UI/SessionTheme.swift", KT + "ui/theme/SessionThemes.kt"
W_HASH, I_HASH, K_HASH = WEB + "computers.ts", IOS + "Core/ProjectAvatar.swift", KT + "logic/Computers.kt"
R_SESSIONS, I_WINDOW, K_WINDOW = CONVEX + "sessions.ts", IOS + "Engine/TranscriptWindow.swift", KT + "engine/TranscriptWindow.kt"
I_LINK, K_LINK = IOS + "Core/ConnectionKeeper.swift", KT + "engine/RelayConnection.kt"
I_ENGINE, K_ENGINE = IOS + "Engine/CrokEngine.swift", KT + "engine/CrokEngine.kt"
W_LIST, I_O11Y, K_O11Y = PAGES + "left/LeftColumn.tsx", IOS + "Core/O11y.swift", KT + "logic/O11y.kt"
I_CHART, K_CHART = IOS + "Features/O11y/O11yChartView.swift", KT + "ui/o11y/O11yChart.kt"
I_SCREEN, K_STORES = IOS + "Features/O11y/O11yScreen.swift", KT + "data/LocalStores.kt"
SHOWCASE = "relay/scripts/markdown-showcase.md"

# Differences that are meant: what -> (the file that differs, its value there, why).
ALLOWED: dict[str, tuple[str, object, str]] = {
    "emoji of session theme none": (K_THEMES, "✕", "Android draws the card's mark from this text; iOS and the web draw a "
                                    "symbol for No Theme and leave the emoji empty."),
    "emoji of session theme photo": (K_THEMES, "🖼", "As for none: iOS and the web draw a photo symbol on the card."),
}

SECONDS, PERCENT = 1000, 0.01  # a value in seconds as milliseconds; a quality of 85 as 0.85
# One number, several copies: what -> {file: name or pattern, or (either, factor)}. A name is a constant the file
# declares once; a pattern's first group is the value. Times are compared in milliseconds.
NUMBERS: dict[str, dict[str, object]] = {
    # Photos and files in prompts.
    "photos and files per prompt": {W_FILES: "MAX_ATTACHMENTS", R_FILES: "MAX_ATTACHMENTS", I_FILES: "maxCount", K_FILES: "MAX_COUNT"},
    "bytes per file": {W_FILES: "MAX_FILE_BYTES", R_FILES: "MAX_FILE_BYTES", REMOTE: "MAX_FILE_BYTES", I_FILES: "maxFileBytes",
                       K_FILES: "MAX_FILE_BYTES"},
    "bytes of a GIF sent as it is": {W_FILES: "MAX_GIF_BYTES", I_FILES: "maxGIFBytes", K_FILES: "GIF_MAX_BYTES"},
    "longer side of an uploaded image": {W_FILES: "MAX_IMAGE_SIDE", I_FILES: "maxSide", K_FILES: "MAX_SIDE"},
    "longer side of a thumbnail": {W_FILES: "THUMB_SIDE", BRIDGE: "THUMB_SIDE", I_FILES: "thumbnailSide", K_FILES: "THUMB_SIDE"},
    "JPEG quality of an uploaded image": {W_FILES: "JPEG_QUALITY", I_FILES: "jpegQuality", K_FILES: ("JPEG_QUALITY", PERCENT)},
    "JPEG quality of a thumbnail": {W_FILES: "THUMB_QUALITY", BRIDGE: ("THUMB_QUALITY", PERCENT), I_FILES: "thumbnailQuality",
                                    K_FILES: ("THUMB_QUALITY", PERCENT)},
    "tallest image in a bubble": {PAGES + "session/Attachments.tsx": "MEDIA_MAX", I_FILES: "maxHeight", K_BUBBLE: "MediaMaxHeight"},
    "widest image in a phone's bubble": {I_FILES: "maxWidth", K_BUBBLE: "MediaWidth"},
    "gap between a phone bubble's images": {I_FILES: "gap", K_BUBBLE: "MediaGap"},
    "longer side of the session photo": {W_PHOTO: "MAX_SIDE", I_THEMES: r"kCGImageSourceThumbnailMaxPixelSize: (\d+)", K_PHOTO: "MAX_SIDE"},
    "characters per prompt": {CONVEX + "commands.ts": "MAX_PROMPT", R_SESSIONS: "MAX_PROMPT"},
    # The phones' transcript window.
    "transcript items a session opens on": {R_SESSIONS: "TRANSCRIPT_DEFAULT_ITEMS", K_WINDOW: "OPEN_LIMIT",
                                            I_WINDOW: r"static var openLimit: Int \{ pageSizeOverride \?\? (\d+) \}"},
    "transcript items per older part": {I_WINDOW: r"static var olderLimit: Int \{ pageSizeOverride \?\? (\d+) \}", K_WINDOW: "OLDER_LIMIT"},
    "transcript items per part": {R_SESSIONS: "TRANSCRIPT_MAX_ITEMS", I_WINDOW: "partLimit", K_WINDOW: "PART_LIMIT"},
    "characters before the transcript's live end splits": {I_WINDOW: "splitText", K_WINDOW: "SPLIT_TEXT"},
    "time between items of one group": {PAGES + "session/Transcript.tsx": "GROUP_WINDOW_MS", KT + "logic/Transcript.kt": "GROUP_WINDOW_MS",
                                        IOS + "Core/Transcript.swift": ("groupWindow", SECONDS)},
    # Connection and refresh timers.
    "time without a sync before a recovery": {I_LINK: ("stallAfter", SECONDS), K_LINK: "staleAfterMs"},
    "time a refreshed socket has to sync": {I_LINK: ("syncWindow", SECONDS), K_LINK: "syncTimeoutMs"},
    "longest wait of a session list Refresh": {W_LIST: "REFRESH_WAIT_MS", I_ENGINE: "refreshTimeout", K_ENGINE: "REFRESH_WAIT_MS"},
    "shortest show of a session list Refresh": {W_LIST: "REFRESH_MIN_MS", I_ENGINE: "refreshMinimum", K_ENGINE: "REFRESH_MIN_MS"},
    # o11y: loading, refresh and layout.
    "age at which an o11y page is stale": {CONVEX + "o11y.ts": "FRESH_MS", I_O11Y: ("staleAfter", SECONDS), K_O11Y: "STALE_AFTER_MS"},
    "time between o11y staleness checks": {I_O11Y: "checkEvery", K_O11Y: "CHECK_EVERY_MS"},
    "least time between o11y asks": {I_O11Y: ("minimumGap", SECONDS), K_O11Y: "MINIMUM_GAP_MS"},
    "width from which o11y sections sit side by side": {I_SCREEN: "wideWidth", K_O11Y: "WIDE_DP"},
    # The hash that picks a topic colour: the same session has the same colour everywhere.
    "FNV-1a offset basis": {W_HASH: r"let hash = (0x[0-9a-fA-F]+);", I_HASH: r"var hash: UInt32 = ([\d_]+)", K_HASH: r"var hash = ([\d_]+u)"},
    "FNV-1a prime": {W_HASH: r"Math\.imul\(hash, (0x[0-9a-fA-F]+)\)", I_HASH: r"hash = hash &\* ([\d_]+)", K_HASH: r"hash \*= ([\d_]+u)"},
}
# One list of colours (or of numbers), several copies: what -> {file: pattern, or (pattern, every second value from this index)}.
SLOTS = r"(?s)static let slots: \[\(UInt32, UInt32\)\] = \[(.*?)\n    \]"  # iOS: (light, dark) pairs
LISTS: dict[str, dict[str, object]] = {
    "topic colours": {W_HASH: r"TOPIC_COLORS = \[([^\]]*)\]",
                      IOS + "Core/Computers.swift": r"(?s)enum TopicIcon\b.*?static let colors: \[UInt32\] = \[([^\]]*)\]",
                      K_HASH: r"(?s)object TopicColors\b.*?val all: List<Long> = listOf\(([^)]*)\)"},
    "near-black under a dark session theme": {W_THEMES: r'const DARK_BASE = ("#\w+")', I_THEMES: r"static let darkBase: UInt32 = (\w+)",
                                              K_THEMES: r"val DarkBase = Color\((\w+)\)"},
    "points of the session theme gradient": {W_THEMES: r"(?s)GRADIENT_POINTS[^=]*= \[(.*?)\n\];",
                                             I_THEMES: r"static let points: \[\(Double, Double\)\] = \[(.*)\]$",
                                             K_HASH: r"val points: List<Pair<Float, Float>> = listOf\((.*)\)$"},
    "o11y chart colours, light": {I_CHART: (SLOTS, 0), K_CHART: r"(?s)object O11yPalette\b.*?val light = listOf\(([^)]*)\)"},
    "o11y chart colours, dark": {I_CHART: (SLOTS, 1), K_CHART: r"(?s)object O11yPalette\b.*?val dark = listOf\(([^)]*)\)"},
}
# One string (the first group), or one set of quoted strings (inside the first group), several copies.
TEXTS: dict[str, dict[str, object]] = {
    "stored key of the selected computer": {WEB + "settings.ts": r'selectedComputer: "([^"]*)"',
                                            IOS + "Core/Computers.swift": r'(?s)struct SelectedComputerStore\b.*?static let key = "([^"]*)"',
                                            K_STORES: r'(?s)class ComputerSelectionStore\b.*?const val KEY = "([^"]*)"'},
    "stored key of the session theme": {WEB + "settings.ts": r'sessionTheme: "([^"]*)"', I_THEMES: r'static let storageKey = "([^"]*)"',
                                        K_STORES: r'sessionThemeKey = stringPreferencesKey\("([^"]*)"\)'},
    "stored key of the session theme's blur": {WEB + "settings.ts": r'sessionThemeBlur: "([^"]*)"', I_THEMES: r'static let blurKey = "([^"]*)"',
                                               K_STORES: r'blurKey = booleanPreferencesKey\("([^"]*)"\)'},
    "stored key of an o11y page's range, before the page id": {
        I_SCREEN: r'func rangeKey\(_ pageId: String\) -> String \{ "([^"\\]*)\\\(pageId\)" \}',
        K_STORES: r'(?s)class O11yRangeStore\b.*?fun key\(page: String\) = "([^"$]*)\$page"'},
    "image types the relay passes to models": {W_FILES: r"UPLOAD_IMAGE_TYPES = \[([^\]]*)\]", R_FILES: r"IMAGE_TYPES = new Set\(\[([^\]]*)\]\)"},
}
# Files documented as one file kept in two places (mobile/DESIGN.md "o11y", demo mode; the phones' READMEs).
COPIES = [("the o11y demo pages", IOS + "Resources/o11y-demo.json", "mobile/Android/app/src/debug/assets/o11y-demo.json"),
          ("the Markdown showcase", SHOWCASE, "mobile/Android/app/src/main/resources/demo/markdown-showcase.md")]
DECLARATION = (r"\b(?:const val|val|static let|static var|let|var|const)\s+{}\b(?:\s*:\s*[\w.<>]+)?[ \t]*=[ \t]*([^\n]+?)"
               r"[;,]?[ \t]*(?://[^\n]*)?$")  # TypeScript, Swift, Kotlin and Rust

problems: list[str] = []
used: set[str] = set()
compared = [0, 0]  # values, copies


class Unreadable(Exception):
    """A value the script expected is not where, or not written how, it expects."""


class Source:
    """A file, or a part of one that remembers where it sits, so a finding names the line."""

    def __init__(self, path: str, text: str | None = None, offset: int = 0, whole: str | None = None):
        if text is None:
            if not (ROOT / path).is_file():
                raise Unreadable(f"{path}: the file is not there")
            text = (ROOT / path).read_text(encoding="utf-8")
        self.path, self.text, self.offset, self.whole = path, text, offset, text if whole is None else whole

    def where(self, position: int) -> str:
        return f"{self.path}:{self.whole.count(chr(10), 0, self.offset + position) + 1}"

    def find(self, pattern: str, what: str) -> re.Match:
        found = re.search(pattern, self.text, re.M)
        if not found:
            raise Unreadable(f"{self.path}: cannot read {what}")
        return found

    def get(self, pattern: str, what: str) -> tuple[str, str]:
        """(where, the pattern's first group)."""
        found = self.find(pattern, what)
        return self.where(found.start(1)), found.group(1)

    def part(self, pattern: str, what: str) -> Source:
        found = self.find("(?s)" + pattern, what)
        return Source(self.path, found.group(1), self.offset + found.start(1), self.whole)


def show(value: object) -> str:
    return "nothing" if value is None else json.dumps(value, ensure_ascii=False)


def same(what: str, copies: list[tuple[str, object]]) -> None:
    """Every copy has the value most of them have (the first one's on a tie), or differs the way `ALLOWED` says."""
    compared[0] += 1
    compared[1] += len(copies)
    meant = ALLOWED.get(what)
    rest = [(where, show(value)) for where, value in copies if not (meant and where.split(":")[0] == meant[0] and value == meant[1])]
    values = [value for _, value in rest]
    usual = max(values, key=values.count)
    if len(rest) < len(copies) and show(meant[1]) != usual:
        used.add(what)
    for where, value in rest:
        if value != usual:
            problems.append(f"{where}: {what}: {value} here, {usual} in {rest[values.index(usual)][0]}")


def number(raw: str, where: str, what: str, factor: float = 1) -> float:
    """`20 * 1024 * 1024`, `20L * 1024`, `200_000`, `0.85`, `260.dp`, `.seconds(15)` (as milliseconds)."""
    duration = re.fullmatch(r"\.(seconds|milliseconds)\((.+)\)", raw)
    value, text = (factor, raw) if not duration else (1000.0 if duration.group(1) == "seconds" else 1.0, duration.group(2))
    for token in re.sub(r"\.dp$", "", text).replace("_", "").split("*"):
        token = token.strip()
        if re.fullmatch(r"0x[0-9A-Fa-f]+", token):
            value *= int(token, 16)
        elif re.fullmatch(r"\d+(\.\d+)?[LuUf]?", token):
            value *= float(token.rstrip("LuUf"))
        else:
            raise Unreadable(f"{where}: cannot read {what} from `{raw}`")
    value = round(value, 6)
    return int(value) if value == int(value) else value


def colours(text: str, where: str, what: str, count: int = 0) -> list[str]:
    """`"#6FB9F0"`, Swift's `0x6FB9F0` and Kotlin's opaque `0xFF6FB9F0`, each as `#6FB9F0`."""
    tokens = re.findall(r'"#\w+"|0x\w+', text)
    if not tokens or count and len(tokens) != count:
        raise Unreadable(f"{where}: cannot read {what}: {len(tokens)} colours in `{' '.join(text.split())[:60]}`")
    found = []
    for token in tokens:
        m = re.fullmatch(r'0xFF([0-9A-F]{6})' if ".kt:" in where else r'(?:"#|0x)([0-9A-F]{6})"?', token, re.I)
        if not m:
            raise Unreadable(f"{where}: cannot read {what} from `{token}` (an opaque colour is expected)")
        found.append("#" + m.group(1).upper())
    return found


def check_builds() -> None:
    """Relay URLs and what a dev build has. Android's build.gradle.kts reads CONVEX_URL from relay/environments itself
    (so does crok-remote's build.rs): it keeps no copy, so only the environment each build type names is compared."""
    gradle = Source("mobile/Android/app/build.gradle.kts")
    gradle.find(r'dir\("\.\./\.\./relay/environments"\)', "where it reads relay/environments (it must keep no relay URL of its own)")
    gradle.find(r'startsWith\("CONVEX_URL="\)', "where it reads the CONVEX_URL line")
    switch = {"YES": True, "NO": False, "true": True, "false": False}
    for config, kind, env in (("Debug", "debug", "dev"), ("Release", "release", "prod")):
        xcconfig, environment = Source(f"mobile/iOS/Config/{config}.xcconfig"), Source(f"relay/environments/{env}.env")
        where, url = xcconfig.get(r"^CROK_RELAY_URL[ \t]*=[ \t]*(\S+)[ \t]*$", "CROK_RELAY_URL")
        if not re.fullmatch(r"https?:/\$\(\)/(?!.*//)\S+", url):
            raise Unreadable(f"{where}: CROK_RELAY_URL is `{url}`, not written as https:/$()/host (`//` starts a comment in an xcconfig)")
        convex = environment.get(r"^CONVEX_URL=(\S+?)/?[ \t]*$", "CONVEX_URL")
        same(f"relay URL of {config} builds", [convex, (where, url.replace("/$()/", "//"))])
        block = gradle.part(rf"^        {kind} \{{\n(.*?)^        \}}", f"the {kind} build type")
        same(f"relay environment of {config} builds", [(environment.path, env), block.get(r'relayUrlFor\("(\w+)"\)', f"{kind}'s relay")])
        ios_where, ios_tab = xcconfig.get(r"^CROK_O11Y_TAB[ \t]*=[ \t]*(YES|NO)[ \t]*$", "CROK_O11Y_TAB")
        kt_where, kt_tab = block.get(r'"O11Y_TAB", "(true|false)"', f"{kind}'s O11Y_TAB")
        same(f"o11y tab in {config} builds", [(ios_where, switch[ios_tab]), (kt_where, switch[kt_tab])])


def check_versions() -> None:
    """The release number, VERSION at the root: crok, Crok Desktop, the web app and both phone apps carry it. Android's
    build.gradle.kts reads the file itself, so it keeps no copy. An xcconfig cannot read a file, and Vercel may build the
    web app without the rest of the repository, so the iOS app's Shared.xcconfig and the web app's package.json (with
    its lock file) keep copies; release/set-version.sh writes them. VERSION is right whatever most copies say."""
    where, version = Source("VERSION").get(r"\A\s*(\S+)\s*\Z", "the release version")
    parts = re.fullmatch(r"(\d+)\.(\d{1,2})\.(\d{1,2})", version)
    if not parts:
        raise Unreadable(f"{where}: VERSION is `{version}`, not MAJOR.MINOR.PATCH with minor and patch below 100")
    major, minor, patch = (int(part) for part in parts.groups())
    build = major * 10000 + minor * 100 + patch

    gradle = Source("mobile/Android/app/build.gradle.kts")
    gradle.find(r'file\("\.\./\.\./VERSION"\)', "where it reads VERSION (it must keep no version of its own)")
    for literal in re.finditer(r"\bversion(?:Name|Code)\s*=\s*[\"\d]", gradle.text):
        problems.append(f"{gradle.where(literal.start())}: the Android app's version is written here; it must come from VERSION")

    xcconfig = Source("mobile/iOS/Config/Shared.xcconfig")
    package, lock = Source("relay/package.json"), Source("relay/package-lock.json")
    copies = [
        ("release version", version, [
            xcconfig.get(r"^MARKETING_VERSION[ \t]*=[ \t]*(\S*)[ \t]*$", "MARKETING_VERSION"),
            package.get(r'\A\{\n  "name": "[^"\n]*",\n  "version": "([^"\n]*)"', "its version"),
            lock.get(r'\A\{\n  "name": "[^"\n]*",\n  "version": "([^"\n]*)"', "its version"),
            lock.get(r'^  "packages": \{\n    "": \{\n      "name": "[^"\n]*",\n      "version": "([^"\n]*)"', 'packages[""].version'),
        ]),
        ("build number made from the release version", str(build), [
            xcconfig.get(r"^CURRENT_PROJECT_VERSION[ \t]*=[ \t]*(\S*)[ \t]*$", "CURRENT_PROJECT_VERSION"),
        ]),
    ]
    for what, value, found in copies:
        compared[0] += 1
        compared[1] += 1 + len(found)
        for there, copy in found:
            if copy != value:
                problems.append(f"{there}: {what}: {show(copy)} here, {show(value)} in {where} (release/set-version.sh writes every copy)")


def languages(where: str, codes: str | list[str], also: tuple[str, ...] = ()) -> tuple[str, list[str]]:
    """(where, the languages of these codes, a list or `a, b, c`): `zh-Hans`, `zh-rCN`, `zh-CN` and `zh` are one language."""
    codes = codes.split(",") if isinstance(codes, str) else codes
    found = {re.split(r"[-_]", code.strip().strip('"'))[0].lower() for code in codes if code.strip()}
    if not found:
        raise Unreadable(f"{where}: cannot read its languages")
    return where, sorted(found | set(also))


def android_strings(path: str) -> dict[tuple[str, str], ET.Element]:
    try:
        entries = {(e.tag, e.get("name") or ""): e for e in ET.fromstring(Source(path).text)}
    except ET.ParseError as error:
        raise Unreadable(f"{path}: cannot read it as XML ({error})") from None
    if not entries:
        raise Unreadable(f"{path}: it has no strings")
    return entries


def texts(node: object) -> list:
    """Every text under a String Catalog localization (a plural has one per variation)."""
    if not isinstance(node, dict):
        return []
    return [node["stringUnit"].get("value")] if "stringUnit" in node else [text for child in node.values() for text in texts(child)]


def check_languages() -> None:
    """The same languages on every surface, and no key without its text in one of them."""
    web, locales = Source(WEB + "i18n.ts"), Source(RES + "xml/locales_config.xml")
    surfaces = [languages(*web.get(r"^export const LANGS = \[([^\]]*)\] as const;", "LANGS")),
                languages(*Source(CONVEX + "lib/o11y/types.ts").get(r"^export const LANGS = \[([^\]]*)\] as const;", "LANGS")),
                languages(*Source("mobile/iOS/project.yml").get(r"CFBundleLocalizations: \[([^\]]*)\]", "CFBundleLocalizations")),
                # The phones tell the relay their language for the o11y pages; English is what they fall back to.
                languages(*Source(I_O11Y).get(r"(?s)enum O11yLanguage\b.*?for code in \[([^\]]*)\] where", "O11yLanguage's codes"), ("en",)),
                languages(*Source(K_O11Y).get(r"(?s)object O11yLanguage\b.*?listOf\(([^)]*)\)\.firstOrNull", "O11yLanguage's codes"), ("en",)),
                languages(locales.path, re.findall(r'android:name="([^"]+)"', locales.text))]

    # Web: a dictionary per language, each with English's keys (TypeScript's `Dict` says so too, at typecheck).
    names, keys = {}, {}
    for item in web.get(r"^export const DICTIONARIES[^=]*= \{([^}]*)\};", "DICTIONARIES")[1].split(","):
        code, _, constant = item.strip().rpartition(":")
        names[code.strip().strip('"') or constant.strip()] = constant.strip()
    surfaces.append(languages(web.path + " (DICTIONARIES)", list(names)))
    for code, constant in names.items():
        body = web.part(rf"^const {constant}(?:: Dict)? = \{{\n(.*?)^\}};", f"the {code} dictionary")
        keys[code] = {a or b for a, b in re.findall(r'^  (?:"([^"]+)"|(\w+)):', body.text, re.M)}
        if not keys[code] or "en" not in names:
            raise Unreadable(f"{web.path}: cannot read the keys of the {code} dictionary, or DICTIONARIES has no en")
    for code in names:
        for key in sorted(keys["en"] ^ keys[code]):
            has, lacks = ("en", code) if key in keys["en"] else (code, "en")
            problems.append(f"{web.path}: `{key}` is in the {has} dictionary and not in the {lacks} one")

    # The relay's o11y words: every entry has a text in each language but English, which is the key.
    words = Source(CONVEX + "lib/o11y/i18n.ts").part(r"^export const STRINGS[^=]*= \{\n(.*?)^\};", "STRINGS")
    entries = list(re.finditer(r'^  ("(?:[^"\\]|\\.)*"|\w+): \{\n(.*?)^  \},', words.text, re.M | re.S))
    if not entries:
        raise Unreadable(f"{words.path}: cannot read the entries of STRINGS")
    for entry in entries:
        for code in sorted(set(surfaces[1][1]) - {"en"} - set(re.findall(r"^    (\w+):", entry.group(2), re.M))):
            problems.append(f"{words.where(entry.start(1))}: {entry.group(1)} has no {code} text")

    # iOS: every key of a String Catalog has a text in each language (unless marked shouldTranslate: false).
    for name in ("Localizable", "InfoPlist"):
        catalog = Source(IOS + f"Resources/{name}.xcstrings")
        try:
            data = json.loads(catalog.text)
            strings, origin = data["strings"], data["sourceLanguage"]
        except (ValueError, KeyError) as error:
            raise Unreadable(f"{catalog.path}: cannot read it as a String Catalog ({error})") from None
        codes = {origin} | {code for entry in strings.values() for code in entry.get("localizations", {})}
        if not strings or len(codes) < 2:
            raise Unreadable(f"{catalog.path}: it has no translated strings")
        surfaces.append(languages(catalog.path, sorted(codes)))
        for key, entry in strings.items():
            for code in sorted(codes - {origin}) if entry.get("shouldTranslate") is not False else []:
                found = texts(entry.get("localizations", {}).get(code))
                if not found or not all(found):
                    at = catalog.text.find(f"\n    {json.dumps(key, ensure_ascii=False)} : ")
                    problems.append(f"{catalog.where(at + 1) if at >= 0 else catalog.path}: {show(key)} has no {code} text")

    # Android: every values-*/strings.xml has exactly the translatable keys of values/strings.xml.
    wanted = {key for key, element in android_strings(RES + "values/strings.xml").items() if element.get("translatable") != "false"}
    folders = sorted(p.parent.name for p in (ROOT / RES).glob("values-*/strings.xml"))
    surfaces.append(languages(RES + "values*/strings.xml", [folder.split("-", 1)[1] for folder in folders], ("en",)))
    for folder in folders:
        for tag, key in sorted(wanted ^ set(android_strings(f"{RES}{folder}/strings.xml"))):
            why = "is missing: values/strings.xml has it" if (tag, key) in wanted else "is not a translatable string of values/strings.xml"
            problems.append(f"{RES}{folder}/strings.xml: {tag} `{key}` {why}")
    same("languages", surfaces)


def check_themes() -> None:
    """Session themes: ids, order, emoji, English names and colours on the web, iOS and Android."""
    def record(where: str, ident: str | None, name: str | None, emoji: str | None, variants: list[str]) -> dict:
        if ident is None or name is None or emoji is None or len(variants) not in (0, 2):
            raise Unreadable(f"{where}: cannot read this session theme (id, name, emoji, and light and dark colours or neither)")
        light, dark = [colours(v, where, f"the colours of session theme {ident}", 7) for v in variants] or (None, None)
        return {"id": ident, "where": where, "English name": name, "emoji": emoji, "light colours": light, "dark colours": dark}

    def constant(path: str, pattern: str, token: str | None) -> str | None:
        """`"classic"`, or a constant the file declares."""
        if token is None or token.startswith('"'):
            return token and token.strip('"')
        return Source(path).get(pattern.format(token), f"the theme id `{token}`")[1]

    def keyed(text: str, where: str, path: str, pattern: str) -> dict:
        """`id: …, name: "…", emoji: "…", light: v(…), dark: v(…)` (TypeScript and Swift)."""
        def field(regex: str) -> str | None:
            return (re.search(regex, text) or [None, None])[1]
        variants = [v for v in (field(r"\blight:\s*v\(([^)]*)\)"), field(r"\bdark:\s*v\(([^)]*)\)")) if v is not None]
        ident = constant(path, pattern, field(r'\bid:\s*("[^"]*"|\w+)'))
        return record(where, ident, field(r'\bname:\s*"([^"]*)"'), field(r'\bemoji:\s*"([^"]*)"'), variants)

    def slices(body: Source, pattern: str) -> list[tuple[re.Match, str]]:
        starts = list(re.finditer(pattern, body.text, re.M))
        if not starts:
            raise Unreadable(f"{body.path}: cannot read the entries of its session theme list")
        return [(m, body.text[m.start():n.start() if n else len(body.text)]) for m, n in zip(starts, starts[1:] + [None])]

    english = Source(WEB + "i18n.ts").part(r"^const en = \{\n(.*?)^\};", "the en dictionary")
    body = Source(W_THEMES).part(r"^export const THEMES[^=]*= \[\n(.*?)^\];", "THEMES")
    web = [keyed(text, body.where(m.start()), W_THEMES, r'^export const {} = "([^"]*)";') for m, text in slices(body, r"\bid:")]
    for theme in web:  # its `name` is a key of the web's dictionary
        key = re.escape(theme["English name"])
        theme["English name"] = english.get(rf'^  {key}: "([^"]*)",$', f"the en text of `{key}`")[1]

    body, ios = Source(I_THEMES).part(r"static let all: \[SessionTheme\] = \[\n(.*?)^    \]", "SessionTheme.all"), []
    for m, text in slices(body, r"SessionTheme\(|^[ \t]*(\w+),[ \t]*$"):
        if m.group(1):  # `none,`: declared on a line of its own
            text = Source(I_THEMES).get(rf"static let {m.group(1)} = SessionTheme\(([^\n]*)\)$", f"SessionTheme.{m.group(1)}")[1]
        ios.append(keyed(text, body.where(m.start()), I_THEMES, r'static let {} = "([^"]*)"'))

    body, android = Source(K_THEMES).part(r"val all: List<SessionThemeSpec> = listOf\(\n(.*?)^    \)", "SessionThemes.all"), []
    strings = android_strings(RES + "values/strings.xml")
    for m, text in slices(body, r"SessionThemeSpec\("):
        head = re.match(r'SessionThemeSpec\(\s*("[^"]*"|\w+),\s*R\.string\.(\w+),\s*"([^"]*)"', text) or [None] * 4
        name = strings.get(("string", head[2] or ""))
        android.append(record(body.where(m.start()), constant(K_THEMES, r'const val {} = "([^"]*)"', head[1]),
                              None if name is None else name.text, head[3], re.findall(r"\bv\(([^)]*)\)", text)))

    platforms = [(W_THEMES, web), (I_THEMES, ios), (K_THEMES, android)]
    for path, themes in platforms:
        if not any(theme["light colours"] for theme in themes):
            raise Unreadable(f"{path}: no session theme has colours this script can read")
    same("session theme ids and their order", [(path, [theme["id"] for theme in themes]) for path, themes in platforms])
    for ident in [theme["id"] for theme in web]:
        for field in ("English name", "emoji", "light colours", "dark colours"):  # colours: the gradient's four, out, outText, outMeta
            copies = [(theme["where"], theme[field]) for _, themes in platforms for theme in themes if theme["id"] == ident]
            if len(copies) > 1:
                same(f"{field} of session theme {ident}", copies)


def check_tables() -> None:
    """NUMBERS, LISTS and TEXTS: each row read from every file it names. An unreadable value fails its own row only."""
    def read_number(src: Source, what: str, name: str, factor: float = 1) -> tuple[str, object]:
        if "(" in name:
            where, raw = src.get(name, what)
        else:
            found = list(re.finditer(DECLARATION.format(name), src.text, re.M))
            if len(found) != 1:
                raise Unreadable(f"{src.path}: cannot read {what}: it declares `{name}` {len(found)} times, not once")
            where, raw = src.where(found[0].start(1)), found[0].group(1)
        return where, number(raw, where, what, factor)

    def read_list(src: Source, what: str, pattern: str, start: int | None = None) -> tuple[str, object]:
        where, raw = src.get(pattern, what)
        plain = not re.search(r'"#|0x', raw)
        values = [number(token, where, what) for token in re.findall(r"\d+(?:\.\d+)?", raw)] if plain else colours(raw, where, what)
        if not values:
            raise Unreadable(f"{where}: cannot read {what} from `{raw}`")
        return where, values if start is None else values[start::2]

    def read_text(src: Source, what: str, pattern: str) -> tuple[str, object]:
        where, raw = src.get(pattern, what)
        found = sorted(re.findall(r'"([^"]*)"', raw)) if '"' in raw else raw
        if not found or not all(found):
            raise Unreadable(f"{where}: cannot read {what} from `{raw}`")
        return where, found

    for table, read in ((NUMBERS, read_number), (LISTS, read_list), (TEXTS, read_text)):
        for what, places in table.items():
            try:
                same(what, [read(Source(path), what, *(spec if isinstance(spec, tuple) else (spec,)))
                            for path, spec in places.items()])
            except Unreadable as error:
                problems.append(str(error))


def check_copies() -> None:
    """Fixtures kept as the same file in two places, and the showcase's third copy inside a Swift string."""
    def digest(data: bytes) -> str:
        return f"{len(data)} bytes, sha256 {hashlib.sha256(data).hexdigest()[:12]}"

    def file(path: str) -> tuple[str, str]:
        if not (ROOT / path).is_file():
            raise Unreadable(f"{path}: the file is not there")
        return path, digest((ROOT / path).read_bytes())

    for what, first, second in COPIES:
        same(what, [file(first), file(second)])
    where, text = Source(IOS + "Engine/Demo/DemoShowcase.swift").get(r'(?s)markdownShowcase = #"""\n(.*?)\n"""#', "markdownShowcase")
    same("the Markdown showcase, in Swift", [file(SHOWCASE), (where, digest((text + "\n").encode()))])


def main() -> int:
    stopped = False
    for check in (check_versions, check_builds, check_languages, check_themes, check_tables, check_copies):
        try:
            check()
        except Unreadable as error:
            stopped = True
            problems.append(f"{error} (the rest of {check.__name__} did not run)")
    for what in sorted(set(ALLOWED) - used) if not stopped else []:
        problems.append(f".github/scripts/check-parity.py: ALLOWED lists \"{what}\", but {ALLOWED[what][0]} does not differ that way "
                        "(any more): remove or correct the entry")
    for problem in problems:
        print(problem)
    if problems:
        print(f"\n{len(problems)} finding(s). Make the copies the same, or list a difference that is meant in ALLOWED "
              "(.github/scripts/check-parity.py) with its reason.")
        return 1
    print(f"{compared[0]} shared values (the release version, relay URLs, languages and their keys, session themes, limits, timers, "
          f"colours, stored keys, fixtures) are the same in all {compared[1]} copies on the web, the relay, the bridge, iOS and Android; "
          f"{len(used)} listed difference(s).")
    return 0


if __name__ == "__main__":
    sys.exit(main())
