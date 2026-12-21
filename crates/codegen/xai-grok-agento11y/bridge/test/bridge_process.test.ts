// Component tests: the committed bundle, dist/agento11y-bridge.mjs, run with node as crok runs it,
// fed protocol lines on stdin and exporting to a fake stack on 127.0.0.1. Checks what reaches the
// stack (generations, spans, metrics, steps, scores, ratings, guard checks), what the bridge logs,
// and that it exits cleanly however the stack answers.

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { closeSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { BridgeProcess, BUNDLE, FakeStack, type OtlpSpan, stackEnv, TENANT, TOKEN } from "./support/stack.js";

const turn = { traceId: "4bf92f3577b34da6a3ce929d0e0e4736", spanId: "00f067aa0ba902b7" };
const t0 = Date.now() - 60_000;

function generation(id: string, extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    type: "generation",
    start: {
      id,
      mode: "STREAM",
      model: { provider: "anthropic", name: "claude-sonnet-5" },
      startedAtMs: t0 + 100,
      conversationId: "session-c1",
      conversationTitle: "Component test",
      agentName: "crok",
      systemPrompt: "You are crok.",
      maxTokens: 1_000,
      tools: [{ name: "read_file", description: "Read a file", type: "function", inputSchemaJSON: "{}" }],
      tags: { call_kind: "turn", backend: "messages" },
      metadata: { "crok.session_id": "session-c1", "crok.call_path": "turn" },
    },
    firstTokenAtMs: t0 + 400,
    result: {
      completedAtMs: t0 + 1_100,
      responseId: "msg_1",
      responseModel: "claude-sonnet-5-20261001",
      input: [{ role: "user", parts: [{ type: "text", text: "Why does the test fail?" }] }],
      output: [{ role: "assistant", parts: [{ type: "text", text: "It reads a missing fixture." }] }],
      usage: { inputTokens: 1_200, outputTokens: 80, totalTokens: 1_280 },
      stopReason: "end_turn",
    },
    spanAttributes: { "crok.backend": "messages", "crok.cost.usd": 0.0042, "crok.cost.source": "list_price", "crok.unsampled": true },
    parent: turn,
    ...extra,
  };
}

const toolLine = {
  type: "tool",
  parent: turn,
  conversationId: "session-c1",
  agentName: "crok",
  toolName: "read_file",
  toolCallId: "call_1",
  requestModel: "claude-sonnet-5",
  startedAtMs: t0 + 1_200,
  completedAtMs: t0 + 1_300,
  attributes: { "crok.tool.outcome": "success", "crok.tool.kind": "read_only", "crok.tool.result_bytes": 512 },
  tags: { repo: "crok-build" },
};

const turnLine = {
  type: "turn",
  span: turn,
  parent: null,
  conversationId: "session-c1",
  conversationTitle: "Component test",
  agentName: "crok",
  startedAtMs: t0,
  completedAtMs: t0 + 2_000,
  attributes: { "crok.turn.outcome": "completed", "crok.model_calls": 1, "crok.tool_calls": 1, "gen_ai.request.model": "claude-sonnet-5" },
  tags: { repo: "crok-build" },
};

function only<T>(items: T[], what: string): T {
  assert.equal(items.length, 1, `exactly one ${what}, got ${items.length}`);
  return items[0] as T;
}

function spanNamed(spans: OtlpSpan[], name: string): OtlpSpan {
  return only(
    spans.filter((span) => span.name === name),
    `span ${name}`,
  );
}

const basicAuth = `Basic ${Buffer.from(`${TENANT}:${TOKEN}`).toString("base64")}`;

