#!/usr/bin/env python3
"""Tests of backfill.py, without the providers or Grafana: `python3 observability/grafana-llm/test_backfill.py`.

Unit tests cover the time arithmetic (which windows the recording rules missed, split into the
fewest day, hour and minute runs), Claude pricing and where keys come from. Component tests run the
HTTP client, the Claude Admin usage and cost reports and OpenRouter's analytics against a local
server that answers as those APIs do, and read the rule history through a stand-in `gcx`. End to
end, `backfill.py plan` and `fetch` run as a program against both, and build_dashboards.py embeds
the file fetch writes in the history dashboard.
"""

from __future__ import annotations

import datetime as dt
import http.server
import importlib.util
import io
import json
import os
import pathlib
import subprocess
import sys
import tempfile
import textwrap
import threading
import unittest
import urllib.parse
from contextlib import redirect_stderr
from unittest import mock

HERE = pathlib.Path(__file__).resolve().parent
sys.dont_write_bytecode = True  # no __pycache__ next to the code under test
spec = importlib.util.spec_from_file_location("llm_backfill", HERE / "backfill.py")
bf = importlib.util.module_from_spec(spec)
spec.loader.exec_module(bf)

PRICES = json.loads((HERE / "prices.json").read_text())
MINUTE, HOUR, DAY = 60, 3600, 86400
D = bf.parse_ts("2026-11-10T00:00:00Z")  # a UTC midnight
NO_PROXY = {"no_proxy": "127.0.0.1,localhost", "NO_PROXY": "127.0.0.1,localhost"}


class Api:
    """A local server for the Claude Admin API and OpenRouter: `answer(method, path, query, body)`
    gives (status, document[, headers]); every request is recorded."""

    def __init__(self, test: unittest.TestCase, answer):
        self.requests = []
        outer = self

        class Handler(http.server.BaseHTTPRequestHandler):
            def log_message(self, *args):
                pass

            def handle_any(self):
                url = urllib.parse.urlsplit(self.path)
                query = urllib.parse.parse_qs(url.query)
                length = int(self.headers.get("Content-Length") or 0)
                body = json.loads(self.rfile.read(length)) if length else None
                outer.requests.append({"method": self.command, "path": url.path, "query": query, "body": body,
                                       "headers": {k.lower(): v for k, v in self.headers.items()}})
                status, doc, *headers = answer(self.command, url.path, query, body)
                data = json.dumps(doc).encode()
                self.send_response(status)
                for key, value in (headers[0] if headers else {}).items():
                    self.send_header(key, value)
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)

            do_GET = do_POST = handle_any

        self.server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        test.addCleanup(self.server.server_close)
        test.addCleanup(self.server.shutdown)
        self.url = f"http://127.0.0.1:{self.server.server_address[1]}"

    def paths(self) -> list[str]:
        return [r["path"] for r in self.requests]


def provider_api(test, *, usage=None, cost=None, workspaces=None, meta=None, rows=None, truncated=False, telemetry_status=200):
    """The two providers' APIs with the answers a test gives (or plausible defaults)."""
    workspaces = workspaces if workspaces is not None else [{"id": "w1", "name": "Default", "slug": "default"},
                                                            {"id": "w2", "name": "Team", "slug": "team"}]
    meta = meta if meta is not None else {
        "metrics": [{"name": n} for n in ("request_count", "total_usage", "tokens_prompt", "tokens_completion", "tokens_cached")],
        "dimensions": [{"name": "model"}], "granularities": [{"name": g} for g in ("day", "hour", "minute")]}

    def answer(method, path, query, body):
        if path == "/v1/organizations/telemetry_destinations":
            return telemetry_status, {"data": [{"id": "dest", "endpoint_url": "https://otlp.example.net/otlp", "state": {"type": "active"},
                                                "workspaces": ["all"]}]}
        if path == "/v1/organizations/usage_report/messages":
            return 200, (usage or default_usage)(query)
        if path == "/v1/organizations/cost_report":
            return 200, (cost or {"data": [], "has_more": False})
        if path == "/api/v1/workspaces":
            return 200, {"data": workspaces}
        if path == "/api/v1/analytics/meta":
            return 200, {"data": meta}
        if path == "/api/v1/analytics/query":
            start = body["time_range"]["start"]
            data = rows(body) if rows else [{"date": start[:10], "model": "openai/gpt-x", "request_count": "2", "total_usage": 0.25,
                                             "tokens_prompt": 100, "tokens_completion": 10}]
            return 200, {"data": {"data": data, "metadata": {"truncated": truncated}}}
        return 404, {"error": "no such path " + path}

    api = Api(test, answer)
    for name, value in (("ANTHROPIC", api.url + "/v1/organizations"), ("OPENROUTER", api.url + "/api/v1")):
        patcher = mock.patch.object(bf, name, value)
        patcher.start()
        test.addCleanup(patcher.stop)
    env = mock.patch.dict("os.environ", NO_PROXY)
    env.start()
    test.addCleanup(env.stop)
    return api


