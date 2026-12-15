#!/usr/bin/env python3
"""Tests of check-parity.py: `python3 .github/scripts/test_check_parity.py`.

Unit tests cover how values are read (numbers in their several spellings, colours, language codes)
and how copies are compared, ALLOWED included. Component tests run the table, build and fixture
checks on small made-up trees, one per way a copy can drift or become unreadable. End to end, the
script runs as a program on a copy of the files it reads, once as they are and once with one value
changed, and must report that change and nothing else new.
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
spec = importlib.util.spec_from_file_location("check_parity", HERE / "check-parity.py")
cp = importlib.util.module_from_spec(spec)
spec.loader.exec_module(cp)

GIT_ENV = {**os.environ, "GIT_CONFIG_GLOBAL": os.devnull, "GIT_CONFIG_NOSYSTEM": "1", "PYTHONDONTWRITEBYTECODE": "1"}


# ---------------------------------------------------------------------------------------------
# Unit
# ---------------------------------------------------------------------------------------------


class Numbers(unittest.TestCase):
    def test_spellings(self):
        for raw, factor, value in (("20 * 1024 * 1024", 1, 20971520), ("20L * 1024", 1, 20480), ("200_000", 1, 200000),
                                   ("0.85", 1, 0.85), ("0.85f", 1, 0.85), ("260.dp", 1, 260), (".seconds(15)", 1, 15000),
                                   (".milliseconds(250)", 1, 250), ("0x811C9DC5", 1, 2166136261), ("2_166_136_261u", 1, 2166136261),
                                   ("85", cp.PERCENT, 0.85), ("15", cp.SECONDS, 15000), ("1.5", cp.SECONDS, 1500)):
            with self.subTest(raw=raw):
                found = cp.number(raw, "a.ts:1", "x", factor)
                self.assertEqual(found, value)
                self.assertIs(type(found), type(value), "whole numbers compare as ints")

    def test_anything_else_is_unreadable(self):
        for raw in ("computeMax()", "MAX * 2", "1e3", ""):
            with self.subTest(raw=raw), self.assertRaises(cp.Unreadable) as raised:
                cp.number(raw, "a.ts:3", "the limit")
            self.assertEqual(str(raised.exception), f"a.ts:3: cannot read the limit from `{raw}`")


class Colours(unittest.TestCase):
    def test_each_platforms_spelling_reads_as_one(self):
        self.assertEqual(cp.colours('["#6fb9f0", "#E0A050"]', "a.ts:1", "c"), ["#6FB9F0", "#E0A050"])
        self.assertEqual(cp.colours("(0x6FB9F0, 0x112233)", "A.swift:1", "c"), ["#6FB9F0", "#112233"])
        self.assertEqual(cp.colours("listOf(0xFF6FB9F0, 0xff112233)", "A.kt:1", "c"), ["#6FB9F0", "#112233"])

    def test_what_is_refused(self):
        cases = [("nothing", "A.swift:1", 0, "0 colours in `nothing`"),
                 ('"#111111", "#222222"', "a.ts:1", 3, "2 colours in"),
                 ("0x806FB9F0", "A.kt:2", 0, "(an opaque colour is expected)"),
                 ("0x6FB9F0", "A.kt:2", 0, "(an opaque colour is expected)"),
                 ('"#FFF"', "a.ts:1", 0, "an opaque colour is expected")]
        for text, where, count, message in cases:
            with self.subTest(text=text), self.assertRaises(cp.Unreadable) as raised:
                cp.colours(text, where, "the palette", count)
            self.assertIn(message, str(raised.exception))
            self.assertTrue(str(raised.exception).startswith(f"{where}: cannot read the palette"))


class Languages(unittest.TestCase):
    def test_codes_of_one_language_are_one(self):
        self.assertEqual(cp.languages("x", '"en", "zh-Hans", "ja"'), ("x", ["en", "ja", "zh"]))
        self.assertEqual(cp.languages("x", ["zh-rCN", "zh_CN", "de"], ("en",)), ("x", ["de", "en", "zh"]))

    def test_none_is_unreadable(self):
        with self.assertRaises(cp.Unreadable):
            cp.languages("x", " , ")

    def test_texts_of_a_catalog_entry(self):
        plural = {"variations": {"plural": {"one": {"stringUnit": {"value": "1 Datei"}}, "other": {"stringUnit": {"value": ""}}}}}
        self.assertEqual(cp.texts(plural), ["1 Datei", ""])
        self.assertEqual(cp.texts(None), [])


class Sources(unittest.TestCase):
    def test_a_part_remembers_its_lines(self):
        src = cp.Source("f.swift", "one\nenum A {\n  let x = 1\n  let y = 2\n}\n")
        part = src.part(r"enum A \{\n(.*?)^\}", "A")
        self.assertEqual(part.get(r"let y = (\d)", "y"), ("f.swift:4", "2"))
        self.assertEqual(src.where(0), "f.swift:1")
        with self.assertRaises(cp.Unreadable) as raised:
            part.find(r"let z", "z")
        self.assertEqual(str(raised.exception), "f.swift: cannot read z")

    def test_a_missing_file(self):
        with mock.patch.object(cp, "ROOT", pathlib.Path(tempfile.gettempdir()) / "no-such-checkout"), self.assertRaises(cp.Unreadable) as raised:
            cp.Source("a/b.ts")
        self.assertEqual(str(raised.exception), "a/b.ts: the file is not there")


class Findings(unittest.TestCase):
    """same(): the value most copies have wins, and ALLOWED excuses exactly one file's one value."""

    def setUp(self):
        for name, value in (("problems", []), ("used", set()), ("compared", [0, 0]), ("ALLOWED", {})):
            patcher = mock.patch.object(cp, name, value)
            patcher.start()
            self.addCleanup(patcher.stop)

    def test_the_odd_one_out_is_named(self):
        cp.same("limit", [("a.ts:1", 10), ("b.swift:2", 12), ("c.kt:3", 10)])
        self.assertEqual(cp.problems, ["b.swift:2: limit: 12 here, 10 in a.ts:1"])
        self.assertEqual(cp.compared, [1, 3])

    def test_on_a_tie_the_first_copy_is_right(self):
        cp.same("key", [("a.ts:1", "x"), ("b.kt:1", "y")])
        self.assertEqual(cp.problems, ['b.kt:1: key: "y" here, "x" in a.ts:1'])

    def test_lists_and_missing_values(self):
        cp.same("langs", [("a", ["de", "en"]), ("b", ["de", "en"]), ("c", None)])
        self.assertEqual(cp.problems, ['c: langs: nothing here, ["de", "en"] in a'])

    def test_an_allowed_difference(self):
        cp.ALLOWED["emoji"] = ("b.kt", "✕", "why")
        cp.same("emoji", [("a.ts:1", ""), ("b.kt:9", "✕"), ("c.swift:4", "")])
        self.assertEqual((cp.problems, cp.used), ([], {"emoji"}))

    def test_an_allowed_value_in_another_file_is_still_a_difference(self):
        cp.ALLOWED["emoji"] = ("b.kt", "✕", "why")
        cp.same("emoji", [("a.ts:1", "✕"), ("b.kt:9", ""), ("c.swift:4", "")])
        self.assertEqual(cp.problems, ['a.ts:1: emoji: "✕" here, "" in b.kt:9'])
        self.assertEqual(cp.used, set())

    def test_an_allowed_entry_that_no_longer_differs_is_not_used(self):
        cp.ALLOWED["emoji"] = ("b.kt", "✕", "why")
        cp.same("emoji", [("a.ts:1", "✕"), ("b.kt:9", "✕")])
        self.assertEqual((cp.problems, cp.used), ([], set()))

    def test_declarations_in_each_language(self):
        lines = {"export const MAX_ITEMS = 10;": "10", "static let maxItems: Int = 10 // ten": "10",
                 "const val MAX_ITEMS = 10L": "10L", "pub const MAX_ITEMS: usize = 10;": "10", "let MAX_ITEMS = 0x0A,": "0x0A",
                 "private val MAX_ITEMS = 260.dp": "260.dp"}
        for line, value in lines.items():
            with self.subTest(line=line):
                found = cp.re.search(cp.DECLARATION.format("MAX_ITEMS" if "MAX" in line else "maxItems"), line, cp.re.M)
                self.assertIsNotNone(found)
                self.assertEqual(found.group(1), value)
        self.assertIsNone(cp.re.search(cp.DECLARATION.format("MAX"), "const MAX_ITEMS = 10;", cp.re.M), "whole names only")


