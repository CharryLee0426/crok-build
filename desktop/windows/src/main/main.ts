// Crok Desktop for Windows: the Electron main process. It owns everything that touches the system
// (harness processes, files, Git, the terminal, dialogs, the menu and tray) and answers the renderer
// over the channels in shared/ipc.ts. The renderer runs the ACP client and the interface.
import { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, nativeTheme, Notification, shell, Tray, webContents, type MenuItemConstructorOptions } from "electron";
import { spawn } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import type { HarnessLaunch, RpcMessage } from "../shared/acp-client";
import { CHANNELS, DEFAULT_PREFERENCES, type AppInfo, type CliResult, type ImageData, type Preferences, type TraceExportRequest } from "../shared/ipc";
import { menuAccelerators, type MenuAction } from "../shared/shortcuts";
import { accountStatus, PROVIDERS, type AccountStatus, type ProviderID } from "../shared/accounts";
import { setLanguage, parseLanguage } from "../shared/l10n";
import * as cliTool from "./cli-tool";
import * as files from "./files";
import * as git from "./git";
import { HarnessHost, killTree } from "./harness-host";
import { crokHome, locateHarness, sessionDirectory, stateLocation, subagentRecordFile, transcriptFile, writeFileAtomic } from "./paths";
import { TerminalHost } from "./terminal";
import { TraceHost, copyTraceExport } from "./trace";
import * as web from "./web";
import * as memory from "./memory";
import * as upgrade from "./upgrade";

const testMode = !!(process.env.CROK_DESKTOP_UI_TESTS || process.env.CROK_DESKTOP_STATE_FILE);
const version = process.env.CROK_DESKTOP_VERSION || readVersion();

function readVersion(): string {
  // Packaging writes the repository's VERSION into package.json's `version`; development runs read the file.
  const packaged = app.getVersion();
  if (packaged && packaged !== "0.0.0-dev" && packaged !== "0.0.0") return packaged;
  for (const candidate of [path.join(app.getAppPath(), "..", "..", "..", "VERSION"), path.join(process.cwd(), "..", "..", "VERSION")]) {
    try { return fs.readFileSync(candidate, "utf8").trim(); } catch { /* next */ }
  }
  return "0.0.0-dev";
}

if (process.env.CROK_DESKTOP_USER_DATA) app.setPath("userData", process.env.CROK_DESKTOP_USER_DATA);
app.setAppUserModelId("dev.chenli.crok.desktop");

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let quitting = false;
let preferencesCache: Preferences | null = null;
const pendingOpenPaths: string[] = [];

const send = (channel: string, ...args: unknown[]) => {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(channel, ...args);
};

const harnesses = new HarnessHost({
  messages: (id: string, messages: RpcMessage[]) => send(CHANNELS.harnessMessages, id, messages),
  stderr: (id: string, text: string) => send(CHANNELS.harnessStderr, id, text),
  close: (id: string, code: number | null, error?: string) => send(CHANNELS.harnessClose, id, code, error),
});

const terminals = new TerminalHost({
  data: (id, data) => send(CHANNELS.termData, id, data),
  exit: (id, code) => send(CHANNELS.termExit, id, code),
});

const traceHost = new TraceHost({ run: (args, options) => runCli(args, options) });

const location = () => stateLocation(process.env, app.getPath("userData"));
const preferencesFile = () => path.join(location().directory, "preferences.json");

function preferences(): Preferences {
  if (preferencesCache) return preferencesCache;
  let saved: Partial<Preferences> = {};
  try { saved = JSON.parse(fs.readFileSync(preferencesFile(), "utf8")); } catch { /* first launch */ }
  preferencesCache = { ...DEFAULT_PREFERENCES, ...saved };
  return preferencesCache;
}

function harnessPath(projectPath?: string) {
  return locateHarness({
    env: process.env, platform: process.platform, resourcesPath: app.isPackaged ? process.resourcesPath : undefined,
    settingsPath: preferences().harnessPath || undefined, projectPath, cwd: process.cwd(), home: os.homedir(),
  });
}

