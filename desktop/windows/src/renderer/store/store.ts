// The app's state and its core flows: a port of the macOS AppStore (AppStore.swift). Projects and
// tasks, each task's harness connection (initialize → authenticate → session/new or session/load),
// sending prompts, streaming session updates into the transcript, approvals, questions, models and
// thinking levels. Commands, panels and sheets are in actions.ts.
import { create } from "zustand";
import { AcpClient, AcpError, HELPER_ENVIRONMENT, unwrapExtension, type JsonObject } from "@shared/acp-client";
import { parseCommands, splitCommand, turnPolicy, type SlashCommand } from "@shared/commands";
import type { DeviceCall } from "@shared/device-call";
import { approvalDetail, deviceCall } from "@shared/device-call";
import type { FeaturePanel, FeatureRow } from "@shared/features";
import { DEFAULT_PREFERENCES, type AppInfo, type DesktopBridge, type HarnessInfo, type Preferences } from "@shared/ipc";
import { parseLanguage, setLanguage, setSystemLocale, t } from "@shared/l10n";
import type { SessionCost } from "@shared/overview";
import { promptBlocks, messageAttachment, type PromptAttachment } from "@shared/prompt";
import { startedHereIsWorking, type StartedHereSession } from "@shared/remote";
import {
  applySubagentUpdate, configChoices, parseGoal, parseModels, parsePlan, parseQuestion, parseTeam,
  type A2ATeam, type AgentQuestion, type GoalState, type ModelOption, type PermissionOption, type PlanEntry, type SubagentState,
} from "@shared/session";
import { emptyState, isRemoteSession, normalizeState, titleFrom, DEFAULT_TITLE, REMOTE_PROJECT_ID, type Conversation, type DesktopState, type Project } from "@shared/state";
import { cacheMissText, observeUpdate, parseHarnessUsage, TokenMeter, type ContextUsage, type MeterEvent, type SavedTokenUsage, type TokenCounts } from "@shared/tokens";
import { applyUpdate, message, newId, sameContent, type Message } from "@shared/transcript";
import type { UsageTab } from "@shared/usage";
import { IpcTransport } from "./transport";

declare global {
  interface Window { crok: DesktopBridge }
}

declare const __CROK_VERSION__: string;
export const APP_VERSION: string = typeof __CROK_VERSION__ === "string" ? __CROK_VERSION__ : "0.0.0-dev";

export const bridge = (): DesktopBridge => window.crok;

// ---- Types ----

export type ApprovalKind = "permission" | "folder" | "plan";
export interface Approval {
  id: string;
  requestedAt?: number;
  requestID: number | string;
  kind: ApprovalKind;
  title: string;
  detail: string;
  options: PermissionOption[];
  device?: DeviceCall | null;
  toolCallID?: string;
}

export interface QuestionRequest { id: string; requestID: number | string; questions: AgentQuestion[]; toolCallID?: string; requestedAt?: number }

export interface QueuedPrompt { id: string; text: string; attachments: PromptAttachment[] }

export interface RunState {
  reviewedAt?: number;
  isRunning: boolean;
  isConfiguring: boolean;
  phase: string;
  approvals: Approval[];
  questions: QuestionRequest[];
  models: ModelOption[];
  modes: ModelOption[];
  modelID: string;
  modeID: string;
  reasoningOptions: ModelOption[];
  reasoningID: string;
  plan: PlanEntry[];
  commands: SlashCommand[];
  commandsLoaded: boolean;
  availableTools: string[] | null;
  goal: GoalState | null;
  subagents: SubagentState[];
  teams: A2ATeam[];
  queue: QueuedPrompt[];
  compaction: { running: boolean; text: string } | null;
  startedAt: number | null;
}

export const emptyRun = (): RunState => ({
  isRunning: false, isConfiguring: false, phase: "Ready", approvals: [], questions: [], models: [], modes: [], modelID: "", modeID: "",
  reasoningOptions: [], reasoningID: "", plan: [], commands: [], commandsLoaded: false, availableTools: null, goal: null, subagents: [],
  teams: [], queue: [], compaction: null, startedAt: null,
});

export type SidePanelTab = "files" | "changes" | "terminal" | "browser" | "sideChat" | "overview";

export type Sheet =
  | { kind: "resume" } | { kind: "usage"; tab?: UsageTab } | { kind: "shortcuts" } | { kind: "rename"; id: string } | { kind: "rewind" }
  | { kind: "text"; title: string; text: string; markdown?: boolean } | { kind: "tasks" } | { kind: "doctor"; args?: string }
  | { kind: "feedback"; text?: string } | { kind: "releaseNotes" } | { kind: "about" } | { kind: "update" } | { kind: "theme" }
  | { kind: "history" } | { kind: "find"; query?: string } | { kind: "jump" } | { kind: "editPrompt" } | { kind: "queue" }
  | { kind: "tutorial" } | { kind: "gitGraph" } | { kind: "dashboard" } | { kind: "remember"; text?: string }
  /** The selected task's trace explorer (/trace), exported and shown as a self-contained HTML page. */
  | { kind: "trace" }
  /** One subagent's final answer, at the conversation's size. */
  | { kind: "subagentAnswer"; id: string };

export interface Banner { text: string; tone: "info" | "error" | "success" }

/** One task's session cost and token totals, as last read from its harness or `usage.json`. */
export interface SessionUsageState { sessionID: string | null; cost: SessionCost | null; tokens: TokenCounts | null }

export interface StoreState {
  ready: boolean;
  info: AppInfo | null;
  prefs: Preferences;
  systemIsDark: boolean;
  state: DesktopState;
  /** Live activity on this computer reported by the relay, keyed by local session id. */
  startedHere: Map<string, StartedHereSession>;
  transcripts: Record<string, Message[]>;
  runs: Record<string, RunState>;
  /** The models and commands of the selected project when no task is selected. */
  catalog: RunState;
  meters: Record<string, MeterEvent>;
  /** Each task's session cost and token totals, read again as its responses and subagents bill. */
  sessionUsage: Record<string, SessionUsageState>;
  harness: HarnessInfo | null;
  draft: string;
  drafts: Record<string, string>;
  attachments: Record<string, PromptAttachment[]>;
  banner: Banner | null;
  sheet: Sheet | null;
  featurePanel: FeaturePanel | null;
  featureRows: FeatureRow[];
  featureLoading: boolean;
  featureError: string | null;
  featureNotice: string | null;
  showSidebar: boolean;
  showInbox: boolean;
  sidePanel: SidePanelTab | null;
  palette: "commands" | "tasks" | null;
  settingsOpen: boolean;
  settingsTab: string;
  unread: string[];
  minimalMode: boolean;
  sidebarSearch: string;
  workspaceRevision: number;
  browserAddress: string | null;
  sideChats: Record<string, { role: "question" | "answer" | "failure"; text: string; id: string }[]>;
  /** The Overview card floating over the conversation's top-right corner (macOS OverviewPanel). */
  showOverview: boolean;
}

const initialPrefs: Preferences = { ...DEFAULT_PREFERENCES };

export const useStore = create<StoreState>(() => ({
  ready: false, info: null, prefs: initialPrefs, systemIsDark: false, state: emptyState(), transcripts: {}, runs: {}, catalog: emptyRun(),
  meters: {}, sessionUsage: {}, harness: null, draft: "", drafts: {}, attachments: {}, banner: null, sheet: null, featurePanel: null, featureRows: [],
  featureLoading: false, featureError: null, featureNotice: null, showSidebar: true, sidePanel: null, palette: null, settingsOpen: false,
  settingsTab: "general", unread: [], minimalMode: false, sidebarSearch: "", workspaceRevision: 0, browserAddress: null, sideChats: {},
  showOverview: false, showInbox: false, startedHere: new Map(),
}));

const get = () => useStore.getState();
const set = (partial: Partial<StoreState> | ((s: StoreState) => Partial<StoreState>)) => useStore.setState(partial);

// ---- Connection bookkeeping (not rendered) ----

const clients = new Map<string, AcpClient>();
const loaded = new Set<string>();
const operationIDs = new Map<string, string>();
const remoteTurns = new Map<string, string>();
const replaying = new Set<string>();
const replayBuffers = new Map<string, Message[]>();
const pendingPrompts = new Map<string, Message>();
const cancellationRequested = new Set<string>();
const cancellationFallbacks = new Map<string, ReturnType<typeof setTimeout>>();
const pendingModes = new Map<string, string>();
const transcriptQueue = new Map<string, JsonObject[]>();
let transcriptFlush: ReturnType<typeof setTimeout> | null = null;
let harnessMeta: { initialize?: JsonObject; authMethods?: JsonObject[] } = {};

export const connectionInfo = () => ({ clients, loaded, harnessMeta });

