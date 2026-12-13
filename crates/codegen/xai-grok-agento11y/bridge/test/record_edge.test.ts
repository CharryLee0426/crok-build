// Edge cases of record.ts beyond record.test.ts: SYNC calls, calls outside a turn or under a bad
// parent ref, error categories by HTTP status, and records the SDK refuses.

import assert from "node:assert/strict";
import { test } from "node:test";

import { Agento11yClient, type Generation } from "@grafana/agento11y-core";
import { AggregationTemporality, InMemoryMetricExporter } from "@opentelemetry/sdk-metrics";
import { InMemorySpanExporter, type ReadableSpan } from "@opentelemetry/sdk-trace";

import type { Log } from "../src/log.js";
import { flushOtel, startOtel } from "../src/otel.js";
import type { GenerationLine } from "../src/protocol.js";
import { recordGeneration } from "../src/record.js";

const logged: string[] = [];
const log: Log = {
  debug: (message) => logged.push(`DEBUG ${message}`),
  info: (message) => logged.push(`INFO ${message}`),
  warn: (message) => logged.push(`WARN ${message}`),
  error: (message) => logged.push(`ERROR ${message}`),
};
const spans = new InMemorySpanExporter();
const metricExporter = new InMemoryMetricExporter(AggregationTemporality.CUMULATIVE);
const otel = startOtel({ serviceVersion: "1.0.0", metricIntervalMs: 3_600_000, log, spanExporter: spans, metricExporter });
const exported: Generation[] = [];
const client = new Agento11yClient({
  generationExport: { protocol: "http", endpoint: "http://127.0.0.1:9", auth: { mode: "none" } },
  generationExporter: {
    exportGenerations: async (request) => {
      exported.push(...request.generations);
      return { results: request.generations.map((g) => ({ generationId: g.id, accepted: true })) };
    },
    exportWorkflowSteps: async () => ({ results: [] }),
  },
  logger: { debug: () => {}, warn: (message) => logged.push(`SDK ${message}`), error: (message) => logged.push(`SDK ${message}`) },
});

const t0 = Date.UTC(2026, 10, 1, 8, 0, 0);

function line(id: string, overrides: Partial<GenerationLine> = {}): GenerationLine {
  return {
    type: "generation",
    start: { id, mode: "STREAM", model: { provider: "openai", name: `model-${id}` }, startedAtMs: t0, agentName: "crok" },
    result: { completedAtMs: t0 + 1_000, usage: { inputTokens: 3, outputTokens: 4, totalTokens: 7 } },
    ...overrides,
  };
}

async function drain(): Promise<void> {
  await client.flush();
  await flushOtel(otel);
}

function spanOf(id: string): ReadableSpan | undefined {
  return spans.getFinishedSpans().find((span) => span.attributes["agento11y.generation.id"] === id);
}

function metricPoints(name: string): { attributes: Record<string, unknown> }[] {
  return metricExporter
    .getMetrics()
    .flatMap((batch) => batch.scopeMetrics)
    .flatMap((scope) => scope.metrics)
    .filter((metric) => metric.descriptor.name === name)
    .flatMap((metric) => metric.dataPoints as { attributes: Record<string, unknown> }[]);
}

test("a SYNC call is recorded as generateText, with no time to first token", async () => {
  const sync = line("gen_sync");
  sync.start.mode = "SYNC";
  sync.firstTokenAtMs = t0 + 200; // A SYNC call has no stream; the SDK ignores a first token for it.
  assert.equal(recordGeneration(client, sync, otel.spanAttributes), undefined);
  await drain();
  const generation = exported.find((g) => g.id === "gen_sync");
  assert.ok(generation);
  assert.equal(generation.mode, "SYNC");
  assert.equal(generation.operationName, "generateText");
  const span = spanOf("gen_sync");
  assert.ok(span);
  assert.equal(span.name, "generateText model-gen_sync");
  assert.equal(span.attributes["gen_ai.operation.name"], "generateText");
  assert.equal(
    metricPoints("gen_ai.client.time_to_first_token").filter((p) => p.attributes["gen_ai.request.model"] === "model-gen_sync")
      .length,
    0,
  );
  assert.ok(
    metricPoints("gen_ai.client.operation.duration").some((p) => p.attributes["gen_ai.request.model"] === "model-gen_sync"),
  );
});

test("a STREAM call without a first token records no time to first token", async () => {
  assert.equal(recordGeneration(client, line("gen_no_token"), otel.spanAttributes), undefined);
  await drain();
  assert.ok(spanOf("gen_no_token"));
  assert.equal(
    metricPoints("gen_ai.client.time_to_first_token").filter((p) => p.attributes["gen_ai.request.model"] === "model-gen_no_token")
      .length,
    0,
  );
});

