// Edge cases of harness.ts beyond harness.test.ts: turns with a bad span, how a thumb's value is
// read, guard checks on and off, score batching and failures, and the metrics' fallback labels.

import assert from "node:assert/strict";
import { test } from "node:test";

import { Agento11yClient } from "@grafana/agento11y-core";
import { trace } from "@opentelemetry/api";
import { AggregationTemporality, InMemoryMetricExporter } from "@opentelemetry/sdk-metrics";
import { InMemorySpanExporter } from "@opentelemetry/sdk-trace";

import {
  type HarnessDeps,
  HarnessMetrics,
  recordHarness,
  type ScorePoster,
  ScoreExporter,
  settle,
  toWorkflowStep,
  wireScore,
} from "../src/harness.js";
import type { Log } from "../src/log.js";
import { flushOtel, startOtel } from "../src/otel.js";
import type { GuardLine, RatingLine, ScoreLine, StepLine, TurnLine } from "../src/protocol.js";

const logged: string[] = [];
const log: Log = {
  debug: (message) => logged.push(`DEBUG ${message}`),
  info: (message) => logged.push(`INFO ${message}`),
  warn: (message) => logged.push(`WARN ${message}`),
  error: (message) => logged.push(`ERROR ${message}`),
};
const spans = new InMemorySpanExporter();
const metricExporter = new InMemoryMetricExporter(AggregationTemporality.CUMULATIVE);
const otel = startOtel({ metricIntervalMs: 3_600_000, log, spanExporter: spans, metricExporter });

/** A client whose network calls are recorded instead of sent. */
function fakeClient(tags: Record<string, string> = { origin: "local", surface: "tui" }) {
  const ratings: { conversationId: string; input: unknown }[] = [];
  const hooks: { request: unknown; config: unknown }[] = [];
  let hookAnswer: unknown = { action: "allow", evaluations: [] };
  let ratingFailure: Error | undefined;
  const client = new Agento11yClient({
    generationExport: { protocol: "http", endpoint: "http://127.0.0.1:9", auth: { mode: "none" } },
    generationExporter: {
      exportGenerations: async (request) => ({ results: request.generations.map((g) => ({ generationId: g.id, accepted: true })) }),
      exportWorkflowSteps: async (request) => ({ results: request.workflowSteps.map((s) => ({ stepId: s.id, accepted: true })) }),
    },
    tags,
  });
  Object.assign(client, {
    submitConversationRating: async (conversationId: string, input: unknown) => {
      if (ratingFailure !== undefined) {
        throw ratingFailure;
      }
      ratings.push({ conversationId, input });
      return { rating: {}, summary: { goodCount: 1, badCount: 0 } };
    },
    evaluateHook: async (request: unknown, config: unknown) => {
      hooks.push({ request, config });
      return hookAnswer;
    },
  });
  return {
    client,
    ratings,
    hooks,
    answerHooksWith: (answer: unknown) => (hookAnswer = answer),
    failRatingsWith: (error: Error | undefined) => (ratingFailure = error),
  };
}

function deps(client: Agento11yClient, overrides: Partial<HarnessDeps> = {}): HarnessDeps {
  return {
    client,
    tracer: trace.getTracer("harness-edge"),
    metrics: new HarnessMetrics(),
    ids: otel.ids,
    spanAttributes: otel.spanAttributes,
    scores: new ScoreExporter(client, log, "2.0.0", () => ({ endpoint: "http://127.0.0.1:9" }), 60_000, async () => ({})),
    log,
    agentVersion: "2.0.0",
    guards: true,
    pending: new Set(),
    ...overrides,
  };
}

async function points(name: string): Promise<{ attributes: Record<string, unknown>; value: unknown }[]> {
  await flushOtel(otel);
  const batches = metricExporter.getMetrics();
  const last = batches[batches.length - 1];
  return (last?.scopeMetrics ?? [])
    .flatMap((scope) => scope.metrics)
    .filter((metric) => metric.descriptor.name === name)
    .flatMap((metric) => metric.dataPoints as { attributes: Record<string, unknown>; value: unknown }[]);
}

const t0 = Date.UTC(2026, 11, 1, 10, 0, 0);

