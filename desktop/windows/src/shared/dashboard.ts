// The dashboard of every task (/dashboard), grouped as the terminal's: Needs input → Working → Idle →
// Inactive → Completed → Failed (macOS DashboardSheet).
export type DashboardGroup = "needsInput" | "working" | "idle" | "inactive" | "completed" | "failed";
export const DASHBOARD_GROUPS: DashboardGroup[] = ["needsInput", "working", "idle", "inactive", "completed", "failed"];

export function groupTitle(group: DashboardGroup): string {
  switch (group) {
    case "needsInput": return "Needs input";
    case "working": return "Working";
    case "idle": return "Idle";
    case "inactive": return "Inactive";
    case "completed": return "Completed";
    case "failed": return "Failed";
  }
}

export interface DashboardRun { approvals: number; questions: number; isRunning: boolean; isConfiguring: boolean; phase: string }

/** Needs input wins over everything; a connected task with background work stays Working after its turn ends. */
export function classify(run: DashboardRun | null, isLive: boolean, isUnread: boolean, hasLiveWork = false): DashboardGroup {
  if (run && run.approvals + run.questions > 0) return "needsInput";
  if (run?.isRunning || run?.isConfiguring || (isLive && hasLiveWork)) return "working";
  if (run?.phase === "Needs attention") return "failed";
  if (isUnread) return "completed";
  return isLive ? "idle" : "inactive";
}

/** A task's last line for the dashboard: its last reply or prompt, as plain text on one line. */
export function previewText(text: string, limit = 140): string {
  const plain = text
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[*_#>]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return plain.length > limit ? plain.slice(0, limit - 1) + "…" : plain;
}
