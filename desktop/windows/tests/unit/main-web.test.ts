// Release notes (macOS ReleaseNotesLoader; AccountFeatureTests) and the Overview's pull requests
// (PullRequestService), with the network, git and gh replaced by fakes.
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  detectRepository, loadReleaseNotes, parseCliVersion, pullRequests, RELEASE_NOTES_BASE, releaseNotesURL, type Download,
} from "../../src/main/web";
import type { CliResult } from "@shared/ipc";
import { GH_FIELDS } from "@shared/pull-requests";

let home: string;
beforeEach(() => { home = fs.mkdtempSync(path.join(os.tmpdir(), "crok-web-")); });
afterEach(() => { fs.rmSync(home, { recursive: true, force: true }); });

const never: Download = async () => { throw new Error("must not download"); };

describe("release notes", () => {
  it("builds the CDN address only for plain versions", () => {
    expect(RELEASE_NOTES_BASE).toBe("https://x.ai/cli/changelogs");
    expect(releaseNotesURL("1.0.41")).toBe("https://x.ai/cli/changelogs/1.0.41.external.md");
    expect(releaseNotesURL("2.0.0-beta.1+build_7")).toBe("https://x.ai/cli/changelogs/2.0.0-beta.1+build_7.external.md");
    for (const version of ["", "../../etc", "1.0 41", "1.0/41", "1.0?x=1", "１.0"]) expect(releaseNotesURL(version), version).toBeNull();
  });

  it("prefers the CDN, refreshes the cache and falls back to it", async () => {
    const requested: { url: string; timeout: number }[] = [];
    const remote = await loadReleaseNotes("1.0.41", home, {}, async (url, timeout) => {
      requested.push({ url, timeout });
      return { status: 200, text: "## 1.0.41\n\n- Faster\n" };
    });
    expect(requested).toEqual([{ url: "https://x.ai/cli/changelogs/1.0.41.external.md", timeout: 3000 }]);
    expect(remote).toEqual({ markdown: "## 1.0.41\n\n- Faster", source: "remote" });
    expect(fs.readFileSync(path.join(home, "CHANGELOG.md"), "utf8"), "downloads refresh the cache").toBe("## 1.0.41\n\n- Faster\n");

    expect(await loadReleaseNotes("1.0.41", home, {}, async () => null)).toEqual({ markdown: "## 1.0.41\n\n- Faster", source: "cache" });
    expect((await loadReleaseNotes("1.0.41", home, {}, async () => ({ status: 404, text: "Not found" })))?.source, "an error page is not notes").toBe("cache");
    expect((await loadReleaseNotes("1.0.41", home, {}, async () => ({ status: 200, text: "  \n" })))?.source, "nor is an empty page").toBe("cache");
    expect((await loadReleaseNotes("1.0.41", home, { CROK_CHANGELOG_OFFLINE: "1" }, never))?.source, "offline mode must not download").toBe("cache");
    expect((await loadReleaseNotes("../../etc", home, {}, never))?.source, "an unsafe version is never requested").toBe("cache");
    expect((await loadReleaseNotes("1.0.41", home, { CROK_CHANGELOG_OFFLINE: "0" }, async () => ({ status: 200, text: "new" })))?.source,
      "`0` does not mean offline").toBe("remote");

    fs.rmSync(path.join(home, "CHANGELOG.md"));
    expect(await loadReleaseNotes(null, home, {}, never)).toBeNull();
    fs.writeFileSync(path.join(home, "CHANGELOG.md"), " \n\n");
    expect(await loadReleaseNotes(null, home, {}, never), "an empty cache is no notes").toBeNull();
    fs.writeFileSync(path.join(home, "CHANGELOG.md"), Buffer.alloc(4 * 1024 * 1024 + 1, 65));
    expect(await loadReleaseNotes(null, home, {}, never), "an oversized cache is not read").toBeNull();
  });

  it("creates the Crok folder for the cache when it is missing", async () => {
    const fresh = path.join(home, "not-yet", ".crok");
    expect(await loadReleaseNotes("1.0.0", fresh, {}, async () => ({ status: 200, text: "notes" }))).toEqual({ markdown: "notes", source: "remote" });
    expect(fs.readFileSync(path.join(fresh, "CHANGELOG.md"), "utf8")).toBe("notes");
  });

  it("reads the runtime's version from `crok version --json`", () => {
    expect(parseCliVersion(`{"currentVersion":"1.0.41 (ef60bab1fc85)","channel":"stable"}`)).toBe("1.0.41");
    expect(parseCliVersion(`{"upstreamVersion":"2.0.0","currentVersion":"1.0.41"}`)).toBe("2.0.0");
    expect(parseCliVersion(`{"upstreamVersion":7,"currentVersion":"1.0.41"}`)).toBe("1.0.41");
    for (const text of ["", "not json", "null", "[]", `{"channel":"stable"}`, `{"currentVersion":""}`]) expect(parseCliVersion(text), text).toBeNull();
  });
});

