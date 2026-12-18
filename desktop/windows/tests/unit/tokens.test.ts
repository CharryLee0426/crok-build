/**
 * The composer's token meter and context ring (tokens.ts), held to TokenMeter.swift and
 * RemoteSessionUsage (RemoteSessions.swift) with the cases of TokenMeterTests: the meter's arithmetic,
 * its formatting, the harness's `usage.json`, prompt-cache misses, and what each session update feeds it.
 */
import { afterEach, describe, expect, it } from "vitest";
import { setLanguage } from "@shared/l10n";
import {
  addCounts,
  cacheHitRate,
  cacheMissText,
  contextFraction,
  contextHelp,
  contextLevel,
  countsFrom,
  formatCount,
  formatPercent,
  formatRate,
  formatRateValue,
  observeUpdate,
  parseHarnessUsage,
  promptTokens,
  readoutHelp,
  sameCounts,
  TokenMeter,
  ZERO_COUNTS,
  type MeterEvent,
  type TokenCounts,
  type TokenReadout,
} from "@shared/tokens";

afterEach(() => setLanguage("en"));

const counts = (c: Partial<TokenCounts>): TokenCounts => ({ ...ZERO_COUNTS, ...c });

describe("the meter (TokenMeter)", () => {
  it("draws nothing before anything is counted (testAnUntouchedMeterDrawsNothing)", () => {
    expect(new TokenMeter().readout(true)).toBeNull();
    expect(new TokenMeter().totals).toBeNull();
    expect(new TokenMeter().saved).toBeNull();
  });

  it("replaces totals with each session total rather than adding (testSessionTotalsReplaceRatherThanAdd)", () => {
    const first = counts({ input: 100, output: 20, cacheRead: 300 });
    const meter = new TokenMeter()
      .completeResponse(first, first, 40)
      .completeResponse(counts({ input: 50, output: 10, cacheRead: 400 }), counts({ input: 1_000, output: 90, cacheRead: 2_800, cacheCreation: 200 }), 55.5);
    expect(meter.readout(false)).toEqual({ inputTokens: 4_000, outputTokens: 90, cachedTokens: 2_800, cacheHitRate: 0.7, rate: { kind: "measured", value: 55.5 } });
  });

  it("sums responses from a harness without session totals (testAHarnessWithoutSessionTotalsHasItsResponsesSummed)", () => {
    const meter = new TokenMeter()
      .completeResponse(counts({ input: 100, output: 20, cacheRead: 300 }), null, null)
      .completeResponse(counts({ input: 50, output: 10, cacheRead: 500, cacheCreation: 50 }), null, null);
    expect(meter.readout(false)).toEqual({ inputTokens: 1_000, outputTokens: 30, cachedTokens: 800, cacheHitRate: 0.8, rate: null });
  });

  it("estimates a stream until its response completes (testAStreamIsEstimatedUntilItsResponseCompletes)", () => {
    let meter = new TokenMeter().completeResponse(null, counts({ input: 10, output: 100 }), 30);
    meter = meter.noteStream(40, "p1", 100);
    // Too short a window to trust: the last measured rate stands, but the output already counts.
    expect(meter.readout(true)?.outputTokens).toBe(110);
    expect(meter.readout(true)?.rate).toEqual({ kind: "measured", value: 30 });
    meter = meter.noteStream(800, "p1", 102);
    expect(meter.readout(true)?.outputTokens).toBe(310);
    // 800 bytes after the first chunk, over two seconds.
    expect(meter.readout(true)?.rate).toEqual({ kind: "estimated", value: 100 });
    meter = meter.completeResponse(null, counts({ input: 10, output: 290 }), 88);
    expect(meter.readout(true)?.outputTokens).toBe(290);
    expect(meter.readout(true)?.rate).toEqual({ kind: "measured", value: 88 });
  });

  it("stops counting a stopped stream, and starts the next turn afresh (testAStoppedStreamStopsCountingAndDoesNotLeakIntoTheNextTurn)", () => {
    let meter = new TokenMeter().noteStream(400, "p1", 0).noteStream(400, "p1", 4);
    expect(meter.readout(true)?.outputTokens).toBe(200);
    expect(meter.readout(false)).toBeNull();
    meter = meter.noteStream(40, "p2", 60);
    expect(meter.readout(true)?.outputTokens).toBe(10);
    expect(meter.readout(true)?.rate).toBeNull();
  });

  it("joins a tool call's chunk without a prompt id to the stream in flight (testAToolCallChunkWithoutAPromptIDJoinsTheStreamInFlight)", () => {
    let meter = new TokenMeter().noteStream(40, null, 0).noteStream(40, "p1", 1).noteStream(40, null, 2);
    expect(meter.readout(true)?.outputTokens).toBe(30);
    meter = meter.noteStream(40, "p2", 3);
    expect(meter.readout(true)?.outputTokens).toBe(10);
    meter = meter.endStream();
    expect(meter.readout(true)).toBeNull();
  });

  it("keeps the last good rate over a meaningless one (testAMeaninglessRateKeepsTheLastGoodOne)", () => {
    const total = counts({ input: 1, output: 1 });
    const meter = new TokenMeter().completeResponse(null, total, 42).completeResponse(null, total, NaN).completeResponse(null, total, 0).completeResponse(null, total, -5);
    expect(meter.readout(false)?.rate).toEqual({ kind: "measured", value: 42 });
  });

  it("ignores an empty chunk, and never changes the meter it was given", () => {
    const meter = new TokenMeter();
    expect(meter.noteStream(0, "p1", 0)).toBe(meter);
    const streamed = meter.noteStream(40, "p1", 0);
    expect(meter.readout(true)).toBeNull();
    expect(streamed.readout(true)?.outputTokens).toBe(10);
  });

  it("replaces the figures with another computer's totals, showing its average (testRemoteTotalsReplaceTheFiguresAndShowTheSessionAverage)", () => {
    let meter = new TokenMeter().applyRemoteUsage(counts({ input: 400, output: 100, cacheRead: 1_400 }), 48);
    expect(meter.readout(false)).toEqual({ inputTokens: 1_800, outputTokens: 100, cachedTokens: 1_400, cacheHitRate: 1_400 / 1_800, rate: { kind: "average", value: 48 } });
    meter = meter.applyRemoteUsage(counts({ input: 500, output: 250, cacheRead: 2_000 }), 52);
    expect(meter.readout(false)?.outputTokens).toBe(250);
    expect(meter.readout(false)?.rate).toEqual({ kind: "average", value: 52 });
  });

  it("gives saved figures way to the harness's total (testSavedFiguresGiveWayToTheHarnessTotal)", () => {
    const meter = TokenMeter.fromSaved({ input: 50, output: 500, cacheRead: 950, cacheCreation: 0, tokensPerSecond: 40 }).carryOver();
    expect(meter.readout(false)?.outputTokens).toBe(500);
    // A harness without session totals: its responses add to what was there.
    expect(meter.completeResponse(counts({ input: 5, output: 10 }), null, null).readout(false)?.outputTokens).toBe(510);
    const replaced = meter.completeResponse(counts({ input: 5, output: 10 }), counts({ input: 55, output: 510, cacheRead: 950 }), 45);
    expect(replaced.readout(false)).toEqual({ inputTokens: 1_005, outputTokens: 510, cachedTokens: 950, cacheHitRate: 950 / 1_005, rate: { kind: "measured", value: 45 } });
  });

  it("saves the last measured speed, or else the average", () => {
    const measured = new TokenMeter().completeResponse(null, counts({ output: 1 }), 61.5);
    expect(measured.saved).toEqual({ ...counts({ output: 1 }), tokensPerSecond: 61.5, averageTokensPerSecond: null });
    const average = TokenMeter.fromSaved({ ...counts({ output: 1 }), averageTokensPerSecond: 50 });
    expect(average.saved).toEqual({ ...counts({ output: 1 }), tokensPerSecond: null, averageTokensPerSecond: 50 });
    expect(average.readout(false)?.rate).toEqual({ kind: "average", value: 50 });
    expect(TokenMeter.fromSaved({ ...counts({ output: 1 }), tokensPerSecond: NaN, averageTokensPerSecond: 0 }).readout(false)?.rate).toBeNull();
  });

  it("adds, compares and measures counts", () => {
    const a = counts({ input: 1, output: 2, cacheRead: 3, cacheCreation: 4 });
    expect(addCounts(a, a)).toEqual({ input: 2, output: 4, cacheRead: 6, cacheCreation: 8 });
    expect(promptTokens(a)).toBe(8);
    expect(cacheHitRate(a)).toBe(3 / 8);
    expect(cacheHitRate(counts({ output: 5 }))).toBeNull();
    expect(sameCounts(a, { ...a })).toBe(true);
    expect(sameCounts(a, null)).toBe(false);
    expect(sameCounts(null, null)).toBe(true);
    expect(countsFrom({ input_tokens: 400, output_tokens: 100.9, cache_read_input_tokens: 1_400, cache_creation_input_tokens: "200" })).toEqual({ input: 400, output: 100, cacheRead: 1_400, cacheCreation: 0 });
    expect(countsFrom(null)).toBeNull();
  });
});

