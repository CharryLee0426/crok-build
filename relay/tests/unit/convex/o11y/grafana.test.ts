/**
 * convex/lib/o11y/grafana.ts: the Grafana HTTP client (against a stubbed `fetch`), `/api/ds/query` frames turned into
 * named series and rows, dashboard variables and their interpolation, panel renames, and the step and duration
 * helpers the page builders use.
 */
import { afterEach, describe, expect, test, vi } from "vitest";
import type { Frame, Series } from "../../../../convex/lib/o11y/grafana";
import {
  GrafanaError,
  applyRenames,
  builtinVars,
  chartStep,
  dashboardVars,
  durationText,
  framesOf,
  grafanaClient,
  hasValue,
  interpolate,
  lastValue,
  mergeByName,
  parseDuration,
  rowsOf,
  seriesOf,
  total,
} from "../../../../convex/lib/o11y/grafana";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function respond(status: number, body: string) {
  return vi.fn(async (_url: string, _init?: RequestInit) => new Response(body, { status }));
}

describe("grafanaClient", () => {
  test("GET sends the token and reads JSON", async () => {
    const fetch = respond(200, JSON.stringify({ dashboard: { uid: "x" } }));
    vi.stubGlobal("fetch", fetch);
    const g = grafanaClient("https://stack.grafana.net///", "glsa_token");
    expect(g.url).toBe("https://stack.grafana.net");
    expect(await g.get("/api/dashboards/uid/x")).toEqual({ dashboard: { uid: "x" } });
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe("https://stack.grafana.net/api/dashboards/uid/x");
    expect(init?.method).toBe("GET");
    expect(init?.body).toBeUndefined();
    expect(init?.headers).toEqual({ Authorization: "Bearer glsa_token", Accept: "application/json" });
  });

  test("POST sends JSON", async () => {
    const fetch = respond(200, JSON.stringify({ results: {} }));
    vi.stubGlobal("fetch", fetch);
    const g = grafanaClient("https://stack.grafana.net", "t");
    await g.post("/api/ds/query", { queries: [] });
    const [, init] = fetch.mock.calls[0];
    expect(init?.method).toBe("POST");
    expect(init?.body).toBe('{"queries":[]}');
    expect((init?.headers as Record<string, string>)["Content-Type"]).toBe("application/json");
  });

  test("an empty or non-JSON answer reads as null", async () => {
    vi.stubGlobal("fetch", respond(200, ""));
    expect(await grafanaClient("https://g", "t").get("/x")).toBeNull();
    vi.stubGlobal("fetch", respond(200, "<html>"));
    expect(await grafanaClient("https://g", "t").get("/x")).toBeNull();
  });

  test("an error status fails with the path (without its query) and the start of the body", async () => {
    vi.stubGlobal("fetch", respond(403, `   permission\n denied ${"x".repeat(300)}`));
    const error = await grafanaClient("https://g", "t")
      .get("/api/search?query=secret")
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(GrafanaError);
    const text = (error as Error).message;
    expect(text.startsWith("GET /api/search: HTTP 403 permission denied xxx")).toBe(true);
    expect(text.endsWith("…")).toBe(true);
    expect(text).not.toContain("secret");
  });

  test("a failed /api/ds/query keeps its per-query errors", async () => {
    const body = { results: { A: { error: "parse error", status: 400 } } };
    vi.stubGlobal("fetch", respond(400, JSON.stringify(body)));
    expect(await grafanaClient("https://g", "t").post("/api/ds/query", {})).toEqual(body);
  });

  test("a network failure becomes a GrafanaError", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("getaddrinfo ENOTFOUND");
      }),
    );
    await expect(grafanaClient("https://g", "t").get("/api/health?x=1")).rejects.toThrow(
      new GrafanaError("/api/health: getaddrinfo ENOTFOUND"),
    );
  });

  test("no answer within the timeout", async () => {
    vi.useFakeTimers();
    vi.stubGlobal(
      "fetch",
      vi.fn(
        (_url: string, init?: RequestInit) =>
          new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
          }),
      ),
    );
    const pending = grafanaClient("https://g", "t", 5_000)
      .get("/api/slow?q=1")
      .catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(5_000);
    const error = await pending;
    expect(error).toBeInstanceOf(GrafanaError);
    expect((error as Error).message).toBe("/api/slow: no answer in 5 s");
  });
});

function frame(fields: Frame["schema"]["fields"], values: unknown[][], extra: Partial<Frame["schema"]> = {}): Frame {
  return { schema: { fields, ...extra }, data: { values } };
}

