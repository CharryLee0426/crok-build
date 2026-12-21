import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Transcript } from "@renderer/components/Transcript";
import { useStore } from "@renderer/store/store";
import { message, type Message } from "@shared/transcript";
import { seed, task } from "./setup";

function show(messages: Message[], running = false) {
  seed([task("t1", "Task")]);
  useStore.setState((s) => ({
    transcripts: { t1: messages },
    runs: { t1: { ...s.runs.t1!, isRunning: running } },
  }));
  return render(<Transcript conversationID="t1" footer={null} />);
}

function withReducedMotion<T>(run: () => T): T {
  const previous = window.matchMedia;
  const media = {
    matches: true, media: "(prefers-reduced-motion: reduce)", onchange: null,
    addEventListener: vi.fn(), removeEventListener: vi.fn(), addListener: vi.fn(), removeListener: vi.fn(),
    dispatchEvent: () => false,
  } as unknown as MediaQueryList;
  window.matchMedia = vi.fn(() => media) as unknown as typeof window.matchMedia;
  try {
    return run();
  } finally {
    window.matchMedia = previous;
  }
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("reasoning block", () => {
  const thought = () => message("thought", "Let me consider the options.\n\n**First**, read the file.");

  it("streams with the thinking colours: liquid rim, progress bar, turning sparkle and a preview of the newest lines", () => {
    const { container } = show([message("user", "Think"), thought()], true);
    const row = screen.getByTestId("thought");
    expect(row).toHaveAttribute("data-streaming", "true");
    expect(screen.getByTestId("thought-title")).toHaveTextContent("Thinking…");
    expect(screen.getByTestId("thought-title")).toHaveClass("thinking-title-gradient");
    expect(row.style.getPropertyValue("--thinking-gradient")).toContain("linear-gradient");

    const sparkle = screen.getByTestId("thinking-sparkle");
    expect(sparkle).toHaveAttribute("data-turns", "true");
    expect(sparkle).toHaveAttribute("data-animated", "true");
    expect(sparkle).toHaveClass("thinking-turn");
    expect(sparkle.querySelector("linearGradient")).not.toBeNull();
    expect(sparkle.querySelector("path")?.getAttribute("fill")).toMatch(/^url\(#sparkle-/);

    const liquid = screen.getByTestId("thinking-liquid");
    expect(liquid).toHaveAttribute("data-animated", "true");
    expect(liquid.querySelectorAll(".thinking-liquid-layer")).toHaveLength(3);
    expect(within(liquid).getByTestId("thinking-liquid-wash")).toHaveClass("thinking-liquid-wash");
    expect(within(liquid).getByTestId("thinking-liquid-glow")).toHaveClass("thinking-liquid-glow");
    expect(within(liquid).getByTestId("thinking-liquid-rim")).toHaveClass("thinking-liquid-rim");

    const bar = screen.getByTestId("thinking-progress-bar");
    expect(bar).toHaveAttribute("data-animated", "true");
    expect(bar.querySelector(".thinking-progress-segment")).not.toBeNull();
    expect(bar.querySelector(".thinking-progress-gradient")).not.toBeNull();

    // Folded while streaming: a four-line glimpse of the newest reasoning, not the full text.
    const preview = screen.getByTestId("thought-preview");
    expect(preview).toHaveTextContent("Let me consider the options.");
    expect(preview.querySelector("strong")?.textContent).toBe("First");
    expect(screen.queryByTestId("thought-content")).toBeNull();
    expect(container.querySelector(".thought-card")).not.toBeNull();
  });

  it("expands to the full reasoning and collapses back to the preview", () => {
    show([message("user", "Think"), thought()], true);
    fireEvent.click(screen.getByTestId("thought-header"));
    expect(screen.getByTestId("thought-header")).toHaveAttribute("aria-expanded", "true");
    const content = screen.getByTestId("thought-content");
    expect(content).toHaveTextContent("Let me consider the options.");
    expect(content.querySelector("strong")?.textContent).toBe("First");
    expect(screen.queryByTestId("thought-preview")).toBeNull();
    expect(screen.getByTestId("thinking-progress-bar")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("thought-header"));
    expect(screen.queryByTestId("thought-content")).toBeNull();
    expect(screen.getByTestId("thought-preview")).toBeInTheDocument();
    expect(screen.getByTestId("thinking-progress-bar")).toBeInTheDocument();
  });

  it("settles once the turn ends: muted sparkle and title, no liquid, bar or preview", () => {
    show([message("user", "Think"), thought(), message("assistant", "Done.")], false);
    const row = screen.getByTestId("thought");
    expect(row).toHaveAttribute("data-streaming", "false");
    expect(screen.getByTestId("thought-title")).toHaveTextContent("Thinking");
    expect(screen.getByTestId("thought-title")).not.toHaveClass("thinking-title-gradient");
    const sparkle = screen.getByTestId("thinking-sparkle");
    expect(sparkle).toHaveAttribute("data-turns", "false");
    expect(sparkle).toHaveAttribute("data-animated", "false");
    expect(sparkle).not.toHaveClass("thinking-turn");
    expect(sparkle.querySelector("linearGradient")).toBeNull();
    expect(sparkle.querySelector("path")?.getAttribute("fill")).toBe("currentColor");
    expect(screen.queryByTestId("thinking-liquid")).toBeNull();
    expect(screen.queryByTestId("thinking-progress-bar")).toBeNull();
    expect(screen.queryByTestId("thought-preview")).toBeNull();

    fireEvent.click(screen.getByTestId("thought-header"));
    expect(screen.getByTestId("thought-content")).toHaveTextContent("Let me consider the options.");
  });

  it("keeps the colours still with Reduce Motion", () => {
    withReducedMotion(() => {
      show([message("user", "Think"), thought()], true);
      expect(screen.getByTestId("thinking-liquid")).toHaveAttribute("data-animated", "false");
      expect(screen.getByTestId("thinking-progress-bar")).toHaveAttribute("data-animated", "false");
      const sparkle = screen.getByTestId("thinking-sparkle");
      expect(sparkle).toHaveAttribute("data-turns", "true");
      expect(sparkle).toHaveAttribute("data-animated", "false");
      expect(sparkle).not.toHaveClass("thinking-turn");
      expect(sparkle.querySelector("linearGradient")).not.toBeNull();
    });
  });
});

describe("tool call", () => {
  it("shows the blue execution effect and spinner while the turn runs", () => {
    show([message("user", "Run tests"), message("tool", "Run `npm test`", { toolID: "call-1", status: "in_progress", toolKind: "execute" })], true);
    const row = screen.getByTestId("tool-call");
    expect(row).toHaveAttribute("data-status", "in_progress");
    expect(row).toHaveAttribute("data-tone", "running");

    const liquid = screen.getByTestId("executing-liquid");
    expect(liquid).toHaveAttribute("data-kind", "executing");
    expect(liquid).toHaveAttribute("data-animated", "true");
    expect(liquid.querySelectorAll(".thinking-liquid-layer")).toHaveLength(3);

    const spinner = screen.getByTestId("tool-spinner");
    expect(spinner).toHaveAttribute("data-animated", "true");
    expect(spinner).toHaveClass("thinking-turn");

    expect(screen.getByTestId("tool-title").querySelector("code")?.textContent).toBe("npm test");
    const status = screen.getByTestId("tool-status");
    expect(status).toHaveTextContent("in progress");
    expect(status).toHaveClass("tool-tone-running");
    expect(screen.queryByTestId("tool-detail")).toBeNull();
  });

  it("turns green when it completed and opens to what it printed", () => {
    show([message("user", "Run tests"), message("tool", "Run `npm test`", { toolID: "call-1", status: "completed", toolKind: "execute", detail: "12 passed" })], false);
    const row = screen.getByTestId("tool-call");
    expect(row).toHaveAttribute("data-tone", "completed");
    expect(screen.queryByTestId("executing-liquid")).toBeNull();
    expect(screen.queryByTestId("tool-spinner")).toBeNull();
    expect(screen.getByTestId("tool-status")).toHaveTextContent("completed");
    expect(screen.getByTestId("tool-status")).toHaveClass("tool-tone-completed");
    expect(row.querySelector(".tool-card")).toHaveAttribute("data-tone", "completed");
    expect(row.querySelector(".fold-icon")).toHaveClass("tool-tone-completed");

    fireEvent.click(screen.getByTestId("tool-header"));
    expect(screen.getByTestId("tool-detail")).toHaveTextContent("12 passed");
    expect(screen.queryByTestId("tool-no-output")).toBeNull();
  });

  it("turns red when it failed and opens to no output when it printed nothing", () => {
    show([message("user", "Run tests"), message("tool", "Run `npm test`", { toolID: "call-1", status: "failed", toolKind: "execute" })], false);
    const row = screen.getByTestId("tool-call");
    expect(row).toHaveAttribute("data-tone", "failed");
    expect(screen.getByTestId("tool-status")).toHaveTextContent("failed");
    expect(screen.getByTestId("tool-status")).toHaveClass("tool-tone-failed");
    expect(row.querySelector(".tool-card")).toHaveAttribute("data-tone", "failed");

    fireEvent.click(screen.getByTestId("tool-header"));
    expect(screen.getByTestId("tool-no-output")).toHaveTextContent("No additional output.");
  });

  it("is idle, without the execution effect, when the turn stops with it unfinished", () => {
    show([message("user", "Run tests"), message("tool", "Run `npm test`", { toolID: "call-1", status: "in_progress", toolKind: "execute" })], false);
    const row = screen.getByTestId("tool-call");
    expect(row).toHaveAttribute("data-tone", "idle");
    expect(screen.queryByTestId("executing-liquid")).toBeNull();
    expect(screen.queryByTestId("tool-spinner")).toBeNull();
    const status = screen.getByTestId("tool-status");
    expect(status).toHaveTextContent("in progress");
    expect(status).toHaveClass("tool-tone-idle");
  });

  it("keeps the spinner and liquid still with Reduce Motion", () => {
    withReducedMotion(() => {
      show([message("user", "Run tests"), message("tool", "npm test", { toolID: "call-1", status: "in_progress", toolKind: "execute" })], true);
      expect(screen.getByTestId("executing-liquid")).toHaveAttribute("data-animated", "false");
      const spinner = screen.getByTestId("tool-spinner");
      expect(spinner).toHaveAttribute("data-animated", "false");
      expect(spinner).not.toHaveClass("thinking-turn");
    });
  });
});
