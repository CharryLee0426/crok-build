// The Overview card (macOS OverviewPanel): it floats over the conversation's top-right corner with what
// the task has cost, the project's changes, its pull requests and the task's subagents.
import { useCallback, useEffect, useMemo, useState } from "react";
import { displayAgentName } from "@shared/agents";
import { t } from "@shared/l10n";
import { changeSummary, costFromUsageFile, costFromUsageResponse, costHeadline, costPrecise, mayUndercount, mergeCost, type ChangeSummary, type SessionCost } from "@shared/overview";
import { repoWebURL, type PullRequestInfo, type PullRequestSnapshot } from "@shared/pull-requests";
import { failureReason, finalAnswer, orderSubagents, subagentIsRunning, type SubagentState } from "@shared/session";
import { cacheHitRate, formatCount, latestCounts, sessionUsageCounts, type TokenCounts } from "@shared/tokens";
import { invokeFeature } from "../store/actions";
import { adoptRecordedAnswer, inspectSubagent } from "../store/subagents";
import { renderMarkdown } from "../markdown/markdown";
import { EMPTY,
  bridge, connectionInfo, featureSession, openPanel, openSheet, selectedProject, selectedTask, setDraft, showSidePanel, storeSet, useStore,
} from "../store/store";
import { unwrapExtension, type JsonObject } from "@shared/acp-client";
import { subagentRows } from "@shared/features";
import { BranchIcon, ChevronDownIcon, ChevronRightIcon, CopyIcon, ExternalIcon, GlobeIcon, MoreIcon, RefreshIcon, StopIcon, XIcon } from "./icons";
import { Popover, MenuList, Spinner, useCopy } from "./ui";

export function OverviewCard() {
  const project = useStore(selectedProject);
  const task = useStore(selectedTask);
  const [collapsed, setCollapsed] = useState(false);
  const [revision, setRevision] = useState(0);
  if (!project) return null;
  if (collapsed) {
    return (
      <button className="card absolute right-4 top-3 z-20 flex items-center gap-2 px-3 py-1.5 text-[12.5px] shadow-lg" onClick={() => setCollapsed(false)} data-testid="overview-pill">
        {t("overview", "Overview")} <ChevronDownIcon size={12} />
      </button>
    );
  }
  return (
    <div className="card absolute right-4 top-3 z-20 flex max-h-[calc(100%-24px)] w-[340px] flex-col overflow-hidden shadow-xl" data-testid="overview-card" aria-label={t("overview", "Overview")}>
      <div className="flex items-center gap-1 border-b border-line px-3 py-2">
        <span className="flex-1 text-[13px] font-semibold">{t("overview", "Overview")}</span>
        <button className="icon-btn" title={t("overview_open_git_graph", "Open Git Graph")} onClick={() => openSheet({ kind: "gitGraph" })}><BranchIcon size={14} /></button>
        <button className="icon-btn" title={t("overview_refresh", "Refresh overview")} onClick={() => setRevision((r) => r + 1)} data-testid="overview-refresh"><RefreshIcon size={14} /></button>
        <button className="icon-btn" title={t("overview_collapse", "Collapse overview")} onClick={() => setCollapsed(true)}><ChevronDownIcon size={14} className="rotate-180" /></button>
        <button className="icon-btn" title={t("overview_hide_windows", "Hide overview · Ctrl+Alt+O")} onClick={() => storeSet({ showOverview: false })}><XIcon size={14} /></button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        <CostSection key={`cost-${task?.id}-${revision}`} />
        <ReviewSection key={`review-${project.id}-${revision}`} path={project.path} />
        <PullRequestsSection key={`prs-${project.id}-${revision}`} path={project.path} />
        <SubagentsSection />
      </div>
    </div>
  );
}

function SectionCard({ children, testID }: { children: React.ReactNode; testID?: string }) {
  return <div className="mb-2 rounded-lg border border-line p-2" data-testid={testID}>{children}</div>;
}

// ---- Session cost ----

