#!/usr/bin/env python3
"""Tests of stack.py's own logic, without Grafana: `python3 observability/agento11y/test_stack.py`."""

from __future__ import annotations

import importlib.util
import json
import pathlib
import tempfile
import unittest
from unittest import mock

HERE = pathlib.Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("agento11y_stack", HERE / "stack.py")
stack = importlib.util.module_from_spec(spec)
spec.loader.exec_module(stack)


def score(score_id: str, evaluator: str, generation: str) -> dict:
    return {"score_id": score_id, "evaluator_id": evaluator, "generation_id": generation}


class Backfill(unittest.TestCase):
    def test_a_generation_scored_under_several_keys_is_done(self):
        # One evaluator, two output keys: neither score id is the bare "backfill-<evaluator>-<generation>".
        lines = [json.dumps(score("backfill-judge-g1-helpfulness", "judge", "g1")),
                 json.dumps(score("backfill-judge-g1-safety", "judge", "g1")),
                 "",
                 json.dumps(score("backfill-length-g2", "length", "g2"))]
        done, pending = stack.backfill_state(lines, {"backfill-judge-g1-helpfulness", "backfill-judge-g1-safety",
                                                     "backfill-length-g2"})
        self.assertEqual(done, {("judge", "g1"), ("length", "g2")})
        self.assertEqual(pending, [])

    def test_scores_that_never_reached_the_api_are_pending(self):
        lines = [json.dumps(score("a", "judge", "g1")), json.dumps(score("b", "judge", "g2"))]
        done, pending = stack.backfill_state(lines, {"a"})
        self.assertEqual(done, {("judge", "g1"), ("judge", "g2")}, "computed is not tested again")
        self.assertEqual([s["score_id"] for s in pending], ["b"], "but it is sent again")

    def test_only_an_export_that_succeeded_is_recorded(self):
        scores = [score("a", "judge", "g1"), score("b", "judge", "g2")]
        with tempfile.TemporaryDirectory() as tmp:
            exported = pathlib.Path(tmp) / "exported.txt"
            target = ("https://ingest.invalid", {"Authorization": "Basic x"})
            with mock.patch.object(stack, "EXPORTED_FILE", exported), mock.patch.object(stack, "ingest_target", return_value=target):
                with mock.patch("urllib.request.urlopen", side_effect=OSError("no network")):
                    self.assertIn("export failed", stack.export_scores(scores))
                self.assertFalse(exported.exists())

                answer = mock.MagicMock()
                answer.__enter__.return_value.read.return_value = b'{"accepted": 2}'
                with mock.patch("urllib.request.urlopen", return_value=answer):
                    self.assertIn("accepted 2", stack.export_scores(scores))
                self.assertEqual(exported.read_text().split(), ["a", "b"])


class Alerts(unittest.TestCase):
    WANTED = [{"uid": "cost", "title": "Cost", "needs_metric": "crok_cost"},
              {"uid": "errors", "title": "Errors", "needs_metric": "crok_errors"},
              {"uid": "new", "title": "New", "needs_metric": "crok_new"}]

    def test_an_installed_rule_stays_while_its_metric_is_out_of_sight(self):
        installed = [{"uid": "errors", "title": "Errors (as installed)", "id": 7}]
        rules, notes = stack.alert_rules(self.WANTED, {"crok_cost"}, installed)
        self.assertEqual(rules, [{"uid": "cost", "title": "Cost"}, installed[0]])
        self.assertEqual([note.split(": ", 1)[1].split(",")[0] for note in notes], ["Cost", "kept as installed", "skipped"])
        self.assertIn("needs_metric", self.WANTED[0], "the configuration is not changed")

    def test_every_rule_is_installed_fresh_when_its_metric_is_there(self):
        rules, _ = stack.alert_rules(self.WANTED, {"crok_cost", "crok_errors", "crok_new"}, [{"uid": "errors", "title": "old"}])
        self.assertEqual([rule["title"] for rule in rules], ["Cost", "Errors", "New"])


if __name__ == "__main__":
    unittest.main()
