/**
 * What a task's harness reports about its session, as the composer and panels show it: models and
 * thinking levels (SessionOptions in Models.swift), permission and question requests, plan entries,
 * goals and subagents (CommandModels.swift). Pure parsing, shared by the store and the tests.
 */
import { reasoningName } from "./l10n";

type Raw = Record<string, unknown>;
const isObject = (value: unknown): value is Raw => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const num = (value: unknown): number | undefined => (typeof value === "number" && Number.isFinite(value) ? value : undefined);
const str = (value: unknown): string | undefined => (typeof value === "string" ? value : undefined);

export interface ModelOption {
  id: string;
  name: string;
  reasoningOptions: ModelOption[];
  defaultReasoningID: string;
  contextWindow?: number;
}

const VALID_EFFORTS = new Set(["none", "minimal", "low", "medium", "high", "xhigh", "max"]);

function effortLabel(value: string): string {
  return value === "xhigh" ? "Extra high" : value.charAt(0).toUpperCase() + value.slice(1);
}

export function option(id: string, name: string): ModelOption {
  return { id, name, reasoningOptions: [], defaultReasoningID: "" };
}

/** The models whose name or id holds `query`, ignoring case, as the macOS composer's model search filters them. */
export function filterModels(models: readonly ModelOption[], query: string): ModelOption[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [...models];
  return models.filter((model) => model.name.toLowerCase().includes(needle) || model.id.toLowerCase().includes(needle));
}

/** `availableModels` of a model state (`session/new`'s `models`, `_x.ai/models/list`) as model options. */
export function parseModels(state: unknown): ModelOption[] {
  if (!isObject(state) || !Array.isArray(state.availableModels)) return [];
  const out: ModelOption[] = [];
  for (const value of state.availableModels) {
    if (!isObject(value) || typeof value.modelId !== "string") continue;
    const meta = isObject(value._meta) ? value._meta : {};
    const model = option(value.modelId, str(value.name) ?? value.modelId);
    const window = num(meta.totalContextTokens);
    if (window && window > 0) model.contextWindow = window;
    if (meta.supportsReasoningEffort !== true) {
      out.push(model);
      continue;
    }
    const efforts: { option: ModelOption; canonical: string; isDefault: boolean }[] = [];
    for (const entry of Array.isArray(meta.reasoningEfforts) ? meta.reasoningEfforts : []) {
      const item: Raw = isObject(entry) ? entry : { value: entry };
      const canonical = str(item.value);
      if (!canonical || !VALID_EFFORTS.has(canonical)) continue;
      const id = str(item.id) ?? canonical;
      efforts.push({ option: option(id, str(item.label) ?? effortLabel(canonical)), canonical, isDefault: item.default === true });
    }
    model.reasoningOptions = efforts.length
      ? efforts.map((e) => e.option)
      : ["minimal", "low", "medium", "high", "xhigh"].map((id) => option(id, effortLabel(id)));
    const current = str(meta.reasoningEffort) ?? "";
    model.defaultReasoningID =
      efforts.find((e) => e.canonical === current)?.option.id ??
      model.reasoningOptions.find((o) => o.id === current)?.id ??
      (VALID_EFFORTS.has(current) ? current : undefined) ??
      efforts.find((e) => e.isDefault)?.option.id ??
      model.reasoningOptions[0]?.id ??
      "";
    out.push(model);
  }
  return out;
}

/** The choices of a config option (`session/set_config_option`'s `configOptions` entries), groups flattened. */
export function configChoices(value: unknown): ModelOption[] {
  if (!isObject(value) || !Array.isArray(value.options)) return [];
  return value.options.flatMap((item): ModelOption[] => {
    if (!isObject(item)) return [];
    if (item.options !== undefined) return configChoices(item);
    if (typeof item.value !== "string") return [];
    return [option(item.value, str(item.name) ?? item.value)];
  });
}

export function reasoningLabel(model: ModelOption | undefined, id: string): string {
  const entry = model?.reasoningOptions.find((o) => o.id === id);
  return reasoningName(id, entry?.name ?? effortLabel(id));
}

// ---- Approvals and questions ----

export interface PermissionOption {
  id: string;
  name: string;
  kind: string;
}

export interface AgentQuestion {
  question: string;
  options: string[];
  multiSelect: boolean;
  descriptions: Record<string, string>;
}

