import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { I18nProvider } from "@/components/I18nProvider";
import { HIGHLIGHT, renderMarkdown } from "@/lib/markdown";

/**
 * How assistant replies render (lib/markdown.tsx), checked on the static HTML React produces: GitHub-flavoured
 * Markdown with hard line breaks, highlighted code with a copy button, KaTeX math with a source fallback, and the
 * safety rules (no raw HTML, no images fetched, links only for http(s) and mailto).
 */

function html(source: string): string {
  return renderToStaticMarkup(
    <I18nProvider initialLang="en" initialChoice="en" fixed>
      {renderMarkdown(source)}
    </I18nProvider>,
  );
}

/** The visible text of some HTML, tags dropped and entities for <>& decoded. */
function text(markup: string): string {
  return markup
    .replace(/<[^>]+>/g, "")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&amp;/g, "&");
}

describe("renderMarkdown: text", () => {
  it("renders paragraphs, emphasis, and inline code", () => {
    const out = html("Hello **bold** and *it* and `code`.\n\nSecond paragraph.");
    expect(out).toContain("<strong>bold</strong>");
    expect(out).toContain("<em>it</em>");
    expect(out).toContain("<code>code</code>");
    expect(out.match(/<p>/g)).toHaveLength(2);
  });

  it("keeps a single newline as a line break", () => {
    expect(html("one\ntwo")).toBe("<p>one<br/>\ntwo</p>");
  });

  it("renders headings, lists, quotes, and rules", () => {
    const out = html("# Title\n\n- a\n- b\n\n1. first\n\n> quoted\n\n---");
    expect(out).toContain("<h1>Title</h1>");
    expect(out).toMatch(/<ul>\s*<li>a<\/li>\s*<li>b<\/li>\s*<\/ul>/);
    expect(out).toContain("<ol>");
    expect(out).toContain("<blockquote>");
    expect(out).toContain("<hr/>");
  });

  it("renders strikethrough and bare URLs (GFM)", () => {
    const out = html("~~gone~~ see https://example.com");
    expect(out).toContain("<del>gone</del>");
    expect(out).toContain('<a href="https://example.com" target="_blank" rel="noopener noreferrer nofollow">');
  });

  it("renders nothing for an empty reply", () => {
    expect(html("")).toBe("");
  });
});

describe("renderMarkdown: safety", () => {
  it("shows raw HTML as its text", () => {
    const out = html('<script>alert(1)</script>\n\nInline <b onclick="x()">b</b> here');
    expect(out).not.toContain("<script>");
    expect(out).not.toContain("<b ");
    expect(out).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(text(out)).toContain('Inline <b onclick="x()">b</b> here');
  });

  it("turns <br> into a line break, inline and on its own line", () => {
    expect(html("a<br>b")).toBe("<p>a<br/>\nb</p>");
    expect(html("a<BR />b")).toBe("<p>a<br/>\nb</p>");
    expect(html("para\n\n<br>\n\nnext")).toBe("<p>para</p>\n<p>next</p>");
  });

  it("keeps a multi-line HTML block as text with its line breaks", () => {
    const out = html("<div>\nhello\n</div>");
    expect(out).toBe("<p>&lt;div&gt;<br/>\nhello<br/>\n&lt;/div&gt;</p>");
  });

  it("links only http(s) and mailto", () => {
    const out = html(
      "[web](https://a.example/x) [plain](http://b.example) [mail](mailto:me@example.com) [js](javascript:alert(1)) [file](/etc/passwd) [rel](docs/readme.md)",
    );
    expect(out).toContain('<a href="https://a.example/x"');
    expect(out).toContain('<a href="http://b.example"');
    expect(out).toContain('<a href="mailto:me@example.com"');
    expect(out).toContain("<span>js</span>");
    expect(out).toContain("<span>file</span>");
    expect(out).toContain("<span>rel</span>");
    expect(out).not.toContain("javascript:");
    expect(out.match(/<a /g)).toHaveLength(3);
  });

  it("opens links in a new tab without referrer or opener", () => {
    expect(html('[x](https://example.com "Title")')).toContain(
      '<a href="https://example.com" title="Title" target="_blank" rel="noopener noreferrer nofollow">x</a>',
    );
  });

  it("never fetches images: they become links labelled with the alt text", () => {
    const out = html('![a chart](https://img.example/c.png "T")');
    expect(out).not.toContain("<img");
    expect(out).toContain('<a href="https://img.example/c.png" title="T" target="_blank"');
    expect(text(out)).toBe("🖼 a chart");
  });

  it("labels an image without alt text by its URL, and an unsafe one as plain text", () => {
    expect(text(html("![](https://img.example/c.png)"))).toBe("🖼 https://img.example/c.png");
    const local = html("![shot](/tmp/shot.png)");
    expect(local).not.toContain("<a ");
    expect(text(local)).toBe("🖼 shot");
  });

  it("keeps an image inside a link as the link's label", () => {
    const out = html("[![logo](https://img.example/l.png)](https://example.com)");
    expect(out.match(/<a /g)).toHaveLength(1);
    expect(out).toContain('<a href="https://example.com"');
    expect(text(out)).toBe("🖼 logo");
  });

  it("labels a reference image too", () => {
    const out = html("![pic][ref]\n\n[ref]: https://img.example/p.png");
    expect(out).not.toContain("<img");
    expect(text(out)).toContain("🖼 pic");
  });
});

