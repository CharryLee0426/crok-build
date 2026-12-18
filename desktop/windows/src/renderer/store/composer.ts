// The composer's settings that live in config.toml (macOS ComposerFeatures): the permission mode
// (Default, Ask, Auto, Always approve) every session follows, whether Auto is offered, and what a
// prompt sent while Crok works does (queue it, or steer the running turn).
import { create } from "zustand";
import { configuredPermissionMode, permissionNotification, readBool, readString, setString, type PermissionMode } from "@shared/config";
import { t } from "@shared/l10n";
import type { JsonObject } from "@shared/acp-client";
import { approve, bridge, internals, setBanner, storeGet } from "./store";

export type FollowUpBehavior = "queue" | "steer";

interface ComposerState {
  permissionMode: PermissionMode;
  /** The person chose a mode (config.toml has one); until then sessions keep the harness's own. */
  explicit: boolean;
  autoAvailable: boolean;
  followUp: FollowUpBehavior;
  remoteMode: PermissionMode | null;
  remoteAutoGate: boolean | null;
  configuredAutoGate: boolean | null;
}

export const useComposer = create<ComposerState>(() => ({
  permissionMode: "ask", explicit: false, autoAvailable: true, followUp: "queue", remoteMode: null, remoteAutoGate: null, configuredAutoGate: null,
}));

export function modeTitle(mode: PermissionMode): string {
  switch (mode) {
    case "default": return t("mode_default", "Default");
    case "ask": return t("mode_ask", "Ask");
    case "auto": return t("mode_auto", "Auto");
    case "always-approve": return t("mode_always_approve", "Always approve");
  }
}

export function modeDetail(mode: PermissionMode): string {
  switch (mode) {
    case "default": return t("mode_default_detail", "Use the agent's default (currently Ask).");
    case "ask": return t("mode_ask_detail", "Ask before tool actions.");
    case "auto": return t("mode_auto_detail", "A classifier approves safe tools; risky actions still ask.");
    case "always-approve": return t("mode_always_approve_detail", "Every tool action runs without asking.");
  }
}

function confirmation(mode: PermissionMode, planMode: boolean): string {
  switch (mode) {
    case "default": return t("toast_mode_default", "✓ Permission mode: Default");
    case "ask": return t("toast_mode_ask", "✓ Permission mode: Ask");
    case "auto": return t("toast_mode_auto", "✓ Permission mode: Auto (classifier)");
    case "always-approve": return planMode
      ? t("toast_always_approve_plan", "⚠ Always-approve ON: plan mode still blocks file edits until you exit plan mode")
      : t("toast_always_approve_on", "⚠ Always-approve ON: all tool actions auto-run");
  }
}

function parseFlag(value: string | undefined): boolean | null {
  switch ((value ?? "").trim().toLowerCase()) {
    case "1": case "true": case "yes": case "on": return true;
    case "0": case "false": case "no": case "off": return false;
    default: return null;
  }
}

function updateAutoGate(environmentFlag?: string): void {
  const s = useComposer.getState();
  const available = parseFlag(environmentFlag) ?? s.configuredAutoGate ?? s.remoteAutoGate ?? true;
  useComposer.setState({ autoAvailable: available, ...(!available && s.permissionMode === "auto" ? { permissionMode: "ask" as PermissionMode } : {}) });
}

/** Reads the composer's config.toml preferences. */
export async function reloadComposerPreferences(): Promise<void> {
  let text = "";
  try { text = await bridge().fs.configText(); } catch { /* no config yet */ }
  const configured = configuredPermissionMode(text);
  const follow = readString(text, "follow_up_behavior", "ui");
  useComposer.setState((s) => ({
    explicit: configured !== null,
    permissionMode: configured ?? s.remoteMode ?? "ask",
    configuredAutoGate: readBool(text, "enabled", "auto_mode"),
    followUp: follow === "steer" ? "steer" : "queue",
  }));
  updateAutoGate();
}

/** Extra `_meta` for `session/new` and `session/load`: the permission mode, once the person has one. */
export function permissionSessionMeta(): JsonObject {
  const s = useComposer.getState();
  if (!s.explicit) return {};
  return { yoloMode: s.permissionMode === "always-approve", autoMode: s.permissionMode === "auto" && s.autoAvailable };
}

