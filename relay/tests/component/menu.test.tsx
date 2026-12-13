import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useRef } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MenuList, MenuPopover, Popover, useMenu } from "@/components/menu";
import type { MenuItem } from "@/components/menu";

/**
 * Menus and popovers (components/menu.tsx): opening from a button, a right click, the context-menu key or a touch long
 * press; closing on a pick, a press elsewhere, Escape, a resize or a scroll that moves the anchor; arrow-key focus
 * that wraps over enabled items; radio items for the current choice; and placement kept inside the window.
 */

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function items(onSelect = vi.fn()): MenuItem[] {
  return [
    { label: "Pin", onSelect: () => onSelect("pin") },
    { label: "Rename", disabled: true, onSelect: () => onSelect("rename") },
    { label: "Archive", detail: "Hide from the list", onSelect: () => onSelect("archive") },
    { label: "Delete", tone: "danger", separated: true, onSelect: () => onSelect("delete") },
  ];
}

function Harness({ list, label = "Row menu" }: { list: MenuItem[]; label?: string }) {
  const menu = useMenu();
  const trigger = useRef<HTMLButtonElement>(null);
  return (
    <div>
      <button ref={trigger} type="button" onClick={(e) => (menu.open ? menu.close() : menu.fromElement(e.currentTarget))}>
        More
      </button>
      <div data-testid="row" onContextMenu={menu.atPointer} {...menu.longPress}>
        Session row
      </div>
      <p data-testid="outside">outside</p>
      <MenuPopover menu={menu} items={list} label={label} ignore={trigger} />
    </div>
  );
}

