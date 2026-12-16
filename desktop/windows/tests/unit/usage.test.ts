// Ports AccountFeatureTests (context, session usage and session info) from the macOS app.
import { describe, it, expect } from "vitest";
import { setLanguage } from "@shared/l10n";
import {
  autoCompactLine, contextStats, contextSummary, contextWindow, copyText, cost, duration, groupThousands, modelName,
  parseContext, parseSessionInfo, parseSessionUsage, percentOfWindow, sessionInfoRows, showsCompactTip, tokens, tokensBig,
  usageText, USAGE_TABS,
} from "@shared/usage";

describe("usage formatting", () => {
  it("formats token counts and shares like the terminal", () => {
    expect(tokens(999)).toBe("999");
    expect(tokens(1_000)).toBe("1.0k");
    expect(tokens(99_499)).toBe("99.5k");
    expect(tokens(99_500)).toBe("100k");
    expect(tokensBig(999_999)).toBe("1000k");
    expect(tokensBig(1_234_567)).toBe("1.2m");
    expect(percentOfWindow(1, 1_000_000)).toBe("0.1%");
    expect(percentOfWindow(0, 1_000)).toBe("0.0%");
    expect(percentOfWindow(50_000, 200_000)).toBe("25%");
    expect(percentOfWindow(5, 0)).toBe("-");
    expect(groupThousands(1_234_567)).toBe("1,234,567");
    expect(groupThousands(12)).toBe("12");
    expect(groupThousands(0)).toBe("0");
    expect(duration(5_240)).toBe("5.2s");
    expect(duration(32_000)).toBe("32s");
    expect(duration(125_000)).toBe("2m5s");
    expect(duration(3_720_000)).toBe("1h2m");
    expect(duration(0)).toBe("0.0s");
  });

  it("prices from ticks, never calls an absent cost free", () => {
    expect(cost({ costUsdTicks: 1_235_000_000 })).toBe("$0.1235");
    expect(cost({ costUsdTicks: "1235000000" })).toBe("$0.1235");
    expect(cost({ costUsdTicks: 0 })).toBe("$0.0000");
    expect(cost({})).toBe("not available (not reported)");
    expect(cost({ costIsPartial: true })).toBe("not available (not reported for some calls)");
    expect(cost({ costUsdTicks: "abc" })).toBe("not available (not reported)");
    expect(cost({ costUsdTicks: 1_235_000_000, costIsEstimated: true }), "the per-model value does not repeat the note").toBe("$0.1235");
    expect(cost({ costUsdTicks: 1_235_000_000, costIsEstimated: true }, true)).toBe("$0.1235 (estimated at standard API prices)");
  });

  it("offers the terminal's three tabs", () => {
    expect(USAGE_TABS.map((tab) => tab.title())).toEqual(["Context", "Usage", "Session"]);
    setLanguage("ja");
    try {
      expect(USAGE_TABS.map((tab) => tab.title())).toEqual(["コンテキスト", "使用量", "セッション"]);
    } finally {
      setLanguage("auto");
    }
  });
});

describe("context window", () => {
  it("breaks the window down and clamps to it", () => {
    const snapshot = parseContext({
      used: 12_345, total: 256_000, systemPromptTokens: 8_200, messageTokens: 3_000, toolDefinitionsCount: 1, toolDefinitionsTokens: 4_100,
      usagePct: 4, turnCount: 3, toolCallCount: 7, compactionCount: 0,
      usageCategories: [{ label: "Skills", tokens: 900, detail: "3 skills" }, { tokens: 5 }],
    });
    expect(contextSummary(snapshot)).toBe("12.3k / 256k tokens (4.82%)");
    expect(contextWindow(snapshot)).toEqual({ system: 8_200, messages: 3_000, overhead: 1_145, free: 243_655 });
    expect(snapshot.categories.map((c) => c.label), "rows without a label are dropped").toEqual(["Skills"]);
    expect(snapshot.categories[0]).toEqual({ label: "Skills", tokens: 900, detail: "3 skills" });
    expect(snapshot.autoCompactThresholdPercent, "the harness default when absent").toBe(85);
    expect(contextStats(snapshot)).toBe("Turns: 3 · Tool calls: 7 · Compactions: 0");
    expect(contextWindow(parseContext({ used: 150, total: 100, systemPromptTokens: 80, messageTokens: 50 })))
      .toEqual({ system: 80, messages: 20, overhead: 0, free: 0 });
  });

  it("reads numbers the way the macOS app does", () => {
    const snapshot = parseContext({ used: "42", total: -5, turnCount: 2.9, toolCallCount: "x", compactionCount: null, usageCategories: "nope" });
    expect(snapshot.used, "numeric strings count").toBe(42);
    expect(snapshot.total, "negatives are zero").toBe(0);
    expect(snapshot.turnCount, "fractions are truncated").toBe(2);
    expect(snapshot.toolCallCount).toBe(0);
    expect(snapshot.compactionCount).toBe(0);
    expect(snapshot.categories).toEqual([]);
    expect(contextSummary(parseContext({})), "an empty window does not divide by zero").toBe("0 / 0 tokens (0.00%)");
    expect(parseContext({ autoCompactThresholdPercent: 0 }).autoCompactThresholdPercent, "an explicit threshold wins").toBe(0);
    expect(parseContext({ usageCategories: [{ label: "  " }, { label: "Memory", detail: " " }] }).categories)
      .toEqual([{ label: "Memory", tokens: 0, detail: null }]);
  });

  it("says when auto-compact will run and when to suggest /compact", () => {
    const snapshot = parseContext({ used: 100_000, total: 200_000, usagePct: 50, autoCompactThresholdPercent: 85 });
    expect(autoCompactLine(snapshot)).toEqual({ text: "Auto-compact at 85% · ~70.0k tokens remaining", warning: false });
    expect(showsCompactTip(snapshot)).toBe(false);
    expect(showsCompactTip({ ...snapshot, usagePercent: 80 })).toBe(true);
    const due = { ...snapshot, usagePercent: 85 };
    expect(showsCompactTip(due), "no tip once auto-compact is due").toBe(false);
    expect(autoCompactLine(due)).toEqual({ text: "Auto-compact triggers next turn (at 85%)", warning: true });
    expect(autoCompactLine(parseContext({ used: 1 })), "no window, no line").toBeNull();
    const tiny = parseContext({ used: 1, total: 3, usagePct: 33, autoCompactThresholdPercent: 85 });
    expect(autoCompactLine(tiny)?.text, "the threshold rounds up").toBe("Auto-compact at 85% · ~2 tokens remaining");
    const past = parseContext({ used: 190, total: 200, usagePct: 70, autoCompactThresholdPercent: 85 });
    expect(autoCompactLine(past)?.text, "never a negative remainder").toBe("Auto-compact at 85% · ~0 tokens remaining");
  });
});

