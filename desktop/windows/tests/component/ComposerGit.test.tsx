import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { GitBranches, GitStatus } from "@shared/ipc";
import { Composer } from "@renderer/components/Composer";
import { bridge, useStore } from "@renderer/store/store";
import { PROJECT, seed, task } from "./setup";

const STATUS: GitStatus = { isRepository: true, branch: "main", upstream: "origin/main", ahead: 1, behind: 0, files: [] };
const BRANCHES: GitBranches = { current: "main", local: ["main", "feature/login"], remote: ["origin/main", "origin/feature/login"] };

function mockRepo(status: GitStatus = STATUS, branches: GitBranches = BRANCHES): void {
  vi.mocked(bridge().git.status).mockResolvedValue(status);
  vi.mocked(bridge().git.branches).mockResolvedValue(branches);
  seed([task("t1", "Task")]);
}

describe("Composer Git footer", () => {
  it("shows the current branch with its divergence and opens the Git Graph", async () => {
    mockRepo();
    render(<Composer />);
    const branch = await screen.findByTestId("git-branch-picker");
    expect(branch).toHaveTextContent("main");
    expect(branch).toHaveTextContent("↑1");
    expect(branch).toHaveTextContent("↓0");

    const graph = screen.getByTestId("git-graph-button");
    expect(graph).toHaveTextContent("Git Graph");
    await userEvent.click(graph);
    expect(useStore.getState().sheet).toEqual({ kind: "gitGraph" });
  });

  it("opens the branch picker, filters branches and switches to the chosen local branch", async () => {
    mockRepo();
    render(<Composer />);
    await userEvent.click(await screen.findByTestId("git-branch-picker"));
    const search = await screen.findByTestId("branch-search");
    expect(search).toHaveFocus();
    expect(screen.getByTestId("branch-popover")).toHaveTextContent("Switch branch");
    await screen.findAllByTestId("branch-option");
    expect(screen.getAllByTestId("branch-option").map((option) => option.getAttribute("data-branch")))
      .toEqual(["main", "feature/login", "origin/main", "origin/feature/login"]);

    await userEvent.type(search, "login");
    expect(screen.getAllByTestId("branch-option").map((option) => option.getAttribute("data-branch")))
      .toEqual(["feature/login", "origin/feature/login"]);
    expect(screen.getByTestId("branch-create")).toHaveTextContent("Create branch “login”");

    await userEvent.click(screen.getAllByTestId("branch-option")[0]!);
    await waitFor(() => expect(bridge().git.checkout).toHaveBeenCalledWith(PROJECT.path, "feature/login", false));
    await waitFor(() => expect(useStore.getState().workspaceRevision).toBe(1));
    expect(useStore.getState().banner).toMatchObject({ text: "✓ Switched to feature/login", tone: "success" });
    expect(screen.queryByTestId("branch-popover")).not.toBeInTheDocument();
  });

  it("creates a branch from the typed name when Enter is pressed", async () => {
    mockRepo();
    render(<Composer />);
    await userEvent.click(await screen.findByTestId("git-branch-picker"));
    await screen.findAllByTestId("branch-option");
    const search = screen.getByTestId("branch-search");
    await userEvent.type(search, "new thing{Enter}");
    await waitFor(() => expect(bridge().git.checkout).toHaveBeenCalledWith(PROJECT.path, "new-thing", true));
    expect(useStore.getState().banner).toMatchObject({ text: "✓ Switched to new-thing", tone: "success" });
  });

  it("checks out a remote branch as its local name", async () => {
    mockRepo();
    render(<Composer />);
    await userEvent.click(await screen.findByTestId("git-branch-picker"));
    await screen.findAllByTestId("branch-option");
    const remote = screen.getAllByTestId("branch-option").find((option) => option.getAttribute("data-branch") === "origin/feature/login")!;
    expect(remote).toHaveAttribute("data-kind", "remote");
    await userEvent.click(remote);
    await waitFor(() => expect(bridge().git.checkout).toHaveBeenCalledWith(PROJECT.path, "feature/login", false));
  });

  it("warns while a task in the project is running and disables switching branches", async () => {
    vi.mocked(bridge().git.status).mockResolvedValue(STATUS);
    vi.mocked(bridge().git.branches).mockResolvedValue(BRANCHES);
    seed([task("t1", "Task")]);
    useStore.setState((s) => ({ runs: { ...s.runs, t1: { ...s.runs.t1!, isRunning: true } } }));
    render(<Composer />);
    await userEvent.click(await screen.findByTestId("git-branch-picker"));
    await screen.findAllByTestId("branch-option");
    expect(screen.getByTestId("branch-busy")).toHaveTextContent("Crok is working in this project. Switch branches when the task finishes.");
    const target = screen.getAllByTestId("branch-option").find((option) => option.getAttribute("data-branch") === "feature/login")!;
    expect(target).toBeDisabled();
    await userEvent.click(target);
    expect(bridge().git.checkout).not.toHaveBeenCalled();
  });

  it("keeps the picker open with Git's error when a switch fails", async () => {
    mockRepo();
    vi.mocked(bridge().git.checkout).mockResolvedValue({ code: 1, stdout: "", stderr: "error: local changes would be overwritten" });
    render(<Composer />);
    await userEvent.click(await screen.findByTestId("git-branch-picker"));
    await screen.findAllByTestId("branch-option");
    const target = screen.getAllByTestId("branch-option").find((option) => option.getAttribute("data-branch") === "feature/login")!;
    await userEvent.click(target);
    expect(await screen.findByTestId("branch-error")).toHaveTextContent("error: local changes would be overwritten");
    expect(screen.getByTestId("branch-popover")).toBeInTheDocument();
    expect(useStore.getState().workspaceRevision).toBe(0);
  });

  it("does not offer to create a branch that already exists locally", async () => {
    mockRepo();
    render(<Composer />);
    await userEvent.click(await screen.findByTestId("git-branch-picker"));
    await screen.findAllByTestId("branch-option");
    await userEvent.type(screen.getByTestId("branch-search"), "main");
    expect(screen.queryByTestId("branch-create")).not.toBeInTheDocument();
    expect(screen.getAllByTestId("branch-option").map((option) => option.getAttribute("data-branch")))
      .toEqual(["main", "origin/main"]);
  });

  it("says when the repository has no branches", async () => {
    mockRepo(STATUS, { current: null, local: [], remote: [] });
    render(<Composer />);
    await userEvent.click(await screen.findByTestId("git-branch-picker"));
    expect(await screen.findByTestId("branch-empty")).toHaveTextContent("No matches");
  });

  it("shows No repository outside Git without the branch picker or Git Graph", async () => {
    seed([task("t1", "Task")]);
    render(<Composer />);
    expect(await screen.findByTestId("no-repository")).toHaveTextContent("No repository");
    expect(screen.queryByTestId("git-branch-picker")).not.toBeInTheDocument();
    expect(screen.queryByTestId("git-graph-button")).not.toBeInTheDocument();
  });
});
