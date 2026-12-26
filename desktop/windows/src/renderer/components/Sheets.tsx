// Every modal sheet of the window (macOS DesktopFeatures' sheets and windows): resume, usage, rewind,
// doctor, release notes, Git graph, dashboard, history, find, jump, queue, tutorial and the rest.
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { classify, DASHBOARD_GROUPS, groupTitle, previewText, type DashboardGroup } from "@shared/dashboard";
import {
  DOCTOR_FIXES, fixCommand, microphoneCheck, notificationsCheck, parseDoctorReport, parseDoctorRequest, reportSummary, runtimeCheck, signInCheck,
  type DesktopCheck, type DoctorFix, type DoctorReport,
} from "@shared/doctor";
import { graphWidth, layoutGraph, laneColor } from "@shared/git-graph";
import type { GitCommit } from "@shared/ipc";
import { displayAgentName } from "@shared/agents";
import { t } from "@shared/l10n";
import type { MemoryNoteMode } from "@shared/memory-notes";
import { REWIND_MODES, previewSummary, rewindModeTitle, type RewindMode, type RewindPoint, type RewindPreview } from "@shared/rewind";
import { failureReason, finalAnswer, orderSubagents, subagentIsRunning, subagentMetrics, type SubagentState } from "@shared/session";
import { subagentRows } from "@shared/features";
import { SHORTCUT_GROUPS } from "@shared/shortcuts";
import { projectName } from "@shared/state";
import { THEME_IDS, themeName, themeSummary, parseTheme, type ThemeID } from "@shared/themes";
import type { Message } from "@shared/transcript";
import { TUTORIAL_TOPICS, windowsKeys } from "@shared/tutorial";
import {
  autoCompactLine, contextStats, contextSummary, contextWindow, copyText, percentOfWindow, sessionInfoRows, showsCompactTip, tokensBig, USAGE_TABS, usageText,
  type SessionInfo, type SessionUsageSummary, type UsageTab,
} from "@shared/usage";
import { renderMarkdown } from "../markdown/markdown";
import {
  applyTheme, canEnhanceMemoryNote, checkForUpdates, executeCommand, installUpdate, invokeFeature, killBackgroundTask, listBackgroundTasks, listSessions, loadRewindPoints,
  loadSessionInfo, loadUsage, memoryNoteMode, previewRewind, promptHistory, quitForUpdate, refreshAccounts, resumeSession, rewind, rewriteMemoryNote,
  saveMemoryNote, sendFeedback, syncHistory, useAccounts, type BackgroundTask, type HarnessSessionRow,
} from "../store/actions";
import { EMPTY,
  APP_VERSION, bridge, ensureTranscript, errorText, interject, openSheet, projectOf, removeQueued, renameTask, selectedProject, selectedTask,
  selectTask, setBanner, setDraft, setPreferences, showSidePanel, taskByID, updateRun, useStore, type Sheet,
} from "../store/store";
import { CheckIcon, CopyIcon, ExternalIcon, RefreshIcon, TrashIcon, WarningIcon } from "./icons";
import { updateText } from "./Settings";
import { TraceSheet } from "./TraceSheet";
import { Empty, Kbd, Sheet as SheetFrame, Spinner, Toggle, useCopy, useListNavigation } from "./ui";

const close = () => openSheet(null);

export function Sheets() {
  const sheet = useStore((s) => s.sheet);
  if (!sheet) return null;
  return <SheetView sheet={sheet} />;
}

function SheetView({ sheet }: { sheet: Sheet }) {
  switch (sheet.kind) {
    case "resume": return <ResumeSheet />;
    case "usage": return <UsageSheet initialTab={sheet.tab ?? "usage"} />;
    case "shortcuts": return <ShortcutsSheet />;
    case "rename": return <RenameSheet id={sheet.id} />;
    case "rewind": return <RewindSheet />;
    case "text": return <TextSheet title={sheet.title} text={sheet.text} markdown={sheet.markdown} />;
    case "tasks": return <TasksSheet />;
    case "doctor": return <DoctorSheet args={sheet.args ?? ""} />;
    case "feedback": return <FeedbackSheet initial={sheet.text ?? ""} />;
    case "releaseNotes": return <ReleaseNotesSheet />;
    case "about": return <AboutSheet />;
    case "update": return <UpdateSheet />;
    case "theme": return <ThemeSheet />;
    case "history": return <HistorySheet />;
    case "find": return <FindSheet initial={sheet.query ?? ""} />;
    case "jump": return <JumpSheet />;
    case "editPrompt": return <EditPromptSheet />;
    case "queue": return <QueueSheet />;
    case "tutorial": return <TutorialSheet />;
    case "gitGraph": return <GitGraphSheet />;
    case "dashboard": return <DashboardSheet />;
    case "remember": return <RememberSheet initial={sheet.text ?? ""} />;
    case "trace": return <TraceSheet />;
    case "subagentAnswer": return <SubagentAnswerSheet subagentID={sheet.id} />;
  }
}

// ---- Shared pieces ----

function useLoad<T>(load: () => Promise<T>, deps: unknown[] = []): { value: T | null; error: string | null; loading: boolean; reload: () => void } {
  const [state, setState] = useState<{ value: T | null; error: string | null; loading: boolean }>({ value: null, error: null, loading: true });
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let live = true;
    setState((s) => ({ ...s, loading: true, error: null }));
    load().then(
      (value) => { if (live) setState({ value, error: null, loading: false }); },
      (error) => { if (live) setState({ value: null, error: errorText(error), loading: false }); },
    );
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revision, ...deps]);
  return { ...state, reload: () => setRevision((r) => r + 1) };
}

function Loading({ text = t("loading", "Loading…") }: { text?: string }) {
  return <div className="flex items-center justify-center gap-2 py-10 text-[13px] text-muted"><Spinner /> {text}</div>;
}

function ErrorBox({ text, retry }: { text: string; retry?: () => void }) {
  return (
    <div className="card flex items-start gap-2 p-3 text-[13px]" data-testid="sheet-error">
      <WarningIcon size={16} className="mt-0.5 shrink-0 text-bad" />
      <div className="min-w-0 flex-1 select-text whitespace-pre-wrap break-words">{text}</div>
      {retry ? <button className="btn" onClick={retry}>{t("retry", "Retry")}</button> : null}
    </div>
  );
}

function Section({ title, children, right }: { title: ReactNode; children: ReactNode; right?: ReactNode }) {
  return (
    <section className="mb-4">
      <div className="mb-1.5 flex items-center gap-2"><h3 className="flex-1 text-[12px] font-semibold uppercase tracking-wide text-muted">{title}</h3>{right}</div>
      {children}
    </section>
  );
}

function Rows({ rows }: { rows: { label: string; value: string; note?: string; monospaced?: boolean }[] }) {
  return (
    <div className="card divide-y divide-line">
      {rows.map((row) => (
        <div key={row.label} className="flex gap-3 px-3 py-2 text-[13px]">
          <div className="w-40 shrink-0 text-muted">{row.label}</div>
          <div className={`min-w-0 flex-1 select-text break-words ${row.monospaced ? "mono text-[12px]" : ""}`}>
            {row.value}{row.note ? <div className="text-[12px] text-muted">{row.note}</div> : null}
          </div>
        </div>
      ))}
    </div>
  );
}

