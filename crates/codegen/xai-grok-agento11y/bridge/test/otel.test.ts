// Unit tests for otel.ts: the preset span ids, the synchronous context manager, crok's span
// attributes processor, the resource every span and metric carries, and the export logging.

import assert from "node:assert/strict";
import { test } from "node:test";

import { context, createContextKey, ROOT_CONTEXT, trace, TraceFlags } from "@opentelemetry/api";
import { type ExportResult, ExportResultCode } from "@opentelemetry/core";
import {
  AggregationTemporality,
  InMemoryMetricExporter,
  type PushMetricExporter,
  type ResourceMetrics,
} from "@opentelemetry/sdk-metrics";
import { InMemorySpanExporter, type ReadableSpan, type SpanExporter } from "@opentelemetry/sdk-trace";

import type { Log } from "../src/log.js";
import {
  contextOf,
  CrokSpanAttributes,
  flushOtel,
  PresetIds,
  shutdownOtel,
  startOtel,
  SyncContextManager,
} from "../src/otel.js";

function memoryLog(): { log: Log; lines: string[] } {
  const lines: string[] = [];
  return {
    lines,
    log: {
      debug: (message) => lines.push(`DEBUG ${message}`),
      info: (message) => lines.push(`INFO ${message}`),
      warn: (message) => lines.push(`WARN ${message}`),
      error: (message) => lines.push(`ERROR ${message}`),
    },
  };
}

// The first startOtel in this process registers the globals; later ones only build providers.
const main = memoryLog();
const spans = new InMemorySpanExporter();
const deltaMetrics = new InMemoryMetricExporter(AggregationTemporality.DELTA);
const otel = startOtel({
  serviceVersion: "3.2.1",
  metricIntervalMs: 3_600_000,
  log: main.log,
  spanExporter: spans,
  metricExporter: deltaMetrics,
});

const traceId = "4bf92f3577b34da6a3ce929d0e0e4736";
const spanId = "00f067aa0ba902b7";

function finished(name: string): ReadableSpan[] {
  return spans.getFinishedSpans().filter((span) => span.name === name);
}

test("PresetIds hands out the preset ids once, then random ones again", () => {
  const ids = new PresetIds();
  const [presetTrace, presetSpan, nextTrace, nextSpan] = ids.with(traceId, spanId, () => [
    ids.generateTraceId(),
    ids.generateSpanId(),
    ids.generateTraceId(),
    ids.generateSpanId(),
  ]);
  assert.equal(presetTrace, traceId);
  assert.equal(presetSpan, spanId);
  assert.match(nextTrace ?? "", /^[0-9a-f]{32}$/);
  assert.notEqual(nextTrace, traceId);
  assert.match(nextSpan ?? "", /^[0-9a-f]{16}$/);
  assert.notEqual(nextSpan, spanId);
  assert.notEqual(ids.generateTraceId(), traceId, "nothing is left preset after `with`");
});

test("PresetIds clears its preset when the start function throws", () => {
  const ids = new PresetIds();
  assert.throws(
    () =>
      ids.with(traceId, spanId, () => {
        throw new Error("tracer refused");
      }),
    /tracer refused/,
  );
  assert.notEqual(ids.generateTraceId(), traceId);
  assert.notEqual(ids.generateSpanId(), spanId);
});

test("a span started under a preset with a parent keeps the parent's trace and takes the preset span id", async () => {
  const tracer = otel.tracerProvider.getTracer("otel-test");
  const parentTrace = "11111111111111111111111111111111";
  const span = otel.ids.with(traceId, spanId, () =>
    tracer.startSpan("preset child", {}, contextOf({ traceId: parentTrace, spanId: "2222222222222222" })),
  );
  span.end();
  const root = otel.ids.with(traceId, "3333333333333333", () => tracer.startSpan("preset root"));
  root.end();
  await flushOtel(otel);
  const [child] = finished("preset child");
  assert.ok(child);
  assert.equal(child.spanContext().traceId, parentTrace, "a child joins its parent's trace");
  assert.equal(child.spanContext().spanId, spanId);
  assert.equal(child.parentSpanContext?.spanId, "2222222222222222");
  const [own] = finished("preset root");
  assert.ok(own);
  assert.equal(own.spanContext().traceId, traceId);
  assert.equal(own.spanContext().spanId, "3333333333333333");
});

test("SyncContextManager makes a context active for the synchronous call and restores it after", () => {
  const manager = new SyncContextManager();
  const key = createContextKey("crok-test");
  const outer = ROOT_CONTEXT.setValue(key, "outer");
  const inner = ROOT_CONTEXT.setValue(key, "inner");
  assert.equal(manager.active(), ROOT_CONTEXT);
  const seen = manager.with(outer, () => {
    const before = manager.active().getValue(key);
    const nested = manager.with(inner, () => manager.active().getValue(key));
    return [before, nested, manager.active().getValue(key)];
  });
  assert.deepEqual(seen, ["outer", "inner", "outer"]);
  assert.equal(manager.active(), ROOT_CONTEXT);
  assert.throws(() =>
    manager.with(outer, () => {
      throw new Error("boom");
    }),
  );
  assert.equal(manager.active(), ROOT_CONTEXT, "a throwing function does not leave its context active");
});

