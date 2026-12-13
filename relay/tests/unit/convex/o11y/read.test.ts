/**
 * convex/lib/o11y/read.ts: reading a live dashboard's panels the way the panels read them (queries built from the
 * dashboard's variables, stats, charts, rankings, span lists) and the pages' own PromQL and TraceQL, against a fake
 * Grafana.
 */
import { describe, expect, test } from "vitest";
import { GrafanaError } from "../../../../convex/lib/o11y/grafana";
import type { Series } from "../../../../convex/lib/o11y/grafana";
import { translator } from "../../../../convex/lib/o11y/i18n";
import {
  BAR_POINTS,
  LINE_POINTS,
  PROM_UID,
  TEMPO_UID,
  changeOf,
  chartBlock,
  chartFromPanel,
  dashboard,
  findPanel,
  label,
  limiter,
  listFromSpans,
  makeCtx,
  message,
  promInstant,
  promRange,
  promValue,
  rankingBlock,
  rankingFromPanel,
  runPanel,
  section,
  spanRow,
  statFromPanel,
  statOf,
  statsFromPanels,
  tempoQuery,
  unitOf,
  wowRankingFromPanel,
} from "../../../../convex/lib/o11y/read";
import type { Query } from "./fake-grafana";
import { FakeGrafana, tableFrame, timeFrame } from "./fake-grafana";

const NOW = Date.UTC(2026, 5, 1, 12, 0, 0);
const HOUR = 3_600_000;

function ctxFor(g: FakeGrafana, range = "24h", lang: "en" | "de" = "en") {
  return makeCtx(g, range, lang, translator(lang), NOW);
}

const prom = (expr: string, extra: Record<string, unknown> = {}) => ({
  datasource: { type: "prometheus" },
  expr,
  ...extra,
});

describe("small helpers", () => {
  test("limiter runs at most n jobs at a time, in order", async () => {
    const limit = limiter(2);
    let running = 0;
    let peak = 0;
    const order: number[] = [];
    const job = (i: number) => async () => {
      running++;
      peak = Math.max(peak, running);
      await new Promise((resolve) => setTimeout(resolve, 5));
      order.push(i);
      running--;
      return i;
    };
    const results = await Promise.all([1, 2, 3, 4, 5].map((i) => limit(job(i))));
    expect(results).toEqual([1, 2, 3, 4, 5]);
    expect(peak).toBe(2);
    expect(order).toHaveLength(5);
  });

  test("limiter frees its slot when a job fails", async () => {
    const limit = limiter(1);
    await expect(limit(async () => Promise.reject(new Error("no")))).rejects.toThrow("no");
    expect(await limit(async () => "next")).toBe("next");
  });

  test("makeCtx: the range in ms (24 h for an unknown one) ending now", () => {
    const g = new FakeGrafana();
    const ctx = ctxFor(g, "7d");
    expect([ctx.rangeMs, ctx.from, ctx.to, ctx.range, ctx.lang]).toEqual([
      7 * 24 * HOUR,
      NOW - 7 * 24 * HOUR,
      NOW,
      "7d",
      "en",
    ]);
    expect(ctxFor(g, "90d").rangeMs).toBe(24 * HOUR);
  });

  test("message: an error's text, at most 300 characters", () => {
    expect(message(new Error("boom"))).toBe("boom");
    expect(message("plain")).toBe("plain");
    const long = message(new Error("x".repeat(400)));
    expect(long).toHaveLength(301);
    expect(long.endsWith("…")).toBe(true);
  });

  test("section: a block with its title and footer; a failure becomes an error block", async () => {
    expect(await section("Title", async () => ({ kind: "note", text: "hi" }), "Footer")).toEqual({
      title: "Title",
      footer: "Footer",
      block: { kind: "note", text: "hi" },
    });
    expect(await section(undefined, async () => ({ kind: "note", text: "hi" }))).toEqual({
      title: undefined,
      block: { kind: "note", text: "hi" },
    });
    expect(
      await section(
        "Broken",
        async () => {
          throw new GrafanaError("HTTP 500");
        },
        "Footer",
      ),
    ).toEqual({ title: "Broken", block: { kind: "error", message: "HTTP 500" } });
  });

  test.each([
    ["currencyUSD", "usd"],
    ["percentunit", "ratio"],
    ["s", "seconds"],
    ["ms", "ms"],
    ["bytes", "bytes"],
    ["decbytes", "bytes"],
    ["suffix: req/min", "perMin"],
    ["suffix: tok/s", "tps"],
    ["short", "count"],
    [undefined, "count"],
  ])("unitOf(%j) is %s", (grafana, unit) => {
    expect(unitOf(grafana)).toBe(unit);
  });

  test("changeOf, statOf and label", () => {
    expect(changeOf(12, 10)).toBe(0.2);
    expect(changeOf(null, 10)).toBeNull();
    expect(changeOf(10, null)).toBeNull();
    expect(changeOf(10, 0)).toBeNull();
    expect(statOf("Calls", 12.34, "count")).toEqual({ label: "Calls", value: 12, unit: "count" });
    expect(statOf("Calls", 2.345, "count", { better: "up" })).toEqual({
      label: "Calls",
      value: 2.3,
      unit: "count",
      better: "up",
    });
    expect(statOf("Spend", 1.23456789, "usd")).toEqual({ label: "Spend", value: 1.23457, unit: "usd" });
    expect(statOf("Spend", null, "usd")).toEqual({ label: "Spend", value: null, unit: "usd" });
    const series: Series = { refId: "A", name: "x", labels: { model: '"grok-4"', plain: "p" }, points: [] };
    expect([label(series, "model"), label(series, "plain"), label(series, "missing")]).toEqual(["grok-4", "p", ""]);
  });
});

