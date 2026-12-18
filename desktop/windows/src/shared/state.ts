// What Crok Desktop saves between launches: the macOS app's DesktopState, Project and Conversation
// (Models.swift). The list is one JSON file; each task's transcript is a file of its own, so opening
// the app reads only the list.
import { t, tCount } from "./l10n";
import type { ModelOption } from "./session";
import type { SavedTokenUsage } from "./tokens";
import { newId, type Message } from "./transcript";

export interface Project { id: string; path: string }

/** What a task opened from another computer remembers about where its session lives (macOS RemoteTaskInfo). */
export interface RemoteTaskInfo { computer: string; deviceID: string; cwd: string }

/** The project every task from another computer belongs to; it is never listed with the projects. */
export const REMOTE_PROJECT_ID = "5E1A7E00-0000-4000-8000-0000000000C1";
/** Session ids of other computers' sessions, served from the relay. */
export const REMOTE_SESSION_PREFIX = "relay:";
export const isRemoteSession = (sessionID: string | null | undefined): boolean => !!sessionID?.startsWith(REMOTE_SESSION_PREFIX);

export interface SideChatMessage { id: string; role: "user" | "assistant"; text: string; createdAt?: number }

export interface Conversation {
  id: string;
  projectID: string;
  title: string;
  sessionID?: string | null;
  updatedAt: number;
  isArchived: boolean;
  isPinned: boolean;
  modelID?: string | null;
  reasoningID?: string | null;
  sideChat?: SideChatMessage[] | null;
  tokenUsage?: SavedTokenUsage | null;
  remote?: RemoteTaskInfo | null;
}

export interface DesktopState {
  projects: Project[];
  conversations: Conversation[];
  selectedProjectID: string | null;
  selectedConversationID: string | null;
  selectedModelID: string | null;
  selectedReasoningID: string | null;
  modelCatalog: ModelOption[];
  deletedSessionIDs: string[];
  collapsedProjectIDs: string[];
  taskOrder: Record<string, string[]>;
  pinnedOrder: string[];
  remoteModelCatalogs: Record<string, ModelOption[]>;
  startedHereSessionIDs: string[];
}

export const DEFAULT_TITLE = "New task";

export function emptyState(): DesktopState {
  return {
    projects: [], conversations: [], selectedProjectID: null, selectedConversationID: null,
    selectedModelID: null, selectedReasoningID: null, modelCatalog: [], deletedSessionIDs: [],
    collapsedProjectIDs: [], taskOrder: {}, pinnedOrder: [], remoteModelCatalogs: {}, startedHereSessionIDs: [],
  };
}

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const str = (v: unknown): string | null => (typeof v === "string" ? v : null);
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

/** A date saved by either app: milliseconds, or seconds since 2001 as Swift's JSONEncoder writes them. */
export function readDate(v: unknown): number {
  if (typeof v === "number" && Number.isFinite(v)) return v > 1e11 ? v : (v + 978_307_200) * 1000;
  if (typeof v === "string") { const parsed = Date.parse(v); if (!Number.isNaN(parsed)) return parsed; }
  return Date.now();
}

export function projectName(path: string): string {
  const trimmed = path.replace(/[\\/]+$/, "");
  const parts = trimmed.split(/[\\/]/);
  return parts[parts.length - 1] || trimmed || path;
}

/** Reads a saved state, dropping whatever does not parse instead of failing the launch. */
export function normalizeState(raw: unknown): DesktopState {
  const state = emptyState();
  if (!isObject(raw)) return state;
  const seen = new Set<string>();
  for (const p of Array.isArray(raw.projects) ? raw.projects : []) {
    if (!isObject(p) || !str(p.path)) continue;
    const id = str(p.id) ?? newId();
    if (seen.has(id)) continue;
    seen.add(id);
    state.projects.push({ id, path: p.path as string });
  }
  const projectIDs = new Set([...state.projects.map((p) => p.id), REMOTE_PROJECT_ID]);
  const conversationIDs = new Set<string>();
  for (const c of Array.isArray(raw.conversations) ? raw.conversations : []) {
    if (!isObject(c) || !str(c.projectID) || !projectIDs.has(c.projectID as string)) continue;
    const id = str(c.id) ?? newId();
    if (conversationIDs.has(id)) continue;
    conversationIDs.add(id);
    state.conversations.push({
      id, projectID: c.projectID as string, title: str(c.title) ?? DEFAULT_TITLE, sessionID: str(c.sessionID),
      updatedAt: readDate(c.updatedAt), isArchived: c.isArchived === true, isPinned: c.isPinned === true,
      modelID: str(c.modelID), reasoningID: str(c.reasoningID),
      sideChat: Array.isArray(c.sideChat) ? (c.sideChat as SideChatMessage[]) : null,
      tokenUsage: isObject(c.tokenUsage) ? (c.tokenUsage as unknown as SavedTokenUsage) : null,
      remote: isObject(c.remote) && str(c.remote.deviceID)
        ? { deviceID: str(c.remote.deviceID)!, computer: str(c.remote.computer) ?? str(c.remote.deviceName) ?? "", cwd: str(c.remote.cwd) ?? "" }
        : null,
    });
  }
  state.selectedProjectID = projectIDs.has(str(raw.selectedProjectID) ?? "") ? (raw.selectedProjectID as string) : state.projects[0]?.id ?? null;
  state.selectedConversationID = conversationIDs.has(str(raw.selectedConversationID) ?? "") ? (raw.selectedConversationID as string) : null;
  state.selectedModelID = str(raw.selectedModelID);
  state.selectedReasoningID = str(raw.selectedReasoningID);
  state.modelCatalog = Array.isArray(raw.modelCatalog) ? (raw.modelCatalog as ModelOption[]).filter((m) => isObject(m) && typeof m.id === "string") : [];
  state.deletedSessionIDs = strings(raw.deletedSessionIDs);
  state.collapsedProjectIDs = strings(raw.collapsedProjectIDs).filter((id) => projectIDs.has(id));
  if (isObject(raw.taskOrder)) {
    for (const [key, value] of Object.entries(raw.taskOrder)) if (projectIDs.has(key)) state.taskOrder[key] = strings(value).filter((id) => conversationIDs.has(id));
  }
  state.pinnedOrder = strings(raw.pinnedOrder).filter((id) => conversationIDs.has(id));
  if (isObject(raw.remoteModelCatalogs)) {
    for (const [key, value] of Object.entries(raw.remoteModelCatalogs)) if (Array.isArray(value)) state.remoteModelCatalogs[key] = value as ModelOption[];
  }
  state.startedHereSessionIDs = strings(raw.startedHereSessionIDs);
  return state;
}