test("a turn whose span is not a valid W3C ref is refused and records nothing", async () => {
  const { client } = fakeClient();
  const turn: TurnLine = {
    type: "turn",
    span: { traceId: "XYZ", spanId: "1" },
    conversationId: "c-bad-turn",
    agentName: "crok-bad-span",
    startedAtMs: t0,
    completedAtMs: t0 + 1,
  };
  const error = recordHarness(deps(client), turn);
  assert.equal(error?.message, "turn line with an invalid span");
  await flushOtel(otel);
  assert.equal(
    spans.getFinishedSpans().some((span) => span.name === "invoke_agent crok-bad-span"),
    false,
  );
  assert.equal(
    (await points("crok.turns")).some((p) => p.attributes.agent === "crok-bad-span"),
    false,
    "a refused turn is not counted",
  );
});

test("a turn without outcome, model or origin is counted under `unknown`", async () => {
  const { client } = fakeClient({});
  const turn: TurnLine = {
    type: "turn",
    span: { traceId: "5bf92f3577b34da6a3ce929d0e0e4736", spanId: "10f067aa0ba902b7" },
    conversationId: "c-plain",
    agentName: "crok-plain",
    startedAtMs: t0 + 5_000,
    completedAtMs: t0, // Clock skew: a negative duration is recorded as zero.
    error: "",
  };
  assert.equal(recordHarness(deps(client), turn), undefined);
  const counted = (await points("crok.turns")).find((p) => p.attributes.agent === "crok-plain");
  assert.deepEqual(counted?.attributes, { outcome: "unknown", origin: "unknown", agent: "crok-plain", model: "unknown" });
  const duration = (await points("crok.turn.duration")).find((p) => p.attributes.agent === "crok-plain") as
    | { value: { sum: number } }
    | undefined;
  assert.equal(duration?.value.sum, 0);
  const span = spans.getFinishedSpans().find((s) => s.name === "invoke_agent crok-plain");
  assert.equal(span?.status.code, 1, "an empty error string is not an error");
  assert.equal(span?.attributes["error.type"], undefined);
});

test("a thumb's value is clamped to -1..1, derived from the rating when absent, and 0 is never submitted", async () => {
  const { client, ratings } = fakeClient({ surface: "desktop" });
  const harness = deps(client);
  const rating = (id: string, rating: RatingLine["rating"], value?: number): RatingLine => ({
    type: "rating",
    conversationId: `c-${id}`,
    ratingId: id,
    rating,
    ...(value === undefined ? {} : { value }),
    turnNumber: 2,
    comment: null,
    generationId: "gen_1",
    category: "wrong_answer",
  });
  for (const line of [
    rating("up7", "CONVERSATION_RATING_VALUE_GOOD", 7),
    rating("down3", "CONVERSATION_RATING_VALUE_BAD", -3),
    rating("good", "CONVERSATION_RATING_VALUE_GOOD"),
    rating("bad", "CONVERSATION_RATING_VALUE_BAD"),
    rating("neutral", "CONVERSATION_RATING_VALUE_NEUTRAL"),
    rating("zero", "CONVERSATION_RATING_VALUE_GOOD", 0),
  ]) {
    assert.equal(recordHarness(harness, line), undefined);
  }
  await settle(harness);
  const gauge = new Map((await points("crok.feedback.rating")).map((p) => [p.attributes.conversation_id, p.value]));
  assert.deepEqual(
    ["c-up7", "c-down3", "c-good", "c-bad", "c-neutral", "c-zero"].map((id) => gauge.get(id)),
    [1, -1, 1, -1, 0, 0],
  );
  const surfaces = (await points("crok.feedback.rating")).filter((p) => p.attributes.conversation_id === "c-up7");
  assert.equal(surfaces[0]?.attributes.surface, "desktop");
  assert.equal(surfaces[0]?.attributes.turn, "2");
  assert.deepEqual(
    ratings.map((r) => r.conversationId),
    ["c-up7", "c-down3", "c-good", "c-bad"],
    "a neutral or withdrawn thumb is only a gauge value",
  );
  assert.deepEqual(ratings[1]?.input, {
    ratingId: "down3",
    rating: "CONVERSATION_RATING_VALUE_BAD",
    comment: undefined,
    generationId: "gen_1",
    source: "crok",
    metadata: { category: "wrong_answer" },
  });
});