# ---------------------------------------------------------------------------------------------
# Component: the checks on made-up trees
# ---------------------------------------------------------------------------------------------


class Tree(unittest.TestCase):
    """Base: ROOT is an empty temp folder and every table is empty."""

    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = pathlib.Path(tmp.name)
        for name, value in (("ROOT", self.root), ("problems", []), ("used", set()), ("compared", [0, 0]), ("ALLOWED", {}),
                            ("NUMBERS", {}), ("LISTS", {}), ("TEXTS", {}), ("COPIES", [])):
            patcher = mock.patch.object(cp, name, value)
            patcher.start()
            self.addCleanup(patcher.stop)

    def write(self, path: str, text: str) -> None:
        (self.root / path).parent.mkdir(parents=True, exist_ok=True)
        (self.root / path).write_text(text, encoding="utf-8")

    def edit(self, path: str, old: str, new: str) -> None:
        text = (self.root / path).read_text(encoding="utf-8")
        self.assertIn(old, text)
        self.write(path, text.replace(old, new, 1))

    def line(self, path: str, needle: str) -> str:
        text = (self.root / path).read_text(encoding="utf-8")
        self.assertIn(needle, text)
        return f"{path}:{text[:text.index(needle)].count(chr(10)) + 1}"


WEB_TS = """\
export const MAX_ITEMS = 10;
export const MAX_BYTES = 20 * 1024 * 1024;
export const QUALITY = 85;
export const WAIT_MS = 15_000;
export const COLORS = ["#6FB9F0", "#E0A050"];
export const STEPS = [1, 2.5, 4];
export const TYPES = ["image/png", "image/jpeg"];
export const SETTINGS = { key: "crok.selected" };
"""
IOS_SWIFT = """\
enum Limits {
    static let maxItems = 10
    static let maxBytes: Int = 20 * 1024 * 1024 // twenty megabytes
    static let quality = 85
    static let wait: Duration = .seconds(15)
    static let slots: [(UInt32, UInt32)] = [
        (0x6FB9F0, 0x112233),
        (0xE0A050, 0x445566),
    ]
    static let types = ["image/jpeg", "image/png"]
    static let key = "crok.selected"
}
"""
ANDROID_KT = """\
object Limits {
    const val MAX_ITEMS = 10
    const val MAX_BYTES = 20L * 1024 * 1024
    const val QUALITY = 0.85f
    const val WAIT_SECONDS = 15
    val light = listOf(0xFF6FB9F0, 0xFFE0A050)
    val steps = listOf(1f, 2.5f, 4f)
}
"""
TABLES = {
    "NUMBERS": {"items": {"web/limits.ts": "MAX_ITEMS", "ios/Limits.swift": "maxItems", "android/Limits.kt": "MAX_ITEMS"},
                "bytes": {"web/limits.ts": "MAX_BYTES", "ios/Limits.swift": "maxBytes", "android/Limits.kt": "MAX_BYTES"},
                "quality": {"web/limits.ts": ("QUALITY", cp.PERCENT), "ios/Limits.swift": ("quality", cp.PERCENT), "android/Limits.kt": "QUALITY"},
                "wait": {"web/limits.ts": "WAIT_MS", "ios/Limits.swift": "wait", "android/Limits.kt": ("WAIT_SECONDS", cp.SECONDS)}},
    "LISTS": {"light colours": {"web/limits.ts": r"COLORS = \[([^\]]*)\]", "ios/Limits.swift": (cp.SLOTS, 0),
                                "android/Limits.kt": r"val light = listOf\(([^)]*)\)"},
              "steps": {"web/limits.ts": r"STEPS = \[([^\]]*)\]", "android/Limits.kt": r"val steps = listOf\(([^)]*)\)"}},
    "TEXTS": {"image types": {"web/limits.ts": r"TYPES = \[([^\]]*)\]", "ios/Limits.swift": r"static let types = \[([^\]]*)\]"},
              "stored key": {"web/limits.ts": r'key: "([^"]*)"', "ios/Limits.swift": r'static let key = "([^"]*)"'}},
}


