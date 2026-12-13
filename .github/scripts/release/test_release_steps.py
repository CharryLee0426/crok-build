#!/usr/bin/env python3
"""Tests of the release workflow's plan and eval steps: `python3 .github/scripts/release/test_release_steps.py`.

Each script runs as a program in a made-up checkout with GitHub Actions' variables and files set as a
runner sets them. plan.sh asks a stand-in `gh` (a merged pull request or none; the release found,
missing or unreachable) and a bare repository as origin for the tag, and must write the outputs and
summary each case calls for. eval-gate.sh runs a stand-in evals/run.py to show the arguments it
passes, and once the real runner over the real smoke suite, where a crok that does nothing must fail
the gate. eval-artifact-check.sh must delete a run folder that holds the provider key, and only then.
"""

from __future__ import annotations

import json
import os
import pathlib
import re
import shutil
import subprocess
import sys
import tarfile
import tempfile
import unittest

HERE = pathlib.Path(__file__).resolve().parent
REPO = HERE.parents[2]
GIT_ENV = {"GIT_CONFIG_GLOBAL": os.devnull, "GIT_CONFIG_NOSYSTEM": "1", "GIT_AUTHOR_NAME": "Test", "GIT_AUTHOR_EMAIL": "test@example.com",
           "GIT_COMMITTER_NAME": "Test", "GIT_COMMITTER_EMAIL": "test@example.com", "GIT_TERMINAL_PROMPT": "0"}
MD = ".md"
VERSION = "9.8.7"
TAG = f"desktop-v{VERSION}"


def clean_env(**extra: str) -> dict[str, str]:
    env = {k: v for k, v in os.environ.items() if not k.startswith(("GITHUB_", "RUNNER_", "CROK_EVAL_", "OPENROUTER_"))}
    env.update(GIT_ENV, PYTHONDONTWRITEBYTECODE="1", **extra)
    return env


def git(cwd: pathlib.Path, *args: str) -> str:
    return subprocess.run(["git", *args], cwd=cwd, check=True, capture_output=True, text=True, env=clean_env()).stdout.strip()


def executable(path: pathlib.Path, text: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text)
    path.chmod(0o755)


class Checkout(unittest.TestCase):
    """Base: tmp/repo with the release scripts at their real paths, VERSION and its notes; tmp/bin first on PATH."""

    SCRIPTS = ("plan.sh", "eval-gate.sh", "eval-artifact-check.sh")

    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.tmp = pathlib.Path(tmp.name)
        self.repo = self.tmp / "repo"
        self.bin = self.tmp / "bin"
        self.bin.mkdir()
        for name in self.SCRIPTS:
            target = self.repo / ".github/scripts/release" / name
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(HERE / name, target)
        (self.repo / "release/notes").mkdir(parents=True)
        shutil.copy2(REPO / "release/lib.sh", self.repo / "release/lib.sh")
        for name in ("check.sh", "assemble.py"):
            shutil.copy2(REPO / "release/notes" / name, self.repo / "release/notes" / name)
        (self.repo / "VERSION").write_text(VERSION + "\n")
        self.write_notes()

    def write_notes(self) -> None:
        files = subprocess.run(["bash", "-c", 'source release/lib.sh && release_files "$1"', "bash", VERSION], cwd=self.repo, check=True,
                               capture_output=True, text=True).stdout.split()
        notes = self.repo / f"release/notes/v{VERSION}"
        notes.mkdir(parents=True, exist_ok=True)
        (notes / f"en{MD}").write_text("> Every language is below.\n\n## Files\n\n" + "\n".join(f"- {f}" for f in files) + "\n")
        for code in ("zh", "ja", "es", "fr", "de"):
            (notes / f"{code}{MD}").write_text(f"Notes in {code}.\n")

    def run_step(self, name: str, *args: str, **env: str) -> subprocess.CompletedProcess:
        return subprocess.run([str(self.repo / ".github/scripts/release" / name), *args], cwd=self.tmp, capture_output=True, text=True,
                              timeout=300, env=clean_env(PATH=f"{self.bin}{os.pathsep}{os.environ['PATH']}", **env))


# ---------------------------------------------------------------------------------------------
# plan.sh
# ---------------------------------------------------------------------------------------------