/** Runs the crok command line (`crok login`, `crok version --json`, `crok upgrade`, …). */
function runCli(args: string[], options: { input?: string; timeoutMs?: number; cwd?: string; signal?: AbortSignal } = {}, onLine?: (line: string) => void): Promise<CliResult> {
  const located = harnessPath();
  return new Promise((resolve) => {
    if (options.signal?.aborted) { resolve({ code: null, stdout: "", stderr: "" }); return; }
    if (!located.path) { resolve({ code: null, stdout: "", stderr: "No Crok harness was found." }); return; }
    const isScript = /\.(py|m?js|cjs)$/i.test(located.path);
    let install: upgrade.UpgradeLaunch | null = null;
    try {
      install = upgrade.upgradeLaunch(args, located.path, { platform: process.platform, packaged: app.isPackaged, execPath: process.execPath, tmpdir: os.tmpdir() });
    } catch (error) {
      resolve({ code: null, stdout: "", stderr: `Couldn't prepare the update: ${error instanceof Error ? error.message : String(error)}` });
      return;
    }
    const command = install ? install.command : isScript ? (located.path.endsWith(".py") ? (process.platform === "win32" ? "python" : "python3") : process.execPath) : located.path;
    const commandArgs = isScript ? [located.path, ...args] : args;
    const env: NodeJS.ProcessEnv = { ...process.env, CROK_DISABLE_AUTOUPDATER: "1", CROK_REMOTE_BRIDGE: "0", ...install?.env };
    if (isScript && !located.path.endsWith(".py")) env.ELECTRON_RUN_AS_NODE = "1"; else delete env.ELECTRON_RUN_AS_NODE;
    const child = spawn(command, commandArgs, { cwd: options.cwd || os.homedir(), env, windowsHide: true, detached: install?.detached ?? false });
    let stdout = "", stderr = "", partial = "", settled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const stop = () => killTree(child, process.platform);
    const onAbort = () => stop();
    const finish = (result: CliResult) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      options.signal?.removeEventListener("abort", onAbort);
      resolve(result);
    };
    timer = options.timeoutMs ? setTimeout(stop, options.timeoutMs) : null;
    options.signal?.addEventListener("abort", onAbort, { once: true });
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      stdout += chunk;
      if (!onLine) return;
      partial += chunk;
      const lines = partial.split(/\r?\n/);
      partial = lines.pop() ?? "";
      for (const line of lines) if (line.trim()) onLine(line);
    });
    child.stderr.on("data", (chunk: string) => { stderr += chunk; });
    child.on("error", (error) => finish({ code: null, stdout, stderr: stderr || error.message }));
    child.on("close", (code) => {
      if (onLine && partial.trim()) onLine(partial);
      finish({ code, stdout, stderr });
    });
    if (options.input !== undefined) child.stdin.end(options.input); else child.stdin.end();
  });
}

function prepareImage(image: Electron.NativeImage, original: Buffer | null, mimeType: string): ImageData | null {
  if (image.isEmpty()) return null;
  const MAX_SIDE = 2048, MAX_BYTES = 3_500_000, THUMB = 320;
  let { width, height } = image.getSize();
  let data: Buffer;
  let type = mimeType;
  const fits = Math.max(width, height) <= MAX_SIDE;
  if (original && fits && original.length <= MAX_BYTES && ["image/png", "image/jpeg", "image/gif", "image/webp"].includes(mimeType)) {
    data = original;
  } else {
    let side = Math.min(MAX_SIDE, Math.max(width, height));
    let scaled = image;
    for (;;) {
      const scale = side / Math.max(width, height);
      scaled = scale < 1 ? image.resize({ width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)), quality: "best" }) : image;
      data = scaled.toJPEG(85);
      type = "image/jpeg";
      if (data.length <= MAX_BYTES || side < 256) break;
      side = Math.floor(side * 0.8);
    }
    ({ width, height } = scaled.getSize());
  }
  const longer = Math.max(width, height);
  const thumb = longer > THUMB ? image.resize({ width: Math.max(1, Math.round((width * THUMB) / longer)), height: Math.max(1, Math.round((height * THUMB) / longer)) }) : image;
  return { data: data.toString("base64"), mimeType: type, width, height, thumbnail: thumb.toDataURL(), byteCount: data.length };
}

const MIME_BY_EXT: Record<string, string> = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp", ".bmp": "image/bmp" };

function systemIsDark() { return nativeTheme.shouldUseDarkColors; }