class Tables(Tree):
    def setUp(self):
        super().setUp()
        for name, table in TABLES.items():
            getattr(cp, name).update(table)
        self.write("web/limits.ts", WEB_TS)
        self.write("ios/Limits.swift", IOS_SWIFT)
        self.write("android/Limits.kt", ANDROID_KT)

    def test_the_same_values_pass(self):
        cp.check_tables()
        self.assertEqual(cp.problems, [])
        self.assertEqual(cp.compared, [8, 21])

    def test_a_different_number_names_both_places(self):
        self.edit("ios/Limits.swift", "maxItems = 10", "maxItems = 12")
        cp.check_tables()
        self.assertEqual(cp.problems, [f"{self.line('ios/Limits.swift', 'maxItems')}: items: 12 here, 10 in {self.line('web/limits.ts', 'MAX_ITEMS')}"])

    def test_units_are_converted_before_comparing(self):
        self.edit("android/Limits.kt", "WAIT_SECONDS = 15", "WAIT_SECONDS = 16")
        self.edit("android/Limits.kt", "QUALITY = 0.85f", "QUALITY = 0.8f")
        cp.check_tables()
        self.assertEqual(cp.problems, [f"{self.line('android/Limits.kt', 'QUALITY')}: quality: 0.8 here, 0.85 in {self.line('web/limits.ts', 'QUALITY')}",
                                       f"{self.line('android/Limits.kt', 'WAIT_SECONDS')}: wait: 16000 here, 15000 in {self.line('web/limits.ts', 'WAIT_MS')}"])

    def test_an_unreadable_value_fails_its_own_row_only(self):
        self.edit("android/Limits.kt", "MAX_ITEMS = 10", "MAX_ITEMS = computeMax()")
        self.edit("web/limits.ts", "export const MAX_BYTES", "export const MAX_BYTES_OLD")
        self.edit("ios/Limits.swift", "static let quality = 85", "static let quality = 85\n    static let quality = 90")
        cp.check_tables()
        self.assertEqual(cp.problems, [
            f"{self.line('android/Limits.kt', 'MAX_ITEMS')}: cannot read items from `computeMax()`",
            "web/limits.ts: cannot read bytes: it declares `MAX_BYTES` 0 times, not once",
            "ios/Limits.swift: cannot read quality: it declares `quality` 2 times, not once"])
        self.assertEqual(cp.compared[0], 5, "the other rows are still compared")

    def test_a_missing_file(self):
        (self.root / "android/Limits.kt").unlink()
        cp.check_tables()
        self.assertEqual(cp.problems, ["android/Limits.kt: the file is not there"] * 6)

    def test_colour_lists(self):
        self.edit("android/Limits.kt", "0xFFE0A050", "0xFFE0A051")
        cp.check_tables()
        self.assertEqual(cp.problems, [f"{self.line('android/Limits.kt', 'val light')}: light colours: [\"#6FB9F0\", \"#E0A051\"] here, "
                                       f"[\"#6FB9F0\", \"#E0A050\"] in {self.line('web/limits.ts', 'COLORS')}"])

    def test_every_second_value_of_light_and_dark_pairs(self):
        cp.LISTS["dark colours"] = {"ios/Limits.swift": (cp.SLOTS, 1), "android/Limits.kt": r"val dark = listOf\(([^)]*)\)"}
        self.write("android/Limits.kt", ANDROID_KT.replace("}\n", "    val dark = listOf(0xFF112233, 0xFF445567)\n}\n"))
        cp.check_tables()
        self.assertEqual(len(cp.problems), 1)
        self.assertIn(': dark colours: ["#112233", "#445567"] here, ["#112233", "#445566"] in ios/Limits.swift:', cp.problems[0])

    def test_number_lists_and_texts(self):
        self.edit("android/Limits.kt", "2.5f", "3f")
        self.edit("ios/Limits.swift", '"image/jpeg", ', "")
        self.edit("ios/Limits.swift", 'key = "crok.selected"', 'key = ""')
        cp.check_tables()
        self.assertEqual(cp.problems, [
            f"{self.line('android/Limits.kt', 'val steps')}: steps: [1, 3, 4] here, [1, 2.5, 4] in {self.line('web/limits.ts', 'STEPS')}",
            f"{self.line('ios/Limits.swift', 'static let types')}: image types: [\"image/png\"] here, "
            f"[\"image/jpeg\", \"image/png\"] in {self.line('web/limits.ts', 'TYPES')}",
            f"{self.line('ios/Limits.swift', 'static let key')}: cannot read stored key from ``"])

    def test_a_pattern_that_finds_nothing(self):
        self.edit("web/limits.ts", "export const TYPES", "export const UPLOAD_TYPES")
        cp.check_tables()
        self.assertEqual(cp.problems, [], "UPLOAD_TYPES still contains `TYPES = [`")
        self.edit("web/limits.ts", "UPLOAD_TYPES = [", "UPLOAD_TYPES: string[] = [")
        cp.check_tables()
        self.assertEqual(cp.problems, ["web/limits.ts: cannot read image types"])


