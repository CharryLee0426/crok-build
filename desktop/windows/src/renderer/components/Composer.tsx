// The prompt box: text, the slash-command menu, photos and files, the queue of follow-ups, and the bar
// of model, thinking level, permissions, plan mode, token meter and context ring — the macOS
// ComposerView, ComposerCommands and ComposerQueue.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ClipboardEvent, DragEvent, KeyboardEvent as ReactKeyboardEvent } from "react";
import { CommandIndex, commandIcon, isSkill, mergedCatalog, requiresArguments, type SlashCommand } from "@shared/commands";
import { executeCommand } from "../store/actions";
import { PERMISSION_MODES, type PermissionMode } from "@shared/config";
import { reasoningName, t } from "@shared/l10n";
import { filterModels, type ModelOption } from "@shared/session";
import { addAttachments, baseName, formatBytes, isImagePath, mimeTypeFor, ATTACHMENT_LIMIT, type PromptAttachment } from "@shared/prompt";
import { contextFraction, contextHelp, contextLevel, formatCount, formatPercent, formatRate, readoutHelp } from "@shared/tokens";
import { newId } from "@shared/transcript";
import { EMPTY,
  bridge, cancel, currentAttachments, currentRun, interject, openSheet, removeQueued, selectedProject, selectedTask, send, setAttachments,
  setBanner, setDraft, setModel, setReasoning, setSessionOption, storeSet, useStore,
} from "../store/store";
import { useComposer, modeDetail, modeTitle, setFollowUpBehavior, setPermissionMode } from "../store/composer";
import {
  ArrowUpIcon, ChevronDownIcon, FileIcon, FolderIcon, PaperclipIcon, PhotoIcon, PlanIcon, SearchIcon, ShieldIcon, SparkIcon, StopIcon, XIcon,
  BoltIcon, TrashIcon, SendIcon,
} from "./icons";
import { GitFooter } from "./GitFooter";
import { ModelLogo } from "./ModelLogo";
import { MenuList, Popover, Spinner, useListNavigation, type MenuEntry } from "./ui";

