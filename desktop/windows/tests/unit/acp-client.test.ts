/**
 * The JSON-RPC connection to `crok agent stdio` (acp-client.ts), held to the macOS ACPClient
 * (ACPClient.swift, ACPClientTests.swift and TranscriptReducerTests.swift's HarnessFixtureTests):
 * framing, request/response matching, server requests, timeouts and cancellation, disconnects, and
 * remote errors. The first part drives the client through an in-memory transport; the second through
 * real pipes to Python fixtures, as the Mac's tests do.
 */
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  AcpClient,
  AcpError,
  HELPER_ENVIRONMENT,
  LineDecoder,
  unwrapExtension,
  type HarnessLaunch,
  type JsonObject,
  type RpcMessage,
  type Transport,
} from "@shared/acp-client";
import { applyUpdate, type Message } from "@shared/transcript";

/** A transport the test drives by hand: what the client sends is recorded, and the harness's side is played back. */
class MemoryTransport implements Transport {
  sent: RpcMessage[] = [];
  launches: HarnessLaunch[] = [];
  stops = 0;
  failSend: Error | null = null;
  private messages?: (messages: RpcMessage[]) => void;
  private stderr?: (text: string) => void;
  private close?: (reason: string) => void;

  async start(options: HarnessLaunch): Promise<{ pid: number }> {
    this.launches.push(options);
    return { pid: 4242 };
  }
  send(message: RpcMessage): void {
    if (this.failSend) throw this.failSend;
    this.sent.push(message);
  }
  stop(): void {
    this.stops += 1;
  }
  onMessages(listener: (messages: RpcMessage[]) => void): void {
    this.messages = listener;
  }
  onStderr(listener: (text: string) => void): void {
    this.stderr = listener;
  }
  onClose(listener: (reason: string) => void): void {
    this.close = listener;
  }

  deliver(...messages: RpcMessage[]): void {
    this.messages?.(messages);
  }
  writeStderr(text: string): void {
    this.stderr?.(text);
  }
  closeWith(reason: string): void {
    this.close?.(reason);
  }
  /** The id the client gave its last request. */
  get lastId(): number | string {
    const last = [...this.sent].reverse().find((m) => m.method !== undefined && m.id !== undefined);
    if (!last || last.id === undefined || last.id === null) throw new Error("no request was sent");
    return last.id;
  }
}

async function connected(): Promise<{ client: AcpClient; transport: MemoryTransport }> {
  const transport = new MemoryTransport();
  const client = new AcpClient(transport);
  await client.start({ executable: "crok", cwd: "C:\\project" });
  return { client, transport };
}

/** The error a promise rejects with. */
async function failure(promise: Promise<unknown>): Promise<AcpError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof AcpError) return error;
    throw error;
  }
  throw new Error("expected the promise to reject");
}

afterEach(() => {
  vi.useRealTimers();
});

describe("AcpClient: starting", () => {
  it("starts `agent stdio` with the auto-updater off, and the caller's variables on top", async () => {
    const transport = new MemoryTransport();
    const client = new AcpClient(transport);
    expect(client.isRunning).toBe(false);
    await client.start({ executable: "crok", cwd: "C:\\project", env: { ...HELPER_ENVIRONMENT, EXTRA: "1" } });
    expect(transport.launches).toEqual([
      {
        executable: "crok",
        cwd: "C:\\project",
        args: ["agent", "stdio"],
        env: { CROK_DISABLE_AUTOUPDATER: "1", CROK_REMOTE_BRIDGE: "0", EXTRA: "1" },
      },
    ]);
    expect(client.isRunning).toBe(true);
    expect(client.processId).toBe(4242);
  });

  it("keeps the arguments it is given, and lets the caller override a variable", async () => {
    const transport = new MemoryTransport();
    const client = new AcpClient(transport);
    await client.start({ executable: "python3", cwd: "/tmp", args: ["fixture.py"], env: { CROK_DISABLE_AUTOUPDATER: "0" } });
    expect(transport.launches[0].args).toEqual(["fixture.py"]);
    expect(transport.launches[0].env).toEqual({ CROK_DISABLE_AUTOUPDATER: "0" });
  });

  it("a helper harness runs no remote-control bridge", () => {
    expect(HELPER_ENVIRONMENT).toEqual({ CROK_REMOTE_BRIDGE: "0" });
  });

  it("refuses to talk before it is started", async () => {
    const transport = new MemoryTransport();
    const client = new AcpClient(transport);
    const error = await failure(client.request("initialize"));
    expect(error.kind).toBe("notRunning");
    expect(error.message).toBe("The Crok harness is not running.");
    expect(() => client.notify("session/cancel")).toThrow(AcpError);
    expect(() => client.respond(1, {})).toThrow("The Crok harness is not running.");
    expect(() => client.respondError(1, -32601, "nope")).toThrow(AcpError);
    expect(transport.sent).toEqual([]);
  });

  it("ignores what arrives before it starts", () => {
    const transport = new MemoryTransport();
    const client = new AcpClient(transport);
    const notifications = vi.fn();
    client.onNotification = notifications;
    transport.deliver({ jsonrpc: "2.0", method: "session/update", params: {} });
    expect(notifications).not.toHaveBeenCalled();
  });
});