class Cancelled extends Error { constructor() { super("Cancelled"); } }

// ---- Selectors ----

let remoteProjectCache: Project | null = null;
/** The folder tasks of other computers run their harness in: the session's own folder is on the other computer. */
export function remoteProject(s: StoreState = get()): Project {
  const base = (s.info?.userData ?? "").replace(/[\\/]+$/, "");
  const path = `${base}${s.info?.platform === "win32" ? "\\" : "/"}remote-tasks`;
  if (remoteProjectCache?.path !== path) remoteProjectCache = { id: REMOTE_PROJECT_ID, path };
  return remoteProjectCache;
}
/** A project by id, the remote tasks' one included. */
export function projectRecord(id: string | null | undefined, s: StoreState = get()): Project | null {
  if (!id) return null;
  if (id === REMOTE_PROJECT_ID) return remoteProject(s);
  return s.state.projects.find((p) => p.id === id) ?? null;
}
export const selectedProject = (s: StoreState = get()): Project | null => projectRecord(s.state.selectedProjectID, s);
export const selectedTask = (s: StoreState = get()): Conversation | null =>
  s.state.conversations.find((c) => c.id === s.state.selectedConversationID) ?? null;
export const taskByID = (id: string, s: StoreState = get()): Conversation | null => s.state.conversations.find((c) => c.id === id) ?? null;
export const projectOf = (task: Conversation, s: StoreState = get()): Project | null => projectRecord(task.projectID, s);
export const currentRun = (s: StoreState = get()): RunState => {
  const id = s.state.selectedConversationID;
  return id ? s.runs[id] ?? s.catalog : s.catalog;
};
export const draftKey = (s: StoreState = get()): string =>
  s.state.selectedConversationID ? `task:${s.state.selectedConversationID}` : `project:${s.state.selectedProjectID ?? ""}`;

export function setBanner(text: string | null, tone: Banner["tone"] = "info"): void {
  set({ banner: text ? { text, tone } : null });
}

export function updateRun(id: string, change: (run: RunState) => Partial<RunState>): void {
  set((s) => {
    const run = s.runs[id] ?? emptyRun();
    const patch = change(run);
    if (patch.phase === "Needs attention") patch.reviewedAt = undefined;
    return { runs: { ...s.runs, [id]: { ...run, ...patch } } };
  });
}

function updateTask(id: string, change: (task: Conversation) => Partial<Conversation>): void {
  set((s) => ({ state: { ...s.state, conversations: s.state.conversations.map((c) => (c.id === id ? { ...c, ...change(c) } : c)) } }));
  scheduleSave();
}

export function setState(change: (state: DesktopState) => Partial<DesktopState>): void {
  set((s) => ({ state: { ...s.state, ...change(s.state) } }));
  scheduleSave();
}

// ---- Persistence ----

let saveTimer: ReturnType<typeof setTimeout> | null = null;
const transcriptTimers = new Map<string, ReturnType<typeof setTimeout>>();

export function scheduleSave(): void {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => { saveTimer = null; void bridge().state.save(get().state); }, 250);
}

function scheduleTranscriptSave(id: string): void {
  const timer = transcriptTimers.get(id);
  if (timer) clearTimeout(timer);
  transcriptTimers.set(id, setTimeout(() => {
    transcriptTimers.delete(id);
    const messages = get().transcripts[id];
    if (messages) void bridge().state.saveTranscript(id, messages);
  }, 800));
}

export async function flushSaves(): Promise<void> {
  if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; await bridge().state.save(get().state); }
  for (const [id, timer] of transcriptTimers) {
    clearTimeout(timer);
    transcriptTimers.delete(id);
    const messages = get().transcripts[id];
    if (messages) await bridge().state.saveTranscript(id, messages);
  }
}

export async function ensureTranscript(id: string): Promise<Message[]> {
  const existing = get().transcripts[id];
  if (existing) return existing;
  const file = (await bridge().state.loadTranscript(id)) as { messages?: Message[] } | null;
  const messages = Array.isArray(file?.messages) ? file!.messages : [];
  if (!get().transcripts[id]) set((s) => ({ transcripts: { ...s.transcripts, [id]: messages } }));
  return get().transcripts[id];
}

export function setTranscript(id: string, messages: Message[]): void {
  set((s) => ({ transcripts: { ...s.transcripts, [id]: messages } }));
  scheduleTranscriptSave(id);
}

export function appendMessage(id: string, entry: Message): void {
  const current = get().transcripts[id] ?? [];
  setTranscript(id, [...current, entry]);
}

// ---- Startup ----

export async function initialize(): Promise<void> {
  const api = bridge();
  const [info, prefs, raw] = await Promise.all([api.app.info(), api.state.preferences(), api.state.load()]);
  setSystemLocale(info.locale);
  setLanguage(parseLanguage(prefs.language));
  const state = normalizeState(raw);
  set({
    info, prefs, systemIsDark: info.systemIsDark, state, ready: true,
    showSidebar: true,
    catalog: { ...emptyRun(), models: state.modelCatalog, modelID: state.selectedModelID ?? "", reasoningID: state.selectedReasoningID ?? "" },
  });
  refreshCatalogReasoning();
  api.app.onSystemTheme((dark) => set({ systemIsDark: dark }));
  api.app.onOpenPath((path) => openProjectPath(path));
  const harness = await api.harness.locate(selectedProject()?.path);
  set({ harness });
  const selected = state.selectedConversationID;
  if (selected) {
    await ensureTranscript(selected);
    restoreMeter(selected);
  }
  window.addEventListener("beforeunload", () => { void flushSaves(); });
  void prepareSessionOptions();
}

export async function setPreferences(values: Partial<Preferences>): Promise<void> {
  set((s) => ({ prefs: { ...s.prefs, ...values } }));
  if (values.language !== undefined) setLanguage(parseLanguage(values.language));
  const saved = await bridge().state.setPreferences(values);
  set({ prefs: saved });
  if (values.harnessPath !== undefined) set({ harness: await bridge().harness.locate(selectedProject()?.path) });
}

// ---- Projects and tasks ----

export async function addProject(): Promise<void> {
  const path = await bridge().dialog.openFolder();
  if (path) openProjectPath(path);
}

export function openProjectPath(path: string): void {
  const s = get();
  const norm = (p: string) => p.replace(/[\\/]+$/, "").toLowerCase();
  let project = s.state.projects.find((p) => norm(p.path) === norm(path));
  if (!project) {
    project = { id: newId(), path };
    const created = project;
    setState((st) => ({ projects: [...st.projects, created] }));
  }
  selectProject(project.id);
}

export function removeProject(id: string): void {
  for (const task of get().state.conversations.filter((c) => c.projectID === id)) forgetTask(task.id);
  setState((st) => ({
    projects: st.projects.filter((p) => p.id !== id),
    conversations: st.conversations.filter((c) => c.projectID !== id),
    selectedProjectID: st.selectedProjectID === id ? st.projects.find((p) => p.id !== id)?.id ?? null : st.selectedProjectID,
    selectedConversationID: st.conversations.find((c) => c.id === st.selectedConversationID)?.projectID === id ? null : st.selectedConversationID,
  }));
}

export function selectProject(id: string): void {
  stashDraft();
  setState(() => ({ selectedProjectID: id, selectedConversationID: null }));
  restoreDraft();
  void bridge().harness.locate(selectedProject()?.path).then((harness) => set({ harness }));
  void prepareSessionOptions();
}

export function selectTask(id: string): void {
  const task = taskByID(id);
  if (!task) return;
  stashDraft();
  setState(() => ({ selectedProjectID: task.projectID, selectedConversationID: id }));
  updateRun(id, () => ({ reviewedAt: Date.now() }));
  set((s) => ({ unread: s.unread.filter((u) => u !== id), featurePanel: null }));
  restoreDraft();
  void ensureTranscript(id).then(() => {
    restoreMeter(id);
    if (!clients.has(id) && task.sessionID && !get().runs[id]?.isRunning) void warmConnection(id);
  });
}

export function newTask(): void {
  stashDraft();
  setState(() => ({ selectedConversationID: null }));
  set({ featurePanel: null });
  restoreDraft();
  void prepareSessionOptions();
}

export function renameTask(id: string, title: string): void {
  const trimmed = title.trim();
  if (!trimmed) return;
  updateTask(id, () => ({ title: trimmed }));
  const task = taskByID(id);
  const client = clients.get(id);
  if (client && task?.sessionID && loaded.has(id)) {
    void client.request("_x.ai/session/rename", { sessionId: task.sessionID, title: trimmed }).catch(() => undefined);
  }
}