export function Composer() {
  const draft = useStore((s) => s.draft);
  const run = useStore((s) => currentRun(s));
  const task = useStore(selectedTask);
  const project = useStore(selectedProject);
  const attachments = useStore((s) => currentAttachments(s));
  const multiline = useStore((s) => s.prefs.multiline);
  const vimMode = useStore((s) => s.prefs.vimMode);
  const followUp = useComposer((c) => c.followUp);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const [menuIndex, setMenuIndex] = useState(0);
  const [menuDismissed, setMenuDismissed] = useState<string | null>(null);
  const [vimNormal, setVimNormal] = useState(false);
  const [dragging, setDragging] = useState(false);

  const catalog = useMemo(() => mergedCatalog(run.commands, run.availableTools), [run.commands, run.availableTools]);
  const index = useMemo(() => new CommandIndex(catalog.filter((c) => !c.isHidden)), [catalog]);
  const slash = /^\/(\S*)$/.exec(draft);
  const matches = slash && menuDismissed !== draft ? index.matches(slash[1]).slice(0, 60) : [];
  const menuOpen = matches.length > 0;
  useEffect(() => { setMenuIndex(0); }, [slash?.[1]]);

  // Focus the prompt when the task changes, and on Ctrl+U / pickers from the menu.
  useEffect(() => { inputRef.current?.focus(); }, [task?.id, project?.id]);
  useEffect(() => {
    const attach = () => void chooseFiles();
    const focus = () => inputRef.current?.focus();
    window.addEventListener("crok:attach", attach);
    window.addEventListener("crok:focus-composer", focus);
    return () => { window.removeEventListener("crok:attach", attach); window.removeEventListener("crok:focus-composer", focus); };
  }, []);

  // Grow with the text, up to 40% of the window.
  useEffect(() => {
    const element = inputRef.current;
    if (!element) return;
    element.style.height = "auto";
    element.style.height = `${Math.min(element.scrollHeight, window.innerHeight * 0.4)}px`;
  }, [draft]);

  // Like the macOS composer: a command that needs an argument (or a skill that takes one) waits for
  // it; anything else runs now, or mid-turn goes through the prompt like typed text.
  const complete = useCallback((command: SlashCommand) => {
    const wantsArguments = requiresArguments(command) || (isSkill(command) && !!command.argumentHint);
    if (currentRun().isRunning && !wantsArguments) {
      setDraft(`/${command.name}`);
      setMenuDismissed(`/${command.name}`);
      void send();
      return;
    }
    if (wantsArguments) {
      setDraft(`/${command.name} `);
      setMenuDismissed(`/${command.name} `);
      inputRef.current?.focus();
      return;
    }
    setDraft("");
    setMenuDismissed(null);
    executeCommand(command.name);
  }, []);

  const submit = () => {
    if (run.isRunning && followUp === "steer" && draft.trim() && !draft.startsWith("/") && task) {
      // Steer: the prompt joins the running turn.
      const entry = { id: newId(), text: draft.trim(), attachments: [] };
      storeSet((s) => ({ runs: { ...s.runs, [task.id]: { ...s.runs[task.id], queue: [...(s.runs[task.id]?.queue ?? []), entry] } } }));
      setDraft("");
      void interject(task.id, entry.id);
      return;
    }
    void send();
  };

  const onKeyDown = (event: ReactKeyboardEvent<HTMLTextAreaElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (vimMode && handleVim(event, vimNormal, setVimNormal)) return;
    if (menuOpen) {
      if (event.key === "ArrowDown") { event.preventDefault(); setMenuIndex((i) => (i + 1) % matches.length); return; }
      if (event.key === "ArrowUp") { event.preventDefault(); setMenuIndex((i) => (i - 1 + matches.length) % matches.length); return; }
      if (event.key === "Tab") { event.preventDefault(); const c = matches[menuIndex]; if (c) { setDraft(`/${c.name}${c.argumentHint ? " " : ""}`); setMenuDismissed(`/${c.name}${c.argumentHint ? " " : ""}`); } return; }
      if (event.key === "Escape") { event.preventDefault(); setMenuDismissed(draft); return; }
      if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); const c = matches[menuIndex]; if (c) complete(c); return; }
    }
    if (event.key.toLowerCase() === "j" && event.ctrlKey && !event.shiftKey && !event.altKey) { event.preventDefault(); insertNewline(inputRef.current); return; }
    if (event.key === "Enter") {
      const sendKey = multiline ? event.ctrlKey || event.metaKey : !event.shiftKey && !event.ctrlKey && !event.altKey;
      if (sendKey) { event.preventDefault(); submit(); return; }
      if (multiline && !event.shiftKey) return;
    }
    if (event.key === "Escape" && run.isRunning && !draft) { event.preventDefault(); cancel(); }
  };

  const onPaste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    const files = [...event.clipboardData.files];
    if (!files.length) return;
    event.preventDefault();
    void addFiles(files);
  };

  const onDrop = (event: DragEvent) => {
    event.preventDefault();
    setDragging(false);
    void addFiles([...event.dataTransfer.files]);
  };

  const placeholder = run.isRunning
    ? followUp === "steer" ? t("placeholder_steer", "Steer Crok while it works…") : t("placeholder_queue", "Queue a follow-up…")
    : task ? t("placeholder_continue", "Continue the conversation…") : t("placeholder_new", "Ask Crok to build, fix, or explore anything…");
  const canSend = (draft.trim().length > 0 || attachments.length > 0) && !!project && !run.isConfiguring;

  return (
    <div className="mx-auto w-full max-w-[860px] px-6 pb-4" data-testid="composer">
      {run.queue.length && task ? <QueueList conversationID={task.id} /> : null}
      <div
        className={`relative rounded-2xl border bg-input shadow-sm transition-colors ${dragging ? "border-accent" : "border-line"} focus-within:border-accent/70`}
        onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
      >
        {menuOpen ? <SlashMenu commands={matches} active={menuIndex} onHover={setMenuIndex} onPick={complete} /> : null}
        {attachments.length ? <AttachmentStrip attachments={attachments} /> : null}
        <textarea
          ref={inputRef}
          rows={1}
          value={draft}
          placeholder={placeholder}
          onChange={(e) => { setDraft(e.target.value); if (menuDismissed && e.target.value !== menuDismissed) setMenuDismissed(null); }}
          onKeyDown={onKeyDown}
          onPaste={onPaste}
          readOnly={vimMode && vimNormal}
          className={`selectable block max-h-[40vh] min-h-[52px] w-full resize-none bg-transparent px-4 pt-3.5 pb-1 text-[14px] leading-relaxed outline-none placeholder:text-muted ${vimMode && vimNormal ? "caret-transparent" : ""}`}
          aria-label={t("prompt", "Prompt")}
          data-testid="prompt-input"
          spellCheck
        />
        <div className="flex items-center gap-1 px-2 pb-2">
          <AttachMenu />
          <ModelPicker />
          <ReasoningPicker />
          <PermissionPicker />
          <PlanToggle />
          {vimMode ? <span className="chip mono !text-[10px]">{vimNormal ? "NORMAL" : "INSERT"}</span> : null}
          <span className="flex-1" />
          <TokenMeterView />
          <ContextRing />
          {run.isRunning ? (
            <>
              {draft.trim() ? (
                <button className="icon-btn !h-8 !w-8 !rounded-full bg-hover" title={followUp === "steer" ? t("followup_steer", "Steer") : t("followup_queue", "Queue")} onClick={submit} data-testid="queue-send">
                  <SendIcon size={15} />
                </button>
              ) : null}
              <button className="flex h-8 w-8 items-center justify-center rounded-full bg-ink text-canvas" title={t("stop_windows", "Stop · Ctrl+.")} onClick={() => cancel()} data-testid="stop-button">
                <StopIcon size={14} />
              </button>
            </>
          ) : (
            <button
              className="flex h-8 w-8 items-center justify-center rounded-full bg-accent text-canvas disabled:opacity-40"
              disabled={!canSend}
              title={t("send", "Send")}
              onClick={submit}
              data-testid="send-button"
            >
              {run.isConfiguring ? <Spinner size={14} /> : <ArrowUpIcon size={16} />}
            </button>
          )}
        </div>
      </div>
      <StatusLine />
      <GitFooter />
    </div>
  );
}