describe("AcpClient: requests and responses", () => {
  it("sends JSON-RPC 2.0 requests with increasing ids and resolves each with its own result", async () => {
    const { client, transport } = await connected();
    const first = client.request("initialize", { protocolVersion: 1 });
    const second = client.request("session/list");
    expect(transport.sent).toEqual([
      { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: 1 } },
      { jsonrpc: "2.0", id: 2, method: "session/list", params: {} },
    ]);
    expect(client.pendingCount).toBe(2);
    // Answered out of order, and the second by a string id: the Mac matches ids by their text.
    transport.deliver({ jsonrpc: "2.0", id: "2", result: { sessions: [] } }, { jsonrpc: "2.0", id: 1, result: { agentInfo: "crok" } });
    await expect(first).resolves.toEqual({ agentInfo: "crok" });
    await expect(second).resolves.toEqual({ sessions: [] });
    expect(client.pendingCount).toBe(0);
  });

  it("a null or missing result is an empty object; any other non-object is an invalid result", async () => {
    const { client, transport } = await connected();
    const empty = client.request("a");
    transport.deliver({ jsonrpc: "2.0", id: transport.lastId, result: null });
    await expect(empty).resolves.toEqual({});
    const missing = client.request("b");
    transport.deliver({ jsonrpc: "2.0", id: transport.lastId });
    await expect(missing).resolves.toEqual({});
    for (const result of [[1, 2], "text", 7, true]) {
      const request = client.request("c");
      transport.deliver({ jsonrpc: "2.0", id: transport.lastId, result });
      const error = await failure(request);
      expect(error.kind).toBe("invalid");
      expect(error.message).toBe("The Crok harness returned an invalid ACP result.");
    }
    expect(client.isRunning).toBe(true);
  });

  it("ignores a response nobody is waiting for", async () => {
    const { client, transport } = await connected();
    const pending = client.request("ping");
    transport.deliver({ jsonrpc: "2.0", id: 99, result: { stray: true } }, { jsonrpc: "2.0", id: null, result: {} });
    expect(client.pendingCount).toBe(1);
    transport.deliver({ jsonrpc: "2.0", id: transport.lastId, result: { pong: true } });
    await expect(pending).resolves.toEqual({ pong: true });
    // A second answer to the same request changes nothing.
    transport.deliver({ jsonrpc: "2.0", id: 1, result: { again: true } });
    expect(client.pendingCount).toBe(0);
  });

  it("keeps a remote error's code, message and data (ACPClientTests.testRemoteErrorRetainsCodeAndData)", async () => {
    const { client, transport } = await connected();
    const request = client.request("initialize");
    transport.deliver({ jsonrpc: "2.0", id: transport.lastId, error: { code: -32000, message: "Sign in required", data: { auth: true } } });
    const error = await failure(request);
    expect(error.kind).toBe("remote");
    expect(error.code).toBe(-32000);
    expect(error.message).toBe("Sign in required");
    expect(error.data).toEqual({ auth: true });
  });

  it("an error wins over a result in the same response", async () => {
    const { client, transport } = await connected();
    const request = client.request("x");
    transport.deliver({ jsonrpc: "2.0", id: transport.lastId, result: { ok: true }, error: { code: 1, message: "no" } });
    expect((await failure(request)).message).toBe("no");
  });

  it("a request the transport cannot send fails at once and is not left pending", async () => {
    const { client, transport } = await connected();
    transport.failSend = new Error("pipe closed");
    await expect(client.request("x")).rejects.toThrow("pipe closed");
    expect(client.pendingCount).toBe(0);
  });

  it("notifications and replies go out as JSON-RPC 2.0", async () => {
    const { client, transport } = await connected();
    client.notify("session/cancel", { sessionId: "s1" });
    client.notify("ping");
    client.respond("permission-1", { outcome: "selected" });
    client.respondError(7, -32602, "bad params");
    expect(transport.sent).toEqual([
      { jsonrpc: "2.0", method: "session/cancel", params: { sessionId: "s1" } },
      { jsonrpc: "2.0", method: "ping", params: {} },
      { jsonrpc: "2.0", id: "permission-1", result: { outcome: "selected" } },
      { jsonrpc: "2.0", id: 7, error: { code: -32602, message: "bad params" } },
    ]);
  });
});

