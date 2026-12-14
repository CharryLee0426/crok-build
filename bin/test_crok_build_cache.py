#!/usr/bin/env python3
"""Tests of crok-build-cache: `python3 bin/test_crok_build_cache.py`.

The tool has no .py extension, so it is loaded by path. Cargo is not needed: the tests build profile
directories the way cargo leaves them (.fingerprint/<pkg>-<hash>/ with the fingerprint and its
dependency list, deps/, build/, incremental/, .cargo-lock).

Unit tests cover what keeps a unit alive (the newest build of each target and what it links, anything
built in the grace period, every unit of a crate rebuilt in place), the helpers for locks, renames
and half-made seeds, and which profiles a shell command builds in. Component tests plan, prune and
seed such profiles. End to end, the command runs in real git repositories with a linked worktree:
status, prune --all, seed, the git hooks (`git worktree add` seeds the new worktree in the
background) and the Claude Code pre-bash hook. Copy-on-write needs APFS or reflinks; where the
filesystem has neither (as on ext4), a stand-in `cp` drops --reflink=always.
"""

from __future__ import annotations

import contextlib
import fcntl
import importlib.machinery
import importlib.util
import io
import itertools
import json
import os
import pathlib
import shutil
import struct
import subprocess
import sys
import tempfile
import time
import unittest
from types import SimpleNamespace
from unittest import mock

HERE = pathlib.Path(__file__).resolve().parent
TOOL = HERE / "crok-build-cache"
sys.dont_write_bytecode = True  # no __pycache__ next to the code under test
loader = importlib.machinery.SourceFileLoader("crok_build_cache", str(TOOL))
spec = importlib.util.spec_from_loader("crok_build_cache", loader)
cache = importlib.util.module_from_spec(spec)
loader.exec_module(cache)

HOUR, DAY = 3600, 86400
GIT_ENV = {"GIT_CONFIG_GLOBAL": os.devnull, "GIT_CONFIG_NOSYSTEM": "1", "GIT_AUTHOR_NAME": "Test", "GIT_AUTHOR_EMAIL": "test@example.com",
           "GIT_COMMITTER_NAME": "Test", "GIT_COMMITTER_EMAIL": "test@example.com"}
REAL_CP = shutil.which("cp")
COW_CP = f"""#!/bin/bash
# cp without --reflink=always: a stand-in for a copy-on-write filesystem.
args=()
for a in "$@"; do [[ "$a" == --reflink=always ]] || args+=("$a"); done
exec {REAL_CP} "${{args[@]}}"
"""
counter = itertools.count(1)


def env(**extra: str) -> dict[str, str]:
    out = {k: v for k, v in os.environ.items() if not k.startswith(("CROK_BUILD_CACHE_", "CARGO_TARGET_DIR", "GIT_"))}
    out.update(GIT_ENV, PYTHONDONTWRITEBYTECODE="1", **extra)
    return out


def git(cwd, *args: str) -> str:
    return subprocess.run(["git", *args], cwd=cwd, check=True, capture_output=True, text=True, env=env()).stdout.strip()


def age(path: pathlib.Path, seconds_ago: float) -> None:
    t = time.time() - seconds_ago
    os.utime(path, (t, t))


class FakeProfile:
    """A cargo profile directory (target/debug and the like) built unit by unit."""

    def __init__(self, path: pathlib.Path):
        self.path = path
        for sub in (".fingerprint", "deps", "build", "incremental"):
            (path / sub).mkdir(parents=True, exist_ok=True)
        (path / ".cargo-lock").touch()

    def unit(self, pkg: str, crate: str | None = None, kind: str = "lib", deps=(), hours: float = 0, outputs=(".rlib", ".d"),
             local=None, build_dir: bool = False, missing_dep: tuple[str, int] | None = None) -> SimpleNamespace:
        n = next(counter)
        unit_hash = f"{n:016x}"
        fp_value = 0x1000 + n
        crate = crate or pkg.replace("-", "_")
        u = SimpleNamespace(pkg=pkg, crate=crate, hash=unit_hash, dir=f"{pkg}-{unit_hash}", n=fp_value,
                            fp=struct.pack("<Q", fp_value).hex(), kind=f"{kind}-{crate}", files=[])
        fp_dir = self.path / ".fingerprint" / u.dir
        fp_dir.mkdir()
        dep_list = [[0, d.crate, False, d.n] for d in deps] + ([[0, missing_dep[0], False, missing_dep[1]]] if missing_dep else [])
        (fp_dir / u.kind).write_text(u.fp)
        (fp_dir / f"{u.kind}.json").write_text(json.dumps({"deps": dep_list, "local": local if local is not None else
                                                           [{"CheckDepInfo": {"dep_info": f"dep-{u.kind}"}}]}))
        (fp_dir / f"dep-{u.kind}").write_text("")
        (fp_dir / "invoked.timestamp").write_text("")
        for ext in outputs:
            name = f"lib{crate}-{unit_hash}{ext}" if kind == "lib" else f"{crate}-{unit_hash}{ext}"
            (self.path / "deps" / name).write_text(f"{u.dir}{ext}")
            u.files.append(self.path / "deps" / name)
        if build_dir:
            (self.path / "build" / u.dir / "out").mkdir(parents=True)
            u.files.append(self.path / "build" / u.dir)
        for path in [*fp_dir.iterdir(), *u.files, fp_dir]:
            age(path, hours * HOUR)
        u.invoked = time.time() - hours * HOUR
        return u

    def incremental(self, crate: str, started: float, hours: float) -> pathlib.Path:
        session = self.path / "incremental" / f"{crate}-{next(counter):x}"
        (session / "s-abc").mkdir(parents=True)
        (session / "s-abc" / "query-cache.bin").write_text("x")
        lock = session / "s-abc.lock"
        lock.write_text("")
        os.utime(lock, (started, started))
        age(session / "s-abc" / "query-cache.bin", hours * HOUR)
        age(session / "s-abc", hours * HOUR)
        return session

    def orphan(self, name: str, hours: float) -> pathlib.Path:
        path = self.path / name
        path.parent.mkdir(parents=True, exist_ok=True)
        if name.startswith("build/"):
            path.mkdir()
        else:
            path.write_text("orphan")
        age(path, hours * HOUR)
        return path