type Responder = (args: string[]) => CliResult;
const ok = (stdout: string): CliResult => ({ code: 0, stdout, stderr: "" });
const fail = (code: number | null = 1): CliResult => ({ code, stdout: "", stderr: "failed" });

function recorder(respond: Responder) {
  const calls: string[][] = [];
  return { calls, run: async (args: string[]) => { calls.push(args); return respond(args); } };
}

function remotes(urls: Record<string, string>, order: string[] = Object.keys(urls)): Responder {
  return (args) => {
    if (args.join(" ") === "remote") return ok(order.join("\n") + "\n");
    if (args[0] === "remote" && args[1] === "get-url") return urls[args[2]!] !== undefined ? ok(urls[args[2]!] + "\n") : fail(2);
    return fail();
  };
}

describe("the project's GitHub repository", () => {
  it("prefers origin, then upstream, then the first other GitHub remote", async () => {
    expect(await detectRepository("/w", recorder(remotes({ origin: "git@github.com:org/app.git", upstream: "https://github.com/up/app" })).run))
      .toEqual({ owner: "org", name: "app" });
    expect(await detectRepository("/w", recorder(remotes({ origin: "https://gitlab.com/org/app", upstream: "https://github.com/up/app" })).run))
      .toEqual({ owner: "up", name: "app" });
    const others = recorder(remotes({ origin: "https://gitlab.com/x/y", mirror: "https://example.com/z", fork: "https://github.com/me/app.git" }));
    expect(await detectRepository("/w", others.run)).toEqual({ owner: "me", name: "app" });
    expect(others.calls.filter((c) => c[2] === "origin"), "origin is asked once").toHaveLength(1);
  });

  it("finds none without a GitHub remote or outside a repository", async () => {
    expect(await detectRepository("/w", recorder(remotes({ origin: "https://gitlab.com/x/y" })).run)).toBeNull();
    expect(await detectRepository("/w", recorder(() => fail(128)).run)).toBeNull();
  });
});