function CostSection() {
  const task = useStore(selectedTask);
  const project = useStore(selectedProject);
  const running = useStore((s) => (task ? s.runs[task.id]?.isRunning ?? false : false));
  const meter = useStore((s) => (task ? s.meters[task.id] : undefined));
  // Subagents move the cost between turns: their spend is in the session's usage, read again as they work.
  const spend = useStore((s) => (task ? s.subagentSpend[task.id] ?? 0 : 0));
  const hasSubagents = useStore((s) => (task ? (s.runs[task.id]?.subagents.length ?? 0) > 0 : false));
  const [cost, setCost] = useState<SessionCost | null>(null);
  const [sessionTokens, setSessionTokens] = useState<TokenCounts | null>(null);
  const read = useCallback(async (isLive: () => boolean) => {
    if (!task?.sessionID || !project) return;
    const text = await bridge().fs.sessionUsage(project.path, task.sessionID).catch(() => null);
    let next = text ? costFromUsageFile(text) : null;
    if (connectionInfo().loaded.has(task.id)) {
      try {
        const { client, session } = await featureSession();
        const result = unwrapExtension(await client.request("_x.ai/session/usage", { sessionId: session }, { timeout: 15 }));
        const open = costFromUsageResponse(result as Record<string, unknown>);
        if (open) next = mergeCost(open, next);
        const usage = result.usage;
        if (usage && typeof usage === "object" && !Array.isArray(usage) && isLive()) setSessionTokens(sessionUsageCounts(usage as JsonObject));
      } catch { /* the file's figure stands */ }
    }
    if (isLive()) setCost(next);
  }, [task?.id, task?.sessionID, project?.path]);
  useEffect(() => {
    if (running) return;
    let live = true;
    void read(() => live);
    return () => { live = false; };
  }, [read, running]);
  useEffect(() => {
    if (!spend) return;
    let live = true;
    void read(() => live);
    return () => { live = false; };
  }, [read, spend]);
  const counts = latestCounts(meter?.meter?.totals ?? null, sessionTokens);
  const caption = !task ? t("overview_cost_no_task", "Start a task to track its cost.")
    : !cost ? t("overview_cost_no_usage", "No usage recorded yet.")
    : cost.ticks === null ? t("overview_cost_unreported", "The provider reports no cost.")
    : counts ? `↑ ${formatCount(counts.input + counts.cacheRead + counts.cacheCreation)} · ↓ ${formatCount(counts.output)}${cacheHitRate(counts) !== null ? ` · ${Math.round((cacheHitRate(counts) ?? 0) * 100)}% cached` : ""}` : "";
  return (
    <SectionCard testID="overview-cost">
      <button className="row-hover flex w-full items-center gap-2 rounded-md p-1 text-left" disabled={!task} onClick={() => openSheet({ kind: "usage", tab: "usage" })} title={[cost ? costPrecise(cost) : null, hasSubagents ? t("overview_cost_includes_subagents", "Includes subagents") : null, t("overview_cost_open_usage", "Show session usage")].filter(Boolean).join(" · ")}>
        <div className="min-w-0 flex-1">
          <div className="text-[11.5px] text-muted">{t("overview_session_cost", "Session cost")}</div>
          <div className="flex items-center gap-1.5">
            <span className="text-[20px] font-semibold" data-testid="overview-cost-value">{cost ? costHeadline(cost) : "—"}</span>
            {cost?.isEstimated ? <span className="chip text-[10px]">{t("overview_cost_estimated", "Estimated")}</span> : null}
            {cost && mayUndercount(cost) ? <span className="chip text-[10px] text-[orange]">{t("overview_cost_partial", "Partial")}</span> : null}
          </div>
          <div className="text-[11.5px] text-muted">{caption}</div>
        </div>
        <ChevronRightIcon size={14} className="text-muted" />
      </button>
    </SectionCard>
  );
}

// ---- Review ----

function ReviewSection({ path }: { path: string }) {
  const revision = useStore((s) => s.workspaceRevision);
  const running = useStore((s) => (s.state.selectedConversationID ? s.runs[s.state.selectedConversationID]?.isRunning ?? false : false));
  const [summary, setSummary] = useState<ChangeSummary | null>(null);
  useEffect(() => {
    if (running) return;
    let live = true;
    (async () => {
      const status = await bridge().git.status(path);
      if (!status.isRepository) { if (live) setSummary(null); return; }
      const numstat = await bridge().git.run(path, ["diff", "--numstat", "HEAD"]);
      const untracked = status.files.filter((f) => f.index === "?").length;
      if (live) setSummary(changeSummary(numstat.code === 0 ? numstat.stdout : "", untracked));
    })().catch(() => undefined);
    return () => { live = false; };
  }, [path, revision, running]);
  return (
    <SectionCard testID="overview-review">
      <button className="row-hover flex w-full items-center gap-2 rounded-md p-1 text-left text-[13px]" onClick={() => showSidePanel("changes")}>
        <span className="flex-1 font-medium">{t("overview_review", "Review")}</span>
        {summary && summary.files > 0 ? (
          <span className="mono flex items-center gap-1.5 text-[11px]">
            {summary.additions ? <span className="text-good">+{summary.additions}</span> : null}
            {summary.deletions ? <span className="text-bad">−{summary.deletions}</span> : null}
            <span className="chip">{summary.files}</span>
          </span>
        ) : <span className="text-[11px] text-muted">{t("overview_review_clean", "No changes")}</span>}
        <ChevronRightIcon size={14} className="text-muted" />
      </button>
    </SectionCard>
  );
}

