"use client";

import { usePathname, useRouter } from "next/navigation";
import { GlobeIcon } from "@/components/icons";
import { LANG_NAMES, LANGS } from "@/lib/i18n";
import type { Lang } from "@/lib/i18n";

/** The same docs page in another language: `/docs/<lang>/…` with the language swapped, keeping the search and anchor. */
export function swapDocsLang(pathname: string, lang: Lang): string {
  const parts = pathname.split("/");
  // ["", "docs", "<lang>", ...]
  if (parts[1] !== "docs") return `/docs/${lang}`;
  parts[2] = lang;
  return parts.slice(0, Math.max(3, parts.length)).join("/");
}

export function DocsLanguageSelect({ lang, label }: { lang: Lang; label: string }) {
  const pathname = usePathname() ?? `/docs/${lang}`;
  const router = useRouter();
  return (
    <label className="inline-flex items-center gap-1.5 text-sm text-muted">
      <GlobeIcon size={16} />
      <span className="sr-only">{label}</span>
      <select
        value={lang}
        aria-label={label}
        data-testid="docs-language"
        onChange={(event) => {
          const next = event.target.value as Lang;
          router.push(`${swapDocsLang(pathname, next)}${window.location.search}${window.location.hash}`);
        }}
        className="cursor-pointer rounded-md bg-transparent py-1 pr-1 text-sm text-muted hover:text-fg focus:text-fg"
      >
        {LANGS.map((code) => (
          <option key={code} value={code} lang={code}>
            {LANG_NAMES[code]}
          </option>
        ))}
      </select>
    </label>
  );
}