describe("AcpClient: what the harness asks and tells", () => {
  it("passes notifications on with their params, an absent or non-object params as {}", async () => {
    const { client, transport } = await connected();
    const seen: [string, JsonObject][] = [];
    client.onNotification = (method, params) => seen.push([method, params]);
    transport.deliver(
      { jsonrpc: "2.0", method: "session/update", params: { update: { sessionUpdate: "plan" } } },
      { jsonrpc: "2.0", method: "x.ai/ping" },
      { jsonrpc: "2.0", method: "x.ai/odd", params: "text" },
      // An id of null is a notification, as on the Mac.
      { jsonrpc: "2.0", id: null, method: "x.ai/null-id", params: { a: 1 } },
    );
    expect(seen).toEqual([
      ["session/update", { update: { sessionUpdate: "plan" } }],
      ["x.ai/ping", {}],
      ["x.ai/odd", {}],
      ["x.ai/null-id", { a: 1 }],
    ]);
  });

  it("hands requests to onRequest with their id", async () => {
    const { client, transport } = await connected();
    const requests: [number | string, string, JsonObject][] = [];
    client.onRequest = (id, method, params) => requests.push([id, method, params]);
    transport.deliver(
      { jsonrpc: "2.0", id: "permission-1", method: "session/request_permission", params: { options: [] } },
      { jsonrpc: "2.0", id: 0, method: "x.ai/ask_user_question" },
    );
    expect(requests).toEqual([
      ["permission-1", "session/request_permission", { options: [] }],
      [0, "x.ai/ask_user_question", {}],
    ]);
    expect(transport.sent).toEqual([]);
  });

  it("answers a request it has no handler for with method-not-found", async () => {
    const { transport } = await connected();
    transport.deliver({ jsonrpc: "2.0", id: 12, method: "fs/read_text_file", params: { path: "a" } });
    expect(transport.sent).toEqual([{ jsonrpc: "2.0", id: 12, error: { code: -32601, message: "Unsupported client method: fs/read_text_file" } }]);
  });

  it("passes stderr to onLog", async () => {
    const { client, transport } = await connected();
    const log = vi.fn();
    client.onLog = log;
    transport.writeStderr("warning: something\n");
    expect(log).toHaveBeenCalledWith("warning: something\n");
  });

  it("a reply from inside onRequest reaches the harness before the turn's response is read", async () => {
    // The fragment test of ACPClientTests, without a process: a request comes in while one is pending,
    // the client answers it and sends a notification, then the pending request completes.
    const { client, transport } = await connected();
    let streamed = "";
    client.onNotification = (method, params) => {
      expect(method).toBe("session/update");
      streamed += typeof params.text === "string" ? params.text : "";
    };
    client.onRequest = (id, method) => {
      expect(method).toBe("session/request_permission");
      client.respond(id, { outcome: "selected" });
      client.notify("session/cancel", { sessionId: "test-session" });
    };
    const prompt = client.request("session/prompt", { prompt: "hi" }, { timeout: 5 });
    const promptId = transport.lastId;
    transport.deliver(
      { jsonrpc: "2.0", method: "session/update", params: { text: "hello 🦊" } },
      { jsonrpc: "2.0", id: "permission-1", method: "session/request_permission", params: { options: [] } },
    );
    expect(transport.sent.slice(1)).toEqual([
      { jsonrpc: "2.0", id: "permission-1", result: { outcome: "selected" } },
      { jsonrpc: "2.0", method: "session/cancel", params: { sessionId: "test-session" } },
    ]);
    transport.deliver({ jsonrpc: "2.0", id: promptId, result: { stopReason: "cancelled" } });
    await expect(prompt).resolves.toEqual({ stopReason: "cancelled" });
    expect(streamed).toBe("hello 🦊");
  });
});

