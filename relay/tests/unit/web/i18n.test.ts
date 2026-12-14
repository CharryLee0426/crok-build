import { describe, expect, it } from "vitest";
import {
  DICTIONARIES,
  interpolate,
  isLang,
  LANG_COOKIE,
  LANG_NAMES,
  LANG_STORAGE_KEY,
  LANGS,
  parseAcceptLanguage,
  pickLang,
  pluralKey,
  translate,
} from "@/lib/i18n";
import type { MessageKey, PluralBase } from "@/lib/i18n";

/**
 * The web's six languages (lib/i18n.ts). The type system already demands every key in every dictionary; these tests
 * check what it cannot: no empty or untranslated-placeholder strings, the same `{placeholders}` as English, complete
 * plural pairs, and the language negotiation (cookie value, Accept-Language, navigator.languages).
 */

const en = DICTIONARIES.en;
const KEYS = Object.keys(en) as MessageKey[];
const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe("the catalog", () => {
  it("has a dictionary and a native name for every language", () => {
    expect(Object.keys(DICTIONARIES).sort()).toEqual([...LANGS].sort());
    expect(Object.keys(LANG_NAMES).sort()).toEqual([...LANGS].sort());
    expect(LANG_NAMES["zh-Hans"]).toBe("简体中文");
  });

  it("has a few hundred keys", () => {
    expect(KEYS.length).toBeGreaterThan(300);
  });

  describe.each(LANGS.filter((lang) => lang !== "en"))("%s", (lang) => {
    const dict = DICTIONARIES[lang];

    it("has exactly English's keys", () => {
      expect(Object.keys(dict).sort()).toEqual([...KEYS].sort());
    });

    it("has no empty strings", () => {
      const empty = KEYS.filter((key) => !dict[key]?.trim());
      expect(empty).toEqual([]);
    });

    it("uses the same placeholders as English in every string", () => {
      const mismatched = KEYS.filter((key) => placeholders(dict[key]).join() !== placeholders(en[key]).join());
      expect(mismatched).toEqual([]);
    });

    it("translates most strings (brand names and symbols may stay)", () => {
      const same = KEYS.filter((key) => dict[key] === en[key]);
      expect(same.length / KEYS.length).toBeLessThan(0.15);
    });
  });

  it("has no empty English strings and balanced braces everywhere", () => {
    for (const lang of LANGS) {
      for (const key of KEYS) {
        const text = DICTIONARIES[lang][key];
        expect(text.trim(), `${lang}.${key}`).not.toBe("");
        expect((text.match(/\{/g) ?? []).length, `${lang}.${key}`).toBe((text.match(/\}/g) ?? []).length);
      }
    }
  });

  it("pairs every _one key with an _other key, both with {count}", () => {
    const ones = KEYS.filter((key) => key.endsWith("_one"));
    expect(ones.length).toBeGreaterThan(3);
    for (const one of ones) {
      const other = one.replace(/_one$/, "_other") as MessageKey;
      expect(KEYS, one).toContain(other);
      for (const lang of LANGS) {
        expect(DICTIONARIES[lang][one], `${lang}.${one}`).toContain("{count}");
        expect(DICTIONARIES[lang][other], `${lang}.${other}`).toContain("{count}");
      }
    }
  });
});

describe("pickLang", () => {
  it.each([
    [["ja-JP", "en"], "ja"],
    [["de_CH"], "de"],
    [["zh-TW"], "zh-Hans"],
    [["zh"], "zh-Hans"],
    [["zh_CN"], "zh-Hans"],
    [["ZH-hant-HK"], "zh-Hans"],
    [["pt-BR", "es-MX", "fr"], "es"],
    [["  ", "FR-ca"], "fr"],
    [["en-GB"], "en"],
    [["pt", "ko"], "en"],
    [[], "en"],
  ] as const)("%j → %s", (tags, lang) => {
    expect(pickLang(tags)).toBe(lang);
  });
});

