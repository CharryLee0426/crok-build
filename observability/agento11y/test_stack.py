#!/usr/bin/env python3
"""Tests of stack.py's own logic, without Grafana: `python3 observability/agento11y/test_stack.py`.

Unit tests call its helpers on made-up documents (gcx's output, evaluator templates, scores).
Component tests put a stand-in `gcx` first on PATH that answers from a table of routes and records
every call with its body, and run each command (apply, backfill, report, alerts, slos, dashboards,
duplicates, inventory) against it in-process, with the files it reads and writes moved to a temp
folder; scores go to a local ingest server. End-to-end tests run `stack.py apply --dry-run` as a
program over the real stack.json, and check that stack.json, alerts.json and slos.json hold what
the commands rely on.
"""

from __future__ import annotations

import base64
import datetime as dt
import http.server
import importlib.util
import io
import json
import os
import pathlib
import re
import subprocess
import sys
import tempfile
import textwrap
import threading
import unittest
from contextlib import redirect_stderr, redirect_stdout
from unittest import mock

HERE = pathlib.Path(__file__).resolve().parent
sys.dont_write_bytecode = True  # no __pycache__ next to the code under test
spec = importlib.util.spec_from_file_location("agento11y_stack", HERE / "stack.py")
stack = importlib.util.module_from_spec(spec)
spec.loader.exec_module(stack)

EVAL = stack.PLUGIN_EVAL
QUERY = stack.PLUGIN + "/query"


def score(score_id: str, evaluator: str, generation: str) -> dict:
    return {"score_id": score_id, "evaluator_id": evaluator, "generation_id": generation}


# A stand-in for gcx: answers `gcx api PATH -X METHOD ...` and other commands from the routes in
# $FAKE_GCX_ROUTES, and appends each call (its arguments and the JSON body it was given) to
# $FAKE_GCX_LOG. A route is {"out": document or text, "exit": status, "err": text, "hint": bool},
# or a list of those answered in turn (the last one repeats).
FAKE_GCX = textwrap.dedent('''\
    #!/usr/bin/env python3
    import json, os, sys
    args = sys.argv[1:]
    body = None
    for flag in ("-d", "-f"):
        if flag in args:
            name = args[args.index(flag) + 1].lstrip("@")
            with open(name) as f:
                body = json.load(f)
    if args[0] == "api":
        method = args[args.index("-X") + 1] if "-X" in args else "GET"
        keys = [method + " " + args[1]]
    else:
        words = []
        for arg in args:
            if arg.startswith("-"):
                break
            words.append(arg)
        keys = [" ".join(words[:n]) for n in range(len(words), 0, -1)]
    log = os.environ["FAKE_GCX_LOG"]
    with open(log, "a") as f:
        f.write(json.dumps({"args": args, "key": keys[0], "body": body}) + "\\n")
    with open(os.environ["FAKE_GCX_ROUTES"]) as f:
        routes = json.load(f)
    key = next((k for k in keys if k in routes), None)
    if key is None:
        sys.stderr.write("fake gcx: no route for " + keys[0] + "\\n")
        sys.exit(9)
    route = routes[key]
    if isinstance(route, list):
        state_file = log + ".state"
        state = json.load(open(state_file)) if os.path.exists(state_file) else {}
        n = state.get(key, 0)
        state[key] = n + 1
        json.dump(state, open(state_file, "w"))
        route = route[min(n, len(route) - 1)]
    if route.get("hint"):
        print(json.dumps({"class": "hint", "message": "agent mode"}))
    out = route.get("out", {})
    print(out if isinstance(out, str) else json.dumps(out))
    sys.stderr.write(route.get("err", ""))
    sys.exit(route.get("exit", 0))
    ''')


class FakeGcx:
    """The stand-in gcx on PATH for the duration of a test."""

    def __init__(self, test: unittest.TestCase, routes: dict):
        tmp = tempfile.TemporaryDirectory()
        test.addCleanup(tmp.cleanup)
        self.dir = pathlib.Path(tmp.name)
        (self.dir / "bin").mkdir()
        gcx = self.dir / "bin" / "gcx"
        gcx.write_text(FAKE_GCX)
        gcx.chmod(0o755)
        self.routes_file, self.log = self.dir / "routes.json", self.dir / "calls.jsonl"
        self.routes_file.write_text(json.dumps(routes))
        self.env = {"PATH": f"{self.dir / 'bin'}{os.pathsep}{os.environ['PATH']}",
                    "FAKE_GCX_ROUTES": str(self.routes_file), "FAKE_GCX_LOG": str(self.log)}
        patcher = mock.patch.dict("os.environ", self.env)
        patcher.start()
        test.addCleanup(patcher.stop)

    def calls(self) -> list[dict]:
        return [json.loads(line) for line in self.log.read_text().splitlines()] if self.log.exists() else []

    def keys(self, method: str | None = None) -> list[str]:
        return [c["key"] for c in self.calls() if method is None or c["key"].startswith(method + " ")]

    def body(self, key: str):
        return next(c["body"] for c in self.calls() if c["key"] == key)


class IngestServer:
    """A local stand-in for the ingest API's scores:export; records each request."""

    def __init__(self, test: unittest.TestCase, status: int = 200):
        self.requests, self.status = [], status
        outer = self

        class Handler(http.server.BaseHTTPRequestHandler):
            def log_message(self, *args):
                pass

            def do_POST(self):
                body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
                outer.requests.append((self.path, dict(self.headers), body))
                data = json.dumps({"accepted": len(body.get("scores", []))}).encode()
                self.send_response(outer.status)
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)

        self.server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        test.addCleanup(self.server.server_close)
        test.addCleanup(self.server.shutdown)
        self.url = f"http://127.0.0.1:{self.server.server_address[1]}"


def quiet(fn, *args):
    """Runs fn, returning (its result, stdout, stderr)."""
    out, err = io.StringIO(), io.StringIO()
    with redirect_stdout(out), redirect_stderr(err):
        result = fn(*args)
    return result, out.getvalue(), err.getvalue()


def args(**kw):
    return stack.argparse.Namespace(**kw)


