// Ports OverviewPanelTests (GitHub remotes, `gh` JSON, check rollups, REST fallback) from the macOS app.
import { describe, it, expect } from "vitest";
import {
  cleanBranchName, GH_FIELDS, parseGHJSON, parseGHObject, parseGitHubAPIJSON, parseGitHubRemote, repoFullName, repoWebURL,
  sortPullRequests, summarizeChecks, type PullRequestInfo,
} from "@shared/pull-requests";

const ghJSON = JSON.stringify([
  {
    number: 42, title: "feat: newer PR on other branch", url: "https://github.com/org/repo/pull/42", state: "OPEN", isDraft: true,
    headRefName: "feature/other", baseRefName: "main", author: { login: "alex" }, reviewDecision: "REVIEW_REQUIRED",
    statusCheckRollup: [{ status: "IN_PROGRESS", conclusion: "" }], additions: 10, deletions: 2, changedFiles: 1, updatedAt: "2026-12-09T04:00:00Z",
  },
  {
    number: 38, title: "chore: add cloud environment setup", url: "https://github.com/org/repo/pull/38", state: "OPEN", isDraft: false,
    headRefName: "charlie/dev", baseRefName: "main", author: { login: "charlie" }, reviewDecision: "APPROVED",
    statusCheckRollup: [{ status: "COMPLETED", conclusion: "SUCCESS" }, { status: "COMPLETED", conclusion: "NEUTRAL" }],
    additions: 84, deletions: 12, changedFiles: 3, updatedAt: "2026-12-08T12:00:00Z",
  },
]);

const restJSON = JSON.stringify([
  {
    number: 51, title: "fix: desktop panel sizing", html_url: "https://github.com/org/repo/pull/51", state: "open", draft: false,
    head: { ref: "charlie/dev" }, base: { ref: "main" }, user: { login: "charlie" }, updated_at: "2026-12-08T20:00:00Z",
  },
]);

function pr(overrides: Partial<PullRequestInfo>): PullRequestInfo {
  return {
    number: 1, title: "t", url: "", state: "open", headBranch: "", baseBranch: "", author: "", reviewState: "none", checkState: "none",
    additions: null, deletions: null, changedFiles: null, updatedAt: null, isCurrentBranch: false, ...overrides,
  };
}

describe("GitHub remotes", () => {
  it("reads HTTPS and SSH github.com remotes", () => {
    const expected = { owner: "CharryLee0426", name: "crok-build" };
    expect(parseGitHubRemote("https://github.com/CharryLee0426/crok-build.git")).toEqual(expected);
    expect(parseGitHubRemote("https://github.com/CharryLee0426/crok-build/")).toEqual(expected);
    expect(parseGitHubRemote("git@github.com:CharryLee0426/crok-build.git\n")).toEqual(expected);
    expect(parseGitHubRemote("ssh://git@github.com/CharryLee0426/crok-build.git")).toEqual(expected);
    expect(parseGitHubRemote("https://www.GitHub.com/CharryLee0426/crok-build/pulls")).toEqual(expected);
  });

  it("rejects other hosts and incomplete or suspicious paths", () => {
    expect(parseGitHubRemote("https://gitlab.com/org/repo.git")).toBeNull();
    expect(parseGitHubRemote("https://github.com/only-owner")).toBeNull();
    expect(parseGitHubRemote("")).toBeNull();
    expect(parseGitHubRemote("   \n")).toBeNull();
    expect(parseGitHubRemote("github.com/org/repo"), "no scheme, no host").toBeNull();
    expect(parseGitHubRemote("https://github.com/org/.git"), "an empty name").toBeNull();
    expect(parseGitHubRemote("git@github.com:org/..repo")).toBeNull();
    expect(parseGitHubRemote("https://github.com.evil.example/org/repo")).toBeNull();
  });

  it("names and links the repository", () => {
    const repo = { owner: "org", name: "repo" };
    expect(repoFullName(repo)).toBe("org/repo");
    expect(repoWebURL(repo)).toBe("https://github.com/org/repo");
    expect(GH_FIELDS.split(",")).toContain("statusCheckRollup");
  });

  it("treats a detached or missing branch as no branch", () => {
    expect(cleanBranchName("  charlie/dev \n")).toBe("charlie/dev");
    for (const value of ["", "  ", "HEAD", "Detached at 1a2b3c", "No repository", null, undefined]) expect(cleanBranchName(value)).toBe("");
  });
});

