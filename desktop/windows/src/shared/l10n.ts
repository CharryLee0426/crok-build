/**
 * The interface language, with the macOS app's tables (scripts/extract-l10n.py copies them into
 * l10n-tables.json). `t(key, english, values)` is `L10n.t` on the Mac: the chosen language's text,
 * else the English table's, else the English given at the call. `[ui].ui_language` in
 * ~/.crok/config.toml chooses the language for the terminal and both desktop apps.
 */
import tables from "./l10n-tables.json";

export type LanguageCode = "en" | "zh-Hans" | "ja" | "es" | "fr" | "de";
export type AppLanguage = "auto" | LanguageCode;

export const LANGUAGE_CODES: readonly LanguageCode[] = ["en", "zh-Hans", "ja", "es", "fr", "de"];

export const LANGUAGE_MENU: readonly { id: AppLanguage; title: string }[] = [
  { id: "auto", title: "System" },
  { id: "en", title: "English" },
  { id: "zh-Hans", title: "简体中文" },
  { id: "ja", title: "日本語" },
  { id: "es", title: "Español" },
  { id: "fr", title: "Français" },
  { id: "de", title: "Deutsch" },
];

const TABLES = tables as Record<LanguageCode, Record<string, string>>;

let override: LanguageCode | null = null;
let systemTag = typeof navigator !== "undefined" ? navigator.language : "en";
const listeners = new Set<() => void>();

/** Parses `[ui].ui_language` or a picker value: nothing, empty or "auto" follows Windows; any zh variant is zh-Hans. */
export function parseLanguage(raw: string | null | undefined): AppLanguage {
  if (!raw || raw === "auto") return "auto";
  const lower = raw.toLowerCase();
  if (lower === "zh" || lower.startsWith("zh-") || lower.startsWith("zh_")) return "zh-Hans";
  return (LANGUAGE_CODES as readonly string[]).includes(raw) ? (raw as LanguageCode) : "auto";
}

/** A system locale tag as one of the six languages, English by default. */
export function mapLocale(tag: string): LanguageCode {
  const lower = tag.toLowerCase();
  if (lower === "zh" || lower.startsWith("zh-") || lower.startsWith("zh_")) return "zh-Hans";
  for (const code of ["ja", "es", "fr", "de"] as const) if (lower.startsWith(code)) return code;
  return "en";
}

export function setLanguage(language: AppLanguage): void {
  const next = language === "auto" ? null : language;
  if (next === override) return;
  override = next;
  for (const listener of listeners) listener();
}

export function setSystemLocale(tag: string): void {
  if (tag === systemTag) return;
  systemTag = tag;
  if (!override) for (const listener of listeners) listener();
}

export function currentLanguage(): AppLanguage {
  return override ?? "auto";
}

export function resolvedCode(): LanguageCode {
  return override ?? mapLocale(systemTag);
}

export function onLanguageChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Replaces each `{name}` in one pass, so a value that itself holds braces is left alone. */
export function fill(template: string, values: Record<string, string | number>): string {
  if (!template.includes("{")) return template;
  let result = "";
  let rest = template;
  for (;;) {
    const open = rest.indexOf("{");
    if (open < 0) break;
    result += rest.slice(0, open);
    rest = rest.slice(open);
    const close = rest.indexOf("}");
    if (close < 0) break;
    const name = rest.slice(1, close);
    result += Object.hasOwn(values, name) ? String(values[name]) : rest.slice(0, close + 1);
    rest = rest.slice(close + 1);
  }
  return result + rest;
}

export function t(key: string, en: string, values?: Record<string, string | number>): string {
  const code = resolvedCode();
  const text = TABLES[code]?.[key] ?? TABLES.en?.[key] ?? en;
  return values ? fill(text, values) : text;
}

/** `t` for a string with one `%d`, as the Mac's `t(_:_:count:)`. */
export function tCount(key: string, en: string, count: number): string {
  return t(key, en).replace("%d", String(count)).replace("%ld", String(count));
}

/** One language's own text for `key`, with no fallback (tests compare the languages with it). */
export function textIn(key: string, code: LanguageCode): string | undefined {
  return TABLES[code]?.[key];
}

export function keysFor(code: LanguageCode): string[] {
  return Object.keys(TABLES[code] ?? {});
}

const REASONING_NAMES: Record<string, string> = {
  none: "None", minimal: "Minimal", low: "Low", medium: "Medium", high: "High", xhigh: "Extra high", max: "Max",
};

/** The thinking level's name for a harness id; the harness's own name when the id is not a standard level. */
export function reasoningName(id: string, fallback: string): string {
  const en = REASONING_NAMES[id];
  return en ? t(`effort_${id}`, en) : fallback;
}

export function onOff(on: boolean): string {
  return on ? t("state_on", "on") : t("state_off", "off");
}
