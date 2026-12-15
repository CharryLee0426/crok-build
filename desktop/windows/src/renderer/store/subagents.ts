// Subagents' answers and spend: the subagent half of the macOS app's OverviewPanelModel, and
// AppStore.adoptSubagentAnswer. A finished subagent's final answer is read as it finishes, from the
// harness's record of it on disk and failing that from the harness, so it is here before anyone opens
// it; and the session's cost is read again while subagents work and the moment one finishes.
import { unwrapExtension, type JsonObject } from "@shared/acp-client";
import { subagentRows } from "@shared/features";
import {
  adoptSubagentAnswer, applySubagentSnapshot, finalAnswer, lacksAnswer, subagentRecordAnswer, type SubagentState,
} from "@shared/session";
import { bridge, connectionInfo, projectRecord, storeGet, storeSet, taskByID, updateRun } from "./store";

/** How long the cost waits, after a subagent reports progress, before it is read again. Each running
 * subagent reports every couple of seconds; one read covers them all. */
export const SUBAGENT_COST_DELAY_MS = 1500;

/** Finished subagents whose answer is being asked for, so none is asked for twice at once. */
const answerLoads = new Set<string>();
/** Finished subagents neither the record nor the harness had an answer for. */
const answersNotFound = new Set<string>();
/** A read of the cost that subagent activity asked for; `delayed` ones wait out the delay. */
const costRefreshes = new Map<string, { timer: ReturnType<typeof setTimeout>; delayed: boolean }>();

const key = (taskID: string, agentID: string) => `${taskID}|${agentID}`;

function subagent(taskID: string, agentID: string): SubagentState | undefined {
  return storeGet().runs[taskID]?.subagents.find((a) => a.id === agentID);
}

/** The Subagents panel shows the selected task's subagents as they change, without asking the harness. */
export function refreshSubagentRows(taskID: string): void {
  const s = storeGet();
  if (s.state.selectedConversationID === taskID && s.featurePanel === "agents") storeSet({ featureRows: subagentRows(s.runs[taskID]?.subagents ?? []) });
}

function live(taskID: string) {
  const { clients, loaded } = connectionInfo();
  const client = clients.get(taskID);
  return client && loaded.has(taskID) ? client : null;
}

/** Gives a finished subagent the answer read from the harness's record of it. False when the subagent
 * is gone, already has an answer, or the record held nothing to show. */
export function adoptAnswer(taskID: string, agentID: string, answer: string): boolean {
  const agent = subagent(taskID, agentID);
  if (!agent || finalAnswer(agent) !== null) return false;
  const next = adoptSubagentAnswer(agent, answer);
  if (finalAnswer(next) === null) return false;
  updateRun(taskID, (r) => ({ subagents: r.subagents.map((a) => (a.id === agentID ? next : a)) }));
  refreshSubagentRows(taskID);
  return true;
}

/** Takes a finished subagent's answer from the harness's record of it on disk. That needs no round
 * trip to the harness, and the record outlasts a harness that has restarted. */
export async function adoptRecordedAnswer(taskID: string, agentID: string): Promise<boolean> {
  const task = taskByID(taskID);
  // Another computer keeps its session's records; nothing here can read them.
  if (!task || task.remote || !task.sessionID) return false;
  const project = projectRecord(task.projectID);
  if (!project) return false;
  const text = await bridge().fs.subagentRecord(project.path, task.sessionID, agentID).catch(() => null);
  const answer = text ? subagentRecordAnswer(text) : null;
  return answer !== null && adoptAnswer(taskID, agentID, answer);
}

/** The harness's snapshot of one subagent, when the task's session is connected. */
async function fetchSnapshot(taskID: string, agentID: string): Promise<void> {
  const client = live(taskID);
  if (!client) return;
  try {
    const result = unwrapExtension(await client.request("_x.ai/subagent/get", { subagentId: agentID, block: false }, { timeout: 20 }));
    const snapshot = result.snapshot;
    if (snapshot && typeof snapshot === "object" && !Array.isArray(snapshot)) {
      updateRun(taskID, (r) => ({ subagents: applySubagentSnapshot(r.subagents, snapshot as JsonObject, agentID) }));
      refreshSubagentRows(taskID);
    }
  } catch {
    // The detail already here stays.
  }
}

