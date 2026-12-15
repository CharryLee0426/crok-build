/**
 * A2UI surfaces (a2ui.ts), held to A2UI.swift: JSON Pointer binding, the Basic Catalog functions and
 * checks (A2UIPointer), component normalizing (A2UIComponent(dict:)), snapshots from session updates
 * and `render_a2ui` output (A2UISurfaceSnapshot), the v1.0 / v0.9 / v0.8 materializer and the
 * fenced-block extractor, with the cases of A2UITests.
 */
import { describe, expect, it } from "vitest";
import {
  bindingPath,
  DEFAULT_CATALOG_ID,
  evaluateChecks,
  extractA2uiSurfaces,
  isSafeUrl,
  materializeA2ui,
  normalizeComponent,
  parseA2uiSnapshot,
  resolveDynamicValue,
  resolvePointer,
  resolveString,
  sameSurfacePayload,
  setPointer,
  snapshotFromUpdate,
  surfacesFromRawOutput,
  type A2uiComponent,
} from "@shared/a2ui";

const call = (name: string, args: Record<string, unknown>) => ({ "@call": name, args });

describe("JSON Pointer binding (A2UIPointer.resolve / set)", () => {
  it("sets, escapes and resolves values (testA2UIPointerResolveSetEscapeDeleteAndFunctions)", () => {
    let model: Record<string, unknown> = {};
    model = setPointer(model, "/user/email", "dev@example.com");
    model = setPointer(model, "/meta/a~1b/c~0d", "escaped");
    model = setPointer(model, "/count", 25);
    expect(resolvePointer(model, "/user/email")).toBe("dev@example.com");
    expect(resolvePointer(model, "/meta/a~1b/c~0d")).toBe("escaped");
    expect(model).toEqual({ user: { email: "dev@example.com" }, meta: { "a/b": { "c~d": "escaped" } }, count: 25 });
    model = setPointer(model, "/meta/a~1b/c~0d", null);
    expect(resolvePointer(model, "/meta/a~1b/c~0d") ?? null).toBeNull();
  });

  it("does not change the model it was given", () => {
    const model = { user: { name: "A" }, other: { kept: true } };
    const next = setPointer(model, "/user/name", "B");
    expect(model.user.name).toBe("A");
    expect(next).toEqual({ user: { name: "B" }, other: { kept: true } });
    expect(next.other).toBe(model.other);
  });

  it("replaces the whole model at the root pointer", () => {
    expect(setPointer({ a: 1 }, "/", { b: 2 })).toEqual({ b: 2 });
    expect(setPointer({ a: 1 }, "", { c: 3 })).toEqual({ c: 3 });
  });

  it("reads arrays by index and misses outside them", () => {
    const model = { days: [{ label: "Mon" }, { label: "Tue" }] };
    expect(resolvePointer(model, "/days/1/label")).toBe("Tue");
    expect(resolvePointer(model, "/days/2/label")).toBeUndefined();
    expect(resolvePointer(model, "/days/-1")).toBeUndefined();
    expect(resolvePointer(model, "/days/x")).toBeUndefined();
    expect(resolvePointer(model, "/days/0/label/deeper")).toBeUndefined();
    expect(resolvePointer(model, "/")).toBe(model);
    expect(resolvePointer(model, "")).toBe(model);
  });

  it("resolves a relative path against a template's item", () => {
    const model = { title: "Week" };
    const item = { label: "Mon" };
    expect(resolvePointer(model, "label", item)).toBe("Mon");
    expect(resolvePointer(model, "/title", item)).toBe("Week");
    expect(resolvePointer(model, "title")).toBe("Week");
  });

  it("reads a binding in v1.0 or v0.9 form", () => {
    expect(bindingPath({ "@path": "/a" })).toBe("/a");
    expect(bindingPath({ path: "/b" })).toBe("/b");
    expect(bindingPath({ path: "/b", label: "x" })).toBeNull();
    expect(bindingPath("/a")).toBeNull();
    expect(bindingPath(["/a"])).toBeNull();
  });
});

