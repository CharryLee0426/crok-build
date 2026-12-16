/**
 * The online docs' table of contents: the Crok Build user guides (content/docs/en, a copy of
 * crates/codegen/xai-grok-pager/docs/user-guide) in the three tiers their README groups them by, and the addresses
 * the site serves them at. Pure, so pages, the proxy and the tests share it.
 */
import { LANGS } from "@/lib/i18n";
import type { Lang, MessageKey } from "@/lib/i18n";

/** Where the docs live on the site; the apps' "Online docs" open `https://crok.chenli.dev/docs/<lang>/<slug>`. */
export const DOCS_BASE = "/docs";
export const DOCS_ORIGIN = "https://crok.chenli.dev";
/** The guides' home in the repository, for "View the source" links. */
export const DOCS_SOURCE = "https://github.com/CharryLee0426/crok-build/blob/main/crates/codegen/xai-grok-pager/docs/user-guide";
export const REPO_BLOB = "https://github.com/CharryLee0426/crok-build/blob/main";
/** The guides' folder in the repository, for links from a guide to other files there (`../../../relay/README.md`). */
export const GUIDES_DIR = "crates/codegen/xai-grok-pager/docs/user-guide";

/** The home page's Markdown: the user guide's README, with the tiers and the table of every guide. */
export const HOME_FILE = "README.md";

export type DocSection = { id: "essentials" | "core" | "advanced"; title: MessageKey; slugs: readonly string[] };

export const DOC_SECTIONS: readonly DocSection[] = [
  {
    id: "essentials",
    title: "docs_section_essentials",
    slugs: ["01-getting-started", "02-authentication", "03-keyboard-shortcuts", "04-slash-commands", "05-configuration"],
  },
  {
    id: "core",
    title: "docs_section_core",
    slugs: ["06-theming", "07-mcp-servers", "08-skills", "09-plugins", "10-hooks", "11-custom-models", "12-project-rules", "13-memory"],
  },
  {
    id: "advanced",
    title: "docs_section_advanced",
    slugs: [
      "14-headless-mode",
      "15-agent-mode",
      "16-subagents",
      "17-sessions",
      "18-sandbox",
      "19-plan-mode",
      "20-background-tasks",
      "21-terminal-support",
      "22-permissions-and-safety",
      "23-dashboard",
      "24-monitoring-usage",
      "25-status-line",
      "26-config-reference",
      "27-agent-traces",
      "27-grok-clone",
      "28-browser-and-computer-use",
      "29-phone-use",
      "30-remote-control",
    ],
  },
];

/** Every guide's slug (its file name without `.md`), in reading order. */
export const DOC_SLUGS: readonly string[] = DOC_SECTIONS.flatMap((section) => section.slugs);

export const isDocSlug = (value: string | undefined): value is string => !!value && DOC_SLUGS.includes(value);

/** The guide before and after `slug` in reading order. */
export function neighbours(slug: string): { previous: string | null; next: string | null } {
  const index = DOC_SLUGS.indexOf(slug);
  if (index < 0) return { previous: null, next: null };
  return { previous: DOC_SLUGS[index - 1] ?? null, next: DOC_SLUGS[index + 1] ?? null };
}

export function sectionOf(slug: string): DocSection | undefined {
  return DOC_SECTIONS.find((section) => section.slugs.includes(slug));
}

/** `/docs/<lang>` or `/docs/<lang>/<slug>`, with an optional `#anchor`. */
export function docsPath(lang: Lang, slug?: string | null, anchor?: string | null): string {
  return `${DOCS_BASE}/${lang}${slug ? `/${slug}` : ""}${anchor ? `#${anchor}` : ""}`;
}

/**
 * The docs language a path segment names: the six codes in any case, `zh`, `zh-CN` and the like as `zh-Hans`.
 * Null for anything else (a guide's slug, say).
 */
export function docsLang(segment: string | undefined): Lang | null {
  if (!segment) return null;
  const lower = segment.toLowerCase();
  if (lower === "zh" || lower.startsWith("zh-") || lower.startsWith("zh_")) return "zh-Hans";
  return LANGS.find((lang) => lang.toLowerCase() === lower) ?? null;
}

/**
 * Where a docs address that is not canonical should go: `/docs` → `/docs/<lang>`, `/docs/<slug>` →
 * `/docs/<lang>/<slug>`, `/docs/zh-cn/…` → `/docs/zh-Hans/…`, `/docs/<lang>/<slug>.md` → `/docs/<lang>/<slug>`,
 * `/docs/<lang>/README` → `/docs/<lang>`. Null when the address is canonical or not the docs'. `preferred` is the
 * visitor's language (the cookie, else Accept-Language).
 */
export function docsRedirect(pathname: string, preferred: Lang): string | null {
  if (pathname !== DOCS_BASE && !pathname.startsWith(`${DOCS_BASE}/`)) return null;
  const parts = pathname.slice(DOCS_BASE.length).split("/").filter(Boolean);
  if (!parts.length) return docsPath(preferred);
  const lang = docsLang(parts[0]);
  const rest = lang ? parts.slice(1) : parts;
  const target = lang ?? preferred;
  if (rest.length > 1) return null;
  const raw = rest[0];
  let decoded = raw;
  try {
    decoded = raw ? decodeURIComponent(raw) : raw;
  } catch {
    return null;
  }
  let slug = decoded ? decoded.replace(/\.md$/i, "") : undefined;
  if (slug && /^readme$/i.test(slug)) slug = undefined;
  if (!lang && slug && !isDocSlug(slug)) return null;
  const canonical = docsPath(target, slug);
  return canonical === pathname ? null : canonical;
}
