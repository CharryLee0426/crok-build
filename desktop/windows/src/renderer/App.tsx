// The main window: the sidebar of projects and tasks, the conversation with its composer, the side
// panel (files, changes, side chat, terminal, browser) and every sheet over them — the macOS
// ContentView. The theme's palette is applied here as CSS variables, and menu shortcuts land here.
import { useEffect, useLayoutEffect, useState } from "react";
import { menuActionFor } from "@shared/shortcuts";
import type { MenuAction } from "@shared/shortcuts";
import { onLanguageChange, t } from "@shared/l10n";
import { isDarkTheme, paletteVariables, parseTheme, resolvePalette } from "@shared/themes";
import { projectName, REMOTE_PROJECT_ID } from "@shared/state";
import { installRemoteReceiver, startRemoteHostLoop, useRemote } from "./store/remote";
import { nextInbox } from "./store/inbox";
import {
  addProject, bridge, cancel, newTask, openSheet, selectedProject, selectedTask, setBanner, setSessionMetaProvider, setSessionOption,
  setSettingsReceiver, showSidePanel, storeSet, useStore,
} from "./store/store";
import { checkForUpdates, executeCommand, refreshAccounts, remoteStatus, syncSharedSettings, useAccounts } from "./store/actions";
import { applyRemoteSettings, permissionSessionMeta, reloadComposerPreferences } from "./store/composer";
import { Sidebar } from "./components/Sidebar";
import { Conversation } from "./components/Conversation";
import { SidePanel } from "./components/SidePanel";
import { CommandPalette } from "./components/CommandPalette";
import { Settings } from "./components/Settings";
import { Sheets } from "./components/Sheets";
import { FeaturePanelView } from "./components/FeaturePanelView";
import { OverviewCard } from "./components/Overview";
import { FolderIcon, LayersIcon, PanelRightIcon, SidebarIcon, XIcon, InfoIcon } from "./components/icons";

export function App() {
  const ready = useStore((s) => s.ready);
  const theme = useStore((s) => s.prefs.theme);
  const systemIsDark = useStore((s) => s.systemIsDark);
  const unread = useStore((s) => s.unread.length);
  const [, rerender] = useState(0);

  // The palette as CSS variables, and the title bar's window buttons in matching colours.
  useLayoutEffect(() => {
    const id = parseTheme(theme) ?? "auto";
    const palette = resolvePalette(id, systemIsDark);
    const root = document.documentElement;
    for (const [name, value] of Object.entries(paletteVariables(palette))) root.style.setProperty(name, value);
    root.classList.toggle("dark", isDarkTheme(id, systemIsDark));
    root.dataset.theme = id;
    window.crok?.app.setTitleBar({ color: palette.sidebar, symbolColor: palette.ink });
  }, [theme, systemIsDark]);

  useEffect(() => onLanguageChange(() => rerender((n) => n + 1)), []);
  // Accounts, remote control and the remote host once the state has loaded.
  useEffect(() => {
    if (!ready) return;
    installRemoteReceiver();
    setSessionMetaProvider(permissionSessionMeta);
    setSettingsReceiver(applyRemoteSettings);
    void reloadComposerPreferences();
    void syncSharedSettings();
    void refreshAccounts();
    void remoteStatus().then(() => startRemoteHostLoop(() => useAccounts.getState().remote.signedIn && useAccounts.getState().remote.enabled));
  }, [ready]);
  useEffect(() => { window.crok?.app.setBadge(unread); }, [unread]);

  useEffect(() => {
    if (!window.crok) return;
    const offMenu = bridge().app.onMenu((action) => runMenuAction(action));
    const offTab = bridge().app.onBrowserTab((url) => { storeSet({ browserAddress: url }); showSidePanel("browser"); });
    // The menu's shortcuts, handled here first: a key the page handles (the prompt's Ctrl+J, the
    // terminal's Ctrl+K) never reaches the menu, and the menu then sees no key the page took.
    const keys = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || !(event.ctrlKey || event.metaKey)) return;
      const action = menuActionFor(event);
      if (!action || action.startsWith("zoom")) return;
      event.preventDefault();
      runMenuAction(action);
    };
    window.addEventListener("keydown", keys);
    return () => { offMenu(); offTab(); window.removeEventListener("keydown", keys); };
  }, []);

  if (!ready) {
    return <div className="flex h-full items-center justify-center text-muted" data-testid="loading">{t("loading", "Loading…")}</div>;
  }
  return <MainWindow />;
}

