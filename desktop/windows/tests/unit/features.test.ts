// Extension panels: the rows each `_x.ai/<panel>/list` answer becomes and the requests each switch and
// button sends (macOS FeaturePanels.swift, ExtensionManagement.swift; ExtensionFeatureTests).
import { afterEach, describe, expect, it } from "vitest";
import {
  actionLabel, actionPrompt, actionRequests, FEATURE_ACTIONS, FEATURE_PANELS, featureRows, goalRows, hookEventLabel, listMethod, noticeFrom, panelTitle,
  SESSIONLESS_PANELS, subagentRows, toggleRequest, useDraft, type FeatureRow,
} from "@shared/features";
import { LANGUAGE_CODES, setLanguage, textIn } from "@shared/l10n";
import type { GoalState, SubagentState } from "@shared/session";

const row = (r: Partial<FeatureRow> & { id: string }): FeatureRow => ({ title: r.id, subtitle: "", detail: "", enabled: null, actions: [], payload: {}, ...r });

describe("panels", () => {
  afterEach(() => setLanguage("auto"));

  it("are titled like the Mac's and list through the harness's methods", () => {
    expect(FEATURE_PANELS).toHaveLength(12);
    expect(panelTitle("mcps")).toBe("MCP servers");
    expect(panelTitle("agents")).toBe("Subagents");
    expect(panelTitle("agentDefinitions")).toBe("Agent definitions");
    expect(panelTitle("goals")).toBe("Goal");
    expect(panelTitle("marketplace")).toBe("Marketplace");
    expect(listMethod("mcps")).toBe("mcp/list");
    expect(listMethod("agents")).toBe("subagent/list_running");
    expect(listMethod("personas")).toBe("bundle/status");
    expect(listMethod("agentDefinitions")).toBe("bundle/status");
    expect(listMethod("goals"), "the goal comes from session updates").toBeNull();
    expect(listMethod("plan")).toBeNull();
    expect(SESSIONLESS_PANELS).toEqual(["skills", "personas", "agentDefinitions"]);
  });

  it("names hook events in words and keeps unknown ones", () => {
    expect(hookEventLabel("PreToolUse")).toBe("Before a tool runs");
    expect(hookEventLabel("SessionEnd")).toBe("When a session ends");
    expect(hookEventLabel("CustomEvent")).toBe("CustomEvent");
  });

  it("title every panel and name hook events in the interface language", () => {
    setLanguage("ja");
    expect(panelTitle("skills")).toBe("スキル");
    expect(panelTitle("mcps")).toBe("MCPサーバー");
    expect(panelTitle("plan")).toBe("プラン");
    expect(hookEventLabel("PreToolUse")).toBe("ツールの実行前");
    expect(hookEventLabel("CustomEvent"), "an event the app does not know keeps the harness's name").toBe("CustomEvent");
    setLanguage("de");
    expect(panelTitle("memory")).toBe("Gedächtnis");
    expect(hookEventLabel("SessionStart")).toBe("Wenn eine Sitzung beginnt");
    for (const code of LANGUAGE_CODES.filter((c) => c !== "en")) {
      setLanguage(code);
      for (const panel of FEATURE_PANELS) expect(panelTitle(panel).trim(), `${code} ${panel}`).not.toBe("");
    }
  });
});

