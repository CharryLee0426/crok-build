/**
 * A task's transcript and how session updates change it: the macOS app's Message, MessageAttachment
 * and TranscriptReducer (Models.swift). Pure functions over plain data, so the reducer runs the same in
 * the app, in the unit tests and against recorded sessions.
 */
import {
  extractA2uiSurfaces,
  sameSurfacePayload,
  snapshotFromUpdate,
  surfacesFromRawOutput,
  type A2uiSurfaceSnapshot,
} from "./a2ui";
import { deviceCall, type DeviceCall } from "./device-call";

export type MessageKind = "user" | "assistant" | "thought" | "tool" | "system" | "a2ui";
export type AttachmentKind = "image" | "file" | "folder";
export type AttachmentOrigin = "tool" | "generated" | "reply";

export interface MessageAttachment {
  id: string;
  kind: AttachmentKind;
  name: string;
  path?: string;
  /** The image's bytes as base64 until the store saves them as a blob. */
  data?: string;
  /** The whole image's file name in the image store. */
  blob?: string;
  thumbnail?: string;
  mimeType?: string;
  pixelWidth?: number;
  pixelHeight?: number;
  origin?: AttachmentOrigin;
}

export interface A2uiCard extends A2uiSurfaceSnapshot {
  revision?: number;
}

export interface Message {
  id: string;
  kind: MessageKind;
  text: string;
  toolID?: string;
  status?: string;
  detail?: string;
  /** Milliseconds since the epoch when the message began streaming or was sent; unknown for replayed history. */
  createdAt?: number;
  attachments?: MessageAttachment[];
  device?: DeviceCall;
  /** A prompt sent from a phone or the web through remote control: who sent it. */
  remoteFrom?: string;
  /** Thumbs on a reply: 1 up, -1 down. */
  rating?: number;
  a2uiSurface?: A2uiCard;
  /** The tool call's kind (`execute`, `edit`, `read`, …) as the harness reported it. */
  toolKind?: string;
  rawInput?: unknown;
}

let counter = 0;
export function newId(): string {
  const random = globalThis.crypto?.randomUUID?.();
  if (random) return random;
  counter += 1;
  return `id-${Date.now().toString(36)}-${counter.toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function message(kind: MessageKind, text: string, extra: Partial<Message> = {}): Message {
  return { id: newId(), kind, text, ...extra };
}

/** The 0-based turn a reply at `index` belongs to: one less than the prompts that came with or before it. */
export function turnNumber(ofReplyAt: number, messages: readonly Message[]): number {
  if (ofReplyAt < 0 || ofReplyAt >= messages.length) return 0;
  let prompts = 0;
  for (let i = 0; i <= ofReplyAt; i++) if (messages[i].kind === "user") prompts += 1;
  return Math.max(0, prompts - 1);
}

type Block = Record<string, unknown>;
const isObject = (value: unknown): value is Block => Boolean(value) && typeof value === "object" && !Array.isArray(value);

export function textFrom(block: Block): string {
  if (typeof block.text === "string") return block.text;
  if (isObject(block.resource)) {
    const resource = block.resource;
    if (typeof resource.text === "string") return resource.text;
    if (typeof resource.uri === "string") return resource.uri;
    return "";
  }
  if (block.type === "image") return "[Image]";
  return "";
}

/** A `file://` URI as a local path (Windows drive paths included); undefined for anything else. */
export function fileUriPath(uri: string | undefined): string | undefined {
  if (!uri || !uri.toLowerCase().startsWith("file:")) return undefined;
  try {
    const url = new URL(uri);
    let path = decodeURIComponent(url.pathname);
    if (/^\/[A-Za-z]:/.test(path)) path = path.slice(1).replaceAll("/", "\\");
    else if (url.host) path = `\\\\${url.host}${path.replaceAll("/", "\\")}`;
    return path;
  } catch {
    return undefined;
  }
}

function baseName(path: string): string {
  const parts = path.split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] ?? path;
}