def default_usage(query):
    """One bucket at the start of the asked range: a Haiku 4.5 call and an unpriced model."""
    start = query["starting_at"][0]
    return {"data": [{"starting_at": start, "results": [
        {"model": "claude-haiku-4-5-20251001", "uncached_input_tokens": 1000, "cache_read_input_tokens": 2000,
         "cache_creation": {"ephemeral_5m_input_tokens": 100, "ephemeral_1h_input_tokens": 10}, "output_tokens": 500,
         "server_tool_use": {"web_search_requests": 2}},
        {"model": "mystery-model", "uncached_input_tokens": "5", "output_tokens": "7"}]}], "has_more": False}


class TempRaw(unittest.TestCase):
    """Base: backfill/raw/ moved to a temp folder."""

    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.tmp = pathlib.Path(tmp.name)
        patcher = mock.patch.object(bf, "RAW", self.tmp / "raw")
        patcher.start()
        self.addCleanup(patcher.stop)
        self.err = io.StringIO()
        quiet = redirect_stderr(self.err)
        quiet.__enter__()
        self.addCleanup(quiet.__exit__, None, None, None)


# ---------------------------------------------------------------------------------------------
# Unit
# ---------------------------------------------------------------------------------------------


class Time(unittest.TestCase):
    def test_conversions(self):
        self.assertEqual(bf.iso(D), "2026-11-10T00:00:00Z")
        self.assertEqual(bf.parse_ts("2026-11-10T01:02:03+00:00"), D + 3723)
        self.assertEqual(bf.day_of(D + DAY - 1), "2026-11-10")
        self.assertEqual(bf.to_minute(D + 29), D)
        self.assertEqual(bf.to_minute(D + 31), D + 60)
        self.assertEqual((bf.num(None), bf.num(""), bf.num("12"), bf.num(3)), (0.0, 0.0, 12.0, 3.0))

    def test_subtract_leaves_the_gaps(self):
        self.assertEqual(bf.subtract((0, 100), []), [(0, 100)])
        self.assertEqual(bf.subtract((0, 100), [(40, 60), (10, 20)]), [(0, 10), (20, 40), (60, 100)], "in any order")
        self.assertEqual(bf.subtract((0, 100), [(-10, 30), (25, 50), (90, 200)]), [(50, 90)], "overlaps and overhangs")
        self.assertEqual(bf.subtract((0, 100), [(0, 100)]), [])
        self.assertEqual(bf.subtract((0, 100), [(200, 300)]), [(0, 100)])

    def test_missing_windows(self):
        since = D
        # Evaluations every 10 minutes from 02:00 to 03:00, none until 05:00, then 05:00 to 05:20.
        samples = [D + 2 * HOUR + n * 600 for n in range(7)] + [D + 5 * HOUR + n * 600 for n in range(3)]
        gaps, about = bf.missing_windows(samples, since, D + DAY)
        # Each evaluation records the window from 30 to 20 minutes before it.
        self.assertEqual(gaps, [(D, D + 90 * MINUTE), (D + 3 * HOUR - 20 * MINUTE, D + 5 * HOUR - 30 * MINUTE)])
        self.assertEqual(about, {"rules_found": True, "first_recorded": "2026-11-10T01:30:00Z", "recorded_until": "2026-11-10T05:00:00Z"})

    def test_no_rules_means_everything_up_to_their_lag(self):
        gaps, about = bf.missing_windows([], D, D + DAY + 15)
        self.assertEqual(gaps, [(D, D + DAY - 20 * MINUTE)])
        self.assertEqual(about, {"rules_found": False, "recorded_until": None})

    def test_window_edges_off_the_minute_are_rounded(self):
        gaps, _ = bf.missing_windows([D + HOUR + 20], D, D + DAY)
        self.assertEqual(gaps, [(D, D + 30 * MINUTE)])

    def test_pieces_are_the_fewest_aligned_runs(self):
        a, b = D - 90 * MINUTE, D + 2 * DAY + HOUR + 3 * MINUTE
        self.assertEqual(bf.pieces(a, b), [("minute", a, D - HOUR), ("hour", D - HOUR, D), ("day", D, D + 2 * DAY),
                                           ("hour", D + 2 * DAY, D + 2 * DAY + HOUR), ("minute", D + 2 * DAY + HOUR, b)])
        self.assertEqual(bf.pieces(D, D), [])
        self.assertEqual(bf.pieces(D + HOUR, D + 2 * HOUR), [("hour", D + HOUR, D + 2 * HOUR)])


