// The extension panels (macOS FeaturePanels): MCP servers, skills, plugins, the marketplace, hooks,
// workflows, subagents, agent definitions, personas, the goal, memory and the saved plan. One sheet;
// rows come from actions.refreshFeatures, switches and buttons go through toggleFeature/invokeFeature.
import { useEffect, useMemo, useState } from "react";
import { actionLabel, actionPrompt, panelTitle, type FeaturePanel, type FeatureRow } from "@shared/features";
import { t } from "@shared/l10n";
import { renderMarkdown } from "../markdown/markdown";
import { executeCommand, invokeFeature, loadSavedPlan, refreshFeatures, toggleFeature } from "../store/actions";
import { EMPTY, errorText, openPanel, openSheet, useStore } from "../store/store";
import { PlanCard } from "./Cards";
import { RefreshIcon } from "./icons";
import { Empty, Sheet, Spinner, Toggle } from "./ui";

const close = () => openPanel(null);

/** The line under a panel's title, in the interface language. */
function panelHint(panel: FeaturePanel): string | null {
  switch (panel) {
    case "mcps": return t("panel_hint_mcps", "Servers from your Crok, Claude and Cursor configuration. Turn one off to hide its tools from this task.");
    case "skills": return t("panel_hint_skills", "Skills Crok can use. Use one to start a prompt with it.");
    case "plugins": return t("panel_hint_plugins", "Installed plugins. Find more in the marketplace (/marketplace).");
    case "marketplace": return t("panel_hint_marketplace", "Plugins you can install from the configured marketplaces.");
    case "hooks": return t("panel_hint_hooks", "Commands that run around tool calls, prompts and sessions.");
    case "workflows": return t("panel_hint_workflows", "Saved multi-step workflows. Run one to start it in this task.");
    case "agents": return t("panel_hint_agents", "Subagents this task started.");
    case "memory": return t("panel_hint_memory", "What Crok remembers between sessions. /remember adds a note.");
    default: return null;
  }
}

export function FeaturePanelView() {
  const panel = useStore((s) => s.featurePanel);
  if (!panel) return null;
  return panel === "plan" ? <PlanPanel /> : <RowsPanel panel={panel} />;
}

