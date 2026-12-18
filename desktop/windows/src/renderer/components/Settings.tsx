// Settings: General (language, theme, conversation), Behavior (permissions, follow-ups, input),
// Accounts (model providers), Remote control, and Crok (runtime, command line tool, updates) — the
// macOS SettingsView, BehaviorSettings, AccountFeatures and RemoteControlSettings.
import { useEffect, useState } from "react";
import { keySources, PROVIDERS, providerName, signedOutDetail, usesBrowserSignIn, type ProviderID } from "@shared/accounts";
import { PERMISSION_MODES } from "@shared/config";
import { LANGUAGE_MENU, t } from "@shared/l10n";
import { THEME_IDS, parseTheme, themeName, themeSummary } from "@shared/themes";
import { APP_VERSION, bridge, setPreferences, storeSet, useStore } from "../store/store";
import {
  applyLanguage, applyTheme, checkForUpdates, installUpdate, login, logout, refreshAccounts, remoteLogin, remoteLogout, remoteStatus, setRemoteSharing,
  useAccounts,
} from "../store/actions";
import { modeDetail, modeTitle, setFollowUpBehavior, setPermissionMode, useComposer } from "../store/composer";
import { useRemote } from "../store/remote";
import { CheckIcon, RefreshIcon, WarningIcon, XIcon, ExternalIcon } from "./icons";
import { Select, Spinner, Toggle, useCopy, useEscape } from "./ui";

const TABS = [
  { id: "general", title: () => t("general", "General") },
  { id: "behavior", title: () => t("behavior", "Behavior") },
  { id: "accounts", title: () => t("accounts", "Accounts") },
  { id: "remote", title: () => t("remote_settings_title", "Remote control") },
  { id: "crok", title: () => t("crok_runtime", "Crok") },
];

export function Settings() {
  const tab = useStore((s) => s.settingsTab);
  const close = () => storeSet({ settingsOpen: false });
  useEscape(close);
  return (
    <div className="overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div className="sheet h-[min(640px,84vh)] w-[min(760px,94vw)] !flex-row" role="dialog" aria-label={t("settings", "Settings")} data-testid="settings">
        <nav className="flex w-44 shrink-0 flex-col gap-0.5 border-r border-line bg-sidebar p-2">
          <div className="px-2 pb-2 pt-1 text-[15px] font-semibold">{t("settings", "Settings")}</div>
          {TABS.map((item) => (
            <button key={item.id} className={`menu-item ${tab === item.id ? "!bg-hover font-medium" : ""}`} onClick={() => storeSet({ settingsTab: item.id })} data-testid={`settings-tab-${item.id}`}>
              {item.title()}
            </button>
          ))}
          <span className="flex-1" />
          <p className="px-2 text-[11px] text-muted">{t("most_settings_shared_windows", "Most settings are shared with the Crok CLI. Tasks stay on this computer.")}</p>
        </nav>
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="flex items-center justify-end px-3 pt-2">
            <button className="icon-btn" onClick={close} aria-label={t("close_settings", "Close settings")} data-testid="close-settings"><XIcon size={16} /></button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-6">
            {tab === "general" ? <General /> : tab === "behavior" ? <Behavior /> : tab === "accounts" ? <Accounts /> : tab === "remote" ? <Remote /> : <Runtime />}
          </div>
        </div>
      </div>
    </div>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mb-5">
      <h3 className="mb-1 text-[12px] font-semibold uppercase tracking-wide text-muted">{title}</h3>
      <div className="card divide-y divide-line px-4">{children}</div>
    </section>
  );
}

