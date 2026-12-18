// Network lookups the renderer cannot make itself (its CSP allows no remote hosts): release notes
// from x.ai, and the project's pull requests through `gh` or the GitHub REST API.
import { spawn } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import {
  cleanBranchName, GH_FIELDS, parseGHJSON, parseGHObject, parseGitHubAPIJSON, parseGitHubRemote, sortPullRequests,
  type GitHubRepository, type PullRequestSnapshot,
} from "../shared/pull-requests";
import type { CliResult } from "../shared/ipc";
import { runGit } from "./git";

/** The most a web image may weigh. */
export const MAX_WEB_IMAGE_BYTES = 15_000_000;

export type FetchImage = (url: string, timeoutMs: number) => Promise<{ ok: boolean; type: string; bytes: Buffer } | null>;

const defaultFetchImage: FetchImage = async (url, timeoutMs) => {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
    const length = Number(response.headers.get("content-length") ?? 0);
    if (length > MAX_WEB_IMAGE_BYTES) return { ok: false, type: "", bytes: Buffer.alloc(0) };
    return { ok: response.ok, type: response.headers.get("content-type") ?? "", bytes: Buffer.from(await response.arrayBuffer()) };
  } catch { return null; }
};

/** An image at a web address, read when the reader asks for it: an A2UI card's image waits for a click,
 * because the request tells its server the card was read, when, and from where. Only http and https,
 * only what says it is an image, and nothing heavier than MAX_WEB_IMAGE_BYTES. */