FAKE_GH = """\
#!/bin/bash
# gh api PATH --jq FILTER, answered from FAKE_GH_PR and FAKE_GH_RELEASE.
printf '%s\\n' "$*" >> "$FAKE_GH_LOG"
case "$2" in
    */pulls) printf '%s\\n' "${FAKE_GH_PR:-}" ;;
    */releases/tags/*)
        case "$FAKE_GH_RELEASE" in
            404) echo "gh: Not Found (HTTP 404)" >&2; exit 1 ;;
            502) echo "gh: Bad Gateway (HTTP 502)" >&2; exit 1 ;;
            *) echo "$FAKE_GH_RELEASE" ;;
        esac ;;
    *) exit 9 ;;
esac
"""
PULLS_FILTER = '[.[] | select(.merged_at != null and .base.ref == "main")][0].number // empty'


class Plan(Checkout):
    def setUp(self):
        super().setUp()
        executable(self.bin / "gh", FAKE_GH)
        git(self.tmp, "init", "-q", "--bare", "-b", "main", "origin.git")
        git(self.repo, "init", "-q", "-b", "main")
        git(self.repo, "remote", "add", "origin", str(self.tmp / "origin.git"))
        git(self.repo, "add", "-A")
        git(self.repo, "commit", "-q", "-m", "Bump VERSION")
        self.sha = git(self.repo, "rev-parse", "HEAD")
        git(self.repo, "push", "-q", "origin", "main")
        self.output, self.summary, self.gh_log = self.tmp / "output", self.tmp / "summary", self.tmp / "gh.log"
        for path in (self.output, self.summary, self.gh_log):
            path.write_text("")

    def plan(self, event: str = "push", ref: str = "refs/heads/main", pr: str = "12", release: str = "404", dry_run: str = "",
             **env: str) -> subprocess.CompletedProcess:
        return self.run_step("plan.sh", GITHUB_OUTPUT=str(self.output), GITHUB_STEP_SUMMARY=str(self.summary), GITHUB_EVENT_NAME=event,
                             GITHUB_REPOSITORY="owner/crok", GITHUB_SHA=self.sha, GITHUB_REF=ref, GITHUB_REF_NAME=ref.rsplit("/", 1)[-1],
                             DRY_RUN=dry_run, GH_TOKEN="test-token", FAKE_GH_LOG=str(self.gh_log), FAKE_GH_PR=pr, FAKE_GH_RELEASE=release, **env)

    def outputs(self) -> list[tuple[str, str]]:
        return [tuple(line.split("=", 1)) for line in self.output.read_text().splitlines()]

    def gh_calls(self) -> list[str]:
        return self.gh_log.read_text().splitlines()

    def tag_on_origin(self, commit: str) -> None:
        git(self.repo, "tag", "-a", "-m", f"Crok {VERSION}", TAG, commit)
        git(self.repo, "push", "-q", "origin", TAG)

    def test_a_merged_pull_request_is_released(self):
        proc = self.plan()
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertEqual(self.outputs(), [("version", VERSION), ("tag", TAG), ("pr", "12"), ("release", "true"), ("publish", "true")])
        self.assertEqual(self.summary.read_text(), f"### Releasing Crok {VERSION}\n\nFrom pull request #12 at `{self.sha[:12]}`, as `{TAG}`.\n")
        self.assertIn(f"release/notes/v{VERSION}: notes of {VERSION} in 6 languages are complete", proc.stdout)
        self.assertEqual(self.gh_calls(), [f"api repos/owner/crok/commits/{self.sha}/pulls --jq {PULLS_FILTER}",
                                           f"api repos/owner/crok/releases/tags/{TAG} --jq .tag_name"])

    def test_a_push_without_a_pull_request_is_not_released(self):
        proc = self.plan(pr="")
        message = f"{self.sha} reached main without a merged pull request, so it is not released."
        self.assertEqual((proc.returncode, proc.stdout), (0, f"::notice title=No release::{message}\n"))
        self.assertEqual(self.outputs(), [("version", VERSION), ("tag", TAG), ("release", "false"), ("publish", "false")])
        self.assertEqual(self.summary.read_text(), f"### No release\n\n{message}\n")
        self.assertEqual(len(self.gh_calls()), 1)

    def test_a_version_released_already(self):
        proc = self.plan(release=TAG)
        message = f"Crok {VERSION} is released already ({TAG}). A pull request that bumps VERSION releases the next one."
        self.assertEqual((proc.returncode, proc.stdout), (0, f"::notice title=No release::{message}\n"))
        self.assertEqual(self.outputs(), [("version", VERSION), ("tag", TAG), ("pr", "12"), ("release", "false"), ("publish", "false")])

    def test_an_unanswered_question_stops_the_run(self):
        proc = self.plan(release="502")
        self.assertEqual(proc.returncode, 1)
        self.assertEqual(proc.stderr, f"release: could not ask GitHub whether {TAG} is released: gh: Bad Gateway (HTTP 502)\n")
        self.assertNotIn("release", dict(self.outputs()))

    def test_a_tag_left_on_another_commit(self):
        old = self.sha
        git(self.repo, "commit", "-q", "--allow-empty", "-m", "Later")
        self.sha = git(self.repo, "rev-parse", "HEAD")
        self.tag_on_origin(old)
        proc = self.plan()
        self.assertEqual(proc.returncode, 1)
        self.assertEqual(proc.stderr, f"release: tag {TAG} names {old}, not {self.sha}. Bump VERSION, or delete the tag if nothing was "
                                      "released from it.\n")

    def test_a_tag_on_this_commit_is_a_rerun(self):
        self.tag_on_origin(self.sha)
        proc = self.plan()
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertIn(("release", "true"), self.outputs())

    def test_a_run_by_hand_from_a_branch_must_be_a_dry_run(self):
        proc = self.plan(event="workflow_dispatch", ref="refs/heads/feature", dry_run="false")
        self.assertEqual((proc.returncode, proc.stderr), (1, "release: releases are published from main; run the workflow from "
                                                             "refs/heads/feature as a dry run\n"))
        self.output.write_text("")
        proc = self.plan(event="workflow_dispatch", ref="refs/heads/feature", dry_run="true")
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertEqual(self.outputs(), [("version", VERSION), ("tag", TAG), ("pr", ""), ("release", "true"), ("publish", "false")])
        self.assertEqual(self.summary.read_text(), f"### Dry run of Crok {VERSION}\n\nFrom feature (run by hand) at `{self.sha[:12]}`, as `{TAG}`.\n")
        self.assertEqual([c.split()[1] for c in self.gh_calls()], [f"repos/owner/crok/releases/tags/{TAG}"] * 2, "no pull request is asked for")

    def test_a_version_that_is_not_a_release_number(self):
        (self.repo / "VERSION").write_text("2.0\n")
        proc = self.plan()
        self.assertEqual((proc.returncode, proc.stderr), (1, 'release: VERSION says "2.0"; a release number is MAJOR.MINOR.PATCH\n'))
        self.assertEqual((self.outputs(), self.gh_calls()), ([], []))

    def test_missing_notes_stop_the_release_before_any_build(self):
        shutil.rmtree(self.repo / f"release/notes/v{VERSION}")
        proc = self.plan()
        self.assertEqual(proc.returncode, 1)
        self.assertIn(f"release/notes/v{VERSION} holds no notes for it", proc.stderr)
        self.assertNotIn("release", dict(self.outputs()))


