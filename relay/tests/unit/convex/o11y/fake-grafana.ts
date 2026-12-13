/**
 * A Grafana stand-in for the o11y page builders: dashboards by uid, GET answers by path, and `/api/ds/query`
 * answered by a function of each query. Every call is recorded.
 */
import type { Frame, Grafana } from "../../../../convex/lib/o11y/grafana";

export type Query = Record<string, unknown> & { refId: string; datasource?: { type?: string; uid?: string } };

export class FakeGrafana implements Grafana {
  readonly url = "https://stack.grafana.test";
  readonly gets: string[] = [];
  readonly posts: { path: string; body: { queries: Query[]; from: string; to: string } }[] = [];

  constructor(
    private readonly dashboards: Record<string, unknown> = {},
    private readonly answer: (query: Query) => { frames?: Frame[]; error?: string } = () => ({ frames: [] }),
    private readonly paths: Record<string, unknown> = {},
  ) {}

  async get(path: string): Promise<unknown> {
    this.gets.push(path);
    const uid = /^\/api\/dashboards\/uid\/(.+)$/.exec(path)?.[1];
    if (uid !== undefined) {
      const dashboard = this.dashboards[decodeURIComponent(uid)];
      return dashboard ? { dashboard } : null;
    }
    if (path in this.paths) return this.paths[path];
    throw new Error(`not found: ${path}`);
  }

  async post(path: string, body: unknown): Promise<unknown> {
    const typed = body as { queries: Query[]; from: string; to: string };
    this.posts.push({ path, body: typed });
    const results: Record<string, unknown> = {};
    for (const query of typed.queries) results[query.refId] = this.answer(query);
    return { results };
  }
}

/** A time series frame: one number field per entry of `series` (labels, values at `times`). */
export function timeFrame(
  times: number[],
  series: { labels?: Record<string, string>; values: (number | null)[]; displayName?: string }[],
): Frame {
  return {
    schema: {
      fields: [
        { name: "Time", type: "time" },
        ...series.map((s) => ({
          name: "Value",
          type: "number",
          labels: s.labels,
          ...(s.displayName ? { config: { displayName: s.displayName } } : {}),
        })),
      ],
    },
    data: { values: [times, ...series.map((s) => s.values)] },
  };
}

/** A table frame of span rows. */
export function tableFrame(rows: Record<string, unknown>[]): Frame {
  const names = [...new Set(rows.flatMap((row) => Object.keys(row)))];
  return {
    schema: {
      fields: names.map((name) => ({ name, type: typeof rows[0]?.[name] === "number" ? "number" : "string" })),
    },
    data: { values: names.map((name) => rows.map((row) => row[name] ?? null)) },
  };
}
