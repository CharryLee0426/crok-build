// Token counts, the composer's token meter and the context ring: a port of TokenMeter.swift.
import type { JsonObject } from "./acp-client";
import { t } from "./l10n";

/** Token counts in the harness's buckets: `input` is the uncached part of the prompt. */
export interface TokenCounts { input: number; output: number; cacheRead: number; cacheCreation: number }

export const ZERO_COUNTS: TokenCounts = { input: 0, output: 0, cacheRead: 0, cacheCreation: 0 };

const int = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? Math.trunc(value) : 0);

export function countsFrom(value: unknown): TokenCounts | null {
  if (!value || typeof value !== "object") return null;
  const v = value as JsonObject;
  return { input: int(v.input_tokens), output: int(v.output_tokens), cacheRead: int(v.cache_read_input_tokens), cacheCreation: int(v.cache_creation_input_tokens) };
}

export const promptTokens = (c: TokenCounts) => c.input + c.cacheRead + c.cacheCreation;

/** The `usage` of `_x.ai/session/usage`, whose `inputTokens` is the whole prompt: cache reads and writes
 * are part of it there, and apart from it here (macOS TokenCounts.sessionUsage). */
export function sessionUsageCounts(usage: JsonObject): TokenCounts {
  const prompt = Math.max(0, int(usage.inputTokens));
  const read = Math.max(0, int(usage.cachedReadTokens));
  const creation = Math.max(0, int(usage.cacheCreationTokens));
  return { input: Math.max(0, prompt - read - creation), output: Math.max(0, int(usage.outputTokens)), cacheRead: read, cacheCreation: creation };
}

/** Whichever of two readings of one session's totals has counted more. The session's usage is read
 * again as subagents work; the conversation's own meter only moves with the main agent. */
export function latestCounts(first: TokenCounts | null, second: TokenCounts | null): TokenCounts | null {
  if (!first) return second;
  if (!second) return first;
  return promptTokens(second) + second.output > promptTokens(first) + first.output ? second : first;
}
export const cacheHitRate = (c: TokenCounts): number | null => (promptTokens(c) > 0 ? c.cacheRead / promptTokens(c) : null);
export const addCounts = (a: TokenCounts, b: TokenCounts): TokenCounts => ({
  input: a.input + b.input, output: a.output + b.output, cacheRead: a.cacheRead + b.cacheRead, cacheCreation: a.cacheCreation + b.cacheCreation,
});
export const sameCounts = (a: TokenCounts | null, b: TokenCounts | null) =>
  a === b || (!!a && !!b && a.input === b.input && a.output === b.output && a.cacheRead === b.cacheRead && a.cacheCreation === b.cacheCreation);

/** A task's footer figures, saved with the task. */
export interface SavedTokenUsage extends TokenCounts {
  tokensPerSecond?: number | null;
  averageTokensPerSecond?: number | null;
}

/** The harness's own record of a session (`usage.json`); its `inputTokens` is the whole prompt. */
export function parseHarnessUsage(text: string): SavedTokenUsage | null {
  let file: unknown;
  try { file = JSON.parse(text); } catch { return null; }
  const session = (file as JsonObject | null)?.session as JsonObject | undefined;
  if (!session || typeof session !== "object") return null;
  const n = (key: string) => Math.max(0, int(session[key]));
  const prompt = n("inputTokens"), cacheRead = n("cachedReadTokens"), cacheCreation = n("cacheCreationTokens");
  if (!(n("modelCalls") > 0 || prompt > 0 || n("outputTokens") > 0)) return null;
  const saved: SavedTokenUsage = { input: Math.max(0, prompt - cacheRead - cacheCreation), output: n("outputTokens"), cacheRead, cacheCreation };
  const ms = n("decodeDurationMs"), decoded = n("decodeOutputTokens");
  if (ms > 0 && decoded > 0) saved.averageTokensPerSecond = (decoded * 1000) / ms;
  return saved;
}

/** `cache_miss` of a `response_started` update. */
export function cacheMissText(value: unknown): string | null {
  if (!value || typeof value !== "object") return null;
  const v = value as JsonObject;
  const changed = v.changed;
  let change: string;
  switch (changed) {
    case "model": change = t("cache_miss_model", "Prompt cache: the model changed since the previous request."); break;
    case "system": change = t("cache_miss_system", "Prompt cache: the system prompt changed since the previous request."); break;
    case "tools": change = t("cache_miss_tools", "Prompt cache: the tool list changed since the previous request."); break;
    case "messages": change = t("cache_miss_messages", "Prompt cache: earlier messages changed since the previous request."); break;
    default: return null;
  }
  const missed = int(v.missed_input_tokens);
  if (missed <= 0) return change;
  return t("cache_miss_tokens", "{change} About {tokens} input tokens after the change were not read from the cache.",
    { change, tokens: missed.toLocaleString("en-US") });
}

export type TokenRate = { kind: "measured" | "estimated" | "average"; value: number };

export interface TokenReadout {
  inputTokens: number;
  outputTokens: number;
  cachedTokens: number;
  cacheHitRate: number | null;
  rate: TokenRate | null;
}

