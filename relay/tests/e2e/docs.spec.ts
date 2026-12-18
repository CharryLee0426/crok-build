import { readFileSync } from "node:fs";
import { join } from "node:path";
import { LANG_NAMES, LANGS, translate } from "@/lib/i18n";
import type { Lang } from "@/lib/i18n";
import { expect, test } from "./fixtures";

/**
 * The online docs at /docs, as a reader meets them: the redirects to the reader's language, every language's pages
 * (in that language, down to the html element), switching language on the same guide, search, the sidebar and its
 * filter, anchors and links between guides, the screenshots, copying code, the phone layout, and 404s.
 */

const title = (lang: Lang, file: string) =>
  readFileSync(join(process.cwd(), "content/docs", lang, file), "utf8")
    .split("\n")
    .find((line) => line.startsWith("# "))
    ?.slice(2)
    .trim() ?? "";

test.describe("addresses", () => {
  test("/docs opens in the browser's language", async ({ page }) => {
    await page.goto("/docs");
    await expect(page).toHaveURL(/\/docs\/en$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(title("en", "README.md"));
  });

  test("/docs follows the language picked on the site", async ({ page, context, baseURL }) => {
    await context.addCookies([{ name: "crok-lang", value: "ja", url: baseURL ?? "http://localhost:3107" }]);
    await page.goto("/docs/10-hooks");
    await expect(page).toHaveURL(/\/docs\/ja\/10-hooks$/);
    await expect(page.locator("html")).toHaveAttribute("lang", "ja");
  });

  test("other spellings redirect to the canonical address", async ({ request }) => {
    const cases: [string, number, string][] = [
      ["/docs", 307, "/docs/en"],
      ["/docs/zh-cn/10-hooks", 308, "/docs/zh-Hans/10-hooks"],
      ["/docs/ja/10-hooks.md", 308, "/docs/ja/10-hooks"],
      ["/docs/fr/README", 308, "/docs/fr"],
      ["/docs/DE", 308, "/docs/de"],
    ];
    for (const [path, status, target] of cases) {
      const response = await request.get(path, { maxRedirects: 0, headers: { "accept-language": "en" } });
      expect(response.status(), path).toBe(status);
      expect(new URL(response.headers().location, "http://x").pathname, path).toBe(target);
    }
  });

  test("an unknown guide or language answers 404", async ({ request }) => {
    expect((await request.get("/docs/en/no-such-guide")).status()).toBe(404);
    expect((await request.get("/docs/pt")).status()).toBe(404);
  });
});

test.describe("every language", () => {
  for (const lang of LANGS) {
    test(`${lang}: the home and a guide render in ${LANG_NAMES[lang]}`, async ({ page, pageErrors }) => {
      await page.goto(`/docs/${lang}`);
      await expect(page.locator("html")).toHaveAttribute("lang", lang);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(title(lang, "README.md"));
      await expect(page.getByTestId("docs-fallback")).toHaveCount(0);
      await expect(page.getByTestId("docs-search").first()).toHaveAttribute("placeholder", translate(lang, "docs_search"));
      const nav = page.getByRole("navigation", { name: translate(lang, "docs_guides") });
      await expect(nav.getByRole("link", { name: title(lang, "16-subagents.md") })).toHaveAttribute("href", `/docs/${lang}/16-subagents`);

      await nav.getByRole("link", { name: title(lang, "16-subagents.md") }).click();
      await expect(page).toHaveURL(new RegExp(`/docs/${lang}/16-subagents$`));
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(title(lang, "16-subagents.md"));
      await expect(nav.getByRole("link", { name: title(lang, "16-subagents.md") })).toHaveAttribute("aria-current", "page");
      // Anchors are the English guide's in every language.
      await expect(page.locator("h2#built-in-agent-types")).toHaveCount(1);
      await expect(page.locator("figure img")).toHaveCount(2);
      await expect(page.locator("figure img").first()).toHaveAttribute("src", `/docs/screenshots/tui-agents.${lang}.png`);
      await expect(page.getByTestId("docs-source")).toHaveAttribute(
        "href",
        lang === "en"
          ? "https://github.com/CharryLee0426/crok-build/blob/main/crates/codegen/xai-grok-pager/docs/user-guide/16-subagents.md"
          : `https://github.com/CharryLee0426/crok-build/blob/main/relay/content/docs/${lang}/16-subagents.md`,
      );
      expect(pageErrors).toEqual([]);
    });
  }
});

test.describe("reading", () => {
  test("switching language keeps the guide and the section", async ({ page }) => {
    await page.goto("/docs/en/10-hooks#matchers");
    await page.getByTestId("docs-language").selectOption("zh-Hans");
    await expect(page).toHaveURL(/\/docs\/zh-Hans\/10-hooks#matchers$/);
    await expect(page.locator("html")).toHaveAttribute("lang", "zh-Hans");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(title("zh-Hans", "10-hooks.md"));
    await expect(page.getByTestId("docs-language")).toHaveValue("zh-Hans");
  });

  test("links between guides and to sections land on the section", async ({ page }) => {
    await page.goto("/docs/en/01-getting-started");
    const link = page.locator('article a[href="/docs/en/03-keyboard-shortcuts#escape"]').first();
    await link.click();
    await expect(page).toHaveURL(/\/docs\/en\/03-keyboard-shortcuts#escape$/);
    await expect(page.locator("#escape")).toBeInViewport();

    await page.goto("/docs/fr/10-hooks");
    const toc = page.getByRole("navigation", { name: translate("fr", "docs_on_this_page") });
    const second = toc.getByRole("link").nth(1);
    const anchor = (await second.getAttribute("href")) ?? "";
    await second.click();
    await expect(page).toHaveURL(new RegExp(`${anchor}$`));
    await expect(page.locator(anchor)).toBeInViewport();
  });

  test("previous and next walk the guides in order", async ({ page }) => {
    await page.goto("/docs/es/01-getting-started");
    await expect(page.getByTestId("docs-previous")).toHaveCount(0);
    await page.getByTestId("docs-next").click();
    await expect(page).toHaveURL(/\/docs\/es\/02-authentication$/);
    await expect(page.getByTestId("docs-previous")).toHaveAttribute("href", "/docs/es/01-getting-started");
  });

  test("the sidebar filter narrows the guides", async ({ page }) => {
    await page.goto("/docs/de");
    const nav = page.getByRole("navigation", { name: translate("de", "docs_guides") });
    await nav.getByTestId("docs-nav-filter").fill("hooks");
    await expect(nav.getByRole("link")).toHaveText([title("de", "10-hooks.md")]);
    await nav.getByTestId("docs-nav-filter").fill("zzzz");
    await expect(nav.getByText(translate("de", "docs_filter_empty"))).toBeVisible();
  });

  test("search finds guides and opens the section", async ({ page }) => {
    await page.goto("/docs/en");
    const search = page.getByTestId("docs-search").first();
    await search.fill("matcher");
    await search.press("Enter");
    await expect(page).toHaveURL(/\/docs\/en\?q=matcher$/);
    await expect(page.getByTestId("docs-results-count")).toBeVisible();
    const first = page.getByTestId("docs-results").getByRole("link").first();
    await expect(first).toHaveAttribute("href", /^\/docs\/en\/[^#]+#/);
    await first.click();
    await expect(page).toHaveURL(/\/docs\/en\/[^#]+#.+$/);
  });

  test("search works in Chinese and says when nothing matches", async ({ page }) => {
    await page.goto(`/docs/zh-Hans?q=${encodeURIComponent("钩子")}`);
    await expect(page.getByTestId("docs-results").getByRole("link").first()).toHaveAttribute("href", /^\/docs\/zh-Hans\//);
    await page.goto("/docs/ja?q=zzqqxx");
    await expect(page.getByText(translate("ja", "docs_results_none", { query: "zzqqxx" }))).toBeVisible();
  });
});

test.describe("what a guide shows", () => {
  test("screenshots load in the page's language", async ({ page }) => {
    await page.goto("/docs/fr/30-remote-control");
    const images = page.locator("figure img");
    await expect(images).toHaveCount(3);
    for (const image of await images.all()) {
      await image.scrollIntoViewIfNeeded();
      await expect(image).toHaveAttribute("src", /\.fr\.png$/);
      await expect.poll(() => image.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBeGreaterThan(0);
    }
    // A phone-width screenshot keeps its own width.
    const devices = page.locator('figure img[src*="web-devices"]');
    expect((await devices.boundingBox())?.width).toBeLessThanOrEqual(431);
  });

  test("code blocks copy their code", async ({ page, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.goto("/docs/en/01-getting-started");
    const block = page.locator(".md-code").filter({ hasText: "crok --version" }).first();
    await block.getByRole("button", { name: translate("en", "docs_copy_code") }).click();
    await expect(block.getByRole("button", { name: translate("en", "copied") })).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("crok --version");
  });

  test("Markdown renders: tables, highlighted code, and no raw HTML", async ({ page }) => {
    await page.goto("/docs/en/05-configuration");
    await expect(page.locator("article .md-table table").first()).toBeVisible();
    await expect(page.locator("article code.hljs").first()).toBeVisible();
    await expect(page.locator("article script")).toHaveCount(0);
  });
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("the guides fold behind a button", async ({ page }) => {
    await page.goto("/docs/en");
    const toggle = page.getByRole("button", { name: translate("en", "docs_guides") });
    const filter = page.getByTestId("docs-nav-filter");
    await expect(filter).toBeHidden();
    await toggle.click();
    await expect(filter).toBeVisible();
    await page.getByRole("navigation", { name: translate("en", "docs_guides") }).getByRole("link", { name: title("en", "06-theming.md") }).click();
    await expect(page).toHaveURL(/\/docs\/en\/06-theming$/);
    await expect(filter).toBeHidden();
  });
});

test.describe("the way in", () => {
  test("the landing page and its footer link to the docs", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("banner").getByRole("link", { name: translate("en", "docs_nav") })).toHaveAttribute("href", "/docs/en");
    await expect(page.locator("footer").getByRole("link", { name: translate("en", "docs_title") })).toHaveAttribute("href", "/docs/en");
    await page.getByRole("banner").getByRole("link", { name: translate("en", "docs_nav") }).click();
    await expect(page).toHaveURL(/\/docs\/en$/);
  });

  test("leaving the docs brings the site back in the reader's own language", async ({ page }) => {
    await page.goto("/docs/ja/10-hooks");
    await expect(page.locator("html")).toHaveAttribute("lang", "ja");
    await page.getByRole("banner").getByRole("link", { name: translate("ja", "app_name") }).click();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(page.getByRole("link", { name: "Sign in", exact: true })).toBeVisible();
  });
});
