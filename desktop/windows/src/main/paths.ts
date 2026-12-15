// Where things are on disk: the harness, crok's home, a session's folder. No Electron imports, so the
// unit tests run these against a temporary folder.
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

export interface LocateInput {
  env: NodeJS.ProcessEnv;
  platform: NodeJS.Platform;
  resourcesPath?: string;
  settingsPath?: string;
  projectPath?: string;
  cwd: string;
  home: string;
  isExecutable?: (file: string) => boolean;
}

export interface Located { path: string; source: "environment" | "settings" | "bundled" | "build" | "path" | "none" }

export function exeName(base: string, platform: NodeJS.Platform): string {
  return platform === "win32" ? `${base}.exe` : base;
}

function defaultIsExecutable(platform: NodeJS.Platform) {
  return (file: string) => {
    try {
      const stat = fs.statSync(file);
      if (!stat.isFile()) return false;
      if (platform === "win32") return true;
      fs.accessSync(file, fs.constants.X_OK);
      return true;
    } catch { return false; }
  };
}

/** The crok executable a harness runs, in the macOS app's order: the override, the copy bundled with
 * the app, a build in the project or the checkout, then the usual install folders and PATH. */
export function locateHarness(input: LocateInput): Located {
  const { env, platform } = input;
  const isExecutable = input.isExecutable ?? defaultIsExecutable(platform);
  const join = platform === "win32" ? path.win32.join : path.posix.join;
  const fixture = env.CROK_DESKTOP_HARNESS;
  if (fixture) return { path: fixture, source: "environment" };
  if (input.settingsPath && isExecutable(input.settingsPath)) return { path: input.settingsPath, source: "settings" };
  if (input.resourcesPath) {
    const bundled = join(input.resourcesPath, "crok", exeName("crok", platform));
    if (isExecutable(bundled)) return { path: bundled, source: "bundled" };
  }
  for (const base of [input.projectPath, env.CROK_BUILD_ROOT, input.cwd]) {
    if (!base) continue;
    for (const profile of ["release", "debug"]) {
      const candidate = join(base, "target", profile, exeName("xai-grok-pager", platform));
      if (isExecutable(candidate)) return { path: candidate, source: "build" };
    }
  }
  const installs = platform === "win32"
    ? [join(input.home, ".crok", "bin", "crok.exe"), join(env.LOCALAPPDATA ?? join(input.home, "AppData", "Local"), "Programs", "crok", "crok.exe"),
      join(input.home, ".local", "bin", "crok.exe")]
    : [join(input.home, ".local", "bin", "crok"), join(input.home, ".crok", "bin", "crok"), "/usr/local/bin/crok", "/usr/bin/crok"];
  for (const candidate of installs) if (isExecutable(candidate)) return { path: candidate, source: "path" };
  const separator = platform === "win32" ? ";" : ":";
  const names = platform === "win32" ? ["crok.exe", "crok.cmd"] : ["crok"];
  for (const dir of (env.PATH ?? env.Path ?? "").split(separator)) {
    if (!dir) continue;
    for (const name of names) {
      const candidate = join(dir.replace(/^"|"$/g, ""), name);
      if (isExecutable(candidate)) return { path: candidate, source: "path" };
    }
  }
  return { path: "", source: "none" };
}

/** `~/.crok`, or CROK_HOME / GROK_HOME when set. */
export function crokHome(env: NodeJS.ProcessEnv = process.env, home: string = os.homedir()): string {
  return env.CROK_HOME || env.GROK_HOME || path.join(home, ".crok");
}

/** The harness names a cwd's session folder by percent-encoding it (RFC 3986 unreserved characters kept). */
export function encodeCwd(cwd: string): string {
  const bytes = Buffer.from(cwd, "utf8");
  let out = "";
  for (const byte of bytes) {
    const c = String.fromCharCode(byte);
    if (/[A-Za-z0-9\-_.~]/.test(c)) out += c;
    else out += "%" + byte.toString(16).toUpperCase().padStart(2, "0");
  }
  return out;
}