// ---- Pull requests ----

const PR_CACHE = new Map<string, PullRequestSnapshot>();

function PullRequestsSection({ path }: { path: string }) {
  const [snapshot, setSnapshot] = useState<PullRequestSnapshot | null>(PR_CACHE.get(path) ?? null);
  const [loading, setLoading] = useState(false);
  const load = useCallback(async () => {
    setLoading(true);
    try {
      const status = await bridge().git.status(path);
      const next = await bridge().web.pullRequests(path, status.branch);
      PR_CACHE.set(path, next);
      setSnapshot(next);
    } catch { /* keep the last snapshot */ }
    setLoading(false);
  }, [path]);
  useEffect(() => {
    const cached = PR_CACHE.get(path);
    if (!cached || Date.now() - cached.fetchedAt > 60_000) void load();
  }, [path, load]);
  const prs = snapshot?.pullRequests ?? [];
  return (
    <SectionCard testID="overview-prs">
      <div className="flex items-center gap-1 px-1 pb-1">
        <span className="flex-1 text-[12px] font-semibold uppercase tracking-wide text-muted">{t("overview_pull_requests", "Pull Requests")}</span>
        {snapshot?.repository ? <button className="icon-btn" title={t("overview_open_on_github", "Open on GitHub")} onClick={() => void bridge().shell.openExternal(`${repoWebURL(snapshot.repository!)}/pulls`)}><ExternalIcon size={13} /></button> : null}
        <button className="icon-btn" title={t("overview_refresh_prs", "Refresh pull requests")} onClick={() => void load()} disabled={loading}>{loading ? <Spinner size={12} /> : <RefreshIcon size={13} />}</button>
      </div>
      {loading && !snapshot ? <div className="px-1 text-[12px] text-muted">{t("overview_pr_loading", "Checking pull requests…")}</div>
        : !snapshot?.repository ? <div className="px-1 text-[12px] text-muted">{t("overview_pr_no_remote", "No GitHub remote detected.")}</div>
        : snapshot.note && !prs.length ? <div className="px-1 text-[12px] text-muted">{snapshot.note === "authRequired" ? t("overview_pr_auth_hint", "Sign in with GitHub CLI (gh auth login) to view pull requests for this repository.") : t("overview_pr_load_failed", "Could not load pull requests right now.")}</div>
        : !prs.length ? <div className="px-1 text-[12px] text-muted">{t("overview_pr_empty", "No open pull requests.")}</div>
        : prs.map((pr) => <PullRequestRow key={pr.number} pr={pr} />)}
    </SectionCard>
  );
}

