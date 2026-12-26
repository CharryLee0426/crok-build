import { useEffect, useMemo, useRef, useState } from "react";
import { t } from "@shared/l10n";
import { compactAge } from "@shared/state";
import { nextInbox, openInboxItem, sessionInbox, type InboxItem } from "../store/inbox";
import { useRemote } from "../store/remote";
import { storeSet, useStore } from "../store/store";
import { ChevronDownIcon, ChevronRightIcon, InboxIcon } from "./icons";
import { useEscape, useOutsideClick } from "./ui";

function reasonTitle(reason: InboxItem["reason"]): string {
  switch (reason) {
    case "computer": return t("device_computer_use", "Computer use");
    case "permission": return t("inbox_permission", "Permission");
    case "question": return t("inbox_question", "Question");
    case "waiting": return t("device_state_waiting", "Waiting for you");
    case "failed": return t("inbox_failed", "Failed");
    case "unread": return t("unread", "Unread");
    case "working": return t("device_state_working", "Working");
  }
}

export function Inbox() {
  const open = useStore((s) => s.showInbox);
  const state = useStore((s) => s.state);
  const runs = useStore((s) => s.runs);
  const unread = useStore((s) => s.unread);
  const startedHere = useStore((s) => s.startedHere);
  const computers = useRemote((s) => s.computers);
  const connected = useRemote((s) => !s.link || s.link.state === "connected");
  const { items, working } = useMemo(() => sessionInbox({ state, runs, unread, startedHere }, computers, connected),
    [state, runs, unread, startedHere, computers, connected]);
  const [expanded, setExpanded] = useState(false);
  const wrapper = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const close = () => storeSet({ showInbox: false });
  useOutsideClick(wrapper, close, open);
  useEscape(() => { close(); trigger.current?.focus(); }, open);
  useEffect(() => {
    if (open) panel.current?.focus();
    else setExpanded(false);
  }, [open]);
  const title = t("inbox_title", "Inbox");

  const row = (item: InboxItem) => (
    <button key={item.id} className="menu-item" onClick={() => { close(); openInboxItem(item); }}
      aria-current={item.taskID === state.selectedConversationID ? "true" : undefined}>
      <span className="min-w-0 flex-1">
        <span className="block truncate">{item.title}</span>
        <span className="block truncate text-xs text-muted">
          <span className={item.reason === "failed" ? "text-bad" : item.reason === "working" ? "" : "text-accent"}>{reasonTitle(item.reason)}</span>
          {item.location && " · " + item.location}
        </span>
      </span>
      {item.at > 0 && <span className="text-xs text-muted">{compactAge(item.at)}</span>}
    </button>
  );
  return (
    <div className="no-drag relative" ref={wrapper}>
      <button className="icon-btn relative" ref={trigger} title={title} aria-label={title} aria-expanded={open}
        aria-haspopup="dialog" onClick={() => storeSet({ showInbox: !open })}>
        <InboxIcon size={17} />
        {items.length > 0 &&
          <span className="absolute -right-1 -top-0.5 rounded-full bg-accent px-1 text-[10px] font-semibold text-canvas">{items.length}</span>}
      </button>
      {open && (
        <div ref={panel} role="dialog" aria-label={title} tabIndex={-1}
          className="menu absolute left-0 top-full z-40 mt-1 max-h-[75vh] w-80 overflow-y-auto outline-none">
          <div className="flex items-center justify-between gap-1 border-b border-line px-2 py-1.5">
            <strong className="text-sm">{title}</strong>
            <button className="text-xs text-muted hover:text-ink" onClick={nextInbox}>
              {t("inbox_next", "Next in Inbox")} · Ctrl+Alt+I
            </button>
          </div>
          {items.length ? items.map(row) :
            <div className="p-3 text-center text-sm text-muted">{t("inbox_empty", "You’re all caught up.")}</div>}
          {working.length > 0 && <>
            <button className="menu-item" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
              {expanded ? <ChevronDownIcon size={14} /> : <ChevronRightIcon size={14} />}
              {reasonTitle("working")} · {working.length}
            </button>
            {expanded && working.map(row)}
          </>}
        </div>
      )}
    </div>
  );
}
