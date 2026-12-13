import { describe, expect, it } from "vitest";
import {
  admit,
  attachmentInput,
  attachmentViews,
  extensionOf,
  fileDetail,
  fileType,
  fitSize,
  formatSize,
  gridRows,
  imagePlan,
  isImageType,
  isPlaceholderName,
  MAX_ATTACHMENTS,
  MAX_FILE_BYTES,
  MAX_GIF_BYTES,
  middleTruncate,
  photoName,
  renameForType,
  singleImageBox,
  withLocalCopies,
} from "@/lib/attachments";
import type { AttachmentView, OutgoingAttachment } from "@/lib/attachments";

/**
 * The rules photos and files in prompts follow on every client (lib/attachments.ts): what is an image, how big it is
 * uploaded and drawn, what it is called, how sizes read, and how many a prompt may carry.
 */

const MB = 1024 * 1024;

describe("attachmentInput", () => {
  const base: OutgoingAttachment = {
    storageId: "st_1",
    name: "a.png",
    mimeType: "image/png",
    size: 10,
    kind: "image",
    url: "blob:x",
    thumbUrl: "blob:y",
  };

  it("sends only what commands:sendPrompt takes", () => {
    expect(attachmentInput({ ...base, thumbId: "st_2", width: 640, height: 480 })).toEqual({
      storageId: "st_1",
      thumbId: "st_2",
      name: "a.png",
      width: 640,
      height: 480,
    });
  });

  it("leaves out a missing thumbnail and zero or missing dimensions", () => {
    expect(attachmentInput({ ...base, width: 0 })).toEqual({ storageId: "st_1", name: "a.png" });
  });
});

describe("attachmentViews", () => {
  it("is empty for nothing", () => {
    expect(attachmentViews(undefined)).toEqual([]);
    expect(attachmentViews(null)).toEqual([]);
    expect(attachmentViews([])).toEqual([]);
  });

  it("fills defaults for missing fields and treats anything but image as a file", () => {
    expect(attachmentViews([{}, { kind: "video", name: "v.mp4" }])).toEqual([
      {
        storageId: undefined,
        thumbId: undefined,
        name: "file",
        mimeType: "application/octet-stream",
        size: 0,
        kind: "file",
        width: undefined,
        height: undefined,
        url: null,
        thumbUrl: null,
      },
      expect.objectContaining({ name: "v.mp4", kind: "file" }),
    ]);
  });

  it("keeps a stored image with its URLs", () => {
    const [view] = attachmentViews([
      { storageId: "s", thumbId: "t", name: "p.jpg", mimeType: "image/jpeg", size: 9, kind: "image", width: 2, height: 1, url: "u", thumbUrl: "tu" },
    ]);
    expect(view).toEqual({
      storageId: "s",
      thumbId: "t",
      name: "p.jpg",
      mimeType: "image/jpeg",
      size: 9,
      kind: "image",
      width: 2,
      height: 1,
      url: "u",
      thumbUrl: "tu",
    });
  });
});

describe("extensionOf", () => {
  it.each([
    ["report.PDF", "pdf"],
    ["archive.tar.gz", "gz"],
    ["noext", ""],
    [".bashrc", ""],
    ["trailing.", ""],
    ["", ""],
    ["a.b/c", "b/c"],
  ])("%j → %j", (name, ext) => {
    expect(extensionOf(name)).toBe(ext);
  });
});

describe("fileType", () => {
  it("prefers the browser's type, lower-cased and without parameters", () => {
    expect(fileType("x.bin", "Text/Plain; charset=utf-8")).toBe("text/plain");
  });

  it("normalizes the old JPEG names", () => {
    expect(fileType("a", "image/jpg")).toBe("image/jpeg");
    expect(fileType("a", "image/pjpeg")).toBe("image/jpeg");
  });

  it("falls back to the extension, then to octet-stream", () => {
    expect(fileType("IMG_1.HEIC", "")).toBe("image/heic");
    expect(fileType("notes.md", undefined)).toBe("text/markdown");
    expect(fileType("deck.pptx", "")).toBe("application/vnd.openxmlformats-officedocument.presentationml.presentation");
    expect(fileType("mystery.xyz", "")).toBe("application/octet-stream");
    expect(fileType("noext", "  ")).toBe("application/octet-stream");
  });
});

describe("isImageType", () => {
  it("is any raster image type, not SVG and not other types", () => {
    expect(isImageType("image/png")).toBe(true);
    expect(isImageType("image/heic")).toBe(true);
    expect(isImageType("image/svg+xml")).toBe(false);
    expect(isImageType("application/pdf")).toBe(false);
    expect(isImageType("")).toBe(false);
  });
});

