// The conversation column: the welcome page for a new task (greeting, starters, the project it works
// in), or the task's transcript with its waiting cards above the composer — macOS ConversationView
// and WelcomeView.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { t } from "@shared/l10n";
import { abbreviatePath, projectName, REMOTE_PROJECT_ID } from "@shared/state";
import { greeting, greetingFit, greetingSize, GREETING_RANGE } from "@shared/welcome";
import { addProject, currentRun, selectProject, selectedProject, selectedTask, setDraft, useStore } from "../store/store";
import { useRemote } from "../store/remote";
import { Transcript } from "./Transcript";
import { Composer } from "./Composer";
import { ApprovalCard, GoalBar, PlanCard, QuestionCard, SubagentStrip, TeamCard } from "./Cards";
import { ChevronDownIcon, ComputerIcon, FolderIcon, LayersIcon, PencilIcon, ReadIcon } from "./icons";
import { MenuList, Popover, Spinner, type MenuEntry } from "./ui";

export function Conversation() {
  const task = useStore(selectedTask);
  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="conversation">
      {task ? <Transcript conversationID={task.id} footer={<TaskFooter conversationID={task.id} />} /> : <Welcome />}
      <Composer />
    </div>
  );
}

/** Under the transcript: compaction, the plan, goal, subagents and teams, then whatever waits for the person. */
function TaskFooter({ conversationID }: { conversationID: string }) {
  const run = useStore((s) => s.runs[conversationID]);
  if (!run) return null;
  const waiting = run.approvals.length + run.questions.length > 0;
  return (
    <div className="flex flex-col gap-3" data-testid="task-footer">
      {run.compaction ? (
        <div className="mx-auto flex items-center gap-2 text-[13px] text-muted" data-testid="compaction">
          {run.compaction.running ? <Spinner size={12} /> : null}{run.compaction.text}
        </div>
      ) : null}
      {run.isRunning && !waiting && !run.compaction?.running ? <WorkingIndicator phase={run.phase} /> : null}
      {run.plan.length ? <PlanCard plan={run.plan} /> : null}
      {run.goal ? <GoalBar goal={run.goal} /> : null}
      {run.subagents.length ? <SubagentStrip subagents={run.subagents} /> : null}
      {run.teams.map((team) => <TeamCard key={team.id} team={team} />)}
      {run.approvals.map((approval) => <ApprovalCard key={approval.id} approval={approval} conversationID={conversationID} />)}
      {run.questions.map((request) => <QuestionCard key={request.id} request={request} conversationID={conversationID} />)}
    </div>
  );
}

function WorkingIndicator({ phase }: { phase: string }) {
  return (
    <div className="flex items-center gap-2 text-[13px] text-muted" data-testid="working">
      <Spinner size={12} />
      <span className="shimmer">{phase === "Connecting" ? t("phase_connecting", "Connecting…") : phase === "Starting" ? t("phase_starting", "Starting…") : t("phase_working", "Working…")}</span>
    </div>
  );
}

const STARTERS = [
  { id: "explore", title: () => t("starter_explore", "Explore the codebase"), icon: <LayersIcon size={15} />, prompt: "Explore this codebase. Explain its architecture, the main entry points, and how to run it." },
  { id: "build", title: () => t("starter_build", "Build something"), icon: <PencilIcon size={15} />, prompt: "I'd like to build a new feature in this project. First, inspect the codebase and ask me what I want to create." },
  { id: "review", title: () => t("starter_review", "Review changes"), icon: <ReadIcon size={15} />, prompt: "Review the current uncommitted changes for bugs, regressions, and missing edge cases. Give concrete findings with file references." },
];

/** The welcome page's size in pixels, inside its padding, kept up to date as the window and side panel change. */
function useRoom(ref: React.RefObject<HTMLElement | null>): { width: number; height: number } {
  const [room, setRoom] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const measure = () => {
      const style = getComputedStyle(element);
      const width = element.clientWidth - (parseFloat(style.paddingLeft) || 0) - (parseFloat(style.paddingRight) || 0);
      const height = element.clientHeight - (parseFloat(style.paddingTop) || 0) - (parseFloat(style.paddingBottom) || 0);
      setRoom((old) => (old.width === width && old.height === height ? old : { width, height }));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref]);
  return room;
}

/**
 * The greeting for the time of day in a formal script hand, as on macOS: one line that shrinks to fit a
 * narrow column, rising into place as the page opens, or simply there with reduced motion (.welcome-greeting).
 */