export function togglePin(id: string): void {
  const task = taskByID(id);
  if (!task) return;
  setState((st) => ({
    conversations: st.conversations.map((c) => (c.id === id ? { ...c, isPinned: !c.isPinned } : c)),
    pinnedOrder: task.isPinned ? st.pinnedOrder.filter((p) => p !== id) : st.pinnedOrder,
  }));
}

export function archiveTask(id: string, archived = true): void {
  updateTask(id, () => ({ isArchived: archived, isPinned: false }));
  if (archived && get().state.selectedConversationID === id) setState(() => ({ selectedConversationID: null }));
}

export function deleteTask(id: string): void {
  const task = taskByID(id);
  forgetTask(id);
  setState((st) => ({
    conversations: st.conversations.filter((c) => c.id !== id),
    selectedConversationID: st.selectedConversationID === id ? null : st.selectedConversationID,
    deletedSessionIDs: task?.sessionID ? [...st.deletedSessionIDs, task.sessionID] : st.deletedSessionIDs,
    pinnedOrder: st.pinnedOrder.filter((p) => p !== id),
  }));
  void bridge().state.deleteTranscript(id);
}

function forgetTask(id: string): void {
  stopOperation(id, "Stopped");
  set((s) => {
    const transcripts = { ...s.transcripts }; delete transcripts[id];
    const runs = { ...s.runs }; delete runs[id];
    const meters = { ...s.meters }; delete meters[id];
    const sessionUsage = { ...s.sessionUsage }; delete sessionUsage[id];
    return { transcripts, runs, meters, sessionUsage };
  });
}

export function moveTask(listKey: string, ids: string[]): void {
  if (listKey === "pinned") setState(() => ({ pinnedOrder: ids }));
  else setState((st) => ({ taskOrder: { ...st.taskOrder, [listKey]: ids } }));
}

export function toggleProjectExpanded(id: string): void {
  setState((st) => ({
    collapsedProjectIDs: st.collapsedProjectIDs.includes(id) ? st.collapsedProjectIDs.filter((p) => p !== id) : [...st.collapsedProjectIDs, id],
  }));
}

// ---- Drafts ----

function stashDraft(): void {
  const s = get();
  const key = draftKey(s);
  set({ drafts: { ...s.drafts, [key]: s.draft } });
}

function restoreDraft(): void {
  const s = get();
  set({ draft: s.drafts[draftKey(s)] ?? "" });
}

export function setDraft(text: string): void { set({ draft: text }); }

export function setAttachments(list: PromptAttachment[]): void {
  const s = get();
  set({ attachments: { ...s.attachments, [draftKey(s)]: list } });
}

/** One empty list for selectors: zustand re-renders whenever a selector returns a new reference. */
export const EMPTY = Object.freeze([]) as unknown as never[];

export const currentAttachments = (s: StoreState = get()): PromptAttachment[] => s.attachments[draftKey(s)] ?? EMPTY;

// ---- Harness ----

export async function harnessPath(): Promise<string> {
  const located = get().harness ?? (await bridge().harness.locate(selectedProject()?.path));
  if (!get().harness) set({ harness: located });
  return located.path;
}

export async function initializeClient(client: AcpClient): Promise<JsonObject> {
  const result = await client.request("initialize", {
    protocolVersion: 1,
    clientInfo: { name: "grok-desktop", title: "Crok Desktop", version: APP_VERSION },
    clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false, _meta: { "x.ai/folderTrust": { interactive: true } } },
    _meta: { clientType: "grok_desktop", clientIdentifier: "grok-desktop", clientVersion: APP_VERSION, startupHints: { nonInteractive: false } },
  }, { timeout: 60 });
  harnessMeta = { initialize: (result._meta as JsonObject) ?? {}, authMethods: (result.authMethods as JsonObject[]) ?? [] };
  return result;
}

export async function authenticate(client: AcpClient, initial: JsonObject): Promise<void> {
  const methods = Array.isArray(initial.authMethods) ? (initial.authMethods as JsonObject[]) : [];
  const preferred = (initial._meta as JsonObject | undefined)?.defaultAuthMethodId;
  const offered = new Set(methods.map((m) => m.id).filter((id): id is string => typeof id === "string"));
  const supported = ["xai.api_key"];
  const method = [...(typeof preferred === "string" ? [preferred] : []), ...supported].find((m) => supported.includes(m) && offered.has(m));
  if (!method) {
    throw new Error(t("no_provider_windows", "No model provider is signed in. Open Settings and connect one under Accounts (OpenAI Codex, OpenRouter, DeepSeek, the Meta Model API, a GLM Coding Plan, or the Claude API), then try again."));
  }
  await client.request("authenticate", { methodId: method, _meta: { headless: true } }, { timeout: 60 });
}

/** A helper harness for one request (command catalogs, panels without a task, history). */
export async function withHelper<T>(cwd: string, work: (client: AcpClient) => Promise<T>): Promise<T> {
  const executable = await harnessPath();
  const client = new AcpClient(new IpcTransport(bridge()));
  client.onRequest = (id, method) => client.respondError(id, -32601, `Unsupported client method: ${method}`);
  try {
    await client.start({ executable, cwd, env: HELPER_ENVIRONMENT });
    const initial = await initializeClient(client);
    await authenticate(client, initial);
    return await work(client);
  } finally { client.stop(); }
}

// ---- Model catalog (no task selected) ----

let catalogLoading: string | null = null;

export async function prepareSessionOptions(): Promise<void> {
  const project = selectedProject();
  if (!project || get().state.selectedConversationID || catalogLoading === project.id) return;
  if (!(await harnessPath())) return;
  catalogLoading = project.id;
  set((s) => ({ catalog: { ...s.catalog, isConfiguring: s.catalog.models.length === 0 } }));
  try {
    await withHelper(project.path, async (client) => {
      const models = unwrapExtension(await client.request("_x.ai/models/list", {}, { timeout: 60 }).catch(() => ({} as JsonObject)));
      const list = parseModels(models.modelState ?? models);
      const commands = await client.request("_x.ai/commands/list", { cwd: project.path }).then(unwrapExtension).catch(() => null);
      set((s) => ({
        catalog: {
          ...s.catalog,
          models: list.length ? list : s.catalog.models,
          modelID: s.state.selectedModelID && list.some((m) => m.id === s.state.selectedModelID) ? s.state.selectedModelID
            : (typeof (models.modelState as JsonObject | undefined)?.currentModelId === "string" ? (models.modelState as JsonObject).currentModelId as string
              : typeof models.currentModelId === "string" ? models.currentModelId : list[0]?.id ?? s.catalog.modelID),
          commands: commands ? parseCommands(commands.commands) : s.catalog.commands,
          commandsLoaded: commands ? true : s.catalog.commandsLoaded,
          availableTools: commands && Array.isArray(commands.tools) ? (commands.tools as string[]) : s.catalog.availableTools,
        },
      }));
      if (list.length) rememberModelCatalog(list);
      refreshCatalogReasoning();
    });
  } catch (error) {
    if (!get().state.selectedConversationID) set((s) => ({ catalog: { ...s.catalog, phase: errorText(error) } }));
  } finally {
    catalogLoading = null;
    set((s) => ({ catalog: { ...s.catalog, isConfiguring: false } }));
  }
}

function refreshCatalogReasoning(): void {
  set((s) => {
    const model = s.catalog.models.find((m) => m.id === s.catalog.modelID);
    const options = model?.reasoningOptions ?? [];
    const preferred = s.state.selectedReasoningID;
    const reasoningID = (preferred && options.find((o) => o.id === preferred)?.id) || model?.defaultReasoningID || "";
    return { catalog: { ...s.catalog, reasoningOptions: options, reasoningID } };
  });
}

function rememberModelCatalog(models: ModelOption[]): void {
  if (!models.length) return;
  if (JSON.stringify(get().state.modelCatalog) === JSON.stringify(models)) return;
  setState(() => ({ modelCatalog: models }));
}

export function modelOption(id: string, s: StoreState = get()): ModelOption | undefined {
  if (!id) return undefined;
  return currentRun(s).models.find((m) => m.id === id) ?? s.catalog.models.find((m) => m.id === id) ?? s.state.modelCatalog.find((m) => m.id === id);
}

// ---- Operations ----

function beginOperation(id: string, phase: string): string {
  flushTranscript(id);
  const operationID = newId();
  operationIDs.set(id, operationID);
  const fallback = cancellationFallbacks.get(id);
  if (fallback) { clearTimeout(fallback); cancellationFallbacks.delete(id); }
  cancellationRequested.delete(id);
  updateRun(id, () => ({ isRunning: true, phase, approvals: [], questions: [], startedAt: Date.now() }));
  return operationID;
}

function checkOperation(id: string, operationID: string): void {
  if (operationIDs.get(id) !== operationID) throw new Cancelled();
}