describe("parseAcceptLanguage", () => {
  it("orders tags by quality, best first, keeping the order of equals", () => {
    expect(parseAcceptLanguage("fr;q=0.5, de-DE, ja;q=0.9, en;q=0.5")).toEqual(["de-DE", "ja", "fr", "en"]);
  });

  it("drops the wildcard and empty parts, and reads a bad q as 0", () => {
    expect(parseAcceptLanguage("*, es;q=abc, ,de;q=0.1")).toEqual(["de", "es"]);
  });

  it("ignores other parameters", () => {
    expect(parseAcceptLanguage("ja;foo=bar;q=0.8, en;q=0.9")).toEqual(["en", "ja"]);
  });

  it("is empty without a header", () => {
    expect(parseAcceptLanguage(null)).toEqual([]);
    expect(parseAcceptLanguage(undefined)).toEqual([]);
    expect(parseAcceptLanguage("")).toEqual([]);
  });

  it("feeds pickLang the way the server does", () => {
    expect(pickLang(parseAcceptLanguage("ko-KR,ko;q=0.9,ja;q=0.8,en;q=0.7"))).toBe("ja");
  });
});

describe("isLang", () => {
  it.each(LANGS)("accepts %s", (lang) => {
    expect(isLang(lang)).toBe(true);
  });

  it.each(["auto", "zh", "EN", "en-US", "", null, undefined, 3])("rejects %j", (value) => {
    expect(isLang(value)).toBe(false);
  });

  it("uses one name for the cookie and the storage key", () => {
    expect(LANG_COOKIE).toBe(LANG_STORAGE_KEY);
  });
});

describe("interpolate", () => {
  it("fills named placeholders", () => {
    expect(interpolate("{a} and {b} and {a}", { a: 1, b: "two" })).toBe("1 and two and 1");
  });

  it("leaves unknown placeholders and everything without vars alone", () => {
    expect(interpolate("{a} {missing}", { a: "x" })).toBe("x {missing}");
    expect(interpolate("{a}", undefined)).toBe("{a}");
    expect(interpolate("{not-a-name} {}", { "not-a-name": 1 })).toBe("{not-a-name} {}");
  });

  it("fills zero and empty values", () => {
    expect(interpolate("[{n}][{s}]", { n: 0, s: "" })).toBe("[0][]");
  });
});

describe("translate", () => {
  it("translates and interpolates", () => {
    expect(translate("en", "nav_sessions")).toBe("Sessions");
    expect(translate("de", "nav_sessions")).not.toBe("Sessions");
    expect(translate("en", "unread_one", { count: 1 })).toBe("1 unread reply");
  });

  it("falls back to English for a key a dictionary lacks at runtime", () => {
    const de = DICTIONARIES.de as Record<string, string>;
    const saved = de.nav_sessions;
    delete de.nav_sessions;
    try {
      expect(translate("de", "nav_sessions")).toBe("Sessions");
    } finally {
      de.nav_sessions = saved;
    }
  });
});

describe("pluralKey", () => {
  const base = "unread" as PluralBase;

  it("follows each language's plural rules", () => {
    expect(pluralKey("en", base, 1)).toBe("unread_one");
    expect(pluralKey("en", base, 0)).toBe("unread_other");
    expect(pluralKey("en", base, 2)).toBe("unread_other");
    expect(pluralKey("fr", base, 0)).toBe("unread_one");
    expect(pluralKey("fr", base, 1)).toBe("unread_one");
    expect(pluralKey("fr", base, 2)).toBe("unread_other");
    expect(pluralKey("ja", base, 1)).toBe("unread_other");
    expect(pluralKey("zh-Hans", base, 1)).toBe("unread_other");
    expect(pluralKey("de", base, 1)).toBe("unread_one");
  });

  it("makes complete sentences with translate", () => {
    expect(translate("en", pluralKey("en", "tool_calls" as PluralBase, 3), { count: 3 })).toBe("3 tool calls");
    expect(translate("en", pluralKey("en", "tool_calls" as PluralBase, 1), { count: 1 })).toBe("1 tool call");
  });
});
