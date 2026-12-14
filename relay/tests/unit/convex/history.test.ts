/** convex/lib/history.ts: when a transcript request a crok took counts as lost, so opening the session asks again. */
import { describe, expect, test } from "vitest";
import { HISTORY_READ_MS, historyUnderWay } from "../../../convex/lib/history";

describe("historyUnderWay", () => {
  const now = 1_800_000_000_000;
  const at = (status: "pending" | "delivered" | "done" | "failed", ago: number) => ({ status, updatedAt: now - ago });

  test("a crok has two minutes to push a transcript it took", () => {
    expect(HISTORY_READ_MS).toBe(120_000);
  });

  test("one nobody picked up yet is on its way, however old", () => {
    expect(historyUnderWay(at("pending", 4 * 60_000), now)).toBe(true);
  });

  test("one a crok took is on its way for two minutes", () => {
    expect(historyUnderWay(at("delivered", 5_000), now)).toBe(true);
    expect(historyUnderWay(at("delivered", HISTORY_READ_MS - 1), now)).toBe(true);
    expect(historyUnderWay(at("delivered", HISTORY_READ_MS), now)).toBe(false);
  });

  test("finished or failed ones are not", () => {
    expect(historyUnderWay(at("done", 1_000), now)).toBe(false);
    expect(historyUnderWay(at("failed", 1_000), now)).toBe(false);
  });
});
