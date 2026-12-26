// `/trace` exports: the main process runs `crok trace view <session folder> --format html` into a
// temporary file and hands its path to the renderer, which shows it in a webview. A long session
// can export for minutes; a newer export, closing the sheet or quitting stops the old one.
import { randomUUID } from "node:crypto";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { pathToFileURL } from "node:url";
import type { TraceExportRequest, TraceExportResult } from "../shared/ipc";
import { TRACE_EXPORT_TIMEOUT_MS, safeTraceName, traceErrorSummary, traceViewArguments } from "../shared/trace";

export interface TraceRunOptions { cwd?: string; signal: AbortSignal }
export interface TraceRunResult { code: number | null; stdout?: string; stderr: string }
export type TraceRunner = (args: string[], options: TraceRunOptions) => Promise<TraceRunResult>;

export interface TraceHostOptions {
  /** Runs the crok command line, as main.ts's runCli does; tests pass a fake. */
  run: TraceRunner;
  /** Where temporary pages are written; os.tmpdir()/CrokDesktopTraces by default. */
  directory?: string;
  timeoutMs?: number;
  token?: () => string;
  exists?: (file: string) => boolean;
  remove?: (file: string) => void;
}

/** The folder that holds temporary trace pages. */
export function traceExportDirectory(tmpdir: string = os.tmpdir()): string {
  return path.join(tmpdir, "CrokDesktopTraces");
}

function timeoutMessage(timeoutMs: number): string {
  const seconds = timeoutMs / 1000;
  return `crok trace view timed out after ${Number.isInteger(seconds) ? `${seconds} seconds` : `${timeoutMs} milliseconds`}.`;
}

interface ActiveExport { requestID: string; controller: AbortController; output: string; timedOut: boolean }

export class TraceHost {
  private active: ActiveExport | null = null;
  private readonly run: TraceRunner;
  private readonly directory: string;
  private readonly timeoutMs: number;
  private readonly token: () => string;
  private readonly exists: (file: string) => boolean;
  private readonly remove: (file: string) => void;

  constructor(options: TraceHostOptions) {
    this.run = options.run;
    this.directory = options.directory ?? traceExportDirectory();
    this.timeoutMs = options.timeoutMs ?? TRACE_EXPORT_TIMEOUT_MS;
    this.token = options.token ?? (() => randomUUID().slice(0, 8));
    this.exists = options.exists ?? ((file) => fs.existsSync(file));
    this.remove = options.remove ?? ((file) => { try { fs.rmSync(file, { force: true }); } catch { /* already gone */ } });
  }

  get exportDirectory(): string { return this.directory; }

  /** Stops the export in progress, optionally only when it belongs to `requestID`. */
  cancel(requestID?: string): void {
    const active = this.active;
    if (!active || (requestID !== undefined && active.requestID !== requestID)) return;
    this.active = null;
    active.controller.abort();
  }

  async export(request: TraceExportRequest): Promise<TraceExportResult> {
    this.cancel();
    fs.mkdirSync(this.directory, { recursive: true });
    const output = path.join(this.directory, `${safeTraceName(request.sessionID)}-${this.token()}.html`);
    const controller = new AbortController();
    const active: ActiveExport = { requestID: request.requestID, controller, output, timedOut: false };
    this.active = active;
    const timer = setTimeout(() => { active.timedOut = true; active.controller.abort(); }, this.timeoutMs);
    let keep = false;
    try {
      const result = await this.run(traceViewArguments(request.directory, output), { cwd: request.cwd, signal: controller.signal });
      if (this.active !== active) return { ok: false, cancelled: true };
      if (active.timedOut) return { ok: false, error: timeoutMessage(this.timeoutMs) };
      if (result.code === 0) {
        if (!this.exists(output)) return { ok: false, error: "crok trace view finished without writing the HTML report." };
        keep = true;
        return { ok: true, file: output, url: pathToFileURL(output).href };
      }
      return { ok: false, error: traceErrorSummary(result.code, result.stderr) };
    } catch (error) {
      if (this.active !== active) return { ok: false, cancelled: true };
      if (active.timedOut) return { ok: false, error: timeoutMessage(this.timeoutMs) };
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    } finally {
      clearTimeout(timer);
      if (this.active === active) this.active = null;
      if (!keep) this.remove(output);
    }
  }

  /** Deletes a temporary page this host wrote directly in its export folder; other paths are left alone. */
  discard(file: string): void {
    const root = path.resolve(this.directory);
    const resolved = path.resolve(file);
    const relative = path.relative(root, resolved);
    if (!relative || relative.startsWith("..") || path.isAbsolute(relative) || relative.includes(path.sep)) return;
    if (!relative.toLowerCase().endsWith(".html")) return;
    this.remove(resolved);
  }
}

/** Copies an exported page to where the user chose to save it. */
export async function copyTraceExport(source: string, destination: string): Promise<void> {
  await fs.promises.mkdir(path.dirname(destination), { recursive: true });
  await fs.promises.copyFile(source, destination);
}
