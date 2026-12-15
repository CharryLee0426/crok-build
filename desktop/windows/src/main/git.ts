// The Git operations the Changes tab, branch picker and Git Graph use, through the `git` command.
import { execFile } from "node:child_process";
import type { CliResult, GitBranches, GitCommit, GitFileStatus, GitStatus } from "../shared/ipc";

export function runGit(cwd: string, args: string[], timeoutMs = 30_000): Promise<CliResult> {
  return new Promise((resolve) => {
    execFile("git", ["-c", "core.quotepath=false", "-c", "color.ui=false", ...args],
      { cwd, timeout: timeoutMs, maxBuffer: 64 * 1024 * 1024, windowsHide: true, env: { ...process.env, GIT_TERMINAL_PROMPT: "0", LC_ALL: "C" } },
      (error, stdout, stderr) => {
        const code = error ? (typeof (error as NodeJS.ErrnoException & { code?: unknown }).code === "number" ? (error as unknown as { code: number }).code : 1) : 0;
        resolve({ code, stdout: String(stdout), stderr: String(stderr) || (error && !stderr ? error.message : "") });
      });
  });
}

/** Parses `git status --porcelain=v1 --branch -z`. */
export function parseStatus(output: string): GitStatus {
  const status: GitStatus = { isRepository: true, branch: null, upstream: null, ahead: 0, behind: 0, files: [] };
  const parts = output.split("\0");
  for (let i = 0; i < parts.length; i++) {
    const entry = parts[i];
    if (!entry) continue;
    if (entry.startsWith("## ")) {
      const header = entry.slice(3);
      const noCommits = header.match(/^No commits yet on (.+)$/) ?? header.match(/^Initial commit on (.+)$/);
      if (noCommits) { status.branch = noCommits[1]; continue; }
      const [names, tracking] = header.split(" [");
      const [branch, upstream] = names.split("...");
      status.branch = branch === "HEAD (no branch)" ? null : branch;
      status.upstream = upstream ?? null;
      if (tracking) {
        status.ahead = Number(tracking.match(/ahead (\d+)/)?.[1] ?? 0);
        status.behind = Number(tracking.match(/behind (\d+)/)?.[1] ?? 0);
      }
      continue;
    }
    const index = entry[0], worktree = entry[1];
    const file: GitFileStatus = { path: entry.slice(3), index, worktree };
    // The source of a rename or copy follows as its own item, in either column (` R` for an intent-to-add rename).
    if (index === "R" || index === "C" || worktree === "R" || worktree === "C") { file.original = parts[i + 1]; i += 1; }
    status.files.push(file);
  }
  return status;
}

export async function status(cwd: string): Promise<GitStatus> {
  const result = await runGit(cwd, ["status", "--porcelain=v1", "--branch", "-z", "--untracked-files=all"]);
  if (result.code !== 0) return { isRepository: false, branch: null, upstream: null, ahead: 0, behind: 0, files: [] };
  return parseStatus(result.stdout);
}

// Paths are taken literally, so a file named `*` or `:(glob)x` never selects other files (macOS WorkspaceService).
const LITERAL = "--literal-pathspecs";

export async function diff(cwd: string, file?: string, staged = false): Promise<string> {
  const args = [LITERAL, "diff", "--no-ext-diff", "--patch", "--find-renames"];
  if (staged) args.push("--cached");
  if (file) args.push("--", file);
  const result = await runGit(cwd, args);
  if (result.stdout || !file || staged) return result.stdout;
  // An untracked file has no diff against the index: show it whole. Only an untracked one: a tracked
  // file without changes is not new (macOS lists the file with `ls-files --others` first).
  const others = await runGit(cwd, [LITERAL, "ls-files", "--others", "--exclude-standard", "-z", "--", file]);
  if (others.code !== 0 || !others.stdout) return "";
  const untracked = await runGit(cwd, ["diff", "--no-index", "--patch", "--", process.platform === "win32" ? "NUL" : "/dev/null", file]);
  return untracked.stdout;
}

