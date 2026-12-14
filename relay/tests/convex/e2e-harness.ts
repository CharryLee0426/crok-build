/**
 * Multi-actor harness for the backend end-to-end suites (`e2e-*.test.ts`): devices linked through the real device
 * flow, whose tokens pass the same gate a Convex deployment applies before a function sees the caller. convex-test
 * takes any identity it is given; `acceptToken` checks a device JWT the way `convex/auth.config.ts` tells Convex to
 * (issuer, audience, algorithm, expiry, and the signature against the key set the deployment's own
 * `/.well-known/jwks.json` route serves), so a token the relay mints but Convex would refuse fails here too.
 */
import { expect } from "vitest";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { decodeJwt } from "./helpers";
import type { Actor, Person, TestConvex } from "./helpers";

type DeviceProvider = { type: "customJwt"; applicationID: string; issuer: string; jwks: string; algorithm: string };

/** The device provider of `convex/auth.config.ts`, read with the environment the test set. */
async function deviceProvider(): Promise<DeviceProvider> {
  const config = (await import("../../convex/auth.config")).default as { providers: Record<string, unknown>[] };
  const provider = config.providers.find((p) => p.type === "customJwt");
  if (!provider) throw new Error("auth.config.ts has no device provider");
  return provider as unknown as DeviceProvider;
}

/** The identity Convex would give a caller presenting `token`, or an error saying why it would refuse it. */
export async function acceptToken(t: TestConvex, token: string): Promise<Actor> {
  const provider = await deviceProvider();
  const { header, payload, signingInput, signature } = decodeJwt(token);
  if (header.alg !== provider.algorithm) throw new Error(`token rejected: algorithm ${String(header.alg)}`);
  if (payload.iss !== provider.issuer) throw new Error(`token rejected: issuer ${payload.iss}`);
  if (payload.aud !== provider.applicationID) throw new Error(`token rejected: audience ${payload.aud}`);
  if (payload.exp * 1000 <= Date.now()) throw new Error("token rejected: expired");
  const jwksUrl = new URL(provider.jwks);
  if (jwksUrl.origin !== provider.issuer) throw new Error(`token rejected: key set at ${provider.jwks}`);
  const response = await t.fetch(jwksUrl.pathname, { method: "GET" });
  if (response.status !== 200) throw new Error(`token rejected: key set answered ${response.status}`);
  const { keys } = (await response.json()) as { keys: (JsonWebKey & { kid?: string })[] };
  const jwk = keys.find((key) => key.kid === header.kid);
  if (!jwk) throw new Error(`token rejected: no key ${String(header.kid)}`);
  const key = await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, [
    "verify",
  ]);
  const valid = await crypto.subtle.verify(
    "RSASSA-PKCS1-v1_5",
    key,
    signature as BufferSource,
    new TextEncoder().encode(signingInput),
  );
  if (!valid) throw new Error("token rejected: bad signature");
  return t.withIdentity({ issuer: payload.iss, subject: payload.sub });
}

/** A linked phone or computer: its tokens, and the identity its current access token gets. */
export class Device {
  as: Actor;
  constructor(
    private readonly t: TestConvex,
    readonly deviceId: Id<"devices">,
    public accessToken: string,
    readonly refreshToken: string,
    as: Actor,
  ) {
    this.as = as;
  }

  /** What the apps do when Convex asks for a fresh token: trade the refresh token for a new access token. */
  async refresh(): Promise<void> {
    const fresh = await this.t.mutation(api.deviceAuth.refresh, { refreshToken: this.refreshToken });
    expect(fresh.deviceId).toBe(this.deviceId);
    this.accessToken = fresh.accessToken;
    this.as = await acceptToken(this.t, fresh.accessToken);
  }
}

/**
 * Links a device the way crok and the phone apps do, checking each step as scripts/e2e.mjs does: a user code to type,
 * pending until approved, the approval page names the device, the device code works once.
 */
export async function link(t: TestConvex, person: Person, kind: "computer" | "phone", name: string): Promise<Device> {
  const started = await t.mutation(api.deviceAuth.start, { kind, name, platform: "e2e", client: "e2e 0.0" });
  expect(started.userCode).toMatch(/^[B-Z]{4}-[B-Z]{4}$/);
  expect(await t.mutation(api.deviceAuth.poll, { deviceCode: started.deviceCode })).toEqual({ status: "pending" });
  const typed = started.userCode.toLowerCase().replace("-", " ");
  expect(await person.as.query(api.deviceAuth.pendingLogin, { userCode: typed })).toMatchObject({
    name,
    kind,
    status: "pending",
  });
  await person.as.mutation(api.deviceAuth.approve, { userCode: typed });
  const approved = await t.mutation(api.deviceAuth.poll, { deviceCode: started.deviceCode });
  if (approved.status !== "approved") throw new Error(`not approved: ${approved.status}`);
  expect(approved.refreshToken.startsWith("crr_")).toBe(true);
  expect(await t.mutation(api.deviceAuth.poll, { deviceCode: started.deviceCode })).toEqual({ status: "expired" });
  return new Device(
    t,
    approved.deviceId,
    approved.accessToken,
    approved.refreshToken,
    await acceptToken(t, approved.accessToken),
  );
}
