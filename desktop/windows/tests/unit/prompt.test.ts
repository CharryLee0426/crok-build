// The composer's attachments as ACP prompt blocks (macOS PromptAttachments.swift,
// SidePanelAndAttachmentTests.testPromptBlocksCarryTextImagesFilesAndFolders and friends).
import { describe, expect, it } from "vitest";
import {
  addAttachments, ATTACHMENT_LIMIT, baseName, fileURL, formatBytes, isImagePath, MAXIMUM_IMAGE_BYTES, MAXIMUM_IMAGE_SIDE, messageAttachment,
  mimeTypeFor, promptBlock, promptBlocks, scaledSize, THUMBNAIL_SIDE, type PromptAttachment,
} from "@shared/prompt";

const image: PromptAttachment = { id: "i", kind: "image", name: "shot.png", data: "AQID", mimeType: "image/png", thumbnail: "data:image/png;base64,AA", pixelWidth: 4, pixelHeight: 3 };
const file: PromptAttachment = { id: "f", kind: "file", name: "main.swift", path: "/tmp/project/main.swift", byteCount: 12 };
const folder: PromptAttachment = { id: "d", kind: "folder", name: "Sources", path: "/tmp/project/Sources" };

describe("limits", () => {
  it("match the macOS model", () => {
    expect(ATTACHMENT_LIMIT).toBe(20);
    expect(MAXIMUM_IMAGE_SIDE).toBe(2048);
    expect(MAXIMUM_IMAGE_BYTES).toBe(3_500_000);
    expect(THUMBNAIL_SIDE).toBe(320);
  });
});

describe("promptBlocks", () => {
  it("carries the text first, then images as data and files and folders as links", () => {
    const blocks = promptBlocks("Look at these", [image, file, folder]);
    expect(blocks.map((b) => b.type)).toEqual(["text", "image", "resource_link", "resource_link"]);
    expect(blocks[0]).toEqual({ type: "text", text: "Look at these" });
    expect(blocks[1]).toEqual({ type: "image", data: "AQID", mimeType: "image/png" });
    expect(blocks[1].uri, "images travel as data, as the terminal sends them").toBeUndefined();
    expect(blocks[2]).toMatchObject({ uri: "file:///tmp/project/main.swift", name: "main.swift", size: 12 });
    expect(blocks[2]._meta, "a file link without _meta lets the harness inline small text files").toBeUndefined();
    expect(blocks[3]._meta).toEqual({ "x.ai/kind": "directory" });
    expect(blocks[3].size, "a folder has no size").toBeUndefined();
    expect(JSON.parse(JSON.stringify({ prompt: blocks })).prompt).toEqual(blocks);
  });

  it("sends no empty text block for an attachment-only prompt", () => {
    expect(promptBlocks("", [file]).map((b) => b.type)).toEqual(["resource_link"]);
    expect(promptBlocks("", [])).toEqual([]);
    expect(promptBlocks(" ", []), "whitespace is still the person's text").toEqual([{ type: "text", text: " " }]);
  });

  it("sends an image only once it is encoded, and a link only with a path", () => {
    expect(promptBlock({ id: "p", kind: "image", name: "pending.png" })).toBeNull();
    expect(promptBlock({ id: "p", kind: "image", name: "pending.png", data: "AA" }), "no type yet").toBeNull();
    expect(promptBlock({ id: "c", kind: "file", name: "clip.txt" })).toBeNull();
    expect(promptBlocks("x", [{ id: "p", kind: "image", name: "pending.png" }]).length).toBe(1);
  });

  it("names a file's type when it is known and leaves size out when it is not", () => {
    expect(promptBlock({ id: "a", kind: "file", name: "a.md", path: "C:\\docs\\a.md" })).toEqual({
      type: "resource_link", uri: "file:///C:/docs/a.md", name: "a.md", mimeType: "text/markdown",
    });
    expect(promptBlock({ id: "b", kind: "file", name: "blob", path: "/x/blob", byteCount: 0 })).toEqual({ type: "resource_link", uri: "file:///x/blob", name: "blob", size: 0 });
  });
});

describe("fileURL", () => {
  it("makes file URLs for POSIX, drive and UNC paths", () => {
    expect(fileURL("/tmp/project/main.swift")).toBe("file:///tmp/project/main.swift");
    expect(fileURL("C:\\Users\\me\\a b.txt")).toBe("file:///C:/Users/me/a%20b.txt");
    expect(fileURL("c:/x")).toBe("file:///c:/x");
    expect(fileURL("\\\\server\\share\\dir\\x.txt")).toBe("file://server/share/dir/x.txt");
  });

  it("escapes characters a URL would misread", () => {
    expect(fileURL("/w/#1 ?q.txt")).toBe("file:///w/%231%20%3Fq.txt");
    expect(fileURL("/w/100%.txt")).toBe("file:///w/100%25.txt");
    expect(fileURL("/w/日本.md")).toBe("file:///w/%E6%97%A5%E6%9C%AC.md");
    expect(decodeURIComponent(new URL(fileURL("/w/#1 ?q.txt")).pathname)).toBe("/w/#1 ?q.txt");
  });
});

