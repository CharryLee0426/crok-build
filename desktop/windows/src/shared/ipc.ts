// The bridge between the renderer and the main process. The preload script exposes `window.crok`
// with exactly this shape; the main process registers a handler for each channel.
import type { HarnessLaunch, RpcMessage } from "./acp-client";
import type { AccountStatus, ProviderID } from "./accounts";
import type { MenuAction } from "./shortcuts";
import type { PullRequestSnapshot } from "./pull-requests";

export type Unsubscribe = () => void;

export interface HarnessInfo { path: string; source: "environment" | "settings" | "bundled" | "build" | "path" | "none"; version?: string }

export interface FileStat { path: string; name: string; isDirectory: boolean; size: number; modified: number }

export interface ImageData { data: string; mimeType: string; width: number; height: number; thumbnail: string; byteCount: number }

export interface DirectoryEntry { name: string; path: string; isDirectory: boolean; size: number }

export interface GitFileStatus { path: string; index: string; worktree: string; original?: string }
export interface GitStatus { isRepository: boolean; branch: string | null; upstream: string | null; ahead: number; behind: number; files: GitFileStatus[] }
export interface GitCommit { hash: string; parents: string[]; author: string; date: number; refs: string[]; subject: string }
export interface GitBranches { current: string | null; local: string[]; remote: string[] }

export interface CliResult { code: number | null; stdout: string; stderr: string }

export interface TraceExportRequest { requestID: string; directory: string; sessionID: string; cwd: string }
export type TraceExportResult =
  | { ok: true; file: string; url: string }
  | { ok: false; cancelled?: boolean; error?: string }

export interface Preferences {
  language: string;
  theme: string;
  multiline: boolean;
  compactConversation: boolean;
  timestamps: boolean;
  sidebarWidth: number;
  sidePanelWidth: number;
  closeToTray: boolean;
  notifications: boolean;
  harnessPath: string;
  terminalShell: string;
  vimMode: boolean;
  timeline: boolean;
  alwaysApprove: string;
  showReleaseNotes: string;
  browserHome: string;
}

export const DEFAULT_PREFERENCES: Preferences = {
  language: "auto", theme: "auto", multiline: false, compactConversation: false, timestamps: false,
  sidebarWidth: 272, sidePanelWidth: 440, closeToTray: false, notifications: true, harnessPath: "",
  terminalShell: "", vimMode: false, timeline: false, alwaysApprove: "", showReleaseNotes: "", browserHome: "https://www.google.com",
};

export interface AppInfo {
  version: string;
  platform: NodeJS.Platform;
  arch: string;
  homeDir: string;
  crokHome: string;
  userData: string;
  locale: string;
  systemIsDark: boolean;
  testMode: boolean;
  packaged: boolean;
  pid: number;
}

export interface UpdateEvent { line: string; event?: Record<string, unknown> }

