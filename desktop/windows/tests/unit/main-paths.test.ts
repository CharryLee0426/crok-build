// The main process's file locations: the harness executable (macOS DesktopPaths.findHarness), crok's
// home, a session's folder (GrokPaths.sessionDirectory; AdvancedCommandTests and OverviewCardTests).
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  crokHome, encodeCwd, exeName, launchCommand, locateHarness, sessionDirectory, stateLocation, transcriptFile, writeFileAtomic,
  type LocateInput,
} from "../../src/main/paths";
import { costFromUsageFile, costHeadline, mayUndercount } from "@shared/overview";

let root: string;
beforeEach(() => { root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "crok-paths-"))); });
afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); });

describe("locating the harness", () => {
  const base = (executables: string[], overrides: Partial<LocateInput> = {}): LocateInput => ({
    env: {}, platform: "linux", cwd: "/work", home: "/home/me", isExecutable: (file) => executables.includes(file), ...overrides,
  });

  it("prefers the environment override without checking it", () => {
    expect(locateHarness(base([], { env: { CROK_DESKTOP_HARNESS: "/fixtures/mock-grok.py" } })))
      .toEqual({ path: "/fixtures/mock-grok.py", source: "environment" });
  });

  it("then the settings, the bundled copy, a build, the install folders and PATH, in that order", () => {
    const everything = [
      "/settings/crok", "/app/resources/crok/crok", "/project/target/release/xai-grok-pager", "/project/target/debug/xai-grok-pager",
      "/build/target/release/xai-grok-pager", "/work/target/debug/xai-grok-pager", "/home/me/.local/bin/crok", "/home/me/.crok/bin/crok",
      "/usr/local/bin/crok", "/usr/bin/crok", "/opt/bin/crok",
    ];
    const input = (available: string[]) => base(available, {
      settingsPath: "/settings/crok", resourcesPath: "/app/resources", projectPath: "/project", env: { CROK_BUILD_ROOT: "/build", PATH: "/opt/bin:/usr/bin" },
    });
    const order: string[] = [];
    let available = [...everything];
    for (;;) {
      const found = locateHarness(input(available));
      if (found.source === "none") break;
      order.push(`${found.source} ${found.path}`);
      available = available.filter((file) => file !== found.path);
    }
    expect(order).toEqual([
      "settings /settings/crok",
      "bundled /app/resources/crok/crok",
      "build /project/target/release/xai-grok-pager",
      "build /project/target/debug/xai-grok-pager",
      "build /build/target/release/xai-grok-pager",
      "build /work/target/debug/xai-grok-pager",
      "path /home/me/.local/bin/crok",
      "path /home/me/.crok/bin/crok",
      "path /usr/local/bin/crok",
      "path /usr/bin/crok",
      "path /opt/bin/crok",
    ]);
  });

  it("finds nothing when nothing is executable", () => {
    expect(locateHarness(base([], { env: { PATH: "/a:/b" }, settingsPath: "/settings/crok" }))).toEqual({ path: "", source: "none" });
    expect(locateHarness(base([], { env: { CROK_DESKTOP_HARNESS: "" } })).source, "an empty override is no override").toBe("none");
  });

  it("uses Windows names, folders and PATH rules on Windows", () => {
    const win = (available: string[], env: NodeJS.ProcessEnv = {}): LocateInput => ({
      env, platform: "win32", cwd: "C:\\work", home: "C:\\Users\\me", isExecutable: (file) => available.includes(file),
    });
    expect(locateHarness({ ...win(["C:\\app\\resources\\crok\\crok.exe"]), resourcesPath: "C:\\app\\resources" }))
      .toEqual({ path: "C:\\app\\resources\\crok\\crok.exe", source: "bundled" });
    expect(locateHarness(win(["C:\\work\\target\\release\\xai-grok-pager.exe"])).source).toBe("build");
    expect(locateHarness(win(["C:\\Users\\me\\AppData\\Local\\Programs\\crok\\crok.exe"])).path, "LOCALAPPDATA defaults under the home")
      .toBe("C:\\Users\\me\\AppData\\Local\\Programs\\crok\\crok.exe");
    expect(locateHarness(win(["D:\\Local\\Programs\\crok\\crok.exe"], { LOCALAPPDATA: "D:\\Local" })).path).toBe("D:\\Local\\Programs\\crok\\crok.exe");
    expect(locateHarness(win(["C:\\Tools\\crok.cmd"], { Path: "\"C:\\Tools\";C:\\Other" })), "quoted PATH entries and `Path` casing")
      .toEqual({ path: "C:\\Tools\\crok.cmd", source: "path" });
    expect(exeName("crok", "win32")).toBe("crok.exe");
    expect(exeName("crok", "darwin")).toBe("crok");
  });

  it("checks real files with the default check", () => {
    // The host's own platform: the check looks at real files, and a Windows folder (C:\...) is no Unix PATH entry.
    const platform = process.platform === "win32" ? "win32" : "linux";
    const binary = path.join(root, "bin", exeName("crok", platform));
    fs.mkdirSync(path.dirname(binary));
    fs.writeFileSync(binary, "#!/bin/sh\n");
    const input: LocateInput = { env: { PATH: path.join(root, "bin") }, platform, cwd: root, home: root };
    if (process.platform !== "win32") {
      fs.chmodSync(binary, 0o644);
      expect(locateHarness(input).source, "a file that is not executable is skipped").toBe("none");
      fs.chmodSync(binary, 0o755);
    }
    expect(locateHarness(input)).toEqual({ path: binary, source: "path" });
    expect(locateHarness({ ...input, env: { PATH: root } }).source, "a directory named crok is not a harness").toBe("none");
  });
});

