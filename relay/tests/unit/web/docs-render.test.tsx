import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { loadDoc, screenshotManifest } from "@/lib/docs/content";
import type { DocPage } from "@/lib/docs/content";
import { renderDoc } from "@/lib/docs/render";
import { headings } from "@/lib/docs/structure";
import { LANGS, translate } from "@/lib/i18n";
import type { Lang } from "@/lib/i18n";

/**
 * How a guide renders (lib/docs/render.tsx), on the static HTML of the real pages: anchors shared by every language,
 * links between guides kept in the page's language, code with a copy button, tables, the screenshots in the same place
 * in every language, and the safety rules (no raw HTML, links only for http(s), mailto, the site and anchors).
 */

const html = (page: DocPage | null) => {
  if (!page) throw new Error("no such page");
  return renderToStaticMarkup(<>{renderDoc(page)}</>);
};
const page = (lang: Lang, slug: string) => html(loadDoc(lang, slug));

/** For each figure: the heading it follows and the element that closes just before it. */
function figures(markup: string) {
  return [...markup.matchAll(/<figure/g)].map((match) => {
    const before = markup.slice(0, match.index);
    const heading = [...before.matchAll(/<h[2-6] id="([^"]+)"/g)].pop()?.[1] ?? "";
    const closing = [...before.matchAll(/<\/(\w+)>/g)].pop()?.[1] ?? "";
    const src = /<img src="([^"]+)"/.exec(markup.slice(match.index))?.[1];
    return { heading, closing, src };
  });
}

describe("screenshots in the pages", () => {
  const guides = Object.entries(screenshotManifest()).map(([guide, shots]) => ({ slug: guide === "README" ? "" : guide, shots }));

  it.each(guides.map((g) => [g.slug || "README", g] as const))("%s shows its screenshots in the same place in every language", (_name, { slug, shots }) => {
    const english = figures(page("en", slug));
    expect(english.map((f) => f.heading)).toEqual(shots.map((s) => s.after));
    for (const lang of LANGS) {
      const found = figures(page(lang, slug));
      expect(found.map((f) => f.src), lang).toEqual(shots.map((s) => `/docs/screenshots/${s.src.replace("{lang}", lang)}`));
      expect(found.map(({ heading, closing }) => ({ heading, closing })), lang).toEqual(english.map(({ heading, closing }) => ({ heading, closing })));
    }
  });

  it("gives each screenshot its caption as alt text and a link to the full size", () => {
    const markup = page("ja", "16-subagents");
    const shot = screenshotManifest()["16-subagents"][0];
    const caption = shot.caption.ja ?? "";
    expect(markup).toContain(
      `<a href="/docs/screenshots/tui-agents.ja.png" class="docs-figure-link" target="_blank" rel="noopener" aria-label="${translate("ja", "docs_screenshot_open")}">`,
    );
    expect(markup).toContain(`alt="${caption}" width="${shot.width}" height="${shot.height}" loading="lazy" decoding="async"`);
    expect(markup).toContain(`<figcaption>${caption}</figcaption>`);
  });
});

describe("a rendered guide", () => {
  const markup = page("ja", "16-subagents");

  it("leaves the title to the page and gives every heading the English anchor", () => {
    expect(markup).not.toContain("<h1");
    const english = headings(loadDoc("en", "16-subagents")?.markdown ?? "").slice(1);
    const ids = [...markup.matchAll(/<h([2-6]) id="([^"]+)" class="docs-heading">/g)].map((m) => m[2]);
    expect(ids).toEqual(english.map((h) => h.slug));
    expect(markup).toContain(`<a href="#agents-vs-personas" class="docs-anchor" aria-label="${translate("ja", "docs_anchor")}">#</a>`);
  });

  it("keeps links between guides in the page's language", () => {
    const start = page("ja", "01-getting-started");
    expect(start).toContain('href="/docs/ja/03-keyboard-shortcuts#escape"');
    expect(start).toContain('href="/docs/ja/27-grok-clone"');
    expect(start).not.toMatch(/href="[^"]*\.md/);
  });

  it("opens links into the repository and the web in a new tab", () => {
    const remote = page("de", "30-remote-control");
    expect(remote).toContain('<a href="https://github.com/CharryLee0426/crok-build/blob/main/relay" target="_blank" rel="noopener noreferrer" class="docs-external">');
  });

  it("draws code with its language, highlighting and a copy button in the page's language", () => {
    const start = page("fr", "01-getting-started");
    expect(start).toContain('<div class="md-code"><div class="md-code-head"><span class="md-code-lang">bash</span>');
    expect(start).toContain(`aria-label="${translate("fr", "docs_copy_code")}"`);
    expect(start).toMatch(/<code class="hljs language-bash">/);
  });

  it("wraps tables so they scroll", () => {
    expect(markup).toContain('<div class="md-table"><table>');
  });
});

describe("Markdown a guide could contain", () => {
  const synthetic = (markdown: string, lang: Lang = "en"): string =>
    html({
      slug: "x",
      lang,
      textLang: lang,
      title: "X",
      summary: "",
      body: markdown,
      outline: [],
      anchors: new Map(),
      markdown: `# X\n\n${markdown}`,
      screenshots: [],
    });

  it("shows raw HTML as text, never as HTML", () => {
    const out = synthetic('<script>alert(1)</script>\n\nInline <img src=x onerror="alert(2)"> and <name>.');
    expect(out).not.toContain("<script");
    expect(out).not.toContain("<img src=");
    expect(out).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(out).toContain("&lt;name&gt;");
  });

  it("does not follow links with other schemes", () => {
    const out = synthetic("[a](javascript:alert(1)) [b](data:text/html,x) [c](mailto:me@example.com)");
    expect(out).not.toContain("javascript:");
    expect(out).not.toContain("data:text");
    expect(out).toContain("<span>a</span>");
    expect(out).toContain('<a href="mailto:me@example.com" target="_blank" rel="noopener noreferrer" class="docs-external">c</a>');
  });

  it("shows images from the site or https, and only the alt text of others", () => {
    const out = synthetic("![site](/docs/screenshots/a.png) ![web](https://example.com/b.png) ![local](img/c.png) ![plain](http://example.com/d.png)");
    expect(out).toContain('<img src="/docs/screenshots/a.png" alt="site"');
    expect(out).toContain('<img src="https://example.com/b.png" alt="web"');
    expect(out).toContain("<span>local</span>");
    expect(out).toContain("<span>plain</span>");
  });

  it("supports GitHub's extensions: task lists, strikethrough, autolinks and footnotes", () => {
    const out = synthetic("- [x] done\n- [ ] open\n\n~~old~~ www.example.com\n\nA note[^1].\n\n[^1]: The note.", "zh-Hans");
    expect(out).toContain('<span class="md-task">☑</span>');
    expect(out).toContain('<span class="md-task">☐</span>');
    expect(out).toContain("<del>old</del>");
    expect(out).toContain('href="http://www.example.com"');
    expect(out).toContain(translate("zh-Hans", "docs_footnotes"));
    expect(out).toContain("data-footnote-ref");
  });

  it("gives a heading no anchor list knows GitHub's anchor, de-duplicated by the scan only", () => {
    const out = synthetic("## Hello World\n\ntext");
    expect(out).toContain('<h2 id="hello-world" class="docs-heading">');
  });
});