describe("formatting (TokenFormat)", () => {
  it("keeps counts within four characters (testCountsStayWithinFourCharacters)", () => {
    expect([0, 999, 1_200, 9_940, 12_000, 999_000, 1_234_567, 12_000_000].map(formatCount)).toEqual(["0", "999", "1.2K", "9.9K", "12K", "999K", "1.2M", "12M"]);
    expect(formatCount(-5)).toBe("0");
  });

  it("keeps a tenth of a rate only below ten (testRateKeepsATenthOnlyBelowTen)", () => {
    expect([0, 9.94, 9.96, 142.6, 1e9, -3].map(formatRateValue)).toEqual(["0.0", "9.9", "10", "143", "9999", "0.0"]);
    expect(formatRate({ kind: "measured", value: 61.2 })).toBe("61 tok/s");
    expect(formatRate({ kind: "estimated", value: 8.44 })).toBe("~8.4 tok/s");
    expect(formatRate({ kind: "average", value: 48.2 })).toBe("48 tok/s");
  });

  it("spells the figures out on hover (testHelpSpellsTheFiguresOut, testAnAverageSpeedReadsAsAnAverage)", () => {
    const readout: TokenReadout = { inputTokens: 1_234_567, outputTokens: 45_300, cachedTokens: 1_024_000, cacheHitRate: 0.8294, rate: { kind: "measured", value: 61.2 } };
    expect(readoutHelp(readout)).toBe([
      "Input: 1,234,567 tokens this session",
      "Cache hit rate: 83% (1,024,000 tokens read from cache)",
      "Output: 45,300 tokens",
      "Speed: 61 tokens per second in the last response",
      "Click for session usage · /usage",
    ].join("\n"));
    expect(readoutHelp({ inputTokens: 10, outputTokens: 5, cachedTokens: 0, cacheHitRate: null, rate: { kind: "average", value: 48.2 } }))
      .toBe("Input: 10 tokens this session\nOutput: 5 tokens\nSpeed: 48 tokens per second on average this session\nClick for session usage · /usage");
    expect(readoutHelp({ inputTokens: 0, outputTokens: 210, cachedTokens: 0, cacheHitRate: null, rate: { kind: "estimated", value: 100 } }))
      .toContain("Speed: about 100 tokens per second, estimated while the reply streams");
    expect(readoutHelp({ inputTokens: 1, outputTokens: 1, cachedTokens: 0, cacheHitRate: null, rate: null }).split("\n")).toHaveLength(3);
  });

  it("spells the context window out (testContextHelpSpellsTheWindowOut)", () => {
    expect(contextHelp({ used: 42_100, window: 272_000 })).toBe("Context window: 15% full\n42,100 of 272,000 tokens used, 229,900 free\nClick to see how it is allocated");
    expect(contextHelp({ used: 42_100, window: null })).toBe("Context window: 42,100 tokens used\nClick to see how it is allocated");
    expect(contextHelp(null)).toBe("Context window: not measured yet\nClick to see how it is allocated");
    // A context can outgrow its window; nothing is free then.
    expect(contextFraction({ used: 300, window: 200 })).toBe(1.5);
    expect(contextHelp({ used: 300, window: 200 })).toContain("300 of 200 tokens used, 0 free");
    expect(contextFraction({ used: 5, window: 0 })).toBe(5);
    expect(contextFraction({ used: 5, window: null })).toBeNull();
    expect(formatPercent(0.155)).toBe("16%");
  });

  it.each([
    [null, "normal"],
    [0.5, "normal"],
    [0.749, "normal"],
    [0.75, "warning"],
    [0.949, "warning"],
    [0.95, "critical"],
    [1.5, "critical"],
  ])("colours the context ring for %s as %s", (fraction, level) => {
    expect(contextLevel(fraction)).toBe(level);
  });
});

