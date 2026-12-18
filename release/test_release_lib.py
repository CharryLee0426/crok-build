#!/usr/bin/env python3
"""Tests of release/lib.sh and release/notes/check.sh: `python3 release/test_release_lib.py`.

lib.sh is sourced by bash in each test. Unit tests cover the file names, fail(), and the checks of a
build's settings; the commands those checks call on a Mac (codesign, otool, the built crok) are small
stand-ins on PATH, so what runs here is the script's own logic: the arguments it passes and how it
reads the answers. remote_tag_commit runs against a real bare repository as origin. check.sh runs as
a program in a made-up checkout (notes that pass, each way they fail, --unreleased with and without
the tag on origin) and on this checkout's own VERSION.
"""

from __future__ import annotations

import base64
import hashlib
import json
import os
import pathlib
import shutil
import subprocess
import tempfile
import unittest

HERE = pathlib.Path(__file__).resolve().parent
REPO = HERE.parent
LIB = HERE / "lib.sh"
GIT_ENV = {"GIT_CONFIG_GLOBAL": os.devnull, "GIT_CONFIG_NOSYSTEM": "1", "GIT_AUTHOR_NAME": "Test", "GIT_AUTHOR_EMAIL": "test@example.com",
           "GIT_COMMITTER_NAME": "Test", "GIT_COMMITTER_EMAIL": "test@example.com", "GIT_TERMINAL_PROMPT": "0"}
CODES = ("en", "zh", "ja", "es", "fr", "de")
MD = ".md"


def clean_env(**extra: str) -> dict[str, str]:
    """The environment of a run: no GitHub Actions variables leak in from a CI runner."""
    env = {k: v for k, v in os.environ.items() if not k.startswith(("GITHUB_", "RUNNER_"))}
    env.update(GIT_ENV, PYTHONDONTWRITEBYTECODE="1", **extra)
    return env


def stub(folder: pathlib.Path, name: str, body: str) -> None:
    path = folder / name
    path.write_text("#!/bin/bash\n" + body)
    path.chmod(0o755)


def git(cwd: pathlib.Path, *args: str) -> str:
    return subprocess.run(["git", *args], cwd=cwd, check=True, capture_output=True, text=True, env=clean_env()).stdout.strip()


class Shell(unittest.TestCase):
    """Base: a temp folder with bin/ first on PATH, and lib.sh run through bash."""

    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.tmp = pathlib.Path(tmp.name)
        self.bin = self.tmp / "bin"
        self.bin.mkdir()

    def lib(self, script: str, *args: str, lib: pathlib.Path = LIB, cwd: pathlib.Path | None = None, **env: str) -> subprocess.CompletedProcess:
        return subprocess.run(["bash", "-c", f'source "$LIB"\n{script}', "bash", *args], cwd=cwd or self.tmp, capture_output=True, text=True,
                              timeout=60, env=clean_env(LIB=str(lib), PATH=f"{self.bin}{os.pathsep}{os.environ['PATH']}", **env))


# ---------------------------------------------------------------------------------------------
# Unit: lib.sh
# ---------------------------------------------------------------------------------------------


