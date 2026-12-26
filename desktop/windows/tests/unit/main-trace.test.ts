// The main process's `/trace` exporter: running `crok trace view --format html` into a temporary
// page, stopping superseded exports, enforcing the timeout, cleaning up failures and discarding
// temporary pages (macOS TraceExport and SessionFeatures.loadTrace).
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { TraceHost, copyTraceExport, traceExportDirectory, type TraceRunOptions, type TraceRunner } from "../../src/main/trace";
import { traceViewArguments } from "@shared/trace";

let root: string;
let exportsDir: string;
let sessionDir: string;
beforeEach(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "crok-trace-")));
  exportsDir = path.join(root, "exports");
  sessionDir = path.join(root, "sessions", "%2Fwork%2Fproject", "session-1");
  fs.mkdirSync(sessionDir, { recursive: true });
});
afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); });

const request = (requestID = "request-1", sessionID = "session-1") => ({ requestID, directory: sessionDir, sessionID, cwd: path.join(root, "project") });
const outputOf = (args: string[]) => args[args.length - 1]!;

describe("TraceHost exports", () => {
  it("writes the page in its export folder and returns its path and URL", async () => {
    let seen: { args: string[]; options: TraceRunOptions } | null = null;
    const host = new TraceHost({
      directory: exportsDir, token: () => "abc12345",
      run: async (args, options) => {
        seen = { args, options };
        fs.writeFileSync(outputOf(args), "<html>trace</html>");
        return { code: 0, stderr: `Trace saved to ${outputOf(args)}\n` };
      },
    });
    const result = await host.export(request("request-1", "../../evil id"));
    const output = path.join(exportsDir, "______evil_id-abc12345.html");
    expect(seen!.args).toEqual(traceViewArguments(sessionDir, output));
    expect(seen!.options.cwd).toBe(path.join(root, "project"));
    expect(seen!.options.signal.aborted).toBe(false);
    expect(result).toEqual({ ok: true, file: output, url: pathToFileURL(output).href });
    expect(fs.readFileSync(output, "utf8")).toBe("<html>trace</html>");
    expect(host.exportDirectory).toBe(exportsDir);
  });

  it("removes a partial page and reports the CLI's last error lines", async () => {
    const host = new TraceHost({
      directory: exportsDir, token: () => "failed",
      run: async (args) => {
        const output = outputOf(args);
        fs.writeFileSync(output, "<html>partial");
        return { code: 1, stderr: "\nError: could not parse events.jsonl\n  caused by: parse\nTrace saved to /x\n" };
      },
    });
    const result = await host.export(request());
    expect(result).toEqual({ ok: false, error: "Error: could not parse events.jsonl\ncaused by: parse" });
    expect(fs.existsSync(path.join(exportsDir, "session-1-failed.html"))).toBe(false);
  });

  it("reports an error when the CLI exits cleanly without a report", async () => {
    const host = new TraceHost({ directory: exportsDir, token: () => "missing", run: async () => ({ code: 0, stderr: "" }) });
    const result = await host.export(request());
    expect(result).toEqual({ ok: false, error: "crok trace view finished without writing the HTML report." });
  });

  it("turns a runner exception into the failure message", async () => {
    const host = new TraceHost({ directory: exportsDir, token: () => "throw", run: async () => { throw new Error("spawn failed"); } });
    expect(await host.export(request())).toEqual({ ok: false, error: "spawn failed" });
  });
});