describe("featureRows", () => {
  it("lists MCP servers with their status, tools and sign-in", () => {
    const rows = featureRows("mcps", {
      servers: [
        { name: "linear", displayName: "Linear", url: "https://mcp.linear.app/mcp",
          session: { status: "Connected", enabled: true, authRequired: true, tools: [{ name: "list_issues", description: "Lists issues" }, { description: "unnamed" }] } },
        { name: "files", command: "npx files", session: { status: "Blocked", blockedReason: "Untrusted folder", tools: [] } },
        { displayName: "No name" },
        "junk",
      ],
    });
    expect(rows.map((r) => r.id)).toEqual(["linear", "files"]);
    expect(rows[0]).toMatchObject({ title: "Linear", subtitle: "Connected · 2 tools", enabled: true, actions: ["Restart", "Sign in"] });
    expect(rows[0].detail).toBe("https://mcp.linear.app/mcp\nlist_issues: Lists issues\nTool: unnamed");
    expect(rows[1]).toMatchObject({ title: "files", subtitle: "Blocked · 0 tools", enabled: null, actions: ["Restart"], detail: "npx files\nUntrusted folder" });
    expect(featureRows("mcps", { servers: [{ name: "bare" }] })[0].subtitle).toBe("Configured · 0 tools");
    expect(featureRows("mcps", {})).toEqual([]);
  });

  it("lists skills with the command that runs them, telling apart skills of one name", () => {
    const rows = featureRows("skills", {
      skills: [
        { name: "review", display_name: "Review", short_description: "Reviews a diff", path: "/u/review/SKILL.md", scope: "user" },
        { name: "review", plugin_name: "acme", path: "/p/acme/review/SKILL.md", enabled: false },
        { name: "deploy", description: "Deploys", path: "/r/deploy/SKILL.md", user_invocable: false },
        { description: "no name" },
      ],
    }, [{ name: "acme:review", skillPath: "/p/acme/review/SKILL.md" }]);
    expect(rows.map((r) => r.id)).toEqual(["/u/review/SKILL.md", "/p/acme/review/SKILL.md", "deploy"]);
    expect(rows[0]).toMatchObject({ title: "Review", subtitle: "Reviews a diff", detail: "user · /u/review/SKILL.md", enabled: true, actions: ["Use"] });
    expect(rows[0].payload.invocation).toBe("user:review");
    expect(rows[1]).toMatchObject({ enabled: false, actions: [], detail: "acme · /p/acme/review/SKILL.md" });
    expect(rows[1].payload.invocation, "the command catalog's name wins").toBe("acme:review");
    expect(rows[2]).toMatchObject({ subtitle: "Deploys", actions: [] });
  });

  it("lists plugins, hooks and workflows, numbering unnamed ones", () => {
    const plugins = featureRows("plugins", { plugins: [{ id: "user/1/lint", name: "lint", description: "Lints", path: "/p/lint" }, { disabled: true }] });
    expect(plugins[0]).toMatchObject({ id: "user/1/lint", title: "lint", subtitle: "Lints", detail: "/p/lint", enabled: true, actions: ["Reload"] });
    expect(plugins[1]).toMatchObject({ id: "plugins 2", title: "plugins 2", enabled: false });
    const hooks = featureRows("hooks", { hooks: [{ name: "fmt", event: "PostToolUse", command: "cargo fmt", enabled: false }] });
    expect(hooks[0]).toMatchObject({ title: "fmt", subtitle: "After a tool runs", detail: "cargo fmt", enabled: false });
    const workflows = featureRows("workflows", { workflows: [{ name: "release", description: "Ships it", enabled: true }] });
    expect(workflows[0]).toMatchObject({ title: "release", enabled: null, actions: ["Use"] });
  });

  it("lists marketplace plugins as installable or installed", () => {
    const rows = featureRows("marketplace", { entries: [
      { name: "tidy", description: "Tidies", marketplace: "official", version: "1.2", installed: true },
      { id: "acme/x", source: "github:acme/x" },
    ] });
    expect(rows[0]).toMatchObject({ id: "tidy", detail: "official · v1.2", actions: ["Uninstall"] });
    expect(rows[1]).toMatchObject({ id: "acme/x", title: "acme/x", detail: "github:acme/x", actions: ["Install"] });
    expect(featureRows("marketplace", { plugins: [{}] })[0].title).toBe("plugin 1");
  });

  it("lists bundled personas and agent definitions by name", () => {
    const personas = featureRows("personas", { personas: ["reviewer", 3, "planner"], personaDetails: [{ name: "planner", description: "Plans" }] });
    expect(personas.map((r) => r.id)).toEqual(["bundled:reviewer", "bundled:planner"]);
    expect(personas[1]).toMatchObject({ subtitle: "Bundled", detail: "Plans", actions: ["Inspect"], payload: { kind: "persona", name: "planner", scope: "bundled" } });
    const agents = featureRows("agentDefinitions", { agents: ["explore"] });
    expect(agents[0]).toMatchObject({ id: "bundled:explore", enabled: true, payload: { kind: "agents", name: "explore" } });
    expect(featureRows("personas", { personas: "junk" })).toEqual([]);
  });

  it("titles memories by their first line", () => {
    const rows = featureRows("memory", { memories: [{ id: "m1", text: "Use rg\nnot grep", scope: "global" }, { content: "" }] });
    expect(rows[0]).toMatchObject({ id: "m1", title: "Use rg", subtitle: "global", detail: "Use rg\nnot grep", actions: ["Forget"] });
    expect(rows[1]).toMatchObject({ id: "1", title: "Memory 2" });
  });

  it("has no rows for panels built from local state", () => {
    expect(featureRows("goals", { goals: [{}] })).toEqual([]);
    expect(featureRows("plan", {})).toEqual([]);
  });
});

