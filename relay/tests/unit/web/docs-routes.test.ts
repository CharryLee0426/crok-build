import { readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { resolveDocLink } from "@/lib/docs/links";
import {
  DOC_SECTIONS,
  DOC_SLUGS,
  docsLang,
  docsPath,
  docsRedirect,
  GUIDES_DIR,
  isDocSlug,
  neighbours,
  REPO_BLOB,
  sectionOf,
} from "@/lib/docs/manifest";

/**
 * The online docs' addresses (lib/docs/manifest.ts): the guides in reading order, the canonical `/docs/<lang>/<slug>`
 * and where other spellings redirect; and where a link written in a guide goes on the site (lib/docs/links.ts).
 */

describe("the table of contents", () => {
  it("lists every English guide once, in the README's three tiers", () => {
    const files = readdirSync(join(process.cwd(), "content/docs/en"))
      .filter((file) => file.endsWith(".md") && file !== "README.md")
      .map((file) => file.replace(/\.md$/, ""))
      .sort();
    expect([...DOC_SLUGS].sort()).toEqual(files);
    expect(new Set(DOC_SLUGS).size).toBe(DOC_SLUGS.length);
    expect(DOC_SECTIONS.map((s) => s.id)).toEqual(["essentials", "core", "advanced"]);
    expect(DOC_SLUGS[0]).toBe("01-getting-started");
  });

  it("knows each guide's neighbours and tier", () => {
    expect(neighbours("01-getting-started")).toEqual({ previous: null, next: "02-authentication" });
    expect(neighbours("05-configuration")).toEqual({ previous: "04-slash-commands", next: "06-theming" });
    expect(neighbours(DOC_SLUGS[DOC_SLUGS.length - 1])).toEqual({ previous: DOC_SLUGS[DOC_SLUGS.length - 2], next: null });
    expect(neighbours("nope")).toEqual({ previous: null, next: null });
    expect(sectionOf("10-hooks")?.id).toBe("core");
    expect(sectionOf("30-remote-control")?.id).toBe("advanced");
    expect(sectionOf("nope")).toBeUndefined();
    expect(isDocSlug("10-hooks")).toBe(true);
    expect(isDocSlug("README")).toBe(false);
    expect(isDocSlug(undefined)).toBe(false);
  });
});

describe("docsPath", () => {
  it("builds the canonical addresses", () => {
    expect(docsPath("en")).toBe("/docs/en");
    expect(docsPath("zh-Hans", "10-hooks")).toBe("/docs/zh-Hans/10-hooks");
    expect(docsPath("ja", "10-hooks", "matchers")).toBe("/docs/ja/10-hooks#matchers");
    expect(docsPath("fr", null, "tier-1")).toBe("/docs/fr#tier-1");
  });
});

describe("docsLang", () => {
  it.each([
    ["en", "en"],
    ["EN", "en"],
    ["zh-Hans", "zh-Hans"],
    ["zh-hans", "zh-Hans"],
    ["zh", "zh-Hans"],
    ["zh-CN", "zh-Hans"],
    ["zh_cn", "zh-Hans"],
    ["JA", "ja"],
    ["de", "de"],
    ["10-hooks", null],
    ["pt", null],
    ["", null],
    [undefined, null],
  ] as const)("%j → %j", (segment, lang) => {
    expect(docsLang(segment)).toBe(lang);
  });
});

describe("docsRedirect", () => {
  it.each([
    ["/docs", "/docs/fr"],
    ["/docs/", "/docs/fr"],
    ["/docs/10-hooks", "/docs/fr/10-hooks"],
    ["/docs/10-hooks.md", "/docs/fr/10-hooks"],
    ["/docs/README.md", "/docs/fr"],
    ["/docs/EN", "/docs/en"],
    ["/docs/zh-cn", "/docs/zh-Hans"],
    ["/docs/zh-CN/10-hooks", "/docs/zh-Hans/10-hooks"],
    ["/docs/ja/10-hooks.md", "/docs/ja/10-hooks"],
    ["/docs/ja/10-hooks.MD", "/docs/ja/10-hooks"],
    ["/docs/ja/README", "/docs/ja"],
    ["/docs/ja/readme.md", "/docs/ja"],
    ["/docs/de/", "/docs/de"],
  ])("%s → %s", (path, target) => {
    expect(docsRedirect(path, "fr")).toBe(target);
  });

  it.each([
    "/docs/en",
    "/docs/zh-Hans",
    "/docs/en/10-hooks",
    "/docs/ja/30-remote-control",
    // Canonical in shape: the page answers 404.
    "/docs/ja/no-such-guide",
    // Neither a language nor a guide: 404, not a guess.
    "/docs/no-such-guide",
    "/docs/en/10-hooks/extra",
    // A malformed escape is not decoded (and not a crash).
    "/docs/en/%E0%A4%A",
    "/docs/%E0%A4%A",
    "/",
    "/documentation",
    "/docsx",
    "/sessions/abc",
  ])("leaves %s alone", (path) => {
    expect(docsRedirect(path, "fr")).toBeNull();
  });
});

describe("resolveDocLink", () => {
  it("opens the web and mail in a new tab", () => {
    expect(resolveDocLink("https://example.com/a?b#c", "ja")).toEqual({ href: "https://example.com/a?b#c", external: true });
    expect(resolveDocLink("HTTP://example.com", "ja")).toEqual({ href: "HTTP://example.com", external: true });
    expect(resolveDocLink("mailto:someone@example.com", "ja")).toEqual({ href: "mailto:someone@example.com", external: true });
  });

  it.each(["javascript:alert(1)", "JavaScript:alert(1)", "file:///etc/passwd", "data:text/html,hi", "vbscript:x", "", "   ", "#", null, undefined])(
    "does not follow %j",
    (href) => {
      expect(resolveDocLink(href, "en")).toBeNull();
    },
  );

  it("keeps anchors and the site's own paths", () => {
    expect(resolveDocLink("#rules", "de")).toEqual({ href: "#rules", external: false });
    expect(resolveDocLink("/docs/en/10-hooks", "de")).toEqual({ href: "/docs/en/10-hooks", external: false });
  });

  it("sends a guide's link to another guide to that guide in the same language", () => {
    expect(resolveDocLink("10-hooks.md", "ja")).toEqual({ href: "/docs/ja/10-hooks", external: false });
    expect(resolveDocLink("./10-hooks.md#matchers", "zh-Hans")).toEqual({ href: "/docs/zh-Hans/10-hooks#matchers", external: false });
    expect(resolveDocLink("README.md", "es")).toEqual({ href: "/docs/es", external: false });
    expect(resolveDocLink("README.md#tier-2-core-feature-docs", "es")).toEqual({ href: "/docs/es#tier-2-core-feature-docs", external: false });
  });

  it("sends any other relative link to the file in the repository", () => {
    const guides = `${REPO_BLOB}/${GUIDES_DIR}`;
    expect(resolveDocLink("../../../../../relay/README.md", "en")).toEqual({ href: `${REPO_BLOB}/relay/README.md`, external: true });
    expect(resolveDocLink("99-not-a-guide.md#x", "en")).toEqual({ href: `${guides}/99-not-a-guide.md#x`, external: true });
    expect(resolveDocLink("images/a.png", "en")).toEqual({ href: `${guides}/images/a.png`, external: true });
    expect(resolveDocLink("../README.md", "en")).toEqual({ href: `${REPO_BLOB}/crates/codegen/xai-grok-pager/docs/README.md`, external: true });
  });

  it("does not climb above the repository", () => {
    expect(resolveDocLink("../../../../../../outside.md", "en")).toBeNull();
  });
});