class Pricing(unittest.TestCase):
    def test_price_group_allows_a_release_date(self):
        self.assertEqual(bf.price_group(PRICES, "claude-haiku-4-5-20251001")["name"], "Haiku 4.5")
        self.assertEqual(bf.price_group(PRICES, "claude-opus-5-5")["name"], "Opus 5.5")
        self.assertEqual(bf.price_group(PRICES, "claude-opus-4-20250514")["name"], "Opus 4, 4.1")
        self.assertIsNone(bf.price_group(PRICES, "claude-haiku-4-5-preview"))
        self.assertIsNone(bf.price_group(PRICES, "gpt-5"))

    def test_claude_cost(self):
        g = {"input": 1.0, "cache_read": 0.1, "output": 5.0}
        # 1000 uncached + 2000 cache reads + 100 five-minute and 10 one-hour writes + 500 output.
        self.assertAlmostEqual(bf.claude_cost(g, 1000, 2000, 100, 10, 500), 0.001 + 0.0002 + 0.000125 + 0.00002 + 0.0025)


class Keys(unittest.TestCase):
    def fake_security(self, script: str) -> dict:
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        path = pathlib.Path(tmp.name, "security")
        path.write_text("#!/bin/sh\n" + script)
        path.chmod(0o755)
        return {"PATH": f"{tmp.name}{os.pathsep}{os.environ['PATH']}"}

    def test_the_environment_comes_first(self):
        with mock.patch.dict("os.environ", {"ANTHROPIC_ADMIN_KEY": "  sk-ant-admin  ", **self.fake_security("exit 1\n")}):
            self.assertEqual(bf.secret("anthropic"), "sk-ant-admin")

    def test_then_the_keychain(self):
        env = {k: v for k, v in os.environ.items() if k not in bf.ENV.values()}
        env.update(self.fake_security('[ "$3" = tester ] && [ "$5" = llm-backfill-openrouter-management ] && echo sk-or-key\n'),
                   LOGNAME="tester", USER="tester")
        with mock.patch.dict("os.environ", env, clear=True):
            self.assertEqual(bf.secret("openrouter"), "sk-or-key")

    def test_without_either_it_says_how_to_add_one(self):
        env = {k: v for k, v in os.environ.items() if k not in bf.ENV.values()}
        env.update(self.fake_security("exit 44\n"))
        with mock.patch.dict("os.environ", env, clear=True):
            with self.assertRaises(SystemExit) as raised:
                bf.secret("anthropic")
        self.assertIn("set ANTHROPIC_ADMIN_KEY", str(raised.exception))
        self.assertIn("-s llm-backfill-anthropic-admin -w", str(raised.exception))


