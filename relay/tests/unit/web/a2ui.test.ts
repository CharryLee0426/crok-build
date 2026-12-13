import { describe, expect, it } from "vitest";
import {
  bindingPath,
  evaluateChecks,
  isSafeUrl,
  parseA2uiSnapshot,
  resolveDynamicValue,
  resolvePointer,
  resolveString,
  setPointer,
} from "@/lib/a2ui";
import type { A2uiComponent } from "@/lib/a2ui";

/**
 * The A2UI surface model the transcript's interactive cards run on (lib/a2ui.ts): snapshot parsing across the v1.0,
 * v0.9 and v0.8 shapes agents send, JSON Pointer binding, the check/expression functions, and the URL guard that keeps
 * script URLs out of images and links.
 */

const snap = (value: unknown) => parseA2uiSnapshot(JSON.stringify(value));

describe("parseA2uiSnapshot", () => {
  it("parses a v1.0 snapshot with its defaults", () => {
    const parsed = snap({
      surfaceId: "deploy",
      components: [{ id: "root", component: "Column", children: ["a"] }],
    });
    expect(parsed).toEqual({
      version: "1.0",
      surfaceId: "deploy",
      catalogId: undefined,
      sendDataModel: true,
      root: "root",
      components: [{ id: "root", component: "Column", children: ["a"] }],
      dataModel: {},
      title: null,
      deleted: false,
    });
  });

  it("keeps the given version, catalog, root, title, sendDataModel and deleted flag", () => {
    const parsed = snap({
      version: "0.9",
      surfaceId: "s",
      catalogId: "cat",
      sendDataModel: false,
      root: "main",
      title: "Card",
      deleted: 1,
      components: [],
      dataModel: { a: 1 },
    });
    expect(parsed).toMatchObject({
      version: "0.9",
      catalogId: "cat",
      sendDataModel: false,
      root: "main",
      title: "Card",
      deleted: true,
      dataModel: { a: 1 },
    });
  });

  it.each([
    ["invalid JSON", "{not json"],
    ["a JSON string", JSON.stringify("text")],
    ["null", "null"],
    ["a number", "42"],
    ["no surfaceId", JSON.stringify({ components: [] })],
    ["an empty surfaceId", JSON.stringify({ surfaceId: "" })],
    ["a numeric surfaceId", JSON.stringify({ surfaceId: 7 })],
  ])("rejects %s", (_name, raw) => {
    expect(parseA2uiSnapshot(raw)).toBeNull();
  });

  it("falls back to an empty root name and data model when they are malformed", () => {
    const parsed = snap({ surfaceId: "s", root: "", components: "nope", dataModel: [1, 2] });
    expect(parsed?.root).toBe("root");
    expect(parsed?.components).toEqual([]);
    expect(parsed?.dataModel).toEqual({});
  });

  it("drops components without a usable id, without a component, and the reserved Surface", () => {
    const parsed = snap({
      surfaceId: "s",
      components: [
        null,
        "text",
        [1],
        { component: "Text" },
        { id: "   ", component: "Text" },
        { id: 3, component: "Text" },
        { id: "no-component" },
        { id: "two-wrapped", component: { Text: {}, Button: {} } },
        { id: "array-component", component: ["Text"] },
        { id: "surface", component: "Surface" },
        { id: "ok", component: "Text", text: "hi" },
      ],
    });
    expect(parsed?.components.map((c) => c.id)).toEqual(["ok"]);
  });

  it("unwraps v0.8 components and their literal values", () => {
    const parsed = snap({
      version: "0.8",
      surfaceId: "legacy",
      root: "main",
      components: [
        { id: "main", component: { Column: { children: { explicitList: ["hdr", "items"] } } } },
        { id: "hdr", component: { Text: { text: { literalString: "Title" }, usageHint: "h2" } } },
        { id: "items", component: { List: { children: { template: { componentId: "row", dataBinding: "/rows" } } } } },
        { id: "row", component: { Text: { text: { literalString: "fallback", path: "name" } } } },
        { id: "num", component: { Slider: { value: { literalNumber: 4 }, max: { literalNumber: 10 } } } },
        { id: "flag", component: { CheckBox: { value: { literalBoolean: true } } } },
        { id: "arr", component: { ChoicePicker: { options: { literalArray: [{ label: { literalString: "A" } }] } } } },
      ],
    });
    const byId = new Map(parsed?.components.map((c) => [c.id, c]));
    expect(byId.get("main")).toEqual({ id: "main", component: "Column", children: ["hdr", "items"] });
    expect(byId.get("hdr")).toEqual({ id: "hdr", component: "Text", text: "Title", variant: "h2" });
    expect(byId.get("items")?.children).toEqual({ componentId: "row", path: "/rows" });
    expect(byId.get("row")?.text).toEqual({ "@path": "name" });
    expect(byId.get("num")).toMatchObject({ value: 4, max: 10 });
    expect(byId.get("flag")?.value).toBe(true);
    expect(byId.get("arr")?.options).toEqual([{ label: "A" }]);
  });

  it("keeps a wrapped component's outer properties unless the inner object sets them", () => {
    const parsed = snap({
      surfaceId: "s",
      components: [{ id: "b", weight: 2, label: "outer", component: { Button: { label: "inner" } } }],
    });
    expect(parsed?.components[0]).toEqual({ id: "b", component: "Button", label: "inner", weight: 2 });
  });

  it("treats a wrapped component with a non-object body as having no properties", () => {
    const parsed = snap({ surfaceId: "s", components: [{ id: "d", component: { Divider: null } }] });
    expect(parsed?.components[0]).toEqual({ id: "d", component: "Divider" });
  });

  it("maps usageHint to variant only when no variant is given", () => {
    const parsed = snap({
      surfaceId: "s",
      components: [
        { id: "a", component: "Text", usageHint: "h1" },
        { id: "b", component: "Text", usageHint: "h1", variant: "caption" },
      ],
    });
    expect(parsed?.components[0]).toMatchObject({ variant: "h1" });
    expect(parsed?.components[0]).not.toHaveProperty("usageHint");
    expect(parsed?.components[1]).toMatchObject({ variant: "caption", usageHint: "h1" });
  });

  it("leaves the @-annotations untouched", () => {
    const checks = [{ condition: { literalBoolean: false }, message: "x" }];
    const parsed = snap({
      surfaceId: "s",
      components: [
        {
          id: "t",
          component: "TextField",
          "@checks": checks,
          "@accessibility": { label: { literalString: "L" } },
          "@metadata": { literalString: "m" },
          "@catalogId": "c",
        },
      ],
    });
    const comp = parsed?.components[0];
    expect(comp?.["@checks"]).toEqual(checks);
    expect(comp?.["@accessibility"]).toEqual({ label: { literalString: "L" } });
    expect(comp?.["@metadata"]).toEqual({ literalString: "m" });
    expect(comp?.["@catalogId"]).toBe("c");
  });

  it("normalizes a template given with a path, and drops unknown template fields", () => {
    const parsed = snap({
      surfaceId: "s",
      components: [
        { id: "l1", component: "List", children: { template: { componentId: "r", path: "/xs", extra: 1 } } },
        { id: "l2", component: "List", children: { template: { componentId: "r" } } },
        { id: "l3", component: "List", children: { template: ["not", "an", "object"] } },
      ],
    });
    expect(parsed?.components[0].children).toEqual({ componentId: "r", path: "/xs" });
    expect(parsed?.components[1].children).toEqual({ componentId: "r" });
    expect(parsed?.components[2].children).toEqual({ template: ["not", "an", "object"] });
  });
});

