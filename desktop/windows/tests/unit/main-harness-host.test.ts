// The harness host against the offline ACP fixture (desktop/macOS/Tests/Fixtures/mock-grok.py), run with
// python as the packaged app runs a .py harness. Skipped only where no python is installed.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { RpcMessage } from "@shared/acp-client";
import { HarnessHost, type HarnessEvents } from "../../src/main/harness-host";

const FIXTURE = path.resolve(__dirname, "..", "..", "..", "macOS", "Tests", "Fixtures", "mock-grok.py");
const PYTHON = process.platform === "win32" ? "python" : "python3";
const hasPython = spawnSync(PYTHON, ["--version"]).status === 0;

interface Recorder extends HarnessEvents {
  received: RpcMessage[];
  batches: number;
  closed: Promise<{ code: number | null; error?: string }>;
  waitFor(predicate: (m: RpcMessage) => boolean, timeoutMs?: number): Promise<RpcMessage>;
}

function recorder(): Recorder {
  const received: RpcMessage[] = [];
  const waiters: Array<{ predicate: (m: RpcMessage) => boolean; resolve: (m: RpcMessage) => void }> = [];
  let onClose!: (value: { code: number | null; error?: string }) => void;
  const closed = new Promise<{ code: number | null; error?: string }>((resolve) => { onClose = resolve; });
  const rec: Recorder = {
    received, batches: 0, closed,
    messages(_id, messages) {
      rec.batches += 1;
      received.push(...messages);
      for (const message of messages) {
        for (const waiter of [...waiters]) if (waiter.predicate(message)) { waiters.splice(waiters.indexOf(waiter), 1); waiter.resolve(message); }
      }
    },
    stderr() { /* fixture logging */ },
    close(_id, code, error) { onClose({ code, error }); },
    waitFor(predicate, timeoutMs = 15_000) {
      const found = received.find(predicate);
      if (found) return Promise.resolve(found);
      return new Promise((resolve, reject) => {
        waiters.push({ predicate, resolve });
        setTimeout(() => reject(new Error("timed out waiting for a harness message")), timeoutMs).unref();
      });
    },
  };
  return rec;
}

const hosts: HarnessHost[] = [];
const homes: string[] = [];
const pids: number[] = [];

/** Whether a process is still running: signal 0 checks without sending anything. */
function running(pid: number): boolean {
  try { process.kill(pid, 0); return true; } catch { return false; }
}

afterEach(async () => {
  for (const host of hosts.splice(0)) host.stopAll();
  // Windows keeps a folder busy while a process runs in it, and taskkill ends the fixture a moment after
  // stopAll returns: wait for the started harnesses to exit (or 10 seconds) before removing their homes.
  const deadline = Date.now() + 10_000;
  for (const pid of pids.splice(0)) {
    while (running(pid) && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 50));
  }
  for (const home of homes.splice(0)) await fs.promises.rm(home, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
}, 20_000);

function start(events: Recorder) {
  const host = new HarnessHost(events);
  hosts.push(host);
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "crok-host-"));
  homes.push(home);
  const started = host.start({ executable: FIXTURE, args: ["agent", "stdio"], cwd: home, env: { CROK_HOME: path.join(home, ".crok"), CROK_DESKTOP_PYTHON: PYTHON } });
  if (started.pid) pids.push(started.pid);
  return { host, ...started, home };
}

const request = (id: number, method: string, params: Record<string, unknown>) => JSON.stringify({ jsonrpc: "2.0", id, method, params });

describe("HarnessHost", () => {
  it("refuses to start without a harness", () => {
    const host = new HarnessHost(recorder());
    expect(() => host.start({ executable: "", args: [], cwd: "", env: {} })).toThrow(/No Crok harness/);
  });

  it("reports a harness that cannot be started", async () => {
    const events = recorder();
    const host = new HarnessHost(events);
    hosts.push(host);
    host.start({ executable: path.join(os.tmpdir(), "definitely-not-crok-" + Date.now()), args: ["agent", "stdio"], cwd: "", env: {} });
    const result = await events.closed;
    expect(result.code === null || result.code !== 0).toBe(true);
  });

  it.runIf(hasPython)("initializes the fixture, opens a session and streams a prompt's reply", async () => {
    const events = recorder();
    const { host, id, pid, home } = start(events);
    expect(pid).toBeGreaterThan(0);
    expect(host.count).toBe(1);

    host.send(id, request(1, "initialize", { protocolVersion: 1, clientCapabilities: { fs: { readTextFile: false, writeTextFile: false } } }));
    const init = await events.waitFor((m) => "id" in m && m.id === 1);
    expect(init).toHaveProperty("result");

    // The fixture asks for authentication first, as crok does without saved credentials.
    host.send(id, request(4, "authenticate", { methodId: "xai.api_key" }));
    expect(await events.waitFor((m) => "id" in m && m.id === 4)).toHaveProperty("result");

    host.send(id, request(2, "session/new", { cwd: home, mcpServers: [] }));
    const created = await events.waitFor((m) => "id" in m && m.id === 2) as { result?: { sessionId?: string } };
    const session = created.result?.sessionId;
    expect(typeof session).toBe("string");

    host.send(id, request(3, "session/prompt", { sessionId: session, prompt: [{ type: "text", text: "hello from the unit test" }] }));
    const done = await events.waitFor((m) => "id" in m && m.id === 3, 30_000) as { result?: { stopReason?: string } };
    expect(done.result?.stopReason).toBe("end_turn");
    const updates = events.received.filter((m) => "method" in m && m.method === "session/update");
    expect(updates.length).toBeGreaterThan(0);
    // Updates are batched per event-loop turn, not delivered one message at a time.
    expect(events.batches).toBeLessThan(events.received.length);
  }, 60_000);

  it.runIf(hasPython)("stop ends the process and forgets it", async () => {
    const events = recorder();
    const { host, id } = start(events);
    host.send(id, request(1, "initialize", { protocolVersion: 1, clientCapabilities: {} }));
    await events.waitFor((m) => "id" in m && m.id === 1);
    host.stop(id);
    expect(host.count).toBe(0);
    // Sending to a stopped harness is a no-op, not a crash.
    expect(() => host.send(id, request(2, "session/new", {}))).not.toThrow();
  }, 30_000);
});
