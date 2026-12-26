// The sidebar: search, pinned tasks, each project's tasks (newest first or in the dragged order), the
// archive, sessions on other computers, and Settings — the macOS SidebarView.
import { useMemo, useRef, useState } from "react";
import type { DragEvent, MouseEvent as ReactMouseEvent } from "react";
import { t, tCount } from "@shared/l10n";
import { isWorking, needsInput, type RemoteComputer } from "@shared/remote";
import {
  FOLDER_LIMIT, limitList, REMOTE_FOLDER_LIMIT, remoteComputerKey, remoteProjectKey, remoteSessionListKey, toggleFold,
} from "@shared/sidebar";
import {
  abbreviatePath, compactAge, pinnedTasks, projectName, projectTasks, reorder, searchTasks, REMOTE_PROJECT_ID, type Conversation, type Project,
} from "@shared/state";
import {
  addProject, archiveTask, bridge, deleteTask, moveTask, newTask, openSheet, removeProject, selectProject, selectTask, storeSet, togglePin,
  toggleProjectExpanded, useStore, setPreferences,
} from "../store/store";
import { executeCommand } from "../store/actions";
import { isWorkingElsewhere, newRemoteTask, openRemoteSession, refreshRemoteSessions, useRemote } from "../store/remote";
import {
  ArchiveIcon, ChevronDownIcon, ChevronRightIcon, ComposeIcon, ComputerIcon, FolderIcon, GearIcon, PinIcon, PlusIcon, RefreshIcon, SearchIcon,
  SparkIcon, UnarchiveIcon, WarningIcon, XIcon, ArrowLeftIcon, BoltIcon,
} from "./icons";
import { ContextMenu, Spinner, type MenuEntry } from "./ui";
import { Inbox } from "./Inbox";

interface Folds {
  /** Local project ids and remote session-list keys whose lists show every row. */
  lists: ReadonlySet<string>;
  /** Other-computer fold keys that are folded. */
  computers: ReadonlySet<string>;
  /** Remote project fold keys that are folded. */
  projects: ReadonlySet<string>;
  toggleList: (key: string) => void;
  toggleComputer: (key: string) => void;
  toggleProject: (key: string) => void;
}