export function parseQuestion(value: unknown): AgentQuestion | null {
  if (!isObject(value) || typeof value.question !== "string") return null;
  const options = Array.isArray(value.options) ? value.options.filter(isObject) : [];
  const descriptions: Record<string, string> = {};
  for (const item of options) {
    if (typeof item.label === "string" && typeof item.description === "string" && item.description.trim()) descriptions[item.label] = item.description;
  }
  return {
    question: value.question,
    options: options.map((o) => o.label).filter((l): l is string => typeof l === "string"),
    multiSelect: value.multiSelect === true || value.multi_select === true,
    descriptions,
  };
}

export function isAnswered(question: AgentQuestion, selections: Record<string, string[]>, notes: Record<string, string>): boolean {
  return (selections[question.question] ?? []).length > 0 || (notes[question.question] ?? "").trim().length > 0;
}

/** The `accepted` answer for the agent. A question with neither a choice nor words is left out; one answered in words only is "Other". */
export function questionResponse(questions: AgentQuestion[], answers: Record<string, string[]>, notes: Record<string, string> = {}): Raw {
  const wire: Record<string, string[]> = {};
  const annotations: Record<string, { notes: string }> = {};
  for (const question of questions) {
    const supplied = answers[question.question] ?? [];
    const selected = question.options.filter((o) => supplied.includes(o));
    const custom = supplied.filter((s) => !question.options.includes(s));
    const note = [notes[question.question] ?? "", ...custom].filter((n) => n.trim()).join("\n");
    if (!selected.length && !note) continue;
    wire[question.question] = selected.length ? selected : ["Other"];
    if (note) annotations[question.question] = { notes: note };
  }
  return { outcome: "accepted", answers: wire, annotations };
}

/** Each answer of a permission card in the interface language (the harness's English names). */
export const PERMISSION_NAMES: Record<string, string> = {
  Yes: "permission_yes",
  "Yes, proceed": "permission_yes_proceed",
  "Yes, allow once": "permission_yes_allow_once",
  "Yes, send once": "permission_yes_send_once",
  "Yes, allow all edits during this session": "permission_edits_session",
  "Yes, allow browser actions for this session": "permission_browser_session",
  "Yes, allow computer use for this session": "permission_computer_session",
  "Yes, allow phone actions for this session": "permission_phone_session",
  "Yes, and don't ask again for anything (always-approve mode)": "permission_always_approve",
  "Yes, and don't ask again for bash commands": "permission_always_bash",
  "No, and tell Crok what to do differently": "permission_reject_tell",
  "No, and don't ask again for this command": "permission_reject_command",
  "always allow": "permission_always_allow",
  "allow once": "permission_allow_once",
  "reject once": "permission_reject_once",
};

// ---- Plan, goal, subagents ----

export interface PlanEntry {
  id: number;
  content: string;
  status: string;
}

export function parsePlan(update: Raw): PlanEntry[] {
  return (Array.isArray(update.entries) ? update.entries : []).filter(isObject).map((entry, index) => ({
    id: index,
    content: str(entry.content) ?? "",
    status: str(entry.status) ?? "pending",
  }));
}

export interface GoalState {
  id: string;
  objective: string;
  status: string;
  phase: string;
  tokenBudget?: number;
  tokensUsed: number;
  elapsedMS: number;
  detail: string;
}

export function parseGoal(value: Raw): GoalState {
  return {
    id: str(value.goal_id) ?? str(value.goalId) ?? "goal",
    objective: str(value.objective) ?? "",
    status: str(value.status) ?? "active",
    phase: str(value.phase) ?? "idle",
    tokenBudget: num(value.token_budget) ?? num(value.tokenBudget),
    tokensUsed: num(value.tokens_used) ?? num(value.tokensUsed) ?? 0,
    elapsedMS: num(value.elapsed_ms) ?? num(value.elapsedMs) ?? 0,
    detail: str(value.pause_message) ?? str(value.last_event_detail) ?? "",
  };
}

export const goalIsActive = (goal: GoalState): boolean => goal.status === "active";
export const goalIsPaused = (goal: GoalState): boolean =>
  goal.status.includes("paused") || goal.status === "blocked" || goal.status === "budget_limited";

export interface SubagentState {
  id: string;
  title: string;
  agentType: string;
  status: string;
  tokensUsed: number;
  toolCalls: number;
  turns: number;
  /** The final answer once the subagent has given one; otherwise why it failed or was stopped. */
  detail: string;
  /** `detail` is the subagent's final answer: Markdown, drawn as a reply is. An error or a cancel
   * reason is plain text. */
  detailIsAnswer?: boolean;
  address?: string;
  attemptID?: string;
  childSessionID?: string;
  startedAt?: number;
}

