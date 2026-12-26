// A task's conversation: prompts, replies (Markdown), thinking, tool calls with their output and
// images, A2UI cards and notices, following the stream while it is at the bottom — the macOS
// TranscriptView, TranscriptRowViews and TranscriptToolViews.
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import { deviceTitle } from "@shared/device-call";
import { t } from "@shared/l10n";
import { EXECUTING_COLORS, THINKING_COLORS, toolTitleSegments, toolTone } from "@shared/thinking";
import { statusKey, type Message, type MessageAttachment } from "@shared/transcript";
import { useStore, sendA2uiAction, openSheet, bridge } from "../store/store";
import { rateReply } from "../store/actions";
import { renderMarkdown } from "../markdown/markdown";
import { A2uiSurfaceView } from "./A2uiSurfaceView";
import {
  ArrowDownIcon, CheckIcon, CheckCircleFillIcon, ChevronDownIcon, ChevronRightIcon, CopyIcon, FileIcon, FolderIcon, PencilIcon, TerminalIcon, ThumbDownIcon, ThumbUpIcon,
  XCircleFillIcon, AlertIcon, GlobeIcon, PhoneIcon, ComputerIcon,
} from "./icons";
import { SpinnerLayer, ThinkingLiquid, ThinkingProgressBar, TurningSparkle } from "./ThinkingEffects";
import { useCopy } from "./ui";

const PAGE = 150;

export function Transcript({ conversationID, footer }: { conversationID: string; footer: ReactNode }) {
  const messages = useStore((s) => s.transcripts[conversationID]);
  const running = useStore((s) => s.runs[conversationID]?.isRunning ?? false);
  const compact = useStore((s) => s.prefs.compactConversation);
  const timestamps = useStore((s) => s.prefs.timestamps);
  const timeline = useStore((s) => s.prefs.timeline);
  const [limit, setLimit] = useState(PAGE);
  const scroller = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  const [atBottom, setAtBottom] = useState(true);
  const list = messages ?? [];
  const start = Math.max(0, list.length - limit);
  const shown = list.slice(start);
  const lastReplyIndex = useMemo(() => lastRepliesOfTurns(list), [list]);

  useEffect(() => { setLimit(PAGE); pinned.current = true; }, [conversationID]);

  // Follow the stream while the view is at the bottom.
  useLayoutEffect(() => {
    const element = scroller.current;
    if (element && pinned.current) element.scrollTop = element.scrollHeight;
  });

  const onScroll = useCallback(() => {
    const element = scroller.current;
    if (!element) return;
    const bottom = element.scrollHeight - element.scrollTop - element.clientHeight < 40;
    pinned.current = bottom;
    setAtBottom(bottom);
  }, []);

  // /jump and /find scroll to a message.
  useEffect(() => {
    const jump = (event: Event) => {
      const messageID = (event as CustomEvent<string>).detail;
      const index = list.findIndex((m) => m.id === messageID);
      if (index >= 0 && index < start) setLimit(list.length - index + 10);
      requestAnimationFrame(() => {
        const element = document.getElementById(`msg-${messageID}`);
        if (!element) return;
        pinned.current = false;
        element.scrollIntoView({ block: "center", behavior: "smooth" });
        element.classList.add("ring-2", "ring-accent");
        setTimeout(() => element.classList.remove("ring-2", "ring-accent"), 1600);
      });
    };
    window.addEventListener("crok:scroll-to", jump);
    return () => window.removeEventListener("crok:scroll-to", jump);
  }, [list, start]);

  const toBottom = () => {
    pinned.current = true;
    scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: "smooth" });
  };

  return (
    <div className="relative flex min-h-0 flex-1">
      <div ref={scroller} onScroll={onScroll} className={`min-h-0 flex-1 overflow-y-auto ${compact ? "compact" : ""}`} data-testid="transcript">
        <div className={`mx-auto flex max-w-[860px] flex-col px-6 pb-4 pt-4 ${compact ? "gap-2" : "gap-4"}`}>
          {start > 0 ? (
            <button className="btn mx-auto" onClick={() => setLimit((l) => l + PAGE)}>{t("show_earlier", "Show earlier messages ({count})", { count: start })}</button>
          ) : null}
          {shown.map((entry, offset) => (
            <MessageRow
              key={entry.id}
              entry={entry}
              conversationID={conversationID}
              isLast={start + offset === list.length - 1}
              running={running}
              rateable={lastReplyIndex.has(start + offset) && !(running && start + offset === list.length - 1)}
              timestamps={timestamps}
            />
          ))}
          {footer}
        </div>
      </div>
      {timeline && list.length ? <TimelineRail messages={list} /> : null}
      {!atBottom ? (
        <button className="absolute bottom-3 left-1/2 flex -translate-x-1/2 items-center gap-1 rounded-full border border-line bg-surface px-3 py-1 text-xs shadow" onClick={toBottom} data-testid="scroll-to-bottom">
          <ArrowDownIcon size={13} /> {t("jump_to_latest", "Latest")}
        </button>
      ) : null}
    </div>
  );
}

