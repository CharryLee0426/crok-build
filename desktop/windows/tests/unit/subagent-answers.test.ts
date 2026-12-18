// Ports the model half of the macOS SubagentAnswerTests (the answer and failure-reason model, the
// record on disk, the cost floor, session tokens and the usage summary), and the A2UI image rule of
// ImageViewingTests.
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { imageSource } from "@shared/a2ui";
import { subagentRows } from "@shared/features";
import { costFromUsageResponse, costHeadline, mayUndercount } from "@shared/overview";
import {
  adoptSubagentAnswer, applySubagentSnapshot, applySubagentUpdate, failureReason, finalAnswer, lacksAnswer, newSubagent,
  SUBAGENT_ANSWER_UNAVAILABLE, subagentAnswerIn, subagentMetrics, subagentRecordAnswer, type SubagentState,
} from "@shared/session";
import { latestCounts, sessionUsageCounts } from "@shared/tokens";
import { cost, parseSessionUsage } from "@shared/usage";
import { encodeCwd, subagentRecordFile } from "../../src/main/paths";
import { MAX_WEB_IMAGE_BYTES, webImage } from "../../src/main/web";

const ANSWER = "## Findings\n\n- **Two** fixtures\n";

const finished = (extra: Record<string, unknown> = {}) =>
  ({ sessionUpdate: "subagent_finished", subagent_id: "a1", status: "completed", ...extra });

function run(...updates: Record<string, unknown>[]): SubagentState {
  let list: SubagentState[] = [];
  for (const update of updates) list = applySubagentUpdate(list, update);
  return list[0];
}

describe("a subagent's final answer", () => {
  it("is the output of its finish, Markdown to draw as a reply", () => {
    const agent = run({ sessionUpdate: "subagent_spawned", subagent_id: "a1" }, finished({ output: ANSWER }));
    expect(finalAnswer(agent)).toBe(ANSWER);
    expect(failureReason(agent)).toBeNull();
    expect(lacksAnswer(agent)).toBe(false);
    expect(subagentRows([agent])[0]).toMatchObject({ detail: ANSWER, detailIsMarkdown: true });
  });

  it("is not the harness's placeholder for an answer it no longer holds, nor blank output", () => {
    expect(subagentAnswerIn({ output: SUBAGENT_ANSWER_UNAVAILABLE })).toBeUndefined();
    expect(subagentAnswerIn({ output: "  \n" })).toBeUndefined();
    const agent = run({ sessionUpdate: "subagent_spawned", subagent_id: "a1" }, finished({ output: SUBAGENT_ANSWER_UNAVAILABLE }));
    expect(finalAnswer(agent)).toBeNull();
    expect(lacksAnswer(agent)).toBe(true);
  });

  it("outlasts a later report that carries none: a replayed finish or a snapshot without output", () => {
    const answered = run({ sessionUpdate: "subagent_spawned", subagent_id: "a1" }, finished({ output: ANSWER }), finished({ error: "late error" }));
    expect(finalAnswer(answered)).toBe(ANSWER);
    const snapped = applySubagentSnapshot([answered], { subagentId: "a1", status: "completed", output: SUBAGENT_ANSWER_UNAVAILABLE })[0];
    expect(finalAnswer(snapped)).toBe(ANSWER);
  });

  it("is plain text when the subagent failed or was stopped", () => {
    const failed = run({ sessionUpdate: "subagent_spawned", subagent_id: "a1" }, finished({ status: "failed", error: "boom" }));
    expect(finalAnswer(failed)).toBeNull();
    expect(failureReason(failed)).toBe("boom");
    expect(lacksAnswer(failed)).toBe(false);
    expect(subagentRows([failed])[0].detailIsMarkdown).toBeUndefined();
    const stopped = run({ sessionUpdate: "subagent_spawned", subagent_id: "a1" }, finished({ status: "cancelled", cancelReason: "Stopped by you" }));
    expect(failureReason(stopped)).toBe("Stopped by you");
  });

  it("is dropped when the subagent is spawned again, for the same attempt or another", () => {
    const again = run({ sessionUpdate: "subagent_spawned", subagent_id: "a1", attempt_id: "x" }, finished({ output: ANSWER, attempt_id: "x" }),
      { sessionUpdate: "subagent_spawned", subagent_id: "a1", attempt_id: "x" });
    expect(again.status).toBe("running");
    expect(finalAnswer(again)).toBeNull();
    expect(again.detail).toBe("");
  });

  it("is missing only from a completed subagent that sent none", () => {
    expect(lacksAnswer(newSubagent("a1"))).toBe(false);
    expect(lacksAnswer({ ...newSubagent("a1"), status: "completed" })).toBe(true);
    expect(lacksAnswer({ ...newSubagent("a1"), status: "done" })).toBe(true);
    expect(lacksAnswer({ ...newSubagent("a1"), status: "failed" })).toBe(false);
  });

  it("can be adopted from elsewhere, but not when blank", () => {
    const agent = { ...newSubagent("a1"), status: "completed" };
    expect(finalAnswer(adoptSubagentAnswer(agent, ANSWER))).toBe(ANSWER);
    expect(finalAnswer(adoptSubagentAnswer(agent, "   "))).toBeNull();
  });

  it("names its work in one line", () => {
    expect(subagentMetrics({ ...newSubagent("a1"), turns: 2, toolCalls: 3, tokensUsed: 480 })).toBe("2 turns · 3 tool calls · 480 tokens");
  });
});

