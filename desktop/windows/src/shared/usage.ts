// /usage, /context and /session-info: one sheet with the terminal's three tabs (macOS UsageSheet).
// `_x.ai/session/info` gives the session, its model and the context window; `_x.ai/session/usage`
// the token and cost totals since the session started.
import { t } from "./l10n";
import { formatRateValue } from "./tokens";

type Obj = Record<string, unknown>;

const uint = (v: unknown): number => {
  const n = typeof v === "number" ? v : typeof v === "string" && /^\d+$/.test(v) ? Number(v) : 0;
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
};
const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v : null);

export type UsageTab = "context" | "usage" | "session";
export const USAGE_TABS: { id: UsageTab; title: () => string }[] = [
  { id: "context", title: () => t("usage_tab_context", "Context") },
  { id: "usage", title: () => t("usage_title", "Usage") },
  { id: "session", title: () => t("session_title", "Session") },
];

export interface ContextCategory { label: string; tokens: number; detail: string | null }
export interface ContextSnapshot {
  used: number; total: number; systemPromptTokens: number; toolDefinitionsCount: number; toolDefinitionsTokens: number;
  compactionCount: number; turnCount: number; toolCallCount: number; messageTokens: number; usagePercent: number;
  autoCompactThresholdPercent: number; categories: ContextCategory[];
}

export function parseContext(context: Obj): ContextSnapshot {
  return {
    used: uint(context.used), total: uint(context.total), systemPromptTokens: uint(context.systemPromptTokens),
    toolDefinitionsCount: uint(context.toolDefinitionsCount), toolDefinitionsTokens: uint(context.toolDefinitionsTokens),
    compactionCount: uint(context.compactionCount), turnCount: uint(context.turnCount), toolCallCount: uint(context.toolCallCount),
    messageTokens: uint(context.messageTokens), usagePercent: uint(context.usagePct),
    autoCompactThresholdPercent: context.autoCompactThresholdPercent !== undefined ? uint(context.autoCompactThresholdPercent) : 85,
    categories: (Array.isArray(context.usageCategories) ? (context.usageCategories as Obj[]) : [])
      .filter((e) => str(e.label)).map((e) => ({ label: e.label as string, tokens: uint(e.tokens), detail: str(e.detail) })),
  };
}

/** System prompt, messages and overhead share the used part of the window; the rest is free. */
export function contextWindow(c: ContextSnapshot): { system: number; messages: number; overhead: number; free: number } {
  const clamped = Math.min(c.used, c.total);
  const system = Math.min(c.systemPromptTokens, clamped);
  const messages = Math.min(c.messageTokens, clamped - system);
  return { system, messages, overhead: clamped - system - messages, free: c.total > c.used ? c.total - c.used : 0 };
}

export const contextSummary = (c: ContextSnapshot) => `${tokensBig(c.used)} / ${tokensBig(c.total)} tokens (${precisePercent(c.used, c.total).toFixed(2)}%)`;

export function autoCompactLine(c: ContextSnapshot): { text: string; warning: boolean } | null {
  if (c.total <= 0) return null;
  const threshold = c.autoCompactThresholdPercent;
  const thresholdTokens = Math.ceil((c.total * threshold) / 100);
  if (c.usagePercent >= threshold) return { text: `Auto-compact triggers next turn (at ${threshold}%)`, warning: true };
  return { text: `Auto-compact at ${threshold}% · ~${tokensBig(Math.max(0, thresholdTokens - c.used))} tokens remaining`, warning: false };
}

export const contextStats = (c: ContextSnapshot) => `Turns: ${c.turnCount} · Tool calls: ${c.toolCallCount} · Compactions: ${c.compactionCount}`;
export const showsCompactTip = (c: ContextSnapshot) => c.usagePercent >= 80 && c.usagePercent < c.autoCompactThresholdPercent;

export interface SessionInfo {
  sessionID: string; cwd: string; branch: string | null; model: string | null; modelDisplayName: string | null; resolvedModelID: string | null;
  modelFingerprint: string | null; showModelFingerprint: boolean; apiBackend: string | null; conversationID: string | null; turnIndex: number;
  context: ContextSnapshot; outputTokensPerSecond: number | null;
}