/** Indexes of each turn's last assistant reply, which carry the thumbs. */
function lastRepliesOfTurns(messages: Message[]): Set<number> {
  const out = new Set<number>();
  let last = -1;
  for (let i = 0; i < messages.length; i++) {
    if (messages[i].kind === "user") { if (last >= 0) out.add(last); last = -1; }
    else if (messages[i].kind === "assistant") last = i;
  }
  if (last >= 0) out.add(last);
  return out;
}

function TimelineRail({ messages }: { messages: Message[] }) {
  const prompts = messages.filter((m) => m.kind === "user");
  if (prompts.length < 2) return null;
  return (
    <div className="flex w-5 shrink-0 flex-col items-center justify-center gap-1 py-4" data-testid="timeline">
      {prompts.map((prompt, index) => (
        <button
          key={prompt.id}
          className="h-2 w-2 rounded-full bg-line hover:bg-accent"
          title={`${index + 1}. ${prompt.text.slice(0, 80)}`}
          onClick={() => window.dispatchEvent(new CustomEvent("crok:scroll-to", { detail: prompt.id }))}
        />
      ))}
    </div>
  );
}

const MessageRow = memo(function MessageRow({ entry, conversationID, isLast, running, rateable, timestamps }: {
  entry: Message; conversationID: string; isLast: boolean; running: boolean; rateable: boolean; timestamps: boolean;
}) {
  const time = timestamps && entry.createdAt ? <div className="mt-1 text-[11px] text-muted">{new Date(entry.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</div> : null;
  let body: ReactNode;
  switch (entry.kind) {
    case "user": body = <UserMessage entry={entry} />; break;
    case "assistant": body = <AssistantMessage entry={entry} rateable={rateable} streaming={isLast && running} />; break;
    case "thought": body = <ThoughtMessage entry={entry} active={isLast && running} />; break;
    case "tool": body = <ToolMessage entry={entry} running={running} />; break;
    case "a2ui": body = entry.a2uiSurface && entry.status !== "deleted" ? (
      <div className="card p-3" data-testid="a2ui-card">
        <A2uiSurfaceView rawText={JSON.stringify(entry.a2uiSurface)} title={entry.a2uiSurface.title} onAction={(action) => void sendA2uiAction(action, conversationID)} />
      </div>
    ) : null; break;
    default: body = <SystemMessage entry={entry} />;
  }
  return <div id={`msg-${entry.id}`} className="rounded-lg transition-shadow" data-kind={entry.kind} data-testid="message">{body}{time}</div>;
});

function UserMessage({ entry }: { entry: Message }) {
  const [copied, copy] = useCopy();
  return (
    <div className="group flex flex-col items-end">
      {entry.remoteFrom !== undefined ? <div className="mb-1 text-[11px] text-muted">{entry.remoteFrom ? t("remote_from", "from {name}", { name: entry.remoteFrom }) : t("remote_from_unnamed", "from your phone or the web")}</div> : null}
      {entry.attachments?.length ? <Attachments attachments={entry.attachments} align="end" /> : null}
      {entry.text ? (
        <div className="selectable max-w-[85%] whitespace-pre-wrap break-words rounded-2xl rounded-br-md bg-hover px-3.5 py-2 text-[14px]" data-testid="user-message">{entry.text}</div>
      ) : null}
      <div className="mt-1 flex gap-1 opacity-0 transition-opacity group-hover:opacity-100">
        <button className="icon-btn !h-6 !w-6" title={t("copy", "Copy")} onClick={() => copy(entry.text)}>{copied ? <CheckIcon size={13} /> : <CopyIcon size={13} />}</button>
        <button className="icon-btn !h-6 !w-6" title={t("edit_prompt", "Edit prompt")} onClick={() => openSheet({ kind: "editPrompt" })}><PencilIcon size={13} /></button>
      </div>
    </div>
  );
}

function AssistantMessage({ entry, rateable, streaming }: { entry: Message; rateable: boolean; streaming: boolean }) {
  const [copied, copy] = useCopy();
  const content = useMemo(() => renderMarkdown(entry.text), [entry.text]);
  return (
    <div className="group" data-testid="assistant-message">
      {entry.text ? <div className="md text-[14px]">{content}</div> : null}
      {entry.attachments?.length ? <Attachments attachments={entry.attachments} /> : null}
      {!streaming ? (
        <div className={`mt-1 flex gap-1 transition-opacity ${entry.rating ? "opacity-100" : "opacity-0 group-hover:opacity-100"}`}>
          <button className="icon-btn !h-6 !w-6" title={t("copy", "Copy")} onClick={() => copy(entry.text)} data-testid="copy-reply">{copied ? <CheckIcon size={13} /> : <CopyIcon size={13} />}</button>
          {rateable ? (
            <>
              <button className="icon-btn !h-6 !w-6" aria-pressed={entry.rating === 1} title={t("good_response", "Good response")} onClick={() => void rateReply(entry.id, entry.rating === 1 ? null : 1)} data-testid="thumbs-up"><ThumbUpIcon size={13} /></button>
              <button className="icon-btn !h-6 !w-6" aria-pressed={entry.rating === -1} title={t("bad_response", "Bad response")} onClick={() => { void rateReply(entry.id, entry.rating === -1 ? null : -1); if (entry.rating !== -1) openSheet({ kind: "feedback" }); }} data-testid="thumbs-down"><ThumbDownIcon size={13} /></button>
            </>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function useExpandNext(setOpen: (open: boolean) => void, open: boolean) {
  useEffect(() => {
    if (open) return;
    const listener = (event: Event) => {
      if ((event as CustomEvent).defaultPrevented) return;
      event.preventDefault();
      setOpen(true);
    };
    window.addEventListener("crok:expand-next", listener);
    return () => window.removeEventListener("crok:expand-next", listener);
  }, [open, setOpen]);
}

/** Four lines of the 14 px reasoning text: macOS `ThoughtPreview.height`. */
const THOUGHT_PREVIEW_HEIGHT = 108;
const FOLD_CHEVRON_STROKE = 2.2;

function FoldChevron({ open }: { open: boolean }) {
  return (
    <span className="fold-chevron" aria-hidden="true">
      {open ? <ChevronDownIcon size={12} strokeWidth={FOLD_CHEVRON_STROKE} /> : <ChevronRightIcon size={12} strokeWidth={FOLD_CHEVRON_STROKE} />}
    </span>
  );
}

/**
 * A reasoning block: folded to its header, open to its text, and while it streams folded, a glimpse
 * of its newest lines with the thinking colours around it — macOS `TranscriptThoughtRow`.
 */
function ThoughtMessage({ entry, active }: { entry: Message; active: boolean }) {
  const [open, setOpen] = useState(false);
  useExpandNext(setOpen, open);
  const content = useMemo(() => (open ? renderMarkdown(entry.text) : null), [open, entry.text]);
  const preview = useMemo(() => (!open && active && entry.text ? renderMarkdown(entry.text) : null), [open, active, entry.text]);
  const contentRef = useRef<HTMLDivElement>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  const [previewFull, setPreviewFull] = useState(false);
  // Reasoning streams: keep the open text and the folded glimpse at its newest lines.
  useLayoutEffect(() => {
    if (active && contentRef.current) contentRef.current.scrollTop = contentRef.current.scrollHeight;
  }, [active, content, entry.text]);
  useLayoutEffect(() => {
    const element = previewRef.current;
    if (!element) { setPreviewFull(false); return; }
    element.scrollTop = element.scrollHeight;
    setPreviewFull(element.scrollHeight >= THOUGHT_PREVIEW_HEIGHT - 1);
  }, [preview, entry.text]);
  const label = active ? `${t("thinking", "Thinking")}…` : t("thinking", "Thinking");
  const gradient = { "--thinking-gradient": `linear-gradient(90deg, ${THINKING_COLORS.join(", ")})` } as CSSProperties;
  return (
    <div className="thought" data-testid="thought" data-streaming={active ? "true" : "false"} style={gradient}>
      <ThinkingLiquid active={active} cornerRadius={12} kind="thinking">
        <div className="thought-card">
          <button type="button" className="fold-header" onClick={() => setOpen((v) => !v)} aria-expanded={open} aria-label={label} data-testid="thought-header">
            <FoldChevron open={open} />
            <span className="thought-title">
              <TurningSparkle turns={active} colored={active} />
              <span className={active ? "thinking-title-gradient" : "text-muted"} data-testid="thought-title">{label}</span>
            </span>
          </button>
          {open ? (
            <div className="thought-content" data-testid="thought-content">
              <div ref={contentRef} className="thought-body md thought-scroll selectable">{content}</div>
            </div>
          ) : null}
          {preview ? (
            <div
              className={`thought-preview${previewFull ? " thought-preview-fade" : ""}`}
              aria-label="Latest reasoning"
              data-testid="thought-preview"
              data-full={previewFull ? "true" : "false"}
            >
              <div ref={previewRef} className="thought-body md thought-preview-scroll">{preview}</div>
            </div>
          ) : null}
          {active ? (
            <div className="px-[14px] pb-2 pt-0.5">
              <ThinkingProgressBar />
            </div>
          ) : null}
        </div>
      </ThinkingLiquid>
    </div>
  );
}

function ToolTitleText({ text }: { text: string }) {
  const segments = useMemo(() => toolTitleSegments(text), [text]);
  return (
    <>
      {segments.map((segment, index) => {
        if (segment.kind === "code") return <code key={index}>{segment.text}</code>;
        if (segment.kind === "strong") return <strong key={index}>{segment.text}</strong>;
        if (segment.kind === "em") return <em key={index}>{segment.text}</em>;
        return <span key={index}>{segment.text}</span>;
      })}
    </>
  );
}

/**
 * A tool call: its title and status, folded over what it printed, with the images it returned in
 * sight under it. A green card when it completed, red when it failed, and while it runs a spinner
 * and a blue sweep like reasoning's — macOS `TranscriptToolRow`.
 */
function ToolMessage({ entry, running }: { entry: Message; running: boolean }) {
  const [open, setOpen] = useState(false);
  useExpandNext(setOpen, open || !entry.detail);
  const status = entry.status ?? "pending";
  const label = statusKey(status);
  const statusText = label.key ? t(label.key, label.en) : label.en;
  const tone = toolTone(status, running);
  const title = entry.device ? deviceTitle(entry.device) : entry.text;
  const waitingIcon = entry.device
    ? entry.device.phone ? <PhoneIcon size={14} /> : entry.device.computer ? <ComputerIcon size={14} /> : <GlobeIcon size={14} />
    : <TerminalIcon size={14} />;
  const attachments = entry.attachments?.length ? entry.attachments : undefined;
  const toneClass = `tool-tone-${tone}`;
  return (
    <div className="tool-row" data-testid="tool-call" data-status={status} data-tone={tone}>
      <ThinkingLiquid active={tone === "running"} cornerRadius={9} colors={EXECUTING_COLORS} kind="executing">
        <div className={`tool-card ${toneClass}`} data-tone={tone}>
          <button type="button" className="fold-header tool-header" onClick={() => setOpen((v) => !v)} aria-expanded={open} aria-label={`${title} — ${statusText}`} data-testid="tool-header">
            <FoldChevron open={open} />
            <span className={`fold-icon ${toneClass}`}>
              {tone === "running" ? <SpinnerLayer size={13} /> : tone === "completed" ? <CheckCircleFillIcon size={14} /> : tone === "failed" ? <XCircleFillIcon size={14} /> : waitingIcon}
            </span>
            <span className="tool-title" data-testid="tool-title">
              {entry.device ? title : <ToolTitleText text={title} />}
            </span>
            <span className={`tool-status ${toneClass}`} data-testid="tool-status">{statusText}</span>
          </button>
          {open && entry.detail ? (
            <div className="tool-detail" data-testid="tool-detail">
              <pre className="mono selectable">{entry.detail}</pre>
            </div>
          ) : null}
          {open && !entry.detail && !attachments ? (
            <div className="tool-no-output" data-testid="tool-no-output">{t("tool_no_output", "No additional output.")}</div>
          ) : null}
          {attachments ? (
            <div className="tool-attachments" data-testid="tool-attachments">
              <Attachments attachments={attachments} className="" />
            </div>
          ) : null}
        </div>
      </ThinkingLiquid>
    </div>
  );
}

function SystemMessage({ entry }: { entry: Message }) {
  const failure = /error|failed|could not|not found|refused/i.test(entry.text);
  return (
    <div className={`selectable mx-auto flex max-w-[90%] items-start gap-2 rounded-lg border px-3 py-2 text-[13px] ${failure ? "border-bad/40 text-bad" : "border-line text-muted"}`} data-testid="system-message">
      {failure ? <AlertIcon size={14} className="mt-0.5 shrink-0" /> : null}
      <span className="whitespace-pre-wrap break-words">{entry.text}</span>
    </div>
  );
}

function attachmentSource(attachment: MessageAttachment): string | null {
  if (attachment.thumbnail) return attachment.thumbnail;
  if (attachment.data && attachment.mimeType) return `data:${attachment.mimeType};base64,${attachment.data}`;
  if (attachment.path && attachment.kind === "image") return `file:///${attachment.path.replace(/\\/g, "/").replace(/^\/+/, "")}`;
  return null;
}

function Attachments({ attachments, align = "start", className = "mb-1" }: { attachments: MessageAttachment[]; align?: "start" | "end"; className?: string }) {
  const [viewing, setViewing] = useState<MessageAttachment | null>(null);
  return (
    <div className={`${className} flex flex-wrap gap-2 ${align === "end" ? "justify-end" : ""}`}>
      {attachments.map((attachment) => {
        const source = attachment.kind === "image" ? attachmentSource(attachment) : null;
        if (source) {
          return (
            <button key={attachment.id} className="overflow-hidden rounded-lg border border-line" onClick={() => setViewing(attachment)} title={attachment.name} data-testid="image-attachment">
              <img src={source} alt={attachment.name} className="max-h-40 max-w-[240px] object-cover" />
            </button>
          );
        }
        return (
          <button key={attachment.id} className="chip !text-[12px]" title={attachment.path ?? attachment.name} onClick={() => attachment.path && void bridge().shell.openPath(attachment.path)}>
            {attachment.kind === "folder" ? <FolderIcon size={12} /> : <FileIcon size={12} />} {attachment.name}
          </button>
        );
      })}
      {viewing ? <ImageViewer attachment={viewing} onClose={() => setViewing(null)} /> : null}
    </div>
  );
}

function ImageViewer({ attachment, onClose }: { attachment: MessageAttachment; onClose: () => void }) {
  useEffect(() => {
    const listener = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, [onClose]);
  const full = attachment.data && attachment.mimeType ? `data:${attachment.mimeType};base64,${attachment.data}` : attachmentSource(attachment);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-8" onClick={onClose} data-testid="image-viewer">
      {full ? <img src={full} alt={attachment.name} className="max-h-full max-w-full object-contain" onClick={(e) => e.stopPropagation()} /> : null}
      <div className="absolute right-4 top-4 flex gap-2">
        {attachment.path ? <button className="btn" onClick={(e) => { e.stopPropagation(); void bridge().shell.openPath(attachment.path!); }}>{t("open", "Open")}</button> : null}
        <button className="btn" onClick={onClose}>{t("close", "Close")}</button>
      </div>
    </div>
  );
}
