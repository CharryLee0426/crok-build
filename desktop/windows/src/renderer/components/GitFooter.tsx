// Under the composer: the project's branch picker and the Git Graph button (macOS
// ComposerGitFooter and BranchPickerPopover).
import { useCallback, useEffect, useMemo, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent } from "react";
import { branchChoices, branchTarget, localBranchName, type BranchItem } from "@shared/branches";
import type { GitBranches, GitStatus } from "@shared/ipc";
import { t } from "@shared/l10n";
import { REMOTE_PROJECT_ID } from "@shared/state";
import { bridge, errorText, openSheet, selectedProject, setBanner, storeSet, useStore } from "../store/store";
import { BranchIcon, CheckIcon, ChevronDownIcon, CloudIcon, MergeIcon, PlusIcon } from "./icons";
import { Popover, Spinner } from "./ui";

export function GitFooter() {
  const project = useStore(selectedProject);
  const revision = useStore((s) => s.workspaceRevision);
  const running = useStore((s) => (s.state.selectedConversationID ? s.runs[s.state.selectedConversationID]?.isRunning ?? false : false));
  const projectBusy = useStore((s) => (project ? s.state.conversations.some((c) => c.projectID === project.id && s.runs[c.id]?.isRunning) : false));
  const [status, setStatus] = useState<GitStatus | null>(null);
  const [open, setOpen] = useState(false);

  const refresh = useCallback(() => {
    if (!project || project.id === REMOTE_PROJECT_ID) { setStatus(null); return; }
    void bridge().git.status(project.path).then(setStatus, () => setStatus(null));
  }, [project?.id, project?.path]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!project || project.id === REMOTE_PROJECT_ID) { setStatus(null); return; }
    let live = true;
    void bridge().git.status(project.path).then(
      (next) => { if (live) setStatus(next); },
      () => { if (live) setStatus(null); },
    );
    return () => { live = false; };
  }, [project?.id, project?.path, revision, running]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { setOpen(false); }, [project?.id]);

  if (!project || project.id === REMOTE_PROJECT_ID) return null;
  return (
    <div className="mt-1 flex h-[22px] items-center gap-1 px-1 text-[12px] text-muted" data-testid="composer-git-footer">
      {status?.isRepository ? (
        <>
          <div className="relative">
            <button
              className={`flex h-[22px] items-center gap-1.5 rounded-md px-1.5 text-[12px] font-medium hover:bg-hover hover:text-ink ${open ? "bg-hover text-ink" : ""}`}
              title={t("switch_branch", "Switch branch")}
              aria-label={`${status.branch ?? "HEAD"} · ${t("switch_branch", "Switch branch")}`}
              aria-haspopup="menu"
              aria-expanded={open}
              onClick={() => setOpen((value) => !value)}
              data-testid="git-branch-picker"
            >
              <BranchIcon size={13} />
              <span className="max-w-40 truncate">{status.branch ?? "HEAD"}</span>
              {status.ahead || status.behind ? <span className="text-[11px]">↑{status.ahead} ↓{status.behind}</span> : null}
              <ChevronDownIcon size={10} />
            </button>
            <BranchPicker path={project.path} status={status} open={open} onClose={() => setOpen(false)} busy={projectBusy} revision={revision} onSwitched={refresh} />
          </div>
          <button
            className="flex h-[22px] items-center gap-1.5 rounded-md px-1.5 text-[12px] font-medium hover:bg-hover hover:text-ink"
            title={t("git_graph_hint", "Browse commits, branches, and merges · /git-graph")}
            onClick={() => openSheet({ kind: "gitGraph" })}
            data-testid="git-graph-button"
          >
            <MergeIcon size={13} />
            <span>{t("git_graph", "Git Graph")}</span>
          </button>
        </>
      ) : status ? (
        <span className="flex h-[22px] items-center gap-1.5 px-1.5 font-medium" data-testid="no-repository">
          <BranchIcon size={13} />
          {t("no_repository", "No repository")}
        </span>
      ) : null}
    </div>
  );
}