let requestCounter = 0;

export async function setPermissionMode(requested: PermissionMode, message?: string): Promise<void> {
  const s = useComposer.getState();
  const mode: PermissionMode = requested === "auto" && !s.autoAvailable ? "ask" : requested;
  const previous = { mode: s.permissionMode, explicit: s.explicit };
  useComposer.setState({ permissionMode: mode, explicit: true });
  if (mode === "always-approve") approvePendingPermissionRequests();
  const request = ++requestCounter;
  const run = storeGet().state.selectedConversationID ? storeGet().runs[storeGet().state.selectedConversationID!] : storeGet().catalog;
  try {
    const text = await bridge().fs.configText().catch(() => "");
    await bridge().fs.writeConfig(setString(text, "permission_mode", mode, "ui"));
    if (request !== requestCounter) return;
    for (const [id, client] of internals.clients) {
      if (internals.loaded.has(id)) { try { client.notify("_x.ai/yolo_mode_changed", permissionNotification(mode)); } catch { /* gone */ } }
    }
    setBanner(message ?? confirmation(mode, run?.modeID === "plan"), mode === "always-approve" ? "info" : "success");
  } catch (error) {
    if (request !== requestCounter) return;
    useComposer.setState({ permissionMode: previous.mode, explicit: previous.explicit });
    setBanner(t("permission_save_failed", "Couldn't save the permission mode: {error}", { error: error instanceof Error ? error.message : String(error) }), "error");
  }
}

/** Turning always-approve on answers waiting tool permission requests with "allow once". */
function approvePendingPermissionRequests(): void {
  const s = storeGet();
  for (const [id, run] of Object.entries(s.runs)) {
    if (!internals.clients.has(id)) continue;
    for (const approval of run.approvals) {
      if (approval.kind !== "permission") continue;
      const option = approval.options.find((o) => o.kind === "allow_once") ?? approval.options.find((o) => o.kind.startsWith("allow"));
      if (option) approve(approval, option, id);
    }
  }
}

/** `/auto`: Auto on, or back to Ask. */
export function toggleAutoPermission(): void {
  const s = useComposer.getState();
  if (s.permissionMode !== "auto" && !s.autoAvailable) { setBanner(t("permission_auto_unavailable", "Auto permission mode is not available for this account.")); return; }
  void setPermissionMode(s.permissionMode === "auto" ? "ask" : "auto");
}

/** `/always-approve [on|off]`. */
export function alwaysApproveCommand(args: string): void {
  const value = args.trim().toLowerCase();
  const current = useComposer.getState().permissionMode;
  const on = value === "on" || value === "true" || (value === "" && current !== "always-approve");
  void setPermissionMode(on ? "always-approve" : "ask");
}

export async function setFollowUpBehavior(behavior: FollowUpBehavior): Promise<void> {
  useComposer.setState({ followUp: behavior });
  try {
    const text = await bridge().fs.configText().catch(() => "");
    await bridge().fs.writeConfig(setString(text, "follow_up_behavior", behavior, "ui"));
  } catch (error) {
    setBanner(t("setting_save_failed", "Couldn't save the setting: {error}", { error: error instanceof Error ? error.message : String(error) }), "error");
  }
}

/** `x.ai/settings/update`: the account's permission mode and whether Auto is allowed. */
export function applyRemoteSettings(params: JsonObject): void {
  const update: Partial<ComposerState> = {};
  if (typeof params.auto_permission_mode_enabled === "boolean") update.remoteAutoGate = params.auto_permission_mode_enabled;
  if (typeof params.permission_mode === "string" && ["default", "ask", "auto", "always-approve"].includes(params.permission_mode)) update.remoteMode = params.permission_mode as PermissionMode;
  useComposer.setState(update);
  updateAutoGate();
  const s = useComposer.getState();
  if (!s.explicit && s.remoteMode) useComposer.setState({ permissionMode: s.remoteMode === "auto" && !s.autoAvailable ? "ask" : s.remoteMode });
}