export function runMenuAction(action: MenuAction): void {
  const s = useStore.getState();
  switch (action) {
    case "new-task": newTask(); break;
    case "next-inbox": nextInbox(); break;
    case "open-project": void addProject(); break;
    case "search-tasks": storeSet({ palette: "tasks" }); break;
    case "command-palette": storeSet({ palette: "commands" }); break;
    case "toggle-sidebar": storeSet({ showSidebar: !s.showSidebar }); break;
    case "settings": storeSet({ settingsOpen: true, settingsTab: "general" }); break;
    case "keyboard-shortcuts": openSheet({ kind: "shortcuts" }); break;
    case "quit": executeCommand("exit"); break;
    case "plan-mode": {
      const run = s.state.selectedConversationID ? s.runs[s.state.selectedConversationID] : s.catalog;
      setSessionOption("mode", run?.modeID === "plan" ? "default" : "plan");
      break;
    }
    case "stop-turn": cancel(); break;
    case "toggle-overview": storeSet({ showOverview: !s.showOverview }); break;
    case "toggle-side-panel": storeSet({ sidePanel: s.sidePanel ? null : "files" }); break;
    case "terminal": storeSet({ sidePanel: s.sidePanel === "terminal" ? null : "terminal" }); break;
    case "browser": storeSet({ sidePanel: s.sidePanel === "browser" ? null : "browser" }); break;
    case "git-graph": executeCommand("git-graph"); break;
    case "attach": window.dispatchEvent(new CustomEvent("crok:attach")); break;
    case "release-notes": openSheet({ kind: "releaseNotes" }); break;
    case "docs": executeCommand("docs"); break;
    case "check-updates": openSheet({ kind: "update" }); void checkForUpdates(); break;
    case "about": openSheet({ kind: "about" }); break;
    case "find": openSheet({ kind: "find" }); break;
    case "doctor": openSheet({ kind: "doctor" }); break;
    case "feedback": openSheet({ kind: "feedback" }); break;
    case "usage": openSheet({ kind: "usage" }); break;
    case "resume": openSheet({ kind: "resume" }); break;
    case "tutorial": openSheet({ kind: "tutorial" }); break;
    case "zoom-in": case "zoom-out": case "zoom-reset": break; // handled by the menu's roles
  }
}

function MainWindow() {
  const showSidebar = useStore((s) => s.showSidebar && !s.minimalMode);
  const sidePanel = useStore((s) => s.sidePanel);
  const minimal = useStore((s) => s.minimalMode);
  const palette = useStore((s) => s.palette);
  const settingsOpen = useStore((s) => s.settingsOpen);
  const featurePanel = useStore((s) => s.featurePanel);
  const sidebarWidth = useStore((s) => s.prefs.sidebarWidth);
  const showOverview = useStore((s) => s.showOverview);
  return (
    <div className="flex h-full w-full overflow-hidden bg-canvas text-ink" data-testid="main-window">
      {showSidebar ? <Sidebar width={sidebarWidth || 264} /> : null}
      <div className="flex min-w-0 flex-1 flex-col">
        <TitleBar minimal={minimal} />
        <BannerRow />
        <div className="relative flex min-h-0 flex-1">
          <div className="relative flex min-w-0 flex-1 flex-col">
            <Conversation />
            {showOverview && !minimal ? <OverviewCard /> : null}
          </div>
          {sidePanel && !minimal ? <SidePanel tab={sidePanel} /> : null}
        </div>
      </div>
      {palette ? <CommandPalette mode={palette} /> : null}
      {settingsOpen ? <Settings /> : null}
      {featurePanel ? <FeaturePanelView /> : null}
      <Sheets />
    </div>
  );
}

