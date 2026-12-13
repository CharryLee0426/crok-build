import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  AttachButton,
  AttachmentStrip,
  DropOverlay,
  MEDIA_MAX,
  MediaViewer,
  MessageMedia,
  useAttachNotices,
  useFileDrop,
} from "@/components/session/Attachments";
import { ToastProvider } from "@/components/Toast";
import type { AttachmentView } from "@/lib/attachments";
import type { AttachController, DraftAttachment } from "@/lib/upload";
import { I18n, renderI18n } from "./helpers";

/**
 * Photos and files in prompts: the composer's paperclip and strip (progress, retry, remove), dropping files on the
 * screen, how a prompt's attachments look in its bubble, and the full-screen viewer (keys, swipes, zoom, download).
 */

const image = (name: string, extra: Partial<AttachmentView> = {}): AttachmentView => ({
  storageId: `st_${name}`,
  name,
  mimeType: "image/jpeg",
  size: 1_258_291,
  kind: "image",
  width: 1600,
  height: 900,
  url: `https://relay.test/${name}`,
  thumbUrl: `https://relay.test/thumb/${name}`,
  ...extra,
});

const file = (name: string, extra: Partial<AttachmentView> = {}): AttachmentView => ({
  storageId: `st_${name}`,
  name,
  mimeType: "application/pdf",
  size: 1_258_291,
  kind: "file",
  url: `https://relay.test/${name}`,
  thumbUrl: null,
  ...extra,
});

const draft = (id: string, extra: Partial<DraftAttachment> = {}): DraftAttachment => ({
  id,
  kind: "file",
  name: `${id}.pdf`,
  type: "application/pdf",
  size: 1536,
  fullUrl: null,
  thumbUrl: null,
  state: "done",
  progress: 1,
  ...extra,
});

function controller(items: DraftAttachment[]): AttachController {
  return {
    items,
    add: vi.fn(() => ({ tooMany: false, tooBig: false })),
    remove: vi.fn(),
    retry: vi.fn(),
    clear: vi.fn(),
    ready: items.every((item) => item.state === "done"),
    busy: items.some((item) => item.state === "preparing" || item.state === "uploading"),
  };
}

describe("AttachButton", () => {
  it("opens the file dialog and hands over the picked files", async () => {
    const user = userEvent.setup();
    const onFiles = vi.fn();
    const { container } = renderI18n(<AttachButton onFiles={onFiles} />);
    const input = container.querySelector<HTMLInputElement>('input[type="file"]')!;
    expect(input).toHaveAttribute("multiple");
    expect(input).toHaveAttribute("hidden");
    const opened = vi.spyOn(input, "click");
    await user.click(screen.getByRole("button", { name: "Attach" }));
    expect(opened).toHaveBeenCalledTimes(1);

    const picked = [new File(["a"], "a.txt", { type: "text/plain" }), new File(["b"], "b.png", { type: "image/png" })];
    await user.upload(input, picked);
    expect(onFiles).toHaveBeenCalledWith(picked);
    // Cleared, so picking the same file again fires again.
    expect(input.value).toBe("");
  });

  it("ignores an empty pick, and keeps the composer's focus on mouse down", () => {
    const onFiles = vi.fn();
    const { container } = renderI18n(<AttachButton onFiles={onFiles} first />);
    const input = container.querySelector<HTMLInputElement>('input[type="file"]')!;
    fireEvent.change(input, { target: { files: [] } });
    expect(onFiles).not.toHaveBeenCalled();
    const button = screen.getByRole("button", { name: "Attach" });
    expect(fireEvent.mouseDown(button)).toBe(false);
    expect(button.className).toContain("ml-[7px]");
  });
});

describe("useAttachNotices", () => {
  function Notices({ result }: { result: { tooMany: boolean; tooBig: boolean } }) {
    const notify = useAttachNotices();
    return (
      <button type="button" onClick={() => notify(result)}>
        notify
      </button>
    );
  }

  it("toasts files over 20 MB and strips over 10 files, and nothing otherwise", async () => {
    const user = userEvent.setup();
    const { rerender } = render(
      <I18n>
        <ToastProvider>
          <Notices result={{ tooMany: false, tooBig: false }} />
        </ToastProvider>
      </I18n>,
    );
    await user.click(screen.getByRole("button", { name: "notify" }));
    expect(screen.queryByRole("alert")).toBeNull();

    rerender(
      <I18n>
        <ToastProvider>
          <Notices result={{ tooMany: true, tooBig: true }} />
        </ToastProvider>
      </I18n>,
    );
    await user.click(screen.getByRole("button", { name: "notify" }));
    expect(screen.getAllByRole("alert").map((alert) => alert.textContent)).toEqual([
      "Files are limited to 20 MB",
      "Up to 10 photos and files per message",
    ]);
  });
});

