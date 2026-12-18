import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { CONTENT_ROOT, screenshotFile, screenshotManifest } from "@/lib/docs/content";
import { resolveDocLink } from "@/lib/docs/links";
import { DOC_SLUGS, GUIDES_DIR, HOME_FILE, REPO_BLOB } from "@/lib/docs/manifest";
import { compareStructure, headings, linkTargets, proseLanguage, scanLines } from "@/lib/docs/structure";
import { LANGS } from "@/lib/i18n";
import type { Lang } from "@/lib/i18n";

/**
 * The online docs' content as committed (content/docs, public/docs/screenshots): the English copy matches the guides
 * crok ships, every guide is translated into every language with the English structure and in that language, every
 * link and anchor in every language lands somewhere, and the screenshots the manifest places exist in every language
 * at the size it says. scripts/check-docs.mjs and scripts/sync-docs.mjs --check report the same problems by hand.
 */

const FILES = [HOME_FILE, ...DOC_SLUGS.map((slug) => `${slug}.md`)];
const TRANSLATIONS = LANGS.filter((lang) => lang !== "en");
const read = (lang: Lang, file: string) => readFileSync(join(CONTENT_ROOT, lang, file), "utf8");
const REPO = join(process.cwd(), "..");
const SOURCE = join(REPO, GUIDES_DIR);
const SCREENSHOTS = join(process.cwd(), "public/docs/screenshots");

/** The English anchors of each guide (README as ""), which every language's headings take. */
const ANCHORS = new Map(FILES.map((file) => [file === HOME_FILE ? "" : file.replace(/\.md$/, ""), new Set(headings(read("en", file)).map((h) => h.slug))]));

describe("the English copy", () => {
  it.skipIf(!existsSync(SOURCE))("is the guides crok ships, file for file", () => {
    const shipped = readdirSync(SOURCE).filter((f) => f.endsWith(".md")).sort();
    const copied = readdirSync(join(CONTENT_ROOT, "en")).filter((f) => f.endsWith(".md")).sort();
    expect(copied).toEqual(shipped);
    for (const file of shipped) expect(read("en", file), file).toBe(readFileSync(join(SOURCE, file), "utf8"));
  });

  it("starts every guide with its title", () => {
    for (const file of FILES) {
      const list = headings(read("en", file));
      expect(list[0]?.depth, file).toBe(1);
      expect(list.filter((h) => h.depth === 1), file).toHaveLength(1);
    }
  });
});

describe.each(TRANSLATIONS)("the %s translation", (lang) => {
  it("has every guide", () => {
    const present = readdirSync(join(CONTENT_ROOT, lang)).filter((f) => f.endsWith(".md")).sort();
    expect(present).toEqual([...FILES].sort());
  });

  it.each(FILES)("keeps the structure of %s and is written in its language", (file) => {
    const text = read(lang, file);
    expect(compareStructure(read("en", file), text)).toEqual([]);
    expect(proseLanguage(text)).toBe(lang);
    expect(headings(text)[0]?.text.trim()).not.toBe("");
  });
});

/** Setext headings (a line underlined with === or ---) would take an anchor the outline scan does not see. */
function setextHeadings(markdown: string): number[] {
  const found: number[] = [];
  const { prose } = scanLines(markdown);
  prose.forEach(({ line, text }, i) => {
    const previous = prose[i - 1];
    if (!previous || previous.line !== line - 1 || !previous.text.trim()) return;
    if (/^ {0,3}(#|>|[-*+]\s|\d+[.)]\s|\||<|```|~~~|    )/.test(previous.text)) return;
    if (/^ {0,3}(=+|-{2,})\s*$/.test(text)) found.push(line + 1);
  });
  return found;
}

describe.each(LANGS)("the %s guides' Markdown", (lang) => {
  it("has no setext headings", () => {
    for (const file of FILES) expect(setextHeadings(read(lang, file)), `${lang}/${file}`).toEqual([]);
  });

  it("links only to places that exist", () => {
    const broken: string[] = [];
    for (const file of FILES) {
      const own = file === HOME_FILE ? "" : file.replace(/\.md$/, "");
      for (const href of linkTargets(read(lang, file))) {
        const target = resolveDocLink(href, lang);
        const where = `${lang}/${file}: ${href}`;
        if (!target) {
          broken.push(`${where} (not followed)`);
          continue;
        }
        if (target.href.startsWith("#")) {
          if (!ANCHORS.get(own)?.has(target.href.slice(1))) broken.push(`${where} (no such heading)`);
          continue;
        }
        if (target.href.startsWith("/docs/")) {
          const [path, anchor] = target.href.split("#");
          const slug = path.split("/")[3] ?? "";
          if (!ANCHORS.has(slug)) broken.push(`${where} (no such guide)`);
          else if (anchor && !ANCHORS.get(slug)?.has(anchor)) broken.push(`${where} (no such heading in ${slug || "README"})`);
          continue;
        }
        if (target.href.startsWith(`${REPO_BLOB}/`) && existsSync(join(REPO, ".git"))) {
          const path = target.href.slice(REPO_BLOB.length + 1).split("#")[0];
          if (!existsSync(join(REPO, path))) broken.push(`${where} (no ${path} in the repository)`);
        }
      }
    }
    expect(broken).toEqual([]);
  });
});

/** A PNG's size, from its IHDR chunk. */
function pngSize(path: string): { width: number; height: number } {
  const bytes = readFileSync(path);
  expect(bytes.subarray(1, 4).toString("ascii")).toBe("PNG");
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

describe("the screenshots", () => {
  const manifest = screenshotManifest();
  const placed = Object.entries(manifest).flatMap(([guide, shots]) => shots.map((shot) => ({ guide, shot })));

  it("are placed in guides that exist, under headings that exist", () => {
    expect(placed.length).toBeGreaterThan(10);
    for (const { guide, shot } of placed) {
      const slug = guide === "README" ? "" : guide;
      expect(ANCHORS.has(slug), guide).toBe(true);
      if (shot.after) expect(ANCHORS.get(slug)?.has(shot.after), `${guide} → #${shot.after}`).toBe(true);
      if (shot.paragraph !== undefined) expect(shot.paragraph).toBeGreaterThanOrEqual(1);
    }
  });

  it("have a caption in every language", () => {
    for (const { guide, shot } of placed) {
      for (const lang of LANGS) {
        const caption = shot.caption[lang]?.trim() ?? "";
        expect(caption.length, `${guide} ${shot.src} ${lang}`).toBeGreaterThan(10);
        if (lang !== "en") expect(caption, `${guide} ${shot.src} ${lang}`).not.toBe(shot.caption.en);
      }
    }
  });

  it("exist in every language at the size the manifest gives", () => {
    for (const { guide, shot } of placed) {
      expect(shot.src, guide).toContain("{lang}");
      for (const lang of LANGS) {
        const file = join(SCREENSHOTS, screenshotFile(shot, lang));
        expect(existsSync(file), file).toBe(true);
        expect(pngSize(file), file).toEqual({ width: shot.width, height: shot.height });
      }
    }
  });

  it("are all used", () => {
    const used = new Set(placed.flatMap(({ shot }) => LANGS.map((lang) => screenshotFile(shot, lang))));
    const files = readdirSync(SCREENSHOTS).filter((f) => f.endsWith(".png"));
    expect(files.filter((f) => !used.has(f))).toEqual([]);
  });

  it("stay small enough to load quickly", () => {
    for (const file of readdirSync(SCREENSHOTS)) expect(readFileSync(join(SCREENSHOTS, file)).length, file).toBeLessThan(200_000);
  });
});