function finishOperation(id: string, operationID: string): void {
  if (operationIDs.get(id) !== operationID) return;
  flushTranscript(id);
  operationIDs.delete(id);
  const fallback = cancellationFallbacks.get(id);
  if (fallback) { clearTimeout(fallback); cancellationFallbacks.delete(id); }
  cancellationRequested.delete(id);
  replaying.delete(id); replayBuffers.delete(id); pendingPrompts.delete(id);
  // A viewer may already have a permission card or question when session/load finishes.
  // The remote prompt owns those requests until it completes.
  if (remoteTurns.has(id)) {
    updateRun(id, () => ({ isRunning: true, isConfiguring: false, phase: "Working" }));
    return;
  }
  updateRun(id, () => ({ isRunning: false, isConfiguring: false, approvals: [], questions: [], startedAt: null }));
}

export function discardConnection(id: string): void {
  remoteTurns.delete(id);
  const client = clients.get(id);
  clients.delete(id);
  loaded.delete(id);
  client?.stop();
  updateRun(id, () => ({ approvals: [], questions: [] }));
}

export function stopOperation(id: string, phase: string): void {
  flushTranscript(id);
  operationIDs.delete(id);
  const fallback = cancellationFallbacks.get(id);
  if (fallback) { clearTimeout(fallback); cancellationFallbacks.delete(id); }
  cancellationRequested.delete(id);
  discardConnection(id);
  replaying.delete(id); replayBuffers.delete(id); pendingPrompts.delete(id);
  updateRun(id, () => ({ isRunning: false, isConfiguring: false, phase, startedAt: null }));
}

export function errorText(error: unknown): string {
  if (error instanceof AcpError || error instanceof Error) return error.message;
  return String(error);
}

// ---- Connecting ----

export async function connect(id: string, project: Project, operationID: string): Promise<AcpClient> {
  checkOperation(id, operationID);
  const existing = clients.get(id);
  if (existing && loaded.has(id)) {
    const mode = pendingModes.get(id);
    if (mode) {
      await existing.request("session/set_mode", { sessionId: taskByID(id)?.sessionID ?? "", modeId: mode });
      pendingModes.delete(id);
      updateRun(id, () => ({ modeID: mode }));
    }
    return existing;
  }
  existing?.stop();
  const executable = await harnessPath();
  if (!executable) throw new Error(t("harness_missing_windows", "The Crok runtime was not found. Reinstall Crok Desktop, or choose crok.exe in Settings."));
  const client = new AcpClient(new IpcTransport(bridge()));
  client.onNotification = (method, params) => { if (clients.get(id) === client) receive(method, params, id); };
  client.onRequest = (requestID, method, params) => { if (clients.get(id) === client) handleRequest(requestID, method, params, id, client); };
  client.onDisconnect = () => {
    if (clients.get(id) !== client) return;
    loaded.delete(id);
    clients.delete(id);
    updateRun(id, () => ({ phase: "Disconnected", approvals: [], questions: [] }));
    remoteReceiver?.("crok/disconnected", {}, id);
  };
  clients.set(id, client);
  carryOverMeter(id);
  await client.start({ executable, cwd: project.path });
  const initial = await initializeClient(client);
  checkOperation(id, operationID);
  const task = taskByID(id);
  const activity = task?.sessionID ? get().startedHere.get(task.sessionID) : undefined;
  if (activity?.relayID && startedHereIsWorking(activity)) {
    client.localViewer = { local: activity.sessionID, relay: activity.relayID };
  }
  const viewing = isRemoteSession(task?.sessionID) || !!client.localViewer;
  const meta = (initial._meta ?? {}) as JsonObject;
  if (meta.modelState) applyModels(meta.modelState as JsonObject, id);
  if (Array.isArray(meta.availableCommands)) updateRun(id, () => ({ commands: parseCommands(meta.availableCommands) }));
  // A relay viewer uses the host's model provider.
  if (viewing) await authenticate(client, initial).catch(() => undefined);
  else await authenticate(client, initial);
  checkOperation(id, operationID);
  const params: JsonObject = { cwd: project.path, mcpServers: [] };
  const sessionMeta = sessionMetaFor();
  if (Object.keys(sessionMeta).length) params._meta = sessionMeta;
  let result: JsonObject;
  if (task?.sessionID) {
    params.sessionId = task.sessionID;
    replayBuffers.set(id, []);
    replaying.add(id);
    try {
      result = await client.request("session/load", params, { timeout: 120 });
    } finally {
      if (operationIDs.get(id) === operationID) replaying.delete(id);
    }
    checkOperation(id, operationID);
    const running = (result._meta as JsonObject | undefined)?.["x.ai/runningPromptId"];
    if (viewing && typeof running === "string" && running && !remoteTurns.has(id)) remoteTurns.set(id, running);
    const pending = pendingPrompts.get(id);
    const replayed = [...(replayBuffers.get(id) ?? []), ...(pending ? [pending] : [])];
    const local = get().transcripts[id] ?? [];
    const lost = (replayBuffers.get(id) ?? []).length === 0 && local.length > 0;
    replayBuffers.delete(id);
    if (!lost && !sameContent(local, replayed)) setTranscript(id, replayed);
  } else {
    result = await client.request("session/new", params, { timeout: 120 });
    checkOperation(id, operationID);
    const session = result.sessionId;
    if (typeof session !== "string") throw new Error("The harness did not return a session ID.");
    updateTask(id, () => ({ sessionID: session }));
  }
  if (result.models) applyModels(result.models as JsonObject, id);
  const modes = result.modes as JsonObject | undefined;
  if (modes) {
    const available = (Array.isArray(modes.availableModes) ? modes.availableModes : []) as JsonObject[];
    updateRun(id, () => ({
      modes: available.filter((m) => typeof m.id === "string").map((m) => ({ id: m.id as string, name: (m.name as string) ?? (m.id as string), reasoningOptions: [], defaultReasoningID: "" })),
      modeID: typeof modes.currentModeId === "string" ? modes.currentModeId : "",
    }));
  }
  if (Array.isArray(result.configOptions)) applyConfigOptions(result.configOptions as JsonObject[], id);
  const desiredModel = taskByID(id)?.modelID;
  if (desiredModel && desiredModel !== get().runs[id]?.modelID && get().runs[id]?.models.some((m) => m.id === desiredModel)) {
    await updateConfig(client, id, "model", desiredModel).catch(() => undefined);
    checkOperation(id, operationID);
  }
  const desiredReasoning = taskByID(id)?.reasoningID;
  if (desiredReasoning && desiredReasoning !== get().runs[id]?.reasoningID && get().runs[id]?.reasoningOptions.some((o) => o.id === desiredReasoning)) {
    await updateConfig(client, id, "reasoning_effort", desiredReasoning).catch(() => undefined);
    checkOperation(id, operationID);
  }
  const mode = pendingModes.get(id);
  if (mode) {
    pendingModes.delete(id);
    await client.request("session/set_mode", { sessionId: taskByID(id)?.sessionID ?? "", modeId: mode });
    updateRun(id, () => ({ modeID: mode }));
  }
  await loadCommands(client, id, project).catch(() => undefined);
  loaded.add(id);
  persistSessionOptions(id);
  void import("./cost").then(({ refreshSessionCost }) => refreshSessionCost(id));
  return client;
}

/** `session/new`'s `_meta`: always-approve and auto mode chosen in the composer. */
let sessionMetaProvider: () => JsonObject = () => ({});
/** composer.ts supplies the permission mode every new or loaded session starts with. */
export function setSessionMetaProvider(provider: () => JsonObject): void { sessionMetaProvider = provider; }

function sessionMetaFor(): JsonObject {
  return { ...sessionMetaProvider() };
}

export async function loadCommands(client: AcpClient, id: string, project: Project): Promise<void> {
  const params: JsonObject = { cwd: project.path };
  const session = taskByID(id)?.sessionID;
  if (session) params.sessionId = session;
  const response = unwrapExtension(await client.request("_x.ai/commands/list", params));
  const commands = parseCommands(response.commands);
  const tools = Array.isArray(response.tools) ? (response.tools as string[]) : get().runs[id]?.availableTools ?? null;
  updateRun(id, () => ({ commands, commandsLoaded: true, availableTools: tools }));
}

/** Connects a task in the background when it is opened, so its first prompt does not wait. */
async function warmConnection(id: string): Promise<void> {
  const task = taskByID(id);
  const project = task ? projectOf(task) : null;
  if (!task || !project || clients.has(id) || get().runs[id]?.isRunning) return;
  const operationID = beginOperation(id, "Connecting");
  updateRun(id, () => ({ isConfiguring: true }));
  try {
    await connect(id, project, operationID);
    checkOperation(id, operationID);
    updateRun(id, () => ({ phase: "Ready" }));
  } catch (error) {
    if (operationIDs.get(id) === operationID) {
      discardConnection(id);
      if (!(error instanceof Cancelled)) updateRun(id, () => ({ phase: errorText(error) }));
    }
  } finally {
    finishOperation(id, operationID);
  }
}