describe("dashboards and panels", () => {
  const board = {
    uid: "dash",
    title: "LLM Overview",
    panels: [
      { type: "row", title: "Spend", panels: [{ type: "stat", title: "Spend" }] },
      { type: "timeseries", title: "Spend" },
    ],
  };

  test("a dashboard is fetched once per build", async () => {
    const g = new FakeGrafana({ dash: board });
    const ctx = ctxFor(g);
    await Promise.all([dashboard(ctx, "dash"), dashboard(ctx, "dash"), findPanel(ctx, "dash", "Spend")]);
    expect(g.gets).toEqual(["/api/dashboards/uid/dash"]);
  });

  test("a missing dashboard or panel is an error that names it", async () => {
    const ctx = ctxFor(new FakeGrafana({ dash: board }));
    await expect(dashboard(ctx, "gone")).rejects.toThrow("No dashboard gone.");
    await expect(findPanel(ctx, "dash", "Latency")).rejects.toThrow('"Latency" is no longer on LLM Overview.');
  });

  test("panels nested in rows are found, rows themselves are not; the type narrows the match", async () => {
    const ctx = ctxFor(new FakeGrafana({ dash: board }));
    expect((await findPanel(ctx, "dash", "Spend")).type).toBe("stat");
    expect((await findPanel(ctx, "dash", "Spend", "timeseries")).type).toBe("timeseries");
  });
});