const time = { name: "Time", type: "time" };

describe("frames, series and rows", () => {
  test("framesOf leaves out annotations and collects errors", () => {
    const answer = {
      results: {
        A: { frames: [frame([time], [[1]]), frame([time], [[2]], { meta: { dataTopic: "annotations" } })] },
        B: { error: "bad query", frames: [] },
      },
    };
    const { frames, errors } = framesOf(answer);
    expect(frames.map((f) => f.refId)).toEqual(["A"]);
    expect(errors).toEqual(["bad query"]);
    expect(framesOf(null)).toEqual({ frames: [], errors: [] });
  });

  test("seriesOf names series the way Grafana shows them", () => {
    const answer = {
      results: {
        A: {
          frames: [
            frame(
              [
                time,
                { name: "Value", type: "number", config: { displayNameFromDS: "from ds", displayName: "display" } },
                { name: "Value", type: "number", config: { displayName: "display" } },
                { name: "Value", type: "number", labels: { __name__: "metric", model: '"grok-4"', provider: "xai" } },
                { name: "Value", type: "number" },
                { name: "label", type: "string" },
              ],
              [
                [1000, 2000],
                [1, 2],
                [3, 4],
                [5, NaN],
                [7, null],
                ["x", "y"],
              ],
              { name: "frame name" },
            ),
          ],
        },
        B: {
          frames: [frame([time, { name: "v", type: "number", labels: { model: "m1" } }], [[1000], [9]])],
        },
        C: { frames: [frame([{ name: "count", type: "number" }], [[3]])] },
      },
    };
    const { series } = seriesOf(answer, { B: "{{model}} spend", C: "__auto" });
    expect(series.map((s) => [s.refId, s.name])).toEqual([
      ["A", "from ds"],
      ["A", "display"],
      ["A", "grok-4 · xai"],
      ["A", "frame name"],
      ["B", "m1 spend"],
      ["C", "count"],
    ]);
    expect(series[2].points).toEqual([
      [1000, 5],
      [2000, null],
    ]);
    expect(series[3].points).toEqual([
      [1000, 7],
      [2000, null],
    ]);
    // No time field: the points sit at 0.
    expect(series[5].points).toEqual([[0, 3]]);
  });

  test("rowsOf reads a table frame row by row, without empty cells", () => {
    const answer = {
      results: {
        A: {
          frames: [
            frame(
              [
                { name: "traceName", type: "string" },
                { name: "duration", type: "number" },
                { name: "note", type: "string" },
              ],
              [
                ["a", "b", "c"],
                [10, 20],
                ["", null, "n"],
              ],
            ),
          ],
        },
      },
    };
    expect(rowsOf(answer).rows).toEqual([
      { traceName: "a", duration: 10 },
      { traceName: "b", duration: 20 },
      { traceName: "c", note: "n" },
    ]);
  });
});

const s = (name: string, points: [number, number | null][], refId = "A"): Series => ({
  refId,
  name,
  labels: {},
  points,
});

describe("series helpers", () => {
  test("total, hasValue, lastValue", () => {
    const series = s("x", [
      [1, 2],
      [2, null],
      [3, 5],
      [4, null],
    ]);
    expect(total(series)).toBe(7);
    expect(hasValue(series)).toBe(true);
    expect(lastValue(series)).toBe(5);
    const empty = s("y", [[1, null]]);
    expect(hasValue(empty)).toBe(false);
    expect(lastValue(empty)).toBeNull();
    expect(total(empty)).toBe(0);
  });

  test("mergeByName adds series of the same name at each time", () => {
    const merged = mergeByName([
      s("a", [
        [2, 1],
        [1, null],
      ]),
      s("b", [[1, 4]]),
      s("a", [
        [1, 2],
        [2, 3],
        [3, null],
      ]),
    ]);
    expect(merged.map((m) => [m.name, m.points])).toEqual([
      [
        "a",
        [
          [1, 2],
          [2, 4],
          [3, null],
        ],
      ],
      ["b", [[1, 4]]],
    ]);
  });

  test("applyRenames applies a panel's renameByRegex steps in order", () => {
    const series = [s("cost{model=grok-4}", []), s("other", [])];
    const renamed = applyRenames(series, [
      { id: "renameByRegex", options: { regex: "/cost\\{model=(.*)\\}/", renamePattern: "$1" } },
      { id: "organize", options: {} },
      { id: "renameByRegex", options: { regex: "grok-(\\d)", renamePattern: "Grok $1" } },
      { id: "renameByRegex", options: { regex: 42 } },
    ]);
    expect(renamed.map((r) => r.name)).toEqual(["Grok 4", "other"]);
    expect(applyRenames(series, null)).toBe(series);
    expect(applyRenames(series, [{ id: "organize" }])).toBe(series);
  });
});

