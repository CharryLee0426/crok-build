/**
 * The interface language (l10n.ts), held to L10n.swift with the cases of L10nTests: parsing the choice,
 * mapping the system locale, lookups and their English fallbacks, placeholders, and the tables (copied
 * from the Mac's): every language has every key with the same placeholders, and every `t("key",
 * "English")` in the app's source names a key whose English is the same.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  currentLanguage,
  fill,
  keysFor,
  LANGUAGE_CODES,
  LANGUAGE_MENU,
  mapLocale,
  onLanguageChange,
  onOff,
  parseLanguage,
  reasoningName,
  resolvedCode,
  setLanguage,
  setSystemLocale,
  t,
  tCount,
  textIn,
  type AppLanguage,
} from "@shared/l10n";

beforeEach(() => setSystemLocale("en-US"));
afterEach(() => {
  setLanguage("auto");
  setSystemLocale("en-US");
});

describe("the choice (AppLanguage.parse)", () => {
  it("follows the system for nothing, empty and auto", () => {
    expect(parseLanguage(null)).toBe("auto");
    expect(parseLanguage(undefined)).toBe("auto");
    expect(parseLanguage("")).toBe("auto");
    expect(parseLanguage("auto")).toBe("auto");
  });

  it("reads every Chinese variant as Simplified Chinese", () => {
    for (const raw of ["zh", "zh-Hans", "zh-CN", "zh_CN", "zh-Hant", "ZH-TW"]) expect(parseLanguage(raw), raw).toBe("zh-Hans");
  });

  it("reads the known codes, and anything else as auto", () => {
    for (const code of ["en", "ja", "es", "fr", "de"]) expect(parseLanguage(code)).toBe(code);
    expect(parseLanguage("klingon")).toBe("auto");
    expect(parseLanguage("zhuang")).toBe("auto");
    // The raw value must match a code exactly, as AppLanguage(rawValue:) does.
    expect(parseLanguage("EN")).toBe("auto");
  });
});

describe("the system locale (L10n.mapLocale)", () => {
  it.each([
    ["en-US", "en"],
    ["zh", "zh-Hans"],
    ["zh-TW", "zh-Hans"],
    ["zh_Hans_CN", "zh-Hans"],
    ["ja-JP", "ja"],
    ["es-419", "es"],
    ["fr-CA", "fr"],
    ["de-AT", "de"],
    ["DE", "de"],
    ["pt-BR", "en"],
    ["", "en"],
  ])("%j is %s", (tag, code) => {
    expect(mapLocale(tag)).toBe(code);
  });

  it("follows the system until a language is chosen, and the choice is not the resolved code (testLanguageIsTheChoiceNotTheResolvedCode)", () => {
    setSystemLocale("fr-FR");
    expect(currentLanguage()).toBe("auto");
    expect(resolvedCode()).toBe("fr");
    expect(t("settings", "Settings")).toBe("Réglages");
    setLanguage("de");
    expect(currentLanguage()).toBe("de");
    expect(resolvedCode()).toBe("de");
    setSystemLocale("ja-JP");
    expect(resolvedCode()).toBe("de");
    setLanguage("auto");
    expect(resolvedCode()).toBe("ja");
  });
});

describe("telling the app the language changed (testStatePublishesOnlyWhenTheLanguageChanges)", () => {
  it("calls listeners only when the language changes", () => {
    setLanguage("en");
    const seen: AppLanguage[] = [];
    const stop = onLanguageChange(() => seen.push(currentLanguage()));
    setLanguage("en");
    expect(seen).toEqual([]);
    setLanguage("ja");
    setLanguage("auto");
    expect(seen).toEqual(["ja", "auto"]);
    stop();
    setLanguage("de");
    expect(seen).toEqual(["ja", "auto"]);
  });

  it("tells listeners when the system locale changes only while it is followed", () => {
    let calls = 0;
    const stop = onLanguageChange(() => calls++);
    setSystemLocale("en-US");
    expect(calls).toBe(0);
    setSystemLocale("es-ES");
    expect(calls).toBe(1);
    setLanguage("fr");
    calls = 0;
    setSystemLocale("de-DE");
    expect(calls).toBe(0);
    stop();
  });
});

describe("lookups (L10n.t)", () => {
  it("looks up Chinese (testChineseLookup, testChineseCoversTheSidebarWelcomeAndComposer)", () => {
    setLanguage("zh-Hans");
    expect(t("settings", "Settings")).toBe("设置");
    expect(t("done", "Done")).toBe("完成");
    expect(t("cancel", "Cancel")).toBe("取消");
    expect(t("new_task", "New Task")).toBe("新建任务");
    expect(t("good_morning", "Good morning")).toBe("早上好");
    expect(t("new_task_row", "New task")).toBe("新建任务");
    expect(t("search", "Search")).toBe("搜索");
    expect(t("thinking", "Thinking")).toBe("思考");
    expect(t("no_repository", "No repository")).toBe("无仓库");
    expect(reasoningName("high", "High")).toBe("高");
    expect(reasoningName("custom-level", "Harness name")).toBe("Harness name");
    expect(tCount("show_n_more", "Show %d more", 3)).toBe("再显示 3 个");
  });

  it("looks up the other languages (testJapaneseLookup … testGermanLookup)", () => {
    const lookups: [AppLanguage, string, string, string][] = [
      ["ja", "settings", "Settings", "設定"],
      ["ja", "cancel", "Cancel", "キャンセル"],
      ["es", "done", "Done", "Listo"],
      ["es", "cancel", "Cancel", "Cancelar"],
      ["fr", "settings", "Settings", "Réglages"],
      ["fr", "done", "Done", "Terminé"],
      ["de", "settings", "Settings", "Einstellungen"],
      ["de", "done", "Done", "Fertig"],
    ];
    for (const [language, key, en, expected] of lookups) {
      setLanguage(language);
      expect(t(key, en), `${language} ${key}`).toBe(expected);
    }
  });

  it("falls back to the English table, then to the English given (testEnglishFallbackForUnknownKey)", () => {
    setLanguage("zh-Hans");
    expect(t("totally_unknown_key_xyz", "Fallback English")).toBe("Fallback English");
    setLanguage("en");
    expect(t("settings", "Settings")).toBe("Settings");
    // The table's English wins over a call site's.
    expect(t("settings", "Preferences")).toBe("Settings");
  });

  it("fills placeholders in the chosen language's order", () => {
    setLanguage("en");
    expect(t("files_truncated", "Showing the first {count} files.", { count: "5,000" })).toBe("Showing the first 5,000 files.");
    expect(t("files_truncated", "Showing the first {count} files.", { count: 12 })).toBe("Showing the first 12 files.");
    setLanguage("ja");
    expect(t("files_truncated", "Showing the first {count} files.", { count: "5,000" })).toBe("最初の5,000個のファイルを表示しています。");
  });

  it("counts with %d in every language", () => {
    for (const code of LANGUAGE_CODES) {
      setLanguage(code);
      const text = tCount("show_n_more", "Show %d more", 7);
      expect(text, code).toContain("7");
      expect(text, code).not.toContain("%d");
    }
  });

  it("names thinking levels and switches", () => {
    setLanguage("en");
    expect(["none", "minimal", "low", "medium", "high", "xhigh", "max"].map((id) => reasoningName(id, "?"))).toEqual(["None", "Minimal", "Low", "Medium", "High", "Extra high", "Max"]);
    expect([onOff(true), onOff(false)]).toEqual(["on", "off"]);
    setLanguage("de");
    expect([onOff(true), onOff(false)]).toEqual(["an", "aus"]);
    expect(reasoningName("xhigh", "Extra high")).not.toBe("Extra high");
  });
});

describe("placeholders (L10n.fill)", () => {
  it("puts values where the language wants them (testFillPutsValuesWhereTheLanguageWantsThem)", () => {
    expect(fill("Sign in to {name}", { name: "OpenRouter" })).toBe("Sign in to OpenRouter");
    expect(fill("{b} then {a}, {a} again", { a: "1", b: "2" })).toBe("2 then 1, 1 again");
    // A value is not filled again.
    expect(fill("{file}: {error}", { file: "{error}.txt", error: "gone" })).toBe("{error}.txt: gone");
    expect(fill("keeps {unknown} and a lone {", {})).toBe("keeps {unknown} and a lone {");
    expect(fill("no braces", { x: 1 })).toBe("no braces");
    expect(fill("{n} items", { n: 0 })).toBe("0 items");
  });

  it("fills only the values given, not an object's built-in names", () => {
    expect(fill("{constructor} and {toString}", {})).toBe("{constructor} and {toString}");
    expect(fill("{constructor}", { constructor: "c" })).toBe("c");
  });
});

describe("the tables", () => {
  const english = new Set(keysFor("en"));
  const placeholders = (text: string) => (text.match(/\{[a-z_]+\}|%d|%@/g) ?? []).sort();

  it("give every language the same keys (testEveryLanguageHasTheSameKeys)", () => {
    expect(english.size).toBeGreaterThan(400);
    for (const code of LANGUAGE_CODES) {
      const keys = new Set(keysFor(code));
      expect([...english].filter((k) => !keys.has(k)), `${code} lacks keys`).toEqual([]);
      expect([...keys].filter((k) => !english.has(k)), `${code} has keys English does not`).toEqual([]);
    }
  });

  it("keep the placeholders in every translation (testTranslationsKeepThePlaceholders)", () => {
    for (const key of english) {
      const en = textIn(key, "en") ?? "";
      for (const code of LANGUAGE_CODES) {
        const text = textIn(key, code) ?? "";
        expect(text.trim(), `${code} ${key} is empty`).not.toBe("");
        expect(placeholders(text), `${code} ${key}`).toEqual(placeholders(en));
      }
    }
  });

  it("translate the keys that once showed English everywhere (testEveryLanguageCoversEveryKey)", () => {
    const keys = ["new_task_row", "search", "commands_row", "skills_tools", "projects", "pinned", "recents", "archived",
      "back_to_projects", "time_now", "time_minutes", "time_days", "good_night", "starter_explore",
      "placeholder_new", "placeholder_queue", "thinking_level", "effort_high", "effort_xhigh",
      "mode_always_approve", "mode_auto_detail", "toast_always_approve_on", "followup_steer", "no_repository"];
    for (const code of LANGUAGE_CODES.filter((c) => c !== "en")) {
      for (const key of keys) {
        const value = textIn(key, code);
        expect(value, `${code} lacks ${key}`).toBeTruthy();
        expect(value, `${code} still shows English for ${key}`).not.toBe(textIn(key, "en"));
      }
    }
  });

  it("translate every description line (testSettingsDescriptionsAreTranslated)", () => {
    const details = [...english].filter((k) => k.endsWith("_detail") || k.endsWith("_subtitle") || k.endsWith("_note"));
    expect(details.length).toBeGreaterThan(30);
    for (const key of details) {
      for (const code of LANGUAGE_CODES.filter((c) => c !== "en")) expect(textIn(key, code), `${code} ${key}`).not.toBe(textIn(key, "en"));
    }
  });

  it("have each thinking level and switch the shared modules name", () => {
    for (const key of ["effort_none", "effort_minimal", "effort_low", "effort_medium", "effort_high", "effort_xhigh", "effort_max", "state_on", "state_off"]) {
      expect(english.has(key), key).toBe(true);
    }
  });

  it("know nothing of a language they do not have", () => {
    expect(textIn("settings", "pt" as never)).toBeUndefined();
    expect(keysFor("pt" as never)).toEqual([]);
  });
});

describe("call sites (testEveryCallSiteMatchesTheEnglishTable)", () => {
  const SRC = resolve(__dirname, "../../src");
  const sources = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? sources(join(dir, entry.name)) : /\.tsx?$/.test(entry.name) ? [join(dir, entry.name)] : []);
  const files = sources(SRC).map((path) => ({ name: relative(SRC, path), text: readFileSync(path, "utf8") }));
  const CALL = /\bt(?:Count)?\(\s*"((?:[^"\\]|\\.)*)",\s*"((?:[^"\\]|\\.)*)"/g;
  const KEY = /\bt(?:Count)?\(\s*"((?:[^"\\]|\\.)*)"/g;

  it("names a key whose English is the call's, in every source file", () => {
    let seen = 0;
    for (const { name, text } of files) {
      for (const match of text.matchAll(CALL)) {
        const key = JSON.parse(`"${match[1]}"`) as string;
        const en = JSON.parse(`"${match[2]}"`) as string;
        expect(textIn(key, "en"), `${name}: ${key}`).toBe(en);
        seen++;
      }
    }
    expect(seen).toBeGreaterThan(700);
  });

  // With "give every language the same keys", this means no literal call falls back to English.
  it("names only keys the tables hold, so every language has the text", () => {
    const missing = files.flatMap(({ name, text }) =>
      [...text.matchAll(KEY)].map((m) => JSON.parse(`"${m[1]}"`) as string).filter((key) => textIn(key, "en") === undefined).map((key) => `${name}: ${key}`));
    expect(missing).toEqual([]);
  });

  it("reads the renderer as well as the shared modules", () => {
    const names = files.map((f) => f.name.replaceAll("\\", "/"));
    for (const name of ["shared/features.ts", "renderer/components/Settings.tsx", "renderer/components/Sheets.tsx", "renderer/components/SidePanel.tsx"]) expect(names).toContain(name);
  });
});

describe("the language menu", () => {
  it("lists the system choice and each language, named in itself", () => {
    expect(LANGUAGE_MENU.map((l) => l.id)).toEqual(["auto", ...LANGUAGE_CODES]);
    for (const entry of LANGUAGE_MENU) expect(entry.title.trim(), entry.id).not.toBe("");
    expect(LANGUAGE_MENU.find((l) => l.id === "zh-Hans")?.title).toBe("简体中文");
    for (const entry of LANGUAGE_MENU.slice(1)) expect(parseLanguage(entry.id)).toBe(entry.id);
  });
});