/** A live session for a task (connecting it if needed), for side requests such as /btw or panels. */
export async function sessionFor(id: string): Promise<{ client: AcpClient; session: string }> {
  const task = taskByID(id);
  const project = task ? projectOf(task) : null;
  if (!task || !project) throw new Error("This task is no longer available.");
  const client = clients.get(id);
  if (client && loaded.has(id) && task.sessionID) return { client, session: task.sessionID };
  if (get().runs[id]?.isRunning) throw new Error("The task is still connecting. Try again when it is ready.");
  const operationID = beginOperation(id, "Connecting");
  updateRun(id, () => ({ isConfiguring: true }));
  try {
    const connected = await connect(id, project, operationID);
    const session = taskByID(id)?.sessionID;
    if (!session) throw new Error("The runtime did not create a session.");
    updateRun(id, () => ({ phase: "Ready" }));
    return { client: connected, session };
  } catch (error) {
    if (operationIDs.get(id) === operationID) { discardConnection(id); updateRun(id, () => ({ phase: "Needs attention" })); }
    throw error;
  } finally {
    finishOperation(id, operationID);
  }
}

/** The selected task's session, creating the task when none is selected. */
export async function featureSession(): Promise<{ client: AcpClient; id: string; session: string }> {
  const id = ensureConversation(DEFAULT_TITLE);
  if (!id) throw new Error(t("open_project_first", "Open a project first."));
  const { client, session } = await sessionFor(id);
  return { client, id, session };
}

export function ensureConversation(title: string): string | null {
  const s = get();
  if (s.state.selectedConversationID) return s.state.selectedConversationID;
  const project = selectedProject(s);
  if (!project) return null;
  const task: Conversation = {
    id: newId(), projectID: project.id, title, sessionID: null, updatedAt: Date.now(), isArchived: false, isPinned: false,
    modelID: s.catalog.modelID || s.state.selectedModelID, reasoningID: s.catalog.reasoningID || s.state.selectedReasoningID,
  };
  setState((st) => ({ conversations: [task, ...st.conversations], selectedConversationID: task.id }));
  set((st) => ({ transcripts: { ...st.transcripts, [task.id]: [] }, runs: { ...st.runs, [task.id]: { ...emptyRun(), models: st.catalog.models, modelID: task.modelID ?? "", reasoningOptions: st.catalog.reasoningOptions, reasoningID: task.reasoningID ?? "", commands: st.catalog.commands, availableTools: st.catalog.availableTools } } }));
  return task.id;
}

// ---- Sending ----

export interface SendOptions { displayText?: string; promptText?: string; requiredTool?: string; bypassDesktopCommands?: boolean }

export async function send(options: SendOptions = {}): Promise<void> {
  const s = get();
  const prompt = (options.displayText ?? s.draft).trim();
  const key = draftKey(s);
  const pendingAttachments = options.displayText === undefined ? s.attachments[key] ?? [] : [];
  const run = currentRun(s);
  const command = splitCommand(prompt);
  if (options.promptText === undefined && !options.bypassDesktopCommands && command) {
    const policy = run.isRunning ? turnPolicy(command.name, command.arguments) : "runNow";
    if (policy === "waitForIdle") {
      setBanner(`Wait for the current turn to finish or stop it before running /${command.name}.`);
      return;
    }
    if (policy === "runNow") {
      const { handleDesktopCommand } = await import("./actions");
      if (handleDesktopCommand(command.name, command.arguments)) {
        if (options.displayText === undefined) clearDraft(key);
        return;
      }
    }
  }
  if (command && command.name === "goal" && run.isRunning && ["status", "pause", "resume", "clear"].includes(command.arguments)) {
    clearDraft(key);
    const { goalAction } = await import("./actions");
    goalAction(command.arguments);
    return;
  }
  if (pendingAttachments.some((a) => a.kind === "image" && !a.data && !a.failure)) {
    setBanner("Images are still being prepared. Send again in a moment.");
    return;
  }
  const selectedID = s.state.selectedConversationID;
  if ((prompt || pendingAttachments.length) && run.isRunning && selectedID) {
    updateRun(selectedID, (r) => ({ queue: [...r.queue, { id: newId(), text: prompt, attachments: pendingAttachments }] }));
    if (options.displayText === undefined) clearDraft(key);
    set((st) => ({ attachments: { ...st.attachments, [key]: [] } }));
    return;
  }
  const project = selectedProject(s);
  if ((!prompt && !pendingAttachments.length) || !project || run.isRunning || run.isConfiguring) return;
  if (project.id === REMOTE_PROJECT_ID) {
    const remote = await import("./remote");
    const target = remote.remoteStartTarget();
    if (target) {
      if (options.displayText === undefined) set((st) => ({ attachments: { ...st.attachments, [key]: pendingAttachments } }));
      remote.startRemoteTask(prompt, options.promptText ?? prompt, target, pendingAttachments, key, options.displayText === undefined);
      return;
    }
  }
  if (options.promptText === undefined && !options.bypassDesktopCommands && command && run.commandsLoaded) {
    const known = run.commands.some((c) => c.name === command.name || c.aliases.includes(command.name));
    if (!known) {
      setBanner(`Unknown command /${command.name}. Open the command menu to see commands available in this project.`, "error");
      return;
    }
  }
  if (!(await harnessPath())) {
    setBanner(t("harness_missing_windows", "The Crok runtime was not found. Reinstall Crok Desktop, or choose crok.exe in Settings."), "error");
    return;
  }
  const attachments = options.displayText === undefined ? pendingAttachments : [];
  if (options.displayText === undefined) set((st) => ({ attachments: { ...st.attachments, [key]: [] } }));
  let id = selectedID;
  if (!id) id = ensureConversation(titleFrom(prompt || attachments[0]?.name || DEFAULT_TITLE));
  if (!id) return;
  await ensureTranscript(id);
  const optimistic = message("user", prompt, { createdAt: Date.now(), ...(attachments.length ? { attachments: attachments.map(messageAttachment) } : {}) });
  appendMessage(id, optimistic);
  pendingPrompts.set(id, optimistic);
  if (options.displayText === undefined) {
    clearDraft(key);
    // A new task takes over the project's prompt, so the prompt on screen is now this task's.
    const taskKey = `task:${id}`;
    set((st) => { const drafts = { ...st.drafts }; delete drafts[taskKey]; return { drafts, draft: draftKey(st) === taskKey ? "" : st.draft }; });
  }
  set({ banner: null });
  if (taskByID(id)?.title === DEFAULT_TITLE && prompt) updateTask(id, () => ({ title: titleFrom(prompt) }));
  await runPrompt(id, project, prompt, options, attachments);
}

function clearDraft(key: string): void {
  set((st) => {
    const drafts = { ...st.drafts }; delete drafts[key];
    return { drafts, draft: draftKey(st) === key ? "" : st.draft };
  });
}

async function runPrompt(id: string, project: Project, prompt: string, options: SendOptions, attachments: PromptAttachment[]): Promise<void> {
  const operationID = beginOperation(id, "Connecting");
  let stopped = false;
  try {
    const client = await connect(id, project, operationID);
    checkOperation(id, operationID);
    const session = taskByID(id)?.sessionID;
    if (!session) throw new Error("The harness did not return a session ID.");
    if (options.requiredTool && !get().runs[id]?.availableTools?.includes(options.requiredTool)) {
      throw new Error(`This runtime does not provide the ${options.requiredTool} tool required by ${prompt.split(" ")[0] ?? "this command"}.`);
    }
    const command = options.promptText === undefined ? splitCommand(prompt) : null;
    if (command && !get().runs[id]?.commands.some((c) => c.name === command.name || c.aliases.includes(command.name))) {
      throw new Error(`Command /${command.name} is not available in this session.`);
    }
    pendingPrompts.delete(id);
    updateRun(id, () => ({ phase: "Working" }));
    const blocks = promptBlocks(options.promptText ?? prompt, attachments);
    if (options.promptText !== undefined && blocks[0]) blocks[0]._meta = { displayText: prompt };
    const result = await client.request("session/prompt", { sessionId: session, prompt: blocks }, { timeout: null });
    checkOperation(id, operationID);
    flushTranscript(id);
    stopped = cancellationRequested.has(id) || result.stopReason === "cancelled";
    updateRun(id, () => ({ phase: stopped ? "Stopped" : "Ready" }));
    updateTask(id, () => ({ updatedAt: Date.now() }));
    if (get().state.selectedConversationID !== id) set((st) => ({ unread: st.unread.includes(id) ? st.unread : [...st.unread, id] }));
    if (!stopped) bridge().app.notify(taskByID(id)?.title ?? "Crok", t("notify_turn_done", "The task finished its turn."));
    set((st) => ({ workspaceRevision: st.workspaceRevision + 1 }));
  } catch (error) {
    if (operationIDs.get(id) !== operationID) return;
    stopped = error instanceof Cancelled || cancellationRequested.has(id);
    updateRun(id, () => ({ phase: stopped ? "Stopped" : "Needs attention" }));
    if (!stopped) {
      appendMessage(id, message("system", errorText(error), { createdAt: Date.now() }));
      if (splitCommand(prompt)) setBanner(errorText(error), "error");
    }
    discardConnection(id);
  } finally {
    finishOperation(id, operationID);
  }
  if (!stopped) void sendNextQueued(id);
}