describe("the harness's record (SavedTokenUsage(harnessUsageFile:))", () => {
  it("reads usage.json, keeping the uncached part of the prompt apart (testTheHarnessUsageFileIsReadFromTheSessionDirectory)", () => {
    const usage = parseHarnessUsage(`{"sessionId": "session-9", "session": {"inputTokens": 20327191, "outputTokens": 485353, "cachedReadTokens": 19157626,
      "cacheCreationTokens": 1169285, "modelCalls": 134, "decodeDurationMs": 9700000, "decodeOutputTokens": 485000}}`);
    expect(usage).toEqual({ input: 280, output: 485_353, cacheRead: 19_157_626, cacheCreation: 1_169_285, averageTokensPerSecond: 50 });
    expect(usage?.tokensPerSecond).toBeUndefined();
  });

  it("reads an old record without speeds, and nothing from an empty or broken one", () => {
    expect(parseHarnessUsage('{"session": {"outputTokens": 5, "modelCalls": 1}}')?.averageTokensPerSecond).toBeUndefined();
    expect(parseHarnessUsage('{"session": {}}')).toBeNull();
    expect(parseHarnessUsage('{"session": "x"}')).toBeNull();
    expect(parseHarnessUsage("{}")).toBeNull();
    expect(parseHarnessUsage("not json")).toBeNull();
    expect(parseHarnessUsage("null")).toBeNull();
  });

  it("never counts below zero", () => {
    expect(parseHarnessUsage('{"session": {"inputTokens": 10, "cachedReadTokens": 50, "outputTokens": -4, "modelCalls": 1}}')).toEqual({ input: 0, output: 0, cacheRead: 50, cacheCreation: 0 });
  });
});