describe("runPanel", () => {
  const board = {
    uid: "dash",
    title: "Board",
    templating: { list: [{ name: "model", type: "custom", current: { value: "grok-4" } }] },
    panels: [
      {
        type: "timeseries",
        title: "Spend",
        targets: [prom('sum(rate(spend{model="$model"}[$__rate_interval]))', { legendFormat: "{{provider}}" })],
        transformations: [{ id: "renameByRegex", options: { regex: "openai", renamePattern: "codex" } }],
      },
      {
        type: "timeseries",
        title: "Daily",
        timeFrom: "now-14d",
        targets: [prom("sum(increase(spend[1d]))", { interval: "1d", refId: "X" })],
      },
      {
        type: "timeseries",
        title: "Tempo",
        targets: [
          {
            datasource: { type: "tempo" },
            queryType: "traceql",
            query: "{} | rate()",
            metricsQueryType: "range",
            step: "5m",
          },
        ],
      },
      {
        type: "table",
        title: "Spans",
        targets: [
          { datasource: { type: "tempo", uid: "my-tempo" }, queryType: "traceql", query: "{}", tableType: "spans" },
        ],
      },
      {
        type: "table",
        title: "Quantiles",
        targets: [
          {
            datasource: { type: "tempo" },
            query: "{} | quantile_over_time(duration, .9)",
            metricsQueryType: "instant",
          },
        ],
      },
    ],
  };

  test("a Prometheus panel: variables filled, the chart step, its legend and renames", async () => {
    const g = new FakeGrafana({ dash: board }, () => ({
      frames: [
        timeFrame(
          [NOW - HOUR, NOW],
          [
            { labels: { provider: "openai" }, values: [1, 2] },
            { labels: { provider: "zai" }, values: [3, null] },
          ],
        ),
      ],
    }));
    const ran = await runPanel(ctxFor(g), "dash", "Spend");
    expect(g.posts).toHaveLength(1);
    const { path, body } = g.posts[0];
    expect(path).toBe("/api/ds/query");
    expect(body.from).toBe(String(NOW - 24 * HOUR));
    expect(body.to).toBe(String(NOW));
    expect(body.queries).toEqual([
      {
        refId: "A",
        datasource: { type: "prometheus", uid: PROM_UID },
        expr: 'sum(rate(spend{model="grok-4"}[48m]))',
        legendFormat: "{{provider}}",
        intervalMs: 720_000,
        maxDataPoints: 150,
      },
    ]);
    expect(ran.series.map((s) => s.name)).toEqual(["codex", "zai"]);
    expect(ran.step).toBe(720_000);
    expect(ran.from).toBe(NOW - 24 * HOUR);
  });

  test("a panel's own range and fixed interval win over the page's", async () => {
    const g = new FakeGrafana({ dash: board }, () => ({ frames: [timeFrame([NOW], [{ values: [1] }])] }));
    const ran = await runPanel(ctxFor(g), "dash", "Daily");
    const query = g.posts[0].body.queries[0];
    expect(query.refId).toBe("X");
    expect(query.intervalMs).toBe(86_400_000);
    expect(g.posts[0].body.from).toBe(String(NOW - 14 * 24 * HOUR));
    expect(ran.step).toBe(86_400_000);
  });

  test("a Tempo range query keeps its step, unless drawn as a chart", async () => {
    const g = new FakeGrafana({ dash: board }, () => ({ frames: [timeFrame([NOW], [{ values: [1] }])] }));
    await runPanel(ctxFor(g, "1h"), "dash", "Tempo");
    expect(g.posts[0].body.queries[0]).toMatchObject({ datasource: { type: "tempo", uid: TEMPO_UID }, step: "5m" });
    await runPanel(ctxFor(g, "1h"), "dash", "Tempo", { chart: true, points: BAR_POINTS });
    expect(g.posts[1].body.queries[0].step).toBe("2m");
  });

  test("a span table comes back as rows; with none and an error it fails", async () => {
    const rows = [{ traceName: "call", duration: 1 }];
    const ok = new FakeGrafana({ dash: board }, () => ({ frames: [tableFrame(rows)] }));
    const ran = await runPanel(ctxFor(ok), "dash", "Spans");
    expect(ran.rows).toEqual(rows);
    expect(ok.posts[0].body.queries[0].datasource).toEqual({ type: "tempo", uid: "my-tempo" });
    const failing = new FakeGrafana({ dash: board }, () => ({ error: "tempo is down" }));
    await expect(runPanel(ctxFor(failing), "dash", "Spans")).rejects.toThrow(new GrafanaError("tempo is down"));
  });

  test("series without a value and an error fail; quantile series are named as people say them", async () => {
    const failing = new FakeGrafana({ dash: board }, () => ({
      error: "bad expr",
      frames: [timeFrame([NOW], [{ values: [null] }])],
    }));
    await expect(runPanel(ctxFor(failing), "dash", "Spend")).rejects.toThrow("bad expr");
    const quantiles = new FakeGrafana({ dash: board }, () => ({
      frames: [
        timeFrame(
          [NOW],
          [
            { displayName: '{p=0.9, span.gen_ai.tool.name="grep"}', values: [1.5] },
            { displayName: "{p=0.5}", values: [0.2] },
            { displayName: "plain", values: [1] },
          ],
        ),
      ],
    }));
    const ran = await runPanel(ctxFor(quantiles), "dash", "Quantiles");
    expect(ran.series.map((s) => s.name)).toEqual(["grep p90", "p50", "plain"]);
  });
});

