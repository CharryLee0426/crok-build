// The cards under the transcript that wait for the person: permission requests, folder trust, plan
// approval, the agent's questions — and the task's plan, goal, subagents and teams (macOS
// ApprovalCard, QuestionCard, PlanCard and AgentPanelViews).
import { useMemo, useState } from "react";
import { deviceTitle } from "@shared/device-call";
import { displayAgentName } from "@shared/agents";
import { t } from "@shared/l10n";
import { goalIsActive, isAnswered, orderSubagents, PERMISSION_NAMES, questionResponse, type A2ATeam, type GoalState, type PlanEntry, type SubagentState } from "@shared/session";
import { formatCount } from "@shared/tokens";
import { answer, approve, openPanel, type Approval, type QuestionRequest } from "../store/store";
import { goalAction } from "../store/actions";
import { renderMarkdown } from "../markdown/markdown";
import { CheckIcon, ChevronDownIcon, ChevronRightIcon, PlanIcon, QuestionIcon, ShieldIcon, ChipIcon } from "./icons";
import { Spinner } from "./ui";

export function ApprovalCard({ approval, conversationID }: { approval: Approval; conversationID: string }) {
  const [expanded, setExpanded] = useState(approval.kind !== "permission" || approval.detail.length < 600);
  const icon = approval.kind === "plan" ? <PlanIcon size={16} /> : <ShieldIcon size={16} />;
  const title = approval.device ? deviceTitle(approval.device) : approval.title;
  const options = approval.options;
  return (
    <div className="card overflow-hidden border-accent/50 shadow-sm" role="alertdialog" aria-label={title} data-testid="approval-card" data-kind={approval.kind}>
      <div className="flex items-center gap-2 border-b border-line bg-hover/60 px-3 py-2">
        <span className="text-accent">{icon}</span>
        <span className="min-w-0 flex-1 truncate text-[13px] font-semibold">{title}</span>
      </div>
      {approval.detail ? (
        <div className="px-3 py-2">
          {approval.kind === "plan" ? (
            <div className="md max-h-[40vh] overflow-y-auto text-[13px]">{renderMarkdown(approval.detail)}</div>
          ) : (
            <>
              <pre className={`mono selectable whitespace-pre-wrap break-words text-[12px] text-muted ${expanded ? "max-h-[40vh] overflow-y-auto" : "max-h-24 overflow-hidden"}`}>{approval.detail}</pre>
              {!expanded ? <button className="mt-1 text-xs text-link" onClick={() => setExpanded(true)}>{t("show_more", "Show more")}</button> : null}
            </>
          )}
        </div>
      ) : null}
      <div className="flex flex-wrap justify-end gap-2 px-3 pb-3">
        {options.map((option) => {
          const allow = option.kind.startsWith("allow");
          const label = PERMISSION_NAMES[option.name] ? t(PERMISSION_NAMES[option.name], option.name) : option.name;
          return (
            <button key={option.id} className={`btn ${allow && option.kind === "allow_once" ? "btn-primary" : ""}`} onClick={() => approve(approval, option, conversationID)} data-testid="approval-option" data-option={option.id}>
              {label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function QuestionCard({ request, conversationID }: { request: QuestionRequest; conversationID: string }) {
  const [selections, setSelections] = useState<Record<string, string[]>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const ready = request.questions.every((q) => isAnswered(q, selections, notes));
  const toggle = (question: string, option: string, multi: boolean) =>
    setSelections((s) => {
      const current = s[question] ?? [];
      const next = multi ? (current.includes(option) ? current.filter((o) => o !== option) : [...current, option]) : [option];
      return { ...s, [question]: next };
    });
  return (
    <div className="card overflow-hidden border-accent/50" data-testid="question-card">
      <div className="flex items-center gap-2 border-b border-line bg-hover/60 px-3 py-2">
        <QuestionIcon size={16} className="text-accent" />
        <span className="text-[13px] font-semibold">{t("agent_question", "Crok has a question")}</span>
      </div>
      <div className="space-y-4 px-3 py-3">
        {request.questions.map((question) => (
          <fieldset key={question.question}>
            <legend className="selectable mb-2 text-[13px] font-medium">{question.question}</legend>
            <div className="flex flex-col gap-1.5">
              {question.options.map((option) => {
                const selected = (selections[question.question] ?? []).includes(option);
                return (
                  <button
                    key={option}
                    className={`flex items-start gap-2 rounded-md border px-2.5 py-1.5 text-left text-[13px] ${selected ? "border-accent bg-accent/10" : "border-line row-hover"}`}
                    onClick={() => toggle(question.question, option, question.multiSelect)}
                    aria-pressed={selected}
                    data-testid="question-option"
                  >
                    <span className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center border ${question.multiSelect ? "rounded" : "rounded-full"} ${selected ? "border-accent bg-accent text-canvas" : "border-line"}`}>
                      {selected ? <CheckIcon size={11} /> : null}
                    </span>
                    <span className="min-w-0">
                      <span className="block">{option}</span>
                      {question.descriptions[option] ? <span className="block text-xs text-muted">{question.descriptions[option]}</span> : null}
                    </span>
                  </button>
                );
              })}
              <input
                className="field"
                placeholder={t("question_other", "Other — type your answer")}
                value={notes[question.question] ?? ""}
                onChange={(e) => setNotes((n) => ({ ...n, [question.question]: e.target.value }))}
                data-testid="question-note"
              />
            </div>
          </fieldset>
        ))}
      </div>
      <div className="flex justify-end gap-2 px-3 pb-3">
        <button className="btn" onClick={() => answer(request, null, conversationID)}>{t("question_skip", "Skip")}</button>
        <button className="btn btn-primary" disabled={!ready} onClick={() => answer(request, questionResponse(request.questions, selections, notes), conversationID)} data-testid="question-submit">
          {t("submit", "Submit")}
        </button>
      </div>
    </div>
  );
}

export function PlanCard({ plan }: { plan: PlanEntry[] }) {
  const [open, setOpen] = useState(true);
  const done = plan.filter((p) => p.status === "completed").length;
  if (!plan.length) return null;
  return (
    <div className="card px-3 py-2" data-testid="plan-card">
      <button className="flex w-full items-center gap-2 text-left text-[13px]" onClick={() => setOpen((v) => !v)}>
        {open ? <ChevronDownIcon size={13} /> : <ChevronRightIcon size={13} />}
        <PlanIcon size={15} className="text-accent" />
        <span className="flex-1 font-medium">{t("plan", "Plan")}</span>
        <span className="text-xs text-muted">{done}/{plan.length}</span>
      </button>
      {open ? (
        <ol className="mt-2 space-y-1">
          {plan.map((entry) => (
            <li key={entry.id} className="flex items-start gap-2 text-[13px]" data-status={entry.status}>
              <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center">
                {entry.status === "completed" ? <CheckIcon size={13} className="text-good" /> : entry.status === "in_progress" ? <Spinner size={12} /> : <span className="h-2.5 w-2.5 rounded-full border border-muted" />}
              </span>
              <span className={entry.status === "completed" ? "text-muted line-through" : ""}>{entry.content}</span>
            </li>
          ))}
        </ol>
      ) : null}
    </div>
  );
}

export function GoalBar({ goal }: { goal: GoalState }) {
  const active = goalIsActive(goal);
  const budget = goal.tokenBudget ? ` · ${formatCount(goal.tokensUsed)}/${formatCount(goal.tokenBudget)}` : goal.tokensUsed ? ` · ${formatCount(goal.tokensUsed)}` : "";
  return (
    <div className="card flex items-center gap-2 px-3 py-2 text-[13px]" data-testid="goal-bar">
      {active ? <Spinner size={12} /> : <CheckIcon size={13} className="text-muted" />}
      <span className="min-w-0 flex-1 truncate"><span className="font-medium">{t("goal", "Goal")}:</span> {goal.objective}</span>
      <span className="text-xs text-muted">{goal.status}{budget}</span>
      {active ? <button className="btn !py-0.5 !text-xs" onClick={() => goalAction("pause")}>{t("pause", "Pause")}</button>
        : goal.status !== "complete" && goal.status !== "cleared" ? <button className="btn !py-0.5 !text-xs" onClick={() => goalAction("resume")}>{t("resume", "Resume")}</button> : null}
      <button className="btn !py-0.5 !text-xs" onClick={() => openPanel("goals")}>{t("details", "Details")}</button>
    </div>
  );
}

export function SubagentStrip({ subagents }: { subagents: SubagentState[] }) {
  const ordered = useMemo(() => orderSubagents(subagents), [subagents]);
  const running = ordered.filter((s) => s.status === "running" || s.status === "pending").length;
  if (!ordered.length) return null;
  return (
    <button className="card flex w-full items-center gap-2 px-3 py-2 text-left text-[13px]" onClick={() => openPanel("agents")} data-testid="subagent-strip">
      {running ? <Spinner size={12} /> : <ChipIcon size={14} className="text-muted" />}
      <span className="flex-1">{t("overview_summary_subagents", "Subagents: {running} running of {total}", { running, total: ordered.length })}</span>
      <span className="truncate text-xs text-muted">{ordered.slice(0, 3).map((s) => s.title || displayAgentName(s.agentType)).join(" · ")}</span>
    </button>
  );
}

export function TeamCard({ team }: { team: A2ATeam }) {
  return (
    <div className="card px-3 py-2 text-[13px]" data-testid="team-card">
      <div className="flex items-center gap-2">
        <span className="font-medium">{team.name}</span>
        {team.disbanded ? <span className="chip">{t("disbanded", "disbanded")}</span> : null}
        <span className="min-w-0 flex-1 truncate text-xs text-muted">{team.goal}</span>
      </div>
      <div className="mt-1 flex flex-wrap gap-1.5">
        {team.members.map((m) => <span key={m.id} className="chip" title={m.skills.join(", ")}>{m.name} · {m.status}</span>)}
      </div>
      {team.tasks.length ? (
        <ul className="mt-1 space-y-0.5 text-xs text-muted">
          {team.tasks.map((task) => <li key={task.id}>{task.memberName}: {task.state}{task.summary ? ` — ${task.summary}` : ""}</li>)}
        </ul>
      ) : null}
    </div>
  );
}