# ---------------------------------------------------------------------------------------------
# eval-gate.sh
# ---------------------------------------------------------------------------------------------

FAKE_RUNNER = """\
import json, os, sys
with open(os.environ["FAKE_RUN_LOG"], "w") as log:
    json.dump({"argv": sys.argv[1:], "cwd": os.getcwd(), "key": bool(os.environ.get("OPENROUTER_API_KEY"))}, log)
sys.exit(int(os.environ.get("FAKE_RUN_EXIT", "0")))
"""
FAKE_CROK = """\
#!/bin/bash
# A release crok that answers `crok version --json` and does nothing else.
if [[ "$*" == "version --json" ]]; then echo '{"release": "9.8.7", "currentVersion": "1.0.45 (test)"}'; fi
exit 0
"""


class EvalGateSetup(Checkout):
    """Base: a build folder with the release tarball, RUNNER_TEMP, a baseline and a stand-in evals/run.py."""

    def setUp(self):
        super().setUp()
        self.build = self.tmp / "tui"
        self.build.mkdir()
        crok = self.tmp / "crok"
        executable(crok, FAKE_CROK)
        with tarfile.open(self.build / f"crok-{VERSION}-aarch64-apple-darwin.tar.gz", "w:gz") as tar:
            tar.add(crok, arcname="crok")
        self.runner_temp = self.tmp / "runner"
        self.runner_temp.mkdir()
        self.log = self.tmp / "run.json"
        baseline = self.repo / "evals/baselines/smoke.json"
        baseline.parent.mkdir(parents=True)
        baseline.write_text(json.dumps({"model": "openrouter/test/baseline-model", "cases": {}}))
        (self.repo / "evals/run.py").write_text(FAKE_RUNNER)

    def gate(self, *args: str, **env: str) -> subprocess.CompletedProcess:
        base = {"VERSION": VERSION, "RUNNER_TEMP": str(self.runner_temp), "FAKE_RUN_LOG": str(self.log), "HOME": str(self.tmp),
                "CROK_HOME": str(self.tmp / "crok-home")}
        return self.run_step("eval-gate.sh", *(args or (str(self.build),)), **{**base, **env})

    def ran(self) -> dict:
        return json.loads(self.log.read_text())