export function Sidebar({ width }: { width: number }) {
  const state = useStore((s) => s.state);
  const search = useStore((s) => s.sidebarSearch);
  const harness = useStore((s) => s.harness);
  const [showArchived, setShowArchived] = useState(false);
  const [menu, setMenu] = useState<{ at: { x: number; y: number }; entries: MenuEntry[] } | null>(null);
  const [expandedLists, setExpandedLists] = useState<Set<string>>(() => new Set());
  const [collapsedComputers, setCollapsedComputers] = useState<Set<string>>(() => new Set());
  const [collapsedProjects, setCollapsedProjects] = useState<Set<string>>(() => new Set());
  const computers = useRemote((r) => r.computers);
  const pinned = useMemo(() => pinnedTasks(state), [state]);
  const results = useMemo(() => searchTasks(state, search), [state, search]);
  const archived = useMemo(() => state.conversations.filter((c) => c.isArchived).sort((a, b) => b.updatedAt - a.updatedAt), [state.conversations]);
  const openMenu = (event: ReactMouseEvent, entries: MenuEntry[]) => { event.preventDefault(); setMenu({ at: { x: event.clientX, y: event.clientY }, entries }); };
  const folds: Folds = {
    lists: expandedLists, computers: collapsedComputers, projects: collapsedProjects,
    toggleList: (key) => setExpandedLists((keys) => toggleFold(keys, key)),
    toggleComputer: (key) => setCollapsedComputers((keys) => toggleFold(keys, key)),
    toggleProject: (key) => setCollapsedProjects((keys) => toggleFold(keys, key)),
  };

  return (
    <aside className="relative flex h-full shrink-0 flex-col border-r border-line bg-sidebar" style={{ width }} data-testid="sidebar">
      <div className="titlebar flex shrink-0 items-center gap-1 px-2">
        <span className="no-drag pl-1 text-[13px] font-semibold tracking-tight">Crok</span>
        <span className="flex-1" />
        <Inbox />
        <button className="icon-btn" title={t("new_task_windows", "New task · Ctrl+N")} onClick={() => newTask()} data-testid="new-task">
          <ComposeIcon size={17} />
        </button>
      </div>
      <div className="px-2 pb-2">
        <label className="flex items-center gap-2 rounded-md border border-line bg-input px-2 py-1">
          <SearchIcon size={14} className="text-muted" />
          <input
            className="min-w-0 flex-1 bg-transparent text-[13px] outline-none placeholder:text-muted"
            placeholder={showArchived ? t("search_archived_tasks", "Search archived tasks") : t("search_all_tasks", "Search all tasks")}
            value={search}
            onChange={(e) => storeSet({ sidebarSearch: e.target.value })}
            onKeyDown={(e) => { if (e.key === "Escape") storeSet({ sidebarSearch: "" }); }}
            data-testid="sidebar-search"
          />
          {search ? <button className="text-muted" onClick={() => storeSet({ sidebarSearch: "" })} aria-label={t("clear", "Clear")}><XIcon size={12} /></button> : null}
        </label>
      </div>
      <nav className="min-h-0 flex-1 overflow-y-auto px-2 pb-2" aria-label={t("projects", "Projects")}>
        {showArchived ? (
          <ArchivedList tasks={search ? results.filter((c) => c.isArchived) : archived} onBack={() => setShowArchived(false)} openMenu={openMenu} />
        ) : search ? (
          <SearchResults tasks={results} openMenu={openMenu} />
        ) : (
          <>
            {pinned.length ? (
              <Section title={t("pinned", "Pinned")}>
                <TaskList listKey="pinned" tasks={pinned} openMenu={openMenu} showProject />
              </Section>
            ) : null}
            <Section
              title={t("projects", "Projects")}
              action={<button className="icon-btn !h-6 !w-6" title={t("open_project_windows", "Open project… · Ctrl+Shift+O")} onClick={() => void addProject()} data-testid="add-project"><PlusIcon size={14} /></button>}
            >
              {state.projects.length === 0 ? (
                <button className="btn mt-1 w-full justify-start" onClick={() => void addProject()} data-testid="open-first-project">
                  <FolderIcon size={15} /> {t("open_first_project", "Open your first project")}
                </button>
              ) : state.projects.map((project) => <ProjectGroup key={project.id} project={project} openMenu={openMenu} folds={folds} />)}
            </Section>
            {computers.length ? <OtherComputers computers={computers} folds={folds} /> : null}
          </>
        )}
      </nav>
      {!harness?.path ? (
        <div className="mx-2 mb-2 flex items-start gap-2 rounded-md border border-line bg-surface p-2 text-xs text-bad" data-testid="engine-unavailable">
          <WarningIcon size={14} className="mt-0.5 shrink-0" />
          <span>{t("engine_unavailable", "Crok engine unavailable")}</span>
        </div>
      ) : null}
      <div className="flex shrink-0 items-center gap-1 border-t border-line px-2 py-1.5">
        <button className="menu-item !w-auto flex-1" onClick={() => storeSet({ settingsOpen: true, settingsTab: "general" })} data-testid="open-settings">
          <GearIcon size={15} /> {t("settings", "Settings")}
        </button>
        <button className="icon-btn" title={t("skills_tools", "Skills & tools")} onClick={() => executeCommand("skills")}><SparkIcon size={15} /></button>
        <button className="icon-btn" title={t("commands_row", "Commands")} onClick={() => storeSet({ palette: "commands" })}><BoltIcon size={15} /></button>
        <button className="icon-btn" aria-pressed={showArchived} title={t("archived", "Archived")} onClick={() => setShowArchived((v) => !v)} data-testid="show-archived"><ArchiveIcon size={15} /></button>
      </div>
      <ContextMenu at={menu?.at ?? null} entries={menu?.entries ?? []} onClose={() => setMenu(null)} />
      <ResizeHandle width={width} />
    </aside>
  );
}

