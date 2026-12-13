import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { useI18n } from "@/components/I18nProvider";
import { FAKE_MODELS } from "@/components/preview/fixtures";
import { effortMenuItems, ModelDialog, SetupRow } from "@/components/session/SetupRow";
import type { EffortChoice } from "@/lib/types";
import { renderI18n } from "./helpers";

/**
 * The composer's setup row (components/session/SetupRow.tsx): the model and thinking-level pills (busy, dimmed, the
 * level menu), the level menu's items, and Choose a Model — sections by provider, search, Default for a new session,
 * the current model marked, arrow keys and Enter, closing with Escape or the backdrop.
 */

const proto = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
const saved = { showModal: proto.showModal, close: proto.close, scroll: Element.prototype.scrollIntoView };

beforeAll(() => {
  proto.showModal = function (this: HTMLDialogElement) {
    this.setAttribute("open", "");
  };
  proto.close = function (this: HTMLDialogElement) {
    this.removeAttribute("open");
  };
  Element.prototype.scrollIntoView = () => {};
});

afterAll(() => {
  proto.showModal = saved.showModal;
  proto.close = saved.close;
  Element.prototype.scrollIntoView = saved.scroll;
});

const levels: EffortChoice[] = FAKE_MODELS[2].efforts;

function Row(props: Partial<Parameters<typeof SetupRow>[0]> & { pick?: (id: string | null) => void; current?: string | null }) {
  const { t } = useI18n();
  const { pick = () => {}, current = null, ...rest } = props;
  return (
    <SetupRow
      model="Claude Sonnet 4.5"
      onModel={() => {}}
      effort="Medium"
      effortItems={effortMenuItems(t, levels, current, pick, true)}
      {...rest}
    />
  );
}

