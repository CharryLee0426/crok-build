/**
 * Where a link in a guide goes on the site. The guides link to each other by file name (`10-hooks.md#matchers`), to
 * their own headings (`#rules`), to the README, to other files in the repository (`../../../../../relay/README.md`)
 * and to the web. Pure.
 */
import type { Lang } from "@/lib/i18n";
import { docsPath, GUIDES_DIR, HOME_FILE, isDocSlug, REPO_BLOB } from "./manifest";

export type DocLink = { href: string; external: boolean };

/** `a/b/../c` → `a/c`; null when it climbs above the repository root. */
function normalise(path: string): string | null {
  const out: string[] = [];
  for (const part of path.split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") {
      if (!out.length) return null;
      out.pop();
    } else out.push(part);
  }
  return out.join("/");
}

/** The site's address for `href` as written in a guide shown in `lang`; null for a link that cannot be followed. */
export function resolveDocLink(href: string | undefined | null, lang: Lang): DocLink | null {
  const raw = (href ?? "").trim();
  if (!raw) return null;
  if (/^https?:\/\//i.test(raw) || /^mailto:/i.test(raw)) return { href: raw, external: true };
  // Any other scheme (javascript:, file:, data:, …) is not followed.
  if (/^[a-z][a-z0-9+.-]*:/i.test(raw)) return null;
  if (raw.startsWith("#")) return raw.length > 1 ? { href: raw, external: false } : null;
  if (raw.startsWith("/")) return { href: raw, external: false };
  const hashAt = raw.indexOf("#");
  const path = hashAt >= 0 ? raw.slice(0, hashAt) : raw;
  const anchor = hashAt >= 0 ? raw.slice(hashAt + 1) : null;
  const file = path.replace(/^\.\//, "");
  if (!file.includes("/")) {
    if (file === HOME_FILE) return { href: docsPath(lang, null, anchor), external: false };
    const slug = file.replace(/\.md$/i, "");
    if (file.endsWith(".md") && isDocSlug(slug)) return { href: docsPath(lang, slug, anchor), external: false };
  }
  // Anything else is a file in the repository, relative to the guides' folder.
  const target = normalise(`${GUIDES_DIR}/${file}`);
  if (target === null) return null;
  return { href: `${REPO_BLOB}/${target}${anchor ? `#${anchor}` : ""}`, external: true };
}
