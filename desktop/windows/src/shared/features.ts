// Extension panels: MCP servers, skills, plugins, marketplace, hooks, workflows, subagents, agent
// definitions, personas, goals and memory. The rows each harness response becomes and the requests each
// action sends, ported from FeaturePanels.swift and ExtensionManagement.swift.
import type { JsonObject } from "./acp-client";
import { displayAgentName } from "./agents";
import { t } from "./l10n";
import { finalAnswer, type GoalState, type SubagentState } from "./session";

export type FeaturePanel =
  | "mcps" | "skills" | "agents" | "agentDefinitions" | "goals" | "workflows" | "plugins"
  | "marketplace" | "hooks" | "memory" | "personas" | "plan";

export const FEATURE_PANELS: FeaturePanel[] = ["mcps", "skills", "agents", "agentDefinitions", "goals", "workflows", "plugins", "marketplace", "hooks", "memory", "personas", "plan"];

/** A panel's title in the interface language. */
export function panelTitle(panel: FeaturePanel): string {
  switch (panel) {
    case "mcps": return t("panel_mcps", "MCP servers");
    case "skills": return t("panel_skills", "Skills");
    case "agents": return t("overview_subagents", "Subagents");
    case "agentDefinitions": return t("panel_agent_definitions", "Agent definitions");
    case "goals": return t("goal", "Goal");
    case "workflows": return t("panel_workflows", "Workflows");
    case "plugins": return t("panel_plugins", "Plugins");
    case "marketplace": return t("marketplace", "Marketplace");
    case "hooks": return t("panel_hooks", "Hooks");
    case "memory": return t("panel_memory", "Memory");
    case "personas": return t("overview_personas_short", "Personas");
    case "plan": return t("plan", "Plan");
  }
}

export interface FeatureRow {
  id: string;
  title: string;
  subtitle: string;
  detail: string;
  enabled: boolean | null;
  actions: string[];
  payload: JsonObject;
  /** `detail` is Markdown to draw as a reply is (a subagent's final answer), not plain text. */
  detailIsMarkdown?: boolean;
}

const row = (r: Partial<FeatureRow> & { id: string; title: string }): FeatureRow => ({
  subtitle: "", detail: "", enabled: null, actions: [], payload: {}, ...r,
});

const s = (v: unknown): string | undefined => (typeof v === "string" ? v : undefined);
const objects = (v: unknown): JsonObject[] => (Array.isArray(v) ? v.filter((x): x is JsonObject => !!x && typeof x === "object") : []);

/** The `_x.ai/<method>` a panel lists itself with; null for panels built from local state. */
export function listMethod(panel: FeaturePanel): string | null {
  switch (panel) {
    case "mcps": return "mcp/list";
    case "skills": return "skills/list";
    case "agents": return "subagent/list_running";
    case "plugins": return "plugins/list";
    case "marketplace": return "marketplace/list";
    case "hooks": return "hooks/list";
    case "workflows": return "workflows/list";
    case "personas": case "agentDefinitions": return "bundle/status";
    case "memory": return "memory/list";
    default: return null;
  }
}

/** Panels that list without a task session; a helper harness answers them. */
export const SESSIONLESS_PANELS: FeaturePanel[] = ["skills", "personas", "agentDefinitions"];

/** When each hook event fires, in words and in the interface language; the harness's own name for an event this list lacks. */
const HOOK_EVENTS: Record<string, () => string> = {
  PreToolUse: () => t("hook_event_pre_tool_use", "Before a tool runs"),
  PostToolUse: () => t("hook_event_post_tool_use", "After a tool runs"),
  UserPromptSubmit: () => t("hook_event_user_prompt_submit", "When a prompt is sent"),
  Stop: () => t("hook_event_stop", "When the agent stops"),
  SubagentStop: () => t("hook_event_subagent_stop", "When a subagent stops"),
  SessionStart: () => t("hook_event_session_start", "When a session starts"),
  SessionEnd: () => t("hook_event_session_end", "When a session ends"),
  Notification: () => t("hook_event_notification", "On a notification"),
  PreCompact: () => t("hook_event_pre_compact", "Before compaction"),
};
export const hookEventLabel = (event: string) => (Object.hasOwn(HOOK_EVENTS, event) ? HOOK_EVENTS[event]!() : event);