describe("stats", () => {
  const board = {
    uid: "stats",
    title: "Stats",
    panels: [
      {
        type: "stat",
        title: "Spend",
        targets: [prom("spend")],
        fieldConfig: { defaults: { unit: "currencyUSD" } },
        options: { reduceOptions: { calcs: ["sum"] } },
      },
      { type: "stat", title: "Requests", targets: [prom("requests")], options: { reduceOptions: { calcs: ["sum"] } } },
      {
        type: "stat",
        title: "Cache hit rate",
        targets: [prom("hits", { refId: "hits" }), prom("total", { refId: "total" })],
        transformations: [
          { id: "calculateField", options: { binary: { left: "hits", right: "total", operator: "/" } } },
        ],
        fieldConfig: { defaults: { unit: "percentunit" } },
      },
      {
        type: "stat",
        title: "Spend, week over week",
        targets: [prom("now", { refId: "A" }), prom("before", { refId: "B" })],
        fieldConfig: {
          defaults: { unit: "short" },
          overrides: [
            { matcher: { id: "byFrameRefID", options: "A" }, properties: [{ id: "unit", value: "currencyUSD" }] },
          ],
        },
      },
      { type: "stat", title: "p95 latency", targets: [prom("latency")], fieldConfig: { defaults: { unit: "s" } } },
      {
        type: "stat",
        title: "Total column",
        targets: [prom("x")],
        fieldConfig: {
          overrides: [{ matcher: { id: "byName", options: "Total (sum)" }, properties: [{ id: "unit", value: "ms" }] }],
        },
      },
    ],
  };

  function grafana(values: Record<string, (number | null)[]>) {
    return new FakeGrafana({ stats: board }, (query: Query) => {
      const expr = String(query.expr);
      return { frames: [timeFrame([NOW - HOUR, NOW], [{ displayName: expr, values: values[expr] ?? [null, null] }])] };
    });
  }

  test("a sum panel is read as the total of its series", async () => {
    const ctx = ctxFor(grafana({ spend: [1.25, 2.5], requests: [10.4, 2.2] }));
    expect(await statFromPanel(ctx, "stats", { panel: "Spend", better: "down" })).toEqual({
      label: "Spend",
      value: 3.75,
      unit: "usd",
      better: "down",
    });
    // Counts come whole once they reach 10.
    expect(await statFromPanel(ctx, "stats", { panel: "Requests", label: "Calls" })).toEqual({
      label: "Calls",
      value: 13,
      unit: "count",
    });
  });

  test("a sum panel without data reads 0", async () => {
    const ctx = ctxFor(grafana({}));
    expect((await statFromPanel(ctx, "stats", { panel: "Requests" })).value).toBe(0);
  });

  test("a ratio panel divides its two named series", async () => {
    const ctx = ctxFor(grafana({ hits: [3, 3], total: [6, 6] }));
    expect(await statFromPanel(ctx, "stats", { panel: "Cache hit rate" })).toEqual({
      label: "Cache hit rate",
      value: 0.5,
      unit: "ratio",
    });
    const none = ctxFor(grafana({ hits: [1, 1], total: [0, 0] }));
    expect((await statFromPanel(none, "stats", { panel: "Cache hit rate" })).value).toBeNull();
  });

  test("a week-over-week panel: query A is the value, B the change", async () => {
    const ctx = ctxFor(grafana({ now: [null, 42.5], before: [0.1, 0.25] }));
    expect(await statFromPanel(ctx, "stats", { panel: "Spend, week over week" })).toEqual({
      label: "Spend, week over week",
      value: 42.5,
      unit: "usd",
      change: 0.25,
      better: "up",
    });
    const noChange = ctxFor(grafana({ now: [1, 2], before: [null, null] }));
    expect(await statFromPanel(noChange, "stats", { panel: "Spend, week over week", better: "down" })).toMatchObject({
      change: null,
      better: "down",
    });
  });

  test("other panels read their last value; a value column's unit override wins", async () => {
    const ctx = ctxFor(grafana({ latency: [1.5, null], x: [7, 8] }));
    expect(await statFromPanel(ctx, "stats", { panel: "p95 latency" })).toEqual({
      label: "p95 latency",
      value: 1.5,
      unit: "seconds",
    });
    expect((await statFromPanel(ctx, "stats", { panel: "Total column" })).unit).toBe("ms");
    expect((await statFromPanel(ctx, "stats", { panel: "Total column", read: "total" })).value).toBe(15);
  });

  test("labels are translated with the page", async () => {
    const ctx = makeCtx(grafana({ spend: [1, 1] }), "24h", "de", (english) => `de:${english}`, NOW);
    expect((await statFromPanel(ctx, "stats", { panel: "Spend" })).label).toBe("de:Spend");
  });

  test("a grid: a panel that fails shows no value; only when all fail is the block an error", async () => {
    const ctx = ctxFor(grafana({ spend: [1, 2] }));
    const block = await statsFromPanels(ctx, "stats", [
      { panel: "Spend" },
      { panel: "Gone", label: "Gone label", unit: "usd" },
      { panel: "Also gone" },
    ]);
    expect(block).toEqual({
      kind: "stats",
      items: [
        { label: "Spend", value: 3, unit: "usd" },
        { label: "Gone label", value: null, unit: "usd" },
        { label: "Also gone", value: null, unit: "count" },
      ],
    });
    await expect(statsFromPanels(ctx, "stats", [{ panel: "Gone" }, { panel: "Also gone" }])).rejects.toThrow(
      '"Gone" is no longer on Stats.',
    );
  });
});

