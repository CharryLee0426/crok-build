import type { Doc } from "../_generated/dataModel";

/**
 * How long a crok that claimed a `history` command may take to push the transcript (it reads the last turns from disk,
 * which takes seconds). One still `delivered` after this was claimed by a crok that quit or lost its connection since:
 * nothing else ends it (the cron only fails commands nobody picked up), so the next open asks again.
 */
export const HISTORY_READ_MS = 2 * 60 * 1000;

/** Whether a `history` command still stands for its session's transcript being on its way. */
export function historyUnderWay(command: Pick<Doc<"commands">, "status" | "updatedAt">, now: number): boolean {
  if (command.status === "pending") return true;
  return command.status === "delivered" && now - command.updatedAt < HISTORY_READ_MS;
}
