// Unit tests for protocol.ts: how each stdin line kind is parsed and validated, what malformed
// input turns into, and the helpers that convert a line for the SDK and for spans.

import assert from "node:assert/strict";
import { test } from "node:test";

import {
  type GenerationLine,
  type Line,
  parseLine,
  spanAttributesOf,
  stringTags,
  toCallError,
  toResult,
  toStart,
  type ToolLine,
  type TurnLine,
  validSpanRef,
} from "../src/protocol.js";

const turnRef = { traceId: "0af7651916cd43dd8448eb211c80319c", spanId: "b7ad6b7169203331" };

/** One valid line of every harness kind, as crok's sampler writes them. */
const validHarness: Record<string, Record<string, unknown>> = {
  turn: {
    type: "turn",
    span: turnRef,
    conversationId: "c1",
    agentName: "crok",
    startedAtMs: 1,
    completedAtMs: 2,
  },
  tool: {
    type: "tool",
    conversationId: "c1",
    agentName: "crok",
    toolName: "read_file",
    toolCallId: "call_1",
    startedAtMs: 1,
    completedAtMs: 2,
  },
  step: { type: "step", id: "step_1", conversationId: "c1", stepName: "permission", startedAtMs: 1, completedAtMs: 2 },
  score: { type: "score", scoreId: "s", evaluatorId: "e", scoreKey: "k", value: { bool: true }, generationId: "g" },
  rating: { type: "rating", conversationId: "c1", ratingId: "r", rating: "CONVERSATION_RATING_VALUE_GOOD" },
  guard: {
    type: "guard",
    phase: "preflight",
    conversationId: "c1",
    model: { provider: "openai", name: "gpt" },
    input: { messages: [] },
  },
};

function generation(): GenerationLine {
  return {
    type: "generation",
    start: { id: "gen_1", mode: "STREAM", model: { provider: "openai", name: "gpt" }, startedAtMs: 1_000 },
    result: { completedAtMs: 2_000 },
  };
}

function parsed(text: string): Line {
  const line = parseLine(text);
  assert.ok(line !== undefined && !(line instanceof Error), `expected a line, got ${String(line)}`);
  return line;
}

function refused(text: string): string {
  const line = parseLine(text);
  assert.ok(line instanceof Error, `expected an Error for ${text}, got ${JSON.stringify(line)}`);
  return line.message;
}

test("blank and whitespace-only lines are ignored, not errors", () => {
  for (const text of ["", "   ", "\t", "\r", " \r\n "]) {
    assert.equal(parseLine(text), undefined, JSON.stringify(text));
  }
});

test("every harness kind parses with exactly its required fields and keeps the rest of the line", () => {
  for (const [kind, line] of Object.entries(validHarness)) {
    const got = parsed(JSON.stringify({ ...line, extra: "kept" }));
    assert.equal(got.type, kind);
    assert.equal((got as unknown as Record<string, unknown>).extra, "kept", `${kind} keeps unknown fields`);
  }
});

test("a harness line missing any one required field is refused, naming that field", () => {
  for (const [kind, line] of Object.entries(validHarness)) {
    for (const field of Object.keys(line).filter((key) => key !== "type")) {
      const { [field]: _dropped, ...rest } = line;
      const message = refused(JSON.stringify(rest));
      assert.equal(message, `${kind} line without ${field}`, `${kind} without ${field}`);
    }
  }
});

test("a harness field of the wrong JSON type counts as missing, and every missing field is listed", () => {
  // Strings where numbers belong, an array where an object belongs, null for an object.
  assert.equal(
    refused(JSON.stringify({ ...validHarness.turn, startedAtMs: "1", completedAtMs: null })),
    "turn line without startedAtMs, completedAtMs",
  );
  assert.equal(refused(JSON.stringify({ ...validHarness.turn, span: [turnRef] })), "turn line without span");
  assert.equal(refused(JSON.stringify({ ...validHarness.score, value: null })), "score line without value");
  assert.equal(refused(JSON.stringify({ ...validHarness.guard, model: "gpt" })), "guard line without model");
  assert.equal(
    refused('{"type":"tool"}'),
    "tool line without conversationId, agentName, toolName, toolCallId, startedAtMs, completedAtMs",
  );
});