describe("Basic Catalog functions (A2UIPointer.evalFunction)", () => {
  const model = { user: { email: "dev@example.com" }, count: 25, empty: "", tags: [] as string[] };
  const evaluate = (value: unknown) => resolveDynamicValue(value, model);

  it("evaluates the Mac's cases (testA2UIPointerResolveSetEscapeDeleteAndFunctions)", () => {
    expect(evaluate(call("required", { value: { "@path": "/user/email" } }))).toBe(true);
    expect(evaluate(call("email", { value: { "@path": "/user/email" } }))).toBe(true);
    expect(evaluate(call("length", { value: "hi", min: 5 }))).toBe(false);
    expect(evaluate(call("numeric", { value: { "@path": "/count" }, min: 10, max: 50 }))).toBe(true);
    expect(evaluate(call("numeric", { value: { "@path": "/count" }, max: 10 }))).toBe(false);
    expect(evaluate(call("and", { values: [true, call("not", { value: false })] }))).toBe(true);
    expect(evaluate(call("or", { values: [false, call("equal", { a: 25, b: { "@path": "/count" } })] }))).toBe(true);
    expect(evaluate(call("formatString", { value: "Contact: ${/user/email} (${/count})" }))).toBe("Contact: dev@example.com (25)");
  });

  it("compares values with equal: deep, by value, and missing values as equal", () => {
    expect(evaluate(call("equal", { a: "25", b: { "@path": "/count" } }))).toBe(false);
    expect(evaluate(call("equal", { a: { x: [1, { y: true }], z: null }, b: { z: null, x: [1, { y: true }] } }))).toBe(true);
    expect(evaluate(call("equal", { a: [1, 2], b: [2, 1] }))).toBe(false);
    expect(evaluate(call("equal", { a: { "@path": "/missing" } }))).toBe(true);
    expect(evaluate(call("equal", { a: { "@path": "/empty" }, b: "" }))).toBe(true);
  });

  it("checks required values: blank strings and empty lists are missing", () => {
    expect(evaluate(call("required", { value: { "@path": "/empty" } }))).toBe(false);
    expect(evaluate(call("required", { value: "  " }))).toBe(false);
    expect(evaluate(call("required", { value: { "@path": "/tags" } }))).toBe(false);
    expect(evaluate(call("required", { value: { "@path": "/nothing" } }))).toBe(false);
    expect(evaluate(call("required", { value: 0 }))).toBe(true);
    expect(evaluate(call("required", { value: false }))).toBe(true);
  });

  it("accepts an empty email and rejects malformed ones", () => {
    expect(evaluate(call("email", { value: "" }))).toBe(true);
    expect(evaluate(call("email", { value: " ok@example.com " }))).toBe(true);
    expect(evaluate(call("email", { value: "not-an-email" }))).toBe(false);
    expect(evaluate(call("email", { value: "a b@example.com" }))).toBe(false);
    expect(evaluate(call("email", { value: "a@b" }))).toBe(false);
  });

  it("matches a pattern, with no pattern always passing", () => {
    expect(evaluate(call("regex", { value: "ABC-123", pattern: "^[A-Z]+-\\d+$" }))).toBe(true);
    expect(evaluate(call("regex", { value: "abc", pattern: "^\\d+$" }))).toBe(false);
    expect(evaluate(call("regex", { value: "anything" }))).toBe(true);
  });

  it("measures text and lists for length, and anything else as empty", () => {
    expect(evaluate(call("length", { value: "hello", min: 5, max: 5 }))).toBe(true);
    expect(evaluate(call("length", { value: "hello!", max: 5 }))).toBe(false);
    expect(evaluate(call("length", { value: ["a", "b"], min: 2 }))).toBe(true);
    expect(evaluate(call("length", { value: 12345, min: 1 }))).toBe(false);
  });

  it("reads numbers from text for numeric, and nothing else", () => {
    expect(evaluate(call("numeric", { value: "42" }))).toBe(true);
    expect(evaluate(call("numeric", { value: "4x" }))).toBe(false);
    expect(evaluate(call("numeric", { value: "" }))).toBe(false);
    expect(evaluate(call("numeric", { value: true }))).toBe(false);
    expect(evaluate(call("numeric", { value: 5, min: 5, max: 5 }))).toBe(true);
  });

  it("fills a missing value in formatString with nothing, and leaves an unclosed placeholder", () => {
    expect(evaluate(call("formatString", { value: "Hi ${/nobody}!" }))).toBe("Hi !");
    expect(evaluate(call("formatString", { value: "Cost ${/count" }))).toBe("Cost ${/count");
    expect(evaluate(call("formatString", { value: "${ /count }%" }))).toBe("25%");
  });

  it("combines with and, or, not; an empty and holds, an empty or does not", () => {
    expect(evaluate(call("and", { values: [] }))).toBe(true);
    expect(evaluate(call("or", { values: [] }))).toBe(false);
    expect(evaluate(call("not", { value: { "@path": "/count" } }))).toBe(false);
    expect(evaluate(call("and", { values: [true, { "@path": "/empty" }] }))).toBe(false);
  });

  it("accepts the v0.9 call form and resolves calls inside lists and objects", () => {
    expect(evaluate({ call: "required", args: { value: "x" } })).toBe(true);
    expect(evaluate([{ "@path": "/count" }, "lit"])).toEqual([25, "lit"]);
    expect(evaluate({ label: { "@path": "/user/email" }, ok: call("not", { value: true }) })).toEqual({ label: "dev@example.com", ok: false });
    expect(evaluate(call("unknownFunction", {}))).toBeUndefined();
  });

  it("shows a resolved value as text, nothing for a missing one", () => {
    expect(resolveString({ "@path": "/count" }, model)).toBe("25");
    expect(resolveString({ "@path": "/missing" }, model)).toBe("");
    expect(resolveString(null, model)).toBe("");
  });
});