test("a turn's lines reach the stack as a generation, spans, metrics, a step, a score, a rating and a guard check", async () => {
  const stack = await FakeStack.start();
  try {
    const bridge = BridgeProcess.start(stackEnv(stack));
    bridge.write(
      generation("gen_component_1"),
      toolLine,
      {
        type: "step",
        id: "step_component_1",
        parent: turn,
        conversationId: "session-c1",
        agentName: "crok",
        stepName: "permission",
        startedAtMs: t0 + 1_150,
        completedAtMs: t0 + 1_160,
        inputState: { tool: "read_file" },
        outputState: { decision: "allow", source: "rule" },
        linkedGenerationIds: ["gen_component_1"],
      },
      {
        type: "score",
        scoreId: "score_1",
        evaluatorId: "crok.goal_verdict",
        scoreKey: "verdict",
        value: { string: "complete" },
        passed: true,
        generationId: "gen_component_1",
        conversationId: "session-c1",
      },
      {
        type: "rating",
        conversationId: "session-c1",
        ratingId: "rating_1",
        rating: "CONVERSATION_RATING_VALUE_GOOD",
        value: 1,
        turnNumber: 1,
      },
      {
        type: "guard",
        phase: "postflight",
        conversationId: "session-c1",
        agentName: "crok",
        model: { provider: "anthropic", name: "claude-sonnet-5" },
        traceId: turn.traceId,
        input: { output: [] },
      },
      turnLine,
    );
    const exit = await bridge.close();
    assert.equal(exit.code, 0, exit.stderr);
    assert.match(exit.stderr, /INFO started: pid \d+, node v\d+/);
    assert.match(exit.stderr, /INFO stopping \(stdin closed\): 7 recorded, 0 rejected/);
    assert.match(exit.stderr, /INFO stopped\n/);
    assert.match(exit.stderr, /INFO rating good on session-c1: 1 good, 0 bad/);
    assert.doesNotMatch(exit.stderr, /WARN|ERROR/, "nothing failed");
    assert.equal(exit.stderr.includes(TOKEN), false, "the token is never logged");

    // The generation, with crok's credentials and ids.
    const exportRequest = only(stack.requests("/api/v1/generations:export"), "generation export");
    assert.equal(exportRequest.headers.authorization, basicAuth);
    assert.equal(exportRequest.headers["x-scope-orgid"], TENANT);
    const exported = only(stack.generations(), "generation");
    assert.equal(exported.id, "gen_component_1");
    assert.equal(exported.mode, "GENERATION_MODE_STREAM");
    assert.equal(exported.operation_name, "streamText");
    assert.deepEqual(exported.model, { provider: "anthropic", name: "claude-sonnet-5" });
    assert.equal(exported.conversation_id, "session-c1");
    assert.equal(exported.metadata["agento11y.conversation.title"], "Component test");
    assert.equal(exported.agent_name, "crok");
    assert.equal(exported.agent_version, "5.4.3", "from AGENTO11Y_AGENT_VERSION");
    assert.equal(exported.response_model, "claude-sonnet-5-20261001");
    assert.equal(exported.stop_reason, "end_turn");
    assert.equal(exported.trace_id, turn.traceId, "the generation names the turn's trace");
    assert.equal(exported.started_at, new Date(t0 + 100).toISOString());
    assert.equal(exported.completed_at, new Date(t0 + 1_100).toISOString());
    assert.equal(Number(exported.usage.input_tokens), 1_200);
    assert.deepEqual(
      { origin: exported.tags.origin, surface: exported.tags.surface, host: exported.tags.host, call_kind: exported.tags.call_kind },
      { origin: "local", surface: "tui", host: "ci-box", call_kind: "turn" },
    );
    assert.equal(exported.metadata["crok.call_path"], "turn");
    assert.equal(exported.input[0].parts[0].text, "Why does the test fail?");

    // One trace: the turn span with crok's ids, and the call and tool run under it.
    const tracesRequest = stack.requests("/v1/traces")[0];
    assert.equal(tracesRequest?.headers.authorization, basicAuth, "OTEL_EXPORTER_OTLP_HEADERS as setup.sh writes it");
    const spans = stack.spans();
    const root = spanNamed(spans, "invoke_agent crok");
    assert.equal(root.traceId, turn.traceId);
    assert.equal(root.spanId, turn.spanId);
    assert.equal(root.parentSpanId, undefined);
    assert.equal(root.startMs, t0);
    assert.equal(root.endMs, t0 + 2_000);
    assert.equal(root.attributes["gen_ai.operation.name"], "invoke_agent");
    assert.equal(root.attributes["gen_ai.conversation.id"], "session-c1");
    assert.equal(root.attributes["gen_ai.agent.version"], "5.4.3");
    assert.equal(root.attributes["agento11y.conversation.title"], "Component test");
    assert.equal(root.attributes["crok.turn.outcome"], "completed");
    assert.equal(root.attributes["crok.model_calls"], 1);
    assert.equal(root.attributes["agento11y.tag.origin"], "local");
    assert.equal(root.attributes["agento11y.tag.repo"], "crok-build");
    assert.equal(root.status.code, 1);

    const call = spanNamed(spans, "streamText claude-sonnet-5");
    assert.equal(call.traceId, turn.traceId);
    assert.equal(call.parentSpanId, turn.spanId);
    assert.equal(call.startMs, t0 + 100);
    assert.equal(call.endMs, t0 + 1_100);
    assert.equal(call.attributes["agento11y.generation.id"], "gen_component_1");
    assert.equal(call.attributes["gen_ai.provider.name"], "anthropic");
    assert.equal(call.attributes["gen_ai.request.model"], "claude-sonnet-5");
    assert.equal(call.attributes["gen_ai.usage.input_tokens"], 1_200);
    assert.equal(call.attributes["crok.backend"], "messages");
    assert.equal(call.attributes["crok.cost.usd"], 0.0042);
    assert.equal(call.attributes["crok.cost.source"], "list_price");
    assert.equal(call.attributes["crok.unsampled"], true);
    assert.equal(call.attributes["agento11y.tag.surface"], "tui");
    assert.equal(call.attributes["agento11y.tag.host"], "ci-box");

    const tool = spanNamed(spans, "execute_tool read_file");
    assert.equal(tool.traceId, turn.traceId);
    assert.equal(tool.parentSpanId, turn.spanId);
    assert.equal(tool.attributes["gen_ai.tool.call.id"], "call_1");
    assert.equal(tool.attributes["crok.tool.outcome"], "success");
    assert.equal(tool.attributes["crok.tool.result_bytes"], 512);
    assert.equal(tool.attributes["agento11y.tag.repo"], "crok-build");

    for (const span of [root, call, tool]) {
      assert.equal(span.resource["service.name"], "crok");
      assert.equal(span.resource["service.version"], "5.4.3");
      assert.equal(span.resource["service.instance.id"], root.resource["service.instance.id"]);
    }
    assert.match(String(root.resource["service.instance.id"]), /^[0-9a-f-]{36}$/);

    // The SDK's gen_ai.client.* metrics and crok's own, on the same resource.
    const metrics = stack.metrics();
    const names = new Set(metrics.map((metric) => metric.name));
    for (const name of [
      "gen_ai.client.operation.duration",
      "gen_ai.client.token.usage",
      "gen_ai.client.time_to_first_token",
      "crok.turns",
      "crok.turn.duration",
      "crok.tool.runs",
      "crok.tool.duration",
      "crok.workflow.steps",
      "crok.feedback.rating",
      "crok.guard.checks",
    ]) {
      assert.ok(names.has(name), `${name} in ${[...names].join(", ")}`);
    }
    const turns = metrics.filter((metric) => metric.name === "crok.turns").flatMap((metric) => metric.points);
    assert.ok(
      turns.some(
        (point) =>
          point.attributes.outcome === "completed" &&
          point.attributes.origin === "local" &&
          point.attributes.agent === "crok" &&
          point.attributes.model === "claude-sonnet-5",
      ),
      JSON.stringify(turns),
    );
    const duration = metrics.find((metric) => metric.name === "gen_ai.client.operation.duration");
    const point = duration?.points.find((p) => p.attributes["gen_ai.request.model"] === "claude-sonnet-5");
    assert.equal(point?.sum, 1, "the call took one second on crok's clock");
    assert.equal(point?.attributes["agento11y.tag.origin"], "local");
    assert.equal(duration?.resource["service.instance.id"], root.resource["service.instance.id"]);

    // The step, score, rating and guard check, each at its own API.
    const step = only(
      stack.requests("/api/v1/workflow-steps:export").flatMap((r) => r.body.workflow_steps),
      "workflow step",
    );
    assert.equal(step.id, "step_component_1");
    assert.equal(step.step_name, "permission");
    assert.equal(step.framework, "crok");
    assert.equal(step.trace_id, turn.traceId);
    assert.deepEqual(step.output_state, { decision: "allow", source: "rule" });
    assert.deepEqual(step.linked_generation_ids, ["gen_component_1"]);

    const scores = only(stack.requests("/api/v1/scores:export"), "score export");
    assert.equal(scores.headers.authorization, basicAuth, "scores use the generation export's credentials");
    assert.equal(scores.body.scores[0].score_id, "score_1");
    assert.equal(scores.body.scores[0].evaluator_version, "5.4.3");
    const paths = stack.received.map((request) => request.path);
    assert.ok(
      paths.indexOf("/api/v1/generations:export") < paths.indexOf("/api/v1/scores:export"),
      `the scored generation is exported first: ${paths.join(", ")}`,
    );

    const rating = only(stack.requests("/api/v1/conversations/session-c1/ratings"), "rating");
    assert.deepEqual(rating.body, { rating_id: "rating_1", rating: "CONVERSATION_RATING_VALUE_GOOD", source: "crok" });

    const guard = only(stack.requests("/api/v1/hooks:evaluate"), "guard check");
    assert.equal(guard.body.phase, "postflight");
    assert.equal(guard.body.context.conversation_id, "session-c1");
    assert.equal(guard.body.context.agent_version, "5.4.3");
  } finally {
    await stack.close();
  }
});