def generations(profile: FakeProfile) -> SimpleNamespace:
    """Two generations of an app, a recent unit, an old tool, and a crate rebuilt in place (see Liveness)."""
    g = SimpleNamespace()
    g.serde_old = profile.unit("serde", hours=72)
    g.app_old = profile.unit("app", kind="bin", deps=[g.serde_old], hours=72, outputs=("", ".d"))
    g.serde_new = profile.unit("serde", hours=48)
    g.log_a = profile.unit("log", hours=48)
    g.log_b = profile.unit("log", hours=72)
    g.app_new = profile.unit("app", kind="bin", deps=[g.serde_new], hours=48, outputs=("", ".d"), missing_dep=("log", 0xDEAD))
    g.tokio = profile.unit("tokio", hours=1)
    g.tool = profile.unit("tool", kind="bin", hours=30 * 24, outputs=("", ".d"))
    g.stale = {g.serde_old.dir, g.app_old.dir, g.tool.dir}
    g.live = {g.serde_new.dir, g.app_new.dir, g.log_a.dir, g.log_b.dir, g.tokio.dir}
    return g


class Temp(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.tmp = pathlib.Path(tmp.name).resolve()


# ---------------------------------------------------------------------------------------------
# Unit
# ---------------------------------------------------------------------------------------------


class Helpers(Temp):
    def test_env_float(self):
        with mock.patch.dict(os.environ, {"X_DAYS": "2.5", "Y_DAYS": "soon"}):
            self.assertEqual((cache.env_float("X_DAYS", "14"), cache.env_float("Y_DAYS", "14"), cache.env_float("Z_DAYS", "7")), (2.5, 14.0, 7.0))

    def test_human(self):
        self.assertEqual([cache.human(n) for n in (0, 1023, 1536, 5 * 1024 ** 2, 3 * 1024 ** 3, 2 * 1024 ** 4)],
                         ["0 B", "1023 B", "1.5 KB", "5.0 MB", "3.0 GB", "2048.0 GB"])

    def test_names_cargo_gives_units(self):
        self.assertEqual(cache.UNIT_DIR.match("serde_json-0123456789abcdef").groups(), ("serde_json", "0123456789abcdef"))
        self.assertIsNone(cache.UNIT_DIR.match("serde-0123"))
        self.assertEqual(cache.HASHED_NAME.search("libserde-0123456789abcdef.rlib").group(1), "0123456789abcdef")
        self.assertEqual(cache.HASHED_NAME.search("app-0123456789abcdef").group(1), "0123456789abcdef")
        for name, crate in (("lib-serde_json", "serde_json"), ("test-integration-test-api", "api"), ("run-build-script-build-script-build",
                                                                                                    "build-script-build"),
                            ("bin-crok", "crok"), ("doc-lib-xai-grok", "xai-grok")):
            self.assertEqual(cache.KIND_FILE.match(name).group(1), crate)
        self.assertIsNone(cache.KIND_FILE.match("output-lib-serde"))

    def test_profiles_a_command_builds_in(self):
        cases = {"cargo build": {"debug"}, "cargo build --release": {"debug", "release"}, "cargo t -r -p x": {"debug", "release"},
                 "cargo build --profile=bench": {"debug", "release"}, "cargo test --profile dev": {"debug"},
                 "cargo build --profile ci-fast": {"debug", "ci-fast"}, "make build": {"release"}, "ls target": set(),
                 "echo --release": set(), "cargo build --released": {"debug"}}
        for command, profiles in cases.items():
            with self.subTest(command=command):
                self.assertEqual(cache.build_profiles(command), profiles)

    def test_output_mode(self):
        entries = [SimpleNamespace(name=n) for n in ("libx-1.rlib", "libx-1.rmeta", "x-1.d", "x-1.o")]
        self.assertEqual(cache.output_mode(entries), ".rlib,.rmeta")
        self.assertEqual(cache.output_mode([SimpleNamespace(name="libx-1.rmeta")]), ".rmeta", "cargo check")

    def test_profile_dirs(self):
        target = self.tmp / "target"
        for name in ("debug", "release", "ci-fast", "aarch64-apple-darwin/release", ".hidden"):
            FakeProfile(target / name)
        (target / "doc").mkdir()
        (target / "notaprofile/.fingerprint").mkdir(parents=True)
        self.assertEqual([os.path.relpath(p, target) for p in cache.profile_dirs(str(target))],
                         ["aarch64-apple-darwin/release", "ci-fast", "debug", "release"])

    def test_disk_usage_counts_a_file_once(self):
        (self.tmp / "a").write_bytes(b"x" * 10000)
        os.link(self.tmp / "a", self.tmp / "b")
        one = cache.disk_usage(str(self.tmp / "a"), set())
        self.assertEqual(cache.disk_usage(str(self.tmp), set()) - cache.disk_usage(str(self.tmp), {(os.lstat(self.tmp / "a").st_dev,
                                                                                                  os.lstat(self.tmp / "a").st_ino)}), one)
        self.assertEqual(cache.disk_usage(str(self.tmp / "none"), set()), 0)

    def test_short_paths(self):
        with mock.patch.dict(os.environ, {"HOME": str(self.tmp)}):
            self.assertEqual(cache.short(str(self.tmp / "src/target")), "~/src/target")
            self.assertEqual(cache.short(str(self.tmp) + "x/target"), str(self.tmp) + "x/target")

    def test_remove(self):
        (self.tmp / "d/e").mkdir(parents=True)
        (self.tmp / "f").write_text("")
        os.symlink(self.tmp / "d", self.tmp / "link")
        for name in ("link", "d", "f", "missing"):
            cache.remove(str(self.tmp / name))
        self.assertEqual(list(self.tmp.iterdir()), [])

    def test_rename_without_replacing(self):
        (self.tmp / "src").mkdir()
        (self.tmp / "taken").mkdir()
        self.assertFalse(cache.rename_noreplace(str(self.tmp / "src"), str(self.tmp / "taken")))
        self.assertTrue((self.tmp / "src").is_dir())
        self.assertTrue(cache.rename_noreplace(str(self.tmp / "src"), str(self.tmp / "free")))
        self.assertEqual(sorted(p.name for p in self.tmp.iterdir()), ["free", "taken"])

    def test_cargos_lock(self):
        profile = FakeProfile(self.tmp / "debug")
        holder = os.open(profile.path / ".cargo-lock", os.O_RDWR)
        fcntl.flock(holder, fcntl.LOCK_EX)
        try:
            self.assertIsNone(cache.lock_profile(str(profile.path)), "a build holds it")
        finally:
            os.close(holder)
        fd = cache.lock_profile(str(profile.path))
        self.assertIsNotNone(fd)
        cache.unlock(fd)
        self.assertIsNone(cache.lock_profile(str(self.tmp / "none/debug")))

    def test_half_made_seeds_of_dead_processes_are_removed(self):
        dst = self.tmp / "target/debug"
        dst.parent.mkdir()
        dead = subprocess.Popen(["true"])
        dead.wait()
        mine, theirs, odd = (pathlib.Path(cache.seeding_path(str(dst), p)) for p in (os.getpid(), dead.pid, "x"))
        self.assertEqual(mine.name, f".debug.seeding-{os.getpid()}")
        for path in (mine, theirs, odd):
            path.mkdir()
        cache.remove_abandoned_seeds(str(dst))
        self.assertEqual((mine.exists(), theirs.exists(), odd.exists()), (True, False, True))


class Liveness(Temp):
    """live_units: the newest build of each target and everything it links; whatever was built lately."""

    def setUp(self):
        super().setUp()
        self.profile = FakeProfile(self.tmp / "target/debug")
        self.g = generations(self.profile)

    def live(self, keep_days=14, grace_hours=6, now=None) -> set[str]:
        units = cache.scan_units(str(self.profile.path))
        return cache.live_units(units, now or time.time(), keep_days, grace_hours)

    def test_scan_reads_fingerprints_and_dependencies(self):
        units = cache.scan_units(str(self.profile.path))
        app = units[self.g.app_new.dir]
        self.assertEqual((app.pkg, app.kind, app.crate, app.fp), ("app", "bin-app", "app", self.g.app_new.fp))
        self.assertEqual(app.deps, [("serde", self.g.serde_new.fp), ("log", struct.pack("<Q", 0xDEAD).hex())])
        self.assertAlmostEqual(app.built, time.time() - 48 * HOUR, delta=5)
        self.assertEqual(len(units), 8)

    def test_the_newest_generation_and_what_it_links(self):
        self.assertEqual(self.live(), self.g.live)

    def test_a_dependency_rebuilt_in_place_keeps_every_unit_of_its_crate(self):
        live = self.live()
        self.assertTrue({self.g.log_a.dir, self.g.log_b.dir} <= live)

    def test_everything_built_in_the_grace_period_is_kept(self):
        self.assertEqual(self.live(grace_hours=100), self.g.live | {self.g.serde_old.dir, self.g.app_old.dir})

    def test_a_shorter_keep(self):
        live = self.live(keep_days=1)
        self.assertNotIn(self.g.app_new.dir, live, "its newest build is older than a day")
        self.assertIn(self.g.tokio.dir, live)

    def test_a_seeded_unit_still_links_its_dependents(self):
        units = cache.scan_units(str(self.profile.path))
        kind_file = self.profile.path / ".fingerprint" / self.g.serde_new.dir / self.g.serde_new.kind
        kind_file.write_text("")
        self.assertIsNone(cache.scan_units(str(self.profile.path))[self.g.serde_new.dir].fp)
        (self.profile.path / cache.SEED_MANIFEST).write_text(json.dumps({"units": {self.g.serde_new.dir: self.g.serde_new.fp}}))
        self.assertEqual(cache.scan_units(str(self.profile.path))[self.g.serde_new.dir].fp, units[self.g.serde_new.dir].fp)
        self.assertEqual(self.live(), self.g.live)


# ---------------------------------------------------------------------------------------------
# Component: plan, prune, seed
# ---------------------------------------------------------------------------------------------


class Planning(Temp):
    def setUp(self):
        super().setUp()
        self.profile = FakeProfile(self.tmp / "target/debug")
        self.g = generations(self.profile)
        p = self.profile
        self.orphans_old = [p.orphan("deps/libghost-00000000deadbeef.rlib", 48), p.orphan("build/ghost-00000000deadbeef", 48)]
        self.orphans_new = [p.orphan("deps/libfresh-00000000feedface.rlib", 1)]
        self.sessions_stale = [p.incremental("app", self.g.app_old.invoked + 1, 72), p.incremental("gone", 0, 72)]
        self.sessions_kept = [p.incremental("app", self.g.app_new.invoked, 48), p.incremental("gone", 0, 1)]

    def plan(self, **kw):
        return cache.plan_profile(str(self.profile.path), time.time(), kw.get("keep_days", 14), kw.get("grace_hours", 6))

    def test_what_is_removed_and_why(self):
        plan = self.plan()
        self.assertEqual({u.dir for u in plan.stale_units}, self.g.stale)
        removed = {}
        for path, what in plan.remove:
            removed.setdefault(what, set()).add(pathlib.Path(path))
        units = {self.profile.path / ".fingerprint" / d for d in self.g.stale}
        units |= {f for u in (self.g.serde_old, self.g.app_old, self.g.tool) for f in u.files}
        self.assertEqual(removed["unit"], units)
        self.assertEqual(removed["orphan"], set(self.orphans_old))
        self.assertEqual(removed["incremental"], set(self.sessions_stale))

    def test_sizes_leave_out_uplifted_outputs(self):
        binary = next(f for f in self.g.app_old.files if f.suffix == "")
        binary.write_bytes(b"x" * 100_000)
        before = sum(cache.plan_sizes(self.plan()).values())
        os.link(binary, self.profile.path / "app")
        self.assertLess(sum(cache.plan_sizes(self.plan()).values()), before - 90_000)

    def test_rewrite_manifest_keeps_entries_still_true(self):
        manifest = self.profile.path / cache.SEED_MANIFEST
        manifest.write_text(json.dumps({"from": "x", "units": {self.g.serde_new.dir: self.g.serde_new.fp, self.g.tokio.dir: "0" * 16,
                                                               "gone-0000000000000000": "1" * 16}}))
        cache.rewrite_manifest(str(self.profile.path), cache.scan_units(str(self.profile.path)))
        self.assertEqual(json.loads(manifest.read_text()), {"from": "x", "units": {self.g.serde_new.dir: self.g.serde_new.fp}})


class Seeding(Temp):
    """seed(): a linked worktree gets the main checkout's profiles, with this repository's units dirty."""

    def setUp(self):
        super().setUp()
        self.bin = self.tmp / "bin"
        self.bin.mkdir()
        (self.bin / "cp").write_text(COW_CP)
        (self.bin / "cp").chmod(0o755)
        patcher = mock.patch.dict(os.environ, {"PATH": f"{self.bin}{os.pathsep}{os.environ['PATH']}"})
        patcher.start()
        self.addCleanup(patcher.stop)
        self.source = self.tmp / "main/target"
        self.debug = FakeProfile(self.source / "debug")
        self.serde = self.debug.unit("serde", hours=5)
        self.app_lib = self.debug.unit("app", hours=5)
        self.app_build = self.debug.unit("app", crate="build_script_build", kind="build-script", hours=5, local=[{"RerunIfEnvChanged": {"var": "X"}}],
                                         build_dir=True)
        self.app_main = self.debug.unit("app", kind="bin", deps=[self.app_lib, self.serde], hours=5, outputs=("", ".d"))
        self.debug.incremental("app", self.app_lib.invoked, 5)
        (self.debug.path / "app").write_text("uplifted")
        (self.source / "CACHEDIR.TAG").write_text("Signature: 8a477f597d28d172789f06886806bc55\n")
        FakeProfile(self.source / "release")
        self.dest = self.tmp / "wt/target"
        patcher = mock.patch.object(cache, "repo_packages", return_value={"app"})
        patcher.start()
        self.addCleanup(patcher.stop)

    def seed(self, profiles=None, quiet=True) -> tuple[int, str]:
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            cloned = cache.seed(str(self.tmp / "wt"), str(self.dest), str(self.source), 0, quiet, profiles)
        return cloned, out.getvalue()

    def test_a_worktree_gets_a_warm_target(self):
        cloned, said = self.seed()
        self.assertEqual(cloned, 2)
        seeded = self.dest / "debug"
        self.assertRegex(said, rf"Seeded {seeded} from {self.debug.path} in \d+\.\ds \(2 units of this repository will rebuild\)")
        fingerprints = seeded / ".fingerprint"
        self.assertEqual((fingerprints / self.app_lib.dir / self.app_lib.kind).read_text(), "", "this repository's units are dirty")
        self.assertEqual((fingerprints / self.app_main.dir / self.app_main.kind).read_text(), "")
        self.assertEqual((fingerprints / self.serde.dir / self.serde.kind).read_text(), self.serde.fp, "registry crates stay fresh")
        self.assertEqual((fingerprints / self.app_build.dir / self.app_build.kind).read_text(), self.app_build.fp,
                         "a build script judged by environment variables only stays fresh")
        built = os.stat(self.debug.path / ".fingerprint" / self.app_lib.dir / self.app_lib.kind).st_mtime
        self.assertAlmostEqual(os.stat(fingerprints / self.app_lib.dir / self.app_lib.kind).st_mtime, built, delta=1)
        manifest = json.loads((seeded / cache.SEED_MANIFEST).read_text())
        self.assertEqual((manifest["from"], manifest["units"]), (str(self.debug.path), {self.app_lib.dir: self.app_lib.fp,
                                                                                         self.app_main.dir: self.app_main.fp}))
        self.assertFalse((seeded / "incremental").exists())
        self.assertFalse((seeded / "app").exists(), "uplifted binaries are the source checkout's")
        self.assertTrue((seeded / ".cargo-lock").is_file())
        self.assertTrue((self.dest / "CACHEDIR.TAG").is_file())
        self.assertEqual([p.name for p in self.dest.iterdir() if p.name.startswith(".")], [], "no half-made clone left")
        self.assertEqual(cache.live_units(cache.scan_units(str(seeded)), time.time(), 7, 6), set(cache.scan_units(str(seeded))),
                         "the manifest keeps the dirty units linked")

    def test_only_missing_and_asked_for_profiles(self):
        FakeProfile(self.dest / "debug")
        self.assertEqual(self.seed()[0], 1)
        shutil.rmtree(self.dest)
        self.assertEqual(self.seed(profiles={"debug"})[0], 1)
        self.assertEqual(sorted(p.name for p in self.dest.iterdir()), ["CACHEDIR.TAG", "debug"])

    def test_a_source_that_cargo_is_building_in(self):
        holder = os.open(self.debug.path / ".cargo-lock", os.O_RDWR)
        fcntl.flock(holder, fcntl.LOCK_EX)
        try:
            cloned, said = self.seed(quiet=False)
        finally:
            os.close(holder)
        self.assertEqual(cloned, 1)
        self.assertIn(f"{self.debug.path}: cargo is building there; not seeding debug", said)

    def test_no_copy_on_write_means_no_seed(self):
        (self.bin / "cp").write_text("#!/bin/sh\nexit 1\n")
        cloned, said = self.seed(quiet=False)
        self.assertEqual(cloned, 0)
        self.assertEqual(said, f"Not seeding from {self.source / 'debug'}: the filesystem cannot make reflinks. The first build starts cold.\n")
        self.assertEqual([p.name for p in self.dest.iterdir()], ["CACHEDIR.TAG"], "never a full copy, and nothing half-made")

    def test_nothing_to_seed_from_itself_or_nowhere(self):
        self.assertEqual(cache.seed(str(self.tmp), str(self.source), str(self.source), 0, True), 0)
        self.assertEqual(cache.seed(str(self.tmp), str(self.dest), str(self.tmp / "none"), 0, True), 0)

    def test_the_real_clone(self):
        """With this machine's own cp: a copy-on-write seed, or the reason there is none and nothing half-made."""
        with mock.patch.dict(os.environ, {"PATH": os.environ["PATH"].split(os.pathsep, 1)[1]}):
            cloned, said = self.seed(quiet=False)
        if cloned:
            self.assertEqual(cloned, 2)
            self.assertTrue((self.dest / "debug" / cache.SEED_MANIFEST).is_file())
        else:
            self.assertIn("the filesystem cannot make reflinks. The first build starts cold.", said)
            self.assertEqual([p.name for p in self.dest.iterdir()], ["CACHEDIR.TAG"])


# ---------------------------------------------------------------------------------------------
# End to end: the command in git repositories
# ---------------------------------------------------------------------------------------------


class Repository(Temp):
    """A main checkout (Cargo packages `app` and `app-macros`) with a built target/debug, and a linked worktree."""

    def setUp(self):
        super().setUp()
        self.bin = self.tmp / "bin"
        self.bin.mkdir()
        (self.bin / "cp").write_text(COW_CP)
        (self.bin / "cp").chmod(0o755)
        self.main = self.tmp / "main"
        (self.main / "crates/macros").mkdir(parents=True)
        (self.main / "Cargo.toml").write_text('[workspace]\nmembers = ["crates/*"]\n\n[package]\nname = "app"\nversion = "0.1.0"\n')
        (self.main / "crates/macros/Cargo.toml").write_text('[package]\nversion = "0.1.0"\nname = "app-macros"\n\n[dependencies]\nname = "x"\n')
        (self.main / "README.txt").write_text("not a manifest\n")
        (self.main / ".gitignore").write_text("target/\n")
        (self.main / "bin").mkdir()
        shutil.copy2(TOOL, self.main / "bin/crok-build-cache")
        git(self.tmp, "init", "-q", "-b", "main", "main")
        git(self.main, "add", "-A")
        git(self.main, "commit", "-q", "-m", "init")
        self.debug = FakeProfile(self.main / "target/debug")
        self.g = generations(self.debug)
        self.macros = self.debug.unit("app-macros", kind="proc-macro", hours=48, outputs=(".so", ".d"))

    def tool(self, *args: str, cwd=None, stdin: str | None = None, **extra: str) -> subprocess.CompletedProcess:
        return subprocess.run([sys.executable, str(TOOL), *args], cwd=cwd or self.main, input=stdin, capture_output=True, text=True, timeout=120,
                              env=env(PATH=f"{self.bin}{os.pathsep}{os.environ['PATH']}", **extra))

    def worktree(self, name: str = "wt", **extra: str) -> pathlib.Path:
        subprocess.run(["git", "worktree", "add", "-q", "-b", name, str(self.tmp / name)], cwd=self.main, check=True, capture_output=True,
                       env=env(PATH=f"{self.bin}{os.pathsep}{os.environ['PATH']}", **extra))
        return self.tmp / name

    def test_repo_packages(self):
        self.assertEqual(cache.repo_packages(str(self.main)), {"app", "app-macros"})

    def test_main_checkout_and_worktrees(self):
        wt = self.worktree()
        self.assertEqual(cache.main_checkout(str(wt / "crates")), str(self.main))
        self.assertEqual(cache.checkout_root(str(wt / "crates")), str(wt))
        self.assertEqual(cache.checkouts(str(self.main)), [str(self.main), str(wt)])
        self.assertIsNone(cache.main_checkout(str(self.tmp)))

    def test_status(self):
        proc = self.tool("status")
        self.assertEqual(proc.returncode, 0, proc.stderr)
        lines = proc.stdout.splitlines()
        self.assertEqual(lines[0].split(), ["profile", "directory", "size", "stale", "units", "(stale)"])
        self.assertTrue(lines[1].startswith(str(self.debug.path)) and lines[1].endswith(" 9 (3)"), lines[1])
        self.assertTrue(lines[2].startswith("total"))
        self.assertEqual(self.tool("status", cwd=self.tmp).stdout, "No cargo target directories found.\n")

    def test_prune_dry_run_then_prune(self):
        listing = sorted(str(p.relative_to(self.debug.path)) for p in self.debug.path.rglob("*"))
        proc = self.tool("prune", "--dry-run")
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertRegex(proc.stdout, rf"^{self.debug.path}: would free [\d.]+ [KM]?B \(3 of 9 units stale; [\d.]+ [KM]?B unit\)\n"
                                      r"Total reclaimable: [\d.]+ [KM]?B\n$")
        self.assertEqual(sorted(str(p.relative_to(self.debug.path)) for p in self.debug.path.rglob("*")), listing, "a dry run deletes nothing")
        proc = self.tool("prune")
        self.assertRegex(proc.stdout, rf"^{self.debug.path}: freed ")
        left = {p.name for p in (self.debug.path / ".fingerprint").iterdir()}
        self.assertEqual(left, self.g.live | {self.macros.dir})
        self.assertFalse(any(f.exists() for u in (self.g.serde_old, self.g.app_old, self.g.tool) for f in u.files))
        self.assertTrue(all(f.exists() for u in (self.g.serde_new, self.g.app_new, self.g.tokio) for f in u.files))
        proc = self.tool("prune", "--quiet")
        self.assertEqual(proc.stdout, "", "nothing left to free, nothing said")

    def test_a_profile_cargo_is_building_in_is_skipped(self):
        holder = os.open(self.debug.path / ".cargo-lock", os.O_RDWR)
        fcntl.flock(holder, fcntl.LOCK_EX)
        try:
            proc = self.tool("prune")
        finally:
            os.close(holder)
        self.assertIn(f"{self.debug.path}: cargo is building here; skipped\n", proc.stdout)
        self.assertEqual(len(list((self.debug.path / ".fingerprint").iterdir())), 9)

    def test_the_policy_comes_from_the_environment_or_flags(self):
        self.assertIn("(3 of 9 units stale", self.tool("prune", "-n").stdout)
        # With one day, only what was built in the grace period is left.
        self.assertIn("(8 of 9 units stale", self.tool("prune", "-n", "--keep-days", "1").stdout)
        self.assertIn("(8 of 9 units stale", self.tool("prune", "-n", CROK_BUILD_CACHE_KEEP_DAYS="1").stdout)
        self.assertIn("(1 of 9 units stale", self.tool("prune", "-n", "--grace-hours", "100").stdout)
        self.assertIn("(3 of 9 units stale", self.tool("prune", "-n", str(self.main / "target"), cwd=self.tmp).stdout, "a target given by path")

    def test_seed_a_worktree_and_prune_all(self):
        wt = self.worktree()
        proc = self.tool("seed", cwd=wt)
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertRegex(proc.stdout, rf"^Seeded {wt}/target/debug from {self.debug.path} in [\d.]+s \(3 units of this repository will rebuild\)\n$")
        seeded = wt / "target/debug/.fingerprint"
        self.assertEqual((seeded / self.macros.dir / self.macros.kind).read_text(), "")
        self.assertEqual((seeded / self.g.serde_new.dir / self.g.serde_new.kind).read_text(), self.g.serde_new.fp)
        self.assertEqual(self.tool("seed", cwd=wt).stdout, "Nothing to seed.\n")
        self.assertEqual(self.tool("seed").stdout, "This is the main checkout; nothing to seed.\n")
        self.assertEqual(self.tool("seed", "--quiet").stdout, "")

        # --worktree-keep-days applies to the linked worktree alone.
        proc = self.tool("prune", "--all", "--dry-run", "--worktree-keep-days", "1")
        lines = proc.stdout.splitlines()
        self.assertTrue(lines[0].startswith(f"{self.debug.path}: would free") and "(3 of 9 units stale" in lines[0], lines)
        self.assertTrue(lines[1].startswith(f"{wt}/target/debug: would free") and "(8 of 9 units stale" in lines[1], lines)
        proc = self.tool("prune", "--all", "--quiet")
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertTrue((self.main / "target/.crok-build-cache/prune.lock").exists())
        manifest = json.loads((wt / "target/debug" / cache.SEED_MANIFEST).read_text())
        self.assertNotIn(self.g.app_old.dir, manifest["units"], "the manifest forgets pruned units")

    def test_seed_options(self):
        wt = self.worktree()
        FakeProfile(self.main / "target/release")
        proc = self.tool("seed", str(wt), "--profile", "release", "--target-dir", "build-out")
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertEqual(sorted(p.name for p in (wt / "build-out").iterdir()), ["release"])
        proc = self.tool("seed", "--from", str(self.main / "target"), cwd=wt, CARGO_TARGET_DIR="custom")
        self.assertEqual(sorted(p.name for p in (wt / "custom").iterdir()), ["debug", "release"])
        self.assertEqual(self.tool("seed", cwd=self.tmp).returncode, 1)

    def test_git_hooks_seed_a_new_worktree_in_the_background(self):
        proc = self.tool("install-git-hooks")
        hooks = self.main / ".git/hooks"
        self.assertEqual(proc.stdout.splitlines(), [f"Installed {hooks / name}" for name in cache.GIT_HOOKS])
        for name in cache.GIT_HOOKS:
            text = (hooks / name).read_text()
            self.assertIn(cache.GIT_HOOK_MARK, text)
            self.assertIn(f'hook {name} "$@"', text)
            self.assertTrue(os.access(hooks / name, os.X_OK))
        wt = self.worktree(CROK_BUILD_CACHE_AUTO_EVERY_HOURS="-1")
        log = self.main / "target/.crok-build-cache/seed.log"
        deadline = time.monotonic() + 60
        while time.monotonic() < deadline and "Seeded" not in (log.read_text() if log.exists() else ""):
            time.sleep(0.2)
        self.assertIn(f"Seeded {wt}/target/debug from {self.debug.path}", log.read_text())
        self.assertRegex(log.read_text(), rf"^\d{{4}}-\d\d-\d\d \d\d:\d\d:\d\d seed {wt}\n")
        self.assertTrue((wt / "target/debug" / cache.SEED_MANIFEST).is_file())

        self.assertEqual(self.tool("uninstall-git-hooks").stdout.splitlines(), [f"Removed {hooks / name}" for name in cache.GIT_HOOKS])
        self.assertFalse(any((hooks / name).exists() for name in cache.GIT_HOOKS))

    def test_a_hook_of_someone_elses_is_left_alone(self):
        hooks = self.main / ".git/hooks"
        (hooks / "post-commit").write_text("#!/bin/sh\necho mine\n")
        proc = self.tool("install-git-hooks")
        self.assertIn(f"{hooks / 'post-commit'} exists and is not ours; add this line to it yourself:", proc.stdout)
        self.assertEqual((hooks / "post-commit").read_text(), "#!/bin/sh\necho mine\n")
        self.tool("uninstall-git-hooks")
        self.assertTrue((hooks / "post-commit").exists())
        self.assertFalse((hooks / "post-checkout").exists())

    def test_hooks_can_be_turned_off(self):
        self.tool("install-git-hooks")
        wt = self.worktree(CROK_BUILD_CACHE_AUTO="0")
        time.sleep(1)
        self.assertFalse((wt / "target").exists())
        self.assertFalse((self.main / "target/.crok-build-cache").exists())

    def test_the_pre_bash_hook_seeds_what_the_command_builds(self):
        FakeProfile(self.main / "target/release")
        wt = self.worktree()
        for command, expect in (("ls -la", []), ("CARGO_TARGET_DIR=/tmp/x cargo build", []), ("cargo build --release", ["debug", "release"])):
            with self.subTest(command=command):
                proc = self.tool("hook", "pre-bash", stdin=json.dumps({"cwd": str(wt), "tool_input": {"command": command}}),
                                 CROK_BUILD_CACHE_AUTO_EVERY_HOURS="-1")
                self.assertEqual((proc.returncode, proc.stdout, proc.stderr), (0, "", ""))
                self.assertEqual(sorted(p.name for p in (wt / "target").iterdir()) if (wt / "target").exists() else [], expect)

    def test_a_hook_never_fails(self):
        for stdin in ("not json", ""):
            proc = self.tool("hook", "session-start", stdin=stdin, cwd=self.tmp)
            self.assertEqual((proc.returncode, proc.stdout, proc.stderr), (0, "", ""))
        proc = self.tool("hook", "post-checkout", "0" * 40, "abc", "1", cwd=self.tmp)
        self.assertEqual(proc.returncode, 0)

    def test_auto_prune_runs_at_most_once_per_period(self):
        spawned = []
        with mock.patch.object(cache, "spawn", lambda main, argv, log: spawned.append(argv)):
            cache.start_auto_prune(str(self.main))
            cache.start_auto_prune(str(self.main))
            stamp = self.main / "target/.crok-build-cache/auto-prune.stamp"
            age(stamp, 2 * HOUR)
            cache.start_auto_prune(str(self.main))
            with mock.patch.object(cache, "AUTO_EVERY_HOURS", -1):
                age(stamp, 2 * HOUR)
                cache.start_auto_prune(str(self.main))
        self.assertEqual(spawned, [["prune", "--all", "--quiet", "--log-time"]] * 2)


if __name__ == "__main__":
    unittest.main()