const series = (name: string, points: [number, number | null][]): Series => ({ refId: "A", name, labels: {}, points });

describe("chartBlock", () => {
  test("additive bars: the largest kept, the rest as Other, steps without data as 0", () => {
    const ctx = ctxFor(new FakeGrafana(), "1h");
    const step = 600_000;
    const from = NOW - HOUR;
    const block = chartBlock(
      ctx,
      [
        series("small", [[NOW, 1]]),
        series("big", [
          [from, 5],
          [from + 2 * step, 5],
        ]),
        series("zero", [[from, 0]]),
        series("mid", [[from + step, 3]]),
        series("tiny", [[from + step, 0.5]]),
      ],
      { style: "bars", stacked: true, unit: "usd", step, keep: 2 },
    );
    const grid = (values: Record<number, number>) =>
      Array.from({ length: 7 }, (_, i) => [from + i * step, values[i] ?? 0]);
    expect(block).toEqual({
      kind: "chart",
      style: "bars",
      stacked: true,
      unit: "usd",
      step,
      series: [
        { name: "big", slot: 1, total: 10, points: grid({ 0: 5, 2: 5 }) },
        { name: "mid", slot: 2, total: 3, points: grid({ 1: 3 }) },
        { name: "Other", slot: 0, total: 1.5, points: grid({ 1: 0.5, 6: 1 }) },
      ],
    });
  });

  test("lines: the largest by average kept, the others counted in `more`; no totals", () => {
    const ctx = ctxFor(new FakeGrafana(), "1h");
    const block = chartBlock(
      ctx,
      [
        series("b", [
          [NOW - 60_000, 2],
          [NOW, null],
        ]),
        series("a", [[NOW, 9]]),
        series("c", [[NOW, 1]]),
        series("empty", [[NOW, null]]),
      ],
      { style: "line", unit: "seconds", step: 30_000, keep: 2 },
    );
    expect(block).toEqual({
      kind: "chart",
      style: "line",
      unit: "seconds",
      step: 30_000,
      series: [
        { name: "a", slot: 1, total: null, points: [[NOW, 9]] },
        {
          name: "b",
          slot: 2,
          total: null,
          points: [
            [NOW - 60_000, 2],
            [NOW, null],
          ],
        },
      ],
      more: 1,
    });
  });

  test("dashed comparison lines, fixed slots, expression names and renames", () => {
    const ctx = ctxFor(new FakeGrafana(), "1h");
    const block = chartBlock(
      ctx,
      [
        series("failed", [[NOW, 1]]),
        series("passed", [[NOW, 5]]),
        series("count_over_time", [[NOW, 3]]),
        series("7 days earlier", [[NOW, 4]]),
        series("openai", [[NOW, 2]]),
      ],
      {
        style: "line",
        unit: "ratio",
        step: 30_000,
        dashed: ["7 days earlier"],
        slots: { passed: 4, failed: 1 },
        name: "Turns",
        rename: (name) => (name === "openai" ? "codex" : name),
      },
    );
    if (block.kind !== "chart") throw new Error("not a chart");
    expect(block.series.map((s) => [s.name, s.slot, s.dashed ?? false])).toEqual([
      ["passed", 4, false],
      // The free slots go in alphabetical order (case aside): codex before Turns.
      ["Turns", 3, false],
      ["codex", 2, false],
      ["failed", 1, false],
      ["7 days earlier", 0, true],
    ]);
  });

  test("a series named after its query takes the chart's name, else 'Value' in the page's language", () => {
    const de = makeCtx(new FakeGrafana(), "1h", "de", translator("de"), NOW);
    const block = chartBlock(de, [series("(a / b)", [[NOW, 1]])], { style: "line", unit: "ratio", step: 30_000 });
    if (block.kind !== "chart") throw new Error("not a chart");
    expect(block.series[0].name).toBe(translator("de")("Value"));
  });

  test("values are rounded to six significant digits", () => {
    const ctx = ctxFor(new FakeGrafana(), "1h");
    const block = chartBlock(ctx, [series("x", [[NOW, 1 / 3]])], { style: "line", unit: "ratio", step: 30_000 });
    if (block.kind !== "chart") throw new Error("not a chart");
    expect(block.series[0].points).toEqual([[NOW, 0.333333]]);
  });
});

