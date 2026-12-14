#!/usr/bin/env python3
"""Tests of build_dashboards.py, without Grafana: `python3 observability/grafana-llm/test_build_dashboards.py`.

Unit tests cover the TraceQL it writes (number literals, the nil guards on sums, the length check,
Claude and older crok pricing), the panel layout and the backfilled days it embeds. Component tests
build every dashboard in-process and check what Grafana relies on: queries under the parser's
limit, unique panel ids and refIds, a 24-column grid, the datasources and services passed in. End
to end, the script runs as a program: two builds are byte for byte the same, and a build with the
datasources the committed dashboards name gives exactly the files in dashboards/ and rules/, so a
change to the script that was not rebuilt and committed fails here.
"""

from __future__ import annotations

import argparse
import copy
import filecmp
import importlib.util
import io
import json
import pathlib
import re
import subprocess
import sys
import tempfile
import unittest
from contextlib import redirect_stderr, redirect_stdout

HERE = pathlib.Path(__file__).resolve().parent
sys.dont_write_bytecode = True  # no __pycache__ next to the code under test
spec = importlib.util.spec_from_file_location("build_dashboards", HERE / "build_dashboards.py")
bd = importlib.util.module_from_spec(spec)
spec.loader.exec_module(bd)

PRICES = json.loads((HERE / "prices.json").read_text())
DEFAULTS = {"claude_service": "claude-platform", "openrouter_service": "openrouter", "crok_service": "crok",
            "crok_skip_providers": "anthropic|openrouter", "datasource_uid": "tempo-uid", "datasource_name": "Tempo",
            "folder_uid": "llm-folder", "prometheus_uid": "prom-uid", "prometheus_name": "Prom"}


def ctx(prices: dict | None = None, **overrides) -> "bd.Ctx":
    return bd.Ctx(argparse.Namespace(**{**DEFAULTS, **overrides}), prices or PRICES)


def all_boards(c) -> list:
    return [bd.overview(c), bd.claude_dashboard(c), bd.openrouter_dashboard(c), bd.crok_dashboard(c), bd.harness_dashboard(c),
            bd.explorer_dashboard(c), bd.history_dashboard(c, bd.Backfill(None, "inf"))]


def panels(items: list) -> list:
    """Every panel, the ones inside collapsed rows too."""
    out = []
    for p in items:
        out.append(p)
        out += panels(p.get("panels", []))
    return out


def build(*args: str) -> subprocess.CompletedProcess:
    return subprocess.run([sys.executable, str(HERE / "build_dashboards.py"), *args], capture_output=True, text=True, timeout=120)


# ---------------------------------------------------------------------------------------------
# Unit
# ---------------------------------------------------------------------------------------------