describe("session usage", () => {
  it("summarises the session's tokens, calls and cost", () => {
    expect(parseSessionUsage({ modelCalls: 0 }).emptyMessage).toBe("Session usage: no model calls yet in this session.");
    expect(parseSessionUsage({ usageIsIncomplete: true }).emptyMessage)
      .toBe("Session usage: none recorded, but tracking is incomplete and may under-count.");
    expect(usageText(parseSessionUsage({}))).toBe("Session usage: no model calls yet in this session.");
    const summary = parseSessionUsage({
      inputTokens: 12_345, cachedReadTokens: 1_234, outputTokens: 678, reasoningTokens: 90, totalTokens: 13_023, modelCalls: 3,
      apiDurationMs: 5_240, costUsdTicks: 1_234_000_000,
      modelUsage: {
        "grok-b": { inputTokens: 1_000, outputTokens: 200, costIsPartial: true },
        "grok-a": { inputTokens: 11_345, outputTokens: 478, costUsdTicks: 100_000_000 },
      },
    });
    expect(summary.emptyMessage).toBeNull();
    expect(summary.rows.map((r) => r.label)).toEqual(["Input tokens", "Output tokens", "Total tokens", "Model calls", "Cost"]);
    expect(summary.rows.map((r) => r.value)).toEqual(["12,345 (1,234 cached)", "678 (90 reasoning)", "13,023", "3 · API time: 5.2s", "$0.1234"]);
    expect(summary.models.map((r) => r.label)).toEqual(["grok-a", "grok-b"]);
    expect(summary.models[0]!.value).toBe("11,345 in / 478 out · $0.0100");
    expect(summary.models.at(-1)!.value).toBe("1,000 in / 200 out · not available (not reported for some calls)");
    const text = usageText(summary);
    expect(text.startsWith("Session usage (since the session started):\n  Input tokens: 12,345 (1,234 cached)")).toBe(true);
    expect(text).toContain("\n  By model:\n    grok-a: 11,345 in / 478 out · $0.0100\n");
  });

  it("lists models only when there are several, and flags incomplete tracking", () => {
    const single = parseSessionUsage({ modelCalls: 1, usageIsIncomplete: true, modelUsage: { grok: { inputTokens: 1 } } });
    expect(single.models, "the per-model list appears only for several models").toEqual([]);
    expect(single.rows.at(-1)!.value).toBe("not available (not reported)");
    expect(usageText(single).endsWith("  Note: usage is incomplete and may under-count.")).toBe(true);
    expect(usageText(single)).not.toContain("By model");
    const modelsOnly = parseSessionUsage({ modelUsage: { a: {}, b: {} } });
    expect(modelsOnly.emptyMessage, "model usage without a call count still counts").toBeNull();
    expect(modelsOnly.rows[3]!.value).toBe("0 · API time: 0.0s");
    expect(parseSessionUsage({ modelCalls: 2, modelUsage: "bad" }).models).toEqual([]);
  });

  it("says an estimated cost is an estimate", () => {
    const summary = parseSessionUsage({
      inputTokens: 12_000, outputTokens: 600, totalTokens: 12_600, modelCalls: 2, costUsdTicks: 1_235_000_000, costIsEstimated: true,
      modelUsage: {
        "claude-opus-5-5": { inputTokens: 11_000, outputTokens: 500, costUsdTicks: 1_200_000_000, costIsEstimated: true },
        "claude-haiku-5-5": { inputTokens: 1_000, outputTokens: 100, costUsdTicks: 35_000_000, costIsEstimated: true },
      },
    });
    expect(summary.rows.at(-1)!.value).toBe("$0.1235 (estimated at standard API prices)");
    expect(summary.models[0]!.value).toBe("1,000 in / 100 out · $0.0035");
  });
});

