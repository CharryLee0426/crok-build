// Sessions on the person's other computers (macOS RemoteSessions.swift and RemoteControl.swift). While
// this computer is signed in to remote control, a harness of its own keeps running in the background
// ("the remote host"): it keeps the computer reachable with no task open and lists the other computers'
// sessions for the sidebar. Opening one makes a task whose session id is `relay:<id>`; its harness serves
// it from the relay, and the computer that has the session does the work.
import { create } from "zustand";
import { AcpClient, unwrapExtension, type JsonObject } from "@shared/acp-client";
import { t } from "@shared/l10n";
import {
  combinedStatus, computerSessions, offlineMessage, parseBridgeStatus, parseRemoteComputers, parseStartedHere, remoteAttachments,
  remoteSender, samePrompt, startedHereIsWorking, text, type RemoteBridgeStatus, type RemoteComputer, type RemoteProjectGroup,
  type RemoteSessionEntry, type StartedHereSession,
} from "@shared/remote";
import { parseModels } from "@shared/session";
import { REMOTE_PROJECT_ID, isRemoteSession, type Conversation } from "@shared/state";
import { message, newId } from "@shared/transcript";
import type { PromptAttachment } from "@shared/prompt";
import { IpcTransport } from "./transport";
import {
  appendMessage, authenticate, bridge, connect, discardConnection, flushTranscript, harnessPath, initializeClient, internals, openProjectPath,
  remoteProject, selectTask, selectedTask, setBanner, setRemoteReceiver, setState, storeGet, storeSet, taskByID, updateRun,
} from "./store";

export interface RemoteNewTask { deviceID: string; computer: string; path: string }

interface RemoteState {
  computers: RemoteComputer[];
  /** The bridge's link, the best any harness of this app reports. */
  link: RemoteBridgeStatus | null;
  hostReady: boolean;
  refreshing: boolean;
  /** Sessions of this computer another device's turn is working in. */
  workingElsewhere: string[];
  /** Sidebar › Other computers › a folder › New task. */
  newTask: RemoteNewTask | null;
}

export const useRemote = create<RemoteState>(() => ({
  computers: [], link: null, hostReady: false, refreshing: false, workingElsewhere: [], newTask: null,
}));

const STARTING_TURN = "remote-starting";
const statuses = new Map<string, RemoteBridgeStatus>();
const remoteTurns = new Map<string, string>();
const remoteFirstPrompts = new Map<string, string>();
let host: AcpClient | null = null;
let hostRetryAt = 0;
let sessionsAskedAt = 0;
let loop: ReturnType<typeof setInterval> | null = null;
let wanted: () => boolean = () => false;

const HOST_ID = "remote-host";

// ---- The remote host ----

/** Keeps the remote host running while `isWanted` (signed in to remote control) holds. */
export function startRemoteHostLoop(isWanted: () => boolean): void {
  wanted = isWanted;
  if (loop || storeGet().info?.testMode) return;
  setRemoteReceiver(receiveRemote);
  loop = setInterval(tendRemoteHost, 5000);
  tendRemoteHost();
}

export function installRemoteReceiver(): void { setRemoteReceiver(receiveRemote); }

export function tendRemoteHost(): void {
  if (!wanted()) {
    if (host) stopRemoteHost();
    if (useRemote.getState().computers.length) useRemote.setState({ computers: [] });
    return;
  }
  if (!host) {
    if (hostRetryAt > Date.now()) return;
    void launchRemoteHost();
  } else if (useRemote.getState().hostReady && Date.now() - sessionsAskedAt > 240_000) {
    // The list keeps coming for ten minutes after it was last asked for.
    void askRemoteSessions();
  }
}