test("a rating that cannot be submitted is logged, and flush still settles", async () => {
  const { client, failRatingsWith } = fakeClient();
  failRatingsWith(new Error("agento11y conversation rating transport failed: status 502"));
  const harness = deps(client);
  recordHarness(harness, {
    type: "rating",
    conversationId: "c-fail",
    ratingId: "r",
    rating: "CONVERSATION_RATING_VALUE_GOOD",
  });
  assert.equal(harness.pending.size, 1, "the submission is tracked");
  await settle(harness);
  assert.equal(harness.pending.size, 0);
  assert.ok(logged.includes("WARN agento11y conversation rating transport failed: status 502"));
});

test("guard checks go to the stack in warn mode, and CROK_AGENTO11Y_GUARDS=off skips them", async () => {
  const { client, hooks, answerHooksWith } = fakeClient();
  const guard: GuardLine = {
    type: "guard",
    phase: "postflight",
    conversationId: "c-guard",
    agentName: "crok",
    model: { provider: "anthropic", name: "claude" },
    traceId: "5bf92f3577b34da6a3ce929d0e0e4736",
    spanId: null,
    input: { output: [] },
    tags: { repo: "crok", n: 1 } as never,
  };
  const off = deps(client, { guards: false });
  assert.equal(recordHarness(off, guard), undefined);
  await settle(off);
  assert.equal(hooks.length, 0);

  answerHooksWith({
    action: "deny",
    evaluations: [
      { ruleId: "no-secrets", passed: false, reason: "a key in the output" },
      { ruleId: "ok-rule", passed: true },
      { ruleId: "quiet-rule", passed: false },
    ],
  });
  const on = deps(client);
  assert.equal(recordHarness(on, guard), undefined);
  await settle(on);
  assert.equal(hooks.length, 1);
  assert.deepEqual(hooks[0]?.config, { enabled: true, phases: ["preflight", "postflight"], failOpen: true, timeoutMs: 10_000 });
  assert.deepEqual(hooks[0]?.request, {
    phase: "postflight",
    context: {
      agentName: "crok",
      agentVersion: "2.0.0",
      model: { provider: "anthropic", name: "claude" },
      tags: { repo: "crok" },
      conversationId: "c-guard",
      traceId: "5bf92f3577b34da6a3ce929d0e0e4736",
      spanId: undefined,
    },
    input: { output: [] },
  });
  assert.ok(logged.includes("INFO guard postflight on c-guard: deny; no-secrets (a key in the output), quiet-rule"), logged.join("\n"));
  const checks = await points("crok.guard.checks");
  assert.ok(checks.some((p) => p.attributes.phase === "postflight" && p.attributes.action === "deny" && p.attributes.flagged === "true"));
});

test("steps are counted by the first word of their name and the first outcome-like field", async () => {
  const { client } = fakeClient();
  const step = (stepName: string, outputState?: Record<string, unknown>): StepLine => ({
    type: "step",
    id: `step_${stepName}`,
    conversationId: "c-steps",
    agentName: "crok",
    stepName,
    startedAtMs: t0,
    completedAtMs: t0 + 1,
    ...(outputState === undefined ? {} : { outputState }),
  });
  const harness = deps(client);
  for (const line of [
    step("hook PreToolUse", { result: "blocked", decision: "deny" }),
    step("compaction", { outcome: "done", decision: "x" }),
    step("mcp", { count: 3 }),
    step("permission"),
  ]) {
    assert.equal(recordHarness(harness, line), undefined);
  }
  const counted = (await points("crok.workflow.steps")).map((p) => `${p.attributes.step}:${p.attributes.outcome}`);
  for (const expected of ["hook:deny", "compaction:done", "mcp:recorded", "permission:recorded"]) {
    assert.ok(counted.includes(expected), `${expected} in ${counted.join(", ")}`);
  }
});

test("a workflow step names its turn only for a valid parent, and drops an empty error", () => {
  const base: StepLine = {
    type: "step",
    id: "step_1",
    conversationId: "c1",
    agentName: "crok",
    stepName: "permission",
    startedAtMs: t0,
    completedAtMs: t0 + 2,
    error: "",
    tags: { repo: "crok", bad: 1 } as never,
    parent: { traceId: "nope", spanId: "nope" },
  };
  const step = toWorkflowStep(base, undefined);
  assert.equal(step.traceId, undefined);
  assert.equal(step.spanId, undefined);
  assert.equal(step.error, undefined);
  assert.equal(step.agentVersion, undefined);
  assert.equal(step.framework, "crok");
  assert.deepEqual(step.tags, { repo: "crok" });
  assert.equal(step.startedAt?.getTime(), t0);
  assert.equal(step.completedAt?.getTime(), t0 + 2);
  const failed = toWorkflowStep({ ...base, error: "hook timed out", parent: null }, "1.2.3");
  assert.equal(failed.error, "hook timed out");
  assert.equal(failed.agentVersion, "1.2.3");
});