function registerIpc(): void {
  const handle = (channel: string, fn: (...args: any[]) => unknown) => ipcMain.handle(channel, (_event, ...args) => fn(...args));
  const on = (channel: string, fn: (...args: any[]) => void) => ipcMain.on(channel, (_event, ...args) => fn(...args));

  handle(CHANNELS.appInfo, (): AppInfo => ({
    version, platform: process.platform, arch: process.arch, homeDir: os.homedir(), crokHome: crokHome(), userData: app.getPath("userData"),
    locale: app.getLocale(), systemIsDark: systemIsDark(), testMode, packaged: app.isPackaged, pid: process.pid,
  }));
  on(CHANNELS.titleBar, (colors: { color: string; symbolColor: string }) => {
    if (process.platform === "win32" && mainWindow && !mainWindow.isDestroyed()) {
      try { mainWindow.setTitleBarOverlay({ ...colors, height: 40 }); } catch { /* not overlaid */ }
      mainWindow.setBackgroundColor(colors.color);
    }
  });
  on(CHANNELS.badge, (count: number) => {
    if (process.platform === "win32" && mainWindow) {
      if (count > 0) mainWindow.flashFrame(!mainWindow.isFocused());
      else mainWindow.flashFrame(false);
    } else app.setBadgeCount(count);
  });
  on(CHANNELS.notify, (title: string, body: string) => {
    if (!preferences().notifications || !Notification.isSupported() || mainWindow?.isFocused()) return;
    const note = new Notification({ title, body, silent: false });
    note.on("click", () => { mainWindow?.show(); mainWindow?.focus(); });
    note.show();
  });
  on(CHANNELS.quit, () => { quitting = true; app.quit(); });
  on(CHANNELS.fullScreen, () => mainWindow?.setFullScreen(!mainWindow.isFullScreen()));
  on(CHANNELS.relaunch, () => { app.relaunch(); quitting = true; app.exit(0); });

  handle(CHANNELS.harnessLocate, async (projectPath?: string) => harnessPath(projectPath));
  handle(CHANNELS.harnessStart, (launch: HarnessLaunch) => {
    // Tasks opened from other computers run in a folder of the app's own (remote-tasks), made on first use.
    if (launch.cwd && path.resolve(launch.cwd).startsWith(path.resolve(app.getPath("userData")))) fs.mkdirSync(launch.cwd, { recursive: true });
    return harnesses.start(launch);
  });
  on(CHANNELS.harnessSend, (id: string, line: string) => harnesses.send(id, line));
  on(CHANNELS.harnessStop, (id: string) => harnesses.stop(id));

  handle(CHANNELS.cliRun, (args: string[], options?: { input?: string; timeoutMs?: number; cwd?: string }) => runCli(args, options));
  ipcMain.handle(CHANNELS.cliStream, (event, streamID: string, args: string[], options?: { input?: string }) =>
    runCli(args, options ?? {}, (line) => { if (!event.sender.isDestroyed()) event.sender.send(CHANNELS.cliStreamLine, streamID, line); }));

  handle(CHANNELS.stateLoad, () => {
    try { return JSON.parse(fs.readFileSync(location().file, "utf8")); } catch { return null; }
  });
  handle(CHANNELS.stateSave, (state: unknown) => writeFileAtomic(location().file, JSON.stringify(state)));
  handle(CHANNELS.transcriptLoad, (id: string) => {
    const file = transcriptFile(location().directory, id);
    if (!file) return null;
    try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return null; }
  });
  handle(CHANNELS.transcriptSave, (id: string, messages: unknown) => {
    const file = transcriptFile(location().directory, id);
    if (file) writeFileAtomic(file, JSON.stringify({ version: 1, messages }));
  });
  handle(CHANNELS.transcriptDelete, (id: string) => {
    const file = transcriptFile(location().directory, id);
    if (file) fs.rmSync(file, { force: true });
  });
  handle(CHANNELS.preferences, () => preferences());
  handle(CHANNELS.setPreferences, (values: Partial<Preferences>) => {
    preferencesCache = { ...preferences(), ...values };
    writeFileAtomic(preferencesFile(), JSON.stringify(preferencesCache, null, 2));
    updateTray();
    return preferencesCache;
  });

  handle(CHANNELS.openFolder, async () => {
    if (process.env.CROK_DESKTOP_TEST_FOLDER) return process.env.CROK_DESKTOP_TEST_FOLDER;
    const result = await dialog.showOpenDialog(mainWindow!, { properties: ["openDirectory", "createDirectory"], title: "Open a project folder" });
    return result.canceled ? null : result.filePaths[0] ?? null;
  });
  handle(CHANNELS.openFiles, async (options?: { images?: boolean }) => {
    if (process.env.CROK_DESKTOP_TEST_FILES) return process.env.CROK_DESKTOP_TEST_FILES.split(path.delimiter).filter(Boolean);
    const result = await dialog.showOpenDialog(mainWindow!, {
      properties: ["openFile", "multiSelections", ...(options?.images ? [] : ["openDirectory" as const])],
      filters: options?.images ? [{ name: "Images", extensions: ["png", "jpg", "jpeg", "gif", "webp", "bmp"] }] : undefined,
    });
    return result.canceled ? [] : result.filePaths;
  });
  handle(CHANNELS.saveDialog, async (defaultName: string, content: string) => {
    const result = await dialog.showSaveDialog(mainWindow!, { defaultPath: path.join(app.getPath("documents"), defaultName) });
    if (result.canceled || !result.filePath) return null;
    await fs.promises.writeFile(result.filePath, content, "utf8");
    return result.filePath;
  });
  handle(CHANNELS.confirm, async (message: string, detail?: string, buttons?: string[]) => {
    if (testMode) return 0;
    const result = await dialog.showMessageBox(mainWindow!, { type: "question", message, detail, buttons: buttons ?? ["OK", "Cancel"], defaultId: 0, cancelId: (buttons?.length ?? 2) - 1 });
    return result.response;
  });

  handle(CHANNELS.fsStat, (paths: string[]) => files.stat(paths));
  handle(CHANNELS.fsList, (directory: string) => files.list(directory));
  handle(CHANNELS.fsReadText, (file: string, maxBytes?: number) => files.readText(file, maxBytes));
  handle(CHANNELS.fsWriteText, async (file: string, text: string) => {
    await fs.promises.mkdir(path.dirname(file), { recursive: true });
    await fs.promises.writeFile(file, text, "utf8");
  });
  handle(CHANNELS.fsReadImage, async (file: string) => {
    try {
      const buffer = await fs.promises.readFile(file);
      const mime = MIME_BY_EXT[path.extname(file).toLowerCase()] ?? "image/png";
      return prepareImage(nativeImage.createFromBuffer(buffer), buffer, mime);
    } catch { return null; }
  });
  handle(CHANNELS.fsPrepareImage, (data: string, mimeType: string) => {
    const buffer = Buffer.from(data, "base64");
    return prepareImage(nativeImage.createFromBuffer(buffer), buffer, mimeType);
  });
  handle(CHANNELS.fsSavedPlan, (home: string | null, cwd: string, sessionID: string) => {
    if (!/^[0-9a-fA-F-]{36}$/.test(sessionID)) throw new Error("The harness returned an invalid session identifier.");
    const directory = sessionDirectory(cwd, sessionID, home || crokHome());
    if (!directory) return null;
    const plan = path.join(directory, "plan.md");
    let stat: fs.Stats;
    try { stat = fs.statSync(plan); } catch { return null; }
    if (stat.size > 1_048_576) throw new Error("This saved plan is larger than the 1 MiB preview limit. Open the session's plan.md in an editor.");
    const content = fs.readFileSync(plan, "utf8");
    return content.trim() ? content : null;
  });
  handle(CHANNELS.fsSessionUsage, (cwd: string, sessionID: string) => {
    const dir = sessionDirectory(cwd, sessionID, crokHome());
    if (!dir) return null;
    try { return fs.readFileSync(path.join(dir, "usage.json"), "utf8"); } catch { return null; }
  });
  handle(CHANNELS.fsSubagentRecord, (cwd: string, sessionID: string, subagentID: string) => {
    const file = subagentRecordFile(cwd, sessionID, subagentID, crokHome());
    if (!file) return null;
    try { return fs.readFileSync(file, "utf8"); } catch { return null; }
  });
  handle(CHANNELS.fsConfig, () => { try { return fs.readFileSync(path.join(crokHome(), "config.toml"), "utf8"); } catch { return ""; } });
  handle(CHANNELS.fsWriteConfig, (text: string) => writeFileAtomic(path.join(crokHome(), "config.toml"), text));
  handle(CHANNELS.fsExists, (file: string) => fs.existsSync(file));
  handle(CHANNELS.fsSearch, (root: string, query: string, limit?: number) => files.searchFiles(root, query, limit));

  handle(CHANNELS.openPath, (file: string) => shell.openPath(file));
  handle(CHANNELS.openExternal, (url: string) => (/^(https?|mailto):/i.test(url) ? shell.openExternal(url) : undefined));
  on(CHANNELS.showInFolder, (file: string) => shell.showItemInFolder(file));

  handle(CHANNELS.gitStatus, (cwd: string) => git.status(cwd));
  handle(CHANNELS.gitDiff, (cwd: string, file?: string, staged?: boolean) => git.diff(cwd, file, staged));
  handle(CHANNELS.gitBranches, (cwd: string) => git.branches(cwd));
  handle(CHANNELS.gitCheckout, (cwd: string, branch: string, create?: boolean) => git.checkout(cwd, branch, create));
  handle(CHANNELS.gitLog, (cwd: string, limit?: number) => git.log(cwd, limit));
  handle(CHANNELS.gitShow, (cwd: string, hash: string) => git.show(cwd, hash));
  handle(CHANNELS.gitCommit, (cwd: string, message: string, all: boolean) => git.commit(cwd, message, all));
  handle(CHANNELS.gitStage, (cwd: string, paths: string[], add: boolean) => git.stage(cwd, paths, add));
  handle(CHANNELS.gitDiscard, (cwd: string, paths: string[]) => git.discard(cwd, paths));
  handle(CHANNELS.gitRun, (cwd: string, args: string[]) => git.runAllowed(cwd, args));

  handle(CHANNELS.termCreate, (options: { cwd: string; cols: number; rows: number; shell?: string }) =>
    terminals.create({ ...options, shell: options.shell || preferences().terminalShell || undefined }));
  on(CHANNELS.termWrite, (id: string, data: string) => terminals.write(id, data));
  on(CHANNELS.termResize, (id: string, cols: number, rows: number) => terminals.resize(id, cols, rows));
  on(CHANNELS.termKill, (id: string) => terminals.kill(id));

  handle(CHANNELS.accountsStatus, () => {
    setLanguage(parseLanguage(preferences().language));
    const read = (name: string) => {
      if (!/^[a-z0-9-]+$/.test(name)) return null;
      const file = path.join(crokHome(), "provider-auth", `${name}.json`);
      try {
        const stat = fs.statSync(file);
        if (stat.size > 1_048_576) return "{}";
        return fs.readFileSync(file, "utf8");
      } catch { return null; }
    };
    const out = {} as Record<ProviderID, AccountStatus>;
    for (const id of PROVIDERS) out[id] = accountStatus(id, process.env, read);
    return out;
  });
  handle(CHANNELS.cliToolStatus, () => cliTool.status(app.isPackaged ? process.resourcesPath : undefined));
  handle(CHANNELS.cliToolInstall, () => cliTool.install(app.isPackaged ? process.resourcesPath : undefined));

  handle(CHANNELS.traceLocate, (cwd: string, sessionID: string) => sessionDirectory(cwd, sessionID, crokHome()));
  handle(CHANNELS.traceExport, (request: TraceExportRequest) => traceHost.export(request));
  on(CHANNELS.traceCancel, (requestID: string) => traceHost.cancel(requestID));
  on(CHANNELS.traceDiscard, (file: string) => traceHost.discard(file));
  handle(CHANNELS.traceSave, async (file: string, defaultName: string) => {
    let destination = process.env.CROK_DESKTOP_TEST_SAVE_FILE;
    if (!destination) {
      const result = await dialog.showSaveDialog(mainWindow!, {
        defaultPath: path.join(app.getPath("documents"), defaultName), title: "Save Trace As",
        filters: [{ name: "HTML", extensions: ["html"] }],
      });
      if (result.canceled || !result.filePath) return null;
      destination = result.filePath;
    }
    await copyTraceExport(file, destination);
    return destination;
  });

  handle(CHANNELS.releaseNotes, async () => {
    const result = await runCli(["version", "--json"], { timeoutMs: 10_000 });
    const runtime = result.code === 0 ? web.parseCliVersion(result.stdout) : null;
    const notes = await web.loadReleaseNotes(runtime ?? version, crokHome());
    return { version: runtime ?? version, markdown: notes?.markdown ?? null, source: notes?.source ?? null };
  });
  handle(CHANNELS.memoryMode, () => {
    let config = "";
    try { config = fs.readFileSync(path.join(crokHome(), "config.toml"), "utf8"); } catch { /* defaults */ }
    return { mode: memory.inferMode(crokHome(), config), legacy: memory.destination("legacy", crokHome()), v2: memory.destination("v2", crokHome()) };
  });
  handle(CHANNELS.memorySave, (text: string, mode: "legacy" | "v2") => memory.saveNote(text, mode === "v2" ? "v2" : "legacy", crokHome()));
  handle(CHANNELS.pullRequests, (cwd: string, branch: string | null) => web.pullRequests(cwd, branch));
  handle(CHANNELS.webImage, (url: string) => web.webImage(url));
}