describe("a snapshot of one subagent", () => {
  it("updates it, or adds it when it is new, and drops a snapshot of an earlier attempt", () => {
    const list = [{ ...newSubagent("a1"), attemptID: "2" }];
    expect(applySubagentSnapshot(list, { subagentId: "a1", attemptId: "1", status: "completed", output: ANSWER })).toBe(list);
    const updated = applySubagentSnapshot(list, { subagentId: "a1", attemptId: "2", status: "completed", output: ANSWER });
    expect(finalAnswer(updated[0])).toBe(ANSWER);
    const added = applySubagentSnapshot([], { status: "completed", output: ANSWER }, "b2");
    expect(added.map((a) => a.id)).toEqual(["b2"]);
  });
});

describe("the harness's record of a subagent's answer", () => {
  let home: string;
  beforeEach(() => { home = fs.mkdtempSync(path.join(os.tmpdir(), "crok-record-")); });
  afterEach(() => fs.rmSync(home, { recursive: true, force: true }));

  it("reads schema 1's output and nothing else", () => {
    expect(subagentRecordAnswer(JSON.stringify({ schema_version: 1, output: ANSWER }))).toBe(ANSWER);
    expect(subagentRecordAnswer(JSON.stringify({ schema_version: 2, output: ANSWER }))).toBeNull();
    expect(subagentRecordAnswer(JSON.stringify({ schema_version: 1, output: " " }))).toBeNull();
    expect(subagentRecordAnswer("not json")).toBeNull();
  });

  it("is at subagents/<id>/output.json in the session's folder, for an id that is one path component", () => {
    const cwd = path.join(home, "project");
    const session = path.join(home, "sessions", encodeCwd(cwd), "s1");
    fs.mkdirSync(session, { recursive: true });
    expect(subagentRecordFile(cwd, "s1", "child-1", home)).toBe(path.join(session, "subagents", "child-1", "output.json"));
    for (const id of ["", ".", "..", "a/b", "a\\b"]) expect(subagentRecordFile(cwd, "s1", id, home)).toBeNull();
    expect(subagentRecordFile(cwd, "missing", "child-1", home)).toBeNull();
  });
});

