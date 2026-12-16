"use client";

import { useEffect } from "react";

/**
 * Keeps `<html lang>` on the docs page's language. The root layout sets it from the address on a full page load, but
 * it stays as it was across client-side navigations, such as picking another language in the docs header.
 */
export function DocsLangSync({ lang }: { lang: string }) {
  useEffect(() => {
    const root = document.documentElement;
    const before = root.lang;
    root.lang = lang;
    return () => {
      root.lang = before;
    };
  }, [lang]);
  return null;
}