test("SyncContextManager passes `this` and the arguments through, binds nothing, and disables to root", () => {
  const manager = new SyncContextManager();
  const target = { factor: 3 };
  const product = manager.with(
    ROOT_CONTEXT,
    function (this: typeof target, a: number, b: number) {
      return this.factor * a * b;
    },
    target,
    2,
    5,
  );
  assert.equal(product, 30);
  const fn = () => 1;
  assert.equal(manager.bind(ROOT_CONTEXT, fn), fn);
  assert.equal(manager.enable(), manager);
  const key = createContextKey("crok-test-disable");
  manager.with(ROOT_CONTEXT.setValue(key, 1), () => {
    manager.disable();
    assert.equal(manager.active(), ROOT_CONTEXT);
  });
  assert.equal(manager.active(), ROOT_CONTEXT);
});

test("the registered context manager lets context.with parent spans synchronously", async () => {
  const tracer = trace.getTracer("otel-test-global");
  context.with(contextOf({ traceId, spanId }), () => tracer.startSpan("under contextOf").end());
  await flushOtel(otel);
  const [span] = finished("under contextOf");
  assert.ok(span);
  assert.equal(span.spanContext().traceId, traceId);
  assert.equal(span.parentSpanContext?.spanId, spanId);
});

test("contextOf is the root context for no ref, and a sampled remote parent for one", () => {
  assert.equal(contextOf(undefined), ROOT_CONTEXT);
  const parent = trace.getSpanContext(contextOf({ traceId, spanId }));
  assert.deepEqual(parent, { traceId, spanId, traceFlags: TraceFlags.SAMPLED, isRemote: true });
});

test("crok's attributes land on the generation span they name, once", async () => {
  const tracer = otel.tracerProvider.getTracer("otel-test");
  otel.spanAttributes.expect("gen_attr", { "crok.backend": "codex", "crok.cost.usd": 1.25 });
  tracer.startSpan("generation one", { attributes: { "agento11y.generation.id": "gen_attr" } }).end();
  tracer.startSpan("generation again", { attributes: { "agento11y.generation.id": "gen_attr" } }).end();
  tracer.startSpan("unrelated").end();
  await flushOtel(otel);
  assert.equal(finished("generation one")[0]?.attributes["crok.backend"], "codex");
  assert.equal(finished("generation one")[0]?.attributes["crok.cost.usd"], 1.25);
  assert.equal(finished("generation again")[0]?.attributes["crok.backend"], undefined, "used up by the first span");
  assert.equal(finished("unrelated")[0]?.attributes["crok.backend"], undefined);
});

test("a tool run's attributes need its call id on an execute_tool span", async () => {
  const tracer = otel.tracerProvider.getTracer("otel-test");
  otel.spanAttributes.expect("tool:call_9", { "crok.tool.outcome": "denied" });
  const toolSpan = (name: string, operation: string) =>
    tracer.startSpan(name, { attributes: { "gen_ai.tool.call.id": "call_9", "gen_ai.operation.name": operation } }).end();
  toolSpan("chat with the call id", "chat");
  toolSpan("the tool run", "execute_tool");
  await flushOtel(otel);
  assert.equal(finished("chat with the call id")[0]?.attributes["crok.tool.outcome"], undefined);
  assert.equal(finished("the tool run")[0]?.attributes["crok.tool.outcome"], "denied");
});

test("forget and shutdown drop attributes no span took", async () => {
  const tracer = otel.tracerProvider.getTracer("otel-test");
  otel.spanAttributes.expect("gen_forgotten", { "crok.backend": "glm" });
  otel.spanAttributes.forget("gen_forgotten");
  tracer.startSpan("forgotten", { attributes: { "agento11y.generation.id": "gen_forgotten" } }).end();
  await flushOtel(otel);
  assert.equal(finished("forgotten")[0]?.attributes["crok.backend"], undefined);

  const standalone = new CrokSpanAttributes();
  standalone.expect("gen_x", { a: 1 });
  await standalone.shutdown();
  await standalone.forceFlush();
  const pending = (standalone as unknown as { pending: Map<string, unknown> }).pending;
  assert.equal(pending.size, 0);
});

