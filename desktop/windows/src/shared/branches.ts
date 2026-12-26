// The composer's branch picker: what to list for a search, and the branch each row creates or
// switches to (macOS BranchPickerPopover).
import type { GitBranches } from "./ipc";

export type BranchItemKind = "create" | "local" | "remote";

export interface BranchItem {
  kind: BranchItemKind;
  /** The text shown and, for a new branch, the name typed so far with spaces turned into hyphens. */
  name: string;
  key: string;
}

export interface BranchChoices {
  /** A new branch the query would create; null when blank or already a local branch. */
  create: string | null;
  local: string[];
  remote: string[];
  /** Create row, then local branches, then remote branches. */
  items: BranchItem[];
}

/** The name a "create branch" row makes from what was typed. */
export function newBranchName(query: string): string {
  return query.trim().replace(/\s+/g, "-");
}

/** `origin/feature/login` → `feature/login`; a name without a remote stays as it is. */
export function localBranchName(remote: string): string {
  const slash = remote.indexOf("/");
  return slash >= 0 ? remote.slice(slash + 1) : remote;
}

export function branchChoices(branches: GitBranches, query: string): BranchChoices {
  const needle = query.trim().toLowerCase();
  const matches = (name: string) => !needle || name.toLowerCase().includes(needle);
  const local = branches.local.filter(matches);
  const remote = branches.remote.filter(matches);
  const proposed = newBranchName(query);
  const create = proposed && !branches.local.includes(proposed) ? proposed : null;
  const items: BranchItem[] = [
    ...(create ? [{ kind: "create" as const, name: create, key: `create:${create}` }] : []),
    ...local.map((name) => ({ kind: "local" as const, name, key: `local:${name}` })),
    ...remote.map((name) => ({ kind: "remote" as const, name, key: `remote:${name}` })),
  ];
  return { create, local, remote, items };
}

/** The branch to check out for a picker row: a remote branch as its local name, a new one with `create`. */
export function branchTarget(item: BranchItem): { name: string; create: boolean } {
  if (item.kind === "create") return { name: item.name, create: true };
  if (item.kind === "remote") return { name: localBranchName(item.name), create: false };
  return { name: item.name, create: false };
}