describe("resolvePointer", () => {
  const data = { user: { name: "Ada", tags: ["a", "b"] }, "a/b": 1, "m~n": 2, list: [{ x: 1 }, { x: 2 }] };

  it("returns the root for an empty pointer and for /", () => {
    expect(resolvePointer(data, "")).toBe(data);
    expect(resolvePointer(data, "/")).toBe(data);
  });

  it("walks objects and arrays", () => {
    expect(resolvePointer(data, "/user/name")).toBe("Ada");
    expect(resolvePointer(data, "/user/tags/1")).toBe("b");
    expect(resolvePointer(data, "/list/0/x")).toBe(1);
  });

  it("decodes ~1 and ~0 escapes", () => {
    expect(resolvePointer(data, "/a~1b")).toBe(1);
    expect(resolvePointer(data, "/m~0n")).toBe(2);
  });

  it.each(["/user/tags/2", "/user/tags/-1", "/user/tags/x", "/user/tags/1.5", "/missing/deeper", "/user/name/len"])(
    "is undefined for %s",
    (pointer) => {
      expect(resolvePointer(data, pointer)).toBeUndefined();
    },
  );

  it("resolves a relative pointer against the scope, or the root without one", () => {
    expect(resolvePointer(data, "x", { x: 9 })).toBe(9);
    expect(resolvePointer(data, "user/name")).toBe("Ada");
    expect(resolvePointer(data, "/user/name", { user: { name: "scoped" } })).toBe("Ada");
  });
});

