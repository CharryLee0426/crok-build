/**
 * convex/lib/o11y/pages.ts: the pages the phones' o11y tab shows. Every page is built against fake Grafana stacks: one
 * that is down (each section fails on its own, the page still builds), one whose dashboards hold every panel the pages
 * name (no section fails), and Agent Observability, SLO and alerting answers checked field by field.
 */
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import type { Frame } from "../../../../convex/lib/o11y/grafana";
import { PAGES, buildPage, normalize } from "../../../../convex/lib/o11y/pages";
import { translator } from "../../../../convex/lib/o11y/i18n";
import type { Block, Page } from "../../../../convex/lib/o11y/types";
import { FakeGrafana, tableFrame, timeFrame } from "./fake-grafana";

const NOW = Date.UTC(2026, 5, 1, 12, 0, 0);
const HOUR = 3_600_000;
const AO = "/api/plugins/grafana-agento11y-app/resources";

const PAGE_IDS = [
  "home",
  "overview",
  "claude",
  "openrouter",
  "crok",
  "harness",
  "history",
  "explorer",
  "evaluators",
  "guards",
  "experiments",
  "agents",
  "conversations",
  "slos",
  "alerts",
];

const BLOCK_KINDS = new Set(["stats", "chart", "ranking", "list", "links", "note", "error"]);

function checkShape(page: Page) {
  expect(page.sections.length).toBeGreaterThan(0);
  for (const section of page.sections) expect(BLOCK_KINDS.has(section.block.kind)).toBe(true);
  // Stored as plain JSON in `o11yPages`.
  expect(JSON.parse(JSON.stringify(page))).toEqual(page);
}

/** A stack whose every request fails. */
class DownGrafana extends FakeGrafana {
  override async get(path: string): Promise<unknown> {
    this.gets.push(path);
    throw new Error("HTTP 502");
  }
  override async post(): Promise<unknown> {
    throw new Error("HTTP 502");
  }
}

