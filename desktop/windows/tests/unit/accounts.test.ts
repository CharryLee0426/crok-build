// Provider accounts as the macOS AccountStatusReader reads them: environment keys first, then
// `provider-auth/<id>.json`, never showing a secret (AccountStoreTests).
import { beforeAll, afterAll, describe, expect, it } from "vitest";
import { setLanguage } from "@shared/l10n";
import {
  accountStatus, keySources, loginArguments, loginFailureText, PROVIDERS, providerName, signedOutDetail, usesBrowserSignIn, type ProviderID,
} from "@shared/accounts";

const NOW = 1_800_000_000_000;

/** A `provider-auth` folder in memory. */
function folder(files: Record<string, unknown>): (name: string) => string | null {
  return (name) => (name in files ? (typeof files[name] === "string" ? (files[name] as string) : JSON.stringify(files[name])) : null);
}
const none = folder({});

function base64url(text: string): string {
  return Buffer.from(text, "utf8").toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function readAll(env: Record<string, string>, read: (name: string) => string | null) {
  return Object.fromEntries(PROVIDERS.map((id) => [id, accountStatus(id, env, read, NOW)])) as Record<ProviderID, ReturnType<typeof accountStatus>>;
}

beforeAll(() => { setLanguage("en"); });
afterAll(() => { setLanguage("auto"); });

describe("providers", () => {
  it("offers only provider accounts, in the Mac's order", () => {
    expect(PROVIDERS).toEqual(["openrouter", "openai-codex", "deepseek", "glm", "anthropic", "meta"]);
    expect(PROVIDERS.map(providerName)).toEqual(["OpenRouter", "OpenAI Codex", "DeepSeek", "GLM Coding Plan", "Anthropic", "Meta Model API"]);
    expect(PROVIDERS.filter(usesBrowserSignIn)).toEqual(["openrouter", "openai-codex"]);
  });

  it("saves each key under the name the CLI gives it", () => {
    expect(keySources("deepseek").map((s) => s.id)).toEqual(["deepseek"]);
    expect(keySources("glm").map((s) => s.id)).toEqual(["glm", "glm-cn"]);
    expect(keySources("glm").map((s) => s.site)).toEqual(["z.ai", "bigmodel.cn"]);
    expect(keySources("anthropic").map((s) => s.id)).toEqual(["anthropic"]);
    expect(keySources("meta").flatMap((s) => s.environmentKeys)).toEqual(["META_API_KEY", "MODEL_API_KEY"]);
    expect(keySources("openrouter")).toEqual([]);
    expect(keySources("openai-codex")).toEqual([]);
  });
});

describe("accountStatus", () => {
  it("ignores xAI sign-ins and keys", () => {
    const statuses = readAll({ XAI_API_KEY: "secret-xai-key" }, folder({ "auth": { key: "secret-xai-token" } }));
    expect(Object.values(statuses).every((s) => s.state === "signedOut" && s.savedAs === undefined)).toBe(true);
    expect(JSON.stringify(statuses)).not.toContain("secret");
  });

  it("reads the Codex profile's email without exposing tokens", () => {
    const bearer = `header.${base64url(JSON.stringify({ "https://api.openai.com/profile": { email: "bob@example.invalid" } }))}.secret-signature`;
    const status = accountStatus("openai-codex", {}, folder({
      "openai-codex": { provider: "openai-codex", access_token: bearer, refresh_token: "secret-refresh", account_id: "account-1", expires_at: NOW / 1000 + 3600 },
    }), NOW);
    expect(status).toEqual({ state: "connected", identity: "bob@example.invalid", detail: "Signed in", savedAs: "openai-codex" });
    expect(JSON.stringify(status)).not.toContain("secret");
  });

  it("falls back to a top-level email, then the account id, and keeps a refreshable session connected", () => {
    const plain = `h.${base64url(JSON.stringify({ email: "ada@example.invalid" }))}.s`;
    expect(accountStatus("openai-codex", {}, folder({
      "openai-codex": { provider: "openai-codex", access_token: plain, refresh_token: "r", account_id: "a", expires_at: NOW / 1000 + 10 },
    }), NOW).identity).toBe("ada@example.invalid");
    const expired = accountStatus("openai-codex", {}, folder({
      "openai-codex": { provider: "openai-codex", access_token: "opaque-secret", refresh_token: "refresh-secret", account_id: "account-42", expires_at: NOW / 1000 - 3600 },
    }), NOW);
    expect(expired).toEqual({ state: "connected", identity: "Account account-42", detail: "Signed in · session renews automatically", savedAs: "openai-codex" });
  });

  it("never connects malformed or misnamed credentials", () => {
    const statuses = readAll({}, folder({
      openrouter: { provider: "openai-codex", access_token: "secret-other-provider" },
      "openai-codex": { provider: "openai-codex", access_token: "secret-incomplete", account_id: "account-42" },
      // A key saved for one GLM site under the other's name, and a DeepSeek file with no key in it.
      "glm-cn": { provider: "glm", access_token: "secret-wrong-site" },
      deepseek: { provider: "deepseek", access_token: "  " },
      anthropic: { access_token: "secret-names-no-provider" },
      meta: { access_token: "secret-meta-names-no-provider" },
    }));
    for (const id of PROVIDERS) expect(statuses[id].state, id).toBe("unreadable");
    expect(JSON.stringify(statuses)).not.toContain("secret");
  });

  it("finds a Codex sign-in unreadable without a refresh token, an account or an expiry", () => {
    const valid = { provider: "openai-codex", access_token: "t", refresh_token: "r", account_id: "a", expires_at: 1 };
    for (const broken of [{ refresh_token: undefined }, { account_id: "  " }, { expires_at: "soon" }, { expires_at: 0 }, { account_id: "x".repeat(321) }]) {
      expect(accountStatus("openai-codex", {}, folder({ "openai-codex": { ...valid, ...broken } }), NOW).state, JSON.stringify(broken)).toBe("unreadable");
    }
    expect(accountStatus("openai-codex", {}, folder({ "openai-codex": "{not json" }), NOW).state).toBe("unreadable");
    expect(accountStatus("openai-codex", {}, folder({ "openai-codex": { ...valid, access_token: "bad\u0000token" } }), NOW).state).toBe("unreadable");
  });

  it("connects key providers by a saved or environment key without showing it", () => {
    expect(accountStatus("deepseek", {}, none, NOW).state).toBe("signedOut");
    expect(accountStatus("glm", {}, none, NOW).detail).toBe("Add the API key from your z.ai or bigmodel.cn subscription");
    expect(accountStatus("anthropic", {}, none, NOW).detail).toBe("Add a Claude API key from platform.claude.com");
    expect(accountStatus("meta", {}, none, NOW).detail).toBe("Add a Meta Model API key from dev.meta.ai");
    expect(accountStatus("anthropic", {}, folder({ anthropic: { provider: "anthropic", access_token: "sk-ant-secret" } }), NOW))
      .toEqual({ state: "connected", detail: "API key connected", savedAs: "anthropic" });
    expect(accountStatus("anthropic", { ANTHROPIC_API_KEY: "sk-ant-secret-env" }, none, NOW)).toEqual({ state: "connected", detail: "API key from ANTHROPIC_API_KEY" });
    expect(accountStatus("meta", { META_API_KEY: "LLM_1_secret" }, none, NOW)).toEqual({ state: "connected", detail: "API key from META_API_KEY" });
    expect(accountStatus("meta", { MODEL_API_KEY: "LLM_2_secret" }, none, NOW)).toEqual({ state: "connected", detail: "API key from MODEL_API_KEY" });

    const saved = folder({
      deepseek: { provider: "deepseek", access_token: "sk-secret-deepseek", issued_at: 1 },
      "glm-cn": { provider: "glm-cn", access_token: "secret.bigmodel" },
    });
    expect(accountStatus("deepseek", {}, saved, NOW)).toEqual({ state: "connected", detail: "API key connected", savedAs: "deepseek" });
    // The row says which site the key belongs to, and which saved sign-in a removal would delete.
    expect(accountStatus("glm", {}, saved, NOW)).toEqual({ state: "connected", detail: "API key connected · bigmodel.cn", savedAs: "glm-cn" });
    // The harness reads the environment first, so the row describes that key and offers no removal.
    const env = { DEEPSEEK_API_KEY: "sk-secret-env", ZAI_API_KEY: "secret.zai" };
    expect(accountStatus("deepseek", env, saved, NOW)).toEqual({ state: "connected", detail: "API key from DEEPSEEK_API_KEY" });
    expect(accountStatus("glm", env, saved, NOW)).toEqual({ state: "connected", detail: "API key from ZAI_API_KEY · z.ai" });
    expect(JSON.stringify(readAll(env, saved))).not.toContain("secret");
  });

  it("ignores blank environment keys", () => {
    expect(accountStatus("deepseek", { DEEPSEEK_API_KEY: "   " }, none, NOW).state).toBe("signedOut");
    expect(accountStatus("openrouter", { OPENROUTER_API_KEY: "" }, none, NOW).state).toBe("signedOut");
  });

  it("prefers OpenRouter's environment key without displaying it", () => {
    const status = accountStatus("openrouter", { OPENROUTER_API_KEY: "environment-secret" }, folder({ openrouter: { provider: "invalid", access_token: "bad-secret" } }), NOW);
    expect(status).toEqual({ state: "connected", detail: "API key from environment · account name unavailable" });
    expect(accountStatus("openrouter", {}, folder({ openrouter: { provider: "openrouter", access_token: "new-secret" } }), NOW))
      .toEqual({ state: "connected", detail: "API key connected · account name unavailable", savedAs: "openrouter" });
    expect(accountStatus("openrouter", {}, none, NOW)).toEqual({ state: "signedOut", detail: "Sign in with your browser" });
  });

  it("reports a damaged key only when no other site's key connects", () => {
    const read = folder({ glm: { provider: "glm", access_token: "" }, "glm-cn": { provider: "glm-cn", access_token: "ok" } });
    expect(accountStatus("glm", {}, read, NOW).state).toBe("connected");
    expect(accountStatus("glm", {}, folder({ glm: "{" }), NOW)).toEqual({ state: "unreadable", detail: "Saved API key is unreadable · add it again" });
  });
});

describe("sign-in text", () => {
  it("shows the CLI's last line without its Error prefix", () => {
    expect(loginFailureText("Checking the API key…\nError: z.ai did not accept this API key. Nothing was saved.\n")).toBe("z.ai did not accept this API key. Nothing was saved.");
    expect(loginFailureText("Checking the API key…\n\n")).toBe("Checking the API key…");
    expect(loginFailureText("")).toBe("Sign-in did not finish.");
    expect(loginFailureText("  Error: refused  \r\n")).toBe("refused");
    // As on the Mac, the line is trimmed before the prefix is looked for.
    expect(loginFailureText("Error: ")).toBe("Error:");
  });

  it("passes a key on standard input, never as an argument", () => {
    expect(loginArguments("glm-cn", true)).toEqual(["login", "glm-cn", "--with-api-key"]);
    expect(loginArguments("openrouter", false)).toEqual(["login", "openrouter"]);
  });

  it("describes each signed-out provider", () => {
    expect(signedOutDetail("openai-codex")).toBe("Sign in with your browser");
    expect(signedOutDetail("deepseek")).toBe("Add an API key from platform.deepseek.com");
  });
});