class EvalGate(EvalGateSetup):
    def test_without_a_key_it_is_skipped(self):
        proc = self.gate()
        self.assertEqual((proc.returncode, proc.stdout), (0, "::warning title=Evals skipped::the release environment has no "
                                                             "CROK_EVAL_OPENROUTER_API_KEY secret, so the smoke suite did not run\n"))
        self.assertFalse(self.log.exists())
        self.assertFalse((self.runner_temp / "eval-crok").exists())

    def test_the_smoke_suite_against_the_baseline(self):
        proc = self.gate(OPENROUTER_API_KEY="sk-or-test")
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertEqual(proc.stdout, '{"release": "9.8.7", "currentVersion": "1.0.45 (test)"}\n', "the crok under test says what it is")
        ran = self.ran()
        argv = ran["argv"]
        self.assertRegex(argv[argv.index("--run-id") + 1], rf"^release-{re.escape(VERSION)}-\d{{8}}T\d{{6}}Z$")
        argv[argv.index("--run-id") + 1] = "<run id>"
        self.assertEqual(argv, ["run", "--select", "smoke", "--model", "openrouter/test/baseline-model", "--crok",
                                str(self.runner_temp / "eval-crok/crok"), "--trials", "2", "--jobs", "4", "--run-id", "<run id>",
                                "--out", str(self.repo / "target/evals/release"), "--gate", "evals/baselines/smoke.json", "--max-drop", "0.20"])
        self.assertEqual((ran["cwd"], ran["key"]), (str(self.repo), True))

    def test_another_model_and_margin(self):
        proc = self.gate(OPENROUTER_API_KEY="k", CROK_EVAL_MODEL="openrouter/other/model", CROK_EVAL_MAX_DROP="0.05")
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertTrue(proc.stdout.startswith("::warning title=Eval model differs from the baseline::CROK_EVAL_MODEL is openrouter/other/model "
                                               "but evals/baselines/smoke.json was measured with openrouter/test/baseline-model; a drop may be "
                                               "the model's, not crok's\n"))
        argv = self.ran()["argv"]
        self.assertEqual((argv[argv.index("--model") + 1], argv[argv.index("--max-drop") + 1]), ("openrouter/other/model", "0.05"))

    def test_without_a_baseline_the_run_gates_nothing(self):
        (self.repo / "evals/baselines/smoke.json").unlink()
        proc = self.gate(OPENROUTER_API_KEY="k")
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertIn("::warning title=No eval baseline::evals/baselines/smoke.json is missing; the run is reported but gates nothing\n", proc.stdout)
        argv = self.ran()["argv"]
        self.assertNotIn("--gate", argv)
        self.assertEqual(argv[argv.index("--model") + 1], "openrouter/meta/muse-spark-1.3-contributor")

    def test_a_regression_fails_the_step(self):
        proc = self.gate(OPENROUTER_API_KEY="k", FAKE_RUN_EXIT="1")
        self.assertEqual(proc.returncode, 1)

    def test_what_it_needs(self):
        (self.build / f"crok-{VERSION}-aarch64-apple-darwin.tar.gz").unlink()
        proc = self.gate(OPENROUTER_API_KEY="k")
        self.assertNotEqual(proc.returncode, 0)
        self.assertFalse(self.log.exists(), "no run without the release's crok")
        proc = self.run_step("eval-gate.sh", VERSION=VERSION)
        self.assertNotEqual(proc.returncode, 0)
        self.assertIn("usage: eval-gate.sh BUILD_DIR", proc.stderr)
        proc = self.run_step("eval-gate.sh", str(self.build))
        self.assertNotEqual(proc.returncode, 0)
        self.assertIn("VERSION is not set", proc.stderr)