async function launchRemoteHost(): Promise<void> {
  const executable = await harnessPath();
  if (!executable) { hostRetryAt = Date.now() + 30_000; return; }
  const client = new AcpClient(new IpcTransport(bridge()));
  host = client;
  useRemote.setState({ hostReady: false });
  client.onNotification = (rawMethod, params) => {
    if (host !== client) return;
    const method = rawMethod.startsWith("_") ? rawMethod.slice(1) : rawMethod;
    if (method === "x.ai/remote/status") {
      const status = parseBridgeStatus(params);
      noteRemoteStatus(status, HOST_ID);
      // The relay link (re)connected after the list was asked for: ask again now.
      if (status?.state === "connected" && useRemote.getState().hostReady) void askRemoteSessions();
    } else if (method === "x.ai/remote/sessions_changed") {
      noteRemoteComputers(params);
    }
  };
  client.onRequest = (requestID, method) => client.respondError(requestID, -32601, `The remote host answers no requests: ${method}`);
  client.onDisconnect = () => {
    if (host !== client) return;
    host = null;
    useRemote.setState({ hostReady: false });
    noteRemoteStatus(null, HOST_ID);
    hostRetryAt = Date.now() + 10_000;
  };
  try {
    await client.start({ executable, cwd: remoteProject().path });
    const initial = await initializeClient(client);
    // Without a model provider the host still links this computer and lists the other computers.
    try { await authenticate(client, initial); } catch { /* listing works signed out of providers */ }
    if (host !== client) return;
    useRemote.setState({ hostReady: true });
    await askRemoteSessions();
    const device = useRemote.getState().newTask?.deviceID;
    if (device) await fetchRemoteModels(device);
  } catch {
    if (host !== client) return;
    stopRemoteHost();
    hostRetryAt = Date.now() + 30_000;
  }
}

export function stopRemoteHost(): void {
  const client = host;
  host = null;
  useRemote.setState({ hostReady: false });
  noteRemoteStatus(null, HOST_ID);
  client?.stop();
}

/** `x.ai/remote/sessions {watch: true}`: the list now, and `x.ai/remote/sessions_changed` after each change. */
export async function askRemoteSessions(): Promise<void> {
  const client = host;
  if (!client || !useRemote.getState().hostReady) return;
  sessionsAskedAt = Date.now();
  try {
    const payload = unwrapExtension(await client.request("_x.ai/remote/sessions", { watch: true }, { timeout: 30 }));
    if (host !== client) return;
    if (payload.signedIn !== true) sessionsAskedAt = 0;
    noteRemoteComputers(payload);
  } catch {
    if (host === client) sessionsAskedAt = 0;
  }
}

/** Sidebar › Other computers › Refresh: every online computer lists its sessions again. */
export async function refreshRemoteSessions(): Promise<void> {
  if (useRemote.getState().refreshing) return;
  useRemote.setState({ refreshing: true });
  const started = Date.now();
  try {
    if (host && useRemote.getState().hostReady) {
      try { await host.request("_x.ai/remote/refresh", {}, { timeout: 30 }); } catch { /* an older crok or relay */ }
      await askRemoteSessions();
    } else {
      hostRetryAt = 0;
      tendRemoteHost();
    }
    const shown = Date.now() - started;
    if (shown < 600) await new Promise((resolve) => setTimeout(resolve, 600 - shown));
  } finally {
    useRemote.setState({ refreshing: false });
  }
}

export function noteRemoteStatus(status: RemoteBridgeStatus | null, from: string): void {
  if (status) statuses.set(from, status); else statuses.delete(from);
  const combined = combinedStatus(statuses.values());
  const current = useRemote.getState().link;
  if (JSON.stringify(current) !== JSON.stringify(combined)) useRemote.setState({ link: combined });
}

export function noteRemoteComputers(payload: JsonObject): void {
  const computers = parseRemoteComputers(payload);
  if (JSON.stringify(computers) !== JSON.stringify(useRemote.getState().computers)) useRemote.setState({ computers });
  settleStartingTurns(computers);
  const started = parseStartedHere(payload);
  if (started) noteStartedHere(started);
}

