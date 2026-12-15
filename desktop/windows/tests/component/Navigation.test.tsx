import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { CommandPalette } from "@renderer/components/CommandPalette";
import { Sidebar } from "@renderer/components/Sidebar";
import { useStore } from "@renderer/store/store";
import { seed, task } from "./setup";

describe("Sidebar", () => {
  it("offers to open a first project when there is none", () => {
    render(<Sidebar width={272} />);
    expect(screen.getByTestId("open-first-project")).toBeInTheDocument();
  });

  it("lists the project's tasks and selects one on click", async () => {
    seed([task("t1", "Fix the parser"), task("t2", "Write the docs")]);
    render(<Sidebar width={272} />);
    const rows = screen.getAllByTestId("task-row");
    expect(rows.map((row) => row.textContent)).toEqual(expect.arrayContaining([expect.stringContaining("Fix the parser"), expect.stringContaining("Write the docs")]));
    await userEvent.click(screen.getByText("Write the docs"));
    expect(useStore.getState().state.selectedConversationID).toBe("t2");
  });

  it("filters tasks by the search field and Escape clears it", async () => {
    seed([task("t1", "Fix the parser"), task("t2", "Write the docs")]);
    render(<Sidebar width={272} />);
    const search = screen.getByTestId("sidebar-search");
    await userEvent.type(search, "docs");
    expect(screen.getAllByTestId("task-row")).toHaveLength(1);
    expect(screen.getByTestId("task-row")).toHaveTextContent("Write the docs");
    await userEvent.keyboard("{Escape}");
    expect(useStore.getState().sidebarSearch).toBe("");
  });

  it("shows pinned tasks in their own section", () => {
    seed([task("t1", "Pinned work", { isPinned: true }), task("t2", "Other work")]);
    useStore.setState((s) => ({ state: { ...s.state, pinnedOrder: ["t1"] } }));
    render(<Sidebar width={272} />);
    expect(screen.getByText("Pinned")).toBeInTheDocument();
  });

  it("New task clears the selection", async () => {
    seed([task("t1", "Existing")]);
    render(<Sidebar width={272} />);
    await userEvent.click(screen.getByTestId("new-task"));
    expect(useStore.getState().state.selectedConversationID).toBeNull();
  });

  it("hides archived tasks from the project list", () => {
    seed([task("t1", "Live task"), task("t2", "Old task", { isArchived: true })]);
    render(<Sidebar width={272} />);
    expect(screen.queryByText("Old task")).not.toBeInTheDocument();
    expect(screen.getByText("Live task")).toBeInTheDocument();
  });
});

describe("Command palette", () => {
  it("filters commands and runs the chosen one", async () => {
    seed([task("t1", "A task")]);
    useStore.setState({ palette: "commands" });
    render(<CommandPalette mode="commands" />);
    await userEvent.keyboard("dashboard");
    const first = screen.getAllByTestId("palette-item")[0]!;
    expect(first).toHaveAttribute("data-command", "dashboard");
    await userEvent.keyboard("{Enter}");
    expect(useStore.getState().palette).toBeNull();
    expect(useStore.getState().sheet).toEqual({ kind: "dashboard" });
  });

  it("prefills the prompt for a command that needs an argument", async () => {
    seed([task("t1", "A task")]);
    useStore.setState({ palette: "commands" });
    render(<CommandPalette mode="commands" />);
    const item = screen.getAllByTestId("palette-item").find((row) => row.getAttribute("data-command") === "rename");
    expect(item).toBeDefined();
    await userEvent.click(item!);
    expect(useStore.getState().draft).toBe("/rename ");
  });

  it("says when nothing matches", async () => {
    seed([task("t1", "A task")]);
    render(<CommandPalette mode="commands" />);
    await userEvent.keyboard("zzzzqqqq");
    expect(screen.getByText("No matching commands.")).toBeInTheDocument();
  });

  it("searches tasks in task mode", async () => {
    seed([task("t1", "Fix the parser"), task("t2", "Write the docs")]);
    useStore.setState({ palette: "tasks" });
    render(<CommandPalette mode="tasks" />);
    await userEvent.keyboard("parser");
    const palette = screen.getByTestId("palette");
    expect(within(palette).getAllByTestId("palette-item")[0]).toHaveTextContent("Fix the parser");
  });

  it("Escape closes it", async () => {
    useStore.setState({ palette: "commands" });
    render(<CommandPalette mode="commands" />);
    await userEvent.keyboard("{Escape}");
    expect(useStore.getState().palette).toBeNull();
  });
});
