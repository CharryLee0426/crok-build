// Reads a task's session cost and token totals: the open harness's ledger when its session is
// connected (which counts the task's subagents, finished ones in full and running ones so far), and
// the session's `usage.json` on disk otherwise. The store keeps the reading per task, so the
// Overview card, the turn's model responses and subagent activity all move the same figure.
import { unwrapExtension, type JsonObject } from "@shared/acp-client";
import { mergeCost, sessionCostReading, type SessionCost } from "@shared/overview";
import { sameCounts, sessionUsageCounts } from "@shared/tokens";
import { bridge, connectionInfo, projectRecord, storeGet, storeSet, taskByID } from "./store";

/** A read asked for while one was in flight: the loop reads once more when it finishes. */
const again = new Set<string>();
const reads = new Map<string, Promise<void>>();
/** Orders overlapping reads of one task so a slower answer never replaces a newer one. */
const generations = new Map<string, number>();

/** Reads a task's session cost again. It never starts a harness session, and a known figure stays
 * when a read has nothing to replace it. Requests made while one read is in flight coalesce into
 * one more read afterwards. */
export function refreshSessionCost(taskID: string): Promise<void> {
  const inFlight = reads.get(taskID);
  if (inFlight) {
    again.add(taskID);
    return inFlight;
  }
  const read = (async () => {
    try {
      do {
        again.delete(taskID);
        await readSessionCost(taskID).catch(() => undefined); // the last figure stands
      } while (again.has(taskID));
    } finally {
      reads.delete(taskID);
    }
  })();
  reads.set(taskID, read);
  return read;
}

async function readSessionCost(taskID: string): Promise<void> {
  const task = taskByID(taskID);
  const project = task ? projectRecord(task.projectID) : null;
  const sessionID = task?.sessionID;
  if (!task || !project || !sessionID) return;
  const generation = (generations.get(taskID) ?? 0) + 1;
  generations.set(taskID, generation);

  // Another computer keeps its session's usage.json; nothing here can read it.
  const recorded = task.remote
    ? null
    : await bridge().fs.sessionUsage(project.path, sessionID).catch(() => null);

  let response: JsonObject | null = null;
  const { clients, loaded } = connectionInfo();
  const client = clients.get(taskID);
  if (client && loaded.has(taskID)) {
    try {
      response = unwrapExtension(await client.request("_x.ai/session/usage", { sessionId: sessionID }, { timeout: 15 }));
    } catch { /* the file's figure stands */ }
  }
  if (generations.get(taskID) !== generation) return;
  const current = taskByID(taskID);
  if (!current || current.sessionID !== sessionID) return;

  const cost = sessionCostReading(recorded, response);
  const usage = response?.usage;
  const parsedTokens = usage && typeof usage === "object" && !Array.isArray(usage) ? sessionUsageCounts(usage as JsonObject) : null;
  const tokens = parsedTokens && (parsedTokens.input + parsedTokens.output + parsedTokens.cacheRead + parsedTokens.cacheCreation) > 0 ? parsedTokens : null;
  const previous = storeGet().sessionUsage[taskID];
  const sameSession = previous?.sessionID === sessionID;
  const nextCost = cost ? mergeCost(cost, sameSession ? previous?.cost ?? null : null) : sameSession ? previous?.cost ?? null : null;
  const nextTokens = tokens ?? (sameSession ? previous?.tokens ?? null : null);
  if (sameSession && sameCost(nextCost, previous?.cost ?? null) && sameCounts(nextTokens, previous?.tokens ?? null)) return;
  if (!previous && !nextCost && !nextTokens) return;
  storeSet((s) => ({
    sessionUsage: { ...s.sessionUsage, [taskID]: { sessionID, cost: nextCost, tokens: nextTokens } },
  }));
}

function sameCost(a: SessionCost | null, b: SessionCost | null): boolean {
  return a === b || (!!a && !!b && a.ticks === b.ticks && a.modelCalls === b.modelCalls
    && a.isEstimated === b.isEstimated && a.isPartial === b.isPartial && a.isIncomplete === b.isIncomplete);
}
