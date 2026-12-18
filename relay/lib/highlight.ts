import dart from "highlight.js/lib/languages/dart";
import dockerfile from "highlight.js/lib/languages/dockerfile";
import graphql from "highlight.js/lib/languages/graphql";
import powershell from "highlight.js/lib/languages/powershell";
import scala from "highlight.js/lib/languages/scala";
import { common } from "lowlight";
import type { LanguageFn } from "lowlight";

/**
 * react-markdown builds its processor on every render, and rehype-highlight registers its languages each time.
 * highlight.js keeps a grammar's compiled modes on the language object, so handing it the same object every time
 * compiles each grammar once instead of on every streamed chunk.
 */
function once(language: LanguageFn): LanguageFn {
  let defined: ReturnType<LanguageFn> | undefined;
  return (hljs) => (defined ??= language(hljs));
}

/** rehype-highlight's options: highlight.js "common" plus a few languages and the phone apps' aliases. */
export const HIGHLIGHT = {
  languages: Object.fromEntries(
    Object.entries({ ...common, dart, dockerfile, graphql, powershell, scala }).map(([name, fn]) => [name, once(fn)]),
  ),
  // The aliases the phone apps know that highlight.js does not have itself.
  aliases: {
    ini: ["cfg", "conf", "properties"],
    json: ["json5"],
    objectivec: ["objective-c", "m"],
    python: ["python3"],
    xml: ["vue"],
  },
};