describe("subagents and goals", () => {
  const agent = (over: Partial<SubagentState>): SubagentState => ({ id: "a1", title: "", agentType: "explore", status: "running", toolCalls: 3, tokensUsed: 1200, turns: 1, detail: "", ...over });

  it("offers Message and Stop only while a subagent runs", () => {
    const [running, done] = subagentRows([agent({ address: "agent://a1" }), agent({ id: "a2", title: "Search", status: "completed" })]);
    expect(running).toMatchObject({ title: "a1", subtitle: "explore · running · 3 tools · 1200 tokens", actions: ["Inspect", "Message", "Stop"], payload: { address: "agent://a1" } });
    expect(done).toMatchObject({ title: "Search", actions: ["Inspect"], payload: { address: null } });
  });

  it("shows a goal with its budget and the actions its status allows", () => {
    const goal = (over: Partial<GoalState>): GoalState => ({ id: "g", objective: "Ship it", status: "active", phase: "working", tokensUsed: 500, elapsedMS: 0, detail: "", ...over });
    expect(goalRows(null)).toEqual([]);
    expect(goalRows(goal({ status: "cleared" }))).toEqual([]);
    expect(goalRows(goal({}))[0]).toMatchObject({ title: "Ship it", subtitle: "active · working", detail: "500 tokens", actions: ["Status", "Pause", "Clear"] });
    expect(goalRows(goal({ status: "paused", tokenBudget: 1000, detail: "Halfway" }))[0]).toMatchObject({ detail: "500 tokens of 1000\nHalfway", actions: ["Status", "Resume", "Clear"] });
    expect(goalRows(goal({ status: "budget_limited" }))[0].actions).toEqual(["Status", "Resume", "Clear"]);
    expect(goalRows(goal({ status: "complete" }))[0].actions).toEqual(["Status", "Clear"]);
  });
});

describe("toggleRequest", () => {
  it("sends each panel's switch in its wire shape, flipping the current state", () => {
    expect(toggleRequest("mcps", row({ id: "linear", enabled: true }), "s1", "/w")).toEqual({ method: "_x.ai/mcp/toggle", params: { session_id: "s1", server_name: "linear", enabled: false } });
    expect(toggleRequest("skills", row({ id: "/u/review/SKILL.md", enabled: false, payload: { name: "review" } }), "s1", "/w"))
      .toEqual({ method: "_x.ai/skills/toggle", params: { name: "review", enabled: true, cwd: "/w" } });
    expect(toggleRequest("plugins", row({ id: "user/1/a", enabled: true }), "s1", "/w"))
      .toEqual({ method: "_x.ai/plugins/action", params: { sessionId: "s1", action: { type: "disable", plugin_id: "user/1/a" } } });
    expect(toggleRequest("hooks", row({ id: "h", enabled: false }), "s1", "/w"))
      .toEqual({ method: "_x.ai/hooks/action", params: { sessionId: "s1", action: { type: "enable", hook_name: "h" } } });
    expect(toggleRequest("memory", row({ id: "m", enabled: true }), "s1", "/w")).toEqual({ method: "_x.ai/memory/toggle", params: { sessionId: "s1", enabled: false } });
  });

  it("sends nothing for a row without a switch or a panel without one", () => {
    expect(toggleRequest("mcps", row({ id: "x", enabled: null }), "s", "/w")).toBeNull();
    expect(toggleRequest("workflows", row({ id: "x", enabled: true }), "s", "/w")).toBeNull();
  });
});

