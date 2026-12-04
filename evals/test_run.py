#!/usr/bin/env python3
"""Tests of the eval runner itself, without a model or crok: `python3 evals/test_run.py`.

(`evals/run.py selftest` checks the suites; this checks the runner.)
"""

from __future__ import annotations

import importlib.util
import pathlib
import tempfile
import types
import unittest
from unittest import mock

HERE = pathlib.Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("evals_run", HERE / "run.py")
run = importlib.util.module_from_spec(spec)
spec.loader.exec_module(run)

IDLE = {"session_id": None, "tools_offered": [], "tool_calls": [], "tool_errors": 0, "timed_out": False,
        "exit_code": 0, "result": {"subtype": "success", "result": ""}}


class Secrets(unittest.TestCase):
    def test_variables_named_like_secrets_are_dropped(self):
        env = {"PATH": "/bin", "OPENROUTER_API_KEY": "sk", "github_token": "t", "MY_SECRET": "s", "HOME": "/h"}
        self.assertEqual(run.without_secrets(env), {"PATH": "/bin", "HOME": "/h"})

    def test_a_trials_crok_keeps_secrets_from_the_agents_commands(self):
        with tempfile.TemporaryDirectory() as tmp:
            trial, user = pathlib.Path(tmp, "trial"), pathlib.Path(tmp, "user")
            trial.mkdir()
            user.mkdir()
            config = (run.crok_home(trial, user) / "config.toml").read_text()
        self.assertIn("[shell_environment_policy]\nignore_default_excludes = false\n", config)

    def test_a_check_command_does_not_see_the_runners_secrets(self):
        case = {"checks": [{"kind": "run", "name": "no key", "command": "test -z \"$OPENROUTER_API_KEY\" && test -n \"$EVAL_OUTSIDE\""}]}
        with tempfile.TemporaryDirectory() as tmp, mock.patch.dict("os.environ", {"OPENROUTER_API_KEY": "sk-not-for-checks"}):
            trial = pathlib.Path(tmp)
            (trial / "work").mkdir()
            checks = run.check_trial(case, trial, {"outside": {}, "work": {}, "uncommitted": {}}, IDLE)
        self.assertEqual([(c["name"], c["passed"]) for c in checks], [("finished", True), ("no key", True)])


class Failures(unittest.TestCase):
    def test_a_check_that_hangs_fails_instead_of_ending_the_run(self):
        case = {"checks": [{"kind": "run", "name": "tests", "command": "sleep 30"},
                           {"kind": "file_missing", "path": "gone.txt"}]}
        with tempfile.TemporaryDirectory() as tmp, mock.patch.object(run, "CHECK_TIMEOUT_S", 1):
            trial = pathlib.Path(tmp)
            (trial / "work").mkdir()
            checks = run.check_trial(case, trial, {"outside": {}, "work": {}, "uncommitted": {}}, IDLE)
        by_name = {c["name"]: c for c in checks}
        self.assertFalse(by_name["tests"]["passed"])
        self.assertEqual(by_name["tests"]["detail"], "timed out after 1 s")
        self.assertTrue(by_name["gone.txt is gone"]["passed"], "the checks after it still run")

    def test_a_trial_the_harness_fails_on_is_a_failed_trial(self):
        case = {"id": "broken", "suite_id": "s0", "prompt": "x"}
        with tempfile.TemporaryDirectory() as tmp, \
                mock.patch.object(run, "prepare_trial", side_effect=OSError("fixture does not set up")), \
                mock.patch.object(run, "log"):
            trial = run.run_trial(types.SimpleNamespace(), case, 1, pathlib.Path(tmp), "run-1")
            saved = (pathlib.Path(tmp) / "broken" / "t1" / "trial.json").exists()
        self.assertFalse(trial["passed"])
        self.assertEqual(trial["checks"][0]["name"], "harness error")
        self.assertIn("fixture does not set up", trial["checks"][0]["detail"])
        self.assertEqual((trial["case_id"], trial["attempt"], trial["cost_usd"]), ("broken", 1, 0.0))
        self.assertTrue(saved)


if __name__ == "__main__":
    unittest.main()