# ---------------------------------------------------------------------------------------------
# Unit
# ---------------------------------------------------------------------------------------------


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

    def test_nothing_to_export_and_no_token(self):
        self.assertEqual(stack.export_scores([]), "nothing to export")
        with mock.patch.object(stack, "ingest_target", return_value=None):
            self.assertIn("no sigil:write token", stack.export_scores([score("a", "e", "g")]))

    def test_ingest_target_reads_the_crok_home_file_and_the_environment_wins(self):
        with tempfile.TemporaryDirectory() as tmp:
            pathlib.Path(tmp, "agento11y.env").write_text(
                "# comment\nexport AGENTO11Y_ENDPOINT=\"https://ingest.example/\"\nAGENTO11Y_AUTH_TENANT_ID='12'\n"
                "AGENTO11Y_AUTH_TOKEN=from-file\n")
            env = {k: v for k, v in os.environ.items() if not k.startswith("AGENTO11Y_")}
            with mock.patch.dict("os.environ", {**env, "CROK_HOME": tmp, "AGENTO11Y_AUTH_TOKEN": "from-env"}, clear=True):
                endpoint, headers = stack.ingest_target()
            self.assertEqual(endpoint, "https://ingest.example")
            self.assertEqual(headers["Authorization"], "Basic " + base64.b64encode(b"12:from-env").decode())
            with mock.patch.dict("os.environ", {**env, "CROK_HOME": str(pathlib.Path(tmp, "none"))}, clear=True):
                self.assertIsNone(stack.ingest_target())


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

    def test_fill_replaces_placeholders_anywhere_in_the_document(self):
        doc = {"uid": "${prom}", "data": [{"expr": "x{le=\"${le}\"}", "keep": "${other}"}]}
        self.assertEqual(stack.fill(doc, {"prom": "p1", "le": "2.5"}),
                         {"uid": "p1", "data": [{"expr": "x{le=\"2.5\"}", "keep": "${other}"}]})


class GcxOutput(unittest.TestCase):
    """Reading what gcx prints."""

    def test_parse_json_skips_hint_lines_and_keeps_the_last_document(self):
        text = '{"class": "hint", "message": "x"}\n{"a": 1}\n  [1, 2]\n'
        self.assertEqual(stack.parse_json(text), [1, 2])
        self.assertEqual(stack.parse_json('{"class": "hint"}\n{"items": []} trailing words'), {"items": []})
        self.assertIsNone(stack.parse_json(""))
        self.assertIsNone(stack.parse_json('{"class": "hint"}'))
        self.assertIsNone(stack.parse_json("Error: not signed in"))

    def test_items_finds_the_list_in_any_envelope(self):
        self.assertEqual(stack.items([1]), [1])
        for key in ("items", "data", "evaluators", "hook_rules", "conversations", "slos", "datasources"):
            self.assertEqual(stack.items({key: [key]}), [key])
        self.assertEqual(stack.items({"data": {"not": "a list"}}), [])
        self.assertEqual(stack.items(None), [])

    def test_spec_and_field(self):
        self.assertEqual(stack.spec({"spec": {"a": 1}, "metadata": {}}), {"a": 1})
        self.assertEqual(stack.spec({"a": 1}), {"a": 1})
        self.assertEqual(stack.spec([1]), {})
        self.assertEqual(stack.field({"a": "", "b": None, "c": 0}, "a", "b", "c"), 0, "only None and '' are missing")
        self.assertEqual(stack.field({"a": ""}, "a", default="d"), "d")
        self.assertEqual(stack.field("not a dict", "a", default="d"), "d")


class Selection(unittest.TestCase):
    """Which generations a rule's selector and agent match pick, and the judge sample."""

    TEXT = {"output": [{"parts": [{"text": "Here is the answer."}]}]}
    CALLS = {"output": [{"parts": [{"text": "  "}, {"tool_call": {"name": "ls"}}]}]}
    BOTH = {"output": [{"parts": [{"text": "Running it."}]}, {"parts": [{"tool_call": {}}]}]}

    def test_generation_parts(self):
        self.assertEqual(stack.generation_parts(self.TEXT), (True, False))
        self.assertEqual(stack.generation_parts(self.CALLS), (False, True))
        self.assertEqual(stack.generation_parts(self.BOTH), (True, True))
        self.assertEqual(stack.generation_parts({"output": None}), (False, False))

    def test_selectors(self):
        empty = {"output": []}
        cases = {"all_assistant_generations": [True, True, True, False], "tool_call_steps": [False, True, True, False],
                 "user_visible_turn": [True, False, False, False], "turn": [True, False, False, False],
                 "no_such_selector": [False, False, False, False]}
        for selector, wanted in cases.items():
            self.assertEqual([stack.selected(selector, g) for g in (self.TEXT, self.CALLS, self.BOTH, empty)], wanted, selector)
        self.assertFalse(stack.selected("user_visible_turn", {**self.TEXT, "error": "overloaded"}), "a failed answer is no turn")

    def test_agent_patterns(self):
        self.assertTrue(stack.matches_agent(["crok", "crok/*"], "crok/explore"))
        self.assertFalse(stack.matches_agent(["crok", "crok/*"], "crokx"))
        self.assertFalse(stack.matches_agent(["crok"], None))
        self.assertTrue(stack.matches_agent(["*"], ""))

    def test_the_judge_sample_is_deterministic_and_about_the_rate(self):
        self.assertEqual(stack.sampled("g1", "e1", 0.3), stack.sampled("g1", "e1", 0.3))
        picked = sum(stack.sampled(f"gen-{n}", "judge", 0.25) for n in range(4000))
        self.assertTrue(850 < picked < 1150, picked)
        self.assertFalse(any(stack.sampled(f"g{n}", "e", 0.0) for n in range(100)))
        self.assertTrue(all(stack.sampled(f"g{n}", "e", 1.0) for n in range(100)))

    def test_evaluator_kinds(self):
        config = {"evaluators": [{"evaluator_id": "a", "kind": "regex"}, {"evaluator_id": "b", "judge": "fast"},
                                 {"evaluator_id": "c", "template": "t"}]}
        self.assertEqual(stack.evaluator_kinds(config), {"a": "regex", "b": "llm_judge", "c": "deterministic"})