describe("MenuPopover with useMenu", () => {
  it("opens from its button, focuses the first enabled item, and closes on a pick", async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    render(<Harness list={items(onSelect)} />);
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "More" }));
    const menu = screen.getByRole("menu", { name: "Row menu" });
    expect(menu.parentElement).toBe(document.body);
    expect(screen.getByRole("menuitem", { name: "Pin" })).toHaveFocus();
    expect(screen.getByRole("menuitem", { name: /Rename/ })).toBeDisabled();
    expect(screen.getByText("Hide from the list")).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "Delete" })).toHaveClass("text-danger");

    await user.click(screen.getByRole("menuitem", { name: /Archive/ }));
    expect(onSelect).toHaveBeenCalledWith("archive");
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  });

  it("toggles from its trigger instead of treating it as a press elsewhere", async () => {
    const user = userEvent.setup();
    render(<Harness list={items()} />);
    await user.click(screen.getByRole("button", { name: "More" }));
    expect(screen.getByRole("menu")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "More" }));
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  });

  it("closes on a press elsewhere, Escape, and a window resize", async () => {
    const user = userEvent.setup();
    render(<Harness list={items()} />);
    const more = screen.getByRole("button", { name: "More" });

    await user.click(more);
    await user.pointer({ keys: "[MouseLeft]", target: screen.getByTestId("outside") });
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();

    await user.click(more);
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();

    await user.click(more);
    act(() => {
      window.dispatchEvent(new Event("resize"));
    });
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  });

  it("stays open on a press inside it", async () => {
    const user = userEvent.setup();
    render(<Harness list={items()} />);
    await user.click(screen.getByRole("button", { name: "More" }));
    // Pressed, not released: a release would click the item.
    await user.pointer({ keys: "[MouseLeft>]", target: screen.getByText("Hide from the list") });
    expect(screen.getByRole("menu")).toBeInTheDocument();
  });

  it("closes when the page scrolls, but not for a scroll inside the menu or an unrelated box", async () => {
    const user = userEvent.setup();
    render(<Harness list={items()} />);
    await user.click(screen.getByRole("button", { name: "More" }));

    fireEvent.scroll(screen.getByRole("menu"));
    expect(screen.getByRole("menu")).toBeInTheDocument();
    fireEvent.scroll(screen.getByTestId("outside"));
    expect(screen.getByRole("menu")).toBeInTheDocument();

    fireEvent.scroll(document);
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  });

  it("opens at the pointer on a right click, and at the row for the context-menu key", () => {
    render(<Harness list={items()} />);
    const row = screen.getByTestId("row");
    const event = fireEvent.contextMenu(row, { clientX: 120, clientY: 200 });
    expect(event).toBe(false);
    const menu = screen.getByRole("menu");
    expect(menu.style.left).toBe("120px");
    expect(menu.style.top).toBe("200px");
    act(() => {
      window.dispatchEvent(new Event("resize"));
    });

    vi.spyOn(row, "getBoundingClientRect").mockReturnValue(DOMRect.fromRect({ x: 40, y: 300, width: 200, height: 30 }));
    fireEvent.contextMenu(row, { clientX: 0, clientY: 0 });
    // Below the row's bottom (330 + 6), at its right edge (the menu has no width in jsdom).
    expect(screen.getByRole("menu").style.top).toBe("336px");
    expect(screen.getByRole("menu").style.left).toBe("240px");
  });

  it("opens on a touch held still, and drops the click that follows", () => {
    vi.useFakeTimers();
    const vibrate = vi.fn();
    Object.defineProperty(navigator, "vibrate", { value: vibrate, configurable: true });
    const rowClick = vi.fn();
    render(<Harness list={items()} />);
    const row = screen.getByTestId("row");
    row.addEventListener("click", rowClick);

    fireEvent.pointerDown(row, { pointerType: "touch", pointerId: 1, clientX: 50, clientY: 60 });
    act(() => vi.advanceTimersByTime(449));
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    act(() => vi.advanceTimersByTime(1));
    expect(screen.getByRole("menu")).toBeInTheDocument();
    expect(vibrate).toHaveBeenCalledWith(8);

    fireEvent.click(row);
    expect(rowClick).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(600));
    fireEvent.click(row);
    expect(rowClick).toHaveBeenCalledTimes(1);
  });

  it("does not open for a touch that moves, lifts early, or a mouse", () => {
    vi.useFakeTimers();
    render(<Harness list={items()} />);
    const row = screen.getByTestId("row");

    fireEvent.pointerDown(row, { pointerType: "touch", pointerId: 1, clientX: 50, clientY: 60 });
    fireEvent.pointerMove(row, { pointerType: "touch", pointerId: 1, clientX: 50, clientY: 75 });
    act(() => vi.advanceTimersByTime(1000));
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();

    fireEvent.pointerDown(row, { pointerType: "touch", pointerId: 2, clientX: 50, clientY: 60 });
    fireEvent.pointerMove(row, { pointerType: "touch", pointerId: 2, clientX: 53, clientY: 64 });
    fireEvent.pointerUp(row, { pointerType: "touch", pointerId: 2 });
    act(() => vi.advanceTimersByTime(1000));
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();

    fireEvent.pointerDown(row, { pointerType: "mouse", pointerId: 3, clientX: 50, clientY: 60 });
    act(() => vi.advanceTimersByTime(1000));
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  });

  it("renders nothing without items", async () => {
    const user = userEvent.setup();
    render(<Harness list={[]} />);
    await user.click(screen.getByRole("button", { name: "More" }));
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  });
});

