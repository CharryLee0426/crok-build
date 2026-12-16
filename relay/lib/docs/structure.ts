/**
 * The shape of a guide's Markdown, read without a Markdown parser: its headings (with GitHub's anchors), fenced code
 * blocks, link targets and table rows. Pure, so the site, the translation check (scripts/check-docs.mjs) and the tests
 * share it.
 *
 * Translations keep the English guide's headings one for one (scripts/check-docs.mjs enforces it), so a translated
 * heading takes the English heading's anchor: `10-hooks.md#matchers` then lands on the same section in every language.
 */

export type Heading = { depth: number; text: string; slug: string; line: number };

const FENCE = /^ {0,3}(`{3,}|~{3,})(.*)$/;
const ATX = /^ {0,3}(#{1,6})[ \t]+(.*?)(?:[ \t]+#+)?[ \t]*$/;
/** `## Title {#anchor}`: an explicit anchor, kept by translations that want to name one. */
const EXPLICIT_ID = /[ \t]*\{#([A-Za-z0-9_-]+)\}[ \t]*$/;

/** Lines outside fenced code blocks, with their index; the fences themselves are reported separately. */
export function scanLines(markdown: string): { prose: { line: number; text: string }[]; fences: string[] } {
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
  const prose: { line: number; text: string }[] = [];
  const fences: string[] = [];
  let open: { marker: string; body: string[]; info: string } | null = null;
  lines.forEach((text, line) => {
    const fence = FENCE.exec(text);
    if (open) {
      const closing = fence && fence[1][0] === open.marker[0] && fence[1].length >= open.marker.length && !fence[2].trim();
      if (closing) {
        fences.push(`${open.info}\n${open.body.join("\n")}`);
        open = null;
      } else {
        open.body.push(text);
      }
      return;
    }
    if (fence && !(fence[1][0] === "`" && fence[2].includes("`"))) {
      open = { marker: fence[1], body: [], info: fence[2].trim() };
      return;
    }
    prose.push({ line, text });
  });
  if (open) fences.push(`${(open as { info: string }).info}\n${(open as { body: string[] }).body.join("\n")}`);
  return { prose, fences };
}

/** Inline HTML the site draws as HTML; any other `<tag>` in a guide is a placeholder shown as text (`<name>`). */
export const INLINE_HTML = /^<\/?(kbd|br|sub|sup|b|i|em|strong|code|mark|small|s|u|details|summary)(\s[^>]*)?\/?>$/i;

/** A heading's visible text: inline code, emphasis and links reduced to their words. */
export function headingText(raw: string): string {
  return raw
    .replace(EXPLICIT_ID, "")
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/(\*\*|__)(.*?)\1/g, "$2")
    .replace(/(^|[^\w*])\*(?!\s)(.*?[^\s])\*(?![\w*])/g, "$1$2")
    .replace(/(^|[^\w])_(?!\s)(.*?[^\s])_(?!\w)/g, "$1$2")
    .replace(/<[^>]+>/g, (tag) => (INLINE_HTML.test(tag) ? "" : tag))
    .trim();
}

/** GitHub's heading anchor: lower case, punctuation dropped (letters, marks, digits, `_` and `-` stay), spaces to `-`. */
export function githubSlug(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\p{Pc} -]/gu, "")
    .replace(/ /g, "-");
}

/** GitHub's de-duplication (github-slugger): the second "Examples" is `examples-1`, the third `examples-2`. */
export class Slugger {
  private occurrences = new Map<string, number>();
  slug(text: string): string {
    const original = githubSlug(text);
    let slug = original;
    while (this.occurrences.has(slug)) {
      const next = (this.occurrences.get(original) ?? 0) + 1;
      this.occurrences.set(original, next);
      slug = `${original}-${next}`;
    }
    this.occurrences.set(slug, 0);
    return slug;
  }
}

/** Every ATX heading outside code, in order, with GitHub's anchors (or an explicit `{#anchor}`). */
export function headings(markdown: string): Heading[] {
  const slugger = new Slugger();
  const out: Heading[] = [];
  for (const { line, text } of scanLines(markdown).prose) {
    const match = ATX.exec(text);
    if (!match) continue;
    const raw = match[2];
    const explicit = EXPLICIT_ID.exec(raw)?.[1];
    const visible = headingText(raw);
    const slug = explicit ?? slugger.slug(visible);
    out.push({ depth: match[1].length, text: visible, slug, line });
  }
  return out;
}

/**
 * The anchors a translated guide's headings take: the English guide's, heading for heading, when the two have the
 * same outline; otherwise the translation's own (a translation that does not match is reported by the checks).
 */
export function alignedSlugs(english: readonly Heading[], translated: readonly Heading[]): string[] {
  const same = english.length === translated.length && english.every((h, i) => h.depth === translated[i].depth);
  return translated.map((h, i) => (same ? english[i].slug : h.slug));
}