# ---------------------------------------------------------------------------------------------
# Component: HTTP against a local server, the rule history through a stand-in gcx
# ---------------------------------------------------------------------------------------------


class Http(TempRaw):
    def test_rate_limits_and_server_errors_are_retried(self):
        answers = iter([(429, {}, {"retry-after": "2"}), (503, {}), (200, {"ok": 1})])
        api = Api(self, lambda *a: next(answers))
        with mock.patch.dict("os.environ", NO_PROXY), mock.patch.object(bf.time, "sleep") as sleep:
            self.assertEqual(bf.http("POST", api.url + "/x", {"authorization": "Bearer k"}, {"a": 1}), {"ok": 1})
        self.assertEqual([c[0][0] for c in sleep.call_args_list], [2.0, 10])
        request = api.requests[-1]
        self.assertEqual((request["body"], request["headers"]["authorization"], request["headers"]["content-type"]),
                         ({"a": 1}, "Bearer k", "application/json"))
        self.assertEqual(request["headers"]["user-agent"], "crok-llm-backfill/1")
        self.assertIn("429 from /x, retrying in 2s", self.err.getvalue())

    def test_a_client_error_stops_with_the_answer_and_never_the_key(self):
        api = Api(self, lambda *a: (401, {"error": "bad key"}))
        with mock.patch.dict("os.environ", NO_PROXY), self.assertRaises(SystemExit) as raised:
            bf.http("GET", api.url + "/v1/x?key=1", {"x-api-key": "sk-secret"})
        self.assertEqual(str(raised.exception), 'GET /v1/x failed: HTTP 401: {"error": "bad key"}')
        self.assertEqual(len(api.requests), 1)

    def test_an_unreachable_host_is_retried_then_stops(self):
        api = Api(self, lambda *a: (200, {}))
        url = api.url
        api.server.shutdown()
        api.server.server_close()
        with mock.patch.dict("os.environ", NO_PROXY), mock.patch.object(bf.time, "sleep") as sleep, self.assertRaises(SystemExit):
            bf.http("GET", url + "/x", {}, tries=3)
        self.assertEqual([c[0][0] for c in sleep.call_args_list], [5, 10])