function relativeTime(ms: number | null | undefined): string {
  if (!ms) return "";
  const seconds = Math.max(0, Math.round((Date.now() - ms) / 1000));
  if (seconds < 60) return t("just_now", "just now");
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours}h`;
  return new Date(ms).toLocaleDateString();
}

function scrollTo(messageID: string) {
  close();
  requestAnimationFrame(() => window.dispatchEvent(new CustomEvent("crok:scroll-to", { detail: messageID })));
}

function SearchField({ value, onChange, placeholder, onKeyDown, testID }: { value: string; onChange: (v: string) => void; placeholder: string; onKeyDown?: (e: React.KeyboardEvent) => void; testID?: string }) {
  return <input autoFocus className="field mb-3 w-full" value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} onKeyDown={onKeyDown} data-testid={testID} spellCheck={false} />;
}

// ---- Resume ----

function ResumeSheet() {
  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  const [rows, setRows] = useState<HarnessSessionRow[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  useEffect(() => { const timer = setTimeout(() => setDebounced(query), 250); return () => clearTimeout(timer); }, [query]);
  useEffect(() => {
    let live = true;
    setLoading(true); setError(null);
    listSessions(null, debounced).then(
      (page) => { if (live) { setRows(page.rows); setCursor(page.nextCursor); setLoading(false); } },
      (e) => { if (live) { setError(errorText(e)); setLoading(false); } },
    );
    return () => { live = false; };
  }, [debounced]);
  const more = async () => {
    if (!cursor) return;
    setLoading(true);
    try { const page = await listSessions(cursor); setRows((r) => [...r, ...page.rows]); setCursor(page.nextCursor); }
    catch (e) { setError(errorText(e)); }
    setLoading(false);
  };
  const open = (row: HarnessSessionRow) => { close(); void resumeSession(row); };
  const nav = useListNavigation(rows, open);
  const importAll = async () => {
    setImporting(true);
    try { const added = await syncHistory(); setBanner(added === 1 ? t("resume_import_added_one", "✓ Added 1 session to the sidebar") : added ? t("resume_import_added", "✓ Added {count} sessions to the sidebar", { count: added }) : t("resume_import_none", "Every session is already in the sidebar."), "success"); }
    catch (e) { setBanner(errorText(e), "error"); }
    setImporting(false);
  };
  return (
    <SheetFrame title={t("resume_title", "Resume a session")} onClose={close} width={640} testID="resume-sheet"
      footer={<><button className="btn" onClick={importAll} disabled={importing}>{importing ? <Spinner /> : null}{t("resume_import_all", "Add all to sidebar")}</button><div className="flex-1" /><button className="btn" onClick={close}>{t("cancel", "Cancel")}</button></>}>
      <SearchField value={query} onChange={setQuery} placeholder={t("resume_search", "Search sessions in this project")} onKeyDown={nav.onKeyDown} testID="resume-search" />
      {error ? <ErrorBox text={error} /> : null}
      {!error && !loading && rows.length === 0 ? <Empty title={t("resume_empty", "No saved sessions")} detail={selectedProject()?.path} /> : null}
      <div className="flex flex-col gap-1">
        {rows.map((row, index) => (
          <button key={row.id} className={`row-hover flex flex-col items-start rounded-md px-3 py-2 text-left ${index === nav.index ? "bg-hover" : ""}`}
            onMouseEnter={() => nav.setIndex(index)} onClick={() => open(row)} data-testid="resume-row">
            <div className="flex w-full items-center gap-2">
              <span className="min-w-0 flex-1 truncate text-[13px] font-medium">{row.title}</span>
              <span className="shrink-0 text-[11px] text-muted">{relativeTime(row.updatedAt)}</span>
            </div>
            <div className="flex w-full gap-2 text-[11.5px] text-muted">
              {row.messageCount !== undefined ? <span>{row.messageCount} messages</span> : null}
              {row.branch ? <span>· {row.branch}</span> : null}
              {row.modelID ? <span>· {row.modelID}</span> : null}
            </div>
            {row.summary ? <div className="line-clamp-2 text-[12px] text-muted">{row.summary}</div> : null}
          </button>
        ))}
      </div>
      {loading ? <Loading /> : cursor ? <div className="mt-2 flex justify-center"><button className="btn" onClick={more}>{t("load_more", "Load more")}</button></div> : null}
    </SheetFrame>
  );
}

// ---- Usage, context and session info ----

function UsageSheet({ initialTab }: { initialTab: UsageTab }) {
  const [tab, setTab] = useState<UsageTab>(initialTab);
  const info = useLoad<SessionInfo>(loadSessionInfo);
  const usage = useLoad<SessionUsageSummary>(loadUsage);
  const statuses = useAccounts((s) => s.statuses);
  const harness = useStore((s) => s.harness);
  const [copied, copy] = useCopy();
  useEffect(() => { void refreshAccounts(); }, []);
  const task = selectedTask();
  const connected = Object.entries(statuses).filter(([, s]) => s?.state === "connected");
  const auth = connected.length ? { method: connected.map(([id]) => id).join(", "), note: connected[0][1]?.identity } : { method: t("session_not_signed_in", "Not signed in") };
  const rows = info.value ? sessionInfoRows(info.value, task?.title ?? null, harness?.version ?? null, auth) : [];
  return (
    <SheetFrame title={t("usage_title", "Usage")} onClose={close} width={680} testID="usage-sheet">
      <div className="mb-3 flex gap-1 rounded-lg bg-hover p-1" role="tablist">
        {USAGE_TABS.map((entry) => (
          <button key={entry.id} role="tab" aria-selected={tab === entry.id} className={`flex-1 rounded-md px-3 py-1 text-[13px] ${tab === entry.id ? "bg-surface font-medium shadow-sm" : "text-muted"}`} onClick={() => setTab(entry.id)} data-testid={`usage-tab-${entry.id}`}>{entry.title()}</button>
        ))}
      </div>
      {tab === "context" ? (
        info.loading ? <Loading /> : info.error ? <ErrorBox text={info.error} retry={info.reload} /> : info.value ? <ContextView info={info.value} /> : null
      ) : tab === "usage" ? (
        usage.loading ? <Loading /> : usage.error ? <ErrorBox text={usage.error} retry={usage.reload} /> : usage.value ? (
          <div data-testid="usage-summary">
            {usage.value.emptyMessage ? <div className="card p-3 text-[13px] text-muted">{usage.value.emptyMessage}</div> : (
              <>
                <Section title={t("usage_since_start", "Since the session started")} right={<button className="icon-btn" title={t("copy", "Copy")} onClick={() => copy(usageText(usage.value!))}>{copied ? <CheckIcon size={14} /> : <CopyIcon size={14} />}</button>}>
                  <Rows rows={usage.value.rows} />
                </Section>
                {usage.value.models.length ? <Section title={t("usage_by_model", "By model")}><Rows rows={usage.value.models} /></Section> : null}
                {usage.value.incomplete ? <div className="text-[12px] text-muted">{t("usage_incomplete", "Usage is incomplete and may under-count.")}</div> : null}
              </>
            )}
          </div>
        ) : null
      ) : (
        info.loading ? <Loading /> : info.error ? <ErrorBox text={info.error} retry={info.reload} /> : (
          <Section title={t("session_title", "Session")} right={<button className="icon-btn" title={t("copy", "Copy")} onClick={() => copy(copyText(rows))}>{copied ? <CheckIcon size={14} /> : <CopyIcon size={14} />}</button>}>
            <Rows rows={rows} />
          </Section>
        )
      )}
    </SheetFrame>
  );
}

function ContextView({ info }: { info: SessionInfo }) {
  const c = info.context;
  const window = contextWindow(c);
  const compact = autoCompactLine(c);
  const total = Math.max(1, c.total);
  const bars = [
    { label: t("context_system_prompt", "System prompt"), tokens: window.system, color: "var(--c-accent)" },
    { label: t("context_messages", "Messages"), tokens: window.messages, color: "var(--c-green)" },
    { label: t("context_tools_overhead", "Tools & overhead"), tokens: window.overhead, color: "var(--c-link)" },
    { label: t("context_free", "Free"), tokens: window.free, color: "var(--c-line)" },
  ];
  return (
    <div data-testid="context-view">
      <div className="mb-2 text-[15px] font-semibold">{contextSummary(c)}</div>
      <div className="mb-3 flex h-3 w-full overflow-hidden rounded-full bg-hover">
        {bars.map((b) => b.tokens > 0 ? <div key={b.label} style={{ width: `${(b.tokens / total) * 100}%`, background: b.color }} title={`${b.label}: ${tokensBig(b.tokens)}`} /> : null)}
      </div>
      <div className="mb-3 grid grid-cols-2 gap-2">
        {bars.map((b) => (
          <div key={b.label} className="flex items-center gap-2 text-[12.5px]">
            <span className="h-2.5 w-2.5 rounded-sm" style={{ background: b.color }} />
            <span className="flex-1">{b.label}</span>
            <span className="mono text-muted">{tokensBig(b.tokens)} · {percentOfWindow(b.tokens, c.total)}</span>
          </div>
        ))}
      </div>
      {compact ? <div className={`mb-2 text-[12.5px] ${compact.warning ? "text-bad" : "text-muted"}`}>{compact.text}</div> : null}
      <div className="mb-3 text-[12.5px] text-muted">{contextStats(c)}</div>
      {showsCompactTip(c) ? <div className="card mb-3 p-2.5 text-[12.5px]">{t("context_tip", "Getting close: run /compact to summarize the conversation and free up space.")}</div> : null}
      {c.categories.length ? (
        <Section title={t("context_categories", "Breakdown")}>
          <div className="card divide-y divide-line">
            {c.categories.map((cat) => (
              <div key={cat.label} className="flex items-center gap-3 px-3 py-1.5 text-[12.5px]">
                <span className="flex-1">{cat.label}{cat.detail ? <span className="text-muted"> · {cat.detail}</span> : null}</span>
                <span className="mono text-muted">{tokensBig(cat.tokens)} · {percentOfWindow(cat.tokens, c.total)}</span>
              </div>
            ))}
          </div>
        </Section>
      ) : null}
      {c.toolDefinitionsCount ? <div className="text-[12px] text-muted">{c.toolDefinitionsCount} tool definitions · {tokensBig(c.toolDefinitionsTokens)} tokens</div> : null}
    </div>
  );
}

// ---- Keyboard shortcuts ----

function ShortcutsSheet() {
  return (
    <SheetFrame title={t("keyboard_shortcuts", "Keyboard Shortcuts")} onClose={close} width={620} testID="shortcuts-sheet">
      {SHORTCUT_GROUPS.map((group) => (
        <Section key={group.title} title={group.title}>
          <div className="card divide-y divide-line">
            {group.entries.map((entry) => (
              <div key={entry.action} className="flex items-center gap-3 px-3 py-1.5 text-[13px]">
                <span className="flex-1">{entry.action}</span>
                <Kbd keys={entry.keys} />
              </div>
            ))}
          </div>
        </Section>
      ))}
    </SheetFrame>
  );
}

// ---- Rename ----

function RenameSheet({ id }: { id: string }) {
  const task = taskByID(id);
  const [title, setTitle] = useState(task?.title ?? "");
  const save = () => { if (title.trim()) renameTask(id, title.trim()); close(); };
  return (
    <SheetFrame title={t("rename_task", "Rename task")} onClose={close} width={460} testID="rename-sheet"
      footer={<><button className="btn" onClick={close}>{t("cancel", "Cancel")}</button><button className="btn btn-primary" onClick={save} disabled={!title.trim()} data-testid="rename-save">{t("save", "Save")}</button></>}>
      <input autoFocus className="field w-full" value={title} onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") save(); }} data-testid="rename-input" />
    </SheetFrame>
  );
}

// ---- Rewind ----

function RewindSheet() {
  const points = useLoad<RewindPoint[]>(loadRewindPoints);
  const [selected, setSelected] = useState<RewindPoint | null>(null);
  const [mode, setMode] = useState<RewindMode>("all");
  const [preview, setPreview] = useState<RewindPreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  useEffect(() => {
    setPreview(null); setError(null);
    if (!selected) return;
    if (mode !== "conversation_only" && !selected.hasFileChanges) { setError(t("rewind_no_file_snapshots", "This checkpoint does not have file snapshots. Choose conversation only.")); return; }
    let live = true;
    setBusy(true);
    previewRewind(selected, mode).then((p) => { if (live) setPreview(p); }, (e) => { if (live) setError(errorText(e)); }).finally(() => { if (live) setBusy(false); });
    return () => { live = false; };
  }, [selected, mode]);
  const restore = async () => {
    if (!selected || !preview) return;
    setBusy(true); setError(null);
    try { setDone(await rewind(selected, mode, preview)); }
    catch (e) { setError(errorText(e)); }
    setBusy(false);
  };
  const canRestore = !!selected && !!preview && !preview.conflicts.length && !busy && !done;
  return (
    <SheetFrame title={t("rewind_title", "Rewind")} onClose={close} width={680} testID="rewind-sheet"
      footer={done ? <button className="btn btn-primary" onClick={close}>{t("done", "Done")}</button> : <><button className="btn" onClick={close}>{t("cancel", "Cancel")}</button><button className="btn btn-danger" disabled={!canRestore} onClick={restore} data-testid="rewind-restore">{busy ? <Spinner /> : null}{t("rewind_restore", "Restore")}</button></>}>
      {done ? <div className="card whitespace-pre-wrap p-3 text-[13px]" data-testid="rewind-done">{done}</div> : points.loading ? <Loading /> : points.error ? <ErrorBox text={points.error} retry={points.reload} /> : !points.value?.length ? (
        <Empty title={t("rewind_empty", "No rewind checkpoints are available for this task.")} />
      ) : (
        <>
          <p className="mb-3 text-[12.5px] text-muted">{t("rewind_intro", "Choose a prompt to restore the state from before that prompt ran. Later prompts are removed when restoring the conversation. File restoration can undo changes made by Crok.")}</p>
          <div className="mb-3 flex max-h-64 flex-col gap-1 overflow-y-auto">
            {points.value.map((point) => (
              <button key={point.promptIndex} className={`row-hover flex items-center gap-3 rounded-md px-3 py-2 text-left ${selected?.promptIndex === point.promptIndex ? "bg-hover ring-1 ring-accent" : ""}`} onClick={() => setSelected(point)} data-testid="rewind-point">
                <span className="mono w-8 shrink-0 text-[12px] text-muted">#{point.promptIndex + 1}</span>
                <span className="min-w-0 flex-1 truncate text-[13px]">{point.prompt}</span>
                {point.hasFileChanges ? <span className="chip">{point.snapshotCount} files</span> : null}
              </button>
            ))}
          </div>
          <div className="mb-3 flex gap-2">
            {REWIND_MODES.map((m) => (
              <label key={m} className="flex items-center gap-1.5 text-[13px]"><input type="radio" checked={mode === m} onChange={() => setMode(m)} />{rewindModeTitle(m)}</label>
            ))}
          </div>
          {error ? <ErrorBox text={error} /> : busy && !preview ? <Loading text={t("rewind_previewing", "Previewing…")} /> : preview ? <div className={`card whitespace-pre-wrap p-3 text-[12.5px] ${preview.conflicts.length ? "text-bad" : ""}`} data-testid="rewind-preview">{previewSummary(preview)}</div> : null}
        </>
      )}
    </SheetFrame>
  );
}

// ---- Text ----

function TextSheet({ title, text, markdown }: { title: string; text: string; markdown?: boolean }) {
  const [copied, copy] = useCopy();
  return (
    <SheetFrame title={title} onClose={close} width={760} testID="text-sheet"
      footer={<><button className="btn" onClick={() => copy(text)}>{copied ? <CheckIcon size={14} /> : <CopyIcon size={14} />}{t("copy", "Copy")}</button><button className="btn btn-primary" onClick={close}>{t("done", "Done")}</button></>}>
      {markdown ? <div className="md select-text">{renderMarkdown(text)}</div> : <pre className="mono select-text whitespace-pre-wrap break-words text-[12.5px]">{text}</pre>}
    </SheetFrame>
  );
}

// ---- Background tasks ----

// ---- A subagent's answer ----

/** A subagent's final answer at the conversation's own size, for reading in full (macOS SubagentAnswerSheet). */
function SubagentAnswerSheet({ subagentID }: { subagentID: string }) {
  const id = useStore((s) => s.state.selectedConversationID);
  const agent = useStore((s) => (id ? s.runs[id]?.subagents.find((a) => a.id === subagentID) : undefined));
  const [copied, copy] = useCopy();
  const answer = agent ? finalAnswer(agent) : null;
  const reason = agent ? failureReason(agent) : null;
  const subtitle = agent ? `${displayAgentName(agent.agentType) || t("subagent", "Subagent")} · ${agent.status.replace(/_/g, " ")}` : t("subagent_gone", "The subagent is no longer in this task.");
  return (
    <SheetFrame title={<span>{agent?.title ?? t("subagent", "Subagent")} <span className="text-[12.5px] font-normal text-muted" data-testid="subagent-answer-subtitle">{subtitle}</span></span>}
      onClose={close} width={820} testID="subagent-answer-sheet"
      footer={<>
        {agent ? <span className="mr-auto text-[12px] text-muted">{subagentMetrics(agent)}</span> : null}
        <button className="btn" disabled={answer === null} onClick={() => answer !== null && copy(answer)} data-testid="subagent-answer-copy">{copied ? t("copied", "Copied") : t("subagent_answer_copy", "Copy answer")}</button>
        <button className="btn btn-primary" onClick={close}>{t("done", "Done")}</button>
      </>}>
      <div className="px-2 py-2">
        {answer !== null ? <div className="md select-text text-[14px]" data-testid="subagent-answer">{renderMarkdown(answer)}</div>
          : reason !== null ? <div className="select-text whitespace-pre-wrap text-[14px]" data-testid="subagent-failure">{reason}</div>
          : <div className="text-[14px] text-muted">{t("subagent_no_answer", "This subagent has no final answer yet.")}</div>}
      </div>
    </SheetFrame>
  );
}

/** The selected task's subagents in the Tasks sheet: a finished one's answer opens from here. */
function TasksSubagents() {
  const id = useStore((s) => s.state.selectedConversationID);
  const subagents = useStore((s) => (id ? s.runs[id]?.subagents : undefined)) ?? EMPTY;
  const ordered = useMemo(() => orderSubagents(subagents as SubagentState[]), [subagents]);
  if (!ordered.length) return null;
  return (
    <Section title={t("overview_subagents", "Subagents")}>
      <div className="card divide-y divide-line">
        {ordered.map((agent) => (
          <div key={agent.id} className="flex items-start gap-3 px-3 py-2" data-testid="tasks-subagent">
            <div className="min-w-0 flex-1">
              <div className="truncate text-[12.5px]"><span className="text-muted">{displayAgentName(agent.agentType) || t("subagent", "Subagent")} · </span>{agent.title}</div>
              <div className="text-[12px] text-muted">{agent.status.replace(/_/g, " ")}{failureReason(agent) ? ` · ${failureReason(agent)!.split("\n")[0]}` : ""}</div>
            </div>
            {finalAnswer(agent) !== null ? <button className="btn" onClick={() => openSheet({ kind: "subagentAnswer", id: agent.id })} data-testid="tasks-subagent-answer">{t("tasks_subagent_answer", "Answer")}</button> : null}
            {subagentIsRunning(agent) ? <button className="btn btn-danger" onClick={() => void invokeFeature("agents", subagentRows([agent])[0], "Stop")}>{t("stop", "Stop")}</button> : null}
          </div>
        ))}
      </div>
    </Section>
  );
}

function TasksSheet() {
  const tasks = useLoad<BackgroundTask[]>(listBackgroundTasks);
  const [busy, setBusy] = useState<string | null>(null);
  const kill = async (task: BackgroundTask) => {
    setBusy(task.id);
    try { await killBackgroundTask(task.id); tasks.reload(); } catch (e) { setBanner(errorText(e), "error"); }
    setBusy(null);
  };
  return (
    <SheetFrame title={t("overview_background_work", "Background tasks")} onClose={close} width={640} testID="tasks-sheet"
      footer={<><button className="btn" onClick={tasks.reload}><RefreshIcon size={14} />{t("refresh", "Refresh")}</button><button className="btn btn-primary" onClick={close}>{t("done", "Done")}</button></>}>
      <TasksSubagents />
      {tasks.loading ? <Loading /> : tasks.error ? <ErrorBox text={tasks.error} retry={tasks.reload} /> : !tasks.value?.length ? <Empty title={t("tasks_empty", "No background tasks")} /> : (
        <div className="card divide-y divide-line">
          {tasks.value.map((task) => (
            <div key={task.id} className="flex items-start gap-3 px-3 py-2" data-testid="background-task">
              <div className="min-w-0 flex-1">
                <div className="mono truncate text-[12.5px]">{task.title}</div>
                <div className="text-[12px] text-muted">{task.status}{task.detail ? ` · ${task.detail.split("\n").slice(-1)[0]}` : ""}</div>
              </div>
              {/running|active|pending/i.test(task.status) ? <button className="btn btn-danger" disabled={busy === task.id} onClick={() => kill(task)}>{t("stop", "Stop")}</button> : null}
            </div>
          ))}
        </div>
      )}
    </SheetFrame>
  );
}

// ---- Doctor ----

function DoctorSheet({ args }: { args: string }) {
  const request = parseDoctorRequest(args);
  const statuses = useAccounts((s) => s.statuses);
  const notifications = useStore((s) => s.prefs.notifications);
  const harness = useStore((s) => s.harness);
  const [revision, setRevision] = useState(0);
  const [report, setReport] = useState<DoctorReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [version, setVersion] = useState<string | null>(null);
  const [open, setOpen] = useState<Set<string>>(new Set());
  useEffect(() => {
    let live = true;
    setLoading(true); setError(null);
    void refreshAccounts();
    (async () => {
      const v = await bridge().cli.run(["--version"], { timeoutMs: 10_000 });
      if (live && v.code === 0) setVersion(v.stdout.trim());
      const cwd = selectedProject()?.path;
      const result = await bridge().cli.run(["doctor", "--json"], { timeoutMs: 60_000, cwd });
      if (!live) return;
      if (!result.stdout.trim()) throw new Error(result.stderr.trim() || `crok doctor exited with status ${result.code}.`);
      setReport(parseDoctorReport(result.stdout));
    })().catch((e) => { if (live) setError(errorText(e)); }).finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [revision]);
  const checks: DesktopCheck[] = [
    runtimeCheck(harness?.path || null, version ?? harness?.version ?? null), signInCheck(statuses),
    microphoneCheck(), notificationsCheck(notifications, typeof Notification !== "undefined"),
  ];
  const highlighted = typeof request === "object" && request.kind === "fix" ? request.fix : null;
  const showFixes = typeof request === "object" && request.kind !== "report";
  const runFix = (fix: DoctorFix) => {
    const path = harness?.path || "crok";
    const quoted = `'${path.replace(/'/g, "''")}'`;
    const line = useStore.getState().info?.platform === "win32" ? `& ${quoted} doctor fix ${fix.handle}` : `${quoted} doctor fix ${fix.handle}`;
    close();
    showSidePanel("terminal");
    setTimeout(() => window.dispatchEvent(new CustomEvent("crok:terminal-run", { detail: line })), 300);
  };
  const recommended = new Set((report?.findings ?? []).map((f) => f.automaticFix?.handle).filter(Boolean));
  const tone = (status: DesktopCheck["status"]) => (status === "ok" ? "text-good" : status === "problem" ? "text-bad" : status === "warning" ? "text-[orange]" : "text-muted");
  return (
    <SheetFrame title={<span>{t("doctor_title", "Doctor")} <span className="text-[12.5px] font-normal text-muted">{loading ? t("doctor_checking", "Checking…") : reportSummary(report)}</span></span>} onClose={close} width={720} testID="doctor-sheet"
      footer={<><button className="btn" disabled={loading} onClick={() => setRevision((r) => r + 1)}><RefreshIcon size={14} />{t("doctor_again", "Check again")}</button><button className="btn btn-primary" onClick={close}>{t("done", "Done")}</button></>}>
      {showFixes ? (
        <Section title={t("doctor_fixes", "Automatic fixes")}>
          <p className="mb-2 text-[12px] text-muted">{t("doctor_fixes_detail", "Each fix changes your terminal or shell configuration. It runs in the terminal panel, shows the change, and asks before applying it.")}</p>
          <div className="card divide-y divide-line">
            {DOCTOR_FIXES.map((fix) => (
              <div key={fix.handle} className={`flex items-center gap-3 px-3 py-2 ${highlighted?.handle === fix.handle ? "bg-hover" : ""}`}>
                <div className="min-w-0 flex-1">
                  <div className="text-[13px] font-medium">{fix.label}{recommended.has(fix.handle) ? <span className="chip ml-2">{t("doctor_recommended", "Recommended here")}</span> : null}</div>
                  <div className="mono text-[11px] text-muted">{fixCommand(fix)}</div>
                </div>
                <button className="btn" onClick={() => runFix(fix)}>{t("doctor_run_terminal", "Run in Terminal")}</button>
              </div>
            ))}
          </div>
        </Section>
      ) : null}
      <Section title="Crok Desktop">
        <div className="card divide-y divide-line" data-testid="doctor-checks">
          {checks.map((check) => (
            <div key={check.id} className="flex items-start gap-3 px-3 py-2 text-[13px]" data-testid={`doctor-check-${check.id}`}>
              <span className={`mt-0.5 h-2.5 w-2.5 shrink-0 rounded-full ${tone(check.status).replace("text-", "bg-")}`} />
              <div className="min-w-0 flex-1">
                <div className="flex gap-2"><span className="font-medium">{check.title}</span><span className={tone(check.status)}>{check.value}</span></div>
                {check.detail ? <div className="select-text break-words text-[12px] text-muted">{check.detail}</div> : null}
              </div>
            </div>
          ))}
        </div>
      </Section>
      <Section title={`${t("doctor_findings", "Findings")}${report ? ` (${report.findings.length})` : ""}`}>
        {loading && !report ? <Loading text={t("doctor_checking_environment", "Checking your environment…")} /> : error ? <ErrorBox text={t("doctor_failed", "crok doctor could not run: {error}", { error })} retry={() => setRevision((r) => r + 1)} /> : report && !report.findings.length ? (
          <div className="card p-3 text-[13px] text-good">✓ {t("doctor_no_issues", "No issues found.")}</div>
        ) : report ? (
          <div className="flex flex-col gap-2">
            {report.findings.map((f) => (
              <div key={f.id} className="card p-3 text-[13px]" data-testid="doctor-finding">
                <div className="flex items-center gap-2"><span className={`chip ${f.isIssue ? "text-bad" : ""}`}>{f.isIssue ? t("doctor_issue", "Issue") : t("doctor_recommendation", "Recommendation")}</span><span className="mono text-[11.5px] text-muted">{f.id}</span></div>
                {f.message ? <div className="mt-1 select-text">{f.message}</div> : null}
                {f.fix ? <div className="mt-1 select-text text-[12.5px] text-muted">{f.fix}{f.configPath ? ` (${f.configPath})` : ""}</div> : null}
                {f.note ? <div className="mt-1 text-[12px] text-muted">{f.note}</div> : null}
                {f.automaticFix ? <button className="btn mt-2" onClick={() => runFix(f.automaticFix!)}>{f.automaticFix.label}</button> : null}
              </div>
            ))}
          </div>
        ) : null}
      </Section>
      {report?.factGroups.length ? (
        <Section title={t("doctor_environment", "Environment")}>
          <p className="mb-2 text-[12px] text-muted">{t("doctor_environment_detail", "Terminal facts describe where Crok Desktop runs. Run crok doctor in your terminal to check that terminal.")}</p>
          <div className="card divide-y divide-line">
            {report.factGroups.map((group) => (
              <div key={group.title}>
                <button className="row-hover flex w-full items-center px-3 py-2 text-left text-[13px] font-medium" onClick={() => setOpen((s) => { const n = new Set(s); if (n.has(group.title)) n.delete(group.title); else n.add(group.title); return n; })}>
                  {open.has(group.title) ? "▾" : "▸"} <span className="ml-2">{group.title}</span>
                </button>
                {open.has(group.title) ? (
                  <div className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 px-8 pb-3 text-[12px]">
                    {group.rows.map(([k, v]) => <Fragment key={k}><span className="text-right text-muted">{k}</span><span className="select-text break-words">{v}</span></Fragment>)}
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        </Section>
      ) : null}
    </SheetFrame>
  );
}

// ---- Feedback ----

function FeedbackSheet({ initial }: { initial: string }) {
  const [text, setText] = useState(initial);
  const [include, setInclude] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async () => {
    setBusy(true); setError(null);
    try { setBanner(await sendFeedback(text.trim(), include), "success"); close(); }
    catch (e) { setError(errorText(e)); }
    setBusy(false);
  };
  return (
    <SheetFrame title={t("feedback_title", "Send feedback")} onClose={close} width={560} testID="feedback-sheet"
      footer={<><button className="btn" onClick={close}>{t("cancel", "Cancel")}</button><button className="btn btn-primary" disabled={!text.trim() || busy} onClick={submit} data-testid="feedback-send">{busy ? <Spinner /> : null}{t("send", "Send")}</button></>}>
      <textarea autoFocus className="field mb-3 h-40 w-full resize-none" value={text} onChange={(e) => setText(e.target.value)} placeholder={t("feedback_placeholder", "What went well, or what could be better?")} data-testid="feedback-input" />
      <Toggle checked={include} onChange={setInclude} label={t("feedback_include", "Include this task's conversation")} detail={t("feedback_include_detail", "Helps reproduce what happened. Leave off for anything sensitive.")} />
      {error ? <div className="mt-3"><ErrorBox text={error} /></div> : null}
    </SheetFrame>
  );
}

// ---- Release notes ----

function ReleaseNotesSheet() {
  const notes = useLoad(() => bridge().web.releaseNotes());
  const subtitle = notes.value ? [notes.value.version ? `Crok Build ${notes.value.version}` : "Crok Build", notes.value.source === "remote" ? t("release_notes_from_remote", "from x.ai") : notes.value.source === "cache" ? t("release_notes_from_cache", "saved copy — couldn't reach x.ai") : ""].filter(Boolean).join(" · ") : "";
  return (
    <SheetFrame title={<span>{t("release_notes", "Release Notes")} <span className="text-[12.5px] font-normal text-muted">{subtitle}</span></span>} onClose={close} width={780} testID="release-notes-sheet"
      footer={<><button className="btn" disabled={notes.loading} onClick={notes.reload}><RefreshIcon size={14} />{t("reload", "Reload")}</button><button className="btn btn-primary" onClick={close}>{t("done", "Done")}</button></>}>
      {notes.loading ? <Loading /> : notes.value?.markdown ? <div className="md select-text">{renderMarkdown(notes.value.markdown)}</div> : (
        <Empty title={t("release_notes_offline", "No release notes available (offline).")} detail={t("release_notes_offline_detail", "Release notes download from x.ai. Check your connection, then reload.")} action={<button className="btn" onClick={notes.reload}>{t("reload", "Reload")}</button>} />
      )}
    </SheetFrame>
  );
}

// ---- About and update ----

function AboutSheet() {
  const info = useStore((s) => s.info);
  const harness = useStore((s) => s.harness);
  return (
    <SheetFrame title={t("about_title", "About Crok Desktop")} onClose={close} width={460} testID="about-sheet">
      <div className="flex flex-col items-center gap-1 py-4 text-center">
        <div className="text-[22px] font-semibold">Crok Desktop</div>
        <div className="text-[13px] text-muted" data-testid="about-version">{t("about_version", "Version {version}", { version: APP_VERSION })}</div>
        <div className="text-[12px] text-muted">{info?.platform === "win32" ? "Windows" : info?.platform} · {info?.arch}</div>
        <div className="mt-3 select-text text-[12px] text-muted">{t("about_runtime", "Runtime: {version}", { version: harness?.version ?? t("about_runtime_unknown", "unknown") })}<br />{harness?.path ?? ""}</div>
        <div className="mt-4 flex gap-2">
          <button className="btn" onClick={() => void bridge().shell.openExternal("https://github.com/CharryLee0426/crok-build")}><ExternalIcon size={14} />GitHub</button>
          <button className="btn" onClick={() => { openSheet({ kind: "releaseNotes" }); }}>{t("release_notes", "Release Notes")}</button>
        </div>
      </div>
    </SheetFrame>
  );
}

function UpdateSheet() {
  const phase = useAccounts((s) => s.update);
  const busy = phase.kind === "checking" || phase.kind === "downloading" || phase.kind === "installing";
  return (
    <SheetFrame title={t("software_update", "Software Update")} onClose={close} width={480} testID="update-sheet"
      footer={<>
        <button className="btn" disabled={busy} onClick={() => void checkForUpdates()}>{t("check_again", "Check Again")}</button>
        {phase.kind === "available" ? <button className="btn btn-primary" onClick={() => void installUpdate()}>{t("update_install", "Download and install")}</button> : null}
        {phase.kind === "waitingToQuit" ? <button className="btn btn-primary" onClick={() => void quitForUpdate()}>{t("update_restart", "Restart to update")}</button> : null}
      </>}>
      <div className="flex items-center gap-3 py-2 text-[13px]" data-testid="update-status">{busy ? <Spinner /> : null}<span>{updateText(phase)}</span></div>
    </SheetFrame>
  );
}

// ---- Theme ----

function ThemeSheet() {
  const original = useRef(useStore.getState().prefs.theme);
  const current = parseTheme(useStore((s) => s.prefs.theme)) ?? "auto";
  const pick = (id: ThemeID) => { original.current = id; void applyTheme(id); close(); };
  const preview = (id: ThemeID) => void setPreferences({ theme: id });
  const cancel = () => { void setPreferences({ theme: original.current }); close(); };
  const index = Math.max(0, THEME_IDS.indexOf(current));
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); preview(THEME_IDS[(index + (e.key === "ArrowDown" ? 1 : THEME_IDS.length - 1)) % THEME_IDS.length]); }
    else if (e.key === "Enter") { e.preventDefault(); pick(current); }
  };
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { ref.current?.focus(); }, []);
  return (
    <SheetFrame title={t("theme", "Theme")} onClose={cancel} width={480} testID="theme-sheet">
      <p className="mb-2 text-[12px] text-muted">{t("theme_hint", "↑↓ to preview, Enter to apply, Esc to cancel.")}</p>
      <div ref={ref} tabIndex={0} className="flex flex-col gap-1 outline-none" onKeyDown={onKeyDown}>
        {THEME_IDS.map((id) => (
          <button key={id} className={`row-hover flex items-center gap-3 rounded-md px-3 py-2 text-left ${id === current ? "bg-hover ring-1 ring-accent" : ""}`} onMouseEnter={() => preview(id)} onClick={() => pick(id)} data-testid="theme-option" data-theme={id}>
            <div className="flex-1"><div className="text-[13px] font-medium">{themeName(id)}</div><div className="text-[12px] text-muted">{themeSummary(id)}</div></div>
            {id === original.current ? <CheckIcon size={14} /> : null}
          </button>
        ))}
      </div>
    </SheetFrame>
  );
}