/** An ACP image block as a transcript image; one with neither bytes nor a file is dropped. */
export function imageFrom(block: Block, fallbackName = "Image", origin?: AttachmentOrigin): MessageAttachment | null {
  if (block.type !== "image") return null;
  const uri = typeof block.uri === "string" ? block.uri : undefined;
  const path = fileUriPath(uri);
  const fromUri = uri ? baseName(path ?? uri.replace(/[?#].*$/, "")) : "";
  const name = fromUri && fromUri !== "/" ? fromUri : fallbackName;
  const mimeType = typeof block.mimeType === "string" ? block.mimeType : undefined;
  const data = typeof block.data === "string" ? block.data.replace(/\s+/g, "") : "";
  if (data) return { id: newId(), kind: "image", name, path, data, mimeType, origin };
  if (!path) return null;
  return { id: newId(), kind: "image", name, path, mimeType, origin };
}

/** An image a media tool saved (`rawOutput` `{"type": "ImageGen", "path": …}`), shown from its file. */
export function generatedImage(rawOutput: unknown): MessageAttachment | null {
  if (!isObject(rawOutput) || !["ImageGen", "ImageEdit"].includes(String(rawOutput.type)) || typeof rawOutput.path !== "string") return null;
  const path = rawOutput.path;
  if (!(path.startsWith("/") || /^[A-Za-z]:[\\/]/.test(path) || path.startsWith("\\\\"))) return null;
  const name = typeof rawOutput.filename === "string" && rawOutput.filename ? rawOutput.filename : baseName(path);
  return { id: newId(), kind: "image", name, path, origin: "generated" };
}

/** An image or resource link in a prompt, as the transcript shows it. */
export function attachmentFrom(block: Block): MessageAttachment | null {
  if (block.type === "image") return imageFrom(block);
  if (block.type !== "resource_link" || typeof block.uri !== "string") return null;
  const uri = block.uri;
  const path = fileUriPath(uri);
  const isFolder = isObject(block._meta) && block._meta["x.ai/kind"] === "directory";
  return {
    id: newId(),
    kind: isFolder ? "folder" : "file",
    name: typeof block.name === "string" ? block.name : baseName(path ?? uri),
    path: path ?? uri,
  };
}

/** The images a tool call's update shows: image content and the file a media tool saved. */
export function toolImages(contents: Block[], rawOutput: unknown): MessageAttachment[] | undefined {
  const blocks = contents.map((c) => c.content).filter(isObject).filter((b) => b.type === "image");
  const images = blocks
    .map((block, index) => imageFrom(block, blocks.length === 1 ? "Image" : `Image ${index + 1}`, "tool"))
    .filter((a): a is MessageAttachment => a !== null);
  const generated = generatedImage(rawOutput);
  if (generated && !images.some((i) => i.path === generated.path)) images.push(generated);
  return images.length ? images : undefined;
}

/** Inserts or updates an inline A2UI card, keyed by `toolID = "a2ui:<surfaceId>"`. Returns its index. */
export function upsertA2uiSurface(surface: A2uiSurfaceSnapshot, messages: Message[], date?: number): number {
  const key = `a2ui:${surface.surfaceId}`;
  for (let index = messages.length - 1; index >= 0; index--) {
    const existing = messages[index];
    if (existing.kind !== "a2ui" || existing.toolID !== key) continue;
    let next: A2uiCard = { ...surface };
    if (existing.a2uiSurface) {
      if (sameSurfacePayload(existing.a2uiSurface, surface)) return index;
      next = { ...surface, revision: Math.max((surface as A2uiCard).revision ?? 0, (existing.a2uiSurface.revision ?? 0) + 1) };
    }
    messages[index] = { ...existing, text: next.title ?? next.surfaceId, status: next.deleted ? "deleted" : "active", a2uiSurface: next };
    return index;
  }
  messages.push({
    id: newId(),
    kind: "a2ui",
    text: surface.title ?? surface.surfaceId,
    toolID: key,
    status: surface.deleted ? "deleted" : "active",
    createdAt: date,
    a2uiSurface: { ...surface },
  });
  return messages.length - 1;
}

/** How far back a `tool_call` looks for a call it repeats before adding a new one. */
export const NEW_CALL_LOOKBACK = 256;

/**
 * Applies a session update to a transcript, in place. Returns the index of the first message it
 * changed or added, so a view need not look at every message to find it; null when nothing changed.
 */
export function applyUpdate(update: Block, messages: Message[], date?: number): number | null {
  const kind = typeof update.sessionUpdate === "string" ? update.sessionUpdate : "";
  switch (kind) {
    case "agent_message_chunk":
    case "agent_thought_chunk":
    case "user_message_chunk": {
      const role: MessageKind = kind === "agent_message_chunk" ? "assistant" : kind === "agent_thought_chunk" ? "thought" : "user";
      const block = isObject(update.content) ? update.content : {};
      const attachment = role === "user" ? attachmentFrom(block) : role === "assistant" ? imageFrom(block, "Image", "reply") : null;
      const last = messages[messages.length - 1];
      if (attachment) {
        if (last?.kind === role) messages[messages.length - 1] = { ...last, attachments: [...(last.attachments ?? []), attachment] };
        else messages.push({ id: newId(), kind: role, text: "", createdAt: date, attachments: [attachment] });
        return messages.length - 1;
      }
      const content = textFrom(block);
      if (!content) return null;
      let target: number;
      if (last?.kind === role) {
        messages[messages.length - 1] = { ...last, text: last.text + content };
        target = messages.length - 1;
      } else {
        const meta = isObject(update._meta) ? update._meta : undefined;
        const from = typeof meta?.["x.ai/remoteFrom"] === "string" ? (meta["x.ai/remoteFrom"] as string) : undefined;
        messages.push({ id: newId(), kind: role, text: content, createdAt: date, ...(from !== undefined ? { remoteFrom: from } : {}) });
        target = messages.length - 1;
      }
      let earliest = target;
      if (role === "assistant" && content.includes("```")) {
        for (const surface of extractA2uiSurfaces(messages[target].text)) {
          const key = `a2ui:${surface.surfaceId}`;
          if (!messages.some((m) => m.kind === "a2ui" && m.toolID === key)) {
            earliest = Math.min(earliest, upsertA2uiSurface(surface, messages, date));
          }
        }
      }
      return earliest;
    }
    case "a2ui_surface": {
      const surface = snapshotFromUpdate(update);
      return surface ? upsertA2uiSurface(surface, messages, date) : null;
    }
    case "tool_call":
    case "tool_call_update": {
      const id = typeof update.toolCallId === "string" ? update.toolCallId : null;
      if (!id) return null;
      const contents = (Array.isArray(update.content) ? update.content : []).filter(isObject);
      const detail = contents
        .map((item) => {
          if (item.type === "diff") return `${typeof item.path === "string" ? item.path : "File"}\n${typeof item.newText === "string" ? item.newText : ""}`;
          if (isObject(item.content) && item.content.type !== "image") return textFrom(item.content);
          return null;
        })
        .filter((d): d is string => d !== null)
        .join("\n");
      const images = toolImages(contents, update.rawOutput);
      const device = deviceCall(update.rawInput);
      const surfaces = surfacesFromRawOutput(update.rawOutput);
      const from = kind === "tool_call" ? Math.max(0, messages.length - NEW_CALL_LOOKBACK) : 0;
      let toolIndex = -1;
      for (let index = messages.length - 1; index >= from; index--) {
        if (messages[index].toolID === id) {
          toolIndex = index;
          break;
        }
      }
      if (toolIndex >= 0) {
        const current = { ...messages[toolIndex] };
        if (typeof update.title === "string") current.text = update.title;
        if (device) current.device = device;
        if (typeof update.status === "string") current.status = update.status;
        if (typeof update.kind === "string") current.toolKind = update.kind;
        if (update.rawInput !== undefined) current.rawInput = update.rawInput;
        if (detail) current.detail = detail;
        if (images) {
          const sameBlobs = JSON.stringify(images.map((i) => i.data?.length ?? i.blob)) === JSON.stringify(current.attachments?.map((i) => i.data?.length ?? i.blob));
          const samePaths = JSON.stringify(images.map((i) => i.path)) === JSON.stringify(current.attachments?.map((i) => i.path));
          if (!sameBlobs || !samePaths) current.attachments = images;
        }
        messages[toolIndex] = current;
      } else {
        messages.push({
          id: newId(),
          kind: "tool",
          text: typeof update.title === "string" ? update.title : "Tool call",
          toolID: id,
          status: typeof update.status === "string" ? update.status : "pending",
          detail,
          createdAt: date,
          ...(images ? { attachments: images } : {}),
          ...(device ? { device } : {}),
          ...(typeof update.kind === "string" ? { toolKind: update.kind } : {}),
          ...(update.rawInput !== undefined ? { rawInput: update.rawInput } : {}),
        });
        toolIndex = messages.length - 1;
      }
      let earliest = toolIndex;
      for (const surface of surfaces) earliest = Math.min(earliest, upsertA2uiSurface(surface, messages, date));
      return earliest;
    }
    default:
      return null;
  }
}

/** Applies many updates; returns the first index any of them changed (Infinity when none did). */
export function applyUpdates(updates: Block[], messages: Message[], date?: number): number {
  let first = Number.POSITIVE_INFINITY;
  for (const update of updates) {
    const index = applyUpdate(update, messages, date);
    if (index !== null) first = Math.min(first, index);
  }
  return first;
}

/** Whether two transcripts show the same thing, ignoring ids and times, which a replay assigns afresh. */
export function sameContent(lhs: readonly Message[], rhs: readonly Message[]): boolean {
  if (lhs.length !== rhs.length) return false;
  for (let i = 0; i < lhs.length; i++) {
    const a = lhs[i];
    const b = rhs[i];
    if (a.kind !== b.kind || a.status !== b.status || a.toolID !== b.toolID || a.text !== b.text || (a.detail ?? null) !== (b.detail ?? null)) return false;
    if ((a.attachments?.length ?? -1) !== (b.attachments?.length ?? -1)) return false;
    if (a.a2uiSurface || b.a2uiSurface) {
      if (!a.a2uiSurface || !b.a2uiSurface || !sameSurfacePayload(a.a2uiSurface, b.a2uiSurface)) return false;
    }
  }
  return true;
}

/** A tool call's status in the interface language. */
export function statusKey(status: string | undefined): { key: string; en: string } {
  switch (status ?? "pending") {
    case "pending":
      return { key: "tool_status_pending", en: "pending" };
    case "in_progress":
      return { key: "tool_status_in_progress", en: "in progress" };
    case "completed":
      return { key: "tool_status_completed", en: "completed" };
    case "failed":
      return { key: "tool_status_failed", en: "failed" };
    default:
      return { key: "", en: (status ?? "").replaceAll("_", " ") };
  }
}