describe("checks (A2UIPointer.evaluateChecks)", () => {
  const email: A2uiComponent = {
    id: "email",
    component: "TextField",
    label: "Email",
    value: { "@path": "/email" },
    "@checks": [
      { condition: call("required", { value: { "@path": "/email" } }), message: "Email required" },
      { condition: call("email", { value: { "@path": "/email" } }), message: "Invalid email" },
    ],
  };

  it("lists the messages of failing checks (testA2UIChecksAndMarkdownExport)", () => {
    expect(evaluateChecks(email, { email: "" })).toEqual(["Email required"]);
    expect(evaluateChecks(email, { email: "not-an-email" })).toEqual(["Invalid email"]);
    expect(evaluateChecks(email, { email: "ok@example.com" })).toEqual([]);
  });

  it("words a failing check without a message, and passes a component without checks", () => {
    expect(evaluateChecks({ id: "x", component: "TextField", "@checks": [{ condition: false }] }, {})).toEqual(["Invalid value"]);
    expect(evaluateChecks({ id: "x", component: "Text" }, {})).toEqual([]);
  });
});

describe("safe links (A2UIPointer.isSafeURL)", () => {
  it.each([
    ["javascript:alert(1)", false],
    ["  JavaScript:alert(1)", false],
    ["vbscript:msgbox(1)", false],
    ["data:text/html,<script>", false],
    ["", false],
    ["   ", false],
    ["https://example.com/card.png", true],
    ["data:image/png;base64,AAAA", true],
    ["mailto:dev@example.com", true],
  ])("%j is safe: %s", (url, safe) => {
    expect(isSafeUrl(url)).toBe(safe);
  });
});