class TraceQL(unittest.TestCase):
    def test_num_writes_plain_decimals(self):
        self.assertEqual(bd.num(2.5e-06), "0.0000025")
        self.assertEqual(bd.num(10.0), "10")
        self.assertEqual(bd.num(0.0), "0")
        self.assertEqual(bd.num(-0.0), "0")
        self.assertEqual(bd.num(-1.25), "-1.25")
        self.assertNotIn("e", bd.num(1 / 3 * 1e-9))

    def test_guarded_selects_only_spans_that_carry_what_is_summed(self):
        q = '{resource.service.name="x"}|sum_over_time(span.gen_ai.usage.input_tokens) by(name)'
        self.assertEqual(bd.guarded(q), '{resource.service.name="x"&&span.gen_ai.usage.input_tokens!=nil}'
                                        '|sum_over_time(span.gen_ai.usage.input_tokens) by(name)')
        either = '{a=1||b=2}|sum_over_time(span.c)'
        self.assertEqual(bd.guarded(either), '{(a=1||b=2)&&span.c!=nil}|sum_over_time(span.c)', "an || filter is wrapped first")
        count = '{a=1}|count_over_time()'
        self.assertEqual(bd.guarded(count), count)
        with_var = '{span.m=~`${model_re}`}|sum_over_time(span.cost)'
        self.assertEqual(bd.guarded(with_var), '{span.m=~`${model_re}`&&span.cost!=nil}|sum_over_time(span.cost)',
                         "a ${variable} inside the filter is kept whole")

    def test_worst_case_and_fits(self):
        self.assertEqual(bd.worst_case("a $model_re b ${key_re:regex} c"), f"a {'x' * 48} b {'x' * 48} c")
        self.assertTrue(bd.fits("{a=1}|count_over_time()"))
        self.assertFalse(bd.fits("{" + "a" * 990 + "=1}|sum_over_time(span.c)"), "the guard counts toward the limit")

    def test_claude_cost_has_one_term_per_nonzero_rate(self):
        q = bd.claude_cost("kind=server", 3.0, 0.3, 15.0, "span.gen_ai.response.model")
        terms = q.split("+")
        self.assertEqual(len(terms), 5)
        self.assertEqual(terms[0], "({kind=server}|sum_over_time(span.gen_ai.usage.input_tokens)by(span.gen_ai.response.model))*0.000003")
        self.assertIn("cache_read.input_tokens)by(span.gen_ai.response.model))*-0.0000027", terms[1], "cache reads are input at a discount")
        self.assertTrue(terms[2].endswith("*0.00000075"), "a 5m cache write is 1.25x input")
        self.assertTrue(terms[3].endswith("*0.000003"), "a 1h cache write is 2x input")
        self.assertEqual(len(bd.claude_cost("f", 3.0, 3.0, 0, "").split("+")), 3, "zero rates drop out")

    def test_model_match_allows_a_release_date(self):
        self.assertEqual(bd.model_match({"match": "claude-haiku-4-5"}), 'span.gen_ai.response.model=~"claude-haiku-4-5(-2.*)?"')
        self.assertEqual(bd.known_claude_models(ctx({"claude": [{"match": "a"}, {"match": "b"}], "crok": []})), "(a|b)(-2.*)?")

    def test_older_crok_cost_splits_when_too_long(self):
        c = ctx()
        group = {"provider": "deepseek", "match": "deepseek-v4-pro", "input": 2.0, "cache_read": 0.2, "output": 4.0, "off_peak": 0.5}
        self.assertEqual(bd.crok_rates(group), (1.0, 0.1, 2.0))
        joined = bd.older_crok_cost(c, group, by="name")
        self.assertEqual(len(joined), 2, "cache hits and misses, each with output")
        self.assertTrue(all("span.crok.backend=nil" in q for q in joined), "only crok 2.0.0 and older are priced here")
        long_scope = "span.x=~`" + "y" * 120 + "`"
        split = bd.older_crok_cost(c, group, scope=long_scope, by="name")
        self.assertEqual(len(split), 3, "output gets a query of its own")
        self.assertTrue(all(bd.fits(q) for q in split))

    def test_ctx_leaves_out_the_skipped_providers(self):
        c = ctx()
        self.assertTrue(all(g["provider"] not in ("anthropic", "openrouter") for g in c.crok_prices))
        self.assertEqual(c.crok_req(), 'resource.service.name="crok"&&span.gen_ai.provider.name!~"anthropic|openrouter"')
        self.assertIn("||span.crok.unsampled=true", c.crok_req(claude=True), "crok's own Claude spans count when unsampled")
        self.assertEqual(c.crok_req("openai"), 'resource.service.name="crok"&&span.gen_ai.provider.name=~"openai"')
        keep_all = ctx(crok_skip_providers="", prices={"claude": [], "crok": [{"provider": "anthropic", "match": "m"}]})
        self.assertEqual(keep_all.crok_req(), 'resource.service.name="crok"')
        self.assertEqual(len(keep_all.crok_prices), 1)
        self.assertEqual(c.failed("X"), "X&&status=error&&span.crok.cancelled=nil")
        self.assertIn('span.gen_ai.provider.name!~"anthropic|openrouter|openai|zai|deepseek"', c.crok_others())


