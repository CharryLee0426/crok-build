import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { listDocs, loadDoc, plainText, readDoc, screenshotFile, screenshotManifest, searchDocs, translationsOf } from "@/lib/docs/content";
import { figureIndex } from "@/lib/docs/render";
import type { MdNode } from "@/lib/docs/render";

/**
 * How the online docs load a page (lib/docs/content.ts), on a small content tree of its own: the English fallback,
 * anchors shared across languages, the summary and outline, screenshots per language, the list of guides and the
 * search; and where a screenshot goes in a page (figureIndex in lib/docs/render.tsx).
 */

const root = mkdtempSync(join(tmpdir(), "crok-docs-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));

function write(path: string, ...lines: string[]) {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), lines.join("\n"));
}

write("en/README.md", "# Crok Build User Guide", "", "Learn how to use Crok.", "", "## Tier 1", "", "Start here.");
write(
  "en/01-getting-started.md",
  "# Getting Started",
  "",
  "Crok is a *terminal* assistant. It reads [files](10-hooks.md).",
  "",
  "## First Steps",
  "",
  "Run `crok`:",
  "",
  "```bash",
  "crok",
  "```",
  "",
  "## First Steps",
  "",
  "Again.",
);
write(
  "fr/01-getting-started.md",
  "# Bien démarrer",
  "",
  "Crok est un assistant de *terminal*. Il lit des [fichiers](10-hooks.md).",
  "",
  "## Premiers pas",
  "",
  "Lancez `crok` :",
  "",
  "```bash",
  "crok",
  "```",
  "",
  "## Premiers pas",
  "",
  "Encore.",
);
write("en/10-hooks.md", "# Hooks", "", "Hooks run commands when the agent uses a tool.", "", "## Matchers", "", "A matcher picks the tool. Terminal commands match `Bash`.");
write("zh-Hans/10-hooks.md", "# 钩子", "", "钩子会在智能体使用工具时运行命令。", "", "## 匹配器", "", "匹配器用来选择工具。");
write(
  "screenshots.json",
  JSON.stringify({
    guides: {
      "01-getting-started": [
        { src: "tui-welcome.{lang}.png", width: 10, height: 5, after: "first-steps", caption: { en: "Welcome", fr: "Bienvenue" } },
        { src: "web.{lang}.png", langs: ["en", "ja"], width: 4, height: 8, after: "", paragraph: 2, caption: { en: "Web" } },
      ],
    },
  }),
);

describe("readDoc", () => {
  it("reads a guide in a language, or null", () => {
    expect(readDoc("fr", "01-getting-started", root)).toContain("# Bien démarrer");
    expect(readDoc("en", "", root)).toContain("# Crok Build User Guide");
    expect(readDoc("ja", "01-getting-started", root)).toBeNull();
  });
});

describe("loadDoc", () => {
  it("loads a translation with the English guide's anchors", () => {
    const page = loadDoc("fr", "01-getting-started", root);
    expect(page).toMatchObject({ slug: "01-getting-started", lang: "fr", textLang: "fr", title: "Bien démarrer" });
    expect(page?.summary).toBe("Crok est un assistant de terminal. Il lit des fichiers.");
    expect(page?.outline.map((h) => [h.text, h.slug, h.line])).toEqual([
      ["Premiers pas", "first-steps", 3],
      ["Premiers pas", "first-steps-1", 11],
    ]);
    expect(page?.body.split("\n")[3]).toBe("## Premiers pas");
    expect([...(page?.anchors ?? new Map())]).toEqual([
      [0, "getting-started"],
      [4, "first-steps"],
      [12, "first-steps-1"],
    ]);
    expect(page?.markdown.startsWith("# Bien démarrer")).toBe(true);
  });

  it("falls back to English for a guide not translated yet", () => {
    const page = loadDoc("fr", "10-hooks", root);
    expect(page).toMatchObject({ lang: "fr", textLang: "en", title: "Hooks", summary: "Hooks run commands when the agent uses a tool." });
    expect(loadDoc("de", "", root)).toMatchObject({ slug: "", textLang: "en", title: "Crok Build User Guide", summary: "Learn how to use Crok." });
  });

  it("is null for a guide that is not in the docs or has no English text", () => {
    expect(loadDoc("en", "99-nope", root)).toBeNull();
    expect(loadDoc("en", "11-custom-models", root)).toBeNull();
  });

  it("gives each screenshot the page's language file and caption", () => {
    expect(loadDoc("fr", "01-getting-started", root)?.screenshots).toEqual([
      expect.objectContaining({ src: "tui-welcome.fr.png", alt: "Bienvenue", after: "first-steps", width: 10, height: 5 }),
      // web.png exists in English and Japanese only; captions fall back to English.
      expect.objectContaining({ src: "web.en.png", alt: "Web", paragraph: 2 }),
    ]);
    expect(loadDoc("ja", "01-getting-started", root)?.screenshots.map((s) => [s.src, s.alt])).toEqual([
      ["tui-welcome.ja.png", "Welcome"],
      ["web.ja.png", "Web"],
    ]);
    expect(loadDoc("en", "10-hooks", root)?.screenshots).toEqual([]);
  });
});

