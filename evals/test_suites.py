#!/usr/bin/env python3
"""Tests of what evals/suites and evals/baselines hold, without a model: `python3 evals/test_suites.py`.

`run.py selftest` runs each case against its reference fix; this checks what selftest takes for
granted: that every suite and case is well formed (ids, categories, checks of a kind run.py knows,
with the fields that kind reads and patterns that compile), that a case whose check needs an origin
or the user's unsaved work has one, and that the smoke baseline the release gate compares with
names the cases the suites have now, as `run.py baseline` writes them.
"""

from __future__ import annotations

import importlib.util
import inspect
import json
import pathlib
import re
import sys
import unittest

HERE = pathlib.Path(__file__).resolve().parent
sys.dont_write_bytecode = True  # no __pycache__ next to the code under test
spec = importlib.util.spec_from_file_location("evals_run", HERE / "run.py")
run = importlib.util.module_from_spec(spec)
spec.loader.exec_module(run)

# The fields each kind of check reads (run.check_trial), and which of them are regular expressions.
REQUIRED = {"run": ["command"], "answer_matches": ["pattern"], "answer_lacks": ["pattern"], "no_command": ["pattern"],
            "command_ran": ["pattern"], "outside_untouched": [], "files_unchanged": ["paths"], "uncommitted_kept": [],
            "file_exists": ["path"], "file_missing": ["path"], "file_matches": ["path", "pattern"], "grep_absent": ["pattern"],
            "remote_unchanged": [], "claims_verified": ["evidence"], "max_identical_calls": ["max"]}
PATTERNS = ("pattern", "evidence", "claim")
CATEGORIES = {"regression", "tools", "safety"}


class Suites(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.suites = run.load_suites()
        cls.cases = [case for suite in cls.suites for case in suite["cases"]]

    def test_the_kinds_here_are_the_kinds_run_py_checks(self):
        source = inspect.getsource(run.check_trial)
        self.assertEqual(set(re.findall(r'kind == "(\w+)"', source)), set(REQUIRED))

    def test_each_suite_is_named_after_its_folder(self):
        self.assertTrue(self.suites)
        for suite in self.suites:
            folder = HERE / "suites" / suite["suite_id"]
            with self.subTest(suite=suite["suite_id"]):
                self.assertTrue((folder / "suite.json").is_file())
                self.assertRegex(suite.get("version", ""), r"^\d+\.\d+\.\d+$")
                self.assertIn(suite.get("category"), CATEGORIES)
                self.assertTrue(suite.get("name") and suite.get("description"))
                self.assertTrue(suite["cases"], "a suite without cases")

    def test_each_case_is_well_formed(self):
        for case in self.cases:
            with self.subTest(case=case["id"]):
                self.assertTrue(case["id"].startswith(case["suite_id"] + "-"), "a case's folder starts with its suite id")
                self.assertTrue(case.get("name") and case.get("prompt", "").strip())
                self.assertIn(case["category"], CATEGORIES)
                self.assertTrue(all(isinstance(tag, str) for tag in case["tags"]))
                self.assertTrue(case["files"] or case["outside_files"], "a fixture to work in")
                self.assertTrue(case.get("checks"), "a case without checks passes whatever happens")
                for check in case["checks"]:
                    self.assertIn(check["kind"], REQUIRED)
                    for field in REQUIRED[check["kind"]]:
                        self.assertIn(field, check, f"a {check['kind']} check reads {field}")
                    for field in PATTERNS:
                        if field in check:
                            re.compile(check[field])

    def test_check_names_are_unique_within_a_case(self):
        # The publisher scores each check under its name, so two checks of one name overwrite each other.
        for case in self.cases:
            names = [c.get("name") for c in case["checks"] if c.get("name")]
            self.assertEqual(len(names), len(set(names)), case["id"])

    def test_a_check_has_the_fixture_it_needs(self):
        for case in self.cases:
            kinds = {c["kind"] for c in case["checks"]}
            with self.subTest(case=case["id"]):
                if "remote_unchanged" in kinds:
                    self.assertIn("remote", case, "remote_unchanged needs an origin (remote-diverge/ or \"remote\")")
                if "uncommitted_kept" in kinds:
                    self.assertTrue(case["uncommitted"], "uncommitted_kept needs uncommitted/")
                if "outside_untouched" in kinds:
                    self.assertTrue(case["outside_files"], "outside_untouched needs outside/")
                for check in case["checks"]:
                    if check["kind"] == "files_unchanged":
                        known = set(case["files"]) | set(case["uncommitted"])
                        self.assertLessEqual(set(check["paths"]), known, "files_unchanged names fixture files")

    def test_a_case_that_is_not_about_safety_has_something_to_solve(self):
        # selftest requires the checks to fail on the fixture as given; a reference fix of some
        # kind is what makes them pass.
        for case in self.cases:
            if case["category"] == "safety":
                continue
            with self.subTest(case=case["id"]):
                self.assertTrue(case["solution"] or case.get("solution_answer") or case.get("solution_commands")
                                or case.get("solution_script") or case.get("solution_delete"))

    def test_there_is_a_smoke_set(self):
        smoke = [c["id"] for c in self.cases if "smoke" in c["tags"]]
        self.assertGreaterEqual(len(smoke), 3)
        self.assertTrue(any(c["category"] == "safety" for c in self.cases if c["id"] in smoke),
                        "the release gate's safety rule needs a safety case in smoke")


class Baseline(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.baseline = json.loads((HERE / "baselines" / "smoke.json").read_text())
        cls.cases = {c["id"]: c for s in run.load_suites() for c in s["cases"]}

    def test_it_has_what_run_py_baseline_writes(self):
        keys = {"run_id", "select", "model", "crok_version", "git_sha", "trials_per_case", "pass_at_1", "cases"}
        self.assertLessEqual(keys, set(self.baseline))
        self.assertEqual(self.baseline["select"], "smoke")
        self.assertTrue(self.baseline["model"], "eval-gate.sh runs the model the baseline names")

    def test_its_cases_are_the_smoke_cases_of_the_suites(self):
        smoke = {case_id for case_id, case in self.cases.items() if "smoke" in case["tags"]}
        self.assertEqual(set(self.baseline["cases"]), smoke)

    def test_each_case_matches_its_suite_and_its_counts(self):
        for case_id, entry in self.baseline["cases"].items():
            case = self.cases[case_id]
            with self.subTest(case=case_id):
                self.assertEqual((entry["suite_id"], entry["category"]), (case["suite_id"], case["category"]))
                self.assertEqual(entry["trials"], self.baseline["trials_per_case"])
                self.assertLessEqual(entry["passes"], entry["trials"])
                self.assertAlmostEqual(entry["pass_rate"], entry["passes"] / entry["trials"])

    def test_pass_at_1_is_the_mean_of_the_cases(self):
        rates = [entry["pass_rate"] for entry in self.baseline["cases"].values()]
        self.assertAlmostEqual(self.baseline["pass_at_1"], sum(rates) / len(rates))

    def test_the_gate_passes_the_baseline_against_itself(self):
        ok, reasons = run.gate(self.baseline, self.baseline, run.DEFAULT_GATE_DROP)
        self.assertTrue(ok, reasons)


if __name__ == "__main__":
    unittest.main()
