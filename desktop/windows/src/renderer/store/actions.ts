// Desktop commands, extension panels, session features, accounts, remote control and updates: the
// macOS app's DesktopCommands.handleDesktopCommand, FeaturePanels, SessionFeatures, AdvancedCommands,
// AccountFeatures and SoftwareUpdate, on top of the core store.
import { unwrapExtension, type JsonObject } from "@shared/acp-client";
import { loginArguments, loginFailureText, type AccountStatus, type ProviderID } from "@shared/accounts";
import { canonicalCommand, turnPolicy } from "@shared/commands";
import { readString, setBool, setString } from "@shared/config";
import { accountTitle, parseRemoteCLIEvent, type RemoteCLIEvent } from "@shared/remote";
import {
  actionRequests, featureRows, goalRows, listMethod, noticeFrom, SESSIONLESS_PANELS, subagentRows, toggleRequest, useDraft,
  type FeaturePanel, type FeatureRow,
} from "@shared/features";
import { onlineDocsURL } from "@shared/docs";
import { parseLanguage, resolvedCode, t } from "@shared/l10n";
import { nextTheme, parseTheme, themeName, unknownThemeMessage } from "@shared/themes";
import { parseDoctorRequest } from "@shared/doctor";
import { modeForListedPaths, rememberContext, type MemoryNoteMode } from "@shared/memory-notes";
import { parseSessionInfo, parseSessionUsage, type SessionInfo, type SessionUsageSummary } from "@shared/usage";
import { applySubagentSnapshot, lacksAnswer, newSubagent, subagentIsRunning, updateSubagent } from "@shared/session";
import { message, newId } from "@shared/transcript";
import { parseRewindPoints, parseRewindPreview, rewindFailure, rewindModeTitle, samePreview, type RewindMode, type RewindPoint, type RewindPreview } from "@shared/rewind";
import { installArguments, localRunningTaskIDs, nextPhase, parseUpdateEvent, phaseFromCheck, type UpdatePhase } from "@shared/update";
import { create } from "zustand";
import { alwaysApproveCommand, toggleAutoPermission } from "./composer";
import { adoptRecordedAnswer, inspectSubagent, loadMissingAnswers } from "./subagents";
import {
  addProject, appendMessage, bridge, cancel, currentRun, ensureConversation, errorText, featureSession, newTask, noteContext, openPanel,
  openProjectPath, openSheet, projectOf, queueMode, selectedProject, selectedTask, send, sessionFor, setBanner, setDraft, setPreferences,
  setSessionOption, setState, setTranscript, showSidePanel, storeGet, storeSet, taskByID, updateRun, withHelper, deleteTask,
  renameTask, selectTask, discardConnection, prepareSessionOptions, flushSaves, stopOperation, ensureTranscript, connectionInfo,
} from "./store";

const get = storeGet;
const set = storeSet;

// ---- Command dispatch ----

/** Handles a command natively. Returns false only for commands the harness implements. */
export function handleDesktopCommand(name: string, args: string): boolean {
  const command = canonicalCommand(name);
  switch (command) {
    case "help": set({ palette: "commands" }); break;
    case "tutorial": openSheet({ kind: "tutorial" }); break;
    case "settings": case "login": set({ settingsOpen: true, settingsTab: command === "login" ? "accounts" : "general" }); break;
    case "dashboard": openSheet({ kind: "dashboard" }); break;
    case "inbox": set({ showSidebar: true, showInbox: true }); break;
    case "workflows": openPanel("workflows"); break;
    case "plugins": openPanel("plugins"); break;
    case "btw": void askSideQuestion(args); break;
    case "voice": setBanner(t("voice_windows", "Use Windows voice typing (Win+H) in the prompt to dictate.")); break;
    case "new": case "home": newTask(); break;
    case "effort": setEffort(args); break;
    case "model": setModelCommand(args); break;
    case "context": void openContext(); break;
    case "compact": void compact(args); break;
    case "fork": void fork(args); break;
    case "resume": openSheet({ kind: "resume" }); break;
    case "plan": enterPlanMode(args); break;
    case "view-plan": openPanel("plan"); break;
    case "remember": openSheet({ kind: "remember", text: args }); break;
    case "memory": if (args) return false; openPanel("memory"); break;
    case "flush": return false;
    case "dream": return false;
    case "recap": void requestRecap(); break;
    case "rewind": openSheet({ kind: "rewind" }); break;
    case "jump": openSheet({ kind: "jump" }); break;
    case "expand": window.dispatchEvent(new CustomEvent("crok:expand-next", { cancelable: true })); break;
    case "edit-prompt": openSheet({ kind: "editPrompt" }); break;
    case "queue": openSheet({ kind: "queue" }); break;
    case "session-info": openSheet({ kind: "usage", tab: "session" }); break;
    case "share": setBanner("Session sharing is temporarily disabled"); break;
    case "rename": renameCommand(args); break;
    case "history": openSheet({ kind: "history" }); break;
    case "transcript": void exportTranscript("markdown", true); break;
    case "trace": void openTrace(); break;
    case "export": void exportTranscript(args || "markdown"); break;
    case "copy": void copyCommand(args); break;
    case "find": openSheet({ kind: "find", query: args }); break;
    case "usage": openSheet({ kind: "usage", tab: "usage" }); break;
    case "tasks": openSheet({ kind: "tasks" }); break;
    case "skills": openPanel("skills"); break;
    case "mcps": openPanel("mcps"); break;
    case "hooks": openPanel("hooks"); break;
    case "marketplace": openPanel("marketplace"); break;
    case "workflow": if (args !== "runs") return false; openPanel("workflows"); break;
    case "personas": openPanel("personas"); break;
    case "config-agents": openPanel("agentDefinitions"); break;
    case "subagents": openPanel("agents"); break;
    case "goal": if (args) return false; openPanel("goals"); break;
    case "theme": themeCommand(args); break;
    case "auto": toggleAutoPermission(); break;
    case "always-approve": alwaysApproveCommand(args); break;
    case "vim-mode": void togglePreference("vimMode", "Vim mode"); break;
    case "multiline": {
      const enabled = !get().prefs.multiline;
      void setPreferences({ multiline: enabled });
      setBanner(`✓ Multiline input: ${enabled ? "on — Enter inserts a line, Ctrl+Enter sends" : "off"}`, "success");
      break;
    }
    case "compact-mode": void togglePreference("compactConversation", "Compact mode"); break;
    case "timestamps": void togglePreference("timestamps", "Timestamps"); break;
    case "toggle-mouse-reporting": setBanner("Mouse reporting is a terminal setting. Crok Desktop always receives clicks, scrolling, and selection directly."); break;
    case "minimal":
      if (get().minimalMode) setBanner("You're already in minimal mode.");
      else { set({ minimalMode: true, sidePanel: null }); setBanner("Switched to minimal mode · /fullscreen to go back"); }
      break;
    case "fullscreen":
      if (get().minimalMode) { set({ minimalMode: false }); setBanner("Switched to fullscreen mode · /minimal to go back"); }
      else bridge().app.toggleFullScreen();
      break;
    case "timeline": void togglePreference("timeline", "Timeline"); break;
    case "cd": changeProject(args); break;
    case "imagine": generateMedia("image", args); break;
    case "imagine-video": generateMedia("video", args); break;
    case "changes": showSidePanel("changes"); break;
    case "git-graph": if (!selectedProject()) setBanner("Open a project to see its Git history."); else openSheet({ kind: "gitGraph" }); break;
    case "terminal": showSidePanel("terminal"); break;
    case "browser": set({ browserAddress: args || null }); showSidePanel("browser"); break;
    case "browser-use": case "computer-use": case "phone-use": deviceUseCommand(command, args); break;
    case "remote": remoteCommand(args); break;
    case "docs": void bridge().shell.openExternal(docsURL(args)); break;
    case "release-notes": openSheet({ kind: "releaseNotes" }); break;
    case "announcements": setBanner("No announcements right now."); break;
    case "feedback": openSheet({ kind: "feedback", text: args }); break;
    case "doctor": {
      const request = parseDoctorRequest(args);
      if (typeof request === "string") { setBanner(request, "error"); break; }
      openSheet({ kind: "doctor", args });
      break;
    }
    case "import-claude": return false;
    case "delete": deleteCurrent(); break;
    case "exit": void flushSaves().then(() => bridge().app.quit()); break;
    case "gboom":
      if (args) { void send({ displayText: `/gboom ${args}`, promptText: `/gboom ${args}` }); return true; }
      setBanner("/gboom is a terminal game. Run it in the terminal panel: crok, then /gboom.");
      showSidePanel("terminal");
      break;
    case "scroll-debug":
      if (args) { void send({ displayText: `/scroll-debug ${args}`, promptText: `/scroll-debug ${args}` }); return true; }
      setBanner("Scroll debugging is not needed on Windows: the transcript scrolls natively.");
      break;
    case "debug": openSheet({ kind: "text", title: "Debug", text: debugReport() }); break;
    default: return false;
  }
  return true;
}