function General() {
  const prefs = useStore((s) => s.prefs);
  const theme = parseTheme(prefs.theme) ?? "auto";
  return (
    <>
      <Group title={t("appearance", "Appearance")}>
        <Select label={t("interface_language", "Interface language")} value={prefs.language} options={LANGUAGE_MENU.map((l) => ({ id: l.id, title: l.title }))} onChange={(v) => void applyLanguage(v)} testID="language-select" />
        <Select label={t("theme", "Theme")} value={theme} options={THEME_IDS.map((id) => ({ id, title: themeName(id) }))} onChange={(v) => void applyTheme(v)} testID="theme-select" />
        <p className="py-2 text-xs text-muted">{themeSummary(theme)}</p>
      </Group>
      <Group title={t("conversation", "Conversation")}>
        <Toggle label={t("compact_mode", "Compact mode")} detail={t("display_compact_detail", "Less space between messages.")} checked={prefs.compactConversation} onChange={(v) => void setPreferences({ compactConversation: v })} />
        <Toggle label={t("display_timestamps", "Timestamps")} detail={t("display_timestamps_detail", "Show when each message was sent.")} checked={prefs.timestamps} onChange={(v) => void setPreferences({ timestamps: v })} />
        <Toggle label={t("timeline", "Timeline")} detail={t("timeline_detail", "A rail of the task's prompts beside the conversation.")} checked={prefs.timeline} onChange={(v) => void setPreferences({ timeline: v })} />
      </Group>
      <Group title={t("window", "Window")}>
        <Toggle label={t("notifications", "Notifications")} detail={t("notifications_detail", "Tell me when a task finishes or needs me while Crok Desktop is in the background.")} checked={prefs.notifications} onChange={(v) => void setPreferences({ notifications: v })} testID="notifications-toggle" />
        <Toggle label={t("close_to_tray", "Keep running in the notification area")} detail={t("close_to_tray_detail", "Closing the window keeps tasks running; open Crok again from its icon.")} checked={prefs.closeToTray} onChange={(v) => void setPreferences({ closeToTray: v })} />
      </Group>
    </>
  );
}

function Behavior() {
  const prefs = useStore((s) => s.prefs);
  const mode = useComposer((c) => c.permissionMode);
  const autoAvailable = useComposer((c) => c.autoAvailable);
  const followUp = useComposer((c) => c.followUp);
  return (
    <>
      <Group title={t("permissions", "Permissions")}>
        {PERMISSION_MODES.filter((m) => m !== "auto" || autoAvailable).map((m) => (
          <label key={m} className="flex items-start gap-3 py-2">
            <input type="radio" name="permission-mode" checked={mode === m} onChange={() => void setPermissionMode(m)} className="mt-1 accent-[var(--c-accent)]" data-testid={`permission-${m}`} />
            <span><span className="block text-[13px]">{modeTitle(m)}</span><span className="block text-xs text-muted">{modeDetail(m)}</span></span>
          </label>
        ))}
      </Group>
      <Group title={t("while_working", "While Crok is working")}>
        <Select label={t("followup_behavior", "A prompt sent while Crok works")} value={followUp} options={[{ id: "queue", title: t("followup_queue", "Queue") }, { id: "steer", title: t("followup_steer", "Steer") }]} onChange={(v) => void setFollowUpBehavior(v)} />
      </Group>
      <Group title={t("input", "Input")}>
        <Toggle label={t("multiline_input", "Multiline input")} detail={prefs.multiline ? t("multiline_on_detail_windows", "Enter inserts a new line; Ctrl+Enter sends.") : t("multiline_off_detail_windows", "Enter sends; Shift+Enter inserts a new line.")} checked={prefs.multiline} onChange={(v) => void setPreferences({ multiline: v })} testID="multiline-toggle" />
        <Toggle label={t("vim_mode", "Vim mode")} detail={t("vim_mode_detail", "Esc switches the prompt to normal mode.")} checked={prefs.vimMode} onChange={(v) => void setPreferences({ vimMode: v })} />
        <p className="py-2 text-xs text-muted">{t("dictation_windows", "Dictate into the prompt with Windows voice typing: press Win+H.")}</p>
      </Group>
    </>
  );
}

function Accounts() {
  const statuses = useAccounts((a) => a.statuses);
  const running = useAccounts((a) => a.running);
  const log = useAccounts((a) => a.log);
  const failure = useAccounts((a) => a.failure);
  useEffect(() => { void refreshAccounts(); }, []);
  return (
    <>
      <div className="mb-3 flex items-center">
        <p className="flex-1 text-[13px] text-muted">{t("accounts_detail_windows", "Connect at least one model provider. Keys and sign-ins are saved on this computer for Crok Desktop and the CLI.")}</p>
        <button className="icon-btn" title={t("accounts_refresh", "Refresh accounts")} onClick={() => void refreshAccounts()}><RefreshIcon size={15} /></button>
      </div>
      <div className="card divide-y divide-line">
        {PROVIDERS.map((id) => <ProviderRow key={id} id={id} status={statuses[id]} busy={running} />)}
      </div>
      {failure ? <div className="mt-3 flex items-start gap-2 text-[13px] text-bad" data-testid="account-failure"><WarningIcon size={14} className="mt-0.5" /> {failure}</div> : null}
      {log ? <pre className="mono selectable mt-3 max-h-40 overflow-auto rounded-md border border-line bg-code p-2 text-[11px] text-muted" data-testid="account-log">{log.trim()}</pre> : null}
    </>
  );
}