describe("AcpClient: timeouts and cancellation", () => {
  it("an unanswered request times out by its method, and the connection stays usable", async () => {
    vi.useFakeTimers();
    const { client, transport } = await connected();
    const unanswered = failure(client.request("unanswered", {}, { timeout: 0.05 }));
    await vi.advanceTimersByTimeAsync(49);
    expect(client.pendingCount).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    const error = await unanswered;
    expect(error.kind).toBe("timedOut");
    expect(error.message).toBe("Crok did not respond to unanswered in time.");
    expect(client.pendingCount).toBe(0);
    // A late answer is ignored; the next request goes through.
    transport.deliver({ jsonrpc: "2.0", id: 1, result: { late: true } });
    const ping = client.request("ping", {}, { timeout: 5 });
    transport.deliver({ jsonrpc: "2.0", id: transport.lastId, result: { pong: true } });
    await expect(ping).resolves.toEqual({ pong: true });
    expect(client.isRunning).toBe(true);
  });

  it("waits 30 seconds by default, and forever for a timeout of null", async () => {
    vi.useFakeTimers();
    const { client } = await connected();
    const byDefault = failure(client.request("initialize"));
    const forever = client.request("session/prompt", {}, { timeout: null });
    await vi.advanceTimersByTimeAsync(29_999);
    expect(client.pendingCount).toBe(2);
    await vi.advanceTimersByTimeAsync(1);
    expect((await byDefault).kind).toBe("timedOut");
    await vi.advanceTimersByTimeAsync(7 * 86_400_000);
    expect(client.pendingCount).toBe(1);
    client.stop();
    await expect(forever).rejects.toThrow("The Crok connection was closed.");
  });

  it("clamps a timeout to between zero and a day", async () => {
    vi.useFakeTimers();
    const { client } = await connected();
    const negative = failure(client.request("now", {}, { timeout: -5 }));
    await vi.advanceTimersByTimeAsync(0);
    expect((await negative).kind).toBe("timedOut");
    const huge = failure(client.request("day", {}, { timeout: 10 * 86_400 }));
    await vi.advanceTimersByTimeAsync(86_400_000);
    expect((await huge).kind).toBe("timedOut");
  });

  it("a cancelled wait fails locally and leaves the connection usable", async () => {
    const { client, transport } = await connected();
    const controller = new AbortController();
    const pending = failure(client.request("cancelled", {}, { timeout: null, signal: controller.signal }));
    const cancelledId = transport.lastId;
    controller.abort();
    const error = await pending;
    expect(error.kind).toBe("cancelled");
    expect(client.pendingCount).toBe(0);
    transport.deliver({ jsonrpc: "2.0", id: cancelledId, result: { late: true } });
    const ping = client.request("ping");
    transport.deliver({ jsonrpc: "2.0", id: transport.lastId, result: { pong: true } });
    await expect(ping).resolves.toEqual({ pong: true });
  });

  it("an already-cancelled signal sends nothing", async () => {
    const { client, transport } = await connected();
    const controller = new AbortController();
    controller.abort();
    expect((await failure(client.request("x", {}, { signal: controller.signal }))).kind).toBe("cancelled");
    expect(transport.sent).toEqual([]);
  });
});

describe("AcpClient: disconnects", () => {
  it("a harness that goes away fails every pending request with its reason, once", async () => {
    const { client, transport } = await connected();
    const reasons: string[] = [];
    client.onDisconnect = (reason) => reasons.push(reason);
    const a = failure(client.request("session/prompt", {}, { timeout: null }));
    const b = failure(client.request("session/list"));
    transport.closeWith("The Crok harness exited with code 9.");
    for (const error of [await a, await b]) {
      expect(error.kind).toBe("disconnected");
      expect(error.message).toBe("The Crok harness exited with code 9.");
    }
    expect(client.isRunning).toBe(false);
    expect(client.pendingCount).toBe(0);
    transport.closeWith("again");
    expect(reasons).toEqual(["The Crok harness exited with code 9."]);
    expect((await failure(client.request("ping"))).kind).toBe("notRunning");
  });

  it("nothing is delivered after a disconnect", async () => {
    const { client, transport } = await connected();
    const notifications = vi.fn();
    client.onNotification = notifications;
    transport.closeWith("gone");
    transport.deliver({ jsonrpc: "2.0", method: "session/update", params: {} }, { jsonrpc: "2.0", id: 3, method: "session/request_permission" });
    expect(notifications).not.toHaveBeenCalled();
    expect(transport.sent).toEqual([]);
  });

  it("stop closes the connection, fails what is pending, and stops the process once", async () => {
    const { client, transport } = await connected();
    const disconnect = vi.fn();
    client.onDisconnect = disconnect;
    const pending = failure(client.request("session/prompt", {}, { timeout: null }));
    client.stop();
    const error = await pending;
    expect(error.kind).toBe("disconnected");
    expect(error.message).toBe("The Crok connection was closed.");
    expect(transport.stops).toBe(1);
    client.stop();
    expect(transport.stops).toBe(1);
    // The process's own exit afterwards is not a second disconnect.
    transport.closeWith("exited");
    expect(disconnect).not.toHaveBeenCalled();
  });

  it("can be started again after it stops", async () => {
    const { client, transport } = await connected();
    client.stop();
    await client.start({ executable: "crok", cwd: "C:\\project" });
    const ping = client.request("ping");
    transport.deliver({ jsonrpc: "2.0", id: transport.lastId, result: {} });
    await expect(ping).resolves.toEqual({});
  });
});