function insertNewline(element: HTMLTextAreaElement | null): void {
  if (!element) return;
  // Edit the field itself, as typing does: the next key lands after the newline however fast it comes,
  // and Ctrl+Z undoes it. insertText fires the input event that updates the draft.
  element.focus();
  if (document.execCommand?.("insertText", false, "\n")) return;
  element.setRangeText("\n", element.selectionStart, element.selectionEnd, "end");
  setDraft(element.value);
}

/** A small vi-style normal mode for /vim-mode: Esc leaves insert mode; i a A I o enter it; h l 0 $ w b x move and delete. */
function handleVim(event: ReactKeyboardEvent<HTMLTextAreaElement>, normal: boolean, setNormal: (v: boolean) => void): boolean {
  const element = event.currentTarget;
  if (!normal) {
    if (event.key === "Escape" && element.value) { event.preventDefault(); setNormal(true); return true; }
    return false;
  }
  if (event.key === "Enter") return false;
  if (event.ctrlKey || event.metaKey || event.altKey) return false;
  event.preventDefault();
  const value = element.value;
  let position = element.selectionStart;
  const lineStart = value.lastIndexOf("\n", position - 1) + 1;
  const lineEndRaw = value.indexOf("\n", position);
  const lineEnd = lineEndRaw === -1 ? value.length : lineEndRaw;
  const move = (to: number) => { element.selectionStart = element.selectionEnd = Math.max(0, Math.min(value.length, to)); };
  switch (event.key) {
    case "i": setNormal(false); return true;
    case "a": move(position + 1); setNormal(false); return true;
    case "A": move(lineEnd); setNormal(false); return true;
    case "I": move(lineStart); setNormal(false); return true;
    case "o": { const next = value.slice(0, lineEnd) + "\n" + value.slice(lineEnd); setDraft(next); requestAnimationFrame(() => move(lineEnd + 1)); setNormal(false); return true; }
    case "h": move(position - 1); return true;
    case "l": move(position + 1); return true;
    case "0": move(lineStart); return true;
    case "$": move(lineEnd); return true;
    case "w": { const m = /\s+\S/.exec(value.slice(position)); move(m ? position + m.index + m[0].length - 1 : value.length); return true; }
    case "b": { const before = value.slice(0, position).replace(/\S+\s*$/, ""); move(before.length); return true; }
    case "x": { if (position < value.length) { setDraft(value.slice(0, position) + value.slice(position + 1)); requestAnimationFrame(() => move(position)); } return true; }
    case "j": { const next = value.indexOf("\n", position); if (next >= 0) move(next + 1 + (position - lineStart)); return true; }
    case "k": { if (lineStart > 0) { const prevStart = value.lastIndexOf("\n", lineStart - 2) + 1; move(prevStart + (position - lineStart)); } return true; }
    default: position = element.selectionStart; return true;
  }
}