export function featureRows(panel: FeaturePanel, result: JsonObject, commands: { name: string; skillPath?: string }[] = []): FeatureRow[] {
  switch (panel) {
    case "mcps":
      return objects(result.servers).flatMap((item) => {
        const name = s(item.name);
        if (!name) return [];
        const session = (item.session ?? {}) as JsonObject;
        const tools = objects(session.tools);
        const detail = [s(item.url) ?? s(item.command) ?? "", s(session.blockedReason) ?? "",
          ...tools.map((tool) => `${s(tool.name) ?? "Tool"}: ${s(tool.description) ?? ""}`)].filter(Boolean).join("\n");
        return [row({
          id: name, title: s(item.displayName) ?? name, subtitle: `${s(session.status) ?? "Configured"} · ${tools.length} tools`, detail,
          enabled: typeof session.enabled === "boolean" ? session.enabled : null,
          actions: ["Restart", ...(session.authRequired === true ? ["Sign in"] : [])], payload: item,
        })];
      });
    case "skills": {
      const skills = objects(result.skills);
      return skills.flatMap((item) => {
        const name = s(item.name);
        if (!name) return [];
        const plugin = s(item.plugin_name);
        const path = s(item.path);
        const invocation = commands.find((c) => path !== undefined && c.skillPath === path)?.name ?? `${plugin ?? s(item.scope) ?? "user"}:${name}`;
        const unique = skills.filter((x) => x.name === name).length > 1 ? path ?? invocation : name;
        const enabled = typeof item.enabled === "boolean" ? item.enabled : true;
        return [row({
          id: unique, title: s(item.display_name) ?? name, subtitle: s(item.short_description) ?? s(item.description) ?? "",
          detail: [plugin ?? s(item.scope) ?? "", path ?? ""].filter(Boolean).join(" · "), enabled,
          actions: item.user_invocable === false || !enabled ? [] : ["Use"], payload: { ...item, invocation },
        })];
      });
    }
    case "plugins": case "hooks": case "workflows":
      return objects(result[panel]).map((item, index) => {
        const name = s(item.name) ?? s(item.id) ?? `${panel} ${index + 1}`;
        const enabled = panel === "workflows" ? null : typeof item.enabled === "boolean" ? item.enabled : !(item.disabled === true);
        const subtitle = panel === "hooks" ? hookEventLabel(s(item.event) ?? "") : s(item.description) ?? s(item.event) ?? "";
        return row({
          id: s(item.id) ?? name, title: name, subtitle,
          detail: s(item.path) ?? s(item.root) ?? s(item.command) ?? s(item.url) ?? "", enabled,
          actions: panel === "workflows" ? ["Use"] : ["Reload"], payload: item,
        });
      });
    case "marketplace":
      return objects(result.plugins ?? result.entries).map((item, index) => {
        const name = s(item.name) ?? s(item.id) ?? `plugin ${index + 1}`;
        const installed = item.installed === true;
        return row({
          id: s(item.id) ?? name, title: name, subtitle: s(item.description) ?? "",
          detail: [s(item.marketplace) ?? s(item.source) ?? "", s(item.version) ? `v${s(item.version)}` : ""].filter(Boolean).join(" · "),
          actions: installed ? ["Uninstall"] : ["Install"], payload: item,
        });
      });
    case "personas": {
      const details = objects(result.personaDetails);
      return (Array.isArray(result.personas) ? result.personas : []).filter((n): n is string => typeof n === "string").map((name) => {
        const description = s(details.find((d) => d.name === name)?.description) ?? "";
        return row({ id: `bundled:${name}`, title: name, subtitle: "Bundled", detail: description, actions: ["Inspect"], payload: { kind: "persona", name, scope: "bundled", description } });
      });
    }
    case "agentDefinitions":
      return (Array.isArray(result.agents) ? result.agents : []).filter((n): n is string => typeof n === "string").map((name) =>
        row({ id: `bundled:${name}`, title: displayAgentName(name), subtitle: "Bundled", actions: ["Inspect"], enabled: true, payload: { kind: "agents", name, scope: "bundled" } }));
    case "memory":
      return objects(result.memories ?? result.entries ?? result.notes).map((item, index) => {
        const text = s(item.text) ?? s(item.content) ?? s(item.summary) ?? "";
        return row({ id: s(item.id) ?? String(index), title: text.split("\n")[0] || `Memory ${index + 1}`, subtitle: s(item.scope) ?? s(item.source) ?? "", detail: text, actions: ["Forget"], payload: item });
      });
    default:
      return [];
  }
}

