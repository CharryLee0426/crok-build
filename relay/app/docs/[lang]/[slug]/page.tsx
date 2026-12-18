import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { DocsArticle, DocsPager, DocsToc, FallbackNotice, SourceLink, sourceURL } from "@/components/docs/DocsChrome";
import { loadDoc } from "@/lib/docs/content";
import { docsMetadata } from "@/lib/docs/metadata";
import { isDocSlug, neighbours, sectionOf } from "@/lib/docs/manifest";
import { renderDoc } from "@/lib/docs/render";
import { isLang, translate } from "@/lib/i18n";
import type { Lang } from "@/lib/i18n";

type Props = { params: Promise<{ lang: string; slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang, slug } = await params;
  if (!isLang(lang) || !isDocSlug(slug)) return {};
  const page = loadDoc(lang, slug);
  if (!page) return {};
  return docsMetadata({ lang, slug, title: page.title, description: page.summary });
}

/** `/docs/<lang>/<guide>`: one guide, in the language of the address or else in English. */
export default async function DocsGuide({ params }: Props) {
  const { lang: segment, slug } = await params;
  if (!isLang(segment) || !isDocSlug(slug)) notFound();
  const lang: Lang = segment;
  const page = loadDoc(lang, slug);
  if (!page) notFound();
  const around = neighbours(slug);
  const titled = (other: string | null) => (other ? { slug: other, title: loadDoc(lang, other)?.title ?? other } : null);
  const section = sectionOf(slug);
  return (
    <div className="flex gap-10">
      <div className="min-w-0 max-w-3xl flex-1">
        {section ? <p className="text-sm font-semibold text-accent-text">{translate(lang, section.title)}</p> : null}
        <h1 className="mt-2 text-3xl font-semibold tracking-tight sm:text-4xl" lang={page.textLang}>
          {page.title}
        </h1>
        {page.textLang !== lang ? <FallbackNotice lang={lang} /> : null}
        <div className="mt-8" lang={page.textLang}>
          <DocsArticle>{renderDoc(page)}</DocsArticle>
        </div>
        <div className="mt-10">
          <SourceLink lang={lang} href={sourceURL(lang, page.textLang, `${slug}.md`)} />
        </div>
        <DocsPager lang={lang} previous={titled(around.previous)} next={titled(around.next)} />
      </div>
      <aside className="hidden w-56 shrink-0 xl:block">
        <div className="sticky top-24 max-h-[calc(100dvh-7.5rem)] overflow-y-auto pb-8">
          <DocsToc lang={lang} outline={page.outline} />
        </div>
      </aside>
    </div>
  );
}