async function addFiles(files: File[]): Promise<void> {
  const prepared: PromptAttachment[] = [];
  for (const file of files) {
    const path = (() => { try { return bridge().fs.pathForFile(file); } catch { return ""; } })();
    if (path) {
      const [stat] = await bridge().fs.stat([path]);
      if (stat?.isDirectory) { prepared.push({ id: newId(), kind: "folder", name: stat.name, path }); continue; }
      if (isImagePath(path)) {
        const image = await bridge().fs.readImage(path);
        prepared.push(image
          ? { id: newId(), kind: "image", name: baseName(path), path, data: image.data, mimeType: image.mimeType, thumbnail: image.thumbnail, pixelWidth: image.width, pixelHeight: image.height, byteCount: image.byteCount }
          : { id: newId(), kind: "image", name: baseName(path), path, failure: t("image_unreadable", "This image could not be read.") });
        continue;
      }
      prepared.push({ id: newId(), kind: "file", name: baseName(path), path, byteCount: stat?.size, mimeType: mimeTypeFor(path) });
      continue;
    }
    // A pasted image has no file on disk: its bytes are prepared here.
    if (file.type.startsWith("image/")) {
      const data = await blobToBase64(file);
      const image = await bridge().fs.prepareImage(data, file.type);
      if (image) prepared.push({ id: newId(), kind: "image", name: file.name || t("pasted_image", "Pasted image"), data: image.data, mimeType: image.mimeType, thumbnail: image.thumbnail, pixelWidth: image.width, pixelHeight: image.height, byteCount: image.byteCount });
    }
  }
  if (!prepared.length) return;
  const { list, refused } = addAttachments(currentAttachments(), prepared);
  setAttachments(list);
  if (refused) setBanner(t("attachment_limit", "Up to {count} attachments can go with one prompt.", { count: ATTACHMENT_LIMIT }));
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ""));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

async function chooseFiles(images = false): Promise<void> {
  const paths = await bridge().dialog.openFiles({ images });
  if (!paths.length) return;
  await addPaths(paths);
}

export async function addPaths(paths: string[]): Promise<void> {
  const stats = await bridge().fs.stat(paths);
  const prepared: PromptAttachment[] = [];
  for (const stat of stats) {
    if (stat.isDirectory) prepared.push({ id: newId(), kind: "folder", name: stat.name, path: stat.path });
    else if (isImagePath(stat.path)) {
      const image = await bridge().fs.readImage(stat.path);
      prepared.push(image
        ? { id: newId(), kind: "image", name: stat.name, path: stat.path, data: image.data, mimeType: image.mimeType, thumbnail: image.thumbnail, pixelWidth: image.width, pixelHeight: image.height, byteCount: image.byteCount }
        : { id: newId(), kind: "image", name: stat.name, path: stat.path, failure: t("image_unreadable", "This image could not be read.") });
    } else prepared.push({ id: newId(), kind: "file", name: stat.name, path: stat.path, byteCount: stat.size, mimeType: mimeTypeFor(stat.path) });
  }
  const { list, refused } = addAttachments(currentAttachments(), prepared);
  setAttachments(list);
  if (refused) setBanner(t("attachment_limit", "Up to {count} attachments can go with one prompt.", { count: ATTACHMENT_LIMIT }));
}

