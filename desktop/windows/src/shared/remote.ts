// Sessions on the person's other computers and the remote-control bridge, as the harness reports them
// (`x.ai/remote/sessions`, `x.ai/remote/status`, `x.ai/remote/prompt`): the macOS RemoteSessions.swift
// and RemoteControl.swift data types, as pure functions.
import { REMOTE_SESSION_PREFIX, isRemoteSession } from "./state";
import type { MessageAttachment } from "./transcript";
import { newId } from "./transcript";
import type { TokenCounts } from "./tokens";

type Raw = Record<string, unknown>;
const isObject = (v: unknown): v is Raw => !!v && typeof v === "object" && !Array.isArray(v);
/** A non-empty trimmed string, else undefined (RemoteAccount.text). */
export function text(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed ? trimmed : undefined;
}
const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const baseName = (path: string) => path.split(/[\\/]/).filter(Boolean).pop() ?? path;

export interface RemoteSessionUsage { inputTokens: number; outputTokens: number; cachedTokens: number; tokensPerSecond?: number }

export function parseRemoteUsage(json: Raw): RemoteSessionUsage {
  const rate = json.outputTokensPerSecond;
  return {
    inputTokens: num(json.inputTokens), outputTokens: num(json.outputTokens), cachedTokens: num(json.cachedTokens),
    ...(typeof rate === "number" && Number.isFinite(rate) && rate > 0 ? { tokensPerSecond: rate } : {}),
  };
}

/** The harness's buckets: `input` is the uncached part of the prompt. */
export function remoteUsageCounts(usage: RemoteSessionUsage): TokenCounts {
  return { input: Math.max(0, usage.inputTokens - usage.cachedTokens), output: usage.outputTokens, cacheRead: usage.cachedTokens, cacheCreation: 0 };
}

export interface RemoteActivity {
  status: string;
  /** This session has a live host process. It may still be idle. */
  running: boolean;
  lastActivityAt: number;
  pendingKind?: string;
  unread?: boolean;
  starting?: boolean;
}

function activity(json: Raw): RemoteActivity {
  return {
    status: typeof json.status === "string" ? json.status : "idle", running: json.running === true,
    lastActivityAt: num(json.lastActivityAt), pendingKind: text(json.pendingKind),
    unread: num(json.unread) > 0, starting: json.starting === true,
  };
}

export interface RemoteSessionEntry extends RemoteActivity {
  /** `relay:<id>`, the session id a task opens it by. */
  sessionID: string;
  title: string;
  cwd: string;
  model?: string;
  preview?: string;
  gitBranch?: string;
  usage?: RemoteSessionUsage;
}

export const isWorking = (entry: RemoteActivity) => entry.running && entry.status === "running";
export const needsInput = (entry: RemoteActivity) => entry.running && entry.status === "waiting";

export function parseRemoteSession(json: Raw): RemoteSessionEntry | null {
  const sessionID = text(json.sessionId);
  if (!sessionID || !sessionID.startsWith(REMOTE_SESSION_PREFIX)) return null;
  const cwd = typeof json.cwd === "string" ? json.cwd : "";
  return {
    sessionID, cwd, title: text(json.title) ?? baseName(cwd), ...activity(json),
    model: text(json.model), preview: text(json.preview), gitBranch: text(json.gitBranch),
    usage: isObject(json.usage) ? parseRemoteUsage(json.usage) : undefined,
  };
}

export interface RemoteProjectGroup { key: string; name: string; path: string; sessions: RemoteSessionEntry[] }
export interface RemoteComputer { deviceID: string; name: string; online: boolean; projects: RemoteProjectGroup[] }

export const computerSessions = (computer: RemoteComputer): RemoteSessionEntry[] => computer.projects.flatMap((p) => p.sessions);

/** `x.ai/remote/sessions`'s `computers`. */
export function parseRemoteComputers(payload: Raw): RemoteComputer[] {
  const out: RemoteComputer[] = [];
  for (const computer of Array.isArray(payload.computers) ? payload.computers.filter(isObject) : []) {
    const deviceID = text(computer.deviceId);
    if (!deviceID) continue;
    const projects = (Array.isArray(computer.projects) ? computer.projects.filter(isObject) : []).map((project) => ({
      key: typeof project.key === "string" ? project.key : newId(),
      name: typeof project.name === "string" ? project.name : "",
      path: typeof project.path === "string" ? project.path : "",
      sessions: (Array.isArray(project.sessions) ? project.sessions.filter(isObject) : []).map(parseRemoteSession).filter((s): s is RemoteSessionEntry => s !== null),
    }));
    out.push({ deviceID, name: text(computer.deviceName) ?? "", online: computer.online === true, projects });
  }
  return out;
}

/** One of this computer's sessions that another device started, as `x.ai/remote/sessions` lists it under `here`. */
export interface StartedHereSession extends RemoteActivity {
  sessionID: string; title: string; cwd: string; projectPath: string; from: string; relayID?: string;
}

export const startedHereIsWorking = (s: StartedHereSession) => isWorking(s) || needsInput(s);