function PullRequestRow({ pr }: { pr: PullRequestInfo }) {
  const [, copy] = useCopy();
  const state = { open: t("overview_pr_state_open", "Open"), draft: t("overview_pr_state_draft", "Draft"), merged: t("overview_pr_state_merged", "Merged"), closed: t("overview_pr_state_closed", "Closed") }[pr.state];
  const checks = pr.checkState === "passing" ? { text: t("overview_pr_checks_passing", "Checks passing"), tone: "text-good" }
    : pr.checkState === "failing" ? { text: t("overview_pr_checks_failing", "Checks failing"), tone: "text-bad" }
    : pr.checkState === "pending" ? { text: t("overview_pr_checks_pending", "Checks pending"), tone: "text-[orange]" } : null;
  const review = pr.reviewState === "approved" ? t("overview_pr_approved", "Approved") : pr.reviewState === "changesRequested" ? t("overview_pr_changes_requested", "Changes requested") : pr.reviewState === "reviewRequired" ? t("overview_pr_review_required", "Review required") : null;
  const askReview = () => {
    setDraft(`Review pull request #${pr.number} (${pr.title})${pr.url ? ` ${pr.url}` : ""}`);
    window.dispatchEvent(new Event("crok:focus-composer"));
  };
  const openBrowser = () => { storeSet({ browserAddress: pr.url }); showSidePanel("browser"); };
  return (
    <div className="rounded-md px-1 py-1.5 hover:bg-hover" data-testid="overview-pr">
      <div className="flex items-center gap-1.5 text-[12.5px]">
        <span className="mono text-muted">#{pr.number}</span>
        <span className="min-w-0 flex-1 truncate font-medium" title={pr.title}>{pr.title}</span>
        {pr.isCurrentBranch ? <span className="chip text-[10px]">{t("overview_pr_current_branch", "Current")}</span> : null}
      </div>
      <div className="flex flex-wrap items-center gap-x-2 text-[11px] text-muted">
        <span>{state}</span>
        <span className="truncate">{pr.headBranch} → {pr.baseBranch}</span>
        {checks ? <span className={checks.tone}>{checks.text}</span> : null}
        {review ? <span>{review}</span> : null}
        {pr.changedFiles != null ? <span>{pr.changedFiles} files</span> : null}
        {pr.additions != null ? <span className="text-good">+{pr.additions}</span> : null}
        {pr.deletions != null ? <span className="text-bad">−{pr.deletions}</span> : null}
      </div>
      <div className="mt-1 flex gap-1">
        <button className="btn !px-2 !py-0.5 text-[11px]" onClick={() => void bridge().shell.openExternal(pr.url)} disabled={!pr.url}>{t("open", "Open")}</button>
        <button className="btn !px-2 !py-0.5 text-[11px]" onClick={openBrowser} disabled={!pr.url}><GlobeIcon size={11} />{t("browser", "Browser")}</button>
        <button className="btn !px-2 !py-0.5 text-[11px]" onClick={askReview}>{t("overview_review", "Review")}</button>
        <div className="flex-1" />
        <button className="icon-btn" title={t("copy_link", "Copy Link")} onClick={() => copy(pr.url)} disabled={!pr.url}><CopyIcon size={12} /></button>
      </div>
    </div>
  );
}

// ---- Subagents ----

function SubagentsSection() {
  const id = useStore((s) => s.state.selectedConversationID);
  const subagents = useStore((s) => (id ? s.runs[id]?.subagents : undefined)) ?? EMPTY;
  const ordered = useMemo(() => orderSubagents(subagents), [subagents]);
  const running = subagents.filter(subagentIsRunning).length;
  const [menu, setMenu] = useState(false);
  return (
    <SectionCard testID="overview-subagents">
      <div className="relative flex items-center gap-1 px-1 pb-1">
        <span className="flex-1 text-[12px] font-semibold uppercase tracking-wide text-muted">{t("overview_subagents", "Subagents")}{subagents.length ? ` · ${running}/${subagents.length}` : ""}</span>
        <button className="icon-btn" title={t("overview_refresh_subagents", "Refresh subagents")} onClick={() => openPanel("agents")}><RefreshIcon size={13} /></button>
        <button className="icon-btn" title={t("overview_subagent_options", "Subagent options")} onClick={() => setMenu(true)}><MoreIcon size={13} /></button>
        <Popover open={menu} onClose={() => setMenu(false)} anchor="bottom-right">
          <MenuList onDone={() => setMenu(false)} entries={[
            { id: "agents", label: t("overview_manage_subagents", "Subagents…"), onSelect: () => openPanel("agents") },
            { id: "definitions", label: t("overview_agent_definitions", "Agent Definitions…"), onSelect: () => openPanel("agentDefinitions") },
            { id: "personas", label: t("overview_personas", "Personas…"), onSelect: () => openPanel("personas") },
            { id: "tasks", label: t("overview_background_tasks", "Background Tasks…"), separatorBefore: true, onSelect: () => openSheet({ kind: "tasks" }) },
          ]} />
        </Popover>
      </div>
      {!ordered.length || !id ? <div className="px-1 text-[12px] text-muted">{t("overview_subagents_empty", "No subagents in this task yet.")}</div> : ordered.map((agent) => <SubagentRow key={agent.id} agent={agent} taskID={id} />)}
    </SectionCard>
  );
}

