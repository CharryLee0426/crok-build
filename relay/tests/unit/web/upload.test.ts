import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { outgoing, postFile, relayUploader, rememberSent, sentCopies } from "@/lib/upload";
import type { DraftAttachment } from "@/lib/upload";

/**
 * The upload plumbing of the composer (lib/upload.ts) that runs without a DOM: the XMLHttpRequest POST to a Convex
 * upload URL with its progress and failures, the relay uploader that asks for a fresh URL per blob, what an
 * attachment carries when the prompt is sent, and the sent bubbles' local copies. The draft strip hook itself is
 * covered by the component suite.
 */

/** A scripted XMLHttpRequest: records what was sent and lets the test finish the request. */
class FakeXhr {
  static last: FakeXhr | null = null;
  method = "";
  url = "";
  headers: Record<string, string> = {};
  body: unknown = undefined;
  status = 0;
  responseText = "";
  upload: { onprogress: ((event: { lengthComputable: boolean; loaded: number; total: number }) => void) | null } = {
    onprogress: null,
  };
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onabort: (() => void) | null = null;

  constructor() {
    FakeXhr.last = this;
  }
  open(method: string, url: string) {
    this.method = method;
    this.url = url;
  }
  setRequestHeader(name: string, value: string) {
    this.headers[name] = value;
  }
  send(body: unknown) {
    this.body = body;
  }
  respond(status: number, text: string) {
    this.status = status;
    this.responseText = text;
    this.onload?.();
  }
}

function xhr(): FakeXhr {
  if (!FakeXhr.last) throw new Error("no request was made");
  return FakeXhr.last;
}