export interface DesktopBridge {
  app: {
    info(): Promise<AppInfo>;
    onMenu(listener: (action: MenuAction) => void): Unsubscribe;
    onSystemTheme(listener: (dark: boolean) => void): Unsubscribe;
    setTitleBar(colors: { color: string; symbolColor: string }): void;
    setBadge(count: number): void;
    notify(title: string, body: string): void;
    quit(): void;
    toggleFullScreen(): void;
    relaunch(): void;
    onOpenPath(listener: (path: string) => void): Unsubscribe;
    onBrowserTab(listener: (url: string) => void): Unsubscribe;
  };
  harness: {
    locate(projectPath?: string): Promise<HarnessInfo>;
    start(launch: HarnessLaunch): Promise<{ id: string; pid: number }>;
    send(id: string, line: string): void;
    stop(id: string): void;
    onMessages(listener: (id: string, messages: RpcMessage[]) => void): Unsubscribe;
    onStderr(listener: (id: string, text: string) => void): Unsubscribe;
    onClose(listener: (id: string, code: number | null, error?: string) => void): Unsubscribe;
  };
  cli: {
    run(args: string[], options?: { input?: string; timeoutMs?: number; cwd?: string }): Promise<CliResult>;
    stream(args: string[], listener: (line: string) => void, options?: { input?: string }): Promise<CliResult>;
  };
  state: {
    load(): Promise<unknown>;
    save(state: unknown): Promise<void>;
    loadTranscript(id: string): Promise<unknown>;
    saveTranscript(id: string, messages: unknown): Promise<void>;
    deleteTranscript(id: string): Promise<void>;
    preferences(): Promise<Preferences>;
    setPreferences(values: Partial<Preferences>): Promise<Preferences>;
  };
  dialog: {
    openFolder(): Promise<string | null>;
    openFiles(options?: { images?: boolean }): Promise<string[]>;
    save(defaultName: string, content: string): Promise<string | null>;
    confirm(message: string, detail?: string, buttons?: string[]): Promise<number>;
  };
  fs: {
    stat(paths: string[]): Promise<FileStat[]>;
    list(directory: string): Promise<DirectoryEntry[]>;
    readText(path: string, maxBytes?: number): Promise<string | null>;
    writeText(path: string, text: string): Promise<void>;
    readImage(path: string): Promise<ImageData | null>;
    prepareImage(data: string, mimeType: string): Promise<ImageData | null>;
    sessionUsage(cwd: string, sessionID: string): Promise<string | null>;
    /** The harness's record of a finished subagent (`subagents/<id>/output.json` in the session's
     * folder), as text; null when there is none or the id is not one path component. */
    subagentRecord(cwd: string, sessionID: string, subagentID: string): Promise<string | null>;
    /** The harness's saved Markdown plan (`plan.md` in the session's folder); null when there is none. */
    savedPlan(home: string | null, cwd: string, sessionID: string): Promise<string | null>;
    configText(): Promise<string>;
    writeConfig(text: string): Promise<void>;
    exists(path: string): Promise<boolean>;
    pathForFile(file: File): string;
    searchFiles(root: string, query: string, limit?: number): Promise<string[]>;
  };
  shell: {
    openPath(path: string): Promise<string>;
    openExternal(url: string): Promise<void>;
    showInFolder(path: string): void;
  };
  git: {
    status(cwd: string): Promise<GitStatus>;
    diff(cwd: string, path?: string, staged?: boolean): Promise<string>;
    branches(cwd: string): Promise<GitBranches>;
    checkout(cwd: string, branch: string, create?: boolean): Promise<CliResult>;
    log(cwd: string, limit?: number): Promise<GitCommit[]>;
    show(cwd: string, hash: string): Promise<string>;
    commit(cwd: string, message: string, all: boolean): Promise<CliResult>;
    stage(cwd: string, paths: string[], stage: boolean): Promise<CliResult>;
    discard(cwd: string, paths: string[]): Promise<CliResult>;
    run(cwd: string, args: string[]): Promise<CliResult>;
  };
  terminal: {
    create(options: { cwd: string; cols: number; rows: number; shell?: string }): Promise<{ id: string; shell: string }>;
    write(id: string, data: string): void;
    resize(id: string, cols: number, rows: number): void;
    kill(id: string): void;
    onData(listener: (id: string, data: string) => void): Unsubscribe;
    onExit(listener: (id: string, code: number) => void): Unsubscribe;
  };
  accounts: {
    status(): Promise<Record<ProviderID, AccountStatus>>;
  };
  cliTool: {
    status(): Promise<{ installed: boolean; directory: string | null; onPath: boolean }>;
    install(): Promise<{ ok: boolean; message: string }>;
  };
  trace: {
    /** The session's folder under crok's home, or null when this session has not been recorded yet. */
    locate(cwd: string, sessionID: string): Promise<string | null>;
    /** Exports the session's trace to a temporary HTML page; supersedes any export in progress. */
    export(request: TraceExportRequest): Promise<TraceExportResult>;
    /** Stops an export by its request id. */
    cancel(requestID: string): void;
    /** Removes a temporary export page once it is no longer shown. */
    discard(file: string): void;
    /** Copies an exported page to where the user chooses; null when cancelled. */
    save(file: string, defaultName: string): Promise<string | null>;
  };
  memory: {
    /** The store a /remember note goes to when the task's memory listing did not say. */
    mode(): Promise<{ mode: "legacy" | "v2"; legacy: string; v2: string }>;
    save(text: string, mode: "legacy" | "v2"): Promise<string>;
  };
  web: {
    /** What's new in the runtime's version: x.ai's notes, else the copy saved in the Crok folder. */
    releaseNotes(): Promise<{ version: string | null; markdown: string | null; source: "remote" | "cache" | null }>;
    pullRequests(cwd: string, branch: string | null): Promise<PullRequestSnapshot>;
    /** An image at a web address, fetched by the main process when the reader asks for it (the
     * renderer's CSP allows no remote hosts); null when it cannot be read or is no image. */
    image(url: string): Promise<{ data: string; mimeType: string } | null>;
  };
}

