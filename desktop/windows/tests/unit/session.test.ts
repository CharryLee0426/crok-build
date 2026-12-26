/**
 * What the harness says about a session (session.ts), held to the Mac's SessionOptions and AgentQuestion
 * (Models.swift), GoalState and SubagentState (CommandModels.swift), AppStore.updateSubagent,
 * PermissionOption.shownName (DeviceUse.swift), OverviewPanelModel.orderedSubagents and A2ATeamState
 * (A2UI.swift), with the cases of AppStoreTests, QuestionResponseTests, QuestionCardTests,
 * CommandIntegrationTests, OverviewCardTests and DeviceUseTests.
 */
import { afterEach, describe, expect, it } from "vitest";
import { setLanguage, t, textIn } from "@shared/l10n";
import {
  applySubagentUpdate,
  configChoices,
  filterModels,
  goalIsActive,
  goalIsPaused,
  isAnswered,
  newSubagent,
  orderSubagents,
  parseGoal,
  parseModels,
  parsePlan,
  parseQuestion,
  parseTeam,
  PERMISSION_NAMES,
  questionResponse,
  reasoningLabel,
  type AgentQuestion,
  type SubagentState,
} from "@shared/session";

afterEach(() => setLanguage("en"));

const question = (text: string, options: string[], multiSelect = false): AgentQuestion => ({ question: text, options, multiSelect, descriptions: {} });