/** Sessions another device started on this computer are tasks of this app: each appears in its project. */
export function noteStartedHere(sessions: StartedHereSession[]): void {
  const s = storeGet();
  const { clients, loaded } = internals;
  let conversations = s.state.conversations;
  let startedHere = s.state.startedHereSessionIDs;
  let changed = false;
  const unread: string[] = [];
  for (const session of sessions) {
    const index = conversations.findIndex((c) => c.sessionID === session.sessionID);
    if (index >= 0) {
      const task = conversations[index];
      if (clients.has(task.id) || loaded.has(task.id) || (s.transcripts[task.id]?.length ?? 0) > 0) continue;
      const title = session.title && task.title !== session.title ? session.title.slice(0, 200) : task.title;
      const updatedAt = Math.max(task.updatedAt, session.lastActivityAt);
      if (title !== task.title || updatedAt !== task.updatedAt) {
        conversations = conversations.map((c, i) => (i === index ? { ...c, title, updatedAt } : c));
        changed = true;
      }
      continue;
    }
    if (startedHere.includes(session.sessionID) || s.state.deletedSessionIDs.includes(session.sessionID) || !session.projectPath) continue;
    startedHere = [...startedHere, session.sessionID];
    openProjectPathQuietly(session.projectPath);
    const project = storeGet().state.projects.find((p) => samePath(p.path, session.projectPath));
    if (!project) continue;
    const task: Conversation = {
      id: newId(), projectID: project.id, title: session.title.slice(0, 200), sessionID: session.sessionID, updatedAt: session.lastActivityAt || Date.now(),
      isArchived: false, isPinned: false,
    };
    conversations = [task, ...conversations];
    unread.push(task.id);
    changed = true;
  }
  const working = sessions.filter(startedHereIsWorking).map((x) => x.sessionID);
  // A turn that ended there leaves its task unread, as a turn that ends here does.
  for (const session of useRemote.getState().workingElsewhere.filter((w) => !working.includes(w))) {
    const task = conversations.find((c) => c.sessionID === session);
    if (task && task.id !== s.state.selectedConversationID && !clients.has(task.id)) unread.push(task.id);
  }
  if (JSON.stringify(working) !== JSON.stringify(useRemote.getState().workingElsewhere)) useRemote.setState({ workingElsewhere: working });
  if (changed) setState(() => ({ conversations: dedupe(conversations), startedHereSessionIDs: startedHere }));
  if (unread.length) storeSet((st) => ({ unread: [...new Set([...st.unread, ...unread])] }));
}

function dedupe(list: Conversation[]): Conversation[] {
  const seen = new Set<string>();
  return list.filter((c) => (seen.has(c.id) ? false : (seen.add(c.id), true)));
}

const samePath = (a: string, b: string) => a.replace(/[\\/]+$/, "").toLowerCase() === b.replace(/[\\/]+$/, "").toLowerCase();

/** Adds a project for a folder without selecting it. */
function openProjectPathQuietly(path: string): void {
  if (storeGet().state.projects.some((p) => samePath(p.path, path))) return;
  const { selectedProjectID, selectedConversationID } = storeGet().state;
  openProjectPath(path);
  setState(() => ({ selectedProjectID, selectedConversationID }));
}

/** A task of this computer that another device's turn is working in, while no harness of this app runs it. */
export function isWorkingElsewhere(task: Conversation): boolean {
  return !!task.sessionID && !internals.clients.has(task.id) && useRemote.getState().workingElsewhere.includes(task.sessionID);
}

// ---- Opening sessions of other computers ----

/** Opens a session of another computer as a task (or selects the one already open). */
export function openRemoteSession(entry: RemoteSessionEntry, computer: RemoteComputer): void {
  const existing = storeGet().state.conversations.find((c) => c.sessionID === entry.sessionID);
  if (existing) {
    if (existing.isArchived) setState((st) => ({ conversations: st.conversations.map((c) => (c.id === existing.id ? { ...c, isArchived: false } : c)) }));
    selectTask(existing.id);
    return;
  }
  const task: Conversation = {
    id: newId(), projectID: REMOTE_PROJECT_ID, title: entry.title.slice(0, 200), sessionID: entry.sessionID, updatedAt: entry.lastActivityAt || Date.now(),
    isArchived: false, isPinned: false, remote: { computer: computer.name, deviceID: computer.deviceID, cwd: entry.cwd },
  };
  setState((st) => ({ conversations: [task, ...st.conversations] }));
  useRemote.setState({ newTask: null });
  selectTask(task.id);
}

/** The listed session with this id, if the remote host has reported it. */
export function remoteEntry(sessionID: string): RemoteSessionEntry | undefined {
  for (const computer of useRemote.getState().computers) {
    const entry = computerSessions(computer).find((s) => s.sessionID === sessionID);
    if (entry) return entry;
  }
  return undefined;
}