function SubagentRow({ agent, taskID }: { agent: SubagentState; taskID: string }) {
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState("");
  const [inspecting, setInspecting] = useState(false);
  const [copied, copy] = useCopy();
  const row = subagentRows([agent])[0];
  const isRunning = subagentIsRunning(agent);
  const answer = finalAnswer(agent);
  const reason = failureReason(agent);
  const inspect = async () => {
    if (inspecting) return;
    setInspecting(true);
    try { await inspectSubagent(taskID, agent.id); } finally { setInspecting(false); }
  };
  // Opening a finished subagent shows what is here at once, with no round trip; one whose answer is
  // missing gets it from the harness's record, or failing that from the harness. A running one's
  // activity is read again.
  const toggle = () => {
    const opening = !open;
    setOpen(opening);
    if (!opening || (!isRunning && (answer !== null || reason !== null))) return;
    void (async () => {
      if (!isRunning && (await adoptRecordedAnswer(taskID, agent.id))) return;
      await inspect();
    })();
  };
  const parts = [displayAgentName(agent.agentType), agent.turns ? `${agent.turns} turns` : "", agent.toolCalls ? `${agent.toolCalls} tools` : ""].filter(Boolean);
  const send = () => { if (!message.trim()) return; void invokeFeature("agents", row, "Message", message.trim()); setMessage(""); };
  return (
    <div className="rounded-md px-1 py-1 hover:bg-hover" data-testid="overview-subagent">
      <div className="flex items-center gap-1.5 text-[12.5px]">
        <button className="flex min-w-0 flex-1 items-center gap-1.5 text-left" onClick={toggle} aria-expanded={open} data-testid="overview-subagent-toggle">
          {isRunning ? <Spinner size={11} /> : <span className={`h-2 w-2 rounded-full ${agent.status === "completed" ? "bg-good" : agent.status === "failed" ? "bg-bad" : "bg-line"}`} />}
          <span className="truncate">{agent.title}</span>
        </button>
        {isRunning ? <button className="icon-btn" title={t("overview_stop_subagent", "Stop subagent")} onClick={() => void invokeFeature("agents", row, "Stop")}><StopIcon size={11} /></button> : null}
      </div>
      {parts.length ? <div className="pl-4 text-[11px] text-muted">{parts.join(" · ")}</div> : null}
      {open ? (
        <div className="mt-1 pl-4">
          {answer !== null ? (
            // The final answer is Markdown, drawn as the conversation draws a reply.
            <div className="md max-h-[300px] select-text overflow-auto rounded-md border border-line bg-input px-2.5 py-1.5 text-[12.5px]" data-testid="subagent-answer">{renderMarkdown(answer)}</div>
          ) : reason !== null ? (
            // An error or a stop reason is plain text.
            <pre className="mono max-h-40 select-text overflow-auto whitespace-pre-wrap text-[11.5px]">{reason}</pre>
          ) : inspecting ? (
            <div className="text-[11.5px] text-muted">{t("overview_subagent_inspecting", "Loading activity…")}</div>
          ) : !isRunning ? (
            <div className="text-[11.5px] text-muted" data-testid="subagent-no-answer">{t("overview_subagent_no_answer", "No final answer was recorded.")}</div>
          ) : null}
          {isRunning ? (
            <div className="mt-1 flex gap-1">
              <input className="field flex-1 !py-0.5 text-[12px]" placeholder={t("overview_subagent_message_placeholder", "Message subagent…")} value={message} onChange={(e) => setMessage(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") send(); }} />
              <button className="btn !px-2 !py-0.5 text-[11px]" onClick={send} disabled={!message.trim()}>{t("send", "Send")}</button>
            </div>
          ) : null}
          {answer !== null ? (
            <div className="mt-1 flex gap-1">
              <button className="btn !px-2 !py-0.5 text-[11px]" onClick={() => openSheet({ kind: "subagentAnswer", id: agent.id })} data-testid="subagent-open-answer">{t("overview_subagent_open_answer", "Read in full")}</button>
              <button className="btn !px-2 !py-0.5 text-[11px]" onClick={() => copy(answer)}>{copied ? t("copied", "Copied") : t("overview_subagent_copy_answer", "Copy")}</button>
            </div>
          ) : (
            <button className="btn mt-1 !px-2 !py-0.5 text-[11px]" disabled={inspecting} onClick={() => void inspect()}>{t("overview_inspect", "Inspect")}</button>
          )}
        </div>
      ) : null}
    </div>
  );
}
