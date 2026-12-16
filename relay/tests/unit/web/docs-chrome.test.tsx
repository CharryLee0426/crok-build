import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { DOCS_SOURCE } from "@/lib/docs/manifest";
import { LANG_NAMES, translate } from "@/lib/i18n";

/**
 * The online docs' frame, rendered on the server (components/docs/DocsChrome.tsx): the search form, the table of
 * contents, the previous / next links, the notice on a guide shown in English and where "View the source" goes.
 */

vi.mock("next/navigation", () => ({ usePathname: () => "/docs/fr/10-hooks", useRouter: () => ({ push: () => {} }) }));
const { DocsFooter, DocsHeader, DocsPager, DocsSearchForm, DocsToc, FallbackNotice, sourceURL } = await import("@/components/docs/DocsChrome");

const html = (node: React.ReactNode) => renderToStaticMarkup(<>{node}</>);

describe("DocsSearchForm", () => {
  it("searches the docs in the page's language with a GET form", () => {
    const out = html(<DocsSearchForm lang="fr" query="hooks" />);
    const form = /<form[^>]*>/.exec(out)?.[0] ?? "";
    expect(form).toContain('action="/docs/fr"');
    expect(form).toContain('method="get"');
    expect(form).toContain('role="search"');
    expect(out).toContain('name="q"');
    expect(out).toContain('value="hooks"');
    expect(out).toContain(`aria-label="${translate("fr", "docs_search")}"`);
  });
});

describe("DocsHeader and DocsFooter", () => {
  it("link home, to the docs home in the page's language and to the repository", () => {
    const header = html(<DocsHeader lang="ja" />);
    expect(header).toContain('href="/docs/ja"');
    expect(header).toContain(translate("ja", "docs_title"));
    expect(header).toContain('href="https://github.com/CharryLee0426/crok-build"');
    expect(header).toContain('data-testid="docs-language"');
    const footer = html(<DocsFooter lang="ja" />);
    expect(footer).toContain('href="/"');
    expect(footer).toContain(translate("ja", "app_name"));
  });
});

describe("DocsToc", () => {
  const h = (depth: number, text: string, slug: string, line: number) => ({ depth, text, slug, line });

  it("lists the h2 and h3 sections, indenting h3", () => {
    const out = html(<DocsToc lang="de" outline={[h(2, "Setup", "setup", 1), h(3, "Details", "details", 4), h(4, "Deep", "deep", 6), h(2, "Más", "más", 9)]} />);
    expect(out).toContain(`aria-label="${translate("de", "docs_on_this_page")}"`);
    expect([...out.matchAll(/href="#([^"]+)"/g)].map((m) => m[1])).toEqual(["setup", "details", "más"]);
    expect(out).toContain('<li class="pl-3"><a href="#details"');
  });

  it("is left out for a page with fewer than two sections", () => {
    expect(html(<DocsToc lang="en" outline={[h(2, "Only", "only", 1), h(4, "Deep", "deep", 3)]} />)).toBe("");
  });
});

describe("DocsPager", () => {
  it("links the guides before and after", () => {
    const out = html(<DocsPager lang="es" previous={{ slug: "09-plugins", title: "Plugins" }} next={{ slug: "11-custom-models", title: "Modelos" }} />);
    const links = [...out.matchAll(/<a [^>]*>/g)].map((m) => m[0]);
    expect(links).toHaveLength(2);
    expect(links[0]).toMatch(/rel="prev"/);
    expect(links[0]).toMatch(/data-testid="docs-previous"/);
    expect(links[0]).toMatch(/href="\/docs\/es\/09-plugins"/);
    expect(links[1]).toMatch(/rel="next"/);
    expect(links[1]).toMatch(/data-testid="docs-next"/);
    expect(links[1]).toMatch(/href="\/docs\/es\/11-custom-models"/);
    expect(out).toContain(translate("es", "docs_previous"));
    expect(out).toContain(translate("es", "docs_next"));
  });

  it("shows only the side there is, or nothing", () => {
    const first = html(<DocsPager lang="en" previous={null} next={{ slug: "02-authentication", title: "Authentication" }} />);
    expect(first).not.toContain("docs-previous");
    expect(first).toContain("docs-next");
    expect(html(<DocsPager lang="en" previous={null} next={null} />)).toBe("");
  });
});

describe("FallbackNotice and sourceURL", () => {
  it("says the guide is shown in English, naming the language asked for", () => {
    const out = html(<FallbackNotice lang="zh-Hans" />);
    expect(out).toContain('role="note"');
    expect(out).toContain(translate("zh-Hans", "docs_fallback", { language: LANG_NAMES["zh-Hans"] }));
    expect(out).toContain(LANG_NAMES["zh-Hans"]);
  });

  it("points at the English guide in the crate, or the translation under relay/", () => {
    expect(sourceURL("en", "en", "10-hooks.md")).toBe(`${DOCS_SOURCE}/10-hooks.md`);
    expect(sourceURL("ja", "en", "10-hooks.md")).toBe(`${DOCS_SOURCE}/10-hooks.md`);
    expect(sourceURL("ja", "ja", "10-hooks.md")).toBe("https://github.com/CharryLee0426/crok-build/blob/main/relay/content/docs/ja/10-hooks.md");
  });
});