/** After a turn ends, the first queued prompt runs (macOS ComposerFeatures.turnDidFinish). */
async function sendNextQueued(id: string): Promise<void> {
  const run = get().runs[id];
  if (!run || run.isRunning || !run.queue.length) return;
  const [next, ...rest] = run.queue;
  updateRun(id, () => ({ queue: rest }));
  const task = taskByID(id);
  const project = task ? projectOf(task) : null;
  if (!project) return;
  const command = splitCommand(next.text);
  if (command && get().state.selectedConversationID === id) {
    const { handleDesktopCommand } = await import("./actions");
    if (handleDesktopCommand(command.name, command.arguments)) { void sendNextQueued(id); return; }
  }
  await ensureTranscript(id);
  const optimistic = message("user", next.text, { createdAt: Date.now(), ...(next.attachments.length ? { attachments: next.attachments.map(messageAttachment) } : {}) });
  appendMessage(id, optimistic);
  pendingPrompts.set(id, optimistic);
  await runPrompt(id, project, next.text, {}, next.attachments);
}

/** A button or form on an A2UI card (macOS AppStore.sendA2uiAction): one `_x.ai/a2ui/action` turn. */
export async function sendA2uiAction(action: { surfaceId: string; name: string; sourceComponentId: string; context: Record<string, unknown>; dataModel?: unknown }, conversationID?: string): Promise<void> {
  const id = conversationID ?? get().state.selectedConversationID;
  const task = id ? taskByID(id) : null;
  const project = task ? projectOf(task) : null;
  if (!id || !task || !project) return;
  if (get().runs[id]?.isRunning) { setBanner("Wait for the current turn to finish before triggering another card action."); return; }
  set({ banner: null });
  const operationID = beginOperation(id, "Connecting");
  try {
    const client = await connect(id, project, operationID);
    checkOperation(id, operationID);
    const session = taskByID(id)?.sessionID;
    if (!session) throw new Error("The harness did not return a session ID.");
    updateRun(id, () => ({ phase: "Working" }));
    const params: JsonObject = { sessionId: session, surfaceId: action.surfaceId, name: action.name, sourceComponentId: action.sourceComponentId, context: action.context as JsonObject };
    if (action.dataModel !== undefined) params.dataModel = action.dataModel as JsonObject;
    const result = await client.request("_x.ai/a2ui/action", params, { timeout: null });
    checkOperation(id, operationID);
    flushTranscript(id);
    const stopped = cancellationRequested.has(id) || result.stopReason === "cancelled";
    updateRun(id, () => ({ phase: stopped ? "Stopped" : "Ready" }));
    updateTask(id, () => ({ updatedAt: Date.now() }));
    if (get().state.selectedConversationID !== id) set((st) => ({ unread: st.unread.includes(id) ? st.unread : [...st.unread, id] }));
    set((st) => ({ workspaceRevision: st.workspaceRevision + 1 }));
  } catch (error) {
    if (operationIDs.get(id) !== operationID) return;
    const stopped = error instanceof Cancelled || cancellationRequested.has(id);
    updateRun(id, () => ({ phase: stopped ? "Stopped" : "Needs attention" }));
    if (!stopped) { setBanner(`A2UI action failed: ${errorText(error)}`, "error"); discardConnection(id); }
  } finally {
    finishOperation(id, operationID);
  }
}

export function removeQueued(id: string, entryID: string): void {
  updateRun(id, (r) => ({ queue: r.queue.filter((q) => q.id !== entryID) }));
}

/** Sends a queued prompt into the running turn (`_x.ai/interject`) instead of waiting for it to end. */
export async function interject(id: string, entryID: string): Promise<void> {
  const run = get().runs[id];
  const entry = run?.queue.find((q) => q.id === entryID);
  const client = clients.get(id);
  const session = taskByID(id)?.sessionID;
  if (!entry || !client || !session) return;
  removeQueued(id, entryID);
  try {
    unwrapExtension(await client.request("_x.ai/interject", { sessionId: session, text: entry.text }));
    appendMessage(id, message("user", entry.text, { createdAt: Date.now() }));
  } catch {
    updateRun(id, (r) => ({ queue: [entry, ...r.queue] }));
  }
}

export function cancel(): void {
  const id = get().state.selectedConversationID;
  if (!id || !get().runs[id]?.isRunning) return;
  const client = clients.get(id);
  const session = taskByID(id)?.sessionID;
  if (!client || !loaded.has(id) || !session) { stopOperation(id, "Stopped"); return; }
  cancellationRequested.add(id);
  try {
    client.notify("session/cancel", { sessionId: session });
    for (const approval of get().runs[id]?.approvals ?? []) {
      const outcome = approval.kind === "folder" ? { outcome: "reject" } : approval.kind === "plan" ? { outcome: "cancelled" } : { outcome: { outcome: "cancelled" } };
      try { client.respond(approval.requestID, outcome); } catch { /* gone */ }
    }
    for (const question of get().runs[id]?.questions ?? []) { try { client.respond(question.requestID, { outcome: "cancelled" }); } catch { /* gone */ } }
    updateRun(id, () => ({ approvals: [], questions: [], phase: "Stopping" }));
    const operationID = operationIDs.get(id);
    cancellationFallbacks.set(id, setTimeout(() => {
      if (operationIDs.get(id) === operationID && clients.get(id) === client && get().runs[id]?.isRunning) stopOperation(id, "Stopped");
    }, 3000));
  } catch { stopOperation(id, "Stopped"); }
}

// ---- Incoming ----

let settingsReceiver: ((params: JsonObject) => void) | null = null;
export function setSettingsReceiver(receiver: (params: JsonObject) => void): void { settingsReceiver = receiver; }

type RemoteReceiver = (method: string, params: JsonObject, id: string) => boolean;
let remoteReceiver: RemoteReceiver | null = null;
/** remote.ts handles the remote-control notifications a task's harness sends (macOS AppStore.receiveRemote). */
export function setRemoteReceiver(receiver: RemoteReceiver): void { remoteReceiver = receiver; }

function receive(rawMethod: string, params: JsonObject, id: string): void {
  const method = rawMethod.startsWith("_") ? rawMethod.slice(1) : rawMethod;
  const task = taskByID(id);
  if (typeof params.sessionId === "string" && task?.sessionID && params.sessionId !== task.sessionID) return;
  if (remoteReceiver?.(method, params, id)) return;
  if (receiveFeature(method, params, id)) return;
  if (method === "x.ai/models/update") {
    const models = parseModels(params);
    updateRun(id, () => ({ models }));
    rememberModelCatalog(models);
    return;
  }
  if (method !== "session/update" || !params.update || typeof params.update !== "object") return;
  const update = params.update as JsonObject;
  const kind = typeof update.sessionUpdate === "string" ? update.sessionUpdate : "";
  observeMeter(params, update, id);
  switch (kind) {
    case "available_commands_update":
      updateRun(id, () => ({
        commands: parseCommands(update.availableCommands), commandsLoaded: true,
        availableTools: Array.isArray((update._meta as JsonObject | undefined)?.tools) ? ((update._meta as JsonObject).tools as string[]) : null,
      }));
      return;
    case "config_option_update":
      if (Array.isArray(update.configOptions)) { applyConfigOptions(update.configOptions as JsonObject[], id); if (loaded.has(id)) persistSessionOptions(id); }
      return;
    case "current_mode_update":
      updateRun(id, () => ({ modeID: typeof update.currentModeId === "string" ? update.currentModeId : "" }));
      return;
    case "plan":
      updateRun(id, () => ({ plan: parsePlan(update) }));
      return;
    case "session_info_update":
      if (typeof update.title === "string" && update.title.trim()) updateTask(id, () => ({ title: update.title as string }));
      return;
  }
  if (replaying.has(id)) {
    const buffer = replayBuffers.get(id) ?? [];
    applyUpdate(update, buffer);
    replayBuffers.set(id, buffer);
    return;
  }
  // The prompt was added when it was sent.
  if (kind === "user_message_chunk" && !(update._meta as JsonObject | undefined)?.["x.ai/remoteFrom"]) return;
  enqueueTranscriptUpdate(update, id);
}