describe("AcpError: how a remote error reads", () => {
  it("the harness's bare internal error points at the log", () => {
    const error = AcpError.remote({ code: -32603, message: "Internal error" });
    expect(error.message).toBe("Internal error. The cause is in the log: Help > Reveal Log File, or run `crok logs --errors`.");
    expect(error.kind).toBe("remote");
    expect(error.code).toBe(-32603);
    expect(AcpError.remote({ code: -32603, message: "INTERNAL ERROR" }).message).toContain("The cause is in the log");
  });

  it("an internal error with its cause in `data` reads as the cause", () => {
    expect(AcpError.remote({ code: -32603, message: "Internal error", data: "model not found" }).message).toBe("model not found");
    expect(AcpError.remote({ code: -32603, message: "Internal error", data: { message: "quota exceeded" } }).message).toBe("quota exceeded");
    expect(AcpError.remote({ code: -32603, message: "Internal error", data: { error: "e", details: "d" } }).message).toBe("e");
    expect(AcpError.remote({ code: -32603, message: "Internal error", data: { detail: "", details: "d" } }).message).toBe("d");
  });

  it("any other error keeps its message, with a cause after a colon", () => {
    expect(AcpError.remote({ code: -32000, message: "Auth required", data: "sign in first" }).message).toBe("Auth required: sign in first");
    expect(AcpError.remote({ code: -32000, message: "Same", data: "Same" }).message).toBe("Same");
    expect(AcpError.remote({ code: -32602, message: "Invalid params", data: { other: 1 } }).message).toBe("Invalid params");
  });

  it("a missing code is an internal error, and a missing message is said for it", () => {
    const error = AcpError.remote({});
    expect(error.code).toBe(-32603);
    expect(error.message).toBe("The Crok harness returned an error.");
    expect(AcpError.remote({ code: "7" as unknown as number, message: "m" }).code).toBe(-32603);
  });

  it("only a non-empty text or message counts as detail", () => {
    expect(AcpError.detail("")).toBeUndefined();
    expect(AcpError.detail(null)).toBeUndefined();
    expect(AcpError.detail(42)).toBeUndefined();
    expect(AcpError.detail({ message: 3, error: "x" })).toBe("x");
    expect(AcpError.detail("plain")).toBe("plain");
  });
});

describe("unwrapExtension (ExtensionResponse.unwrap)", () => {
  it("returns a bare object or an envelope's result", () => {
    expect(unwrapExtension({ skills: [] })).toEqual({ skills: [] });
    expect(unwrapExtension({ result: { skills: [1] } })).toEqual({ skills: [1] });
    expect(unwrapExtension({ result: "text", other: 1 })).toEqual({ result: "text", other: 1 });
    expect(unwrapExtension({ status: "ok", value: 1 })).toEqual({ status: "ok", value: 1 });
  });

  it("throws an error the runtime sent, as text or an object", () => {
    expect(() => unwrapExtension({ error: "Session is busy" })).toThrow("Session is busy");
    expect(() => unwrapExtension({ error: { message: "No such MCP" } })).toThrow("No such MCP");
    expect(() => unwrapExtension({ error: { code: 1 } })).toThrow("The runtime rejected the request.");
  });

  it("throws on a failing status, with its message or the status in words", () => {
    expect(() => unwrapExtension({ result: { status: "validation_error", message: "Name is required" } })).toThrow("Name is required");
    expect(() => unwrapExtension({ status: "not_found" })).toThrow("not found");
    for (const status of ["internal_error", "unsupported", "confirmation_required"]) {
      expect(() => unwrapExtension({ result: { status } })).toThrow(status.replaceAll("_", " "));
    }
  });
});

describe("LineDecoder: framing", () => {
  it("splits a stream into one message per line, across chunk boundaries", () => {
    const decoder = new LineDecoder();
    const wire = '{"jsonrpc":"2.0","method":"a"}\n{"jsonrpc":"2.0","id":1,"result":{"t":"hello 🦊"}}\n';
    const split = wire.indexOf("🦊") + 1;
    expect(decoder.push(wire.slice(0, 10))).toEqual([]);
    expect(decoder.push(wire.slice(10, split))).toEqual([{ jsonrpc: "2.0", method: "a" }]);
    expect(decoder.push(wire.slice(split))).toEqual([{ jsonrpc: "2.0", id: 1, result: { t: "hello 🦊" } }]);
    expect(decoder.finish()).toEqual([]);
  });

  it("ignores blank lines and the carriage return a Windows pipe can add", () => {
    const decoder = new LineDecoder();
    expect(decoder.push('\n  \r\n{"jsonrpc":"2.0","method":"a"}\r\n\t\n{"jsonrpc":"2.0","method":"b"}\n')).toEqual([
      { jsonrpc: "2.0", method: "a" },
      { jsonrpc: "2.0", method: "b" },
    ]);
  });

  it("delivers a last message that has no newline when the stream ends", () => {
    const decoder = new LineDecoder();
    expect(decoder.push('{"jsonrpc":"2.0","id":3,"result":{}}')).toEqual([]);
    expect(decoder.finish()).toEqual([{ jsonrpc: "2.0", id: 3, result: {} }]);
    expect(decoder.finish()).toEqual([]);
  });

  it("refuses malformed JSON and messages that are not JSON-RPC 2.0", () => {
    expect(() => new LineDecoder().push("not JSON\n")).toThrow("The Crok harness sent malformed JSON on its ACP output.");
    for (const line of ['{"jsonrpc":"1.0","id":1}', '{"id":1}', "[1,2]", "42", "null", '"2.0"']) {
      expect(() => LineDecoder.decode(line), line).toThrow("The Crok harness sent an invalid JSON-RPC message.");
    }
    expect(LineDecoder.decode("   ")).toBeNull();
  });

  it("refuses a message larger than 16 MB, whole or still arriving", () => {
    expect(LineDecoder.maximumFrameBytes).toBe(16 * 1024 * 1024);
    const decoder = new LineDecoder();
    expect(() => decoder.push("x".repeat(LineDecoder.maximumFrameBytes + 1))).toThrow("larger than 16 MB");
    expect(() => LineDecoder.decode("x".repeat(LineDecoder.maximumFrameBytes + 1))).toThrow("larger than 16 MB");
    // One just under the limit is still read.
    const padding = "a".repeat(LineDecoder.maximumFrameBytes - 64);
    const message = LineDecoder.decode(JSON.stringify({ jsonrpc: "2.0", method: "big", params: { padding } }));
    expect(message?.method).toBe("big");
  });
});

