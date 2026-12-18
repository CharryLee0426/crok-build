// The side panel (macOS SidePanel): the project's files, its Git changes, a terminal, a browser and the
// side chat. It sits right of the conversation, resizable, and remembers its width.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import "@xterm/xterm/css/xterm.css";
import type { DirectoryEntry, GitBranches, GitFileStatus, GitStatus } from "@shared/ipc";
import { t } from "@shared/l10n";
import { renderMarkdown } from "../markdown/markdown";
import { askSideQuestion } from "../store/actions";
import { EMPTY,
  bridge, selectedProject, setBanner, setPreferences, showSidePanel, storeSet, useStore, type SidePanelTab,
} from "../store/store";
import { addPaths } from "./Composer";
import {
  ArrowLeftIcon, BranchIcon, ChatsIcon, ChevronDownIcon, ChevronRightIcon, CopyIcon, ExternalIcon, FileIcon, FolderIcon, GlobeIcon, LayersIcon,
  PaperclipIcon, RefreshIcon, SearchIcon, TerminalIcon, XIcon,
} from "./icons";
import { OverviewCard } from "./Overview";
import { ContextMenu, Empty, Spinner, useCopy, type MenuEntry } from "./ui";

const TABS: { id: SidePanelTab; title: () => string; icon: React.ReactNode }[] = [
  { id: "files", title: () => t("files", "Files"), icon: <FolderIcon size={14} /> },
  { id: "changes", title: () => t("files_changes", "Changes"), icon: <LayersIcon size={14} /> },
  { id: "terminal", title: () => t("terminal", "Terminal"), icon: <TerminalIcon size={14} /> },
  { id: "browser", title: () => t("browser", "Browser"), icon: <GlobeIcon size={14} /> },
  { id: "sideChat", title: () => t("side_chat", "Side chat"), icon: <ChatsIcon size={14} /> },
];

/** A Git step's name for its "… failed" banner; `run` keeps the English id for its spinner. */
function gitActionName(id: string): string {
  switch (id) {
    case "Commit": return t("commit", "Commit");
    case "Discard": return t("discard", "Discard");
    case "Pull": return t("git_pull", "Pull");
    case "Push": return t("git_push", "Push");
    case "Create branch": return t("git_create_branch", "Create branch");
    case "Checkout": return t("git_checkout", "Check out");
    case "Stage": return t("git_stage", "Stage");
    case "Unstage": return t("git_unstage", "Unstage");
    default: return id;
  }
}

export function SidePanel({ tab }: { tab: SidePanelTab }) {
  const width = useStore((s) => s.prefs.sidePanelWidth || 440);
  const project = useStore(selectedProject);
  return (
    <aside className="relative flex shrink-0 flex-col border-l border-line bg-sidebar" style={{ width }} data-testid="side-panel" data-tab={tab}>
      <ResizeHandle width={width} />
      <div className="flex items-center gap-0.5 overflow-hidden border-b border-line px-2 py-1.5" role="tablist">
        {TABS.map((entry) => (
          <button key={entry.id} role="tab" aria-selected={tab === entry.id} className={`flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-2 py-1 text-[12.5px] ${tab === entry.id ? "bg-hover font-medium" : "text-muted hover:bg-hover"}`}
            onClick={() => showSidePanel(entry.id)} data-testid={`side-tab-${entry.id}`} title={entry.title()}>
            {entry.icon}<span className="hidden xl:inline">{entry.title()}</span>
          </button>
        ))}
        <div className="flex-1" />
        <button className="icon-btn" title={t("close", "Close")} onClick={() => storeSet({ sidePanel: null })} data-testid="close-side-panel"><XIcon size={14} /></button>
      </div>
      <div className="relative min-h-0 flex-1">
        {!project && tab !== "browser" ? <Empty title={t("open_project_first", "Open a project first.")} /> : (
          tab === "files" ? <FilesTab root={project!.path} />
          : tab === "changes" ? <ChangesTab cwd={project!.path} />
          : tab === "terminal" ? <TerminalTab cwd={project!.path} />
          : tab === "browser" ? <BrowserTab />
          : tab === "sideChat" ? <SideChatTab />
          : <div className="relative h-full"><OverviewCard /></div>
        )}
      </div>
    </aside>
  );
}

