import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { Transcript } from "@renderer/components/Transcript";
import { useStore } from "@renderer/store/store";
import { message } from "@shared/transcript";
import { seed, task } from "./setup";

function show(messages: ReturnType<typeof message>[]) {
  seed([task("t1", "Task")]);
  useStore.setState({ transcripts: { t1: messages } });
  return render(<Transcript conversationID="t1" footer={null} />);
}

describe("Transcript", () => {
  it("shows the prompt and the reply as Markdown", () => {
    show([message("user", "Summarize the repo"), message("assistant", "It has **two** parts:\n\n- a CLI\n- an app")]);
    expect(screen.getByTestId("user-message")).toHaveTextContent("Summarize the repo");
    const reply = screen.getByTestId("assistant-message");
    expect(reply.querySelector("strong")?.textContent).toBe("two");
    expect(reply.querySelectorAll("li")).toHaveLength(2);
  });

  it("shows tool calls with their status", () => {
    show([message("user", "Run the tests"), message("tool", "npm test", { toolID: "call-1", status: "completed", toolKind: "execute" })]);
    const tool = screen.getByTestId("tool-call");
    expect(tool).toHaveTextContent("npm test");
    expect(tool).toHaveAttribute("data-status", "completed");
  });

  it("folds reasoning under Thought", () => {
    show([message("user", "Think"), message("thought", "Let me consider the options."), message("assistant", "Done.")]);
    expect(screen.getByTestId("thought")).toBeInTheDocument();
  });

  it("copies a reply", async () => {
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    show([message("user", "Hi"), message("assistant", "Hello there")]);
    await userEvent.click(screen.getByTestId("copy-reply"));
    expect(writeText).toHaveBeenCalledWith("Hello there");
  });

  it("shows system notes", () => {
    show([message("user", "Hi"), message("system", "Context compacted")]);
    expect(screen.getByText("Context compacted")).toBeInTheDocument();
  });
});