function BranchPicker({ path, status, open, onClose, busy, revision, onSwitched }: {
  path: string; status: GitStatus; open: boolean; onClose: () => void; busy: boolean; revision: number; onSwitched: () => void;
}) {
  const [branches, setBranches] = useState<GitBranches | null>(null);
  const [loading, setLoading] = useState(false);
  const [query, setQuery] = useState("");
  const [highlighted, setHighlighted] = useState(0);
  const [working, setWorking] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setBranches(await bridge().git.branches(path));
    } catch (failure) {
      setError(errorText(failure));
    }
  }, [path]);

  useEffect(() => {
    if (!open) { setQuery(""); setHighlighted(0); setError(null); setWorking(null); return; }
    let live = true;
    setLoading(true);
    bridge().git.branches(path).then(
      (next) => { if (live) { setBranches(next); setLoading(false); } },
      (failure) => { if (live) { setError(errorText(failure)); setLoading(false); } },
    );
    return () => { live = false; };
  }, [open, path, revision]);

  useEffect(() => { setHighlighted(0); }, [query]);

  const choices = useMemo(
    () => branchChoices(branches ?? { current: status.branch, local: [], remote: [] }, query),
    [branches, query, status.branch],
  );
  const current = branches?.current ?? status.branch;
  const trimmed = query.trim();

  const activate = async (item: BranchItem) => {
    if (working) return;
    if (item.kind === "local" && item.name === current) { onClose(); return; }
    if (busy) return;
    const target = branchTarget(item);
    setWorking(item.key);
    setError(null);
    const result = await bridge().git.checkout(path, target.name, target.create);
    setWorking(null);
    if (result.code !== 0) {
      setError(result.stderr.trim() || t("git_checkout_failed", "Could not check out {branch}", { branch: target.name }));
      void load();
      return;
    }
    setBanner(t("git_switched", "✓ Switched to {branch}", { branch: target.name }), "success");
    storeSet((s) => ({ workspaceRevision: s.workspaceRevision + 1 }));
    onSwitched();
    onClose();
  };

  const onSearchKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setHighlighted((index) => Math.min(Math.max(0, choices.items.length - 1), index + 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setHighlighted((index) => Math.max(0, index - 1));
    } else if (event.key === "Enter") {
      event.preventDefault();
      const item = choices.items[highlighted];
      if (item) void activate(item);
    }
  };

  const create = choices.create;
  return (
    <Popover open={open} onClose={onClose} anchor="top-left" className="w-[360px]" testID="branch-popover">
      <div className="px-2 pb-1 pt-1.5 text-[13px] font-semibold">{t("switch_branch", "Switch branch")}</div>
      <div className="px-1 pb-1.5">
        <input
          autoFocus
          className="field w-full"
          value={query}
          placeholder={t("branch_search_placeholder", "Find or create a branch")}
          aria-label={t("branch_search_placeholder", "Find or create a branch")}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={onSearchKeyDown}
          data-testid="branch-search"
          spellCheck={false}
        />
      </div>
      {busy ? <div className="mx-2 mb-1.5 rounded-md bg-hover px-2 py-1.5 text-[12px]" data-testid="branch-busy">{t("branch_busy_notice", "Crok is working in this project. Switch branches when the task finishes.")}</div> : null}
      {error ? <div className="mx-2 mb-1.5 select-text whitespace-pre-wrap rounded-md border border-bad px-2 py-1.5 text-[12px] text-bad" data-testid="branch-error">{error}</div> : null}
      <div className="max-h-80 overflow-y-auto" role="listbox" aria-label={t("switch_branch", "Switch branch")}>
        {loading && !branches ? (
          <div className="flex items-center justify-center gap-2 py-6 text-[12px] text-muted"><Spinner size={12} />{t("loading", "Loading…")}</div>
        ) : !choices.items.length ? (
          <div className="px-3 py-6 text-center text-[12px] text-muted" data-testid="branch-empty">
            {trimmed ? t("branch_empty", "No branches match “{query}”.", { query: trimmed }) : t("no_matches", "No matches")}
          </div>
        ) : (
          <>
            {create ? (
              <button
                type="button"
                role="option"
                aria-selected={highlighted === 0}
                className="menu-item"
                data-active={highlighted === 0}
                data-testid="branch-create"
                disabled={!!working || busy}
                onMouseEnter={() => setHighlighted(0)}
                onClick={() => void activate({ kind: "create", name: create, key: `create:${create}` })}
              >
                <span className="flex w-4 justify-center text-accent"><PlusIcon size={13} /></span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{t("branch_create_named", "Create branch “{name}”", { name: create })}</span>
                  <span className="block truncate text-[11.5px] text-muted">{t("branch_create_from", "From {branch}, and switch to it", { branch: current ?? "HEAD" })}</span>
                </span>
                {working === `create:${create}` ? <Spinner size={12} /> : null}
              </button>
            ) : null}
            {choices.local.length ? <div className="px-2 pb-0.5 pt-2 text-[11px] font-semibold uppercase tracking-wide text-muted">{t("branch_local", "Local")}</div> : null}
            {choices.local.map((name) => {
              const item: BranchItem = { kind: "local", name, key: `local:${name}` };
              const index = choices.items.findIndex((entry) => entry.key === item.key);
              const isCurrent = name === current;
              return (
                <button
                  key={item.key}
                  type="button"
                  role="option"
                  aria-selected={highlighted === index}
                  aria-current={isCurrent ? "true" : undefined}
                  className="menu-item"
                  data-active={highlighted === index}
                  data-current={isCurrent}
                  data-testid="branch-option"
                  data-branch={name}
                  data-kind="local"
                  disabled={!!working || (busy && !isCurrent)}
                  onMouseEnter={() => setHighlighted(index)}
                  onClick={() => void activate(item)}
                >
                  <span className="flex w-4 justify-center text-muted">{isCurrent ? <CheckIcon size={13} className="text-accent" /> : <BranchIcon size={13} />}</span>
                  <span className="min-w-0 flex-1 truncate font-medium">{name}</span>
                  {working === item.key ? <Spinner size={12} /> : null}
                </button>
              );
            })}
            {choices.remote.length ? <div className="px-2 pb-0.5 pt-2 text-[11px] font-semibold uppercase tracking-wide text-muted">{t("git_remote_branches", "Remote")}</div> : null}
            {choices.remote.map((name) => {
              const item: BranchItem = { kind: "remote", name, key: `remote:${name}` };
              const index = choices.items.findIndex((entry) => entry.key === item.key);
              return (
                <button
                  key={item.key}
                  type="button"
                  role="option"
                  aria-selected={highlighted === index}
                  className="menu-item"
                  data-active={highlighted === index}
                  data-testid="branch-option"
                  data-branch={name}
                  data-kind="remote"
                  disabled={!!working || busy}
                  onMouseEnter={() => setHighlighted(index)}
                  onClick={() => void activate(item)}
                >
                  <span className="flex w-4 justify-center text-muted"><CloudIcon size={13} /></span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{name}</span>
                    <span className="block truncate text-[11.5px] text-muted">{localBranchName(name)}</span>
                  </span>
                  {working === item.key ? <Spinner size={12} /> : null}
                </button>
              );
            })}
          </>
        )}
      </div>
    </Popover>
  );
}