function ResizeHandle({ width }: { width: number }) {
  const start = (event: React.MouseEvent) => {
    event.preventDefault();
    const x = event.clientX;
    let next = width;
    const move = (e: MouseEvent) => { next = Math.max(300, Math.min(window.innerWidth * 0.6, width + (x - e.clientX))); storeSet((s) => ({ prefs: { ...s.prefs, sidePanelWidth: next } })); };
    const up = () => { window.removeEventListener("mousemove", move); window.removeEventListener("mouseup", up); void setPreferences({ sidePanelWidth: Math.round(next) }); };
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", up);
  };
  return <div className="absolute -left-1 top-0 z-10 h-full w-2 cursor-col-resize" onMouseDown={start} aria-hidden />;
}

const separator = () => (useStore.getState().info?.platform === "win32" ? "\\" : "/");
const relative = (root: string, path: string) => path.startsWith(root) ? path.slice(root.length).replace(/^[\\/]+/, "") : path;

// ---- Files ----

function FilesTab({ root }: { root: string }) {
  const revision = useStore((s) => s.workspaceRevision);
  const [expanded, setExpanded] = useState<Set<string>>(new Set([root]));
  const [entries, setEntries] = useState<Record<string, DirectoryEntry[]>>({});
  const [selected, setSelected] = useState<string | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<string[] | null>(null);
  const [menu, setMenu] = useState<{ at: { x: number; y: number }; path: string; isDirectory: boolean } | null>(null);
  const [, copy] = useCopy();
  const load = useCallback(async (directory: string) => {
    const list = await bridge().fs.list(directory).catch(() => []);
    setEntries((e) => ({ ...e, [directory]: list }));
  }, []);
  useEffect(() => { for (const directory of expanded) void load(directory); }, [revision, root]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!query.trim()) { setResults(null); return; }
    const timer = setTimeout(() => { void bridge().fs.searchFiles(root, query.trim(), 80).then(setResults); }, 200);
    return () => clearTimeout(timer);
  }, [query, root]);
  useEffect(() => {
    if (!selected) { setPreview(null); return; }
    let live = true;
    void bridge().fs.readText(selected, 512 * 1024).then((text) => { if (live) setPreview(text); });
    return () => { live = false; };
  }, [selected, revision]);
  const toggle = (path: string) => {
    setExpanded((s) => { const n = new Set(s); if (n.has(path)) n.delete(path); else { n.add(path); void load(path); } return n; });
  };
  const menuEntries = (path: string, isDirectory: boolean): MenuEntry[] => [
    { id: "attach", label: t("files_attach", "Attach to prompt"), icon: <PaperclipIcon size={14} />, onSelect: () => void addPaths([path]) },
    { id: "open", label: t("open", "Open"), icon: <ExternalIcon size={14} />, onSelect: () => void bridge().shell.openPath(path) },
    { id: "reveal", label: t("show_in_explorer", "Show in File Explorer"), icon: <FolderIcon size={14} />, onSelect: () => bridge().shell.showInFolder(path) },
    { id: "copy", label: t("copy_path", "Copy Path"), icon: <CopyIcon size={14} />, separatorBefore: true, onSelect: () => copy(path) },
    { id: "copy-relative", label: t("copy_relative_path", "Copy Relative Path"), onSelect: () => copy(relative(root, path)) },
    ...(isDirectory ? [] : [{ id: "mention", label: t("mention_in_prompt", "Mention in prompt"), onSelect: () => storeSet((s) => ({ draft: `${s.draft}${s.draft && !s.draft.endsWith(" ") ? " " : ""}@${relative(root, path).replace(/\\/g, "/")} ` })) }]),
  ];
  const renderDirectory = (directory: string, depth: number): React.ReactNode => (entries[directory] ?? []).map((entry) => (
    <div key={entry.path}>
      <button className={`row-hover flex w-full items-center gap-1.5 py-[3px] pr-2 text-left text-[12.5px] ${selected === entry.path ? "bg-hover" : ""}`} style={{ paddingLeft: 8 + depth * 14 }}
        onClick={() => (entry.isDirectory ? toggle(entry.path) : setSelected(entry.path))}
        onDoubleClick={() => { if (!entry.isDirectory) void bridge().shell.openPath(entry.path); }}
        onContextMenu={(e) => { e.preventDefault(); setMenu({ at: { x: e.clientX, y: e.clientY }, path: entry.path, isDirectory: entry.isDirectory }); }}
        draggable onDragStart={(e) => e.dataTransfer.setData("text/plain", entry.path)} data-testid="file-row" data-name={entry.name}>
        {entry.isDirectory ? (expanded.has(entry.path) ? <ChevronDownIcon size={11} /> : <ChevronRightIcon size={11} />) : <span className="w-[11px]" />}
        {entry.isDirectory ? <FolderIcon size={13} className="text-muted" /> : <FileIcon size={13} className="text-muted" />}
        <span className="truncate">{entry.name}</span>
      </button>
      {entry.isDirectory && expanded.has(entry.path) ? renderDirectory(entry.path, depth + 1) : null}
    </div>
  ));
  return (
    <div className="flex h-full flex-col" data-testid="files-tab">
      <div className="flex items-center gap-1 p-2">
        <div className="relative flex-1">
          <SearchIcon size={13} className="absolute left-2 top-1/2 -translate-y-1/2 text-muted" />
          <input className="field w-full !pl-7" placeholder={t("files_search", "Find a file")} value={query} onChange={(e) => setQuery(e.target.value)} data-testid="files-search" />
        </div>
        <button className="icon-btn" title={t("refresh", "Refresh")} onClick={() => { for (const d of expanded) void load(d); }}><RefreshIcon size={14} /></button>
      </div>
      <div className={`min-h-0 overflow-y-auto ${selected ? "h-1/2" : "flex-1"}`}>
        {results ? (results.length ? results.map((path) => (
          <button key={path} className="row-hover flex w-full items-center gap-1.5 px-3 py-1 text-left text-[12.5px]" onClick={() => setSelected(path)} data-testid="file-result"
            onContextMenu={(e) => { e.preventDefault(); setMenu({ at: { x: e.clientX, y: e.clientY }, path, isDirectory: false }); }}>
            <FileIcon size={13} className="shrink-0 text-muted" /><span className="truncate">{relative(root, path)}</span>
          </button>
        )) : <div className="p-3 text-[12px] text-muted">{t("no_matches", "No matches")}</div>) : renderDirectory(root, 0)}
      </div>
      {selected ? (
        <div className="flex h-1/2 min-h-0 flex-col border-t border-line">
          <div className="flex items-center gap-1 px-2 py-1">
            <span className="min-w-0 flex-1 truncate text-[12px] font-medium" title={selected}>{relative(root, selected)}</span>
            <button className="icon-btn" title={t("files_attach", "Attach to prompt")} onClick={() => void addPaths([selected])}><PaperclipIcon size={13} /></button>
            <button className="icon-btn" title={t("open", "Open")} onClick={() => void bridge().shell.openPath(selected)}><ExternalIcon size={13} /></button>
            <button className="icon-btn" title={t("close", "Close")} onClick={() => setSelected(null)}><XIcon size={13} /></button>
          </div>
          <pre className="mono min-h-0 flex-1 select-text overflow-auto whitespace-pre px-3 pb-3 text-[11.5px]" data-testid="file-preview">{preview ?? t("file_preview_unavailable", "No preview: the file is binary or too large.")}</pre>
        </div>
      ) : null}
      {menu ? <ContextMenu at={menu.at} entries={menuEntries(menu.path, menu.isDirectory)} onClose={() => setMenu(null)} /> : null}
    </div>
  );
}

