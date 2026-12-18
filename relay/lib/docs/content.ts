/**
 * The online docs' text: content/docs/<lang>/<file>.md, the English guide where a translation is missing, the
 * screenshots content/docs/screenshots.json places in them, and a search over all of it. Reads the files on the
 * server (Node); next.config.ts traces content/docs into the deployment.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { LANGS } from "@/lib/i18n";
import type { Lang } from "@/lib/i18n";
import { DOC_SLUGS, HOME_FILE } from "./manifest";
import { alignedSlugs, headings, scanLines } from "./structure";
import type { Heading } from "./structure";

export const CONTENT_ROOT = join(process.cwd(), "content", "docs");

/**
 * A screenshot placed in a guide: after paragraph `paragraph` (default 1) under the heading whose English anchor is
 * `after` ("" for the guide's top).
 */
export type Screenshot = {
  /** File under public/docs/screenshots; `{lang}` stands for the page's language. */
  src: string;
  /** The languages `src` has a file for, when not all of them; the rest show the English one. */
  langs?: Lang[];
  width: number;
  height: number;
  after: string;
  paragraph?: number;
  /** The caption (and alt text) in each language; English stands in for a missing one. */
  caption: Partial<Record<Lang, string>> & { en: string };
};

/** The screenshot's file for a page in `lang`. */
export function screenshotFile(shot: Pick<Screenshot, "src" | "langs">, lang: Lang): string {
  const own = shot.langs ? shot.langs.includes(lang) : LANGS.includes(lang);
  return shot.src.replaceAll("{lang}", own ? lang : "en");
}

export type DocPage = {
  /** The guide's slug, or "" for the docs home (the README). */
  slug: string;
  /** The language asked for. */
  lang: Lang;
  /** The language of the text: `lang`, or English when the guide has no translation yet. */
  textLang: Lang;
  title: string;
  /** The first paragraph, as plain text. */
  summary: string;
  /** The Markdown after the title. */
  body: string;
  /** Every heading after the title, with its anchor (the English guide's, heading for heading). */
  outline: Heading[];
  /** The anchor of each heading in the whole file by its line in `markdown`, the title included. */
  anchors: Map<number, string>;
  /** The full Markdown, title included. */
  markdown: string;
  screenshots: (Screenshot & { alt: string })[];
};

const fileOf = (slug: string) => (slug ? `${slug}.md` : HOME_FILE);

const cache = new Map<string, string | null>();
const cacheable = process.env.NODE_ENV === "production";

/** One file's text, or null when it is not there. */
export function readDoc(lang: Lang, slug: string, root = CONTENT_ROOT): string | null {
  // content/docs reaches the server through next.config.ts's outputFileTracingIncludes; without these markers the
  // build would trace the whole project for a path it cannot work out.
  const path = join(/*turbopackIgnore: true*/ root, lang, fileOf(slug));
  if (cacheable && cache.has(path)) return cache.get(path) ?? null;
  const text = existsSync(/*turbopackIgnore: true*/ path) ? readFileSync(/*turbopackIgnore: true*/ path, "utf8") : null;
  if (cacheable) cache.set(path, text);
  return text;
}