export const CHANNELS = {
  appInfo: "app:info", menu: "app:menu", systemTheme: "app:system-theme", titleBar: "app:title-bar", badge: "app:badge",
  notify: "app:notify", quit: "app:quit", fullScreen: "app:full-screen", relaunch: "app:relaunch",
  harnessLocate: "harness:locate", harnessStart: "harness:start", harnessSend: "harness:send", harnessStop: "harness:stop",
  harnessMessages: "harness:messages", harnessStderr: "harness:stderr", harnessClose: "harness:close",
  cliRun: "cli:run", cliStream: "cli:stream", cliStreamLine: "cli:stream-line",
  stateLoad: "state:load", stateSave: "state:save", transcriptLoad: "state:transcript-load", transcriptSave: "state:transcript-save",
  transcriptDelete: "state:transcript-delete", preferences: "state:preferences", setPreferences: "state:set-preferences",
  openFolder: "dialog:open-folder", openFiles: "dialog:open-files", saveDialog: "dialog:save", confirm: "dialog:confirm",
  fsStat: "fs:stat", fsList: "fs:list", fsReadText: "fs:read-text", fsWriteText: "fs:write-text", fsReadImage: "fs:read-image",
  fsPrepareImage: "fs:prepare-image", fsSessionUsage: "fs:session-usage", fsSubagentRecord: "fs:subagent-record", fsConfig: "fs:config", fsWriteConfig: "fs:write-config",
  fsExists: "fs:exists", fsSearch: "fs:search",
  openPath: "shell:open-path", openExternal: "shell:open-external", showInFolder: "shell:show-in-folder",
  gitStatus: "git:status", gitDiff: "git:diff", gitBranches: "git:branches", gitCheckout: "git:checkout", gitLog: "git:log",
  gitShow: "git:show", gitCommit: "git:commit", gitStage: "git:stage", gitDiscard: "git:discard", gitRun: "git:run",
  termCreate: "term:create", termWrite: "term:write", termResize: "term:resize", termKill: "term:kill", termData: "term:data", termExit: "term:exit",
  cliToolStatus: "cli-tool:status", cliToolInstall: "cli-tool:install",
  traceLocate: "trace:locate", traceExport: "trace:export", traceCancel: "trace:cancel", traceDiscard: "trace:discard", traceSave: "trace:save",
  openPathEvent: "app:open-path", accountsStatus: "accounts:status", browserTab: "browser:open-tab",
  releaseNotes: "web:release-notes", pullRequests: "web:pull-requests", webImage: "web:image", memoryMode: "memory:mode", memorySave: "memory:save", fsSavedPlan: "fs:saved-plan",
} as const;
