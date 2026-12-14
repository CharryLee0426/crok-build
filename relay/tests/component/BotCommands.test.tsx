import { act, renderHook, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { FAKE_MODELS } from "@/components/preview/fixtures";
import { BotCardView, CommandPanel, useBotCards } from "@/components/session/BotCommands";
import type { BotCard, CardSession, ComposerCommand, ConfigKind } from "@/components/session/BotCommands";
import type { CommandId } from "@/lib/types";
import { I18n, renderI18n } from "./helpers";

/**
 * The composer's slash commands on screen (components/session/BotCommands.tsx): the command list, the `/model` and
 * `/think` cards with their inline keyboards in every state, and the card state machine — open (with or without an
 * argument), choose, apply through the relay, settle when the computer reports back.
 */

beforeAll(() => {
  // jsdom lays nothing out, so it has no scrollIntoView.
  Element.prototype.scrollIntoView = () => {};
});

const button = (text: string) => screen.getByText(text).closest("button") as HTMLButtonElement;

const session = (over: Partial<CardSession> = {}): CardSession => ({
  model: "grok-4",
  effort: null,
  deviceName: "MacBook Pro",
  deviceOnline: true,
  models: FAKE_MODELS,
  ...over,
});

const card = (over: Partial<BotCard> = {}): BotCard => ({ id: "c1", kind: "model", createdAt: 0, state: "choosing", ...over });

describe("CommandPanel", () => {
  const commands: ComposerCommand[] = [
    { name: "new", description: "Start a new session", hint: "[prompt]", takesArgs: true, local: true },
    { name: "info", description: "Session info", takesArgs: false, local: true },
    { name: "compact", description: "Summarize", takesArgs: false, local: false },
  ];

  it("lists commands as options, the active one selected", () => {
    renderI18n(<CommandPanel id="cmds" commands={commands} active={1} onHover={() => {}} onPick={() => {}} />);
    const list = screen.getByRole("listbox", { name: "Commands" });
    const options = within(list).getAllByRole("option");
    expect(options.map((o) => o.getAttribute("aria-selected"))).toEqual(["false", "true", "false"]);
    expect(options[0]).toHaveTextContent("/new[prompt]Start a new session");
    expect(options[0]).toHaveAttribute("id", "cmds-0");
    // A line between the device's commands and the session's.
    expect(options[2]).toHaveClass("border-t");
    expect(options[1]).not.toHaveClass("border-t");
  });

  it("reports hover and picks, keeping the focus in the composer", async () => {
    const user = userEvent.setup();
    const onHover = vi.fn();
    const onPick = vi.fn();
    renderI18n(
      <>
        <input aria-label="Message" />
        <CommandPanel id="cmds" commands={commands} active={0} onHover={onHover} onPick={onPick} />
      </>,
    );
    const field = screen.getByLabelText("Message");
    field.focus();
    await user.hover(screen.getAllByRole("option")[2]);
    expect(onHover).toHaveBeenLastCalledWith(2);
    await user.click(screen.getAllByRole("option")[2]);
    expect(onPick).toHaveBeenCalledWith(commands[2]);
    expect(field).toHaveFocus();
  });

  it("scrolls the active option into view", () => {
    const scroll = vi.spyOn(Element.prototype, "scrollIntoView");
    const { rerender } = renderI18n(<CommandPanel id="cmds" commands={commands} active={0} onHover={() => {}} onPick={() => {}} />);
    rerender(<CommandPanel id="cmds" commands={commands} active={2} onHover={() => {}} onPick={() => {}} />);
    expect(scroll).toHaveBeenLastCalledWith({ block: "nearest" });
  });
});

describe("BotCardView", () => {
  it("offers the computer's models, the current one marked", async () => {
    const user = userEvent.setup();
    const onChoose = vi.fn();
    renderI18n(<BotCardView card={card()} session={session()} onChoose={onChoose} />);
    expect(screen.getByText("Model for this session")).toBeInTheDocument();
    const buttons = screen.getAllByRole("button");
    expect(buttons).toHaveLength(FAKE_MODELS.length);
    const current = button("Grok 4");
    expect(current).toHaveAttribute("aria-pressed", "true");
    expect(within(current).getByLabelText("Current")).toBeInTheDocument();
    await user.click(button("Grok Code Fast 1"));
    expect(onChoose).toHaveBeenCalledWith("grok-code-fast-1");
  });

  it("offers thinking levels in the reader's language", () => {
    renderI18n(<BotCardView card={card({ kind: "reasoning_effort" })} session={session({ effort: "low" })} onChoose={() => {}} />, {
      lang: "de",
    });
    const buttons = screen.getAllByRole("button");
    expect(buttons).toHaveLength(4);
    expect(buttons[0]).toHaveAttribute("aria-pressed", "true");
    expect(buttons[0]).toHaveTextContent("Niedrig");
  });

  it("spins on the choice being applied and disables the keyboard", () => {
    renderI18n(<BotCardView card={card({ state: "applying", value: "grok-code-fast-1" })} session={session()} onChoose={() => {}} />);
    for (const button of screen.getAllByRole("button")) expect(button).toBeDisabled();
    expect(button("Grok Code Fast 1")).not.toHaveClass("opacity-60");
    expect(button("DeepSeek V3.2")).toHaveClass("opacity-60");
  });

  it("folds into a line once done", () => {
    renderI18n(<BotCardView card={card({ state: "done", value: "anthropic/claude-sonnet-4-5" })} session={session()} onChoose={() => {}} />);
    expect(screen.getByText("Model: Claude Sonnet 4.5")).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("names the current level when a done card has no value", () => {
    renderI18n(<BotCardView card={card({ kind: "reasoning_effort", state: "done" })} session={session()} onChoose={() => {}} />);
    expect(screen.getByText("Thinking level: High")).toBeInTheDocument();
  });

  it("shows a failure and keeps the buttons", () => {
    renderI18n(<BotCardView card={card({ state: "failed", error: "No crok there" })} session={session()} onChoose={() => {}} />);
    expect(screen.getByRole("alert")).toHaveTextContent("Not changed: No crok there");
    expect(screen.getAllByRole("button").length).toBeGreaterThan(0);
  });

  it("explains a missing or ambiguous argument", () => {
    const { rerender } = renderI18n(
      <BotCardView card={card({ miss: { arg: "gpt", reason: "none" } })} session={session()} onChoose={() => {}} />,
    );
    expect(screen.getByText("Nothing matches “gpt”. Pick one:")).toBeInTheDocument();
    rerender(<BotCardView card={card({ miss: { arg: "grok", reason: "several" } })} session={session()} onChoose={() => {}} />);
    expect(screen.getByText("“grok” matches more than one. Pick one:")).toBeInTheDocument();
  });

  it("says why there is nothing to choose", () => {
    const { rerender } = renderI18n(<BotCardView card={card()} session={session({ models: null })} onChoose={() => {}} />);
    expect(screen.getByText("MacBook Pro doesn't offer model choices yet. Update crok there.")).toBeInTheDocument();
    rerender(<BotCardView card={card()} session={session({ models: null, deviceOnline: false })} onChoose={() => {}} />);
    expect(screen.getByText("MacBook Pro is offline, so there is nothing to choose from.")).toBeInTheDocument();
    rerender(
      <BotCardView card={card({ kind: "reasoning_effort" })} session={session({ model: "deepseek/deepseek-chat" })} onChoose={() => {}} />,
    );
    expect(screen.getByText("This model has no thinking levels.")).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
});

describe("useBotCards", () => {
  function setup(over: { session?: CardSession; apply?: (kind: ConfigKind, value: string) => Promise<CommandId> } = {}) {
    const apply = vi.fn(over.apply ?? (async () => "cmd_1" as CommandId));
    const hook = renderHook(
      () => useBotCards({ session: "session" in over ? over.session : session(), apply, errorText: (e) => `E: ${String(e)}` }),
      { wrapper: I18n },
    );
    return { ...hook, apply };
  }

  it("opens a choosing card for a bare command", () => {
    vi.spyOn(Date, "now").mockReturnValue(1234);
    const { result, apply } = setup();
    act(() => result.current.open("model"));
    expect(result.current.cards).toEqual([{ id: "card-1", kind: "model", createdAt: 1234, state: "choosing" }]);
    expect(apply).not.toHaveBeenCalled();
    vi.restoreAllMocks();
  });

  it("applies an argument that picks one choice, then follows the command", async () => {
    const { result, apply } = setup();
    await act(async () => result.current.open("model", " grok code "));
    expect(apply).toHaveBeenCalledWith("model", "grok-code-fast-1");
    expect(result.current.cards[0]).toMatchObject({ state: "applying", value: "grok-code-fast-1", commandId: "cmd_1" });
    act(() => result.current.settle("card-1", "done"));
    expect(result.current.cards[0].state).toBe("done");
  });

  it("notes an argument that matched nothing or several", () => {
    const { result, apply } = setup();
    act(() => result.current.open("model", "zzz"));
    act(() => result.current.open("model", "grok"));
    expect(result.current.cards.map((c) => c.miss)).toEqual([
      { arg: "zzz", reason: "none" },
      { arg: "grok", reason: "several" },
    ]);
    expect(apply).not.toHaveBeenCalled();
  });

  it("finishes at once when the value is already in use", async () => {
    const { result, apply } = setup();
    act(() => result.current.open("reasoning_effort"));
    await act(async () => result.current.choose("card-1", "high"));
    expect(apply).not.toHaveBeenCalled();
    expect(result.current.cards[0]).toMatchObject({ state: "done", value: "high" });
  });

  it("ignores taps while applying and on unknown cards", async () => {
    let resolve: (id: CommandId) => void = () => {};
    const { result, apply } = setup({ apply: () => new Promise((r) => (resolve = r)) });
    act(() => result.current.open("model"));
    act(() => result.current.choose("card-1", "grok-code-fast-1"));
    act(() => result.current.choose("card-1", "deepseek/deepseek-chat"));
    act(() => result.current.choose("card-9", "grok-4"));
    expect(apply).toHaveBeenCalledTimes(1);
    await act(async () => resolve("cmd_7" as CommandId));
    expect(result.current.cards[0]).toMatchObject({ state: "applying", commandId: "cmd_7" });
  });

  it("shows a refused apply as failed, and lets a retry clear the error", async () => {
    let fail = true;
    const { result } = setup({
      apply: async () => {
        if (fail) throw new Error("offline");
        return "cmd_2" as CommandId;
      },
    });
    act(() => result.current.open("model"));
    await act(async () => result.current.choose("card-1", "grok-code-fast-1"));
    expect(result.current.cards[0]).toMatchObject({ state: "failed", error: "E: Error: offline" });
    fail = false;
    await act(async () => result.current.choose("card-1", "grok-code-fast-1"));
    expect(result.current.cards[0]).toMatchObject({ state: "applying", error: undefined, commandId: "cmd_2" });
  });

  it("settles a failure with the computer's error, or none", () => {
    const { result } = setup();
    act(() => result.current.open("model"));
    act(() => result.current.settle("card-1", "failed", "Invalid model"));
    expect(result.current.cards[0]).toMatchObject({ state: "failed", error: "Invalid model" });
    act(() => result.current.settle("card-1", "failed", ""));
    expect(result.current.cards[0].error).toBeUndefined();
  });

  it("opens a plain card when the session is not loaded yet", () => {
    const { result, apply } = setup({ session: undefined });
    act(() => result.current.open("model", "grok-4"));
    expect(result.current.cards[0]).toMatchObject({ state: "choosing" });
    expect(result.current.cards[0].miss).toBeUndefined();
    expect(apply).not.toHaveBeenCalled();
  });

  it("numbers cards in order", () => {
    const { result } = setup();
    act(() => {
      result.current.open("model");
      result.current.open("reasoning_effort");
    });
    expect(result.current.cards.map((c) => c.id)).toEqual(["card-1", "card-2"]);
  });
});
