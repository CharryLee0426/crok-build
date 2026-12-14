import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ConvexError } from "convex/values";
import { getFunctionName } from "convex/server";
import type { FunctionReference } from "convex/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeLogin } from "@/components/preview/fixtures";
import { ToastProvider } from "@/components/Toast";
import type { PendingLogin } from "@/lib/types";
import { NOW, renderI18n } from "./helpers";

/**
 * Linking a device (components/LinkDevice.tsx): the code form (normalized as typed, checked before it goes anywhere),
 * the approval page showing which device asks and for how long, every outcome screen, and the live page's handling of
 * the relay's answers. `convex/react` and the router are stood in for; nothing reaches a deployment.
 */

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

const relay = vi.hoisted(() => ({
  login: undefined as unknown,
  mutations: {} as Record<string, (args: unknown) => Promise<unknown>>,
}));
vi.mock("convex/react", () => ({
  useQuery: () => relay.login,
  useMutation: (ref: FunctionReference<"mutation">) => (args: unknown) => relay.mutations[getFunctionName(ref)](args),
}));

const { LinkApproval, LinkApprovalView, LinkEntry, APP_RETURN_URL } = await import("@/components/LinkDevice");

beforeEach(() => {
  router.push.mockReset();
  relay.login = undefined;
  relay.mutations = {};
});

afterEach(() => {
  vi.useRealTimers();
});

describe("LinkEntry", () => {
  it("normalizes the code as typed and opens its approval page", async () => {
    const user = userEvent.setup();
    renderI18n(<LinkEntry />);
    const field = screen.getByLabelText("Code");
    expect(field).toHaveFocus();
    await user.type(field, "bcdf ghjk");
    expect(field).toHaveValue("BCDF-GHJK");
    await user.click(screen.getByRole("button", { name: "Continue" }));
    expect(router.push).toHaveBeenCalledWith("/link?code=BCDF-GHJK");
  });

  it("keeps the app flag", async () => {
    const user = userEvent.setup();
    renderI18n(<LinkEntry app />);
    await user.type(screen.getByLabelText("Code"), "BCDFGHJK{Enter}");
    expect(router.push).toHaveBeenCalledWith("/link?code=BCDF-GHJK&app=1");
  });

  it("refuses a short code until it is fixed", async () => {
    const user = userEvent.setup();
    renderI18n(<LinkEntry />);
    const field = screen.getByLabelText("Code");
    await user.type(field, "BCD{Enter}");
    expect(router.push).not.toHaveBeenCalled();
    expect(field).toHaveAttribute("aria-invalid", "true");
    expect(field).toHaveAccessibleDescription(/.+/);
    await user.type(field, "F");
    expect(field).toHaveAttribute("aria-invalid", "false");
  });
});

