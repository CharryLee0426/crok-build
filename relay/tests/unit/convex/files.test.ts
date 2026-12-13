/** convex/files.ts, the pure parts: the type and the name an upload is recorded with. */
import { describe, expect, test } from "vitest";
import { MAX_ATTACHMENTS, MAX_FILE_BYTES, cleanName, normalizeMime } from "../../../convex/files";

describe("normalizeMime", () => {
  test.each([
    ["image/png", "image/png"],
    ["IMAGE/PNG", "image/png"],
    ["image/jpg", "image/jpeg"],
    ["image/pjpeg", "image/jpeg"],
    ["IMAGE/JPG; charset=binary", "image/jpeg"],
    ["text/markdown; charset=utf-8", "text/markdown"],
    [
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ],
    ["image/svg+xml", "image/svg+xml"],
    [undefined, "application/octet-stream"],
    ["", "application/octet-stream"],
    ["not a type", "application/octet-stream"],
    ["text/", "application/octet-stream"],
    ["text/html<script>", "application/octet-stream"],
  ])("%j is %s", (input, output) => {
    expect(normalizeMime(input)).toBe(output);
  });
});

describe("cleanName", () => {
  test.each([
    ["photo.png", "photo.png"],
    ["/Users/ada/Desktop/photo.png", "photo.png"],
    ["C:\\Users\\ada\\notes.md", "notes.md"],
    ["  spaced name.txt  ", "spaced name.txt"],
    ["bell\u0007and\nnewline.txt", "bellandnewline.txt"],
    ["", "file"],
    [".", "file"],
    ["..", "file"],
    ["folder/", "file"],
    ["\u0000\u0001", "file"],
  ])("%j is %j", (input, output) => {
    expect(cleanName(input)).toBe(output);
  });

  test("a long name keeps its end (and so its extension), 200 characters", () => {
    const name = `${"a".repeat(300)}.png`;
    const clean = cleanName(name);
    expect(clean).toHaveLength(200);
    expect(clean.endsWith(".png")).toBe(true);
  });
});

test("limits", () => {
  expect(MAX_ATTACHMENTS).toBe(10);
  expect(MAX_FILE_BYTES).toBe(20 * 1024 * 1024);
});