// ---- Prompt history, find, jump ----

function HistorySheet() {
  const history = useLoad(promptHistory);
  const [query, setQuery] = useState("");
  const items = useMemo(() => (history.value ?? []).filter((p) => p.toLowerCase().includes(query.toLowerCase())).slice(0, 200), [history.value, query]);
  const pick = (text: string) => { setDraft(text); close(); };
  const nav = useListNavigation(items, pick);
  return (
    <SheetFrame title={t("history_title", "Prompt history")} onClose={close} width={640} testID="history-sheet">
      <SearchField value={query} onChange={setQuery} placeholder={t("history_search", "Search your prompts")} onKeyDown={nav.onKeyDown} testID="history-search" />
      {history.loading ? <Loading /> : !items.length ? <Empty title={t("history_empty", "No prompts yet")} /> : (
        <div className="flex flex-col gap-0.5">
          {items.map((text, index) => (
            <button key={`${index}-${text.slice(0, 20)}`} className={`row-hover truncate rounded-md px-3 py-1.5 text-left text-[13px] ${index === nav.index ? "bg-hover" : ""}`} onMouseEnter={() => nav.setIndex(index)} onClick={() => pick(text)} data-testid="history-item">{text.split("\n")[0]}</button>
          ))}
        </div>
      )}
    </SheetFrame>
  );
}

