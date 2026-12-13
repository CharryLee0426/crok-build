// Unit tests for log.ts: the line format crok's log file gets (the same one crok's own lines use),
// the debug switch, how the SDK's warnings are routed, and how odd values are described.

import assert from "node:assert/strict";
import { test } from "node:test";

import { describe, type Log, sdkLogger, stderrLog } from "../src/log.js";

/** Runs `fn` with process.stderr.write captured; returns what was written. */
function captureStderr(fn: () => void): string[] {
  const written: string[] = [];
  const original = process.stderr.write.bind(process.stderr);
  process.stderr.write = ((chunk: string | Uint8Array) => {
    written.push(typeof chunk === "string" ? chunk : Buffer.from(chunk).toString("utf8"));
    return true;
  }) as typeof process.stderr.write;
  try {
    fn();
  } finally {
    process.stderr.write = original;
  }
  return written;
}

const LINE = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z) (DEBUG|INFO|WARN|ERROR) (.*)\n$/;

test("stderrLog writes one timestamped line per message, in the format crok's own log lines use", () => {
  const written = captureStderr(() => {
    const log = stderrLog(true);
    log.debug("d");
    log.info("started: pid 1");
    log.warn("traces export failed (1): x");
    log.error("uncaught: y");
  });
  assert.equal(written.length, 4);
  const parsed = written.map((line) => LINE.exec(line));
  assert.deepEqual(
    parsed.map((match) => [match?.[2], match?.[3]]),
    [
      ["DEBUG", "d"],
      ["INFO", "started: pid 1"],
      ["WARN", "traces export failed (1): x"],
      ["ERROR", "uncaught: y"],
    ],
  );
  for (const match of parsed) {
    assert.ok(match);
    const at = Date.parse(match[1] ?? "");
    assert.ok(Math.abs(Date.now() - at) < 60_000, "a current UTC timestamp");
  }
});

test("debug lines are dropped unless AGENTO11Y_DEBUG turned them on", () => {
  const written = captureStderr(() => {
    const log = stderrLog(false);
    log.debug("hidden");
    log.info("shown");
  });
  assert.equal(written.length, 1);
  assert.match(written[0] ?? "", / INFO shown\n$/);
});

test("a multi-line message stays one write, so lines from one call are not interleaved", () => {
  const written = captureStderr(() => stderrLog(false).warn("first\nsecond"));
  assert.equal(written.length, 1);
  assert.ok(written[0]?.endsWith(" WARN first\nsecond\n"));
});

test("sdkLogger prefixes the SDK's messages and joins their arguments", () => {
  const lines: string[] = [];
  const log: Log = {
    debug: (message) => lines.push(`DEBUG ${message}`),
    info: (message) => lines.push(`INFO ${message}`),
    warn: (message) => lines.push(`WARN ${message}`),
    error: (message) => lines.push(`ERROR ${message}`),
  };
  const sdk = sdkLogger(log);
  sdk.debug?.("queue flushed");
  sdk.warn?.("agento11y generation export failed", new Error("HTTP 503"), { attempt: 2 });
  sdk.error?.("", "only args");
  sdk.warn?.("empty parts are dropped", "", undefined);
  assert.deepEqual(lines, [
    "DEBUG sdk: queue flushed",
    'WARN sdk: agento11y generation export failed HTTP 503 {"attempt":2}',
    "ERROR sdk: only args",
    "WARN sdk: empty parts are dropped undefined",
  ]);
});

test("describe turns any thrown or logged value into text", () => {
  assert.equal(describe(new Error("boom")), "boom");
  assert.equal(describe(new TypeError("bad type")), "bad type");
  assert.equal(describe("plain"), "plain");
  assert.equal(describe(""), "");
  assert.equal(describe(42), "42");
  assert.equal(describe(null), "null");
  assert.equal(describe(undefined), "undefined");
  assert.equal(describe({ status: 401, body: "no" }), '{"status":401,"body":"no"}');
  assert.equal(describe([1, "a"]), '[1,"a"]');
  const circular: Record<string, unknown> = { name: "loop" };
  circular.self = circular;
  assert.equal(describe(circular), "[object Object]", "a value JSON cannot hold still describes");
  assert.equal(describe(10n), "10", "BigInt, which JSON.stringify throws on");
  assert.equal(describe(Symbol("s")), "Symbol(s)");
});