export async function webImage(url: string, fetchImage: FetchImage = defaultFetchImage): Promise<{ data: string; mimeType: string } | null> {
  if (!/^https?:\/\//i.test(url.trim())) return null;
  const response = await fetchImage(url.trim(), 20_000);
  if (!response?.ok) return null;
  const mimeType = response.type.split(";")[0].trim().toLowerCase();
  if (!mimeType.startsWith("image/") || !response.bytes.length || response.bytes.length > MAX_WEB_IMAGE_BYTES) return null;
  return { data: response.bytes.toString("base64"), mimeType };
}

export type Download = (url: string, timeoutMs: number, headers?: Record<string, string>) => Promise<{ status: number; text: string } | null>;

export const defaultDownload: Download = async (url, timeoutMs, headers = {}) => {
  try {
    const response = await fetch(url, { headers, signal: AbortSignal.timeout(timeoutMs) });
    return { status: response.status, text: await response.text() };
  } catch { return null; }
};

// ---- Release notes ----

export const RELEASE_NOTES_BASE = "https://x.ai/cli/changelogs";

export function releaseNotesURL(version: string): string | null {
  if (!version || !/^[A-Za-z0-9.\-+_]+$/.test(version)) return null;
  return `${RELEASE_NOTES_BASE}/${version}.external.md`;
}

export interface ReleaseNotes { markdown: string; source: "remote" | "cache" }

/** The CDN copy when it arrives within 3 s (refreshing `CHANGELOG.md` in the Crok folder), else the cached copy. */
export async function loadReleaseNotes(version: string | null, home: string, env: NodeJS.ProcessEnv = process.env, download: Download = defaultDownload): Promise<ReleaseNotes | null> {
  const offline = !!env.CROK_CHANGELOG_OFFLINE && env.CROK_CHANGELOG_OFFLINE !== "0";
  const cache = path.join(home, "CHANGELOG.md");
  const url = version ? releaseNotesURL(version) : null;
  if (!offline && url) {
    const response = await download(url, 3000);
    if (response && response.status >= 200 && response.status < 300 && response.text.trim()) {
      try { fs.mkdirSync(home, { recursive: true }); fs.writeFileSync(cache, response.text); } catch { /* the notes show either way */ }
      return { markdown: response.text.trim(), source: "remote" };
    }
  }
  try {
    if (fs.statSync(cache).size > 4 * 1024 * 1024) return null;
    const cached = fs.readFileSync(cache, "utf8").trim();
    return cached ? { markdown: cached, source: "cache" } : null;
  } catch { return null; }
}

/** `crok version --json`'s upstreamVersion (currentVersion for older binaries). */
export function parseCliVersion(stdout: string): string | null {
  try {
    const object = JSON.parse(stdout) as Record<string, unknown>;
    const current = (typeof object.upstreamVersion === "string" ? object.upstreamVersion : typeof object.currentVersion === "string" ? object.currentVersion : null);
    return current ? current.split(" ")[0] : null;
  } catch { return null; }
}

// ---- Pull requests ----

export async function detectRepository(cwd: string, git: (args: string[]) => Promise<CliResult> = (args) => runGit(cwd, args, 5000)): Promise<GitHubRepository | null> {
  for (const remote of ["origin", "upstream"]) {
    const result = await git(["remote", "get-url", remote]);
    const parsed = result.code === 0 ? parseGitHubRemote(result.stdout) : null;
    if (parsed) return parsed;
  }
  const list = await git(["remote"]);
  if (list.code !== 0) return null;
  for (const remote of list.stdout.split(/\r?\n/).map((l) => l.trim())) {
    if (!remote || remote === "origin" || remote === "upstream") continue;
    const result = await git(["remote", "get-url", remote]);
    const parsed = result.code === 0 ? parseGitHubRemote(result.stdout) : null;
    if (parsed) return parsed;
  }
  return null;
}

function runGH(cwd: string, args: string[], timeoutMs: number): Promise<CliResult> {
  return new Promise((resolve) => {
    const child = spawn("gh", args, { cwd, env: { ...process.env, GH_PROMPT_DISABLED: "1", NO_COLOR: "1", GH_PAGER: "cat" }, windowsHide: true });
    let stdout = "", stderr = "";
    const timer = setTimeout(() => child.kill(), timeoutMs);
    child.stdout.setEncoding("utf8").on("data", (c: string) => { stdout += c; });
    child.stderr.setEncoding("utf8").on("data", (c: string) => { stderr += c; });
    child.on("error", (error) => { clearTimeout(timer); resolve({ code: null, stdout, stderr: error.message }); });
    child.on("close", (code) => { clearTimeout(timer); resolve({ code, stdout, stderr }); });
  });
}

export interface PullRequestDeps { git?: (args: string[]) => Promise<CliResult>; gh?: (args: string[]) => Promise<CliResult>; download?: Download }

export async function pullRequests(cwd: string, branch: string | null, deps: PullRequestDeps = {}): Promise<PullRequestSnapshot> {
  const fetchedAt = Date.now();
  const repository = await detectRepository(cwd, deps.git);
  if (!repository) return { repository: null, pullRequests: [], source: "unavailable", note: null, fetchedAt };
  const current = cleanBranchName(branch);
  const gh = deps.gh ?? ((args: string[]) => runGH(cwd, args, 10_000));
  const list = await gh(["pr", "list", "--state", "open", "--limit", "12", "--json", GH_FIELDS]);
  if (list.code === 0) {
    const prs = parseGHJSON(list.stdout, current);
    if (current && !prs.some((p) => p.isCurrentBranch)) {
      const view = await gh(["pr", "view", current, "--json", GH_FIELDS]);
      if (view.code === 0) {
        try {
          const pr = parseGHObject(JSON.parse(view.stdout), current);
          if (pr && !prs.some((p) => p.number === pr.number)) prs.push(pr);
        } catch { /* no PR for this branch */ }
      }
    }
    return { repository, pullRequests: sortPullRequests(prs), source: "gh", note: null, fetchedAt };
  }
  const ghMissing = list.code === null;
  const response = await (deps.download ?? defaultDownload)(
    `https://api.github.com/repos/${repository.owner}/${repository.name}/pulls?state=open&per_page=10`, 8000,
    { Accept: "application/vnd.github+json", "User-Agent": "Crok-Desktop" },
  );
  if (!response) return { repository, pullRequests: [], source: "unavailable", note: ghMissing ? "authRequired" : "loadFailed", fetchedAt };
  if (response.status >= 200 && response.status < 300) return { repository, pullRequests: parseGitHubAPIJSON(response.text, current), source: "api", note: null, fetchedAt };
  const note = [401, 403, 404].includes(response.status) ? "authRequired" : "loadFailed";
  return { repository, pullRequests: [], source: "unavailable", note, fetchedAt };
}