/** `here.sessions`; null when the list has no `here` (an older crok). */
export function parseStartedHere(payload: Raw): StartedHereSession[] | null {
  if (!isObject(payload.here)) return null;
  const out: StartedHereSession[] = [];
  for (const json of Array.isArray(payload.here.sessions) ? payload.here.sessions.filter(isObject) : []) {
    const sessionID = text(json.sessionId);
    if (!sessionID || isRemoteSession(sessionID)) continue;
    const cwd = typeof json.cwd === "string" ? json.cwd : "";
    const projectPath = text(json.projectPath) ?? cwd;
    const relayID = text(json.relayId);
    out.push({
      sessionID, cwd, projectPath, title: text(json.title) ?? baseName(projectPath), ...activity(json),
      relayID: relayID && isRemoteSession(relayID) && relayID !== REMOTE_SESSION_PREFIX ? relayID : undefined,
      from: text(isObject(json.startedFrom) ? json.startedFrom.name : undefined) ?? "",
    });
  }
  return out;
}

export type BridgeState = "off" | "connecting" | "connected";
export interface RemoteBridgeStatus { state: BridgeState; account?: string; device?: string; server?: string }

export function parseBridgeStatus(params: Raw): RemoteBridgeStatus | null {
  const state = params.state;
  if (state !== "off" && state !== "connecting" && state !== "connected") return null;
  return { state, account: text(params.account), device: text(params.device), server: text(params.server) };
}

/** Every task's harness runs a bridge of its own; this computer is as linked as the best of them. */
export function combinedStatus(statuses: Iterable<RemoteBridgeStatus>): RemoteBridgeStatus | null {
  const rank: Record<BridgeState, number> = { off: 0, connecting: 1, connected: 2 };
  let best: RemoteBridgeStatus | null = null;
  for (const status of statuses) if (!best || rank[status.state] > rank[best.state]) best = status;
  return best;
}

/** The photos and files a remote prompt carried (`attachments`: `{name, kind, mimeType, url}`), by name. */
export function remoteAttachments(value: unknown): MessageAttachment[] {
  const out: MessageAttachment[] = [];
  for (const item of Array.isArray(value) ? value.filter(isObject) : []) {
    const name = text(item.name);
    if (!name) continue;
    out.push({ id: newId(), kind: item.kind === "image" ? "image" : "file", name, ...(typeof item.mimeType === "string" ? { mimeType: item.mimeType } : {}) });
  }
  return out;
}

/** Who sent a remote prompt: a browser is "Web". */
export function remoteSender(params: Raw): string {
  return text(params.fromKind) === "web" ? "Web" : text(params.from) ?? "";
}

/** Whether the viewer's announced prompt is the one a new task sent (the relay trims it). */
export const samePrompt = (a: string, b: string) => a.trim() === b.trim();

export const offlineMessage = (computer: string) => `${computer} is offline: start crok or Crok Desktop there.`;

// ---- `crok remote login|logout|status --json` (macOS RemoteCLIEvent) ----

export interface RemoteAccount { name?: string; email?: string }
export const accountTitle = (a: RemoteAccount | undefined) => a?.name ?? a?.email;

export type RemoteCLIEvent =
  | { event: "code"; userCode: string; page?: string; expiresAt?: number; server: string; deviceName: string }
  | { event: "signed_in"; account: RemoteAccount; deviceName: string; deviceID: string; server: string }
  | { event: "signed_out"; wasSignedIn: boolean; unlinked: boolean }
  | { event: "status"; signedIn: boolean; revoked: boolean; reachable: boolean; enabled: boolean; account?: RemoteAccount; deviceName?: string; server?: string }
  | { event: "error"; message: string };

/** Only a web address: a `file:` one must not make the app open local files. */
function webURL(value: unknown): string | undefined {
  const url = text(value);
  return url && /^https?:\/\//i.test(url) ? url : undefined;
}

function account(value: unknown): RemoteAccount {
  const object = isObject(value) ? value : {};
  return { name: text(object.name), email: text(object.email) };
}

export function parseRemoteCLIEvent(line: string): RemoteCLIEvent | null {
  let object: Raw;
  try { object = JSON.parse(line.trim()); } catch { return null; }
  if (!isObject(object) || typeof object.event !== "string") return null;
  const str = (k: string) => (typeof object[k] === "string" ? (object[k] as string) : "");
  switch (object.event) {
    case "code": {
      const userCode = text(object.userCode);
      if (!userCode) return null;
      return {
        event: "code", userCode, page: webURL(object.verificationUrlComplete) ?? webURL(object.verificationUrl),
        expiresAt: typeof object.expiresAt === "number" ? object.expiresAt : undefined, server: str("server"), deviceName: str("deviceName"),
      };
    }
    case "signed_in":
      return { event: "signed_in", account: account(object.account), deviceName: str("deviceName"), deviceID: str("deviceId"), server: str("server") };
    case "signed_out":
      return { event: "signed_out", wasSignedIn: object.wasSignedIn === true, unlinked: object.unlinked === true };
    case "status":
      return {
        event: "status", signedIn: object.signedIn === true, revoked: object.revoked === true, reachable: object.reachable !== false,
        enabled: object.enabled !== false, ...(isObject(object.account) ? { account: account(object.account) } : {}),
        ...(text(object.deviceName) ? { deviceName: text(object.deviceName) } : {}), ...(text(object.server) ? { server: text(object.server) } : {}),
      };
    case "error":
      return { event: "error", message: text(object.message) ?? "Sign-in did not finish." };
    default:
      return null;
  }
}
