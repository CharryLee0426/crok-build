/**
 * convex/o11y.ts, the phones' o11y tab: who may read the pages (signed in, a Grafana token configured, named in
 * O11Y_VIEWERS by id, email or Clerk subject), and `refresh`, which rebuilds a stale page from Grafana once at a time
 * (fresh pages are served as they are, a second refresh waits for the first, a failed build keeps the last page with
 * its reason). Grafana is a stubbed `fetch`; nothing leaves the test.
 */
import { describe, expect, test, vi } from "vitest";
import { api, internal } from "../../convex/_generated/api";
import { failure, newTest, signIn, useRelayEnv } from "./helpers";

useRelayEnv();

const GRAFANA = "https://stack.grafana.test";
const RULES = "/api/prometheus/grafana/api/v1/rules";

function rules(count: number, nameLength = 10) {
  return {
    data: {
      groups: [
        {
          name: "crok",
          file: "crok.yaml",
          rules: Array.from({ length: count }, (_, i) => ({
            name: `rule-${i}-${"r".repeat(nameLength)}`,
            state: i === 0 ? "firing" : "inactive",
            health: "ok",
            type: "alerting",
            lastEvaluation: "2026-06-01T11:59:00Z",
          })),
        },
      ],
    },
  };
}

/** A Grafana stack answering the alert rules endpoint; every request is recorded. */
function grafana(body: () => unknown = () => rules(2)) {
  const calls: { url: string; auth: string | null }[] = [];
  const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, auth: new Headers(init?.headers).get("Authorization") });
    if (url === `${GRAFANA}${RULES}`) return new Response(JSON.stringify(body()), { status: 200 });
    return new Response("not here", { status: 404 });
  });
  vi.stubGlobal("fetch", fetch);
  return calls;
}

function configure(viewers: string) {
  vi.stubEnv("GRAFANA_URL", ` ${GRAFANA}/ `);
  vi.stubEnv("GRAFANA_TOKEN", " glsa_test ");
  vi.stubEnv("O11Y_VIEWERS", viewers);
}

async function world(viewers = "ada@example.com") {
  configure(viewers);
  const t = newTest();
  const ada = await signIn(t, "ada", { email: "Ada@Example.com" });
  const bob = await signIn(t, "bob");
  return { t, ada, bob };
}

describe("o11y:page", () => {
  test("states: unconfigured, forbidden, or the cached page", async () => {
    const { t, ada, bob } = await world();
    expect(await ada.as.query(api.o11y.page, { page: "alerts" })).toEqual({
      state: "ok",
      page: null,
      builtAt: null,
      refreshing: false,
      error: null,
    });
    expect(await bob.as.query(api.o11y.page, { page: "alerts" })).toEqual({ state: "forbidden" });
    expect((await failure(t.query(api.o11y.page, { page: "alerts" }))).code).toBe("UNAUTHENTICATED");
    expect((await failure(ada.as.query(api.o11y.page, { page: "nope" }))).code).toBe("NOT_FOUND");
    vi.stubEnv("GRAFANA_TOKEN", "  ");
    expect(await ada.as.query(api.o11y.page, { page: "alerts" })).toEqual({ state: "unconfigured" });
  });

  test("a viewer is named by user id, email, token identifier or subject, in any case", async () => {
    const { t, ada } = await world("");
    const allowed = async (viewers: string) => {
      vi.stubEnv("O11Y_VIEWERS", viewers);
      return (await ada.as.query(api.o11y.page, { page: "home" })).state;
    };
    expect(await allowed("")).toBe("forbidden");
    expect(await allowed(` someone , ${ada.userId} `)).toBe("ok");
    expect(await allowed("ADA@EXAMPLE.COM")).toBe("ok");
    expect(await allowed("https://clerk.relay-test.dev|ada")).toBe("ok");
    expect(await allowed("Ada")).toBe("ok");
    expect(await allowed("ad")).toBe("forbidden");
    void t;
  });
});

