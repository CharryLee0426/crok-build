import { t } from "@shared/l10n";
import { computerSessions, type RemoteActivity, type RemoteComputer } from "@shared/remote";
import { isRemoteSession, projectName, type Conversation } from "@shared/state";
import { openRemoteSession, useRemote } from "./remote";
import { selectTask, setBanner, storeGet, storeSet, type StoreState } from "./store";

const priority = { computer: 0, permission: 0, question: 0, waiting: 0, failed: 1, unread: 2, working: 3 };
export interface InboxItem {
  id: string;
  taskID?: string;
  title: string;
  location: string;
  reason: keyof typeof priority;
  at: number;
}

/** Keep a single row per session. Never copy a device action, question body or transcript into the inbox. */
export function sessionInbox(
  { state, runs, unread, startedHere }: Pick<StoreState, "state" | "runs" | "unread" | "startedHere">,
  computers: RemoteComputer[], connected = true,
) {
  const items: InboxItem[] = [], working: InboxItem[] = [];
  const viewers = new Map<string, Conversation>();
  const projectNames = new Map(state.projects.map((p) => [p.id, projectName(p.path)]));
  const unreadIDs = new Set(unread), seen = new Set(state.deletedSessionIDs);
  function add(id: string, title: string, location: string, task: Conversation | undefined, activity: RemoteActivity | undefined, online: boolean) {
    if (task?.isArchived || seen.has(id)) return;
    seen.add(id);
    const run = task ? runs[task.id] : undefined;
    const approval = run?.approvals[0], question = run?.questions[0];
    let at = Math.max(task?.updatedAt ?? 0, activity?.lastActivityAt ?? 0);
    const reviewed = run?.reviewedAt !== undefined && run.reviewedAt >= at;
    let reason: InboxItem["reason"];
    if (online && approval) {
      reason = approval.device?.computer ? "computer" : "permission";
      at = approval.requestedAt ?? at;
    } else if (online && question) {
      reason = "question";
      at = question.requestedAt ?? at;
    } else if (activity?.status === "waiting") {
      if (!online || !activity.running) return;
      reason = activity.pendingKind === "permission" || activity.pendingKind === "question" ? activity.pendingKind : "waiting";
      at = activity.lastActivityAt;
    } else if (online && (run?.isRunning || run?.isConfiguring || (activity?.running && activity.status === "running"))) {
      reason = "working";
    } else if (run?.phase === "Needs attention" || activity?.status === "error") {
      if (reviewed) return;
      reason = "failed";
    } else if (activity?.starting) {
      if (!online) return;
      reason = "working";
    } else if ((activity?.status ?? "idle") === "idle" && run?.phase !== "Stopped" &&
               ((task && unreadIDs.has(task.id)) || (activity?.unread && !reviewed))) {
      reason = "unread";
    } else return;
    (reason === "working" ? working : items).push({ id, taskID: task?.id, title, location, reason, at });
  }
  for (const task of state.conversations) {
    if (task.sessionID && isRemoteSession(task.sessionID)) {
      viewers.set(task.sessionID, task);
      continue;
    }
    const activity = task.sessionID ? startedHere.get(task.sessionID) : undefined;
    add(task.id, task.title, task.remote?.computer ?? projectNames.get(task.projectID) ?? "", task, activity, !activity || connected);
  }
  for (const computer of computers) {
    for (const project of computer.projects) {
      const location = [computer.name, project.name].filter(Boolean).join(" · ");
      for (const entry of project.sessions) {
        const task = viewers.get(entry.sessionID);
        add(entry.sessionID, task?.title ?? entry.title, location, task, entry, connected && computer.online);
      }
    }
  }
  function order(a: InboxItem, b: InboxItem) {
    return priority[a.reason] - priority[b.reason] || (priority[a.reason] === 0 ? a.at - b.at : b.at - a.at) || a.id.localeCompare(b.id);
  }
  return { items: items.sort(order), working: working.sort(order) };
}

function currentInbox() {
  const { computers, link } = useRemote.getState();
  return sessionInbox(storeGet(), computers, !link || link.state === "connected");
}

/** Recheck at activation. Another device may already have answered a request. */
export function openInboxItem(item: InboxItem): void {
  const inbox = currentInbox();
  const current = (item.reason === "working" ? inbox.working : inbox.items).find((i) => i.id === item.id);
  if (!current) return;
  if (current.taskID) return selectTask(current.taskID);
  for (const computer of useRemote.getState().computers) {
    const entry = computerSessions(computer).find((e) => e.sessionID === current.id);
    if (entry) return openRemoteSession(entry, computer);
  }
}

export function nextInbox(): void {
  storeSet({ showInbox: false });
  const { items } = currentInbox();
  const selected = storeGet().state.selectedConversationID;
  const index = items.findIndex((item) => item.taskID === selected);
  if (!items.length || (index === 0 && items.length === 1)) {
    setBanner(t("inbox_no_other", "No other sessions need you."));
    return;
  }
  openInboxItem(items[(index + 1) % items.length]);
}