describe("setPointer", () => {
  it("sets a nested value without touching the original", () => {
    const root = { user: { email: "", name: "Ada" }, other: { keep: true } };
    const next = setPointer(root, "/user/email", "ada@example.com");
    expect(next).toEqual({ user: { email: "ada@example.com", name: "Ada" }, other: { keep: true } });
    expect(root.user.email).toBe("");
    expect(next.other).toBe(root.other);
  });

  it("creates missing objects along the way and replaces non-objects", () => {
    expect(setPointer({}, "/a/b/c", 1)).toEqual({ a: { b: { c: 1 } } });
    expect(setPointer({ a: 5 }, "/a/b", 1)).toEqual({ a: { b: 1 } });
    expect(setPointer({ a: [1, 2] }, "/a/b", 1)).toEqual({ a: { b: 1 } });
  });

  it("accepts a pointer without the leading slash and decodes escapes", () => {
    expect(setPointer({}, "x", 1)).toEqual({ x: 1 });
    expect(setPointer({}, "/a~1b/m~0n", 2)).toEqual({ "a/b": { "m~n": 2 } });
  });

  it("replaces the whole model at the root, only with an object", () => {
    expect(setPointer({ a: 1 }, "/", { b: 2 })).toEqual({ b: 2 });
    expect(setPointer({ a: 1 }, "", "text")).toEqual({});
    expect(setPointer({ a: 1 }, "/", [1])).toEqual({});
  });
});

describe("bindingPath", () => {
  it("reads @path and the v0.9 lone path", () => {
    expect(bindingPath({ "@path": "/a" })).toBe("/a");
    expect(bindingPath({ path: "/b" })).toBe("/b");
  });

  it.each([null, undefined, "x", 3, [{ "@path": "/a" }], { path: "/a", other: 1 }, { path: 4 }, {}])(
    "is null for %j",
    (value) => {
      expect(bindingPath(value)).toBeNull();
    },
  );
});