/** A session's folder under `<crok home>/sessions`, as GrokPaths.sessionDirectory finds it. */
export function sessionDirectory(cwd: string, sessionID: string, home: string): string | null {
  // `.` and `..` pass the character check but name the cwd's folder or the sessions folder itself.
  if (!/^[A-Za-z0-9_.:-]+$/.test(sessionID) || /^\.+$/.test(sessionID)) return null;
  const sessions = path.join(home, "sessions");
  const encoded = encodeCwd(cwd);
  if (Buffer.byteLength(encoded) <= 255) {
    const direct = path.join(sessions, encoded, sessionID);
    if (fs.existsSync(direct)) return direct;
  }
  let entries: string[] = [];
  try { entries = fs.readdirSync(sessions); } catch { return null; }
  for (const entry of entries) {
    if (entry.startsWith(".")) continue;
    try {
      const marker = fs.readFileSync(path.join(sessions, entry, ".cwd"), "utf8").trim();
      if (marker !== cwd) continue;
      const candidate = path.join(sessions, entry, sessionID);
      if (fs.existsSync(candidate)) return candidate;
    } catch { /* not a session folder */ }
  }
  return null;
}

/** How a harness file is started: a Python or Node fixture through its interpreter, else directly. */
export function launchCommand(executable: string, args: string[], platform: NodeJS.Platform, nodePath: string, env: NodeJS.ProcessEnv):
  { command: string; args: string[]; env: Record<string, string> } {
  const lower = executable.toLowerCase();
  if (lower.endsWith(".py")) {
    const python = env.CROK_DESKTOP_PYTHON || (platform === "win32" ? "python" : "python3");
    // UTF-8 pipes: on Windows Python would otherwise write the fixture's non-ASCII JSON in the ANSI code page.
    return { command: python, args: ["-u", executable, ...args], env: { PYTHONUTF8: "1", PYTHONIOENCODING: "utf-8" } };
  }
  if (lower.endsWith(".js") || lower.endsWith(".mjs") || lower.endsWith(".cjs")) {
    return { command: nodePath, args: [executable, ...args], env: { ELECTRON_RUN_AS_NODE: "1" } };
  }
  if (platform === "win32" && (lower.endsWith(".cmd") || lower.endsWith(".bat"))) {
    return { command: env.ComSpec || "cmd.exe", args: ["/d", "/s", "/c", executable, ...args], env: {} };
  }
  return { command: executable, args, env: {} };
}

/** Where the harness records a finished subagent's final answer: `subagents/<id>/output.json` in the
 * session's folder, once the session has one. An id is one path component: anything else names no record. */
export function subagentRecordFile(cwd: string, sessionID: string, subagentID: string, home: string): string | null {
  if (!subagentID || subagentID === "." || subagentID === ".." || /[\\/]/.test(subagentID)) return null;
  const directory = sessionDirectory(cwd, sessionID, home);
  return directory ? path.join(directory, "subagents", subagentID, "output.json") : null;
}

/** The folder the state file lives in: CROK_DESKTOP_STATE_FILE's, else Electron's userData. */
export function stateLocation(env: NodeJS.ProcessEnv, userData: string): { file: string; directory: string } {
  const override = env.CROK_DESKTOP_STATE_FILE;
  if (override && path.isAbsolute(override)) return { file: override, directory: path.dirname(override) };
  return { file: path.join(userData, "state.json"), directory: userData };
}

/** Writes a file so a crash never leaves half of it: a temporary file, then a rename. */
export function writeFileAtomic(file: string, data: string | Buffer): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(temporary, data);
  try { fs.renameSync(temporary, file); }
  catch (error) {
    // Windows refuses to rename over a file another process holds open for a moment; copy instead.
    try { fs.copyFileSync(temporary, file); fs.unlinkSync(temporary); }
    catch { try { fs.unlinkSync(temporary); } catch { /* gone */ } throw error; }
  }
}

/** A transcript's file name from a task id; refuses anything that is not a plain id. */
export function transcriptFile(directory: string, id: string): string | null {
  if (!/^[A-Za-z0-9-]{1,64}$/.test(id)) return null;
  return path.join(directory, "transcripts", `${id}.json`);
}