test("a generation needs start.id, start.model, start.startedAtMs and result.completedAtMs", () => {
  assert.equal(parsed(JSON.stringify(generation())).type, "generation");
  const cases: [string, (line: Record<string, any>) => void, string][] = [
    ["no start", (l) => delete l.start, "generation line without start.id or start.model"],
    ["start is an array", (l) => (l.start = []), "generation line without start.id or start.model"],
    ["numeric id", (l) => (l.start.id = 7), "generation line without start.id or start.model"],
    ["no model", (l) => delete l.start.model, "generation line without start.id or start.model"],
    ["model is a string", (l) => (l.start.model = "gpt"), "generation line without start.id or start.model"],
    ["no startedAtMs", (l) => delete l.start.startedAtMs, "generation line without startedAtMs or completedAtMs"],
    ["startedAtMs as a string", (l) => (l.start.startedAtMs = "1"), "generation line without startedAtMs or completedAtMs"],
    ["no result", (l) => delete l.result, "generation line without startedAtMs or completedAtMs"],
    ["no completedAtMs", (l) => delete l.result.completedAtMs, "generation line without startedAtMs or completedAtMs"],
  ];
  for (const [name, change, expected] of cases) {
    const line = generation() as unknown as Record<string, any>;
    change(line);
    assert.equal(refused(JSON.stringify(line)), expected, name);
  }
});

test("input that is not a JSON object, or has no known type, is refused with a reason", () => {
  assert.match(refused("{not json"), /^not JSON: /);
  assert.match(refused('{"type":"flush"'), /^not JSON: /, "a line cut short");
  for (const text of ["[]", "null", "42", '"flush"', "true", '[{"type":"flush"}]']) {
    assert.equal(refused(text), "not a JSON object", text);
  }
  assert.equal(refused("{}"), "unknown line type undefined");
  assert.equal(refused('{"type":"Generation"}'), 'unknown line type "Generation"', "types are case-sensitive");
  assert.equal(refused('{"type":7}'), "unknown line type 7");
  assert.equal(refused('{"type":"metrics"}'), 'unknown line type "metrics"');
});

test("a flush line is reduced to its type, and surrounding whitespace and CRLF are tolerated", () => {
  assert.deepEqual(parseLine('{"type":"flush","now":true}'), { type: "flush" });
  assert.deepEqual(parseLine('  {"type":"flush"}\r'), { type: "flush" });
  assert.equal(parsed(`\t${JSON.stringify(generation())}  `).type, "generation");
});

test("toStart and toResult turn epoch milliseconds into Dates and drop the bridge-only fields", () => {
  const line = generation();
  line.start.conversationId = "c1";
  line.start.tags = { call_kind: "turn" };
  line.result.responseId = "resp_1";
  const start = toStart(line.start);
  assert.ok(start.startedAt instanceof Date);
  assert.equal(start.startedAt?.getTime(), 1_000);
  assert.equal("startedAtMs" in start, false);
  assert.equal("mode" in start, false, "the recorder kind decides the mode, not a field");
  assert.equal(start.id, "gen_1");
  assert.equal(start.conversationId, "c1");
  assert.deepEqual(start.tags, { call_kind: "turn" });
  const result = toResult(line.result);
  assert.ok(result.completedAt instanceof Date);
  assert.equal(result.completedAt?.getTime(), 2_000);
  assert.equal("completedAtMs" in result, false);
  assert.equal(result.responseId, "resp_1");
});