function useTranscript(): Message[] {
  const id = useStore((s) => s.state.selectedConversationID);
  const messages = useStore((s) => (id ? s.transcripts[id] : undefined));
  useEffect(() => { if (id) void ensureTranscript(id); }, [id]);
  return messages ?? [];
}

export function findMatches(messages: readonly Message[], query: string, limit = 200): { message: Message; snippet: string }[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [];
  const out: { message: Message; snippet: string }[] = [];
  for (const message of messages) {
    if (message.kind === "a2ui") continue;
    const haystack = message.text.toLowerCase();
    const at = haystack.indexOf(needle);
    if (at < 0) continue;
    const start = Math.max(0, at - 40);
    out.push({ message, snippet: (start > 0 ? "…" : "") + message.text.slice(start, at + needle.length + 80).replace(/\s+/g, " ") });
    if (out.length >= limit) break;
  }
  return out;
}

function FindSheet({ initial }: { initial: string }) {
  const messages = useTranscript();
  const [query, setQuery] = useState(initial);
  const matches = useMemo(() => findMatches(messages, query), [messages, query]);
  const nav = useListNavigation(matches, (m) => scrollTo(m.message.id));
  return (
    <SheetFrame title={t("find_title", "Find in conversation")} onClose={close} width={640} testID="find-sheet">
      <SearchField value={query} onChange={setQuery} placeholder={t("find_placeholder", "Search this task")} onKeyDown={nav.onKeyDown} testID="find-input" />
      {query.trim() && !matches.length ? <Empty title={t("no_matches", "No matches")} /> : null}
      <div className="flex flex-col gap-0.5">
        {matches.map((m, index) => (
          <button key={m.message.id} className={`row-hover flex gap-2 rounded-md px-3 py-1.5 text-left text-[12.5px] ${index === nav.index ? "bg-hover" : ""}`} onMouseEnter={() => nav.setIndex(index)} onClick={() => scrollTo(m.message.id)} data-testid="find-result">
            <span className="w-16 shrink-0 text-muted">{m.message.kind === "user" ? t("history_you", "You") : m.message.kind === "assistant" ? "Crok" : m.message.kind}</span>
            <span className="min-w-0 flex-1 truncate">{m.snippet}</span>
          </button>
        ))}
      </div>
    </SheetFrame>
  );
}

