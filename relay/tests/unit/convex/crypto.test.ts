/**
 * convex/lib/crypto.ts: the device codes, refresh-token hashes and one-hour RS256 device JWTs the relay issues. The
 * JWTs are checked against the public half of a key pair made here, the way Convex checks them against the JWKS.
 */
import { createPublicKey, generateKeyPairSync, verify } from "node:crypto";
import { afterEach, beforeAll, describe, expect, test, vi } from "vitest";
import {
  ACCESS_TOKEN_TTL_MS,
  DEVICE_AUDIENCE,
  base64url,
  deviceIssuer,
  newSecret,
  newUserCode,
  normalizeUserCode,
  randomBytes,
  sha256Hex,
  signDeviceJwt,
} from "../../../convex/lib/crypto";

const USER_CODE = /^[BCDFGHJKLMNPQRSTVWXZ]{4}-[BCDFGHJKLMNPQRSTVWXZ]{4}$/;

function decode(part: string) {
  return JSON.parse(Buffer.from(part, "base64url").toString("utf8"));
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("constants", () => {
  test("device JWTs are for the crok-device audience and last one hour", () => {
    expect(DEVICE_AUDIENCE).toBe("crok-device");
    expect(ACCESS_TOKEN_TTL_MS).toBe(3_600_000);
  });
});

describe("randomBytes and base64url", () => {
  test("randomBytes gives the asked length, different each time", () => {
    const a = randomBytes(32);
    const b = randomBytes(32);
    expect(a).toHaveLength(32);
    expect(Buffer.from(a).equals(Buffer.from(b))).toBe(false);
    expect(randomBytes(0)).toHaveLength(0);
  });

  test("base64url is URL-safe and unpadded", () => {
    expect(base64url(new Uint8Array([]))).toBe("");
    expect(base64url(new Uint8Array([0xfb, 0xff]))).toBe("-_8");
    expect(base64url(new TextEncoder().encode("hello"))).toBe("aGVsbG8");
    const bytes = randomBytes(300);
    expect(base64url(bytes)).toBe(Buffer.from(bytes).toString("base64url"));
  });
});

describe("secrets and user codes", () => {
  test("newSecret: a readable prefix and 256 random bits", () => {
    const secret = newSecret("crd");
    expect(secret).toMatch(/^crd_[A-Za-z0-9_-]{43}$/);
    expect(newSecret("crr")).not.toBe(newSecret("crr"));
  });

  test("newUserCode: XXXX-XXXX from consonants only", () => {
    const codes = new Set<string>();
    for (let i = 0; i < 500; i++) {
      const code = newUserCode();
      expect(code).toMatch(USER_CODE);
      codes.add(code);
    }
    // 20^8 codes: 500 draws do not collide in practice.
    expect(codes.size).toBeGreaterThan(495);
  });

  test("normalizeUserCode accepts what people type", () => {
    expect(normalizeUserCode("bcdf ghjk")).toBe("BCDF-GHJK");
    expect(normalizeUserCode("BCDFGHJK")).toBe("BCDF-GHJK");
    expect(normalizeUserCode("bcdf-ghjk")).toBe("BCDF-GHJK");
    expect(normalizeUserCode("  b.c.d.f/g h j k  ")).toBe("BCDF-GHJK");
    expect(normalizeUserCode("12bcdf34ghjk")).toBe("BCDF-GHJK");
  });

  test("normalizeUserCode leaves a code of the wrong length as its letters", () => {
    expect(normalizeUserCode("bcd")).toBe("BCD");
    expect(normalizeUserCode("bcdf-ghjkl")).toBe("BCDFGHJKL");
    expect(normalizeUserCode("")).toBe("");
  });

  test("sha256Hex", async () => {
    expect(await sha256Hex("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    expect(await sha256Hex("")).toBe("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
  });
});

describe("deviceIssuer", () => {
  test("is the deployment's site URL without trailing slashes", () => {
    vi.stubEnv("CONVEX_SITE_URL", "https://happy-otter-123.convex.site//");
    expect(deviceIssuer()).toBe("https://happy-otter-123.convex.site");
  });

  test("throws when the site URL is not set", () => {
    vi.stubEnv("CONVEX_SITE_URL", "");
    expect(() => deviceIssuer()).toThrow(/CONVEX_SITE_URL/);
  });
});

describe("signDeviceJwt", () => {
  let pem: string;
  let publicPem: string;

  beforeAll(() => {
    const pair = generateKeyPairSync("rsa", { modulusLength: 2048 });
    pem = pair.privateKey.export({ type: "pkcs8", format: "pem" }).toString();
    publicPem = pair.publicKey.export({ type: "spki", format: "pem" }).toString();
  });

  function verifies(token: string) {
    const [header, payload, signature] = token.split(".");
    return verify(
      "RSA-SHA256",
      Buffer.from(`${header}.${payload}`),
      createPublicKey(publicPem),
      Buffer.from(signature, "base64url"),
    );
  }

  test("refuses to sign without a key", async () => {
    vi.stubEnv("CONVEX_SITE_URL", "https://relay.test");
    vi.stubEnv("DEVICE_JWT_PRIVATE_KEY", "");
    vi.stubEnv("DEVICE_JWT_KID", "kid-1");
    await expect(signDeviceJwt("device-1", Date.now())).rejects.toThrow(/npm run keys/);
    vi.stubEnv("DEVICE_JWT_PRIVATE_KEY", pem);
    vi.stubEnv("DEVICE_JWT_KID", "");
    await expect(signDeviceJwt("device-1", Date.now())).rejects.toThrow(/DEVICE_JWT_KID/);
  });

  test.each([
    ["a PEM with real newlines", (p: string) => p],
    ["a PEM with escaped newlines (as `npm run keys` stores it)", (p: string) => p.trim().replace(/\n/g, "\\n")],
  ])("signs a verifiable one-hour token from %s", async (_label, form) => {
    vi.stubEnv("CONVEX_SITE_URL", "https://relay.test/");
    vi.stubEnv("DEVICE_JWT_PRIVATE_KEY", form(pem));
    vi.stubEnv("DEVICE_JWT_KID", "crok-2026-06-01-abcd");
    const now = Date.UTC(2026, 5, 1, 12, 0, 0, 750);
    const { token, expiresAt } = await signDeviceJwt("device-42", now);
    expect(expiresAt).toBe(now + ACCESS_TOKEN_TTL_MS);
    const [header, payload] = token.split(".");
    expect(decode(header)).toEqual({ alg: "RS256", typ: "JWT", kid: "crok-2026-06-01-abcd" });
    expect(decode(payload)).toEqual({
      iss: "https://relay.test",
      sub: "device-42",
      aud: "crok-device",
      iat: Math.floor(now / 1000),
      exp: Math.floor((now + ACCESS_TOKEN_TTL_MS) / 1000),
    });
    expect(verifies(token)).toBe(true);
  });

  test("a tampered token no longer verifies", async () => {
    vi.stubEnv("CONVEX_SITE_URL", "https://relay.test");
    vi.stubEnv("DEVICE_JWT_PRIVATE_KEY", pem);
    vi.stubEnv("DEVICE_JWT_KID", "kid");
    const { token } = await signDeviceJwt("device-1", Date.now());
    const [header, , signature] = token.split(".");
    const forged = Buffer.from(
      JSON.stringify({ iss: "https://relay.test", sub: "device-2", aud: "crok-device" }),
    ).toString("base64url");
    expect(verifies(`${header}.${forged}.${signature}`)).toBe(false);
  });
});