class Names(Shell):
    def test_the_files_of_a_release(self):
        proc = self.lib('release_files "$1"', "2.3.4")
        self.assertEqual(proc.stdout.splitlines(), ["Crok-Desktop-2.3.4-arm64-macOS26-SDK.dmg", "Crok-Desktop-2.3.4-arm64-macOS15-SDK.dmg",
                                                    "crok-2.3.4-aarch64-apple-darwin.tar.gz",
                                                    "crok-2.3.4-x86_64-unknown-linux-gnu.tar.gz", "crok-2.3.4-aarch64-unknown-linux-gnu.tar.gz",
                                                    "crok-2.3.4-x86_64-pc-windows-msvc.zip", "Crok-Desktop-2.3.4-x64-Windows-Setup.exe",
                                                    "Crok-Desktop-2.3.4-x64-Windows.zip",
                                                    "Crok-iOS-2.3.4-unsigned.ipa", "Crok-iOS-2.3.4-Simulator.zip", "Crok-Android-2.3.4.apk"])

    def test_releases_up_to_2_2_2_carry_no_linux_or_windows_builds(self):
        # Their notes name only the Mac and phone files, and assemble.sh refuses a file the notes do not name.
        for version in ("2.0.0", "2.2.1", "2.2.2"):
            proc = self.lib('release_files "$1"', version)
            self.assertEqual(len(proc.stdout.splitlines()), 6, version)
            self.assertNotIn("windows", proc.stdout.lower(), version)
        for version in ("2.2.3", "2.2.10", "2.10.0", "3.0.0"):
            self.assertEqual(len(self.lib('release_files "$1"', version).stdout.splitlines()), 11, version)

    def test_the_names_crok_upgrade_looks_for(self):
        # crok-upgrade's assets.rs looks the Mac, Linux and Windows builds up by name; the formats must stay what it expects.
        assets = (REPO / "crates/codegen/crok-upgrade/src/assets.rs").read_text()
        for name in ("Crok-Desktop-", "-arm64-macOS", "-SDK.dmg", "-aarch64-apple-darwin.tar.gz", "-unknown-linux-gnu.tar.gz",
                     "-pc-windows-msvc.zip", "-Windows-Setup.exe"):
            self.assertIn(name, assets)


class Fail(Shell):
    def test_a_message_and_exit_1(self):
        proc = self.lib('fail "the disk image is missing"; echo after')
        self.assertEqual((proc.returncode, proc.stdout, proc.stderr), (1, "", "release: the disk image is missing\n"))

    def test_an_annotation_in_github_actions(self):
        proc = self.lib('fail "no tag"', GITHUB_ACTIONS="true")
        self.assertEqual((proc.returncode, proc.stdout, proc.stderr), (1, "::error::no tag\n", ""))

    def test_a_callers_own_fail_is_kept(self):
        proc = subprocess.run(["bash", "-c", 'fail() { echo "mine: $*"; exit 7; }; source "$LIB"; fail x'], capture_output=True, text=True,
                              env=clean_env(LIB=str(LIB)))
        self.assertEqual((proc.returncode, proc.stdout), (7, "mine: x\n"))


class Settings(Shell):
    def test_the_agent_observability_env_file(self):
        for text, ok in (("AGENTO11Y_ENDPOINT=https://otlp.example.net\n", True), ("  export AGENTO11Y_ENDPOINT=x\n", True),
                         ("# AGENTO11Y_ENDPOINT=https://x\n", False), ("AGENTO11Y_ENDPOINT=\n", False),
                         ("AGENTO11Y_TOKEN=x\n", False)):
            with self.subTest(text=text):
                env_file = self.tmp / "agento11y.env"
                env_file.write_text(text)
                proc = self.lib('check_agento11y_env "$1" && echo ok', str(env_file))
                if ok:
                    self.assertEqual((proc.returncode, proc.stdout), (0, "ok\n"))
                else:
                    self.assertEqual(proc.returncode, 1)
                    self.assertTrue(proc.stderr.startswith(f"release: no Agent Observability destination to build in: {env_file} is missing "
                                                           "or sets no AGENTO11Y_ENDPOINT"))
        self.assertEqual(self.lib('check_agento11y_env "$1"', str(self.tmp / "none.env")).returncode, 1)

    def test_prod_relay_reads_the_last_setting(self):
        lib = self.tmp / "release/lib.sh"
        lib.parent.mkdir()
        shutil.copy2(LIB, lib)
        prod = self.tmp / "relay/environments/prod.env"
        prod.parent.mkdir(parents=True)
        prod.write_text("# production\nCONVEX_URL=https://old.convex.cloud\nCONVEX_URL=https://tacit.convex.cloud\nCONVEX_SITE=x\n")
        self.assertEqual(self.lib('prod_relay CONVEX_URL', lib=lib).stdout, "https://tacit.convex.cloud\n")
        self.assertEqual(self.lib('prod_relay CONVEX_SITE_URL', lib=lib).stdout, "")

    def test_prod_relay_of_this_checkout(self):
        prod = (REPO / "relay/environments/prod.env").read_text()
        url = [line.split("=", 1)[1] for line in prod.splitlines() if line.startswith("CONVEX_URL=")][-1]
        self.assertEqual(self.lib("prod_relay CONVEX_URL").stdout.strip(), url)


