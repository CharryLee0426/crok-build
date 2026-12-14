import { render } from "@testing-library/react";
import type { RenderOptions } from "@testing-library/react";
import type { ReactElement, ReactNode } from "react";
import { I18nProvider } from "@/components/I18nProvider";
import type { Lang } from "@/lib/i18n";

/**
 * Shared helpers for the component suites: every screen reads its strings through `useI18n`, so components render
 * inside a fixed-language I18nProvider (no storage, no browser languages), English unless a test asks otherwise.
 */

export function I18n({ lang = "en", children }: { lang?: Lang; children: ReactNode }) {
  return (
    <I18nProvider initialLang={lang} initialChoice={lang} fixed>
      {children}
    </I18nProvider>
  );
}

export function renderI18n(ui: ReactElement, options: Omit<RenderOptions, "wrapper"> & { lang?: Lang } = {}) {
  const { lang, ...rest } = options;
  return render(ui, { ...rest, wrapper: ({ children }) => <I18n lang={lang}>{children}</I18n> });
}

/** A fixed "now" for screens that show times: Tuesday 27 October 2026, 10:00 local time. */
export const NOW = new Date(2026, 9, 27, 10, 0, 0).getTime();
