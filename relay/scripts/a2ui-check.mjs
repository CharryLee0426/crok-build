#!/usr/bin/env node
/**
 * Offline unit tests for relay/lib/a2ui.ts (Google A2UI v1.0 parser, JSON Pointer data model,
 * dynamic expression & validation evaluator, and URL safety guard).
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const src = readFileSync(join(root, "lib/a2ui.ts"), "utf8");
const js = ts.transpileModule(src, {
  fileName: "a2ui.ts",
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, verbatimModuleSyntax: false },
}).outputText;

const mod = await import(`data:text/javascript;base64,${Buffer.from(js).toString("base64")}`);

let checks = 0;
let failures = 0;
function eq(name, got, want) {
  checks++;
  if (JSON.stringify(got) === JSON.stringify(want)) {
    console.log(`  ok   ${name}`);
  } else {
    failures++;
    console.log(`  FAIL ${name}\n       expected ${JSON.stringify(want)}, got ${JSON.stringify(got)}`);
  }
}

console.log("A2UI v1.0 WebUI protocol helpers");
{
  const raw = JSON.stringify({
    version: "1.0",
    surfaceId: "deploy_card",
    root: "root",
    components: [
      { id: "root", component: "Column", children: ["email"] },
      {
        id: "email",
        component: "TextField",
        value: { "@path": "/user/email" },
        "@checks": [
          { condition: { "@call": "required", args: { value: { "@path": "/user/email" } } }, message: "Required" },
          { condition: { "@call": "email", args: { value: { "@path": "/user/email" } } }, message: "Invalid email" },
        ],
      },
    ],
    dataModel: { user: { email: "" } },
  });
  const snap = mod.parseA2uiSnapshot(raw);
  eq("parses valid snapshot", snap?.surfaceId, "deploy_card");
  eq("empty email fails required check", mod.evaluateChecks(snap.components[1], snap.dataModel), ["Required"]);
  const updated = mod.setPointer(snap.dataModel, "/user/email", "alice@example.com");
  eq("setPointer updates nested value immutably", mod.resolvePointer(updated, "/user/email"), "alice@example.com");
  eq("valid email passes checks", mod.evaluateChecks(snap.components[1], updated), []);
  eq("formatString interpolates paths", mod.resolveString({ "@call": "formatString", args: { value: "Hello ${/user/email}" } }, updated), "Hello alice@example.com");
  eq("rejects javascript: URL", mod.isSafeUrl("javascript:alert(1)"), false);
  eq("accepts https: URL", mod.isSafeUrl("https://example.com/img.png"), true);
}

console.log(failures === 0 ? `\nAll ${checks} A2UI checks passed.` : `\n${failures} of ${checks} A2UI checks failed.`);
process.exit(failures === 0 ? 0 : 1);