describe("crok home", () => {
  it("is ~/.crok unless CROK_HOME or GROK_HOME says otherwise", () => {
    expect(crokHome({}, "/home/me")).toBe(path.join("/home/me", ".crok"));
    expect(crokHome({ GROK_HOME: "/g" }, "/home/me")).toBe("/g");
    expect(crokHome({ CROK_HOME: "/c", GROK_HOME: "/g" }, "/home/me")).toBe("/c");
    expect(crokHome({ CROK_HOME: "" }, "/home/me")).toBe(path.join("/home/me", ".crok"));
  });
});

describe("session folders", () => {
  const sessionID = "64382932-0bf2-4a25-b197-4bb3f8fddf6c";

  it("percent-encodes the cwd like the harness", () => {
    expect(encodeCwd("/Users/fixture/project with spaces")).toBe("%2FUsers%2Ffixture%2Fproject%20with%20spaces");
    expect(encodeCwd("C:\\Users\\me\\app")).toBe("C%3A%5CUsers%5Cme%5Capp");
    expect(encodeCwd("a-b_c.d~e")).toBe("a-b_c.d~e");
    expect(encodeCwd("/tmp/界")).toBe("%2Ftmp%2F%E7%95%8C");
  });

  it("finds the encoded folder for the current session only", () => {
    const directory = path.join(root, "sessions", "%2FUsers%2Ffixture%2Fproject%20with%20spaces", sessionID);
    fs.mkdirSync(directory, { recursive: true });
    expect(sessionDirectory("/Users/fixture/project with spaces", sessionID, root)).toBe(directory);
    expect(sessionDirectory("/Users/fixture/other", sessionID, root)).toBeNull();
    expect(sessionDirectory("/Users/fixture/project with spaces", "00000000-0000-0000-0000-000000000000", root)).toBeNull();
  });

  it("finds a long workspace by its exact .cwd sidecar", () => {
    const cwd = "/Users/fixture/" + "long-project/".repeat(24);
    expect(Buffer.byteLength(encodeCwd(cwd))).toBeGreaterThan(255);
    const folder = path.join(root, "sessions", "project-abc123");
    fs.mkdirSync(path.join(folder, sessionID), { recursive: true });
    fs.writeFileSync(path.join(folder, ".cwd"), cwd + "\n");
    fs.mkdirSync(path.join(root, "sessions", ".hidden", sessionID), { recursive: true });
    fs.writeFileSync(path.join(root, "sessions", ".hidden", ".cwd"), cwd + "different");
    expect(sessionDirectory(cwd, sessionID, root)).toBe(path.join(folder, sessionID));
    expect(sessionDirectory(cwd + "different", sessionID, root), "hidden folders are skipped").toBeNull();
  });

  it("refuses session ids that could leave the folder", () => {
    fs.mkdirSync(path.join(root, "sessions", "%2Fproject", sessionID), { recursive: true });
    for (const id of ["../other", "a/b", "a\\b", "", "..", ".", "...", " id"]) {
      expect(sessionDirectory("/project", id, root), JSON.stringify(id)).toBeNull();
    }
    expect(sessionDirectory("/project", sessionID, path.join(root, "missing")), "no sessions folder").toBeNull();
  });

  it("reads what a session cost from its usage.json", () => {
    const usage = `{"session": {"inputTokens": 900, "outputTokens": 40, "modelCalls": 2, "costUsdTicks": 9876000000, "costIsPartial": true}, "turns": []}`;
    const session = path.join(root, "sessions", "%2FUsers%2Ftester%2Fproject", "session-42");
    fs.mkdirSync(session, { recursive: true });
    fs.writeFileSync(path.join(session, "usage.json"), usage);
    const read = (cwd: string, id: string) => {
      const directory = sessionDirectory(cwd, id, root);
      if (!directory) return null;
      try { return costFromUsageFile(fs.readFileSync(path.join(directory, "usage.json"), "utf8")); } catch { return null; }
    };
    const cost = read("/Users/tester/project", "session-42")!;
    expect(cost.ticks).toBe(9_876_000_000);
    expect(costHeadline(cost)).toBe("$0.99");
    expect(mayUndercount(cost)).toBe(true);
    expect(read("/Users/tester/project", "session-43"), "no file, no cost").toBeNull();

    const named = path.join(root, "sessions", "shortened");
    fs.mkdirSync(path.join(named, "session-7"), { recursive: true });
    fs.writeFileSync(path.join(named, ".cwd"), "/Users/tester/other\n");
    fs.writeFileSync(path.join(named, "session-7", "usage.json"), `{"session": {"modelCalls": 1, "costUsdTicks": 1000000000}}`);
    expect(costHeadline(read("/Users/tester/other", "session-7")!)).toBe("$0.10");
  });
});

