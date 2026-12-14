#!/usr/bin/env node
/**
 * Unit & React component tests for relay/lib/a2ui.ts and relay/components/session/A2uiSurfaceView.tsx
 * (Google A2UI v1.0 + v0.9 + v0.8 compatibility, JSON Pointer data model, validation, URL safety,
 * and React SSR component rendering of interactive cards).
 */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const reactFileUrl = pathToFileURL(require.resolve("react")).href;
const jsxRuntimeFileUrl = pathToFileURL(require.resolve("react/jsx-runtime")).href;

function transpileEsm(relPath, replacements = []) {
  let src = readFileSync(join(root, relPath), "utf8");
  for (const [pattern, replacement] of replacements) {
    src = src.replace(pattern, replacement);
  }
  let out = ts.transpileModule(src, {
    fileName: relPath,
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
      verbatimModuleSyntax: false,
    },
  }).outputText;
  out = out
    .replace(/from\s+["']react\/jsx-runtime["']/g, `from "${jsxRuntimeFileUrl}"`)
    .replace(/from\s+["']react["']/g, `from "${reactFileUrl}"`);
  return out;
}

const a2uiJs = transpileEsm("lib/a2ui.ts");
const a2uiDataUrl = `data:text/javascript;base64,${Buffer.from(a2uiJs).toString("base64")}`;
const mod = await import(a2uiDataUrl);

// Minimal pure stub for @/lib/markdown so A2uiSurfaceView.tsx renders natively under Node without Next bundler.
const mdStubJs = `export function renderMarkdown(text) { return text; }`;
const mdStubUrl = `data:text/javascript;base64,${Buffer.from(mdStubJs).toString("base64")}`;

const viewJs = transpileEsm("components/session/A2uiSurfaceView.tsx", [
  [/from\s+["']@\/lib\/a2ui["']/g, `from "${a2uiDataUrl}"`],
  [/from\s+["']@\/lib\/markdown["']/g, `from "${mdStubUrl}"`],
]);
const viewMod = await import(`data:text/javascript;base64,${Buffer.from(viewJs).toString("base64")}`);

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
function ok(name, cond, detail = "") {
  checks++;
  if (cond) {
    console.log(`  ok   ${name}`);
  } else {
    failures++;
    console.log(`  FAIL ${name}${detail ? `\n       ${detail}` : ""}`);
  }
}

console.log("1. A2UI v1.0 / v0.9 / v0.8 WebUI protocol unit tests");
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
  eq(
    "formatString interpolates paths",
    mod.resolveString({ "@call": "formatString", args: { value: "Hello ${/user/email}" } }, updated),
    "Hello alice@example.com",
  );
  eq(
    "numeric() checks range bounds",
    mod.resolveDynamicValue({ "@call": "numeric", args: { value: 42, min: 10, max: 50 } }, updated),
    true,
  );
  eq(
    "numeric() rejects out-of-range",
    mod.resolveDynamicValue({ "@call": "numeric", args: { value: 99, min: 10, max: 50 } }, updated),
    false,
  );
  eq("rejects javascript: URL", mod.isSafeUrl("javascript:alert(1)"), false);
  eq("rejects vbscript: URL", mod.isSafeUrl("vbscript:msgbox(1)"), false);
  eq("rejects data:text/html URL", mod.isSafeUrl("data:text/html,<script>"), false);
  eq("accepts https: URL", mod.isSafeUrl("https://example.com/img.png"), true);
}

{
  // v0.8 wrapped components, literalString, explicitList, usageHint, template.dataBinding
  const v08Raw = JSON.stringify({
    version: "0.8",
    surfaceId: "legacy_card",
    root: "main",
    components: [
      { id: "main", component: { Column: { children: { explicitList: ["hdr", "items"] } } } },
      { id: "hdr", component: { Text: { text: { literalString: "Legacy Title" }, usageHint: "h2" } } },
      { id: "items", component: { List: { children: { template: { componentId: "row", dataBinding: "/rows" } } } } },
      { id: "row", component: { Text: { text: { literalString: "fallback", path: "name" } } } },
      { id: "bad_surface", component: "Surface" },
    ],
    dataModel: { rows: [{ name: "Alpha" }, { name: "Beta" }] },
  });
  const snap = mod.parseA2uiSnapshot(v08Raw);
  eq("v0.8 parses custom root", snap?.root, "main");
  eq("v0.8 strips reserved Surface component", snap?.components.length, 4);
  eq("v0.8 unwraps explicitList", snap?.components[0].children, ["hdr", "items"]);
  eq("v0.8 maps usageHint -> variant & unwraps literalString", [snap?.components[1].variant, snap?.components[1].text], [
    "h2",
    "Legacy Title",
  ]);
  eq("v0.8 normalizes template.dataBinding -> path", snap?.components[2].children, {
    componentId: "row",
    path: "/rows",
  });
  eq("v0.8 literal+path prefers @path binding", snap?.components[3].text, { "@path": "name" });
}

console.log("\n2. A2uiSurfaceView React component tests");
{
  const cardSnapshot = JSON.stringify({
    version: "1.0",
    surfaceId: "deploy_ui",
    title: "Deploy Configuration",
    root: "root",
    sendDataModel: true,
    components: [
      { id: "root", component: "Column", children: ["hdr", "env_picker", "note", "list", "img_ok", "img_bad", "submit"] },
      { id: "hdr", component: "Text", text: "Deploy to Production", variant: "h2" },
      {
        id: "env_picker",
        component: "ChoicePicker",
        label: "Target",
        variant: "mutuallyExclusive",
        options: [
          { label: "Staging", value: "staging" },
          { label: "Production", value: "prod" },
        ],
        value: { "@path": "/env" },
      },
      { id: "note", component: "TextField", label: "Release Notes", value: { "@path": "/note" } },
      { id: "list", component: "List", children: { componentId: "svc_tpl", path: "/services" } },
      { id: "svc_tpl", component: "Text", text: { "@path": "name" }, variant: "caption" },
      { id: "img_ok", component: "Image", url: "https://example.com/chart.png", alt: "Latency chart" },
      { id: "img_bad", component: "Image", url: "javascript:alert(1)", alt: "XSS" },
      {
        id: "submit",
        component: "Button",
        label: "Confirm Deploy",
        variant: "primary",
        action: { event: { name: "deploy", context: { env: { "@path": "/env" } } } },
      },
    ],
    dataModel: {
      env: "prod",
      note: "Fix A2UI rendering",
      services: [{ name: "api-gateway" }, { name: "worker-pool" }],
    },
  });

  const html = renderToStaticMarkup(
    React.createElement(viewMod.A2uiSurfaceView, { rawText: cardSnapshot, onAction: () => {} }),
  );
  ok("renders data-a2ui-surface attribute", html.includes('data-a2ui-surface="deploy_ui"'), html);
  ok("renders A2UI badge & title header", html.includes("A2UI") && html.includes("Deploy Configuration"), html);
  ok("renders heading component", html.includes("<h2") && html.includes("Deploy to Production"), html);
  ok("renders ChoicePicker options", html.includes("Staging") && html.includes("Production"), html);
  ok("renders bound TextField value", html.includes("Fix A2UI rendering"), html);
  ok("renders template List items from dataModel", html.includes("api-gateway") && html.includes("worker-pool"), html);
  ok("renders safe https Image", html.includes("https://example.com/chart.png") && html.includes("Latency chart"), html);
  ok("strips unsafe javascript: Image URL", !html.includes("javascript:alert(1)"), html);
  ok("renders primary Button", html.includes("Confirm Deploy"), html);

  const deletedHtml = renderToStaticMarkup(
    React.createElement(viewMod.A2uiSurfaceView, {
      rawText: JSON.stringify({
        version: "1.0",
        surfaceId: "deploy_ui",
        title: "Deploy Configuration",
        root: "root",
        components: [],
        dataModel: {},
        deleted: true,
      }),
    }),
  );
  ok("renders closed banner for deleted surface", deletedHtml.includes("UI closed: Deploy Configuration"), deletedHtml);
}

console.log(failures === 0 ? `\nAll ${checks} A2UI unit & component checks passed.` : `\n${failures} of ${checks} A2UI checks failed.`);
process.exit(failures === 0 ? 0 : 1);
