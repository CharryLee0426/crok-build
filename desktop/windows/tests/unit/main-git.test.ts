// The Changes tab's and Git Graph's git plumbing: porcelain and log parsing (macOS WorkspaceService and
// GitHistory), then the commands against a throwaway repository.
import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as git from "../../src/main/git";
import { removeTree } from "../remove-tree";

const NUL = "\0";

describe("git status --porcelain=v1 --branch -z", () => {
  it("reads the branch, its upstream and how far apart they are", () => {
    expect(git.parseStatus(`## main...origin/main [ahead 2, behind 3]${NUL}`))
      .toMatchObject({ isRepository: true, branch: "main", upstream: "origin/main", ahead: 2, behind: 3, files: [] });
    expect(git.parseStatus(`## main...origin/main [behind 1]${NUL}`)).toMatchObject({ ahead: 0, behind: 1 });
    expect(git.parseStatus(`## main...origin/main [gone]${NUL}`)).toMatchObject({ upstream: "origin/main", ahead: 0, behind: 0 });
    expect(git.parseStatus(`## feature/x${NUL}`)).toMatchObject({ branch: "feature/x", upstream: null });
  });

  it("reads an unborn branch and a detached HEAD", () => {
    expect(git.parseStatus(`## No commits yet on main${NUL}`)).toMatchObject({ branch: "main", upstream: null });
    expect(git.parseStatus(`## Initial commit on trunk${NUL}`)).toMatchObject({ branch: "trunk" });
    expect(git.parseStatus(`## HEAD (no branch)${NUL}`)).toMatchObject({ branch: null, upstream: null });
  });

  it("reads changes, keeping a rename's source out of the list", () => {
    const output = ["## main", " M src/a.ts", "M  staged.ts", "?? new file.txt", "R  renamed.ts", "old.ts", "C  copy.ts", "orig.ts",
      " D gone.ts", "UU conflict.ts", "A  界.md", ""].join(NUL);
    const status = git.parseStatus(output);
    expect(status.files).toEqual([
      { path: "src/a.ts", index: " ", worktree: "M" },
      { path: "staged.ts", index: "M", worktree: " " },
      { path: "new file.txt", index: "?", worktree: "?" },
      { path: "renamed.ts", index: "R", worktree: " ", original: "old.ts" },
      { path: "copy.ts", index: "C", worktree: " ", original: "orig.ts" },
      { path: "gone.ts", index: " ", worktree: "D" },
      { path: "conflict.ts", index: "U", worktree: "U" },
      { path: "界.md", index: "A", worktree: " " },
    ]);
  });

  it("reads a rename in the worktree column (an intent-to-add file) like the macOS app", () => {
    const status = git.parseStatus(["## main", " R b.txt", "a.txt", " M c.txt", ""].join(NUL));
    expect(status.files).toEqual([
      { path: "b.txt", index: " ", worktree: "R", original: "a.txt" },
      { path: "c.txt", index: " ", worktree: "M" },
    ]);
  });

  it("tolerates empty output", () => {
    expect(git.parseStatus("")).toEqual({ isRepository: true, branch: null, upstream: null, ahead: 0, behind: 0, files: [] });
  });
});

describe("git log records", () => {
  it("parses fields and refs", () => {
    const F = "\x1f", R = "\x1e";
    const output = `abc${F}p1 p2${F}Ada${F}1700000000${F}HEAD -> main, origin/main, tag: v1${F}Merge branch 'x'  ${R}\n`
      + `p1${F}${F}Bob${F}1600000000${F}${F}Root${R}\n`;
    expect(git.parseLog(output)).toEqual([
      { hash: "abc", parents: ["p1", "p2"], author: "Ada", date: 1_700_000_000_000, refs: ["HEAD -> main", "origin/main", "tag: v1"], subject: "Merge branch 'x'" },
      { hash: "p1", parents: [], author: "Bob", date: 1_600_000_000_000, refs: [], subject: "Root" },
    ]);
    expect(git.parseLog("")).toEqual([]);
    expect(git.parseLog("\n")).toEqual([]);
  });
});

const hasGit = (() => { try { execFileSync("git", ["--version"], { stdio: "ignore" }); return true; } catch { return false; } })();

