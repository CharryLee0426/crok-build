import { act, fireEvent, render, renderHook, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { Button, ButtonLink, Code, ConfirmDialog, IconButton, Loading, Notice, ProjectAvatar, useNow } from "@/components/ui";
import { renderI18n } from "./helpers";

/**
 * The shared UI primitives (components/ui.tsx): buttons that disable while busy, icon buttons named for screen
 * readers, project avatars, the loading and notice states, the ticking clock, and the confirmation dialog on the
 * native <dialog>. jsdom has no showModal/close, so a small stand-in toggles `open` the way a browser does.
 */

const proto = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
const saved = { showModal: proto.showModal, close: proto.close };

beforeAll(() => {
  proto.showModal = function (this: HTMLDialogElement) {
    this.setAttribute("open", "");
  };
  proto.close = function (this: HTMLDialogElement) {
    this.removeAttribute("open");
    this.dispatchEvent(new Event("close"));
  };
});

afterAll(() => {
  proto.showModal = saved.showModal;
  proto.close = saved.close;
});

describe("Button", () => {
  it("is a plain button that forwards clicks", async () => {
    const onClick = vi.fn();
    render(<Button onClick={onClick}>Save</Button>);
    const button = screen.getByRole("button", { name: "Save" });
    expect(button).toHaveAttribute("type", "button");
    await userEvent.setup().click(button);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("is disabled and shows a spinner while busy", async () => {
    const onClick = vi.fn();
    render(
      <Button busy tone="primary" size="lg" onClick={onClick}>
        Save
      </Button>,
    );
    const button = screen.getByRole("button", { name: "Save" });
    expect(button).toBeDisabled();
    expect(button.querySelector("svg")).not.toBeNull();
    expect(button.className).toContain("bg-accent");
    expect(button.className).toContain("h-12");
    await userEvent.setup().click(button);
    expect(onClick).not.toHaveBeenCalled();
  });

  it("can be a submit button", () => {
    render(<Button type="submit">Go</Button>);
    expect(screen.getByRole("button", { name: "Go" })).toHaveAttribute("type", "submit");
  });
});

describe("ButtonLink and IconButton", () => {
  it("renders a link styled as a button", () => {
    render(
      <ButtonLink href="/devices" tone="primary">
        Devices
      </ButtonLink>,
    );
    const link = screen.getByRole("link", { name: "Devices" });
    expect(link).toHaveAttribute("href", "/devices");
    expect(link.querySelector("button")).toBeNull();
  });

  it("names an icon button by its label", () => {
    render(
      <IconButton label="Close" disabled>
        <svg />
      </IconButton>,
    );
    const button = screen.getByRole("button", { name: "Close" });
    expect(button).toHaveAttribute("title", "Close");
    expect(button).toBeDisabled();
  });
});

describe("ProjectAvatar", () => {
  it("shows the folder's initials, hidden from screen readers, with an online dot", () => {
    const { container } = render(<ProjectAvatar cwd="/Users/me/code/web-app" title="Fix" online size={40} />);
    const initials = container.querySelector(".avatar");
    expect(initials).toHaveTextContent("WA");
    expect(initials).toHaveAttribute("aria-hidden", "true");
    expect(container.querySelector(".bg-online")).not.toBeNull();
    expect((container.firstChild as HTMLElement).style.width).toBe("40px");
  });

  it("dims and has no dot when offline", () => {
    const { container } = render(<ProjectAvatar cwd="/srv/api" title="x" dim />);
    expect(container.querySelector(".avatar")).toHaveClass("opacity-60");
    expect(container.querySelector(".bg-online")).toBeNull();
  });
});

describe("Loading, Notice, Code", () => {
  it("says Loading by default, or the given label", () => {
    const { unmount } = renderI18n(<Loading />);
    expect(screen.getByRole("status")).toHaveTextContent("Loading");
    unmount();
    renderI18n(<Loading label="Fetching sessions" />);
    expect(screen.getByRole("status")).toHaveTextContent("Fetching sessions");
  });

  it("shows a notice's title, body, and action", () => {
    render(
      <Notice title="No sessions" icon={<span data-testid="icon" />} action={<button type="button">Start</button>}>
        Run crok on a computer.
      </Notice>,
    );
    expect(screen.getByRole("heading", { name: "No sessions" })).toBeInTheDocument();
    expect(screen.getByText("Run crok on a computer.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Start" })).toBeInTheDocument();
    expect(screen.getByTestId("icon")).toBeInTheDocument();
  });

  it("renders code inline", () => {
    render(<Code>crok remote login</Code>);
    expect(screen.getByText("crok remote login").tagName).toBe("CODE");
  });
});

describe("useNow", () => {
  it("ticks at its interval and stops when unmounted", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 0, 1, 12, 0, 0));
    try {
      const { result, unmount } = renderHook(() => useNow(1000));
      const start = result.current;
      act(() => vi.advanceTimersByTime(999));
      expect(result.current).toBe(start);
      act(() => vi.advanceTimersByTime(1));
      expect(result.current).toBe(start + 1000);
      unmount();
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("ConfirmDialog", () => {
  function dialog(open: boolean, handlers: { onConfirm?: () => void; onCancel?: () => void; busy?: boolean } = {}) {
    return (
      <ConfirmDialog
        open={open}
        title="Sign out all devices?"
        body="Every phone and computer will need to link again."
        confirmLabel="Sign out"
        cancelLabel="Cancel"
        busy={handlers.busy}
        onConfirm={handlers.onConfirm ?? (() => {})}
        onCancel={handlers.onCancel ?? (() => {})}
      />
    );
  }

  it("opens and closes with its prop", () => {
    const { rerender, container } = render(dialog(false));
    const el = container.querySelector("dialog") as HTMLDialogElement;
    expect(el.open).toBe(false);
    rerender(dialog(true));
    expect(el.open).toBe(true);
    expect(screen.getByRole("heading", { name: "Sign out all devices?" })).toBeInTheDocument();
    rerender(dialog(false));
    expect(el.open).toBe(false);
  });

  it("confirms and cancels", async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    render(dialog(true, { onConfirm, onCancel }));
    await user.click(screen.getByRole("button", { name: "Sign out" }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it("turns Escape (the dialog's cancel event) into onCancel without closing on its own", () => {
    const onCancel = vi.fn();
    const { container } = render(dialog(true, { onCancel }));
    const el = container.querySelector("dialog") as HTMLDialogElement;
    const event = new Event("cancel", { cancelable: true });
    fireEvent(el, event);
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(event.defaultPrevented).toBe(true);
  });

  it("disables confirming while busy", () => {
    render(dialog(true, { busy: true }));
    expect(screen.getByRole("button", { name: "Sign out" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeEnabled();
  });
});