/** Runs a command picked from the menu or palette, as if typed. */
export function executeCommand(name: string, args = ""): void {
  const run = currentRun();
  if (run.isRunning) {
    const policy = turnPolicy(name, args);
    if (policy === "waitForIdle") { setBanner(`Wait for the current turn to finish or stop it before running /${name}.`); return; }
    if (policy === "queue") {
      const id = get().state.selectedConversationID;
      if (id) { updateRun(id, (r) => ({ queue: [...r.queue, { id: newId(), text: `/${name}${args ? ` ${args}` : ""}`, attachments: [] }] })); return; }
    }
  }
  if (handleDesktopCommand(name, args)) return;
  if (name === "goal" && ["status", "pause", "resume", "clear"].includes(args) && run.isRunning) { goalAction(args); return; }
  if (run.isRunning || run.isConfiguring) { setBanner(`Wait for the current turn to finish or stop it before running /${name}.`); return; }
  const previous = get().draft;
  setDraft(`/${name}${args ? ` ${args}` : ""}`);
  void send({ bypassDesktopCommands: true }).then(() => { if (previous && !previous.startsWith("/") && !get().draft) setDraft(previous); });
}

function docsURL(topic: string): string {
  return onlineDocsURL(resolvedCode(), topic);
}

function debugReport(): string {
  const s = get();
  const info = s.info;
  return [
    `Crok Desktop ${info?.version ?? "?"} (${info?.platform ?? "?"} ${info?.arch ?? ""})`,
    `Harness: ${s.harness?.path || "not found"} (${s.harness?.source ?? "?"})`,
    `Crok home: ${info?.crokHome ?? "?"}`,
    `Projects: ${s.state.projects.length}, tasks: ${s.state.conversations.length}`,
    `Connected tasks: ${connectionInfo().clients.size}`,
  ].join("\n");
}

async function togglePreference(key: "vimMode" | "compactConversation" | "timestamps" | "timeline", label: string): Promise<void> {
  const enabled = !get().prefs[key];
  await setPreferences({ [key]: enabled });
  setBanner(`✓ ${label}: ${enabled ? "on" : "off"}`, "success");
}

function setEffort(args: string): void {
  if (!args) { set({ palette: null }); window.dispatchEvent(new CustomEvent("crok:open-picker", { detail: "reasoning" })); return; }
  const run = currentRun();
  const lower = args.trim().toLowerCase();
  const option = run.reasoningOptions.find((o) => o.id.toLowerCase() === lower || o.name.toLowerCase() === lower);
  if (!option) { setBanner(`Unknown thinking level: ${args}. Available: ${run.reasoningOptions.map((o) => o.id).join(", ") || "none"}`, "error"); return; }
  void import("./store").then(({ setReasoning }) => setReasoning(option.id));
}

function setModelCommand(args: string): void {
  if (!args) { window.dispatchEvent(new CustomEvent("crok:open-picker", { detail: "model" })); return; }
  const run = currentRun();
  const lower = args.trim().toLowerCase();
  const model = run.models.find((m) => m.id.toLowerCase() === lower || m.name.toLowerCase() === lower)
    ?? run.models.find((m) => m.id.toLowerCase().includes(lower) || m.name.toLowerCase().includes(lower));
  if (!model) { setBanner(`Unknown model: ${args}.`, "error"); return; }
  void import("./store").then(({ setModel }) => setModel(model.id));
}

function themeCommand(args: string): void {
  if (!args) { openSheet({ kind: "theme" }); return; }
  const theme = parseTheme(args);
  if (!theme) { setBanner(unknownThemeMessage(args), "error"); return; }
  void applyTheme(theme);
}

export async function applyTheme(theme: string, persist = true): Promise<void> {
  await setPreferences({ theme });
  if (!persist) return;
  try {
    const text = await bridge().fs.configText();
    await bridge().fs.writeConfig(setString(text, "theme", theme, "ui"));
  } catch { /* the app's own preference is saved either way */ }
  setBanner(`✓ Theme: ${themeName(parseTheme(theme) ?? "auto")}`, "success");
}

/** The interface language, shared with the terminal as `[ui] ui_language`. */
export async function applyLanguage(language: string): Promise<void> {
  await setPreferences({ language });
  try {
    const text = await bridge().fs.configText();
    await bridge().fs.writeConfig(setString(text, "ui_language", language, "ui"));
  } catch { /* the app's own preference is saved either way */ }
}

/** Theme and language come from config.toml when the terminal (or another app) changed them. */
export async function syncSharedSettings(): Promise<void> {
  let text = "";
  try { text = await bridge().fs.configText(); } catch { return; }
  const changes: Partial<{ theme: string; language: string }> = {};
  const theme = readString(text, "theme", "ui") ?? readString(text, "theme");
  if (theme && parseTheme(theme) && parseTheme(theme) !== parseTheme(get().prefs.theme)) changes.theme = parseTheme(theme)!;
  const language = readString(text, "ui_language", "ui");
  if (language && parseLanguage(language) !== parseLanguage(get().prefs.language)) changes.language = parseLanguage(language);
  if (Object.keys(changes).length) await setPreferences(changes);
}

export function cycleTheme(): void {
  const current = parseTheme(get().prefs.theme) ?? "auto";
  void applyTheme(nextTheme(current, get().systemIsDark));
}