describe("LinkApprovalView", () => {
  const view = (props: Partial<Parameters<typeof LinkApprovalView>[0]>) =>
    renderI18n(
      <LinkApprovalView
        code="BCDF-GHJK"
        login={fakeLogin(NOW)}
        outcome={null}
        busy={null}
        app={false}
        now={NOW}
        onApprove={() => {}}
        onDeny={() => {}}
        {...props}
      />,
    );

  it("shows which device asks, since when, and how long the code lasts", async () => {
    const user = userEvent.setup();
    const onApprove = vi.fn();
    const onDeny = vi.fn();
    view({ onApprove, onDeny });
    expect(screen.getByRole("heading", { name: "Allow this device to sign in?" })).toBeInTheDocument();
    expect(screen.getByText("MacBook Pro")).toBeInTheDocument();
    expect(screen.getByText("macOS 26.1 (arm64)")).toBeInTheDocument();
    expect(screen.getByText("crok 1.0.45")).toBeInTheDocument();
    expect(screen.getByText("BCDF-GHJK")).toBeInTheDocument();
    expect(screen.getByText("The code expires in 8:51")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Approve" }));
    await user.click(screen.getByRole("button", { name: "Deny" }));
    expect(onApprove).toHaveBeenCalledTimes(1);
    expect(onDeny).toHaveBeenCalledTimes(1);
  });

  it("warns in the last minute", () => {
    view({ login: fakeLogin(NOW, { expiresAt: NOW + 30_000 }) });
    expect(screen.getByText("The code expires in 0:30")).toHaveClass("text-warning");
  });

  it("disables both buttons while one is busy", () => {
    view({ busy: "approve" });
    expect(screen.getByRole("button", { name: "Approve" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Deny" })).toBeDisabled();
  });

  it("loads while the request is unknown", () => {
    view({ login: undefined });
    expect(screen.getByRole("status")).toHaveTextContent("Loading");
  });

  it.each<[string, Partial<PendingLogin> | null, string, string | null]>([
    ["no request", null, "Code not found", "Enter another code"],
    ["an expired one", { status: "expired" }, "Code expired", "Enter another code"],
    ["one past its time", { expiresAt: NOW - 1 }, "Code expired", "Enter another code"],
    ["a denied one", { status: "denied" }, "Sign-in denied", null],
    ["an approved one", { status: "approved" }, "Code already used", "Open Devices"],
    ["a consumed one", { status: "consumed" }, "Code already used", "Open Devices"],
  ])("shows the outcome for %s", (_name, change, title, action) => {
    view({ login: change === null ? null : fakeLogin(NOW, change) });
    expect(screen.getByRole("heading", { name: title })).toBeInTheDocument();
    if (action) expect(screen.getByRole("link", { name: action })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Approve" })).not.toBeInTheDocument();
  });

  it("offers the way back to the app", () => {
    view({ outcome: { kind: "approved", name: "iPhone 17" }, app: true });
    expect(screen.getByText("Crok on iPhone 17 is now signed in. Taking you back to the app…")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Return to the app" })).toHaveAttribute("href", APP_RETURN_URL);
  });

  it("links to another code inside the app", () => {
    view({ login: null, app: true });
    expect(screen.getByRole("link", { name: "Enter another code" })).toHaveAttribute("href", "/link?app=1");
  });
});

describe("LinkApproval (live)", () => {
  function live(app = false) {
    return renderI18n(
      <ToastProvider>
        <LinkApproval code="BCDF-GHJK" app={app} />
      </ToastProvider>,
    );
  }

  it("approves through the relay and says so", async () => {
    const user = userEvent.setup();
    relay.login = fakeLogin(Date.now());
    const approve = vi.fn(async () => ({ name: "MacBook Pro" }));
    relay.mutations["deviceAuth:approve"] = approve;
    live();
    await user.click(screen.getByRole("button", { name: "Approve" }));
    expect(approve).toHaveBeenCalledWith({ userCode: "BCDF-GHJK" });
    expect(await screen.findByRole("heading", { name: "Signed in" })).toBeInTheDocument();
  });

  it("denies through the relay with the device's name", async () => {
    const user = userEvent.setup();
    relay.login = fakeLogin(Date.now(), { name: "Pixel 10" });
    relay.mutations["deviceAuth:deny"] = vi.fn(async () => null);
    live();
    await user.click(screen.getByRole("button", { name: "Deny" }));
    expect(await screen.findByText("Pixel 10 was not linked to your account.")).toBeInTheDocument();
  });

  it.each([
    ["NOT_FOUND", "Code not found"],
    ["INVALID", "Code already used"],
    ["EXPIRED", "Code expired"],
  ])("turns the relay's %s into its outcome", async (code, title) => {
    const user = userEvent.setup();
    relay.login = fakeLogin(Date.now());
    relay.mutations["deviceAuth:approve"] = async () => {
      throw new ConvexError({ code, message: "no" });
    };
    live();
    await user.click(screen.getByRole("button", { name: "Approve" }));
    expect(await screen.findByRole("heading", { name: title })).toBeInTheDocument();
  });

  it("toasts any other failure and lets the person try again", async () => {
    const user = userEvent.setup();
    relay.login = fakeLogin(Date.now());
    relay.mutations["deviceAuth:approve"] = async () => {
      throw new Error("fetch failed");
    };
    relay.mutations["deviceAuth:deny"] = async () => {
      throw new Error("fetch failed");
    };
    live();
    await user.click(screen.getByRole("button", { name: "Approve" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't reach the relay.");
    await waitFor(() => expect(screen.getByRole("button", { name: "Approve" })).toBeEnabled());
    await user.click(screen.getByRole("button", { name: "Deny" }));
    await waitFor(() => expect(screen.getAllByRole("alert")).toHaveLength(2));
    expect(screen.getByRole("button", { name: "Deny" })).toBeEnabled();
  });

  it("counts the code's time down", () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    relay.login = fakeLogin(NOW);
    live();
    expect(screen.getByText("The code expires in 8:51")).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(5000));
    expect(screen.getByText("The code expires in 8:46")).toBeInTheDocument();
  });
});