class Evaluators(unittest.TestCase):
    """The evaluator body apply sends, from stack.json and the stack's templates."""

    TEMPLATE = {"latest_version": "3", "description": "Checks length",
                "versions": [{"kind": "heuristic", "output_keys": [{"key": "ok", "description": "old"}],
                              "config": {"root": {"rules": [{"type": "max_length", "value": 100}, {"type": "min_length", "value": 1}]}}}]}

    def test_a_template_is_forked_with_its_length_bound_and_reason(self):
        ev = {"evaluator_id": "crok_len", "template": "template.len", "max_length": 4000, "why": "long answers"}
        with mock.patch.object(stack, "gcx_api", return_value=json.loads(json.dumps(self.TEMPLATE))) as api:
            body = stack.desired_evaluator(ev, {})
        api.assert_called_once_with(f"{EVAL}/templates/template.len")
        self.assertEqual(body["kind"], "heuristic")
        self.assertEqual(body["config"]["root"]["rules"], [{"type": "max_length", "value": 4000}, {"type": "min_length", "value": 1}])
        self.assertEqual(body["output_keys"], [{"key": "ok", "description": "True if the response is between 1 and 4000 bytes"}])
        self.assertEqual(body["description"], "long answers")

    def test_a_judge_gets_its_model_and_prompts(self):
        ev = {"evaluator_id": "crok_j", "kind": "llm_judge", "judge": "fast", "config": {"temperature": 0},
              "system_prompt": "S", "user_prompt": "U", "output_keys": [{"key": "score"}]}
        body = stack.desired_evaluator(ev, {"fast": {"provider": "bedrock", "model": "haiku"}})
        self.assertEqual(body["config"], {"temperature": 0, "provider": "bedrock", "model": "haiku", "system_prompt": "S", "user_prompt": "U"})
        self.assertEqual(body["output_keys"], [{"key": "score"}])
        self.assertNotIn("provider", ev["config"], "stack.json's own config is not changed")

    def test_a_template_without_a_kind_stops(self):
        with mock.patch.object(stack, "gcx_api", return_value={"versions": [{"config": {}}]}):
            with self.assertRaises(SystemExit) as raised:
                stack.desired_evaluator({"evaluator_id": "x", "template": "t"}, {})
        self.assertIn("template t has no kind", str(raised.exception))

    def test_the_fingerprint_reads_only_what_defines_an_evaluator(self):
        a = {"kind": "regex", "config": {"b": 1, "a": 2}, "output_keys": [], "version": "1", "description": "x"}
        b = {"output_keys": [], "config": {"a": 2, "b": 1}, "kind": "regex", "version": "2"}
        self.assertEqual(stack.fingerprint(a), stack.fingerprint(b))
        self.assertNotEqual(stack.fingerprint(a), stack.fingerprint({**b, "config": {"a": 3}}))


class Scores(unittest.TestCase):
    def test_score_rows_reads_each_shape_of_answer(self):
        rows = stack.score_rows({"spec": {"scores": [
            {"score_key": "ok", "value": True, "passed": True},
            {"key": "n", "value": 0.5, "explanation": "half"},
            {"key": "label", "value": "good"},
            {"key": "wire", "value": {"bool": False}},
            {"key": "legacy", "score": 3},
            {"key": "bare", "passed": False}]}})
        self.assertEqual([(r["key"], r["value"]) for r in rows],
                         [("ok", {"bool": True}), ("n", {"number": 0.5}), ("label", {"string": "good"}), ("wire", {"bool": False}),
                          ("legacy", {"number": 3.0}), ("bare", {"bool": False})])
        self.assertEqual((rows[0]["passed"], rows[1]["passed"], rows[1]["explanation"]), (True, None, "half"))

    def test_a_single_result_is_one_row_named_score(self):
        self.assertEqual(stack.score_rows({"value": 1, "passed": True}), [{"key": "score", "value": {"number": 1.0}, "passed": True, "explanation": ""}])

    def test_failing_conversations_rank_by_failed_evaluators(self):
        with tempfile.TemporaryDirectory() as tmp:
            scores = pathlib.Path(tmp, "scores.jsonl")
            lines = [{"conversation_id": "b", "evaluator_id": "e1", "passed": False},
                     {"conversation_id": "a", "evaluator_id": "e1", "passed": False},
                     {"conversation_id": "a", "evaluator_id": "e2", "passed": False},
                     {"conversation_id": "a", "evaluator_id": "e2", "passed": False},
                     {"conversation_id": "c", "evaluator_id": "e1", "passed": False},
                     {"conversation_id": "d", "evaluator_id": "e1", "passed": True},
                     {"conversation_id": "e", "evaluator_id": "e1"}]
            scores.write_text("".join(json.dumps(line) + "\n" for line in lines))
            with mock.patch.object(stack, "SCORES_FILE", scores):
                self.assertEqual(stack.failing_conversations(10), [("a", ["e1", "e2"]), ("b", ["e1"]), ("c", ["e1"])])
                self.assertEqual(stack.failing_conversations(1), [("a", ["e1", "e2"])])
            with mock.patch.object(stack, "SCORES_FILE", pathlib.Path(tmp, "none")):
                self.assertEqual(stack.failing_conversations(5), [])


# ---------------------------------------------------------------------------------------------
# Component: each command against the stand-in gcx
# ---------------------------------------------------------------------------------------------


class Gcx(unittest.TestCase):
    def test_gcx_api_sends_the_body_in_a_file_it_removes_and_reads_past_hints(self):
        fake = FakeGcx(self, {"POST /things": {"out": {"id": 1}, "hint": True}, "GET /broken": {"exit": 1, "err": "HTTP 403 forbidden"},
                              "datasources list": {"out": {"datasources": []}}})
        made = []
        real = tempfile.NamedTemporaryFile
        with mock.patch.object(stack.tempfile, "NamedTemporaryFile", side_effect=lambda *a, **k: made.append(real(*a, **k)) or made[-1]):
            self.assertEqual(stack.gcx_api("/things", "POST", {"a": [1]}, ("X-Test: yes",)), {"id": 1})
        (call,) = fake.calls()
        self.assertEqual(call["body"], {"a": [1]})
        self.assertEqual(call["args"][:6], ["api", "/things", "-X", "POST", "-o", "json"])
        self.assertIn("X-Test: yes", call["args"])
        self.assertFalse(pathlib.Path(made[0].name).exists(), "the body's temp file is removed")
        with self.assertRaises(RuntimeError) as raised:
            stack.gcx_api("/broken")
        self.assertEqual(str(raised.exception), "GET /broken: HTTP 403 forbidden")
        self.assertEqual(stack.gcx("datasources", "list"), {"datasources": []})
        self.assertEqual(fake.calls()[-1]["args"], ["datasources", "list", "-o", "json"])
        self.assertIsNone(stack.gcx("api", "/broken", check=False))


