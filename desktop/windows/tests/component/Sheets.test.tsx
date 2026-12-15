import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { findMatches, Sheets } from "@renderer/components/Sheets";
import { browserURL } from "@renderer/components/SidePanel";
import { bridge, useStore, type Sheet } from "@renderer/store/store";
import { message } from "@shared/transcript";
import { TUTORIAL_TOPICS } from "@shared/tutorial";
import { seed, task } from "./setup";

function open(sheet: Sheet) {
  useStore.setState({ sheet });
  return render(<Sheets />);
}

describe("Sheets", () => {
  it("renders nothing without a sheet", () => {
    const { container } = render(<Sheets />);
    expect(container).toBeEmptyDOMElement();
  });

  it("renames a task with Enter", async () => {
    seed([task("t1", "Old title")]);
    open({ kind: "rename", id: "t1" });
    const input = screen.getByTestId("rename-input");
    expect(input).toHaveValue("Old title");
    await userEvent.clear(input);
    await userEvent.type(input, "New title{Enter}");
    expect(useStore.getState().state.conversations[0]!.title).toBe("New title");
    expect(useStore.getState().sheet).toBeNull();
  });

  it("will not save an empty title", async () => {
    seed([task("t1", "Old title")]);
    open({ kind: "rename", id: "t1" });
    await userEvent.clear(screen.getByTestId("rename-input"));
    expect(screen.getByTestId("rename-save")).toBeDisabled();
  });

  it("previews themes with the arrow keys and Escape restores the original", async () => {
    useStore.setState((s) => ({ prefs: { ...s.prefs, theme: "auto" } }));
    open({ kind: "theme" });
    await userEvent.keyboard("{ArrowDown}");
    await waitFor(() => expect(useStore.getState().prefs.theme).not.toBe("auto"));
    expect(bridge().state.setPreferences).toHaveBeenCalled();
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(useStore.getState().prefs.theme).toBe("auto"));
    expect(useStore.getState().sheet).toBeNull();
  });

  it("steps through the tutorial with Windows key names", async () => {
    open({ kind: "tutorial" });
    expect(screen.getAllByTestId("tutorial-topic")).toHaveLength(TUTORIAL_TOPICS.length);
    const first = screen.getByTestId("tutorial-content").textContent;
    await userEvent.click(screen.getByTestId("tutorial-next"));
    expect(screen.getByTestId("tutorial-content").textContent).not.toBe(first);
    for (const topic of screen.getAllByTestId("tutorial-topic")) {
      await userEvent.click(topic);
      expect(screen.getByTestId("tutorial-content").textContent).not.toMatch(/⌘|Cmd\+|Option\+/);
    }
  });

  it("finds text in the conversation", async () => {
    seed([task("t1", "Task")]);
    useStore.setState({ transcripts: { t1: [message("user", "Where is the parser?"), message("assistant", "The parser lives in src/parse.ts.")] } });
    open({ kind: "find", query: "parser" });
    await waitFor(() => expect(screen.getAllByText(/parser/i).length).toBeGreaterThanOrEqual(2));
  });

  it("saves a memory note through the bridge", async () => {
    seed([task("t1", "Task")]);
    open({ kind: "remember", text: "Prefer tabs in Makefiles." });
    await act(async () => { await Promise.resolve(); });
    await userEvent.click(screen.getByTestId("remember-save"));
    await waitFor(() => expect(bridge().memory.save).toHaveBeenCalledWith("Prefer tabs in Makefiles.", "legacy"));
    await waitFor(() => expect(useStore.getState().sheet).toBeNull());
  });

  it("closes on Escape", async () => {
    open({ kind: "about" });
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    await userEvent.keyboard("{Escape}");
    expect(useStore.getState().sheet).toBeNull();
  });
});

describe("findMatches", () => {
  const messages = [message("user", "Alpha beta gamma"), message("assistant", "BETA again, and beta once more"), message("user", "nothing here")];

  it("matches case-insensitively across messages", () => {
    const found = findMatches(messages, "beta");
    expect(found.map((m) => m.message.text)).toEqual([messages[0]!.text, messages[1]!.text]);
  });

  it("returns nothing for a blank query and honours the limit", () => {
    expect(findMatches(messages, "   ")).toEqual([]);
    expect(findMatches(messages, "beta", 1)).toHaveLength(1);
  });

  it("gives a snippet around the match", () => {
    expect(findMatches(messages, "gamma")[0]!.snippet).toContain("gamma");
  });
});

describe("browserURL", () => {
  it("keeps full addresses and adds https to bare hosts", () => {
    expect(browserURL("https://example.com/a")).toBe("https://example.com/a");
    expect(browserURL("example.com")).toBe("https://example.com");
  });

  it("opens local servers over http", () => {
    expect(browserURL("localhost:3000")).toBe("http://localhost:3000");
  });

  it("searches for anything that is not an address", () => {
    expect(browserURL("how to write tests")).toMatch(/^https:\/\/.*q=how(\+|%20)to(\+|%20)write(\+|%20)tests/);
  });
});
