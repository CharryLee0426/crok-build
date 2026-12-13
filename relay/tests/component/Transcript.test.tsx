import { fireEvent, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { Transcript } from "@/components/session/Transcript";
import type { TranscriptProps } from "@/components/session/Transcript";
import type { BotCard } from "@/components/session/BotCommands";
import { fakeCommands, fakeEvents, fakePending } from "@/components/preview/fixtures";
import type { CommandId, PendingPrompt, TranscriptEvent } from "@/lib/types";
import { NOW, renderI18n } from "./helpers";

/**
 * The session transcript (components/session/Transcript.tsx): items grouped by author within ten minutes and by day,
 * long runs of tool calls folded, long tool output clipped, stop reasons and errors as system lines, the person's
 * prompts with their delivery ticks (Retry and Delete for a failed one), bot cards placed by time, A2UI surfaces, the
 * loading and history notices, and the jump-to-latest button.
 */

const MIN = 60_000;
let seq = 0;

function ev(at: number, e: Partial<TranscriptEvent> & Pick<TranscriptEvent, "kind" | "text">): TranscriptEvent {
  seq += 1;
  return {
    _id: `ev_${seq}` as TranscriptEvent["_id"],
    _creationTime: at,
    sessionDocId: "s1" as TranscriptEvent["sessionDocId"],
    seq,
    key: `k${seq}`,
    at,
    ...e,
  };
}

/** Events given oldest first, handed over newest first as `sessions:events` pages them. */
function props(chrono: TranscriptEvent[], over: Partial<TranscriptProps> = {}): TranscriptProps {
  return {
    events: [...chrono].reverse(),
    pending: [],
    commands: [],
    canLoadMore: false,
    loadingMore: false,
    isDone: true,
    firstLoad: false,
    loadMore: () => {},
    onRetry: () => {},
    onDiscard: () => {},
    now: NOW,
    ...over,
  };
}

function show(chrono: TranscriptEvent[], over: Partial<TranscriptProps> = {}) {
  return renderI18n(<Transcript {...props(chrono, over)} />);
}

beforeAll(() => {
  // jsdom has no layout: scrolling is a no-op there.
  Element.prototype.scrollTo = function () {};
});

describe("Transcript: structure", () => {
  it("renders the preview's session: replies, prompts, tools, errors, stop reasons", () => {
    renderI18n(
      <Transcript {...props([], { events: fakeEvents(NOW), commands: fakeCommands(NOW), pending: fakePending(NOW), computer: "MacBook Pro" })} />,
    );
    const log = screen.getByRole("log");
    expect(within(log).getByText(/The login test fails about one run in ten/)).toBeInTheDocument();
    expect(within(log).getByText("Model request failed: 529 overloaded. Retrying in 10 s.")).toBeInTheDocument();
    expect(within(log).getByText("Stopped")).toBeInTheDocument();
    expect(within(log).getByText("Yesterday")).toBeInTheDocument();
    expect(within(log).getByText("Today")).toBeInTheDocument();
    expect(within(log).getByText("from iPhone 17")).toBeInTheDocument();
    expect(within(log).getByText("The computer is busy with another prompt.")).toBeInTheDocument();
    expect(within(log).getByText("Start of the session")).toBeInTheDocument();
  });

  it("says the conversation is empty, or loading", () => {
    const { rerender } = show([]);
    expect(screen.getByText("No messages yet.")).toBeInTheDocument();
    rerender(<Transcript {...props([], { firstLoad: true, isDone: false })} />);
    expect(screen.getByText("Loading…")).toBeInTheDocument();
    rerender(<Transcript {...props([ev(NOW, { kind: "user", text: "hi" })], { loadingMore: true, isDone: false })} />);
    expect(screen.getByText("Loading earlier messages…")).toBeInTheDocument();
  });

  it("shows an empty notice only while there is nothing", () => {
    const { rerender } = show([], { emptyNotice: <p>Starts in ~/code/app</p> });
    expect(screen.getByText("Starts in ~/code/app")).toBeInTheDocument();
    rerender(<Transcript {...props([ev(NOW, { kind: "user", text: "hello" })], { emptyNotice: <p>Starts in ~/code/app</p> })} />);
    expect(screen.queryByText("Starts in ~/code/app")).not.toBeInTheDocument();
  });

  it("says the history is loading from the computer, or waits for it to come online", () => {
    const { rerender } = show([], { history: { computer: "MacBook Pro", online: true } });
    expect(screen.getByRole("status")).toHaveTextContent("Loading from MacBook Pro…");
    expect(screen.queryByText("No messages yet.")).not.toBeInTheDocument();
    rerender(<Transcript {...props([], { history: { computer: "dev-box", online: false } })} />);
    expect(screen.getByRole("status")).toHaveTextContent("dev-box is offline.");
  });

  it("puts a day header above each day", () => {
    const day1 = new Date(2026, 9, 20, 9, 0).getTime();
    show([ev(day1, { kind: "user", text: "old" }), ev(NOW - 5 * MIN, { kind: "user", text: "new" })]);
    expect(document.querySelectorAll("section")).toHaveLength(2);
  });

  it("groups one author's items within ten minutes, and splits after", () => {
    show([
      ev(NOW - 30 * MIN, { kind: "assistant", text: "one" }),
      ev(NOW - 25 * MIN, { kind: "assistant", text: "two" }),
      ev(NOW - 10 * MIN, { kind: "assistant", text: "three" }),
    ]);
    const groups = document.querySelectorAll("section > div > div");
    expect(groups).toHaveLength(2);
    expect(groups[0]).toHaveTextContent(/one.*two/);
    expect(groups[1]).toHaveTextContent("three");
  });
});

describe("Transcript: agent items", () => {
  it("collapses more than three tool calls to a count with the latest shown", async () => {
    const user = userEvent.setup();
    show([
      ev(NOW - 5 * MIN, { kind: "tool", title: "Read a.ts", toolKind: "read", status: "completed", text: "" }),
      ev(NOW - 5 * MIN, { kind: "tool", title: "Read b.ts", toolKind: "read", status: "failed", text: "" }),
      ev(NOW - 5 * MIN, { kind: "tool", title: "Edit c.ts", toolKind: "edit", status: "completed", text: "" }),
      ev(NOW - 4 * MIN, { kind: "tool", title: "Run tests", toolKind: "execute", status: "in_progress", text: "" }),
    ]);
    const toggle = screen.getByRole("button", { name: /4 tool calls/ });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(toggle).toHaveTextContent("1");
    expect(screen.getByText("Run tests")).toBeInTheDocument();
    expect(screen.queryByText("Read a.ts")).not.toBeInTheDocument();
    await user.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("Read a.ts")).toBeInTheDocument();
    expect(screen.getByText("Failed")).toHaveClass("sr-only");
  });

  it("shows three tool calls as they are", () => {
    show([
      ev(NOW - 5 * MIN, { kind: "tool", title: "One", status: "completed", text: "" }),
      ev(NOW - 5 * MIN, { kind: "tool", title: "Two", status: "pending", text: "" }),
      ev(NOW - 5 * MIN, { kind: "tool", title: "Three", toolKind: "search", text: "" }),
    ]);
    expect(screen.queryByRole("button", { name: /tool calls/ })).not.toBeInTheDocument();
    expect(screen.getByText("One")).toBeInTheDocument();
    expect(screen.getByText("Two")).toBeInTheDocument();
    expect(screen.getByText("Three")).toBeInTheDocument();
    expect(screen.getByText("Done")).toHaveClass("sr-only");
    expect(screen.getByText("Pending")).toHaveClass("sr-only");
  });

  it("clips long tool output behind Show more", async () => {
    const user = userEvent.setup();
    const output = Array.from({ length: 10 }, (_, i) => `line ${i + 1}`).join("\n");
    show([
      ev(NOW, { kind: "tool", title: "Run long", status: "completed", text: output }),
      ev(NOW, { kind: "tool", title: "Run short", status: "completed", text: "ok" }),
    ]);
    const pre = screen.getByText(/line 1\b/);
    expect(pre).toHaveClass("overflow-hidden");
    await user.click(screen.getByRole("button", { name: "Show more" }));
    expect(pre).not.toHaveClass("overflow-hidden");
    await user.click(screen.getByRole("button", { name: "Show less" }));
    expect(pre).toHaveClass("overflow-hidden");
    expect(screen.getAllByRole("button", { name: /Show/ })).toHaveLength(1);
  });

  it("clips one very long line too", () => {
    show([ev(NOW, { kind: "tool", title: "Fetch", status: "completed", text: "x".repeat(421) })]);
    expect(screen.getByRole("button", { name: "Show more" })).toBeInTheDocument();
  });

  it("folds thoughts under their title and drops empty ones", () => {
    show([
      ev(NOW - 2 * MIN, { kind: "thought", text: "Consider the cache first." }),
      ev(NOW - 2 * MIN, { kind: "thought", title: "Planning", text: "Then the tests." }),
      ev(NOW - 2 * MIN, { kind: "thought", text: "   " }),
    ]);
    expect(document.querySelectorAll("details")).toHaveLength(2);
    expect(screen.getByText("Thinking")).toBeInTheDocument();
    expect(screen.getByText("Planning")).toBeInTheDocument();
  });

  it("renders replies as Markdown", () => {
    show([ev(NOW, { kind: "assistant", text: "Use **bold** and `code`." })]);
    expect(screen.getByText("bold").tagName).toBe("STRONG");
    expect(screen.getByText("code").tagName).toBe("CODE");
  });

  it("renders an A2UI surface and passes its actions on", async () => {
    const user = userEvent.setup();
    const onA2uiAction = vi.fn();
    const surface = JSON.stringify({
      surfaceId: "confirm",
      components: [
        { id: "root", component: "Column", children: ["go"] },
        { id: "go", component: "Button", label: "Deploy", action: { event: { name: "deploy" } } },
      ],
    });
    show([ev(NOW, { kind: "a2ui", title: "Deploy to staging", text: surface })], { onA2uiAction });
    expect(screen.getByText("Deploy to staging")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Deploy" }));
    expect(onA2uiAction).toHaveBeenCalledWith(expect.objectContaining({ surfaceId: "confirm", name: "deploy" }));
  });
});

describe("Transcript: system lines", () => {
  it.each([
    ["cancelled", "Stopped"],
    ["max_tokens", "The reply reached the output limit"],
    ["refusal", "The model declined to continue"],
    ["max_turn_requests", "Stopped after the maximum number of steps"],
  ])("names the stop reason %s", (status, text) => {
    show([ev(NOW, { kind: "system", status, text: "" })]);
    expect(screen.getByText(text)).toBeInTheDocument();
  });

  it("hides a plain end of turn but shows other notices", () => {
    show([
      ev(NOW, { kind: "system", status: "end_turn", text: "" }),
      ev(NOW, { kind: "system", text: "Context compacted" }),
      ev(NOW, { kind: "error", text: "", title: "Model unavailable" }),
    ]);
    expect(screen.getByText("Context compacted")).toBeInTheDocument();
    expect(screen.getByText("Model unavailable")).toBeInTheDocument();
  });
});

describe("Transcript: prompts", () => {
  const prompt = (over: Partial<PendingPrompt>): PendingPrompt => ({ key: "p1", text: "Run it", createdAt: NOW, tick: "sending", ...over });

  it("marks each delivery state", () => {
    show([], {
      pending: [
        prompt({ key: "a", text: "a", tick: "sending" }),
        prompt({ key: "b", text: "b", tick: "pending" }),
        prompt({ key: "c", text: "c", tick: "delivered" }),
      ],
    });
    expect(screen.getByTitle("Sending")).toBeInTheDocument();
    expect(screen.getByTitle("Waiting for the computer")).toBeInTheDocument();
    expect(screen.getByTitle("Delivered")).toBeInTheDocument();
  });

  it("offers Retry and Delete for a failed prompt", async () => {
    const user = userEvent.setup();
    const onRetry = vi.fn();
    const onDiscard = vi.fn();
    const failed = prompt({ tick: "failed", error: "Offline" });
    show([], { pending: [failed], onRetry, onDiscard });
    expect(screen.getByText("Offline")).toBeInTheDocument();
    expect(screen.getByLabelText("Not delivered")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Retry" }));
    expect(onRetry).toHaveBeenCalledWith(failed);
    await user.click(screen.getByRole("button", { name: "Delete" }));
    expect(onDiscard).toHaveBeenCalledWith(failed);
  });

  it("ticks a remote prompt by its command's state, and says where it came from", () => {
    const delivered = { _id: "cmd_d" as CommandId, status: "delivered", fromLabel: "Pixel 10", clientId: null } as never;
    const done = { _id: "cmd_x" as CommandId, status: "done", fromLabel: "Web", clientId: null } as never;
    show(
      [
        ev(NOW - 3 * MIN, { kind: "user", text: "from phone", origin: "remote", commandId: "cmd_d" as CommandId }),
        ev(NOW - 2 * MIN, { kind: "user", text: "from web", origin: "remote", commandId: "cmd_x" as CommandId }),
        ev(NOW - 1 * MIN, { kind: "user", text: "typed there" }),
      ],
      { commands: [delivered, done] },
    );
    expect(screen.getByText("from Pixel 10")).toBeInTheDocument();
    expect(screen.queryByText("from Web")).not.toBeInTheDocument();
    expect(screen.getByTitle("Delivered")).toBeInTheDocument();
    expect(screen.getByTitle("Done")).toBeInTheDocument();
  });
});

describe("Transcript: cards and scrolling", () => {
  it("places bot cards by time", () => {
    const card: BotCard = { id: "card-1", kind: "model", createdAt: NOW - 5 * MIN, state: "choosing" };
    show([ev(NOW - 10 * MIN, { kind: "user", text: "before" }), ev(NOW - 1 * MIN, { kind: "user", text: "after" })], {
      cards: [card],
      renderCard: (c) => <p data-testid="card">{c.id}</p>,
    });
    const text = screen.getByRole("log").textContent ?? "";
    expect(text.indexOf("before")).toBeLessThan(text.indexOf("card-1"));
    expect(text.indexOf("card-1")).toBeLessThan(text.indexOf("after"));
  });

  it("offers a jump to the latest message when scrolled up, counting new replies", async () => {
    const user = userEvent.setup();
    const scrollTo = vi.spyOn(Element.prototype, "scrollTo");
    const first = [ev(NOW - 3 * MIN, { kind: "user", text: "q" })];
    const { rerender } = show(first);
    const log = screen.getByRole("log");
    expect(screen.queryByRole("button", { name: "Jump to the latest message" })).not.toBeInTheDocument();

    log.scrollTop = -500;
    fireEvent.scroll(log);
    const jump = screen.getByRole("button", { name: "Jump to the latest message" });
    expect(jump).not.toHaveTextContent(/\d/);

    rerender(<Transcript {...props([...first, ev(NOW - 1 * MIN, { kind: "assistant", text: "a1" }), ev(NOW, { kind: "assistant", text: "a2" })])} />);
    expect(screen.getByRole("button", { name: "Jump to the latest message" })).toHaveTextContent("2");

    await user.click(screen.getByRole("button", { name: "Jump to the latest message" }));
    expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: "smooth" });

    log.scrollTop = 0;
    fireEvent.scroll(log);
    expect(screen.queryByRole("button", { name: "Jump to the latest message" })).not.toBeInTheDocument();
  });

  it("loads older pages while the top is near", () => {
    const loadMore = vi.fn();
    const { rerender } = show([ev(NOW, { kind: "user", text: "x" })], { canLoadMore: true, loadMore, isDone: false });
    // jsdom has no layout, so the top is always "in view".
    expect(loadMore).toHaveBeenCalled();
    loadMore.mockClear();
    rerender(<Transcript {...props([ev(NOW, { kind: "user", text: "x" })], { canLoadMore: true, loadingMore: true, loadMore, isDone: false })} />);
    expect(loadMore).not.toHaveBeenCalled();
  });
});
