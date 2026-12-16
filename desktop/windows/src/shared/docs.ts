// `/docs` (aliases `/howto`, `/guides`): the Crok Build guides online, at crok.chenli.dev/docs, in the
// interface language. The site (relay/app/docs) serves the same six languages as this app.
import type { LanguageCode } from "./l10n";

export const ONLINE_DOCS = "https://crok.chenli.dev/docs";

/** Arguments that ask for the guides as a whole rather than a topic (the terminal's `/docs web`, `/docs list`). */
const HOME_ARGUMENTS = ["web", "online", "browser", "site", "www", "how-to", "howto", "guides", "guide", "list", "tui"];

/** The online docs in `lang`; a topic opens them searching for it. */
export function onlineDocsURL(lang: LanguageCode, topic = ""): string {
  const base = `${ONLINE_DOCS}/${lang}`;
  const query = topic.trim();
  if (!query || HOME_ARGUMENTS.includes(query.toLowerCase())) return base;
  return `${base}?q=${encodeURIComponent(query)}`;
}