// ---- Through real pipes, as ACPClientTests and HarnessFixtureTests run on the Mac ----

const python = ["python3", "python"].find((name) => spawnSync(name, ["--version"]).status === 0);
const MOCK_GROK = resolve(__dirname, "../../../macOS/Tests/Fixtures/mock-grok.py");

/** A child-process transport like the main process's harness host: stdout decoded as UTF-8 by LineDecoder. */
class ChildTransport implements Transport {
  private child: ChildProcess | null = null;
  private decoder = new LineDecoder();
  private stderrTail = "";
  private closed = false;
  private messages?: (messages: RpcMessage[]) => void;
  private stderr?: (text: string) => void;
  private close?: (reason: string) => void;

  async start(options: HarnessLaunch): Promise<{ pid: number }> {
    const child = spawn(options.executable, options.args ?? [], { cwd: options.cwd, env: { ...process.env, ...options.env }, stdio: "pipe" });
    this.child = child;
    child.stdout!.setEncoding("utf8");
    child.stderr!.setEncoding("utf8");
    child.stdout!.on("data", (chunk: string) => {
      if (this.closed) return;
      try {
        const messages = this.decoder.push(chunk);
        if (messages.length) this.messages?.(messages);
      } catch (error) {
        this.finish(error instanceof Error ? error.message : String(error));
        child.kill();
      }
    });
    child.stderr!.on("data", (chunk: string) => {
      this.stderrTail = (this.stderrTail + chunk).slice(-4000);
      this.stderr?.(chunk);
    });
    child.stdin!.on("error", () => {});
    child.on("close", (code) => {
      if (this.closed) return;
      try {
        const rest = this.decoder.finish();
        if (rest.length) this.messages?.(rest);
      } catch {
        /* a cut-off last line */
      }
      this.finish(`The Crok harness exited with status ${code}.${this.stderrTail.trim() ? `\n${this.stderrTail.trim()}` : ""}`);
    });
    return { pid: child.pid ?? 0 };
  }
  send(message: RpcMessage): void {
    this.child?.stdin?.write(JSON.stringify(message) + "\n");
  }
  stop(): void {
    this.closed = true;
    this.child?.stdin?.end();
    this.child?.kill();
  }
  onMessages(listener: (messages: RpcMessage[]) => void): void {
    this.messages = listener;
  }
  onStderr(listener: (text: string) => void): void {
    this.stderr = listener;
  }
  onClose(listener: (reason: string) => void): void {
    this.close = listener;
  }
  private finish(reason: string): void {
    if (this.closed) return;
    this.closed = true;
    this.close?.(reason);
  }
}

const clients: AcpClient[] = [];
afterEach(() => {
  for (const client of clients.splice(0)) client.stop();
});

async function fixture(source: string): Promise<AcpClient> {
  const client = new AcpClient(new ChildTransport());
  clients.push(client);
  await client.start({ executable: python!, cwd: tmpdir(), args: ["-u", "-c", source] });
  return client;
}