/** Reads a finished subagent's answer when it arrived without one: from the record on disk, then from
 * the harness. Called as a subagent finishes and as a task's subagents are listed, so the answer is
 * already here when someone opens it. */
export async function loadAnswerIfMissing(taskID: string, agentID: string): Promise<void> {
  const agent = subagent(taskID, agentID);
  if (!agent || !lacksAnswer(agent)) return;
  const k = key(taskID, agentID);
  if (answersNotFound.has(k) || answerLoads.has(k)) return;
  answerLoads.add(k);
  try {
    if (await adoptRecordedAnswer(taskID, agentID)) return;
    await fetchSnapshot(taskID, agentID);
    // The harness writes the record as the subagent completes: it may have landed since.
    const after = subagent(taskID, agentID);
    if (after && lacksAnswer(after) && !(await adoptRecordedAnswer(taskID, agentID))) answersNotFound.add(k);
  } finally {
    answerLoads.delete(k);
  }
}

export function loadMissingAnswers(taskID: string): void {
  for (const agent of storeGet().runs[taskID]?.subagents ?? []) if (lacksAnswer(agent)) void loadAnswerIfMissing(taskID, agent.id);
}

/** Reads a subagent again: a running one's activity, a finished one's outcome and answer. A finished
 * one whose answer is missing gets it from the record before asking the harness. */
export async function inspectSubagent(taskID: string, agentID: string): Promise<void> {
  const agent = subagent(taskID, agentID);
  if (agent && lacksAnswer(agent) && (await adoptRecordedAnswer(taskID, agentID))) return;
  await fetchSnapshot(taskID, agentID);
  const after = subagent(taskID, agentID);
  if (after && lacksAnswer(after)) await adoptRecordedAnswer(taskID, agentID);
  answersNotFound.delete(key(taskID, agentID));
}

/** A subagent of this task spent something or finished. What it spends is in the session's usage, so
 * the cost is read again: at once when one finishes, its bill having landed, and after
 * SUBAGENT_COST_DELAY_MS while they work, once for however many report in that time. */
export function subagentActivity(taskID: string, finished: boolean): void {
  if (!live(taskID)) return;
  const pending = costRefreshes.get(taskID);
  if (pending) {
    // A read that is already due at once covers this; one that is waiting is brought forward.
    if (!finished || !pending.delayed) return;
    clearTimeout(pending.timer);
  }
  const timer = setTimeout(() => {
    costRefreshes.delete(taskID);
    storeSet((s) => ({ subagentSpend: { ...s.subagentSpend, [taskID]: (s.subagentSpend[taskID] ?? 0) + 1 } }));
  }, finished ? 0 : SUBAGENT_COST_DELAY_MS);
  costRefreshes.set(taskID, { timer, delayed: !finished });
}

/** A session update about a subagent has been applied to the task: the panel follows it, the cost is
 * read again, and one that finished without sending its answer has it read now, not on a click. */
export function subagentUpdated(taskID: string, update: JsonObject): void {
  refreshSubagentRows(taskID);
  const finished = update.sessionUpdate === "subagent_finished";
  subagentActivity(taskID, finished);
  const agentID = typeof update.subagent_id === "string" ? update.subagent_id : typeof update.subagentId === "string" ? update.subagentId : null;
  if (finished && agentID) void loadAnswerIfMissing(taskID, agentID);
}

/** Forgets what the loads remember, for tests. */
export function resetSubagentLoads(): void {
  answerLoads.clear();
  answersNotFound.clear();
  for (const pending of costRefreshes.values()) clearTimeout(pending.timer);
  costRefreshes.clear();
}