test("spanAttributesOf keeps strings, booleans and finite numbers only", () => {
  const line = generation();
  line.spanAttributes = {
    "crok.backend": "glm",
    "crok.cancelled": false,
    "crok.cost.usd": 0,
    nan: Number.NaN,
    inf: Number.POSITIVE_INFINITY,
    nested: { a: 1 },
    list: [1, 2],
    none: null,
  } as never;
  assert.deepEqual(spanAttributesOf(line), { "crok.backend": "glm", "crok.cancelled": false, "crok.cost.usd": 0 });
  // JSON has no NaN: what crok sends as null is dropped too.
  const fromJson = parsed(JSON.stringify({ ...generation(), spanAttributes: { a: Number.NaN, b: "x" } }));
  assert.deepEqual(spanAttributesOf(fromJson as GenerationLine), { b: "x" });
});

test("spanAttributesOf reads `attributes` on turn and tool lines, and is undefined when nothing is kept", () => {
  const turn = { ...validHarness.turn, attributes: { "crok.turn.outcome": "completed", "crok.turn_index": 3 } } as unknown as TurnLine;
  assert.deepEqual(spanAttributesOf(turn), { "crok.turn.outcome": "completed", "crok.turn_index": 3 });
  const tool = { ...validHarness.tool, attributes: { bad: {} } } as unknown as ToolLine;
  assert.equal(spanAttributesOf(tool), undefined);
  assert.equal(spanAttributesOf(generation()), undefined, "no spanAttributes at all");
  const notAnObject = { ...generation(), spanAttributes: ["crok.backend"] } as unknown as GenerationLine;
  assert.equal(spanAttributesOf(notAnObject), undefined);
  // A generation's own `attributes` field is not where its span attributes are.
  const misplaced = { ...generation(), attributes: { a: "b" } } as unknown as GenerationLine;
  assert.equal(spanAttributesOf(misplaced), undefined);
});

test("validSpanRef accepts lowercase W3C ids only, and never all-zero ones", () => {
  assert.deepEqual(validSpanRef(turnRef), turnRef);
  assert.deepEqual(validSpanRef({ ...turnRef, extra: 1 }), turnRef, "extra fields are dropped");
  const invalid: unknown[] = [
    undefined,
    null,
    "0af7651916cd43dd8448eb211c80319c",
    [turnRef.traceId, turnRef.spanId],
    { traceId: turnRef.traceId },
    { spanId: turnRef.spanId },
    { ...turnRef, traceId: turnRef.traceId.toUpperCase() },
    { ...turnRef, spanId: "B7AD6B7169203331" },
    { ...turnRef, traceId: turnRef.traceId.slice(1) },
    { ...turnRef, spanId: `${turnRef.spanId}0` },
    { ...turnRef, traceId: "0".repeat(32) },
    { ...turnRef, spanId: "0".repeat(16) },
    { ...turnRef, traceId: `g${turnRef.traceId.slice(1)}` },
    { traceId: 1, spanId: 2 },
  ];
  for (const ref of invalid) {
    assert.equal(validSpanRef(ref), undefined, JSON.stringify(ref));
  }
});

test("stringTags keeps string values only, and is undefined for nothing", () => {
  assert.deepEqual(stringTags({ repo: "crok", n: 1, ok: true, none: null, nested: {} }), { repo: "crok" });
  assert.equal(stringTags({ n: 1 }), undefined);
  assert.equal(stringTags({}), undefined);
  assert.equal(stringTags(undefined), undefined);
  assert.equal(stringTags(null), undefined);
  assert.equal(stringTags(["a"]), undefined);
  assert.equal(stringTags("repo=crok"), undefined);
  assert.deepEqual(stringTags({ empty: "" }), { empty: "" }, "an empty string is still a string");
});

test("toCallError leads with the HTTP status so the SDK can classify it", () => {
  const limited = toCallError({ message: "slow down", statusCode: 429 });
  assert.equal(limited.message, "HTTP 429: slow down");
  assert.equal((limited as Error & { status?: number }).status, 429);
  const plain = toCallError({ message: "connection reset" });
  assert.equal(plain.message, "connection reset");
  assert.equal("status" in plain, false);
  const zero = toCallError({ message: "odd", statusCode: 0 });
  assert.equal(zero.message, "HTTP 0: odd", "a numeric status is kept even when it is not an HTTP one");
});