export async function branches(cwd: string): Promise<GitBranches> {
  const [local, remote, current] = await Promise.all([
    runGit(cwd, ["for-each-ref", "--sort=-committerdate", "--format=%(refname:short)", "refs/heads"]),
    runGit(cwd, ["for-each-ref", "--sort=-committerdate", "--format=%(refname:short)", "refs/remotes"]),
    runGit(cwd, ["rev-parse", "--abbrev-ref", "HEAD"]),
  ]);
  const lines = (text: string) => text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const head = current.code === 0 ? current.stdout.trim() : null;
  return { current: head && head !== "HEAD" ? head : null, local: lines(local.stdout), remote: lines(remote.stdout).filter((r) => !r.endsWith("/HEAD")) };
}

export function checkout(cwd: string, branch: string, create = false): Promise<CliResult> {
  if (!branch || branch.startsWith("-")) return Promise.resolve({ code: 1, stdout: "", stderr: "Not a branch name." });
  return runGit(cwd, create ? ["switch", "-c", branch] : ["switch", branch]);
}

const FIELD = "\x1f", RECORD = "\x1e";

export function parseLog(output: string): GitCommit[] {
  return output.split(RECORD).map((r) => r.replace(/^\s+/, "")).filter(Boolean).map((record) => {
    const [hash, parents, author, date, refs, subject] = record.split(FIELD);
    return {
      hash, parents: parents ? parents.split(" ").filter(Boolean) : [], author, date: Number(date) * 1000,
      refs: refs ? refs.split(",").map((r) => r.trim()).filter(Boolean) : [], subject: (subject ?? "").trimEnd(),
    };
  });
}

export async function log(cwd: string, limit = 400): Promise<GitCommit[]> {
  const result = await runGit(cwd, ["log", "--all", "--date-order", `-n${Math.max(1, Math.min(limit, 5000))}`,
    `--format=%H${FIELD}%P${FIELD}%an${FIELD}%at${FIELD}%D${FIELD}%s${RECORD}`]);
  return result.code === 0 ? parseLog(result.stdout) : [];
}

export async function show(cwd: string, hash: string): Promise<string> {
  if (!/^[0-9a-fA-F]{4,64}$/.test(hash)) return "";
  const result = await runGit(cwd, ["show", "--stat", "--patch", "--format=fuller", hash]);
  return result.stdout;
}

export function commit(cwd: string, message: string, all: boolean): Promise<CliResult> {
  return runGit(cwd, ["commit", ...(all ? ["-a"] : []), "-m", message]);
}

export function stage(cwd: string, paths: string[], add: boolean): Promise<CliResult> {
  if (!paths.length) return Promise.resolve({ code: 0, stdout: "", stderr: "" });
  return runGit(cwd, add ? [LITERAL, "add", "--", ...paths] : [LITERAL, "restore", "--staged", "--", ...paths]);
}

export async function discard(cwd: string, paths: string[]): Promise<CliResult> {
  if (!paths.length) return { code: 0, stdout: "", stderr: "" };
  // Untracked files have nothing to restore, and `restore` refuses the whole list when one path is
  // unknown to git, so they go to `clean` alone.
  const others = await runGit(cwd, [LITERAL, "ls-files", "--others", "--exclude-standard", "-z", "--", ...paths]);
  const untracked = new Set(others.code === 0 ? others.stdout.split("\0").filter(Boolean) : []);
  const tracked = paths.filter((p) => !untracked.has(p));
  const restored = tracked.length ? await runGit(cwd, [LITERAL, "restore", "--worktree", "--", ...tracked]) : { code: 0, stdout: "", stderr: "" };
  if (untracked.size) await runGit(cwd, [LITERAL, "clean", "-f", "--", ...untracked]);
  return restored;
}

/** The read-only commands the renderer may run through `git:run`. */
const ALLOWED = new Set(["log", "show", "diff", "status", "branch", "rev-parse", "worktree", "remote", "ls-files", "blame", "fetch", "pull", "push", "stash"]);
export function runAllowed(cwd: string, args: string[]): Promise<CliResult> {
  if (!args.length || !ALLOWED.has(args[0])) return Promise.resolve({ code: 1, stdout: "", stderr: `git ${args[0] ?? ""} is not available here.` });
  return runGit(cwd, args, 120_000);
}
