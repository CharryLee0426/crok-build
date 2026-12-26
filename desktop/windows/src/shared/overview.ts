// The Overview card (macOS OverviewPanel): what the task has cost, its working-tree changes, the
// project's pull requests and the task's subagents.
import { groupThousands } from "./usage";

type Obj = Record<string, unknown>;
export const TICKS_PER_DOLLAR = 10_000_000_000;

/** What a session has cost so far, from `_x.ai/session/usage` or the session's `usage.json`. An absent cost is unknown, never free. */
export interface SessionCost { ticks: number | null; modelCalls: number; isEstimated: boolean; isPartial: boolean; isIncomplete: boolean }

const int = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? Math.trunc(v) : typeof v === "string" && /^-?\d+$/.test(v) ? Number(v) : null);

/** Null before the session's first model call, when there is nothing to show. */
export function costFromUsage(usage: Obj): SessionCost | null {
  const ticks = int(usage.costUsdTicks);
  const calls = Math.max(0, int(usage.modelCalls) ?? 0);
  if (ticks === null && calls === 0) return null;
  return { ticks: ticks === null ? null : Math.max(0, ticks), modelCalls: calls, isEstimated: usage.costIsEstimated === true, isPartial: usage.costIsPartial === true, isIncomplete: usage.usageIsIncomplete === true };
}

/** The result of `_x.ai/session/usage`. When the harness leaves the cost out of `usage` because the
 * bill may under-count (a subagent was stopped, a call reported no cost), `costUsdTicksAtLeast` is
 * what it knows was spent. That shows, marked partial, rather than a figure that stopped moving. */
export function costFromUsageResponse(result: Obj): SessionCost | null {
  const usage = (result.usage && typeof result.usage === "object" ? result.usage : result) as Obj;
  const cost = costFromUsage(usage);
  if (!cost) return null;
  const known = int(result.costUsdTicksAtLeast);
  return cost.ticks === null && known !== null && known > 0 ? { ...cost, ticks: known, isPartial: true } : cost;
}

export function costFromUsageFile(text: string): SessionCost | null {
  try {
    const file = JSON.parse(text) as Obj;
    return file && typeof file.session === "object" && file.session ? costFromUsage(file.session as Obj) : null;
  } catch { return null; }
}

/** One read of a task's session cost: the open harness's ledger over the session's `usage.json`. The
 * ledger counts the task's subagents too (finished ones in full, running ones so far), so the live
 * figure is the whole session's spend. Null when neither source has anything to show. */
export function sessionCostReading(recordedText: string | null | undefined, response: Obj | null | undefined): SessionCost | null {
  const recorded = recordedText ? costFromUsageFile(recordedText) : null;
  const live = response ? costFromUsageResponse(response) : null;
  return live ? mergeCost(live, recorded) : recorded;
}

export const costDollars = (c: SessionCost) => (c.ticks === null ? null : c.ticks / TICKS_PER_DOLLAR);
export const mayUndercount = (c: SessionCost) => c.isPartial || c.isIncomplete;

/** `$1.23`, `<$0.01`, `$1,234.50`, `$12,346`. */
export function compactDollars(dollars: number): string {
  if (!Number.isFinite(dollars) || dollars <= 0) return "$0.00";
  if (dollars < 0.01) return "<$0.01";
  if (dollars < 1000) return `$${dollars.toFixed(2)}`;
  if (dollars < 10_000) {
    const cents = Math.round(dollars * 100);
    return `$${groupThousands(Math.floor(cents / 100))}.${String(cents % 100).padStart(2, "0")}`;
  }
  return `$${groupThousands(Math.round(dollars))}`;
}

export const costHeadline = (c: SessionCost) => { const d = costDollars(c); return d === null ? "—" : compactDollars(d); };
export const costPrecise = (c: SessionCost) => { const d = costDollars(c); return d === null ? null : `$${d.toFixed(4)}`; };

/** The open session leaves out the cost of a partial bill that `usage.json` still records: a known figure stays, marked partial. */
export function mergeCost(current: SessionCost, previous: SessionCost | null): SessionCost {
  if (current.ticks !== null || !previous || previous.ticks === null) return current;
  return { ...current, ticks: previous.ticks, isPartial: true, isEstimated: current.isEstimated || previous.isEstimated, modelCalls: Math.max(current.modelCalls, previous.modelCalls) };
}

/** `git diff --numstat` output → lines added and removed per file (binary files count no lines). */
export function parseNumstat(output: string): { path: string; additions: number; deletions: number; binary: boolean }[] {
  return output.split(/\r?\n/).filter(Boolean).map((line) => {
    const [added, deleted, ...rest] = line.split("\t");
    const binary = added === "-" && deleted === "-";
    return { path: rest.join("\t"), additions: binary ? 0 : Number(added) || 0, deletions: binary ? 0 : Number(deleted) || 0, binary };
  });
}

export interface ChangeSummary { files: number; additions: number; deletions: number }

/** Tracked changes against HEAD from numstat, plus untracked files from status. */
export function changeSummary(numstat: string, untracked: number): ChangeSummary {
  const rows = parseNumstat(numstat);
  return { files: rows.length + untracked, additions: rows.reduce((n, r) => n + r.additions, 0), deletions: rows.reduce((n, r) => n + r.deletions, 0) };
}