GRADLE = """\
val environments = rootProject.layout.projectDirectory.dir("../../relay/environments")
fun relayUrlFor(name: String) = environments.file("$name.env").asFile.readLines().first { it.startsWith("CONVEX_URL=") }
android {
    buildTypes {
        debug {
            buildConfigField("String", "RELAY_URL", "\\"${relayUrlFor("dev")}\\"")
            buildConfigField("boolean", "O11Y_TAB", "true")
        }
        release {
            buildConfigField("String", "RELAY_URL", "\\"${relayUrlFor("prod")}\\"")
            buildConfigField("boolean", "O11Y_TAB", "false")
        }
    }
}
"""
GRADLE_PATH = "mobile/Android/app/build.gradle.kts"


class Builds(Tree):
    def setUp(self):
        super().setUp()
        self.write(GRADLE_PATH, GRADLE)
        self.write("mobile/iOS/Config/Debug.xcconfig", "// The relay\nCROK_RELAY_URL = https:/$()/dev-relay.convex.cloud\nCROK_O11Y_TAB = YES\n")
        self.write("mobile/iOS/Config/Release.xcconfig", "// The relay\nCROK_RELAY_URL = https:/$()/prod-relay.convex.cloud\nCROK_O11Y_TAB = NO\n")
        self.write("relay/environments/dev.env", "CONVEX_URL=https://dev-relay.convex.cloud/\n")
        self.write("relay/environments/prod.env", "# production\nCONVEX_URL=https://prod-relay.convex.cloud\n")

    def test_matching_builds_pass(self):
        cp.check_builds()
        self.assertEqual((cp.problems, cp.compared), ([], [6, 12]))

    def test_a_release_build_on_the_dev_relay(self):
        self.edit("mobile/iOS/Config/Release.xcconfig", "prod-relay", "dev-relay")
        cp.check_builds()
        self.assertEqual(cp.problems, ['mobile/iOS/Config/Release.xcconfig:2: relay URL of Release builds: "https://dev-relay.convex.cloud" here, '
                                       '"https://prod-relay.convex.cloud" in relay/environments/prod.env:2'])

    def test_an_android_build_type_on_the_other_environment(self):
        self.edit(GRADLE_PATH, 'relayUrlFor("prod")', 'relayUrlFor("dev")')
        cp.check_builds()
        self.assertEqual(cp.problems, [f'{GRADLE_PATH}:10: relay environment of Release builds: "dev" here, "prod" in relay/environments/prod.env'])

    def test_the_o11y_tab_differs(self):
        self.edit("mobile/iOS/Config/Debug.xcconfig", "YES", "NO")
        cp.check_builds()
        self.assertEqual(cp.problems, [f"{GRADLE_PATH}:7: o11y tab in Debug builds: true here, false in mobile/iOS/Config/Debug.xcconfig:3"])

    def test_what_stops_the_check(self):
        cases = [("mobile/iOS/Config/Debug.xcconfig", "https:/$()/", "https://", "CROK_RELAY_URL is `https://dev-relay.convex.cloud`, not written as https:/$()/host"),
                 (GRADLE_PATH, 'dir("../../relay/environments")', 'dir("config")', "where it reads relay/environments"),
                 (GRADLE_PATH, "        release {", "        staging {", "cannot read the release build type"),
                 ("relay/environments/prod.env", "CONVEX_URL=", "CONVEX=", "relay/environments/prod.env: cannot read CONVEX_URL"),
                 ("mobile/iOS/Config/Release.xcconfig", "CROK_O11Y_TAB = NO", "CROK_O11Y_TAB = maybe", "cannot read CROK_O11Y_TAB")]
        for path, old, new, message in cases:
            with self.subTest(message=message):
                self.setUp()
                self.edit(path, old, new)
                with self.assertRaises(cp.Unreadable) as raised:
                    cp.check_builds()
                self.assertIn(message, str(raised.exception))