describe("prompt-cache misses (PromptCacheMiss)", () => {
  it("says what changed, and how much was missed (testAPromptCacheMissIsWrittenIntoTheTranscript)", () => {
    expect(cacheMissText({ changed: "system", missed_input_tokens: 41_850 }))
      .toBe("Prompt cache: the system prompt changed since the previous request. About 41,850 input tokens after the change were not read from the cache.");
    expect(cacheMissText({ changed: "messages" })).toBe("Prompt cache: earlier messages changed since the previous request.");
    expect(cacheMissText({ changed: "model", missed_input_tokens: 0 })).toBe("Prompt cache: the model changed since the previous request.");
    expect(cacheMissText({ changed: "tools", missed_input_tokens: 3 })).toContain("the tool list changed");
  });

  it("says nothing of a kind it does not know", () => {
    expect(cacheMissText({ changed: "weather", missed_input_tokens: 9 })).toBeNull();
    expect(cacheMissText(null)).toBeNull();
    expect(cacheMissText("tools")).toBeNull();
  });

  it("says it in German and Chinese", () => {
    setLanguage("de");
    expect(cacheMissText({ changed: "model", missed_input_tokens: 7 }))
      .toBe("Prompt-Cache: Das Modell hat sich seit der vorherigen Anfrage geändert. Etwa 7 Eingabe-Tokens nach der Änderung wurden nicht aus dem Cache gelesen.");
    setLanguage("zh-Hans");
    expect(cacheMissText({ changed: "tools", missed_input_tokens: 7 })).toBe("提示缓存：工具列表与上一次请求相比有变化。变化之后约有 7 个输入 token 未从缓存读取。");
  });
});