class Claude(TempRaw):
    def test_usage_is_summed_per_day_and_model_and_priced(self):
        def usage(query):
            start = bf.parse_ts(query["starting_at"][0])
            if "page" not in query:
                return {"data": [{"starting_at": bf.iso(start), "results": default_usage(query)["data"][0]["results"]},
                                 {"starting_at": bf.iso(start - DAY), "results": [{"model": "early", "output_tokens": 9}]}],
                        "has_more": True, "next_page": "p2"}
            return {"data": [{"starting_at": bf.iso(start + HOUR), "results": [
                {"model": "claude-haiku-4-5-20251001", "uncached_input_tokens": 1000, "output_tokens": 500},
                {"model": "claude-opus-5-5", "uncached_input_tokens": 0, "output_tokens": 0}]}], "has_more": False}
        api = provider_api(self, usage=usage)
        rows, info = bf.fetch_claude("sk-admin", [("day", D, D + DAY)], PRICES)
        self.assertEqual([(r["day"], r["model"]) for r in rows], [("2026-11-10", "claude-haiku-4-5-20251001"), ("2026-11-10", "mystery-model")])
        haiku, mystery = rows
        self.assertEqual((haiku["uncached"], haiku["cache_read"], haiku["cache_write_5m"], haiku["cache_write_1h"], haiku["output"]),
                         (2000.0, 2000.0, 100.0, 10.0, 1000.0))
        self.assertEqual((haiku["input"], haiku["web_search_requests"], haiku["price_group"]), (4110.0, 2.0, "Haiku 4.5"))
        self.assertAlmostEqual(haiku["spend"], 0.002 + 0.0002 + 0.000125 + 0.00002 + 0.005)
        self.assertEqual((mystery["price_group"], mystery["spend"], mystery["input"], mystery["output"]), ("unpriced", 0.0, 5.0, 7.0))
        self.assertEqual(info["unpriced_models"], ["mystery-model"])
        self.assertEqual(info["telemetry_destinations"], [{"id": "dest", "host": "otlp.example.net", "state": "active", "workspaces": ["all"]}])
        usage_calls = [r for r in api.requests if r["path"].endswith("/messages")]
        self.assertEqual([r["query"].get("page") for r in usage_calls], [None, ["p2"]])
        first = usage_calls[0]
        self.assertEqual((first["query"]["bucket_width"], first["query"]["group_by[]"], first["query"]["limit"]), (["1d"], ["model"], ["31"]))
        self.assertEqual((first["headers"]["x-api-key"], first["headers"]["anthropic-version"]), ("sk-admin", "2023-06-01"))
        telemetry = next(r for r in api.requests if r["path"].endswith("/telemetry_destinations"))
        self.assertEqual(telemetry["headers"]["anthropic-beta"], "telemetry-destinations-2026-08-11")
        self.assertTrue((bf.RAW / "claude-usage-day-2026-11-10T00:00:00Z.json").is_file(), "raw answers are kept")

    def test_minute_and_hour_runs_ask_for_their_bucket_width(self):
        api = provider_api(self)
        bf.fetch_claude("k", [("hour", D, D + 2 * HOUR), ("minute", D + 2 * HOUR, D + 2 * HOUR + 5 * MINUTE)], PRICES)
        widths = [(r["query"]["bucket_width"][0], r["query"]["limit"][0]) for r in api.requests if r["path"].endswith("/messages")]
        self.assertEqual(widths, [("1h", "168"), ("1m", "1440")])

    def test_unreadable_telemetry_destinations_do_not_stop_the_fetch(self):
        provider_api(self, telemetry_status=403)
        rows, info = bf.fetch_claude("k", [("day", D, D + DAY)], PRICES)
        self.assertTrue(rows)
        self.assertTrue(info["telemetry_destinations"].startswith("not read: GET "))

    def test_the_cost_report_cross_check(self):
        cost = {"data": [{"starting_at": "2026-11-10T00:00:00Z", "results": [{"cost_type": "tokens", "amount": "250"},
                                                                             {"cost_type": "web_search", "amount": 30}]},
                         {"starting_at": "2026-11-11T00:00:00Z", "results": [{"cost_type": "tokens", "amount": "100"}]}],
                "has_more": False}
        api = provider_api(self, cost=cost)
        self.assertEqual(bf.claude_cost_check("k", []), {})
        self.assertEqual(bf.claude_cost_check("k", ["2026-11-10"]), {"2026-11-10": {"tokens": 2.5, "other": 0.3}},
                         "amounts are cents; a day not asked for is left out")
        (request,) = [r for r in api.requests if r["path"].endswith("/cost_report")]
        self.assertEqual((request["query"]["starting_at"], request["query"]["ending_at"]), (["2026-11-10T00:00:00Z"], ["2026-11-11T00:00:00Z"]))


