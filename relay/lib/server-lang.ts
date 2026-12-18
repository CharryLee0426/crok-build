import "server-only";
import { cookies, headers } from "next/headers";
import type { Lang, LangChoice, MessageKey } from "./i18n";
import { isLang, LANG_COOKIE, parseAcceptLanguage, pickLang, translate } from "./i18n";
import { DOCS_LANG_HEADER } from "./lang-header";

/**
 * The first render's language: the footer choice (cookie) or else the browser's Accept-Language. On a docs page it is
 * the language in the address (`/docs/ja/…`), `fixed` so the browser's own choice does not replace it.
 */
export async function serverLang(): Promise<{ lang: Lang; choice: LangChoice; fixed: boolean }> {
  const all = await headers();
  const cookie = (await cookies()).get(LANG_COOKIE)?.value;
  const choice: LangChoice = isLang(cookie) ? cookie : "auto";
  const docs = all.get(DOCS_LANG_HEADER);
  if (isLang(docs)) return { lang: docs, choice, fixed: true };
  if (isLang(cookie)) return { lang: cookie, choice, fixed: false };
  return { lang: pickLang(parseAcceptLanguage(all.get("accept-language"))), choice, fixed: false };
}

/** A page title in the visitor's language. */
export async function pageTitle(key: MessageKey): Promise<string> {
  const { lang } = await serverLang();
  return translate(lang, key);
}