export function parseSessionInfo(value: Obj): SessionInfo {
  const rate = typeof value.outputTokensPerSecond === "number" && Number.isFinite(value.outputTokensPerSecond) && value.outputTokensPerSecond > 0 ? value.outputTokensPerSecond : null;
  return {
    sessionID: typeof value.sessionId === "string" ? value.sessionId : "", cwd: typeof value.cwd === "string" ? value.cwd : "",
    branch: str(value.gitBranch), model: str(value.model), modelDisplayName: str(value.modelDisplayName), resolvedModelID: str(value.resolvedModelId),
    modelFingerprint: str(value.modelFingerprint), showModelFingerprint: value.showModelFingerprint === true, apiBackend: str(value.apiBackend),
    conversationID: str(value.conversationId), turnIndex: uint(value.turnIndex),
    context: parseContext((value.context as Obj | undefined) ?? {}), outputTokensPerSecond: rate,
  };
}

export interface InfoRow { label: string; value: string; note?: string; monospaced?: boolean }

export function modelName(display: string | null, model: string, resolved: string | null, showResolved: boolean): string {
  if (display) return display;
  if (showResolved && resolved && resolved !== model) return `${model} (${resolved})`;
  return model;
}

export function sessionInfoRows(info: SessionInfo, title: string | null, shellVersion: string | null, auth: { method: string; note?: string }, showResolvedModel = false): InfoRow[] {
  const rows: InfoRow[] = [];
  if (title?.trim()) rows.push({ label: "Title", value: title.trim() });
  rows.push({ label: "Shell version", value: shellVersion ?? "unknown" });
  rows.push({ label: "Auth method", value: auth.method, note: auth.note });
  rows.push({ label: "Session ID", value: info.sessionID, monospaced: true });
  if (info.conversationID) rows.push({ label: "Conversation ID", value: info.conversationID, monospaced: true });
  rows.push({ label: "Working directory", value: info.cwd, monospaced: true });
  rows.push({ label: "Model", value: modelName(info.modelDisplayName, info.model ?? "unknown", info.resolvedModelID, showResolvedModel) });
  if (info.showModelFingerprint && info.modelFingerprint) rows.push({ label: "Model Hash", value: info.modelFingerprint, monospaced: true });
  if (info.apiBackend) rows.push({ label: "API Backend", value: info.apiBackend });
  rows.push({ label: "Turn", value: String(info.turnIndex) });
  rows.push({ label: "Context", value: `${groupThousands(info.context.used)} / ${groupThousands(info.context.total)} tokens (${info.context.usagePercent}%)` });
  if (info.outputTokensPerSecond) rows.push({ label: "Output speed", value: `${formatRateValue(info.outputTokensPerSecond)} tok/s (session average)` });
  return rows;
}

export const copyText = (rows: readonly { label: string; value: string }[]) => rows.map((r) => `${r.label}: ${r.value}`).join("\n");

export interface SessionUsageSummary { emptyMessage: string | null; rows: { label: string; value: string }[]; models: { label: string; value: string }[]; incomplete: boolean }

/** `usage` is the response's `usage`; `costAtLeast` its `costUsdTicksAtLeast`, what is known to have
 * been spent when the bill itself is left out as partial or incomplete. `subagents` are the task's,
 * whose spend the totals count: finished ones in full, running ones so far. */