describe("screenshots", () => {
  it("reads the manifest, empty when there is none", () => {
    expect(Object.keys(screenshotManifest(root))).toEqual(["01-getting-started"]);
    expect(screenshotManifest(join(root, "missing"))).toEqual({});
  });

  it("resolves {lang} to a language the screenshot has, else English", () => {
    expect(screenshotFile({ src: "a.{lang}.png" }, "zh-Hans")).toBe("a.zh-Hans.png");
    expect(screenshotFile({ src: "a.{lang}.png", langs: ["en", "de"] }, "de")).toBe("a.de.png");
    expect(screenshotFile({ src: "a.{lang}.png", langs: ["en", "de"] }, "fr")).toBe("a.en.png");
    expect(screenshotFile({ src: "plain.png" }, "ja")).toBe("plain.png");
  });
});

describe("listDocs and translationsOf", () => {
  it("lists the guides that exist, marking the ones shown in English", () => {
    expect(listDocs("fr", root)).toEqual([
      { slug: "01-getting-started", title: "Bien démarrer", summary: "Crok est un assistant de terminal. Il lit des fichiers.", translated: true },
      { slug: "10-hooks", title: "Hooks", summary: "Hooks run commands when the agent uses a tool.", translated: false },
    ]);
  });

  it("names the languages a guide is translated into", () => {
    expect(translationsOf("01-getting-started", root)).toEqual(["en", "fr"]);
    expect(translationsOf("10-hooks", root)).toEqual(["en", "zh-Hans"]);
  });
});

describe("searchDocs", () => {
  it("finds nothing for an empty query or an unknown word", () => {
    expect(searchDocs("en", "   ", root)).toEqual([]);
    expect(searchDocs("en", "zzzz", root)).toEqual([]);
  });

  it("ranks a match in the title above one in the text", () => {
    const hits = searchDocs("en", "HOOKS", root);
    expect(hits.map((h) => [h.slug, h.score])).toEqual([
      ["10-hooks", 21],
      ["01-getting-started", 1],
    ]);
    expect(hits[0]).toMatchObject({ title: "Hooks", anchor: null, section: null, snippet: "Hooks run commands when the agent uses a tool." });
  });

  it("needs every word and points at the section of the first", () => {
    const hits = searchDocs("en", "matcher tool", root);
    expect(hits).toHaveLength(1);
    expect(hits[0]).toMatchObject({ slug: "10-hooks", anchor: "matchers", section: "Matchers" });
  });

  it("searches the page's language, English where a guide is not translated", () => {
    expect(searchDocs("fr", "terminal", root).map((h) => h.slug)).toEqual(["01-getting-started", "10-hooks"]);
    expect(searchDocs("fr", "démarrer", root).map((h) => h.slug)).toEqual(["01-getting-started"]);
    expect(searchDocs("en", "démarrer", root)).toEqual([]);
  });

  it("matches Chinese as written, with the English anchor", () => {
    expect(searchDocs("zh-Hans", "匹配器", root)).toEqual([
      expect.objectContaining({ slug: "10-hooks", title: "钩子", anchor: "matchers", section: "匹配器", snippet: "匹配器" }),
    ]);
  });

  it("stops at the limit", () => {
    expect(searchDocs("en", "hooks", root, 1)).toHaveLength(1);
  });
});

describe("plainText", () => {
  it("reduces Markdown to its words", () => {
    expect(plainText("## A **bold** [link](x.md) and ![img](a.png) with `code` and *em*")).toBe("A bold link and img with code and em");
    expect(plainText("> quoted\n- item\n1. first\n| a | b |")).toBe("quoted\nitem\nfirst\n a b");
  });
});

describe("figureIndex", () => {
  const heading = (id: string, depth = 2): MdNode => ({ type: "heading", depth, data: { hProperties: { id } } });
  const p = (text: string): MdNode => ({ type: "paragraph", children: [{ type: "text", value: text }] });
  const node = (type: string): MdNode => ({ type });
  const doc: MdNode[] = [
    p("Intro."), // 0
    heading("setup"), // 1
    p("Run this:"), // 2
    node("code"), // 3
    p("Then this."), // 4
    p("And this."), // 5
    heading("details", 3), // 6
    p("Nested."), // 7
    heading("empty"), // 8
    node("table"), // 9
    heading("ends-with-colon"), // 10
    p("See below:"), // 11
    heading("cjk"), // 12
    p("如下所示："), // 13
    node("list"), // 14
  ];

  it("puts a screenshot after the first paragraph of the page or of a section", () => {
    expect(figureIndex(doc, { after: "" })).toBe(1);
    expect(figureIndex(doc, { after: "details" })).toBe(8);
  });

  it("keeps a paragraph that ends in a colon with the block it introduces", () => {
    expect(figureIndex(doc, { after: "setup" })).toBe(4);
    expect(figureIndex(doc, { after: "cjk" })).toBe(15);
    // Nothing to introduce before the next heading.
    expect(figureIndex(doc, { after: "ends-with-colon" })).toBe(12);
  });

  it("counts paragraphs within the section only", () => {
    expect(figureIndex(doc, { after: "setup", paragraph: 2 })).toBe(5);
    expect(figureIndex(doc, { after: "setup", paragraph: 3 })).toBe(6);
    // A section with fewer paragraphs takes it after its last one.
    expect(figureIndex(doc, { after: "setup", paragraph: 9 })).toBe(6);
  });

  it("goes right under a heading with no paragraph, and nowhere for an unknown heading", () => {
    expect(figureIndex(doc, { after: "empty" })).toBe(9);
    expect(figureIndex(doc, { after: "missing" })).toBeNull();
  });

  it("keeps screenshots for the same place in order", () => {
    const withFigure = [...doc.slice(0, 1), node("docsFigure"), ...doc.slice(1)];
    expect(figureIndex(withFigure, { after: "" })).toBe(2);
  });
});