function ProviderRow({ id, status, busy }: { id: ProviderID; status?: { state: string; identity?: string; detail: string; savedAs?: string }; busy: boolean }) {
  const [adding, setAdding] = useState<string | null>(null);
  const [key, setKey] = useState("");
  const sources = keySources(id);
  const name = providerName(id);
  const connected = status?.state === "connected";
  const detail = connected ? status?.identity ?? status?.detail ?? t("connected", "Connected") : status?.state === "expired" ? status.detail : signedOutDetail(id);
  const submit = async () => {
    if (!adding || !key.trim()) return;
    const ok = await login(adding, key.trim());
    if (ok) { setAdding(null); setKey(""); }
  };
  return (
    <div className="px-4 py-3" data-testid="provider-row" data-provider={id} data-state={status?.state ?? "signedOut"}>
      <div className="flex items-center gap-3">
        <span className={`h-2 w-2 rounded-full ${connected ? "bg-good" : status?.state === "expired" ? "bg-bad" : "bg-line"}`} />
        <span className="min-w-0 flex-1">
          <span className="block text-[13px] font-medium">{name}</span>
          <span className="block truncate text-xs text-muted">{detail}</span>
        </span>
        {connected ? (
          <button className="btn" disabled={busy} onClick={() => void logout(id)}>{usesBrowserSignIn(id) ? t("accounts_sign_out", "Sign Out") : t("accounts_remove_key", "Remove Key")}</button>
        ) : usesBrowserSignIn(id) ? (
          <button className="btn btn-primary" disabled={busy} onClick={() => void login(id)} data-testid="provider-sign-in">{busy ? <Spinner size={12} /> : null}{t("accounts_sign_in", "Sign in")}</button>
        ) : adding === null ? (
          <button className="btn" disabled={busy} onClick={() => setAdding(sources[0]?.id ?? id)} data-testid="provider-add-key">{t("accounts_add_key", "Add Key…")}</button>
        ) : null}
      </div>
      {adding !== null ? (
        <div className="mt-2 space-y-2 pl-5">
          {sources.length > 1 ? (
            <div className="flex gap-2">
              {sources.map((source) => <button key={source.id} className={`chip ${adding === source.id ? "!bg-accent !text-canvas" : ""}`} onClick={() => setAdding(source.id)}>{source.title}</button>)}
            </div>
          ) : null}
          <div className="flex gap-2">
            <input
              type="password"
              autoFocus
              className="field"
              placeholder={t("accounts_paste_key", "Paste your API key")}
              aria-label={t("accounts_api_key_of", "{name} API key", { name })}
              value={key}
              onChange={(e) => setKey(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") void submit(); if (e.key === "Escape") { e.stopPropagation(); setAdding(null); } }}
              data-testid="provider-key-input"
            />
            <button className="btn btn-primary" disabled={!key.trim() || busy} onClick={() => void submit()} data-testid="provider-key-save">{busy ? <Spinner size={12} /> : null}{t("save", "Save")}</button>
            <button className="btn" onClick={() => { setAdding(null); setKey(""); }}>{t("cancel", "Cancel")}</button>
          </div>
          {sources.filter((s) => s.id === adding).map((source) => (
            <button key={source.id} className="flex items-center gap-1 text-xs text-link" onClick={() => void bridge().shell.openExternal(source.keyPage)}>
              {t("accounts_create_key_note_windows", "Create a key at {site} · Saved on this computer for Crok Desktop and the CLI.", { site: source.site })} <ExternalIcon size={11} />
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function Remote() {
  const remote = useAccounts((a) => a.remote);
  const link = useRemote((r) => r.link);
  const [copied, copy] = useCopy();
  useEffect(() => { void remoteStatus(); }, []);
  const state = !remote.signedIn ? t("remote_state_off", "Off") : !remote.enabled ? t("remote_state_paused", "Sharing is off")
    : link?.state === "connected" ? t("connected", "Connected") : link?.state === "connecting" ? t("remote_state_connecting", "Connecting…") : t("remote_state_no_task", "Opens when a task is open");
  return (
    <>
      <p className="mb-4 text-[13px] text-muted">{t("remote_settings_detail_windows", "Follow and steer this computer's tasks from the Crok app on your phone or from the web. This sign-in is separate from the model providers under Accounts.")}</p>
      <Group title={t("remote_connection", "Connection")}>
        <div className="flex items-center gap-3 py-3" data-testid="remote-status" data-signed-in={remote.signedIn}>
          <span className="min-w-0 flex-1">
            <span className="block text-[13px] font-medium">{remote.signedIn ? remote.account ?? t("remote_account_unnamed", "Your account") : t("remote_not_signed_in_windows", "This computer is not signed in")}</span>
            <span className="block text-xs text-muted">{remote.signedIn ? [remote.email && remote.email !== remote.account ? remote.email : null, remote.deviceName, state].filter(Boolean).join(" · ") : t("remote_sign_in_detail_windows", "A page opens in your browser: sign in with the account you use in the Crok app, then approve this computer.")}</span>
          </span>
          {remote.signedIn ? (
            <button className="btn" disabled={remote.running} onClick={() => void bridge().dialog.confirm(t("remote_sign_out_title_windows", "Sign this computer out of remote control?"), t("remote_sign_out_message_windows", "Your phone and the web stop seeing this computer's tasks. The tasks keep running here."), [t("accounts_sign_out", "Sign Out"), t("cancel", "Cancel")]).then((c) => { if (c === 0) void remoteLogout(); })}>
              {t("accounts_sign_out", "Sign Out")}
            </button>
          ) : (
            <button className="btn btn-primary" disabled={remote.running} onClick={() => void remoteLogin()} data-testid="remote-sign-in">{remote.running ? <Spinner size={12} /> : null}{t("remote_sign_in", "Sign in…")}</button>
          )}
        </div>
        {remote.code ? (
          <div className="space-y-2 py-3" data-testid="remote-code">
            <div className="mono text-2xl tracking-widest">{remote.code}</div>
            <p className="text-xs text-muted">{remote.url ? t("remote_code_hint_windows", "Check that the page in your browser shows this code, then approve this computer.") : t("remote_code_no_page", "This relay has no sign-in page. Approve this code from the Crok app on your phone.")}</p>
            <div className="flex gap-2">
              <button className="btn" onClick={() => copy(remote.code!)}>{copied ? <CheckIcon size={12} /> : null}{copied ? t("remote_copied", "Copied") : t("remote_copy_code", "Copy Code")}</button>
              {remote.url ? <button className="btn" onClick={() => void bridge().shell.openExternal(remote.url!)}>{t("remote_open_page", "Open Sign-in Page")}</button> : null}
              <span className="flex items-center gap-1 text-xs text-muted"><Spinner size={11} /> {t("remote_waiting", "Waiting for approval…")}</span>
            </div>
          </div>
        ) : null}
        {remote.message ? <p className="py-2 text-xs text-muted">{remote.message}</p> : null}
        {remote.signedIn && remote.server ? <p className="py-2 text-xs text-muted">{t("remote_relay", "Relay")}: {remote.server}</p> : null}
      </Group>
      {remote.signedIn ? (
        <Group title={t("remote_this_computer", "This computer")}>
          <Toggle label={t("remote_share", "Share tasks with my phone")} detail={t("remote_share_detail_windows", "Your phone and the web see the tasks open on this computer as they run, and can send them prompts and stop them.")} checked={remote.enabled} onChange={(v) => void setRemoteSharing(v)} />
        </Group>
      ) : null}
    </>
  );
}

function Runtime() {
  const harness = useStore((s) => s.harness);
  const prefs = useStore((s) => s.prefs);
  const info = useStore((s) => s.info);
  const update = useAccounts((a) => a.update);
  const [tool, setTool] = useState<{ installed: boolean; directory: string | null; onPath: boolean } | null>(null);
  const [toolMessage, setToolMessage] = useState<string | null>(null);
  const [shell, setShell] = useState(prefs.terminalShell);
  useEffect(() => { void bridge().cliTool.status().then(setTool).catch(() => setTool(null)); }, []);
  const chooseHarness = async () => {
    const [path] = await bridge().dialog.openFiles();
    if (path) await setPreferences({ harnessPath: path });
  };
  return (
    <>
      <Group title={t("crok_runtime_title", "Crok runtime")}>
        <div className="flex items-center gap-3 py-3" data-testid="runtime">
          <span className="min-w-0 flex-1">
            <span className="block text-[13px] font-medium">{harness?.path ? t("runtime_found", "crok is ready") : t("engine_unavailable", "Crok engine unavailable")}</span>
            <span className="mono block truncate text-[11px] text-muted" title={harness?.path}>{harness?.path || t("runtime_missing_detail", "Reinstall Crok Desktop, or choose crok.exe.")}{harness?.source ? ` (${harness.source})` : ""}</span>
          </span>
          <button className="btn" onClick={() => void chooseHarness()}>{t("choose", "Choose…")}</button>
          {prefs.harnessPath ? <button className="btn" onClick={() => void setPreferences({ harnessPath: "" })}>{t("reset", "Reset")}</button> : null}
        </div>
        <label className="flex items-center gap-3 py-3">
          <span className="min-w-0 flex-1">
            <span className="block text-[13px]">{t("terminal_shell", "Terminal shell")}</span>
            <span className="block text-xs text-muted">{t("terminal_shell_detail", "Empty: PowerShell 7 when installed, else Windows PowerShell.")}</span>
          </span>
          <input className="field !w-56" value={shell} placeholder="pwsh.exe" onChange={(e) => setShell(e.target.value)} onBlur={() => void setPreferences({ terminalShell: shell.trim() })} />
        </label>
        <div className="flex items-center gap-3 py-3">
          <span className="min-w-0 flex-1">
            <span className="block text-[13px]">{t("command_line_tool", "Command line tool")}</span>
            <span className="block text-xs text-muted">{tool?.onPath ? t("cli_on_path", "crok is on your PATH: run it from PowerShell or Windows Terminal.") : t("cli_not_on_path", "Add the bundled crok to your PATH to run it in PowerShell.")}</span>
            {toolMessage ? <span className="block text-xs text-muted">{toolMessage}</span> : null}
          </span>
          {!tool?.onPath && tool?.installed ? <button className="btn" onClick={() => void bridge().cliTool.install().then((r) => { setToolMessage(r.message); return bridge().cliTool.status().then(setTool); })}>{t("install", "Install")}</button> : null}
        </div>
        <div className="flex items-center gap-3 py-3">
          <span className="min-w-0 flex-1">
            <span className="block text-[13px]">{t("crok_home", "Crok folder")}</span>
            <span className="mono block truncate text-[11px] text-muted">{info?.crokHome}</span>
          </span>
          <button className="btn" onClick={() => info && void bridge().shell.openPath(info.crokHome)}>{t("open", "Open")}</button>
        </div>
      </Group>
      <Group title={t("software_update", "Software Update")}>
        <div className="flex items-center gap-3 py-3" data-testid="update-row" data-phase={update.kind}>
          <span className="min-w-0 flex-1">
            <span className="block text-[13px]">Crok Desktop {APP_VERSION}</span>
            <span className="block text-xs text-muted">{updateText(update)}</span>
          </span>
          {update.kind === "available" ? <button className="btn btn-primary" onClick={() => void installUpdate()}>{t("install_update", "Install {version}", { version: update.check.latest })}</button>
            : <button className="btn" disabled={update.kind === "checking" || update.kind === "downloading" || update.kind === "installing"} onClick={() => void checkForUpdates()}>{t("check_for_updates", "Check for Updates…")}</button>}
        </div>
      </Group>
    </>
  );
}

export function updateText(phase: ReturnType<typeof useAccounts.getState>["update"]): string {
  switch (phase.kind) {
    case "idle": return t("update_idle", "Check whether a newer Crok Desktop is available.");
    case "checking": return t("update_checking", "Checking for updates…");
    case "upToDate": return t("update_up_to_date", "Crok Desktop {version} is the latest version.", { version: APP_VERSION });
    case "available": return t("update_available", "Crok Desktop {latest} is available. You have {current}.", { latest: phase.check.latest, current: phase.check.current });
    case "downloading": return phase.fraction != null ? t("update_downloading_percent", "Downloading… {percent}%", { percent: Math.round(phase.fraction * 100) }) : t("update_downloading", "Downloading…");
    case "installing": return phase.message || t("update_installing", "Installing…");
    case "waitingToQuit": return t("update_waiting", "The update installs when Crok Desktop quits. Finish or stop running tasks, then quit.");
    case "failed": return phase.message;
    case "unavailable": return phase.message;
  }
}