describe("chartFromPanel", () => {
  test("lines take the comparison styles the panel's overrides set", async () => {
    const board = {
      uid: "c",
      title: "C",
      panels: [
        {
          type: "timeseries",
          title: "Spend per day",
          targets: [prom("x")],
          fieldConfig: {
            defaults: { unit: "currencyUSD" },
            overrides: [
              { matcher: { id: "byName", options: "last week" }, properties: [{ id: "custom.lineStyle", value: {} }] },
            ],
          },
        },
      ],
    };
    const g = new FakeGrafana({ c: board }, () => ({
      frames: [
        timeFrame(
          [NOW],
          [
            { displayName: "this week", values: [3] },
            { displayName: "last week", values: [2] },
          ],
        ),
      ],
    }));
    const block = await chartFromPanel(ctxFor(g, "24h"), "c", "Spend per day", { style: "bars" });
    if (block.kind !== "chart") throw new Error("not a chart");
    expect(block.unit).toBe("usd");
    expect(block.series.map((s) => [s.name, s.dashed ?? false])).toEqual([
      ["this week", false],
      ["last week", true],
    ]);
    expect(LINE_POINTS).toBe(120);
    expect(BAR_POINTS).toBe(48);
    // Bars are drawn at the 48-point step: 30 minutes for a day.
    expect(block.step).toBe(1_800_000);
  });
});

describe("rankings", () => {
  test("rankingBlock merges, sorts, limits and shares", () => {
    const ctx = ctxFor(new FakeGrafana());
    const block = rankingBlock(
      ctx,
      [
        { label: "a", value: 3 },
        { label: "b", value: 0 },
        { label: "a", value: 2 },
        { label: "c", value: 10 },
      ],
      "count",
      { limit: 1, shares: true },
    );
    expect(block).toEqual({
      kind: "ranking",
      unit: "count",
      rows: [{ label: "c", value: 10, detail: [{ v: 0.666667, u: "ratio" }] }],
      more: 1,
      empty: "Nothing in this range",
    });
  });

  test("smallest first, zeros kept, renamed", () => {
    const ctx = ctxFor(new FakeGrafana());
    const block = rankingBlock(
      ctx,
      [
        { label: "x", value: 0.5, detail: [{ t: "chip" }] },
        { label: "openai", value: 0 },
      ],
      "ratio",
      { order: "asc", keepZero: true, rename: (n) => (n === "openai" ? "codex" : n) },
    );
    expect(block).toEqual({
      kind: "ranking",
      unit: "ratio",
      rows: [
        { label: "codex", value: 0 },
        { label: "x", value: 0.5, detail: [{ t: "chip" }] },
      ],
      empty: "Nothing in this range",
    });
  });

  test("rankingFromPanel: totals, last values for a percentile table, shares for a pie", async () => {
    const board = {
      uid: "r",
      title: "R",
      panels: [
        {
          type: "piechart",
          title: "Spend by model",
          targets: [prom("spend")],
          fieldConfig: { defaults: { unit: "currencyUSD" } },
        },
        {
          type: "table",
          title: "p90 tool time by tool",
          targets: [prom("p90")],
          transformations: [{ id: "reduce", options: { reducers: ["lastNotNull"] } }],
          fieldConfig: { defaults: { unit: "s" } },
        },
      ],
    };
    const g = new FakeGrafana({ r: board }, (query) =>
      query.expr === "spend"
        ? {
            frames: [
              timeFrame(
                [NOW - HOUR, NOW],
                [
                  { displayName: "grok-4", values: [1, 2] },
                  { displayName: "grok-3", values: [1, null] },
                ],
              ),
            ],
          }
        : {
            frames: [
              timeFrame(
                [NOW - HOUR, NOW],
                [
                  { displayName: "grep p90", values: [9, 2] },
                  { displayName: "read p90", values: [1, 3] },
                ],
              ),
            ],
          },
    );
    const ctx = ctxFor(g);
    expect(await rankingFromPanel(ctx, "r", "Spend by model")).toEqual({
      kind: "ranking",
      unit: "usd",
      rows: [
        { label: "grok-4", value: 3, detail: [{ v: 0.75, u: "ratio" }] },
        { label: "grok-3", value: 1, detail: [{ v: 0.25, u: "ratio" }] },
      ],
      empty: "Nothing in this range",
    });
    const tools = await rankingFromPanel(ctx, "r", "p90 tool time by tool");
    expect(tools).toMatchObject({
      unit: "seconds",
      rows: [
        { label: "read", value: 3 },
        { label: "grep", value: 2 },
      ],
    });
  });

  test("wowRankingFromPanel: this week, the week before as a chip, the change", async () => {
    const board = {
      uid: "w",
      title: "W",
      panels: [
        {
          type: "table",
          title: "Spend by model, week over week",
          targets: [prom("a", { refId: "A" }), prom("b", { refId: "B" }), prom("c", { refId: "C" })],
          fieldConfig: { defaults: { unit: "currencyUSD" } },
        },
      ],
    };
    const g = new FakeGrafana({ w: board }, (query) => {
      const values: Record<string, Record<string, number | null>> = {
        a: { "grok-4": 12, "grok-3": 3, idle: 0 },
        b: { "grok-4": 10 },
        c: { "grok-4": 0.2, "grok-3": Number.POSITIVE_INFINITY },
      };
      const byName = values[String(query.expr)];
      return {
        frames: [
          timeFrame(
            [NOW],
            Object.entries(byName).map(([name, v]) => ({ displayName: name, values: [v] })),
          ),
        ],
      };
    });
    expect(
      await wowRankingFromPanel(ctxFor(g), "w", "Spend by model, week over week", { better: "down", limit: 1 }),
    ).toEqual({
      kind: "ranking",
      unit: "usd",
      rows: [
        {
          label: "grok-4",
          value: 12,
          detail: [{ v: 10, u: "usd", s: "the week before" }],
          change: 0.2,
          better: "down",
        },
      ],
      more: 1,
      empty: "Nothing in this range",
    });
  });
});

