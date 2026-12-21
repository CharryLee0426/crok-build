// The Overview card's session cost follows a task while it works: it reads while a turn is still
// running, moves with each model response, and counts the task's subagents' spend as they work.
import { act, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OverviewCard } from "@renderer/components/Overview";
import { connectionInfo, updateRun, useStore } from "@renderer/store/store";
import { resetSubagentLoads, subagentUpdated } from "@renderer/store/subagents";
import { TokenMeter, type TokenCounts } from "@shared/tokens";
import { newSubagent } from "@shared/session";
import { seed, task } from "./setup";

type Request = (method: string, params: Record<string, unknown>) => Promise<unknown>;

function liveHarness(request: Request) {
  const client = { request: vi.fn(request) };
  connectionInfo().clients.set("t1", client as never);
  connectionInfo().loaded.add("t1");
  return client;
}

function seedTask(running = false) {
  seed([task("t1", "Task", { sessionID: "s1" })]);
  if (running) updateRun("t1", () => ({ isRunning: true }));
}

const meterWith = (totals: TokenCounts) => ({ meter: new TokenMeter(null, totals), context: null });

const billed = (costUsdTicks: number, modelCalls = 1) => ({
  inputTokens: 2_000, cachedReadTokens: 800, outputTokens: 500, reasoningTokens: 0, modelCalls, costUsdTicks,
});

beforeEach(() => {
  connectionInfo().clients.delete("t1");
  connectionInfo().loaded.delete("t1");
  resetSubagentLoads();
});

afterEach(() => {
  connectionInfo().clients.delete("t1");
  connectionInfo().loaded.delete("t1");
  resetSubagentLoads();
});

describe("the Overview card's session cost", () => {
  it("shows a task's cost while its turn is still running", async () => {
    seedTask(true);
    const client = liveHarness(async (method) => (method === "_x.ai/session/usage" ? { usage: billed(3_000_000_000) } : {}));
    render(<OverviewCard />);
    await waitFor(() => expect(screen.getByTestId("overview-cost-value")).toHaveTextContent("$0.30"));
    expect(client.request).toHaveBeenCalledWith("_x.ai/session/usage", { sessionId: "s1" }, { timeout: 15 });
  });

  it("reads the cost again after each model response, before the turn ends", async () => {
    seedTask(true);
    let ticks = 0;
    let calls = 0;
    liveHarness(async (method) => {
      if (method !== "_x.ai/session/usage") return {};
      return { usage: calls ? billed(ticks, calls) : { inputTokens: 0, outputTokens: 0, modelCalls: 0 } };
    });
    render(<OverviewCard />);
    expect(screen.getByTestId("overview-cost-value")).toHaveTextContent("—");

    // First model response: the session's totals move and the harness bills $0.10.
    ticks = 1_000_000_000; calls = 1;
    act(() => useStore.setState((s) => ({ meters: { ...s.meters, t1: meterWith({ input: 1_200, output: 200, cacheRead: 800, cacheCreation: 0 }) } })));
    await waitFor(() => expect(screen.getByTestId("overview-cost-value")).toHaveTextContent("$0.10"));

    // A second response in the same running turn moves the figure again without the turn ending.
    ticks = 2_500_000_000; calls = 3;
    act(() => useStore.setState((s) => ({ meters: { ...s.meters, t1: meterWith({ input: 1_600, output: 300, cacheRead: 1_000, cacheCreation: 0 }) } })));
    await waitFor(() => expect(screen.getByTestId("overview-cost-value")).toHaveTextContent("$0.25"));
    expect(useStore.getState().runs.t1?.isRunning).toBe(true);
  });

  it("counts a subagent's spend while it works and its final bill once it finishes", async () => {
    seedTask(true);
    useStore.setState((s) => ({
      runs: { ...s.runs, t1: { ...s.runs.t1!, subagents: [{ ...newSubagent("a1"), title: "Inspect offline fixtures", status: "running" }] } },
    }));
    let ticks = 1_000_000_000;
    let calls = 1;
    liveHarness(async (method) => {
      if (method === "_x.ai/session/usage") return { usage: billed(ticks, calls) };
      return {};
    });
    render(<OverviewCard />);
    await waitFor(() => expect(screen.getByTestId("overview-cost-value")).toHaveTextContent("$0.10"));

    // The subagent reports progress: the harness ledger adds what it has spent so far ($0.25).
    ticks = 3_500_000_000; calls = 3;
    act(() => subagentUpdated("t1", { sessionUpdate: "subagent_progress", subagent_id: "a1", status: "running" }));
    await waitFor(() => expect(screen.getByTestId("overview-cost-value")).toHaveTextContent("$0.35"), { timeout: 4_000 });

    // It finishes: its final bill ($0.40) replaces what it had reported, counted with the main agent's $0.10.
    ticks = 5_000_000_000; calls = 4;
    act(() => subagentUpdated("t1", { sessionUpdate: "subagent_finished", subagent_id: "a1", status: "completed" }));
    await waitFor(() => expect(screen.getByTestId("overview-cost-value")).toHaveTextContent("$0.50"));
    expect(screen.getByTestId("overview-cost").querySelector("button")).toHaveAttribute("title", expect.stringContaining("Includes subagents"));
  });

  it("keeps the recorded usage.json figure when the session is closed", async () => {
    seedTask();
    vi.mocked(window.crok.fs.sessionUsage).mockResolvedValue(JSON.stringify({ session: { modelCalls: 2, costUsdTicks: 2_000_000_000 } }));
    render(<OverviewCard />);
    await waitFor(() => expect(screen.getByTestId("overview-cost-value")).toHaveTextContent("$0.20"));
    expect(window.crok.fs.sessionUsage).toHaveBeenCalledWith("C:\\work\\demo", "s1");
  });
});
