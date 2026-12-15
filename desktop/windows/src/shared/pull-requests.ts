// GitHub pull requests for the Overview card (macOS PullRequestService): the `gh` CLI first (private
// repositories, checks, review state), then the public REST API.
export interface GitHubRepository { owner: string; name: string }
export const repoFullName = (r: GitHubRepository) => `${r.owner}/${r.name}`;
export const repoWebURL = (r: GitHubRepository) => `https://github.com/${r.owner}/${r.name}`;

export type PullRequestState = "open" | "draft" | "merged" | "closed";
export type CheckState = "passing" | "failing" | "pending" | "none";
export type ReviewState = "approved" | "changesRequested" | "reviewRequired" | "none";

export interface PullRequestInfo {
  number: number; title: string; url: string; state: PullRequestState; headBranch: string; baseBranch: string; author: string;
  reviewState: ReviewState; checkState: CheckState; additions: number | null; deletions: number | null; changedFiles: number | null;
  updatedAt: number | null; isCurrentBranch: boolean;
}

export interface PullRequestSnapshot {
  repository: GitHubRepository | null;
  pullRequests: PullRequestInfo[];
  source: "gh" | "api" | "unavailable";
  note: "authRequired" | "loadFailed" | null;
  fetchedAt: number;
}

export const GH_FIELDS = "number,title,url,state,isDraft,headRefName,baseRefName,author,reviewDecision,statusCheckRollup,additions,deletions,changedFiles,updatedAt";

type Obj = Record<string, unknown>;
const str = (v: unknown) => (typeof v === "string" ? v : "");
const int = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const date = (v: unknown) => { const d = typeof v === "string" ? Date.parse(v) : NaN; return Number.isNaN(d) ? null : d; };

/** HTTPS and SSH github.com remote URLs → owner/name. */
export function parseGitHubRemote(raw: string): GitHubRepository | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  let path: string;
  if (trimmed.startsWith("git@github.com:")) path = trimmed.slice("git@github.com:".length);
  else {
    try {
      const url = new URL(trimmed);
      const host = url.hostname.toLowerCase();
      if (host !== "github.com" && host !== "www.github.com") return null;
      path = url.pathname;
    } catch { return null; }
  }
  const parts = path.split("/").filter(Boolean);
  if (parts.length < 2) return null;
  const owner = parts[0];
  const name = parts[1].endsWith(".git") ? parts[1].slice(0, -4) : parts[1];
  if (!owner || !name || owner.includes("..") || name.includes("..")) return null;
  return { owner, name };
}

export function cleanBranchName(branch: string | null | undefined): string {
  const trimmed = (branch ?? "").trim();
  if (!trimmed || trimmed === "HEAD" || trimmed.startsWith("Detached ") || trimmed === "No repository") return "";
  return trimmed;
}

export function summarizeChecks(items: readonly Obj[]): CheckState {
  if (!items.length) return "none";
  let pending = false;
  let pass = false;
  for (const item of items) {
    const conclusion = str(item.conclusion).toUpperCase();
    const state = str(item.state).toUpperCase();
    const status = str(item.status).toUpperCase();
    if (["FAILURE", "TIMED_OUT", "CANCELLED", "ACTION_REQUIRED", "STARTUP_FAILURE", "ERROR"].includes(conclusion) || ["FAILURE", "ERROR"].includes(state)) return "failing";
    if (["QUEUED", "IN_PROGRESS", "PENDING", "WAITING", "REQUESTED"].includes(status) || ["PENDING", "EXPECTED"].includes(state) || (!conclusion && !state && status !== "COMPLETED")) pending = true;
    else if (["SUCCESS", "NEUTRAL", "SKIPPED"].includes(conclusion) || state === "SUCCESS") pass = true;
  }
  if (pending) return "pending";
  return pass ? "passing" : "none";
}

export function sortPullRequests(items: PullRequestInfo[]): PullRequestInfo[] {
  return [...items].sort((l, r) => {
    if (l.isCurrentBranch !== r.isCurrentBranch) return l.isCurrentBranch ? -1 : 1;
    if (l.updatedAt != null && r.updatedAt != null && l.updatedAt !== r.updatedAt) return r.updatedAt - l.updatedAt;
    return r.number - l.number;
  });
}

export function parseGHObject(item: Obj, currentBranch: string): PullRequestInfo | null {
  const number = int(item.number);
  if (number == null || typeof item.title !== "string") return null;
  const raw = (str(item.state) || "OPEN").toUpperCase();
  const state: PullRequestState = raw === "MERGED" ? "merged" : raw === "CLOSED" ? "closed" : item.isDraft === true ? "draft" : "open";
  const decision = str(item.reviewDecision).toUpperCase();
  const reviewState: ReviewState = decision === "APPROVED" ? "approved" : decision === "CHANGES_REQUESTED" ? "changesRequested" : decision === "REVIEW_REQUIRED" ? "reviewRequired" : "none";
  const headBranch = str(item.headRefName);
  return {
    number, title: item.title, url: str(item.url), state, headBranch, baseBranch: str(item.baseRefName),
    author: str((item.author as Obj | undefined)?.login), reviewState,
    checkState: summarizeChecks(Array.isArray(item.statusCheckRollup) ? (item.statusCheckRollup as Obj[]) : []),
    additions: int(item.additions), deletions: int(item.deletions), changedFiles: int(item.changedFiles), updatedAt: date(item.updatedAt),
    isCurrentBranch: !!currentBranch && headBranch === currentBranch,
  };
}

/** A JSON array of objects, as Swift's `as? [[String: Any]]` reads it: anything else is no list at all. */
function objectList(text: string): Obj[] {
  let list: unknown;
  try { list = JSON.parse(text); } catch { return []; }
  const isObject = (v: unknown) => typeof v === "object" && v !== null && !Array.isArray(v);
  return Array.isArray(list) && list.every(isObject) ? (list as Obj[]) : [];
}

export function parseGHJSON(text: string, currentBranch: string): PullRequestInfo[] {
  return sortPullRequests(objectList(text).map((item) => parseGHObject(item, currentBranch)).filter((p): p is PullRequestInfo => p !== null));
}

export function parseGitHubAPIJSON(text: string, currentBranch: string): PullRequestInfo[] {
  const parsed = objectList(text).map((item): PullRequestInfo | null => {
    const number = int(item.number);
    if (number == null || typeof item.title !== "string") return null;
    const merged = item.merged_at != null;
    const raw = (str(item.state) || "open").toLowerCase();
    const state: PullRequestState = merged ? "merged" : raw === "closed" ? "closed" : item.draft === true ? "draft" : "open";
    const headBranch = str((item.head as Obj | undefined)?.ref);
    return {
      number, title: item.title, url: str(item.html_url), state, headBranch, baseBranch: str((item.base as Obj | undefined)?.ref),
      author: str((item.user as Obj | undefined)?.login), reviewState: "none", checkState: "none",
      additions: int(item.additions), deletions: int(item.deletions), changedFiles: int(item.changed_files), updatedAt: date(item.updated_at),
      isCurrentBranch: !!currentBranch && headBranch === currentBranch,
    };
  }).filter((p): p is PullRequestInfo => p !== null);
  return sortPullRequests(parsed);
}