describe("resolveDynamicValue", () => {
  const data = { user: { email: "ada@example.com", age: "36", name: "  " }, items: [1, 2], none: null };
  const call = (name: string, args: Record<string, unknown>, keyword: "@call" | "call" = "@call") =>
    resolveDynamicValue({ [keyword]: name, args }, data);

  it("passes literals through and resolves bindings, arrays and nested objects", () => {
    expect(resolveDynamicValue("x", data)).toBe("x");
    expect(resolveDynamicValue(5, data)).toBe(5);
    expect(resolveDynamicValue(null, data)).toBeNull();
    expect(resolveDynamicValue({ "@path": "/user/email" }, data)).toBe("ada@example.com");
    expect(resolveDynamicValue([{ path: "/items/1" }, "y"], data)).toEqual([2, "y"]);
    expect(resolveDynamicValue({ to: { "@path": "/user/email" }, n: 1 }, data)).toEqual({ to: "ada@example.com", n: 1 });
  });

  it("resolves a relative binding against the scope", () => {
    expect(resolveDynamicValue({ "@path": "name" }, data, { name: "row" })).toBe("row");
  });

  it("required: missing, blank and empty values fail", () => {
    expect(call("required", { value: { "@path": "/user/email" } })).toBe(true);
    expect(call("required", { value: { "@path": "/user/name" } })).toBe(false);
    expect(call("required", { value: { "@path": "/missing" } })).toBe(false);
    expect(call("required", { value: { "@path": "/none" } })).toBe(false);
    expect(call("required", { value: [] })).toBe(false);
    expect(call("required", { value: [0] })).toBe(true);
    expect(call("required", { value: 0 })).toBe(true);
    expect(call("required", { value: false })).toBe(true);
  });

  it("email: empty passes (required's job), malformed fails", () => {
    expect(call("email", { value: "" })).toBe(true);
    expect(call("email", { value: "  " })).toBe(true);
    expect(call("email", { value: { "@path": "/user/email" } })).toBe(true);
    expect(call("email", { value: "a@b" })).toBe(false);
    expect(call("email", { value: "a b@c.d" })).toBe(false);
    expect(call("email", { value: "plain" })).toBe(false);
  });

  it("regex: matches, and an empty or invalid pattern passes", () => {
    expect(call("regex", { value: "abc-123", pattern: "^[a-z]+-\\d+$" })).toBe(true);
    expect(call("regex", { value: "abc", pattern: "^\\d+$" })).toBe(false);
    expect(call("regex", { value: "abc", pattern: "" })).toBe(true);
    expect(call("regex", { value: "abc", pattern: "(" })).toBe(true);
  });

  it("length: counts strings and arrays against min and max", () => {
    expect(call("length", { value: "abc", min: 3, max: 3 })).toBe(true);
    expect(call("length", { value: "ab", min: 3 })).toBe(false);
    expect(call("length", { value: "abcd", max: 3 })).toBe(false);
    expect(call("length", { value: { "@path": "/items" }, min: 2 })).toBe(true);
    expect(call("length", { value: 12345, max: 0 })).toBe(true);
    expect(call("length", { value: 12345, min: 1 })).toBe(false);
    expect(call("length", { value: "x", min: "2" })).toBe(true);
  });

  it("numeric: accepts numbers and numeric strings within bounds", () => {
    expect(call("numeric", { value: 42, min: 10, max: 50 })).toBe(true);
    expect(call("numeric", { value: 99, min: 10, max: 50 })).toBe(false);
    expect(call("numeric", { value: 5, min: 10 })).toBe(false);
    expect(call("numeric", { value: { "@path": "/user/age" } })).toBe(true);
    expect(call("numeric", { value: "" })).toBe(false);
    expect(call("numeric", { value: "  " })).toBe(false);
    expect(call("numeric", { value: "12abc" })).toBe(false);
    expect(call("numeric", { value: Infinity })).toBe(false);
    expect(call("numeric", { value: null })).toBe(false);
  });

  it("formatString: fills ${pointer} placeholders, empty for missing values", () => {
    expect(call("formatString", { value: "Hi ${/user/email}!" })).toBe("Hi ada@example.com!");
    expect(call("formatString", { value: "[${ /missing }][${/none}]" })).toBe("[][]");
    expect(call("formatString", { value: "${/items/0}+${/items/1}" })).toBe("1+2");
    expect(resolveDynamicValue({ "@call": "formatString", args: { value: "#${n}" } }, data, { n: 3 })).toBe("#3");
  });

  it("not, and, or", () => {
    expect(call("not", { value: false })).toBe(true);
    expect(call("not", { value: { "@path": "/user/email" } })).toBe(false);
    expect(call("and", { values: [true, { "@path": "/user/email" }] })).toBe(true);
    expect(call("and", { values: [true, { "@path": "/none" }] })).toBe(false);
    expect(call("and", { values: "nope" })).toBe(true);
    expect(call("or", { values: [false, { "@path": "/items/0" }] })).toBe(true);
    expect(call("or", { values: [false, 0, ""] })).toBe(false);
    expect(call("or", {})).toBe(false);
  });

  it("accepts the v0.9 `call` keyword and nests calls", () => {
    expect(call("not", { value: { call: "required", args: { value: "" } } }, "call")).toBe(true);
  });

  it("is undefined for an unknown function, and tolerates missing args", () => {
    expect(call("launchMissiles", {})).toBeUndefined();
    expect(resolveDynamicValue({ "@call": "required" }, data)).toBe(false);
    expect(resolveDynamicValue({ "@call": "required", args: [1] }, data)).toBe(false);
  });
});