/** The tasks a project folder lists: unarchived and unpinned, in the dragged order, else newest first. */
export function projectTasks(state: DesktopState, projectID: string, archived = false): Conversation[] {
  const tasks = state.conversations.filter((c) => c.projectID === projectID && c.isArchived === archived && (archived || !c.isPinned));
  const order = state.taskOrder[projectID];
  return sortByOrder(tasks, archived ? undefined : order);
}

export function pinnedTasks(state: DesktopState): Conversation[] {
  return sortByOrder(state.conversations.filter((c) => c.isPinned && !c.isArchived), state.pinnedOrder);
}

export function sortByOrder(tasks: Conversation[], order?: string[]): Conversation[] {
  const newest = [...tasks].sort((a, b) => b.updatedAt - a.updatedAt);
  if (!order || order.length === 0) return newest;
  const rank = new Map(order.map((id, index) => [id, index]));
  // Tasks the user has not dragged (new ones) come first, newest first, then the dragged order.
  const unranked = newest.filter((t) => !rank.has(t.id));
  const ranked = newest.filter((t) => rank.has(t.id)).sort((a, b) => rank.get(a.id)! - rank.get(b.id)!);
  return [...unranked, ...ranked];
}

/** Moves a task within a list to `toIndex` and returns the new order of ids. */
export function reorder(ids: string[], id: string, toIndex: number): string[] {
  const without = ids.filter((x) => x !== id);
  const index = Math.max(0, Math.min(toIndex, without.length));
  return [...without.slice(0, index), id, ...without.slice(index)];
}

/** A task's title from its first prompt: the first line, at most 64 characters. */
export function titleFrom(text: string): string {
  const line = text.trim().split(/\r?\n/)[0]?.trim() ?? "";
  if (!line) return DEFAULT_TITLE;
  return line.length > 64 ? line.slice(0, 63).trimEnd() + "…" : line;
}

/** Filters the sidebar by a search: title or project folder name, case-insensitive. */
export function searchTasks(state: DesktopState, query: string): Conversation[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const projects = new Map(state.projects.map((p) => [p.id, projectName(p.path).toLowerCase()]));
  return state.conversations
    .filter((c) => c.title.toLowerCase().includes(q) || (projects.get(c.projectID) ?? "").includes(q))
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

/** Transcripts kept on disk: messages without the bytes of images the store already saved. */
export interface TranscriptFile { version: 1; messages: Message[] }

/** Compact ages as the macOS sidebar shows them (RelativeTime.short): now, 5m, 3h, 2d, 3w, 4mo, 2y, in the interface language. */
export function compactAge(from: number, now: number = Date.now()): string {
  const seconds = Math.max(0, (now - from) / 1000);
  const minute = 60, hour = 3_600, day = 86_400;
  if (seconds < minute) return t("time_now", "now");
  if (seconds < hour) return tCount("time_minutes", "%dm", Math.floor(seconds / minute));
  if (seconds < day) return tCount("time_hours", "%dh", Math.floor(seconds / hour));
  if (seconds < 7 * day) return tCount("time_days", "%dd", Math.floor(seconds / day));
  if (seconds < 30 * day) return tCount("time_weeks", "%dw", Math.floor(seconds / (7 * day)));
  if (seconds < 365 * day) return tCount("time_months", "%dmo", Math.max(1, Math.floor(seconds / (30 * day))));
  return tCount("time_years", "%dy", Math.floor(seconds / (365 * day)));
}

/** A path with the home folder shown as `~`. */
export function abbreviatePath(path: string, home: string): string {
  if (!home) return path;
  const norm = (p: string) => p.replace(/\\/g, "/").toLowerCase();
  if (norm(path) === norm(home)) return "~";
  if (norm(path).startsWith(norm(home) + "/")) return "~" + path.slice(home.length).replace(/\\/g, "/").replace(/^(?!\/)/, "/");
  return path;
}