function menuItem(label: string, action: MenuAction, accelerators: Partial<Record<MenuAction, string>>): MenuItemConstructorOptions {
  return { label, accelerator: accelerators[action], click: () => { mainWindow?.show(); send(CHANNELS.menu, action); } };
}

function buildMenu(): void {
  const a = menuAccelerators();
  const template: MenuItemConstructorOptions[] = [
    { label: "&File", submenu: [
      menuItem("New Task", "new-task", a), menuItem("Open Project…", "open-project", a), { type: "separator" },
      menuItem("Attach Photos and Files…", "attach", a), { type: "separator" },
      menuItem("Settings…", "settings", a), { type: "separator" },
      { label: "Exit", accelerator: a.quit, click: () => { quitting = true; app.quit(); } },
    ] },
    { label: "&Edit", submenu: [
      { role: "undo" }, { role: "redo" }, { type: "separator" }, { role: "cut" }, { role: "copy" }, { role: "paste" }, { role: "selectAll" },
      { type: "separator" }, menuItem("Find in Conversation", "find", { find: "CmdOrCtrl+F" }),
    ] },
    { label: "&View", submenu: [
      menuItem("Command Palette", "command-palette", a), menuItem("Search Tasks", "search-tasks", a), { type: "separator" },
      menuItem("Show or Hide Sidebar", "toggle-sidebar", a), menuItem("Show or Hide Side Panel", "toggle-side-panel", a),
      menuItem("Overview", "toggle-overview", a), menuItem("Terminal", "terminal", a), menuItem("Browser", "browser", a),
      menuItem("Git Graph", "git-graph", a), { type: "separator" },
      menuItem("Zoom In", "zoom-in", { "zoom-in": "CmdOrCtrl+=" }), menuItem("Zoom Out", "zoom-out", { "zoom-out": "CmdOrCtrl+-" }),
      menuItem("Actual Size", "zoom-reset", { "zoom-reset": "CmdOrCtrl+0" }), { role: "togglefullscreen" },
      ...(app.isPackaged ? [] : [{ type: "separator" as const }, { role: "toggleDevTools" as const }, { role: "reload" as const }]),
    ] },
    { label: "&Task", submenu: [
      menuItem("Next in Inbox", "next-inbox", a),
      menuItem("Plan Mode", "plan-mode", a), menuItem("Stop", "stop-turn", a), { type: "separator" },
      menuItem("Resume Session…", "resume", {}), menuItem("Usage", "usage", {}),
    ] },
    { label: "&Help", submenu: [
      menuItem("Tutorial", "tutorial", {}), menuItem("Keyboard Shortcuts", "keyboard-shortcuts", a), menuItem("Documentation", "docs", {}),
      menuItem("Release Notes", "release-notes", {}), { type: "separator" }, menuItem("Doctor", "doctor", {}), menuItem("Send Feedback…", "feedback", {}),
      { type: "separator" }, menuItem("Check for Updates…", "check-updates", {}), menuItem("About Crok Desktop", "about", {}),
    ] },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function iconPath(): string | undefined {
  const candidates = [path.join(process.resourcesPath ?? "", "icon.png"), path.join(app.getAppPath(), "build", "icon.png"), path.join(__dirname, "..", "..", "build", "icon.png")];
  return candidates.find((p) => fs.existsSync(p));
}

function updateTray(): void {
  if (!preferences().closeToTray || testMode) { tray?.destroy(); tray = null; return; }
  if (tray) return;
  const icon = iconPath();
  tray = new Tray(icon ? nativeImage.createFromPath(icon).resize({ width: 16, height: 16 }) : nativeImage.createEmpty());
  tray.setToolTip("Crok Desktop");
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: "Open Crok Desktop", click: () => { mainWindow?.show(); mainWindow?.focus(); } },
    { label: "New Task", click: () => { mainWindow?.show(); send(CHANNELS.menu, "new-task"); } },
    { type: "separator" },
    { label: "Quit", click: () => { quitting = true; app.quit(); } },
  ]));
  tray.on("click", () => { mainWindow?.show(); mainWindow?.focus(); });
}