describe("actionRequests", () => {
  it("restarts an MCP server by switching it off and on, and signs in with a long timeout", () => {
    const linear = row({ id: "linear" });
    expect(actionRequests("mcps", linear, "Restart", "s").map((r) => r.params.enabled)).toEqual([false, true]);
    expect(actionRequests("mcps", linear, "Sign in", "s")).toEqual([{ method: "_x.ai/mcp/auth_trigger", params: { session_id: "s", server_name: "linear" }, timeout: 120 }]);
  });

  it("messages a subagent only with text and an address", () => {
    const agent = row({ id: "a1", payload: { address: "agent://a1" } });
    expect(actionRequests("agents", agent, "Message", "s", "")).toEqual([]);
    expect(actionRequests("agents", row({ id: "a1" }), "Message", "s", "hi")).toEqual([]);
    expect(actionRequests("agents", agent, "Message", "s", "hi")).toEqual([
      { method: "_x.ai/subagent/message", params: { sessionId: "s", agentAddress: "agent://a1", content: [{ type: "text", text: "hi" }] } },
    ]);
    expect(actionRequests("agents", agent, "Stop", "s")).toEqual([{ method: "_x.ai/subagent/cancel", params: { subagentId: "a1" } }]);
    expect(actionRequests("agents", agent, "INSPECT", "s")).toEqual([{ method: "_x.ai/subagent/get", params: { subagentId: "a1", block: false } }]);
  });

  it("installs and uninstalls marketplace plugins in the plugins action's shape", () => {
    expect(actionRequests("marketplace", row({ id: "tidy", payload: { source: "owner/repo" } }), "Install", "s"))
      .toEqual([{ method: "_x.ai/plugins/action", params: { sessionId: "s", action: { type: "install", source: "owner/repo" } }, timeout: 180 }]);
    expect(actionRequests("marketplace", row({ id: "tidy" }), "Install", "s")[0].params.action).toEqual({ type: "install", source: "tidy" });
    // An uninstall from the panel is already confirmed by the person.
    expect(actionRequests("marketplace", row({ id: "user/1/a" }), "Uninstall", "s")[0].params.action).toEqual({ type: "uninstall", plugin_id: "user/1/a", confirmed: true });
  });

  it("reloads, inspects and forgets", () => {
    expect(actionRequests("hooks", row({ id: "h" }), "Reload", "s")).toEqual([{ method: "_x.ai/hooks/action", params: { sessionId: "s", action: { type: "reload" } } }]);
    expect(actionRequests("plugins", row({ id: "p" }), "Reload", "s")[0].method).toBe("_x.ai/plugins/action");
    expect(actionRequests("personas", row({ id: "bundled:x", title: "x", payload: { kind: "persona", name: "x" } }), "Inspect", "s"))
      .toEqual([{ method: "_x.ai/bundle/entry/get", params: { kind: "persona", name: "x" } }]);
    expect(actionRequests("agentDefinitions", row({ id: "bundled:y", title: "y" }), "Inspect", "s")[0].params).toEqual({ kind: "agents", name: "y" });
    expect(actionRequests("memory", row({ id: "m1" }), "Forget", "s")).toEqual([{ method: "_x.ai/memory/forget", params: { sessionId: "s", id: "m1" } }]);
    expect(actionRequests("skills", row({ id: "x" }), "Use", "s"), "Use is handled in the composer").toEqual([]);
  });
});

describe("useDraft and noticeFrom", () => {
  it("leaves the command a Use button runs in the composer", () => {
    expect(useDraft("skills", row({ id: "/u/review/SKILL.md", payload: { invocation: "user:review" } }), "the diff")).toBe("/user:review the diff");
    expect(useDraft("skills", row({ id: "deploy" }))).toBe("/deploy ");
    expect(useDraft("workflows", row({ id: "w", title: "release" }), "now")).toBe("/workflow release now");
    expect(useDraft("mcps", row({ id: "m" }))).toBeNull();
  });

  it("shows a harness message only when it says something", () => {
    expect(noticeFrom({ message: "Reloaded 3 hooks" })).toBe("Reloaded 3 hooks");
    expect(noticeFrom({ message: "  " })).toBeNull();
    expect(noticeFrom({ message: 3 })).toBeNull();
    expect(noticeFrom({})).toBeNull();
  });
});