function ResizeHandle({ width }: { width: number }) {
  const start = useRef<{ x: number; width: number } | null>(null);
  return (
    <div
      className="absolute top-0 z-10 h-full w-1 cursor-col-resize hover:bg-accent/30"
      style={{ left: width - 2 }}
      onMouseDown={(event) => {
        start.current = { x: event.clientX, width };
        const move = (e: MouseEvent) => {
          if (!start.current) return;
          const next = Math.min(420, Math.max(200, start.current.width + e.clientX - start.current.x));
          useStore.setState((s) => ({ prefs: { ...s.prefs, sidebarWidth: next } }));
        };
        const up = () => {
          window.removeEventListener("mousemove", move);
          window.removeEventListener("mouseup", up);
          start.current = null;
          void setPreferences({ sidebarWidth: useStore.getState().prefs.sidebarWidth });
        };
        window.addEventListener("mousemove", move);
        window.addEventListener("mouseup", up);
      }}
    />
  );
}

function Section({ title, action, children }: { title: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="mt-2">
      <div className="flex items-center px-2 py-1 text-[11px] font-semibold uppercase tracking-wide text-muted">
        <span className="flex-1">{title}</span>
        {action}
      </div>
      {children}
    </section>
  );
}

type OpenMenu = (event: ReactMouseEvent, entries: MenuEntry[]) => void;