test("malformed and refused lines are logged and skipped, and the rest are still exported", async () => {
  const stack = await FakeStack.start();
  try {
    const bridge = BridgeProcess.start(stackEnv(stack));
    const backwards = generation("gen_backwards") as { result: { completedAtMs: number } };
    backwards.result.completedAtMs = t0;
    bridge.write(
      "",
      "   ",
      "garbage",
      "[]",
      '{"type":"bogus"}',
      '{"type":"generation","start":{"id":"x"}}',
      '{"type":"turn","conversationId":"c"}',
      { ...turnLine, span: { traceId: "nope", spanId: "nope" } },
      backwards,
      generation("gen_ok", { parent: null }),
    );
    const exit = await bridge.close();
    assert.equal(exit.code, 0, exit.stderr);
    for (const expected of [
      /WARN skipped a line: not JSON: /,
      /WARN skipped a line: not a JSON object/,
      /WARN skipped a line: unknown line type "bogus"/,
      /WARN skipped a line: generation line without start\.id or start\.model/,
      /WARN skipped a line: turn line without span, agentName, startedAtMs, completedAtMs/,
      /WARN turn not recorded: turn line with an invalid span/,
      /WARN gen_backwards not recorded: generation completedAt must not be earlier than startedAt/,
      /INFO stopping \(stdin closed\): 1 recorded, 2 rejected/,
    ]) {
      assert.match(exit.stderr, expected);
    }
    assert.deepEqual(
      stack.generations().map((g) => g.id),
      ["gen_ok"],
    );
    // The SDK still ends a span for the record it refused; the accepted call has its own.
    const call = only(
      stack.spans().filter((span) => span.attributes["agento11y.generation.id"] === "gen_ok"),
      "span of gen_ok",
    );
    assert.equal(call.parentSpanId, undefined, "a call outside a turn is a root span");
    assert.notEqual(call.traceId, turn.traceId);
  } finally {
    await stack.close();
  }
});