function changeProject(args: string): void {
  if (!args) { void addProject(); return; }
  const base = selectedProject()?.path ?? get().info?.homeDir ?? "";
  const home = get().info?.homeDir ?? "";
  let path = args.trim().replace(/^~(?=$|[\\/])/, home);
  if (!/^([A-Za-z]:[\\/]|\\\\|\/)/.test(path)) path = `${base.replace(/[\\/]+$/, "")}${get().info?.platform === "win32" ? "\\" : "/"}${path}`;
  void bridge().fs.stat([path]).then(([stat]) => {
    if (!stat?.isDirectory) { setBanner(`Not a directory: ${args}`, "error"); return; }
    openProjectPath(stat.path);
    setBanner(`→ ${stat.path}`);
  });
}

function enterPlanMode(description: string): void {
  const run = currentRun();
  if (run.isRunning || run.isConfiguring) return;
  const id = ensureConversation(description ? description.slice(0, 64) : "Plan");
  if (!id) { setBanner(t("open_project_first", "Open a project first.")); return; }
  if (!description) { setSessionOption("mode", "plan"); return; }
  queueMode(id, "plan");
  setDraft(description);
  void send();
}

export function goalAction(action: string): void {
  const run = currentRun();
  if (!["status", "pause", "resume", "clear"].includes(action)) return;
  if (action === "resume" && run.goal?.status === "active") { set({ featureError: "The goal is already running." }); return; }
  const id = get().state.selectedConversationID;
  const client = id ? connectionInfo().clients.get(id) : undefined;
  const session = id ? taskByID(id)?.sessionID : null;
  if (run.isRunning && client && session) {
    void client.request("_x.ai/goal/action", { sessionId: session, action }).then(unwrapExtension)
      .then((r) => { const note = noticeFrom(r); if (note) setBanner(note); })
      .catch(() => updateRun(id!, (r) => ({ queue: [...r.queue, { id: newId(), text: `/goal ${action}`, attachments: [] }] })));
    return;
  }
  executeCommand("goal", action);
}

function generateMedia(kind: "image" | "video", description: string): void {
  if (!description.trim()) { setBanner(kind === "image" ? "Describe the image: /imagine <description>" : "Describe the video: /imagine-video <description>"); return; }
  const tool = kind === "image" ? "image_gen" : "image_to_video";
  const display = `/${kind === "image" ? "imagine" : "imagine-video"} ${description}`;
  const prompt = kind === "image"
    ? `Generate an image with the image_gen tool: ${description}`
    : `Generate a video with the image_to_video tool: ${description}`;
  void send({ displayText: display, promptText: prompt, requiredTool: tool });
}

function deviceUseCommand(command: string, args: string): void {
  if (command === "computer-use") {
    setBanner("Computer use runs on macOS. Run /computer-use on that computer. Open /inbox here to review pending requests.");
    return;
  }
  if (command === "phone-use") { setBanner(t("phone_use_windows", "Phone use needs a phone paired with crok on this computer. Run /phone-use in the terminal to pair one.")); return; }
  const value = args.trim().toLowerCase();
  if (!value || value === "status") { setBanner("Browser use is controlled by the harness. Use /browser-use on or /browser-use off."); return; }
  void send({ displayText: `/${command} ${args}`, bypassDesktopCommands: true });
}

function deleteCurrent(): void {
  const task = selectedTask();
  if (!task) { setBanner("Select a task to delete."); return; }
  void bridge().dialog.confirm(`Delete "${task.title}"?`, "The task and its session history are removed.", ["Delete", "Cancel"]).then(async (choice) => {
    if (choice !== 0) return;
    const client = connectionInfo().clients.get(task.id);
    const project = selectedProject();
    if (task.sessionID && project) {
      try {
        if (client) unwrapExtension(await client.request("_x.ai/session/delete", { sessionId: task.sessionID, cwd: project.path }, { timeout: 120 }));
        else await withHelper(project.path, async (helper) => unwrapExtension(await helper.request("_x.ai/session/delete", { sessionId: task.sessionID, cwd: project.path }, { timeout: 120 })));
      } catch (error) { setBanner(`The session could not be deleted from history: ${errorText(error)}`, "error"); }
    }
    deleteTask(task.id);
  });
}

function renameCommand(args: string): void {
  const task = selectedTask();
  if (!task) { setBanner("Select a task to rename."); return; }
  if (args.trim()) { renameTask(task.id, args); setBanner(`✓ Renamed to ${args.trim()}`, "success"); }
  else openSheet({ kind: "rename", id: task.id });
}

// ---- Side questions, context, compaction, recap ----

export async function askSideQuestion(question: string): Promise<void> {
  const text = question.trim();
  // A side question is about a task's conversation; don't start an empty one for it.
  const id = get().state.selectedConversationID;
  if (!id) { setBanner(t("side_chat_needs_task", "Open a task to ask a side question about it.")); return; }
  showSidePanel("sideChat");
  if (!text) { window.dispatchEvent(new Event("crok:focus-side-chat")); return; }
  const push = (role: "question" | "answer" | "failure", body: string) =>
    set((s) => ({ sideChats: { ...s.sideChats, [id]: [...(s.sideChats[id] ?? []), { role, text: body, id: newId() }] } }));
  push("question", text);
  try {
    const { client, session } = await sessionFor(id).catch(async (error) => {
      // A running turn keeps its connection; side questions reach it without interrupting.
      const existing = connectionInfo().clients.get(id);
      const s = taskByID(id)?.sessionID;
      if (existing && s) return { client: existing, session: s };
      throw error;
    });
    const result = unwrapExtension(await client.request("_x.ai/btw", { sessionId: session, question: text }, { timeout: null }));
    const answer = typeof result.answer === "string" ? result.answer : "";
    if (!answer) throw new Error(t("side_chat_no_answer", "The harness did not return an answer to the side question."));
    push("answer", answer);
  } catch (error) { push("failure", errorText(error)); }
}

export async function openContext(): Promise<void> {
  openSheet({ kind: "usage", tab: "context" });
}

/** `_x.ai/session/info` for the selected task: its session, model and context window. */
export async function loadSessionInfo(): Promise<SessionInfo> {
  const { client, id, session } = await featureSession();
  const info = parseSessionInfo(unwrapExtension(await client.request("_x.ai/session/info", { sessionId: session })));
  if (info.context.total > 0) noteContext(id, { used: info.context.used, window: info.context.total });
  return info;
}

export async function compact(instructions: string): Promise<void> {
  const run = currentRun();
  if (run.isRunning || run.isConfiguring) { setBanner("Wait for the current turn to finish or stop it before running /compact."); return; }
  let target: { client: Awaited<ReturnType<typeof featureSession>>["client"]; id: string; session: string };
  try { target = await featureSession(); } catch (error) { setBanner(errorText(error), "error"); return; }
  const { client, id, session } = target;
  updateRun(id, () => ({ isRunning: true, phase: "Compacting", compaction: { running: true, text: t("compacting", "Compacting the conversation…") } }));
  const started = Date.now();
  try {
    const params: JsonObject = { sessionId: session };
    if (instructions.trim()) params.userContext = instructions.trim();
    const response = await client.request("_x.ai/compact_conversation", params, { timeout: null });
    if (response.error) unwrapExtension(response);
    const seconds = Math.max(1, Math.round((Date.now() - started) / 1000));
    updateRun(id, () => ({ compaction: { running: false, text: t("compacted_in", "Conversation compacted in {seconds}s.", { seconds }) } }));
    appendMessage(id, message("system", t("compacted_in", "Conversation compacted in {seconds}s.", { seconds }), { createdAt: Date.now() }));
  } catch (error) {
    updateRun(id, () => ({ compaction: { running: false, text: errorText(error) } }));
    setBanner(`Could not compact: ${errorText(error)}`, "error");
  } finally {
    updateRun(id, () => ({ isRunning: false, phase: "Ready" }));
  }
}