/** Sidebar › Other computers › a folder › New task: an empty task whose first prompt starts a session there. */
export function newRemoteTask(computer: RemoteComputer, project: RemoteProjectGroup): void {
  if (!computer.online) { setBanner(t("remote_new_task_offline", "{computer} is offline: start crok or Crok Desktop there.", { computer: computer.name })); return; }
  useRemote.setState({ newTask: { deviceID: computer.deviceID, computer: computer.name, path: project.path } });
  setState(() => ({ selectedProjectID: REMOTE_PROJECT_ID, selectedConversationID: null }));
  storeSet({ draft: "" });
  void fetchRemoteModels(computer.deviceID);
}

/** The computer and folder the task on screen starts in when its first prompt is sent. */
export function remoteStartTarget(): RemoteNewTask | null {
  const task = selectedTask();
  if (task) {
    if (!task.remote || task.sessionID) return null;
    return { deviceID: task.remote.deviceID, computer: task.remote.computer, path: task.remote.cwd };
  }
  return storeGet().state.selectedProjectID === REMOTE_PROJECT_ID ? useRemote.getState().newTask : null;
}

/** Sends a new task's first prompt to another computer (`x.ai/remote/new_session`), then opens that session. */
export function startRemoteTask(prompt: string, sending: string, target: RemoteNewTask, attachments: PromptAttachment[], draftKey: string, clearsDraft: boolean): void {
  if (attachments.length) { setBanner(t("remote_new_task_no_attachments", "Attachments cannot be sent to another computer. Remove them and send again.")); return; }
  const computer = useRemote.getState().computers.find((c) => c.deviceID === target.deviceID);
  if (computer && !computer.online) { setBanner(offlineMessage(computer.name)); return; }
  if (!host || !useRemote.getState().hostReady) {
    setBanner(t("remote_new_task_no_host_windows", "Remote control is not connected on this computer. Check Settings › Remote control, then send again."));
    return;
  }
  let id = storeGet().state.selectedConversationID;
  if (!id) {
    const task: Conversation = {
      id: newId(), projectID: REMOTE_PROJECT_ID, title: prompt.slice(0, 64), updatedAt: Date.now(), isArchived: false, isPinned: false,
      remote: { computer: target.computer, deviceID: target.deviceID, cwd: target.path },
    };
    setState((st) => ({ conversations: [task, ...st.conversations], selectedConversationID: task.id }));
    id = task.id;
  }
  const taskID = id;
  const optimistic = message("user", prompt, { createdAt: Date.now() });
  appendMessage(taskID, optimistic);
  if (clearsDraft) internals.clearDraft(draftKey);
  setBanner(null);
  const operationID = internals.beginOperation(taskID, "Starting");
  void (async () => {
    try {
      const session = await requestRemoteSession(target, sending);
      internals.checkOperation(taskID, operationID);
      internals.updateTask(taskID, () => ({ sessionID: session }));
      remoteFirstPrompts.set(taskID, sending);
      remoteTurns.set(taskID, STARTING_TURN);
      internals.pendingPrompts.set(taskID, optimistic);
      updateRun(taskID, () => ({ phase: "Working" }));
      await connect(taskID, remoteProject(), operationID);
      internals.checkOperation(taskID, operationID);
      // The computer runs the prompt; the task stays working until that turn ends there.
      internals.operationIDs.delete(taskID);
      updateRun(taskID, () => ({ isRunning: true, phase: "Working" }));
    } catch (error) {
      if (internals.operationIDs.get(taskID) !== operationID) return;
      if (remoteTurns.get(taskID) === STARTING_TURN) remoteTurns.delete(taskID);
      remoteFirstPrompts.delete(taskID);
      const stopped = internals.cancellationRequested.has(taskID) || (error instanceof Error && error.message === "Cancelled");
      updateRun(taskID, () => ({ phase: stopped ? "Stopped" : "Needs attention" }));
      if (!stopped) {
        const reason = error instanceof Error ? error.message : String(error);
        const text = reason.endsWith("is offline: start crok or Crok Desktop there.") ? offlineMessage(target.computer)
          : t("remote_new_task_failed", "Could not start the task on {computer}: {error}", { computer: target.computer, error: reason });
        if (storeGet().state.selectedConversationID === taskID) setBanner(text, "error");
        appendMessage(taskID, message("system", text, { createdAt: Date.now() }));
      }
      discardConnection(taskID);
      internals.finishOperation(taskID, operationID);
    }
  })();
}