describe("models and thinking levels (SessionOptions.models)", () => {
  it("honours custom level ids and labels, and models without levels (testReasoningMetadataHonorsCustomIDsAndUnsupportedModels)", () => {
    const models = parseModels({ availableModels: [
      { modelId: "reasoner", _meta: { supportsReasoningEffort: true, reasoningEffort: "high", reasoningEfforts: [{ id: "deep", value: "high", label: "Deep thinking" }, { value: "medium" }] } },
      { modelId: "plain", _meta: { supportsReasoningEffort: false, reasoningEfforts: ["high"] } },
    ] });
    expect(models[0].reasoningOptions.map((o) => [o.id, o.name])).toEqual([["deep", "Deep thinking"], ["medium", "Medium"]]);
    expect(models[0].defaultReasoningID).toBe("deep");
    expect(models[0].name).toBe("reasoner");
    expect(models[1].reasoningOptions).toEqual([]);
    expect(models[1].defaultReasoningID).toBe("");
  });

  it("reads a list of plain level names, with the current one as the default (testSavedOptionsFillInWhatTheConnectingHarnessHasNotSaid)", () => {
    const [wide, plain] = parseModels({ availableModels: [
      { modelId: "wide", name: "Wide", _meta: { supportsReasoningEffort: true, reasoningEffort: "high", reasoningEfforts: ["low", "high", "max"] } },
      { modelId: "plain", name: "Plain" },
    ] });
    expect(wide.reasoningOptions.map((o) => [o.id, o.name])).toEqual([["low", "Low"], ["high", "High"], ["max", "Max"]]);
    expect(wide.defaultReasoningID).toBe("high");
    expect(plain).toEqual({ id: "plain", name: "Plain", reasoningOptions: [], defaultReasoningID: "" });
  });

  it("carries each model's context window (testModelsCarryTheirContextWindow)", () => {
    const models = parseModels({ availableModels: [
      { modelId: "wide", _meta: { totalContextTokens: 1_000_000, supportsReasoningEffort: true } },
      { modelId: "unsized", _meta: { totalContextTokens: 0 } },
      { modelId: "bare" },
    ] });
    expect(models.map((m) => m.contextWindow)).toEqual([1_000_000, undefined, undefined]);
  });

  it("offers the standard levels when a reasoning model names none, the first by default", () => {
    const [model] = parseModels({ availableModels: [{ modelId: "r", _meta: { supportsReasoningEffort: true } }] });
    expect(model.reasoningOptions.map((o) => [o.id, o.name])).toEqual([
      ["minimal", "Minimal"], ["low", "Low"], ["medium", "Medium"], ["high", "High"], ["xhigh", "Extra high"],
    ]);
    expect(model.defaultReasoningID).toBe("minimal");
  });

  it("chooses the default: the current level, else a valid current id, else the marked default, else the first", () => {
    const efforts = [{ value: "low" }, { value: "high", default: true }];
    const pick = (meta: Record<string, unknown>) =>
      parseModels({ availableModels: [{ modelId: "r", _meta: { supportsReasoningEffort: true, reasoningEfforts: efforts, ...meta } }] })[0].defaultReasoningID;
    expect(pick({ reasoningEffort: "low" })).toBe("low");
    // A standard level the list does not have is still the harness's current one.
    expect(pick({ reasoningEffort: "max" })).toBe("max");
    expect(pick({ reasoningEffort: "turbo" })).toBe("high");
    expect(pick({})).toBe("high");
    expect(parseModels({ availableModels: [{ modelId: "r", _meta: { supportsReasoningEffort: true, reasoningEfforts: ["low", "medium"] } }] })[0].defaultReasoningID).toBe("low");
  });

  it("drops levels that are not standard and models without an id", () => {
    const models = parseModels({ availableModels: [
      { modelId: "r", _meta: { supportsReasoningEffort: true, reasoningEfforts: ["ultra", 3, { value: 5 }, { id: "x" }, "none", "xhigh"] } },
      { name: "nameless" },
      "grok-4",
      null,
    ] });
    expect(models.map((m) => m.id)).toEqual(["r"]);
    expect(models[0].reasoningOptions.map((o) => [o.id, o.name])).toEqual([["none", "None"], ["xhigh", "Extra high"]]);
  });

  it("reads nothing from a state without a model list", () => {
    expect(parseModels(undefined)).toEqual([]);
    expect(parseModels({ availableModels: "grok" })).toEqual([]);
    expect(parseModels([{ modelId: "x" }])).toEqual([]);
  });

  it("flattens grouped config choices (SessionOptions.choices)", () => {
    expect(configChoices({ options: [
      { value: "default", name: "Default" },
      { group: "Other", options: [{ value: "plan" }, { value: "auto", name: "Auto" }, { name: "no value" }] },
      "skip",
    ] }).map((o) => [o.id, o.name])).toEqual([["default", "Default"], ["plan", "plan"], ["auto", "Auto"]]);
    expect(configChoices({})).toEqual([]);
    expect(configChoices(null)).toEqual([]);
  });

  it("filters the model search by name or id, ignoring case and surrounding spaces (ComposerView.filteredModels)", () => {
    const models = parseModels({ availableModels: [
      { modelId: "anthropic/claude-opus-4.1", name: "Claude Opus 4.1" },
      { modelId: "fixture-grok-build", name: "Grok Build (fixture)" },
      { modelId: "openai/gpt-5.2", name: "GPT-5.2" },
    ] });
    const ids = (query: string) => filterModels(models, query).map((m) => m.id);
    expect(ids("")).toEqual(models.map((m) => m.id));
    expect(ids("   ")).toEqual(models.map((m) => m.id));
    expect(ids("grok")).toEqual(["fixture-grok-build"]);
    expect(ids("GROK")).toEqual(["fixture-grok-build"]);
    expect(ids("Opus")).toEqual(["anthropic/claude-opus-4.1"]);
    expect(ids("anthropic/")).toEqual(["anthropic/claude-opus-4.1"]);
    expect(ids("  gpt-5  ")).toEqual(["openai/gpt-5.2"]);
    expect(ids("grok build")).toEqual(["fixture-grok-build"]);
    expect(ids("missing")).toEqual([]);
    expect(filterModels(models, "")).not.toBe(models);
    expect(models).toHaveLength(3);
  });

  it("names a level in the interface language, a custom level by the harness's label (ComposerView.reasoningName)", () => {
    const [model] = parseModels({ availableModels: [{ modelId: "r", _meta: { supportsReasoningEffort: true, reasoningEfforts: [{ id: "deep", value: "high", label: "Deep thinking" }, "xhigh"] } }] });
    expect(reasoningLabel(model, "xhigh")).toBe("Extra high");
    expect(reasoningLabel(model, "deep")).toBe("Deep thinking");
    expect(reasoningLabel(undefined, "medium")).toBe("Medium");
    setLanguage("zh-Hans");
    expect(reasoningLabel(model, "xhigh")).toBe(textIn("effort_xhigh", "zh-Hans"));
    expect(reasoningLabel(model, "xhigh")).not.toBe("Extra high");
    expect(reasoningLabel(model, "deep")).toBe("Deep thinking");
  });
});

