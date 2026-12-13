import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MAX_ATTACHMENTS, MAX_FILE_BYTES } from "@/lib/attachments";
import { useDraftAttachments } from "@/lib/upload";
import type { Uploader } from "@/lib/upload";

/**
 * A draft's attachment strip (useDraftAttachments in lib/upload.ts) in jsdom: files are admitted within the limits,
 * prepared, and uploaded one at a time with progress; a failure can be retried; removing frees the local copies;
 * a strip outlives its composer for the same draft key. Images go through a stand-in decoder and canvas, so the
 * re-encode, rename and thumbnail path runs too.
 */

let keyN = 0;
const key = () => `draft-${++keyN}`;

let urls = 0;
const revoked: string[] = [];

beforeEach(() => {
  revoked.length = 0;
  URL.createObjectURL = vi.fn(() => `blob:draft/${++urls}`);
  URL.revokeObjectURL = vi.fn((url: string) => {
    revoked.push(url);
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function file(name: string, size: number, type = "text/plain"): File {
  const f = new File(["x"], name, { type });
  Object.defineProperty(f, "size", { value: size });
  return f;
}

/** An uploader the test drives: each call waits until `finish` (or `fail`) for its turn. */
function manualUploader() {
  const calls: { type: string; progress: (f: number) => void; resolve: (id: string) => void; reject: (e: Error) => void }[] = [];
  const upload: Uploader = (_blob, type, progress) =>
    new Promise((resolve, reject) => {
      calls.push({ type, progress, resolve, reject });
    });
  return { upload: vi.fn(upload), calls };
}

describe("useDraftAttachments", () => {
  it("uploads files one at a time with progress, then is ready", async () => {
    const { upload, calls } = manualUploader();
    const k = key();
    const { result } = renderHook(() => useDraftAttachments(k, upload));
    expect(result.current.items).toEqual([]);
    expect(result.current.ready).toBe(false);

    let outcome: ReturnType<typeof result.current.add> | undefined;
    act(() => {
      outcome = result.current.add([file("notes.md", 100, "text/markdown"), file("data.csv", 200, "")]);
    });
    expect(outcome).toEqual({ accepted: [0, 1], tooMany: false, tooBig: false });
    expect(result.current.items.map((i) => [i.name, i.kind, i.state])).toEqual([
      ["notes.md", "file", "preparing"],
      ["data.csv", "file", "preparing"],
    ]);
    expect(result.current.items[1].type).toBe("text/csv");
    expect(result.current.busy).toBe(true);

    await waitFor(() => expect(calls).toHaveLength(1));
    expect(result.current.items[0].state).toBe("uploading");
    expect(result.current.items[1].state).toBe("preparing");
    act(() => calls[0].progress(0.5));
    expect(result.current.items[0].progress).toBe(0.5);
    act(() => calls[0].progress(1));
    // The ring stops short of full until the relay answers.
    expect(result.current.items[0].progress).toBe(0.97);
    await act(async () => calls[0].resolve("st_1"));

    await waitFor(() => expect(calls).toHaveLength(2));
    await act(async () => calls[1].resolve("st_2"));
    await waitFor(() => expect(result.current.ready).toBe(true));
    expect(result.current.busy).toBe(false);
    expect(result.current.items.map((i) => [i.state, i.storageId, i.progress])).toEqual([
      ["done", "st_1", 1],
      ["done", "st_2", 1],
    ]);
  });

  it("refuses files over the size limit and past the count limit", () => {
    const k = key();
    const { result } = renderHook(() => useDraftAttachments(k, null));
    let outcome: ReturnType<typeof result.current.add> | undefined;
    act(() => {
      outcome = result.current.add([file("huge.bin", MAX_FILE_BYTES + 1), file("ok.txt", 1)]);
    });
    expect(outcome).toMatchObject({ accepted: [1], tooBig: true, tooMany: false });

    const many = Array.from({ length: MAX_ATTACHMENTS }, (_, i) => file(`f${i}.txt`, 1));
    act(() => {
      outcome = result.current.add(many);
    });
    expect(outcome?.tooMany).toBe(true);
    expect(result.current.items).toHaveLength(MAX_ATTACHMENTS);

    act(() => {
      outcome = result.current.add([file("more.txt", 1)]);
    });
    expect(outcome).toEqual({ accepted: [], tooMany: true, tooBig: false });
  });

  it("shows a failure and retries it", async () => {
    const { upload, calls } = manualUploader();
    const k = key();
    const { result } = renderHook(() => useDraftAttachments(k, upload));
    act(() => {
      result.current.add([file("a.txt", 5)]);
    });
    await waitFor(() => expect(calls).toHaveLength(1));
    await act(async () => calls[0].reject(new Error("Upload failed (network)")));
    await waitFor(() => expect(result.current.items[0].state).toBe("failed"));
    expect(result.current.items[0].error).toBe("Upload failed (network)");
    expect(result.current.ready).toBe(false);

    act(() => result.current.retry(result.current.items[0].id));
    expect(result.current.items[0]).toMatchObject({ state: "preparing", error: undefined });
    await waitFor(() => expect(calls).toHaveLength(2));
    await act(async () => calls[1].resolve("st_retry"));
    await waitFor(() => expect(result.current.items[0].state).toBe("done"));
    expect(result.current.items[0].storageId).toBe("st_retry");
  });

  it("drops a removed attachment's upload and frees its copies", async () => {
    const { upload, calls } = manualUploader();
    const k = key();
    const { result } = renderHook(() => useDraftAttachments(k, upload));
    act(() => {
      result.current.add([file("a.txt", 1), file("b.txt", 1)]);
    });
    await waitFor(() => expect(calls).toHaveLength(1));
    const [first, second] = result.current.items;
    act(() => result.current.remove(second.id));
    expect(result.current.items.map((i) => i.name)).toEqual(["a.txt"]);
    await act(async () => calls[0].resolve("st_a"));
    await waitFor(() => expect(result.current.items[0].state).toBe("done"));
    // The removed one never uploads.
    expect(calls).toHaveLength(1);
    act(() => result.current.remove(first.id));
    expect(result.current.items).toEqual([]);
  });

  it("keeps a draft's strip for the next composer of the same draft, and clears it after sending", () => {
    const k = key();
    const first = renderHook(() => useDraftAttachments(k, null));
    act(() => {
      first.result.current.add([file("kept.txt", 1)]);
    });
    first.unmount();
    const second = renderHook(() => useDraftAttachments(k, null));
    expect(second.result.current.items.map((i) => i.name)).toEqual(["kept.txt"]);
    act(() => second.result.current.clear());
    expect(second.result.current.items).toEqual([]);
  });

  it("shows the preview's attachments as given, without uploading", () => {
    const k = key();
    const initial = [
      { id: "d1", kind: "file" as const, name: "x.pdf", type: "application/pdf", size: 1, fullUrl: null, thumbUrl: null, state: "done" as const, progress: 1, storageId: "s" },
    ];
    const { result } = renderHook(() => useDraftAttachments(k, null, initial));
    expect(result.current.items).toBe(initial);
    expect(result.current.ready).toBe(true);
    act(() => result.current.retry("d1"));
    expect(result.current.items[0].state).toBe("done");
  });

  it("names pasted and placeholder-named photos, and sends an image the browser cannot decode as a file", async () => {
    const { upload, calls } = manualUploader();
    const k = key();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 9, 27, 9, 15, 12));
    const { result } = renderHook(() => useDraftAttachments(k, upload));
    act(() => {
      result.current.add([file("image.png", 10, "image/png"), file("holiday.heic", 10, "image/heic")], { unnamed: false });
    });
    vi.useRealTimers();
    expect(result.current.items.map((i) => i.name)).toEqual(["photo-20261027-091512.jpg", "holiday.heic"]);
    expect(result.current.items.every((i) => i.kind === "image")).toBe(true);
    // jsdom has no createImageBitmap: nothing decodes, so both go as files.
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(result.current.items[0]).toMatchObject({ kind: "file", type: "image/png", fullUrl: null });
    await act(async () => calls[0].resolve("st_png"));
    await waitFor(() => expect(calls).toHaveLength(2));
    await act(async () => calls[1].resolve("st_heic"));
  });

  it("re-encodes a decodable photo to JPEG with a thumbnail, uploading both", async () => {
    const draws: unknown[][] = [];
    vi.stubGlobal(
      "createImageBitmap",
      vi.fn(async () => ({ width: 4000, height: 3000, close: () => {} })),
    );
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(function (this: HTMLCanvasElement) {
      return {
        fillStyle: "",
        imageSmoothingQuality: "low",
        fillRect: () => {},
        drawImage: (...args: unknown[]) => draws.push(args),
        // Opaque pixels: a JPEG suits it.
        getImageData: (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4).fill(255) }),
      } as unknown as CanvasRenderingContext2D;
    } as never);
    vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(function (this: HTMLCanvasElement, cb: BlobCallback, type?: string) {
      cb(new Blob([`${this.width}x${this.height}`], { type }));
    });
    const { upload, calls } = manualUploader();
    const k = key();
    const { result } = renderHook(() => useDraftAttachments(k, upload));
    act(() => {
      result.current.add([file("IMG_0001.HEIC", 5_000_000, "image/heic")]);
    });
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(result.current.items[0]).toMatchObject({
      kind: "image",
      name: "IMG_0001.jpg",
      type: "image/jpeg",
      width: 2048,
      height: 1536,
      size: "2048x1536".length,
    });
    expect(result.current.items[0].fullUrl).toMatch(/^blob:draft\//);
    expect(result.current.items[0].thumbUrl).not.toBe(result.current.items[0].fullUrl);
    expect(calls[0].type).toBe("image/jpeg");
    await act(async () => calls[0].resolve("st_img"));
    // Then its thumbnail.
    await waitFor(() => expect(calls).toHaveLength(2));
    expect(calls[1].type).toBe("image/jpeg");
    await act(async () => calls[1].resolve("st_thumb"));
    await waitFor(() => expect(result.current.items[0].state).toBe("done"));
    expect(result.current.items[0]).toMatchObject({ storageId: "st_img", thumbId: "st_thumb" });

    const item = result.current.items[0];
    act(() => result.current.remove(item.id));
    expect(revoked).toEqual([item.fullUrl, item.thumbUrl]);
  });

  it("still sends a photo whose thumbnail upload fails", async () => {
    vi.stubGlobal(
      "createImageBitmap",
      vi.fn(async () => ({ width: 100, height: 100, close: () => {} })),
    );
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation((() => ({
      fillRect: () => {},
      drawImage: () => {},
      getImageData: (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4).fill(255) }),
    })) as never);
    vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((cb: BlobCallback, type?: string) => cb(new Blob(["j"], { type })));
    const { upload, calls } = manualUploader();
    const k = key();
    const { result } = renderHook(() => useDraftAttachments(k, upload));
    act(() => {
      result.current.add([file("p.jpg", 10, "image/jpeg")]);
    });
    await waitFor(() => expect(calls).toHaveLength(1));
    await act(async () => calls[0].resolve("st_p"));
    await waitFor(() => expect(calls).toHaveLength(2));
    await act(async () => calls[1].reject(new Error("thumb failed")));
    await waitFor(() => expect(result.current.items[0].state).toBe("done"));
    expect(result.current.items[0]).toMatchObject({ storageId: "st_p", thumbId: undefined });
  });
});