@unittest.skipUnless(os.access("/usr/bin/python3", os.X_OK), "lib.sh reads crok's JSON with /usr/bin/python3")
class BuiltCrok(Shell):
    """crok_version_field, check_destination and check_relay against a stand-in `crok version --json`."""

    def crok(self, answer: dict) -> str:
        stub(self.bin, "crok", f'[[ "$*" == "version --json" ]] || exit 9\ncat <<\'EOF\'\n{json.dumps(answer)}\nEOF\n')
        return str(self.bin / "crok")

    def test_fields(self):
        crok = self.crok({"release": "2.3.4", "currentVersion": "1.0.45 (af1b3e395f68)", "agentObservability": None})
        self.assertEqual(self.lib('crok_version_field "$1" currentVersion', crok).stdout, "1.0.45 (af1b3e395f68)\n")
        self.assertEqual(self.lib('crok_version_field "$1" agentObservability', crok).stdout, "\n")
        self.assertEqual(self.lib('crok_version_field "$1" nothing', crok).stdout, "\n")

    def test_the_built_in_destination(self):
        crok = self.crok({"agentObservability": "otlp.example.net"})
        self.assertEqual(self.lib('check_destination "$1"', crok).stdout, f"{crok} reports to otlp.example.net\n")
        crok = self.crok({"agentObservability": ""})
        proc = self.lib('check_destination "$1"', crok)
        self.assertEqual((proc.returncode, proc.stderr), (1, f"release: {crok} has no Agent Observability destination built in\n"))

    def test_the_production_relay(self):
        crok = self.crok({"remote": {"env": "prod", "url": "https://tacit.convex.cloud"}})
        self.assertEqual(self.lib('check_relay "$1"', crok).stdout, f"{crok} signs in to https://tacit.convex.cloud\n")
        for remote, shown in (({"env": "dev", "url": "https://badger.convex.cloud"}, "dev https://badger.convex.cloud"), (None, " ")):
            with self.subTest(remote=remote):
                crok = self.crok({"remote": remote})
                proc = self.lib('check_relay "$1"', crok)
                self.assertEqual(proc.returncode, 1)
                self.assertEqual(proc.stderr, f"release: {crok} signs in to the relay '{shown}', not production (relay/environments/prod.env)\n")