export interface ContextUsage { used: number; window: number | null }
export const contextFraction = (u: ContextUsage): number | null => (u.window == null ? null : u.used / Math.max(1, u.window));

interface LiveResponse { promptID: string | null; firstChunkAt: number; lastChunkAt: number; bytes: number; firstChunkBytes: number }

export const BYTES_PER_TOKEN = 4;
export const MINIMUM_RATE_WINDOW = 1;

const positive = (value: number | null | undefined) => (value != null && Number.isFinite(value) && value > 0 ? value : null);

/** One task's counted tokens. Immutable: every change returns a new meter. */
export class TokenMeter {
  constructor(
    readonly carried: TokenCounts | null = null,
    readonly session: TokenCounts | null = null,
    readonly lastRate: number | null = null,
    readonly averageRate: number | null = null,
    private readonly live: LiveResponse | null = null,
  ) {}

  static fromSaved(saved: SavedTokenUsage): TokenMeter {
    const { input, output, cacheRead, cacheCreation } = saved;
    return new TokenMeter({ input, output, cacheRead, cacheCreation }, null, positive(saved.tokensPerSecond), positive(saved.averageTokensPerSecond));
  }

  get totals(): TokenCounts | null {
    if (!this.carried && !this.session) return null;
    return addCounts(this.carried ?? ZERO_COUNTS, this.session ?? ZERO_COUNTS);
  }

  get saved(): SavedTokenUsage | null {
    const totals = this.totals;
    if (!totals) return null;
    return { ...totals, tokensPerSecond: this.lastRate, averageTokensPerSecond: this.lastRate == null ? this.averageRate : null };
  }

  carryOver(): TokenMeter { return new TokenMeter(this.totals, null, this.lastRate, this.averageRate, null); }

  noteStream(bytes: number, promptID: string | null, now: number): TokenMeter {
    if (bytes <= 0) return this;
    const current = this.live;
    let live: LiveResponse;
    if (current && (promptID == null || current.promptID == null || current.promptID === promptID)) {
      live = { ...current, bytes: current.bytes + bytes, lastChunkAt: now, promptID: current.promptID ?? promptID };
    } else {
      live = { promptID, firstChunkAt: now, lastChunkAt: now, bytes, firstChunkBytes: bytes };
    }
    return new TokenMeter(this.carried, this.session, this.lastRate, this.averageRate, live);
  }

  endStream(): TokenMeter { return new TokenMeter(this.carried, this.session, this.lastRate, this.averageRate, null); }

  completeResponse(usage: TokenCounts | null, sessionUsage: TokenCounts | null, tokensPerSecond: number | null): TokenMeter {
    let carried = this.carried, session = this.session;
    if (sessionUsage) { carried = null; session = sessionUsage; }
    else if (usage) session = addCounts(session ?? ZERO_COUNTS, usage);
    return new TokenMeter(carried, session, positive(tokensPerSecond) ?? this.lastRate, this.averageRate, null);
  }

  applyRemoteUsage(counts: TokenCounts, tokensPerSecond: number | null): TokenMeter {
    return new TokenMeter(null, counts, null, positive(tokensPerSecond), null);
  }

  readout(turnRunning: boolean): TokenReadout | null {
    const live = turnRunning ? this.live : null;
    const totals = this.totals;
    if (!totals && !live) return null;
    const counted = totals ?? ZERO_COUNTS;
    const liveTokens = live ? Math.floor(live.bytes / BYTES_PER_TOKEN) : 0;
    let liveRate: number | null = null;
    if (live) {
      const window = live.lastChunkAt - live.firstChunkAt;
      if (window >= MINIMUM_RATE_WINDOW) liveRate = (live.bytes - live.firstChunkBytes) / BYTES_PER_TOKEN / window;
    }
    const rate: TokenRate | null = liveRate != null ? { kind: "estimated", value: liveRate }
      : this.lastRate != null ? { kind: "measured", value: this.lastRate }
        : this.averageRate != null ? { kind: "average", value: this.averageRate } : null;
    return { inputTokens: promptTokens(counted), outputTokens: counted.output + liveTokens, cachedTokens: counted.cacheRead, cacheHitRate: cacheHitRate(counted), rate };
  }
}

export const formatInt = (value: number) => Math.round(value).toLocaleString("en-US");

export function formatCount(value: number): string {
  if (value < 1_000) return String(Math.max(0, Math.trunc(value)));
  if (value < 10_000) return (value / 1_000).toFixed(1) + "K";
  if (value < 1_000_000) return Math.trunc(value / 1_000) + "K";
  if (value < 10_000_000) return (value / 1_000_000).toFixed(1) + "M";
  return Math.trunc(value / 1_000_000) + "M";
}

export function formatRateValue(tokensPerSecond: number): string {
  const rate = Math.min(Math.max(0, tokensPerSecond), 9_999);
  return rate < 9.95 ? rate.toFixed(1) : rate.toFixed(0);
}

export const formatPercent = (fraction: number) => `${Math.round(fraction * 100)}%`;

