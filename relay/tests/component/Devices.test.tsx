import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ConvexError } from "convex/values";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { DevicesView } from "@/components/Devices";
import type { DevicesActions } from "@/components/Devices";
import { fakeDevices } from "@/components/preview/fixtures";
import { ToastProvider } from "@/components/Toast";
import { NOW, renderI18n } from "./helpers";

/**
 * Devices (components/Devices.tsx, DevicesView): this browser, then the linked computers and phones with their state;
 * renaming one; signing out one or all others behind a confirmation, with a toast for the outcome and the relay's
 * error in words when it fails. The relay calls are the `actions` the screen is given.
 */

const proto = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
const saved = { showModal: proto.showModal, close: proto.close };

beforeAll(() => {
  proto.showModal = function (this: HTMLDialogElement) {
    this.setAttribute("open", "");
  };
  proto.close = function (this: HTMLDialogElement) {
    this.removeAttribute("open");
  };
});

afterAll(() => {
  proto.showModal = saved.showModal;
  proto.close = saved.close;
});

function actions(over: Partial<DevicesActions> = {}): DevicesActions {
  return {
    rename: vi.fn(async () => {}),
    revoke: vi.fn(async () => {}),
    revokeOthers: vi.fn(async () => 4),
    ...over,
  };
}

function show(a: DevicesActions, devices = fakeDevices(NOW), compact = false) {
  return renderI18n(
    <ToastProvider>
      <DevicesView devices={devices} browserLabel="Chrome · macOS" now={NOW} actions={a} compact={compact} />
    </ToastProvider>,
  );
}

const item = (name: string) => screen.getByText(name).closest("li") as HTMLElement;

describe("DevicesView", () => {
  it("lists this browser, computers, and phones with their state", () => {
    show(actions());
    expect(screen.getByRole("heading", { level: 1, name: "Devices" })).toBeInTheDocument();
    expect(screen.getByText("This browser")).toBeInTheDocument();
    expect(screen.getByText("Chrome · macOS")).toBeInTheDocument();
    const sections = screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent);
    expect(sections).toEqual(["This device", "Computers", "Phones"]);
    expect(item("MacBook Pro")).toHaveTextContent("Online · 2 sessions open");
    expect(item("Mac Studio")).toHaveTextContent("Online · 1 session open");
    expect(item("dev-box")).toHaveTextContent("Last seen yesterday");
    expect(item("dev-box")).not.toHaveTextContent("session open");
    expect(item("iPhone 17")).toHaveTextContent("iOS 26.1 · Crok for iPhone 1.0");
    expect(screen.getByRole("link", { name: /Link a device/ })).toHaveAttribute("href", "/link");
  });

  it("shows a linked device viewing the page as this device", () => {
    const devices = fakeDevices(NOW).map((d) => (d.name === "iPhone 17" ? { ...d, isCurrent: true, online: false } : d));
    show(actions(), devices);
    expect(screen.queryByText("This browser")).not.toBeInTheDocument();
    const current = item("iPhone 17");
    expect(current).toHaveTextContent("Online");
    expect(screen.getAllByText("iPhone 17")).toHaveLength(1);
  });

  it("says when nothing is linked, and loads while unknown", () => {
    const { unmount } = show(actions(), []);
    expect(screen.getByText("No computers or phones are linked yet.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Sign out all other devices" })).not.toBeInTheDocument();
    unmount();
    renderI18n(
      <ToastProvider>
        <DevicesView devices={undefined} browserLabel="Safari" now={NOW} actions={actions()} />
      </ToastProvider>,
    );
    expect(screen.getByRole("status")).toHaveTextContent("Loading");
  });

  it("drops the title and the link hint when compact", () => {
    show(actions(), fakeDevices(NOW), true);
    expect(screen.queryByRole("heading", { level: 1 })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Link a device/ })).not.toBeInTheDocument();
  });

  it("renames a device, trimming the name", async () => {
    const user = userEvent.setup();
    const a = actions();
    show(a);
    await user.click(within(item("dev-box")).getByRole("button", { name: "Rename" }));
    const field = screen.getByRole("textbox", { name: "Device name" });
    expect(field).toHaveFocus();
    await user.clear(field);
    await user.type(field, "  build box  {Enter}");
    expect(a.rename).toHaveBeenCalledWith("dev_box", "build box");
    await waitFor(() => expect(screen.queryByRole("textbox", { name: "Device name" })).not.toBeInTheDocument());
  });

  it("does not call the relay for an unchanged or empty name, and Escape cancels", async () => {
    const user = userEvent.setup();
    const a = actions();
    show(a);
    await user.click(within(item("dev-box")).getByRole("button", { name: "Rename" }));
    await user.click(screen.getByRole("button", { name: "Save" }));
    await user.click(within(item("dev-box")).getByRole("button", { name: "Rename" }));
    await user.clear(screen.getByRole("textbox", { name: "Device name" }));
    await user.keyboard("{Enter}");
    expect(a.rename).not.toHaveBeenCalled();
    await user.click(within(item("dev-box")).getByRole("button", { name: "Rename" }));
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  });

  it("toasts a failed rename in words", async () => {
    const user = userEvent.setup();
    show(actions({ rename: vi.fn(async () => Promise.reject(new ConvexError({ code: "NOT_FOUND", message: "gone" }))) }));
    await user.click(within(item("Pixel 10")).getByRole("button", { name: "Rename" }));
    await user.type(screen.getByRole("textbox", { name: "Device name" }), " XL{Enter}");
    expect(await screen.findByRole("alert")).toHaveTextContent(/not found|no longer/i);
    expect(screen.getByRole("textbox", { name: "Device name" })).toBeInTheDocument();
  });

  it("signs out one device after confirming", async () => {
    const user = userEvent.setup();
    const a = actions();
    show(a);
    await user.click(within(item("Mac Studio")).getByRole("button", { name: "Sign out" }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByRole("heading")).toHaveTextContent("Sign out Mac Studio?");
    await user.click(within(dialog).getByRole("button", { name: "Sign out" }));
    expect(a.revoke).toHaveBeenCalledWith("dev_studio");
    expect(await screen.findByRole("status")).toHaveTextContent("Mac Studio is signed out.");
  });

  it("signs out all other devices and says how many", async () => {
    const user = userEvent.setup();
    const a = actions();
    show(a);
    await user.click(screen.getByRole("button", { name: "Sign out all other devices" }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByRole("heading")).toHaveTextContent("Sign out all other devices?");
    await user.click(within(dialog).getByRole("button", { name: "Sign out" }));
    expect(a.revokeOthers).toHaveBeenCalled();
    expect(await screen.findByRole("status")).toHaveTextContent("Signed out 4 devices.");
  });

  it("keeps the dialog and toasts the error when signing out fails", async () => {
    const user = userEvent.setup();
    show(actions({ revokeOthers: vi.fn(async () => Promise.reject(new Error("fetch failed"))) }));
    await user.click(screen.getByRole("button", { name: "Sign out all other devices" }));
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Sign out" }));
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});
