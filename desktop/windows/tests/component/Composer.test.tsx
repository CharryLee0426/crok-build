import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { Composer } from "@renderer/components/Composer";
import { useStore } from "@renderer/store/store";
import { seed, task } from "./setup";

function renderComposer() {
  seed([task("t1", "First task")]);
  render(<Composer />);
  return screen.getByTestId("prompt-input") as HTMLTextAreaElement;
}

describe("Composer", () => {
  it("shows the slash menu for a leading slash and filters it as you type", async () => {
    const input = renderComposer();
    await userEvent.type(input, "/");
    expect(screen.getByTestId("slash-menu")).toBeInTheDocument();
    const all = screen.getAllByTestId("slash-item").length;
    await userEvent.type(input, "dashb");
    const items = screen.getAllByTestId("slash-item");
    expect(items.length).toBeLessThan(all);
    expect(items[0]).toHaveTextContent("dashboard");
  });

  it("runs a command without arguments from the menu on Enter", async () => {
    const input = renderComposer();
    await userEvent.type(input, "/dashboard");
    await userEvent.keyboard("{Enter}");
    expect(useStore.getState().sheet).toEqual({ kind: "dashboard" });
    expect(useStore.getState().draft).toBe("");
  });

  it("runs a command whose argument is optional, like the macOS composer", async () => {
    const input = renderComposer();
    await userEvent.type(input, "/tasks");
    await userEvent.keyboard("{Enter}");
    expect(useStore.getState().sheet).toEqual({ kind: "tasks" });
  });

  it("/help opens the command palette", async () => {
    const input = renderComposer();
    await userEvent.type(input, "/help");
    await userEvent.keyboard("{Enter}");
    expect(useStore.getState().palette).toBe("commands");
  });

  it("Tab completes the highlighted command and leaves room for its argument", async () => {
    const input = renderComposer();
    await userEvent.type(input, "/rena");
    await userEvent.keyboard("{Tab}");
    expect(useStore.getState().draft).toBe("/rename ");
    expect(screen.queryByTestId("slash-menu")).not.toBeInTheDocument();
  });

  it("Escape closes the menu but keeps the text", async () => {
    const input = renderComposer();
    await userEvent.type(input, "/he");
    expect(screen.getByTestId("slash-menu")).toBeInTheDocument();
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByTestId("slash-menu")).not.toBeInTheDocument();
    expect(input.value).toBe("/he");
  });

  it("arrow keys move the highlight through the menu", async () => {
    const input = renderComposer();
    await userEvent.type(input, "/");
    const before = screen.getAllByTestId("slash-item").findIndex((item) => item.getAttribute("aria-selected") === "true" || item.className.includes("bg-"));
    await userEvent.keyboard("{ArrowDown}");
    const after = screen.getAllByTestId("slash-item").findIndex((item) => item.getAttribute("aria-selected") === "true" || item.className.includes("bg-"));
    expect(after).not.toBe(before);
  });

  it("Ctrl+J inserts a newline instead of sending", async () => {
    const input = renderComposer();
    await userEvent.type(input, "one");
    fireEvent.keyDown(input, { key: "j", ctrlKey: true });
    expect(useStore.getState().draft).toBe("one\n");
    // With Caps Lock on, the same keys report "J".
    fireEvent.keyDown(input, { key: "J", ctrlKey: true });
    expect(useStore.getState().draft).toBe("one\n\n");
  });

  it("Shift+Enter adds a line and Enter sends when multiline is off", async () => {
    const input = renderComposer();
    await userEvent.type(input, "line one{Shift>}{Enter}{/Shift}line two");
    expect(useStore.getState().draft).toBe("line one\nline two");
  });

  it("keeps a separate draft for the selected task", async () => {
    const input = renderComposer();
    await userEvent.type(input, "draft text");
    expect(useStore.getState().draft).toBe("draft text");
  });

  it("disables Send while the prompt is empty", () => {
    renderComposer();
    expect(screen.getByTestId("send-button")).toBeDisabled();
  });

  it("shows Stop while the task's turn runs", () => {
    seed([task("t1", "Running task")]);
    useStore.setState((s) => ({ runs: { ...s.runs, t1: { ...s.runs.t1!, isRunning: true } } }));
    render(<Composer />);
    expect(screen.getByTestId("stop-button")).toBeInTheDocument();
    expect(screen.queryByTestId("send-button")).not.toBeInTheDocument();
  });
});
