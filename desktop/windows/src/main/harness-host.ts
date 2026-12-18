// Runs harness processes for the renderer. Each `crok agent stdio` child writes newline-delimited
// JSON-RPC on stdout; this decodes it into messages and batches them per event-loop turn, so a reply
// streaming hundreds of chunks a second crosses the process boundary a few times, not hundreds.
import { spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { LineDecoder, type HarnessLaunch, type RpcMessage } from "../shared/acp-client";
import { launchCommand } from "./paths";

export interface HarnessEvents {
  messages(id: string, messages: RpcMessage[]): void;
  stderr(id: string, text: string): void;
  close(id: string, code: number | null, error?: string): void;
}

interface Entry { child: ChildProcess; decoder: LineDecoder; queue: RpcMessage[]; scheduled: boolean; closed: boolean; stderrTail: string }

/** Ends a process and its children: on Windows `taskkill /T`, as a harness's tools can outlive a plain kill. */
export function killTree(child: ChildProcess, platform: NodeJS.Platform = process.platform): void {
  if (child.exitCode !== null || child.signalCode !== null || !child.pid) return;
  if (platform === "win32") {
    try {
      const killer = spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" });
      killer.on("error", () => child.kill());
    } catch { child.kill(); }
    return;
  }
  child.kill("SIGTERM");
  setTimeout(() => { if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL"); }, 2000).unref();
}

export class HarnessHost {
  private entries = new Map<string, Entry>();

  constructor(private readonly events: HarnessEvents, private readonly nodePath: string = process.execPath,
              private readonly platform: NodeJS.Platform = process.platform) {}

  get count(): number { return this.entries.size; }

  start(launch: HarnessLaunch): { id: string; pid: number } {
    if (!launch.executable) throw new Error("No Crok harness was found. Install Crok, or set its path in Settings.");
    const id = randomUUID();
    const command = launchCommand(launch.executable, launch.args ?? ["agent", "stdio"], this.platform, this.nodePath, process.env);
    const env: NodeJS.ProcessEnv = { ...process.env, ...command.env, ...(launch.env ?? {}) };
    // A packaged Electron app must not make the harness think it is Electron.
    if (!command.env.ELECTRON_RUN_AS_NODE) delete env.ELECTRON_RUN_AS_NODE;
    const child = spawn(command.command, command.args, { cwd: launch.cwd || undefined, env, stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
    const entry: Entry = { child, decoder: new LineDecoder(), queue: [], scheduled: false, closed: false, stderrTail: "" };
    this.entries.set(id, entry);
    child.stdout!.setEncoding("utf8");
    child.stderr!.setEncoding("utf8");
    child.stdout!.on("data", (chunk: string) => {
      if (entry.closed) return;
      try {
        const messages = entry.decoder.push(chunk);
        if (messages.length) this.enqueue(id, entry, messages);
      } catch (error) {
        this.fail(id, entry, error instanceof Error ? error.message : String(error));
      }
    });
    child.stderr!.on("data", (chunk: string) => {
      entry.stderrTail = (entry.stderrTail + chunk).slice(-4000);
      this.events.stderr(id, chunk);
    });
    child.stdin!.on("error", () => { /* the process is gone; the exit handler reports it */ });
    child.on("error", (error) => this.fail(id, entry, `Could not start the Crok harness: ${error.message}`));
    child.on("close", (code) => {
      if (entry.closed) return;
      try {
        const rest = entry.decoder.finish();
        if (rest.length) this.enqueue(id, entry, rest);
      } catch { /* a cut-off last line */ }
      this.flush(id, entry);
      entry.closed = true;
      this.entries.delete(id);
      const tail = entry.stderrTail.trim().split("\n").slice(-3).join("\n");
      this.events.close(id, code, code === 0 ? undefined : tail || undefined);
    });
    return { id, pid: child.pid ?? 0 };
  }

  send(id: string, line: string): void {
    const entry = this.entries.get(id);
    if (!entry || entry.closed || !entry.child.stdin || entry.child.stdin.destroyed) return;
    entry.child.stdin.write(line.endsWith("\n") ? line : line + "\n");
  }

  stop(id: string): void {
    const entry = this.entries.get(id);
    if (!entry) return;
    entry.closed = true;
    this.entries.delete(id);
    try { entry.child.stdin?.end(); } catch { /* closed */ }
    killTree(entry.child, this.platform);
  }

  stopAll(): void {
    for (const id of [...this.entries.keys()]) this.stop(id);
  }

  private enqueue(id: string, entry: Entry, messages: RpcMessage[]): void {
    entry.queue.push(...messages);
    if (entry.scheduled) return;
    entry.scheduled = true;
    setImmediate(() => this.flush(id, entry));
  }

  private flush(id: string, entry: Entry): void {
    entry.scheduled = false;
    if (!entry.queue.length) return;
    const batch = entry.queue;
    entry.queue = [];
    this.events.messages(id, batch);
  }

  private fail(id: string, entry: Entry, reason: string): void {
    if (entry.closed) return;
    this.flush(id, entry);
    entry.closed = true;
    this.entries.delete(id);
    killTree(entry.child, this.platform);
    this.events.close(id, null, reason);
  }
}
