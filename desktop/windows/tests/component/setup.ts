// Component tests render the real React components against a fake `window.crok` bridge (the preload
// API), with the zustand store reset before every test.
import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach, beforeEach, vi } from "vitest";
import { DEFAULT_PREFERENCES, type AppInfo, type DesktopBridge } from "@shared/ipc";
import { emptyState, type Conversation, type Project } from "@shared/state";
import { emptyRun, useStore } from "@renderer/store/store";
import { useRemote } from "@renderer/store/remote";

const noop = () => undefined;
const off = () => noop;

export const APP_INFO: AppInfo = {
  version: "0.0.0-test", platform: "win32", arch: "x64", homeDir: "C:\\Users\\tester", crokHome: "C:\\Users\\tester\\.crok",
  userData: "C:\\Users\\tester\\AppData\\Roaming\\Crok Desktop", locale: "en-US", systemIsDark: false, testMode: true, packaged: false, pid: 4242,
};

/** A bridge whose every method is a vi.fn with a harmless default; override what a test needs. */
export function fakeBridge(): DesktopBridge {
  return {
    app: {
      info: vi.fn(async () => APP_INFO), onMenu: vi.fn(off), onSystemTheme: vi.fn(off), setTitleBar: vi.fn(), setBadge: vi.fn(), notify: vi.fn(),
      quit: vi.fn(), toggleFullScreen: vi.fn(), relaunch: vi.fn(), onOpenPath: vi.fn(off), onBrowserTab: vi.fn(off),
    },
    harness: {
      locate: vi.fn(async () => ({ path: "C:\\crok\\crok.exe", source: "bundled" as const })),
      start: vi.fn(async () => ({ id: "h1", pid: 1 })), send: vi.fn(), stop: vi.fn(),
      onMessages: vi.fn(off), onStderr: vi.fn(off), onClose: vi.fn(off),
    },
    cli: { run: vi.fn(async () => ({ code: 0, stdout: "", stderr: "" })), stream: vi.fn(async () => ({ code: 0, stdout: "", stderr: "" })) },
    state: {
      load: vi.fn(async () => null), save: vi.fn(async () => undefined), loadTranscript: vi.fn(async () => []),
      saveTranscript: vi.fn(async () => undefined), deleteTranscript: vi.fn(async () => undefined),
      preferences: vi.fn(async () => ({ ...DEFAULT_PREFERENCES })),
      setPreferences: vi.fn(async (values) => ({ ...useStore.getState().prefs, ...values })),
    },
    dialog: {
      openFolder: vi.fn(async () => null), openFiles: vi.fn(async () => []), save: vi.fn(async () => null), confirm: vi.fn(async () => 0),
    },
    fs: {
      stat: vi.fn(async () => []), list: vi.fn(async () => []), readText: vi.fn(async () => null), writeText: vi.fn(async () => undefined),
      readImage: vi.fn(async () => null), prepareImage: vi.fn(async () => null), sessionUsage: vi.fn(async () => null), subagentRecord: vi.fn(async () => null),
      savedPlan: vi.fn(async () => null), configText: vi.fn(async () => ""), writeConfig: vi.fn(async () => undefined),
      exists: vi.fn(async () => false), pathForFile: vi.fn(() => ""), searchFiles: vi.fn(async () => []),
    },
    shell: { openPath: vi.fn(async () => ""), openExternal: vi.fn(async () => undefined), showInFolder: vi.fn() },
    git: {
      status: vi.fn(async () => ({ isRepository: false, branch: null, upstream: null, ahead: 0, behind: 0, files: [] })),
      diff: vi.fn(async () => ""), branches: vi.fn(async () => ({ current: null, local: [], remote: [] })),
      checkout: vi.fn(async () => ({ code: 0, stdout: "", stderr: "" })), log: vi.fn(async () => []), show: vi.fn(async () => ""),
      commit: vi.fn(async () => ({ code: 0, stdout: "", stderr: "" })), stage: vi.fn(async () => ({ code: 0, stdout: "", stderr: "" })),
      discard: vi.fn(async () => ({ code: 0, stdout: "", stderr: "" })), run: vi.fn(async () => ({ code: 0, stdout: "", stderr: "" })),
    },
    terminal: {
      create: vi.fn(async () => ({ id: "t1", shell: "powershell.exe" })), write: vi.fn(), resize: vi.fn(), kill: vi.fn(),
      onData: vi.fn(off), onExit: vi.fn(off),
    },
    accounts: { status: vi.fn(async () => ({}) as never) },
    cliTool: { status: vi.fn(async () => ({ installed: false, directory: null, onPath: false })), install: vi.fn(async () => ({ ok: true, message: "" })) },
    trace: {
      locate: vi.fn(async () => null), export: vi.fn(async () => ({ ok: false, cancelled: true })),
      cancel: vi.fn(), discard: vi.fn(), save: vi.fn(async () => null),
    },
    memory: {
      mode: vi.fn(async () => ({ mode: "legacy" as const, legacy: "C:\\Users\\tester\\.crok\\memory\\MEMORY.md", v2: "" })),
      save: vi.fn(async () => "C:\\Users\\tester\\.crok\\memory\\MEMORY.md"),
    },
    web: {
      releaseNotes: vi.fn(async () => ({ version: null, markdown: null, source: null })),
      pullRequests: vi.fn(async () => ({ repository: null, pullRequests: [], source: "unavailable" as const, note: null, fetchedAt: 0 })),
      image: vi.fn(async () => null),
    },
  } as unknown as DesktopBridge;
}

export const PROJECT: Project = { id: "p1", path: "C:\\work\\demo" };

export function task(id: string, title: string, extra: Partial<Conversation> = {}): Conversation {
  return { id, projectID: PROJECT.id, title, sessionID: null, updatedAt: Date.now(), isArchived: false, isPinned: false, ...extra } as Conversation;
}

/** Puts one project with the given tasks in the store, the first task selected unless `select` is null. */
export function seed(tasks: Conversation[] = [], select: string | null = tasks[0]?.id ?? null): void {
  useStore.setState((s) => ({
    ready: true,
    info: APP_INFO,
    state: { ...s.state, projects: [PROJECT], conversations: tasks, selectedProjectID: PROJECT.id, selectedConversationID: select },
    transcripts: Object.fromEntries(tasks.map((t) => [t.id, []])),
    runs: Object.fromEntries(tasks.map((t) => [t.id, { ...emptyRun(), commandsLoaded: true }])),
  }));
}

const initial = useStore.getState();

beforeEach(() => {
  window.crok = fakeBridge();
  useStore.setState({ ...initial, state: emptyState(), runs: {}, transcripts: {}, prefs: { ...DEFAULT_PREFERENCES } }, true);
  useRemote.setState({ computers: [], link: null, hostReady: false, refreshing: false, workingElsewhere: [], newTask: null });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

// jsdom lacks these browser APIs.
if (!window.matchMedia) {
  window.matchMedia = ((query: string) => ({
    matches: false, media: query, onchange: null, addEventListener: noop, removeEventListener: noop, addListener: noop, removeListener: noop, dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
}
class NoopObserver { observe = noop; unobserve = noop; disconnect = noop; takeRecords = () => []; }
globalThis.ResizeObserver ??= NoopObserver as unknown as typeof ResizeObserver;
globalThis.IntersectionObserver ??= NoopObserver as unknown as typeof IntersectionObserver;
Element.prototype.scrollIntoView ??= noop;
Element.prototype.scrollTo ??= noop as never;