SHARED_XCCONFIG = """\
// Settings shared by every configuration.
MARKETING_VERSION = 2.2.2
CURRENT_PROJECT_VERSION = 20202
"""
PACKAGE_JSON = '{\n  "name": "crok-relay",\n  "version": "2.2.2",\n  "private": true\n}\n'
PACKAGE_LOCK = """\
{
  "name": "crok-relay",
  "version": "2.2.2",
  "lockfileVersion": 3,
  "requires": true,
  "packages": {
    "": {
      "name": "crok-relay",
      "version": "2.2.2",
      "dependencies": {}
    },
    "node_modules/next": {
      "version": "16.0.0"
    }
  }
}
"""
VERSION_GRADLE = """\
val repositoryVersion = providers.fileContents(rootProject.layout.projectDirectory.file("../../VERSION")).asText.get().trim()
android {
    defaultConfig {
        versionCode = appVersionCode
        versionName = appVersionName
    }
}
"""
XCCONFIG_PATH = "mobile/iOS/Config/Shared.xcconfig"


def write_versions(tree: Tree) -> None:
    """The files check_versions reads, all at 2.2.2."""
    tree.write("VERSION", "2.2.2\n")
    tree.write(XCCONFIG_PATH, SHARED_XCCONFIG)
    tree.write("relay/package.json", PACKAGE_JSON)
    tree.write("relay/package-lock.json", PACKAGE_LOCK)
    tree.write(GRADLE_PATH, VERSION_GRADLE)


class Versions(Tree):
    """VERSION is the release number; the iOS xcconfig and the web app's package files keep copies of it, and Android
    must read it rather than keep one."""

    def setUp(self):
        super().setUp()
        write_versions(self)

    def test_matching_copies_pass(self):
        cp.check_versions()
        self.assertEqual((cp.problems, cp.compared), ([], [2, 7]))

    def test_a_bump_of_version_alone_names_every_copy_and_version_stays_right(self):
        self.write("VERSION", "2.3.0\n")
        cp.check_versions()
        hint = "in VERSION:1 (release/set-version.sh writes every copy)"
        self.assertEqual(cp.problems, [
            f'{XCCONFIG_PATH}:2: release version: "2.2.2" here, "2.3.0" {hint}',
            f'relay/package.json:3: release version: "2.2.2" here, "2.3.0" {hint}',
            f'relay/package-lock.json:3: release version: "2.2.2" here, "2.3.0" {hint}',
            f'relay/package-lock.json:9: release version: "2.2.2" here, "2.3.0" {hint}',
            f'{XCCONFIG_PATH}:3: build number made from the release version: "20202" here, "20300" {hint}'])

    def test_a_build_number_that_does_not_follow(self):
        self.write("VERSION", "2.10.3\n")
        self.edit(XCCONFIG_PATH, "2.2.2", "2.10.3")
        self.edit("relay/package.json", "2.2.2", "2.10.3")
        self.write("relay/package-lock.json", PACKAGE_LOCK.replace('"2.2.2"', '"2.10.3"'))
        cp.check_versions()
        self.assertEqual(cp.problems, [f'{XCCONFIG_PATH}:3: build number made from the release version: "20202" here, "21003" in VERSION:1 '
                                       "(release/set-version.sh writes every copy)"])

    def test_a_dependency_version_is_not_the_package_version(self):
        self.write("relay/package-lock.json", PACKAGE_LOCK.replace('"16.0.0"', '"2.2.2"').replace('"2.2.2",\n      "dependencies"', '"1.0.0",\n      "dependencies"'))
        cp.check_versions()
        self.assertEqual(cp.problems, ['relay/package-lock.json:9: release version: "1.0.0" here, "2.2.2" in VERSION:1 '
                                       "(release/set-version.sh writes every copy)"])

    def test_an_android_version_written_in_the_build_file(self):
        self.edit(GRADLE_PATH, "versionName = appVersionName", 'versionName = "1.0"')
        self.edit(GRADLE_PATH, "versionCode = appVersionCode", "versionCode = 1")
        cp.check_versions()
        self.assertEqual(cp.problems, [f"{GRADLE_PATH}:4: the Android app's version is written here; it must come from VERSION",
                                       f"{GRADLE_PATH}:5: the Android app's version is written here; it must come from VERSION"])

    def test_what_stops_the_check(self):
        cases = [("VERSION", "2.2.2", "2.2", "VERSION:1: VERSION is `2.2`, not MAJOR.MINOR.PATCH"),
                 ("VERSION", "2.2.2", "2.100.0", "VERSION is `2.100.0`"),
                 ("VERSION", "2.2.2\n", "", "VERSION: cannot read the release version"),
                 (GRADLE_PATH, 'file("../../VERSION")', 'file("version.txt")', "where it reads VERSION"),
                 (XCCONFIG_PATH, "MARKETING_VERSION", "VERSION", "cannot read MARKETING_VERSION"),
                 ("relay/package.json", '  "version"', '  "private": false,\n  "version"', "relay/package.json: cannot read its version"),
                 ("relay/package-lock.json", '    "": {', '    "root": {', 'cannot read packages[""].version')]
        for path, old, new, message in cases:
            with self.subTest(message=message):
                self.setUp()
                self.edit(path, old, new)
                with self.assertRaises(cp.Unreadable) as raised:
                    cp.check_versions()
                self.assertIn(message, str(raised.exception))
        self.setUp()
        (self.root / XCCONFIG_PATH).unlink()
        with self.assertRaises(cp.Unreadable) as raised:
            cp.check_versions()
        self.assertEqual(str(raised.exception), f"{XCCONFIG_PATH}: the file is not there")