test("wireScore falls back to evaluator version 1 and drops empty optional fields but keeps `passed: false`", () => {
  const score: ScoreLine = {
    type: "score",
    scoreId: "s1",
    evaluatorId: "crok.tests",
    scoreKey: "passed",
    value: { number: 0.5 },
    passed: false,
    explanation: "",
    generationId: "gen_1",
    conversationId: null,
    traceId: undefined,
    spanId: "00f067aa0ba902b7",
  };
  assert.deepEqual(wireScore(score, undefined), {
    score_id: "s1",
    evaluator_id: "crok.tests",
    evaluator_version: "1",
    score_key: "passed",
    value: { number: 0.5 },
    generation_id: "gen_1",
    evaluator_kind: "heuristic",
    metadata: { source: "crok-harness" },
    span_id: "00f067aa0ba902b7",
    passed: false,
  });
  assert.equal(wireScore(score, "").evaluator_version, "1");
});

test("scores go in batches of 100 after a generation flush, and rejections and failures are logged", async () => {
  const { client } = fakeClient();
  let flushes = 0;
  const realFlush = client.flush.bind(client);
  client.flush = async () => {
    flushes += 1;
    await realFlush();
  };
  const posts: { url: string; headers: Record<string, string>; count: number }[] = [];
  let answer: (count: number) => unknown = () => ({ results: [] });
  const post: ScorePoster = async (url, headers, body) => {
    const count = (body as { scores: unknown[] }).scores.length;
    posts.push({ url, headers, count });
    return answer(count);
  };
  const exporter = new ScoreExporter(
    client,
    log,
    "2.0.0",
    () => ({ endpoint: "https://stack.example//", headers: { Authorization: "Basic abc" } }),
    60_000,
    post,
  );
  const score = (n: number): ScoreLine => ({
    type: "score",
    scoreId: `s${n}`,
    evaluatorId: "e",
    scoreKey: "k",
    value: { bool: true },
    generationId: `gen_${n}`,
  });
  for (let n = 0; n < 150; n++) {
    exporter.add(score(n));
  }
  await exporter.flush();
  assert.deepEqual(
    posts.map((p) => p.count),
    [100, 50],
  );
  assert.equal(posts[0]?.url, "https://stack.example/api/v1/scores:export", "trailing slashes are trimmed");
  assert.deepEqual(posts[0]?.headers, { Authorization: "Basic abc" });
  assert.equal(flushes, 2, "the generations go first, before each batch");

  answer = (count) => ({
    results: Array.from({ length: count }, (_, i) =>
      i < 4 ? { score_id: `s${i}`, status: "rejected", error: "unknown generation" } : { status: "accepted" },
    ),
  });
  for (let n = 0; n < 5; n++) {
    exporter.add(score(n));
  }
  await exporter.flush();
  assert.ok(
    logged.includes(
      "WARN 4 of 5 scores rejected: s0: unknown generation; s1: unknown generation; s2: unknown generation",
    ),
    logged.join("\n"),
  );

  answer = () => {
    throw new Error("HTTP 500: down");
  };
  exporter.add(score(1));
  await exporter.flush();
  assert.ok(logged.includes("WARN scores export failed (1): HTTP 500: down"));

  posts.length = 0;
  await exporter.flush();
  assert.equal(posts.length, 0, "an empty queue sends nothing");
});

test("a score waits for the exporter's timer when nothing flushes it", async () => {
  const { client } = fakeClient();
  const sent: number[] = [];
  const exporter = new ScoreExporter(client, log, undefined, () => ({ endpoint: "http://127.0.0.1:9" }), 20, async (_u, _h, body) => {
    sent.push((body as { scores: unknown[] }).scores.length);
    return {};
  });
  exporter.add({ type: "score", scoreId: "s", evaluatorId: "e", scoreKey: "k", value: { string: "x" }, generationId: "g" });
  exporter.add({ type: "score", scoreId: "t", evaluatorId: "e", scoreKey: "k", value: { string: "y" }, generationId: "g" });
  assert.deepEqual(sent, []);
  const deadline = Date.now() + 5_000;
  while (sent.length === 0 && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.deepEqual(sent, [2], "both scores in the one timed batch");
});