class MacTools(Shell):
    """check_signer and check_linked_sdk with stand-ins for codesign and otool."""

    @unittest.skipUnless(os.access("/usr/bin/openssl", os.X_OK), "lib.sh reads the certificate with /usr/bin/openssl")
    def test_the_pinned_signer_is_the_certificates_sha1(self):
        pem = (HERE / "crok-codesign.pem").read_text()
        der = base64.b64decode("".join(line for line in pem.splitlines() if line and not line.startswith("-----")))
        self.assertEqual(self.lib("pinned_signer").stdout, hashlib.sha1(der).hexdigest() + "\n")

    @unittest.skipUnless(os.access("/usr/bin/openssl", os.X_OK), "lib.sh reads the certificate with /usr/bin/openssl")
    def test_check_signer_asks_codesign_for_that_leaf(self):
        log = self.tmp / "codesign.log"
        stub(self.bin, "codesign", f'printf "%s\\n" "$@" > "{log}"\n[[ "$*" != *Unsigned* ]]\n')
        signer = self.lib("pinned_signer").stdout.strip()
        proc = self.lib('check_signer "$1" && echo signed', "/Applications/Crok.app")
        self.assertEqual((proc.returncode, proc.stdout), (0, "signed\n"))
        self.assertEqual(log.read_text().splitlines(), ["--verify", "--strict", f'-R=certificate leaf = H"{signer}"', "/Applications/Crok.app"])
        proc = self.lib('check_signer "$1"', "/tmp/Unsigned.app")
        self.assertEqual((proc.returncode, proc.stderr),
                         (1, "release: /tmp/Unsigned.app is not signed by the certificate in release/crok-codesign.pem\n"))

    def otool(self, sdk: str) -> None:
        stub(self.bin, "otool", f"""[[ "$1" == -l ]] || exit 9
cat <<'EOF'
Load command 8
      cmd LC_VERSION_MIN_MACOSX
      sdk 10.9
Load command 9
      cmd LC_BUILD_VERSION
  cmdsize 32
 platform 1
    minos 14.0
      sdk {sdk}
   ntools 1
Load command 10
      cmd LC_SOURCE_VERSION
      sdk 99.9
EOF
""")

    def test_the_linked_sdk(self):
        self.otool("26.2")
        self.assertEqual(self.lib('linked_sdk "$1"', "Crok").stdout, "26.2\n")

    def test_each_image_needs_its_sdk(self):
        for image, sdk, ok in (("26", "26.2", True), ("26", "27.0", True), ("26", "28.1", True), ("26", "15.5", False), ("26", "29.0", False),
                               ("15", "15.5", True), ("15", "26.2", False)):
            with self.subTest(image=image, sdk=sdk):
                self.otool(sdk)
                proc = self.lib('check_linked_sdk "$1" Crok', image)
                if ok:
                    self.assertEqual(proc.returncode, 0, proc.stderr)
                else:
                    self.assertEqual((proc.returncode, proc.stderr), (1, f"release: the macOS {image} image was linked against SDK {sdk}\n"))


class Tags(Shell):
    """remote_tag_commit against a bare repository as origin."""

    def setUp(self):
        super().setUp()
        self.work = self.tmp / "work"
        git(self.tmp, "init", "-q", "--bare", "-b", "main", "origin.git")
        git(self.tmp, "init", "-q", "-b", "main", "work")
        git(self.work, "remote", "add", "origin", str(self.tmp / "origin.git"))
        git(self.work, "commit", "-q", "--allow-empty", "-m", "one")
        self.first = git(self.work, "rev-parse", "HEAD")
        git(self.work, "tag", "light")
        git(self.work, "commit", "-q", "--allow-empty", "-m", "two")
        self.second = git(self.work, "rev-parse", "HEAD")
        git(self.work, "tag", "-a", "-m", "Crok 2.3.4", "desktop-v2.3.4")
        git(self.work, "push", "-q", "origin", "main", "--tags")

    def test_a_lightweight_tag(self):
        self.assertEqual(self.lib('remote_tag_commit "$1"', "light", cwd=self.work).stdout.strip(), self.first)

    def test_an_annotated_tag_is_peeled_to_its_commit(self):
        tag_object = git(self.work, "rev-parse", "desktop-v2.3.4")
        self.assertNotEqual(tag_object, self.second)
        self.assertEqual(self.lib('remote_tag_commit "$1"', "desktop-v2.3.4", cwd=self.work).stdout.strip(), self.second)

    def test_no_such_tag(self):
        git(self.work, "tag", "local-only")
        proc = self.lib('remote_tag_commit "$1"', "local-only", cwd=self.work)
        self.assertEqual((proc.returncode, proc.stdout.strip()), (0, ""), "only origin's tags count")


# ---------------------------------------------------------------------------------------------
# Component and end to end: release/notes/check.sh
# ---------------------------------------------------------------------------------------------


def release_files(version: str) -> list[str]:
    return subprocess.run(["bash", "-c", 'source "$LIB" && release_files "$1"', "bash", version], capture_output=True, text=True, check=True,
                          env=clean_env(LIB=str(LIB))).stdout.split()


def write_notes(folder: pathlib.Path, version: str) -> None:
    folder.mkdir(parents=True, exist_ok=True)
    (folder / f"en{MD}").write_text("> The notes in every language are below.\n\n## Files\n\n" + "\n".join(f"- {name}" for name in release_files(version)) + "\n")
    for code in CODES[1:]:
        (folder / f"{code}{MD}").write_text(f"Notes in {code}.\n\n### Files\n")