async function chooseFolder(): Promise<void> {
  const path = await bridge().dialog.openFolder();
  if (path) await addPaths([path]);
}

function AttachmentStrip({ attachments }: { attachments: PromptAttachment[] }) {
  return (
    <div className="flex flex-wrap gap-2 px-3 pt-3" data-testid="attachments">
      {attachments.map((attachment) => (
        <div key={attachment.id} className={`group relative flex items-center gap-2 rounded-lg border ${attachment.failure ? "border-bad" : "border-line"} bg-surface p-1 pr-2 text-xs`} title={attachment.failure ?? attachment.path ?? attachment.name} data-testid="attachment">
          {attachment.thumbnail ? <img src={attachment.thumbnail} alt="" className="h-9 w-9 rounded object-cover" /> : (
            <span className="flex h-9 w-9 items-center justify-center rounded bg-hover text-muted">{attachment.kind === "folder" ? <FolderIcon size={16} /> : attachment.kind === "image" ? <PhotoIcon size={16} /> : <FileIcon size={16} />}</span>
          )}
          <span className="max-w-40">
            <span className="block truncate">{attachment.name}</span>
            <span className="block text-[10px] text-muted">{attachment.failure ?? (attachment.byteCount ? formatBytes(attachment.byteCount) : attachment.kind)}</span>
          </span>
          <button className="absolute -right-1.5 -top-1.5 hidden h-5 w-5 items-center justify-center rounded-full border border-line bg-surface group-hover:flex" onClick={() => setAttachments(currentAttachments().filter((a) => a.id !== attachment.id))} aria-label={t("remove", "Remove")}>
            <XIcon size={11} />
          </button>
        </div>
      ))}
    </div>
  );
}