export function formatRate(rate: TokenRate): string {
  return rate.kind === "estimated" ? `~${formatRateValue(rate.value)} tok/s` : `${formatRateValue(rate.value)} tok/s`;
}

export function readoutHelp(readout: TokenReadout): string {
  const lines = [`Input: ${formatInt(readout.inputTokens)} tokens this session`];
  if (readout.cacheHitRate != null) lines.push(`Cache hit rate: ${formatPercent(readout.cacheHitRate)} (${formatInt(readout.cachedTokens)} tokens read from cache)`);
  lines.push(`Output: ${formatInt(readout.outputTokens)} tokens`);
  if (readout.rate?.kind === "measured") lines.push(`Speed: ${formatRateValue(readout.rate.value)} tokens per second in the last response`);
  if (readout.rate?.kind === "estimated") lines.push(`Speed: about ${formatRateValue(readout.rate.value)} tokens per second, estimated while the reply streams`);
  if (readout.rate?.kind === "average") lines.push(`Speed: ${formatRateValue(readout.rate.value)} tokens per second on average this session`);
  lines.push("Click for session usage · /usage");
  return lines.join("\n");
}

export function contextHelp(usage: ContextUsage | null): string {
  let lines = ["Context window: not measured yet"];
  const fraction = usage ? contextFraction(usage) : null;
  if (usage && usage.window != null && fraction != null) {
    lines = [`Context window: ${formatPercent(fraction)} full`,
      `${formatInt(usage.used)} of ${formatInt(usage.window)} tokens used, ${formatInt(Math.max(0, usage.window - usage.used))} free`];
  } else if (usage) lines = [`Context window: ${formatInt(usage.used)} tokens used`];
  lines.push("Click to see how it is allocated");
  return lines.join("\n");
}

/** The context ring's colour band: amber from 75%, red from 95%. */
export function contextLevel(fraction: number | null): "normal" | "warning" | "critical" {
  if (fraction == null) return "normal";
  return fraction >= 0.95 ? "critical" : fraction >= 0.75 ? "warning" : "normal";
}

/** Which session/update kinds feed the meter; `observeUpdate` applies one and returns the new meter and context. */
export interface MeterEvent {
  meter: TokenMeter | null;
  context: ContextUsage | null;
  /** The figures to save with the task, when a response completed. */
  save?: SavedTokenUsage;
}

export function observeUpdate(params: JsonObject, update: JsonObject, state: MeterEvent, replayed: boolean, now: number, modelWindow: number | null): MeterEvent {
  const kind = update.sessionUpdate;
  const meta = (params._meta ?? null) as JsonObject | null;
  let { meter, context } = state;
  let save: SavedTokenUsage | undefined;
  if (typeof meta?.totalTokens === "number") context = { used: meta.totalTokens, window: context?.window ?? modelWindow };
  const replay = replayed || meta?.isReplay === true;
  const promptID = typeof meta?.promptId === "string" ? meta.promptId : null;
  switch (kind) {
    case "agent_message_chunk":
    case "agent_thought_chunk": {
      const text = (update.content as JsonObject | undefined)?.text;
      if (!replay && typeof text === "string") meter = (meter ?? new TokenMeter()).noteStream(new TextEncoder().encode(text).length, promptID, now);
      break;
    }
    case "tool_call_delta_chunk": {
      const delta = update.arguments_delta;
      if (!replay && typeof delta === "string") meter = (meter ?? new TokenMeter()).noteStream(new TextEncoder().encode(delta).length, promptID, now);
      break;
    }
    case "response_completed":
      if (!replay) {
        meter = (meter ?? new TokenMeter()).completeResponse(countsFrom(update.usage), countsFrom(update.session_usage),
          typeof update.tokens_per_sec === "number" ? update.tokens_per_sec : null);
        save = meter.saved ?? undefined;
      }
      break;
    case "turn_completed":
      if (meter) meter = meter.endStream();
      break;
    case "auto_compact_completed":
      if (typeof update.tokens_after === "number") context = { used: update.tokens_after, window: context?.window ?? modelWindow };
      break;
    case "remote_usage": {
      const usage = update.usage as JsonObject | undefined;
      if (usage) {
        // RemoteSessionUsage: `inputTokens` is the whole prompt, `cachedTokens` the part read from the cache.
        const cached = int(usage.cachedTokens);
        const counts: TokenCounts = { input: Math.max(0, int(usage.inputTokens) - cached), output: int(usage.outputTokens), cacheRead: cached, cacheCreation: 0 };
        const rate = typeof usage.outputTokensPerSecond === "number" ? usage.outputTokensPerSecond : typeof update.tokensPerSecond === "number" ? update.tokensPerSecond : null;
        // The same report arriving twice changes nothing (TokenMeterModel.noteRemoteUsage).
        const repeated = meter != null && sameCounts(meter.session, counts) && meter.averageRate === positive(rate);
        if (!sameCounts(counts, ZERO_COUNTS) && !repeated) {
          meter = (meter ?? new TokenMeter()).applyRemoteUsage(counts, rate);
          save = meter.saved ?? undefined;
        }
      }
      break;
    }
  }
  return { meter, context, save };
}