export function subagentRows(subagents: readonly SubagentState[]): FeatureRow[] {
  return subagents.map((agent) => row({
    id: agent.id, title: agent.title || agent.id,
    subtitle: [displayAgentName(agent.agentType), agent.status, `${agent.toolCalls} tools`, `${agent.tokensUsed} tokens`].filter(Boolean).join(" · "),
    detail: agent.detail, actions: agent.status === "running" ? ["Inspect", "Message", "Stop"] : ["Inspect"],
    payload: { address: agent.address ?? null },
    ...(finalAnswer(agent) !== null ? { detailIsMarkdown: true } : {}),
  }));
}

export function goalRows(goal: GoalState | null | undefined): FeatureRow[] {
  if (!goal || goal.status === "cleared") return [];
  const detail = `${goal.tokensUsed} tokens` + (goal.tokenBudget != null ? ` of ${goal.tokenBudget}` : "") + (goal.detail ? `\n${goal.detail}` : "");
  return [row({
    id: goal.id, title: goal.objective, subtitle: `${goal.status} · ${goal.phase}`, detail,
    actions: ["Status", ...(goal.status === "active" ? ["Pause"] : goal.status === "paused" || goal.status === "budget_limited" ? ["Resume"] : []), "Clear"],
  })];
}

export interface FeatureRequest { method: string; params: JsonObject; timeout?: number }

/** The request a panel's on/off switch sends; null where the switch is local or absent. */
export function toggleRequest(panel: FeaturePanel, r: FeatureRow, session: string, cwd: string): FeatureRequest | null {
  if (r.enabled == null) return null;
  const enable = !r.enabled;
  switch (panel) {
    case "mcps": return { method: "_x.ai/mcp/toggle", params: { session_id: session, server_name: r.id, enabled: enable } };
    case "skills": return { method: "_x.ai/skills/toggle", params: { name: s(r.payload.name) ?? r.id, enabled: enable, cwd } };
    case "plugins": return { method: "_x.ai/plugins/action", params: { sessionId: session, action: { type: enable ? "enable" : "disable", plugin_id: r.id } } };
    case "hooks": return { method: "_x.ai/hooks/action", params: { sessionId: session, action: { type: enable ? "enable" : "disable", hook_name: r.id } } };
    case "memory": return { method: "_x.ai/memory/toggle", params: { sessionId: session, enabled: enable } };
    default: return null;
  }
}