/** Every string literal of the page specs, as panel titles: the dashboards then hold every panel the pages name. */
function everyPanel() {
  const source = readFileSync(new URL("../../../../convex/lib/o11y/pages.ts", import.meta.url), "utf8");
  const literals = [...new Set([...source.matchAll(/"([^"\\\n]+)"/g)].map((m) => m[1]))];
  const panels = literals.flatMap((title) =>
    ["stat", "timeseries", "table", "piechart"].map((type) => ({
      type,
      title,
      targets:
        type === "table"
          ? [{ datasource: { type: "tempo" }, tableType: "spans", query: "{}" }]
          : [
              { datasource: { type: "prometheus" }, expr: "a", refId: "A" },
              { datasource: { type: "prometheus" }, expr: "b", refId: "B" },
            ],
    })),
  );
  const uids = literals.filter((l) => l.startsWith("llm-"));
  return Object.fromEntries(uids.map((uid) => [uid, { uid, title: uid, panels }]));
}

function dataFrame(): Frame {
  return timeFrame(
    [NOW - HOUR, NOW],
    [
      {
        labels: { model: "grok-4", provider: "openai", agento11y_tag_eval_run: "run-20260601T110000Z", passed: "true" },
        values: [1, 2],
      },
      { labels: { model: "grok-3", provider: "zai" }, values: [3, 4] },
    ],
  );
}

describe("the page registry", () => {
  test("fifteen pages, each with a default range among its ranges", () => {
    expect(Object.keys(PAGES)).toEqual(PAGE_IDS);
    for (const def of Object.values(PAGES)) {
      expect(def.id).toBeTruthy();
      expect(def.title).toBeTruthy();
      if (def.ranges.length > 0) expect(def.ranges).toContain(def.range);
    }
  });

  test("links open the page's dashboard over its range, or the app's own page", () => {
    expect(PAGES.overview.url("https://stack.grafana.net", "6h")).toBe(
      "https://stack.grafana.net/d/llm-overview?from=now-6h&to=now",
    );
    expect(PAGES.history.url("https://g", "14d")).toBe("https://g/d/llm-history?from=now-14d&to=now");
    expect(PAGES.home.url("https://g", "24h")).toBe("https://g/dashboards");
    expect(PAGES.alerts.url("https://g", "24h")).toBe("https://g/alerting/list");
  });

  test("normalize: a known range of the page, else its default; a known language, else English", () => {
    expect(normalize(PAGES.overview, "6h", "de-DE")).toEqual({ range: "6h", lang: "de" });
    expect(normalize(PAGES.overview, "14d", "zh_Hant")).toEqual({ range: "24h", lang: "zh" });
    expect(normalize(PAGES.history, undefined, "PT-br")).toEqual({ range: "14d", lang: "en" });
    expect(normalize(PAGES.history, "7d", undefined)).toEqual({ range: "7d", lang: "en" });
    expect(normalize(PAGES.slos, "1h", "JA")).toEqual({ range: "24h", lang: "ja" });
  });
});

describe("buildPage", () => {
  test("an unknown page throws", async () => {
    await expect(buildPage(new FakeGrafana(), "nope", undefined, "en", NOW)).rejects.toThrow("No page nope.");
  });

  test("the page's header: its title in the language, the range, the ranges and the link", async () => {
    const before = Date.now();
    const page = await buildPage(new DownGrafana(), "overview", "6h", "fr", NOW);
    const t = translator("fr");
    expect(page).toMatchObject({
      id: "overview",
      title: t("LLM Overview"),
      subtitle: t("LLM Observability"),
      range: "6h",
      ranges: ["1h", "6h", "24h"],
      url: "https://stack.grafana.test/d/llm-overview?from=now-6h&to=now",
    });
    expect(page.builtAt).toBeGreaterThanOrEqual(before);
  });

  test.each(PAGE_IDS)("%s builds while Grafana is down, each section failing on its own", async (id) => {
    const page = await buildPage(new DownGrafana(), id, undefined, "en", NOW);
    checkShape(page);
    for (const section of page.sections) {
      if (section.block.kind === "error") expect(section.block.message).toBeTruthy();
    }
  });

  test("the home page still links every dashboard while Grafana is down", async () => {
    const page = await buildPage(new DownGrafana(), "home", undefined, "en", NOW);
    const kinds = page.sections.map((s) => [s.title, s.block.kind]);
    expect(kinds).toEqual([
      ["Last 24 hours", "error"],
      ["Spend per day", "error"],
      ["Dashboards", "links"],
      ["Evaluation", "links"],
      ["Agent Observability", "links"],
    ]);
    const dashboards = page.sections[2].block as Extract<Block, { kind: "links" }>;
    expect(dashboards.rows.map((r) => r.page)).toEqual([
      "overview",
      "claude",
      "openrouter",
      "crok",
      "harness",
      "history",
      "explorer",
    ]);
    // Without numbers from Grafana the links carry none.
    const evaluation = page.sections[3].block as Extract<Block, { kind: "links" }>;
    expect(evaluation.rows.every((r) => r.value === undefined)).toBe(true);
  });

  test.each(["home", "overview", "claude", "openrouter", "crok", "harness", "history", "explorer", "guards"])(
    "%s reads every panel it names without an error",
    async (id) => {
      const g = new FakeGrafana(
        everyPanel(),
        (query) =>
          query.tableType === "spans"
            ? {
                frames: [
                  tableFrame([{ traceName: "call", time: NOW, duration: 1e9, "gen_ai.request.model": "grok-4" }]),
                ],
              }
            : { frames: [dataFrame()] },
        {
          [`${AO}/eval/experiments`]: [],
          [`${AO}/query/agents?limit=100`]: [],
          [`${AO}/query/conversations?limit=100`]: [],
        },
      );
      const page = await buildPage(g, id, undefined, "en", NOW);
      checkShape(page);
      expect(page.sections.filter((s) => s.block.kind === "error")).toEqual([]);
    },
  );
});

describe("Agent Observability, SLO and alerting pages", () => {
  test("SLOs: now, objective and error budget left, by provider when grouped so", async () => {
    const g = new FakeGrafana(
      {},
      (query) =>
        query.expr === "grafana_slo_sli_window"
          ? {
              frames: [
                timeFrame(
                  [NOW],
                  [
                    { labels: { grafana_slo_uuid: "u1" }, values: [0.995] },
                    { labels: { grafana_slo_uuid: "u2", gen_ai_provider_name: "openai" }, values: [0.9] },
                    { labels: { grafana_slo_uuid: "u2", gen_ai_provider_name: "zai" }, values: [0.97] },
                  ],
                ),
              ],
            }
          : { frames: [] },
      {
        "/api/plugins/grafana-slo-app/resources/v1/slo": {
          slos: [
            { uuid: "u1", name: "Availability", objectives: [{ value: 0.99, window: "28d" }] },
            { uuid: "u2", name: "Latency", objectives: [{ value: 0.95, window: "7d" }] },
          ],
        },
      },
    );
    const page = await buildPage(g, "slos", undefined, "en", NOW);
    expect(page.sections).toEqual([
      {
        title: "Availability",
        footer: "Objective 99% over 28d.",
        block: {
          kind: "stats",
          items: [
            { label: "Now", value: 0.995, unit: "ratio", better: "up" },
            { label: "Objective", value: 0.99, unit: "ratio" },
            { label: "Error budget left", value: 0.5, unit: "ratio", better: "up" },
          ],
        },
      },
      {
        title: "Latency",
        footer: "Objective 95% over 7d.",
        block: {
          kind: "stats",
          items: [
            { label: "Worst provider", value: 0.9, unit: "ratio", better: "up" },
            { label: "Objective", value: 0.95, unit: "ratio" },
            { label: "Error budget left", value: -1, unit: "ratio", better: "up" },
          ],
        },
      },
      {
        title: "Latency, by provider",
        block: {
          kind: "ranking",
          unit: "ratio",
          rows: [
            // crok's names for the providers: openai is codex, zai is glm.
            { label: "codex", value: 0.9 },
            { label: "glm", value: 0.97 },
          ],
          empty: "Nothing in this range",
        },
      },
    ]);
  });

  test("SLOs: a stack without any says so", async () => {
    const g = new FakeGrafana({}, () => ({ frames: [] }), { "/api/plugins/grafana-slo-app/resources/v1/slo": [] });
    const page = await buildPage(g, "slos", undefined, "en", NOW);
    expect(page.sections).toEqual([{ block: { kind: "note", text: "No SLOs on this stack yet." } }]);
  });

  test("alerts: firing, normal and broken rules, and recording groups", async () => {
    const g = new FakeGrafana({}, () => ({ frames: [] }), {
      "/api/prometheus/grafana/api/v1/rules": {
        data: {
          groups: [
            {
              name: "crok",
              file: "crok.yaml",
              rules: [
                {
                  name: "HighErrorRate",
                  state: "firing",
                  health: "ok",
                  type: "alerting",
                  labels: { severity: "critical" },
                  activeAt: "2026-06-01T11:00:00Z",
                  lastEvaluation: "2026-06-01T11:59:00Z",
                },
                {
                  name: "Quiet",
                  state: "inactive",
                  health: "ok",
                  type: "alerting",
                  lastEvaluation: "2026-06-01T11:58:00Z",
                },
                { name: "Broken", state: "inactive", health: "error", type: "alerting", lastError: "bad query" },
              ],
            },
            {
              name: "recordings",
              file: "rec.yaml",
              rules: [
                { name: "r1", state: "", health: "ok", type: "recording", lastEvaluation: "2026-06-01T11:57:00Z" },
                { name: "r2", state: "", health: "unknown", type: "recording" },
              ],
            },
          ],
        },
      },
    });
    const page = await buildPage(g, "alerts", undefined, "en", NOW);
    const [alertsSection, recordingSection] = page.sections;
    expect(alertsSection.title).toBe("Alert rules");
    expect(alertsSection.block).toEqual({
      kind: "list",
      rows: [
        {
          title: "HighErrorRate",
          detail: [{ t: "firing" }, { t: "critical" }, { t: "crok" }],
          time: Date.parse("2026-06-01T11:00:00Z"),
          status: "bad",
        },
        {
          title: "Quiet",
          detail: [{ t: "normal" }, { t: "crok" }],
          time: Date.parse("2026-06-01T11:58:00Z"),
          status: "ok",
        },
        { title: "Broken", detail: [{ t: "normal" }, { t: "bad query" }, { t: "crok" }], status: "warn" },
      ],
      empty: "No alert rules yet",
    });
    expect(recordingSection.block).toEqual({
      kind: "list",
      rows: [
        {
          title: "recordings",
          detail: [{ v: 2, u: "count", s: "rules" }, { v: 1, u: "count", s: "unhealthy" }, { t: "rec.yaml" }],
          time: Date.parse("2026-06-01T11:57:00Z"),
          status: "bad",
        },
      ],
      empty: "No recording rules",
    });
  });

  test("conversations: only ones somebody held, newest activity as their time", async () => {
    const g = new FakeGrafana({}, () => ({ frames: [] }), {
      [`${AO}/query/conversations?limit=60`]: {
        conversations: [
          {
            id: "c1",
            title: "Fix the login redirect",
            generation_count: 1,
            last_generation_at: "2026-06-01T11:00:00Z",
          },
          { id: "c2", title: "c2", generation_count: 4 },
          { id: "c3", generation_count: 4 },
          { id: "c4", title: `  A   long ${"x".repeat(200)}`, generation_count: 12, created_at: 1_780_000_000 },
        ],
      },
    });
    const page = await buildPage(g, "conversations", undefined, "en", NOW);
    expect(page.sections[0].block).toEqual({
      kind: "list",
      rows: [
        {
          title: "Fix the login redirect",
          detail: [{ v: 1, u: "count", s: "generation" }],
          time: Date.parse("2026-06-01T11:00:00Z"),
        },
        {
          title: `A long ${"x".repeat(112)}…`,
          detail: [{ v: 12, u: "count", s: "generations" }],
          time: 1_780_000_000_000,
        },
      ],
      empty: "No conversations yet",
    });
  });

  test("experiments: published runs, newest first, with their status", async () => {
    const g = new FakeGrafana(
      {},
      (query) =>
        String(query.expr).includes("count by")
          ? {
              frames: [timeFrame([NOW], [{ labels: { agento11y_tag_eval_run: "run-20260601T110000Z" }, values: [3] }])],
            }
          : String(query.expr).includes('error_type!=""')
            ? {
                frames: [
                  timeFrame([NOW], [{ labels: { agento11y_tag_eval_run: "run-20260601T110000Z" }, values: [1.2] }]),
                ],
              }
            : {
                frames: [
                  timeFrame([NOW], [{ labels: { agento11y_tag_eval_run: "run-20260601T110000Z" }, values: [40] }]),
                ],
              },
      {
        [`${AO}/eval/experiments`]: {
          experiments: [
            { name: "older", status: "completed", model: "grok-4", created_at: "2026-05-30T10:00:00Z" },
            { run_id: "newer", status: "failed", commit: "abc123", started_at: "2026-05-31T10:00:00Z" },
          ],
        },
      },
    );
    const page = await buildPage(g, "experiments", undefined, "en", NOW);
    const published = page.sections.find(
      (s) => s.block.kind === "list" && s.block.rows.some((r) => r.title === "older"),
    );
    expect(published?.block).toEqual({
      kind: "list",
      rows: [
        {
          title: "newer",
          detail: [{ t: "failed" }, { t: "abc123" }],
          time: Date.parse("2026-05-31T10:00:00Z"),
          status: "bad",
        },
        {
          title: "older",
          detail: [{ t: "completed" }, { t: "grok-4" }],
          time: Date.parse("2026-05-30T10:00:00Z"),
          status: "ok",
        },
      ],
      empty: "No experiments published yet: evals/run.py run --publish sends one.",
    });
    const runs = page.sections.find(
      (s) => s.block.kind === "list" && s.block.rows.some((r) => r.title === "run-20260601T110000Z"),
    );
    expect(runs?.block).toMatchObject({
      rows: [
        {
          title: "run-20260601T110000Z",
          detail: [
            { v: 3, u: "count", s: "trials" },
            { v: 40, u: "count", s: "model calls" },
            { v: 40, u: "tokens", s: "tokens" },
            { v: 1, u: "count", s: "failed" },
          ],
          time: Date.UTC(2026, 5, 1, 11, 0, 0),
          status: "warn",
        },
      ],
    });
  });

  test("an Agent Observability stack without data builds every page", async () => {
    const empty = { items: [] };
    const g = new FakeGrafana({}, () => ({ frames: [] }), {
      [`${AO}/eval/rules`]: empty,
      [`${AO}/eval/experiments`]: empty,
      [`${AO}/query/agents?limit=100`]: empty,
      [`${AO}/query/conversations?limit=100`]: empty,
      [`${AO}/query/conversations?limit=60`]: empty,
      [`${AO}/query/conversations?has_annotations=true&limit=200`]: empty,
      "/api/plugins/grafana-slo-app/resources/v1/slo": empty,
      "/api/prometheus/grafana/api/v1/rules": { data: { groups: [] } },
    });
    for (const id of ["evaluators", "guards", "experiments", "agents", "conversations", "slos", "alerts"]) {
      const page = await buildPage(g, id, undefined, "en", NOW);
      checkShape(page);
      expect(page.sections.filter((s) => s.block.kind === "error").map((s) => s.title)).toEqual([]);
    }
  });
});