describe("dashboard variables", () => {
  const dashboard = {
    templating: {
      list: [
        { name: "ds", type: "datasource", query: "prometheus", current: {} },
        { name: "traces", type: "datasource", query: "tempo", current: { value: "" } },
        { name: "other", type: "datasource", query: "loki" },
        { name: "filter", type: "textbox", query: "service.name=crok" },
        { name: "model", type: "custom", current: { value: ["grok-4", "grok-3"] } },
        { name: "limit", type: "custom", current: { value: 10 } },
        {
          name: "provider",
          type: "query",
          current: { value: "$__all" },
          options: [{ value: "$__all" }, { value: "openai" }, { value: "zai" }, { value: "" }],
        },
        { name: "env", type: "query", current: { value: ["$__all"] }, options: [{ value: "prod" }], allValue: ".*" },
      ],
    },
  };

  test("dashboardVars: each variable at its saved value", () => {
    expect(dashboardVars(dashboard as never)).toEqual({
      ds: { value: "grafanacloud-prom" },
      traces: { value: "grafanacloud-traces" },
      other: { value: "" },
      filter: { value: "service.name=crok" },
      model: { value: "grok-4" },
      limit: { value: "10" },
      provider: { value: "$__all", all: ["openai", "zai"], allValue: undefined },
      env: { value: "$__all", all: ["prod"], allValue: ".*" },
    });
    expect(dashboardVars({})).toEqual({});
  });

  test("interpolate fills $name, ${name} and ${name:format}", () => {
    const vars = dashboardVars(dashboard as never);
    expect(interpolate('sum(x{model="$model"}) by ${ds}', vars)).toBe('sum(x{model="grok-4"}) by grafanacloud-prom');
    expect(interpolate("$provider", vars)).toBe("{openai,zai}");
    expect(interpolate("${provider:regex}", vars)).toBe("(openai|zai)");
    expect(interpolate("${provider:pipe}", vars)).toBe("openai|zai");
    expect(interpolate("${env:regex}", vars)).toBe(".*");
    expect(interpolate("$unknown ${nope}", vars)).toBe("$unknown ${nope}");
    expect(interpolate("${v:regex}", { v: { value: "a.b(c)" } })).toBe("a\\.b\\(c\\)");
    expect(interpolate("${v:regex} $v", { v: { value: "$__all", all: ["x.y"] } })).toBe("x\\.y x.y");
  });
});

describe("steps and durations", () => {
  test("chartStep: the first round step giving at most `points` points", () => {
    expect(chartStep(3_600_000)).toBe(30_000);
    expect(chartStep(24 * 3_600_000)).toBe(720_000);
    expect(chartStep(24 * 3_600_000, 48)).toBe(1_800_000);
    expect(chartStep(14 * 86_400_000)).toBe(10_800_000);
    expect(chartStep(365 * 86_400_000)).toBe(86_400_000);
  });

  test("durationText", () => {
    expect(durationText(86_400_000 * 2)).toBe("2d");
    expect(durationText(3_600_000)).toBe("1h");
    expect(durationText(720_000)).toBe("12m");
    expect(durationText(30_000)).toBe("30s");
    expect(durationText(1_500)).toBe("2s");
    expect(durationText(10)).toBe("1s");
  });

  test("parseDuration", () => {
    expect(parseDuration("1d")).toBe(86_400_000);
    expect(parseDuration(" 12m ")).toBe(720_000);
    expect(parseDuration("1.5h")).toBe(5_400_000);
    expect(parseDuration("250ms")).toBe(250);
    expect(parseDuration("2w")).toBe(1_209_600_000);
    expect(parseDuration("now-14d")).toBeNull();
    expect(parseDuration("")).toBeNull();
    expect(parseDuration(5)).toBeNull();
    expect(parseDuration(undefined)).toBeNull();
  });

  test("builtinVars", () => {
    expect(builtinVars(86_400_000, 720_000)).toEqual({
      __interval: { value: "12m" },
      __rate_interval: { value: "48m" },
      __range: { value: "1d" },
      __range_s: { value: "86400" },
      __range_ms: { value: "86400000" },
    });
    expect(builtinVars(3_600_000, 10_000).__rate_interval).toEqual({ value: "1m" });
  });
});
