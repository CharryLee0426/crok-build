// The composer's attachments as ACP prompt blocks: PromptAttachments.swift's limits and wire shape.
import type { JsonObject } from "./acp-client";
import { newId, type MessageAttachment } from "./transcript";

export const ATTACHMENT_LIMIT = 20;
export const MAXIMUM_IMAGE_SIDE = 2048;
export const MAXIMUM_IMAGE_BYTES = 3_500_000;
export const THUMBNAIL_SIDE = 320;

export type PromptAttachmentKind = "image" | "file" | "folder";

export interface PromptAttachment {
  id: string;
  kind: PromptAttachmentKind;
  name: string;
  /** The file or folder on disk; an image pasted from the clipboard has none. */
  path?: string;
  byteCount?: number;
  /** An image's encoded bytes, base64, once prepared. */
  data?: string;
  mimeType?: string;
  /** A small preview, as a data URL. */
  thumbnail?: string;
  pixelWidth?: number;
  pixelHeight?: number;
  failure?: string;
}

const MIME: Record<string, string> = {
  png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", bmp: "image/bmp",
  svg: "image/svg+xml", heic: "image/heic", txt: "text/plain", md: "text/markdown", json: "application/json",
  ts: "text/typescript", tsx: "text/typescript", js: "text/javascript", jsx: "text/javascript", mjs: "text/javascript",
  py: "text/x-python", rs: "text/x-rust", go: "text/x-go", swift: "text/x-swift", kt: "text/x-kotlin", java: "text/x-java",
  c: "text/x-c", h: "text/x-c", cpp: "text/x-c++", cs: "text/x-csharp", html: "text/html", css: "text/css",
  csv: "text/csv", xml: "application/xml", yaml: "application/yaml", yml: "application/yaml", toml: "application/toml",
  pdf: "application/pdf", zip: "application/zip", sh: "application/x-sh", ps1: "text/plain", sql: "application/sql",
};

export function mimeTypeFor(name: string): string | undefined {
  const dot = name.lastIndexOf(".");
  if (dot < 0) return undefined;
  return MIME[name.slice(dot + 1).toLowerCase()];
}

export const IMAGE_EXTENSIONS = new Set(["png", "jpg", "jpeg", "gif", "webp", "bmp", "heic", "tif", "tiff"]);
export function isImagePath(path: string): boolean {
  const dot = path.lastIndexOf(".");
  return dot >= 0 && IMAGE_EXTENSIONS.has(path.slice(dot + 1).toLowerCase());
}

/** A `file:` URL for a Windows or POSIX path, as the harness's `resource_link` expects. */
export function fileURL(path: string): string {
  let normalized = path.replace(/\\/g, "/");
  if (normalized.startsWith("//")) {
    // UNC: \\server\share\x → file://server/share/x
    return "file:" + encodeURI(normalized).replace(/#/g, "%23").replace(/\?/g, "%3F");
  }
  if (/^[A-Za-z]:/.test(normalized)) normalized = "/" + normalized;
  return "file://" + encodeURI(normalized).replace(/#/g, "%23").replace(/\?/g, "%3F");
}

export function baseName(path: string): string {
  const trimmed = path.replace(/[\\/]+$/, "");
  const index = Math.max(trimmed.lastIndexOf("/"), trimmed.lastIndexOf("\\"));
  return index >= 0 ? trimmed.slice(index + 1) : trimmed;
}

/** The ACP content block for an attachment; nil for an image not yet prepared. */
export function promptBlock(attachment: PromptAttachment): JsonObject | null {
  if (attachment.kind === "image") {
    if (!attachment.data || !attachment.mimeType) return null;
    return { type: "image", data: attachment.data, mimeType: attachment.mimeType };
  }
  if (!attachment.path) return null;
  const block: JsonObject = { type: "resource_link", uri: fileURL(attachment.path), name: attachment.name };
  if (attachment.kind === "file") {
    if (attachment.byteCount != null) block.size = attachment.byteCount;
    const mime = mimeTypeFor(attachment.path);
    if (mime) block.mimeType = mime;
  }
  // Without `_meta` the harness also puts `@path` in the prompt; a folder has nothing to read that way.
  if (attachment.kind === "folder") block._meta = { "x.ai/kind": "directory" };
  return block;
}

/** The prompt: the text block first, then each attachment's block. */
export function promptBlocks(text: string, attachments: PromptAttachment[]): JsonObject[] {
  const blocks: JsonObject[] = [];
  if (text.length > 0) blocks.push({ type: "text", text });
  for (const attachment of attachments) {
    const block = promptBlock(attachment);
    if (block) blocks.push(block);
  }
  return blocks;
}

/** How a sent attachment is kept with the user's message. */
export function messageAttachment(attachment: PromptAttachment): MessageAttachment {
  return {
    id: attachment.id || newId(), kind: attachment.kind, name: attachment.name, path: attachment.path,
    thumbnail: attachment.thumbnail, data: attachment.kind === "image" ? attachment.data : undefined,
    mimeType: attachment.mimeType, pixelWidth: attachment.pixelWidth, pixelHeight: attachment.pixelHeight,
  };
}

/** Adds attachments up to the limit; returns the list and how many were refused. */
export function addAttachments(current: PromptAttachment[], added: PromptAttachment[]): { list: PromptAttachment[]; refused: number } {
  const known = new Set(current.map((a) => a.path).filter(Boolean));
  // A file dropped twice at once is attached once, as the Mac adds them one at a time.
  const fresh = added.filter((a) => !a.path || (!known.has(a.path) && !!known.add(a.path)));
  const room = Math.max(0, ATTACHMENT_LIMIT - current.length);
  return { list: [...current, ...fresh.slice(0, room)], refused: Math.max(0, fresh.length - room) };
}

/** The size an image is scaled to before sending: its longer side at most MAXIMUM_IMAGE_SIDE. */
export function scaledSize(width: number, height: number, maxSide = MAXIMUM_IMAGE_SIDE): { width: number; height: number } {
  const longer = Math.max(width, height);
  if (longer <= maxSide || longer <= 0) return { width, height };
  const scale = maxSide / longer;
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(1)} GB`;
}