describe("o11y:refresh", () => {
  test("builds the page from Grafana with the token and caches it per page, range and language", async () => {
    const { ada } = await world();
    const calls = grafana();
    const result = await ada.as.action(api.o11y.refresh, { page: "alerts", lang: "fr-CA", range: "bogus" });
    expect(result).toEqual({ status: "built", builtAt: expect.any(Number), error: null });
    expect(calls).toEqual([{ url: `${GRAFANA}${RULES}`, auth: "Bearer glsa_test" }]);
    const cached = await ada.as.query(api.o11y.page, { page: "alerts", lang: "fr", range: "24h" });
    expect(cached).toMatchObject({ state: "ok", builtAt: result.builtAt, refreshing: false, error: null });
    expect(cached.state === "ok" && cached.page).toMatchObject({
      id: "alerts",
      range: "24h",
      url: `${GRAFANA}/alerting/list`,
    });
    // Another language is another page.
    expect(await ada.as.query(api.o11y.page, { page: "alerts", lang: "en" })).toMatchObject({ page: null });
  });

  test("a fresh page is served as it is; pull to refresh wants it younger", async () => {
    const { ada } = await world();
    const calls = grafana();
    const first = await ada.as.action(api.o11y.refresh, { page: "alerts" });
    expect(await ada.as.action(api.o11y.refresh, { page: "alerts" })).toEqual({
      status: "fresh",
      builtAt: first.builtAt,
      error: null,
    });
    vi.advanceTimersByTime(5_000);
    expect((await ada.as.action(api.o11y.refresh, { page: "alerts", force: true })).status).toBe("fresh");
    vi.advanceTimersByTime(10_000);
    expect((await ada.as.action(api.o11y.refresh, { page: "alerts", force: true })).status).toBe("built");
    vi.advanceTimersByTime(60_000);
    expect((await ada.as.action(api.o11y.refresh, { page: "alerts" })).status).toBe("fresh");
    vi.advanceTimersByTime(31_000);
    expect((await ada.as.action(api.o11y.refresh, { page: "alerts" })).status).toBe("built");
    expect(calls).toHaveLength(3);
  });

  test("one build at a time; one that never finished is taken over after a minute", async () => {
    const { t, ada } = await world();
    grafana();
    expect(await t.mutation(internal.o11y.begin, { key: "alerts|24h|en", freshFor: 90_000 })).toEqual({
      status: "go",
      builtAt: null,
    });
    expect(await ada.as.action(api.o11y.refresh, { page: "alerts" })).toEqual({
      status: "busy",
      builtAt: null,
      error: null,
    });
    expect(await ada.as.query(api.o11y.page, { page: "alerts" })).toMatchObject({ refreshing: true });
    vi.advanceTimersByTime(59_000);
    expect((await ada.as.action(api.o11y.refresh, { page: "alerts" })).status).toBe("busy");
    vi.advanceTimersByTime(1_100);
    expect((await ada.as.action(api.o11y.refresh, { page: "alerts" })).status).toBe("built");
    expect(await ada.as.query(api.o11y.page, { page: "alerts" })).toMatchObject({ refreshing: false });
  });

  test("a failed build keeps the last page and says why", async () => {
    const { ada } = await world();
    let size = 2;
    grafana(() => rules(size, size > 2 ? 600 : 10));
    const first = await ada.as.action(api.o11y.refresh, { page: "alerts" });
    vi.advanceTimersByTime(91_000);
    // Too big to keep: a Convex document holds at most 1 MiB.
    size = 3000;
    const failed = await ada.as.action(api.o11y.refresh, { page: "alerts" });
    expect(failed).toEqual({ status: "failed", builtAt: first.builtAt, error: expect.stringMatching(/too large/) });
    const cached = await ada.as.query(api.o11y.page, { page: "alerts" });
    expect(cached).toMatchObject({ state: "ok", builtAt: first.builtAt, refreshing: false, error: failed.error });
    expect(
      cached.state === "ok" && (cached.page as { sections: { block: { rows: unknown[] } }[] }).sections[0].block.rows,
    ).toHaveLength(2);
    // The next good build clears the error.
    size = 2;
    expect((await ada.as.action(api.o11y.refresh, { page: "alerts" })).status).toBe("built");
    expect(await ada.as.query(api.o11y.page, { page: "alerts" })).toMatchObject({ error: null });
  });

  test("Grafana answering with an error still makes a page, with the error in its section", async () => {
    const { ada } = await world();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("bad gateway", { status: 502 })),
    );
    expect((await ada.as.action(api.o11y.refresh, { page: "alerts" })).status).toBe("built");
    const cached = await ada.as.query(api.o11y.page, { page: "alerts" });
    const block =
      cached.state === "ok"
        ? (cached.page as { sections: { block: { kind: string; message: string } }[] }).sections[0].block
        : null;
    expect(block).toEqual({ kind: "error", message: expect.stringContaining("HTTP 502") });
  });

  test("refused for people not named, without a token, and for unknown pages", async () => {
    const { ada, bob } = await world();
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    expect(await failure(bob.as.action(api.o11y.refresh, { page: "alerts" }))).toEqual({
      code: "FORBIDDEN",
      message: "This account can't see the relay's Grafana stack.",
    });
    expect((await failure(ada.as.action(api.o11y.refresh, { page: "nope" }))).code).toBe("NOT_FOUND");
    vi.stubEnv("GRAFANA_URL", "");
    expect(await failure(ada.as.action(api.o11y.refresh, { page: "alerts" }))).toEqual({
      code: "NOT_CONFIGURED",
      message: "The relay has no Grafana token yet.",
    });
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe("o11y internals", () => {
  test("store and failed write the cache row; failed without one does nothing", async () => {
    const { t, ada } = await world();
    await t.mutation(internal.o11y.failed, { key: "alerts|24h|en", error: "nobody home" });
    expect(await t.run(async (ctx) => ctx.db.query("o11yPages").collect())).toEqual([]);
    await t.mutation(internal.o11y.store, { key: "alerts|24h|en", page: { id: "alerts", sections: [] }, builtAt: 123 });
    await t.mutation(internal.o11y.failed, { key: "alerts|24h|en", error: "nobody home" });
    expect(await ada.as.query(api.o11y.page, { page: "alerts" })).toEqual({
      state: "ok",
      page: { id: "alerts", sections: [] },
      builtAt: 123,
      refreshing: false,
      error: "nobody home",
    });
  });

  test("check: builds a page without caching it and sums it up", async () => {
    const { t } = await world("a, b,,c");
    grafana(() => rules(3));
    const report = await t.action(internal.o11y.check, { page: "alerts" });
    expect(report).toEqual({
      ok: true,
      seconds: expect.any(Number),
      bytes: expect.any(Number),
      sections: ["Alert rules: list", "Recording rules: list"],
      viewers: 3,
    });
    expect(await t.run(async (ctx) => ctx.db.query("o11yPages").collect())).toEqual([]);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("down", { status: 503 })),
    );
    expect(await t.action(internal.o11y.check, { page: "alerts" })).toMatchObject({
      ok: false,
      sections: [expect.stringMatching(/^Alert rules: error: .*HTTP 503/)],
    });
    vi.stubEnv("GRAFANA_TOKEN", "");
    expect(await t.action(internal.o11y.check, {})).toEqual({
      ok: false,
      error: "GRAFANA_URL and GRAFANA_TOKEN are not both set.",
    });
  });
});