function JumpSheet() {
  const messages = useTranscript();
  const prompts = useMemo(() => messages.filter((m) => m.kind === "user"), [messages]);
  const nav = useListNavigation(prompts, (m) => scrollTo(m.id));
  useEffect(() => { nav.setIndex(Math.max(0, prompts.length - 1)); }, [prompts.length]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <SheetFrame title={t("jump_title", "Jump to a turn")} onClose={close} width={600} testID="jump-sheet">
      <div tabIndex={0} autoFocus onKeyDown={nav.onKeyDown} className="flex flex-col gap-0.5 outline-none" ref={(el) => el?.focus()}>
        {!prompts.length ? <Empty title={t("jump_empty", "No turns yet")} /> : prompts.map((m, index) => (
          <button key={m.id} className={`row-hover flex gap-3 rounded-md px-3 py-1.5 text-left text-[13px] ${index === nav.index ? "bg-hover" : ""}`} onMouseEnter={() => nav.setIndex(index)} onClick={() => scrollTo(m.id)} data-testid="jump-item">
            <span className="mono w-8 shrink-0 text-[12px] text-muted">{index + 1}</span>
            <span className="min-w-0 flex-1 truncate">{m.text.split("\n")[0] || "(attachments)"}</span>
            {m.createdAt ? <span className="text-[11px] text-muted">{new Date(m.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span> : null}
          </button>
        ))}
      </div>
    </SheetFrame>
  );
}

// ---- Edit prompt and queue ----

function EditPromptSheet() {
  const [text, setText] = useState(useStore.getState().draft);
  const [file, setFile] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const save = () => { setDraft(text); close(); };
  const openExternal = async () => {
    const info = useStore.getState().info;
    if (!info) return;
    const sep = info.platform === "win32" ? "\\" : "/";
    const path = `${info.userData}${sep}prompt-drafts${sep}crok-prompt-${crypto.randomUUID()}.md`;
    await bridge().fs.writeText(path, text);
    setFile(path);
    const failure = await bridge().shell.openPath(path);
    setNote(failure ? `Could not open the draft in an external editor; the original draft was kept. (${failure})` : t("edit_prompt_external", "Save the file in your editor, then choose Reload from editor."));
  };
  const reload = async () => {
    if (!file) return;
    const read = await bridge().fs.readText(file, 4 * 1024 * 1024 + 1);
    if (read === null) { setNote("External prompt editor failed; the original draft was kept."); return; }
    if (new TextEncoder().encode(read).length > 4 * 1024 * 1024) { setNote("External prompt editor saved a draft larger than 4 MiB; the original draft was kept."); return; }
    setText(read.replace(/\r?\n$/, ""));
    setNote(null);
  };
  return (
    <SheetFrame title={t("edit_prompt_title", "Edit prompt")} onClose={close} width={760} testID="edit-prompt-sheet"
      footer={<>
        <button className="btn" onClick={() => void openExternal()}><ExternalIcon size={14} />{t("edit_prompt_open", "Open in editor")}</button>
        {file ? <button className="btn" onClick={() => void reload()}><RefreshIcon size={14} />{t("edit_prompt_reload", "Reload from editor")}</button> : null}
        <div className="flex-1" />
        <button className="btn" onClick={close}>{t("cancel", "Cancel")}</button>
        <button className="btn btn-primary" onClick={save} data-testid="edit-prompt-save">{t("save", "Save")}</button>
      </>}>
      <textarea autoFocus className="field mono h-[50vh] w-full resize-none text-[12.5px]" value={text} onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); save(); } }} data-testid="edit-prompt-input" />
      {note ? <div className="mt-2 text-[12px] text-muted">{note}</div> : null}
    </SheetFrame>
  );
}

