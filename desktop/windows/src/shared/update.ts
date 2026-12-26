// Check for Updates: the bundled `crok upgrade --json` finds the latest release, downloads the Windows
// installer, checks it against the release signature and runs it once Crok Desktop has quit. One JSON
// object per line, as SoftwareUpdate.swift reads them.

export interface UpdateCheck {
  current: string;
  latest: string;
  page: string;
  notes?: string;
  updateAvailable: boolean;
  asset?: string;
  unavailable?: string;
}

export type UpdateEvent =
  | { event: "check"; check: UpdateCheck }
  | { event: "progress"; bytes: number; total: number | null }
  | { event: "status"; phase: string; message: string }
  | { event: "ready" }
  | { event: "installed"; version: string }
  | { event: "error"; message: string };

export function parseUpdateEvent(line: string): UpdateEvent | null {
  let object: Record<string, unknown>;
  try { object = JSON.parse(line); } catch { return null; }
  if (!object || typeof object !== "object") return null;
  const s = (k: string) => (typeof object[k] === "string" ? (object[k] as string) : undefined);
  const n = (k: string) => (typeof object[k] === "number" ? (object[k] as number) : undefined);
  switch (object.event) {
    case "check": {
      const current = s("current"), latest = s("latest");
      if (!current || !latest) return null;
      return { event: "check", check: { current, latest, page: s("page") ?? "", notes: s("notes"), updateAvailable: object.updateAvailable === true, asset: s("asset"), unavailable: s("unavailable") } };
    }
    case "progress": return { event: "progress", bytes: n("bytes") ?? 0, total: n("total") ?? null };
    case "status": return { event: "status", phase: s("phase") ?? "", message: s("message") ?? "" };
    case "ready": return { event: "ready" };
    case "installed": return { event: "installed", version: s("version") ?? "" };
    case "error": return { event: "error", message: s("message") ?? "unknown error" };
    default: return null;
  }
}

export type UpdatePhase =
  | { kind: "idle" } | { kind: "checking" } | { kind: "upToDate" } | { kind: "available"; check: UpdateCheck }
  | { kind: "downloading"; fraction: number | null } | { kind: "installing"; message: string } | { kind: "waitingToQuit" }
  | { kind: "failed"; message: string } | { kind: "unavailable"; message: string };

/** The phase a check's output leaves: the last `check` or `error` event wins. */
export function phaseFromCheck(lines: string[], code: number | null, stderr: string): UpdatePhase {
  let seen: UpdatePhase | null = null;
  for (const line of lines) {
    const event = parseUpdateEvent(line);
    if (event?.event === "check") seen = event.check.unavailable ? { kind: "unavailable", message: event.check.unavailable } : event.check.updateAvailable ? { kind: "available", check: event.check } : { kind: "upToDate" };
    if (event?.event === "error") seen = { kind: "failed", message: event.message };
  }
  if (seen) return seen;
  if (code !== 0) return { kind: "failed", message: stderr.trim() || `crok upgrade exited with status ${code}` };
  return { kind: "failed", message: "crok upgrade gave no answer" };
}

/** The phase after one line of an install. */
export function nextPhase(current: UpdatePhase, event: UpdateEvent): UpdatePhase {
  switch (event.event) {
    case "check": return event.check.updateAvailable ? current : { kind: "upToDate" };
    case "progress": return { kind: "downloading", fraction: event.total && event.total > 0 ? Math.min(1, event.bytes / event.total) : null };
    case "status":
      if (current.kind === "waitingToQuit") return current;
      return event.phase === "download" ? { kind: "downloading", fraction: null } : { kind: "installing", message: event.message };
    case "ready": return { kind: "waitingToQuit" };
    case "installed": return current;
    case "error": return { kind: "failed", message: event.message };
  }
}

/** The installer arguments `crok upgrade` passes on: `--wait-for-pid <pid> --relaunch`. */
export function installArguments(pid: number): string[] {
  return ["upgrade", "--json", "--wait-for-pid", String(pid), "--relaunch"];
}

/** IDs of tasks on this computer that are working now. A task of another computer keeps working there. */
export function localRunningTaskIDs(
  runs: Record<string, { isRunning: boolean } | undefined>,
  taskFor: (id: string) => { remote?: unknown } | null | undefined,
): string[] {
  return Object.entries(runs).filter(([id, run]) => run?.isRunning === true && !taskFor(id)?.remote).map(([id]) => id);
}
