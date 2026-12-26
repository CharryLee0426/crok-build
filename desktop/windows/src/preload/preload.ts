// Exposes `window.crok` (shared/ipc.ts DesktopBridge) to the sandboxed renderer. Nothing else of
// Node or Electron reaches the page.
import { contextBridge, ipcRenderer, webUtils, type IpcRendererEvent } from "electron";
import { CHANNELS, type DesktopBridge } from "../shared/ipc";

function subscribe<A extends unknown[]>(channel: string, listener: (...args: A) => void): () => void {
  const wrapped = (_event: IpcRendererEvent, ...args: unknown[]) => listener(...(args as A));
  ipcRenderer.on(channel, wrapped);
  return () => { ipcRenderer.removeListener(channel, wrapped); };
}

const invoke = <T>(channel: string, ...args: unknown[]) => ipcRenderer.invoke(channel, ...args) as Promise<T>;
let streams = 0;

const bridge: DesktopBridge = {
  app: {
    info: () => invoke(CHANNELS.appInfo),
    onMenu: (listener) => subscribe(CHANNELS.menu, listener),
    onSystemTheme: (listener) => subscribe(CHANNELS.systemTheme, listener),
    setTitleBar: (colors) => ipcRenderer.send(CHANNELS.titleBar, colors),
    setBadge: (count) => ipcRenderer.send(CHANNELS.badge, count),
    notify: (title, body) => ipcRenderer.send(CHANNELS.notify, title, body),
    quit: () => ipcRenderer.send(CHANNELS.quit),
    toggleFullScreen: () => ipcRenderer.send(CHANNELS.fullScreen),
    relaunch: () => ipcRenderer.send(CHANNELS.relaunch),
    onOpenPath: (listener) => subscribe(CHANNELS.openPathEvent, listener),
    onBrowserTab: (listener) => subscribe(CHANNELS.browserTab, listener),
  },
  harness: {
    locate: (projectPath) => invoke(CHANNELS.harnessLocate, projectPath),
    start: (launch) => invoke(CHANNELS.harnessStart, launch),
    send: (id, line) => ipcRenderer.send(CHANNELS.harnessSend, id, line),
    stop: (id) => ipcRenderer.send(CHANNELS.harnessStop, id),
    onMessages: (listener) => subscribe(CHANNELS.harnessMessages, listener),
    onStderr: (listener) => subscribe(CHANNELS.harnessStderr, listener),
    onClose: (listener) => subscribe(CHANNELS.harnessClose, listener),
  },
  cli: {
    run: (args, options) => invoke(CHANNELS.cliRun, args, options),
    stream: async (args, listener, options) => {
      streams += 1;
      const id = `stream-${Date.now()}-${streams}`;
      const off = subscribe<[string, string]>(CHANNELS.cliStreamLine, (streamID, line) => { if (streamID === id) listener(line); });
      try { return await invoke(CHANNELS.cliStream, id, args, options); } finally { off(); }
    },
  },
  state: {
    load: () => invoke(CHANNELS.stateLoad),
    save: (state) => invoke(CHANNELS.stateSave, state),
    loadTranscript: (id) => invoke(CHANNELS.transcriptLoad, id),
    saveTranscript: (id, messages) => invoke(CHANNELS.transcriptSave, id, messages),
    deleteTranscript: (id) => invoke(CHANNELS.transcriptDelete, id),
    preferences: () => invoke(CHANNELS.preferences),
    setPreferences: (values) => invoke(CHANNELS.setPreferences, values),
  },
  dialog: {
    openFolder: () => invoke(CHANNELS.openFolder),
    openFiles: (options) => invoke(CHANNELS.openFiles, options),
    save: (name, content) => invoke(CHANNELS.saveDialog, name, content),
    confirm: (message, detail, buttons) => invoke(CHANNELS.confirm, message, detail, buttons),
  },
  fs: {
    stat: (paths) => invoke(CHANNELS.fsStat, paths),
    list: (directory) => invoke(CHANNELS.fsList, directory),
    readText: (path, maxBytes) => invoke(CHANNELS.fsReadText, path, maxBytes),
    writeText: (path, text) => invoke(CHANNELS.fsWriteText, path, text),
    readImage: (path) => invoke(CHANNELS.fsReadImage, path),
    prepareImage: (data, mimeType) => invoke(CHANNELS.fsPrepareImage, data, mimeType),
    sessionUsage: (cwd, sessionID) => invoke(CHANNELS.fsSessionUsage, cwd, sessionID),
    subagentRecord: (cwd, sessionID, subagentID) => invoke(CHANNELS.fsSubagentRecord, cwd, sessionID, subagentID),
    savedPlan: (home, cwd, sessionID) => invoke(CHANNELS.fsSavedPlan, home, cwd, sessionID),
    configText: () => invoke(CHANNELS.fsConfig),
    writeConfig: (text) => invoke(CHANNELS.fsWriteConfig, text),
    exists: (path) => invoke(CHANNELS.fsExists, path),
    pathForFile: (file) => webUtils.getPathForFile(file),
    searchFiles: (root, query, limit) => invoke(CHANNELS.fsSearch, root, query, limit),
  },
  shell: {
    openPath: (path) => invoke(CHANNELS.openPath, path),
    openExternal: (url) => invoke(CHANNELS.openExternal, url),
    showInFolder: (path) => ipcRenderer.send(CHANNELS.showInFolder, path),
  },
  git: {
    status: (cwd) => invoke(CHANNELS.gitStatus, cwd),
    diff: (cwd, path, staged) => invoke(CHANNELS.gitDiff, cwd, path, staged),
    branches: (cwd) => invoke(CHANNELS.gitBranches, cwd),
    checkout: (cwd, branch, create) => invoke(CHANNELS.gitCheckout, cwd, branch, create),
    log: (cwd, limit) => invoke(CHANNELS.gitLog, cwd, limit),
    show: (cwd, hash) => invoke(CHANNELS.gitShow, cwd, hash),
    commit: (cwd, message, all) => invoke(CHANNELS.gitCommit, cwd, message, all),
    stage: (cwd, paths, stage) => invoke(CHANNELS.gitStage, cwd, paths, stage),
    discard: (cwd, paths) => invoke(CHANNELS.gitDiscard, cwd, paths),
    run: (cwd, args) => invoke(CHANNELS.gitRun, cwd, args),
  },
  terminal: {
    create: (options) => invoke(CHANNELS.termCreate, options),
    write: (id, data) => ipcRenderer.send(CHANNELS.termWrite, id, data),
    resize: (id, cols, rows) => ipcRenderer.send(CHANNELS.termResize, id, cols, rows),
    kill: (id) => ipcRenderer.send(CHANNELS.termKill, id),
    onData: (listener) => subscribe(CHANNELS.termData, listener),
    onExit: (listener) => subscribe(CHANNELS.termExit, listener),
  },
  accounts: {
    status: () => invoke(CHANNELS.accountsStatus),
  },
  cliTool: {
    status: () => invoke(CHANNELS.cliToolStatus),
    install: () => invoke(CHANNELS.cliToolInstall),
  },
  trace: {
    locate: (cwd, sessionID) => invoke(CHANNELS.traceLocate, cwd, sessionID),
    export: (request) => invoke(CHANNELS.traceExport, request),
    cancel: (requestID) => ipcRenderer.send(CHANNELS.traceCancel, requestID),
    discard: (file) => ipcRenderer.send(CHANNELS.traceDiscard, file),
    save: (file, defaultName) => invoke(CHANNELS.traceSave, file, defaultName),
  },
  memory: {
    mode: () => invoke(CHANNELS.memoryMode),
    save: (text, mode) => invoke(CHANNELS.memorySave, text, mode),
  },
  web: {
    releaseNotes: () => invoke(CHANNELS.releaseNotes),
    pullRequests: (cwd, branch) => invoke(CHANNELS.pullRequests, cwd, branch),
    image: (url) => invoke(CHANNELS.webImage, url),
  },
};

contextBridge.exposeInMainWorld("crok", bridge);