export function newSubagent(id: string): SubagentState {
  return { id, title: "Subagent", agentType: "", status: "running", tokensUsed: 0, toolCalls: 0, turns: 0, detail: "" };
}

/** What the harness returns in place of a completed subagent's answer it no longer holds. */
export const SUBAGENT_ANSWER_UNAVAILABLE = "[subagent output no longer available]";

/** The final answer a notification or a snapshot carries, if it carries one. */
export function subagentAnswerIn(value: Raw): string | undefined {
  const output = str(value.output);
  if (output === undefined || output === SUBAGENT_ANSWER_UNAVAILABLE || !output.trim()) return undefined;
  return output;
}

export const subagentIsRunning = (agent: SubagentState): boolean => agent.status === "running" || agent.status === "initializing";

/** The subagent's final answer, when it is here to show. */
export const finalAnswer = (agent: SubagentState): string | null => (agent.detailIsAnswer && agent.detail ? agent.detail : null);

/** Why a subagent that gave no answer ended: its error, or the reason it was stopped. */
export const failureReason = (agent: SubagentState): string | null => (!agent.detailIsAnswer && agent.detail ? agent.detail : null);

/** It finished, and its answer has not reached the app: worth reading before anyone asks to see it. */
export const lacksAnswer = (agent: SubagentState): boolean =>
  !subagentIsRunning(agent) && finalAnswer(agent) === null && (agent.status === "completed" || agent.status === "done");

export const subagentMetrics = (agent: SubagentState): string => `${agent.turns} turns · ${agent.toolCalls} tool calls · ${agent.tokensUsed} tokens`;

/** Takes a final answer found elsewhere (the harness's record of the subagent on disk). */
export function adoptSubagentAnswer(agent: SubagentState, answer: string): SubagentState {
  return answer.trim() ? { ...agent, detail: answer, detailIsAnswer: true } : agent;
}

/** The answer in the harness's record of a finished subagent (`subagents/<id>/output.json` in the
 * session's folder): null for another schema, or a record with nothing in it. */
export function subagentRecordAnswer(text: string): string | null {
  try {
    const file = JSON.parse(text) as Raw;
    if (!file || typeof file !== "object" || file.schema_version !== 1) return null;
    const output = str(file.output);
    return output && output.trim() ? output : null;
  } catch { return null; }
}

export function updateSubagent(current: SubagentState, value: Raw): SubagentState {
  return {
    ...current,
    title: str(value.description) ?? current.title,
    agentType: str(value.subagent_type) ?? str(value.subagentType) ?? current.agentType,
    status: str(value.status) ?? current.status,
    tokensUsed: num(value.tokens_used) ?? num(value.tokensUsed) ?? current.tokensUsed,
    toolCalls: num(value.tool_call_count) ?? num(value.toolCallCount) ?? num(value.tool_calls) ?? num(value.toolCalls) ?? current.toolCalls,
    turns: num(value.turn_count) ?? num(value.turnCount) ?? num(value.turns) ?? current.turns,
    ...outcome(current, value),
    address: str(value.agentAddress) ?? str(value.agent_address) ?? current.address,
    attemptID: str(value.attempt_id) ?? str(value.attemptId) ?? current.attemptID,
    childSessionID: str(value.child_session_id) ?? str(value.childSessionId) ?? current.childSessionID,
    startedAt: num(value.startedAtEpochMs) ?? current.startedAt,
  };
}

/** The answer a report carries; else, while no answer is here, its error or stop reason. An answer
 * already here outlasts a later report that carries none: a replayed finish, or a snapshot from a
 * harness that has dropped the output. */
function outcome(current: SubagentState, value: Raw): Pick<SubagentState, "detail" | "detailIsAnswer"> {
  const answer = subagentAnswerIn(value);
  if (answer !== undefined) return { detail: answer, detailIsAnswer: true };
  if (!current.detailIsAnswer) {
    const reason = [value.error, value.failureError, value.cancelReason].find((v): v is string => typeof v === "string" && v !== "");
    if (reason !== undefined) return { detail: reason, detailIsAnswer: false };
  }
  return { detail: current.detail, detailIsAnswer: current.detailIsAnswer };
}