describe("gh pull request JSON", () => {
  it("parses the list and puts the current branch's PR first", () => {
    const prs = parseGHJSON(ghJSON, "charlie/dev");
    expect(prs.map((p) => p.number), "the current branch's PR leads even when another was updated more recently").toEqual([38, 42]);
    expect(prs[0]).toMatchObject({
      isCurrentBranch: true, state: "open", reviewState: "approved", checkState: "passing", additions: 84, deletions: 12, changedFiles: 3,
      author: "charlie", baseBranch: "main", url: "https://github.com/org/repo/pull/38", updatedAt: Date.parse("2026-12-08T12:00:00Z"),
    });
    expect(prs[1]).toMatchObject({ number: 42, isCurrentBranch: false, state: "draft", reviewState: "reviewRequired", checkState: "pending" });
    expect(parseGHJSON(ghJSON, "").map((p) => p.number), "without a branch the newest leads").toEqual([42, 38]);
  });

  it("maps states, review decisions and missing fields", () => {
    expect(parseGHObject({ number: 1, title: "x", state: "merged", isDraft: true }, "")?.state, "a merged draft is merged").toBe("merged");
    expect(parseGHObject({ number: 1, title: "x", state: "CLOSED" }, "")?.state).toBe("closed");
    expect(parseGHObject({ number: 1, title: "x" }, "")).toMatchObject({
      state: "open", reviewState: "none", checkState: "none", url: "", author: "", additions: null, updatedAt: null,
    });
    expect(parseGHObject({ number: 1, title: "x", reviewDecision: "changes_requested" }, "")?.reviewState).toBe("changesRequested");
    expect(parseGHObject({ number: 1, title: "x", headRefName: "" }, ""), "no branch is never the current branch")
      .toMatchObject({ isCurrentBranch: false });
    expect(parseGHObject({ number: "1", title: "x" }, "")).toBeNull();
    expect(parseGHObject({ number: 1 }, "")).toBeNull();
    expect(parseGHObject({ number: 1, title: "x", updatedAt: "not a date" }, "")?.updatedAt).toBeNull();
  });

  it("reads malformed output as no pull requests", () => {
    expect(parseGHJSON("", "")).toEqual([]);
    expect(parseGHJSON("not json", "")).toEqual([]);
    expect(parseGHJSON("{}", "")).toEqual([]);
    expect(parseGHJSON("[null]", "")).toEqual([]);
    expect(parseGHJSON(`[1, ${JSON.stringify({ number: 2, title: "x" })}]`, ""), "like Swift's [[String: Any]] cast").toEqual([]);
    expect(parseGHJSON(`[{"title":"no number"}]`, "")).toEqual([]);
  });
});

describe("check rollups", () => {
  it("summarises like the macOS overview", () => {
    expect(summarizeChecks([])).toBe("none");
    expect(summarizeChecks([{ conclusion: "SUCCESS" }])).toBe("passing");
    expect(summarizeChecks([{ conclusion: "SUCCESS" }, { status: "QUEUED" }])).toBe("pending");
    expect(summarizeChecks([{ conclusion: "SUCCESS" }, { conclusion: "FAILURE" }, { status: "IN_PROGRESS" }])).toBe("failing");
    expect(summarizeChecks([{ state: "ERROR" }])).toBe("failing");
    expect(summarizeChecks([{ state: "pending" }]), "status contexts are case-insensitive").toBe("pending");
    expect(summarizeChecks([{ status: "COMPLETED", conclusion: "SKIPPED" }])).toBe("passing");
    expect(summarizeChecks([{ status: "COMPLETED" }]), "completed without a conclusion is neither").toBe("none");
    expect(summarizeChecks([{}]), "nothing reported yet is pending").toBe("pending");
    expect(summarizeChecks([{ conclusion: "timed_out" }])).toBe("failing");
  });
});

describe("GitHub REST fallback", () => {
  it("parses the public API's pull requests", () => {
    const prs = parseGitHubAPIJSON(restJSON, "charlie/dev");
    expect(prs).toHaveLength(1);
    expect(prs[0]).toMatchObject({
      number: 51, author: "charlie", headBranch: "charlie/dev", baseBranch: "main", isCurrentBranch: true, state: "open",
      reviewState: "none", checkState: "none", url: "https://github.com/org/repo/pull/51",
    });
  });

  it("maps merged, closed and draft pull requests", () => {
    const list = JSON.stringify([
      { number: 1, title: "a", state: "closed", merged_at: "2026-12-01T00:00:00Z" },
      { number: 2, title: "b", state: "closed", merged_at: null },
      { number: 3, title: "c", state: "open", draft: true },
      { number: 4, title: "d", state: "OPEN" },
    ]);
    const states = Object.fromEntries(parseGitHubAPIJSON(list, "").map((p) => [p.number, p.state]));
    expect(states).toEqual({ 1: "merged", 2: "closed", 3: "draft", 4: "open" });
  });

  it("reads malformed responses as no pull requests", () => {
    expect(parseGitHubAPIJSON("", "")).toEqual([]);
    expect(parseGitHubAPIJSON(`{"message":"Not Found"}`, "")).toEqual([]);
    expect(parseGitHubAPIJSON("[null]", ""), "a null entry does not throw").toEqual([]);
    expect(parseGitHubAPIJSON(`["x", {"number": 1, "title": "t"}]`, "")).toEqual([]);
    expect(parseGitHubAPIJSON(`[{"number": 1}]`, "")).toEqual([]);
  });
});

describe("pull request order", () => {
  it("puts the current branch first, then the most recently updated, then the highest number", () => {
    const sorted = sortPullRequests([
      pr({ number: 1, updatedAt: 300 }),
      pr({ number: 2, updatedAt: 100, isCurrentBranch: true }),
      pr({ number: 3, updatedAt: 200 }),
      pr({ number: 5, updatedAt: 300 }),
    ]);
    expect(sorted.map((p) => p.number)).toEqual([2, 5, 1, 3]);
    expect(sortPullRequests([pr({ number: 7 }), pr({ number: 9 }), pr({ number: 8, updatedAt: 5 })]).map((p) => p.number),
      "without dates to compare, the highest number leads").toEqual([9, 8, 7]);
  });
});
