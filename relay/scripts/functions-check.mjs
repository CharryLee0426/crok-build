#!/usr/bin/env node
/**
 * Checks rules of the relay's Convex functions that need no deployment (the e2e scripts cover the rest against one):
 * when a transcript request a crok took counts as lost (convex/lib/history.ts), and which sessions the end of a catalog
 * upload drops (convex/lib/catalog.ts).
 *
 *   node scripts/functions-check.mjs        (in relay/, after npm install)
 *
 * The functions' TypeScript is compiled on the fly with the repo's own `typescript` (module hooks below), like
 * scripts/markdown-check.mjs.
 */
import { existsSync, readFileSync, statSync } from "node:fs";
import { registerHooks } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import ts from "typescript";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

registerHooks({
  resolve(specifier, context, next) {
    const relative =
      (specifier.startsWith("./") || specifier.startsWith("../")) && context.parentURL?.startsWith("file:")
        ? join(dirname(fileURLToPath(context.parentURL)), specifier)
        : null;
    if (relative && !/\.[cm]?js$/.test(relative)) {
      for (const candidate of [relative, `${relative}.ts`]) {
        if (existsSync(candidate) && statSync(candidate).isFile()) {
          return { url: pathToFileURL(candidate).href, shortCircuit: true };
        }
      }
    }
    return next(specifier, context);
  },
  load(url, context, next) {
    if (url.endsWith(".ts")) {
      const source = readFileSync(fileURLToPath(url), "utf8");
      const output = ts.transpileModule(source, {
        fileName: fileURLToPath(url),
        compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, verbatimModuleSyntax: false },
      });
      return { format: "module", source: output.outputText, shortCircuit: true };
    }
    return next(url, context);
  },
});

const H = await import(pathToFileURL(join(root, "convex/lib/history.ts")).href);
const C = await import(pathToFileURL(join(root, "convex/lib/catalog.ts")).href);

let failures = 0;
let checks = 0;
function check(name, ok, detail = "") {
  checks++;
  if (ok) {
    console.log(`  ok   ${name}`);
  } else {
    failures++;
    console.log(`  FAIL ${name}${detail ? `\n       ${detail}` : ""}`);
  }
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const eq = (name, got, want) => check(name, same(got, want), `expected ${JSON.stringify(want)}, got ${JSON.stringify(got)}`);

console.log("Transcript requests (sessions:watch asks again once one is lost)");
{
  const now = 1_800_000_000_000;
  const at = (status, ago) => ({ status, updatedAt: now - ago });
  eq("a crok has two minutes to push a transcript it took", H.HISTORY_READ_MS, 120_000);
  eq("one nobody picked up yet is on its way", H.historyUnderWay(at("pending", 4 * 60_000), now), true);
  eq("one a crok just took is on its way", H.historyUnderWay(at("delivered", 5_000), now), true);
  eq("until the two minutes are up", H.historyUnderWay(at("delivered", H.HISTORY_READ_MS - 1), now), true);
  eq("one taken longer ago is lost (its crok quit)", H.historyUnderWay(at("delivered", H.HISTORY_READ_MS), now), false);
  eq("a finished one is not on its way", H.historyUnderWay(at("done", 1_000), now), false);
  eq("nor a failed one", H.historyUnderWay(at("failed", 1_000), now), false);
}

console.log("The end of a catalog upload (bridge:finishCatalog)");
{
  const row = (sessionId, extra = {}) => ({ sessionId, online: false, projectPath: "/p/a", cwd: "/p/a", ...extra });
  const sessions = [
    row("kept"),
    row("deleted-1"),
    row("running", { online: true, projectPath: "/p/run" }),
    row("pending:new", { projectPath: "/p/new" }),
    row("deleted-2", { projectPath: "/p/b" }),
    row("deleted-3", { projectPath: "", cwd: "/p/c" }),
  ];
  const listed = new Set(["kept"]);
  const all = C.unlisted(sessions, listed, 500);
  eq("offline sessions the computer no longer lists go", all.gone.map((s) => s.sessionId), ["deleted-1", "deleted-2", "deleted-3"]);
  eq(
    "a running one and one still starting stay, with their projects",
    [...all.used].sort(),
    ["/p/a", "/p/new", "/p/run"],
  );
  const capped = C.unlisted(sessions, listed, 2);
  eq("no more than the limit in one upload, oldest rows first", capped.gone.map((s) => s.sessionId), ["deleted-1", "deleted-2"]);
  eq("what is left keeps its project (by cwd without one)", capped.used.has("/p/c") && !capped.used.has("/p/b"), true);
  const many = Array.from({ length: 1200 }, (_, i) => row(`gone-${i}`));
  eq("1,200 deleted sessions: 500 now", C.unlisted(many, new Set(), 500).gone.length, 500);
  const rest = many.slice(500);
  eq("500 at the next listing, then the last 200", [C.unlisted(rest, new Set(), 500).gone.length, C.unlisted(rest.slice(500), new Set(), 500).gone.length], [500, 200]);
}

console.log(failures === 0 ? `\nAll ${checks} function checks passed.` : `\n${failures} of ${checks} checks failed.`);
process.exit(failures === 0 ? 0 : 1);