test("a flush line exports what the bridge holds while it keeps running", async () => {
  const stack = await FakeStack.start();
  try {
    const bridge = BridgeProcess.start(stackEnv(stack));
    bridge.write(generation("gen_flushed"), { type: "flush" });
    await stack.waitFor("the flushed generation and span", () => stack.generations().length === 1 && stack.spans().length === 1);
    assert.equal(bridge.child.exitCode, null, "still running");
    await bridge.waitForLog(/DEBUG flushed/);
    bridge.write(generation("gen_after_flush"));
    const exit = await bridge.close();
    assert.equal(exit.code, 0, exit.stderr);
    assert.deepEqual(
      stack.generations().map((g) => g.id),
      ["gen_flushed", "gen_after_flush"],
    );
  } finally {
    await stack.close();
  }
});

test("metrics are pushed on CROK_AGENTO11Y_METRIC_INTERVAL_MS while the bridge runs", async () => {
  const stack = await FakeStack.start();
  try {
    const bridge = BridgeProcess.start(stackEnv(stack, { CROK_AGENTO11Y_METRIC_INTERVAL_MS: "200" }));
    bridge.write(generation("gen_metrics"));
    await stack.waitFor("a periodic metrics push", () =>
      stack.metrics().some((metric) => metric.name === "gen_ai.client.operation.duration"),
    );
    assert.equal(bridge.child.exitCode, null, "pushed before stdin closed");
    assert.equal((await bridge.close()).code, 0);
  } finally {
    await stack.close();
  }
});

