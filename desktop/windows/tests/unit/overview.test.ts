// Ports OverviewCardTests (session cost) from the macOS app, plus the card's change counts.
import { describe, it, expect } from "vitest";
import {
  changeSummary, compactDollars, costDollars, costFromUsage, costFromUsageFile, costHeadline, costPrecise, mayUndercount, mergeCost,
  parseNumstat, sessionCostReading, TICKS_PER_DOLLAR, type SessionCost,
} from "@shared/overview";

const cost = (ticks: number | null, rest: Partial<SessionCost> = {}): SessionCost => ({
  ticks: ticks === null ? null : Math.max(0, ticks), modelCalls: 0, isEstimated: false, isPartial: false, isIncomplete: false, ...rest,
});

describe("session cost", () => {
  it("reads the harness ledger", () => {
    const value = costFromUsage({ inputTokens: 52_000, outputTokens: 3_100, modelCalls: 12, costUsdTicks: 4_213_000_000, costIsEstimated: true })!;
    expect(value.ticks).toBe(4_213_000_000);
    expect(value.modelCalls).toBe(12);
    expect(costDollars(value)).toBeCloseTo(0.4213, 9);
    expect(costHeadline(value)).toBe("$0.42");
    expect(costPrecise(value)).toBe("$0.4213");
    expect(value.isEstimated).toBe(true);
    expect(mayUndercount(value)).toBe(false);
    expect(TICKS_PER_DOLLAR).toBe(10_000_000_000);
  });

  it("treats an absent cost as unknown rather than free", () => {
    expect(costFromUsage({}), "nothing to show before the first model call").toBeNull();
    expect(costFromUsage({ inputTokens: 0, outputTokens: 0, modelCalls: 0 })).toBeNull();
    expect(costFromUsage({ modelCalls: -3 }), "a negative call count is no call").toBeNull();

    const partial = costFromUsage({ modelCalls: 3, costIsPartial: true })!;
    expect(partial.ticks).toBeNull();
    expect(costDollars(partial)).toBeNull();
    expect(costPrecise(partial)).toBeNull();
    expect(costHeadline(partial), "an unreported cost is never shown as $0.00").toBe("—");
    expect(mayUndercount(partial)).toBe(true);

    expect(costHeadline(costFromUsage({ costUsdTicks: "2500000000" })!), "ticks may arrive as a string").toBe("$0.25");
    expect(costFromUsage({ costUsdTicks: "2.5" }), "a malformed string is no cost").toBeNull();
    const negative = costFromUsage({ costUsdTicks: -5 })!;
    expect(negative.ticks, "a negative figure is clamped").toBe(0);
    expect(costHeadline(negative)).toBe("$0.00");
    expect(costFromUsage({ costUsdTicks: 0 })!.ticks, "a reported zero is a cost").toBe(0);

    const incomplete = costFromUsage({ costUsdTicks: 10_000_000_000, usageIsIncomplete: true })!;
    expect(costHeadline(incomplete)).toBe("$1.00");
    expect(mayUndercount(incomplete), "subagents still running may add to the bill").toBe(true);
    expect(costFromUsage({ modelCalls: 1, costIsEstimated: "yes" })!.isEstimated, "flags must be booleans").toBe(false);
  });

  it("keeps the headline short", () => {
    expect(compactDollars(0)).toBe("$0.00");
    expect(compactDollars(-1)).toBe("$0.00");
    expect(compactDollars(Number.NaN)).toBe("$0.00");
    expect(compactDollars(Number.POSITIVE_INFINITY)).toBe("$0.00");
    expect(compactDollars(0.004)).toBe("<$0.01");
    expect(compactDollars(0.01234)).toBe("$0.01");
    expect(compactDollars(3.5)).toBe("$3.50");
    expect(compactDollars(1_234.5)).toBe("$1,234.50");
    expect(compactDollars(9_999.999)).toBe("$10,000.00");
    expect(compactDollars(12_345.6)).toBe("$12,346");
    expect(compactDollars(1_234_567.4)).toBe("$1,234,567");
    expect(costHeadline(cost(12_340_000_000))).toBe("$1.23");
    expect(costPrecise(cost(123_400_000))).toBe("$0.0123");
  });

  it("keeps a recorded cost when the live report leaves it out", () => {
    const recorded = cost(5_000_000_000, { modelCalls: 4 });
    const live = cost(null, { modelCalls: 6, isPartial: true });
    const merged = mergeCost(live, recorded);
    expect(merged.ticks, "the known figure stays").toBe(5_000_000_000);
    expect(merged.isPartial, "marked as possibly under-counting").toBe(true);
    expect(merged.modelCalls).toBe(6);
    expect(costHeadline(merged)).toBe("$0.50");
    expect(mergeCost(cost(null, { modelCalls: 1 }), cost(1, { modelCalls: 9, isEstimated: true })))
      .toEqual(cost(1, { modelCalls: 9, isPartial: true, isEstimated: true }));

    const newer = cost(7_000_000_000, { modelCalls: 7 });
    expect(mergeCost(newer, merged), "a reported figure replaces the last one").toEqual(newer);
    expect(mergeCost(live, null)).toEqual(live);
    expect(mergeCost(live, cost(null, { modelCalls: 2 }))).toEqual(live);
  });

  it("reads a session's usage.json", () => {
    const value = costFromUsageFile(`{"session": {"inputTokens": 900, "outputTokens": 40, "modelCalls": 2, "costUsdTicks": 9876000000, "costIsPartial": true}, "turns": []}`)!;
    expect(value.ticks).toBe(9_876_000_000);
    expect(value.modelCalls).toBe(2);
    expect(costHeadline(value)).toBe("$0.99");
    expect(mayUndercount(value)).toBe(true);
    expect(costFromUsageFile("not json")).toBeNull();
    expect(costFromUsageFile(`{"turns": []}`)).toBeNull();
    expect(costFromUsageFile(`{"session": {"modelCalls": 0}}`)).toBeNull();
    expect(costFromUsageFile("null")).toBeNull();
    expect(costFromUsageFile(`{"session": "x"}`)).toBeNull();
    expect(costFromUsageFile(`{"session": [1]}`)).toBeNull();
    expect(costFromUsageFile("")).toBeNull();
  });

  it("reads a session's cost from its live ledger over its recorded usage.json, subagents included", () => {
    const recorded = (ticks: number, calls = 1) =>
      JSON.stringify({ session: { modelCalls: calls, costUsdTicks: ticks, inputTokens: 500, outputTokens: 50 } });

    // The live ledger has counted the main agent ($0.10) and a subagent ($0.25 so far); usage.json lags behind.
    const withSubagent = sessionCostReading(recorded(1_000_000_000), {
      usage: { modelCalls: 3, costUsdTicks: 3_500_000_000, inputTokens: 2_500, outputTokens: 550 },
    })!;
    expect(withSubagent.ticks).toBe(3_500_000_000);
    expect(withSubagent.modelCalls).toBe(3);
    expect(costHeadline(withSubagent)).toBe("$0.35");
    expect(costPrecise(withSubagent)).toBe("$0.3500");

    // A finished subagent's final bill lands in the ledger and replaces what was counted while it worked.
    expect(costHeadline(sessionCostReading(recorded(1_000_000_000), {
      usage: { modelCalls: 4, costUsdTicks: 7_000_000_000 },
    })!)).toBe("$0.70");
  });

  it("falls back to usage.json when the session is closed or the live read fails", () => {
    const file = JSON.stringify({ session: { modelCalls: 2, costUsdTicks: 2_000_000_000 } });
    expect(costHeadline(sessionCostReading(file, null)!)).toBe("$0.20");
    expect(costHeadline(sessionCostReading(file, { error: "session not found" })!)).toBe("$0.20");
    expect(costHeadline(sessionCostReading(null, { usage: { modelCalls: 1, costUsdTicks: 500_000_000 } })!)).toBe("$0.05");
    expect(sessionCostReading(null, null)).toBeNull();
    expect(sessionCostReading("not json", null)).toBeNull();
    expect(sessionCostReading(null, { usage: { modelCalls: 0 } })).toBeNull();
  });

  it("keeps a recorded figure, marked partial, when the live bill leaves its cost out", () => {
    const merged = sessionCostReading(
      JSON.stringify({ session: { modelCalls: 4, costUsdTicks: 5_000_000_000 } }),
      { usage: { modelCalls: 6, usageIsIncomplete: true }, costUsdTicksAtLeast: 0 },
    )!;
    expect(merged.ticks, "the known figure stays").toBe(5_000_000_000);
    expect(merged.isPartial).toBe(true);
    expect(merged.isIncomplete).toBe(true);
    expect(mayUndercount(merged)).toBe(true);
    expect(costHeadline(merged)).toBe("$0.50");

    const floor = sessionCostReading(null, {
      usage: { modelCalls: 2, usageIsIncomplete: true },
      costUsdTicksAtLeast: 2_500_000_000,
    })!;
    expect(floor.ticks).toBe(2_500_000_000);
    expect(floor.isPartial).toBe(true);
    expect(costHeadline(floor)).toBe("$0.25");
  });
});

describe("working-tree changes", () => {
  it("parses numstat, counting no lines for binary files", () => {
    expect(parseNumstat("3\t1\tsrc/a.ts\n-\t-\tlogo.png\r\n0\t12\tdir/with\ttab.txt\n")).toEqual([
      { path: "src/a.ts", additions: 3, deletions: 1, binary: false },
      { path: "logo.png", additions: 0, deletions: 0, binary: true },
      { path: "dir/with\ttab.txt", additions: 0, deletions: 12, binary: false },
    ]);
    expect(parseNumstat("")).toEqual([]);
    expect(parseNumstat("x\ty\tweird")[0]).toMatchObject({ additions: 0, deletions: 0, binary: false });
  });

  it("adds untracked files to the tracked changes", () => {
    expect(changeSummary("3\t1\tsrc/a.ts\n-\t-\tlogo.png\n10\t0\tb.ts\n", 2)).toEqual({ files: 5, additions: 13, deletions: 1 });
    expect(changeSummary("", 0)).toEqual({ files: 0, additions: 0, deletions: 0 });
    expect(changeSummary("", 4)).toEqual({ files: 4, additions: 0, deletions: 0 });
  });
});