describe("span lists", () => {
  test("spanRow: what the call was, its numbers, and how it ended", () => {
    const ctx = ctxFor(new FakeGrafana());
    expect(
      spanRow(ctx, {
        "service.name": "openrouter",
        "gen_ai.provider.name": "openai",
        "trace.metadata.openrouter.provider_name": "Azure",
        "gen_ai.agent.name": "crok",
        "crok.backend": "nil",
        "crok.turn.outcome": "max_tokens",
        "gen_ai.usage.input_tokens": "1200",
        "gen_ai.usage.cache_read.input_tokens": 800,
        "gen_ai.usage.cache_write.input_tokens": 0,
        "gen_ai.usage.output_tokens": 50,
        "crok.model_calls": 2,
        "crok.tool_calls": 3,
        "crok.tool_errors": 1,
        "crok.tool.kind": "execute",
        "crok.tool.exit_code": 1,
        "anthropic.message.stop_reason": "end_turn",
        "gen_ai.request.reasoning.level": "high",
        "error.type": "timeout",
        "agento11y.tag.surface": "tui",
        duration: 2_500_000_000,
        "gen_ai.usage.total_cost": 0.0123,
        time: 1_700_000_000_000,
        "gen_ai.request.model": "gpt-5",
      }),
    ).toEqual({
      title: "gpt-5",
      detail: [
        { t: "OpenRouter" },
        { t: "codex" },
        { t: "Azure" },
        { t: "crok" },
        { t: "max_tokens" },
        { v: 1200, u: "tokens", s: "in" },
        { v: 800, u: "tokens", s: "cached" },
        { v: 50, u: "tokens", s: "out" },
        { v: 2, u: "count", s: "model calls" },
        { v: 3, u: "count", s: "tool runs" },
        { v: 1, u: "count", s: "tool errors" },
        { t: "execute" },
        { t: "exit 1" },
        { t: "end_turn" },
        { t: "high" },
        { t: "timeout" },
        { t: "tui" },
        { v: 2.5, u: "seconds" },
      ],
      value: { v: 0.0123, u: "usd" },
      time: 1_700_000_000_000,
      status: "bad",
    });
  });

  test.each([
    [
      { "service.name": "crok", "crok.turn.outcome": "cancelled", name: "turn" },
      { title: "turn", detail: [{ t: "cancelled" }], status: "warn" },
    ],
    [
      { "crok.cancelled": "true", traceName: "t", "crok.turn.outcome": "completed" },
      { title: "t", detail: [{ t: "completed" }], status: "warn" },
    ],
    [
      { "crok.tool.outcome": "error", "gen_ai.tool.name": "grep" },
      { title: "grep", status: "bad" },
    ],
    [{ "crok.cost.usd": "0" }, { title: "—" }],
    [{}, { title: "—" }],
  ])("spanRow(%j)", (row, expected) => {
    expect(spanRow(ctxFor(new FakeGrafana()), row)).toEqual(expected);
  });

  test("listFromSpans: newest first, at most `limit`", async () => {
    const board = {
      uid: "l",
      title: "L",
      panels: [{ type: "table", title: "Latest", targets: [{ datasource: { type: "tempo" }, tableType: "spans" }] }],
    };
    const rows = [1, 5, 3].map((i) => ({ traceName: `call ${i}`, time: NOW - (10 - i) * 1000 }));
    const g = new FakeGrafana({ l: board }, () => ({ frames: [tableFrame(rows)] }));
    const block = await listFromSpans(ctxFor(g), "l", "Latest", 2);
    expect(block).toEqual({
      kind: "list",
      rows: [
        { title: "call 5", time: NOW - 5000 },
        { title: "call 3", time: NOW - 7000 },
      ],
      empty: "No calls in this range",
    });
  });
});