class OpenRouter(TempRaw):
    RUNS = [("day", D, D + DAY), ("hour", D + DAY, D + DAY + HOUR)]

    def test_requests_tokens_and_spend_by_day_and_model(self):
        def rows(body):
            if body["granularity"] == "day":
                return [{"date": "2026-11-10", "model": "openai/gpt-x", "request_count": "3", "total_usage": 0.5, "tokens_prompt": 100,
                         "tokens_completion": 10, "tokens_cached": 40},
                        {"date": "2026-11-09", "model": "openai/gpt-x", "request_count": 99},
                        {"date": "2026-11-10", "model": "idle", "request_count": 0, "total_usage": 0}]
            return [{"time": "2026-11-11T00:00:00Z", "model": "openai/gpt-x", "request_count": 1, "total_usage": "0.25",
                     "tokens_prompt": "5", "tokens_completion": "1"}]
        api = provider_api(self, rows=rows)
        found, info = bf.fetch_openrouter("sk-or", self.RUNS, "")
        self.assertEqual(info["workspace"], {"id": "w1", "name": "Default", "slug": "default"})
        self.assertEqual(info["metrics"], {"requests": "request_count", "spend": "total_usage", "input": "tokens_prompt",
                                           "output": "tokens_completion", "cache_read": "tokens_cached"})
        self.assertEqual([(r["day"], r["model"], r["requests"], r["spend"], r["input"], r["cache_read"]) for r in found],
                         [("2026-11-10", "openai/gpt-x", 3.0, 0.5, 100.0, 40.0), ("2026-11-11", "openai/gpt-x", 1.0, 0.25, 5.0, 0.0)])
        query = next(r for r in api.requests if r["path"].endswith("/analytics/query"))
        self.assertEqual(query["headers"]["authorization"], "Bearer sk-or")
        self.assertEqual((query["body"]["filters"], query["body"]["dimensions"], query["body"]["granularity"]),
                         ([{"field": "workspace", "operator": "eq", "value": "w1"}], ["model"], "day"))
        self.assertEqual(query["body"]["metrics"], sorted(info["metrics"].values()))

    def test_the_workspace_is_named_or_the_only_one(self):
        provider_api(self)
        self.assertEqual(bf.fetch_openrouter("k", self.RUNS, "team")[1]["workspace"]["id"], "w2")
        self.assertEqual(bf.fetch_openrouter("k", self.RUNS, "w2")[1]["workspace"]["id"], "w2")

    def test_a_single_workspace_is_used_without_a_name(self):
        provider_api(self, workspaces=[{"id": "only", "name": "Mine", "slug": "mine"}])
        self.assertEqual(bf.fetch_openrouter("k", self.RUNS, "")[1]["workspace"]["id"], "only")

    def test_what_stops_a_fetch(self):
        cases = [({"workspaces": [{"id": "a", "name": "A", "slug": "a"}, {"id": "b", "name": "B", "slug": "b"}]},
                  "Could not tell which OpenRouter workspace to use"),
                 ({"meta": {"metrics": [{"name": "request_count"}], "dimensions": [], "granularities": []}},
                  "OpenRouter analytics has no metric for spend"),
                 ({"meta": {"metrics": [{"name": n} for n in ("requests", "spend", "prompt_tokens", "completion_tokens")],
                            "dimensions": [], "granularities": [{"name": "day"}]}}, "OpenRouter analytics has no hour granularity"),
                 ({"truncated": True}, "OpenRouter truncated the day rows"),
                 ({"rows": lambda body: [{"model": "m", "request_count": 1}]}, "No time field in an OpenRouter row")]
        for kwargs, message in cases:
            with self.subTest(message=message):
                provider_api(self, **kwargs)
                with self.assertRaises(SystemExit) as raised:
                    bf.fetch_openrouter("k", self.RUNS, "")
                self.assertIn(message, str(raised.exception))


FAKE_GCX = textwrap.dedent('''\
    #!/usr/bin/env python3
    """A stand-in gcx for `gcx api <prometheus query>`: llm_requests samples every 10 minutes from
    FROM_AGO to TO_AGO seconds before the query's time, for each provider in PROVIDERS."""
    import json, os, sys, urllib.parse
    with open(os.environ["FAKE_GCX_LOG"], "a") as f:
        f.write(json.dumps(sys.argv[1:]) + "\\n")
    if os.environ.get("FAKE_GCX_FAIL"):
        print("Error: not signed in")
        sys.exit(1)
    query = urllib.parse.parse_qs(urllib.parse.urlsplit(sys.argv[2]).query)
    at = int(query["time"][0])
    first, last = at - int(os.environ["FROM_AGO"]), at - int(os.environ["TO_AGO"])
    values = [[t, "0"] for t in range(first - first % 600, last, 600)]
    result = [{"metric": {"provider": p}, "values": values} for p in os.environ["PROVIDERS"].split(",") if p]
    print(json.dumps({"class": "hint", "message": "agent mode"}))
    print(json.dumps({"data": {"result": result}}))
    ''')