function createWindow(): void {
  const dark = systemIsDark();
  mainWindow = new BrowserWindow({
    width: 1320, height: 860, minWidth: 880, minHeight: 560, show: false, title: "Crok Desktop",
    backgroundColor: dark ? "#1c1c1e" : "#fafafc", icon: iconPath(),
    ...(process.platform === "win32" ? { titleBarStyle: "hidden" as const, titleBarOverlay: { color: dark ? "#1e1e21" : "#f4f4f7", symbolColor: dark ? "#f2f2f7" : "#1d1d1f", height: 40 } } : {}),
    webPreferences: {
      preload: path.join(__dirname, "..", "preload", "preload.js"), contextIsolation: true, sandbox: true, nodeIntegration: false,
      webviewTag: true, spellcheck: true,
    },
  });
  if (process.platform === "win32") {
    try { mainWindow.setBackgroundMaterial("mica"); } catch { /* Windows 10 */ }
  }
  mainWindow.once("ready-to-show", () => { if (!process.env.CROK_DESKTOP_HIDDEN) mainWindow?.show(); });
  mainWindow.on("close", (event) => {
    if (!quitting && preferences().closeToTray && !testMode) { event.preventDefault(); mainWindow?.hide(); }
  });
  mainWindow.on("closed", () => { mainWindow = null; });
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) void shell.openExternal(url);
    return { action: "deny" };
  });
  mainWindow.webContents.on("will-navigate", (event, url) => {
    if (!url.startsWith("file:") && !url.startsWith("http://localhost")) { event.preventDefault(); if (/^https?:/i.test(url)) void shell.openExternal(url); }
  });
  mainWindow.webContents.on("did-finish-load", () => {
    for (const p of pendingOpenPaths.splice(0)) send(CHANNELS.openPathEvent, p);
  });
  const devServer = process.env.CROK_DESKTOP_DEV_SERVER;
  if (devServer) void mainWindow.loadURL(devServer);
  else void mainWindow.loadFile(path.join(__dirname, "..", "renderer", "index.html"));
}

