// The command palette (Ctrl+Shift+P) and task search (Ctrl+K): type to filter, arrows to move, Enter
// to run or open — the macOS CommandPalette.
import { useMemo, useState } from "react";
import { CommandIndex, mergedCatalog, requiresArguments, type SlashCommand, isSkill } from "@shared/commands";
import { t } from "@shared/l10n";
import { compactAge, projectName, searchTasks, type Conversation } from "@shared/state";
import { currentRun, selectTask, setDraft, storeSet, useStore } from "../store/store";
import { executeCommand } from "../store/actions";
import { BoltIcon, SearchIcon, SparkIcon } from "./icons";
import { useEscape, useListNavigation } from "./ui";

export function CommandPalette({ mode }: { mode: "commands" | "tasks" }) {
  const close = () => storeSet({ palette: null });
  useEscape(close);
  return (
    <div className="overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div className="sheet w-[min(620px,92vw)]" role="dialog" aria-label={mode === "commands" ? t("command_palette", "Command palette") : t("search_tasks", "Search tasks")} data-testid="palette" data-mode={mode}>
        {mode === "commands" ? <Commands onClose={close} /> : <Tasks onClose={close} />}
      </div>
    </div>
  );
}

function Commands({ onClose }: { onClose: () => void }) {
  const [query, setQuery] = useState("");
  const run = useStore((s) => currentRun(s));
  const catalog = useMemo(() => mergedCatalog(run.commands, run.availableTools).filter((c) => !c.isHidden), [run.commands, run.availableTools]);
  const index = useMemo(() => new CommandIndex(catalog), [catalog]);
  const matches = useMemo(() => index.matches(query.replace(/^\//, "")).slice(0, 200), [index, query]);
  const pick = (command: SlashCommand) => {
    onClose();
    // As CommandPalette.swift: a command that needs an argument, or a skill that takes one, waits for it.
    if (requiresArguments(command) || (isSkill(command) && !!command.argumentHint)) {
      setDraft(`/${command.name} `);
      window.dispatchEvent(new Event("crok:focus-composer"));
      return;
    }
    executeCommand(command.name);
  };
  const nav = useListNavigation(matches, pick);
  return (
    <>
      <SearchField value={query} onChange={setQuery} onKeyDown={nav.onKeyDown} placeholder={t("palette_placeholder", "Type a command or skill…")} />
      <div className="max-h-[60vh] overflow-y-auto p-1" role="listbox">
        {matches.length === 0 ? <div className="p-6 text-center text-[13px] text-muted">{t("no_matching_commands", "No matching commands.")}</div> : null}
        {matches.map((command, i) => (
          <button
            key={`${command.source}:${command.name}`}
            role="option"
            aria-selected={i === nav.index}
            className="menu-item"
            data-active={i === nav.index}
            onMouseEnter={() => nav.setIndex(i)}
            onClick={() => pick(command)}
            data-testid="palette-item"
            data-command={command.name}
          >
            <span className="w-4 text-muted">{command.skillPath !== undefined ? <SparkIcon size={13} /> : <BoltIcon size={13} />}</span>
            <span className="mono shrink-0">/{command.name}</span>
            <span className="min-w-0 flex-1 truncate text-xs text-muted">{command.description}</span>
            <span className="shrink-0 text-[10px] uppercase text-muted">{command.source}</span>
          </button>
        ))}
      </div>
    </>
  );
}

function Tasks({ onClose }: { onClose: () => void }) {
  const [query, setQuery] = useState("");
  const state = useStore((s) => s.state);
  const tasks: Conversation[] = useMemo(
    () => (query.trim() ? searchTasks(state, query) : [...state.conversations].sort((a, b) => b.updatedAt - a.updatedAt)).slice(0, 200),
    [state, query],
  );
  const projects = useMemo(() => new Map(state.projects.map((p) => [p.id, projectName(p.path)])), [state.projects]);
  const pick = (task: Conversation) => { onClose(); selectTask(task.id); };
  const nav = useListNavigation(tasks, pick);
  return (
    <>
      <SearchField value={query} onChange={setQuery} onKeyDown={nav.onKeyDown} placeholder={t("search_all_tasks", "Search all tasks")} />
      <div className="max-h-[60vh] overflow-y-auto p-1" role="listbox">
        {tasks.length === 0 ? <div className="p-6 text-center text-[13px] text-muted">{t("no_matching_tasks", "No matching tasks.")}</div> : null}
        {tasks.map((task, i) => (
          <button key={task.id} role="option" aria-selected={i === nav.index} className="menu-item" data-active={i === nav.index} onMouseEnter={() => nav.setIndex(i)} onClick={() => pick(task)} data-testid="palette-item">
            <span className="min-w-0 flex-1 truncate">{task.title}</span>
            <span className="truncate text-xs text-muted">{task.remote ? task.remote.computer : projects.get(task.projectID) ?? ""}{task.isArchived ? ` · ${t("archived", "Archived")}` : ""}</span>
            <span className="w-8 shrink-0 text-right text-[11px] text-muted">{compactAge(task.updatedAt)}</span>
          </button>
        ))}
      </div>
    </>
  );
}

function SearchField({ value, onChange, onKeyDown, placeholder }: { value: string; onChange: (v: string) => void; onKeyDown: (e: React.KeyboardEvent) => void; placeholder: string }) {
  return (
    <div className="flex items-center gap-2 border-b border-line px-4 py-3">
      <SearchIcon size={16} className="text-muted" />
      <input autoFocus className="min-w-0 flex-1 bg-transparent text-[15px] outline-none placeholder:text-muted" value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} onKeyDown={onKeyDown} data-testid="palette-input" />
    </div>
  );
}