function QueueSheet() {
  const id = useStore((s) => s.state.selectedConversationID);
  const queue = useStore((s) => (id ? s.runs[id]?.queue : undefined)) ?? EMPTY;
  const move = (index: number, by: number) => {
    if (!id) return;
    updateRun(id, (r) => {
      const next = [...r.queue];
      const [entry] = next.splice(index, 1);
      next.splice(Math.max(0, Math.min(next.length, index + by)), 0, entry);
      return { queue: next };
    });
  };
  const edit = (index: number) => {
    if (!id) return;
    const entry = queue[index];
    removeQueued(id, entry.id);
    setDraft(entry.text);
    close();
  };
  return (
    <SheetFrame title={t("queue_title", "Queued prompts")} onClose={close} width={600} testID="queue-sheet">
      {!queue.length ? <Empty title={t("queue_empty", "Nothing queued")} detail={t("queue_empty_detail", "Prompts you send while Crok works wait here.")} /> : (
        <div className="card divide-y divide-line">
          {queue.map((entry, index) => (
            <div key={entry.id} className="flex items-center gap-2 px-3 py-2" data-testid="queue-entry">
              <span className="min-w-0 flex-1 truncate text-[13px]">{entry.text || t("queue_attachments", "{count} attachment(s)", { count: entry.attachments.length })}</span>
              <button className="icon-btn" disabled={index === 0} onClick={() => move(index, -1)} title={t("queue_move_up", "Move up")}>↑</button>
              <button className="icon-btn" disabled={index === queue.length - 1} onClick={() => move(index, 1)} title={t("queue_move_down", "Move down")}>↓</button>
              <button className="btn" onClick={() => edit(index)}>{t("edit", "Edit")}</button>
              <button className="btn" onClick={() => id && void interject(id, entry.id)}>{t("followup_steer", "Steer")}</button>
              <button className="icon-btn" onClick={() => id && removeQueued(id, entry.id)} title={t("remove", "Remove")}><TrashIcon size={14} /></button>
            </div>
          ))}
        </div>
      )}
    </SheetFrame>
  );
}