class SetVersion(Tree):
    """release/set-version.sh, run as a program on the made-up tree: it writes exactly what check_versions reads."""

    def setUp(self):
        super().setUp()
        write_versions(self)
        script = self.root / "release/set-version.sh"
        script.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(HERE.parent.parent / "release/set-version.sh", script)

    def run_script(self, *args: str) -> subprocess.CompletedProcess:
        return subprocess.run(["bash", str(self.root / "release/set-version.sh"), *args], capture_output=True, text=True,
                              env=GIT_ENV, timeout=60)

    def test_a_bump_writes_every_copy(self):
        before = (self.root / "relay/package-lock.json").read_text(encoding="utf-8")
        proc = self.run_script("2.3.10")
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertEqual(proc.stdout.splitlines()[-1], "Crok 2.3.10 (build number 20310) in VERSION and every copy.")
        self.assertEqual((self.root / "VERSION").read_text(encoding="utf-8"), "2.3.10\n")
        self.assertIn("MARKETING_VERSION = 2.3.10\nCURRENT_PROJECT_VERSION = 20310\n", (self.root / XCCONFIG_PATH).read_text(encoding="utf-8"))
        after = (self.root / "relay/package-lock.json").read_text(encoding="utf-8")
        self.assertEqual(after, before.replace('"version": "2.2.2"', '"version": "2.3.10"'), "only the package's own two versions change")
        self.assertIn('"version": "16.0.0"', after)
        cp.check_versions()
        self.assertEqual(cp.problems, [])

    def test_without_an_argument_the_copies_follow_version(self):
        self.write("VERSION", "v3.0.1\n")
        self.assertNotEqual(self.run_script().returncode, 0, "a v prefix in the file is not a release number")
        self.write("VERSION", "3.0.1\n")
        proc = self.run_script()
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertIn("VERSION: already 3.0.1", proc.stdout)
        self.assertIn("relay/package.json: written", proc.stdout)
        cp.check_versions()
        self.assertEqual(cp.problems, [])
        again = self.run_script()
        self.assertNotIn("written", again.stdout, "a second run changes nothing")

    def test_a_tag_name_is_accepted(self):
        self.assertEqual(self.run_script("v2.4.0").returncode, 0)
        self.assertEqual((self.root / "VERSION").read_text(encoding="utf-8"), "2.4.0\n")

    def test_nothing_is_written_when_a_number_or_a_file_is_wrong(self):
        for args in (("2.3",), ("2.100.0",), ("next",), ("2.3.0", "2.4.0")):
            with self.subTest(args=args):
                proc = self.run_script(*args)
                self.assertNotEqual(proc.returncode, 0)
                self.assertEqual((self.root / "VERSION").read_text(encoding="utf-8"), "2.2.2\n")
        self.edit("relay/package.json", '  "version"', '  "private": false,\n  "version"')
        proc = self.run_script("2.3.0")
        self.assertNotEqual(proc.returncode, 0)
        self.assertIn("relay/package.json: found 0 places for the version, not one", proc.stderr)
        self.assertEqual((self.root / "VERSION").read_text(encoding="utf-8"), "2.2.2\n", "VERSION is left as it was too")
        self.assertIn("MARKETING_VERSION = 2.2.2", (self.root / XCCONFIG_PATH).read_text(encoding="utf-8"))


SWIFT_SHOWCASE = 'enum DemoShowcase {\n    static let markdownShowcase = #"""\n# Showcase\nSome *text*.\n"""#\n}\n'