/** The link and image targets in prose (`[text](target)`), in order; code is skipped. */
export function linkTargets(markdown: string): string[] {
  const out: string[] = [];
  for (const { text } of scanLines(markdown).prose) {
    const prose = text.replace(/`[^`]*`/g, "");
    for (const match of prose.matchAll(/\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g)) out.push(match[1]);
  }
  return out;
}

/** The number of table rows (lines that start with `|`) outside code. */
export function tableRows(markdown: string): number {
  return scanLines(markdown).prose.filter(({ text }) => /^\s*\|/.test(text)).length;
}

/** The inline code spans in prose, in order. */
export function inlineCode(markdown: string): string[] {
  const out: string[] = [];
  for (const { text } of scanLines(markdown).prose) for (const match of text.matchAll(/(`+)([^`]|[^`].*?[^`])\1(?!`)/g)) out.push(match[2]);
  return out;
}

export type StructureProblem = { kind: "headings" | "code" | "links" | "tables"; detail: string };

/**
 * How a translation's structure differs from the English guide's: the outline (heading levels in order), the fenced
 * code (identical), the link targets (identical, in order) and the number of table rows. Empty when it matches.
 */
export function compareStructure(english: string, translated: string): StructureProblem[] {
  const problems: StructureProblem[] = [];
  const a = headings(english);
  const b = headings(translated);
  if (a.length !== b.length || a.some((h, i) => h.depth !== b[i].depth)) {
    const at = a.findIndex((h, i) => !b[i] || h.depth !== b[i].depth);
    const where = at >= 0 ? at : Math.min(a.length, b.length);
    problems.push({
      kind: "headings",
      detail: `outline differs: English has ${a.length} headings, translation ${b.length}; first difference at heading ${where + 1} (English "${a[where]?.text ?? "—"}" h${a[where]?.depth ?? "?"}, translation "${b[where]?.text ?? "—"}" h${b[where]?.depth ?? "?"})`,
    });
  }
  const fa = scanLines(english).fences;
  const fb = scanLines(translated).fences;
  if (fa.length !== fb.length) problems.push({ kind: "code", detail: `English has ${fa.length} code blocks, translation ${fb.length}` });
  else {
    const changed = fa.findIndex((block, i) => block !== fb[i]);
    if (changed >= 0) problems.push({ kind: "code", detail: `code block ${changed + 1} changed:\n${fa[changed].slice(0, 200)}\n---\n${fb[changed].slice(0, 200)}` });
  }
  const la = linkTargets(english);
  const lb = linkTargets(translated);
  if (la.length !== lb.length || la.some((l, i) => l !== lb[i])) {
    const at = la.findIndex((l, i) => l !== lb[i]);
    problems.push({ kind: "links", detail: `link targets differ (English ${la.length}, translation ${lb.length}); first difference: ${la[at] ?? "—"} vs ${lb[at] ?? "—"}` });
  }
  const ta = tableRows(english);
  const tb = tableRows(translated);
  if (ta !== tb) problems.push({ kind: "tables", detail: `English has ${ta} table rows, translation ${tb}` });
  return problems;
}

/** Common words that tell the Latin-script languages apart, scored over a guide's prose. */
const STOPWORDS: Record<"en" | "es" | "fr" | "de", ReadonlySet<string>> = {
  en: new Set(["the", "and", "to", "of", "is", "you", "for", "that", "with", "it", "this", "are", "when", "your", "can", "or", "an", "be", "on", "from"]),
  es: new Set(["el", "los", "las", "y", "del", "una", "para", "con", "por", "se", "al", "puedes", "cuando", "también", "como", "más", "tu", "sin", "pero", "está"]),
  fr: new Set(["le", "les", "des", "et", "une", "est", "pour", "dans", "du", "vous", "sur", "avec", "pas", "ce", "qui", "au", "votre", "être", "aux", "peut"]),
  de: new Set(["der", "die", "das", "und", "ist", "nicht", "mit", "ein", "eine", "den", "dem", "für", "sie", "zu", "auf", "von", "wird", "auch", "oder", "wenn"]),
};

/**
 * The language a guide's prose is written in, from its letters and common words: `ja` with kana, `zh-Hans` with Han
 * characters and no kana, else the Latin-script language whose common words occur most. Code, links and inline code
 * (which stay English in every language) are left out. For the translation check: a guide must be in its folder's
 * language.
 */
export function proseLanguage(markdown: string): "en" | "zh-Hans" | "ja" | "es" | "fr" | "de" {
  const prose = scanLines(markdown)
    .prose.map(({ text }) => text)
    .join("\n")
    .replace(/`[^`]*`/g, " ")
    .replace(/\]\([^)]*\)/g, "]")
    .replace(/<[^>]+>/g, " ");
  const kana = prose.match(/[\p{Script=Hiragana}\p{Script=Katakana}]/gu)?.length ?? 0;
  const han = prose.match(/\p{Script=Han}/gu)?.length ?? 0;
  if (kana >= 20 && kana >= (han + kana) * 0.1) return "ja";
  if (han >= 40) return "zh-Hans";
  const words = prose.toLowerCase().match(/\p{L}+/gu) ?? [];
  let best: "en" | "es" | "fr" | "de" = "en";
  let bestScore = -1;
  for (const lang of ["en", "es", "fr", "de"] as const) {
    const score = words.reduce((sum, word) => sum + (STOPWORDS[lang].has(word) ? 1 : 0), 0);
    if (score > bestScore) {
      best = lang;
      bestScore = score;
    }
  }
  return best;
}
