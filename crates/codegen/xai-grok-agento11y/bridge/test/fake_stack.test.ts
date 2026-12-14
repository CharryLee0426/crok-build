// Component test of devtools/fake_stack.py with the committed bundle: the local stand-in stack
// accepts everything the bridge sends without the bridge logging a failure, and its `summary`
// shows the turn as one trace. Skipped where there is no python3.

import assert from "node:assert/strict";
import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { BridgeProcess } from "./support/stack.js";

const FAKE_STACK = fileURLToPath(new URL("../../devtools/fake_stack.py", import.meta.url));
const hasPython = spawnSync("python3", ["--version"]).status === 0;

async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  await new Promise<void>((resolve) => server.close(() => resolve()));
  assert.ok(address !== null && typeof address === "object");
  return address.port;
}

async function serve(port: number, out: string): Promise<ChildProcess> {
  const child = spawn("python3", ["-I", FAKE_STACK, "serve", "--port", String(port), "--out", out], {
    stdio: ["ignore", "pipe", "pipe"],
  });
  let printed = "";
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`fake_stack.py did not start: ${printed}`)), 15_000);
    const seen = (chunk: Buffer) => {
      printed += chunk.toString("utf8");
      if (printed.includes("listening on")) {
        clearTimeout(timer);
        resolve();
      }
    };
    child.stdout?.on("data", seen);
    child.stderr?.on("data", seen);
    child.on("exit", (code) => reject(new Error(`fake_stack.py exited ${code}: ${printed}`)));
  });
  return child;
}

test("fake_stack.py takes a whole turn from the bridge and summarises it as one trace", { skip: !hasPython && "no python3" }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "crok-fake-stack-"));
  const out = join(dir, "stack.jsonl");
  const port = await freePort();
  const stack = await serve(port, out);
  try {
    const url = `http://127.0.0.1:${port}`;
    // The settings the fake stack's own docstring suggests.
    const bridge = BridgeProcess.start({
      AGENTO11Y_ENDPOINT: url,
      AGENTO11Y_PROTOCOL: "http",
      AGENTO11Y_AUTH_MODE: "basic",
      AGENTO11Y_AUTH_TENANT_ID: "1",
      AGENTO11Y_AUTH_TOKEN: "local",
      OTEL_EXPORTER_OTLP_ENDPOINT: url,
      AGENTO11Y_TAGS: "origin=local,surface=tui",
    });
    const turn = { traceId: "6bf92f3577b34da6a3ce929d0e0e4736", spanId: "20f067aa0ba902b7" };
    const t0 = Date.now() - 10_000;
    bridge.write(
      {
        type: "generation",
        start: { id: "gen_fake_stack", mode: "STREAM", model: { provider: "deepseek", name: "deepseek-v4" }, startedAtMs: t0 + 10, conversationId: "s1", agentName: "crok" },
        result: { completedAtMs: t0 + 900, usage: { inputTokens: 5, outputTokens: 2, totalTokens: 7 } },
        spanAttributes: { "crok.backend": "chat_completions", "crok.cost.usd": 0.001 },
        parent: turn,
      },
      {
        type: "tool",
        parent: turn,
        conversationId: "s1",
        agentName: "crok",
        toolName: "grep",
        toolCallId: "call_g",
        startedAtMs: t0 + 950,
        completedAtMs: t0 + 990,
        attributes: { "crok.tool.outcome": "success" },
      },
      {
        type: "step",
        id: "step_fs",
        parent: turn,
        conversationId: "s1",
        agentName: "crok",
        stepName: "permission",
        startedAtMs: t0 + 940,
        completedAtMs: t0 + 945,
        outputState: { decision: "allow" },
      },
      { type: "score", scoreId: "sc", evaluatorId: "crok.verdict", scoreKey: "done", value: { bool: true }, generationId: "gen_fake_stack" },
      { type: "rating", conversationId: "s1", ratingId: "r1", rating: "CONVERSATION_RATING_VALUE_BAD", value: -1, turnNumber: 1 },
      { type: "guard", phase: "preflight", conversationId: "s1", agentName: "crok", model: { provider: "deepseek", name: "deepseek-v4" }, input: { messages: [] } },
      {
        type: "turn",
        span: turn,
        conversationId: "s1",
        agentName: "crok",
        startedAtMs: t0,
        completedAtMs: t0 + 1_000,
        attributes: { "crok.turn.outcome": "completed" },
      },
    );
    const exit = await bridge.close();
    assert.equal(exit.code, 0, exit.stderr);
    assert.doesNotMatch(exit.stderr, /WARN|ERROR/, "the fake stack answers everything the way the SDK expects");
    assert.match(exit.stderr, /INFO rating bad on s1: 0 good, 1 bad/);

    const recorded = readFileSync(out, "utf8").trim().split("\n").map((line) => JSON.parse(line).path as string);
    for (const path of [
      "/api/v1/generations:export",
      "/api/v1/workflow-steps:export",
      "/api/v1/scores:export",
      "/api/v1/conversations/s1/ratings",
      "/api/v1/hooks:evaluate",
      "/v1/traces",
      "/v1/metrics",
    ]) {
      assert.ok(recorded.includes(path), `${path} in ${recorded.join(", ")}`);
    }

    const summary = spawnSync("python3", ["-I", FAKE_STACK, "summary", out], { encoding: "utf8" });
    assert.equal(summary.status, 0, summary.stderr);
    const lines = summary.stdout.split("\n");
    assert.equal(lines[0], "3 spans, 1 generations, 1 steps, 1 scores, 1 ratings, 1 guard checks");
    assert.ok(lines.includes(`trace ${turn.traceId}`), summary.stdout);
    assert.ok(lines.some((line) => /^ {2}invoke_agent crok {2}1\.00s /.test(line)), summary.stdout);
    assert.ok(lines.some((line) => /^ {4}streamText deepseek-v4 {2}0\.89s .*"crok\.cost\.usd": 0\.001/.test(line)), summary.stdout);
    assert.ok(lines.some((line) => /^ {4}execute_tool grep {2}0\.04s .*"crok\.tool\.outcome": "success"/.test(line)), summary.stdout);
    assert.ok(lines.includes('step permission: {"decision": "allow"}'), summary.stdout);
    assert.ok(lines.includes('score crok.verdict/done = {"bool": true} on gen_fake_stack'), summary.stdout);
  } finally {
    stack.kill();
    rmSync(dir, { recursive: true, force: true });
  }
});