// ---- Changes ----

const statusLetter = (f: GitFileStatus) => (f.index === "?" ? "U" : f.index !== " " ? f.index : f.worktree);
const isStaged = (f: GitFileStatus) => f.index !== " " && f.index !== "?";

function ChangesTab({ cwd }: { cwd: string }) {
  const revision = useStore((s) => s.workspaceRevision);
  const running = useStore((s) => (s.state.selectedConversationID ? s.runs[s.state.selectedConversationID]?.isRunning ?? false : false));
  const [status, setStatus] = useState<GitStatus | null>(null);
  const [branches, setBranches] = useState<GitBranches | null>(null);
  const [selected, setSelected] = useState<GitFileStatus | null>(null);
  const [diff, setDiff] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [branchMenu, setBranchMenu] = useState(false);
  const [newBranch, setNewBranch] = useState("");
  const refresh = useCallback(async () => {
    const next = await bridge().git.status(cwd);
    setStatus(next);
    if (next.isRepository) setBranches(await bridge().git.branches(cwd));
  }, [cwd]);
  useEffect(() => { void refresh(); }, [refresh, revision, running]);
  useEffect(() => {
    if (!selected) { setDiff(""); return; }
    let live = true;
    void bridge().git.diff(cwd, selected.path, isStaged(selected) && selected.worktree === " ").then((text) => { if (live) setDiff(text); });
    return () => { live = false; };
  }, [selected, cwd, revision]);
  const run = async (label: string, work: () => Promise<{ code: number | null; stderr: string; stdout?: string }>, success?: string) => {
    setBusy(label);
    const result = await work();
    setBusy(null);
    if (result.code !== 0) setBanner(result.stderr.trim() || t("git_action_failed", "{action} failed", { action: gitActionName(label) }), "error");
    else if (success) setBanner(success, "success");
    storeSet((s) => ({ workspaceRevision: s.workspaceRevision + 1 }));
  };
  if (!status) return <div className="flex justify-center py-10"><Spinner /></div>;
  if (!status.isRepository) return <Empty title={t("changes_not_repo", "Not a Git repository")} detail={cwd} />;
  const staged = status.files.filter(isStaged);
  const commit = () => {
    if (!message.trim()) return;
    void run("Commit", () => bridge().git.commit(cwd, message.trim(), staged.length === 0), t("git_committed", "✓ Committed")).then(() => setMessage(""));
  };
  const discard = async (paths: string[]) => {
    const choice = await bridge().dialog.confirm(t("discard_confirm", "Discard changes?"), paths.length === 1 ? paths[0] : t("files_changed_count", "{count} changed files", { count: paths.length }), [t("discard", "Discard"), t("cancel", "Cancel")]);
    if (choice === 0) await run("Discard", () => bridge().git.discard(cwd, paths));
  };
  return (
    <div className="flex h-full flex-col" data-testid="changes-tab">
      <div className="relative flex items-center gap-1 border-b border-line px-2 py-1.5">
        <button className="btn !py-0.5 text-[12px]" onClick={() => setBranchMenu(!branchMenu)} data-testid="branch-picker"><BranchIcon size={13} />{status.branch ?? "HEAD"}<ChevronDownIcon size={11} /></button>
        {status.ahead || status.behind ? <span className="text-[11px] text-muted">↑{status.ahead} ↓{status.behind}</span> : null}
        <div className="flex-1" />
        <button className="btn !py-0.5 text-[12px]" disabled={!!busy} onClick={() => void run("Pull", () => bridge().git.run(cwd, ["pull", "--ff-only"]), t("git_pulled", "✓ Pulled"))}>{busy === "Pull" ? <Spinner size={11} /> : null}{t("git_pull", "Pull")}</button>
        <button className="btn !py-0.5 text-[12px]" disabled={!!busy} onClick={() => void run("Push", () => bridge().git.run(cwd, status.upstream ? ["push"] : ["push", "-u", "origin", status.branch ?? "HEAD"]), t("git_pushed", "✓ Pushed"))}>{busy === "Push" ? <Spinner size={11} /> : null}{t("git_push", "Push")}</button>
        <button className="icon-btn" title={t("refresh", "Refresh")} onClick={() => void refresh()}><RefreshIcon size={14} /></button>
        {branchMenu && branches ? (
          <div className="menu absolute left-2 top-full z-30 mt-1 max-h-80 w-72 overflow-y-auto">
            <div className="flex gap-1 p-1">
              <input autoFocus className="field flex-1 !py-0.5 text-[12px]" placeholder={t("new_branch", "New branch name")} value={newBranch} onChange={(e) => setNewBranch(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter" && newBranch.trim()) { setBranchMenu(false); void run("Create branch", () => bridge().git.checkout(cwd, newBranch.trim(), true), t("git_switched", "✓ Switched to {branch}", { branch: newBranch.trim() })); setNewBranch(""); } if (e.key === "Escape") setBranchMenu(false); }} />
            </div>
            {branches.local.map((b) => (
              <button key={b} className="menu-item w-full" onClick={() => { setBranchMenu(false); if (b !== branches.current) void run("Checkout", () => bridge().git.checkout(cwd, b), t("git_switched", "✓ Switched to {branch}", { branch: b })); }}>
                <span className="w-3">{b === branches.current ? "✓" : ""}</span><span className="truncate">{b}</span>
              </button>
            ))}
            {branches.remote.length ? <div className="px-2 pt-2 text-[11px] text-muted">{t("git_remote_branches", "Remote")}</div> : null}
            {branches.remote.map((b) => (
              <button key={b} className="menu-item w-full" onClick={() => { setBranchMenu(false); void run("Checkout", () => bridge().git.checkout(cwd, b.replace(/^[^/]+\//, "")), t("git_switched", "✓ Switched to {branch}", { branch: b.replace(/^[^/]+\//, "") })); }}>
                <span className="w-3" /><span className="truncate">{b}</span>
              </button>
            ))}
          </div>
        ) : null}
      </div>
      <div className={`min-h-0 overflow-y-auto ${selected ? "h-[40%]" : "flex-1"}`}>
        {!status.files.length ? <Empty title={t("overview_review_clean", "No changes")} /> : status.files.map((file) => (
          <div key={file.path} className={`row-hover group flex items-center gap-2 px-2 py-1 text-[12.5px] ${selected?.path === file.path ? "bg-hover" : ""}`} data-testid="change-row">
            <input type="checkbox" checked={isStaged(file)} title={isStaged(file) ? t("git_unstage", "Unstage") : t("git_stage", "Stage")} onChange={() => void run(isStaged(file) ? "Unstage" : "Stage", () => bridge().git.stage(cwd, [file.path], !isStaged(file)))} />
            <span className={`mono w-4 text-center text-[11px] ${statusLetter(file) === "D" ? "text-bad" : statusLetter(file) === "U" || statusLetter(file) === "A" ? "text-good" : "text-link"}`}>{statusLetter(file)}</span>
            <button className="min-w-0 flex-1 truncate text-left" onClick={() => setSelected(file)} title={file.path}>{file.path}</button>
            <button className="icon-btn opacity-0 group-hover:opacity-100" title={t("files_attach", "Attach to prompt")} onClick={() => void addPaths([`${cwd}${separator()}${file.path.replace(/\//g, separator())}`])}><PaperclipIcon size={12} /></button>
            <button className="icon-btn opacity-0 group-hover:opacity-100" title={t("discard", "Discard")} onClick={() => void discard([file.path])}><ArrowLeftIcon size={12} /></button>
          </div>
        ))}
      </div>
      {selected ? (
        <div className="flex min-h-0 flex-1 flex-col border-t border-line">
          <div className="flex items-center px-2 py-1"><span className="min-w-0 flex-1 truncate text-[12px] font-medium">{selected.path}</span><button className="icon-btn" onClick={() => setSelected(null)}><XIcon size={13} /></button></div>
          <pre className="diff mono min-h-0 flex-1 select-text overflow-auto px-2 pb-2 text-[11.5px]" data-testid="change-diff">{diff.split("\n").map((line, i) => (
            <div key={i} className={line.startsWith("+") && !line.startsWith("+++") ? "add" : line.startsWith("-") && !line.startsWith("---") ? "del" : line.startsWith("@@") ? "hunk" : ""}>{line || " "}</div>
          ))}</pre>
        </div>
      ) : null}
      <div className="border-t border-line p-2">
        <textarea className="field h-16 w-full resize-none text-[12.5px]" placeholder={staged.length ? t("commit_staged", "Commit message ({count} staged)", { count: staged.length }) : t("commit_all", "Commit message (all changes)")}
          value={message} onChange={(e) => setMessage(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && e.ctrlKey) commit(); }} data-testid="commit-message" />
        <div className="mt-1 flex gap-1">
          <button className="btn btn-primary flex-1" disabled={!message.trim() || !status.files.length || !!busy} onClick={commit} data-testid="commit-button">{busy === "Commit" ? <Spinner size={12} /> : null}{t("commit", "Commit")}</button>
          {status.files.length ? <button className="btn" onClick={() => void discard(status.files.map((f) => f.path))}>{t("discard_all", "Discard all")}</button> : null}
        </div>
      </div>
    </div>
  );
}

// ---- Terminal ----

interface TerminalSession { id: string; term: Terminal; fit: FitAddon; host: HTMLDivElement; exited: boolean }
const terminals = new Map<string, TerminalSession>();
let terminalListeners = false;

function terminalTheme() {
  const css = getComputedStyle(document.documentElement);
  const v = (name: string) => css.getPropertyValue(name).trim();
  return { background: v("--c-sidebar") || "#111", foreground: v("--c-ink") || "#eee", cursor: v("--c-accent") || "#888", selectionBackground: v("--c-hover") || "#444" };
}

function ensureListeners() {
  if (terminalListeners) return;
  terminalListeners = true;
  bridge().terminal.onData((id, data) => { for (const s of terminals.values()) if (s.id === id) s.term.write(data); });
  bridge().terminal.onExit((id, code) => {
    for (const s of terminals.values()) if (s.id === id) { s.exited = true; s.term.write(`\r\n\x1b[2m[Process exited with code ${code}. Press Enter to restart.]\x1b[0m\r\n`); }
  });
}

async function terminalFor(cwd: string): Promise<TerminalSession> {
  ensureListeners();
  const existing = terminals.get(cwd);
  if (existing) return existing;
  const host = document.createElement("div");
  host.style.height = "100%";
  host.style.width = "100%";
  const term = new Terminal({ fontFamily: "'Cascadia Code', 'Cascadia Mono', Consolas, monospace", fontSize: 12.5, cursorBlink: true, theme: terminalTheme(), allowProposedApi: false, scrollback: 5000 });
  const fit = new FitAddon();
  term.loadAddon(fit);
  const session: TerminalSession = { id: "", term, fit, host, exited: false };
  terminals.set(cwd, session);
  const start = async () => {
    const created = await bridge().terminal.create({ cwd, cols: term.cols || 80, rows: term.rows || 24 });
    session.id = created.id;
    session.exited = false;
  };
  term.onData((data) => {
    if (session.exited) { if (data === "\r") { term.clear(); void start(); } return; }
    if (session.id) bridge().terminal.write(session.id, data);
  });
  term.onResize(({ cols, rows }) => { if (session.id && !session.exited) bridge().terminal.resize(session.id, cols, rows); });
  term.attachCustomKeyEventHandler((event) => {
    // Ctrl+C copies a selection, as Windows Terminal does; otherwise it interrupts.
    if (event.type === "keydown" && event.ctrlKey && event.key.toLowerCase() === "c" && term.hasSelection()) { void navigator.clipboard.writeText(term.getSelection()); term.clearSelection(); return false; }
    if (event.type === "keydown" && event.ctrlKey && event.key.toLowerCase() === "v") { void navigator.clipboard.readText().then((text) => term.paste(text)); return false; }
    return true;
  });
  await start();
  return session;
}

function TerminalTab({ cwd }: { cwd: string }) {
  const container = useRef<HTMLDivElement>(null);
  const [session, setSession] = useState<TerminalSession | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    terminalFor(cwd).then((s) => { if (live) setSession(s); }, (e) => { if (live) setError(String(e?.message ?? e)); });
    return () => { live = false; };
  }, [cwd]);
  useEffect(() => {
    if (!session || !container.current) return;
    container.current.appendChild(session.host);
    if (!session.term.element) session.term.open(session.host);
    const fit = () => { try { session.fit.fit(); } catch { /* hidden */ } };
    requestAnimationFrame(fit);
    const observer = new ResizeObserver(fit);
    observer.observe(container.current);
    session.term.focus();
    const runLine = (event: Event) => {
      const line = (event as CustomEvent<string>).detail;
      if (session.id && !session.exited && line) bridge().terminal.write(session.id, line + "\r");
    };
    window.addEventListener("crok:terminal-run", runLine);
    return () => { observer.disconnect(); window.removeEventListener("crok:terminal-run", runLine); session.host.remove(); };
  }, [session]);
  const restart = () => {
    const s = terminals.get(cwd);
    if (s?.id) bridge().terminal.kill(s.id);
    s?.term.dispose();
    terminals.delete(cwd);
    setSession(null);
    void terminalFor(cwd).then(setSession);
  };
  return (
    <div className="flex h-full flex-col" data-testid="terminal-tab">
      <div className="flex items-center gap-1 px-2 py-1 text-[11.5px] text-muted">
        <span className="min-w-0 flex-1 truncate">{cwd}</span>
        <button className="icon-btn" title={t("terminal_restart_shell", "Restart the shell")} onClick={restart}><RefreshIcon size={13} /></button>
      </div>
      {error ? <div className="p-3 text-[12px] text-bad">{error}</div> : null}
      <div ref={container} className="min-h-0 flex-1 px-2 pb-2" data-testid="terminal-host" />
    </div>
  );
}

// ---- Browser ----

type WebviewElement = HTMLElement & { src: string; reload(): void; goBack(): void; goForward(): void; canGoBack(): boolean; canGoForward(): boolean; getURL(): string; stop(): void };

export function browserURL(input: string): string {
  const text = input.trim();
  if (!text) return "about:blank";
  if (/^(https?|file|about):/i.test(text)) return text;
  if (/^localhost(:\d+)?(\/|$)/i.test(text) || /^\d{1,3}(\.\d{1,3}){3}(:\d+)?(\/|$)/.test(text)) return `http://${text}`;
  if (/^[^\s]+\.[a-z]{2,}(\/|:|$)/i.test(text)) return `https://${text}`;
  return `https://www.google.com/search?q=${encodeURIComponent(text)}`;
}

function BrowserTab() {
  const requested = useStore((s) => s.browserAddress);
  const home = useStore((s) => s.prefs.browserHome || "https://www.google.com");
  const view = useRef<WebviewElement | null>(null);
  const [address, setAddress] = useState(requested ?? home);
  const [current, setCurrent] = useState(browserURL(requested ?? home));
  const [loading, setLoading] = useState(false);
  const [nav, setNav] = useState({ back: false, forward: false });
  useEffect(() => { if (requested) { const url = browserURL(requested); setCurrent(url); setAddress(url); storeSet({ browserAddress: null }); } }, [requested]);
  useEffect(() => {
    const element = view.current;
    if (!element) return;
    const update = () => {
      try { setAddress(element.getURL()); setNav({ back: element.canGoBack(), forward: element.canGoForward() }); } catch { /* not attached yet */ }
    };
    const start = () => setLoading(true);
    const stop = () => { setLoading(false); update(); };
    element.addEventListener("did-start-loading", start);
    element.addEventListener("did-stop-loading", stop);
    element.addEventListener("did-navigate", update);
    element.addEventListener("did-navigate-in-page", update);
    return () => {
      element.removeEventListener("did-start-loading", start);
      element.removeEventListener("did-stop-loading", stop);
      element.removeEventListener("did-navigate", update);
      element.removeEventListener("did-navigate-in-page", update);
    };
  }, []);
  const go = () => { const url = browserURL(address); setCurrent(url); if (view.current) view.current.src = url; };
  return (
    <div className="flex h-full flex-col" data-testid="browser-tab">
      <div className="flex items-center gap-1 border-b border-line px-2 py-1.5">
        <button className="icon-btn" disabled={!nav.back} onClick={() => view.current?.goBack()} title={t("back", "Back")}><ArrowLeftIcon size={14} /></button>
        <button className="icon-btn" disabled={!nav.forward} onClick={() => view.current?.goForward()} title={t("forward", "Forward")}><ArrowLeftIcon size={14} className="rotate-180" /></button>
        <button className="icon-btn" onClick={() => (loading ? view.current?.stop() : view.current?.reload())} title={loading ? t("stop", "Stop") : t("reload", "Reload")}>{loading ? <XIcon size={14} /> : <RefreshIcon size={14} />}</button>
        <input className="field flex-1 !py-1 text-[12.5px]" value={address} onChange={(e) => setAddress(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") go(); }} onFocus={(e) => e.currentTarget.select()} spellCheck={false} data-testid="browser-address" />
        <button className="icon-btn" onClick={() => void bridge().shell.openExternal(address)} title={t("open_in_browser", "Open in your browser")}><ExternalIcon size={14} /></button>
      </div>
      {/* eslint-disable-next-line react/no-unknown-property */}
      <webview ref={view as unknown as React.Ref<HTMLElement>} src={current} className="min-h-0 flex-1" partition="persist:crok-browser" data-testid="browser-view" />
    </div>
  );
}

// ---- Side chat ----

function SideChatTab() {
  const id = useStore((s) => s.state.selectedConversationID);
  const entries = useStore((s) => (id ? s.sideChats[id] : undefined)) ?? EMPTY;
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => { list.current?.scrollTo({ top: list.current.scrollHeight }); }, [entries.length]);
  useEffect(() => {
    const focus = () => input.current?.focus();
    window.addEventListener("crok:focus-side-chat", focus);
    return () => window.removeEventListener("crok:focus-side-chat", focus);
  }, []);
  const pending = useMemo(() => entries.length > 0 && entries[entries.length - 1].role === "question", [entries]);
  const ask = async () => {
    if (!text.trim() || busy) return;
    const question = text;
    setText("");
    setBusy(true);
    await askSideQuestion(question);
    setBusy(false);
  };
  if (!id) return <Empty title={t("side_chat_needs_task", "Open a task to ask a side question about it.")} />;
  return (
    <div className="flex h-full flex-col" data-testid="side-chat">
      <div ref={list} className="min-h-0 flex-1 overflow-y-auto p-3">
        {!entries.length ? <Empty title={t("side_chat_intro_title", "Ask on the side")} detail={t("side_chat_detail", "Questions here see the task's conversation but don't interrupt it or join it (/btw).")} /> : entries.map((entry) => (
          <div key={entry.id} className={`mb-3 ${entry.role === "question" ? "flex justify-end" : ""}`} data-testid={`side-chat-${entry.role}`}>
            {entry.role === "question" ? <div className="max-w-[85%] select-text whitespace-pre-wrap rounded-xl bg-hover px-3 py-2 text-[13px]">{entry.text}</div>
              : entry.role === "failure" ? <div className="select-text text-[12.5px] text-bad">{entry.text}</div>
              : <div className="md select-text text-[13px]">{renderMarkdown(entry.text)}</div>}
          </div>
        ))}
        {pending ? <div className="flex items-center gap-2 text-[12px] text-muted"><Spinner size={12} />{t("side_chat_thinking", "Thinking…")}</div> : null}
      </div>
      <div className="border-t border-line p-2">
        <textarea ref={input} className="field h-16 w-full resize-none text-[13px]" placeholder={t("side_chat_placeholder", "Ask a side question…")} value={text} onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void ask(); } }} data-testid="side-chat-input" />
      </div>
    </div>
  );
}
