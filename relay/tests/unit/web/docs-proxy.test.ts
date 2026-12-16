import { NextRequest } from "next/server";
import { describe, expect, it, vi } from "vitest";
import { DOCS_LANG_HEADER } from "@/lib/lang-header";
import { translate } from "@/lib/i18n";

/**
 * The online docs in the request proxy (proxy.ts): addresses without a language go to the visitor's, other spellings
 * to the canonical one, and a docs page's language reaches the root layout in a request header that a visitor cannot
 * set. Clerk's wrapper is stood in for; the docs part runs as it does inside it. Also the pages' metadata
 * (lib/docs/metadata.ts): canonical address, hreflang alternates and title.
 */

vi.mock("@clerk/nextjs/server", () => ({
  clerkMiddleware: (handler: (auth: unknown, request: NextRequest) => unknown) => (request: NextRequest) => handler({}, request),
}));

const proxy = await import("@/proxy");
const { docsProxy } = proxy;
const { docsMetadata } = await import("@/lib/docs/metadata");

function request(path: string, headers: Record<string, string> = {}) {
  return new NextRequest(new URL(path, "https://crok.chenli.dev"), { headers });
}

/** What a `NextResponse.next({ request: { headers } })` passes on to the page. */
function forwarded(response: Response | undefined) {
  const names = response?.headers.get("x-middleware-override-headers")?.split(",") ?? [];
  return {
    overridden: names.length > 0,
    lang: names.includes(DOCS_LANG_HEADER) ? response?.headers.get(`x-middleware-request-${DOCS_LANG_HEADER}`) : null,
  };
}

describe("docs redirects", () => {
  it("sends /docs to the language of the cookie, else Accept-Language, else English", () => {
    const byCookie = docsProxy(request("/docs", { cookie: "crok-lang=ja", "accept-language": "de" }));
    expect(byCookie?.status).toBe(307);
    expect(byCookie?.headers.get("location")).toBe("https://crok.chenli.dev/docs/ja");
    expect(byCookie?.headers.get("vary")).toBe("Accept-Language, Cookie");

    expect(docsProxy(request("/docs", { "accept-language": "de-DE,de;q=0.9,en;q=0.5" }))?.headers.get("location")).toBe("https://crok.chenli.dev/docs/de");
    expect(docsProxy(request("/docs", { "accept-language": "zh-CN" }))?.headers.get("location")).toBe("https://crok.chenli.dev/docs/zh-Hans");
    expect(docsProxy(request("/docs", { cookie: "crok-lang=klingon", "accept-language": "pt-BR" }))?.headers.get("location")).toBe(
      "https://crok.chenli.dev/docs/en",
    );
  });

  it("sends a guide without a language to the visitor's, keeping the query", () => {
    const response = docsProxy(request("/docs/10-hooks.md?from=app", { "accept-language": "fr" }));
    expect(response?.status).toBe(307);
    expect(response?.headers.get("location")).toBe("https://crok.chenli.dev/docs/fr/10-hooks?from=app");
  });

  it("redirects other spellings of a named language permanently", () => {
    const response = docsProxy(request("/docs/zh-cn/10-hooks", { "accept-language": "de" }));
    expect(response?.status).toBe(308);
    expect(response?.headers.get("location")).toBe("https://crok.chenli.dev/docs/zh-Hans/10-hooks");
    expect(response?.headers.get("vary")).toBeNull();
    expect(docsProxy(request("/docs/ja/README.md"))?.headers.get("location")).toBe("https://crok.chenli.dev/docs/ja");
    expect(docsProxy(request("/docs/en/03-keyboard-shortcuts.md"))?.headers.get("location")).toBe(
      "https://crok.chenli.dev/docs/en/03-keyboard-shortcuts",
    );
  });
});

describe("the docs language header", () => {
  it("names the address's language for a docs page", () => {
    const response = docsProxy(request("/docs/ja/10-hooks", { "accept-language": "de" }));
    expect(response?.status).toBe(200);
    expect(forwarded(response)).toEqual({ overridden: true, lang: "ja" });
    expect(forwarded(docsProxy(request("/docs/zh-Hans"))).lang).toBe("zh-Hans");
  });

  it("replaces a header a visitor sent on a docs page", () => {
    expect(forwarded(docsProxy(request("/docs/de/10-hooks", { [DOCS_LANG_HEADER]: "fr" }))).lang).toBe("de");
    // A docs address that names no language (it answers 404) carries none.
    expect(forwarded(docsProxy(request("/docs/no-such-guide", { [DOCS_LANG_HEADER]: "fr" })))).toEqual({ overridden: true, lang: null });
  });

  it("removes it from every other page, and otherwise leaves them alone", () => {
    expect(docsProxy(request("/"))).toBeUndefined();
    expect(docsProxy(request("/sessions/abc"))).toBeUndefined();
    expect(forwarded(docsProxy(request("/", { [DOCS_LANG_HEADER]: "ja" })))).toEqual({ overridden: true, lang: null });
    expect(forwarded(docsProxy(request("/docsearch", { [DOCS_LANG_HEADER]: "ja" })))).toEqual({ overridden: true, lang: null });
  });

  it("runs inside Clerk's middleware", async () => {
    const handler = proxy.default as unknown as (request: NextRequest) => Promise<Response | undefined> | Response | undefined;
    const response = await handler(request("/docs", { cookie: "crok-lang=es" }));
    expect(response?.headers.get("location")).toBe("https://crok.chenli.dev/docs/es");
  });
});

describe("docsMetadata", () => {
  it("gives a guide its canonical address, its translations and its title", () => {
    const meta = docsMetadata({ lang: "ja", slug: "10-hooks", title: "フック", description: "説明" });
    expect(meta.title).toEqual({ absolute: `フック · ${translate("ja", "docs_title")}` });
    expect(meta.alternates?.canonical).toBe("https://crok.chenli.dev/docs/ja/10-hooks");
    expect(meta.alternates?.languages).toEqual({
      en: "https://crok.chenli.dev/docs/en/10-hooks",
      "zh-Hans": "https://crok.chenli.dev/docs/zh-Hans/10-hooks",
      ja: "https://crok.chenli.dev/docs/ja/10-hooks",
      es: "https://crok.chenli.dev/docs/es/10-hooks",
      fr: "https://crok.chenli.dev/docs/fr/10-hooks",
      de: "https://crok.chenli.dev/docs/de/10-hooks",
      "x-default": "https://crok.chenli.dev/docs/en/10-hooks",
    });
    expect(meta.openGraph).toMatchObject({ url: "https://crok.chenli.dev/docs/ja/10-hooks", locale: "ja", type: "article" });
    expect(meta.robots).toEqual({ index: true, follow: true });
  });

  it("does not repeat the docs' name on the home page", () => {
    const docs = translate("de", "docs_title");
    const meta = docsMetadata({ lang: "de", slug: "", title: docs, description: "" });
    expect(meta.title).toEqual({ absolute: docs });
    expect(meta.alternates?.canonical).toBe("https://crok.chenli.dev/docs/de");
  });
});
