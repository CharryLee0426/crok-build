// Check for Updates: `crok upgrade --json` events and the phases they lead to (macOS SoftwareUpdate.swift,
// SoftwareUpdateTests).
import { describe, expect, it } from "vitest";
import { installArguments, localRunningTaskIDs, nextPhase, parseUpdateEvent, phaseFromCheck, type UpdatePhase } from "@shared/update";

const CHECK_LINE = JSON.stringify({
  event: "check", current: "1.4.0", latest: "1.5.0", tag: "desktop-v1.5.0",
  page: "https://github.com/CharryLee0426/crok-build/releases/tag/desktop-v1.5.0",
  notes: "## Crok Desktop 1.5.0\n\nCheck for Updates.", updateAvailable: true, target: "app",
  asset: "Crok-Desktop-Setup-1.5.0-x64.exe", unavailable: null,
});
const withField = (patch: Record<string, unknown>) => JSON.stringify({ ...JSON.parse(CHECK_LINE), ...patch });

describe("parseUpdateEvent", () => {
  it("parses a check", () => {
    const event = parseUpdateEvent(CHECK_LINE);
    expect(event?.event).toBe("check");
    if (event?.event !== "check") return;
    expect(event.check).toMatchObject({ current: "1.4.0", latest: "1.5.0", updateAvailable: true, asset: "Crok-Desktop-Setup-1.5.0-x64.exe" });
    expect(event.check.unavailable, "null reads as absent").toBeUndefined();
    expect(event.check.page.endsWith("desktop-v1.5.0")).toBe(true);
    expect(event.check.notes).toContain("Check for Updates.");
  });

  it("refuses a check without versions and defaults the rest", () => {
    expect(parseUpdateEvent(JSON.stringify({ event: "check", latest: "1.5.0" }))).toBeNull();
    expect(parseUpdateEvent(JSON.stringify({ event: "check", current: "1.4.0" }))).toBeNull();
    const bare = parseUpdateEvent(JSON.stringify({ event: "check", current: "1", latest: "2", updateAvailable: "yes" }));
    expect(bare).toEqual({ event: "check", check: { current: "1", latest: "2", page: "", notes: undefined, updateAvailable: false, asset: undefined, unavailable: undefined } });
  });

  it("parses the install's events", () => {
    expect(parseUpdateEvent('{"event":"progress","bytes":1048576,"total":4194304}')).toEqual({ event: "progress", bytes: 1_048_576, total: 4_194_304 });
    expect(parseUpdateEvent('{"event":"progress","bytes":5,"total":null}')).toEqual({ event: "progress", bytes: 5, total: null });
    expect(parseUpdateEvent('{"event":"progress"}')).toEqual({ event: "progress", bytes: 0, total: null });
    expect(parseUpdateEvent('{"event":"status","phase":"verify","message":"Verifying the download…"}')).toEqual({ event: "status", phase: "verify", message: "Verifying the download…" });
    expect(parseUpdateEvent('{"event":"ready","version":"1.5.0"}')).toEqual({ event: "ready" });
    expect(parseUpdateEvent('{"event":"installed","version":"1.5.0","path":"C:\\\\Program Files\\\\Crok"}')).toEqual({ event: "installed", version: "1.5.0" });
    expect(parseUpdateEvent('{"event":"error","message":"boom"}')).toEqual({ event: "error", message: "boom" });
    expect(parseUpdateEvent('{"event":"error"}')).toEqual({ event: "error", message: "unknown error" });
  });

  it("ignores anything else", () => {
    for (const line of ["not json", "", "null", "42", "[1]", '{"event":"unknown"}', '{"no":"event"}', "noise before {\"event\":\"ready\"}"]) {
      expect(parseUpdateEvent(line), line).toBeNull();
    }
  });
});