/** Notifications the panels and side features consume (AppStore+Commands.receiveFeatureNotification). */
function receiveFeature(method: string, params: JsonObject, id: string): boolean {
  if (["x.ai/mcp/servers_updated", "x.ai/mcp/tools_changed", "x.ai/mcp/server_status"].includes(method)) {
    if (get().state.selectedConversationID === id && get().featurePanel === "mcps" && !get().featureLoading) {
      void import("./actions").then(({ refreshFeatures }) => refreshFeatures("mcps"));
    }
    return true;
  }
  if ((method === "x.ai/session_notification" || method === "x.ai/session/update") && params.params && typeof params.params === "object") {
    return receiveFeature(method, params.params as JsonObject, id);
  }
  if (method === "x.ai/settings/update") { settingsReceiver?.(params); return true; }
  if (method === "x.ai/queue/changed" || method.startsWith("x.ai/remote/")) return true;
  if (!["x.ai/session/update", "x.ai/session_notification", "session/update"].includes(method)) return false;
  const update = params.update as JsonObject | undefined;
  if (!update) return false;
  switch (update.sessionUpdate) {
    case "goal_updated":
      updateRun(id, () => ({ goal: parseGoal(update) }));
      if (get().featurePanel === "goals") void import("./actions").then(({ refreshFeatures }) => refreshFeatures("goals"));
      return true;
    case "subagent_spawned": case "subagent_progress": case "subagent_finished":
      updateRun(id, (r) => ({ subagents: applySubagentUpdate(r.subagents, update) }));
      void import("./subagents").then(({ subagentUpdated }) => subagentUpdated(id, update));
      return true;
    case "a2ui_surface":
      if (method === "session/update") return false;
      enqueueTranscriptUpdate(update, id);
      return true;
    case "a2a_team_updated": {
      const team = parseTeam(update);
      if (team) updateRun(id, (r) => ({ teams: team.disbanded ? r.teams.filter((x) => x.id !== team.id) : [...r.teams.filter((x) => x.id !== team.id), team] }));
      return true;
    }
    case "response_started": {
      const miss = cacheMissText(update.cache_miss);
      if (!miss) return method !== "session/update";
      appendMessage(id, message("system", miss, { createdAt: Date.now() }));
      return true;
    }
    case "auto_compact_started":
      updateRun(id, () => ({ compaction: { running: true, text: t("compacting", "Compacting the conversation…") } }));
      return method !== "session/update";
    case "auto_compact_completed":
      updateRun(id, () => ({ compaction: { running: false, text: t("compacted", "Conversation compacted.") } }));
      observeMeter(params, update, id);
      return method !== "session/update";
    default:
      if (method !== "session/update") { observeMeter(params, update, id); return true; }
      return false;
  }
}

function enqueueTranscriptUpdate(update: JsonObject, id: string): void {
  if (replaying.has(id)) {
    const buffer = replayBuffers.get(id) ?? [];
    applyUpdate(update, buffer);
    replayBuffers.set(id, buffer);
    return;
  }
  const queue = transcriptQueue.get(id) ?? [];
  queue.push(update);
  transcriptQueue.set(id, queue);
  if (!transcriptFlush) transcriptFlush = setTimeout(() => { transcriptFlush = null; flushTranscript(); }, 33);
}

/** Applies queued updates: one copy of the transcript per flush, not one per chunk. */
export function flushTranscript(only?: string): void {
  const ids = only ? [only] : [...transcriptQueue.keys()];
  const changed: Record<string, Message[]> = {};
  for (const id of ids) {
    const updates = transcriptQueue.get(id);
    if (!updates?.length) continue;
    transcriptQueue.delete(id);
    const messages = [...(get().transcripts[id] ?? [])];
    const now = Date.now();
    for (const update of updates) applyUpdate(update, messages, now);
    changed[id] = messages;
  }
  if (!Object.keys(changed).length) return;
  set((s) => ({ transcripts: { ...s.transcripts, ...changed } }));
  for (const id of Object.keys(changed)) scheduleTranscriptSave(id);
}

function handleRequest(requestID: number | string, rawMethod: string, params: JsonObject, id: string, client: AcpClient): void {
  const method = rawMethod.startsWith("_") ? rawMethod.slice(1) : rawMethod;
  const add = (approval: Omit<Approval, "id" | "requestID">) =>
    updateRun(id, (r) => ({ approvals: [...r.approvals, { id: newId(), requestID, requestedAt: Date.now(), ...approval }] }));
  if (method === "session/request_permission") {
    const tool = (params.toolCall ?? {}) as JsonObject;
    const options = ((Array.isArray(params.options) ? params.options : []) as JsonObject[])
      .filter((o) => typeof o.optionId === "string")
      .map((o) => ({ id: o.optionId as string, name: (o.name as string) ?? (o.optionId as string), kind: (o.kind as string) ?? "" }));
    const device = deviceCall(tool.rawInput);
    const detail = device ? approvalDetail(device)
      : tool.rawInput !== undefined ? JSON.stringify(tool.rawInput, Object.keys((tool.rawInput ?? {}) as object).sort(), 2) : "Crok needs your permission to continue.";
    add({ kind: "permission", title: (tool.title as string) ?? "Permission required", detail, options, device, toolCallID: tool.toolCallId as string | undefined });
    bridge().app.notify(taskByID(id)?.title ?? "Crok", t("notify_permission", "Crok needs your permission to continue."));
  } else if (method === "x.ai/folder_trust/request") {
    const kinds = (Array.isArray(params.configKinds) ? params.configKinds : []).join(", ");
    add({
      kind: "folder", title: "Trust project configuration?",
      detail: `${(params.cwd as string) ?? "This project"}\n\nThis folder contains ${kinds || "local agent configuration"}. Trust it only if you know its contents.`,
      options: [{ id: "folder:reject", name: "Skip configuration", kind: "reject_once" }, { id: "folder:trust", name: "Trust project", kind: "allow_once" }],
    });
  } else if (method === "x.ai/exit_plan_mode") {
    add({
      kind: "plan", title: "Ready to implement this plan?",
      detail: (params.planContent as string) ?? "Crok has finished planning and is ready to make changes.",
      options: [{ id: "plan:cancelled", name: "Keep planning", kind: "reject_once" }, { id: "plan:approved", name: "Approve plan", kind: "allow_once" }],
    });
  } else if (method === "x.ai/ask_user_question") {
    const questions = (Array.isArray(params.questions) ? params.questions : []).map(parseQuestion).filter((q): q is AgentQuestion => q !== null);
    updateRun(id, (r) => ({ questions: [...r.questions, { id: newId(), requestID, requestedAt: Date.now(), questions, toolCallID: params.toolCallId as string | undefined }] }));
    bridge().app.notify(taskByID(id)?.title ?? "Crok", t("notify_question", "Crok has a question for you."));
  } else {
    client.respondError(requestID, -32601, `Unsupported client method: ${method}`);
  }
}

export function approve(approval: Approval, option: PermissionOption, conversationID?: string): void {
  const id = conversationID ?? get().state.selectedConversationID;
  if (!id) return;
  const client = clients.get(id);
  if (!client || !get().runs[id]?.approvals.some((a) => a.id === approval.id)) return;
  try {
    if (option.id.startsWith("folder:")) client.respond(approval.requestID, { outcome: option.id === "folder:trust" ? "trust" : "reject" });
    else if (option.id.startsWith("plan:")) client.respond(approval.requestID, { outcome: option.id.slice(5) });
    else client.respond(approval.requestID, { outcome: { outcome: "selected", optionId: option.id } });
    updateRun(id, (r) => ({ approvals: r.approvals.filter((a) => a.id !== approval.id) }));
  } catch (error) { setBanner(errorText(error), "error"); }
}

export function answer(request: QuestionRequest, response: JsonObject | null, conversationID?: string): void {
  const id = conversationID ?? get().state.selectedConversationID;
  if (!id) return;
  const client = clients.get(id);
  if (!client || !get().runs[id]?.questions.some((q) => q.id === request.id)) return;
  try {
    client.respond(request.requestID, response ?? { outcome: "cancelled" });
    updateRun(id, (r) => ({ questions: r.questions.filter((q) => q.id !== request.id) }));
  } catch (error) { setBanner(errorText(error), "error"); }
}

// ---- Models, thinking levels, modes ----