describe("components (A2UIComponent(dict:))", () => {
  it("reads flat and v0.8 wrapped components, usageHint as variant", () => {
    expect(normalizeComponent({ id: "t", component: "Text", text: { literalString: "Hi" }, usageHint: "h2" })).toEqual({ id: "t", component: "Text", text: "Hi", variant: "h2" });
    expect(normalizeComponent({ id: "t", component: "Text", usageHint: "h2", variant: "body" })).toEqual({ id: "t", component: "Text", usageHint: "h2", variant: "body" });
    expect(normalizeComponent({ id: "b", component: { Button: { label: { literalString: "Go" } } }, weight: 1 })).toEqual({ id: "b", component: "Button", label: "Go", weight: 1 });
  });

  it("refuses components without an id or a name, and the Surface wrapper", () => {
    expect(normalizeComponent({ component: "Text" })).toBeNull();
    expect(normalizeComponent({ id: "  ", component: "Text" })).toBeNull();
    expect(normalizeComponent({ id: "x" })).toBeNull();
    expect(normalizeComponent({ id: "x", component: { A: {}, B: {} } })).toBeNull();
    expect(normalizeComponent({ id: "x", component: "Surface" })).toBeNull();
    expect(normalizeComponent(["x"])).toBeNull();
  });

  it("unwraps v0.8 literals and keeps metadata as it came", () => {
    const component = normalizeComponent({
      id: "c",
      component: "Column",
      children: { explicitList: ["a", "b"] },
      count: { literalNumber: 3 },
      on: { literalBoolean: true },
      list: { literalArray: [{ literalString: "x" }] },
      bound: { literalString: "fallback", path: "/name" },
      "@metadata": { literalString: "kept" },
    });
    expect(component).toEqual({
      id: "c", component: "Column", children: ["a", "b"], count: 3, on: true, list: ["x"], bound: { "@path": "/name" }, "@metadata": { literalString: "kept" },
    });
  });
});

describe("the materializer (A2UIMaterializer)", () => {
  it("builds a v0.8 card streamed out of order (testA2UIMaterializerV08StreamingOrderAndWrappedComponents)", () => {
    const snaps = materializeA2ui([
      { surfaceUpdate: { surfaceId: "weather_card", components: [
        { id: "main_col", component: { Column: { children: { explicitList: ["hdr", "rows"] } } } },
        { id: "hdr", component: { Text: { text: { literalString: "San Francisco" }, usageHint: "h2" } } },
        { id: "rows", component: { List: { children: { template: { componentId: "row_tpl", dataBinding: "/days" } } } } },
        { id: "row_tpl", component: { Text: { text: { literalString: "fallback", path: "label" } } } },
      ] } },
      { dataModelUpdate: { surfaceId: "weather_card", path: "/", contents: [
        { key: "city", valueString: "SF" }, { key: "temp", valueNumber: 68 }, { key: "sunny", valueBoolean: true },
      ] } },
      { beginRendering: { surfaceId: "weather_card", root: "main_col", title: "SF Weather" } },
    ]);
    expect(snaps).toHaveLength(1);
    const [snap] = snaps;
    expect([snap.surfaceId, snap.root, snap.title, snap.components.length]).toEqual(["weather_card", "main_col", "SF Weather", 4]);
    expect(snap.components[0].children).toEqual(["hdr", "rows"]);
    expect(snap.components[1].text).toBe("San Francisco");
    expect(snap.components[1].variant).toBe("h2");
    expect(snap.components[2].children).toEqual({ componentId: "row_tpl", path: "/days" });
    expect(snap.components[3].text).toEqual({ "@path": "label" });
    expect(snap.dataModel).toEqual({ city: "SF", temp: 68, sunny: true });
  });

  it("builds a v1.0 card, updates its components in place and sets data at a path", () => {
    const [snap] = materializeA2ui([
      { createSurface: { surfaceId: "s", catalogId: "custom", sendDataModel: false, components: [{ id: "root", component: "Column", children: ["a"] }, { id: "a", component: "Text", text: "One" }], dataModel: { n: 1 } } },
      { updateComponents: { surfaceId: "s", components: [{ id: "a", component: "Text", text: "Uno" }, { id: "b", component: "Text", text: "Two" }] } },
      { updateDataModel: { surfaceId: "s", path: "/nested/value", value: "x" } },
    ]);
    expect(snap).toMatchObject({ surfaceId: "s", catalogId: "custom", sendDataModel: false, root: "root", deleted: false, version: "1.0", title: null });
    expect(snap.components.map((c) => [c.id, c.text])).toEqual([["root", undefined], ["a", "Uno"], ["b", "Two"]]);
    expect(snap.dataModel).toEqual({ n: 1, nested: { value: "x" } });
  });

  it("reads nested v0.8 data and a value of any kind", () => {
    const [snap] = materializeA2ui([
      { beginRendering: { surfaceId: "s", root: "r" } },
      { dataModelUpdate: { surfaceId: "s", contents: [{ key: "user", valueMap: [{ key: "name", valueString: "Ada" }] }, { key: "raw", value: [1, 2] }, { key: "none" }, { valueString: "no key" }] } },
    ]);
    expect(snap.dataModel).toEqual({ user: { name: "Ada" }, raw: [1, 2], none: null });
  });

  it("closes a deleted surface and starts a fresh one when it is created again", () => {
    const create = { createSurface: { surfaceId: "s", title: "Old", components: [{ id: "root", component: "Text", text: "A" }], dataModel: { a: 1 } } };
    const [deleted] = materializeA2ui([create, { deleteSurface: { surfaceId: "s" } }]);
    expect(deleted).toMatchObject({ surfaceId: "s", deleted: true, components: [], title: "Old" });
    const [again] = materializeA2ui([create, { deleteSurface: { surfaceId: "s" } }, { createSurface: { surfaceId: "s", components: [{ id: "root", component: "Text", text: "B" }] } }]);
    expect(again).toMatchObject({ deleted: false, title: null, dataModel: {} });
    expect(again.components.map((c) => c.text)).toEqual(["B"]);
  });

  it("leaves out a surface whose root component has not come yet", () => {
    expect(materializeA2ui([{ updateComponents: { surfaceId: "s", components: [{ id: "child", component: "Text" }] } }])).toEqual([]);
    expect(materializeA2ui([{ createSurface: { surfaceId: "s", rootId: " main ", components: [{ id: "main", component: "Text" }] } }])[0].root).toBe("main");
  });

  it("lists surfaces in the order they first appeared, the caller's title over their own", () => {
    const snaps = materializeA2ui([
      { createSurface: { surfaceId: "b", title: "Bee", components: [{ id: "root", component: "Text" }] } },
      { createSurface: { surfaceId: "a", components: [{ id: "root", component: "Text" }] } },
      { updateDataModel: { surfaceId: "b", value: { x: 1 } } },
      { createSurface: { surfaceId: "  " } },
      { unknown: { surfaceId: "c" } },
    ], "Shown");
    expect(snaps.map((s) => [s.surfaceId, s.title])).toEqual([["b", "Shown"], ["a", "Shown"]]);
    expect(snaps[0].dataModel).toEqual({ x: 1 });
  });
});