describe("resolveString", () => {
  it("stringifies, with empty for null and undefined", () => {
    expect(resolveString({ "@path": "/n" }, { n: 3 })).toBe("3");
    expect(resolveString({ "@path": "/missing" }, {})).toBe("");
    expect(resolveString(null, {})).toBe("");
    expect(resolveString(true, {})).toBe("true");
  });
});

describe("evaluateChecks", () => {
  const field = (checks: unknown): A2uiComponent => ({ id: "f", component: "TextField", "@checks": checks as never });
  const required = { "@call": "required", args: { value: { "@path": "/email" } } };
  const email = { "@call": "email", args: { value: { "@path": "/email" } } };

  it("returns the messages of failing checks in order", () => {
    const comp = field([
      { condition: required, message: "Required" },
      { condition: email, message: "Invalid email" },
    ]);
    expect(evaluateChecks(comp, { email: "" })).toEqual(["Required"]);
    expect(evaluateChecks(comp, { email: "nope" })).toEqual(["Invalid email"]);
    expect(evaluateChecks(comp, { email: "a@b.co" })).toEqual([]);
  });

  it("uses a generic message when the check has none", () => {
    expect(evaluateChecks(field([{ condition: false }]), {})).toEqual(["Invalid value"]);
  });

  it("ignores missing, empty and malformed check lists", () => {
    expect(evaluateChecks({ id: "x", component: "Text" }, {})).toEqual([]);
    expect(evaluateChecks(field([]), {})).toEqual([]);
    expect(evaluateChecks(field("nope"), {})).toEqual([]);
    expect(evaluateChecks(field([null, 3, { condition: true }]), {})).toEqual([]);
  });

  it("evaluates relative bindings in the given scope", () => {
    const comp = field([{ condition: { "@call": "required", args: { value: { "@path": "name" } } }, message: "Name" }]);
    expect(evaluateChecks(comp, {}, { name: "" })).toEqual(["Name"]);
    expect(evaluateChecks(comp, {}, { name: "x" })).toEqual([]);
  });
});

describe("isSafeUrl", () => {
  it.each([
    "javascript:alert(1)",
    "  JavaScript:alert(1)",
    "vbscript:msgbox(1)",
    "data:text/html,<script>alert(1)</script>",
    "DATA:TEXT/HTML;base64,PHNjcmlwdD4=",
    "",
    "   ",
  ])("rejects %j", (url) => {
    expect(isSafeUrl(url)).toBe(false);
  });

  it.each(["https://example.com/a.png", "http://x.dev", "data:image/png;base64,AAAA", "/relative/path.png", "mailto:a@b.c"])(
    "accepts %j",
    (url) => {
      expect(isSafeUrl(url)).toBe(true);
    },
  );
});
