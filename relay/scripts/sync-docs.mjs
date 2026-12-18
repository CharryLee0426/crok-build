#!/usr/bin/env node
// The online docs' English text is the guides `crok` ships (crates/codegen/xai-grok-pager/docs/user-guide), copied
// here because Vercel builds relay/ alone. Run after changing a guide; `--check` fails when the copy is stale
// (tests/unit/web/docs-content.test.ts runs the same comparison).
//
//   node scripts/sync-docs.mjs          # copy
//   node scripts/sync-docs.mjs --check  # compare
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const relay = join(dirname(fileURLToPath(import.meta.url)), "..");
const source = join(relay, "../crates/codegen/xai-grok-pager/docs/user-guide");
const target = join(relay, "content/docs/en");
const check = process.argv.includes("--check");

if (!existsSync(source)) {
  console.error(`No guides at ${source}: run this from a full checkout.`);
  process.exit(check ? 0 : 1);
}
const wanted = readdirSync(source).filter((f) => f.endsWith(".md")).sort();
const present = readdirSync(target).filter((f) => f.endsWith(".md")).sort();
const stale = [];
for (const file of wanted) {
  const text = readFileSync(join(source, file), "utf8");
  const current = existsSync(join(target, file)) ? readFileSync(join(target, file), "utf8") : null;
  if (current === text) continue;
  stale.push(file);
  if (!check) writeFileSync(join(target, file), text);
}
for (const file of present.filter((f) => !wanted.includes(f))) {
  stale.push(`${file} (removed)`);
  if (!check) rmSync(join(target, file));
}
if (check && stale.length) {
  console.error(`The online docs' English copy is out of date: ${stale.join(", ")}. Run node scripts/sync-docs.mjs.`);
  process.exit(1);
}
console.log(stale.length ? `${check ? "Stale" : "Updated"}: ${stale.join(", ")}` : "The online docs' English copy is up to date.");
