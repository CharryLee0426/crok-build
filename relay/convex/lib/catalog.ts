import type { Doc } from "../_generated/dataModel";
import { isStarting } from "./starting";

/**
 * Refresh (relay/DESIGN.md §2, "Every session, not only running ones"): someone asked for a fresh listing after the
 * computer's last catalog upload began, so the next crok there to ask (`bridge:beginCatalog`) lists every session again
 * at once, whichever crok holds the catalog and however recently it listed them.
 */
export function refreshWanted(sync: Doc<"catalogSyncs">): boolean {
  return sync.refreshAt !== undefined && sync.refreshAt > sync.startedAt;
}

/** A refresh asked for at or after `since` that no finished upload has answered yet. */
export function refreshPending(sync: Doc<"catalogSyncs">, since: number): boolean {
  if (sync.refreshAt === undefined || sync.refreshAt < since) return false;
  return refreshWanted(sync) || sync.finishedAt === undefined;
}

/**
 * Whether the relay may drop a session its computer no longer lists: not while a crok runs it, nor a new session made
 * from another device (not on the computer's disk until it opens).
 */
export function droppable(session: Pick<Doc<"sessions">, "online" | "sessionId">): boolean {
  return !session.online && !isStarting(session);
}

/**
 * What ending a catalog upload drops (`bridge:finishCatalog`): the computer's droppable sessions missing from the ones
 * it `listed`, at most `limit` (each drop schedules the deletion of a transcript, and one mutation may schedule only
 * so many functions); the rest go at the computer's next full listing. `used`: the projects that keep a session.
 */
export function unlisted<S extends Pick<Doc<"sessions">, "sessionId" | "online" | "projectPath" | "cwd">>(
  sessions: S[],
  listed: Set<string>,
  limit: number,
): { gone: S[]; used: Set<string> } {
  const gone: S[] = [];
  const used = new Set<string>();
  for (const session of sessions) {
    if (droppable(session) && !listed.has(session.sessionId) && gone.length < limit) gone.push(session);
    else used.add(session.projectPath || session.cwd);
  }
  return { gone, used };
}