describe("phaseFromCheck", () => {
  it("finds an update among noise", () => {
    const phase = phaseFromCheck(["noise", CHECK_LINE], 0, "");
    expect(phase.kind).toBe("available");
    if (phase.kind === "available") expect(phase.check.latest).toBe("1.5.0");
  });

  it("reports up to date, errors and crashes", () => {
    expect(phaseFromCheck([withField({ updateAvailable: false })], 0, "")).toEqual({ kind: "upToDate" });
    expect(phaseFromCheck(['{"event":"error","message":"no network"}'], 0, "")).toEqual({ kind: "failed", message: "no network" });
    expect(phaseFromCheck([], 2, "Error: boom\n")).toEqual({ kind: "failed", message: "Error: boom" });
    expect(phaseFromCheck([], 3, "  ")).toEqual({ kind: "failed", message: "crok upgrade exited with status 3" });
    expect(phaseFromCheck([], null, "")).toEqual({ kind: "failed", message: "crok upgrade exited with status null" });
    expect(phaseFromCheck(["garbage"], 0, "")).toEqual({ kind: "failed", message: "crok upgrade gave no answer" });
  });

  it("lets the last check or error win, whatever the exit status", () => {
    expect(phaseFromCheck(['{"event":"error","message":"first"}', CHECK_LINE], 1, "ignored").kind).toBe("available");
    expect(phaseFromCheck([CHECK_LINE, '{"event":"error","message":"later"}'], 0, "")).toEqual({ kind: "failed", message: "later" });
  });

  it("cannot install a release without a file for this computer", () => {
    // The Mac keeps such a check available but refuses Install; Windows shows why instead.
    expect(phaseFromCheck([withField({ unavailable: "releases carry no crok for windows arm64" })], 0, ""))
      .toEqual({ kind: "unavailable", message: "releases carry no crok for windows arm64" });
  });
});

describe("nextPhase", () => {
  const event = (line: string) => parseUpdateEvent(line)!;

  it("streams progress, then installing, then waits to quit", () => {
    let phase: UpdatePhase = { kind: "downloading", fraction: null };
    phase = nextPhase(phase, event('{"event":"status","phase":"download","message":"Downloading…"}'));
    expect(phase).toEqual({ kind: "downloading", fraction: null });
    phase = nextPhase(phase, event('{"event":"progress","bytes":50,"total":200}'));
    expect(phase).toEqual({ kind: "downloading", fraction: 0.25 });
    phase = nextPhase(phase, event('{"event":"status","phase":"verify","message":"Verifying the download…"}'));
    expect(phase).toEqual({ kind: "installing", message: "Verifying the download…" });
    phase = nextPhase(phase, event('{"event":"ready","version":"1.5.0"}'));
    expect(phase).toEqual({ kind: "waitingToQuit" });
    // The helper says it waits right after "ready"; that must not take Quit and Install away.
    phase = nextPhase(phase, event('{"event":"status","phase":"waiting","message":"Waiting for Crok Desktop to quit…"}'));
    expect(phase).toEqual({ kind: "waitingToQuit" });
    expect(nextPhase(phase, event('{"event":"installed","version":"1.5.0"}'))).toBe(phase);
  });

  it("clamps progress and has no fraction without a total", () => {
    const start: UpdatePhase = { kind: "downloading", fraction: null };
    expect(nextPhase(start, event('{"event":"progress","bytes":500,"total":200}'))).toEqual({ kind: "downloading", fraction: 1 });
    expect(nextPhase(start, event('{"event":"progress","bytes":5,"total":0}'))).toEqual({ kind: "downloading", fraction: null });
    expect(nextPhase(start, event('{"event":"progress","bytes":5}'))).toEqual({ kind: "downloading", fraction: null });
  });

  it("fails on an error and says it is up to date when a check finds nothing", () => {
    const busy: UpdatePhase = { kind: "installing", message: "x" };
    expect(nextPhase(busy, event('{"event":"error","message":"SHA256SUMS.txt is not signed by a crok release key"}')))
      .toEqual({ kind: "failed", message: "SHA256SUMS.txt is not signed by a crok release key" });
    expect(nextPhase(busy, event(withField({ updateAvailable: false })))).toEqual({ kind: "upToDate" });
    expect(nextPhase(busy, event(CHECK_LINE))).toBe(busy);
  });
});

describe("installArguments", () => {
  it("waits for this process and relaunches", () => {
    expect(installArguments(4242)).toEqual(["upgrade", "--json", "--wait-for-pid", "4242", "--relaunch"]);
  });
});

describe("localRunningTaskIDs", () => {
  it("counts tasks of this computer, not another computer's tasks", () => {
    const runs = {
      local: { isRunning: true },
      remote: { isRunning: true },
      idle: { isRunning: false },
      gone: { isRunning: true },
    };
    const tasks: Record<string, { remote?: unknown }> = {
      local: { remote: null },
      remote: { remote: { computer: "Office PC", deviceID: "d2", cwd: "/w/api" } },
      idle: { remote: null },
    };
    expect(localRunningTaskIDs(runs, (id) => tasks[id])).toEqual(["local", "gone"]);
  });
});
