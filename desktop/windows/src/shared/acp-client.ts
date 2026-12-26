/**
 * A newline-delimited JSON-RPC 2.0 connection to `crok agent stdio`, the macOS app's ACPClient in
 * TypeScript. The process and its pipes belong to a `Transport`: the Electron main process in the
 * app (src/main/harness-host.ts, reached through the preload bridge), or a child process in the
 * component tests. Requests time out unless asked not to (a `session/prompt` runs as long as its
 * turn), and every pending request fails at once when the harness goes away.
 */

export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
export type JsonObject = Record<string, unknown>;

export interface RpcMessage {
  jsonrpc: "2.0";
  id?: number | string | null;
  method?: string;
  params?: unknown;
  result?: unknown;
  error?: { code?: number; message?: string; data?: unknown };
}

/** The process side of a connection. Lines are whole JSON-RPC messages, already parsed. */
export interface Transport {
  start(options: HarnessLaunch): Promise<{ pid: number }>;
  send(message: RpcMessage): void;
  stop(): void;
  onMessages(listener: (messages: RpcMessage[]) => void): void;
  onStderr(listener: (text: string) => void): void;
  /** The harness exited or its output broke; `reason` is what to tell the person. */
  onClose(listener: (reason: string) => void): void;
}

export interface HarnessLaunch {
  executable: string;
  cwd: string;
  args?: string[];
  env?: Record<string, string>;
}

export class AcpError extends Error {
  constructor(
    message: string,
    readonly kind: "notRunning" | "timedOut" | "disconnected" | "invalid" | "remote" | "cancelled",
    readonly code?: number,
    readonly data?: unknown,
  ) {
    super(message);
    this.name = "AcpError";
  }

  /** The readable part of an error's `data`: the text itself, or the message an object carries. */
  static detail(data: unknown): string | undefined {
    if (typeof data === "string") return data || undefined;
    if (!data || typeof data !== "object") return undefined;
    const object = data as Record<string, unknown>;
    for (const key of ["message", "error", "detail", "details"]) {
      const value = object[key];
      if (typeof value === "string" && value) return value;
    }
    return undefined;
  }

  /** A JSON-RPC error as the person reads it: the harness answers most failures with a bare "Internal error" and the cause in `data`. */
  static remote(error: { code?: number; message?: string; data?: unknown }): AcpError {
    const code = typeof error.code === "number" ? error.code : -32603;
    const message = error.message ?? "The Crok harness returned an error.";
    const generic = code === -32603 && message.toLowerCase() === "internal error";
    const detail = AcpError.detail(error.data);
    let text: string;
    if (!detail || detail === message) {
      text = generic ? `${message}. The cause is in the log: Help > Reveal Log File, or run \`crok logs --errors\`.` : message;
    } else {
      text = generic ? detail : `${message}: ${detail}`;
    }
    return new AcpError(text, "remote", code, error.data);
  }
}

interface Pending {
  resolve(value: JsonObject): void;
  reject(error: Error): void;
  timer?: ReturnType<typeof setTimeout>;
  method: string;
  started: number;
}

export interface RequestOptions {
  /** Seconds; `null` waits as long as it takes (a `session/prompt`). Default 30. */
  timeout?: number | null;
  signal?: AbortSignal;
}

/** The variables a helper harness (one that runs no task: catalogs, history import, panels) starts with. It must
 *  not run a remote-control bridge, or phones would see it as one more copy of Crok on this computer. */
export const HELPER_ENVIRONMENT: Record<string, string> = { CROK_REMOTE_BRIDGE: "0" };

export class AcpClient {
  /** A session hosted by a different process on this computer keeps its local id on disk. */
  localViewer?: { local: string; relay: string };
  onNotification?: (method: string, params: JsonObject) => void;
  onRequest?: (id: number | string, method: string, params: JsonObject) => void;
  onDisconnect?: (reason: string) => void;
  onLog?: (text: string) => void;

  private nextId = 0;
  private pending = new Map<string, Pending>();
  private running = false;
  private pid = 0;

  constructor(private readonly transport: Transport) {
    transport.onMessages((messages) => {
      for (const message of messages) this.receive(message);
    });
    transport.onStderr((text) => this.onLog?.(text));
    transport.onClose((reason) => this.disconnect(reason));
  }

  get isRunning(): boolean {
    return this.running;
  }

  get processId(): number {
    return this.pid;
  }

  async start(launch: HarnessLaunch): Promise<void> {
    const env = { CROK_DISABLE_AUTOUPDATER: "1", ...(launch.env ?? {}) };
    const { pid } = await this.transport.start({ ...launch, args: launch.args ?? ["agent", "stdio"], env });
    this.pid = pid;
    this.running = true;
  }

  request(method: string, params: JsonObject = {}, options: RequestOptions = {}): Promise<JsonObject> {
    if (!this.running) return Promise.reject(new AcpError("The Crok harness is not running.", "notRunning"));
    if (options.signal?.aborted) return Promise.reject(new AcpError("Cancelled", "cancelled"));
    this.nextId += 1;
    const id = this.nextId;
    const key = String(id);
    const timeout = options.timeout === undefined ? 30 : options.timeout;
    return new Promise<JsonObject>((resolve, reject) => {
      const entry: Pending = { resolve, reject, method, started: Date.now() };
      if (timeout !== null) {
        const ms = Math.max(0, Math.min(timeout, 86_400)) * 1000;
        entry.timer = setTimeout(() => this.complete(key, new AcpError(`Crok did not respond to ${method} in time.`, "timedOut")), ms);
      }
      options.signal?.addEventListener("abort", () => this.complete(key, new AcpError("Cancelled", "cancelled")), { once: true });
      this.pending.set(key, entry);
      try {
        this.transport.send({ jsonrpc: "2.0", id, method, params: this.viewerParams(params) });
      } catch (error) {
        this.complete(key, error instanceof Error ? error : new Error(String(error)));
      }
    });
  }