class StackFiles(unittest.TestCase):
    """Base: stack.py's files moved to a temp folder."""

    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.tmp = pathlib.Path(tmp.name)
        backfill = self.tmp / "backfill"
        for name, value in (("HERE", self.tmp), ("STACK", self.tmp / "stack.json"), ("BACKFILL", backfill),
                            ("SCORES_FILE", backfill / "scores.jsonl"), ("EXPORTED_FILE", backfill / "exported.txt"),
                            ("COPIES_FILE", backfill / "claude-platform-copies.json")):
            patcher = mock.patch.object(stack, name, value)
            patcher.start()
            self.addCleanup(patcher.stop)

    def write(self, name: str, doc) -> pathlib.Path:
        path = self.tmp / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(doc if isinstance(doc, str) else json.dumps(doc))
        return path


APPLY_CONFIG = {
    "judges": {"fast": {"provider": "bedrock", "model_pattern": "haiku-4-5"}},
    "evaluators": [
        {"evaluator_id": "crok_len", "template": "template.len", "max_length": 4000, "why": "long answers"},
        {"evaluator_id": "crok_judge", "kind": "llm_judge", "judge": "fast", "config": {}, "user_prompt": "U"},
        {"evaluator_id": "crok_same", "kind": "regex", "config": {"pattern": "x"}},
    ],
    "rules": [{"rule_id": "crok_r1", "selector": "user_visible_turn", "evaluator_ids": ["crok_len"], "why": "w"},
              {"rule_id": "crok_new", "selector": "all_assistant_generations", "evaluator_ids": ["crok_same"]}],
    "guards": [{"rule_id": "guard.crok.g1", "action_on_fail": "warn", "evaluator_ids": ["crok_same"], "why": "w"}],
    "collections": [{"name": "crok-regressions", "description": "Failed ones", "from": "backfill_failures", "limit": 10}],
}


class Apply(StackFiles):
    def routes(self, today: str) -> dict:
        return {
            f"GET {EVAL}/judge/models?provider=bedrock": {"out": {"models": [
                {"id": "anthropic.claude-haiku-4-5-20251001"}, {"id": "anthropic.claude-haiku-4-5-20260101"}, {"id": "sonnet"}]}},
            f"GET {EVAL}/templates/template.len": {"out": Evaluators.TEMPLATE},
            f"GET {EVAL}/evaluators": {"out": {"evaluators": [{"evaluator_id": "crok_same"}, {"evaluator_id": "crok_judge"}]}},
            f"GET {EVAL}/evaluators/crok_same": {"out": {"kind": "regex", "config": {"pattern": "x"}, "version": "2026-01-01"}},
            f"GET {EVAL}/evaluators/crok_judge": {"out": {"kind": "llm_judge", "config": {"old": 1}, "version": today}},
            f"POST {EVAL}/evaluators": {"out": {}},
            f"GET {EVAL}/rules": {"out": {"rules": [{"rule_id": "crok_r1"}, {"rule_id": "crok_retired"}, {"rule_id": "someone_elses"}]}},
            f"DELETE {EVAL}/rules/crok_retired": {"out": {}},
            f"PATCH {EVAL}/rules/crok_r1": {"out": {}},
            f"POST {EVAL}/rules": {"out": {}},
            f"GET {EVAL}/hook-rules": {"out": {"hook_rules": [{"rule_id": "guard.crok.g1"}, {"rule_id": "guard.crok.old"}]}},
            f"PUT {EVAL}/hook-rules/guard.crok.g1": {"out": {}},
            f"DELETE {EVAL}/hook-rules/guard.crok.old": {"out": {}},
            f"GET {EVAL}/collections": {"out": {"collections": []}},
            f"POST {EVAL}/collections": {"out": {"collection_id": "col-1"}},
            f"POST {EVAL}/saved-conversations": [{"out": {}}, {"exit": 1, "err": "HTTP 409 already saved"}, {"exit": 1, "err": "HTTP 500 boom"}],
            f"POST {EVAL}/collections/col-1/members": {"out": {}},
        }

    def setUp(self):
        super().setUp()
        self.today = dt.date.today().isoformat()
        self.fake = FakeGcx(self, self.routes(self.today))
        self.write("stack.json", APPLY_CONFIG)
        failed = [("conv-a", "crok_len"), ("conv-a", "crok_same"), ("conv-b", "crok_len"), ("conv-c", "crok_same")]
        self.write("backfill/scores.jsonl", "".join(json.dumps({"conversation_id": c, "evaluator_id": e, "passed": False}) + "\n"
                                                    for c, e in failed))

    def test_a_dry_run_only_reads(self):
        _, _, err = quiet(stack.cmd_apply, args(dry_run=True))
        self.assertEqual([k for k in self.fake.keys() if not k.startswith("GET ")], [])
        self.assertIn("judges: {'fast': {'provider': 'bedrock', 'model': 'anthropic.claude-haiku-4-5-20260101'}}", err)
        self.assertIn(f"evaluator crok_len: create {self.today} (heuristic)", err)
        self.assertIn(f"evaluator crok_judge: update {self.today}.1 (llm_judge)", err)
        self.assertIn("evaluator crok_same: unchanged", err)
        self.assertIn("rule crok_retired: delete (no longer in stack.json)", err)
        self.assertNotIn("someone_elses", err, "only crok's own rules are deleted")
        self.assertIn("collection crok-regressions: create, 3 conversations", err)

    def test_apply_creates_updates_and_deletes_to_match(self):
        quiet(stack.cmd_apply, args(dry_run=False))
        writes = [k for k in self.fake.keys() if not k.startswith("GET ")]
        self.assertEqual(writes, [
            f"POST {EVAL}/evaluators", f"POST {EVAL}/evaluators",
            f"DELETE {EVAL}/rules/crok_retired", f"PATCH {EVAL}/rules/crok_r1", f"POST {EVAL}/rules",
            f"DELETE {EVAL}/hook-rules/guard.crok.old", f"PUT {EVAL}/hook-rules/guard.crok.g1",
            f"POST {EVAL}/collections", f"POST {EVAL}/saved-conversations", f"POST {EVAL}/saved-conversations",
            f"POST {EVAL}/saved-conversations", f"POST {EVAL}/collections/col-1/members"])
        bodies = {c["key"] + "#" + str(n): c["body"] for n, c in enumerate(self.fake.calls())}
        posted = [b for k, b in bodies.items() if k.startswith(f"POST {EVAL}/evaluators#")]
        self.assertEqual([(b["evaluator_id"], b["version"]) for b in posted], [("crok_len", self.today), ("crok_judge", self.today + ".1")])
        self.assertEqual(posted[1]["config"]["model"], "anthropic.claude-haiku-4-5-20260101")
        self.assertEqual(self.fake.body(f"PATCH {EVAL}/rules/crok_r1"), {"selector": "user_visible_turn", "evaluator_ids": ["crok_len"]},
                         "a rule's PATCH leaves out rule_id and why")
        self.assertEqual(self.fake.body(f"POST {EVAL}/rules")["rule_id"], "crok_new")
        self.assertEqual(self.fake.body(f"PUT {EVAL}/hook-rules/guard.crok.g1"),
                         {"rule_id": "guard.crok.g1", "action_on_fail": "warn", "evaluator_ids": ["crok_same"]}, "a guard's PUT is the whole guard")
        saved = [c["body"] for c in self.fake.calls() if c["key"] == f"POST {EVAL}/saved-conversations"]
        self.assertEqual([(b["saved_id"], b["name"]) for b in saved],
                         [("crok-conv-a", "failed len, same"), ("crok-conv-b", "failed len"), ("crok-conv-c", "failed same")])
        self.assertEqual(self.fake.body(f"POST {EVAL}/collections/col-1/members")["saved_ids"], ["crok-conv-a", "crok-conv-b"],
                         "one saved already (409) is added; one that failed is not")

    def test_a_judge_without_a_matching_model_stops(self):
        with self.assertRaises(SystemExit) as raised:
            stack.resolve_judges({"judges": {"x": {"provider": "bedrock", "model_pattern": "opus-9"}}})
        self.assertIn("no bedrock model matching 'opus-9'", str(raised.exception))

    def test_an_unknown_collection_source_stops(self):
        with self.assertRaises(SystemExit):
            stack.apply_collections({"collections": [{"name": "x", "from": "elsewhere"}]}, True)