function TitleBar({ minimal }: { minimal: boolean }) {
  const task = useStore(selectedTask);
  const project = useStore(selectedProject);
  const showSidebar = useStore((s) => s.showSidebar);
  const sidePanel = useStore((s) => s.sidePanel);
  const showOverview = useStore((s) => s.showOverview);
  const isWindows = useStore((s) => s.info?.platform === "win32");
  const remoteTarget = useRemote((r) => (task ? null : r.newTask));
  const title = task?.title ?? t("new_task_row", "New task");
  const subtitle = task?.remote ? `${task.remote.computer} · ${projectName(task.remote.cwd)}` : remoteTarget ? `${remoteTarget.computer} · ${projectName(remoteTarget.path)}` : project && project.id !== REMOTE_PROJECT_ID ? projectName(project.path) : t("your_workspace", "Your workspace");
  return (
    <div className="titlebar flex shrink-0 items-center gap-1 border-b border-line bg-canvas pl-2" style={{ paddingRight: isWindows ? 140 : 8 }} data-testid="titlebar">
      {!minimal ? (
        <button className="icon-btn" aria-pressed={showSidebar} title={t("toggle_sidebar", "Show or hide the sidebar · Ctrl+B")} onClick={() => storeSet({ showSidebar: !showSidebar })} data-testid="toggle-sidebar">
          <SidebarIcon size={17} />
        </button>
      ) : null}
      <div className="flex min-w-0 flex-1 items-baseline gap-2 px-2">
        <span className="truncate text-[13px] font-semibold" data-testid="window-title">{title}</span>
        <span className="truncate text-xs text-muted" data-testid="window-subtitle">{subtitle}</span>
      </div>
      {project && project.id !== REMOTE_PROJECT_ID && !minimal ? (
        <>
          <button className="icon-btn" title={t("reveal_named_in_explorer", "Show {name} in File Explorer", { name: projectName(project.path) })} onClick={() => void bridge().shell.openPath(project.path)}>
            <FolderIcon size={17} />
          </button>
          <button className="icon-btn" aria-pressed={showOverview} title={showOverview ? t("overview_hide_windows", "Hide overview · Ctrl+Alt+O") : t("overview_show_windows", "Show overview · Ctrl+Alt+O")} onClick={() => storeSet({ showOverview: !showOverview })} data-testid="toggle-overview">
            <LayersIcon size={17} />
          </button>
          <button className="icon-btn" aria-pressed={sidePanel !== null} title={sidePanel ? t("side_panel_hide_windows", "Hide side panel · Ctrl+J") : t("side_panel_show_windows", "Show files, side chat, terminal, and browser · Ctrl+J")} onClick={() => storeSet({ sidePanel: sidePanel ? null : "files" })} data-testid="toggle-side-panel">
            <PanelRightIcon size={17} />
          </button>
        </>
      ) : null}
    </div>
  );
}

/** The banner over the conversation: it goes by itself five seconds after it was shown, unless the pointer rests on it. */
function BannerRow() {
  const banner = useStore((s) => s.banner);
  const [hovered, setHovered] = useState(false);
  useEffect(() => {
    if (!banner || hovered) return;
    const timer = setTimeout(() => { if (useStore.getState().banner === banner) setBanner(null); }, 5000);
    return () => clearTimeout(timer);
  }, [banner, hovered]);
  if (!banner) return null;
  const tone = banner.tone === "error" ? "text-bad" : banner.tone === "success" ? "text-good" : "text-ink";
  return (
    <div className={`flex items-start gap-2.5 border-b border-line bg-hover/70 px-6 py-2.5 text-[13px] ${tone}`} onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)} role="status" data-testid="banner">
      <InfoIcon size={16} className="mt-0.5 shrink-0" />
      <span className="selectable min-w-0 flex-1 whitespace-pre-wrap">{banner.text}</span>
      <button className="icon-btn !h-6 !w-6" onClick={() => setBanner(null)} aria-label={t("dismiss", "Dismiss")}><XIcon size={14} /></button>
    </div>
  );
}