describe("names and types", () => {
  it("finds a path's last component with either separator", () => {
    expect(baseName("/tmp/project/Sources/")).toBe("Sources");
    expect(baseName("C:\\Users\\me\\notes.txt")).toBe("notes.txt");
    expect(baseName("plain")).toBe("plain");
  });

  it("knows image paths and MIME types case-insensitively", () => {
    expect(isImagePath("/a/B.PNG")).toBe(true);
    expect(isImagePath("/a/photo.tiff")).toBe(true);
    expect(isImagePath("/a/vector.svg"), "SVG is attached as a file").toBe(false);
    expect(isImagePath("/a/README")).toBe(false);
    expect(mimeTypeFor("a.JPG")).toBe("image/jpeg");
    expect(mimeTypeFor("x.tsx")).toBe("text/typescript");
    expect(mimeTypeFor("Makefile")).toBeUndefined();
    expect(mimeTypeFor("archive.unknownext")).toBeUndefined();
  });
});

describe("addAttachments", () => {
  const make = (n: number) => Array.from({ length: n }, (_, i): PromptAttachment => ({ id: `f${i}`, kind: "file", name: `file-${i}.txt`, path: `/p/file-${i}.txt` }));

  it("does not attach a file twice, even when it is dropped twice at once", () => {
    const notes: PromptAttachment = { id: "n", kind: "file", name: "notes.txt", path: "/p/notes.txt" };
    const picture: PromptAttachment = { id: "i", kind: "image", name: "picture.png", path: "/p/picture.png" };
    const { list, refused } = addAttachments([], [notes, picture, folder, { ...notes, id: "n2" }]);
    expect(list.map((a) => a.kind)).toEqual(["file", "image", "folder"]);
    expect(refused).toBe(0);
    expect(addAttachments(list, [{ ...notes, id: "again" }]).list).toHaveLength(3);
  });

  it("keeps pasted images, which have no path, apart", () => {
    const pasted: PromptAttachment = { id: "a", kind: "image", name: "Pasted image.png", data: "AA", mimeType: "image/png" };
    expect(addAttachments([pasted], [{ ...pasted, id: "b" }]).list).toHaveLength(2);
  });

  it("is bounded and says how many were refused", () => {
    const { list, refused } = addAttachments([], make(ATTACHMENT_LIMIT + 1));
    expect(list).toHaveLength(ATTACHMENT_LIMIT);
    expect(refused).toBe(1);
    expect(addAttachments(list, make(3).map((a) => ({ ...a, path: a.path + ".new" }))).refused).toBe(3);
  });
});

describe("scaledSize", () => {
  it("leaves small images alone and scales the longer side to the maximum", () => {
    expect(scaledSize(64, 48)).toEqual({ width: 64, height: 48 });
    expect(scaledSize(2048, 10)).toEqual({ width: 2048, height: 10 });
    const scaled = scaledSize(4000, 2500);
    expect(Math.max(scaled.width, scaled.height)).toBe(MAXIMUM_IMAGE_SIDE);
    expect(scaled.width / scaled.height).toBeCloseTo(1.6, 2);
    expect(scaledSize(2500, 4000)).toEqual({ width: 1280, height: 2048 });
    expect(scaledSize(100_000, 1).height, "never below one pixel").toBe(1);
    expect(scaledSize(1000, 500, THUMBNAIL_SIDE)).toEqual({ width: 320, height: 160 });
    expect(scaledSize(0, 0)).toEqual({ width: 0, height: 0 });
  });
});

describe("messageAttachment", () => {
  it("keeps an image's bytes with the message, but not a file's", () => {
    expect(messageAttachment(image)).toMatchObject({ id: "i", kind: "image", name: "shot.png", data: "AQID", mimeType: "image/png", pixelWidth: 4, pixelHeight: 3 });
    const kept = messageAttachment({ ...file, data: "should-not-be-kept" });
    expect(kept.data).toBeUndefined();
    expect(kept.path).toBe("/tmp/project/main.swift");
    expect(messageAttachment({ ...folder, id: "" }).id, "an attachment without an id gets one").toMatch(/\S/);
  });
});

describe("formatBytes", () => {
  it("uses B, KB, MB and GB", () => {
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(1023)).toBe("1023 B");
    expect(formatBytes(1536)).toBe("1.5 KB");
    expect(formatBytes(20 * 1024)).toBe("20 KB");
    expect(formatBytes(3_500_000)).toBe("3.3 MB");
    expect(formatBytes(5 * 1024 ** 3)).toBe("5.0 GB");
  });
});
