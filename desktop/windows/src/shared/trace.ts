// `/trace`: the desktop exports a task's trace with `crok trace view --format html` and shows
// the self-contained report. The main process runs the export; the renderer shows the page.

/** A long session's export can take minutes (the macOS TraceExport timeout). */
export const TRACE_EXPORT_TIMEOUT_MS = 180_000;

/** `crok trace view <session directory> --format html -o <file>`. */
export function traceViewArguments(source: string, output: string): string[] {
  return ["trace", "view", source, "--format", "html", "-o", output];
}

/** A session id as a file-name stem: letters, digits, `-` and `_` stay; anything else becomes `_`. */
export function safeTraceName(sessionID: string, limit = 120): string {
  const kept: string[] = [];
  for (const character of Array.from(sessionID).slice(0, limit)) kept.push(/^[\p{L}\p{N}_-]$/u.test(character) ? character : "_");
  return kept.join("") || "trace";
}

/** The last meaningful lines of the CLI's error output, for the failure view. */
export function traceErrorSummary(status: number | null, stderr: string): string {
  const lines = stderr.split(/\r\n|\r|\n/).map((line) => line.trim()).filter((line) => line.length > 0 && !line.startsWith("Trace saved to"));
  if (!lines.length) return `crok trace view exited with status ${status ?? "unknown"}.`;
  return lines.slice(-6).join("\n");
}

/** A `file:` URL for a local HTML export, as the trace webview takes it. */
export function traceFileURL(file: string): string {
  const parts = file.replace(/\\/g, "/").split("/");
  const absolute = !parts[0];
  const encoded = parts.map((part, index) => (index === 0 && /^[A-Za-z]:$/.test(part) ? part : encodeURIComponent(part))).join("/");
  return `file://${absolute ? "" : "/"}${encoded}`;
}