describe("questions (AgentQuestion, QuestionRequest.response)", () => {
  it("keeps a question's choices, descriptions and kind (testAQuestionOfTheRequestKeepsItsChoicesDescriptionsAndKind)", () => {
    const parsed = parseQuestion({
      question: "Which sizes?",
      multiSelect: true,
      options: [{ label: "Small", description: "S" }, { label: "Large", description: "" }, { description: "no label" }],
    });
    expect(parsed).toEqual({ question: "Which sizes?", options: ["Small", "Large"], multiSelect: true, descriptions: { Small: "S" } });
    expect(parseQuestion({ options: [] })).toBeNull();
    // The harness sends `multiSelect: null` for a single-choice question.
    expect(parseQuestion({ question: "One?", multiSelect: null, options: [] })?.multiSelect).toBe(false);
    expect(parseQuestion({ question: "Many?", multi_select: true })?.multiSelect).toBe(true);
    expect(parseQuestion({ question: "Blank?", options: [{ label: "A", description: " \n" }] })?.descriptions).toEqual({});
  });

  it("keeps the choices in the question's order, with the person's notes (testSelectedAnswersArePreservedWithExplanatoryNotes)", () => {
    const result = questionResponse([question("Which targets?", ["macOS", "Linux"], true)], { "Which targets?": ["Linux", "macOS"] }, { "Which targets?": "Start with macOS." });
    expect(result).toEqual({
      outcome: "accepted",
      answers: { "Which targets?": ["macOS", "Linux"] },
      annotations: { "Which targets?": { notes: "Start with macOS." } },
    });
  });

  it("answers words alone as Other (testFreeformAnswersUseHarnessOtherConvention)", () => {
    const result = questionResponse([question("Which target?", ["macOS"])], {}, { "Which target?": "An embedded device" });
    expect(result.answers).toEqual({ "Which target?": ["Other"] });
    expect(result.annotations).toEqual({ "Which target?": { notes: "An embedded device" } });
  });

  it("leaves unanswered questions out (testUnansweredQuestionsAreLeftOut)", () => {
    const result = questionResponse(
      [question("Which color?", ["Red", "Blue"]), question("Which size?", ["Small"])],
      { "Which color?": ["Blue"], "Which size?": [] },
      { "Which size?": "  " },
    );
    expect(result.answers).toEqual({ "Which color?": ["Blue"] });
    expect(result.annotations).toEqual({});
  });

  it("adds a typed answer that is not a choice to the notes, after the person's note", () => {
    const result = questionResponse([question("Where?", ["Here"])], { "Where?": ["Here", "Somewhere else"] }, { "Where?": "Mostly here" });
    expect(result.answers).toEqual({ "Where?": ["Here"] });
    expect(result.annotations).toEqual({ "Where?": { notes: "Mostly here\nSomewhere else" } });
    expect(questionResponse([question("Where?", ["Here"])], { "Where?": ["Mars"] }).answers).toEqual({ "Where?": ["Other"] });
  });

  it("counts a question answered by a choice or words, not by blank space (testAnsweredMeansAChoiceOrWords)", () => {
    const q = question("Q", ["A"]);
    expect(isAnswered(q, {}, { Q: " \n" })).toBe(false);
    expect(isAnswered(q, { Q: ["A"] }, {})).toBe(true);
    expect(isAnswered(q, { Q: [] }, { Q: "Mine" })).toBe(true);
  });
});