async function requestRecap(): Promise<void> {
  if (!selectedProject()) { setBanner(t("open_project_first", "Open a project first.")); return; }
  try {
    const { client, session } = await featureSession();
    const result = unwrapExtension(await client.request("_x.ai/recap", { sessionId: session, auto: false }, { timeout: 180 }));
    if (result.disabled === true) { setBanner("Recaps are turned off for this session."); return; }
    const text = (result.recap ?? result.summary ?? result.text) as string | undefined;
    openSheet({ kind: "text", title: "Recap", text: text || "Nothing to recap yet.", markdown: true });
  } catch (error) { setBanner(`Could not recap: ${errorText(error)}`, "error"); }
}

/** `/trace`: open the selected task's trace explorer (macOS SessionFeatures.openTrace). */
export async function openTrace(): Promise<void> {
  const task = selectedTask();
  const project = task ? projectOf(task) : null;
  if (!task || !task.sessionID || !project) { setBanner("No active session to trace"); return; }
  let directory: string | null;
  try { directory = await bridge().trace.locate(project.path, task.sessionID); }
  catch (error) { setBanner(errorText(error), "error"); return; }
  if (get().state.selectedConversationID !== task.id) return;
  if (!directory) { setBanner("This session has not been recorded yet"); return; }
  openSheet({ kind: "trace" });
}

// ---- Usage ----

/** `_x.ai/session/usage`: token and cost totals since the session started, resumes included. */
export async function loadUsage(): Promise<SessionUsageSummary> {
  const { client, id, session } = await featureSession();
  const result = unwrapExtension(await client.request("_x.ai/session/usage", { sessionId: session }, { timeout: 30 }));
  const atLeast = typeof result.costUsdTicksAtLeast === "number" ? result.costUsdTicksAtLeast : null;
  return parseSessionUsage((result.usage ?? result) as JsonObject, atLeast, get().runs[id]?.subagents ?? []);
}

// ---- Sessions: resume, fork, history ----

export interface HarnessSessionRow { id: string; title: string; cwd: string; updatedAt: number | null; messageCount?: number; branch?: string; modelID?: string; summary?: string }

function parseDate(value: unknown): number | null {
  if (typeof value !== "string") return null;
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? null : parsed;
}

export function parseSessionList(result: JsonObject): { rows: HarnessSessionRow[]; nextCursor: string | null } {
  const rows: HarnessSessionRow[] = [];
  for (const item of (Array.isArray(result.sessions) ? result.sessions : []) as JsonObject[]) {
    const id = item.sessionId;
    if (typeof id !== "string" || !id) continue;
    const summary = typeof item.summary === "string" ? item.summary.trim() : "";
    const prompt = typeof item.firstPrompt === "string" ? item.firstPrompt.trim() : "";
    const title = summary || prompt.split("\n")[0] || (typeof item.title === "string" ? item.title : "") || "Untitled session";
    rows.push({
      id, title: title.length > 120 ? title.slice(0, 119) + "…" : title, cwd: typeof item.cwd === "string" ? item.cwd : "",
      updatedAt: parseDate(item.lastActiveAt) ?? parseDate(item.updatedAt), messageCount: typeof item.numMessages === "number" ? item.numMessages : undefined,
      branch: typeof item.branch === "string" && item.branch ? item.branch : undefined, modelID: typeof item.modelId === "string" && item.modelId ? item.modelId : undefined,
      summary: (typeof item.lastRecap === "string" && item.lastRecap) || (typeof item.lastTurnSummary === "string" && item.lastTurnSummary) || undefined,
    });
  }
  const cursor = typeof result.nextCursor === "string" && result.nextCursor ? result.nextCursor : null;
  return { rows, nextCursor: cursor };
}

export async function listSessions(cursor?: string | null, query?: string): Promise<{ rows: HarnessSessionRow[]; nextCursor: string | null }> {
  const project = selectedProject();
  if (!project) throw new Error(t("open_project_first", "Open a project first."));
  return withHelper(project.path, async (client) => {
    if (query && query.trim()) {
      const result = unwrapExtension(await client.request("_x.ai/session/search", { cwd: project.path, query: query.trim(), limit: 30 }, { timeout: 60 }));
      const rows: HarnessSessionRow[] = [];
      const seen = new Set<string>();
      for (const item of (Array.isArray(result.results) ? result.results : []) as JsonObject[]) {
        if (typeof item.sessionId !== "string" || seen.has(item.sessionId)) continue;
        seen.add(item.sessionId);
        rows.push({ id: item.sessionId, title: (item.summary as string) || "Untitled session", cwd: (item.cwd as string) ?? "", updatedAt: parseDate(item.updatedAt), summary: item.snippet as string | undefined });
      }
      return { rows, nextCursor: null };
    }
    const params: JsonObject = { cwd: project.path, limit: 30, headless: "exclude" };
    if (cursor) params.cursor = cursor;
    return parseSessionList(unwrapExtension(await client.request("_x.ai/session/list", params, { timeout: 60 })));
  });
}

/** Opens a saved harness session as a task (an existing task when one already has it). */
export async function resumeSession(row: HarnessSessionRow): Promise<void> {
  const existing = get().state.conversations.find((c) => c.sessionID === row.id);
  if (existing) { if (existing.isArchived) setState((st) => ({ conversations: st.conversations.map((c) => (c.id === existing.id ? { ...c, isArchived: false } : c)) })); selectTask(existing.id); return; }
  let project = selectedProject();
  if (row.cwd && (!project || project.path.toLowerCase() !== row.cwd.toLowerCase())) { openProjectPath(row.cwd); project = selectedProject(); }
  if (!project) return;
  const id = newId();
  const projectID = project.id;
  setState((st) => ({
    conversations: [{ id, projectID, title: row.title, sessionID: row.id, updatedAt: row.updatedAt ?? Date.now(), isArchived: false, isPinned: false, modelID: row.modelID ?? null }, ...st.conversations],
    deletedSessionIDs: st.deletedSessionIDs.filter((s) => s !== row.id),
  }));
  setTranscript(id, []);
  selectTask(id);
}

/** Imports every saved session of the project that no task has yet (session/list). */
export async function syncHistory(): Promise<number> {
  const project = selectedProject();
  if (!project) return 0;
  let added = 0;
  await withHelper(project.path, async (client) => {
    let cursor: string | undefined;
    do {
      const params: JsonObject = { cwd: project.path };
      if (cursor) params.cursor = cursor;
      const response = await client.request("session/list", params);
      for (const session of (Array.isArray(response.sessions) ? response.sessions : []) as JsonObject[]) {
        const sessionID = session.sessionId;
        const st = get().state;
        if (typeof sessionID !== "string" || st.deletedSessionIDs.includes(sessionID) || st.conversations.some((c) => c.sessionID === sessionID)) continue;
        added += 1;
        setState((s) => ({
          conversations: [...s.conversations, { id: newId(), projectID: project.id, title: (session.title as string) || "Crok task", sessionID, updatedAt: parseDate(session.updatedAt) ?? Date.now(), isArchived: false, isPinned: false }],
        }));
      }
      cursor = typeof response.nextCursor === "string" && response.nextCursor ? response.nextCursor : undefined;
    } while (cursor);
  });
  return added;
}