def fake_gcx(test: unittest.TestCase, providers="claude,openrouter", from_ago=DAY, to_ago=0) -> dict:
    tmp = tempfile.TemporaryDirectory()
    test.addCleanup(tmp.cleanup)
    path = pathlib.Path(tmp.name, "gcx")
    path.write_text(FAKE_GCX)
    path.chmod(0o755)
    return {"PATH": f"{tmp.name}{os.pathsep}{os.environ['PATH']}", "FAKE_GCX_LOG": str(pathlib.Path(tmp.name, "log")),
            "PROVIDERS": providers, "FROM_AGO": str(from_ago), "TO_AGO": str(to_ago)}


class RuleHistory(unittest.TestCase):
    def test_samples_are_read_thirty_days_at_a_time(self):
        env = fake_gcx(self, providers="claude", from_ago=2 * HOUR, to_ago=HOUR)
        with mock.patch.dict("os.environ", {**env, "GCX_CONTEXT": "my-stack"}):
            samples = bf.rule_samples("prom-uid", D - 40 * DAY, D)
        calls = [json.loads(line) for line in pathlib.Path(env["FAKE_GCX_LOG"]).read_text().splitlines()]
        self.assertEqual(len(calls), 2, "40 days take two 30-day queries")
        self.assertTrue(calls[0][1].startswith("/api/datasources/proxy/uid/prom-uid/api/v1/query?"))
        self.assertEqual(calls[0][-2:], ["--context", "my-stack"])
        self.assertIn("llm_requests%7Bsource%3D%22llm-observability%22%7D%5B30d%5D", calls[0][1])
        self.assertEqual(sorted(samples), ["claude"])
        self.assertEqual(len(samples["claude"]), 12, "six samples from each query")
        self.assertEqual(samples["claude"], sorted(samples["claude"]))

    def test_a_failed_query_stops(self):
        with mock.patch.dict("os.environ", {**fake_gcx(self), "FAKE_GCX_FAIL": "1"}), self.assertRaises(SystemExit) as raised:
            bf.rule_samples("p", D - DAY, D)
        self.assertIn("Reading the rule history failed: Error: not signed in", str(raised.exception))

    def test_plan_lists_each_providers_windows_and_runs(self):
        env = fake_gcx(self, providers="claude", from_ago=DAY, to_ago=0)
        args = bf.argparse.Namespace(since="2026-11-07", prometheus_uid="p")
        with mock.patch.dict("os.environ", env), mock.patch.object(bf.time, "time", return_value=D + 12 * HOUR):
            about, runs = bf.plan(args)
        # Claude's rules recorded from a day before "now" on (minus their 30-minute lag); OpenRouter's never.
        self.assertEqual(about["claude"]["windows"], [["2026-11-07T00:00:00Z", "2026-11-09T11:30:00Z"]])
        self.assertEqual(runs["claude"], [("day", D - 3 * DAY, D - DAY), ("hour", D - DAY, D - DAY + 11 * HOUR),
                                          ("minute", D - DAY + 11 * HOUR, D - DAY + 11 * HOUR + 30 * MINUTE)])
        self.assertEqual(about["openrouter"], {"rules_found": False, "recorded_until": None,
                                               "windows": [["2026-11-07T00:00:00Z", "2026-11-10T11:40:00Z"]]})


# ---------------------------------------------------------------------------------------------
# End to end: backfill.py as a program, and its file in the dashboards
# ---------------------------------------------------------------------------------------------

# Runs backfill.py's main() with the providers' base URLs pointed at a local server.
RUNNER = textwrap.dedent('''\
    import importlib.util, pathlib, sys
    spec = importlib.util.spec_from_file_location("backfill", sys.argv[1])
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    module.ANTHROPIC = sys.argv[2] + "/v1/organizations"
    module.OPENROUTER = sys.argv[2] + "/api/v1"
    module.RAW = pathlib.Path(sys.argv[3])
    sys.exit(module.main(sys.argv[4:]))
    ''')


