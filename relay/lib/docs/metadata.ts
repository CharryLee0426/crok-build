/**
 * A docs page's metadata: its title with the docs' name, its summary, the canonical address on crok.chenli.dev and
 * the same page in the other languages it is translated into (hreflang), English as the default.
 */
import type { Metadata } from "next";
import { translate } from "@/lib/i18n";
import type { Lang } from "@/lib/i18n";
import { translationsOf } from "./content";
import { DOCS_ORIGIN, docsPath } from "./manifest";

export function docsMetadata({ lang, slug, title, description }: { lang: Lang; slug: string; title: string; description: string }): Metadata {
  const languages: Record<string, string> = {};
  for (const code of translationsOf(slug)) languages[code] = `${DOCS_ORIGIN}${docsPath(code, slug)}`;
  languages["x-default"] = `${DOCS_ORIGIN}${docsPath("en", slug)}`;
  const docs = translate(lang, "docs_title");
  const full = title === docs ? title : `${title} · ${docs}`;
  return {
    title: { absolute: full },
    description,
    alternates: { canonical: `${DOCS_ORIGIN}${docsPath(lang, slug)}`, languages },
    openGraph: { title: full, description, type: "article", url: `${DOCS_ORIGIN}${docsPath(lang, slug)}`, siteName: docs, locale: lang },
    robots: { index: true, follow: true },
  };
}