describe("the pages' own queries", () => {
  test("promInstant: one instant query with the page's range filled in", async () => {
    const g = new FakeGrafana({}, () => ({ frames: [timeFrame([NOW], [{ labels: { model: "m" }, values: [4] }])] }));
    const result = await promInstant(ctxFor(g, "7d"), "sum(increase(x[$__range]))");
    expect(g.posts[0].body.queries).toEqual([
      {
        refId: "A",
        datasource: { type: "prometheus", uid: PROM_UID },
        expr: "sum(increase(x[7d]))",
        instant: true,
        range: false,
      },
    ]);
    expect(result.map((s) => s.name)).toEqual(["m"]);
    const failing = new FakeGrafana({}, () => ({ error: "parse error" }));
    await expect(promInstant(ctxFor(failing), "x")).rejects.toThrow("parse error");
  });

  test("promRange: at a chart step by default, or the one asked", async () => {
    const g = new FakeGrafana({}, () => ({ frames: [timeFrame([NOW], [{ values: [1] }])] }));
    await promRange(ctxFor(g, "24h"), "rate(x[$__interval])");
    expect(g.posts[0].body.queries[0]).toEqual({
      refId: "A",
      datasource: { type: "prometheus", uid: PROM_UID },
      expr: "rate(x[12m])",
      instant: false,
      range: true,
      intervalMs: 720_000,
      interval: "12m",
      maxDataPoints: 150,
    });
    await promRange(ctxFor(g, "24h"), "x", 3_600_000);
    expect(g.posts[1].body.queries[0]).toMatchObject({ intervalMs: 3_600_000, interval: "1h" });
    await expect(promRange(ctxFor(new FakeGrafana({}, () => ({ error: "nope" }))), "x")).rejects.toThrow("nope");
  });

  test("promValue: the first value, 0 without series", async () => {
    const g = new FakeGrafana({}, () => ({ frames: [timeFrame([NOW], [{ values: [null] }, { values: [7] }])] }));
    expect(await promValue(ctxFor(g), "x")).toBe(7);
    expect(await promValue(ctxFor(new FakeGrafana()), "x")).toBe(0);
  });

  test("tempoQuery: totals at 1 minute, instant, or a chart; `nil` is (not set)", async () => {
    const g = new FakeGrafana({}, () => ({
      frames: [
        timeFrame(
          [NOW],
          [
            { displayName: "nil", values: [1] },
            { displayName: "grep", values: [2] },
          ],
        ),
      ],
    }));
    const ctx = ctxFor(g, "6h");
    const result = await tempoQuery(ctx, "{} | count_over_time() by (x)", "totals");
    expect(result.map((s) => s.name)).toEqual(["(not set)", "grep"]);
    await tempoQuery(ctx, "q", "instant");
    await tempoQuery(ctx, "q");
    await tempoQuery(ctx, "q", "chart", BAR_POINTS);
    const queries = g.posts.map((p) => p.body.queries[0]);
    expect(queries[0]).toEqual({
      refId: "A",
      datasource: { type: "tempo", uid: TEMPO_UID },
      queryType: "traceql",
      query: "{} | count_over_time() by (x)",
      metricsQueryType: "range",
      step: "1m",
    });
    expect(queries[1]).toMatchObject({ metricsQueryType: "instant" });
    expect(queries[1]).not.toHaveProperty("step");
    expect(queries[2].step).toBe("3m");
    expect(queries[3].step).toBe("10m");
    const de = makeCtx(g, "6h", "de", translator("de"), NOW);
    expect((await tempoQuery(de, "q"))[0].name).toBe(translator("de")("(not set)"));
    await expect(tempoQuery(ctxFor(new FakeGrafana({}, () => ({ error: "tempo" }))), "q")).rejects.toThrow("tempo");
  });
});