function SlashMenu({ commands, active, onHover, onPick }: { commands: SlashCommand[]; active: number; onHover: (i: number) => void; onPick: (c: SlashCommand) => void }) {
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => { listRef.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" }); }, [active]);
  return (
    <div ref={listRef} className="menu absolute bottom-full left-0 right-0 z-30 mb-2 max-h-72 overflow-y-auto" role="listbox" data-testid="slash-menu">
      {commands.map((command, index) => (
        <button
          key={`${command.source}:${command.name}`}
          data-index={index}
          role="option"
          aria-selected={index === active}
          className="menu-item"
          data-active={index === active}
          onMouseEnter={() => onHover(index)}
          onMouseDown={(e) => { e.preventDefault(); onPick(command); }}
          data-testid="slash-item"
          data-command={command.name}
        >
          <span className="w-4 text-muted">{commandIcon(command) === "sparkles" ? <SparkIcon size={13} /> : <BoltIcon size={13} />}</span>
          <span className="mono shrink-0 text-[13px]">/{command.name}</span>
          {command.argumentHint ? <span className="mono shrink-0 text-xs text-muted">{command.argumentHint}</span> : null}
          <span className="min-w-0 flex-1 truncate text-xs text-muted">{command.description}</span>
        </button>
      ))}
    </div>
  );
}

function QueueList({ conversationID }: { conversationID: string }) {
  const queue = useStore((s) => s.runs[conversationID]?.queue) ?? EMPTY;
  return (
    <div className="mb-2 space-y-1" data-testid="queue">
      {queue.map((entry, index) => (
        <div key={entry.id} className="card flex items-center gap-2 px-3 py-1.5 text-[13px]" data-testid="queue-entry">
          <span className="text-xs text-muted">{index + 1}</span>
          <span className="min-w-0 flex-1 truncate">{entry.text || entry.attachments.map((a) => a.name).join(", ")}</span>
          <button className="btn !py-0.5 !text-xs" title={t("followup_steer_detail", "Add it to the running turn.")} onClick={() => void interject(conversationID, entry.id)}>{t("followup_steer", "Steer")}</button>
          <button className="icon-btn !h-6 !w-6" title={t("remove", "Remove")} onClick={() => removeQueued(conversationID, entry.id)}><TrashIcon size={13} /></button>
        </div>
      ))}
    </div>
  );
}

function PickerButton({ label, title, icon, open, setOpen, children, testID, menuClassName = "min-w-60" }: {
  label: string; title: string; icon?: React.ReactNode; open: boolean; setOpen: (v: boolean) => void; children: React.ReactNode; testID?: string; menuClassName?: string;
}) {
  return (
    <div className="relative">
      <button className="flex h-7 max-w-48 items-center gap-1 rounded-md px-2 text-[12px] text-muted hover:bg-hover hover:text-ink" title={title} onClick={() => setOpen(!open)} data-testid={testID}>
        {icon}<span className="truncate">{label}</span><ChevronDownIcon size={11} />
      </button>
      <Popover open={open} onClose={() => setOpen(false)} anchor="top-left" className={menuClassName}>{children}</Popover>
    </div>
  );
}

function usePickerEvent(name: string, setOpen: (v: boolean) => void) {
  useEffect(() => {
    const listener = (event: Event) => { if ((event as CustomEvent<string>).detail === name) setOpen(true); };
    window.addEventListener("crok:open-picker", listener);
    return () => window.removeEventListener("crok:open-picker", listener);
  }, [name, setOpen]);
}

function AttachMenu() {
  const [open, setOpen] = useState(false);
  const entries: MenuEntry[] = [
    { id: "files", label: t("add_photos_files", "Add photos & files"), icon: <PaperclipIcon size={14} />, onSelect: () => void chooseFiles() },
    { id: "folder", label: t("add_folder", "Add folder"), icon: <FolderIcon size={14} />, onSelect: () => void chooseFolder() },
    { id: "commands", label: t("tools_commands", "Tools & commands"), icon: <BoltIcon size={14} />, separatorBefore: true, onSelect: () => storeSet({ palette: "commands" }) },
  ];
  return (
    <div className="relative">
      <button className="icon-btn" title={t("attach_windows", "Add photos & files · Ctrl+U")} onClick={() => setOpen(!open)} data-testid="attach-button"><PaperclipIcon size={16} /></button>
      <Popover open={open} onClose={() => setOpen(false)} anchor="top-left" className="min-w-56"><MenuList entries={entries} onDone={() => setOpen(false)} /></Popover>
    </div>
  );
}

function ModelPicker() {
  const run = useStore((s) => currentRun(s));
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  usePickerEvent("model", setOpen);
  const models = useMemo(() => filterModels(run.models, query), [run.models, query]);
  const pick = (model: ModelOption) => { setModel(model.id); setOpen(false); };
  const { index, setIndex, onKeyDown } = useListNavigation(models, pick);
  // Open on the current model, and after each query start at it if it still matches, else at the first result.
  useEffect(() => {
    if (!open) { setQuery(""); return; }
    const selected = models.findIndex((model) => model.id === run.modelID);
    setIndex(selected >= 0 ? selected : 0);
  }, [open, models, run.modelID, setIndex]);
  if (!run.models.length) return null;
  const current = run.models.find((m) => m.id === run.modelID);
  return (
    <PickerButton label={current?.name ?? t("choose_model", "Choose model")} title={t("model", "Model")} icon={current ? <ModelLogo model={current} size={14} /> : undefined} open={open} setOpen={setOpen} testID="model-picker" menuClassName="w-80">
      <div className="px-2 py-1 text-[11px] font-semibold uppercase text-muted">{t("model", "Model")}</div>
      <div className="relative px-1 pb-1">
        <SearchIcon size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
        <input
          autoFocus
          className="field w-full !pl-7"
          value={query}
          placeholder={t("search_models_placeholder", "Search models or providers")}
          aria-label={t("search_models_placeholder", "Search models or providers")}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={onKeyDown}
          data-testid="model-search"
          spellCheck={false}
        />
      </div>
      <div className="max-h-[60vh] overflow-y-auto outline-none" role="listbox" aria-label={t("model", "Model")}>
        {models.length === 0 ? (
          <div className="px-3 py-6 text-center text-[12px] text-muted" data-testid="model-empty">{t("no_matching_models", "No matching models")}</div>
        ) : null}
        {models.map((model, i) => (
          <button
            key={model.id}
            type="button"
            role="option"
            aria-selected={i === index}
            className="menu-item"
            data-active={i === index}
            data-checked={model.id === run.modelID}
            onMouseEnter={() => setIndex(i)}
            onClick={() => pick(model)}
            data-testid="model-option"
            data-model={model.id}
          >
            <ModelLogo model={model} size={16} />
            <span className="min-w-0 flex-1">
              <span className="block truncate">{model.name}</span>
              {model.id !== model.name ? <span className="block truncate text-xs text-muted">{model.id}</span> : null}
            </span>
            {model.id === run.modelID ? <span className="text-accent">✓</span> : null}
          </button>
        ))}
      </div>
    </PickerButton>
  );
}

function ReasoningPicker() {
  const run = useStore((s) => currentRun(s));
  const [open, setOpen] = useState(false);
  usePickerEvent("reasoning", setOpen);
  if (!run.reasoningOptions.length) return null;
  const current = run.reasoningOptions.find((o) => o.id === run.reasoningID);
  const entries: MenuEntry[] = run.reasoningOptions.map((option) => ({
    id: option.id, label: reasoningName(option.id, option.name), checked: option.id === run.reasoningID, onSelect: () => setReasoning(option.id),
  }));
  return (
    <PickerButton label={current ? reasoningName(current.id, current.name) : t("effort_default", "Default")} title={t("thinking_level", "Thinking level")} open={open} setOpen={setOpen} testID="reasoning-picker">
      <div className="px-2 py-1 text-[11px] font-semibold uppercase text-muted">{t("thinking_level", "Thinking level")}</div>
      <MenuList entries={entries} onDone={() => setOpen(false)} />
    </PickerButton>
  );
}

function PermissionPicker() {
  const mode = useComposer((c) => c.permissionMode);
  const autoAvailable = useComposer((c) => c.autoAvailable);
  const followUp = useComposer((c) => c.followUp);
  const [open, setOpen] = useState(false);
  const entries: MenuEntry[] = [
    ...PERMISSION_MODES.filter((m) => m !== "auto" || autoAvailable).map((m: PermissionMode) => ({
      id: m, label: modeTitle(m), detail: modeDetail(m), checked: m === mode, onSelect: () => void setPermissionMode(m),
    })),
    { id: "queue", label: t("followup_queue", "Queue"), detail: t("followup_queue_detail", "Send it after Crok finishes."), checked: followUp === "queue", separatorBefore: true, onSelect: () => void setFollowUpBehavior("queue") },
    { id: "steer", label: t("followup_steer", "Steer"), detail: t("followup_steer_detail", "Add it to the running turn."), checked: followUp === "steer", onSelect: () => void setFollowUpBehavior("steer") },
  ];
  return (
    <PickerButton label={modeTitle(mode)} title={t("permissions", "Permissions")} icon={<ShieldIcon size={13} className={mode === "always-approve" ? "text-bad" : ""} />} open={open} setOpen={setOpen} testID="permission-picker">
      <div className="px-2 py-1 text-[11px] font-semibold uppercase text-muted">{t("permissions", "Permissions")}</div>
      <MenuList entries={entries} onDone={() => setOpen(false)} />
    </PickerButton>
  );
}

function PlanToggle() {
  const run = useStore((s) => currentRun(s));
  const plan = run.modeID === "plan";
  if (!run.modes.some((m) => m.id === "plan") && !plan) return null;
  return (
    <button
      className={`flex h-7 items-center gap-1 rounded-md px-2 text-[12px] ${plan ? "bg-accent/15 text-accent" : "text-muted hover:bg-hover hover:text-ink"}`}
      aria-pressed={plan}
      title={t("plan_mode_windows", "Plan mode · Ctrl+Alt+P")}
      onClick={() => setSessionOption("mode", plan ? (run.modes.find((m) => m.id === "default")?.id ?? "default") : "plan")}
      data-testid="plan-toggle"
    >
      <PlanIcon size={13} /> {t("plan_mode_row", "Plan mode")}
    </button>
  );
}

function TokenMeterView() {
  const id = useStore((s) => s.state.selectedConversationID);
  const meter = useStore((s) => (id ? s.meters[id]?.meter ?? null : null));
  const running = useStore((s) => (id ? s.runs[id]?.isRunning ?? false : false));
  const [, tick] = useState(0);
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => tick((n) => n + 1), 500);
    return () => clearInterval(timer);
  }, [running]);
  const readout = meter?.readout(running) ?? null;
  if (!readout) return null;
  return (
    <button className="mono flex h-7 items-center gap-1.5 rounded-md px-2 text-[11px] text-muted hover:bg-hover" title={readoutHelp(readout)} onClick={() => openSheet({ kind: "usage", tab: "usage" })} data-testid="token-meter">
      <span>↑{formatCount(readout.inputTokens)}</span>
      <span>↓{formatCount(readout.outputTokens)}</span>
      {readout.cacheHitRate != null ? <span>{formatPercent(readout.cacheHitRate)}⚡</span> : null}
      {readout.rate ? <span>{formatRate(readout.rate)}</span> : null}
    </button>
  );
}