// ---- Tutorial ----

function TutorialSheet() {
  const [index, setIndex] = useState(0);
  const topic = TUTORIAL_TOPICS[index];
  return (
    <SheetFrame title={t("tutorial", "Tutorial")} onClose={close} width={900} testID="tutorial-sheet"
      footer={<>
        {topic.goDeeper ? <button className="btn" onClick={() => { close(); executeCommand("docs", topic.goDeeper!); }}>{t("tutorial_deeper", "Go deeper")}: {topic.goDeeper}</button> : null}
        <div className="flex-1" />
        <button className="btn" disabled={index === 0} onClick={() => setIndex(index - 1)}>{t("previous", "Previous")}</button>
        {index < TUTORIAL_TOPICS.length - 1 ? <button className="btn btn-primary" onClick={() => setIndex(index + 1)} data-testid="tutorial-next">{t("next", "Next")}</button> : <button className="btn btn-primary" onClick={close}>{t("done", "Done")}</button>}
      </>}>
      <div className="flex gap-4">
        <nav className="flex w-56 shrink-0 flex-col gap-0.5">
          {TUTORIAL_TOPICS.map((entry, i) => (
            <button key={entry.id} className={`row-hover rounded-md px-2.5 py-1.5 text-left ${i === index ? "bg-hover" : ""}`} onClick={() => setIndex(i)} data-testid="tutorial-topic">
              <div className="text-[12.5px] font-medium">{i + 1}. {entry.title}</div>
              <div className="text-[11.5px] text-muted">{entry.blurb}</div>
            </button>
          ))}
        </nav>
        <div className="md min-w-0 flex-1 select-text" data-testid="tutorial-content">{renderMarkdown(windowsKeys(topic.content))}</div>
      </div>
    </SheetFrame>
  );
}

// ---- Git graph ----

const ROW = 28, LANE = 14;