class Prices(unittest.TestCase):
    """prices.json: each model id is priced by exactly one group, or it would count twice."""

    CLAUDE = ["claude-fable-5-1", "claude-mythos-5-1", "claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5", "claude-fable-5",
              "claude-opus-5", "claude-opus-4-5-20251101", "claude-opus-4-8", "claude-sonnet-5", "claude-sonnet-4-5-20250929",
              "claude-sonnet-4", "claude-haiku-4-5-20251001", "claude-opus-4-1-20250805", "claude-opus-4-20250514",
              "claude-3-5-haiku-20241022"]
    CROK = ["gpt-6-astra", "gpt-5.6-sol", "gpt-5.6-terra", "gpt-5.6-luna", "gpt-5.5", "deepseek-v4-pro", "deepseek-v4-flash",
            "deepseek-flash", "glm-5.3", "glm-5.3-flash"]

    def test_each_claude_model_falls_in_one_price_group(self):
        for model in self.CLAUDE:
            groups = [g["name"] for g in PRICES["claude"] if re.fullmatch(f"(?:{g['match']})(?:-2.*)?", model)]
            self.assertEqual(len(groups), 1, f"{model}: {groups}")

    def test_each_crok_model_falls_in_one_price_group(self):
        for model in self.CROK:
            groups = [g["name"] for g in PRICES["crok"] if re.fullmatch(g["match"], model)]
            self.assertEqual(len(groups), 1, f"{model}: {groups}")

    def test_every_group_is_complete(self):
        for g in PRICES["claude"] + PRICES["crok"]:
            self.assertTrue({"name", "match", "input", "cache_read", "output"} <= set(g), g["name"])
            self.assertLessEqual(g["cache_read"], g["input"], g["name"])


class Layout(unittest.TestCase):
    def test_board_wraps_at_24_columns_and_rows_collect_their_panels(self):
        board = bd.Board(ctx(), "uid", "Title", "desc", ["t"])
        board.add({"title": "a"}, 12, 4)
        board.add({"title": "b"}, 12, 6)
        board.add({"title": "c"}, 8, 3)
        board.row("Details", collapsed=True)
        board.add({"title": "d"}, 24, 5)
        board.row("Open")
        board.add({"title": "e"}, 6, 2)
        a, b, c, details, opened, e = board.panels
        self.assertEqual([p["gridPos"] for p in (a, b, c)], [{"h": 4, "w": 12, "x": 0, "y": 0}, {"h": 6, "w": 12, "x": 12, "y": 0},
                                                             {"h": 3, "w": 8, "x": 0, "y": 6}])
        self.assertEqual(details["gridPos"], {"h": 1, "w": 24, "x": 0, "y": 9})
        self.assertEqual([p["title"] for p in details["panels"]], ["d"], "a collapsed row holds its panels")
        self.assertEqual(e["gridPos"]["y"], opened["gridPos"]["y"] + 1)
        self.assertEqual([p["id"] for p in panels(board.panels)], [1, 2, 3, 4, 5, 6, 7])
        manifest = board.manifest()
        self.assertEqual((manifest["kind"], manifest["metadata"]), ("Dashboard", {"name": "uid", "annotations": {"grafana.app/folder": "llm-folder"}}))
        self.assertEqual(manifest["spec"]["tags"], ["llm-observability", "t"])

    def test_finish_names_the_queries(self):
        panel = bd.finish({}, [{} for _ in range(28)])
        self.assertEqual([t["refId"] for t in panel["targets"]][:3], ["A", "B", "C"])
        self.assertEqual([t["refId"] for t in panel["targets"]][25:], ["Z", "Q26", "Q27"])

    def test_stat_totals_add_up_range_queries(self):
        total = bd.stat("Spend", [bd.target("{a=1}|count_over_time()")], total=True)
        self.assertEqual((total["targets"][0]["metricsQueryType"], total["targets"][0]["step"]), ("range", "1m"))
        self.assertEqual(total["options"]["reduceOptions"]["calcs"], ["sum"])
        ratio = bd.stat("Ratio", [bd.target("{a=1}|count_over_time()", instant=True)], desc="Share.")
        self.assertEqual(ratio["targets"][0]["metricsQueryType"], "instant")
        self.assertTrue(ratio["description"].endswith(bd.RECENT_NOTE))

    def test_variables(self):
        var = bd.custom_var("source", "Source", [("Claude", "claude-platform"), ("crok", "crok")], include_all=True)
        self.assertEqual(var["query"], "Claude : claude-platform,crok")
        self.assertEqual((var["current"]["value"], var["allValue"]), ("$__all", ".*"))
        single = bd.custom_var("x", "X", [("a", "a"), ("b", "b")])
        self.assertEqual(single["current"], {"selected": True, "text": "a", "value": "a"})
        self.assertNotIn("allValue", single)
        self.assertEqual(bd.textbox_var("model_re", "Model", "d")["query"], ".*")
        self.assertEqual(bd.datasource_var(ctx())["current"], {"selected": True, "text": "Tempo", "value": "tempo-uid"})
        self.assertEqual(bd.prom_var(ctx(prometheus_name=""))["current"]["text"], "prom-uid", "the uid when no name is given")

    def test_series_names(self):
        renames = {r["options"]["regex"]: r["options"]["renamePattern"] for r in bd.provider_names()}
        self.assertEqual(renames, {"^openai((?: .*)?)$": "codex$1", "^zai((?: .*)?)$": "glm$1", "^anthropic((?: .*)?)$": "claude (crok)$1"})
        names = bd.quantile_names()
        self.assertEqual(re.sub(names[0]["options"]["regex"], names[0]["options"]["renamePattern"].replace("$1", r"\1"),
                                '{p=0.5, resource.service.name="crok"}'), "crok p50")
        self.assertEqual(bd.with_label_from_name("x", "model"), 'label_replace(x, "model", "$1", "name", `"?streamText (.+?)"?`)')
        self.assertEqual(bd.per_day("llm_spend_usd", by="provider", sel='provider="claude"'),
                         'sum by (provider) (sum_over_time(llm_spend_usd{provider="claude"}[1d] offset -1d))')