beforeEach(() => {
  FakeXhr.last = null;
  vi.stubGlobal("XMLHttpRequest", FakeXhr);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("postFile", () => {
  const blob = new Blob(["hello"], { type: "text/plain" });

  it("POSTs the bytes with their type and answers the storage id", async () => {
    const done = postFile("https://up.example/u?token=1", blob, "text/plain", () => {});
    const request = xhr();
    expect(request.method).toBe("POST");
    expect(request.url).toBe("https://up.example/u?token=1");
    expect(request.headers).toEqual({ "Content-Type": "text/plain" });
    expect(request.body).toBe(blob);
    request.respond(200, JSON.stringify({ storageId: "kg2abc" }));
    await expect(done).resolves.toBe("kg2abc");
  });

  it("reports progress only when the total is known", async () => {
    const progress = vi.fn();
    const done = postFile("u", blob, "text/plain", progress);
    const request = xhr();
    request.upload.onprogress?.({ lengthComputable: false, loaded: 3, total: 0 });
    request.upload.onprogress?.({ lengthComputable: true, loaded: 3, total: 0 });
    request.upload.onprogress?.({ lengthComputable: true, loaded: 25, total: 100 });
    request.upload.onprogress?.({ lengthComputable: true, loaded: 100, total: 100 });
    expect(progress.mock.calls).toEqual([[0.25], [1]]);
    request.respond(201, '{"storageId":"s"}');
    await expect(done).resolves.toBe("s");
  });

  it.each([199, 300, 413, 500])("rejects HTTP %i", async (status) => {
    const done = postFile("u", blob, "text/plain", () => {});
    xhr().respond(status, '{"storageId":"s"}');
    await expect(done).rejects.toThrow(`Upload failed (HTTP ${status})`);
  });

  it("rejects an answer without a string storage id", async () => {
    const missing = postFile("u", blob, "text/plain", () => {});
    xhr().respond(200, "{}");
    await expect(missing).rejects.toThrow("Upload failed (no storage id)");

    const numeric = postFile("u", blob, "text/plain", () => {});
    xhr().respond(200, '{"storageId":42}');
    await expect(numeric).rejects.toThrow("Upload failed (no storage id)");
  });

  it("rejects an answer that is not JSON", async () => {
    const done = postFile("u", blob, "text/plain", () => {});
    xhr().respond(200, "<html>oops</html>");
    await expect(done).rejects.toBeInstanceOf(SyntaxError);
  });

  it("rejects a network error and a cancelled upload", async () => {
    const network = postFile("u", blob, "text/plain", () => {});
    xhr().onerror?.();
    await expect(network).rejects.toThrow("Upload failed (network)");

    const cancelled = postFile("u", blob, "text/plain", () => {});
    xhr().onabort?.();
    await expect(cancelled).rejects.toThrow("Upload cancelled");
  });
});

describe("relayUploader", () => {
  it("asks for a fresh upload URL for every blob", async () => {
    let n = 0;
    const uploadUrl = vi.fn(async () => ({ url: `https://up.example/${++n}` }));
    const upload = relayUploader(uploadUrl);
    const progress = vi.fn();

    const first = upload(new Blob(["a"]), "image/png", progress);
    await vi.waitFor(() => expect(FakeXhr.last?.url).toBe("https://up.example/1"));
    expect(xhr().headers["Content-Type"]).toBe("image/png");
    xhr().upload.onprogress?.({ lengthComputable: true, loaded: 1, total: 2 });
    xhr().respond(200, '{"storageId":"one"}');
    await expect(first).resolves.toBe("one");
    expect(progress).toHaveBeenCalledWith(0.5);

    const second = upload(new Blob(["b"]), "image/jpeg", () => {});
    await vi.waitFor(() => expect(FakeXhr.last?.url).toBe("https://up.example/2"));
    xhr().respond(200, '{"storageId":"two"}');
    await expect(second).resolves.toBe("two");
    expect(uploadUrl).toHaveBeenCalledTimes(2);
  });

  it("fails when no upload URL can be had", async () => {
    const upload = relayUploader(async () => {
      throw new Error("Not signed in");
    });
    await expect(upload(new Blob(["a"]), "text/plain", () => {})).rejects.toThrow("Not signed in");
    expect(FakeXhr.last).toBeNull();
  });
});

describe("outgoing", () => {
  const base: DraftAttachment = {
    id: "a1",
    kind: "image",
    name: "photo.jpg",
    type: "image/jpeg",
    size: 1234,
    width: 800,
    height: 600,
    fullUrl: "blob:full",
    thumbUrl: "blob:thumb",
    state: "done",
    progress: 1,
    storageId: "st1",
    thumbId: "th1",
  };

  it("carries the upload and the local copies", () => {
    expect(outgoing(base)).toEqual({
      storageId: "st1",
      thumbId: "th1",
      name: "photo.jpg",
      mimeType: "image/jpeg",
      size: 1234,
      kind: "image",
      width: 800,
      height: 600,
      url: "blob:full",
      thumbUrl: "blob:thumb",
    });
  });

  it("sends an empty storage id for an attachment not uploaded yet", () => {
    const file: DraftAttachment = { ...base, kind: "file", storageId: undefined, thumbId: undefined, fullUrl: null, thumbUrl: null };
    expect(outgoing(file)).toMatchObject({ storageId: "", thumbId: undefined, kind: "file", url: null, thumbUrl: null });
  });
});

describe("rememberSent / sentCopies", () => {
  it("keeps a prompt's local copies by its client id", () => {
    const copies = [{ storageId: "s", name: "a.txt", mimeType: "text/plain", size: 1, kind: "file" as const, url: null, thumbUrl: null }];
    rememberSent("client-1", copies);
    expect(sentCopies("client-1")).toBe(copies);
  });

  it("remembers nothing for a prompt without attachments", () => {
    rememberSent("client-empty", []);
    expect(sentCopies("client-empty")).toBeUndefined();
  });

  it("answers nothing without a client id", () => {
    expect(sentCopies(null)).toBeUndefined();
    expect(sentCopies(undefined)).toBeUndefined();
    expect(sentCopies("")).toBeUndefined();
    expect(sentCopies("never-sent")).toBeUndefined();
  });
});