/** The requests an action button sends, in order; an empty list for actions handled locally. */
export function actionRequests(panel: FeaturePanel, r: FeatureRow, action: string, session: string, args = ""): FeatureRequest[] {
  const a = action.toLowerCase();
  switch (`${panel}:${a}`) {
    case "mcps:restart":
      return [
        { method: "_x.ai/mcp/toggle", params: { session_id: session, server_name: r.id, enabled: false } },
        { method: "_x.ai/mcp/toggle", params: { session_id: session, server_name: r.id, enabled: true } },
      ];
    case "mcps:sign in": return [{ method: "_x.ai/mcp/auth_trigger", params: { session_id: session, server_name: r.id }, timeout: 120 }];
    case "agents:stop": return [{ method: "_x.ai/subagent/cancel", params: { subagentId: r.id } }];
    case "agents:inspect": return [{ method: "_x.ai/subagent/get", params: { subagentId: r.id, block: false } }];
    case "agents:message": {
      const address = s(r.payload.address);
      if (!args || !address) return [];
      return [{ method: "_x.ai/subagent/message", params: { sessionId: session, agentAddress: address, content: [{ type: "text", text: args }] } }];
    }
    case "personas:inspect": case "agentDefinitions:inspect":
      return [{ method: "_x.ai/bundle/entry/get", params: { kind: s(r.payload.kind) ?? "agents", name: s(r.payload.name) ?? r.title } }];
    case "hooks:reload": case "plugins:reload":
      return [{ method: `_x.ai/${panel}/action`, params: { sessionId: session, action: { type: "reload" } } }];
    case "marketplace:install":
      return [{ method: "_x.ai/plugins/action", params: { sessionId: session, action: { type: "install", source: s(r.payload.source) ?? s(r.payload.installSource) ?? r.id } }, timeout: 180 }];
    case "marketplace:uninstall":
      return [{ method: "_x.ai/plugins/action", params: { sessionId: session, action: { type: "uninstall", plugin_id: r.id, confirmed: true } }, timeout: 120 }];
    case "memory:forget":
      return [{ method: "_x.ai/memory/forget", params: { sessionId: session, id: r.id } }];
    default: return [];
  }
}

/**
 * What each action's button says, in the interface language. A row's `actions` hold English ids
 * ("Use", "Sign in"…) that `actionRequests`, `invokeFeature` and the panels match on and the harness
 * is sent: only what is shown is translated, so the ids never change with the language.
 */
const ACTION_LABELS: Record<string, () => string> = {
  restart: () => t("feature_action_restart", "Restart"),
  "sign in": () => t("feature_action_sign_in", "Sign in"),
  use: () => t("feature_action_use", "Use"),
  run: () => t("feature_action_run", "Run"),
  reload: () => t("feature_action_reload", "Reload"),
  install: () => t("feature_action_install", "Install"),
  uninstall: () => t("feature_action_uninstall", "Uninstall"),
  inspect: () => t("feature_action_inspect", "Inspect"),
  forget: () => t("feature_action_forget", "Forget"),
  message: () => t("feature_action_message", "Message"),
  stop: () => t("feature_action_stop", "Stop"),
  status: () => t("feature_action_status", "Status"),
  pause: () => t("feature_action_pause", "Pause"),
  resume: () => t("feature_action_resume", "Resume"),
  clear: () => t("feature_action_clear", "Clear"),
};

/** Every action id a row can offer, as the rows spell them. */
export const FEATURE_ACTIONS: readonly string[] = [
  "Restart", "Sign in", "Use", "Run", "Reload", "Install", "Uninstall", "Inspect", "Forget", "Message", "Stop", "Status", "Pause", "Resume", "Clear",
];

/** An action's button label in the interface language; an id the app does not know is shown as it is. */
export function actionLabel(action: string): string {
  const key = action.toLowerCase();
  return Object.hasOwn(ACTION_LABELS, key) ? ACTION_LABELS[key]!() : action;
}

/** What to ask for before an action that takes text from the person, in the interface language; null when it takes none. */
export function actionPrompt(action: string): string | null {
  switch (action.toLowerCase()) {
    case "message": return t("feature_action_message_prompt", "Message to the subagent");
    case "use": case "run": return t("feature_action_arguments_prompt", "Arguments (optional)");
    default: return null;
  }
}

/** The draft a "Use" action leaves in the composer. */
export function useDraft(panel: FeaturePanel, r: FeatureRow, args = ""): string | null {
  if (panel === "skills") return `/${s(r.payload.invocation) ?? r.id} ${args}`;
  if (panel === "workflows") return `/workflow ${r.title} ${args}`;
  return null;
}

/** A hook source's label in the hooks panel. */
export function noticeFrom(result: JsonObject): string | null {
  const message = s(result.message);
  return message && message.trim() ? message : null;
}