async function requestRemoteSession(target: RemoteNewTask, sending: string): Promise<string> {
  const client = host;
  if (!client || !useRemote.getState().hostReady) {
    throw new Error(t("remote_new_task_no_host_windows", "Remote control is not connected on this computer. Check Settings › Remote control, then send again."));
  }
  const params: JsonObject = { deviceId: target.deviceID, path: target.path, text: sending };
  const s = storeGet();
  if (s.catalog.modelID) params.model = s.catalog.modelID;
  if (s.catalog.reasoningID) params.effort = s.catalog.reasoningID;
  const payload = unwrapExtension(await client.request("_x.ai/remote/new_session", params, { timeout: 45 }));
  const session = text(payload.sessionId);
  if (!session || !isRemoteSession(session)) throw new Error(t("remote_new_task_no_session", "The relay did not say which session it started. Try again."));
  return session;
}

/** A new task's first turn that the viewer never announced ends when the list shows the session at rest. */
function settleStartingTurns(computers: RemoteComputer[]): void {
  const starting = [...remoteTurns].filter(([, turn]) => turn === STARTING_TURN).map(([id]) => id);
  if (!starting.length) return;
  const entries = new Map(computers.flatMap(computerSessions).map((e) => [e.sessionID, e]));
  for (const id of starting) {
    const session = taskByID(id)?.sessionID;
    const entry = session ? entries.get(session) : undefined;
    if (entry && (entry.status === "error" || (entry.status === "idle" && entry.preview !== undefined))) finishRemoteTurn(null, null, id);
  }
}

/** What a computer can run (`x.ai/remote/models`), for a new task there whose session does not exist yet. */
export async function fetchRemoteModels(deviceID: string): Promise<void> {
  const client = host;
  if (!client || !useRemote.getState().hostReady) return;
  try {
    const payload = unwrapExtension(await client.request("_x.ai/remote/models", { deviceId: deviceID }, { timeout: 20 }));
    const models = parseModels(payload);
    if (!models.length) return;
    setState((st) => ({ remoteModelCatalogs: { ...st.remoteModelCatalogs, [deviceID]: models } }));
    if (storeGet().state.selectedProjectID === REMOTE_PROJECT_ID && !storeGet().state.selectedConversationID) {
      storeSet((s) => ({ catalog: { ...s.catalog, models, modelID: models.some((m) => m.id === s.catalog.modelID) ? s.catalog.modelID : "" } }));
    }
  } catch { /* the computer's own choice is used */ }
}

// ---- Notifications from a task's harness ----

/** The remote-control notifications a task's harness sends. Returns whether the notification is used up. */
export function receiveRemote(method: string, params: JsonObject, id: string): boolean {
  switch (method) {
    case "crok/disconnected":
      forgetRemote(id);
      return true;
    case "x.ai/remote/status":
      noteRemoteStatus(parseBridgeStatus(params), id);
      return true;
    case "x.ai/remote/prompt":
      startRemoteTurn(params, id);
      return true;
    case "x.ai/remote/permission_resolved":
      dropAnsweredApproval(params, id);
      return true;
    case "x.ai/session/prompt_complete":
      finishRemoteTurn(typeof params.promptId === "string" ? params.promptId : null, typeof params.stopReason === "string" ? params.stopReason : null, id);
      return false;
    case "x.ai/session_notification": {
      const inner = (params.params as JsonObject | undefined) ?? params;
      const update = inner.update as JsonObject | undefined;
      if (update && applyRemoteModelChange(update, id)) return true;
      return false;
    }
    case "x.ai/session/update": case "session/update": {
      const update = params.update as JsonObject | undefined;
      if (!update) return false;
      if (applyRemoteModelChange(update, id)) return true;
      if (update.sessionUpdate === "turn_completed" && !internals.replaying.has(id)) {
        finishRemoteTurn(typeof update.prompt_id === "string" ? update.prompt_id : null, typeof update.stop_reason === "string" ? update.stop_reason : null, id);
      }
      return false;
    }
    default:
      return false;
  }
}

