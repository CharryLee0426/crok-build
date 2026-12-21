// The composer's branch picker: searching local and remote branches, proposing a new branch, and
// turning a remote branch into the local branch to check out (macOS BranchPickerPopover).
import { describe, expect, it } from "vitest";
import { branchChoices, branchTarget, localBranchName, newBranchName } from "@shared/branches";
import type { GitBranches } from "@shared/ipc";

const BRANCHES: GitBranches = {
  current: "main",
  local: ["main", "feature/login", "fix/bug"],
  remote: ["origin/main", "origin/feature/login", "upstream/release"],
};

describe("newBranchName", () => {
  it("turns what was typed into a branch name", () => {
    expect(newBranchName("  feature/thing  ")).toBe("feature/thing");
    expect(newBranchName("new branch name")).toBe("new-branch-name");
    expect(newBranchName("  one \t two  ")).toBe("one-two");
    expect(newBranchName("   ")).toBe("");
  });
});

describe("localBranchName", () => {
  it("drops the remote prefix, keeping the rest of the branch path", () => {
    expect(localBranchName("origin/main")).toBe("main");
    expect(localBranchName("origin/feature/login")).toBe("feature/login");
    expect(localBranchName("release")).toBe("release");
  });
});

describe("branchChoices", () => {
  it("lists a blank query's local and remote branches without a create row", () => {
    const choices = branchChoices(BRANCHES, "");
    expect(choices.create).toBeNull();
    expect(choices.local).toEqual(BRANCHES.local);
    expect(choices.remote).toEqual(BRANCHES.remote);
    expect(choices.items.map((item) => `${item.kind}:${item.name}`)).toEqual([
      "local:main", "local:feature/login", "local:fix/bug", "remote:origin/main", "remote:origin/feature/login", "remote:upstream/release",
    ]);
  });

  it("filters local and remote branches by a case-insensitive substring", () => {
    const choices = branchChoices(BRANCHES, "LOGIN");
    expect(choices.local).toEqual(["feature/login"]);
    expect(choices.remote).toEqual(["origin/feature/login"]);
    expect(choices.create).toBe("LOGIN");
  });

  it("proposes a new branch from the query unless a local branch already has that name", () => {
    expect(branchChoices(BRANCHES, "new thing").create).toBe("new-thing");
    expect(branchChoices(BRANCHES, "new thing").items[0]).toEqual({ kind: "create", name: "new-thing", key: "create:new-thing" });
    expect(branchChoices(BRANCHES, "main").create).toBeNull();
    expect(branchChoices(BRANCHES, "  main  ").create).toBeNull();
    expect(branchChoices(BRANCHES, "   ").create).toBeNull();
  });

  it("keeps remote matches even when their local branch is filtered out", () => {
    const choices = branchChoices(BRANCHES, "origin");
    expect(choices.local).toEqual([]);
    expect(choices.remote).toEqual(["origin/main", "origin/feature/login"]);
    expect(choices.items.map((item) => item.key)).toEqual([
      "create:origin", "remote:origin/main", "remote:origin/feature/login",
    ]);
  });
});

describe("branchTarget", () => {
  it("creates a new branch, switches a local branch by name, and maps a remote to its local name", () => {
    expect(branchTarget({ kind: "create", name: "new-thing", key: "create:new-thing" })).toEqual({ name: "new-thing", create: true });
    expect(branchTarget({ kind: "local", name: "fix/bug", key: "local:fix/bug" })).toEqual({ name: "fix/bug", create: false });
    expect(branchTarget({ kind: "remote", name: "origin/feature/login", key: "remote:origin/feature/login" })).toEqual({ name: "feature/login", create: false });
  });
});