/** Markdown inline syntax reduced to its words, for summaries, snippets and search. */
export function plainText(markdown: string): string {
  return markdown
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/(\*\*|__)(.*?)\1/g, "$2")
    .replace(/(^|[^\w*])\*(?!\s)(.*?[^\s])\*(?![\w*])/g, "$1$2")
    .replace(/^\s{0,3}(#{1,6}|>|[-*+]|\d+[.)])\s+/gm, "")
    .replace(/\|/g, " ")
    .replace(/[ \t]+/g, " ")
    .trim();
}

function firstParagraph(body: string): string {
  const lines: string[] = [];
  for (const { text } of scanLines(body).prose) {
    const trimmed = text.trim();
    if (!trimmed) {
      if (lines.length) break;
      continue;
    }
    if (/^(#|\||---|```|<)/.test(trimmed)) {
      if (lines.length) break;
      continue;
    }
    lines.push(trimmed);
  }
  return plainText(lines.join(" "));
}

let screenshotCache: Record<string, Screenshot[]> | null = null;

/** content/docs/screenshots.json: the screenshots of each guide, by slug. */
export function screenshotManifest(root = CONTENT_ROOT): Record<string, Screenshot[]> {
  if (cacheable && screenshotCache && root === CONTENT_ROOT) return screenshotCache;
  const path = join(root, "screenshots.json");
  const parsed = existsSync(path) ? (JSON.parse(readFileSync(path, "utf8")) as { guides?: Record<string, Screenshot[]> }) : {};
  const manifest = parsed.guides ?? {};
  if (cacheable && root === CONTENT_ROOT) screenshotCache = manifest;
  return manifest;
}

/** A guide (or with `slug` "", the docs home) in `lang`, falling back to English; null for an unknown guide. */
export function loadDoc(lang: Lang, slug: string, root = CONTENT_ROOT): DocPage | null {
  if (slug && !DOC_SLUGS.includes(slug)) return null;
  const english = readDoc("en", slug, root);
  if (english === null) return null;
  const translated = lang === "en" ? english : readDoc(lang, slug, root);
  const textLang: Lang = translated === null ? "en" : lang;
  const markdown = translated ?? english;
  const own = headings(markdown);
  const slugs = alignedSlugs(headings(english), own);
  const all = own.map((h, i) => ({ ...h, slug: slugs[i] }));
  const titleHeading = all.find((h) => h.depth === 1);
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
  const body = titleHeading ? lines.slice(titleHeading.line + 1).join("\n") : markdown;
  const shots = (screenshotManifest(root)[slug || "README"] ?? []).map((shot) => ({
    ...shot,
    src: screenshotFile(shot, lang),
    alt: shot.caption[lang] ?? shot.caption.en,
  }));
  return {
    slug,
    lang,
    textLang,
    title: titleHeading?.text ?? slug,
    summary: firstParagraph(body),
    body,
    outline: all.filter((h) => h !== titleHeading).map((h) => ({ ...h, line: h.line - (titleHeading ? titleHeading.line + 1 : 0) })),
    anchors: new Map(all.map((h) => [h.line, h.slug])),
    markdown,
    screenshots: shots,
  };
}

export type DocSummary = { slug: string; title: string; summary: string; translated: boolean };

/** Every guide's title and summary in `lang`, in reading order. */
export function listDocs(lang: Lang, root = CONTENT_ROOT): DocSummary[] {
  return DOC_SLUGS.flatMap((slug) => {
    const page = loadDoc(lang, slug, root);
    return page ? [{ slug, title: page.title, summary: page.summary, translated: page.textLang === lang }] : [];
  });
}

/** Which languages have a translation of `slug` (English always does). */
export function translationsOf(slug: string, root = CONTENT_ROOT): Lang[] {
  return LANGS.filter((lang) => lang === "en" || readDoc(lang, slug, root) !== null);
}

export type SearchHit = {
  slug: string;
  title: string;
  /** The section the first match is in, to link straight to it. */
  anchor: string | null;
  section: string | null;
  snippet: string;
  /** The matches' count, the title's counting most. */
  score: number;
};

/** Words to look for: the query split on spaces, lower case; CJK text is matched as written. */
function terms(query: string): string[] {
  return query
    .toLowerCase()
    .split(/\s+/)
    .map((t) => t.trim())
    .filter(Boolean);
}

function count(haystack: string, needle: string): number {
  let n = 0;
  for (let at = haystack.indexOf(needle); at >= 0; at = haystack.indexOf(needle, at + needle.length)) n++;
  return n;
}

/**
 * The guides in `lang` that mention every word of `query`, best first: a match in the title counts most, then in a
 * heading, then in the text. Each hit names the section its first match is in and a snippet around it.
 */
export function searchDocs(lang: Lang, query: string, root = CONTENT_ROOT, limit = 30): SearchHit[] {
  const words = terms(query);
  if (!words.length) return [];
  const hits: SearchHit[] = [];
  for (const slug of DOC_SLUGS) {
    const page = loadDoc(lang, slug, root);
    if (!page) continue;
    const title = page.title.toLowerCase();
    const lines = page.body.split("\n");
    const lower = page.body.toLowerCase();
    if (!words.every((w) => title.includes(w) || lower.includes(w))) continue;
    let score = 0;
    for (const w of words) {
      score += count(title, w) * 20;
      score += page.outline.reduce((sum, h) => sum + count(h.text.toLowerCase(), w), 0) * 5;
      score += count(lower, w);
    }
    // The first line with a match, and the heading above it.
    const first = words[0];
    let matchLine = lines.findIndex((line) => line.toLowerCase().includes(first));
    if (matchLine < 0) matchLine = 0;
    const heading = [...page.outline].reverse().find((h) => h.line <= matchLine) ?? null;
    const text = plainText(lines[matchLine] ?? "");
    const at = Math.max(0, text.toLowerCase().indexOf(first));
    const start = Math.max(0, at - 70);
    const snippet = `${start > 0 ? "…" : ""}${text.slice(start, start + 180)}${start + 180 < text.length ? "…" : ""}`;
    hits.push({
      slug,
      title: page.title,
      anchor: title.includes(first) && matchLine === 0 ? null : heading?.slug ?? null,
      section: heading?.text ?? null,
      snippet: snippet || page.summary,
      score,
    });
  }
  return hits.sort((a, b) => b.score - a.score || DOC_SLUGS.indexOf(a.slug) - DOC_SLUGS.indexOf(b.slug)).slice(0, limit);
}
