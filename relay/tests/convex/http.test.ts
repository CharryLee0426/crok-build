/** convex/http.ts: the deployment's HTTP routes, the public device-JWT key set and a health check. */
import { describe, expect, test, vi } from "vitest";
import { deviceKeys, newTest, useRelayEnv } from "./helpers";

useRelayEnv();

describe("GET /.well-known/jwks.json", () => {
  test("serves the public key set, cacheable for five minutes", async () => {
    const t = newTest();
    const response = await t.fetch("/.well-known/jwks.json");
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("application/json");
    expect(response.headers.get("Cache-Control")).toBe("public, max-age=300");
    const jwks = (await response.json()) as {
      keys: { kid: string; kty: string; alg: string; n: string; d?: string }[];
    };
    expect(jwks.keys).toHaveLength(1);
    expect(jwks.keys[0]).toMatchObject({ kid: "crok-test-key", kty: "RSA", alg: "RS256" });
    // Only the public half.
    expect(jwks.keys[0].d).toBeUndefined();
    expect(JSON.stringify(jwks)).toBe((await deviceKeys()).jwks);
  });

  test("404 while the deployment has no key set", async () => {
    vi.stubEnv("DEVICE_JWKS", "");
    const t = newTest();
    const response = await t.fetch("/.well-known/jwks.json");
    expect(response.status).toBe(404);
    expect(await response.text()).toBe("DEVICE_JWKS is not set");
  });

  test("only GET", async () => {
    const t = newTest();
    expect((await t.fetch("/.well-known/jwks.json", { method: "POST" })).status).toBe(404);
  });
});

describe("other routes", () => {
  test("GET /health", async () => {
    const t = newTest();
    const response = await t.fetch("/health");
    expect(response.status).toBe(200);
    expect(await response.text()).toBe("ok");
  });

  test("anything else is 404", async () => {
    const t = newTest();
    expect((await t.fetch("/api/bridge")).status).toBe(404);
  });
});