describe.skipIf(!hasGit)("against a repository", () => {
  let root: string;
  let repo: string;
  const saved: Record<string, string | undefined> = {};
  const env: Record<string, string> = {
    GIT_CONFIG_GLOBAL: "", GIT_CONFIG_NOSYSTEM: "1", GIT_AUTHOR_NAME: "Tester", GIT_AUTHOR_EMAIL: "tester@example.com",
    GIT_COMMITTER_NAME: "Tester", GIT_COMMITTER_EMAIL: "tester@example.com",
  };
  const sh = (...args: string[]) => execFileSync("git", args, { cwd: repo, env: { ...process.env }, stdio: ["ignore", "pipe", "pipe"] }).toString();

  beforeAll(() => {
    root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "crok-git-")));
    env.GIT_CONFIG_GLOBAL = path.join(root, "gitconfig");
    env.GIT_CEILING_DIRECTORIES = root;
    fs.writeFileSync(env.GIT_CONFIG_GLOBAL, "[init]\n\tdefaultBranch = main\n[commit]\n\tgpgsign = false\n");
    for (const [key, value] of Object.entries(env)) { saved[key] = process.env[key]; process.env[key] = value; }
    repo = path.join(root, "repo");
    fs.mkdirSync(repo);
    sh("init", "-q", "-b", "main");
    fs.writeFileSync(path.join(repo, "a.txt"), "one\n");
    sh("add", "a.txt");
    sh("commit", "-q", "-m", "First commit");
  });

  afterAll(() => {
    for (const [key, value] of Object.entries(saved)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
    removeTree(root);
  });

  it("reports a folder outside any repository as no repository", async () => {
    const outside = path.join(root, "plain");
    fs.mkdirSync(outside, { recursive: true });
    expect(await git.status(outside)).toEqual({ isRepository: false, branch: null, upstream: null, ahead: 0, behind: 0, files: [] });
    expect(await git.log(outside)).toEqual([]);
  });

  it("reads status, diffs and untracked files", async () => {
    expect(await git.status(repo)).toMatchObject({ isRepository: true, branch: "main", files: [] });
    fs.writeFileSync(path.join(repo, "a.txt"), "one\ntwo\n");
    fs.mkdirSync(path.join(repo, "dir"));
    fs.writeFileSync(path.join(repo, "dir", "new file.txt"), "fresh\n");
    const status = await git.status(repo);
    expect(status.files).toEqual([
      { path: "a.txt", index: " ", worktree: "M" },
      { path: "dir/new file.txt", index: "?", worktree: "?" },
    ]);
    expect(await git.diff(repo)).toContain("+two");
    expect(await git.diff(repo, "a.txt")).toContain("+two");
    expect(await git.diff(repo, "a.txt", true), "nothing staged yet").toBe("");
    const untracked = await git.diff(repo, "dir/new file.txt");
    expect(untracked, "an untracked file is shown whole").toContain("+fresh");
    expect(await git.diff(repo, "dir/new file.txt", true), "an untracked file has nothing staged").toBe("");
    fs.writeFileSync(path.join(repo, "unchanged.txt"), "same\n");
    sh("add", "unchanged.txt");
    sh("commit", "-q", "-m", "Add unchanged.txt");
    expect(await git.diff(repo, "unchanged.txt"), "a tracked file without changes is not shown as new").toBe("");
    sh("rm", "-q", "unchanged.txt");
    sh("commit", "-q", "-m", "Remove unchanged.txt");
  });

  it("stages, commits, unstages and discards", async () => {
    expect((await git.stage(repo, ["a.txt"], true)).code).toBe(0);
    expect((await git.status(repo)).files[0]).toEqual({ path: "a.txt", index: "M", worktree: " " });
    expect(await git.diff(repo, "a.txt", true)).toContain("+two");
    expect((await git.stage(repo, ["a.txt"], false)).code).toBe(0);
    expect((await git.status(repo)).files[0]).toEqual({ path: "a.txt", index: " ", worktree: "M" });
    expect(await git.stage(repo, [], true)).toEqual({ code: 0, stdout: "", stderr: "" });

    expect((await git.commit(repo, "Second commit", true)).code).toBe(0);
    expect((await git.status(repo)).files.map((f) => f.path), "-a leaves untracked files alone").toEqual(["dir/new file.txt"]);

    fs.writeFileSync(path.join(repo, "a.txt"), "changed\n");
    expect((await git.discard(repo, ["a.txt", "dir/new file.txt"])).code, "tracked and untracked files together").toBe(0);
    expect((await git.status(repo)).files).toEqual([]);
    expect(fs.readFileSync(path.join(repo, "a.txt"), "utf8")).toBe("one\ntwo\n");
    expect(fs.existsSync(path.join(repo, "dir", "new file.txt"))).toBe(false);
    expect(await git.discard(repo, [])).toEqual({ code: 0, stdout: "", stderr: "" });
  });

  it("takes paths literally, so a file named like a glob never selects others", async () => {
    // "[kx]eep.txt" is a glob that selects keep.txt; Windows allows no "*" in a file name.
    fs.writeFileSync(path.join(repo, "keep.txt"), "keep\n");
    fs.writeFileSync(path.join(repo, "[kx]eep.txt"), "odd name\n");
    await git.discard(repo, ["[kx]eep.txt"]);
    expect(fs.existsSync(path.join(repo, "[kx]eep.txt"))).toBe(false);
    expect(fs.existsSync(path.join(repo, "keep.txt")), "another untracked file is left alone").toBe(true);
    fs.writeFileSync(path.join(repo, "[kx]eep.txt"), "odd name\n");
    await git.stage(repo, ["[kx]eep.txt"], true);
    expect((await git.status(repo)).files).toEqual([
      { path: "[kx]eep.txt", index: "A", worktree: " " },
      { path: "keep.txt", index: "?", worktree: "?" },
    ]);
    expect(await git.diff(repo, "[kx]eep.txt", true)).toContain("+odd name");
    await git.stage(repo, ["[kx]eep.txt"], false);
    await git.discard(repo, ["[kx]eep.txt", "keep.txt"]);
    expect((await git.status(repo)).files).toEqual([]);
  });

  it("parses a rename the index and the worktree report", async () => {
    sh("mv", "a.txt", "renamed.txt");
    expect((await git.status(repo)).files).toEqual([{ path: "renamed.txt", index: "R", worktree: " ", original: "a.txt" }]);
    sh("mv", "renamed.txt", "a.txt");
    fs.renameSync(path.join(repo, "a.txt"), path.join(repo, "b.txt"));
    sh("add", "-N", "b.txt");
    expect((await git.status(repo)).files).toEqual([{ path: "b.txt", index: " ", worktree: "R", original: "a.txt" }]);
    fs.renameSync(path.join(repo, "b.txt"), path.join(repo, "a.txt"));
    sh("reset", "-q");
    expect((await git.status(repo)).files).toEqual([]);
  });

  it("lists branches, switches and refuses option-like names", async () => {
    expect((await git.checkout(repo, "feature/x", true)).code).toBe(0);
    expect(await git.branches(repo)).toEqual({ current: "feature/x", local: expect.arrayContaining(["main", "feature/x"]), remote: [] });
    expect((await git.checkout(repo, "main")).code).toBe(0);
    expect((await git.branches(repo)).current).toBe("main");
    expect(await git.checkout(repo, "-x")).toEqual({ code: 1, stdout: "", stderr: "Not a branch name." });
    expect(await git.checkout(repo, "")).toEqual({ code: 1, stdout: "", stderr: "Not a branch name." });
    expect((await git.checkout(repo, "does-not-exist")).code).not.toBe(0);
  });

  it("reads the log and shows commits by hash only", async () => {
    const commits = await git.log(repo);
    expect(commits.map((c) => c.subject)).toEqual(["Second commit", "Remove unchanged.txt", "Add unchanged.txt", "First commit"]);
    expect(commits[0]!.hash).toMatch(/^[0-9a-f]{40}$/);
    expect(commits[0]!.parents).toEqual([commits[1]!.hash]);
    expect(commits.at(-1)!.parents).toEqual([]);
    expect(commits[0]!.author).toBe("Tester");
    expect(commits[0]!.refs).toEqual(expect.arrayContaining(["HEAD -> main", "feature/x"]));
    expect(Number.isFinite(commits[0]!.date) && commits[0]!.date > 0).toBe(true);
    expect(await git.log(repo, 1)).toHaveLength(1);

    const first = commits.at(-1)!.hash;
    expect(await git.show(repo, first)).toContain("First commit");
    expect(await git.show(repo, first.slice(0, 7))).toContain("First commit");
    for (const bad of ["", "abc", "HEAD", "--output=/tmp/x", "g".repeat(40)]) expect(await git.show(repo, bad), bad).toBe("");
  });

  it("lets the renderer run only the allowed commands", async () => {
    expect(await git.runAllowed(repo, ["config", "user.name"])).toEqual({ code: 1, stdout: "", stderr: "git config is not available here." });
    expect(await git.runAllowed(repo, [])).toEqual({ code: 1, stdout: "", stderr: "git  is not available here." });
    expect(await git.runAllowed(repo, ["-c", "core.pager=evil", "log"]), "options before the command are refused").toMatchObject({ code: 1 });
    const allowed = await git.runAllowed(repo, ["rev-parse", "--abbrev-ref", "HEAD"]);
    expect(allowed).toMatchObject({ code: 0, stdout: "main\n" });
  });

  it("reports a failing command's exit code and message", async () => {
    const result = await git.runGit(repo, ["rev-parse", "--verify", "no-such-ref"]);
    expect(result.code).toBe(128);
    expect(result.stderr).toContain("fatal");
  });
});