// The Mac's process tests skip without python3 (XCTSkip); so do these.
describe.runIf(python)("AcpClient over a child process (ACPClientTests)", () => {
  it("reads frames split inside a UTF-8 character, notifications, server requests and client replies", async () => {
    const client = await fixture(String.raw`
import json, sys, time
request = json.loads(sys.stdin.readline())
messages = [
    {"jsonrpc": "2.0", "method": "session/update", "params": {"text": "hello 🦊"}},
    {"jsonrpc": "2.0", "id": "permission-1", "method": "session/request_permission", "params": {"options": []}},
]
wire = ("\n".join(json.dumps(message, ensure_ascii=False) for message in messages) + "\n").encode()
split = wire.index("🦊".encode()) + 2
sys.stdout.buffer.write(wire[:split]); sys.stdout.buffer.flush()
time.sleep(0.02)
sys.stdout.buffer.write(wire[split:]); sys.stdout.buffer.flush()
reply = json.loads(sys.stdin.readline())
notification = json.loads(sys.stdin.readline())
result = {"reply": reply["result"]["outcome"], "notification": notification["method"], "requestMethod": request["method"]}
print(json.dumps({"jsonrpc": "2.0", "id": request["id"], "result": result}), flush=True)
sys.stdin.read()
`);
    let streamed = "";
    client.onNotification = (method, params) => {
      expect(method).toBe("session/update");
      streamed += typeof params.text === "string" ? params.text : "";
    };
    client.onRequest = (id, method) => {
      expect(method).toBe("session/request_permission");
      expect(id).toBe("permission-1");
      client.respond(id, { outcome: "selected" });
      client.notify("session/cancel", { sessionId: "test-session" });
    };
    const result = await client.request("session/prompt", { prompt: "hi" }, { timeout: 5 });
    expect(result).toEqual({ reply: "selected", notification: "session/cancel", requestMethod: "session/prompt" });
    expect(streamed).toBe("hello 🦊");
  });

  it("a final response written just before exit is still read, then the exit is reported", async () => {
    const client = await fixture(String.raw`
import json, sys
request = json.loads(sys.stdin.readline())
sys.stderr.write("final diagnostic\n"); sys.stderr.flush()
print(json.dumps({"jsonrpc": "2.0", "id": request["id"], "result": {"done": True}}), flush=True)
sys.exit(7)
`);
    const disconnected = new Promise<string>((done) => (client.onDisconnect = done));
    await expect(client.request("test", {}, { timeout: 5 })).resolves.toEqual({ done: true });
    const reason = await disconnected;
    expect(reason).toContain("status 7");
    expect(reason).toContain("final diagnostic");
    expect(client.isRunning).toBe(false);
  });

  it("a process that dies fails its pending request (testProcessDeathFailsPendingRequest)", async () => {
    const client = await fixture(String.raw`
import sys
sys.stdin.readline()
sys.stderr.write("fixture crashed\n"); sys.stderr.flush()
sys.exit(9)
`);
    const error = await failure(client.request("session/prompt", {}, { timeout: 5 }));
    expect(error.kind).toBe("disconnected");
    expect(error.message).toContain("status 9");
    expect(error.message).toContain("fixture crashed");
    expect(client.isRunning).toBe(false);
  });

  it("a timeout and a cancellation leave the connection usable", async () => {
    const client = await fixture(String.raw`
import json, sys
for line in sys.stdin:
    request = json.loads(line)
    if request.get("method") == "ping":
        print(json.dumps({"jsonrpc": "2.0", "id": request["id"], "result": {"pong": True}}), flush=True)
`);
    const timedOut = await failure(client.request("unanswered", {}, { timeout: 0.05 }));
    expect(timedOut.kind).toBe("timedOut");
    expect(timedOut.message).toContain("unanswered");
    const controller = new AbortController();
    const cancelled = failure(client.request("cancelled", {}, { timeout: null, signal: controller.signal }));
    controller.abort();
    expect((await cancelled).kind).toBe("cancelled");
    await expect(client.request("ping", {}, { timeout: 5 })).resolves.toEqual({ pong: true });
  });

  it("a remote error keeps its code and data", async () => {
    const client = await fixture(String.raw`
import json, sys
request = json.loads(sys.stdin.readline())
print(json.dumps({"jsonrpc": "2.0", "id": request["id"], "error": {"code": -32000, "message": "Sign in required", "data": {"auth": True}}}), flush=True)
sys.stdin.read()
`);
    const error = await failure(client.request("initialize", {}, { timeout: 5 }));
    expect([error.kind, error.code, error.message, error.data]).toEqual(["remote", -32000, "Sign in required", { auth: true }]);
  });

  it("malformed output disconnects at once instead of waiting for the timeout", async () => {
    const client = await fixture(String.raw`
import sys
sys.stdin.readline()
print("not JSON", flush=True)
sys.stdin.read()
`);
    const started = Date.now();
    const error = await failure(client.request("initialize", {}, { timeout: 5 }));
    expect(error.kind).toBe("disconnected");
    expect(error.message).toContain("malformed JSON");
    expect(Date.now() - started).toBeLessThan(4_000);
  });
});