class EmbeddedBackfill(unittest.TestCase):
    DATA = {"generated_at": "2026-11-05T10:00:00Z",
            "coverage": {"claude": {"windows": [["2026-11-01T00:00:00Z", "2026-11-02T00:00:00Z"]]},
                         "openrouter": {"windows": [["2026-11-01T00:00:00Z", "2026-11-02T00:00:00Z"]]}},
            "openrouter": {"workspace": {"name": "Default"}},
            # Rows as backfill.py writes them.
            "rows": [{"day": "2026-11-01", "provider": "claude", "model": "m1", "price_group": "Haiku 4.5", "spend": 1.5,
                      "input": 100.0, "output": 10.0, "cache_read": 50.0},
                     {"day": "2026-11-01", "provider": "claude", "model": "m1", "price_group": "Haiku 4.5", "spend": 0.5,
                      "input": 10.0, "output": 1.0, "cache_read": 0.0},
                     {"day": "2026-11-01", "provider": "openrouter", "model": "m2", "price_group": "billed", "spend": 0.0,
                      "requests": 0.0, "input": 0.0, "output": 0.0},
                     {"day": "2026-11-02", "provider": "claude", "model": "m2", "price_group": "Opus 5.5", "spend": 2.0,
                      "input": 5.0, "output": 5.0, "cache_read": 0.0}]}

    def test_daily_totals_become_inline_csv(self):
        backfill = bd.Backfill(self.DATA, "inf-uid")
        self.assertTrue(backfill)
        (target,) = backfill.target(["provider", "model"], lambda r: [({"provider": r["provider"], "model": r["model"]}, r["spend"])])
        self.assertEqual(target["datasource"], {"type": "yesoreyeram-infinity-datasource", "uid": "inf-uid"})
        self.assertEqual(target["data"].splitlines(), ["t,ms,provider,model,v", "1793491200000,1793491200000,claude,m1,2",
                                                       "1793577600000,1793577600000,claude,m2,2"], "rows of a day add up; zeros drop out")
        self.assertEqual([c["text"] for c in target["columns"]], ["Time", "ms", "provider", "model", "Value"])
        self.assertEqual(target["filterExpression"], bd.IN_RANGE)

    def test_no_rows_no_queries(self):
        empty = bd.Backfill(None, "inf")
        self.assertFalse(empty)
        self.assertEqual(empty.target([], lambda r: []), [])

    def test_summary_names_the_windows_and_workspace(self):
        text = bd.Backfill(self.DATA, "inf").summary()
        self.assertIn("(fetched 2026-11-05 10:00 UTC)", text)
        self.assertIn("2026-11-01 00:00 UTC – 2026-11-02 00:00 UTC", text)
        self.assertEqual(text.count("2026-11-01 00:00 UTC"), 1, "a window both providers miss is named once")
        self.assertIn("(workspace Default)", text)