class Copies(Tree):
    def setUp(self):
        super().setUp()
        cp.COPIES.append(("the demo pages", "ios/demo.json", "android/demo.json"))
        patcher = mock.patch.object(cp, "SHOWCASE", "fixtures/showcase.txt")
        patcher.start()
        self.addCleanup(patcher.stop)
        self.write("ios/demo.json", '{"pages": []}\n')
        self.write("android/demo.json", '{"pages": []}\n')
        self.write("fixtures/showcase.txt", "# Showcase\nSome *text*.\n")
        self.write(cp.IOS + "Engine/Demo/DemoShowcase.swift", SWIFT_SHOWCASE)

    def test_identical_copies_pass(self):
        cp.check_copies()
        self.assertEqual((cp.problems, cp.compared), ([], [2, 4]))

    def test_a_copy_that_drifted(self):
        self.write("android/demo.json", '{"pages": [1]}\n')
        cp.check_copies()
        self.assertEqual(len(cp.problems), 1)
        self.assertRegex(cp.problems[0], r'^android/demo\.json: the demo pages: "15 bytes, sha256 [0-9a-f]{12}" here, '
                                         r'"14 bytes, sha256 [0-9a-f]{12}" in ios/demo\.json$')

    def test_the_swift_string_is_compared_with_the_file(self):
        self.write("fixtures/showcase.txt", "# Showcase\nSome *text*!\n")
        cp.check_copies()
        self.assertEqual(len(cp.problems), 1)
        self.assertTrue(cp.problems[0].startswith(cp.IOS + "Engine/Demo/DemoShowcase.swift:3: the Markdown showcase, in Swift: "))

    def test_a_missing_copy_or_string(self):
        (self.root / "android/demo.json").unlink()
        with self.assertRaises(cp.Unreadable) as raised:
            cp.check_copies()
        self.assertEqual(str(raised.exception), "android/demo.json: the file is not there")
        self.setUp()
        self.write(cp.IOS + "Engine/Demo/DemoShowcase.swift", "enum DemoShowcase {}\n")
        with self.assertRaises(cp.Unreadable) as raised:
            cp.check_copies()
        self.assertIn("cannot read markdownShowcase", str(raised.exception))


class Main(Tree):
    def main(self, **checks) -> tuple[int, list[str]]:
        names = ("check_versions", "check_builds", "check_languages", "check_themes", "check_tables", "check_copies")
        with contextlib.ExitStack() as stack:
            for name in names:
                stack.enter_context(mock.patch.object(cp, name, checks.get(name, lambda: None)))
            out = io.StringIO()
            stack.enter_context(contextlib.redirect_stdout(out))
            code = cp.main()
        return code, out.getvalue().splitlines()

    def test_no_findings(self):
        def tables():
            cp.same("a", [("x", 1), ("y", 1)])
        code, lines = self.main(check_tables=tables)
        self.assertEqual(code, 0)
        self.assertEqual(lines, ["1 shared values (the release version, relay URLs, languages and their keys, session themes, limits, timers, "
                                 "colours, stored keys, fixtures) are the same in all 2 copies on the web, the relay, the bridge, iOS and Android; "
                                 "0 listed difference(s)."])

    def test_a_stale_allowed_entry_fails(self):
        cp.ALLOWED.update({"emoji": ("b.kt", "✕", "why"), "used": ("c.kt", 2, "why")})
        code, lines = self.main(check_tables=lambda: cp.same("used", [("a:1", 1), ("c.kt:1", 2)]))
        self.assertEqual(code, 1)
        self.assertEqual(lines[0], '.github/scripts/check-parity.py: ALLOWED lists "emoji", but b.kt does not differ that way (any more): '
                                   "remove or correct the entry")
        self.assertEqual(lines[2], "1 finding(s). Make the copies the same, or list a difference that is meant in ALLOWED "
                                   "(.github/scripts/check-parity.py) with its reason.")

    def test_an_unreadable_value_stops_one_check_and_the_staleness_check(self):
        cp.ALLOWED["emoji"] = ("b.kt", "✕", "why")

        def check_themes():
            raise cp.Unreadable("t.kt: cannot read the themes")
        ran = []
        code, lines = self.main(check_themes=check_themes, check_copies=lambda: ran.append("copies"))
        self.assertEqual(code, 1)
        self.assertEqual(lines[0], "t.kt: cannot read the themes (the rest of check_themes did not run)")
        self.assertEqual(ran, ["copies"], "the later checks still run")
        self.assertEqual(len([line for line in lines if line]), 2, "no ALLOWED finding when a check stopped early")


# ---------------------------------------------------------------------------------------------
# End to end: the script as a program, on a copy of what it reads
# ---------------------------------------------------------------------------------------------


