/// <reference types="vite/client" />
/**
 * Shared harness for the Convex suites: an in-memory backend (convex-test) loaded with the relay's functions, a fixed
 * clock, the deployment's environment (site URL, a fresh device-JWT key pair, web URL), and the actors the real
 * clients are: a person signed in on the web (a Clerk identity), and computers and phones linked through the device
 * sign-in, calling with the identity their own device JWT carries.
 */
import { convexTest } from "convex-test";
import { afterEach, beforeEach, vi } from "vitest";
import { api } from "../../convex/_generated/api";
import type { Doc, Id } from "../../convex/_generated/dataModel";
import schema from "../../convex/schema";

/** The function modules, as `convex deploy` bundles them (`_generated` included, `auth.config.ts` left out). */
export const modules = import.meta.glob([
  "../../convex/**/*.ts",
  "../../convex/_generated/*.js",
  "!../../convex/**/*.*.*",
]);

/** The deployment's `.convex.site` URL: device JWTs are issued by it, and identities from it are devices. */
export const SITE_URL = "https://relay-test.convex.site";
/** Any other issuer stands for Clerk, the web app's sign-in. */
export const CLERK_ISSUER = "https://clerk.relay-test.dev";
export const WEB_URL = "https://crok.example";
/** The suites' "now": 2026-06-01 12:00 UTC. */
export const T0 = Date.UTC(2026, 5, 1, 12, 0, 0);

/** What a current crok announces in `bridge:connect`. */
export const CURRENT_FEATURES = ["create", "config", "git", "setup", "catalog", "attachments"];

export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

export function newTest() {
  return convexTest(schema, modules);
}

export type TestConvex = ReturnType<typeof newTest>;
export type Actor = ReturnType<TestConvex["withIdentity"]>;

export type DeviceKeys = {
  kid: string;
  /** PKCS#8 PEM with real newlines. */
  pem: string;
  /** The same with newlines escaped as `\n`, as `npm run keys` writes it into the Convex environment. */
  pemEscaped: string;
  jwks: string;
  publicKey: CryptoKey;
};

let keys: Promise<DeviceKeys> | undefined;

function base64(bytes: ArrayBuffer): string {
  let binary = "";
  for (const byte of new Uint8Array(bytes)) binary += String.fromCharCode(byte);
  return btoa(binary);
}