/** Applies a subagent session update (`subagent_spawned`, `_progress`, `_finished`) to the list. */
export function applySubagentUpdate(list: SubagentState[], update: Raw): SubagentState[] {
  const kind = str(update.sessionUpdate);
  const id = str(update.subagent_id) ?? str(update.subagentId);
  if (!id || !kind?.startsWith("subagent_")) return list;
  const index = list.findIndex((s) => s.id === id);
  let base = index >= 0 ? list[index] : newSubagent(id);
  if (index >= 0) {
    // As AppStore.updateSubagent: a spawn for another attempt starts the subagent afresh, and a late
    // update from an earlier attempt is dropped.
    const attempt = str(update.attempt_id) ?? str(update.attemptId);
    if (kind === "subagent_spawned") {
      if (attempt !== base.attemptID) base = newSubagent(id);
      // Running again, it has no final answer yet: the last run's is not this one's.
      else base = { ...base, detail: "", detailIsAnswer: false };
    } else if (attempt !== undefined && base.attemptID !== undefined && attempt !== base.attemptID) {
      return list;
    }
  }
  let next = updateSubagent(base, update);
  if (kind === "subagent_finished" && !str(update.status)) next = { ...next, status: "completed" };
  if (kind === "subagent_spawned") next = { ...next, status: "running" };
  const out = [...list];
  if (index >= 0) out[index] = next;
  else out.push(next);
  return out;
}

/** Applies the harness's snapshot of one subagent (`_x.ai/subagent/get`, `subagent/list_running`), as
 * AppStore.updateSubagent does with a report that is no session update: a snapshot of an earlier
 * attempt is dropped. `fallbackID` names the subagent when the snapshot does not. */
export function applySubagentSnapshot(list: SubagentState[], snapshot: Raw, fallbackID?: string): SubagentState[] {
  const id = str(snapshot.subagent_id) ?? str(snapshot.subagentId) ?? fallbackID;
  if (!id) return list;
  const index = list.findIndex((s) => s.id === id);
  const base = index >= 0 ? list[index] : newSubagent(id);
  const attempt = str(snapshot.attempt_id) ?? str(snapshot.attemptId);
  if (index >= 0 && attempt !== undefined && base.attemptID !== undefined && attempt !== base.attemptID) return list;
  const next = updateSubagent(base, snapshot);
  const out = [...list];
  if (index >= 0) out[index] = next;
  else out.push(next);
  return out;
}

/** Running (or starting) subagents first, then the rest, newest last within each group. */
export function orderSubagents(list: readonly SubagentState[]): SubagentState[] {
  return [...list.filter(subagentIsRunning), ...list.filter((s) => !subagentIsRunning(s))];
}

// ---- A2A teams ----

export interface A2ATeamMember {
  id: string;
  name: string;
  role: string;
  transport: string;
  url?: string;
  status: string;
  skills: string[];
}

export interface A2ATeamTask {
  id: string;
  memberID: string;
  memberName: string;
  state: string;
  summary?: string;
}

export interface A2ATeam {
  id: string;
  name: string;
  goal: string;
  disbanded: boolean;
  members: A2ATeamMember[];
  tasks: A2ATeamTask[];
}

export function parseTeam(update: Raw): A2ATeam | null {
  const snap = isObject(update.snapshot) ? update.snapshot : update;
  const id = str(snap.teamId) ?? str(update.team_id);
  if (!id) return null;
  return {
    id,
    name: str(snap.name) ?? str(update.name) ?? "A2A Team",
    goal: str(snap.goal) ?? str(update.goal) ?? "",
    disbanded: Boolean(snap.disbanded ?? update.disbanded ?? false),
    members: (Array.isArray(snap.members) ? snap.members : []).filter(isObject).map((m, i) => ({
      id: str(m.memberId) ?? `member-${i}`,
      name: str(m.name) ?? "Agent",
      role: str(m.role) ?? "",
      transport: str(m.transport) ?? "a2a",
      url: str(m.url),
      status: str(m.status) ?? "idle",
      skills: Array.isArray(m.skills) ? m.skills.filter((s): s is string => typeof s === "string") : [],
    })),
    tasks: (Array.isArray(snap.tasks) ? snap.tasks : []).filter(isObject).map((task, i) => ({
      id: str(task.taskId) ?? `task-${i}`,
      memberID: str(task.memberId) ?? "",
      memberName: str(task.memberName) ?? "Agent",
      state: str(task.state) ?? "working",
      summary: str(task.summary),
    })),
  };
}
