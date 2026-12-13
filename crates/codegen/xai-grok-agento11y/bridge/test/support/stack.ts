// Test support for the component tests: a fake Agent Observability stack (generation, workflow
// step, score, rating and hook APIs, and OTLP/HTTP JSON traces and metrics) on 127.0.0.1, and a
// runner for the committed bundle, dist/agento11y-bridge.mjs, as crok starts it.

import { type ChildProcessWithoutNullStreams, spawn } from "node:child_process";
import { createServer, type IncomingHttpHeaders, type Server } from "node:http";
import { gunzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";

/** The committed bundle crok embeds; tests run from `.test-dist/`. */
export const BUNDLE = fileURLToPath(new URL("../dist/agento11y-bridge.mjs", import.meta.url));

export interface Received {
  method: string;
  path: string;
  headers: IncomingHttpHeaders;
  body: any;
}

/** Answers like the real APIs (and devtools/fake_stack.py), so the SDK accepts every reply. */
function answer(path: string, body: any): unknown {
  if (path.endsWith("/generations:export")) {
    return { results: (body.generations ?? []).map((g: any) => ({ generationId: g.id, accepted: true })) };
  }
  if (path.endsWith("/workflow-steps:export")) {
    return { results: (body.workflow_steps ?? []).map((s: any) => ({ stepId: s.id, accepted: true })) };
  }
  if (path.endsWith("/scores:export")) {
    return { results: (body.scores ?? []).map((s: any) => ({ score_id: s.score_id, status: "accepted" })) };
  }
  if (path.endsWith("/ratings")) {
    const conversationId = decodeURIComponent(path.split("/").slice(-2)[0] ?? "");
    const good = String(body.rating).endsWith("GOOD");
    return {
      rating: { ...body, conversation_id: conversationId, created_at: "2026-01-01T00:00:00Z" },
      summary: {
        total_count: 1,
        good_count: good ? 1 : 0,
        bad_count: good ? 0 : 1,
        latest_rated_at: "2026-01-01T00:00:00Z",
        has_bad_rating: !good,
      },
    };
  }
  if (path.endsWith("/hooks:evaluate")) {
    return { action: "allow", evaluations: [] };
  }
  return {};
}

export class FakeStack {
  readonly received: Received[] = [];
  /** The status every request gets; anything but 200 answers with an error body. */
  status = 200;
  private constructor(
    private readonly server: Server,
    readonly url: string,
  ) {}

  static async start(): Promise<FakeStack> {
    let stack: FakeStack | undefined;
    const server = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on("data", (chunk: Buffer) => chunks.push(chunk));
      req.on("end", () => {
        let raw = Buffer.concat(chunks);
        if (req.headers["content-encoding"] === "gzip") {
          raw = gunzipSync(raw);
        }
        let body: any;
        try {
          body = raw.length > 0 ? JSON.parse(raw.toString("utf8")) : {};
        } catch {
          body = { _bytes: raw.length, _contentType: req.headers["content-type"] };
        }
        const path = req.url ?? "";
        stack?.received.push({ method: req.method ?? "", path, headers: req.headers, body });
        const status = stack?.status ?? 200;
        const reply = status === 200 ? JSON.stringify(answer(path, body)) : JSON.stringify({ error: "fake stack says no" });
        res.writeHead(status, { "content-type": "application/json" });
        res.end(reply);
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    if (address === null || typeof address === "string") {
      throw new Error("no TCP address");
    }
    stack = new FakeStack(server, `http://127.0.0.1:${address.port}`);
    return stack;
  }

  async close(): Promise<void> {
    this.server.closeAllConnections();
    await new Promise<void>((resolve) => this.server.close(() => resolve()));
  }

  requests(pathSuffix: string): Received[] {
    return this.received.filter((request) => request.path.endsWith(pathSuffix));
  }

  /** Every generation the stack was sent. */
  generations(): any[] {
    return this.requests("/generations:export").flatMap((request) => request.body.generations ?? []);
  }

  spans(): OtlpSpan[] {
    return this.requests("/v1/traces").flatMap((request) => otlpSpans(request.body));
  }

  metrics(): OtlpMetric[] {
    return this.requests("/v1/metrics").flatMap((request) => otlpMetrics(request.body));
  }

  async waitFor(what: string, done: () => boolean, timeoutMs = 20_000): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    while (!done()) {
      if (Date.now() > deadline) {
        throw new Error(`timed out waiting for ${what}; got ${this.received.map((r) => r.path).join(", ")}`);
      }
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
  }
}

export interface OtlpSpan {
  traceId: string;
  spanId: string;
  parentSpanId?: string;
  name: string;
  kind: number;
  startMs: number;
  endMs: number;
  status: { code?: number; message?: string };
  attributes: Record<string, unknown>;
  resource: Record<string, unknown>;
  scope: string;
}

export interface OtlpMetric {
  name: string;
  resource: Record<string, unknown>;
  points: { attributes: Record<string, unknown>; [field: string]: unknown }[];
}

/** An OTLP/JSON AnyValue as a plain value. */
export function anyValue(value: any): unknown {
  if (value === undefined || value === null) {
    return undefined;
  }
  if ("stringValue" in value) return value.stringValue;
  if ("boolValue" in value) return value.boolValue;
  if ("intValue" in value) return Number(value.intValue);
  if ("doubleValue" in value) return value.doubleValue;
  if ("arrayValue" in value) return (value.arrayValue.values ?? []).map(anyValue);
  return value;
}

export function attributes(list: any[] | undefined): Record<string, unknown> {
  return Object.fromEntries((list ?? []).map((attribute) => [attribute.key, anyValue(attribute.value)]));
}

function nanosToMs(nanos: string | number): number {
  return Number(BigInt(nanos) / 1_000_000n);
}

export function otlpSpans(body: any): OtlpSpan[] {
  return (body.resourceSpans ?? []).flatMap((resourceSpans: any) => {
    const resource = attributes(resourceSpans.resource?.attributes);
    return (resourceSpans.scopeSpans ?? []).flatMap((scopeSpans: any) =>
      (scopeSpans.spans ?? []).map(
        (span: any): OtlpSpan => ({
          traceId: span.traceId,
          spanId: span.spanId,
          parentSpanId: span.parentSpanId || undefined,
          name: span.name,
          kind: span.kind,
          startMs: nanosToMs(span.startTimeUnixNano),
          endMs: nanosToMs(span.endTimeUnixNano),
          status: span.status ?? {},
          attributes: attributes(span.attributes),
          resource,
          scope: scopeSpans.scope?.name ?? "",
        }),
      ),
    );
  });
}

export function otlpMetrics(body: any): OtlpMetric[] {
  return (body.resourceMetrics ?? []).flatMap((resourceMetrics: any) => {
    const resource = attributes(resourceMetrics.resource?.attributes);
    return (resourceMetrics.scopeMetrics ?? []).flatMap((scopeMetrics: any) =>
      (scopeMetrics.metrics ?? []).map((metric: any): OtlpMetric => {
        const data = metric.sum ?? metric.histogram ?? metric.gauge ?? metric.exponentialHistogram ?? {};
        return {
          name: metric.name,
          resource,
          points: (data.dataPoints ?? []).map((point: any) => ({ ...point, attributes: attributes(point.attributes) })),
        };
      }),
    );
  });
}

export interface Exit {
  code: number | null;
  signal: NodeJS.Signals | null;
  stderr: string;
  ms: number;
}

/** One bridge process, started the way crok starts it: stdin piped, logs on stderr. */
export class BridgeProcess {
  private log = "";
  private readonly startedAt = Date.now();
  readonly exited: Promise<Exit>;

  private constructor(readonly child: ChildProcessWithoutNullStreams, timeoutMs: number) {
    child.stdout.on("data", (chunk: Buffer) => (this.log += chunk.toString("utf8")));
    child.stderr.on("data", (chunk: Buffer) => (this.log += chunk.toString("utf8")));
    // A stuck bridge fails its test instead of hanging the run.
    const guard = setTimeout(() => child.kill("SIGKILL"), timeoutMs);
    this.exited = new Promise((resolve) => {
      child.on("exit", (code, signal) => {
        clearTimeout(guard);
        resolve({ code, signal, stderr: this.log, ms: Date.now() - this.startedAt });
      });
    });
  }

  /** Starts the bundle with exactly `env` (and PATH): nothing inherited from the test runner. */
  static start(env: Record<string, string>, timeoutMs = 60_000): BridgeProcess {
    const child = spawn(process.execPath, [BUNDLE], {
      env: { PATH: process.env.PATH ?? "", ...env },
      stdio: ["pipe", "pipe", "pipe"],
    });
    return new BridgeProcess(child, timeoutMs);
  }

  stderr(): string {
    return this.log;
  }

  /** Writes each value as one JSON line; strings are written as they are. */
  write(...lines: unknown[]): void {
    for (const line of lines) {
      this.child.stdin.write(`${typeof line === "string" ? line : JSON.stringify(line)}\n`);
    }
  }

  /** Closes stdin, as crok does when it exits or the bridge sits idle, and waits for the exit. */
  async close(): Promise<Exit> {
    this.child.stdin.end();
    return this.exited;
  }

  async waitForLog(pattern: RegExp, timeoutMs = 20_000): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    while (!pattern.test(this.log)) {
      if (Date.now() > deadline) {
        throw new Error(`timed out waiting for ${pattern} in the bridge log:\n${this.log}`);
      }
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
  }
}

/** The settings `setup.sh` writes, pointed at `stack`, plus crok's own additions. */
export function stackEnv(stack: { url: string }, extra: Record<string, string> = {}): Record<string, string> {
  return {
    AGENTO11Y_ENDPOINT: stack.url,
    AGENTO11Y_PROTOCOL: "http",
    AGENTO11Y_AUTH_MODE: "basic",
    AGENTO11Y_AUTH_TENANT_ID: TENANT,
    AGENTO11Y_AUTH_TOKEN: TOKEN,
    OTEL_EXPORTER_OTLP_ENDPOINT: stack.url,
    OTEL_EXPORTER_OTLP_HEADERS: `Authorization=Basic ${Buffer.from(`${TENANT}:${TOKEN}`).toString("base64")}`,
    AGENTO11Y_AGENT_VERSION: "5.4.3",
    AGENTO11Y_TAGS: "origin=local,surface=tui,host=ci-box",
    AGENTO11Y_DEBUG: "1",
    ...extra,
  };
}

export const TENANT = "123456";
/** Shaped like a Grafana Cloud token, so the SDK's redactor recognises it. */
export const TOKEN = "glc_eyJvIjoiMTIzNDU2IiwibiI6ImNyb2stdGVzdCJ9AAAA";