describe("TraceHost stops old exports", () => {
  it("aborts the previous export when a new one starts and keeps the newest page", async () => {
    const tokens = ["first", "second"];
    let given = 0;
    let calls = 0;
    const signals: AbortSignal[] = [];
    const run: TraceRunner = (args, options) => new Promise((resolve) => {
      const call = calls++;
      signals.push(options.signal);
      const output = outputOf(args);
      if (call === 0) {
        options.signal.addEventListener("abort", () => { fs.writeFileSync(output, "partial first"); resolve({ code: null, stderr: "" }); });
      } else {
        fs.writeFileSync(output, "second");
        resolve({ code: 0, stderr: "" });
      }
    });
    const host = new TraceHost({ directory: exportsDir, token: () => tokens[given++]!, run });
    const first = host.export(request("first"));
    const second = host.export(request("second"));
    const [firstResult, secondResult] = await Promise.all([first, second]);
    expect(signals[0]!.aborted).toBe(true);
    expect(signals[1]!.aborted).toBe(false);
    expect(firstResult).toEqual({ ok: false, cancelled: true });
    expect(secondResult).toEqual({ ok: true, file: path.join(exportsDir, "session-1-second.html"), url: pathToFileURL(path.join(exportsDir, "session-1-second.html")).href });
    expect(fs.existsSync(path.join(exportsDir, "session-1-first.html"))).toBe(false);
    expect(fs.readFileSync(path.join(exportsDir, "session-1-second.html"), "utf8")).toBe("second");
  });

  it("cancels only the matching request and removes its page", async () => {
    let signal!: AbortSignal;
    const host = new TraceHost({
      directory: exportsDir, token: () => "cancelled",
      run: (args, options) => new Promise((resolve) => {
        signal = options.signal;
        options.signal.addEventListener("abort", () => { fs.writeFileSync(outputOf(args), "partial"); resolve({ code: null, stderr: "" }); });
      }),
    });
    const pending = host.export(request("mine"));
    host.cancel("someone-else");
    expect(signal.aborted).toBe(false);
    host.cancel("mine");
    expect(signal.aborted).toBe(true);
    expect(await pending).toEqual({ ok: false, cancelled: true });
    expect(fs.existsSync(path.join(exportsDir, "session-1-cancelled.html"))).toBe(false);
  });

  it("stops an export that exceeds its timeout", async () => {
    let aborted = false;
    const host = new TraceHost({
      directory: exportsDir, token: () => "slow", timeoutMs: 25,
      run: (args, options) => new Promise((resolve) => {
        options.signal.addEventListener("abort", () => { aborted = true; fs.writeFileSync(outputOf(args), "partial"); resolve({ code: null, stderr: "" }); });
      }),
    });
    const result = await host.export(request());
    expect(aborted).toBe(true);
    expect(result).toEqual({ ok: false, error: "crok trace view timed out after 25 milliseconds." });
    expect(fs.existsSync(path.join(exportsDir, "session-1-slow.html"))).toBe(false);
  });

  it("lets the export after a failed one succeed", async () => {
    let call = 0;
    const host = new TraceHost({
      directory: exportsDir, token: () => `try-${++call}`,
      run: async (args) => {
        if (call === 1) return { code: 1, stderr: "Error: bad input" };
        fs.writeFileSync(outputOf(args), "ok");
        return { code: 0, stderr: "" };
      },
    });
    expect((await host.export(request())).ok).toBe(false);
    const result = await host.export(request());
    expect(result.ok).toBe(true);
  });
});

describe("temporary trace pages", () => {
  it("discards pages directly in its folder and leaves other files alone", () => {
    fs.mkdirSync(path.join(exportsDir, "nested"), { recursive: true });
    const page = path.join(exportsDir, "page.html");
    const nested = path.join(exportsDir, "nested", "page.html");
    const notHtml = path.join(exportsDir, "notes.txt");
    const outside = path.join(root, "outside.html");
    for (const file of [page, nested, notHtml, outside]) fs.writeFileSync(file, "x");
    const host = new TraceHost({ directory: exportsDir, run: async () => ({ code: 0, stderr: "" }) });
    host.discard(page);
    host.discard(nested);
    host.discard(notHtml);
    host.discard(outside);
    host.discard(exportsDir);
    host.discard(path.join(exportsDir, "..", "outside.html"));
    host.discard(path.join(exportsDir, "missing.html"));
    expect(fs.existsSync(page)).toBe(false);
    expect(fs.existsSync(nested)).toBe(true);
    expect(fs.existsSync(notHtml)).toBe(true);
    expect(fs.existsSync(outside)).toBe(true);
    expect(fs.existsSync(exportsDir)).toBe(true);
  });

  it("defaults to CrokDesktopTraces in the temporary folder", () => {
    expect(traceExportDirectory("C:\\Temp")).toBe(path.join("C:\\Temp", "CrokDesktopTraces"));
  });

  it("copies an export of any size to the chosen destination, creating folders", async () => {
    const source = path.join(exportsDir, "big.html");
    fs.mkdirSync(exportsDir, { recursive: true });
    const content = "<html>" + "x".repeat(2_500_000) + "</html>";
    fs.writeFileSync(source, content);
    const destination = path.join(root, "saved", "nested", "trace.html");
    await copyTraceExport(source, destination);
    expect(fs.statSync(destination).size).toBeGreaterThan(2_000_000);
    expect(fs.readFileSync(destination, "utf8")).toBe(content);
  });
});