test("every span carries the crok resource with this bridge's own instance id", async () => {
  otel.tracerProvider.getTracer("otel-test").startSpan("resource check").end();
  await flushOtel(otel);
  const [span] = finished("resource check");
  assert.ok(span);
  const attributes = span.resource.attributes;
  assert.equal(attributes["service.name"], "crok");
  assert.equal(attributes["service.version"], "3.2.1");
  assert.match(String(attributes["service.instance.id"]), /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);

  // Another bridge (another crok process) gets another instance id, and no version when none is set.
  const other = new InMemorySpanExporter();
  const second = startOtel({ serviceVersion: "", metricIntervalMs: 3_600_000, log: memoryLog().log, spanExporter: other });
  second.tracerProvider.getTracer("otel-test").startSpan("second bridge").end();
  await flushOtel(second);
  const [otherSpan] = other.getFinishedSpans();
  assert.ok(otherSpan);
  assert.equal(otherSpan.resource.attributes["service.name"], "crok");
  assert.equal("service.version" in otherSpan.resource.attributes, false);
  assert.notEqual(otherSpan.resource.attributes["service.instance.id"], attributes["service.instance.id"]);
  await shutdownOtel(second);
});

test("metrics keep the exporter's own temporality choice", async () => {
  const counter = otel.meterProvider.getMeter("otel-test").createCounter("crok.test.counter");
  counter.add(2, { kind: "a" });
  await flushOtel(otel);
  counter.add(3, { kind: "a" });
  await flushOtel(otel);
  const points = deltaMetrics
    .getMetrics()
    .flatMap((batch) => batch.scopeMetrics)
    .flatMap((scope) => scope.metrics)
    .filter((metric) => metric.descriptor.name === "crok.test.counter");
  assert.ok(points.length >= 2, `${points.length} exports`);
  for (const metric of points) {
    assert.equal(metric.aggregationTemporality, AggregationTemporality.DELTA);
  }
  assert.deepEqual(
    points.map((metric) => metric.dataPoints[0]?.value),
    [2, 3],
    "a DELTA exporter gets each interval's increase, not the running total",
  );
  for (const metric of points) {
    const resource = deltaMetrics.getMetrics()[0]?.resource.attributes;
    assert.equal(resource?.["service.name"], "crok", metric.descriptor.name);
  }
});

/** A span exporter that answers every export with `result`. */
class AnsweringSpanExporter implements SpanExporter {
  constructor(private readonly result: ExportResult) {}
  export(_spans: ReadableSpan[], resultCallback: (result: ExportResult) => void): void {
    resultCallback(this.result);
  }
  shutdown(): Promise<void> {
    return Promise.resolve();
  }
  forceFlush(): Promise<void> {
    return Promise.reject(new Error("flush refused"));
  }
}

/** A metric exporter without temporality or aggregation choices, answering with `result`. */
class AnsweringMetricExporter implements PushMetricExporter {
  exported: ResourceMetrics[] = [];
  constructor(private readonly result: ExportResult) {}
  export(batch: ResourceMetrics, resultCallback: (result: ExportResult) => void): void {
    this.exported.push(batch);
    resultCallback(this.result);
  }
  forceFlush(): Promise<void> {
    return Promise.resolve();
  }
  shutdown(): Promise<void> {
    return Promise.resolve();
  }
}

test("failed exports are logged as warnings with the count and reason; flush never rejects", async () => {
  const { log, lines } = memoryLog();
  const metricExporter = new AnsweringMetricExporter({ code: ExportResultCode.FAILED, error: new Error("HTTP 401") });
  const failing = startOtel({
    metricIntervalMs: 3_600_000,
    log,
    spanExporter: new AnsweringSpanExporter({ code: ExportResultCode.FAILED, error: new Error("connect ECONNREFUSED") }),
    metricExporter,
  });
  failing.tracerProvider.getTracer("otel-test").startSpan("lost").end();
  failing.tracerProvider.getTracer("otel-test").startSpan("lost too").end();
  failing.meterProvider.getMeter("otel-test").createCounter("crok.test.lost").add(1);
  await assert.doesNotReject(flushOtel(failing));
  assert.ok(lines.includes("WARN traces export failed (2): connect ECONNREFUSED"), lines.join("\n"));
  assert.ok(lines.includes("WARN metrics export failed (1): HTTP 401"), lines.join("\n"));
  assert.equal(
    metricExporter.exported[0]?.scopeMetrics[0]?.metrics[0]?.aggregationTemporality,
    AggregationTemporality.CUMULATIVE,
    "an exporter with no preference gets the reader's default",
  );
  await assert.doesNotReject(shutdownOtel(failing));
});

test("a failure with no error says so, and successes are logged at debug", async () => {
  const { log, lines } = memoryLog();
  const quiet = startOtel({
    metricIntervalMs: 3_600_000,
    log,
    spanExporter: new AnsweringSpanExporter({ code: ExportResultCode.FAILED }),
    metricExporter: new AnsweringMetricExporter({ code: ExportResultCode.SUCCESS }),
  });
  quiet.tracerProvider.getTracer("otel-test").startSpan("no reason").end();
  quiet.meterProvider.getMeter("otel-test").createCounter("crok.test.ok").add(1);
  await flushOtel(quiet);
  assert.ok(lines.includes("WARN traces export failed (1): unknown error"), lines.join("\n"));
  assert.ok(lines.includes("DEBUG metrics export ok (1)"), lines.join("\n"));
  await shutdownOtel(quiet);
});