  private viewerParams(params: JsonObject): JsonObject {
    const viewer = this.localViewer;
    return viewer && params.sessionId === viewer.local ? { ...params, sessionId: viewer.relay } : params;
  }

  notify(method: string, params: JsonObject = {}): void {
    this.send({ jsonrpc: "2.0", method, params: this.viewerParams(params) });
  }

  respond(id: number | string, result: JsonObject): void {
    this.send({ jsonrpc: "2.0", id, result });
  }

  respondError(id: number | string, code: number, message: string): void {
    this.send({ jsonrpc: "2.0", id, error: { code, message } });
  }

  stop(): void {
    const wasRunning = this.running;
    this.running = false;
    this.failPending(new AcpError("The Crok connection was closed.", "disconnected"));
    if (wasRunning) this.transport.stop();
  }

  get pendingCount(): number {
    return this.pending.size;
  }

  private send(message: RpcMessage): void {
    if (!this.running) throw new AcpError("The Crok harness is not running.", "notRunning");
    this.transport.send(message);
  }

  private receive(message: RpcMessage): void {
    if (!this.running) return;
    if (typeof message.method === "string") {
      let params = (message.params && typeof message.params === "object" ? message.params : {}) as JsonObject;
      const viewer = this.localViewer;
      if (viewer && params.sessionId === viewer.relay) params = { ...params, sessionId: viewer.local };
      if (message.id !== undefined && message.id !== null) {
        if (this.onRequest) this.onRequest(message.id, message.method, params);
        else this.respondError(message.id, -32601, `Unsupported client method: ${message.method}`);
      } else {
        this.onNotification?.(message.method, params);
      }
      return;
    }
    if (message.id === undefined || message.id === null) return;
    const key = String(message.id);
    if (message.error && typeof message.error === "object") {
      this.complete(key, AcpError.remote(message.error));
    } else if (message.result && typeof message.result === "object" && !Array.isArray(message.result)) {
      this.complete(key, undefined, message.result as JsonObject);
    } else if (message.result === null || message.result === undefined) {
      this.complete(key, undefined, {});
    } else {
      this.complete(key, new AcpError("The Crok harness returned an invalid ACP result.", "invalid"));
    }
  }

  private complete(key: string, error?: Error, result?: JsonObject): void {
    const entry = this.pending.get(key);
    if (!entry) return;
    this.pending.delete(key);
    if (entry.timer) clearTimeout(entry.timer);
    if (error) entry.reject(error);
    else entry.resolve(result ?? {});
  }

  private failPending(error: Error): void {
    const entries = [...this.pending.values()];
    this.pending.clear();
    for (const entry of entries) {
      if (entry.timer) clearTimeout(entry.timer);
      entry.reject(error);
    }
  }

  private disconnect(reason: string): void {
    if (!this.running) return;
    this.running = false;
    this.failPending(new AcpError(reason, "disconnected"));
    this.onDisconnect?.(reason);
  }
}

/** ACP extensions answer with bare objects and with `ExtMethodResult` envelopes; this returns the result or throws its error. */
export function unwrapExtension(value: JsonObject): JsonObject {
  if (typeof value.error === "string") throw new Error(value.error);
  if (value.error && typeof value.error === "object") {
    const message = (value.error as JsonObject).message;
    throw new Error(typeof message === "string" ? message : "The runtime rejected the request.");
  }
  const result = (value.result && typeof value.result === "object" ? value.result : value) as JsonObject;
  const status = result.status;
  if (typeof status === "string" && ["validation_error", "internal_error", "not_found", "unsupported", "confirmation_required"].includes(status)) {
    throw new Error(typeof result.message === "string" ? result.message : status.replaceAll("_", " "));
  }
  return result;
}

/**
 * Splits a byte stream into JSON-RPC messages, the way the Mac's reader does: one message per line,
 * blank lines (and a `\r` before the newline, which Windows pipes can add) ignored, and no line
 * larger than 16 MB. Used by the main process and the tests' child-process transport.
 */
export class LineDecoder {
  static readonly maximumFrameBytes = 16 * 1024 * 1024;
  private buffer = "";

  push(chunk: string): RpcMessage[] {
    this.buffer += chunk;
    const messages: RpcMessage[] = [];
    let newline = this.buffer.indexOf("\n");
    while (newline >= 0) {
      const line = this.buffer.slice(0, newline);
      this.buffer = this.buffer.slice(newline + 1);
      const message = LineDecoder.decode(line);
      if (message) messages.push(message);
      newline = this.buffer.indexOf("\n");
    }
    if (this.buffer.length > LineDecoder.maximumFrameBytes) {
      throw new Error("The Crok harness sent an ACP message larger than 16 MB.");
    }
    return messages;
  }

  /** What is left when the stream ends. */
  finish(): RpcMessage[] {
    const rest = this.buffer;
    this.buffer = "";
    const message = LineDecoder.decode(rest);
    return message ? [message] : [];
  }

  static decode(line: string): RpcMessage | null {
    if (!line.trim()) return null;
    if (line.length > LineDecoder.maximumFrameBytes) throw new Error("The Crok harness sent an ACP message larger than 16 MB.");
    let value: unknown;
    try {
      value = JSON.parse(line);
    } catch {
      throw new Error("The Crok harness sent malformed JSON on its ACP output.");
    }
    if (!value || typeof value !== "object" || (value as RpcMessage).jsonrpc !== "2.0") {
      throw new Error("The Crok harness sent an invalid JSON-RPC message.");
    }
    return value as RpcMessage;
  }
}
