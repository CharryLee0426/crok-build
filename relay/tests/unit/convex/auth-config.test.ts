/**
 * convex/auth.config.ts: which identity providers the deployment trusts. It reads the environment when Convex loads
 * it, so each case imports a fresh copy with its own environment.
 */
import { afterEach, describe, expect, test, vi } from "vitest";

async function load() {
  vi.resetModules();
  return (await import("../../../convex/auth.config")).default;
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("auth.config", () => {
  test("Clerk for people on the web, when its issuer is set, and the device JWT provider", async () => {
    vi.stubEnv("CLERK_JWT_ISSUER_DOMAIN", "https://clerk.example.dev");
    vi.stubEnv("CONVEX_SITE_URL", "https://relay.convex.site/");
    vi.stubEnv("DEVICE_JWKS_DATA_URI", "data:text/plain;base64,e30=");
    const config = await load();
    expect(config.providers).toEqual([
      { domain: "https://clerk.example.dev", applicationID: "convex" },
      {
        type: "customJwt",
        applicationID: "crok-device",
        issuer: "https://relay.convex.site",
        jwks: "data:text/plain;base64,e30=",
        algorithm: "RS256",
      },
    ]);
  });

  test("without a data URI the keys come from the deployment's own JWKS route", async () => {
    vi.stubEnv("CLERK_JWT_ISSUER_DOMAIN", "");
    vi.stubEnv("CONVEX_SITE_URL", "https://relay.convex.site");
    vi.stubEnv("DEVICE_JWKS_DATA_URI", undefined);
    const config = await load();
    expect(config.providers).toHaveLength(1);
    expect(config.providers[0]).toMatchObject({
      issuer: "https://relay.convex.site",
      jwks: "https://relay.convex.site/.well-known/jwks.json",
    });
  });

  test("the device provider's audience is the one device JWTs carry", async () => {
    const { DEVICE_AUDIENCE } = await import("../../../convex/lib/crypto");
    vi.stubEnv("CLERK_JWT_ISSUER_DOMAIN", undefined);
    vi.stubEnv("CONVEX_SITE_URL", "https://relay.convex.site");
    const config = await load();
    const device = config.providers.find((p) => "type" in p && p.type === "customJwt");
    expect(device && "applicationID" in device ? device.applicationID : null).toBe(DEVICE_AUDIENCE);
  });
});