describe("action labels", () => {
  afterEach(() => setLanguage("auto"));

  /** Every action any row can offer, from rows built the way each panel builds them. */
  const offered = (): string[] => {
    const goal = (status: string): GoalState => ({ id: "g", objective: "Ship", status, phase: "working", tokensUsed: 0, elapsedMS: 0, detail: "" });
    const agent = (status: string): SubagentState => ({ id: status, title: "", agentType: "explore", status, toolCalls: 0, tokensUsed: 0, turns: 0, detail: "" });
    const rows = [
      ...featureRows("mcps", { servers: [{ name: "m", session: { authRequired: true } }] }),
      ...featureRows("skills", { skills: [{ name: "s" }] }),
      ...featureRows("plugins", { plugins: [{ name: "p" }] }),
      ...featureRows("hooks", { hooks: [{ name: "h" }] }),
      ...featureRows("workflows", { workflows: [{ name: "w" }] }),
      ...featureRows("marketplace", { plugins: [{ name: "a", installed: true }, { name: "b" }] }),
      ...featureRows("personas", { personas: ["r"] }),
      ...featureRows("agentDefinitions", { agents: ["explore"] }),
      ...featureRows("memory", { memories: [{ text: "note" }] }),
      ...subagentRows([agent("running"), agent("completed")]),
      ...goalRows(goal("active")), ...goalRows(goal("paused")),
    ];
    return [...new Set(rows.flatMap((r) => r.actions))];
  };

  it("cover every action a row offers", () => {
    const actions = offered();
    expect(actions.length).toBeGreaterThanOrEqual(14);
    for (const action of actions) expect(FEATURE_ACTIONS, action).toContain(action);
  });

  it("say the action's own English in English", () => {
    setLanguage("en");
    for (const action of FEATURE_ACTIONS) expect(actionLabel(action)).toBe(action);
  });

  it("come from the catalog in every language, and are not English in Chinese or Japanese", () => {
    for (const code of LANGUAGE_CODES) {
      setLanguage(code);
      for (const action of FEATURE_ACTIONS) {
        const key = `feature_action_${action.toLowerCase().replace(/ /g, "_")}`;
        expect(textIn(key, code), `${code} lacks ${key}`).toBeTruthy();
        expect(actionLabel(action), `${code} ${action}`).toBe(textIn(key, code));
        if (code === "zh-Hans" || code === "ja") expect(actionLabel(action), `${code} ${action}`).not.toMatch(/[A-Za-z]/);
      }
    }
  });

  it("translate the labels the panels show", () => {
    setLanguage("ja");
    expect(actionLabel("Use")).toBe("使用");
    expect(actionLabel("Inspect")).toBe("確認");
    expect(actionLabel("Sign in")).toBe("サインイン");
    setLanguage("zh-Hans");
    expect(actionLabel("Use")).toBe("使用");
    expect(actionLabel("Restart")).toBe("重新启动");
    setLanguage("es");
    expect(actionLabel("Uninstall")).toBe("Desinstalar");
    setLanguage("fr");
    expect(actionLabel("Forget")).toBe("Oublier");
    setLanguage("de");
    expect(actionLabel("Resume")).toBe("Fortsetzen");
  });

  it("read an id in any case, and show one the app does not know as it is", () => {
    setLanguage("de");
    expect(actionLabel("INSPECT")).toBe(actionLabel("Inspect"));
    expect(actionLabel("sign in")).toBe("Anmelden");
    expect(actionLabel("Deploy")).toBe("Deploy");
    expect(actionLabel("toString"), "not an object's built-in name").toBe("toString");
    expect(actionLabel("")).toBe("");
  });

  it("leave the ids the rows hold and the requests they send in English", () => {
    setLanguage("en");
    const english = { rows: offered(), requests: actionRequests("mcps", row({ id: "linear" }), "Sign in", "s") };
    for (const code of LANGUAGE_CODES) {
      setLanguage(code);
      expect(offered(), code).toEqual(english.rows);
      expect(actionRequests("mcps", row({ id: "linear" }), "Sign in", "s"), code).toEqual(english.requests);
      expect(subagentRows([{ id: "a", title: "", agentType: "explore", status: "running", toolCalls: 0, tokensUsed: 0, turns: 0, detail: "" }])[0].actions, code)
        .toEqual(["Inspect", "Message", "Stop"]);
    }
  });

  it("ask for text before Message, Use and Run only, in the interface language", () => {
    setLanguage("en");
    expect(actionPrompt("Message")).toBe("Message to the subagent");
    expect(actionPrompt("Use")).toBe("Arguments (optional)");
    expect(actionPrompt("run")).toBe("Arguments (optional)");
    for (const action of ["Inspect", "Stop", "Restart", "Deploy"]) expect(actionPrompt(action), action).toBeNull();
    setLanguage("ja");
    expect(actionPrompt("Message")).toBe("サブエージェントへのメッセージ");
    expect(actionPrompt("Use")).toBe("引数（任意）");
  });
});