function ProjectGroup({ project, openMenu, folds }: { project: Project; openMenu: OpenMenu; folds: Folds }) {
  const state = useStore((s) => s.state);
  const selected = useStore((s) => s.state.selectedProjectID === project.id && !s.state.selectedConversationID);
  const home = useStore((s) => s.info?.homeDir ?? "");
  const collapsed = state.collapsedProjectIDs.includes(project.id);
  const tasks = useMemo(() => projectTasks(state, project.id), [state, project.id]);
  const expanded = folds.lists.has(project.id);
  const { shown, hidden } = limitList(tasks, FOLDER_LIMIT, expanded);
  const name = projectName(project.path);
  const entries: MenuEntry[] = [
    { id: "new", label: t("new_task", "New Task"), onSelect: () => { selectProject(project.id); newTask(); } },
    { id: "reveal", label: t("show_in_explorer", "Show in File Explorer"), onSelect: () => void bridge().shell.openPath(project.path) },
    { id: "copy", label: t("copy_path", "Copy Path"), onSelect: () => void navigator.clipboard.writeText(project.path) },
    { id: "terminal", label: t("open_in_terminal", "Open in Terminal"), onSelect: () => { selectProject(project.id); storeSet({ sidePanel: "terminal" }); } },
    {
      id: "remove", label: t("remove_project", "Remove from Sidebar"), danger: true, separatorBefore: true,
      onSelect: () => void bridge().dialog.confirm(t("remove_project_confirm", "Remove {name} from the sidebar?", { name }), t("remove_project_detail", "Its folder and session history stay on disk."), [t("remove", "Remove"), t("cancel", "Cancel")]).then((choice) => { if (choice === 0) removeProject(project.id); }),
    },
  ];
  return (
    <div className="mb-1" data-testid="project-group" data-project={name}>
      <div
        className={`group flex items-center gap-1 rounded-md px-1.5 py-1 text-[13px] ${selected ? "bg-hover" : "row-hover"}`}
        onClick={() => selectProject(project.id)}
        onContextMenu={(e) => openMenu(e, entries)}
        title={abbreviatePath(project.path, home)}
      >
        <button className="text-muted" onClick={(e) => { e.stopPropagation(); toggleProjectExpanded(project.id); }} aria-label={collapsed ? t("expand", "Expand") : t("collapse", "Collapse")} aria-expanded={!collapsed} data-testid="project-toggle">
          {collapsed ? <ChevronRightIcon size={13} /> : <ChevronDownIcon size={13} />}
        </button>
        <FolderIcon size={15} className="shrink-0 text-muted" />
        <span className="min-w-0 flex-1 truncate font-medium">{name}</span>
        <button className="icon-btn !h-5 !w-5 opacity-0 group-hover:opacity-100" title={t("new_task", "New Task")} onClick={(e) => { e.stopPropagation(); selectProject(project.id); newTask(); }}>
          <PlusIcon size={13} />
        </button>
      </div>
      {!collapsed ? (
        <div className="ml-3 border-l border-line pl-1">
          {tasks.length === 0 ? <div className="px-2 py-1 text-xs text-muted">{t("no_tasks_yet", "No tasks yet")}</div> : null}
          <TaskList listKey={project.id} tasks={shown} allIDs={tasks.map((c) => c.id)} openMenu={openMenu} />
          {tasks.length > FOLDER_LIMIT ? (
            <button type="button" className="px-2 py-0.5 text-xs text-muted hover:text-ink" onClick={() => folds.toggleList(project.id)} data-testid="project-show-more">
              {expanded ? t("show_less", "Show less") : tCount("show_n_more", "Show %d more", hidden)}
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/** A list of tasks that can be dragged into another order. */
function TaskList({ listKey, tasks, allIDs, openMenu, showProject }: { listKey: string; tasks: readonly Conversation[]; allIDs?: string[]; openMenu: OpenMenu; showProject?: boolean }) {
  const [dragging, setDragging] = useState<string | null>(null);
  const ids = allIDs ?? tasks.map((c) => c.id);
  const onDrop = (event: DragEvent, target: string) => {
    event.preventDefault();
    const id = event.dataTransfer.getData("application/x-crok-task");
    document.documentElement.classList.remove("reordering");
    setDragging(null);
    if (!id || id === target || !ids.includes(id)) return;
    moveTask(listKey, reorder(ids, id, ids.indexOf(target)));
  };
  return (
    <div>
      {tasks.map((task) => (
        <div
          key={task.id}
          draggable
          onDragStart={(e) => { e.dataTransfer.setData("application/x-crok-task", task.id); e.dataTransfer.effectAllowed = "move"; setDragging(task.id); document.documentElement.classList.add("reordering"); }}
          onDragEnd={() => { setDragging(null); document.documentElement.classList.remove("reordering"); }}
          onDragOver={(e) => { if (dragging && ids.includes(dragging)) { e.preventDefault(); e.dataTransfer.dropEffect = "move"; } }}
          onDrop={(e) => onDrop(e, task.id)}
          className={dragging === task.id ? "opacity-40" : ""}
        >
          <TaskRow task={task} openMenu={openMenu} showProject={showProject} />
        </div>
      ))}
    </div>
  );
}

export function TaskRow({ task, openMenu, showProject }: { task: Conversation; openMenu: OpenMenu; showProject?: boolean }) {
  const selected = useStore((s) => s.state.selectedConversationID === task.id);
  const run = useStore((s) => s.runs[task.id]);
  const unread = useStore((s) => s.unread.includes(task.id));
  const project = useStore((s) => s.state.projects.find((p) => p.id === task.projectID));
  const [, tick] = useState(0);
  const activity = useStore((s) => task.sessionID ? s.startedHere.get(task.sessionID) : undefined);
  const running = run?.isRunning || isWorkingElsewhere(task, activity);
  const attention = (run?.approvals.length ?? 0) + (run?.questions.length ?? 0) > 0;
  const entries: MenuEntry[] = [
    { id: "rename", label: t("rename", "Rename"), onSelect: () => openSheet({ kind: "rename", id: task.id }) },
    { id: "pin", label: task.isPinned ? t("unpin", "Unpin") : t("pin", "Pin"), onSelect: () => togglePin(task.id) },
    { id: "archive", label: task.isArchived ? t("unarchive", "Unarchive") : t("archive", "Archive"), onSelect: () => archiveTask(task.id, !task.isArchived) },
    ...(task.sessionID ? [{ id: "copy-session", label: t("copy_session_id", "Copy Session ID"), onSelect: () => void navigator.clipboard.writeText(task.sessionID ?? "") }] : []),
    {
      id: "delete", label: t("delete", "Delete…"), danger: true, separatorBefore: true,
      onSelect: () => void bridge().dialog.confirm(t("delete_task_confirm", "Delete \"{title}\"?", { title: task.title }), t("delete_task_detail", "The task is removed from Crok Desktop."), [t("delete_task_button", "Delete"), t("cancel", "Cancel")]).then((choice) => { if (choice === 0) deleteTask(task.id); }),
    },
  ];
  return (
    <div
      role="button"
      tabIndex={0}
      className={`group flex items-center gap-2 rounded-md px-2 py-1 text-[13px] ${selected ? "bg-hover font-medium" : "row-hover"}`}
      onClick={() => selectTask(task.id)}
      onKeyDown={(e) => { if (e.key === "Enter") selectTask(task.id); }}
      onContextMenu={(e) => openMenu(e, entries)}
      onMouseEnter={() => tick((n) => n + 1)}
      data-testid="task-row"
      data-title={task.title}
    >
      <span className="flex w-3 shrink-0 justify-center">
        {running ? <Spinner size={11} /> : attention ? <span className="h-2 w-2 rounded-full bg-bad" title={t("needs_attention", "Needs attention")} /> : unread ? <span className="h-2 w-2 rounded-full bg-accent" title={t("unread", "Unread")} /> : task.isPinned ? <PinIcon size={11} className="text-muted" /> : null}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate">{task.title}</span>
        {showProject && project ? <span className="block truncate text-[11px] text-muted">{projectName(project.path)}</span> : null}
        {task.remote ? <span className="block truncate text-[11px] text-muted">{task.remote.computer}</span> : null}
      </span>
      <span className="shrink-0 text-[11px] text-muted group-hover:hidden">{compactAge(task.updatedAt)}</span>
      <button
        className="icon-btn !hidden !h-5 !w-5 group-hover:!inline-flex"
        title={task.isArchived ? t("unarchive", "Unarchive") : t("archive", "Archive")}
        onClick={(e) => { e.stopPropagation(); archiveTask(task.id, !task.isArchived); }}
      >
        {task.isArchived ? <UnarchiveIcon size={13} /> : <ArchiveIcon size={13} />}
      </button>
    </div>
  );
}

function SearchResults({ tasks, openMenu }: { tasks: Conversation[]; openMenu: OpenMenu }) {
  const active = tasks.filter((c) => !c.isArchived);
  const archived = tasks.filter((c) => c.isArchived);
  if (!tasks.length) return <div className="px-2 py-4 text-center text-[13px] text-muted">{t("no_matching_tasks", "No matching tasks.")}</div>;
  return (
    <>
      {active.length ? <Section title={t("results", "Results")}>{active.map((c) => <TaskRow key={c.id} task={c} openMenu={openMenu} showProject />)}</Section> : null}
      {archived.length ? <Section title={t("archived_results", "Archived results")}>{archived.map((c) => <TaskRow key={c.id} task={c} openMenu={openMenu} showProject />)}</Section> : null}
    </>
  );
}

function ArchivedList({ tasks, onBack, openMenu }: { tasks: Conversation[]; onBack: () => void; openMenu: OpenMenu }) {
  return (
    <div data-testid="archived-list">
      <button className="menu-item mt-1 text-muted" onClick={onBack}><ArrowLeftIcon size={14} /> {t("back_to_projects", "Back to projects")}</button>
      <Section title={t("archived", "Archived")}>
        {tasks.length ? tasks.map((c) => <TaskRow key={c.id} task={c} openMenu={openMenu} showProject />) : (
          <div className="px-2 py-4 text-center text-[13px] text-muted">{t("archived_appear_here", "Archived tasks will appear here.")}</div>
        )}
      </Section>
    </div>
  );
}

function OtherComputers({ computers, folds }: { computers: RemoteComputer[]; folds: Folds }) {
  const refreshing = useRemote((r) => r.refreshing);
  const selectedProjectID = useStore((s) => s.state.selectedProjectID);
  const selectedSession = useStore((s) => s.state.conversations.find((c) => c.id === s.state.selectedConversationID)?.sessionID);
  const newTask = useRemote((r) => r.newTask);
  return (
    <Section
      title={t("remote_other_computers", "Other computers")}
      action={
        <button className="icon-btn !h-6 !w-6" title={refreshing ? t("remote_refreshing", "Listing every computer's sessions again…") : t("remote_refresh_help", "Refresh: list every computer's sessions again")} onClick={() => void refreshRemoteSessions()} data-testid="remote-refresh">
          {refreshing ? <Spinner size={12} /> : <RefreshIcon size={13} />}
        </button>
      }
    >
      {computers.map((computer) => {
        const computerKey = remoteComputerKey(computer.deviceID);
        const collapsed = folds.computers.has(computerKey);
        return (
          <div key={computer.deviceID} className="mb-1" data-testid="remote-computer" data-computer={computer.name}>
            <button
              type="button"
              className="row-hover flex w-full items-center gap-1.5 rounded-md px-1.5 py-1 text-left text-[13px]"
              onClick={() => folds.toggleComputer(computerKey)}
              aria-expanded={!collapsed}
              data-testid="remote-computer-toggle"
            >
              <span className="flex w-3 shrink-0 justify-center text-muted">
                {collapsed ? <ChevronRightIcon size={13} /> : <ChevronDownIcon size={13} />}
              </span>
              <ComputerIcon size={15} className="shrink-0 text-muted" />
              <span className="min-w-0 flex-1 truncate font-medium">{computer.name}</span>
              <span className={`text-[11px] ${computer.online ? "text-good" : "text-muted"}`}>{computer.online ? t("remote_computer_online", "online") : t("remote_computer_offline", "offline")}</span>
            </button>
            {!collapsed ? (
              <>
                {computer.projects.map((project) => {
                  const projectKey = remoteProjectKey(computer.deviceID, project.key);
                  const projectCollapsed = folds.projects.has(projectKey);
                  const listKey = remoteSessionListKey(computer.deviceID, project.key);
                  const expanded = folds.lists.has(listKey);
                  const { shown, hidden } = limitList(project.sessions, REMOTE_FOLDER_LIMIT, expanded);
                  const label = project.name || projectName(project.path);
                  return (
                    <div key={project.key} className="ml-3 border-l border-line pl-1" data-testid="remote-project" data-project={label}>
                      <div
                        className={`group flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[12px] text-muted ${selectedProjectID === REMOTE_PROJECT_ID && newTask?.deviceID === computer.deviceID && newTask.path === project.path ? "bg-hover" : "row-hover"}`}
                        title={project.path}
                      >
                        <button
                          type="button"
                          className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                          onClick={() => folds.toggleProject(projectKey)}
                          aria-expanded={!projectCollapsed}
                          data-testid="remote-project-toggle"
                        >
                          <span className="flex w-3 shrink-0 justify-center">
                            {projectCollapsed ? <ChevronRightIcon size={11} /> : <ChevronDownIcon size={11} />}
                          </span>
                          <FolderIcon size={13} className="shrink-0" />
                          <span className="min-w-0 flex-1 truncate">{label}</span>
                        </button>
                        <button className="icon-btn !h-5 !w-5 opacity-0 group-hover:opacity-100" title={t("remote_new_task_help", "New task in {folder} on {computer}", { folder: project.name, computer: computer.name })} onClick={() => newRemoteTask(computer, project)} data-testid="remote-new-task">
                          <PlusIcon size={12} />
                        </button>
                      </div>
                      {!projectCollapsed ? (
                        <>
                          {shown.map((entry) => (
                            <div
                              key={entry.sessionID}
                              role="button"
                              className={`flex items-center gap-2 rounded-md px-2 py-1 text-[13px] ${selectedSession === entry.sessionID ? "bg-hover" : "row-hover"}`}
                              title={t("remote_open_session_help", "Open this session of {computer}", { computer: computer.name })}
                              onClick={() => openRemoteSession(entry, computer)}
                              data-testid="remote-session"
                            >
                              <span className="flex w-3 justify-center">{computer.online && (isWorking(entry) ? <Spinner size={11} /> : needsInput(entry) ? <span className="h-2 w-2 rounded-full bg-bad" /> : null)}</span>
                              <span className="min-w-0 flex-1 truncate">{entry.title}</span>
                              <span className="text-[11px] text-muted">{entry.lastActivityAt ? compactAge(entry.lastActivityAt) : ""}</span>
                            </div>
                          ))}
                          {project.sessions.length > REMOTE_FOLDER_LIMIT ? (
                            <button
                              type="button"
                              className="block w-full px-2 py-0.5 text-left text-xs text-muted hover:text-ink"
                              onClick={() => folds.toggleList(listKey)}
                              data-testid="remote-show-more"
                            >
                              {expanded ? t("show_less", "Show less") : tCount("show_n_more", "Show %d more", hidden)}
                            </button>
                          ) : null}
                        </>
                      ) : null}
                    </div>
                  );
                })}
                {computer.projects.length === 0 ? <div className="ml-6 text-xs text-muted">{t("remote_no_sessions", "No sessions")}</div> : null}
              </>
            ) : null}
          </div>
        );
      })}
    </Section>
  );
}