test("a call outside a turn, or under a parent ref that is not W3C, is the root of its own trace", async () => {
  const cases: [string, GenerationLine["parent"]][] = [
    ["gen_parent_null", null],
    ["gen_parent_upper", { traceId: "0AF7651916CD43DD8448EB211C80319C", spanId: "B7AD6B7169203331" }],
    ["gen_parent_zero", { traceId: "0".repeat(32), spanId: "0".repeat(16) }],
    ["gen_parent_short", { traceId: "abc", spanId: "def" }],
  ];
  for (const [id, parent] of cases) {
    assert.equal(recordGeneration(client, line(id, { parent }), otel.spanAttributes), undefined, id);
  }
  await drain();
  const traceIds = new Set<string>();
  for (const [id] of cases) {
    const span = spanOf(id);
    assert.ok(span, id);
    assert.equal(span.parentSpanContext, undefined, `${id} has no parent`);
    traceIds.add(span.spanContext().traceId);
    const generation = exported.find((g) => g.id === id);
    assert.equal(generation?.traceId, span.spanContext().traceId, `${id}'s generation names its span's trace`);
  }
  assert.equal(traceIds.size, cases.length, "each one gets a trace of its own");
});

test("a failed call's HTTP status picks its error category", async () => {
  const cases: [string, number | undefined, string, string][] = [
    ["gen_err_401", 401, "invalid x-api-key", "auth_error"],
    ["gen_err_403", 403, "forbidden", "auth_error"],
    ["gen_err_400", 400, "prompt is too long", "client_error"],
    ["gen_err_503", 503, "overloaded", "server_error"],
    ["gen_err_timeout", undefined, "idle timeout waiting for the stream", "timeout"],
  ];
  for (const [id, statusCode, message] of cases) {
    const failed = line(id, { error: statusCode === undefined ? { message } : { message, statusCode } });
    failed.result = { completedAtMs: t0 + 50 };
    assert.equal(recordGeneration(client, failed, otel.spanAttributes), undefined, `${id} is still a record`);
  }
  await drain();
  for (const [id, statusCode, message, category] of cases) {
    const span = spanOf(id);
    assert.ok(span, id);
    assert.equal(span.attributes["error.category"], category, id);
    assert.equal(span.status.code, 2, `${id} is an error span`);
    const generation = exported.find((g) => g.id === id);
    assert.equal(generation?.callError, statusCode === undefined ? message : `HTTP ${statusCode}: ${message}`);
  }
});

test("a record the SDK refuses is reported, not exported, and its span attributes are dropped", async () => {
  const backwards = line("gen_backwards", { spanAttributes: { "crok.backend": "glm" } });
  backwards.result.completedAtMs = t0 - 1;
  const refused = recordGeneration(client, backwards, otel.spanAttributes);
  assert.ok(refused instanceof Error);
  assert.match(refused.message, /completedAt must not be earlier than startedAt/);

  const unnamed = line("gen_unnamed");
  unnamed.start.model = { provider: "openai", name: "  " };
  assert.match(recordGeneration(client, unnamed, otel.spanAttributes)?.message ?? "", /model name is required/);

  const noProvider = line("gen_no_provider");
  noProvider.start.model = { provider: "", name: "gpt" };
  assert.match(recordGeneration(client, noProvider, otel.spanAttributes)?.message ?? "", /provider is required/);

  await drain();
  for (const id of ["gen_backwards", "gen_unnamed", "gen_no_provider"]) {
    assert.equal(
      exported.some((g) => g.id === id),
      false,
      `${id} is not exported`,
    );
  }
  const pending = (otel.spanAttributes as unknown as { pending: Map<string, unknown> }).pending;
  assert.equal(pending.has("gen_backwards"), false, "nothing is left waiting for a span that will not come");
  assert.ok(logged.some((entry) => entry.startsWith("SDK agento11y generation validation failed")));
});

test("crok's metadata and tags reach the generation next to the SDK's own", async () => {
  const tagged = line("gen_tagged");
  tagged.start.tags = { call_kind: "title", backend: "codex" };
  tagged.start.metadata = { "crok.session_id": "s-1", "crok.call_path": "side_call" };
  tagged.result.metadata = { "crok.provider_cost_usd": 0.002 };
  assert.equal(recordGeneration(client, tagged, otel.spanAttributes), undefined);
  await drain();
  const generation = exported.find((g) => g.id === "gen_tagged");
  assert.ok(generation);
  assert.equal(generation.tags?.call_kind, "title");
  assert.equal(generation.tags?.backend, "codex");
  assert.equal(generation.metadata?.["crok.session_id"], "s-1");
  assert.equal(generation.metadata?.["crok.call_path"], "side_call");
  assert.equal(generation.metadata?.["crok.provider_cost_usd"], 0.002);
});
