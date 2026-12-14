/**
 * convex/lib/o11y/i18n.ts: the o11y pages' words in the six languages. Every entry is complete and keeps its
 * placeholders, and every word the page specs ask for has all five translations.
 */
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, test } from "vitest";
import { STRINGS, nameTranslator, translator } from "../../../../convex/lib/o11y/i18n";
import { PAGES, buildPage } from "../../../../convex/lib/o11y/pages";
import { LANGS } from "../../../../convex/lib/o11y/types";
import { FakeGrafana } from "./fake-grafana";

const OTHERS = LANGS.filter((l) => l !== "en");
type Recorder = { o11yStrings?: Set<string> };

afterEach(() => {
  delete (globalThis as Recorder).o11yStrings;
});

describe("STRINGS", () => {
  test("every word has all five translations, none empty", () => {
    for (const [english, translations] of Object.entries(STRINGS)) {
      for (const lang of OTHERS) {
        expect(translations[lang], `${english} in ${lang}`).toBeTruthy();
      }
    }
  });

  test("translations keep the {placeholders} of the English text", () => {
    for (const [english, translations] of Object.entries(STRINGS)) {
      const wanted = (english.match(/\{\w+\}/g) ?? []).sort();
      for (const lang of OTHERS) {
        expect((translations[lang]?.match(/\{\w+\}/g) ?? []).sort(), `${english} in ${lang}`).toEqual(wanted);
      }
    }
  });

  test("every word the pages ask for is translated", async () => {
    const recorder = new Set<string>();
    (globalThis as Recorder).o11yStrings = recorder;
    for (const id of Object.keys(PAGES)) await buildPage(new FakeGrafana(), id, undefined, "en");
    const sources = ["pages.ts", "read.ts"].map((file) =>
      readFileSync(new URL(`../../../../convex/lib/o11y/${file}`, import.meta.url), "utf8"),
    );
    // Words from the specs themselves (data names such as models are never translated).
    const literal = (word: string) => sources.some((source) => source.includes(JSON.stringify(word)));
    const words = [...recorder].filter(literal);
    expect(words.length).toBeGreaterThan(50);
    const missing = words.filter((word) => OTHERS.some((lang) => !STRINGS[word]?.[lang]));
    expect(missing).toEqual([]);
  });
});

describe("translator", () => {
  test("English is the text itself", () => {
    expect(translator("en")("Spend")).toBe("Spend");
  });

  test("another language looks the word up, and leaves unknown words in English", () => {
    const de = translator("de");
    expect(de("(not set)")).toBe(STRINGS["(not set)"].de);
    expect(de("A word nobody translated")).toBe("A word nobody translated");
  });

  test("records every word asked for while a recorder is set", () => {
    const recorder = new Set<string>();
    (globalThis as Recorder).o11yStrings = recorder;
    translator("en")("one");
    translator("ja")("two");
    expect([...recorder]).toEqual(["one", "two"]);
  });
});

describe("nameTranslator", () => {
  test("English names stay as they are", () => {
    expect(nameTranslator("en")("(not set) · openai")).toBe("(not set) · openai");
  });

  test("each ' · ' part is translated when known", () => {
    const zh = nameTranslator("zh");
    expect(zh("grok-4 · (not set)")).toBe(`grok-4 · ${STRINGS["(not set)"].zh}`);
    expect(zh("grok-4")).toBe("grok-4");
  });
});