function WelcomeGreeting({ fontSize, width }: { fontSize: number; width: number }) {
  const heading = useRef<HTMLHeadingElement>(null);
  const [scale, setScale] = useState(1);
  const text = greeting();
  useLayoutEffect(() => {
    const element = heading.current;
    if (!element) return;
    let live = true;
    const fit = () => {
      if (!live) return;
      // The padding is in em, so the heading's width grows with its font size: measure at this size, fit at the full one.
      const current = parseFloat(getComputedStyle(element).fontSize) || fontSize;
      setScale(greetingFit((element.scrollWidth / current) * fontSize, width));
    };
    fit();
    // Measure again once the script face has loaded: until then the line has a fallback's width.
    void document.fonts?.load(`${fontSize}px "Pinyon Script"`, text).then(fit, () => undefined);
    return () => { live = false; };
  }, [fontSize, width, text]);
  return (
    <h1 ref={heading} className="welcome-greeting" style={{ fontSize: fontSize * scale }} data-testid="greeting">
      {text}
    </h1>
  );
}

function Welcome() {
  const project = useStore(selectedProject);
  const projects = useStore((s) => s.state.projects);
  const home = useStore((s) => s.info?.homeDir ?? "");
  const run = useStore((s) => currentRun(s));
  const remoteTarget = useRemote((r) => r.newTask);
  const [open, setOpen] = useState(false);
  const page = useRef<HTMLDivElement>(null);
  const room = useRoom(page);
  const fontSize = room.width > 0 ? greetingSize(room.width, room.height) : GREETING_RANGE.min;
  const [, tick] = useState(0);
  useEffect(() => { const timer = setInterval(() => tick((n) => n + 1), 60_000); return () => clearInterval(timer); }, []);
  const isRemote = project?.id === REMOTE_PROJECT_ID && remoteTarget;
  const entries: MenuEntry[] = [
    ...projects.map((p) => ({ id: p.id, label: projectName(p.path), detail: abbreviatePath(p.path, home), checked: p.id === project?.id, icon: <FolderIcon size={14} />, onSelect: () => selectProject(p.id) })),
    { id: "open", label: t("open_another_folder", "Open Another Folder…"), separatorBefore: true, onSelect: () => void addProject() },
  ];
  return (
    <div ref={page} className="flex min-h-0 flex-1 flex-col items-center justify-center overflow-y-auto px-8" data-testid="welcome">
      <div className="mb-6"><WelcomeGreeting fontSize={fontSize} width={room.width} /></div>
      {isRemote ? (
        <div className="mb-6 flex flex-col items-center gap-1 text-[13px] text-muted">
          <span className="flex items-center gap-2"><ComputerIcon size={15} /> {t("remote_new_task_where", "Runs on {computer}, in {path}", { computer: remoteTarget.computer, path: remoteTarget.path })}</span>
          <span>{t("remote_new_task_detail", "Your first prompt starts this task on {computer}.", { computer: remoteTarget.computer })}</span>
        </div>
      ) : project ? (
        <>
          <div className="mb-6 flex flex-wrap justify-center gap-2">
            {STARTERS.map((starter) => (
              <button key={starter.id} className="btn !rounded-full !px-4" onClick={() => setDraft(starter.prompt)} data-testid="starter">
                {starter.icon} {starter.title()}
              </button>
            ))}
          </div>
          <div className="relative">
            <button className="flex items-center gap-2 rounded-full px-3 py-1 text-[13px] text-muted hover:bg-hover hover:text-ink" onClick={() => setOpen(!open)} data-testid="project-picker">
              <FolderIcon size={14} /> {projectName(project.path)} <ChevronDownIcon size={12} />
            </button>
            <Popover open={open} onClose={() => setOpen(false)} anchor="bottom-left" className="min-w-72"><MenuList entries={entries} onDone={() => setOpen(false)} /></Popover>
          </div>
          {run.isConfiguring ? <div className="mt-3 flex items-center gap-2 text-xs text-muted"><Spinner size={11} /> {t("phase_connecting", "Connecting…")}</div> : null}
        </>
      ) : (
        <button className="btn btn-primary !px-5 !py-2" onClick={() => void addProject()} data-testid="open-project">
          <FolderIcon size={16} /> {t("open_a_project", "Open a project")}
        </button>
      )}
    </div>
  );
}
