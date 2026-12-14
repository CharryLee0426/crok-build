/**
 * convex/crons.ts: the scheduled jobs exist, at their schedules, and name internal functions that run on an empty
 * deployment.
 */
import { describe, expect, test } from "vitest";
import { getFunctionName } from "convex/server";
import type { FunctionReference } from "convex/server";
import { internal } from "../../convex/_generated/api";
import crons from "../../convex/crons";
import { newTest, useRelayEnv } from "./helpers";

useRelayEnv();

type Job = { name: string; args: unknown[]; schedule: Record<string, unknown> };

function jobs(): Record<string, Job> {
  return (crons as unknown as { crons: Record<string, Job> }).crons;
}

describe("crons", () => {
  test("three jobs, at their schedules", () => {
    const all = jobs();
    expect(Object.keys(all).sort()).toEqual([
      "delete uploads no prompt claimed",
      "mark offline hosts, fail unanswered commands",
      "prune sessions idle for 30 days",
    ]);
    expect(all["mark offline hosts, fail unanswered commands"]).toMatchObject({
      name: "maintenance:sweep",
      args: [{}],
      schedule: { type: "interval", minutes: 1 },
    });
    expect(all["prune sessions idle for 30 days"]).toMatchObject({
      name: "maintenance:pruneOldSessions",
      schedule: { type: "daily", hourUTC: 4, minuteUTC: 20 },
    });
    expect(all["delete uploads no prompt claimed"]).toMatchObject({
      name: "files:sweep",
      schedule: { type: "hourly", minuteUTC: 40 },
    });
  });

  test("each names an internal function that runs", async () => {
    const t = newTest();
    const refs: Record<string, FunctionReference<"mutation", "internal">> = {
      [getFunctionName(internal.maintenance.sweep)]: internal.maintenance.sweep,
      [getFunctionName(internal.maintenance.pruneOldSessions)]: internal.maintenance.pruneOldSessions,
      [getFunctionName(internal.files.sweep)]: internal.files.sweep,
    };
    for (const job of Object.values(jobs())) {
      const ref = refs[job.name];
      expect(ref, job.name).toBeDefined();
      await t.mutation(ref, (job.args[0] ?? {}) as never);
    }
  });
});