class Checkout(unittest.TestCase):
    """A git repository of links to the real files the script reads plus a copy of the script; a test
    replaces one link with a changed copy and compares the findings with the unchanged run's."""

    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        cls.root = pathlib.Path(cls.tmp.name)
        reads = ["VERSION", "relay/package.json", "relay/package-lock.json", "relay/lib", "relay/convex", "relay/components",
                 "relay/environments", cp.SHOWCASE, "mobile", cp.BRIDGE, cp.REMOTE]
        listed = subprocess.run(["git", "ls-files", "-z", "--", *reads], cwd=cp.ROOT, check=True, capture_output=True, text=True).stdout
        for path in filter(None, listed.split("\0")):
            if (cp.ROOT / path).is_file():
                (cls.root / path).parent.mkdir(parents=True, exist_ok=True)
                os.symlink(cp.ROOT / path, cls.root / path)
        script = cls.root / ".github/scripts/check-parity.py"
        script.parent.mkdir(parents=True)
        shutil.copy2(HERE / "check-parity.py", script)
        subprocess.run(["git", "init", "-q", str(cls.root)], check=True, env=GIT_ENV)
        cls.baseline_code, cls.baseline = cls.run_script()

    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()

    @classmethod
    def run_script(cls, script: pathlib.Path | None = None) -> tuple[int, set[str]]:
        proc = subprocess.run([sys.executable, str(script or cls.root / ".github/scripts/check-parity.py")], cwd=tempfile.gettempdir(),
                              capture_output=True, text=True, env=GIT_ENV, timeout=60)
        assert not proc.stderr, proc.stderr
        findings = proc.stdout.split("\n\n")[0].splitlines() if proc.returncode else []
        return proc.returncode, set(findings)

    def change(self, path: str, old: str, new: str, after: str = "") -> None:
        """Replace the link at `path` with a copy where the first `old` (after `after`) is `new`."""
        link = self.root / path
        text = (cp.ROOT / path).read_text(encoding="utf-8")
        start = text.index(after) if after else 0
        at = text.index(old, start)
        link.unlink()
        link.write_text(text[:at] + new + text[at + len(old):], encoding="utf-8")

        def restore():
            link.unlink()
            os.symlink(cp.ROOT / path, link)
        self.addCleanup(restore)

    def new_findings(self) -> set[str]:
        code, findings = self.run_script()
        self.assertEqual(code, 1)
        return findings - self.baseline

    def assertFinding(self, findings: set[str], start: str, *parts: str) -> None:
        match = [f for f in findings if f.startswith(start) and all(p in f for p in parts)]
        self.assertEqual(len(match), 1, f"no single finding {start!r} {parts} in {sorted(findings)}")
        self.assertEqual(len(findings), 1, f"other new findings: {sorted(findings)}")

    def test_the_copy_reads_like_the_checkout(self):
        code, findings = self.run_script(HERE / "check-parity.py")
        self.assertEqual((self.baseline_code, self.baseline), (code, findings))
        self.assertFalse([f for f in self.baseline if "the file is not there" in f], "every file it reads is in the copy")

    def test_a_changed_limit(self):
        self.change(cp.R_FILES, "MAX_ATTACHMENTS = 10;", "MAX_ATTACHMENTS = 12;")
        self.assertFinding(self.new_findings(), cp.R_FILES + ":", ": photos and files per prompt: 12 here, 10 in ")

    def test_a_renamed_constant(self):
        self.change(cp.W_FILES, "export const MAX_GIF_BYTES", "export const MAX_GIF_SIZE")
        self.assertFinding(self.new_findings(), f"{cp.W_FILES}: cannot read bytes of a GIF sent as it is: it declares `MAX_GIF_BYTES` 0 times")

    def test_a_changed_theme_colour(self):
        source = (cp.ROOT / cp.W_THEMES).read_text(encoding="utf-8")
        colour = cp.re.search(r'light: v\(\["(#\w{6})"', source).group(1)
        self.change(cp.W_THEMES, f'"{colour}"', '"#010203"', after="light: v(")
        self.assertFinding(self.new_findings(), cp.W_THEMES + ":", "light colours of session theme", '"#010203"')

    def test_a_missing_android_translation(self):
        path = cp.RES + "values-de/strings.xml"
        source = (cp.ROOT / path).read_text(encoding="utf-8")
        line = cp.re.search(r'\n( *<string name="(\w+)"[^\n]*</string>)', source)
        self.change(path, line.group(1) + "\n", "")
        self.assertFinding(self.new_findings(), f"{path}: string `{line.group(2)}` is missing: values/strings.xml has it")

    def test_a_key_missing_from_one_web_dictionary(self):
        source = (cp.ROOT / cp.WEB / "i18n.ts").read_text(encoding="utf-8")
        de = source.index("\nconst de")
        key = cp.re.compile(r"\n  (\w+): \"[^\"\n]*\",\n").search(source, de)
        self.change(cp.WEB + "i18n.ts", key.group(0), "\n", after="\nconst de")
        self.assertFinding(self.new_findings(), f"{cp.WEB}i18n.ts: `{key.group(1)}` is in the en dictionary and not in the de one")

    def test_an_allowed_difference_that_went_away(self):
        what = "emoji of session theme none"
        path, value, _ = cp.ALLOWED[what]
        self.change(path, f'"{value}"', '""')
        self.assertFinding(self.new_findings(), f'.github/scripts/check-parity.py: ALLOWED lists "{what}", but {path} does not differ')

    def test_a_fixture_copy_that_drifted(self):
        what, first, second = cp.COPIES[0]
        self.change(second, "{", "{ ")
        self.assertFinding(self.new_findings(), f"{second}: {what}: ", f" in {first}")

    def test_a_web_app_on_another_release(self):
        version = (cp.ROOT / "VERSION").read_text(encoding="utf-8").strip()
        self.change("relay/package.json", f'"version": "{version}"', '"version": "0.1.0"')
        self.assertFinding(self.new_findings(), "relay/package.json:3: release version: ", f'"0.1.0" here, "{version}" in VERSION:1')

    def test_a_release_bump_that_left_the_ios_copy_behind(self):
        version = (cp.ROOT / "VERSION").read_text(encoding="utf-8").strip()
        self.change("mobile/iOS/Config/Shared.xcconfig", f"MARKETING_VERSION = {version}", "MARKETING_VERSION = 1.0")
        self.assertFinding(self.new_findings(), "mobile/iOS/Config/Shared.xcconfig:", 'release version: "1.0" here')

    def test_an_unreadable_build_setting_stops_that_check(self):
        self.change("mobile/iOS/Config/Debug.xcconfig", "https:/$()/", "https://")
        self.assertFinding(self.new_findings(), "mobile/iOS/Config/Debug.xcconfig:", "not written as https:/$()/host",
                           "(the rest of check_builds did not run)")


if __name__ == "__main__":
    unittest.main()