async function makeKeys(): Promise<DeviceKeys> {
  const pair = (await crypto.subtle.generateKey(
    { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
    true,
    ["sign", "verify"],
  )) as CryptoKeyPair;
  const der = base64(await crypto.subtle.exportKey("pkcs8", pair.privateKey));
  const lines = der.match(/.{1,64}/g) ?? [];
  const pem = `-----BEGIN PRIVATE KEY-----\n${lines.join("\n")}\n-----END PRIVATE KEY-----`;
  const kid = "crok-test-key";
  const jwk = { ...(await crypto.subtle.exportKey("jwk", pair.publicKey)), kid, alg: "RS256", use: "sig" };
  return {
    kid,
    pem,
    pemEscaped: pem.replace(/\n/g, "\\n"),
    jwks: JSON.stringify({ keys: [jwk] }),
    publicKey: pair.publicKey,
  };
}

/** One RSA key pair per test file (generating one takes a moment). */
export function deviceKeys(): Promise<DeviceKeys> {
  keys ??= makeKeys();
  return keys;
}

/**
 * Fake timers at `now` and the deployment's environment for every test of the file. Scheduled functions then run
 * only when a test drains them (`drain`).
 */
export function useRelayEnv(now = T0) {
  beforeEach(async () => {
    const k = await deviceKeys();
    vi.useFakeTimers({ now });
    vi.stubEnv("CONVEX_SITE_URL", `${SITE_URL}/`);
    vi.stubEnv("DEVICE_JWT_PRIVATE_KEY", k.pemEscaped);
    vi.stubEnv("DEVICE_JWT_KID", k.kid);
    vi.stubEnv("DEVICE_JWKS", k.jwks);
    vi.stubEnv("CROK_WEB_URL", `${WEB_URL}/`);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });
}

/** Runs every scheduled function (and what they schedule) to the end. */
export async function drain(t: TestConvex) {
  await t.finishAllScheduledFunctions(() => vi.runAllTimers());
}

/** The `{code, message}` of the ConvexError `work` rejects with (fails the test when it resolves). */
export async function failure(work: Promise<unknown>): Promise<{ code: string; message: string }> {
  try {
    await work;
  } catch (error) {
    const data = (error as { data?: unknown }).data;
    if (data && typeof data === "object" && "code" in data) return data as { code: string; message: string };
    throw error;
  }
  throw new Error("expected the call to fail");
}

export function decodeJwt(token: string): {
  header: Record<string, unknown>;
  payload: { iss: string; sub: string; aud: string; iat: number; exp: number };
  signingInput: string;
  signature: Uint8Array;
} {
  const [header, payload, signature] = token.split(".");
  const text = (part: string) => atob(part.replace(/-/g, "+").replace(/_/g, "/"));
  const bytes = Uint8Array.from(text(signature), (c) => c.charCodeAt(0));
  return {
    header: JSON.parse(text(header)),
    payload: JSON.parse(text(payload)),
    signingInput: `${header}.${payload}`,
    signature: bytes,
  };
}

/** Whether a device JWT verifies against the test key pair. */
export async function verifyJwt(token: string): Promise<boolean> {
  const { publicKey } = await deviceKeys();
  const { signingInput, signature } = decodeJwt(token);
  return crypto.subtle.verify(
    "RSASSA-PKCS1-v1_5",
    publicKey,
    signature as BufferSource,
    new TextEncoder().encode(signingInput),
  );
}

export type Person = { as: Actor; userId: Id<"users">; subject: string };

/** A person signed in on the web with Clerk; stored the way the web app does it (`users:ensure`). */
export async function signIn(
  t: TestConvex,
  subject: string,
  profile: { name?: string; email?: string; pictureUrl?: string } = {},
): Promise<Person> {
  const as = t.withIdentity({
    issuer: CLERK_ISSUER,
    subject,
    name: profile.name ?? subject,
    email: profile.email ?? `${subject}@example.com`,
    ...(profile.pictureUrl ? { pictureUrl: profile.pictureUrl } : {}),
  });
  const { userId } = await as.mutation(api.users.ensure, {});
  return { as, userId, subject };
}

/** The identity Convex derives from a verified device JWT. */
export function deviceActor(t: TestConvex, accessToken: string): Actor {
  const { payload } = decodeJwt(accessToken);
  return t.withIdentity({ issuer: payload.iss, subject: payload.sub });
}

export type LinkedDevice = {
  as: Actor;
  deviceId: Id<"devices">;
  refreshToken: string;
  accessToken: string;
  userCode: string;
};

/** Links a computer or phone the way crok and the phone apps do: start, the person approves, poll. */
export async function linkDevice(
  t: TestConvex,
  person: Person,
  kind: "computer" | "phone",
  name: string,
): Promise<LinkedDevice> {
  const started = await t.mutation(api.deviceAuth.start, { kind, name, platform: "test OS", client: "crok test" });
  await person.as.mutation(api.deviceAuth.approve, { userCode: started.userCode });
  const tokens = await t.mutation(api.deviceAuth.poll, { deviceCode: started.deviceCode });
  if (tokens.status !== "approved") throw new Error(`not approved: ${tokens.status}`);
  return {
    as: deviceActor(t, tokens.accessToken),
    deviceId: tokens.deviceId,
    refreshToken: tokens.refreshToken,
    accessToken: tokens.accessToken,
    userCode: started.userCode,
  };
}

let instances = 0;

/** A crok process on `computer` (`bridge:connect`), by default a current one that can open sessions. */
export async function connect(
  computer: Actor,
  options: { instanceId?: string; app?: "tui" | "desktop" | "cli"; canAdopt?: boolean; features?: string[] } = {},
): Promise<Id<"hosts">> {
  const { hostId } = await computer.mutation(api.bridge.connect, {
    instanceId: options.instanceId ?? `instance-${++instances}`,
    app: options.app ?? "tui",
    appVersion: "crok 2.1.0",
    pid: 4242,
    canAdopt: options.canAdopt ?? true,
    features: options.features ?? CURRENT_FEATURES,
  });
  return hostId;
}

/** A session a crok runs, mirrored with `bridge:upsertSession`. */
export async function mirror(
  computer: Actor,
  hostId: Id<"hosts">,
  sessionId: string,
  fields: Partial<{
    title: string;
    cwd: string;
    model: string;
    effort: string;
    status: "idle" | "running" | "waiting" | "error";
    projectPath: string;
    lastActivityAt: number;
    createdAt: number;
  }> = {},
): Promise<Id<"sessions">> {
  const { sessionDocId } = await computer.mutation(api.bridge.upsertSession, {
    hostId,
    sessionId,
    fields: { title: "A session", cwd: "/work/app", status: "idle", ...fields },
  });
  return sessionDocId;
}

/** A transcript item as `bridge:pushEvents` takes it. */
export function event(
  key: string,
  kind: "user" | "assistant" | "thought" | "tool" | "system" | "error" | "a2ui",
  text: string,
  extra: Record<string, unknown> = {},
) {
  return { key, kind, text, at: Date.now(), ...extra };
}

/** Bytes in the relay's file storage, as a client's upload leaves them. */
export async function upload(t: TestConvex, bytes: string | Uint8Array, contentType?: string): Promise<Id<"_storage">> {
  const blob = new Blob([bytes as BlobPart], contentType ? { type: contentType } : {});
  return await t.run(async (ctx) => ctx.storage.store(blob));
}

export async function getDoc<
  T extends "sessions" | "devices" | "hosts" | "commands" | "users" | "deviceLogins" | "catalogSyncs",
>(t: TestConvex, id: Id<T>): Promise<Doc<T> | null> {
  return (await t.run(async (ctx) => ctx.db.get(id))) as Doc<T> | null;
}

/**
 * Some fields of a document, for `toEqual` (which, unlike `toMatchObject`, treats a field set to `undefined` as one
 * that is absent: Convex drops cleared fields).
 */
export function pick<T extends object, K extends keyof T>(doc: T | null | undefined, keys: K[]): Partial<Pick<T, K>> {
  const out: Partial<Pick<T, K>> = {};
  for (const key of keys) out[key] = doc?.[key];
  return out;
}

const WRITE_OPS = new Set(["1.0/insert", "1.0/shallowMerge", "1.0/replace", "1.0/remove"]);

/**
 * The database writes `work` makes, as `"<op> <table or id>"`, read from the syscalls convex-test serves: shows that
 * a function meant to write "only when something changed" leaves the database alone.
 */
export async function writesDuring(work: () => Promise<unknown>): Promise<string[]> {
  const convex = (globalThis as unknown as { Convex: object }).Convex;
  const descriptor = Object.getOwnPropertyDescriptor(convex, "asyncSyscall")!;
  const writes: string[] = [];
  Object.defineProperty(convex, "asyncSyscall", {
    configurable: true,
    get() {
      const inner = descriptor.get!.call(convex) as (op: string, args: string) => Promise<string>;
      return async (op: string, args: string) => {
        if (WRITE_OPS.has(op)) {
          const parsed = JSON.parse(args) as { table?: string; id?: string };
          writes.push(`${op.slice(4)} ${parsed.table ?? parsed.id}`);
        }
        return await inner(op, args);
      };
    },
  });
  try {
    await work();
  } finally {
    Object.defineProperty(convex, "asyncSyscall", descriptor);
  }
  return writes;
}