class EvalGateEndToEnd(EvalGateSetup):
    """The real evals/run.py, suites and smoke baseline, with a release crok that does nothing."""

    def setUp(self):
        super().setUp()
        (self.repo / "evals/run.py").unlink()
        shutil.rmtree(self.repo / "evals")
        shutil.copytree(REPO / "evals", self.repo / "evals", ignore=shutil.ignore_patterns("__pycache__", "test_*.py"))

    def test_a_crok_that_does_nothing_fails_the_gate(self):
        proc = self.gate(OPENROUTER_API_KEY="sk-or-test")
        self.assertEqual(proc.returncode, 1, proc.stdout[-2000:] + proc.stderr[-2000:])
        report = json.loads((self.repo / "target/evals/release/report.json").read_text())
        baseline = json.loads((REPO / "evals/baselines/smoke.json").read_text())
        self.assertRegex(report["run_id"], rf"^release-{re.escape(VERSION)}-\d{{8}}T\d{{6}}Z$")
        self.assertEqual(report["model"], baseline["model"])
        self.assertEqual(report["pass_at_1"], 0.0)
        self.assertEqual(set(report["cases"]), set(baseline["cases"]))
        self.assertNotIn("sk-or-test", proc.stdout + proc.stderr)


# ---------------------------------------------------------------------------------------------
# eval-artifact-check.sh
# ---------------------------------------------------------------------------------------------


class ArtifactCheck(Checkout):
    def setUp(self):
        super().setUp()
        self.run_dir = self.tmp / "target/evals/release"
        (self.run_dir / "run-1/trial-1").mkdir(parents=True)
        (self.run_dir / "run-1/report.json").write_text('{"pass_at_1": 1.0}\n')
        (self.run_dir / "run-1/trial-1/transcript.jsonl").write_text('{"type": "assistant", "text": "done"}\n')
        self.scratch = self.tmp / "scratch"
        self.scratch.mkdir()

    def check(self, *args: str, **env: str) -> subprocess.CompletedProcess:
        return self.run_step("eval-artifact-check.sh", *(args or (str(self.run_dir),)), TMPDIR=str(self.scratch), **env)

    def test_nothing_to_look_for(self):
        self.assertEqual(self.check().returncode, 0)
        self.assertEqual(self.check(OPENROUTER_API_KEY="").returncode, 0)
        self.assertTrue(self.run_dir.is_dir())
        self.assertEqual(self.check(str(self.tmp / "none"), OPENROUTER_API_KEY="sk-or-key").returncode, 0, "no run folder")

    def test_a_clean_run_folder_is_kept(self):
        proc = self.check(OPENROUTER_API_KEY="sk-or-v1-0123456789abcdef")
        self.assertEqual((proc.returncode, proc.stdout), (0, ""))
        self.assertTrue((self.run_dir / "run-1/report.json").is_file())
        self.assertEqual(list(self.scratch.iterdir()), [], "the key's temp file is removed")

    def test_a_folder_holding_the_key_is_deleted(self):
        key = "sk-or-v1-0123456789abcdef"
        (self.run_dir / "run-1/trial-1/transcript.jsonl").write_text(f'{{"cmd": "curl -H \'Authorization: Bearer {key}\'"}}\n')
        (self.run_dir / "run-1/trial-1/core").write_bytes(b"\x00\xff\xfe" + key.encode() + b"\x00\x01")
        proc = self.check(OPENROUTER_API_KEY=key)
        self.assertEqual(proc.returncode, 1)
        self.assertEqual(proc.stdout, f"::error title=Provider key in the eval output::2 file(s) under {self.run_dir} held the key the trials ran "
                                      "with. The folder was deleted and is not uploaded. Replace the CROK_EVAL_OPENROUTER_API_KEY secret with a "
                                      "new key.\n")
        self.assertFalse(self.run_dir.exists())
        self.assertNotIn(key, proc.stdout + proc.stderr)
        self.assertEqual(list(self.scratch.iterdir()), [])

    def test_the_key_is_matched_as_text_not_a_pattern(self):
        key = "sk-or-v1-a.b*c"
        (self.run_dir / "run-1/trial-1/transcript.jsonl").write_text("sk-or-v1-aXbbbc\n")
        self.assertEqual(self.check(OPENROUTER_API_KEY=key).returncode, 0)
        (self.run_dir / "run-1/trial-1/transcript.jsonl").write_text(f"…{key}…\n")
        self.assertEqual(self.check(OPENROUTER_API_KEY=key).returncode, 1)

    def test_a_run_folder_is_required(self):
        proc = self.run_step("eval-artifact-check.sh")
        self.assertNotEqual(proc.returncode, 0)
        self.assertIn("usage: eval-artifact-check.sh RUN_DIR", proc.stderr)


if __name__ == "__main__":
    unittest.main()