describe("cards in replies (A2UIMarkdownExtractor)", () => {
  it("leaves plain JSON fences alone and builds a2ui fences (testA2UIMarkdownExtractorFencedBlocksAndIgnoresPlainJSON)", () => {
    const plain = 'Here is some config JSON:\n```json\n{"version":"1.0","createSurface":{"surfaceId":"ignored","components":[{"id":"root","component":"Text","text":"No"}]}}\n```';
    expect(extractA2uiSurfaces(plain)).toEqual([]);
    const fenced = 'Here is an interactive summary card:\n```a2ui\n{"version":"1.0","createSurface":{"surfaceId":"inline_card","title":"Quick Summary","components":[{"id":"root","component":"Text","text":"All checks green!"}]}}\n```';
    const extracted = extractA2uiSurfaces(fenced);
    expect(extracted).toHaveLength(1);
    expect(extracted[0]).toMatchObject({ surfaceId: "inline_card", title: "Quick Summary" });
    expect(extracted[0].components[0].text).toBe("All checks green!");
  });

  it("reads JSON lists, JSONL, the media-type fence and CRLF line ends", () => {
    const jsonl = [
      "```application/a2ui+json",
      '{"updateComponents":{"surfaceId":"s","components":[{"id":"root","component":"Text","text":"Hi"}]}}',
      "not json",
      '{"updateDataModel":{"surfaceId":"s","path":"/n","value":2}}',
      "```",
    ].join("\r\n");
    const [snap] = extractA2uiSurfaces(jsonl);
    expect(snap.components[0].text).toBe("Hi");
    expect(snap.dataModel).toEqual({ n: 2 });
    const list = '```A2UI\n[{"createSurface":{"surfaceId":"x","components":[{"id":"root","component":"Text"}]}}, 3]\n```';
    expect(extractA2uiSurfaces(list).map((s) => s.surfaceId)).toEqual(["x"]);
  });

  it("waits for a fence to close and skips empty or unreadable ones", () => {
    expect(extractA2uiSurfaces('```a2ui\n{"createSurface":{"surfaceId":"open","components":[{"id":"root","component":"Text"}]}}')).toEqual([]);
    expect(extractA2uiSurfaces("```a2ui\n\n```")).toEqual([]);
    expect(extractA2uiSurfaces("```a2ui\n{broken\n```")).toEqual([]);
    expect(extractA2uiSurfaces("No fences here")).toEqual([]);
  });
});