describe("MenuList", () => {
  it("moves focus with the arrows over enabled items, wrapping, and with Home and End", async () => {
    const user = userEvent.setup();
    render(<MenuList items={items()} onDone={() => {}} />);
    const pin = screen.getByRole("menuitem", { name: "Pin" });
    const archive = screen.getByRole("menuitem", { name: /Archive/ });
    const del = screen.getByRole("menuitem", { name: "Delete" });
    expect(pin).toHaveFocus();
    await user.keyboard("{ArrowDown}");
    expect(archive).toHaveFocus();
    await user.keyboard("{ArrowDown}");
    expect(del).toHaveFocus();
    await user.keyboard("{ArrowDown}");
    expect(pin).toHaveFocus();
    await user.keyboard("{ArrowUp}");
    expect(del).toHaveFocus();
    await user.keyboard("{Home}");
    expect(pin).toHaveFocus();
    await user.keyboard("{End}");
    expect(del).toHaveFocus();
  });

  it("picks with Enter", async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    const onDone = vi.fn();
    render(<MenuList items={items(onSelect)} onDone={onDone} />);
    await user.keyboard("{ArrowDown}{Enter}");
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenCalledWith("archive");
  });

  it("marks the current choice as a checked radio item", () => {
    render(
      <MenuList
        autoFocus={false}
        onDone={() => {}}
        items={[
          { label: "High", checked: true, onSelect: () => {} },
          { label: "Low", checked: false, onSelect: () => {} },
        ]}
      />,
    );
    expect(screen.getByRole("menuitemradio", { name: "High" })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("menuitemradio", { name: "Low" })).toHaveAttribute("aria-checked", "false");
    expect(screen.getByRole("menuitemradio", { name: "High" })).not.toHaveFocus();
  });

  it("does nothing with arrows when every item is disabled", async () => {
    const user = userEvent.setup();
    render(<MenuList items={[{ label: "Off", disabled: true, onSelect: () => {} }]} onDone={() => {}} />);
    screen.getByRole("menuitem", { name: "Off" }).parentElement?.parentElement?.focus();
    await user.keyboard("{ArrowDown}");
    expect(screen.getByRole("menuitem", { name: "Off" })).not.toHaveFocus();
  });
});

describe("Popover placement", () => {
  function size(width: number, height: number) {
    vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(width);
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(height);
  }
  const rect = (x: number, y: number, w = 40, h = 30) => DOMRect.fromRect({ x, y, width: w, height: h });

  it("opens below the anchor, aligned to its end by default and its start when asked", () => {
    size(200, 100);
    const { rerender } = render(
      <Popover anchor={{ kind: "rect", rect: rect(500, 100) }} onClose={() => {}}>
        x
      </Popover>,
    );
    expect(screen.getByRole("menu").style).toMatchObject({ left: "340px", top: "136px", visibility: "visible" });
    rerender(
      <Popover anchor={{ kind: "rect", rect: rect(500, 100) }} placement="bottom-start" onClose={() => {}}>
        x
      </Popover>,
    );
    expect(screen.getByRole("menu").style.left).toBe("500px");
  });

  it("flips above when there is no room below, and below when there is none above", () => {
    size(200, 100);
    const { rerender } = render(
      <Popover anchor={{ kind: "rect", rect: rect(500, 700) }} onClose={() => {}}>
        x
      </Popover>,
    );
    expect(screen.getByRole("menu").style.top).toBe(`${700 - 6 - 100}px`);
    rerender(
      <Popover anchor={{ kind: "rect", rect: rect(500, 50) }} placement="top-end" onClose={() => {}}>
        x
      </Popover>,
    );
    expect(screen.getByRole("menu").style.top).toBe("86px");
    rerender(
      <Popover anchor={{ kind: "rect", rect: rect(500, 400) }} placement="top-start" onClose={() => {}}>
        x
      </Popover>,
    );
    expect(screen.getByRole("menu").style.top).toBe("294px");
  });

  it("keeps a point menu inside the window", () => {
    size(200, 100);
    render(
      <Popover anchor={{ kind: "point", x: 1000, y: 740 }} role="dialog" label="Pick" onClose={() => {}}>
        x
      </Popover>,
    );
    const pop = screen.getByRole("dialog", { name: "Pick" });
    expect(pop.style.left).toBe(`${1000 - 200}px`);
    expect(pop.style.top).toBe(`${740 - 100}px`);
  });

  it("clamps to the margin at the window's edges", () => {
    size(300, 100);
    render(
      <Popover anchor={{ kind: "rect", rect: rect(0, 100, 20, 20) }} onClose={() => {}}>
        x
      </Popover>,
    );
    expect(screen.getByRole("menu").style.left).toBe("8px");
  });

  it("calls the latest onClose", async () => {
    const first = vi.fn();
    const second = vi.fn();
    const { rerender } = render(
      <Popover anchor={{ kind: "point", x: 10, y: 10 }} onClose={first}>
        x
      </Popover>,
    );
    rerender(
      <Popover anchor={{ kind: "point", x: 10, y: 10 }} onClose={second}>
        x
      </Popover>,
    );
    await userEvent.setup().keyboard("{Escape}");
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });
});
