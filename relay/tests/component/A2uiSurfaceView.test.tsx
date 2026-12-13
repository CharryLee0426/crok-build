import { act, fireEvent, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { A2uiSurfaceView } from "@/components/session/A2uiSurfaceView";
import type { A2uiActionPayload } from "@/lib/a2ui";
import { renderI18n } from "./helpers";

/**
 * The A2UI card renderer in the transcript (components/session/A2uiSurfaceView.tsx): what each component kind renders,
 * two-way binding of inputs to the surface's data model, and what a button sends back to the agent — its event name,
 * resolved context and data model — or why it sends nothing (failed checks, unsafe openUrl, no handler).
 */

type Component = Record<string, unknown> & { id: string; component: string };

function surface(components: Component[], extra: Record<string, unknown> = {}) {
  return JSON.stringify({ surfaceId: "s1", components, ...extra });
}

function show(components: Component[], extra: Record<string, unknown> = {}, onAction?: (a: A2uiActionPayload) => void, title?: string) {
  return renderI18n(<A2uiSurfaceView rawText={surface(components, extra)} onAction={onAction} title={title} />);
}

const column = (...children: string[]): Component => ({ id: "root", component: "Column", children });

afterEach(() => {
  vi.restoreAllMocks();
});

describe("A2uiSurfaceView: the frame", () => {
  it("renders nothing for text that is not a surface, or a surface without its root", () => {
    const { container, rerender } = renderI18n(<A2uiSurfaceView rawText="not json" />);
    expect(container).toBeEmptyDOMElement();
    rerender(<A2uiSurfaceView rawText={surface([{ id: "other", component: "Text", text: "x" }])} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("shows the A2UI badge and the surface's title, else the given one", () => {
    const { rerender } = show([column()], { title: "Deploy" }, undefined, "Fallback");
    expect(screen.getByText("A2UI")).toBeInTheDocument();
    expect(screen.getByText("Deploy")).toBeInTheDocument();
    expect(screen.queryByText("Fallback")).not.toBeInTheDocument();
    rerender(<A2uiSurfaceView rawText={surface([column()])} title="Fallback" />);
    expect(screen.getByText("Fallback")).toBeInTheDocument();
    expect(document.querySelector("[data-a2ui-surface='s1']")).not.toBeNull();
  });

  it("says a deleted surface was closed", () => {
    show([column()], { deleted: true, title: "Form" });
    expect(screen.getByText("UI closed: Form")).toBeInTheDocument();
    expect(screen.queryByText("A2UI")).not.toBeInTheDocument();
  });

  it("says closed without a title when there is none", () => {
    show([], { deleted: true });
    expect(screen.getByText("UI closed")).toBeInTheDocument();
  });
});

describe("A2uiSurfaceView: display components", () => {
  it("renders text variants, inline markdown in headings, and markdown in body text", () => {
    show([
      column("h1", "h2", "h3", "h5", "cap", "body"),
      { id: "h1", component: "Text", variant: "h1", text: "Big **bold**" },
      { id: "h2", component: "Text", variant: "h2", text: "Two `code`" },
      { id: "h3", component: "Text", variant: "h3", text: "Three *em*" },
      { id: "h5", component: "Text", variant: "h5", text: "Five" },
      { id: "cap", component: "Text", variant: "caption", text: "small print" },
      { id: "body", component: "Text", text: "- one\n- [link](https://example.com)" },
    ]);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Big bold");
    expect(screen.getByRole("heading", { level: 1 }).querySelector("strong")).toHaveTextContent("bold");
    expect(screen.getByRole("heading", { level: 2 }).querySelector("code")).toHaveTextContent("code");
    expect(screen.getByRole("heading", { level: 3 }).querySelector("em")).toHaveTextContent("em");
    expect(screen.getByRole("heading", { level: 4 })).toHaveTextContent("Five");
    expect(screen.getByText("small print").tagName).toBe("P");
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
    expect(screen.getByRole("link", { name: "link" })).toHaveAttribute("href", "https://example.com");
  });

  it("binds text to the data model", () => {
    show([column("t"), { id: "t", component: "Text", variant: "h2", text: { "@path": "/user/name" } }], {
      dataModel: { user: { name: "Ada" } },
    });
    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent("Ada");
  });

  it("shows icons by name with a fallback glyph", () => {
    show([column("i1", "i2"), { id: "i1", component: "Icon", name: "Mail" }, { id: "i2", component: "Icon", name: "rocket" }]);
    expect(screen.getByLabelText("Mail")).toHaveTextContent("✉");
    expect(screen.getByLabelText("rocket")).toHaveTextContent("◆");
  });

  it("shows media only from safe URLs", () => {
    show([
      column("img", "bad", "vid", "aud", "badvid"),
      { id: "img", component: "Image", url: "https://img.example/a.png", alt: "A chart" },
      { id: "bad", component: "Image", url: "javascript:alert(1)", alt: "Evil" },
      { id: "vid", component: "Video", url: "https://v.example/a.mp4" },
      { id: "badvid", component: "Video", url: "data:text/html,x" },
      { id: "aud", component: "AudioPlayer", url: "https://a.example/a.mp3", description: "Voice note" },
    ]);
    expect(screen.getByRole("img", { name: "A chart" })).toHaveAttribute("src", "https://img.example/a.png");
    expect(screen.queryByRole("img", { name: "Evil" })).not.toBeInTheDocument();
    expect(document.querySelectorAll("video")).toHaveLength(1);
    expect(document.querySelector("audio")).toHaveAttribute("src", "https://a.example/a.mp3");
    expect(screen.getByText("Voice note")).toBeInTheDocument();
  });

  it("lays out rows, cards, and dividers", () => {
    show([
      { id: "root", component: "Card", child: "row" },
      { id: "row", component: "Row", justify: "spaceBetween", align: "center", children: ["a", "d", "b"] },
      { id: "a", component: "Text", variant: "caption", text: "left" },
      { id: "d", component: "Divider", axis: "vertical" },
      { id: "b", component: "Text", variant: "caption", text: "right" },
    ]);
    const row = screen.getByText("left").parentElement;
    expect(row).toHaveClass("justify-between", "items-center");
    expect(screen.getByRole("separator")).toBeInTheDocument();
  });

  it("renders a list from a template over a data array, each row in its own scope", () => {
    show(
      [
        { id: "root", component: "List", children: { componentId: "item", path: "/todos" } },
        { id: "item", component: "Text", variant: "caption", text: { "@path": "title" } },
      ],
      { dataModel: { todos: [{ title: "Write tests" }, { title: "Ship" }] } },
    );
    expect(screen.getByText("Write tests")).toBeInTheDocument();
    expect(screen.getByText("Ship")).toBeInTheDocument();
  });

  it("hides components marked hidden, statically or by binding", () => {
    show(
      [
        column("a", "b", "c"),
        { id: "a", component: "Text", variant: "caption", text: "shown" },
        { id: "b", component: "Text", variant: "caption", text: "gone", "@accessibility": { hidden: true } },
        { id: "c", component: "Text", variant: "caption", text: "bound", "@accessibility": { hidden: { "@path": "/hide" } } },
      ],
      { dataModel: { hide: true } },
    );
    expect(screen.getByText("shown")).toBeInTheDocument();
    expect(screen.queryByText("gone")).not.toBeInTheDocument();
    expect(screen.queryByText("bound")).not.toBeInTheDocument();
  });

  it("stops at a cycle instead of recursing forever", () => {
    const { container } = show([{ id: "root", component: "Column", children: ["root"] }]);
    // 25 nested columns at most, then nothing.
    expect(container.querySelectorAll(".flex-col").length).toBeLessThanOrEqual(26);
  });

  it("ignores unknown components and missing children", () => {
    show([column("x", "missing", "t"), { id: "x", component: "Hologram" }, { id: "t", component: "Text", variant: "caption", text: "ok" }]);
    expect(screen.getByText("ok")).toBeInTheDocument();
  });
});

describe("A2uiSurfaceView: inputs", () => {
  const send = (extra: Record<string, unknown> = {}): Component => ({
    id: "send",
    component: "Button",
    label: "Send",
    action: { event: { name: "submit", ...extra } },
  });

  it("binds a text field both ways and sends the data model with the action", async () => {
    const user = userEvent.setup();
    const onAction = vi.fn();
    show(
      [column("name", "send"), { id: "name", component: "TextField", label: "Name", placeholder: "Your name", value: { "@path": "/name" } }, send()],
      { dataModel: { name: "Ad" } },
      onAction,
    );
    const input = screen.getByLabelText("Name");
    expect(input).toHaveValue("Ad");
    expect(input).toHaveAttribute("placeholder", "Your name");
    await user.type(input, "a");
    expect(input).toHaveValue("Ada");
    await user.click(screen.getByRole("button", { name: "Send" }));
    expect(onAction).toHaveBeenCalledWith({
      surfaceId: "s1",
      name: "submit",
      sourceComponentId: "send",
      context: {},
      dataModel: { name: "Ada" },
    });
    expect(screen.getByText("Sent: submit")).toBeInTheDocument();
  });

  it("offers long text, password, and number fields", async () => {
    const user = userEvent.setup();
    const onAction = vi.fn();
    show(
      [
        column("long", "secret", "n", "send"),
        { id: "long", component: "TextField", label: "Notes", variant: "longText", value: { "@path": "/notes" } },
        { id: "secret", component: "TextField", label: "Token", variant: "obscured", value: { "@path": "/token" } },
        { id: "n", component: "TextField", label: "Count", variant: "number", value: { "@path": "/count" } },
        send(),
      ],
      {},
      onAction,
    );
    expect(screen.getByLabelText("Notes").tagName).toBe("TEXTAREA");
    expect(screen.getByLabelText("Token")).toHaveAttribute("type", "password");
    expect(screen.getByLabelText("Count")).toHaveAttribute("type", "number");
    await user.type(screen.getByLabelText("Notes"), "a\nb");
    await user.type(screen.getByLabelText("Count"), "42");
    await user.click(screen.getByRole("button", { name: "Send" }));
    expect(onAction.mock.calls[0][0].dataModel).toEqual({ notes: "a\nb", count: 42 });
  });

  it("toggles a checkbox, picks choices, and moves a slider", async () => {
    const user = userEvent.setup();
    const onAction = vi.fn();
    show(
      [
        column("agree", "size", "tags", "vol", "send"),
        { id: "agree", component: "CheckBox", label: "I agree", value: { "@path": "/agree" } },
        {
          id: "size",
          component: "ChoicePicker",
          label: "Size",
          value: { "@path": "/size" },
          options: [
            { label: "Small", value: "s" },
            { label: "Large", value: "l" },
          ],
        },
        {
          id: "tags",
          component: "ChoicePicker",
          label: "Tags",
          variant: "multipleSelection",
          value: { "@path": "/tags" },
          options: [
            { label: "Red", value: "red" },
            { label: "Blue", value: "blue" },
            { label: "Green", value: "green" },
          ],
        },
        { id: "vol", component: "Slider", label: "Volume", min: 0, max: 10, step: 2, value: { "@path": "/vol" } },
        send(),
      ],
      { dataModel: { agree: false, size: "s", tags: ["red"], vol: 4 } },
      onAction,
    );
    await user.click(screen.getByLabelText("I agree"));
    expect(screen.getByLabelText("I agree")).toBeChecked();
    await user.click(screen.getByRole("button", { name: "Large" }));
    await user.click(screen.getByRole("button", { name: "Blue" }));
    await user.click(screen.getByRole("button", { name: "Red" }));
    const slider = screen.getByLabelText("Volume");
    expect(slider).toHaveValue("4");
    expect(slider).toHaveAttribute("step", "2");
    fireEvent.change(slider, { target: { value: "8" } });
    expect(screen.getByText("8")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Send" }));
    expect(onAction.mock.calls[0][0].dataModel).toEqual({ agree: true, size: "l", tags: ["blue"], vol: 8 });
  });

  it("keeps a single choice an array when the model holds one", async () => {
    const user = userEvent.setup();
    const onAction = vi.fn();
    show(
      [
        column("pick", "send"),
        { id: "pick", component: "ChoicePicker", value: { "@path": "/pick" }, options: [{ label: "A", value: "a" }, { label: "B", value: "b" }] },
        send(),
      ],
      { dataModel: { pick: ["a"] } },
      onAction,
    );
    await user.click(screen.getByRole("button", { name: "B" }));
    await user.click(screen.getByRole("button", { name: "Send" }));
    expect(onAction.mock.calls[0][0].dataModel).toEqual({ pick: ["b"] });
  });

  it("picks the date, time, or date-and-time input", () => {
    show([
      column("d", "t", "dt"),
      { id: "d", component: "DateTimeInput", label: "Day", value: "2026-10-27" },
      { id: "t", component: "DateTimeInput", label: "At", enableDate: false, enableTime: true },
      { id: "dt", component: "DateTimeInput", label: "When", enableTime: true },
    ]);
    expect(screen.getByLabelText("Day")).toHaveAttribute("type", "date");
    expect(screen.getByLabelText("Day")).toHaveValue("2026-10-27");
    expect(screen.getByLabelText("At")).toHaveAttribute("type", "time");
    expect(screen.getByLabelText("When")).toHaveAttribute("type", "datetime-local");
  });

  it("writes a date into the data model", async () => {
    const onAction = vi.fn();
    show(
      [column("d", "send"), { id: "d", component: "DateTimeInput", label: "Day", value: { "@path": "/day" } }, send()],
      {},
      onAction,
    );
    fireEvent.change(screen.getByLabelText("Day"), { target: { value: "2026-12-24" } });
    await userEvent.setup().click(screen.getByRole("button", { name: "Send" }));
    expect(onAction.mock.calls[0][0].dataModel).toEqual({ day: "2026-12-24" });
  });

  it("takes an agent's data model update over local edits", async () => {
    const user = userEvent.setup();
    const components = [column("name"), { id: "name", component: "TextField", label: "Name", value: { "@path": "/name" } }];
    const { rerender } = show(components, { dataModel: { name: "a" } });
    await user.type(screen.getByLabelText("Name"), "b");
    expect(screen.getByLabelText("Name")).toHaveValue("ab");
    rerender(<A2uiSurfaceView rawText={surface(components, { dataModel: { name: "from agent" } })} />);
    expect(screen.getByLabelText("Name")).toHaveValue("from agent");
  });
});

describe("A2uiSurfaceView: actions", () => {
  const required = { "@call": "required", args: { value: { "@path": "/email" } } };
  const email = { "@call": "email", args: { value: { "@path": "/email" } } };
  const form = (extra: Record<string, unknown> = {}): Component[] => [
    column("email", "go"),
    {
      id: "email",
      component: "TextField",
      label: "Email",
      value: { "@path": "/email" },
      "@checks": [
        { condition: required, message: "Email is required" },
        { condition: email, message: "Not an email" },
      ],
    },
    {
      id: "go",
      component: "Button",
      variant: "primary",
      label: "Subscribe",
      action: { event: { name: "subscribe", context: { address: { "@path": "/email" }, plan: "pro" } } },
      ...extra,
    },
  ];

  it("shows failing checks only after a try, and sends nothing until they pass", async () => {
    const user = userEvent.setup();
    const onAction = vi.fn();
    show(form(), { dataModel: { email: "" } }, onAction);
    expect(screen.queryByText("Email is required")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Subscribe" }));
    expect(screen.getByText("Email is required")).toBeInTheDocument();
    expect(onAction).not.toHaveBeenCalled();

    await user.type(screen.getByLabelText("Email"), "ada");
    expect(screen.getByText("Not an email")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Subscribe" }));
    expect(onAction).not.toHaveBeenCalled();

    await user.type(screen.getByLabelText("Email"), "@example.com");
    expect(screen.queryByText("Not an email")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Subscribe" }));
    expect(onAction).toHaveBeenCalledTimes(1);
    expect(onAction.mock.calls[0][0]).toMatchObject({
      name: "subscribe",
      sourceComponentId: "go",
      context: { address: "ada@example.com", plan: "pro" },
    });
  });

  it("leaves the data model out when the surface says so", async () => {
    const user = userEvent.setup();
    const onAction = vi.fn();
    show(form(), { dataModel: { email: "a@b.co" }, sendDataModel: false }, onAction);
    await user.click(screen.getByRole("button", { name: "Subscribe" }));
    expect(onAction.mock.calls[0][0].dataModel).toBeUndefined();
  });

  it("sends a plain click with its context for the v0.8 action shape and for no action", async () => {
    const user = userEvent.setup();
    const onAction = vi.fn();
    show(
      [
        column("a", "b"),
        { id: "a", component: "Button", label: "Old", action: { name: "legacy", context: { n: 1 } } },
        { id: "b", component: "Button" },
      ],
      {},
      onAction,
    );
    await user.click(screen.getByRole("button", { name: "Old" }));
    expect(onAction.mock.calls[0][0]).toMatchObject({ name: "legacy", context: { n: 1 } });
    await user.click(screen.getByRole("button", { name: "Action" }));
    expect(onAction.mock.calls[1][0]).toMatchObject({ name: "click", sourceComponentId: "b", context: {} });
  });

  it("sends the template row's scope in a list button's context", async () => {
    const user = userEvent.setup();
    const onAction = vi.fn();
    show(
      [
        { id: "root", component: "List", children: { componentId: "btn", path: "/items" } },
        { id: "btn", component: "Button", label: { "@path": "label" }, action: { event: { name: "pick", context: { id: { "@path": "id" } } } } },
      ],
      { dataModel: { items: [{ id: 1, label: "One" }, { id: 2, label: "Two" }] } },
      onAction,
    );
    await user.click(screen.getByRole("button", { name: "Two" }));
    expect(onAction.mock.calls[0][0].context).toEqual({ id: 2 });
  });

  it("does nothing on a click without a handler", async () => {
    const user = userEvent.setup();
    show(form(), { dataModel: { email: "" } });
    await user.click(screen.getByRole("button", { name: "Subscribe" }));
    expect(screen.queryByText("Email is required")).not.toBeInTheDocument();
    expect(screen.queryByText(/^Sent:/)).not.toBeInTheDocument();
  });

  it("opens safe URLs in a new tab without telling the agent", async () => {
    const user = userEvent.setup();
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    const onAction = vi.fn();
    show(
      [
        column("docs", "evil"),
        { id: "docs", component: "Button", label: "Docs", action: { functionCall: { call: "openUrl", args: { url: { "@path": "/url" } } } } },
        { id: "evil", component: "Button", label: "Evil", action: { "@call": "openUrl", args: { url: "javascript:alert(1)" } } },
      ],
      { dataModel: { url: "https://docs.example/a" } },
      onAction,
    );
    await user.click(screen.getByRole("button", { name: "Evil" }));
    expect(open).not.toHaveBeenCalled();
    expect(screen.queryByText(/^Sent:/)).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Docs" }));
    expect(open).toHaveBeenCalledWith("https://docs.example/a", "_blank", "noopener,noreferrer");
    expect(screen.getByText("Sent: openUrl")).toBeInTheDocument();
    expect(onAction).not.toHaveBeenCalled();
  });

  it("renders a button's child component as its label", () => {
    show([
      { id: "root", component: "Button", child: "icon", "@accessibility": { label: "Add item" } },
      { id: "icon", component: "Icon", name: "add" },
    ]);
    const button = screen.getByRole("button", { name: "Add item" });
    expect(within(button).getByText("+")).toBeInTheDocument();
  });
});

describe("A2uiSurfaceView: tabs and modals", () => {
  it("switches tabs", async () => {
    const user = userEvent.setup();
    show([
      { id: "root", component: "Tabs", tabs: [{ title: "Overview", child: "a" }, { child: "b" }] },
      { id: "a", component: "Text", variant: "caption", text: "first pane" },
      { id: "b", component: "Text", variant: "caption", text: "second pane" },
    ]);
    expect(screen.getByText("first pane")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Tab 2" }));
    expect(screen.getByText("second pane")).toBeInTheDocument();
    expect(screen.queryByText("first pane")).not.toBeInTheDocument();
  });

  it("renders no tab bar without tabs", () => {
    show([column("t"), { id: "t", component: "Tabs", tabs: [] }]);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("opens a modal from its trigger and closes it with Close or the backdrop", async () => {
    const user = userEvent.setup();
    show([
      { id: "root", component: "Modal", trigger: "open", content: "body" },
      { id: "open", component: "Button", label: "Details" },
      { id: "body", component: "Text", variant: "caption", text: "modal body" },
    ]);
    expect(screen.queryByText("modal body")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Details" }));
    expect(screen.getByText("modal body")).toBeInTheDocument();

    // A click inside the dialog keeps it open.
    await user.click(screen.getByText("modal body"));
    expect(screen.getByText("modal body")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.queryByText("modal body")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Details" }));
    const backdrop = screen.getByText("modal body").closest(".fixed");
    expect(backdrop).not.toBeNull();
    await act(async () => {
      fireEvent.click(backdrop as Element);
    });
    expect(screen.queryByText("modal body")).not.toBeInTheDocument();
  });
});
