import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadPhoto, savePhoto } from "@/lib/photo";

/**
 * The session background photo (lib/photo.ts): downscaled to 2048 px and kept in IndexedDB, with every failure
 * (no IndexedDB, an image the browser cannot decode, no canvas, a failed write) ending in "no photo" rather than an
 * error. IndexedDB, createImageBitmap, and the canvas are small in-memory stand-ins.
 */

type Store = Map<string, unknown>;

/** A minimal IndexedDB: one database of object stores, transactions that complete on the next tick. */
function fakeIndexedDB(options: { failOpen?: boolean; failWrite?: boolean } = {}) {
  const stores = new Map<string, Store>();
  const closed: number[] = [];
  let opens = 0;
  const factory = {
    open: vi.fn((_name: string, _version: number) => {
      const request: Record<string, unknown> = {};
      opens += 1;
      const id = opens;
      setTimeout(() => {
        if (options.failOpen) {
          request.error = new Error("blocked");
          (request.onerror as () => void)?.();
          return;
        }
        const db = {
          objectStoreNames: { contains: (name: string) => stores.has(name) },
          createObjectStore: (name: string) => stores.set(name, new Map()),
          close: () => closed.push(id),
          transaction: (name: string, mode: string) => {
            const store = stores.get(name);
            if (!store) throw new Error(`no store ${name}`);
            const tx: Record<string, unknown> = { error: null };
            tx.objectStore = () => ({
              get: (key: string) => {
                const req = { result: undefined as unknown };
                setTimeout(() => {
                  req.result = store.get(key);
                  (tx.oncomplete as () => void)?.();
                });
                return req;
              },
              put: (value: unknown, key: string) => {
                const req = { result: undefined as unknown };
                setTimeout(() => {
                  if (mode !== "readwrite" || options.failWrite) {
                    tx.error = new Error("QuotaExceededError");
                    (tx.onabort as () => void)?.();
                    return;
                  }
                  store.set(key, value);
                  req.result = key;
                  (tx.oncomplete as () => void)?.();
                });
                return req;
              },
            });
            return tx;
          },
        };
        request.result = db;
        if (!stores.size) (request.onupgradeneeded as () => void)?.();
        (request.onsuccess as () => void)?.();
      });
      return request;
    }),
  };
  return { factory, stores, closed };
}

/** A canvas stand-in recording its size and draw calls; `toBlob` answers a JPEG unless told not to. */
function fakeCanvas(options: { noContext?: boolean; noBlob?: boolean } = {}) {
  const draws: unknown[][] = [];
  const canvas = {
    width: 0,
    height: 0,
    getContext: () =>
      options.noContext
        ? null
        : {
            imageSmoothingQuality: "low",
            drawImage: (...args: unknown[]) => draws.push(args),
          },
    toBlob: (callback: (blob: Blob | null) => void, type: string, quality: number) =>
      setTimeout(() => callback(options.noBlob ? null : new Blob([`${canvas.width}x${canvas.height}@${quality}`], { type }))),
  };
  return { canvas, draws };
}

function bitmap(width: number, height: number) {
  return { width, height, close: vi.fn() };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("loadPhoto", () => {
  it("is null when nothing was saved", async () => {
    const idb = fakeIndexedDB();
    vi.stubGlobal("indexedDB", idb.factory);
    await expect(loadPhoto()).resolves.toBeNull();
    expect(idb.factory.open).toHaveBeenCalledWith("crok", 1);
    expect(idb.stores.has("files")).toBe(true);
    expect(idb.closed).toEqual([1]);
  });

  it("is null when the database cannot open", async () => {
    vi.stubGlobal("indexedDB", fakeIndexedDB({ failOpen: true }).factory);
    await expect(loadPhoto()).resolves.toBeNull();
  });

  it("is null without IndexedDB at all", async () => {
    vi.stubGlobal("indexedDB", undefined);
    await expect(loadPhoto()).resolves.toBeNull();
  });

  it("is null when the stored value is not a Blob", async () => {
    const idb = fakeIndexedDB();
    idb.stores.set("files", new Map([["sessionPhoto", "not a blob"]]));
    vi.stubGlobal("indexedDB", idb.factory);
    await expect(loadPhoto()).resolves.toBeNull();
  });
});

describe("savePhoto", () => {
  let canvas: ReturnType<typeof fakeCanvas>;

  beforeEach(() => {
    canvas = fakeCanvas();
    vi.stubGlobal("document", { createElement: (tag: string) => (tag === "canvas" ? canvas.canvas : null) });
  });

  it("downscales to 2048 px on the longest side and stores a JPEG that loadPhoto returns", async () => {
    const idb = fakeIndexedDB();
    vi.stubGlobal("indexedDB", idb.factory);
    const image = bitmap(4096, 3072);
    vi.stubGlobal("createImageBitmap", vi.fn(async () => image));

    const saved = await savePhoto(new Blob(["raw"]));
    expect(saved).toBeInstanceOf(Blob);
    expect(saved?.type).toBe("image/jpeg");
    expect(await saved?.text()).toBe("2048x1536@0.88");
    expect(canvas.draws).toEqual([[image, 0, 0, 2048, 1536]]);
    expect(image.close).toHaveBeenCalled();

    await expect(loadPhoto()).resolves.toBe(saved);
  });

  it("keeps a small image at its size, and never goes below 1 px", async () => {
    vi.stubGlobal("indexedDB", fakeIndexedDB().factory);
    vi.stubGlobal("createImageBitmap", vi.fn(async () => bitmap(640, 480)));
    expect(await (await savePhoto(new Blob(["a"])))?.text()).toBe("640x480@0.88");

    vi.stubGlobal("createImageBitmap", vi.fn(async () => bitmap(10000, 1)));
    expect(await (await savePhoto(new Blob(["b"])))?.text()).toBe("2048x1@0.88");
  });

  it("is null for something the browser cannot decode", async () => {
    vi.stubGlobal("indexedDB", fakeIndexedDB().factory);
    vi.stubGlobal(
      "createImageBitmap",
      vi.fn(async () => {
        throw new DOMException("bad image", "InvalidStateError");
      }),
    );
    await expect(savePhoto(new Blob(["not an image"]))).resolves.toBeNull();
  });

  it("is null without a 2D context or an encoded blob", async () => {
    vi.stubGlobal("indexedDB", fakeIndexedDB().factory);
    vi.stubGlobal("createImageBitmap", vi.fn(async () => bitmap(100, 100)));

    canvas = fakeCanvas({ noContext: true });
    await expect(savePhoto(new Blob(["a"]))).resolves.toBeNull();

    canvas = fakeCanvas({ noBlob: true });
    await expect(savePhoto(new Blob(["a"]))).resolves.toBeNull();
  });

  it("still answers the photo when storing it fails", async () => {
    const idb = fakeIndexedDB({ failWrite: true });
    vi.stubGlobal("indexedDB", idb.factory);
    vi.stubGlobal("createImageBitmap", vi.fn(async () => bitmap(100, 50)));
    const saved = await savePhoto(new Blob(["a"]));
    expect(await saved?.text()).toBe("100x50@0.88");
    expect(idb.stores.get("files")?.size).toBe(0);
    expect(idb.closed).toHaveLength(1);
  });

  it("still answers the photo when IndexedDB cannot open", async () => {
    vi.stubGlobal("indexedDB", fakeIndexedDB({ failOpen: true }).factory);
    vi.stubGlobal("createImageBitmap", vi.fn(async () => bitmap(100, 50)));
    await expect(savePhoto(new Blob(["a"]))).resolves.toBeInstanceOf(Blob);
  });
});