describe.runIf(python)("AcpClient with the offline harness fixture (HarnessFixtureTests)", () => {
  async function connect(): Promise<AcpClient> {
    const client = new AcpClient(new ChildTransport());
    clients.push(client);
    await client.start({ executable: python!, cwd: tmpdir(), args: [MOCK_GROK, "agent", "stdio"] });
    const initial = await client.request("initialize", { protocolVersion: 1 }, { timeout: 5 });
    expect((initial._meta as JsonObject | undefined)?.defaultAuthMethodId).toBe("xai.api_key");
    await client.request("authenticate", { methodId: "xai.api_key" }, { timeout: 5 });
    return client;
  }

  it("replays history, streams a turn, and selects a model through real pipes", async () => {
    const client = await connect();
    let messages: Message[] = [];
    client.onNotification = (method, params) => {
      const update = params.update;
      if (method === "session/update" && update && typeof update === "object") applyUpdate(update as JsonObject, messages);
    };
    const listing = await client.request("session/list", {}, { timeout: 5 });
    const history = (listing.sessions as JsonObject[])[0];
    expect(typeof history.sessionId).toBe("string");
    await client.request("session/load", { sessionId: history.sessionId as string, cwd: tmpdir(), mcpServers: [] }, { timeout: 5 });
    expect(messages.map((m) => m.kind)).toEqual(["user", "assistant"]);
    expect(messages[1].text).toContain("offline fixture history");

    messages = [];
    const session = await client.request("session/new", { cwd: tmpdir(), mcpServers: [] }, { timeout: 5 });
    const id = session.sessionId as string;
    await client.request("session/set_model", { sessionId: id, modelId: "fixture-grok-fast" }, { timeout: 5 });
    await client.request("session/set_mode", { sessionId: id, modeId: "plan" }, { timeout: 5 });
    const result = await client.request("session/prompt", { sessionId: id, prompt: [{ type: "text", text: "Preview the desktop." }] }, { timeout: 5 });
    expect(result.stopReason).toBe("end_turn");
    expect(messages.filter((m) => m.kind === "assistant")).toHaveLength(1);
    expect(messages[messages.length - 1].text).toContain("offline test fixture");
    const tool = messages.find((m) => m.kind === "tool");
    expect(tool?.status).toBe("completed");
    expect(tool?.detail).toContain("No commands were executed");
  });

  it("answers to a permission, a question, a plan and folder trust unblock the prompt", async () => {
    const client = await connect();
    const handled: string[] = [];
    client.onRequest = (id, method, params) => {
      handled.push(method);
      switch (method) {
        case "session/request_permission": {
          const options = (params.options as JsonObject[] | undefined) ?? [];
          expect(options.some((o) => o.optionId === "allow")).toBe(true);
          client.respond(id, { outcome: { outcome: "selected", optionId: "allow" } });
          break;
        }
        case "x.ai/ask_user_question":
          client.respond(id, { outcome: "accepted", answers: { "Which fixture should we explore?": ["Conversation"] } });
          break;
        case "x.ai/exit_plan_mode":
          expect(String(params.planContent)).toContain("Offline fixture plan");
          client.respond(id, { outcome: "approved" });
          break;
        case "x.ai/folder_trust/request":
          client.respond(id, { outcome: "reject" });
          break;
        default:
          throw new Error(`Unexpected method: ${method}`);
      }
    };
    const session = await client.request("session/new", { cwd: tmpdir(), mcpServers: [] }, { timeout: 5 });
    const result = await client.request(
      "session/prompt",
      { sessionId: session.sessionId as string, prompt: [{ type: "text", text: "fixture:permission fixture:question fixture:plan fixture:trust" }] },
      { timeout: 5 },
    );
    expect(result.stopReason).toBe("end_turn");
    expect(handled).toEqual(["session/request_permission", "x.ai/ask_user_question", "x.ai/exit_plan_mode", "x.ai/folder_trust/request"]);
  });

  it("cancelling releases a pending permission and the next turn runs", async () => {
    const client = await connect();
    const session = await client.request("session/new", { cwd: tmpdir(), mcpServers: [] }, { timeout: 5 });
    const id = session.sessionId as string;
    let permissionSeen = false;
    client.onRequest = (requestId, method) => {
      expect(method).toBe("session/request_permission");
      permissionSeen = true;
      client.notify("session/cancel", { sessionId: id });
      client.respond(requestId, { outcome: { outcome: "cancelled" } });
    };
    const cancelled = await client.request("session/prompt", { sessionId: id, prompt: [{ type: "text", text: "fixture:permission" }] }, { timeout: 5 });
    expect(permissionSeen).toBe(true);
    expect(cancelled.stopReason).toBe("cancelled");
    const next = await client.request("session/prompt", { sessionId: id, prompt: [{ type: "text", text: "Continue after stopping." }] }, { timeout: 5 });
    expect(next.stopReason).toBe("end_turn");
  });
});