describe("launching a harness file", () => {
  it("runs Python and Node fixtures through their interpreters", () => {
    expect(launchCommand("/f/mock-grok.py", ["agent", "stdio"], "linux", "/node", {}))
      .toEqual({ command: "python3", args: ["-u", "/f/mock-grok.py", "agent", "stdio"], env: { PYTHONUTF8: "1", PYTHONIOENCODING: "utf-8" } });
    expect(launchCommand("C:\\f\\MOCK.PY", [], "win32", "node.exe", {}).command).toBe("python");
    expect(launchCommand("/f/mock.py", [], "linux", "/node", { CROK_DESKTOP_PYTHON: "/venv/bin/python" }).command).toBe("/venv/bin/python");
    for (const file of ["/f/mock.js", "/f/mock.mjs", "/f/mock.cjs"]) {
      expect(launchCommand(file, ["a"], "linux", "/electron", {})).toEqual({ command: "/electron", args: [file, "a"], env: { ELECTRON_RUN_AS_NODE: "1" } });
    }
  });

  it("runs batch files through cmd on Windows only", () => {
    expect(launchCommand("C:\\bin\\crok.cmd", ["agent"], "win32", "node", { ComSpec: "C:\\Windows\\system32\\cmd.exe" }))
      .toEqual({ command: "C:\\Windows\\system32\\cmd.exe", args: ["/d", "/s", "/c", "C:\\bin\\crok.cmd", "agent"], env: {} });
    expect(launchCommand("C:\\bin\\crok.bat", [], "win32", "node", {}).command).toBe("cmd.exe");
    expect(launchCommand("/bin/crok.cmd", ["x"], "linux", "node", {})).toEqual({ command: "/bin/crok.cmd", args: ["x"], env: {} });
    expect(launchCommand("/bin/crok", ["agent", "stdio"], "linux", "node", {})).toEqual({ command: "/bin/crok", args: ["agent", "stdio"], env: {} });
  });
});

describe("app files", () => {
  it("keeps state in userData unless an absolute override is set", () => {
    expect(stateLocation({}, "/data")).toEqual({ file: path.join("/data", "state.json"), directory: "/data" });
    const file = path.join(root, "custom", "state.json");
    expect(stateLocation({ CROK_DESKTOP_STATE_FILE: file }, "/data")).toEqual({ file, directory: path.dirname(file) });
    expect(stateLocation({ CROK_DESKTOP_STATE_FILE: "relative/state.json" }, "/data").directory, "a relative override is ignored").toBe("/data");
  });

  it("writes files atomically, creating folders and leaving no temporary file", () => {
    const file = path.join(root, "nested", "deeper", "state.json");
    writeFileAtomic(file, "first");
    writeFileAtomic(file, Buffer.from("second"));
    expect(fs.readFileSync(file, "utf8")).toBe("second");
    expect(fs.readdirSync(path.dirname(file))).toEqual(["state.json"]);
  });

  it("names transcripts only for plain ids", () => {
    expect(transcriptFile("/data", "abc-123")).toBe(path.join("/data", "transcripts", "abc-123.json"));
    for (const id of ["", "../x", "a.b", "a/b", "x".repeat(65), "a b"]) expect(transcriptFile("/data", id), id).toBeNull();
    expect(transcriptFile("/data", "x".repeat(64))).not.toBeNull();
  });
});