function ContextRing() {
  const id = useStore((s) => s.state.selectedConversationID);
  const usage = useStore((s) => (id ? s.meters[id]?.context ?? null : null));
  if (!usage) return null;
  const fraction = contextFraction(usage);
  const level = contextLevel(fraction);
  const color = level === "critical" ? "var(--c-red)" : level === "warning" ? "#d99a00" : "var(--c-accent)";
  const radius = 8;
  const circumference = 2 * Math.PI * radius;
  return (
    <button className="flex h-7 w-7 items-center justify-center rounded-md hover:bg-hover" title={contextHelp(usage)} onClick={() => openSheet({ kind: "usage", tab: "context" })} data-testid="context-ring" data-level={level}>
      <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
        <circle cx="10" cy="10" r={radius} fill="none" stroke="var(--c-line)" strokeWidth="2.5" />
        <circle cx="10" cy="10" r={radius} fill="none" stroke={color} strokeWidth="2.5" strokeDasharray={circumference} strokeDashoffset={circumference * (1 - Math.min(1, fraction ?? 0))} strokeLinecap="round" transform="rotate(-90 10 10)" />
      </svg>
    </button>
  );
}

/** Under the composer: what the task is doing and for how long. */
function StatusLine() {
  const run = useStore((s) => currentRun(s));
  const [, tick] = useState(0);
  useEffect(() => {
    if (!run.isRunning) return;
    const timer = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(timer);
  }, [run.isRunning]);
  if (!run.isRunning && run.phase !== "Needs attention" && run.phase !== "Disconnected") return <div className="h-5" />;
  const seconds = run.startedAt ? Math.max(0, Math.floor((Date.now() - run.startedAt) / 1000)) : 0;
  const elapsed = seconds >= 60 ? `${Math.floor(seconds / 60)}m ${seconds % 60}s` : `${seconds}s`;
  return (
    <div className="flex h-5 items-center gap-2 px-2 pt-1 text-[11px] text-muted" data-testid="status-line">
      {run.isRunning ? <Spinner size={10} /> : null}
      <span>{phaseText(run.phase)}</span>
      {run.isRunning ? <span>· {elapsed}</span> : null}
      {run.isRunning ? <span>· {t("stop_hint_windows", "Esc or Ctrl+. to stop")}</span> : null}
    </div>
  );
}

export function phaseText(phase: string): string {
  switch (phase) {
    case "Connecting": return t("phase_connecting", "Connecting…");
    case "Working": return t("phase_working", "Working…");
    case "Stopping": return t("phase_stopping", "Stopping…");
    case "Stopped": return t("phase_stopped", "Stopped");
    case "Ready": return t("phase_ready", "Ready");
    case "Needs attention": return t("phase_needs_attention", "Needs attention");
    case "Disconnected": return t("phase_disconnected", "Disconnected");
    case "Compacting": return t("compacting", "Compacting the conversation…");
    case "Starting": return t("phase_starting", "Starting…");
    default: return phase;
  }
}