/** A folder given on the command line (`Crok Desktop.exe C:\code\app`, or Explorer's "Open with"). */
function folderArguments(argv: string[]): string[] {
  // Development runs pass the app's own folder (`electron <app>`); it is not a project.
  const appPath = path.resolve(app.getAppPath());
  return argv.slice(1).filter((arg) => !arg.startsWith("-") && path.resolve(arg) !== appPath).filter((arg) => {
    try { return fs.statSync(arg).isDirectory(); } catch { return false; }
  });
}

function main(): void {
  if (!testMode && !app.requestSingleInstanceLock()) { app.quit(); return; }
  app.on("second-instance", (_event, argv) => {
    for (const folder of folderArguments(argv)) send(CHANNELS.openPathEvent, folder);
    if (mainWindow) { if (mainWindow.isMinimized()) mainWindow.restore(); mainWindow.show(); mainWindow.focus(); }
  });
  pendingOpenPaths.push(...folderArguments(process.argv));
  nativeTheme.on("updated", () => send(CHANNELS.systemTheme, systemIsDark()));
  app.on("web-contents-created", (_event, contents) => {
    // The browser panel's <webview>: no Node, popups open as tabs in the panel.
    contents.on("will-attach-webview", (_e, webPreferences) => {
      delete (webPreferences as Record<string, unknown>).preload;
      webPreferences.nodeIntegration = false;
      webPreferences.contextIsolation = true;
    });
    if (contents.getType() === "webview") {
      contents.setWindowOpenHandler(({ url }) => {
        send(CHANNELS.browserTab, url);
        return { action: "deny" };
      });
    }
  });
  void webContents;
  app.whenReady().then(() => {
    registerIpc();
    buildMenu();
    createWindow();
    updateTray();
    if (process.platform === "win32") setTimeout(() => upgrade.removeStaleCopies(os.tmpdir()), 10_000);
  });
  app.on("before-quit", () => { quitting = true; });
  app.on("will-quit", () => { traceHost.cancel(); harnesses.stopAll(); terminals.killAll(); });
  app.on("window-all-closed", () => { if (process.platform !== "darwin") app.quit(); });
  app.on("activate", () => { if (!mainWindow) createWindow(); });
}

main();