function RowsPanel({ panel }: { panel: FeaturePanel }) {
  const rows = useStore((s) => s.featureRows);
  const loading = useStore((s) => s.featureLoading);
  const error = useStore((s) => s.featureError);
  const notice = useStore((s) => s.featureNotice);
  const goal = useStore((s) => (s.state.selectedConversationID ? s.runs[s.state.selectedConversationID]?.goal : null));
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState<string | null>(null);
  const [asking, setAsking] = useState<{ row: FeatureRow; action: string } | null>(null);
  const [argument, setArgument] = useState("");
  // The goal panel follows the run's goal as it changes.
  useEffect(() => { if (panel === "goals") void refreshFeatures(panel); }, [panel, goal]);
  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? rows.filter((r) => r.title.toLowerCase().includes(q) || r.subtitle.toLowerCase().includes(q)) : rows;
  }, [rows, query]);
  const act = (row: FeatureRow, action: string) => {
    // Actions that take text from the person ask for it first (actionPrompt).
    if (actionPrompt(action) !== null) { setAsking({ row, action }); setArgument(""); return; }
    void invokeFeature(panel, row, action).then(() => { if (action.toLowerCase() === "inspect") setExpanded(row.id); });
  };
  const submitArgument = () => {
    if (!asking) return;
    void invokeFeature(panel, asking.row, asking.action, argument.trim());
    setAsking(null);
  };
  return (
    <Sheet title={panelTitle(panel)} onClose={close} width={720} testID="feature-panel"
      footer={<>
        {panel === "memory" ? <><button className="btn" onClick={() => { close(); executeCommand("remember"); }}>{t("memory_add", "Add a note")}</button><button className="btn" onClick={() => { close(); executeCommand("flush"); }}>/flush</button><button className="btn" onClick={() => { close(); executeCommand("dream"); }}>/dream</button></> : null}
        {panel === "plugins" ? <button className="btn" onClick={() => openPanel("marketplace")}>{t("marketplace", "Marketplace")}</button> : null}
        <div className="flex-1" />
        <button className="btn" disabled={loading} onClick={() => void refreshFeatures(panel)} data-testid="feature-refresh"><RefreshIcon size={14} />{t("refresh", "Refresh")}</button>
        <button className="btn btn-primary" onClick={close}>{t("done", "Done")}</button>
      </>}>
      {panelHint(panel) ? <p className="mb-2 text-[12.5px] text-muted" data-testid="feature-hint">{panelHint(panel)}</p> : null}
      {rows.length > 6 ? <input className="field mb-3 w-full" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("filter", "Filter")} data-testid="feature-filter" /> : null}
      {notice ? <div className="card mb-3 p-2.5 text-[12.5px]" data-testid="feature-notice">{notice}</div> : null}
      {error ? <div className="card mb-3 select-text whitespace-pre-wrap p-2.5 text-[12.5px] text-bad" data-testid="feature-error">{error}</div> : null}
      {loading && !rows.length ? <div className="flex justify-center py-10"><Spinner /></div> : !visible.length && !error ? (
        <Empty title={query ? t("no_matches", "No matches") : t("feature_empty", "Nothing here yet")} />
      ) : (
        <div className="card divide-y divide-line">
          {visible.map((row) => (
            <div key={row.id} className="px-3 py-2" data-testid="feature-row" data-id={row.id}>
              <div className="flex items-center gap-3">
                <button className="min-w-0 flex-1 text-left" onClick={() => setExpanded(expanded === row.id ? null : row.id)} disabled={!row.detail}>
                  <div className="truncate text-[13px] font-medium">{row.title}</div>
                  {row.subtitle ? <div className="truncate text-[12px] text-muted">{row.subtitle}</div> : null}
                </button>
                {row.actions.map((action) => panel === "agents" && action === "Inspect" && row.detailIsMarkdown ? (
                  // An answer that is here opens at once; only one that is missing is asked for.
                  <button key={action} className="btn shrink-0" onClick={() => { setExpanded(row.id); openSheet({ kind: "subagentAnswer", id: row.id }); }} data-testid="feature-action" data-action={action}>{t("overview_subagent_open_answer", "Read in full")}</button>
                ) : (
                  <button key={action} className="btn shrink-0" disabled={loading} onClick={() => act(row, action)} data-testid="feature-action" data-action={action}>{actionLabel(action)}</button>
                ))}
                {row.enabled !== null ? <Toggle checked={row.enabled} onChange={() => void toggleFeature(panel, row)} testID="feature-toggle" /> : null}
              </div>
              {asking?.row.id === row.id ? (
                <div className="mt-2 flex gap-2">
                  <input autoFocus className="field flex-1" data-testid="feature-action-input" placeholder={actionPrompt(asking.action) ?? ""} value={argument} onChange={(e) => setArgument(e.target.value)}
                    onKeyDown={(e) => { if (e.key === "Enter") submitArgument(); if (e.key === "Escape") { e.stopPropagation(); setAsking(null); } }} />
                  <button className="btn btn-primary" onClick={submitArgument} disabled={asking.action.toLowerCase() === "message" && !argument.trim()} data-testid="feature-action-submit" data-action={asking.action}>{actionLabel(asking.action)}</button>
                </div>
              ) : null}
              {expanded === row.id && row.detail && row.detailIsMarkdown ? (
                // A subagent's final answer, drawn as the conversation draws a reply.
                <div className="mt-2">
                  <div className="text-[12px] text-muted">{t("final_answer", "Final answer")}</div>
                  <div className="md mt-1 max-h-[420px] select-text overflow-auto text-[12.5px]" data-testid="subagent-answer">{renderMarkdown(row.detail)}</div>
                </div>
              ) : expanded === row.id && row.detail ? (
                /^\s*[{[]/.test(row.detail) || panel === "hooks" || panel === "agents" ? <pre className="mono mt-2 max-h-72 select-text overflow-auto whitespace-pre-wrap rounded-md bg-hover p-2 text-[11.5px]">{row.detail}</pre>
                  : <div className="md mt-2 max-h-72 select-text overflow-auto text-[12.5px]">{renderMarkdown(row.detail)}</div>
              ) : null}
            </div>
          ))}
        </div>
      )}
    </Sheet>
  );
}

function PlanPanel() {
  const plan = useStore((s) => (s.state.selectedConversationID ? s.runs[s.state.selectedConversationID]?.plan : undefined)) ?? EMPTY;
  const [saved, setSaved] = useState<{ loading: boolean; text: string | null; error: string | null }>({ loading: true, text: null, error: null });
  const load = () => {
    setSaved({ loading: true, text: null, error: null });
    loadSavedPlan().then((text) => setSaved({ loading: false, text, error: null }), (e) => setSaved({ loading: false, text: null, error: errorText(e) }));
  };
  useEffect(load, []);
  return (
    <Sheet title={t("plan", "Plan")} onClose={close} width={760} testID="plan-panel"
      footer={<><button className="btn" onClick={load}><RefreshIcon size={14} />{t("reload", "Reload")}</button><button className="btn btn-primary" onClick={close}>{t("done", "Done")}</button></>}>
      {plan.length ? <div className="mb-3"><PlanCard plan={plan} /></div> : null}
      {saved.loading ? <div className="flex justify-center py-8"><Spinner /></div> : saved.error ? (
        <div className="card select-text p-3 text-[12.5px] text-bad">{saved.error}</div>
      ) : saved.text ? <div className="md select-text" data-testid="saved-plan">{renderMarkdown(saved.text)}</div> : !plan.length ? (
        <Empty title={t("plan_empty", "No plan yet")} detail={t("plan_empty_detail", "Use /plan to have Crok plan before it makes changes.")} />
      ) : null}
    </Sheet>
  );
}