describe("the session's cost while subagents work", () => {
  it("shows the known floor, marked partial, when the harness leaves an incomplete bill out", () => {
    const floor = costFromUsageResponse({ usage: { modelCalls: 3, usageIsIncomplete: true }, costUsdTicksAtLeast: 2_500_000_000 });
    expect(floor).toMatchObject({ ticks: 2_500_000_000, isPartial: true });
    expect(mayUndercount(floor!)).toBe(true);
    expect(costHeadline(floor!)).toContain("0.25");
    const billed = costFromUsageResponse({ usage: { modelCalls: 3, costUsdTicks: 4_000_000_000 }, costUsdTicksAtLeast: 1 });
    expect(billed).toMatchObject({ ticks: 4_000_000_000, isPartial: false });
    expect(costFromUsageResponse({ usage: { modelCalls: 0 } })).toBeNull();
  });

  it("takes the session's tokens apart from its cache reads and writes, and the larger of two readings", () => {
    const session = sessionUsageCounts({ inputTokens: 1000, cachedReadTokens: 300, cacheCreationTokens: 100, outputTokens: 50 });
    expect(session).toEqual({ input: 600, output: 50, cacheRead: 300, cacheCreation: 100 });
    const meter = { input: 100, output: 10, cacheRead: 0, cacheCreation: 0 };
    expect(latestCounts(meter, session)).toBe(session);
    expect(latestCounts(session, meter)).toBe(session);
    expect(latestCounts(null, meter)).toBe(meter);
    expect(latestCounts(meter, null)).toBe(meter);
  });

  it("says in the usage summary how many subagents the totals include, and the floor as a floor", () => {
    const usage = { modelCalls: 2, inputTokens: 10, outputTokens: 5, totalTokens: 15, usageIsIncomplete: true };
    const summary = parseSessionUsage(usage, 2_500_000_000, [{ status: "completed" }, { status: "running" }]);
    expect(summary.rows.find((r) => r.label === "Cost")?.value).toBe("at least $0.2500 (the bill may under-count)");
    expect(summary.rows.find((r) => r.label === "Includes")?.value).toBe("2 subagents (1 still running, counted so far)");
    expect(parseSessionUsage(usage, null, [{ status: "completed" }]).rows.find((r) => r.label === "Includes")?.value).toBe("1 subagent");
    expect(parseSessionUsage(usage).rows.some((r) => r.label === "Includes")).toBe(false);
    expect(cost({ costUsdTicks: 4_000_000_000 }, false, 1)).toBe("$0.4000");
  });
});

describe("an A2UI image's address", () => {
  it("shows bytes in the card and a file on this computer at once, and a web image on a click", () => {
    expect(imageSource("data:image/png;base64,AAAA", "win32")).toEqual({ kind: "inline", url: "data:image/png;base64,AAAA" });
    expect(imageSource("https://images.example.com/a.png", "win32")).toEqual({ kind: "web", url: "https://images.example.com/a.png", host: "images.example.com" });
    expect(imageSource("file:///C:/Users/me/chart%201.png", "win32")).toEqual({ kind: "file", path: "C:\\Users\\me\\chart 1.png" });
    expect(imageSource("file://server/share/a.png", "win32")).toEqual({ kind: "file", path: "\\\\server\\share\\a.png" });
    expect(imageSource("file:///tmp/chart.png", "linux")).toEqual({ kind: "file", path: "/tmp/chart.png" });
  });

  it("cannot show a relative path, another scheme, or bytes that are no image", () => {
    for (const address of ["chart.png", "/tmp/chart.png", "ftp://example.com/a.png", "data:text/plain,hello", "file://server/a.png"]) {
      expect(imageSource(address, address.startsWith("file") ? "linux" : "win32")).toEqual({ kind: "unavailable" });
    }
  });
});

describe("a web image read on a click", () => {
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47]);

  it("is read from http and https only, and only when it says it is an image", async () => {
    let asked = 0;
    const fetchImage = async (_url: string) => { asked += 1; return { ok: true, type: "image/png; charset=binary", bytes: png }; };
    expect(await webImage("https://example.com/a.png", fetchImage)).toEqual({ data: png.toString("base64"), mimeType: "image/png" });
    expect(await webImage("file:///etc/passwd", fetchImage)).toBeNull();
    expect(await webImage("javascript:alert(1)", fetchImage)).toBeNull();
    expect(asked).toBe(1);
    expect(await webImage("https://example.com/a", async () => ({ ok: true, type: "text/html", bytes: png }))).toBeNull();
    expect(await webImage("https://example.com/a", async () => ({ ok: false, type: "image/png", bytes: png }))).toBeNull();
    expect(await webImage("https://example.com/a", async () => null)).toBeNull();
    expect(await webImage("https://example.com/a", async () => ({ ok: true, type: "image/png", bytes: Buffer.alloc(MAX_WEB_IMAGE_BYTES + 1) }))).toBeNull();
  });
});