function applyModels(models: JsonObject, id: string): void {
  const list = parseModels(models);
  rememberModelCatalog(list);
  const modelID = typeof models.currentModelId === "string" ? models.currentModelId : "";
  const selected = list.find((m) => m.id === modelID);
  updateRun(id, () => ({ models: list, modelID, reasoningOptions: selected?.reasoningOptions ?? [], reasoningID: selected?.defaultReasoningID ?? "" }));
}

function applyConfigOptions(options: JsonObject[], id: string): void {
  const model = options.find((o) => o.id === "model");
  const effort = options.find((o) => o.id === "reasoning_effort");
  updateRun(id, (r) => ({
    ...(model ? { models: configChoices(model).map((choice) => r.models.find((m) => m.id === choice.id) ?? choice), modelID: (model.currentValue as string) ?? "" } : {}),
    reasoningOptions: effort ? configChoices(effort) : [],
    reasoningID: (effort?.currentValue as string) ?? "",
  }));
}

async function updateConfig(client: AcpClient, id: string, key: string, value: string): Promise<void> {
  const session = taskByID(id)?.sessionID;
  if (!session) throw new Error("The task has no session.");
  const result = await client.request("session/set_config_option", { sessionId: session, configId: key, value });
  if (!Array.isArray(result.configOptions)) throw new Error("The runtime did not confirm the updated task settings.");
  applyConfigOptions(result.configOptions as JsonObject[], id);
  const run = get().runs[id];
  const confirmed = key === "model" ? run?.modelID : run?.reasoningID;
  if (confirmed !== value) throw new Error("The runtime did not apply the selected setting. Try another option.");
}

function persistSessionOptions(id: string): void {
  const run = get().runs[id];
  if (!run) return;
  updateTask(id, () => ({ modelID: run.modelID || null, reasoningID: run.reasoningID || null }));
}

export function setModel(modelID: string): void {
  const run = currentRun();
  if (run.isRunning || run.isConfiguring) return;
  if (!run.models.some((m) => m.id === modelID)) { setBanner("That model is no longer available. Reload the model choices and try again.", "error"); return; }
  if (!get().state.selectedConversationID) {
    set((s) => ({ catalog: { ...s.catalog, modelID } }));
    setState(() => ({ selectedModelID: modelID }));
    refreshCatalogReasoning();
    setState(() => ({ selectedReasoningID: get().catalog.reasoningID || null }));
  } else setSessionOption("model", modelID);
}

export function setReasoning(optionID: string): void {
  const run = currentRun();
  if (run.isRunning || run.isConfiguring) return;
  if (!run.reasoningOptions.some((o) => o.id === optionID)) { setBanner("That thinking level is not supported by this model.", "error"); return; }
  if (!get().state.selectedConversationID) {
    set((s) => ({ catalog: { ...s.catalog, reasoningID: optionID } }));
    setState(() => ({ selectedReasoningID: optionID }));
  } else setSessionOption("reasoning_effort", optionID);
}

export function setMode(modeID: string): void {
  if (!get().state.selectedConversationID) ensureConversation(DEFAULT_TITLE);
  setSessionOption("mode", modeID);
}

export function queueMode(id: string, mode: string): void { pendingModes.set(id, mode); }

export function setSessionOption(key: string, value: string): void {
  const id = get().state.selectedConversationID;
  const project = selectedProject();
  const run = currentRun();
  if (!id || !project || run.isRunning || run.isConfiguring) return;
  const operationID = beginOperation(id, "Updating settings");
  updateRun(id, () => ({ isConfiguring: true }));
  set({ banner: null });
  void (async () => {
    try {
      const client = await connect(id, project, operationID);
      checkOperation(id, operationID);
      if (key === "mode") {
        const session = taskByID(id)?.sessionID;
        if (!session) throw new Error("The task has no session.");
        await client.request("session/set_mode", { sessionId: session, modeId: value });
        updateRun(id, () => ({ modeID: value }));
      } else {
        await updateConfig(client, id, key, value);
        persistSessionOptions(id);
        const r = get().runs[id];
        setState(() => ({ selectedModelID: r?.modelID || null, selectedReasoningID: r?.reasoningID || null }));
        set((s) => ({ catalog: { ...s.catalog, models: r?.models ?? s.catalog.models, modelID: r?.modelID ?? s.catalog.modelID } }));
        refreshCatalogReasoning();
      }
      updateRun(id, () => ({ phase: "Ready" }));
    } catch (error) {
      if (operationIDs.get(id) !== operationID) return;
      updateRun(id, () => ({ phase: "Needs attention" }));
      if (!(error instanceof Cancelled)) setBanner(`Could not change task settings: ${errorText(error)}`, "error");
      discardConnection(id);
    } finally {
      finishOperation(id, operationID);
    }
  })();
}

// ---- Token meter ----

function modelWindow(id: string): number | null {
  const run = get().runs[id];
  return run?.models.find((m) => m.id === run.modelID)?.contextWindow ?? null;
}

let meterPublish: ReturnType<typeof setTimeout> | null = null;
const meterCurrent = new Map<string, MeterEvent>();

function observeMeter(params: JsonObject, update: JsonObject, id: string): void {
  const current = meterCurrent.get(id) ?? get().meters[id] ?? { meter: null, context: null };
  const next = observeUpdate(params, update, current, replaying.has(id), performance.now() / 1000, modelWindow(id));
  meterCurrent.set(id, { meter: next.meter, context: next.context });
  if (next.save) updateTask(id, () => ({ tokenUsage: next.save as SavedTokenUsage }));
  const immediate = update.sessionUpdate === "response_completed" || update.sessionUpdate === "turn_completed" || update.sessionUpdate === "auto_compact_completed";
  if (immediate) publishMeters();
  else if (!meterPublish) meterPublish = setTimeout(publishMeters, 250);
}

function publishMeters(): void {
  if (meterPublish) { clearTimeout(meterPublish); meterPublish = null; }
  if (!meterCurrent.size) return;
  const changes = Object.fromEntries(meterCurrent);
  meterCurrent.clear();
  set((s) => ({ meters: { ...s.meters, ...changes } }));
}

export function noteContext(id: string, context: ContextUsage): void {
  set((s) => ({ meters: { ...s.meters, [id]: { meter: s.meters[id]?.meter ?? null, context } } }));
}

function carryOverMeter(id: string): void {
  const current = get().meters[id]?.meter;
  if (current) set((s) => ({ meters: { ...s.meters, [id]: { ...s.meters[id], meter: current.carryOver() } } }));
  else restoreMeter(id);
}

/** A task's saved figures, or the harness's `usage.json` when that counted more. */
export function restoreMeter(id: string): void {
  if (get().meters[id]?.meter) return;
  const task = taskByID(id);
  if (!task) return;
  const saved = task.tokenUsage ?? null;
  const project = projectOf(task);
  const apply = (recorded: SavedTokenUsage | null) => {
    let chosen = saved ?? recorded;
    if (!chosen) return;
    if (recorded && recorded.output > chosen.output) chosen = { ...recorded, tokensPerSecond: saved?.tokensPerSecond };
    if (chosen.tokensPerSecond == null && chosen.averageTokensPerSecond == null) chosen = { ...chosen, averageTokensPerSecond: recorded?.averageTokensPerSecond };
    if (get().meters[id]?.meter) return;
    set((s) => ({ meters: { ...s.meters, [id]: { meter: TokenMeter.fromSaved(chosen!), context: s.meters[id]?.context ?? null } } }));
  };
  if (task.sessionID && project && !task.remote) {
    void bridge().fs.sessionUsage(project.path, task.sessionID).then((text) => apply(text ? parseHarnessUsage(text) : null)).catch(() => apply(null));
  } else apply(null);
}

// ---- Side panel and banners ----

export function showSidePanel(tab: SidePanelTab): void { set({ sidePanel: tab }); }
export function toggleSidePanel(tab: SidePanelTab = "files"): void { set((s) => ({ sidePanel: s.sidePanel ? null : tab })); }
export function openSheet(sheet: Sheet | null): void { set({ sheet }); }
export function openPanel(panel: FeaturePanel | null): void {
  set({ featurePanel: panel, featureRows: [], featureError: null, featureNotice: null });
  if (panel) void import("./actions").then(({ refreshFeatures }) => refreshFeatures(panel));
}

export const storeSet = set;
export const storeGet = get;

/** Bookkeeping that remote.ts shares with the core flows (one store, split across files as on macOS). */
export const internals = {
  beginOperation, checkOperation, finishOperation, clearDraft, updateTask, persistSessionOptions,
  pendingPrompts, cancellationRequested, cancellationFallbacks, operationIDs, replaying, clients, loaded, remoteTurns,
};
