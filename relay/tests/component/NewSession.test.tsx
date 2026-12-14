import { act, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ConvexError } from "convex/values";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { FAKE_MODELS, fakeDevices } from "@/components/preview/fixtures";
import { NewSessionScreen } from "@/components/session/NewSession";
import { ToastProvider } from "@/components/Toast";
import { handedOverPrompt, queueNewSessionPrompt } from "@/lib/new-session";
import type { DeviceRow, ModelChoice } from "@/lib/types";
import { NOW, renderI18n } from "./helpers";

/**
 * The live new-session screen (`/new?device=…&path=…`): which computer and folder it is for (or that they are gone),
 * the first prompt showing at once while `sessions:create` runs, then the session's own screen; the relay's refusals
 * on the failed prompt with Retry and Delete; one session per screen; the model and thinking level picked for it; an
 * offline computer; and a `/new <prompt>` from a session going out at once.
 */

const relay = vi.hoisted(() => ({
  devices: undefined as unknown,
  models: undefined as unknown,
  create: null as unknown as ReturnType<typeof import("vitest").vi.fn>,
  replace: null as unknown as ReturnType<typeof import("vitest").vi.fn>,
}));

vi.mock("convex/react", async () => {
  const { getFunctionName } = await import("convex/server");
  return {
    useQuery: (query: unknown) => (getFunctionName(query as never) === "devices:list" ? relay.devices : undefined),
    useQueries: () => ({ models: relay.models }),
    useMutation: (mutation: unknown) =>
      getFunctionName(mutation as never) === "sessions:create" ? relay.create : async () => "https://upload.test/",
  };
});

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: relay.replace, push: vi.fn(), back: vi.fn(), prefetch: vi.fn() }),
}));

const devices = fakeDevices(NOW);
const mac = devices.find((d) => d.name === "MacBook Pro")!;
const offline = devices.find((d) => d.kind === "computer" && !d.online)!;
const phone = devices.find((d) => d.kind === "phone")!;
const PATH = "/Users/ana/code/crok";

const proto = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
const saved = { showModal: proto.showModal, close: proto.close, matchMedia: window.matchMedia };

beforeAll(() => {
  // jsdom has no layout, no modal dialogs and no media queries.
  Element.prototype.scrollTo = function () {};
  Element.prototype.scrollIntoView = function () {};
  proto.showModal = function (this: HTMLDialogElement) {
    this.setAttribute("open", "");
  };
  proto.close = function (this: HTMLDialogElement) {
    this.removeAttribute("open");
    this.dispatchEvent(new Event("close"));
  };
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
});

afterAll(() => {
  proto.showModal = saved.showModal;
  proto.close = saved.close;
  window.matchMedia = saved.matchMedia;
});

beforeEach(() => {
  relay.devices = devices;
  relay.models = null;
  relay.create = vi.fn(async () => ({ sessionDocId: "s_new" }));
  relay.replace = vi.fn();
  localStorage.clear();
});

function open(deviceId: string = mac._id, path = PATH) {
  return renderI18n(
    <ToastProvider>
      <NewSessionScreen deviceId={deviceId} path={path} />
    </ToastProvider>,
  );
}