describe("fitSize", () => {
  it("never upscales", () => {
    expect(fitSize(800, 600, 2048)).toEqual({ width: 800, height: 600 });
    expect(fitSize(2048, 10, 2048)).toEqual({ width: 2048, height: 10 });
  });

  it("scales the longer side down to the limit", () => {
    expect(fitSize(4096, 3072, 2048)).toEqual({ width: 2048, height: 1536 });
    expect(fitSize(1000, 4000, 480)).toEqual({ width: 120, height: 480 });
  });

  it("rounds to whole pixels and keeps at least one", () => {
    expect(fitSize(100.4, 50.6, 2048)).toEqual({ width: 100, height: 51 });
    expect(fitSize(10000, 1, 100)).toEqual({ width: 100, height: 1 });
    expect(fitSize(0, -5, 100)).toEqual({ width: 1, height: 1 });
  });
});

describe("imagePlan", () => {
  it("keeps a GIF up to 10 MB as it is", () => {
    expect(imagePlan("image/gif", MAX_GIF_BYTES, false)).toEqual({ keep: true, type: "image/gif" });
  });

  it("re-encodes a larger GIF (its first frame), as JPEG or as PNG with transparency", () => {
    expect(imagePlan("image/gif", MAX_GIF_BYTES + 1, false)).toEqual({ keep: false, type: "image/jpeg" });
    expect(imagePlan("image/gif", MAX_GIF_BYTES + 1, true)).toEqual({ keep: false, type: "image/png" });
  });

  it("keeps PNGs and transparent images as PNG, everything else JPEG", () => {
    expect(imagePlan("image/png", 1, false)).toEqual({ keep: false, type: "image/png" });
    expect(imagePlan("image/webp", 1, true)).toEqual({ keep: false, type: "image/png" });
    expect(imagePlan("image/heic", 1, false)).toEqual({ keep: false, type: "image/jpeg" });
  });
});

describe("renameForType", () => {
  it.each([
    ["IMG_1.HEIC", "image/jpeg", "IMG_1.jpg"],
    ["photo.jpeg", "image/jpeg", "photo.jpeg"],
    ["photo.jpg", "image/jpeg", "photo.jpg"],
    ["shot.png", "image/png", "shot.png"],
    ["anim.gif", "image/png", "anim.png"],
    ["noext", "image/webp", "noext.webp"],
    [".hidden", "image/png", ".hidden.png"],
    ["doc.pdf", "application/pdf", "doc.pdf"],
  ])("%j as %s → %j", (name, type, expected) => {
    expect(renameForType(name, type)).toBe(expected);
  });
});

describe("photoName", () => {
  const at = new Date(2026, 0, 5, 9, 7, 3);

  it("stamps the local date and time", () => {
    expect(photoName(at, 0)).toBe("photo-20260105-090703.jpg");
  });

  it("numbers the 2nd, 3rd … of one pick", () => {
    expect(photoName(at, 1)).toBe("photo-20260105-090703-2.jpg");
    expect(photoName(at, 2, "image/png")).toBe("photo-20260105-090703-3.png");
  });

  it("uses .jpg for a type without an extension of its own", () => {
    expect(photoName(at, 0, "image/heic")).toBe("photo-20260105-090703.jpg");
  });
});

describe("isPlaceholderName", () => {
  it.each(["", "image.png", "IMAGE.JPG", "image.jpeg", "image.gif", "image.webp", "image.bmp", "image.tif", "image.tiff", "image.heic"])(
    "%j is a clipboard placeholder",
    (name) => {
      expect(isPlaceholderName(name)).toBe(true);
    },
  );

  it.each(["image.svg", "my-image.png", "image.png.txt", "screenshot.png"])("%j is a real name", (name) => {
    expect(isPlaceholderName(name)).toBe(false);
  });
});

describe("formatSize", () => {
  it.each([
    [0, "0 B"],
    [-5, "0 B"],
    [12, "12 B"],
    [1023, "1,023 B"],
    [1024, "1 KB"],
    [1536, "1.5 KB"],
    [10 * 1024 - 1, "10 KB"],
    [840 * 1024, "840 KB"],
    [1.2 * MB, "1.2 MB"],
    [20 * MB, "20 MB"],
    [3 * 1024 * MB, "3 GB"],
    [2048 * 1024 * MB, "2,048 GB"],
  ])("%d bytes → %j", (bytes, text) => {
    expect(formatSize(bytes, "en")).toBe(text);
  });

  it("uses the language's number format", () => {
    expect(formatSize(1.5 * MB, "de")).toBe("1,5 MB");
    expect(formatSize(1.5 * MB, "fr")).toBe("1,5 MB");
  });
});

describe("fileDetail", () => {
  it("adds the extension in capitals, or just the size", () => {
    expect(fileDetail("report.pdf", 1.2 * MB, "en")).toBe("1.2 MB · PDF");
    expect(fileDetail("Makefile", 300, "en")).toBe("300 B");
  });
});