describe("pull requests", () => {
  const git = recorder(remotes({ origin: "https://github.com/org/repo.git" })).run;
  const ghPR = (number: number, head: string, updatedAt: string, extra: Record<string, unknown> = {}) => ({
    number, title: `PR ${number}`, url: `https://github.com/org/repo/pull/${number}`, state: "OPEN", headRefName: head, baseRefName: "main",
    author: { login: "dev" }, updatedAt, ...extra,
  });

  it("is unavailable without a GitHub repository, and asks nothing more", async () => {
    const gh = recorder(() => ok("[]"));
    const snapshot = await pullRequests("/w", "main", { git: recorder(() => fail(128)).run, gh: gh.run, download: never });
    expect(snapshot).toMatchObject({ repository: null, pullRequests: [], source: "unavailable", note: null });
    expect(gh.calls).toEqual([]);
  });

  it("lists open pull requests through gh, current branch first", async () => {
    const gh = recorder((args) => (args[1] === "list"
      ? ok(JSON.stringify([ghPR(42, "feature/other", "2026-12-09T04:00:00Z"), ghPR(38, "charlie/dev", "2026-12-08T12:00:00Z")]))
      : fail()));
    const snapshot = await pullRequests("/w", "  charlie/dev ", { git, gh: gh.run, download: never });
    expect(gh.calls).toEqual([["pr", "list", "--state", "open", "--limit", "12", "--json", GH_FIELDS]]);
    expect(snapshot.repository).toEqual({ owner: "org", name: "repo" });
    expect(snapshot.source).toBe("gh");
    expect(snapshot.note).toBeNull();
    expect(snapshot.pullRequests.map((p) => p.number)).toEqual([38, 42]);
    expect(typeof snapshot.fetchedAt).toBe("number");
  });

  it("looks up the current branch's pull request when the open list lacks it", async () => {
    const merged = ghPR(7, "charlie/dev", "2026-01-01T00:00:00Z", { state: "MERGED" });
    const gh = recorder((args) => (args[1] === "list" ? ok(JSON.stringify([ghPR(42, "other", "2026-12-09T04:00:00Z")])) : ok(JSON.stringify(merged))));
    const snapshot = await pullRequests("/w", "charlie/dev", { git, gh: gh.run, download: never });
    expect(gh.calls[1]).toEqual(["pr", "view", "charlie/dev", "--json", GH_FIELDS]);
    expect(snapshot.pullRequests.map((p) => [p.number, p.state, p.isCurrentBranch])).toEqual([[7, "merged", true], [42, "open", false]]);

    const noPR = recorder((args) => (args[1] === "list" ? ok("[]") : { code: 1, stdout: "", stderr: "no pull requests found for branch" }));
    expect((await pullRequests("/w", "charlie/dev", { git, gh: noPR.run, download: never })).pullRequests).toEqual([]);
    const garbage = recorder((args) => (args[1] === "list" ? ok("[]") : ok("not json")));
    expect((await pullRequests("/w", "charlie/dev", { git, gh: garbage.run, download: never })).source).toBe("gh");
  });

  it("asks for no branch lookup on a detached HEAD", async () => {
    const gh = recorder(() => ok("[]"));
    await pullRequests("/w", "Detached · 1a2b3c", { git, gh: gh.run, download: never });
    await pullRequests("/w", "HEAD", { git, gh: gh.run, download: never });
    expect(gh.calls.map((c) => c[1])).toEqual(["list", "list"]);
  });

  it("falls back to the public REST API when gh fails", async () => {
    const requested: { url: string; timeout: number; headers?: Record<string, string> }[] = [];
    const download: Download = async (url, timeout, headers) => {
      requested.push({ url, timeout, headers });
      return { status: 200, text: JSON.stringify([{ number: 51, title: "fix", head: { ref: "charlie/dev" }, base: { ref: "main" }, user: { login: "charlie" } }]) };
    };
    const snapshot = await pullRequests("/w", "charlie/dev", { git, gh: recorder(() => fail(1)).run, download });
    expect(requested).toEqual([{
      url: "https://api.github.com/repos/org/repo/pulls?state=open&per_page=10", timeout: 8000,
      headers: { Accept: "application/vnd.github+json", "User-Agent": "Crok-Desktop" },
    }]);
    expect(snapshot).toMatchObject({ source: "api", note: null });
    expect(snapshot.pullRequests.map((p) => [p.number, p.isCurrentBranch])).toEqual([[51, true]]);
  });

  it("says why the pull requests could not be loaded", async () => {
    const run = (ghCode: number | null, response: { status: number; text: string } | null) =>
      pullRequests("/w", "main", { git, gh: recorder(() => fail(ghCode)).run, download: async () => response });
    for (const status of [401, 403, 404]) {
      expect(await run(1, { status, text: "" }), String(status)).toMatchObject({ source: "unavailable", note: "authRequired", pullRequests: [] });
    }
    expect(await run(1, { status: 500, text: "" })).toMatchObject({ source: "unavailable", note: "loadFailed" });
    expect(await run(1, { status: 429, text: "" })).toMatchObject({ note: "loadFailed" });
    expect(await run(null, null), "no gh and no network: sign in with gh").toMatchObject({ source: "unavailable", note: "authRequired" });
    expect(await run(1, null), "gh is there but the network is not").toMatchObject({ source: "unavailable", note: "loadFailed" });
    expect(await run(1, { status: 200, text: "{}" }), "an unexpected body is no pull requests").toMatchObject({ source: "api", pullRequests: [] });
  });
});