class Program(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.tmp = pathlib.Path(tmp.name)
        (self.tmp / "runner.py").write_text(RUNNER)
        self.api = provider_api(self)
        since = (dt.datetime.now(dt.timezone.utc).date() - dt.timedelta(days=3)).isoformat()
        self.since = since
        keys = {"ANTHROPIC_ADMIN_KEY": "sk-ant-admin-test", "OPENROUTER_MANAGEMENT_KEY": "sk-or-mgmt-test"}
        # The rules ran over the last day only.
        self.env = {**os.environ, **fake_gcx(self, from_ago=DAY, to_ago=0), **keys, **NO_PROXY, "PYTHONDONTWRITEBYTECODE": "1"}

    def backfill(self, *args: str) -> subprocess.CompletedProcess:
        return subprocess.run([sys.executable, str(self.tmp / "runner.py"), str(HERE / "backfill.py"), self.api.url, str(self.tmp / "raw"),
                               *args], capture_output=True, text=True, env=self.env, timeout=120)

    def test_plan_prints_the_windows(self):
        proc = self.backfill("plan", "--since", self.since)
        self.assertEqual(proc.returncode, 0, proc.stderr)
        plan = json.loads(proc.stdout)
        self.assertEqual(sorted(plan), ["claude", "openrouter"])
        self.assertTrue(plan["claude"]["rules_found"])
        self.assertEqual(plan["claude"]["windows"][0][0], self.since + "T00:00:00Z")
        self.assertEqual(self.api.requests, [], "plan asks no provider")

    def test_fetch_writes_daily_totals_the_dashboards_embed(self):
        out = self.tmp / "llm-backfill.json"
        proc = self.backfill("fetch", "--since", self.since, "--out", str(out))
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertNotIn("sk-ant-admin-test", proc.stdout + proc.stderr, "keys are never printed")
        self.assertIn(f"Wrote {out}", proc.stderr)
        result = json.loads(out.read_text())
        self.assertEqual(result["since"], self.since)
        self.assertEqual({r["provider"] for r in result["rows"]}, {"claude", "openrouter"})
        self.assertIn("cost_report_check", result["claude"])
        self.assertEqual(result["openrouter"]["workspace"]["slug"], "default")
        self.assertTrue(any(r["path"].endswith("/cost_report") for r in self.api.requests), "whole days are cross-checked")
        self.assertTrue((self.tmp / "raw" / "openrouter-workspaces.json").is_file())

        dashboards = self.tmp / "dashboards"
        built = subprocess.run([sys.executable, str(HERE / "build_dashboards.py"), "--out", str(dashboards), "--rules-out",
                                str(self.tmp / "rules.json"), "--backfill", str(out), "--infinity-uid", "inf"],
                               capture_output=True, text=True, env=self.env, timeout=120)
        self.assertEqual(built.returncode, 0, built.stderr)
        history = json.loads((dashboards / "llm-history.json").read_text())
        self.assertEqual(history["spec"]["panels"][0]["title"], "About the data")
        self.assertIn("yesoreyeram-infinity-datasource", json.dumps(history))

    def test_skipping_both_providers_writes_the_coverage_only(self):
        out = self.tmp / "only-coverage.json"
        proc = self.backfill("fetch", "--since", self.since, "--out", str(out), "--skip-claude", "--skip-openrouter")
        self.assertEqual(proc.returncode, 0, proc.stderr)
        result = json.loads(out.read_text())
        self.assertEqual((result["rows"], sorted(result["coverage"])), ([], ["claude", "openrouter"]))
        self.assertEqual(self.api.requests, [])

    def test_an_unknown_command_is_refused(self):
        proc = self.backfill("push")
        self.assertEqual(proc.returncode, 2)
        self.assertIn("invalid choice: 'push'", proc.stderr)


if __name__ == "__main__":
    unittest.main()