export function parseSessionUsage(usage: Obj, costAtLeast: number | null = null, subagents: readonly { status: string }[] = []): SessionUsageSummary {
  const incomplete = usage.usageIsIncomplete === true;
  const modelUsage = (usage.modelUsage && typeof usage.modelUsage === "object" ? usage.modelUsage : {}) as Record<string, Obj>;
  const calls = uint(usage.modelCalls);
  if (calls === 0 && Object.keys(modelUsage).length === 0) {
    return {
      emptyMessage: incomplete ? "Session usage: none recorded, but tracking is incomplete and may under-count." : "Session usage: no model calls yet in this session.",
      rows: [], models: [], incomplete,
    };
  }
  const g = groupThousands;
  const rows = [
    { label: "Input tokens", value: `${g(uint(usage.inputTokens))} (${g(uint(usage.cachedReadTokens))} cached)` },
    { label: "Output tokens", value: `${g(uint(usage.outputTokens))} (${g(uint(usage.reasoningTokens))} reasoning)` },
    { label: "Total tokens", value: g(uint(usage.totalTokens)) },
    { label: "Model calls", value: `${g(calls)} · API time: ${duration(uint(usage.apiDurationMs))}` },
    { label: "Cost", value: cost(usage, true, costAtLeast) },
  ];
  if (subagents.length) {
    const running = subagents.filter((a) => a.status === "running" || a.status === "initializing").length;
    const counted = `${subagents.length} subagent${subagents.length === 1 ? "" : "s"}`;
    rows.push({ label: "Includes", value: running > 0 ? `${counted} (${running} still running, counted so far)` : counted });
  }
  const names = Object.keys(modelUsage).sort();
  const models = names.length > 1
    ? names.map((name) => ({ label: name, value: `${g(uint(modelUsage[name]?.inputTokens))} in / ${g(uint(modelUsage[name]?.outputTokens))} out · ${cost(modelUsage[name] ?? {})}` }))
    : [];
  return { emptyMessage: null, rows, models, incomplete };
}

export function usageText(summary: SessionUsageSummary): string {
  if (summary.emptyMessage) return summary.emptyMessage;
  const lines = ["Session usage (since the session started):", ...summary.rows.map((r) => `  ${r.label}: ${r.value}`)];
  if (summary.models.length) lines.push("  By model:", ...summary.models.map((r) => `    ${r.label}: ${r.value}`));
  if (summary.incomplete) lines.push("  Note: usage is incomplete and may under-count.");
  return lines.join("\n");
}

// ---- Formatting ----

/** `123`, `1.2k`, `999k`; whole thousands from 99,500 so `99.9k` never jumps to `100.0k`. */
export function tokens(value: number): string {
  if (value >= 99_500) return `${Math.floor((value + 500) / 1000)}k`;
  if (value >= 1000) return `${(value / 1000).toFixed(1)}k`;
  return String(value);
}
export const tokensBig = (value: number) => (value >= 1_000_000 ? `${(value / 1_000_000).toFixed(1)}m` : tokens(value));
export const precisePercent = (used: number, total: number) => (total === 0 ? 0 : (used / total) * 100);

export function percentOfWindow(part: number, total: number): string {
  if (total <= 0) return "-";
  const percent = Math.max((part / total) * 100, part > 0 ? 0.1 : 0);
  return percent < 10 ? `${percent.toFixed(1)}%` : `${percent.toFixed(0)}%`;
}

export const groupThousands = (value: number) => String(Math.floor(value)).replace(/\B(?=(\d{3})+(?!\d))/g, ",");

export function duration(milliseconds: number): string {
  const seconds = Math.floor(milliseconds / 1000);
  if (seconds < 10) return `${(milliseconds / 1000).toFixed(1)}s`;
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m${seconds % 60}s`;
  return `${Math.floor(minutes / 60)}h${minutes % 60}m`;
}

/** USD from `costUsdTicks` (10^10 ticks per dollar). An absent cost is unknown, never free. */
/** `atLeast` is what the harness knows was spent when it leaves the cost itself out of a bill that may
 * under-count: shown as a floor, never as the cost. */
export function cost(usage: Obj, notesEstimate = false, atLeast: number | null = null): string {
  const ticks = typeof usage.costUsdTicks === "number" ? usage.costUsdTicks : typeof usage.costUsdTicks === "string" && /^-?\d+$/.test(usage.costUsdTicks) ? Number(usage.costUsdTicks) : null;
  if (ticks !== null) {
    const text = `$${(ticks / 10_000_000_000).toFixed(4)}`;
    return notesEstimate && usage.costIsEstimated === true ? `${text} (estimated at standard API prices)` : text;
  }
  if (atLeast !== null && atLeast > 0) return `at least $${(atLeast / 10_000_000_000).toFixed(4)} (the bill may under-count)`;
  return usage.costIsPartial === true ? "not available (not reported for some calls)" : "not available (not reported)";
}
