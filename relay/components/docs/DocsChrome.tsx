/**
 * The online docs' frame, rendered on the server in the language of the address: the header (logo, search, language,
 * GitHub), the table of contents on the right, the previous / next links, the notice on a guide not yet translated,
 * and the footer.
 */
import Link from "next/link";
import type { ReactNode } from "react";
import { BookIcon, ChevronLeftIcon, ChevronRightIcon, ExternalIcon, GitHubMark, InfoIcon, SearchIcon } from "@/components/icons";
import { CrokLogo } from "@/components/ui";
import { DOCS_SOURCE, docsPath } from "@/lib/docs/manifest";
import type { Heading } from "@/lib/docs/structure";
import { LANG_NAMES, translate } from "@/lib/i18n";
import type { Lang } from "@/lib/i18n";
import { DocsLanguageSelect } from "./DocsLanguageSelect";

const REPO = DOCS_SOURCE.replace(/\/blob\/.*$/, "");

export function DocsSearchForm({ lang, query = "", className = "" }: { lang: Lang; query?: string; className?: string }) {
  const label = translate(lang, "docs_search");
  return (
    <form action={docsPath(lang)} method="get" role="search" className={`relative ${className}`}>
      <SearchIcon size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-faint" />
      <input
        type="search"
        name="q"
        defaultValue={query}
        placeholder={label}
        aria-label={label}
        className="h-9 w-full rounded-full border border-line bg-canvas pl-9 pr-3 text-sm placeholder:text-faint focus:border-accent focus:bg-surface focus:outline-none"
        data-testid="docs-search"
      />
      <button type="submit" className="sr-only">
        {translate(lang, "docs_search_button")}
      </button>
    </form>
  );
}

export function DocsHeader({ lang }: { lang: Lang }) {
  const t = (key: Parameters<typeof translate>[1]) => translate(lang, key);
  return (
    <header className="sticky top-0 z-30 border-b border-line bg-surface/90 backdrop-blur">
      <div className="mx-auto flex h-14 max-w-[90rem] items-center gap-3 px-4 sm:px-6">
        {/* Leaving the docs loads the page afresh, in the visitor's own language rather than the docs page's. */}
        <a href="/" className="flex shrink-0 items-center" aria-label={t("app_name")}>
          <CrokLogo size={24} withName={false} />
        </a>
        <Link href={docsPath(lang)} className="flex shrink-0 items-center gap-2 text-[15px] font-semibold tracking-tight" data-testid="docs-home-link">
          <BookIcon size={17} className="text-accent-text" />
          <span className="hidden sm:inline">{t("docs_title")}</span>
          <span className="sm:hidden">{t("docs_nav")}</span>
        </Link>
        <DocsSearchForm lang={lang} className="ml-auto hidden w-full max-w-xs md:block" />
        <div className="ml-auto flex items-center gap-2 md:ml-2">
          <DocsLanguageSelect lang={lang} label={t("docs_language")} />
          <a
            href={REPO}
            target="_blank"
            rel="noopener noreferrer"
            className="flex h-9 w-9 items-center justify-center rounded-full text-muted hover:bg-hover hover:text-fg"
            aria-label="GitHub"
            title="GitHub"
          >
            <GitHubMark size={18} />
          </a>
        </div>
      </div>
      <div className="border-t border-line px-4 py-2 md:hidden">
        <DocsSearchForm lang={lang} />
      </div>
    </header>
  );
}

/** The page's sections (h2 and h3) for the column on the right. */
export function DocsToc({ lang, outline }: { lang: Lang; outline: readonly Heading[] }) {
  const items = outline.filter((h) => h.depth === 2 || h.depth === 3);
  if (items.length < 2) return null;
  return (
    <nav aria-label={translate(lang, "docs_on_this_page")} className="docs-toc">
      <p className="text-xs font-semibold uppercase tracking-wide text-faint">{translate(lang, "docs_on_this_page")}</p>
      <ul className="mt-3 space-y-1.5 text-[13px] leading-snug">
        {items.map((h) => (
          <li key={`${h.slug}-${h.line}`} className={h.depth === 3 ? "pl-3" : undefined}>
            <a href={`#${h.slug}`} className="text-muted hover:text-fg">
              {h.text}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}

export function DocsPager({
  lang,
  previous,
  next,
}: {
  lang: Lang;
  previous: { slug: string; title: string } | null;
  next: { slug: string; title: string } | null;
}) {
  if (!previous && !next) return null;
  return (
    <nav className="mt-14 grid gap-3 border-t border-line pt-6 sm:grid-cols-2" aria-label={`${translate(lang, "docs_previous")} / ${translate(lang, "docs_next")}`}>
      {previous ? (
        <Link href={docsPath(lang, previous.slug)} className="docs-pager-link" rel="prev" data-testid="docs-previous">
          <span className="flex items-center gap-1 text-xs text-muted">
            <ChevronLeftIcon size={14} />
            {translate(lang, "docs_previous")}
          </span>
          <span className="mt-1 block font-medium">{previous.title}</span>
        </Link>
      ) : (
        <span />
      )}
      {next ? (
        <Link href={docsPath(lang, next.slug)} className="docs-pager-link text-right" rel="next" data-testid="docs-next">
          <span className="flex items-center justify-end gap-1 text-xs text-muted">
            {translate(lang, "docs_next")}
            <ChevronRightIcon size={14} />
          </span>
          <span className="mt-1 block font-medium">{next.title}</span>
        </Link>
      ) : null}
    </nav>
  );
}

export function FallbackNotice({ lang }: { lang: Lang }) {
  return (
    <p className="mt-4 flex items-start gap-2 rounded-xl bg-warning-soft px-3.5 py-2.5 text-sm text-warning" role="note" data-testid="docs-fallback">
      <InfoIcon size={16} className="mt-0.5 shrink-0" />
      <span>{translate(lang, "docs_fallback", { language: LANG_NAMES[lang] })}</span>
    </p>
  );
}

/** Where a page's Markdown lives in the repository: the English guide in the crate, a translation under relay/. */
export function sourceURL(lang: Lang, textLang: Lang, file: string): string {
  if (textLang === "en") return `${DOCS_SOURCE}/${file}`;
  return `${REPO}/blob/main/relay/content/docs/${lang}/${file}`;
}

export function SourceLink({ lang, href }: { lang: Lang; href: string }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 text-sm text-muted hover:text-fg" data-testid="docs-source">
      <GitHubMark size={14} />
      {translate(lang, "docs_source")}
      <ExternalIcon size={13} />
    </a>
  );
}

export function DocsFooter({ lang }: { lang: Lang }) {
  return (
    <footer className="border-t border-line">
      <div className="mx-auto flex max-w-[90rem] flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 py-6 text-xs text-faint sm:px-6">
        <span>{translate(lang, "docs_title")}</span>
        <span className="flex items-center gap-4">
          <a href="/" className="hover:text-fg">
            {translate(lang, "app_name")}
          </a>
          <a href={REPO} target="_blank" rel="noopener noreferrer" className="hover:text-fg">
            GitHub
          </a>
        </span>
      </div>
    </footer>
  );
}

export function DocsArticle({ children }: { children: ReactNode }) {
  return <article className="md docs-prose min-w-0">{children}</article>;
}