describe("permission answers in the interface language (PermissionOption.shownName)", () => {
  // As the approval card shows an answer (Cards.tsx).
  const shown = (name: string) => (PERMISSION_NAMES[name] ? t(PERMISSION_NAMES[name], name) : name);

  const HARNESS_ANSWERS = [
    "Yes", "Yes, proceed", "Yes, allow once", "Yes, send once", "Yes, allow all edits during this session",
    "Yes, allow browser actions for this session", "Yes, allow computer use for this session", "Yes, allow phone actions for this session",
    "Yes, and don't ask again for anything (always-approve mode)", "Yes, and don't ask again for bash commands",
    "No, and tell Crok what to do differently", "No, and don't ask again for this command", "always allow", "allow once", "reject once",
  ];

  it("knows each answer the Mac words, by a key whose English is the answer itself", () => {
    expect(Object.keys(PERMISSION_NAMES).sort()).toEqual([...HARNESS_ANSWERS].sort());
    for (const [name, key] of Object.entries(PERMISSION_NAMES)) {
      expect(textIn(key, "en"), key).toBe(name);
      expect(shown(name)).toBe(name);
    }
  });

  it("words a browser card's answers in Chinese (testTheApprovalCardWordsTheActionAndTheAnswers)", () => {
    const names = ["Yes", "Yes, allow browser actions for this session", "No, and tell Crok what to do differently"];
    expect(names.map(shown)).toEqual(names);
    setLanguage("zh-Hans");
    expect(names.map(shown)).toEqual(["是", "是，本次会话中允许浏览器操作", "否，并告诉 Crok 该怎么改"]);
    expect(shown("Something new")).toBe("Something new");
  });

  it("words a phone card's answer in German (testTheApprovalCardWordsAPhoneAction)", () => {
    setLanguage("de");
    expect(shown("Yes, allow phone actions for this session")).toBe("Ja, Telefonaktionen in dieser Sitzung erlauben");
    expect(shown("Yes, allow once")).toBe("Ja, einmal erlauben");
  });

  it("has every answer in every language", () => {
    for (const code of ["zh-Hans", "ja", "es", "fr", "de"] as const) {
      for (const [name, key] of Object.entries(PERMISSION_NAMES)) {
        const text = textIn(key, code);
        expect(text, `${code} ${key}`).toBeTruthy();
        expect(text, `${code} ${key}`).not.toBe(name);
      }
    }
  });
});

describe("plan and goal", () => {
  it("numbers plan entries, pending by default", () => {
    expect(parsePlan({ entries: [{ content: "Read", status: "completed" }, { content: "Write" }, "junk", { status: "in_progress" }] })).toEqual([
      { id: 0, content: "Read", status: "completed" },
      { id: 1, content: "Write", status: "pending" },
      { id: 2, content: "", status: "in_progress" },
    ]);
    expect(parsePlan({})).toEqual([]);
  });

  it("reads a goal in snake or camel case, with the Mac's defaults (GoalState.init)", () => {
    expect(parseGoal({})).toEqual({ id: "goal", objective: "", status: "active", phase: "idle", tokenBudget: undefined, tokensUsed: 0, elapsedMS: 0, detail: "" });
    expect(parseGoal({ goal_id: "g1", objective: "Ship", status: "user_paused", phase: "verify", token_budget: 5000, tokens_used: 1200, elapsed_ms: 90, pause_message: "Paused by you", last_event_detail: "later" }))
      .toEqual({ id: "g1", objective: "Ship", status: "user_paused", phase: "verify", tokenBudget: 5000, tokensUsed: 1200, elapsedMS: 90, detail: "Paused by you" });
    expect(parseGoal({ goalId: "g2", tokenBudget: 10, tokensUsed: 3, elapsedMs: 7, last_event_detail: "Verified" }))
      .toMatchObject({ id: "g2", tokenBudget: 10, tokensUsed: 3, elapsedMS: 7, detail: "Verified" });
    expect(parseGoal({ tokens_used: "12" }).tokensUsed).toBe(0);
  });

  it.each([
    ["active", true, false],
    ["user_paused", false, true],
    ["paused", false, true],
    ["blocked", false, true],
    ["budget_limited", false, true],
    ["complete", false, false],
    ["cleared", false, false],
  ])("a %s goal is active: %s, paused: %s", (status, active, paused) => {
    const goal = parseGoal({ status });
    expect([goalIsActive(goal), goalIsPaused(goal)]).toEqual([active, paused]);
  });
});