test("known secret formats are redacted before export unless CROK_AGENTO11Y_REDACT_SECRETS=false", async () => {
  const secret = `ghp_${"a1B2c3D4e5".repeat(4)}`;
  const leaky = (id: string) =>
    generation(id, {
      start: { ...(generation(id).start as object), systemPrompt: `GITHUB_TOKEN=${secret}` },
      result: {
        ...(generation(id).result as object),
        output: [{ role: "assistant", parts: [{ type: "text", text: `Use ${TOKEN} and ${secret}.` }] }],
      },
    });
  for (const [setting, redacted] of [
    [undefined, true],
    ["false", false],
    ["0", false],
    ["true", true],
  ] as const) {
    const stack = await FakeStack.start();
    try {
      const bridge = BridgeProcess.start(stackEnv(stack, setting === undefined ? {} : { CROK_AGENTO11Y_REDACT_SECRETS: setting }));
      bridge.write(leaky(`gen_redact_${setting ?? "default"}`));
      const exit = await bridge.close();
      assert.equal(exit.code, 0, exit.stderr);
      const exported = JSON.stringify(only(stack.generations(), "generation"));
      assert.equal(exported.includes(secret), !redacted, `CROK_AGENTO11Y_REDACT_SECRETS=${setting}`);
      assert.equal(exported.includes(TOKEN), !redacted, `CROK_AGENTO11Y_REDACT_SECRETS=${setting}`);
      assert.ok(exported.includes("Use "), "the rest of the text is kept");
    } finally {
      await stack.close();
    }
  }
});

test("AGENTO11Y_CONTENT_CAPTURE_MODE=metadata_only keeps every text out of the export", async () => {
  const stack = await FakeStack.start();
  try {
    const bridge = BridgeProcess.start(stackEnv(stack, { AGENTO11Y_CONTENT_CAPTURE_MODE: "metadata_only" }));
    bridge.write(generation("gen_metadata_only"));
    const exit = await bridge.close();
    assert.equal(exit.code, 0, exit.stderr);
    const exported = only(stack.generations(), "generation");
    const text = JSON.stringify(exported);
    for (const content of ["Why does the test fail?", "It reads a missing fixture.", "You are crok."]) {
      assert.equal(text.includes(content), false, `${content} is not sent`);
    }
    assert.equal(exported.id, "gen_metadata_only");
    assert.equal(Number(exported.usage.input_tokens), 1_200, "the counts still are");
    const spans = JSON.stringify(stack.requests("/v1/traces").map((r) => r.body));
    assert.equal(spans.includes("Why does the test fail?"), false);
  } finally {
    await stack.close();
  }
});

test("CROK_AGENTO11Y_GUARDS=off sends no guard checks", async () => {
  const stack = await FakeStack.start();
  try {
    const bridge = BridgeProcess.start(stackEnv(stack, { CROK_AGENTO11Y_GUARDS: "off" }));
    bridge.write({
      type: "guard",
      phase: "preflight",
      conversationId: "session-c1",
      agentName: "crok",
      model: { provider: "anthropic", name: "claude-sonnet-5" },
      input: { messages: [] },
    });
    const exit = await bridge.close();
    assert.equal(exit.code, 0, exit.stderr);
    assert.match(exit.stderr, /1 recorded, 0 rejected/);
    assert.equal(stack.requests("/hooks:evaluate").length, 0);
  } finally {
    await stack.close();
  }
});

