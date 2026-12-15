// Model provider accounts, as the macOS app's AccountStore reads them: environment keys first, then
// `<crok home>/provider-auth/<id>.json`. Only presentation metadata leaves the reader (the main
// process); credential values never reach the window.
import { t } from "./l10n";

export type ProviderID = "openrouter" | "openai-codex" | "deepseek" | "glm" | "anthropic" | "meta";
export const PROVIDERS: ProviderID[] = ["openrouter", "openai-codex", "deepseek", "glm", "anthropic", "meta"];

export interface KeySource { id: string; title: string; site: string; keyPage: string; environmentKeys: string[] }

export function providerName(id: ProviderID): string {
  switch (id) {
    case "openrouter": return "OpenRouter";
    case "openai-codex": return "OpenAI Codex";
    case "deepseek": return "DeepSeek";
    case "glm": return "GLM Coding Plan";
    case "anthropic": return "Anthropic";
    case "meta": return "Meta Model API";
  }
}

export function keySources(id: ProviderID): KeySource[] {
  switch (id) {
    case "openrouter": case "openai-codex": return [];
    case "deepseek": return [{ id: "deepseek", title: "DeepSeek", site: "platform.deepseek.com", keyPage: "https://platform.deepseek.com/api_keys", environmentKeys: ["DEEPSEEK_API_KEY"] }];
    case "glm": return [
      { id: "glm", title: t("accounts_glm_international", "International"), site: "z.ai", keyPage: "https://z.ai/manage-apikey/apikey-list", environmentKeys: ["ZAI_API_KEY"] },
      { id: "glm-cn", title: t("accounts_glm_china", "China mainland"), site: "bigmodel.cn", keyPage: "https://bigmodel.cn/coding-plan/personal/overview", environmentKeys: ["ZHIPU_API_KEY"] },
    ];
    case "anthropic": return [{ id: "anthropic", title: "Anthropic", site: "platform.claude.com", keyPage: "https://platform.claude.com/settings/keys", environmentKeys: ["ANTHROPIC_API_KEY"] }];
    case "meta": return [{ id: "meta", title: "Meta", site: "dev.meta.ai", keyPage: "https://dev.meta.ai/platform", environmentKeys: ["META_API_KEY", "MODEL_API_KEY"] }];
  }
}

export const usesBrowserSignIn = (id: ProviderID) => id === "openrouter" || id === "openai-codex";

export function signedOutDetail(id: ProviderID): string {
  switch (id) {
    case "openrouter": case "openai-codex": return t("accounts_browser_sign_in", "Sign in with your browser");
    case "deepseek": return t("accounts_add_key_from", "Add an API key from {site}", { site: "platform.deepseek.com" });
    case "glm": return t("accounts_add_glm_key", "Add the API key from your z.ai or bigmodel.cn subscription");
    case "anthropic": return t("accounts_add_claude_key", "Add a Claude API key from {site}", { site: "platform.claude.com" });
    case "meta": return t("accounts_add_meta_key", "Add a Meta Model API key from {site}", { site: "dev.meta.ai" });
  }
}

export type AccountState = "signedOut" | "connected" | "expired" | "unreadable";
export interface AccountStatus { state: AccountState; identity?: string; detail: string; savedAs?: string }

const validSecret = (value: unknown): value is string =>
  typeof value === "string" && value.trim().length > 0 && !/[\u0000-\u001f\u007f]/.test(value);

function displayText(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 320 || /[\u0000-\u001f\u007f]/.test(trimmed)) return null;
  return trimmed;
}

function profileEmail(token: string): string | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  try {
    let payload = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    payload += "=".repeat((4 - (payload.length % 4)) % 4);
    const json = typeof atob === "function" ? atob(payload) : Buffer.from(payload, "base64").toString("binary");
    const object = JSON.parse(decodeURIComponent(escape(json))) as Record<string, unknown>;
    const profile = object["https://api.openai.com/profile"] as Record<string, unknown> | undefined;
    return displayText(profile?.email) ?? displayText(object.email);
  } catch { return null; }
}