function GitGraphSheet() {
  const project = selectedProject();
  const revision = useStore((s) => s.workspaceRevision);
  const log = useLoad<GitCommit[]>(() => (project ? bridge().git.log(project.path, 500) : Promise.resolve([])), [project?.path, revision]);
  const [selected, setSelected] = useState<string | null>(null);
  const [detail, setDetail] = useState<string>("");
  const [query, setQuery] = useState("");
  const [copied, copy] = useCopy();
  const commits = useMemo(() => {
    const all = log.value ?? [];
    const q = query.trim().toLowerCase();
    return q ? all.filter((c) => c.subject.toLowerCase().includes(q) || c.author.toLowerCase().includes(q) || c.hash.startsWith(q) || c.refs.some((r) => r.toLowerCase().includes(q))) : all;
  }, [log.value, query]);
  const rows = useMemo(() => layoutGraph(commits), [commits]);
  const width = graphWidth(rows) * LANE + LANE;
  useEffect(() => {
    if (!selected || !project) { setDetail(""); return; }
    let live = true;
    void bridge().git.show(project.path, selected).then((text) => { if (live) setDetail(text); });
    return () => { live = false; };
  }, [selected, project?.path]); // eslint-disable-line react-hooks/exhaustive-deps
  const checkout = async (branch: string) => {
    if (!project) return;
    const local = branch.replace(/^origin\//, "");
    const result = await bridge().git.checkout(project.path, local, false);
    if (result.code !== 0) setBanner(result.stderr.trim() || t("git_checkout_failed", "Could not check out {branch}", { branch: local }), "error");
    else { setBanner(t("git_switched", "✓ Switched to {branch}", { branch: local }), "success"); useStore.setState((s) => ({ workspaceRevision: s.workspaceRevision + 1 })); }
  };
  const selectedCommit = commits.find((c) => c.hash === selected);
  return (
    <SheetFrame title={<span>{t("git_graph", "Git Graph")} <span className="text-[12.5px] font-normal text-muted">{project ? projectName(project.path) : ""}</span></span>} onClose={close} width={1100} testID="git-graph-sheet"
      footer={<><button className="btn" onClick={log.reload}><RefreshIcon size={14} />{t("refresh", "Refresh")}</button><button className="btn btn-primary" onClick={close}>{t("done", "Done")}</button></>}>
      <SearchField value={query} onChange={setQuery} placeholder={t("git_graph_search", "Filter by message, author, hash or branch")} testID="git-graph-search" />
      {log.loading ? <Loading /> : log.error ? <ErrorBox text={log.error} retry={log.reload} /> : !rows.length ? <Empty title={t("git_graph_empty", "No commits")} detail={t("git_graph_empty_detail", "This folder is not a Git repository, or it has no commits yet.")} /> : (
        <div className="flex h-[60vh] gap-3">
          <div className="min-w-0 flex-1 overflow-auto rounded-md border border-line" data-testid="git-graph-list">
            <div className="relative" style={{ height: rows.length * ROW }}>
              <svg className="pointer-events-none absolute left-0 top-0" width={width} height={rows.length * ROW}>
                {rows.map((row, r) => row.edges.map((edge) => {
                  const x1 = LANE / 2 + edge.fromLane * LANE + 4, y1 = r * ROW + ROW / 2;
                  const x2 = LANE / 2 + edge.toLane * LANE + 4, y2 = edge.toRow * ROW + ROW / 2;
                  const d = x1 === x2 ? `M${x1},${y1} L${x2},${y2}` : `M${x1},${y1} C${x1},${y1 + ROW * 0.8} ${x2},${y1 + ROW * 0.2} ${x2},${y1 + ROW} L${x2},${y2}`;
                  return <path key={`${row.commit.hash}-${edge.parentHash}`} d={d} stroke={laneColor(edge.toLane === edge.fromLane ? edge.fromLane : edge.toLane)} strokeWidth={1.6} fill="none" />;
                }))}
                {rows.map((row, r) => <circle key={row.commit.hash} cx={LANE / 2 + row.lane * LANE + 4} cy={r * ROW + ROW / 2} r={row.isMerge ? 3.2 : 4} fill={row.isMerge ? "var(--c-canvas)" : laneColor(row.lane)} stroke={laneColor(row.lane)} strokeWidth={1.6} />)}
              </svg>
              {rows.map((row, r) => (
                <button key={row.commit.hash} className={`row-hover absolute left-0 right-0 flex items-center gap-2 pr-2 text-left text-[12.5px] ${selected === row.commit.hash ? "bg-hover" : ""}`}
                  style={{ top: r * ROW, height: ROW, paddingLeft: width + 4 }} onClick={() => setSelected(row.commit.hash)} data-testid="git-commit">
                  {row.commit.refs.map((ref) => <span key={ref} className="chip shrink-0 text-[10.5px]" onDoubleClick={() => { const name = ref.replace(/^HEAD -> /, ""); if (!name.startsWith("tag:") && name !== "HEAD") void checkout(name); }} title={t("git_graph_checkout_hint", "Double-click to check out")}>{ref}</span>)}
                  <span className="min-w-0 flex-1 truncate">{row.commit.subject}</span>
                  <span className="w-28 shrink-0 truncate text-[11.5px] text-muted">{row.commit.author}</span>
                  <span className="w-20 shrink-0 text-right text-[11.5px] text-muted">{relativeTime(row.commit.date)}</span>
                  <span className="mono w-16 shrink-0 text-[11px] text-muted">{row.commit.hash.slice(0, 7)}</span>
                </button>
              ))}
            </div>
          </div>
          {selectedCommit ? (
            <div className="flex w-[44%] min-w-0 flex-col rounded-md border border-line">
              <div className="flex items-center gap-2 border-b border-line px-3 py-2">
                <span className="min-w-0 flex-1 truncate text-[13px] font-medium">{selectedCommit.subject}</span>
                <button className="icon-btn" title={t("git_graph_copy_hash", "Copy hash")} onClick={() => copy(selectedCommit.hash)}>{copied ? <CheckIcon size={14} /> : <CopyIcon size={14} />}</button>
              </div>
              <pre className="mono min-h-0 flex-1 select-text overflow-auto whitespace-pre p-3 text-[11.5px]" data-testid="git-commit-detail">{detail.split("\n").map((line, i) => (
                <div key={i} className={line.startsWith("+") && !line.startsWith("+++") ? "text-good" : line.startsWith("-") && !line.startsWith("---") ? "text-bad" : line.startsWith("@@") ? "text-link" : ""}>{line || " "}</div>
              ))}</pre>
            </div>
          ) : null}
        </div>
      )}
    </SheetFrame>
  );
}

// ---- Dashboard ----

function DashboardSheet() {
  const conversations = useStore((s) => s.state.conversations);
  const runs = useStore((s) => s.runs);
  const unread = useStore((s) => s.unread);
  const transcripts = useStore((s) => s.transcripts);
  const groups = useMemo(() => {
    const map = new Map<DashboardGroup, typeof conversations>();
    for (const task of conversations) {
      if (task.isArchived) continue;
      const run = runs[task.id];
      const group = classify(run ? { approvals: run.approvals.length, questions: run.questions.length, isRunning: run.isRunning, isConfiguring: run.isConfiguring, phase: run.phase } : null,
        !!run && !!task.sessionID && run.phase !== "Disconnected", unread.includes(task.id), !!run && run.subagents.some((a) => a.status === "running"));
      map.set(group, [...(map.get(group) ?? []), task]);
    }
    return DASHBOARD_GROUPS.map((g) => ({ group: g, tasks: (map.get(g) ?? []).sort((a, b) => b.updatedAt - a.updatedAt) })).filter((g) => g.tasks.length);
  }, [conversations, runs, unread]);
  const open = (id: string) => { selectTask(id); close(); };
  return (
    <SheetFrame title={t("dashboard_title", "Dashboard")} onClose={close} width={760} testID="dashboard-sheet">
      {!groups.length ? <Empty title={t("no_tasks_yet", "No tasks yet")} /> : groups.map(({ group, tasks }) => (
        <Section key={group} title={`${groupTitle(group)} · ${tasks.length}`}>
          <div className="card divide-y divide-line" data-testid={`dashboard-group-${group}`}>
            {tasks.map((task) => {
              const last = [...(transcripts[task.id] ?? [])].reverse().find((m) => m.kind === "assistant" || m.kind === "user");
              const project = projectOf(task);
              return (
                <button key={task.id} className="row-hover flex w-full flex-col items-start px-3 py-2 text-left" onClick={() => open(task.id)} data-testid="dashboard-task">
                  <div className="flex w-full items-center gap-2">
                    <span className="min-w-0 flex-1 truncate text-[13px] font-medium">{task.title}</span>
                    <span className="text-[11px] text-muted">{project ? projectName(project.path) : ""} · {relativeTime(task.updatedAt)}</span>
                  </div>
                  {last ? <div className="w-full truncate text-[12px] text-muted">{previewText(last.text)}</div> : runs[task.id]?.phase ? <div className="text-[12px] text-muted">{runs[task.id].phase}</div> : null}
                </button>
              );
            })}
          </div>
        </Section>
      ))}
    </SheetFrame>
  );
}

// ---- Remember ----

function RememberSheet({ initial }: { initial: string }) {
  const [raw, setRaw] = useState(initial);
  const [enhanced, setEnhanced] = useState<string | null>(null);
  const [enhancedFrom, setEnhancedFrom] = useState<string | null>(null);
  const [showEnhanced, setShowEnhanced] = useState(false);
  const [enhancing, setEnhancing] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [mode, setMode] = useState<{ mode: MemoryNoteMode; destination: string } | null>(null);
  useEffect(() => { void memoryNoteMode().then(setMode).catch(() => undefined); }, []);
  const current = showEnhanced ? enhanced ?? raw : raw;
  const canEnhance = canEnhanceMemoryNote() && !!raw.trim() && !enhancing;
  const enhance = async () => {
    setEnhancing(true); setNote(null);
    const from = raw;
    try {
      const text = await rewriteMemoryNote(from);
      setEnhanced(text); setEnhancedFrom(from); setShowEnhanced(true);
    } catch (e) { setNote(`Couldn't enhance the note: ${errorText(e)}`); }
    setEnhancing(false);
  };
  const save = async () => {
    if (!current.trim()) { setNote(t("remember_empty", "Please provide a memory note.")); return; }
    if (await saveMemoryNote(current, mode?.mode ?? "legacy")) close();
  };
  return (
    <SheetFrame title={t("remember_title", "Remember")} onClose={close} width={620} testID="remember-sheet"
      footer={<><button className="btn" onClick={close}>{t("cancel", "Cancel")}</button><button className="btn btn-primary" onClick={() => void save()} disabled={!current.trim()} data-testid="remember-save">{t("save", "Save")}</button></>}>
      <div className="mb-2 flex items-center gap-2">
        {enhanced !== null ? (
          <div className="flex gap-1 rounded-lg bg-hover p-0.5 text-[12px]">
            <button className={`rounded-md px-2 py-0.5 ${!showEnhanced ? "bg-surface" : "text-muted"}`} onClick={() => setShowEnhanced(false)}>{t("remember_raw", "Raw")}</button>
            <button className={`rounded-md px-2 py-0.5 ${showEnhanced ? "bg-surface" : "text-muted"}`} onClick={() => setShowEnhanced(true)}>{t("remember_enhanced", "Enhanced")}</button>
          </div>
        ) : null}
        <div className="flex-1" />
        {enhancing ? <span className="flex items-center gap-1 text-[12px] text-muted"><Spinner size={12} />{t("remember_enhancing", "Enhancing…")}</span> : null}
        <button className="btn" disabled={!canEnhance} onClick={() => void enhance()} title={canEnhanceMemoryNote() ? undefined : t("remember_enhance_needs_session", "Send a prompt first: enhancing needs the task's session.")}>{t("remember_enhance", "Enhance")}</button>
      </div>
      <textarea autoFocus className="field h-44 w-full resize-none" value={current} placeholder={t("remember_placeholder", "What should Crok remember?")} data-testid="remember-input"
        onChange={(e) => { if (showEnhanced) setEnhanced(e.target.value); else setRaw(e.target.value); }} />
      {enhanced !== null && enhancedFrom !== raw && !showEnhanced ? <div className="mt-1 text-[12px] text-muted">{t("remember_changed", "Your note changed since it was enhanced.")}</div> : null}
      {note ? <div className="mt-2 text-[12px] text-bad">{note}</div> : null}
      {mode ? <div className="mt-2 truncate text-[12px] text-muted">Saved to global memory · {mode.destination}</div> : null}
    </SheetFrame>
  );
}