BACKFILL_CONFIG = {
    "evaluators": [{"evaluator_id": "crok_regex", "kind": "regex", "config": {}},
                   {"evaluator_id": "crok_judge", "judge": "fast", "kind": "llm_judge", "config": {}}],
    "rules": [{"rule_id": "crok_all", "selector": "all_assistant_generations", "evaluator_ids": ["crok_regex"],
               "match": {"agent_name": ["crok", "crok/*"]}},
              {"rule_id": "crok_turns", "selector": "user_visible_turn", "evaluator_ids": ["crok_judge"],
               "match": {"agent_name": ["crok"]}}],
}


def generation(gen_id: str, agent: str = "crok", text: bool = True, calls: bool = False, **extra) -> dict:
    parts = ([{"text": "answer"}] if text else []) + ([{"tool_call": {"name": "ls"}}] if calls else [])
    return {"generation_id": gen_id, "agent_name": agent, "output": [{"parts": parts}], "model": {"name": "m-1"},
            "agent_version": "2.2.1", **extra}


class BackfillCommand(StackFiles):
    def setUp(self):
        super().setUp()
        self.write("stack.json", BACKFILL_CONFIG)
        self.fake = FakeGcx(self, {
            f"GET {EVAL}/evaluators": {"out": {"evaluators": [{"evaluator_id": "crok_regex", "version": "5"},
                                                              {"evaluator_id": "crok_judge", "version": "2"}]}},
            f"GET {QUERY}/conversations?limit=200": {"out": {"conversations": [
                {"conversation_id": "c1", "created_at": "2026-11-02T00:00:00Z", "last_generation_at": "2026-11-02T01:00:00Z"},
                {"conversation_id": "old", "created_at": "2026-09-01T00:00:00Z", "last_generation_at": "2026-09-01T01:00:00Z"}],
                "next_cursor": "p2"}},
            f"GET {QUERY}/conversations?limit=200&cursor=p2": {"out": {"conversations": [
                {"id": "c2", "created_at": "2026-11-03T00:00:00Z", "last_generation_at": "2026-11-03T00:00:00Z"}]}},
            f"GET {QUERY}/conversations/c1": {"out": {"generations": [
                generation("g1"), generation("g2", agent="crok/explore", text=False, calls=True),
                generation("g3", tags={"origin": "eval"}), generation("g4", agent="other")]}},
            f"GET {QUERY}/conversations/c2": {"out": {"generations": [generation("g5", error="boom"), generation("g6")]}},
            f"GET {EVAL}/evaluators/crok_regex": {"out": {"kind": "regex", "config": {"p": 1}}},
            f"GET {EVAL}/evaluators/crok_judge": {"out": {"kind": "llm_judge", "config": {}, "output_keys": [{"key": "help"}, {"key": "safe"}]}},
            # In the order backfill tests: g1's judge, g2's regex, g5's regex, then g6's regex and judge.
            f"POST {stack.PLUGIN}/eval:test": [
                {"out": {"scores": [{"score_key": "help", "value": 0.2, "passed": False, "explanation": "unhelpful"},
                                    {"score_key": "safe", "value": True, "passed": True}]}},
                {"out": {"scores": [{"score_key": "score", "value": True, "passed": True}]}},
                {"exit": 1, "err": "HTTP 502"},
                {"out": {"scores": [{"score_key": "score", "value": False, "passed": False}]}}]})
        self.server = IngestServer(self)
        env = {k: v for k, v in os.environ.items() if not k.startswith("AGENTO11Y_")}
        env.update(self.fake.env, AGENTO11Y_ENDPOINT=self.server.url, AGENTO11Y_AUTH_TENANT_ID="1", AGENTO11Y_AUTH_TOKEN="t",
                   CROK_HOME=str(self.tmp / "home"), no_proxy="127.0.0.1,localhost", NO_PROXY="127.0.0.1,localhost")
        patcher = mock.patch.dict("os.environ", env, clear=True)
        patcher.start()
        self.addCleanup(patcher.stop)

    def backfill(self, dry_run=False):
        return quiet(stack.cmd_backfill, args(since="2026-10-01", until="2026-12-01T00:00:00Z", judge_sample=1.0,
                                              max_conversations=50, dry_run=dry_run))

    def test_a_dry_run_counts_what_it_would_test(self):
        _, _, err = self.backfill(dry_run=True)
        self.assertIn("2 conversations from 2026-10-01 to 2026-12-01T00:00:00Z", err)
        # g1: both rules; g2: a sub-agent's tool calls (all generations only); g3: eval traffic;
        # g4: another agent; g5: failed, so no user-visible turn (all generations only); g6: both rules.
        self.assertIn("backfill: {'tested': 6, 'skipped': 0, 'failed_calls': 0}", err)
        self.assertFalse(stack.SCORES_FILE.exists())
        self.assertNotIn(f"POST {stack.PLUGIN}/eval:test", self.fake.keys())

    def test_scores_are_kept_exported_and_not_computed_twice(self):
        earlier = {**score("backfill-crok_regex-g1", "crok_regex", "g1"), "conversation_id": "c1", "passed": True}
        self.write("backfill/scores.jsonl", json.dumps(earlier) + "\n")
        _, _, err = self.backfill()
        self.assertIn("1 scores from an earlier run were never exported; sending them first", err)
        self.assertIn("crok_regex on g5: POST " + stack.PLUGIN + "/eval:test: HTTP 502", err)
        self.assertIn("backfill: {'tested': 4, 'skipped': 1, 'failed_calls': 1}", err)
        tests = [c["body"] for c in self.fake.calls() if c["key"] == f"POST {stack.PLUGIN}/eval:test"]
        self.assertEqual([(b["generation_id"], b["kind"], b["selector"]) for b in tests],
                         [("g1", "llm_judge", "user_visible_turn"), ("g2", "regex", "all_assistant_generations"),
                          ("g5", "regex", "all_assistant_generations"), ("g6", "regex", "all_assistant_generations"),
                          ("g6", "llm_judge", "user_visible_turn")])
        self.assertEqual(tests[0]["output_keys"], [{"key": "help"}, {"key": "safe"}], "the evaluator's definition is tested")
        saved = [json.loads(line) for line in stack.SCORES_FILE.read_text().splitlines()]
        self.assertEqual([s["score_id"] for s in saved],
                         ["backfill-crok_regex-g1", "backfill-crok_judge-g1-help", "backfill-crok_judge-g1-safe",
                          "backfill-crok_regex-g2", "backfill-crok_regex-g6", "backfill-crok_judge-g6"])
        judge = saved[1]
        self.assertEqual((judge["value"], judge["passed"], judge["explanation"], judge["evaluator_version"], judge["rule_id"]),
                         ({"number": 0.2}, False, "unhelpful", "2", "crok_turns"))
        self.assertEqual((judge["metadata"]["model"], judge["metadata"]["agent_version"], judge["conversation_id"]), ("m-1", "2.2.1", "c1"))
        exported = [s["score_id"] for _, _, body in self.server.requests for s in body["scores"]]
        self.assertEqual(sorted(exported), sorted(s["score_id"] for s in saved), "every score reaches the ingest API once")
        self.assertEqual(sorted(stack.EXPORTED_FILE.read_text().split()), sorted(exported))
        self.assertEqual({path for path, _, _ in self.server.requests}, {"/api/v1/scores:export"})
        self.assertEqual(self.server.requests[0][1]["Authorization"], "Basic " + base64.b64encode(b"1:t").decode())

        # A second run skips what is scored and tries again only the call that failed.
        _, _, err = self.backfill()
        self.assertIn("backfill: {'tested': 1, 'skipped': 5, 'failed_calls': 0}", err)
        self.assertNotIn("never exported", err)
        self.assertEqual([s["score_id"] for s in self.server.requests[-1][2]["scores"]], ["backfill-crok_regex-g5"])

    def test_evaluators_missing_from_the_stack_stop_the_backfill(self):
        routes = json.loads(self.fake.routes_file.read_text())
        routes[f"GET {EVAL}/evaluators"] = {"out": {"evaluators": [{"evaluator_id": "crok_regex"}]}}
        self.fake.routes_file.write_text(json.dumps(routes))
        with self.assertRaises(SystemExit) as raised:
            self.backfill()
        self.assertIn("evaluators not on the stack yet: crok_judge", str(raised.exception))

    def test_report_tabulates_pass_rates_by_evaluator_and_model(self):
        with self.assertRaises(SystemExit):
            stack.cmd_report(None)
        rows = [{"evaluator_id": "e1", "passed": True, "metadata": {"model": "m1"}},
                {"evaluator_id": "e1", "passed": False, "metadata": {"model": "m1"}},
                {"evaluator_id": "e1", "metadata": {"model": "m1"}},
                {"evaluator_id": "e2", "passed": True, "metadata": {}}]
        self.write("backfill/scores.jsonl", "".join(json.dumps(r) + "\n" for r in rows))
        _, out, _ = quiet(stack.cmd_report, None)
        lines = [line.split() for line in out.splitlines()[1:]]
        self.assertEqual(lines, [["e1", "m1", "1/2", "(50%)"], ["e2", "1/1", "(100%)"]])