describe("SetupRow", () => {
  it("shows the model and level pills, and opens the model dialog", async () => {
    const user = userEvent.setup();
    const onModel = vi.fn();
    renderI18n(<Row onModel={onModel} />);
    const model = screen.getByRole("button", { name: "Model: Claude Sonnet 4.5" });
    expect(model).toHaveAttribute("aria-haspopup", "dialog");
    await user.click(model);
    expect(onModel).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Thinking level: Medium" })).toHaveAttribute("aria-expanded", "false");
  });

  it("picks a level from the menu, Default first, the current one checked", async () => {
    const user = userEvent.setup();
    const pick = vi.fn();
    renderI18n(<Row pick={pick} current="budget-16k" />);
    const pill = screen.getByRole("button", { name: "Thinking level: Medium" });
    await user.click(pill);
    expect(pill).toHaveAttribute("aria-expanded", "true");
    const menu = screen.getByRole("menu", { name: "Thinking level" });
    const items = within(menu).getAllByRole("menuitemradio");
    expect(items.map((i) => i.textContent)).toEqual(["Default", "Low4k thinking tokens", "Medium16k thinking tokens", "High32k thinking tokens"]);
    expect(items[2]).toHaveAttribute("aria-checked", "true");
    await user.click(items[3]);
    expect(pick).toHaveBeenCalledWith("budget-32k");
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();

    await user.click(pill);
    await user.click(within(screen.getByRole("menu")).getByRole("menuitemradio", { name: "Default" }));
    expect(pick).toHaveBeenLastCalledWith(null);
  });

  it("does nothing while busy, and explains a level it cannot change", async () => {
    const user = userEvent.setup();
    const onModel = vi.fn();
    const onEffortUnavailable = vi.fn();
    renderI18n(<Row onModel={onModel} modelBusy effortMenu={false} effortDimmed onEffortUnavailable={onEffortUnavailable} />);
    const model = screen.getByRole("button", { name: "Model: Claude Sonnet 4.5" });
    expect(model).toHaveAttribute("aria-busy", "true");
    await user.click(model);
    expect(onModel).not.toHaveBeenCalled();
    const effort = screen.getByRole("button", { name: "Thinking level: Medium" });
    expect(effort).not.toHaveAttribute("aria-expanded");
    expect(effort).toHaveClass("text-muted");
    await user.click(effort);
    expect(onEffortUnavailable).toHaveBeenCalled();
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  });

  it("hides the level pill for a model without levels, and the row without a model", () => {
    const { rerender, container } = renderI18n(<Row effort={null} />);
    expect(screen.queryByRole("button", { name: /Thinking level/ })).not.toBeInTheDocument();
    rerender(<Row model={null} />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe("effortMenuItems", () => {
  it("leaves Default out for an open session", () => {
    function Probe() {
      const { t } = useI18n();
      const items = effortMenuItems(t, levels, null, () => {}, false);
      return <p data-testid="labels">{items.map((i) => `${i.label}:${String(i.checked)}`).join("|")}</p>;
    }
    renderI18n(<Probe />);
    expect(screen.getByTestId("labels")).toHaveTextContent("Low:false|Medium:false|High:false");
  });
});

describe("ModelDialog", () => {
  function dialog(props: Partial<Parameters<typeof ModelDialog>[0]> = {}) {
    return (
      <ModelDialog
        open
        models={FAKE_MODELS}
        currentId="grok-4"
        computer="MacBook Pro"
        isNew={false}
        onPick={() => {}}
        onClose={() => {}}
        {...props}
      />
    );
  }

  it("lists the models by provider with the current one selected", () => {
    renderI18n(dialog());
    expect(screen.getByRole("heading", { name: "Choose a Model" })).toBeInTheDocument();
    const list = screen.getByRole("listbox", { name: "Choose a Model" });
    const sections = within(list).getAllByRole("heading", { level: 3 }).map((h) => h.textContent);
    expect(sections[0]).toBe("MacBook Pro");
    expect(sections.length).toBeGreaterThan(2);
    const current = within(list).getAllByRole("option").filter((o) => o.getAttribute("aria-selected") === "true");
    expect(current).toHaveLength(1);
    expect(current[0]).toHaveTextContent("Grok 4");
    expect(screen.getByRole("searchbox", { name: /Search/ })).toHaveFocus();
    expect(screen.queryByRole("option", { name: /^Default/ })).not.toBeInTheDocument();
  });

  it("offers Default first for a new session", () => {
    renderI18n(dialog({ isNew: true, currentId: null }));
    const options = screen.getAllByRole("option");
    expect(options[0]).toHaveTextContent("Default");
    expect(options[0]).toHaveAttribute("aria-selected", "true");
  });

  it("filters by search and picks the first result with Enter", async () => {
    const user = userEvent.setup();
    const onPick = vi.fn();
    renderI18n(dialog({ onPick, isNew: true }));
    await user.type(screen.getByRole("searchbox"), "deepseek");
    const options = screen.getAllByRole("option");
    expect(options.every((o) => /deepseek/i.test(o.textContent ?? ""))).toBe(true);
    expect(screen.queryByRole("option", { name: /^Default/ })).not.toBeInTheDocument();
    await user.keyboard("{ArrowDown}{Enter}");
    expect(onPick).toHaveBeenCalledWith(FAKE_MODELS.filter((m) => /deepseek/i.test(m.name + m.id + (m.description ?? "")))[1].id);
  });

  it("says when nothing matches, and clears the search", async () => {
    const user = userEvent.setup();
    renderI18n(dialog());
    await user.type(screen.getByRole("searchbox"), "no such model at all");
    expect(screen.getByText("No Results")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Clear search" }));
    expect(screen.getByRole("searchbox")).toHaveValue("");
    expect(screen.getAllByRole("option").length).toBe(FAKE_MODELS.length);
  });

  it("picks with a click, and closes with Cancel, Escape, or the backdrop", async () => {
    const user = userEvent.setup();
    const onPick = vi.fn();
    const onClose = vi.fn();
    const { container } = renderI18n(dialog({ onPick, onClose }));
    await user.click(screen.getByText("No thinking levels"));
    expect(onPick).toHaveBeenCalledWith("deepseek/deepseek-chat");

    await user.click(screen.getByRole("button", { name: "Cancel" }));
    const el = container.querySelector("dialog") as HTMLDialogElement;
    el.dispatchEvent(new Event("cancel", { cancelable: true }));
    await user.click(el);
    expect(onClose).toHaveBeenCalledTimes(3);
  });

  it("renders no rows while closed", () => {
    const { container } = renderI18n(dialog({ open: false }));
    expect(container.querySelector("dialog")).not.toHaveAttribute("open");
    expect(screen.queryByRole("option", { hidden: true })).not.toBeInTheDocument();
  });

  it("notes that a change applies from the next turn in an open session", () => {
    renderI18n(dialog());
    expect(screen.getByRole("listbox").lastElementChild?.tagName).toBe("P");
  });
});
