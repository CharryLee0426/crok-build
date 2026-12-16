#!/usr/bin/env node
// Checks the online docs' translations against the English guides: each translated guide keeps the English outline
// (heading levels in order, so anchors line up), the fenced code exactly, the link targets in order and the table rows
// (lib/docs/structure.ts), and is written in its folder's language. tests/unit/web/docs-content.test.ts runs the same
// check over every language.
//
//   node scripts/check-docs.mjs                 # every language, every guide
//   node scripts/check-docs.mjs ja              # one language
//   node scripts/check-docs.mjs ja 10-hooks.md  # one guide
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { compareStructure, proseLanguage } from "../lib/docs/structure.ts";

const LANGS = ["zh-Hans", "ja", "es", "fr", "de"];
const root = join(dirname(fileURLToPath(import.meta.url)), "../content/docs");
const [langArg, ...files] = process.argv.slice(2);
const langs = langArg ? [langArg] : LANGS;
const english = readdirSync(join(root, "en")).filter((f) => f.endsWith(".md")).sort();
let failed = 0;
let checked = 0;
let missing = 0;
for (const lang of langs) {
  for (const file of files.length ? files : english) {
    const path = join(root, lang, file);
    if (!existsSync(path)) {
      missing++;
      if (files.length) {
        console.error(`${lang}/${file}: missing`);
        failed++;
      }
      continue;
    }
    checked++;
    const text = readFileSync(path, "utf8");
    const problems = compareStructure(readFileSync(join(root, "en", file), "utf8"), text);
    const written = proseLanguage(text);
    if (written !== lang) problems.push({ kind: "language", detail: `written in ${written}, not ${lang}` });
    for (const p of problems) console.error(`${lang}/${file}: ${p.kind}: ${p.detail}`);
    if (problems.length) failed++;
  }
}
console.log(`${checked} translated guides checked, ${failed} with problems, ${missing} not translated yet.`);
process.exit(failed ? 1 : 0);