test("a stack that refuses every request: each failure is in the log and the bridge still exits 0", async () => {
  const stack = await FakeStack.start();
  stack.status = 401;
  try {
    const bridge = BridgeProcess.start(stackEnv(stack));
    bridge.write(
      generation("gen_refused"),
      { type: "score", scoreId: "s", evaluatorId: "e", scoreKey: "k", value: { bool: true }, generationId: "gen_refused" },
      { type: "rating", conversationId: "session-c1", ratingId: "r", rating: "CONVERSATION_RATING_VALUE_BAD" },
    );
    const exit = await bridge.close();
    assert.equal(exit.code, 0, exit.stderr);
    assert.match(exit.stderr, /WARN sdk: agento11y generation export failed: http generation export status 401/);
    assert.match(exit.stderr, /WARN traces export failed \(\d+\): /);
    assert.match(exit.stderr, /WARN metrics export failed \(\d+\): /);
    // A score waits for its generation, so a refused generation export holds the score back too.
    assert.match(exit.stderr, /WARN scores export failed \(1\): http generation export status 401/);
    assert.match(exit.stderr, /WARN agento11y conversation rating transport failed: status 401/);
    assert.equal(exit.stderr.includes(TOKEN), false, "the token is never logged");
  } finally {
    await stack.close();
  }
});

test("a stack that is down: the bridge logs the failed exports and exits within its deadline", async () => {
  const stack = await FakeStack.start();
  const env = stackEnv(stack);
  await stack.close(); // Nothing listens on its port any more.
  const bridge = BridgeProcess.start(env, 50_000);
  bridge.write(generation("gen_nowhere"));
  const exit = await bridge.close();
  assert.equal(exit.code, 0, exit.stderr);
  assert.ok(exit.ms < 45_000, `exited after ${exit.ms} ms`);
  assert.match(exit.stderr, /WARN sdk: agento11y generation export.* failed: fetch failed/);
  assert.match(exit.stderr, /WARN traces export failed \(\d+\): connect ECONNREFUSED/);
  assert.match(exit.stderr, /INFO stopped/);
});

// Windows has no SIGTERM: ending a process there gives it no chance to flush.
test("SIGTERM makes the bridge flush what it recorded and exit 0", { skip: process.platform === "win32" }, async () => {
  const stack = await FakeStack.start();
  try {
    const bridge = BridgeProcess.start(stackEnv(stack));
    bridge.write(generation("gen_sigterm"));
    await bridge.waitForLog(/DEBUG recorded gen_sigterm/);
    bridge.child.kill("SIGTERM");
    const exit = await bridge.exited;
    assert.equal(exit.code, 0, exit.stderr);
    assert.match(exit.stderr, /INFO stopping \(SIGTERM\): 1 recorded, 0 rejected/);
    assert.deepEqual(
      stack.generations().map((g) => g.id),
      ["gen_sigterm"],
    );
    assert.equal(stack.spans().length, 1);
  } finally {
    await stack.close();
  }
});

test("CROK_AGENTO11Y_DETACH hands the work to a process of its own, which loses nothing", async () => {
  const stack = await FakeStack.start();
  const dir = mkdtempSync(join(tmpdir(), "crok-bridge-detach-"));
  try {
    // Files, not pipes: Node closes a child's stdin pipe when the child exits, and crok does not.
    const input = join(dir, "lines");
    const logPath = join(dir, "log");
    writeFileSync(input, `${JSON.stringify(generation("gen_detached_1"))}\n${JSON.stringify(generation("gen_detached_2"))}\n`);
    const stdin = openSync(input, "r");
    const logFd = openSync(logPath, "a");
    const started = spawn(process.execPath, [BUNDLE], {
      env: { PATH: process.env.PATH ?? "", ...stackEnv(stack), CROK_AGENTO11Y_DETACH: "1" },
      stdio: [stdin, logFd, logFd],
    });
    const code = await new Promise((resolve) => started.once("exit", resolve));
    closeSync(stdin);
    closeSync(logFd);
    assert.equal(code, 0);
    const log = () => readFileSync(logPath, "utf8");
    await stack.waitFor("the detached bridge to stop", () => log().includes("INFO stopped"));

    const pids = [...log().matchAll(/INFO started: pid (\d+)/g)].map((match) => Number(match[1]));
    assert.equal(pids.length, 1, "it hands over once, before doing anything itself");
    assert.notEqual(pids[0], started.pid);
    assert.match(log(), /INFO stopping \(stdin closed\): 2 recorded, 0 rejected/);
    assert.doesNotMatch(log(), /WARN|ERROR/);
    assert.deepEqual(stack.generations().map((g) => g.id).sort(), ["gen_detached_1", "gen_detached_2"]);
  } finally {
    await stack.close();
    rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
  }
});