describe("middleTruncate", () => {
  it("keeps short names", () => {
    expect(middleTruncate("short.pdf", 20)).toBe("short.pdf");
    expect(middleTruncate("exactly-ten", 11)).toBe("exactly-ten");
  });

  it("keeps the end in sight and the result within the limit", () => {
    const out = middleTruncate("a-very-long-file-name-for-the-quarterly-report.pdf", 24);
    expect(out).toBe("a-very-long-file…ort.pdf");
    expect(Array.from(out)).toHaveLength(24);
    expect(out.endsWith(".pdf")).toBe(true);
  });

  it("counts characters, not UTF-16 units", () => {
    const out = middleTruncate("📷".repeat(30), 10);
    expect(Array.from(out)).toHaveLength(10);
    expect(out).toContain("…");
  });

  it("keeps at least four trailing characters for tiny limits", () => {
    expect(middleTruncate("abcdefghijkl.txt", 6)).toBe("a….txt");
  });
});

describe("gridRows", () => {
  it.each([
    [0, []],
    [1, [[0]]],
    [2, [[0, 1]]],
    [3, [[0, 1], [2]]],
    [4, [[0, 1], [2, 3]]],
    [5, [[0, 1], [2, 3], [4]]],
  ])("%d items", (count, rows) => {
    expect(gridRows(count)).toEqual(rows);
  });
});

describe("singleImageBox", () => {
  it("is square when the size is unknown", () => {
    expect(singleImageBox(undefined, undefined, 320, 400)).toEqual({ width: 320, height: 320 });
    expect(singleImageBox(100, 0, 320, 400)).toEqual({ width: 320, height: 320 });
  });

  it("fills the width for a wide image", () => {
    expect(singleImageBox(1600, 900, 320, 400)).toEqual({ width: 320, height: 180 });
  });

  it("caps the height of a tall image and narrows it", () => {
    expect(singleImageBox(900, 1600, 320, 400)).toEqual({ width: 225, height: 400 });
  });

  it("never goes narrower than the minimum (a very tall image is letterboxed)", () => {
    expect(singleImageBox(100, 5000, 320, 400)).toEqual({ width: 120, height: 400 });
    expect(singleImageBox(100, 5000, 320, 400, 60)).toEqual({ width: 60, height: 400 });
  });
});

describe("admit", () => {
  const file = (size: number) => ({ size });

  it("accepts files up to the limits", () => {
    expect(admit([file(1), file(MAX_FILE_BYTES)], 0)).toEqual({ accepted: [0, 1], tooMany: false, tooBig: false });
  });

  it("refuses files over 20 MB but keeps the rest", () => {
    expect(admit([file(MAX_FILE_BYTES + 1), file(5)], 0)).toEqual({ accepted: [1], tooMany: false, tooBig: true });
  });

  it("stops at ten attachments, counting those already in the strip", () => {
    const files = Array.from({ length: 4 }, () => file(1));
    expect(admit(files, MAX_ATTACHMENTS - 2)).toEqual({ accepted: [0, 1], tooMany: true, tooBig: false });
    expect(admit([file(1)], MAX_ATTACHMENTS)).toEqual({ accepted: [], tooMany: true, tooBig: false });
  });

  it("reports both problems at once", () => {
    expect(admit([file(MAX_FILE_BYTES * 2), file(1), file(1)], MAX_ATTACHMENTS - 1)).toEqual({
      accepted: [1],
      tooMany: true,
      tooBig: true,
    });
  });

  it("is empty for no files", () => {
    expect(admit([], 0)).toEqual({ accepted: [], tooMany: false, tooBig: false });
  });
});

describe("withLocalCopies", () => {
  const view = (url: string | null, thumbUrl: string | null): AttachmentView => ({
    name: "a.png",
    mimeType: "image/png",
    size: 1,
    kind: "image",
    url,
    thumbUrl,
  });

  it("swaps in the page's local copies while the relay still has the upload", () => {
    const out = withLocalCopies([view("https://relay/a", "https://relay/t")], [view("blob:a", "blob:t")]);
    expect(out[0]).toMatchObject({ url: "blob:a", thumbUrl: "blob:t" });
  });

  it("keeps the relay's URL where the local copy has none", () => {
    const out = withLocalCopies([view("https://relay/a", "https://relay/t")], [view(null, null)]);
    expect(out[0]).toMatchObject({ url: "https://relay/a", thumbUrl: "https://relay/t" });
  });

  it("shows a gone upload as gone, even with a local copy", () => {
    const out = withLocalCopies([view(null, null)], [view("blob:a", "blob:t")]);
    expect(out[0]).toMatchObject({ url: null, thumbUrl: null });
  });

  it("returns the relay's views unchanged without local copies or when the counts differ", () => {
    const views = [view("https://relay/a", null)];
    expect(withLocalCopies(views, undefined)).toBe(views);
    expect(withLocalCopies(views, [])).toBe(views);
    expect(withLocalCopies(views, [view("blob:a", null), view("blob:b", null)])).toBe(views);
  });
});