/** A promise the test settles, for a `sessions:create` still on its way. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const field = () => screen.getByRole("textbox", { name: "Prompt" });

describe("NewSessionScreen", () => {
  it("waits for the devices", () => {
    relay.devices = undefined;
    open();
    expect(screen.getByRole("status")).toHaveTextContent("Loading");
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it.each([
    ["an unknown computer", "dev_gone", PATH],
    ["a phone", phone._id as string, PATH],
    ["a relative folder", mac._id as string, "code/crok"],
  ])("says the computer or folder is not available for %s", (_, deviceId, path) => {
    open(deviceId, path);
    expect(screen.getByText("Computer not found")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to sessions" })).toHaveAttribute("href", "/");
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("takes Windows folders and network shares", () => {
    const { unmount } = open(mac._id, "C:\\Users\\ana\\code");
    expect(screen.getByText("New session")).toBeInTheDocument();
    unmount();
    open(mac._id, "\\\\nas\\projects\\crok");
    expect(screen.getByText("New session")).toBeInTheDocument();
  });

  it("says where the session will start", () => {
    open();
    expect(screen.getByText("New session")).toBeInTheDocument();
    expect(screen.getByText("crok · MacBook Pro")).toHaveAttribute("title", "~/code/crok");
    expect(screen.getByText(/^Starts in/)).toHaveTextContent("Starts in ~/code/crok on MacBook Pro");
    expect(screen.getByText("Your first message starts crok there.")).toBeInTheDocument();
    expect(field()).toHaveAttribute("placeholder", "What should crok do?");
    expect(screen.getByRole("link", { name: "Back" })).toHaveAttribute("href", "/");
    // No models published: no setup row.
    expect(screen.queryByRole("button", { name: /^Model:/ })).toBeNull();
  });

  it("shows the first prompt at once, then opens the new session with it handed over", async () => {
    const user = userEvent.setup();
    const created = deferred<{ sessionDocId: string }>();
    relay.create.mockReturnValueOnce(created.promise);
    open();
    await user.type(field(), "Fix the flaky login test{Enter}");

    expect(relay.create).toHaveBeenCalledTimes(1);
    const args = relay.create.mock.calls[0][0];
    expect(args).toMatchObject({ deviceId: mac._id, path: PATH, text: "Fix the flaky login test" });
    expect(args).not.toHaveProperty("attachments");
    expect(args.model).toBeUndefined();
    expect(args.effort).toBeUndefined();
    expect(field()).toHaveValue("");
    expect(screen.getByText("Fix the flaky login test")).toBeInTheDocument();
    expect(screen.getByTitle("Sending")).toBeInTheDocument();

    // One session per screen: a second prompt while the first is on its way is not sent.
    await user.type(field(), "And another{Enter}");
    expect(relay.create).toHaveBeenCalledTimes(1);

    await act(async () => created.resolve({ sessionDocId: "s_new" }));
    expect(relay.replace).toHaveBeenCalledWith("/sessions/s_new");
    expect(handedOverPrompt("s_new")).toMatchObject({ clientId: args.clientId, text: "Fix the flaky login test" });
  });

  it.each([
    ["the relay's own words", new ConvexError({ code: "OFFLINE", message: "crok 1.0.12 can't start sessions; update crok." }), "crok 1.0.12 can't start sessions; update crok."],
    ["no crok running", new ConvexError({ code: "OFFLINE", message: "" }), "No crok on MacBook Pro can start sessions right now. Start crok or Crok Desktop there."],
    ["an unusable folder", new ConvexError({ code: "INVALID", message: "" }), "This folder can't be used for a session."],
    ["a computer that is gone", new ConvexError({ code: "NOT_FOUND", message: "x" }), "That computer or folder isn't available. It may have been signed out."],
    ["no connection", new TypeError("Failed to fetch"), "Couldn't reach the relay. Check your connection and try again."],
  ])("explains a refused start (%s) on the prompt", async (_, error, text) => {
    const user = userEvent.setup();
    relay.create.mockRejectedValueOnce(error);
    open();
    await user.type(field(), "Start{Enter}");
    expect(await screen.findByText(text)).toBeInTheDocument();
    expect(screen.getByLabelText("Not delivered")).toBeInTheDocument();
    expect(relay.replace).not.toHaveBeenCalled();
  });

  it("retries a failed start with the same client id, or deletes it and takes a new prompt", async () => {
    const user = userEvent.setup();
    relay.create.mockRejectedValueOnce(new TypeError("Failed to fetch")).mockRejectedValueOnce(new TypeError("Failed to fetch"));
    open();
    await user.type(field(), "First try{Enter}");
    await screen.findByRole("button", { name: "Retry" });
    await user.click(screen.getByRole("button", { name: "Retry" }));
    expect(relay.create).toHaveBeenCalledTimes(2);
    expect(relay.create.mock.calls[1][0]).toMatchObject({ text: "First try", clientId: relay.create.mock.calls[0][0].clientId });

    await screen.findByRole("button", { name: "Retry" });
    await user.click(screen.getByRole("button", { name: "Delete" }));
    expect(screen.queryByText("First try")).toBeNull();
    await user.type(field(), "Second try{Enter}");
    expect(relay.create).toHaveBeenCalledTimes(3);
    expect(relay.create.mock.calls[2][0].clientId).not.toBe(relay.create.mock.calls[0][0].clientId);
    await vi.waitFor(() => expect(relay.replace).toHaveBeenCalledWith("/sessions/s_new"));
  });

  it("sends a new prompt after a failure in place of the failed one", async () => {
    const user = userEvent.setup();
    relay.create.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    open();
    await user.type(field(), "Will fail{Enter}");
    await screen.findByRole("button", { name: "Retry" });
    await user.type(field(), "Better words{Enter}");
    expect(relay.create).toHaveBeenCalledTimes(2);
    expect(relay.create.mock.calls[1][0]).toMatchObject({ text: "Better words" });
  });

  it("says when the computer is offline, with no field to type in", () => {
    open(offline._id);
    expect(screen.getByText(`${offline.name} is offline. Start crok or Crok Desktop there to start a session.`)).toBeInTheDocument();
    expect(screen.getByText(/· offline/)).toBeInTheDocument();
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("starts the session with the model and thinking level picked", async () => {
    const user = userEvent.setup();
    relay.models = FAKE_MODELS satisfies ModelChoice[];
    open();
    await user.click(screen.getByRole("button", { name: "Model: Default" }));
    const list = screen.getByRole("listbox", { name: "Choose a Model" });
    await user.click(within(list).getByText("Grok 4"));
    expect(screen.getByRole("button", { name: "Model: Grok 4" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Thinking level: Default" }));
    await user.click(within(screen.getByRole("menu")).getByRole("menuitemradio", { name: /Extra high/ }));
    expect(screen.getByRole("button", { name: "Thinking level: Extra high" })).toBeInTheDocument();

    await user.type(field(), "Go{Enter}");
    expect(relay.create.mock.calls[0][0]).toMatchObject({ model: "grok-4", effort: "xhigh" });
  });

  it("goes back to the default thinking level with a new model", async () => {
    const user = userEvent.setup();
    relay.models = FAKE_MODELS;
    open();
    await user.click(screen.getByRole("button", { name: "Model: Default" }));
    await user.click(within(screen.getByRole("listbox")).getByText("Grok 4"));
    await user.click(screen.getByRole("button", { name: "Thinking level: Default" }));
    await user.click(within(screen.getByRole("menu")).getByRole("menuitemradio", { name: /High/ }));
    await user.click(screen.getByRole("button", { name: "Model: Grok 4" }));
    await user.click(within(screen.getByRole("listbox")).getByText("Grok Code Fast 1"));
    expect(screen.getByRole("button", { name: "Thinking level: Default" })).toBeInTheDocument();
    await user.type(field(), "Go{Enter}");
    expect(relay.create.mock.calls[0][0]).toMatchObject({ model: "grok-code-fast-1", effort: undefined });
  });

  it("sends a prompt queued by `/new <prompt>` at once, with its client id", async () => {
    queueNewSessionPrompt(mac._id, PATH, "Pick up where the last session stopped");
    open();
    expect(relay.create).toHaveBeenCalledTimes(1);
    const args = relay.create.mock.calls[0][0];
    expect(args).toMatchObject({ text: "Pick up where the last session stopped", deviceId: mac._id, path: PATH });
    expect(typeof args.clientId).toBe("string");
    expect(screen.getByText("Pick up where the last session stopped")).toBeInTheDocument();
    await vi.waitFor(() => expect(relay.replace).toHaveBeenCalledWith("/sessions/s_new"));
    // Taken once: opening the screen again sends nothing.
    relay.create.mockClear();
    open();
    expect(relay.create).not.toHaveBeenCalled();
  });

  it("keeps the unsent text as a draft for this folder", async () => {
    const user = userEvent.setup();
    const { unmount } = open();
    await user.type(field(), "half a thought");
    await vi.waitFor(() => expect(localStorage.getItem(`crok-draft:new:${mac._id}:${PATH}`)).toContain("half a thought"));
    unmount();
    open();
    await vi.waitFor(() => expect(field()).toHaveValue("half a thought"));
  });
});

// The fixtures' devices satisfy what the screen reads.
it("has an online computer, an offline one and a phone to work with", () => {
  const kinds = (list: DeviceRow[]) => list.map((d) => `${d.kind}:${d.online}`);
  expect(kinds([mac, offline, phone])).toEqual(["computer:true", "computer:false", "phone:false"]);
});