async function fork(args: string): Promise<void> {
  const task = selectedTask();
  const project = selectedProject();
  if (!task?.sessionID || !project) { setBanner("Send a prompt first: only a task with a session can be forked."); return; }
  try {
    const { client, session } = await sessionFor(task.id);
    const response = await client.request("_x.ai/session/fork", { sourceSessionId: session, sourceCwd: project.path, newCwd: project.path, sessionKind: "fork" }, { timeout: 120 });
    if (response.error) unwrapExtension(response);
    const result = (response.result ?? response) as JsonObject;
    const newSession = (result.sessionId ?? result.newSessionId) as string | undefined;
    if (!newSession) throw new Error("The harness did not return the forked session.");
    const id = newId();
    const title = args.trim() || `${task.title} (fork)`;
    setState((st) => ({ conversations: [{ id, projectID: project.id, title, sessionID: newSession, updatedAt: Date.now(), isArchived: false, isPinned: false, modelID: task.modelID, reasoningID: task.reasoningID }, ...st.conversations] }));
    setTranscript(id, [...(get().transcripts[task.id] ?? [])]);
    selectTask(id);
    setBanner(`✓ Forked into "${title}"`, "success");
  } catch (error) { setBanner(`Could not fork: ${errorText(error)}`, "error"); }
}

// ---- Rewind ----

export async function loadRewindPoints(): Promise<RewindPoint[]> {
  const { client, session } = await featureSession();
  return parseRewindPoints(unwrapExtension(await client.request("_x.ai/rewind/points", { sessionId: session })));
}

/** The dry run: which files would be restored, and the conflicts that block it. */
export async function previewRewind(point: RewindPoint, mode: RewindMode): Promise<RewindPreview> {
  const { client, session } = await featureSession();
  const raw = await client.request("_x.ai/rewind/execute", { sessionId: session, targetPromptIndex: point.promptIndex, mode, force: false }, { timeout: 120 });
  return parseRewindPreview((raw.result ?? raw) as JsonObject, point, mode);
}

/** Commits a rewind the user confirmed, after checking the preview still holds. Returns the summary to show. */
export async function rewind(point: RewindPoint, mode: RewindMode, approved: RewindPreview): Promise<string> {
  if (approved.conflicts.length) throw new Error("Preview this checkpoint and resolve any conflicts before restoring.");
  if (mode !== "conversation_only" && !point.hasFileChanges) throw new Error("This checkpoint does not have file snapshots. Choose conversation only.");
  const { client, id, session } = await featureSession();
  const run = get().runs[id];
  if (run?.isRunning || run?.isConfiguring) throw new Error("Wait for the current turn to finish before rewinding.");
  updateRun(id, () => ({ isConfiguring: true }));
  let sent = false, received = false;
  try {
    const current = await previewRewind(point, mode);
    if (current.conflicts.length || !samePreview(current, approved)) throw new Error("The rewind preview changed. Review the affected files before restoring.");
    sent = true;
    const raw = await client.request("_x.ai/rewind/execute", { sessionId: session, targetPromptIndex: point.promptIndex, mode, force: true }, { timeout: 120 });
    received = true;
    const result = (raw.result ?? raw) as JsonObject;
    if (result.success !== true) throw new Error(rewindFailure(result));
    await refreshAfterRewind(id, mode !== "files_only");
    if (mode !== "files_only" && typeof result.prompt_text === "string" && get().state.selectedConversationID === id) setDraft(result.prompt_text);
    const files = Array.isArray(result.reverted_files) ? (result.reverted_files as string[]) : [];
    return `Restored ${rewindModeTitle(mode).toLowerCase()} to before prompt ${point.promptIndex + 1}.` + (files.length ? "\n\nRestored files:\n" + files.join("\n") : "");
  } catch (error) {
    // A request that may have applied before timing out: reload the authoritative history.
    if (sent && !received) await refreshAfterRewind(id, true);
    throw error;
  } finally {
    updateRun(id, () => ({ isConfiguring: false }));
  }
}

async function refreshAfterRewind(id: string, conversationChanged: boolean): Promise<void> {
  if (conversationChanged) {
    discardConnection(id);
    setTranscript(id, []);
    await sessionFor(id).catch(() => undefined);
  }
  set((s) => ({ workspaceRevision: s.workspaceRevision + 1 }));
}

// ---- Background tasks ----

export interface BackgroundTask { id: string; title: string; status: string; detail: string }

export async function listBackgroundTasks(): Promise<BackgroundTask[]> {
  const { client, session } = await featureSession();
  const result = unwrapExtension(await client.request("_x.ai/task/list", { sessionId: session }));
  return ((Array.isArray(result.tasks) ? result.tasks : []) as JsonObject[]).map((task, i) => ({
    id: String(task.taskId ?? task.id ?? i), title: String(task.description ?? task.command ?? task.title ?? "Task"),
    status: String(task.status ?? (task.running === true ? "running" : "finished")), detail: String(task.output ?? task.cwd ?? ""),
  }));
}

export async function killBackgroundTask(taskID: string): Promise<void> {
  const { client, session } = await featureSession();
  unwrapExtension(await client.request("_x.ai/task/kill", { sessionId: session, taskId: taskID, source: "user" }));
}

export async function promptHistory(): Promise<string[]> {
  const project = selectedProject();
  if (!project) return [];
  const id = get().state.selectedConversationID;
  const local = id ? (get().transcripts[id] ?? []).filter((m) => m.kind === "user" && m.text).map((m) => m.text).reverse() : [];
  try {
    const { client, session } = await featureSession();
    const result = unwrapExtension(await client.request("_x.ai/prompt_history", { sessionId: session, cwd: project.path, limit: 200 }));
    const entries = ((Array.isArray(result.prompts) ? result.prompts : Array.isArray(result.entries) ? result.entries : []) as unknown[])
      .map((e) => (typeof e === "string" ? e : typeof (e as JsonObject)?.text === "string" ? ((e as JsonObject).text as string) : ""))
      .filter(Boolean);
    return [...new Set([...local, ...entries])];
  } catch { return local; }
}

// ---- Transcript export and copy ----

export function transcriptMarkdown(id: string): string {
  const task = taskByID(id);
  const lines = [`# ${task?.title ?? "Crok task"}`, ""];
  for (const m of get().transcripts[id] ?? []) {
    if (m.kind === "user") lines.push("## You", "", m.text, "");
    else if (m.kind === "assistant") lines.push("## Crok", "", m.text, "");
    else if (m.kind === "tool") lines.push(`> **Tool:** ${m.text}${m.status ? ` (${m.status})` : ""}`, "");
    else if (m.kind === "thought") lines.push(`> _Thinking:_ ${m.text.split("\n").join("\n> ")}`, "");
    else if (m.kind === "system") lines.push(`> ${m.text}`, "");
  }
  return lines.join("\n");
}