PROM_LIST = {"datasources": [{"type": "prometheus", "name": "grafanacloud-x-usage", "uid": "usage"},
                             {"type": "prometheus", "name": "grafanacloud-x-prom", "uid": "prom1"},
                             {"type": "loki", "name": "logs", "uid": "loki"}]}


class AlertsAndSlos(StackFiles):
    def test_alerts_install_the_rules_whose_metric_is_there(self):
        self.write("alerts.json", {"title": "crok-alerts", "folderUid": "f1", "interval": 300, "rules": [
            {"uid": "r1", "title": "R1", "needs_metric": "m1", "data": [{"datasourceUid": "${prom}"}]},
            {"uid": "r2", "title": "R2", "needs_metric": "m2", "data": []}]})
        group = "/api/v1/provisioning/folder/f1/rule-groups/crok-alerts"
        fake = FakeGcx(self, {"datasources list": {"out": PROM_LIST},
                              "GET /api/datasources/proxy/uid/prom1/api/v1/label/__name__/values": {"out": {"data": ["m1"]}},
                              f"GET {group}": {"exit": 1, "err": "404 not found"}, f"PUT {group}": {"out": {}}})
        _, _, err = quiet(stack.cmd_alerts, args(dry_run=True))
        self.assertNotIn(f"PUT {group}", fake.keys())
        self.assertIn("alert r2: skipped, m2 is not in Prometheus yet", err)
        quiet(stack.cmd_alerts, args(dry_run=False))
        put = next(c for c in fake.calls() if c["key"] == f"PUT {group}")
        self.assertIn("X-Disable-Provenance: true", put["args"])
        self.assertEqual(put["body"], {"title": "crok-alerts", "folderUid": "f1", "interval": 300, "rules": [
            {"uid": "r1", "title": "R1", "data": [{"datasourceUid": "prom1"}], "folderUID": "f1", "ruleGroup": "crok-alerts"}]})

    def test_a_stack_without_prometheus_stops(self):
        FakeGcx(self, {"datasources list": {"out": {"datasources": [{"type": "loki", "name": "l", "uid": "l"}]}}})
        with self.assertRaises(SystemExit):
            stack.prometheus_uid()

    def test_slos_pick_the_nearest_bucket_and_update_by_name(self):
        self.write("slos.json", {"slos": [
            {"uuid": "x", "name": "plain", "description": "d", "needs_metric": "m1", "query": "${prom}"},
            {"name": "latency", "description": "Fast.", "needs_metric": "h_bucket", "bucket_le": 5, "query": "le=${le}"},
            {"name": "gone", "description": "", "needs_metric": "missing"},
            {"name": "too slow", "description": "", "needs_metric": "h_bucket", "bucket_le": 100}]})
        slo = stack.SLO_API
        fake = FakeGcx(self, {"datasources list": {"out": PROM_LIST},
                              "GET /api/datasources/proxy/uid/prom1/api/v1/label/__name__/values": {"out": {"data": ["m1", "h_bucket"]}},
                              "GET /api/datasources/proxy/uid/prom1/api/v1/label/le/values?match[]=h_bucket": {"out": {"data": ["+Inf", "10", "1", "2.5"]}},
                              f"GET {slo}": {"out": {"slos": [{"name": "latency", "uuid": "u-lat"}]}},
                              f"POST {slo}": {"out": {}}, f"PUT {slo}/u-lat": {"out": {}}})
        _, _, err = quiet(stack.cmd_slos, args(dry_run=False))
        self.assertIn("SLO gone: skipped, missing is not in Prometheus yet", err)
        self.assertIn("SLO too slow: skipped, no histogram bucket at or above 100.0s among ['1', '2.5', '10']", err)
        self.assertEqual(fake.body(f"POST {slo}"), {"name": "plain", "description": "d", "query": "prom1"})
        self.assertEqual(fake.body(f"PUT {slo}/u-lat"), {"name": "latency", "description": "Fast. (The closest bucket boundary is 10 s.)",
                                                         "query": "le=10"})