# ---------------------------------------------------------------------------------------------
# Component: every dashboard, built in-process
# ---------------------------------------------------------------------------------------------


class Dashboards(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.ctx = ctx()
        cls.boards = all_boards(cls.ctx)
        cls.rules = bd.history_rules(cls.ctx)

    def test_every_query_fits_the_parser(self):
        for board in self.boards:
            self.assertEqual(bd.check_lengths(board), [], board.uid)
        for rule in self.rules["rules"]:
            self.assertLessEqual(len(rule["data"][0]["model"]["query"]), bd.QUERY_LIMIT, rule["title"])

    def test_check_lengths_names_a_query_over_the_limit(self):
        board = bd.Board(self.ctx, "b", "B", "", [])
        board.add(bd.stat("Long", [bd.target("{" + "a" * 1000 + "}|count_over_time()")]), 6, 4)
        (problem,) = bd.check_lengths(board)
        self.assertRegex(problem, r"^b / Long: \d+ characters \(limit 1000\)$")

    def test_ids_refids_and_grid(self):
        uids = [b.uid for b in self.boards]
        self.assertEqual(len(uids), len(set(uids)))
        for board in self.boards:
            every = panels(board.panels)
            ids = [p["id"] for p in every]
            self.assertEqual(len(ids), len(set(ids)), board.uid)
            for p in every:
                grid = p["gridPos"]
                self.assertLessEqual(grid["x"] + grid["w"], 24, f"{board.uid} / {p.get('title')}")
                refs = [t["refId"] for t in p.get("targets", [])]
                self.assertEqual(len(refs), len(set(refs)), f"{board.uid} / {p.get('title')}")
                self.assertTrue(all(refs), f"{board.uid} / {p.get('title')}")

    def test_queries_use_the_datasource_variables_and_services(self):
        text = json.dumps([b.manifest() for b in self.boards])
        self.assertNotIn("tempo-uid", text.replace('"value": "tempo-uid"', ""), "panels read the ${ds} variable, not a fixed uid")
        self.assertIn('resource.service.name=\\"claude-platform\\"', text)
        custom = json.dumps([b.manifest() for b in all_boards(ctx(claude_service="my-claude", crok_service="my-crok"))])
        self.assertIn('resource.service.name=\\"my-claude\\"', custom)
        self.assertIn('resource.service.name=\\"my-crok\\"', custom)
        self.assertNotIn('resource.service.name=\\"claude-platform\\"', custom)

    def test_history_rules_record_into_the_prometheus_datasource(self):
        rules = self.rules["rules"]
        self.assertEqual((self.rules["title"], self.rules["folderUid"], self.rules["interval"]), ("llm-history", "llm-folder", 600))
        self.assertEqual(len({r["uid"] for r in rules}), len(rules), "uids are unique")
        self.assertEqual(len({r["title"] for r in rules}), len(rules))
        for rule in rules:
            self.assertEqual(rule["record"]["targetDatasourceUid"], "prom-uid")
            self.assertEqual(rule["data"][0]["datasourceUid"], "tempo-uid")
            self.assertTrue(rule["uid"].startswith("llm-hist-"))
        self.assertEqual([r["uid"] for r in bd.history_rules(ctx())["rules"]], [r["uid"] for r in rules], "uids are stable")
        providers = {r["labels"]["provider"] for r in rules}
        self.assertEqual(providers, {"claude", "openrouter", "codex", "glm", "deepseek", "other"})

    def test_a_backfill_adds_its_days_to_the_history(self):
        plain = bd.history_dashboard(self.ctx, bd.Backfill(None, "inf")).manifest()
        filled = bd.history_dashboard(self.ctx, bd.Backfill(EmbeddedBackfill.DATA, "inf-uid")).manifest()
        self.assertNotIn("yesoreyeram-infinity-datasource", json.dumps(plain))
        self.assertEqual(filled["spec"]["panels"][0]["title"], "About the data")
        self.assertIn("inf-uid", json.dumps(filled))
        self.assertIn("backfilled from the Claude and OpenRouter usage APIs", filled["spec"]["description"])


# ---------------------------------------------------------------------------------------------
# End to end: the script as a program
# ---------------------------------------------------------------------------------------------


class Program(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.tmp = pathlib.Path(tmp.name)

    def outputs(self, name: str, *extra: str) -> tuple[pathlib.Path, subprocess.CompletedProcess]:
        out = self.tmp / name
        proc = build("--out", str(out / "dashboards"), "--rules-out", str(out / "rules" / "llm-history.json"),
                     "--backfill", str(self.tmp / "no-backfill.json"), *extra)
        return out, proc

    def test_a_build_is_deterministic(self):
        first, proc = self.outputs("first")
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertEqual(len(proc.stdout.splitlines()), 9, "folder, seven dashboards and the rule group")
        second, _ = self.outputs("second")
        comparison = filecmp.dircmp(first / "dashboards", second / "dashboards")
        self.assertEqual((comparison.left_only, comparison.right_only), ([], []))
        for name in comparison.common_files:
            self.assertEqual((first / "dashboards" / name).read_bytes(), (second / "dashboards" / name).read_bytes(), name)
        self.assertEqual((first / "rules" / "llm-history.json").read_bytes(), (second / "rules" / "llm-history.json").read_bytes())

    def test_the_committed_dashboards_are_what_the_script_builds(self):
        committed = HERE / "dashboards"
        overview = json.loads((committed / "llm-overview.json").read_text())
        variables = {v["name"]: v["current"] for v in overview["spec"]["templating"]["list"]}
        folder = overview["metadata"]["annotations"]["grafana.app/folder"]
        out, proc = self.outputs("built", "--datasource-uid", variables["ds"]["value"], "--datasource-name", variables["ds"]["text"],
                                 "--prometheus-uid", variables["prom"]["value"], "--prometheus-name", variables["prom"]["text"],
                                 "--folder-uid", folder)
        self.assertEqual(proc.returncode, 0, proc.stderr)
        built = sorted(p.name for p in (out / "dashboards").iterdir())
        self.assertEqual(built, sorted(p.name for p in committed.glob("*.json")), "dashboards/ holds exactly what is built")
        stale = [name for name in built if (out / "dashboards" / name).read_text() != (committed / name).read_text()]
        if (out / "rules" / "llm-history.json").read_text() != (HERE / "rules" / "llm-history.json").read_text():
            stale.append("rules/llm-history.json")
        self.assertEqual(stale, [], "rebuild with observability/grafana-llm/setup.sh dashboards (or build_dashboards.py) and commit")

    def test_queries_too_long_fail_the_build_and_write_nothing(self):
        prices = copy.deepcopy(PRICES)
        prices["claude"][0]["match"] = "claude-" + "x" * 1200
        path = self.tmp / "prices.json"
        path.write_text(json.dumps(prices))
        out, proc = self.outputs("long", "--prices", str(path))
        self.assertEqual(proc.returncode, 1)
        self.assertIn("Queries too long for Grafana Cloud's TraceQL parser:", proc.stderr)
        self.assertFalse(out.exists())

    def test_a_backfill_file_is_embedded(self):
        path = self.tmp / "llm-backfill.json"
        path.write_text(json.dumps(EmbeddedBackfill.DATA))
        out = self.tmp / "with-backfill"
        proc = build("--out", str(out), "--rules-out", str(out / "rules.json"), "--backfill", str(path), "--infinity-uid", "my-infinity")
        self.assertEqual(proc.returncode, 0, proc.stderr)
        history = (out / "llm-history.json").read_text()
        self.assertIn('"uid": "my-infinity"', history)
        self.assertIn("1793491200000,1793491200000", history)

    def test_main_in_process_reports_the_files(self):
        out = io.StringIO()
        with redirect_stdout(out), redirect_stderr(io.StringIO()):
            code = bd.main(["--out", str(self.tmp / "d"), "--rules-out", str(self.tmp / "r.json"), "--backfill", str(self.tmp / "none")])
        self.assertEqual(code, 0)
        self.assertEqual(out.getvalue().splitlines()[0], str(self.tmp / "d" / "folder.json"))
        self.assertEqual(json.loads((self.tmp / "d" / "folder.json").read_text())["metadata"]["name"], "llm-observability")


if __name__ == "__main__":
    unittest.main()
