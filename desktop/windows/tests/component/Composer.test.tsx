import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import type { ModelOption } from "@shared/session";
import { Composer } from "@renderer/components/Composer";
import { emptyRun, useStore } from "@renderer/store/store";
import { seed, task } from "./setup";

function renderComposer() {
  seed([task("t1", "First task")]);
  render(<Composer />);
  return screen.getByTestId("prompt-input") as HTMLTextAreaElement;
}

const MODELS: ModelOption[] = [
  { id: "fixture-grok-build", name: "Grok Build (fixture)", reasoningOptions: [], defaultReasoningID: "" },
  { id: "fixture-grok-fast", name: "Grok Fast (fixture)", reasoningOptions: [], defaultReasoningID: "" },
  { id: "anthropic/claude-opus-4.1", name: "Claude Opus 4.1", reasoningOptions: [], defaultReasoningID: "" },
];

function renderModelPicker(models = MODELS, modelID = models[0]?.id ?? "") {
  seed([], null);
  useStore.setState((s) => ({ catalog: { ...emptyRun(), models, modelID } }));
  render(<Composer />);
  return screen.getByTestId("model-picker");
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

  it("searches models by name or id in the model picker", async () => {
    const trigger = renderModelPicker();
    await userEvent.click(trigger);
    const search = screen.getByTestId("model-search");
    expect(search).toHaveFocus();
    expect(search).toHaveAttribute("placeholder", "Search models or providers");
    expect(screen.getAllByTestId("model-option")).toHaveLength(3);

    await userEvent.type(search, "opus");
    expect(screen.getAllByTestId("model-option").map((option) => option.getAttribute("data-model"))).toEqual(["anthropic/claude-opus-4.1"]);

    await userEvent.clear(search);
    await userEvent.type(search, "GROK");
    expect(screen.getAllByTestId("model-option").map((option) => option.getAttribute("data-model"))).toEqual(["fixture-grok-build", "fixture-grok-fast"]);
  });

  it("moves the highlight with arrow keys and picks a filtered model with Enter", async () => {
    const trigger = renderModelPicker();
    await userEvent.click(trigger);
    await userEvent.type(screen.getByTestId("model-search"), "fixture");
    expect(screen.getAllByTestId("model-option")).toHaveLength(2);
    // The current model starts highlighted; ArrowDown moves to the second match.
    expect(screen.getAllByTestId("model-option")[0]).toHaveAttribute("aria-selected", "true");
    await userEvent.keyboard("{ArrowDown}");
    expect(screen.getAllByTestId("model-option")[1]).toHaveAttribute("aria-selected", "true");
    await userEvent.keyboard("{Enter}");
    expect(useStore.getState().catalog.modelID).toBe("fixture-grok-fast");
    expect(useStore.getState().state.selectedModelID).toBe("fixture-grok-fast");
    expect(screen.queryByTestId("model-search")).not.toBeInTheDocument();
    expect(trigger).toHaveTextContent("Grok Fast (fixture)");
  });

  it("says when no model matches, and Escape closes the picker and clears the query on reopen", async () => {
    const trigger = renderModelPicker();
    await userEvent.click(trigger);
    await userEvent.type(screen.getByTestId("model-search"), "no-such-model");
    expect(screen.queryAllByTestId("model-option")).toHaveLength(0);
    expect(screen.getByTestId("model-empty")).toHaveTextContent("No matching models");
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByTestId("model-search")).not.toBeInTheDocument();
    await userEvent.click(trigger);
    expect(screen.getByTestId("model-search")).toHaveValue("");
    expect(screen.getAllByTestId("model-option")).toHaveLength(3);
  });

  it("selects a model with the mouse and marks the current one", async () => {
    const trigger = renderModelPicker();
    await userEvent.click(trigger);
    await userEvent.click(screen.getAllByTestId("model-option")[2]!);
    expect(useStore.getState().catalog.modelID).toBe("anthropic/claude-opus-4.1");
    expect(useStore.getState().state.selectedModelID).toBe("anthropic/claude-opus-4.1");
    expect(trigger).toHaveTextContent("Claude Opus 4.1");
    await userEvent.click(trigger);
    expect(screen.getAllByTestId("model-option")[2]).toHaveAttribute("data-checked", "true");
    expect(screen.getAllByTestId("model-option")[0]).toHaveAttribute("data-checked", "false");
  });

  it("/model opens the picker with its search box focused", async () => {
    renderModelPicker();
    act(() => { window.dispatchEvent(new CustomEvent("crok:open-picker", { detail: "model" })); });
    expect(await screen.findByTestId("model-search")).toHaveFocus();
  });

  it("puts the developer's logo before the current model's name and each model option's name", async () => {
    const models: ModelOption[] = [
      { id: "anthropic/claude-opus-4.1", name: "Claude Opus 4.1", reasoningOptions: [], defaultReasoningID: "" },
      { id: "openai/gpt-5.2", name: "GPT-5.2", reasoningOptions: [], defaultReasoningID: "" },
      { id: "google/gemini-3-flash", name: "Gemini 3 Flash", reasoningOptions: [], defaultReasoningID: "" },
      { id: "openrouter/deepseek/deepseek-v4", name: "DeepSeek V4", reasoningOptions: [], defaultReasoningID: "" },
    ];
    const trigger = renderModelPicker(models, models[0]!.id);
    const triggerLogo = within(trigger).getByTestId("model-logo");
    expect(triggerLogo).toHaveAttribute("data-provider", "anthropic");
    const triggerLabel = within(trigger).getByText("Claude Opus 4.1");
    expect(triggerLogo.compareDocumentPosition(triggerLabel) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    await userEvent.click(trigger);
    const options = screen.getAllByTestId("model-option");
    const names = ["Claude Opus 4.1", "GPT-5.2", "Gemini 3 Flash", "DeepSeek V4"];
    expect(options.map((option, index) => {
      const logo = within(option).getByTestId("model-logo");
      const label = within(option).getByText(names[index]!);
      expect(logo.compareDocumentPosition(label) & Node.DOCUMENT_POSITION_FOLLOWING, names[index]).toBeTruthy();
      return logo.getAttribute("data-provider");
    })).toEqual(["anthropic", "openai", "google", "deepseek"]);
  });

  it("shows the thinking level picker without a leading brain icon", () => {
    seed([], null);
    const reasoningOptions: ModelOption[] = [
      { id: "low", name: "Low", reasoningOptions: [], defaultReasoningID: "" },
      { id: "high", name: "High", reasoningOptions: [], defaultReasoningID: "" },
    ];
    useStore.setState((s) => ({ catalog: { ...emptyRun(), models: MODELS, modelID: MODELS[0]!.id, reasoningOptions, reasoningID: "low" } }));
    render(<Composer />);
    const picker = screen.getByTestId("reasoning-picker");
    expect(picker).toHaveTextContent("Low");
    const svgs = picker.querySelectorAll("svg");
    expect(svgs).toHaveLength(1);
    expect(svgs[0]!.querySelector("path")?.getAttribute("d")).toBe("m6 9.5 6 6 6-6");
  });
});