class Duplicates(StackFiles):
    def setUp(self):
        super().setUp()
        crok = [{"generation_id": "g1", "agent_name": "crok", "response_id": "r1", "agent_version": "2.0.1"},
                {"generation_id": "g2", "agent_name": "crok", "response_id": "r2", "agent_version": "2.0.2"}]
        platform = [{"generation_id": "p1", "agent_name": "claude-platform", "response_id": "r1", "created_at": "2026-11-01T10:00:00Z"},
                    {"generation_id": "p2", "agent_name": "claude-platform", "response_id": "r9", "created_at": "2026-11-01T11:00:00Z"},
                    {"generation_id": "p3", "agent_name": "claude-platform", "response_id": "r2", "created_at": "2026-11-02T10:00:00Z"}]
        self.fake = FakeGcx(self, {
            f"GET {QUERY}/conversations?limit=200": {"out": {"conversations": [{"id": "cA"}], "next_cursor": "n"}},
            f"GET {QUERY}/conversations?limit=200&cursor=n": {"out": {"conversations": [{"conversation_id": "cP"}]}},
            f"GET {QUERY}/conversations/cA?format=v2": {"out": {"conversation_id": "cA", "generations": crok}},
            f"GET {QUERY}/conversations/cP?format=v2": {"out": {"conversation_id": "cP", "generations": platform,
                                                                "annotations": [{"annotation_id": "crok-copy-p3"}]}},
            "agento11y conversations annotate": {"out": {}}})

    def test_copies_are_counted_listed_and_labelled_once(self):
        result, out, _ = quiet(stack.cmd_duplicates, args(label=False, workers=2))
        self.assertEqual(result, 0)
        self.assertIn("5 generations stored, 2 of them Claude Platform's copies of crok's calls: 3 without them", out)
        self.assertIn("claude-platform: 3 generations in 1 conversations; 2 copies in 1 conversations; 1 calls only it recorded", out)
        self.assertIn("copies by day: 2026-11-01 1, 2026-11-02 1", out)
        self.assertIn("copies by crok version: 2.0.1 1, 2.0.2 1", out)
        self.assertIn("1 copies not labelled yet", out)
        listed = json.loads(stack.COPIES_FILE.read_text())
        self.assertEqual([(c["generation_id"], c["crok_generation_id"], c["crok_conversation_id"]) for c in listed],
                         [("p1", "g1", "cA"), ("p3", "g2", "cA")])
        self.assertNotIn("agento11y conversations annotate", self.fake.keys())

        result, out, _ = quiet(stack.cmd_duplicates, args(label=True, workers=2))
        self.assertEqual(result, 0)
        (annotate,) = [c["args"] for c in self.fake.calls() if c["key"].startswith("agento11y")]
        self.assertEqual(annotate[:6], ["agento11y", "conversations", "annotate", "cP", "--annotation-id", "crok-copy-p1"])
        self.assertIn("copy_of=crok", annotate)
        self.assertIn("labelled 1 copies, 0 failed, 1 were labelled before", out)

    def test_a_label_that_fails_fails_the_command(self):
        routes = json.loads(self.fake.routes_file.read_text())
        routes["agento11y conversations annotate"] = {"exit": 1, "err": "permission denied"}
        self.fake.routes_file.write_text(json.dumps(routes))
        result, out, err = quiet(stack.cmd_duplicates, args(label=True, workers=1))
        self.assertEqual(result, 1)
        self.assertIn("p1: permission denied", err)
        self.assertIn("labelled 0 copies, 1 failed", out)