class NotesCheck(unittest.TestCase):
    """check.sh in a made-up checkout: VERSION, release/lib.sh, release/notes/{check.sh,assemble.py} and the notes."""

    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.tmp = pathlib.Path(tmp.name)
        self.repo = self.tmp / "repo"
        (self.repo / "release/notes").mkdir(parents=True)
        shutil.copy2(LIB, self.repo / "release/lib.sh")
        for name in ("check.sh", "assemble.py"):
            shutil.copy2(HERE / "notes" / name, self.repo / "release/notes" / name)
        (self.repo / "VERSION").write_text("9.8.7\n")
        self.notes = self.repo / "release/notes/v9.8.7"
        write_notes(self.notes, "9.8.7")

    def check(self, *args: str, **env: str) -> subprocess.CompletedProcess:
        return subprocess.run([str(self.repo / "release/notes/check.sh"), *args], cwd=self.tmp, capture_output=True, text=True, timeout=60,
                              env=clean_env(**env))

    def with_origin(self, tagged: bool) -> None:
        git(self.tmp, "init", "-q", "--bare", "-b", "main", "origin.git")
        git(self.repo, "init", "-q", "-b", "main")
        git(self.repo, "remote", "add", "origin", str(self.tmp / "origin.git"))
        git(self.repo, "commit", "-q", "--allow-empty", "-m", "release")
        if tagged:
            git(self.repo, "tag", "desktop-v9.8.7")
        git(self.repo, "push", "-q", "origin", "main", "--tags")

    def test_complete_notes(self):
        proc = self.check()
        self.assertEqual((proc.returncode, proc.stdout, proc.stderr), (0, "release/notes/v9.8.7: notes of 9.8.7 in 6 languages are complete\n", ""))

    def test_notes_that_skip_a_file_of_the_release(self):
        en = self.notes / f"en{MD}"
        en.write_text(en.read_text().replace("- Crok-Android-9.8.7.apk\n", ""))
        proc = self.check()
        self.assertEqual(proc.returncode, 1)
        self.assertEqual(proc.stderr, f"en{MD}: never names Crok-Android-9.8.7.apk, a file this release carries\n")

    def test_a_version_without_notes(self):
        shutil.rmtree(self.notes)
        proc = self.check()
        self.assertEqual(proc.returncode, 1)
        self.assertTrue(proc.stderr.startswith("release: VERSION is 9.8.7, which is not released yet, but release/notes/v9.8.7 holds no notes for it."))
        proc = self.check(GITHUB_ACTIONS="true")
        self.assertTrue(proc.stdout.startswith("::error::VERSION is 9.8.7"))

    def test_an_unknown_option(self):
        proc = self.check("--all")
        self.assertEqual((proc.returncode, proc.stderr), (1, "release: unknown option --all\n"))

    def test_unreleased_skips_a_version_released_already(self):
        shutil.rmtree(self.notes)
        self.with_origin(tagged=True)
        proc = self.check("--unreleased")
        self.assertEqual((proc.returncode, proc.stdout), (0, "Crok 9.8.7 is released already (desktop-v9.8.7): merging this makes no release, "
                                                             "so there are no notes to check.\n"))

    def test_unreleased_checks_a_version_not_tagged_yet(self):
        self.with_origin(tagged=False)
        self.assertEqual(self.check("--unreleased").returncode, 0)
        shutil.rmtree(self.notes)
        self.assertEqual(self.check("--unreleased").returncode, 1)

    def test_this_checkouts_version(self):
        version = (REPO / "VERSION").read_text().strip()
        proc = subprocess.run([str(HERE / "notes/check.sh")], capture_output=True, text=True, timeout=60, env=clean_env())
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertEqual(proc.stdout, f"release/notes/v{version}: notes of {version} in 6 languages are complete\n")


if __name__ == "__main__":
    unittest.main()