type Saved = { kind: "missing" } | { kind: "invalid" } | { kind: "found"; credential: Record<string, unknown> };

function readCredential(name: string, read: (name: string) => string | null): Saved {
  const text = read(name);
  if (text === null) return { kind: "missing" };
  try {
    const credential = JSON.parse(text) as Record<string, unknown>;
    if (credential.provider !== name || !validSecret(credential.access_token)) return { kind: "invalid" };
    return { kind: "found", credential };
  } catch { return { kind: "invalid" }; }
}

const unreadable = (): AccountStatus => ({ state: "unreadable", detail: t("accounts_sign_in_incomplete", "Saved sign-in is incomplete · sign in to reconnect") });

/** A provider's status. `read(name)` returns `provider-auth/<name>.json`'s text, or null when there is none. */
export function accountStatus(id: ProviderID, env: Record<string, string | undefined>, read: (name: string) => string | null, now: number = Date.now()): AccountStatus {
  switch (id) {
    case "openrouter": {
      if (validSecret(env.OPENROUTER_API_KEY)) return { state: "connected", detail: t("accounts_env_key_no_name", "API key from environment · account name unavailable") };
      const saved = readCredential(id, read);
      if (saved.kind === "missing") return { state: "signedOut", detail: signedOutDetail(id) };
      if (saved.kind === "invalid") return unreadable();
      return { state: "connected", detail: t("accounts_key_no_name", "API key connected · account name unavailable"), savedAs: id };
    }
    case "openai-codex": {
      const saved = readCredential(id, read);
      if (saved.kind === "missing") return { state: "signedOut", detail: signedOutDetail(id) };
      if (saved.kind === "invalid") return unreadable();
      const c = saved.credential;
      const accountID = displayText(c.account_id);
      const expiry = typeof c.expires_at === "number" ? c.expires_at : NaN;
      if (!validSecret(c.refresh_token) || !accountID || !Number.isFinite(expiry) || expiry <= 0) return unreadable();
      const identity = profileEmail(c.access_token as string) ?? t("accounts_account_id", "Account {id}", { id: accountID });
      return {
        state: "connected", identity, savedAs: id,
        detail: expiry <= now / 1000 ? t("accounts_signed_in_renews", "Signed in · session renews automatically") : t("accounts_signed_in", "Signed in"),
      };
    }
    default: {
      const sources = keySources(id);
      let damaged = false;
      for (const source of sources) {
        const site = sources.length > 1 ? ` · ${source.site}` : "";
        const name = source.environmentKeys.find((key) => validSecret(env[key]));
        if (name) return { state: "connected", detail: t("accounts_key_from", "API key from {name}", { name }) + site };
        const saved = readCredential(source.id, read);
        if (saved.kind === "missing") continue;
        if (saved.kind === "invalid") { damaged = true; continue; }
        return { state: "connected", detail: t("accounts_key_connected", "API key connected") + site, savedAs: source.id };
      }
      return damaged
        ? { state: "unreadable", detail: t("accounts_key_unreadable", "Saved API key is unreadable · add it again") }
        : { state: "signedOut", detail: signedOutDetail(id) };
    }
  }
}

/** The last line of a failed `crok login`, without its `Error: ` prefix. */
export function loginFailureText(log: string): string {
  const line = log.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).pop() ?? "";
  const text = line.startsWith("Error: ") ? line.slice(7) : line;
  return text || t("accounts_sign_in_unfinished", "Sign-in did not finish.");
}

/** The `crok login` arguments for a provider; an API key goes on stdin, never on the command line. */
export function loginArguments(providerOrSource: string, withKey: boolean): string[] {
  return withKey ? ["login", providerOrSource, "--with-api-key"] : ["login", providerOrSource];
}
