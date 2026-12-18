import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { DocsFooter, DocsHeader } from "@/components/docs/DocsChrome";
import { DocsLangSync } from "@/components/docs/DocsLangSync";
import { DocsNav } from "@/components/docs/DocsNav";
import type { NavSection } from "@/components/docs/DocsNav";
import { listDocs, loadDoc } from "@/lib/docs/content";
import { DOC_SECTIONS } from "@/lib/docs/manifest";
import { isLang, translate } from "@/lib/i18n";
import type { Lang } from "@/lib/i18n";

/** Every docs page: the header, the guides on the left, the page, the footer. The language is the address's. */
export default async function DocsLayout({ children, params }: { children: ReactNode; params: Promise<{ lang: string }> }) {
  const { lang: segment } = await params;
  if (!isLang(segment)) notFound();
  const lang: Lang = segment;
  const t = (key: Parameters<typeof translate>[1]) => translate(lang, key);
  const docs = new Map(listDocs(lang).map((doc) => [doc.slug, doc]));
  const sections: NavSection[] = DOC_SECTIONS.map((section) => ({
    id: section.id,
    title: t(section.title),
    items: section.slugs.flatMap((slug) => {
      const doc = docs.get(slug);
      return doc ? [{ slug, title: doc.title, translated: doc.translated }] : [];
    }),
  }));
  const home = loadDoc(lang, "");
  return (
    <div className="flex min-h-dvh flex-col bg-surface" data-docs-lang={lang}>
      <DocsLangSync lang={lang} />
      <a href="#docs-main" className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-2 focus:z-50 focus:rounded focus:bg-surface focus:px-3 focus:py-2">
        {t("docs_title")}
      </a>
      <DocsHeader lang={lang} />
      <div className="mx-auto flex w-full max-w-[90rem] flex-1 flex-col gap-6 px-4 py-6 sm:px-6 lg:flex-row lg:gap-10 lg:py-10">
        <aside className="lg:sticky lg:top-24 lg:h-[calc(100dvh-7.5rem)] lg:w-64 lg:shrink-0 lg:overflow-y-auto lg:pb-8">
          <DocsNav
            lang={lang}
            homeTitle={home?.title ?? t("docs_home")}
            sections={sections}
            labels={{ guides: t("docs_guides"), filter: t("docs_filter"), empty: t("docs_filter_empty"), inEnglish: t("docs_in_english") }}
          />
        </aside>
        <main id="docs-main" className="min-w-0 flex-1">
          {children}
        </main>
      </div>
      <DocsFooter lang={lang} />
    </div>
  );
}