describe("renderMarkdown: code", () => {
  it("highlights a known language and shows its name with a copy button", () => {
    const out = html("```ts\nconst x: number = 1;\n```");
    expect(out).toContain('<div class="md-code">');
    expect(out).toContain('<span class="md-code-lang">ts</span>');
    expect(out).toContain('class="hljs language-ts"');
    expect(out).toContain('<span class="hljs-keyword">const</span>');
    expect(out).toContain('<button type="button" class="md-code-copy">');
    expect(out).toContain("<span>Copy</span>");
  });

  it("leaves an unknown language unhighlighted but labelled", () => {
    const out = html("```nosuchlang\nplain <text>\n```");
    expect(out).toContain('<span class="md-code-lang">nosuchlang</span>');
    expect(out).not.toContain("hljs-");
    expect(out).toContain("plain &lt;text&gt;");
  });

  it("shows no language name for an unlabelled block", () => {
    const out = html("```\nraw\n```");
    expect(out).toContain('<span class="md-code-lang"></span>');
  });

  it.each(["python3", "json5", "vue", "objective-c", "dart", "dockerfile", "graphql", "powershell", "scala"])(
    "highlights %s",
    (lang) => {
      const sample =
        lang === "dockerfile"
          ? "FROM node:22\nRUN npm ci"
          : lang === "vue"
            ? '<template><div class="a">x</div></template>'
            : 'import "x"\nclass A { var b = 1 }';
      expect(html("```" + lang + "\n" + sample + "\n```")).toContain("hljs-");
    },
  );

  it("never treats math in code as math", () => {
    const out = html("`$x$` and\n\n```\n$$y$$\n```");
    expect(out).not.toContain("katex");
    expect(out).toContain("<code>$x$</code>");
    expect(text(out)).toContain("$$y$$");
  });
});

describe("HIGHLIGHT", () => {
  it("adds the extra languages and the phone apps' aliases", () => {
    for (const name of ["dart", "dockerfile", "graphql", "powershell", "scala", "typescript", "python"]) {
      expect(HIGHLIGHT.languages, name).toHaveProperty(name);
    }
    expect(HIGHLIGHT.aliases.python).toContain("python3");
    expect(HIGHLIGHT.aliases.ini).toEqual(["cfg", "conf", "properties"]);
  });

  it("defines each grammar once however often it is registered", () => {
    const fn = HIGHLIGHT.languages.json;
    const fakeHljs = { inherit: Object.assign, COMMENT: () => ({}), C_LINE_COMMENT_MODE: {}, C_BLOCK_COMMENT_MODE: {} };
    // biome-ignore lint/suspicious/noExplicitAny: a minimal stand-in for highlight.js's API object.
    const first = fn(fakeHljs as any);
    // biome-ignore lint/suspicious/noExplicitAny: as above.
    expect(fn(fakeHljs as any)).toBe(first);
  });
});

describe("renderMarkdown: math", () => {
  it("renders inline and display math with KaTeX", () => {
    const out = html("Energy $E = mc^2$ and\n\n$$\\int_0^1 x\\,dx$$");
    expect(out).toContain('<span class="md-math">');
    expect(out).toContain('<span class="md-math-display">');
    expect(out).toContain('class="katex"');
    expect(out).toContain('class="katex-display"');
  });

  it("shows TeX that KaTeX cannot render as its source, never an error", () => {
    const out = html("bad $\\unknowncommand{x}$ here");
    expect(out).toContain('<code class="md-math-source">$\\unknowncommand{x}$</code>');
    expect(out).not.toContain("katex-error");
  });

  it("drops the line breaks around a display formula", () => {
    const out = html("before\n$$a+b$$\nafter");
    expect(out).not.toMatch(/<br\/>\s*<span class="md-math-display">/);
    expect(out).not.toMatch(/md-math-display">.*?<\/span><br\/>/s);
    expect(text(out)).toContain("before");
    expect(text(out)).toContain("after");
  });

  it("leaves prices alone", () => {
    const out = html("It costs $5 and $10.");
    expect(out).not.toContain("katex");
    expect(text(out)).toContain("It costs $5 and $10.");
  });

  it("restores math source inside link URLs, titles, and code", () => {
    const out = html("[$x$](https://example.com/$y$)");
    expect(out).toContain('href="https://example.com/$y$"');
  });

  it("keeps formulas rendered by KaTeX free of links", () => {
    const out = html("$\\href{https://evil.example}{x}$");
    expect(out).not.toContain("evil.example\"");
    expect(out).not.toContain("<a ");
  });
});

describe("renderMarkdown: tables and tasks", () => {
  it("wraps tables and caps each cell", () => {
    const out = html("| a | b |\n|:--|--:|\n| 1 | 2 |");
    expect(out).toContain('<div class="md-table"><table>');
    expect(out).toContain('<th style="text-align:left"><div class="md-cell">a</div></th>');
    expect(out).toContain('<td style="text-align:right"><div class="md-cell">2</div></td>');
  });

  it("shows task items as glyphs, not inputs", () => {
    const out = html("- [x] done\n- [ ] todo");
    expect(out).not.toContain("<input");
    expect(out).toContain('<span class="md-task">☑</span>');
    expect(out).toContain('<span class="md-task">☐</span>');
  });
});