describe("session info", () => {
  it("lists the terminal's rows", () => {
    const info = parseSessionInfo({
      sessionId: "sid-1", cwd: "/work/app", model: "grok-build", resolvedModelId: "grok-build-0923", modelFingerprint: "fp_abc",
      showModelFingerprint: false, conversationId: "", apiBackend: "responses", turnIndex: 4, context: { used: 1_000, total: 4_000, usagePct: 25 },
    });
    const rows = sessionInfoRows(info, "Fix login", "1.0.41", { method: "OAuth" }, true);
    expect(rows.map((r) => r.label))
      .toEqual(["Title", "Shell version", "Auth method", "Session ID", "Working directory", "Model", "API Backend", "Turn", "Context"]);
    expect(rows.find((r) => r.label === "Model")?.value).toBe("grok-build (grok-build-0923)");
    expect(rows.find((r) => r.label === "Turn")?.value).toBe("4");
    expect(rows.at(-1)!.value).toBe("1,000 / 4,000 tokens (25%)");
    expect(rows.find((r) => r.label === "Session ID")?.monospaced).toBe(true);

    const shown = parseSessionInfo({
      sessionId: "sid-2", cwd: "/w", modelDisplayName: "Crok Build", model: "grok-build", modelFingerprint: "fp_abc",
      showModelFingerprint: true, conversationId: "conv-9",
    });
    const other = sessionInfoRows(shown, null, null, { method: "Provider credentials" }, false);
    expect(other[0]).toEqual({ label: "Shell version", value: "unknown" });
    expect(other.find((r) => r.label === "Model")?.value).toBe("Crok Build");
    expect(other.find((r) => r.label === "Model Hash")?.value).toBe("fp_abc");
    expect(other.find((r) => r.label === "Conversation ID")?.value).toBe("conv-9");
    expect(copyText(other)).toContain("Session ID: sid-2");
    expect(other.find((r) => r.label === "Output speed")).toBeUndefined();
  });

  it("ends with the session's average speed, rounded like the token meter", () => {
    const info = parseSessionInfo({
      sessionId: "sid-3", cwd: "/w", model: "claude-opus-5-5", outputTokensPerSecond: 48.2, context: { used: 1_000, total: 4_000, usagePct: 25 },
    });
    const rows = sessionInfoRows(info, null, "1.0.45", { method: "Provider credentials" });
    expect(rows.at(-1)).toEqual({ label: "Output speed", value: "48 tok/s (session average)" });
    const slow = sessionInfoRows(parseSessionInfo({ outputTokensPerSecond: 8.44 }), null, null, { method: "x" });
    expect(slow.at(-1)!.value, "a tenth under ten tokens a second").toBe("8.4 tok/s (session average)");
    expect(parseSessionInfo({ outputTokensPerSecond: 0 }).outputTokensPerSecond).toBeNull();
    expect(parseSessionInfo({ outputTokensPerSecond: "48" }).outputTokensPerSecond).toBeNull();
    expect(parseSessionInfo({ outputTokensPerSecond: Number.POSITIVE_INFINITY }).outputTokensPerSecond).toBeNull();
  });

  it("tolerates a sparse payload", () => {
    const info = parseSessionInfo({ sessionId: 7, gitBranch: " ", title: "ignored" });
    expect(info.sessionID).toBe("");
    expect(info.cwd).toBe("");
    expect(info.branch).toBeNull();
    expect(info.context.total).toBe(0);
    const rows = sessionInfoRows(info, "   ", null, { method: "OAuth", note: "expired" });
    expect(rows[0]!.label, "a blank title is left out").toBe("Shell version");
    expect(rows.find((r) => r.label === "Auth method")).toEqual({ label: "Auth method", value: "OAuth", note: "expired" });
    expect(rows.find((r) => r.label === "Model")?.value).toBe("unknown");
  });

  it("names the model as the terminal does", () => {
    expect(modelName("Display", "m", "r", true)).toBe("Display");
    expect(modelName(null, "m", "r", true)).toBe("m (r)");
    expect(modelName(null, "m", "m", true), "the resolved id is shown only when it differs").toBe("m");
    expect(modelName(null, "m", "r", false)).toBe("m");
    expect(modelName(null, "m", null, true)).toBe("m");
  });
});