/** A prompt from a phone or the web runs in this task now; it goes in the transcript here. */
function startRemoteTurn(params: JsonObject, id: string): void {
  const promptID = text(params.promptId);
  if (!promptID || !taskByID(id)) return;
  const body = typeof params.text === "string" ? params.text : "";
  const first = remoteFirstPrompts.get(id);
  if (first !== undefined && samePrompt(first, body)) remoteFirstPrompts.delete(id);
  else {
    const carried = remoteAttachments(params.attachments);
    appendMessage(id, message("user", body, { createdAt: Date.now(), remoteFrom: remoteSender(params), ...(carried.length ? { attachments: carried } : {}) }));
  }
  remoteTurns.set(id, promptID);
  internals.cancellationRequested.delete(id);
  updateRun(id, () => ({ isRunning: true, phase: "Working", startedAt: Date.now() }));
}

/** The turn a remote prompt started ended: the task is ready again, unless something the app started is still at work. */
export function finishRemoteTurn(promptID: string | null, stopReason: string | null, id: string): void {
  const running = remoteTurns.get(id);
  if (!running || (promptID !== null && promptID !== running && running !== STARTING_TURN)) return;
  remoteTurns.delete(id);
  flushTranscript(id);
  const stopped = stopReason === "cancelled" || internals.cancellationRequested.has(id);
  internals.updateTask(id, () => ({ updatedAt: Date.now() }));
  if (internals.operationIDs.has(id)) return;
  const fallback = internals.cancellationFallbacks.get(id);
  if (fallback) { clearTimeout(fallback); internals.cancellationFallbacks.delete(id); }
  internals.cancellationRequested.delete(id);
  updateRun(id, () => ({ isRunning: false, phase: stopped ? "Stopped" : "Ready", approvals: [], questions: [], startedAt: null }));
  if (storeGet().state.selectedConversationID !== id) storeSet((st) => ({ unread: st.unread.includes(id) ? st.unread : [...st.unread, id] }));
  storeSet((st) => ({ workspaceRevision: st.workspaceRevision + 1 }));
}

/** A task's harness is gone: its remote turn, if any, goes with it. */
export function forgetRemote(id: string): void {
  noteRemoteStatus(null, id);
  if (!remoteTurns.delete(id) || internals.operationIDs.has(id)) return;
  updateRun(id, (r) => ({ isRunning: false, phase: r.phase === "Working" ? "Disconnected" : r.phase }));
}

/** `model_changed` in a session of another computer: its model or thinking level was changed elsewhere. */
function applyRemoteModelChange(update: JsonObject, id: string): boolean {
  if (update.sessionUpdate !== "model_changed" || !taskByID(id)?.remote) return false;
  const model = text(update.model_id ?? update.modelId);
  if (!model) return false;
  const run = storeGet().runs[id];
  const option = run?.models.find((m) => m.id === model);
  updateRun(id, (r) => ({
    modelID: model,
    reasoningOptions: r.modelID !== model ? option?.reasoningOptions ?? [] : r.reasoningOptions,
    reasoningID: text(update.reasoning_effort ?? update.reasoningEffort) ?? option?.defaultReasoningID ?? "",
  }));
  if (internals.loaded.has(id)) internals.persistSessionOptions(id);
  return true;
}

/** `x.ai/remote/permission_resolved`: another device answered a request this task still shows. */
function dropAnsweredApproval(params: JsonObject, id: string): void {
  const toolCall = text(params.toolCallId);
  if (!toolCall) return;
  const run = storeGet().runs[id];
  const answered = run?.approvals.filter((a) => a.toolCallID === toolCall) ?? [];
  const questions = run?.questions.filter((q) => q.toolCallID === toolCall) ?? [];
  if (!answered.length && !questions.length) return;
  const client = internals.clients.get(id);
  for (const approval of answered) { try { client?.respond(approval.requestID, { outcome: { outcome: "cancelled" } }); } catch { /* gone */ } }
  for (const question of questions) { try { client?.respond(question.requestID, { outcome: "cancelled" }); } catch { /* gone */ } }
  updateRun(id, (r) => ({ approvals: r.approvals.filter((a) => a.toolCallID !== toolCall), questions: r.questions.filter((q) => q.toolCallID !== toolCall) }));
  if (storeGet().state.selectedConversationID === id) setBanner(t("remote_answered_elsewhere", "Answered on another device."));
}