describe("session updates (TokenMeterModel.observe)", () => {
  const empty: MeterEvent = { meter: null, context: null };
  const completed = (sessionUsage: Record<string, unknown> | undefined, rate?: number) =>
    ({ sessionUpdate: "response_completed", usage: { input_tokens: 10, output_tokens: 5 }, session_usage: sessionUsage, tokens_per_sec: rate });
  const chunk = (kind: string, text: string) => ({ sessionUpdate: kind, content: { type: "text", text } });

  it("sets the figures at once when a response completes, and saves them (testAResponseCompletedUpdateSetsTheFiguresAtOnce)", () => {
    const first = observeUpdate({}, completed({ input_tokens: 400, output_tokens: 100, cache_read_input_tokens: 1_400, cache_creation_input_tokens: 200 }, 61.5), empty, false, 0, null);
    expect(first.meter?.readout(false)).toEqual({ inputTokens: 2_000, outputTokens: 100, cachedTokens: 1_400, cacheHitRate: 0.7, rate: { kind: "measured", value: 61.5 } });
    expect(first.save).toEqual({ input: 400, output: 100, cacheRead: 1_400, cacheCreation: 200, tokensPerSecond: 61.5, averageTokensPerSecond: null });
    // A new harness process: the figures stay until it reports, and its total replaces them.
    const restarted = { meter: first.meter!.carryOver(), context: null };
    expect(restarted.meter.readout(false)?.outputTokens).toBe(100);
    const next = observeUpdate({}, completed({ input_tokens: 410, output_tokens: 120, cache_read_input_tokens: 1_400, cache_creation_input_tokens: 200 }, 30), restarted, false, 0, null);
    expect(next.meter?.readout(false)).toEqual({ inputTokens: 2_010, outputTokens: 120, cachedTokens: 1_400, cacheHitRate: 1_400 / 2_010, rate: { kind: "measured", value: 30 } });
    expect(next.save).toMatchObject({ input: 410, output: 120, tokensPerSecond: 30 });
  });

  it("sums a response's own usage when there is no session total", () => {
    const event = observeUpdate({}, completed(undefined), empty, false, 0, null);
    expect(event.meter?.readout(false)).toMatchObject({ inputTokens: 10, outputTokens: 5 });
  });

  it("estimates streamed reply, reasoning and tool arguments, and drops the stream when the turn ends (testStreamedChunksAreEstimatedAndPublishedOnAnInterval)", () => {
    const meta = { _meta: { promptId: "p1" } };
    let state = observeUpdate(meta, chunk("agent_thought_chunk", "t".repeat(40)), empty, false, 50, null);
    state = observeUpdate(meta, chunk("agent_message_chunk", "m".repeat(400)), state, false, 52, null);
    state = observeUpdate({}, { sessionUpdate: "tool_call_delta_chunk", tool_index: 0, arguments_delta: "a".repeat(400) }, state, false, 52, null);
    expect(state.meter?.readout(true)).toEqual({ inputTokens: 0, outputTokens: 210, cachedTokens: 0, cacheHitRate: null, rate: { kind: "estimated", value: 100 } });
    expect(state.save).toBeUndefined();
    // A replayed history is not a stream.
    const replayed = observeUpdate(meta, chunk("agent_message_chunk", "r".repeat(4_000)), state, true, 53, null);
    expect(replayed.meter?.readout(true)?.outputTokens).toBe(210);
    const marked = observeUpdate({ _meta: { promptId: "p1", isReplay: true } }, chunk("agent_message_chunk", "r".repeat(4_000)), state, false, 53, null);
    expect(marked.meter?.readout(true)?.outputTokens).toBe(210);
    const ended = observeUpdate({}, { sessionUpdate: "turn_completed", prompt_id: "p1", stop_reason: "cancelled" }, state, false, 54, null);
    expect(ended.meter?.readout(true)).toBeNull();
  });

  it("counts text in UTF-8 bytes, as the harness does", () => {
    const state = observeUpdate({}, chunk("agent_message_chunk", "é".repeat(20)), empty, false, 0, null);
    expect(state.meter?.readout(true)?.outputTokens).toBe(10);
  });

  it("does not count replayed responses, which an earlier harness counted", () => {
    expect(observeUpdate({}, completed({ output_tokens: 9 }), empty, true, 0, null)).toEqual({ meter: null, context: null, save: undefined });
    expect(observeUpdate({ _meta: { isReplay: true } }, completed({ output_tokens: 9 }), empty, false, 0, null).meter).toBeNull();
  });

  it("follows the context through updates and compactions (testTheContextFigureFollowsUpdatesCompactionsAndContext)", () => {
    let state = observeUpdate({ _meta: { totalTokens: 40_000, promptId: "p1" } }, chunk("agent_message_chunk", "Working"), empty, false, 0, null);
    expect(state.context).toEqual({ used: 40_000, window: null });
    state = { ...state, context: { used: 41_000, window: 272_000 } };
    state = observeUpdate({}, { sessionUpdate: "auto_compact_completed", tokens_before: 41_000, tokens_after: 9_000 }, state, false, 0, null);
    expect(state.context).toEqual({ used: 9_000, window: 272_000 });
    // Replayed updates still carry the context, and the model's window sizes it when nothing else has.
    expect(observeUpdate({ _meta: { totalTokens: 7 } }, chunk("agent_message_chunk", "x"), empty, true, 0, 128_000).context).toEqual({ used: 7, window: 128_000 });
    expect(observeUpdate({}, { sessionUpdate: "auto_compact_completed" }, state, false, 0, null).context).toEqual(state.context);
  });

  it("feeds another computer's totals to the meter (testARemoteUsageUpdateFeedsTheMeter)", () => {
    const update = { sessionUpdate: "remote_usage", usage: { inputTokens: 1_200, outputTokens: 300, cachedTokens: 800, outputTokensPerSecond: 42.5 } };
    const event = observeUpdate({}, update, empty, false, 0, null);
    expect(event.meter?.readout(false)).toEqual({ inputTokens: 1_200, outputTokens: 300, cachedTokens: 800, cacheHitRate: 800 / 1_200, rate: { kind: "average", value: 42.5 } });
    expect(event.save).toEqual({ input: 400, output: 300, cacheRead: 800, cacheCreation: 0, tokensPerSecond: null, averageTokensPerSecond: 42.5 });
  });

  it("takes a remote session's speed from the update when its usage has none", () => {
    const update = { sessionUpdate: "remote_usage", usage: { inputTokens: 100, outputTokens: 10, cachedTokens: 0 }, tokensPerSecond: 12 };
    expect(observeUpdate({}, update, empty, false, 0, null).meter?.readout(false)?.rate).toEqual({ kind: "average", value: 12 });
  });

  it("ignores an empty remote report, and the same report twice (TokenMeterModel.noteRemoteUsage)", () => {
    expect(observeUpdate({}, { sessionUpdate: "remote_usage", usage: {} }, empty, false, 0, null)).toEqual({ meter: null, context: null, save: undefined });
    const update = { sessionUpdate: "remote_usage", usage: { inputTokens: 1_200, outputTokens: 300, cachedTokens: 800, outputTokensPerSecond: 42.5 } };
    const first = observeUpdate({}, update, empty, false, 0, null);
    const again = observeUpdate({}, update, first, false, 1, null);
    expect(again.meter).toBe(first.meter);
    expect(again.save).toBeUndefined();
    const newer = observeUpdate({}, { ...update, usage: { ...update.usage, outputTokens: 350 } }, first, false, 2, null);
    expect(newer.meter?.readout(false)?.outputTokens).toBe(350);
    expect(newer.save?.output).toBe(350);
  });

  it("ignores updates it does not measure", () => {
    const state = observeUpdate({}, { sessionUpdate: "plan", entries: [] }, empty, false, 0, null);
    expect(state).toEqual({ meter: null, context: null, save: undefined });
  });
});