describe("snapshots from the harness (A2UISurfaceSnapshot(update:), fromRawOutput)", () => {
  const snapshot = {
    version: "1.0",
    surfaceId: "deploy_card",
    root: "root",
    title: "Deploy",
    components: [{ id: "root", component: "Text", text: "Staging" }],
    dataModel: { env: "staging" },
    deleted: false,
  };

  it("reads an a2ui_surface update's snapshot", () => {
    const snap = snapshotFromUpdate({ sessionUpdate: "a2ui_surface", surface_id: "deploy_card", title: "Deploy", snapshot, deleted: false });
    expect(snap).toEqual({
      version: "1.0", surfaceId: "deploy_card", catalogId: DEFAULT_CATALOG_ID, sendDataModel: true, root: "root", title: "Deploy", deleted: false,
      components: [{ id: "root", component: "Text", text: "Staging" }], dataModel: { env: "staging" },
    });
  });

  it("falls back to the update's own id, title and deletion", () => {
    expect(snapshotFromUpdate({ surface_id: "gone", deleted: true, title: "Closed", catalog_id: "cat" })).toMatchObject({ surfaceId: "gone", deleted: true, title: "Closed", catalogId: "cat", components: [], dataModel: {} });
    expect(snapshotFromUpdate({ surfaceId: "camel" })?.surfaceId).toBe("camel");
    expect(snapshotFromUpdate({ snapshot: { components: [] } })).toBeNull();
  });

  it("materializes wire envelopes when the update has no snapshot", () => {
    const snap = snapshotFromUpdate({ title: "Wire", messages: [{ createSurface: { surfaceId: "w", components: [{ id: "root", component: "Text", text: "Hi" }] } }, "junk"] });
    expect(snap).toMatchObject({ surfaceId: "w", title: "Wire" });
  });

  it("reads render_a2ui output only when it succeeded", () => {
    const output = { type: "RenderA2ui", ok: true, surface_ids: ["deploy_card"], message: "Rendered", snapshots: [snapshot, { nope: true }] };
    expect(surfacesFromRawOutput(output).map((s) => s.surfaceId)).toEqual(["deploy_card"]);
    expect(surfacesFromRawOutput({ ...output, ok: false })).toEqual([]);
    expect(surfacesFromRawOutput({ ...output, type: "Other" })).toEqual([]);
    expect(surfacesFromRawOutput("text")).toEqual([]);
  });

  it("tells a changed surface from a repeated one", () => {
    const a = snapshotFromUpdate({ snapshot })!;
    expect(sameSurfacePayload(a, snapshotFromUpdate({ snapshot })!)).toBe(true);
    expect(sameSurfacePayload(a, snapshotFromUpdate({ snapshot: { ...snapshot, dataModel: { env: "prod" } } })!)).toBe(false);
    expect(sameSurfacePayload(a, snapshotFromUpdate({ snapshot: { ...snapshot, title: "Other" } })!)).toBe(false);
    expect(sameSurfacePayload(a, { ...a, deleted: true })).toBe(false);
  });

  it("parses a stored snapshot with defaults, and nothing from bad JSON", () => {
    expect(parseA2uiSnapshot('{"surfaceId":"s","components":[{"id":"root","component":"Text"},{"id":"bad"}]}')).toEqual({
      version: "1.0", surfaceId: "s", catalogId: undefined, sendDataModel: true, root: "root", components: [{ id: "root", component: "Text" }], dataModel: {}, title: null, deleted: false,
    });
    expect(parseA2uiSnapshot("{")).toBeNull();
    expect(parseA2uiSnapshot('{"components":[]}')).toBeNull();
    expect(parseA2uiSnapshot("null")).toBeNull();
  });
});
