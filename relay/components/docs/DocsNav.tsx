"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { ChevronDownIcon, SearchIcon } from "@/components/icons";

export type NavItem = { slug: string; title: string; translated: boolean };
export type NavSection = { id: string; title: string; items: NavItem[] };

export type DocsNavLabels = {
  guides: string;
  filter: string;
  empty: string;
  inEnglish: string;
};

/** Lower case without accents, so "Theming" matches "theming" and "Configuración" matches "configuracion". */
const fold = (value: string) => value.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();

/**
 * The docs' table of contents: the overview, then each tier's guides in the page's language (marked when shown in
 * English), the current one highlighted, with a filter on top. On narrow screens it folds behind a "Guides" button.
 */
export function DocsNav({
  lang,
  homeTitle,
  sections,
  labels,
}: {
  lang: string;
  homeTitle: string;
  sections: NavSection[];
  labels: DocsNavLabels;
}) {
  const pathname = usePathname() ?? "";
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const base = `/docs/${lang}`;

  // A guide picked on a phone closes the menu.
  useEffect(() => setOpen(false), [pathname]);

  const filtered = useMemo(() => {
    const words = fold(query).split(/\s+/).filter(Boolean);
    if (!words.length) return sections;
    return sections
      .map((section) => ({
        ...section,
        items: section.items.filter((item) => {
          const haystack = fold(`${item.title} ${item.slug}`);
          return words.every((word) => haystack.includes(word));
        }),
      }))
      .filter((section) => section.items.length);
  }, [query, sections]);

  const current = (href: string) => pathname === href;

  return (
    <nav aria-label={labels.guides} className="docs-nav">
      <button
        type="button"
        className="flex w-full items-center justify-between rounded-lg border border-line bg-surface px-3 py-2 text-sm font-medium lg:hidden"
        aria-expanded={open}
        aria-controls="docs-nav-list"
        onClick={() => setOpen((value) => !value)}
      >
        {labels.guides}
        <ChevronDownIcon size={16} className={`text-muted transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      <div id="docs-nav-list" className={`${open ? "block" : "hidden"} mt-3 lg:mt-0 lg:block`}>
        <label className="relative block">
          <span className="sr-only">{labels.filter}</span>
          <SearchIcon size={15} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-faint" />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={labels.filter}
            className="w-full rounded-lg border border-line bg-surface py-1.5 pl-8 pr-2 text-sm placeholder:text-faint focus:border-accent focus:outline-none"
            data-testid="docs-nav-filter"
          />
        </label>
        <ul className="mt-4 space-y-0.5 text-sm">
          {!query ? (
            <li>
              <Link href={base} aria-current={current(base) ? "page" : undefined} className="docs-nav-link">
                {homeTitle}
              </Link>
            </li>
          ) : null}
        </ul>
        {filtered.map((section) => (
          <div key={section.id} className="mt-5">
            <h2 className="px-2.5 text-xs font-semibold uppercase tracking-wide text-faint">{section.title}</h2>
            <ul className="mt-1.5 space-y-0.5 text-sm">
              {section.items.map((item) => {
                const href = `${base}/${item.slug}`;
                return (
                  <li key={item.slug}>
                    <Link href={href} aria-current={current(href) ? "page" : undefined} className="docs-nav-link">
                      <span className="min-w-0 flex-1">{item.title}</span>
                      {!item.translated ? (
                        <span className="docs-nav-badge" title={labels.inEnglish}>
                          EN
                        </span>
                      ) : null}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
        {!filtered.length ? <p className="mt-4 px-2.5 text-sm text-muted">{labels.empty}</p> : null}
      </div>
    </nav>
  );
}