describe("subagents (AppStore.updateSubagent)", () => {
  const spawned = { sessionUpdate: "subagent_spawned", subagent_id: "fixture-child-1", parent_session_id: "s", child_session_id: "fixture-child-1", subagent_type: "explore", description: "Inspect offline fixtures", agentAddress: "fixture-child-address" };
  const progress = { sessionUpdate: "subagent_progress", subagent_id: "fixture-child-1", parent_session_id: "s", child_session_id: "fixture-child-1", duration_ms: 120, turn_count: 1, tool_call_count: 2, tokens_used: 480, context_window_tokens: 128000, context_usage_pct: 1, tools_used: ["read_fixture"], error_count: 0 };
  const finished = { sessionUpdate: "subagent_finished", subagent_id: "fixture-child-1", child_session_id: "fixture-child-1", status: "completed", tool_calls: 2, turns: 1, duration_ms: 240, tokens_used: 480, output: "Offline fixture inspection completed." };
  const run = (...updates: Record<string, unknown>[]) => updates.reduce<SubagentState[]>((list, update) => applySubagentUpdate(list, update), []);

  it("follows a subagent from spawn to completion (testSubagentNotificationsUpdateCountersAndCompletion)", () => {
    const list = run(spawned, progress, finished);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({
      id: "fixture-child-1", title: "Inspect offline fixtures", agentType: "explore", status: "completed",
      tokensUsed: 480, toolCalls: 2, turns: 1, address: "fixture-child-address", childSessionID: "fixture-child-1",
    });
    expect(list[0].detail).toContain("inspection completed");
    expect(run(spawned, progress)[0].status).toBe("running");
  });

  it("reads the camel-case names the list replies use", () => {
    const [agent] = run({ sessionUpdate: "subagent_progress", subagentId: "c", subagentType: "plan", tokensUsed: 9, toolCallCount: 4, turnCount: 2, agent_address: "addr", attemptId: "a1", childSessionId: "cs", startedAtEpochMs: 1790000000000 });
    expect(agent).toMatchObject({ id: "c", agentType: "plan", tokensUsed: 9, toolCalls: 4, turns: 2, address: "addr", attemptID: "a1", childSessionID: "cs", startedAt: 1790000000000, title: "Subagent" });
  });

  it("shows why a subagent failed or was cancelled", () => {
    expect(run(spawned, { sessionUpdate: "subagent_finished", subagent_id: "fixture-child-1", status: "failed", error: "Boom" })[0]).toMatchObject({ status: "failed", detail: "Boom" });
    expect(run(spawned, { sessionUpdate: "subagent_progress", subagent_id: "fixture-child-1", status: "cancelled", cancelReason: "Stopped by you" })[0]).toMatchObject({ status: "cancelled", detail: "Stopped by you" });
  });

  it("ignores updates without an id and other kinds of update", () => {
    const list = run(spawned);
    expect(applySubagentUpdate(list, { sessionUpdate: "subagent_progress" })).toBe(list);
    expect(applySubagentUpdate(list, { sessionUpdate: "plan", subagent_id: "fixture-child-1" })).toBe(list);
  });

  it("keeps the list it was given and each subagent's place in it", () => {
    const list = run({ ...spawned, subagent_id: "a" }, { ...spawned, subagent_id: "b" });
    const next = applySubagentUpdate(list, { ...finished, subagent_id: "a" });
    expect(next.map((s) => [s.id, s.status])).toEqual([["a", "completed"], ["b", "running"]]);
    expect(list.map((s) => s.status)).toEqual(["running", "running"]);
  });

  it("starts a subagent afresh when it is spawned again for a new attempt", () => {
    const first = run({ ...spawned, attempt_id: "a1" }, { ...progress, attempt_id: "a1" }, { ...finished, attempt_id: "a1", status: "failed", output: undefined, error: "Crashed" });
    const retried = applySubagentUpdate(first, { ...spawned, attempt_id: "a2", description: "Retry" });
    expect(retried).toHaveLength(1);
    expect(retried[0]).toEqual({ ...newSubagent("fixture-child-1"), title: "Retry", agentType: "explore", address: "fixture-child-address", attemptID: "a2", childSessionID: "fixture-child-1" });
  });

  it("keeps a subagent's counts when the same attempt's spawn comes again", () => {
    const list = run({ ...spawned, attempt_id: "a1" }, { ...progress, attempt_id: "a1" }, { ...spawned, attempt_id: "a1" });
    expect(list[0]).toMatchObject({ status: "running", tokensUsed: 480, toolCalls: 2, attemptID: "a1" });
  });

  it("ignores a late update from an earlier attempt", () => {
    const list = run({ ...spawned, attempt_id: "a1" }, { ...finished, attempt_id: "a1", status: "failed" }, { ...spawned, attempt_id: "a2" }, { ...progress, attempt_id: "a2", tokens_used: 50 });
    const late = applySubagentUpdate(list, { ...finished, attempt_id: "a1", status: "failed", error: "old failure" });
    expect(late).toBe(list);
    expect(late[0]).toMatchObject({ status: "running", tokensUsed: 50, attemptID: "a2", detail: "" });
    // An update that names no attempt still applies.
    expect(applySubagentUpdate(list, { ...finished, status: "completed" })[0].status).toBe("completed");
  });

  it("lists running and starting subagents first, each group in its order (OverviewPanelModel.orderedSubagents)", () => {
    const agents = ["completed:a", "running:b", "failed:c", "initializing:d", "running:e"].map((entry) => {
      const [status, id] = entry.split(":");
      return { ...newSubagent(id), status };
    });
    expect(orderSubagents(agents).map((a) => a.id)).toEqual(["b", "d", "e", "a", "c"]);
    expect(orderSubagents([{ ...newSubagent("audit"), status: "completed" }, { ...newSubagent("inspect"), status: "running" }]).map((a) => a.id)).toEqual(["inspect", "audit"]);
    expect(agents.map((a) => a.id)).toEqual(["a", "b", "c", "d", "e"]);
  });
});