describe("AttachmentStrip", () => {
  it("renders nothing without attachments", () => {
    const { container } = renderI18n(<AttachmentStrip controller={controller([])} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("shows photos as thumbnails and files with their size, name or state", () => {
    const items = [
      draft("photo", { kind: "image", name: "beach.jpg", type: "image/jpeg", thumbUrl: "blob:thumb" }),
      draft("pending", { kind: "image", name: "pending.jpg", state: "preparing", progress: 0 }),
      draft("report", { name: "quarterly-report-final-version-2.pdf" }),
      draft("upload", { name: "notes.txt", state: "uploading", progress: 0.4 }),
    ];
    renderI18n(<AttachmentStrip controller={controller(items)} />);
    const strip = screen.getByRole("list", { name: "Attach" });
    const rows = within(strip).getAllByRole("listitem");
    expect(rows).toHaveLength(4);

    expect(within(rows[0]).getByRole("img", { name: "beach.jpg" })).toHaveAttribute("src", "blob:thumb");
    expect(rows[0]).toHaveAttribute("title", "beach.jpg");
    // A photo still being prepared: a spinning ring, no image yet.
    expect(within(rows[1]).queryByRole("img")).toBeNull();
    expect(rows[1]).toHaveAttribute("title", "Uploading…");
    expect(rows[1].querySelector("svg.animate-spin")).not.toBeNull();
    // A long name keeps its extension in sight.
    expect(rows[2]).toHaveTextContent("quarterly-repo…n-2.pdf");
    expect(rows[2]).toHaveTextContent("1.5 KB");
    expect(rows[3]).toHaveTextContent("notes.txtUploading…");
    expect(rows[3].querySelector("svg.animate-spin")).toBeNull();
  });

  it("removes an attachment, and retries a failed one", async () => {
    const user = userEvent.setup();
    const strip = controller([draft("ok"), draft("bad", { state: "failed", error: "HTTP 500" })]);
    renderI18n(<AttachmentStrip controller={strip} />);
    const retry = screen.getByRole("button", { name: "Upload failed — click to retry" });
    expect(retry).toHaveAttribute("title", "Upload failed — click to retry (HTTP 500)");
    await user.click(retry);
    expect(strip.retry).toHaveBeenCalledWith("bad");

    const removes = screen.getAllByRole("button", { name: "Remove" });
    expect(removes).toHaveLength(2);
    await user.click(removes[0]);
    expect(strip.remove).toHaveBeenCalledWith("ok");
    expect(strip.retry).toHaveBeenCalledTimes(1);
  });
});

describe("useFileDrop", () => {
  function DropZone({ onFiles }: { onFiles: ((files: File[]) => void) | null }) {
    const { dragging, handlers } = useFileDrop(onFiles);
    return (
      <div data-testid="zone" {...handlers}>
        {dragging ? <DropOverlay /> : null}
      </div>
    );
  }

  const carrying = (files: File[] = [], types = ["Files"]) => ({ dataTransfer: { types, files, dropEffect: "none" } });

  it("shows the overlay while files are dragged over, nested elements included", () => {
    renderI18n(<DropZone onFiles={vi.fn()} />);
    const zone = screen.getByTestId("zone");
    expect(fireEvent.dragEnter(zone, carrying())).toBe(false);
    expect(screen.getByText("Drop to attach")).toBeInTheDocument();
    // Entering a child fires enter on it before leave on the parent.
    fireEvent.dragEnter(zone, carrying());
    fireEvent.dragLeave(zone, carrying());
    expect(screen.getByText("Drop to attach")).toBeInTheDocument();
    fireEvent.dragLeave(zone, carrying());
    expect(screen.queryByText("Drop to attach")).toBeNull();
  });

  it("allows a copy on drag over, and hands over the dropped files", () => {
    const onFiles = vi.fn();
    renderI18n(<DropZone onFiles={onFiles} />);
    const zone = screen.getByTestId("zone");
    const files = [new File(["x"], "x.png", { type: "image/png" })];
    fireEvent.dragEnter(zone, carrying(files));
    const over = carrying(files);
    expect(fireEvent.dragOver(zone, over)).toBe(false);
    expect(over.dataTransfer.dropEffect).toBe("copy");
    expect(fireEvent.drop(zone, carrying(files))).toBe(false);
    expect(onFiles).toHaveBeenCalledWith(files);
    expect(screen.queryByText("Drop to attach")).toBeNull();
    // A drop without files hands nothing over.
    fireEvent.drop(zone, carrying([]));
    expect(onFiles).toHaveBeenCalledTimes(1);
  });

  it("leaves text drags, and screens that take no files, alone", () => {
    const onFiles = vi.fn();
    const { unmount } = renderI18n(<DropZone onFiles={onFiles} />);
    const zone = screen.getByTestId("zone");
    expect(fireEvent.dragEnter(zone, carrying([], ["text/plain"]))).toBe(true);
    expect(fireEvent.drop(zone, carrying([], ["text/plain"]))).toBe(true);
    expect(screen.queryByText("Drop to attach")).toBeNull();
    unmount();

    renderI18n(<DropZone onFiles={null} />);
    const files = [new File(["x"], "x.png")];
    expect(fireEvent.dragEnter(screen.getByTestId("zone"), carrying(files))).toBe(true);
    expect(fireEvent.drop(screen.getByTestId("zone"), carrying(files))).toBe(true);
    expect(screen.queryByText("Drop to attach")).toBeNull();
    expect(onFiles).not.toHaveBeenCalled();
  });
});

describe("MessageMedia", () => {
  it("shows a single image whole, sized to its shape, with the overlay on it", async () => {
    const user = userEvent.setup();
    const onOpenImage = vi.fn();
    const photo = image("wide.jpg");
    renderI18n(
      <MessageMedia attachments={[photo]} computer="Mac Studio" overlay={<span>10:02</span>} onOpenImage={onOpenImage} />,
    );
    const tile = screen.getByRole("button", { name: "wide.jpg" });
    expect(tile.style.width).toBe(`${MEDIA_MAX}px`);
    expect(within(tile).getByText("10:02")).toBeInTheDocument();
    // The thumbnail first; faded in once loaded.
    const img = within(tile).getByRole("img", { name: "wide.jpg" });
    expect(img).toHaveAttribute("src", "https://relay.test/thumb/wide.jpg");
    expect(img).toHaveClass("object-contain", "opacity-0");
    fireEvent.load(img);
    expect(img).toHaveClass("opacity-100");
    await user.click(tile);
    expect(onOpenImage).toHaveBeenCalledWith([photo], 0);
  });

  it("lays several images out two by two, the odd last one full width, the overlay on the last", async () => {
    const user = userEvent.setup();
    const onOpenImage = vi.fn();
    const photos = [image("1.jpg"), image("2.jpg"), image("3.jpg", { thumbUrl: null })];
    renderI18n(<MessageMedia attachments={photos} computer="Mac Studio" overlay="✓✓" onOpenImage={onOpenImage} />);
    const tiles = screen.getAllByRole("button");
    expect(tiles.map((tile) => tile.getAttribute("aria-label"))).toEqual(["1.jpg", "2.jpg", "3.jpg"]);
    expect(tiles[0]).toHaveClass("aspect-square");
    expect(tiles[2]).toHaveClass("col-span-2");
    expect(tiles[0]).not.toHaveTextContent("✓✓");
    expect(tiles[2]).toHaveTextContent("✓✓");
    // Without a thumbnail, the image itself.
    expect(within(tiles[2]).getByRole("img")).toHaveAttribute("src", "https://relay.test/3.jpg");
    await user.click(tiles[1]);
    expect(onOpenImage).toHaveBeenCalledWith(photos, 1);
  });

  it("lists files as download links, and what can't be fetched by name with the reason", () => {
    const attachments = [
      file("report.pdf"),
      file("expired.zip", { url: null }),
      file("local.log", { storageId: undefined, url: null }),
      image("gone.jpg", { url: null, thumbUrl: null }),
    ];
    renderI18n(<MessageMedia attachments={attachments} computer="Mac Studio" onOpenImage={vi.fn()} />);
    expect(screen.queryByRole("button")).toBeNull();
    const link = screen.getByRole("link", { name: /report\.pdf/ });
    expect(link).toHaveAttribute("href", "https://relay.test/report.pdf");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
    expect(link).toHaveTextContent("1.2 MB · PDF");
    expect(screen.getAllByRole("link")).toHaveLength(1);
    expect(screen.getByTitle("expired.zip")).toHaveTextContent("No longer available");
    expect(screen.getByTitle("local.log")).toHaveTextContent("On Mac Studio");
    // An image with nothing to show joins the files.
    expect(screen.getByTitle("gone.jpg")).toHaveTextContent("No longer available");
  });
});

describe("MediaViewer", () => {
  const photos = [image("one.jpg"), image("two.jpg", { width: undefined, height: undefined }), image("three.jpg")];
  const stageOf = (dialog: HTMLElement) => dialog.querySelector<HTMLElement>(".touch-none")!;
  /** The stage's pan and zoom, read back from its transform (jsdom shortens `translate(0px, 0px)` to `translate(0px)`). */
  const zoomOf = (dialog: HTMLElement) => {
    const transform = stageOf(dialog).querySelector<HTMLElement>(".absolute")!.style.transform;
    const match = /^translate\((-?[\d.]+)px(?:, (-?[\d.]+)px)?\) scale\(([\d.]+)\)$/.exec(transform);
    if (!match) throw new Error(`unexpected transform: ${transform}`);
    return { x: Number(match[1]), y: Number(match[2] ?? 0), scale: Number(match[3]) };
  };
  const fit = { x: 0, y: 0, scale: 1 };

  function Viewer({ images = photos, index = 0, onClose = vi.fn() }: { images?: AttachmentView[]; index?: number; onClose?: () => void }) {
    const [open, setOpen] = useState(true);
    return open ? (
      <MediaViewer
        images={images}
        index={index}
        onClose={() => {
          onClose();
          setOpen(false);
        }}
      />
    ) : null;
  }

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("opens on the given image over the page, and locks the page's scrolling until closed", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    document.body.style.overflow = "auto";
    const { container } = renderI18n(<Viewer index={2} onClose={onClose} />);
    const dialog = screen.getByRole("dialog", { name: "three.jpg" });
    expect(container.contains(dialog)).toBe(false);
    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(dialog).toHaveTextContent("three.jpg3 of 3 · 1600 × 900 · 1.2 MB");
    expect(document.body.style.overflow).toBe("hidden");
    expect(screen.getByRole("link", { name: "Open original" })).toHaveAttribute("href", "https://relay.test/three.jpg");

    await user.click(screen.getByRole("button", { name: "Close" }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.body.style.overflow).toBe("auto");
    document.body.style.overflow = "";
  });

  it("steps through the images with the arrow keys and buttons, wrapping around, and closes on Escape", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    renderI18n(<Viewer onClose={onClose} />);
    expect(screen.getByRole("dialog")).toHaveTextContent("1 of 3");
    await user.keyboard("{ArrowLeft}");
    expect(screen.getByRole("dialog", { name: "three.jpg" })).toHaveTextContent("3 of 3");
    await user.keyboard("{ArrowRight}");
    expect(screen.getByRole("dialog", { name: "one.jpg" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Next" }));
    // No size known: just the file size.
    expect(screen.getByRole("dialog", { name: "two.jpg" })).toHaveTextContent("two.jpg2 of 3 · 1.2 MB");
    await user.click(screen.getByRole("button", { name: "Previous" }));
    expect(screen.getByRole("dialog", { name: "one.jpg" })).toBeInTheDocument();
    expect(screen.getByRole("dialog").querySelectorAll(".rounded-full.h-1\\.5")).toHaveLength(3);

    await user.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("shows one image without a counter or arrows, and an index out of range as the last", () => {
    const { unmount } = renderI18n(<Viewer images={[photos[0]]} />);
    expect(screen.getByRole("dialog")).toHaveTextContent("one.jpg1600 × 900 · 1.2 MB");
    expect(screen.getByRole("dialog")).not.toHaveTextContent("of 1");
    expect(screen.queryByRole("button", { name: "Next" })).toBeNull();
    unmount();
    renderI18n(<Viewer index={9} />);
    expect(screen.getByRole("dialog", { name: "three.jpg" })).toBeInTheDocument();
  });

  it("renders nothing without images", () => {
    renderI18n(<Viewer images={[]} />);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("shows the thumbnail and a spinner until the image has loaded", () => {
    renderI18n(<Viewer />);
    const dialog = screen.getByRole("dialog");
    const full = within(dialog).getByRole("img", { name: "one.jpg" });
    expect(full).toHaveAttribute("src", "https://relay.test/one.jpg");
    expect(dialog.querySelector('img[src="https://relay.test/thumb/one.jpg"]')).not.toBeNull();
    expect(full).toHaveClass("opacity-0");
    fireEvent.load(full);
    expect(full).toHaveClass("opacity-100");
    expect(dialog.querySelector('img[src="https://relay.test/thumb/one.jpg"]')).toBeNull();
  });

  it("offers no original or download for an image that is only a thumbnail", () => {
    renderI18n(<Viewer images={[image("thumb.jpg", { url: null })]} />);
    expect(screen.queryByRole("link", { name: "Open original" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Download" })).toBeNull();
    expect(screen.getByRole("dialog").querySelector("img")).toHaveAttribute("src", "https://relay.test/thumb/thumb.jpg");
  });

  describe("download", () => {
    // jsdom has no object URLs.
    beforeEach(() => {
      URL.createObjectURL = vi.fn(() => "blob:saved");
      URL.revokeObjectURL = vi.fn();
    });
    afterEach(() => {
      Reflect.deleteProperty(URL, "createObjectURL");
      Reflect.deleteProperty(URL, "revokeObjectURL");
    });

    it("saves the original under its name", async () => {
      const user = userEvent.setup();
      vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, status: 200, blob: async () => new Blob(["jpeg"]) })));
      const clicked: HTMLAnchorElement[] = [];
      vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
        clicked.push(this);
      });
      renderI18n(<Viewer />);
      await user.click(screen.getByRole("button", { name: "Download" }));
      await vi.waitFor(() => expect(clicked).toHaveLength(1));
      expect(fetch).toHaveBeenCalledWith("https://relay.test/one.jpg");
      expect(clicked[0].download).toBe("one.jpg");
      expect(clicked[0].href).toBe("blob:saved");
      expect(clicked[0].isConnected).toBe(false);
    });

    it("opens the original in a new tab when the fetch is refused", async () => {
      const user = userEvent.setup();
      vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status: 403, blob: async () => new Blob() })));
      const open = vi.spyOn(window, "open").mockImplementation(() => null);
      renderI18n(<Viewer />);
      await user.click(screen.getByRole("button", { name: "Download" }));
      await vi.waitFor(() => expect(open).toHaveBeenCalledWith("https://relay.test/one.jpg", "_blank", "noopener,noreferrer"));
    });
  });

  describe("gestures", () => {
    const press = (el: Element, x: number, y: number, pointerId = 1) => fireEvent.pointerDown(el, { pointerId, clientX: x, clientY: y });
    const move = (el: Element, x: number, y: number, pointerId = 1) => fireEvent.pointerMove(el, { pointerId, clientX: x, clientY: y });
    const lift = (el: Element, x: number, y: number, pointerId = 1) => fireEvent.pointerUp(el, { pointerId, clientX: x, clientY: y });

    // jsdom only knows the mouse's pointer, and refuses to capture any other.
    beforeEach(() => {
      vi.spyOn(Element.prototype, "setPointerCapture").mockImplementation(() => {});
    });

    it("zooms in where clicked, and out again on a second click", () => {
      renderI18n(<Viewer />);
      const dialog = screen.getByRole("dialog");
      const stage = stageOf(dialog);
      expect(stage).toHaveClass("cursor-zoom-in");
      press(stage, 100, 50);
      lift(stage, 100, 50);
      expect(zoomOf(dialog)).toEqual({ x: -150, y: -75, scale: 2.5 });
      expect(stage).toHaveClass("cursor-grab");
      press(stage, 100, 50);
      lift(stage, 100, 50);
      expect(zoomOf(dialog)).toEqual(fit);
    });

    it("pans a zoomed image by dragging", () => {
      renderI18n(<Viewer />);
      const dialog = screen.getByRole("dialog");
      const stage = stageOf(dialog);
      press(stage, 0, 0);
      lift(stage, 0, 0);
      press(stage, 10, 10);
      move(stage, 40, 30);
      expect(zoomOf(dialog)).toEqual({ x: 30, y: 20, scale: 2.5 });
      lift(stage, 40, 30);
      // Still zoomed, still on the same image.
      expect(zoomOf(dialog)).toEqual({ x: 30, y: 20, scale: 2.5 });
      expect(dialog).toHaveTextContent("1 of 3");
    });

    it("swipes sideways between images and down to close", () => {
      const onClose = vi.fn();
      renderI18n(<Viewer onClose={onClose} />);
      let stage = stageOf(screen.getByRole("dialog"));
      press(stage, 300, 100);
      move(stage, 200, 110);
      expect(zoomOf(screen.getByRole("dialog"))).toEqual({ x: -100, y: 6, scale: 1 });
      lift(stage, 200, 110);
      expect(screen.getByRole("dialog")).toHaveTextContent("2 of 3");
      press(stage, 100, 100);
      move(stage, 200, 100);
      lift(stage, 200, 100);
      expect(screen.getByRole("dialog")).toHaveTextContent("1 of 3");
      // A short drag springs back.
      press(stage, 100, 100);
      move(stage, 130, 130);
      lift(stage, 130, 130);
      expect(screen.getByRole("dialog")).toHaveTextContent("1 of 3");
      expect(zoomOf(screen.getByRole("dialog"))).toEqual(fit);
      expect(onClose).not.toHaveBeenCalled();

      stage = stageOf(screen.getByRole("dialog"));
      press(stage, 100, 100);
      move(stage, 100, 250);
      lift(stage, 100, 250);
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    // Regression: lifting the fingers used to undo the pinch's zoom, and to flip to another image.
    it("keeps a pinch's zoom when the fingers lift, and pans with the finger left", () => {
      const onClose = vi.fn();
      renderI18n(<Viewer onClose={onClose} />);
      const dialog = screen.getByRole("dialog");
      const stage = stageOf(dialog);
      press(stage, 100, 100, 1);
      press(stage, 200, 100, 2);
      move(stage, 300, 100, 2);
      expect(zoomOf(dialog)).toEqual({ x: 0, y: 0, scale: 2 });
      lift(stage, 300, 100, 2);
      expect(zoomOf(dialog)).toEqual({ x: 0, y: 0, scale: 2 });
      move(stage, 110, 120, 1);
      expect(zoomOf(dialog)).toEqual({ x: 10, y: 20, scale: 2 });
      lift(stage, 110, 120, 1);
      expect(zoomOf(dialog)).toEqual({ x: 10, y: 20, scale: 2 });
      expect(dialog).toHaveTextContent("1 of 3");
      expect(onClose).not.toHaveBeenCalled();
    });

    it("pinches from a zoom back out to fit, and a finger lifted without moving is no click", () => {
      renderI18n(<Viewer />);
      const dialog = screen.getByRole("dialog");
      const stage = stageOf(dialog);
      press(stage, 100, 100, 1);
      press(stage, 300, 100, 2);
      move(stage, 500, 100, 2);
      expect(zoomOf(dialog).scale).toBe(2);
      move(stage, 120, 100, 2);
      expect(zoomOf(dialog)).toEqual(fit);
      lift(stage, 100, 100, 1);
      lift(stage, 120, 100, 2);
      expect(zoomOf(dialog)).toEqual(fit);
      expect(dialog).toHaveTextContent("1 of 3");
    });

    it("zooms with the wheel, without scrolling the page", () => {
      renderI18n(<Viewer />);
      const dialog = screen.getByRole("dialog");
      const stage = stageOf(dialog);
      const wheel = new WheelEvent("wheel", { deltaY: -300 * Math.log(2), clientX: 0, clientY: 0, cancelable: true });
      act(() => {
        stage.dispatchEvent(wheel);
      });
      expect(wheel.defaultPrevented).toBe(true);
      expect(zoomOf(dialog).scale).toBeCloseTo(2);
      // Never past 5×, never below fit.
      act(() => {
        stage.dispatchEvent(new WheelEvent("wheel", { deltaY: -3000, cancelable: true }));
      });
      expect(zoomOf(dialog)).toEqual({ x: 0, y: 0, scale: 5 });
      act(() => {
        stage.dispatchEvent(new WheelEvent("wheel", { deltaY: 3000, cancelable: true }));
      });
      expect(zoomOf(dialog)).toEqual(fit);
    });
  });
});
