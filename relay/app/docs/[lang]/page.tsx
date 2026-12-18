import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { DocsArticle, DocsSearchForm, FallbackNotice } from "@/components/docs/DocsChrome";
import { loadDoc, searchDocs } from "@/lib/docs/content";
import { docsMetadata } from "@/lib/docs/metadata";
import { docsPath } from "@/lib/docs/manifest";
import { renderDoc } from "@/lib/docs/render";
import { isLang, pluralKey, translate } from "@/lib/i18n";
import type { Lang } from "@/lib/i18n";

type Props = { params: Promise<{ lang: string }>; searchParams: Promise<{ q?: string | string[] }> };

const queryOf = (q: string | string[] | undefined) => (Array.isArray(q) ? q[0] : q ?? "").trim().slice(0, 200);

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const { lang } = await params;
  if (!isLang(lang)) return {};
  const query = queryOf((await searchParams).q);
  const home = loadDoc(lang, "");
  const meta = docsMetadata({ lang, slug: "", title: translate(lang, "docs_title"), description: home?.summary ?? translate(lang, "docs_tagline") });
  // Search results are not a page to index.
  return query ? { ...meta, title: { absolute: `${query} · ${translate(lang, "docs_title")}` }, robots: { index: false, follow: true } } : meta;
}

/** `/docs/<lang>`: the user guide's overview (its README), or with `?q=`, what in the guides matches. */
export default async function DocsHome({ params, searchParams }: Props) {
  const { lang: segment } = await params;
  if (!isLang(segment)) notFound();
  const lang: Lang = segment;
  const query = queryOf((await searchParams).q);
  if (query) return <SearchResults lang={lang} query={query} />;
  const page = loadDoc(lang, "");
  if (!page) notFound();
  return (
    <div className="max-w-3xl">
      <p className="text-sm font-semibold text-accent-text">{translate(lang, "docs_title")}</p>
      <h1 className="mt-2 text-3xl font-semibold tracking-tight sm:text-4xl">{page.title}</h1>
      <p className="mt-3 text-[17px] leading-relaxed text-muted">{translate(lang, "docs_tagline")}</p>
      {page.textLang !== lang ? <FallbackNotice lang={lang} /> : null}
      <div className="mt-8">
        <DocsArticle>{renderDoc(page)}</DocsArticle>
      </div>
    </div>
  );
}

function SearchResults({ lang, query }: { lang: Lang; query: string }) {
  const hits = searchDocs(lang, query);
  return (
    <div className="max-w-3xl">
      <h1 className="text-2xl font-semibold tracking-tight">{translate(lang, "docs_search")}</h1>
      <DocsSearchForm lang={lang} query={query} className="mt-4" />
      <p className="mt-6 text-sm text-muted" role="status" data-testid="docs-results-count">
        {hits.length
          ? translate(lang, pluralKey(lang, "docs_results", hits.length), { count: hits.length, query })
          : translate(lang, "docs_results_none", { query })}
      </p>
      <ol className="mt-4 space-y-3" data-testid="docs-results">
        {hits.map((hit) => (
          <li key={hit.slug}>
            <Link href={docsPath(lang, hit.slug, hit.anchor)} className="block rounded-xl border border-line px-4 py-3 hover:border-accent hover:bg-hover">
              <span className="block font-medium">{hit.title}</span>
              {hit.section ? <span className="mt-0.5 block text-xs text-accent-text">{hit.section}</span> : null}
              <span className="mt-1 block text-sm leading-relaxed text-muted">{hit.snippet}</span>
            </Link>
          </li>
        ))}
      </ol>
    </div>
  );
}