describe("A2A teams (A2ATeamState)", () => {
  it("reads a team from its snapshot", () => {
    const team = parseTeam({
      sessionUpdate: "a2a_team_updated",
      team_id: "outer",
      snapshot: {
        teamId: "t1", name: "Review crew", goal: "Review the PR", disbanded: false,
        members: [{ memberId: "m1", name: "Critic", role: "reviewer", transport: "http", url: "http://localhost:9000", status: "working", skills: ["review", 3] }, { }],
        tasks: [{ taskId: "k1", memberId: "m1", memberName: "Critic", state: "completed", summary: "LGTM" }, { }],
      },
    });
    expect(team).toEqual({
      id: "t1", name: "Review crew", goal: "Review the PR", disbanded: false,
      members: [
        { id: "m1", name: "Critic", role: "reviewer", transport: "http", url: "http://localhost:9000", status: "working", skills: ["review"] },
        { id: "member-1", name: "Agent", role: "", transport: "a2a", url: undefined, status: "idle", skills: [] },
      ],
      tasks: [
        { id: "k1", memberID: "m1", memberName: "Critic", state: "completed", summary: "LGTM" },
        { id: "task-1", memberID: "", memberName: "Agent", state: "working", summary: undefined },
      ],
    });
  });

  it("falls back to the update's own fields without a snapshot", () => {
    expect(parseTeam({ team_id: "t2", name: "Solo", goal: "Go", disbanded: true })).toMatchObject({ id: "t2", name: "Solo", goal: "Go", disbanded: true, members: [], tasks: [] });
    expect(parseTeam({ snapshot: { teamId: "t3" } })).toMatchObject({ id: "t3", name: "A2A Team", goal: "", disbanded: false });
    expect(parseTeam({ name: "No id" })).toBeNull();
  });
});