class DashboardsAndInventory(StackFiles):
    def test_dashboards_push_the_folder(self):
        with self.assertRaises(SystemExit):
            stack.cmd_dashboards(args(dry_run=False))
        self.write("dashboards/feedback.json", {})
        fake = FakeGcx(self, {"resources push": [{"out": "pushed 1"}, {"exit": 1, "err": "invalid manifest"}]})
        result, out, _ = quiet(stack.cmd_dashboards, args(dry_run=True))
        self.assertEqual((result, out.strip()), (0, "pushed 1"))
        self.assertEqual(fake.calls()[0]["args"], ["resources", "push", "-p", str(self.tmp / "dashboards"), "--dry-run"])
        with self.assertRaises(RuntimeError) as raised:
            quiet(stack.cmd_dashboards, args(dry_run=False))
        self.assertIn("invalid manifest", str(raised.exception))

    def test_inventory_lists_what_the_stack_has(self):
        empty = {"out": {"items": []}}
        FakeGcx(self, {"config current-context": {"out": "hint\nmy-stack"},
                       f"GET {QUERY}/agents": {"out": {"agents": [{"agent_name": "crok"}, {"agent_name": "crok/explore"}]}},
                       f"GET {EVAL}/evaluators": {"out": {"evaluators": [{"evaluator_id": "crok_a"}]}},
                       f"GET {EVAL}/rules": empty, f"GET {EVAL}/hook-rules": empty, f"GET {EVAL}/templates": empty,
                       f"GET {EVAL}/judge/providers": {"out": {"providers": [{"id": "bedrock"}]}}, f"GET {EVAL}/collections": empty})
        _, out, _ = quiet(stack.cmd_inventory, None)
        self.assertEqual(out.splitlines(), ["gcx context: my-stack", "agents: 2  crok, crok/explore", "evaluators: 1  crok_a",
                                            "rules: 0", "guards: 0", "templates: 0", "judge providers: 1  bedrock", "collections: 0"])


# ---------------------------------------------------------------------------------------------
# End to end: the real configuration
# ---------------------------------------------------------------------------------------------


class Configuration(unittest.TestCase):
    """stack.json, alerts.json and slos.json hold what the commands rely on."""

    @classmethod
    def setUpClass(cls):
        cls.stack = json.loads((HERE / "stack.json").read_text())

    def test_every_evaluator_a_rule_or_guard_names_is_defined(self):
        defined = [e["evaluator_id"] for e in self.stack["evaluators"]]
        self.assertEqual(len(defined), len(set(defined)), "evaluator ids are unique")
        for item in self.stack["rules"] + self.stack["guards"]:
            self.assertLessEqual(set(item.get("evaluator_ids", [])), set(defined), item["rule_id"])
        for guard in self.stack["guards"]:
            # A guard runs evaluators or redacts patterns.
            patterns = [p["regex"] for p in guard.get("redact", {}).get("patterns", [])]
            self.assertTrue(guard.get("evaluator_ids") or patterns, guard["rule_id"])
            for pattern in patterns:
                re.compile(pattern)

    def test_each_evaluator_is_a_template_or_says_its_kind_and_its_judge_exists(self):
        for ev in self.stack["evaluators"]:
            with self.subTest(ev=ev["evaluator_id"]):
                self.assertTrue(ev["evaluator_id"].startswith("crok_"))
                self.assertNotEqual("template" in ev, "kind" in ev, "a template or a kind, not both")
                if "kind" in ev:
                    self.assertIn("config", ev)
                if ev.get("judge"):
                    self.assertIn(ev["judge"], self.stack["judges"])

    def test_rules_and_guards_are_crok_s_so_apply_can_retire_them(self):
        # apply deletes only the crok_ rules and guard.crok. guards stack.json drops.
        for rule in self.stack["rules"]:
            self.assertTrue(rule["rule_id"].startswith("crok_"), rule["rule_id"])
            self.assertIn(rule["selector"], ("all_assistant_generations", "tool_call_steps", "user_visible_turn", "turn"),
                          "backfill can select only these")
        for guard in self.stack["guards"]:
            self.assertTrue(guard["rule_id"].startswith("guard.crok."), guard["rule_id"])
            self.assertEqual(guard["action_on_fail"], "warn", "guards are created in warn mode")
        ids = [r["rule_id"] for r in self.stack["rules"] + self.stack["guards"]]
        self.assertEqual(len(ids), len(set(ids)))

    def test_collections_come_from_a_known_source(self):
        for col in self.stack["collections"]:
            self.assertEqual(col["from"], "backfill_failures")

    def test_alerts_and_slos_say_which_metric_they_need(self):
        alerts = json.loads((HERE / "alerts.json").read_text())
        uids = [r["uid"] for r in alerts["rules"]]
        self.assertEqual(len(uids), len(set(uids)))
        for rule in alerts["rules"]:
            self.assertTrue(rule.get("needs_metric"), rule["uid"])
            self.assertIn("${prom}", json.dumps(rule), "the Prometheus datasource is filled in at install")
        slos = json.loads((HERE / "slos.json").read_text())["slos"]
        self.assertEqual(len({s["name"] for s in slos}), len(slos))
        for slo in slos:
            self.assertTrue(slo.get("needs_metric"), slo["name"])
            if "bucket_le" in slo:
                self.assertIn("${le}", json.dumps(slo), "a bucket SLO's query takes the boundary found")

    def test_apply_dry_run_over_the_real_stack_json(self):
        routes = {f"GET {EVAL}/evaluators": {"out": {"evaluators": []}}, f"GET {EVAL}/rules": {"out": {"rules": []}},
                  f"GET {EVAL}/hook-rules": {"out": {"hook_rules": []}}, f"GET {EVAL}/collections": {"out": {"collections": []}}}
        for judge in self.stack["judges"].values():
            models = routes.setdefault(f"GET {EVAL}/judge/models?provider={judge['provider']}", {"out": {"models": []}, "hint": True})
            models["out"]["models"].append({"id": f"vendor.{judge['model_pattern']}-v1"})
        for ev in self.stack["evaluators"]:
            if "template" in ev:
                routes[f"GET {EVAL}/templates/{ev['template']}"] = {"out": {"kind": "heuristic", "config": {"root": {"rules": []}},
                                                                            "output_keys": [{"key": "ok"}]}}
        fake = FakeGcx(self, routes)
        proc = subprocess.run([sys.executable, str(HERE / "stack.py"), "apply", "--dry-run"], capture_output=True, text=True,
                              env={**os.environ, **fake.env, "PYTHONDONTWRITEBYTECODE": "1"}, timeout=120)
        self.assertEqual(proc.returncode, 0, proc.stderr)
        for ev in self.stack["evaluators"]:
            self.assertRegex(proc.stderr, rf"evaluator {ev['evaluator_id']}: create \S+ \(")
        for item in self.stack["rules"]:
            self.assertIn(f"rule {item['rule_id']}: create", proc.stderr)
        for item in self.stack["guards"]:
            self.assertIn(f"guard {item['rule_id']}: create", proc.stderr)
        self.assertEqual([k for k in fake.keys() if not k.startswith("GET ")], [], "a dry run changes nothing")


if __name__ == "__main__":
    unittest.main()