async function exportTranscript(format: string, show = false): Promise<void> {
  const task = selectedTask();
  if (!task) { setBanner("Select a task to export."); return; }
  await ensureTranscript(task.id);
  const json = format.trim().toLowerCase() === "json";
  const content = json ? JSON.stringify(get().transcripts[task.id] ?? [], null, 2) : transcriptMarkdown(task.id);
  if (show) { openSheet({ kind: "text", title: task.title, text: content, markdown: true }); return; }
  const safe = task.title.replace(/[<>:"/\\|?*\u0000-\u001f]+/g, " ").trim().slice(0, 60) || "transcript";
  const saved = await bridge().dialog.save(`${safe}.${json ? "json" : "md"}`, content);
  if (saved) setBanner(`✓ Exported to ${saved}`, "success");
}

async function copyCommand(args: string): Promise<void> {
  const task = selectedTask();
  if (!task) { setBanner("Select a task first."); return; }
  const messages = get().transcripts[task.id] ?? [];
  let text: string;
  if (args.trim() === "all") text = transcriptMarkdown(task.id);
  else {
    const n = Number(args.trim() || "1");
    const replies = messages.filter((m) => m.kind === "assistant");
    text = replies[replies.length - Math.max(1, Number.isFinite(n) ? n : 1)]?.text ?? "";
  }
  if (!text) { setBanner("Nothing to copy yet."); return; }
  await navigator.clipboard.writeText(text);
  setBanner("✓ Copied to the clipboard", "success");
}

// ---- Feature panels ----

let featureRequest = "";

export async function refreshFeatures(panel: FeaturePanel): Promise<void> {
  const requestID = newId();
  featureRequest = requestID;
  set({ featureLoading: true, featureError: null });
  const current = () => featureRequest === requestID && get().featurePanel === panel;
  try {
    const project = selectedProject();
    if (!project) { set({ featureError: t("open_project_first", "Open a project first."), featureRows: [] }); return; }
    if (panel === "plan") return;
    if (panel === "goals") { set({ featureRows: goalRows(currentRun().goal) }); return; }
    const method = listMethod(panel);
    if (!method) return;
    const selectedID = get().state.selectedConversationID;
    const params: JsonObject = { cwd: project.path };
    const work = async (client: Parameters<Parameters<typeof withHelper>[1]>[0], session?: string) => {
      if (session) params.sessionId = session;
      const result = unwrapExtension(await client.request(`_x.ai/${method}`, params, { timeout: method === "marketplace/list" ? 180 : 60 }));
      if (!current()) return;
      if (panel === "agents" && selectedID) {
        // Finished subagents that came without their answer have it read now, before one is opened.
        loadMissingAnswers(selectedID);
        const running = (Array.isArray(result.subagents) ? result.subagents : []) as JsonObject[];
        const listed = new Set<string>();
        for (const item of running) {
          const agentID = (item.subagentId ?? item.subagent_id ?? item.id) as string | undefined;
          if (!agentID) continue;
          listed.add(agentID);
          updateRun(selectedID, (r) => {
            const index = r.subagents.findIndex((a) => a.id === agentID);
            const base = index >= 0 ? r.subagents[index] : newSubagent(agentID);
            const next = updateSubagent(base, item);
            return { subagents: index >= 0 ? r.subagents.map((a, i) => (i === index ? next : a)) : [...r.subagents, next] };
          });
        }
        // One still shown as running that the harness no longer lists has finished unseen (its
        // notification was missed): its outcome, and its answer, are asked for.
        const unseen = (get().runs[selectedID]?.subagents ?? []).filter((a) => subagentIsRunning(a) && !listed.has(a.id));
        await Promise.all(unseen.map((a) => inspectSubagent(selectedID, a.id)));
        loadMissingAnswers(selectedID);
        if (current()) set({ featureRows: subagentRows(get().runs[selectedID]?.subagents ?? []) });
        return;
      }
      set({ featureRows: featureRows(panel, result, currentRun().commands) });
      if (panel === "hooks" && result.projectTrusted === false) set({ featureNotice: "This project's hooks are not trusted yet. Trust the folder to run them." });
    };
    if (SESSIONLESS_PANELS.includes(panel) && !selectedID) await withHelper(project.path, (client) => work(client));
    else {
      const { client, session } = await featureSession();
      await work(client, session);
    }
  } catch (error) {
    if (current()) set({ featureError: errorText(error) });
  } finally {
    if (featureRequest === requestID) set({ featureLoading: false });
  }
}

export async function toggleFeature(panel: FeaturePanel, row: FeatureRow): Promise<void> {
  await performFeature(panel, async (client, session) => {
    const request = toggleRequest(panel, row, session, selectedProject()?.path ?? "");
    if (!request) return;
    const result = unwrapExtension(await client.request(request.method, request.params, request.timeout ? { timeout: request.timeout } : {}));
    const note = noticeFrom(result);
    if (note) set({ featureNotice: note });
  });
}

export async function invokeFeature(panel: FeaturePanel, row: FeatureRow, action: string, args = ""): Promise<void> {
  const lower = action.toLowerCase();
  if (panel === "goals") { goalAction(lower); return; }
  if (lower === "use" || lower === "run") {
    const draft = useDraft(panel, row, args);
    if (draft) { set({ featurePanel: null }); setDraft(draft); }
    return;
  }
  if (lower === "open" && typeof row.payload.path === "string") { void bridge().shell.openPath(row.payload.path); return; }
  // A finished subagent's answer on disk needs no round trip to the harness.
  const taskID = get().state.selectedConversationID;
  const agent = panel === "agents" && taskID ? get().runs[taskID]?.subagents.find((a) => a.id === row.id) : undefined;
  if (lower === "inspect" && taskID && agent && lacksAnswer(agent) && (await adoptRecordedAnswer(taskID, row.id))) return;
  await performFeature(panel, async (client, session) => {
    const requests = actionRequests(panel, row, action, session, args);
    if (!requests.length) throw new Error(lower === "message" ? "Enter a message for an active subagent." : `This action is not available for ${panel}.`);
    let result: JsonObject = {};
    for (const request of requests) result = unwrapExtension(await client.request(request.method, request.params, request.timeout ? { timeout: request.timeout } : {}));
    if (lower === "inspect" && panel === "agents" && taskID) {
      const snapshot = result.snapshot;
      if (snapshot && typeof snapshot === "object" && !Array.isArray(snapshot)) {
        updateRun(taskID, (r) => ({ subagents: applySubagentSnapshot(r.subagents, snapshot as JsonObject, row.id) }));
        set({ featureRows: subagentRows(get().runs[taskID]?.subagents ?? []) });
      }
    } else if (lower === "inspect") {
      const content = typeof result.content === "string" ? result.content : JSON.stringify(result.snapshot ?? result, null, 2);
      set((s) => ({ featureRows: s.featureRows.map((r) => (r.id === row.id ? { ...r, detail: content } : r)) }));
    }
    const note = noticeFrom(result);
    if (note) set({ featureNotice: note });
  }, lower !== "inspect");
}

async function performFeature(panel: FeaturePanel, work: (client: Awaited<ReturnType<typeof featureSession>>["client"], session: string) => Promise<void>, refresh = true): Promise<void> {
  if (get().featureLoading) return;
  set({ featureLoading: true, featureError: null });
  try {
    const { client, session } = await featureSession();
    await work(client, session);
  } catch (error) {
    set({ featureError: errorText(error) });
  } finally {
    set({ featureLoading: false });
  }
  if (refresh) await refreshFeatures(panel);
}

// ---- Accounts ----

interface AccountsState {
  statuses: Partial<Record<ProviderID, AccountStatus>>;
  running: boolean;
  log: string;
  failure: string | null;
  remote: {
    signedIn: boolean; enabled: boolean; reachable: boolean; running: boolean;
    account?: string; email?: string; deviceName?: string; server?: string; url?: string; code?: string; message?: string;
  };
  update: UpdatePhase;
}

export const useAccounts = create<AccountsState>(() => ({
  statuses: {}, running: false, log: "", failure: null, remote: { signedIn: false, enabled: true, reachable: true, running: false }, update: { kind: "idle" },
}));

export async function refreshAccounts(): Promise<void> {
  try { useAccounts.setState({ statuses: await bridge().accounts.status() }); } catch { /* no bridge in tests */ }
}

export async function login(provider: string, apiKey?: string): Promise<boolean> {
  if (useAccounts.getState().running) return false;
  useAccounts.setState({ running: true, failure: null, log: apiKey ? "Checking the API key…" : "Opening browser sign-in…" });
  let output = "";
  const result = await bridge().cli.stream(loginArguments(provider, apiKey !== undefined), (line) => {
    output += line + "\n";
    useAccounts.setState((s) => ({ log: (s.log + "\n" + line).slice(-12000) }));
    const url = line.match(/https?:\/\/\S+/)?.[0];
    if (url && !apiKey) void bridge().shell.openExternal(url);
  }, { input: apiKey !== undefined ? apiKey + "\n" : undefined });
  const ok = result.code === 0;
  useAccounts.setState((s) => ({
    running: false, log: s.log + (ok ? "\nSigned in. You can start a task." : `\nSign-in exited (${result.code ?? "error"}).`),
    failure: ok ? null : loginFailureText(output + result.stderr),
  }));
  await refreshAccounts();
  if (ok) refreshModelsAfterLogin();
  return ok;
}

export async function logout(provider: string): Promise<void> {
  const result = await bridge().cli.run(["logout", provider], { timeoutMs: 30_000 });
  if (result.code !== 0) useAccounts.setState({ failure: loginFailureText(result.stderr || result.stdout) });
  await refreshAccounts();
  refreshModelsAfterLogin();
}

function refreshModelsAfterLogin(): void {
  for (const id of connectionInfo().clients.keys()) if (!get().runs[id]?.isRunning) discardConnection(id);
  void prepareSessionOptions();
}

// ---- Remote control ----

export function remoteCommand(args: string): void {
  const value = args.trim().toLowerCase();
  if (value === "login" || value === "on") void remoteLogin();
  else if (value === "logout" || value === "off") void remoteLogout();
  else if (value === "share" || value === "share on") void setRemoteSharing(true);
  else if (value === "share off") void setRemoteSharing(false);
  else set({ settingsOpen: true, settingsTab: "remote" });
}

function applyRemoteEvent(event: RemoteCLIEvent): void {
  switch (event.event) {
    case "code":
      useAccounts.setState((s) => ({ remote: { ...s.remote, code: event.userCode, url: event.page, message: undefined } }));
      if (event.page) void bridge().shell.openExternal(event.page);
      break;
    case "signed_in":
      useAccounts.setState((s) => ({ remote: { ...s.remote, signedIn: true, account: accountTitle(event.account), email: event.account.email, deviceName: event.deviceName, server: event.server, code: undefined, url: undefined, message: undefined } }));
      break;
    case "signed_out":
      useAccounts.setState((s) => ({ remote: { ...s.remote, signedIn: false, account: undefined, email: undefined, code: undefined, url: undefined } }));
      break;
    case "status":
      useAccounts.setState((s) => ({
        remote: {
          ...s.remote, signedIn: event.signedIn && !event.revoked, enabled: event.enabled, reachable: event.reachable,
          ...(event.account ? { account: accountTitle(event.account), email: event.account.email } : {}),
          ...(event.deviceName ? { deviceName: event.deviceName } : {}), ...(event.server ? { server: event.server } : {}),
        },
      }));
      break;
    case "error":
      useAccounts.setState((s) => ({ remote: { ...s.remote, message: event.message } }));
      break;
  }
}

export async function remoteStatus(): Promise<void> {
  try {
    const result = await bridge().cli.run(["remote", "status", "--json"], { timeoutMs: 15_000 });
    for (const line of result.stdout.split(/\r?\n/)) { const event = parseRemoteCLIEvent(line); if (event) applyRemoteEvent(event); }
  } catch { /* no runtime */ }
}

export async function remoteLogin(): Promise<void> {
  if (useAccounts.getState().remote.running) return;
  useAccounts.setState((s) => ({ remote: { ...s.remote, running: true, message: t("remote_starting", "Starting sign-in…"), code: undefined, url: undefined } }));
  const result = await bridge().cli.stream(["remote", "login", "--json", "--no-browser"], (line) => {
    const event = parseRemoteCLIEvent(line);
    if (event) applyRemoteEvent(event);
  });
  useAccounts.setState((s) => ({
    remote: {
      ...s.remote, running: false, code: undefined, url: undefined,
      message: s.remote.signedIn ? undefined : (s.remote.message && s.remote.message !== t("remote_starting", "Starting sign-in…") ? s.remote.message : result.stderr.trim().split("\n").pop() || t("accounts_sign_in_unfinished", "Sign-in did not finish.")),
    },
  }));
}

export async function remoteLogout(): Promise<void> {
  useAccounts.setState((s) => ({ remote: { ...s.remote, running: true, message: t("remote_signing_out", "Signing out…") } }));
  const result = await bridge().cli.run(["remote", "logout", "--json"], { timeoutMs: 30_000 });
  for (const line of result.stdout.split(/\r?\n/)) { const event = parseRemoteCLIEvent(line); if (event) applyRemoteEvent(event); }
  useAccounts.setState((s) => ({ remote: { ...s.remote, running: false, signedIn: result.code === 0 ? false : s.remote.signedIn, message: result.code === 0 ? undefined : result.stderr.trim() } }));
}

/** `[remote] enabled`: whether this computer shares its tasks while it is signed in. */
export async function setRemoteSharing(on: boolean): Promise<void> {
  try {
    const text = await bridge().fs.configText().catch(() => "");
    await bridge().fs.writeConfig(setBool(text, "enabled", on, "remote"));
    useAccounts.setState((s) => ({ remote: { ...s.remote, enabled: on } }));
  } catch (error) {
    setBanner(t("remote_save_failed", "Could not save [remote].enabled: {error}", { error: errorText(error) }), "error");
  }
}

// ---- Software update ----

export async function checkForUpdates(): Promise<void> {
  const phase = useAccounts.getState().update.kind;
  if (phase === "checking" || phase === "downloading" || phase === "installing") return;
  if (!get().info?.packaged && !get().info?.testMode) {
    useAccounts.setState({ update: { kind: "unavailable", message: t("update_unavailable_dev", "Updates come with the installed Crok Desktop app.") } });
    return;
  }
  useAccounts.setState({ update: { kind: "checking" } });
  const result = await bridge().cli.run(["upgrade", "--check", "--json"], { timeoutMs: 120_000 });
  useAccounts.setState({ update: phaseFromCheck(result.stdout.split(/\r?\n/), result.code, result.stderr) });
}

export async function installUpdate(): Promise<void> {
  if (useAccounts.getState().update.kind !== "available") return;
  useAccounts.setState({ update: { kind: "downloading", fraction: null } });
  const pid = get().info?.pid ?? 0;
  const result = await bridge().cli.stream(installArguments(pid), (line) => {
    const event = parseUpdateEvent(line);
    if (!event) return;
    useAccounts.setState((s) => ({ update: nextPhase(s.update, event) }));
    if (event.event === "ready") {
      if (localRunningTaskIDs(get().runs, taskByID).length === 0) void quitForUpdate();
    }
  });
  const phase = useAccounts.getState().update;
  if (phase.kind !== "waitingToQuit" && phase.kind !== "failed" && result.code !== 0) {
    useAccounts.setState({ update: { kind: "failed", message: result.stderr.trim() || `crok upgrade exited with status ${result.code}` } });
  }
}

export async function quitForUpdate(): Promise<void> {
  for (const id of localRunningTaskIDs(get().runs, taskByID)) stopOperation(id, "Stopped");
  await flushSaves();
  bridge().app.quit();
}

// ---- Feedback ----

export async function sendFeedback(text: string, includeTranscript: boolean): Promise<string> {
  const { client, session } = await featureSession();
  const params: JsonObject = { sessionId: session, feedback: text, message: text, includeTrace: includeTranscript, source: "grok_desktop" };
  const response = await client.request("_x.ai/feedback", params, { timeout: 60 });
  if (response.error) unwrapExtension(response);
  return "Thanks — your feedback was sent.";
}

export async function rateReply(messageID: string, rating: number | null): Promise<void> {
  const id = get().state.selectedConversationID;
  if (!id) return;
  const messages = get().transcripts[id] ?? [];
  setTranscript(id, messages.map((m) => (m.id === messageID ? { ...m, rating: rating ?? undefined } : m)));
  const client = connectionInfo().clients.get(id);
  const session = taskByID(id)?.sessionID;
  if (client && session && rating !== null) {
    const index = messages.findIndex((m) => m.id === messageID);
    const turn = messages.slice(0, index + 1).filter((m) => m.kind === "user").length - 1;
    void client.request("_x.ai/feedback/rating", { sessionId: session, rating: rating > 0 ? "good" : "bad", turnIndex: Math.max(0, turn) }).catch(() => undefined);
  }
}

// ---- Memory ----

/** Whether the selected task can run `memory/rewrite` (it needs a session, as in the terminal). */
export const canEnhanceMemoryNote = () => !!selectedTask()?.sessionID;

/** The file paths of the task's recent Read/Edit/List tool calls, oldest first. */
function recentFiles(id: string): string[] {
  const files: string[] = [];
  for (const m of get().transcripts[id] ?? []) {
    if (m.kind !== "tool") continue;
    if (!["read", "edit"].includes(m.toolKind ?? "")) continue;
    const input = (m.rawInput ?? {}) as JsonObject;
    for (const key of ["path", "file_path", "target_file", "target_directory", "directory", "filePath"]) {
      if (typeof input[key] === "string" && input[key]) { files.push(input[key] as string); break; }
    }
  }
  return files;
}

/** `memory/rewrite` with the terminal's context summary. The raw text comes back when nothing is rewritten. */
export async function rewriteMemoryNote(raw: string): Promise<string> {
  const id = get().state.selectedConversationID;
  const project = selectedProject();
  if (!project) throw new Error(t("open_project_first", "Open a project first."));
  const { client, session } = await featureSession();
  let branch: string | null = null;
  try { branch = (await bridge().git.status(project.path)).branch; } catch { /* not a repository */ }
  const prompts = id ? (get().transcripts[id] ?? []).filter((m) => m.kind === "user").map((m) => m.text) : [];
  const response = await client.request("_x.ai/memory/rewrite", {
    sessionId: session, rawText: raw, contextSummary: rememberContext(project.path, branch, prompts, id ? recentFiles(id) : []),
  }, { timeout: 120 });
  if (response.error) unwrapExtension(response);
  const result = (response.result ?? response) as JsonObject;
  const text = typeof result.rewritten === "string" ? result.rewritten : "";
  return text.trim() ? text : raw;
}

const memoryModes = new Map<string, MemoryNoteMode>();

/** The store a note goes to: what the task's memory listing showed, else config and disk. */
export async function memoryNoteMode(): Promise<{ mode: MemoryNoteMode; destination: string }> {
  const answer = await bridge().memory.mode();
  const id = get().state.selectedConversationID;
  let mode = (id && memoryModes.get(id)) || null;
  if (!mode && id) {
    const client = connectionInfo().clients.get(id);
    const session = taskByID(id)?.sessionID;
    if (client && session && connectionInfo().loaded.has(id)) {
      try {
        const result = unwrapExtension(await client.request("_x.ai/memory/list", { sessionId: session }, { timeout: 15 }));
        const paths = ((Array.isArray(result.files) ? result.files : Array.isArray(result.entries) ? result.entries : []) as JsonObject[])
          .map((f) => (typeof f.path === "string" ? f.path : "")).filter(Boolean);
        mode = modeForListedPaths(paths, get().info?.crokHome ?? "");
        if (mode) memoryModes.set(id, mode);
      } catch { /* fall back to config */ }
    }
  }
  const chosen = mode ?? answer.mode;
  return { mode: chosen, destination: chosen === "legacy" ? answer.legacy : answer.v2 };
}

/** Saves like the terminal: a "Saving" line, then the outcome. */
export async function saveMemoryNote(text: string, mode: MemoryNoteMode): Promise<boolean> {
  setBanner("Saving memory note...");
  try {
    await bridge().memory.save(text, mode);
    setBanner("Memory note saved", "success");
    return true;
  } catch (error) {
    setBanner(`Couldn't save memory note: ${errorText(error).replace(/^Error invoking remote method '[^']+': (Error: )?/, "")}`, "error");
    return false;
  }
}

/** `/remember <text>` saves at once; without text it opens the sheet. */
export async function remember(text: string): Promise<void> {
  if (!text.trim()) { openSheet({ kind: "remember" }); return; }
  const { mode } = await memoryNoteMode();
  await saveMemoryNote(text, mode);
}

export { cancel, newTask, addProject };

// ---- Saved plan (/view-plan) ----

/** The harness's saved Markdown plan for the selected task, read from its session folder. */
export async function loadSavedPlan(): Promise<string | null> {
  const project = selectedProject();
  const task = selectedTask();
  if (!project || !task?.sessionID) return null;
  const { client, session } = await featureSession();
  const result = unwrapExtension(await client.request("_x.ai/session/state", { sessionId: session, cwd: project.path }));
  const summary = result.summary as JsonObject | undefined;
  if (!summary) throw new Error("The harness did not return the saved session metadata.");
  const home = typeof summary.grok_home === "string" ? summary.grok_home : null;
  const cwd = typeof (summary.info as JsonObject | undefined)?.cwd === "string" ? ((summary.info as JsonObject).cwd as string) : project.path;
  return bridge().fs.savedPlan(home, cwd, session);
}
