/**
 * convex/lib/starting.ts, the pure parts: sessions started from another device (`pending:` ids, titles, folders), what
 * each crok version can do (features), and checking a chosen model and thinking level. modelsFor and appendNotice read
 * and write the database and are covered in tests/convex/lib.test.ts.
 */
import { describe, expect, test } from "vitest";
import type { Doc } from "../../../convex/_generated/dataModel";
import {
  EMBEDDED_MODELS_MAX,
  STARTING_PREFIX,
  appliesSetup,
  embeddedModels,
  isAbsolutePath,
  isStarting,
  opensWithSetup,
  sessionSetup,
  supports,
  takesAttachments,
  titleFromPrompt,
} from "../../../convex/lib/starting";

type Models = Doc<"modelLists">["models"];

function codeOf(work: () => unknown): string | undefined {
  try {
    work();
  } catch (error) {
    return (error as { data?: { code?: string } }).data?.code;
  }
  return undefined;
}

describe("starting sessions", () => {
  test("a session made from another device has a pending: id until its computer binds it", () => {
    expect(STARTING_PREFIX).toBe("pending:");
    expect(isStarting({ sessionId: "pending:4b1c" })).toBe(true);
    expect(isStarting({ sessionId: "0199e2e0-aaaa" })).toBe(false);
    expect(isStarting({ sessionId: "xpending:" })).toBe(false);
  });

  test("its title is the first non-empty line of its first prompt, at most 80 characters", () => {
    expect(titleFromPrompt(undefined)).toBe("New session");
    expect(titleFromPrompt("")).toBe("New session");
    expect(titleFromPrompt("  \n\n  ")).toBe("New session");
    expect(titleFromPrompt("\n  Fix the login  \nmore detail")).toBe("Fix the login");
    const long = "x".repeat(100);
    const title = titleFromPrompt(long);
    expect(title).toHaveLength(80);
    expect(title.endsWith("…")).toBe(true);
    expect(titleFromPrompt("y".repeat(80))).toBe("y".repeat(80));
  });

  test.each([
    ["/Users/ada/src", true],
    ["C:\\src\\app", true],
    ["d:/src/app", true],
    ["\\\\server\\share", true],
    ["src/app", false],
    ["~/src", false],
    ["C:", false],
    ["", false],
  ])("isAbsolutePath(%j) is %s", (path, absolute) => {
    expect(isAbsolutePath(path)).toBe(absolute);
  });
});

describe("what a crok process can do", () => {
  const old = {};
  const v1 = { features: [] as string[] };
  const current = { features: ["create", "config", "git", "setup", "attachments"] };

  test("every crok takes the first relay's commands", () => {
    for (const type of ["prompt", "cancel", "info", "history", "answer", "a2ui_action"] as const) {
      expect(supports(old, type)).toBe(true);
    }
  });

  test("create, config and git only when announced", () => {
    for (const type of ["create", "config", "git"] as const) {
      expect(supports(old, type)).toBe(false);
      expect(supports(v1, type)).toBe(false);
      expect(supports(current, type)).toBe(true);
      expect(supports({ features: [type] }, type)).toBe(true);
    }
  });

  test("attachments only when announced", () => {
    expect(takesAttachments(old)).toBe(false);
    expect(takesAttachments(current)).toBe(true);
  });

  test("a crok applies a create's model with `setup`, or `git` (2.0.1 and 2.0.2 did without saying)", () => {
    expect(appliesSetup(old)).toBe(false);
    expect(appliesSetup({ features: ["create", "config"] })).toBe(false);
    expect(appliesSetup({ features: ["setup"] })).toBe(true);
    expect(appliesSetup({ features: ["git"] })).toBe(true);
  });

  test("any crok opens a session without a chosen model; one with a choice needs one that applies it", () => {
    expect(opensWithSetup(old, {})).toBe(true);
    expect(opensWithSetup(old, { model: null, effort: null })).toBe(true);
    expect(opensWithSetup(old, { model: "grok-4" })).toBe(false);
    expect(opensWithSetup(old, { effort: "high" })).toBe(false);
    expect(opensWithSetup(current, { model: "grok-4", effort: "high" })).toBe(true);
  });
});

describe("sessionSetup", () => {
  const efforts = [
    { id: "low", name: "Low", value: "low" },
    { id: "effort-hi", name: "High", value: "high" },
    { id: "plain", name: "Plain" },
  ];
  const models: Models = [
    { id: "grok-4", name: "Grok 4", efforts },
    { id: "grok-3-mini", name: "Grok 3 Mini", efforts: [] },
  ];

  test("nothing chosen is the computer's default", () => {
    expect(sessionSetup(models, undefined, undefined)).toEqual({});
    expect(sessionSetup(models, "  ", " ")).toEqual({});
  });

  test("a thinking level needs a model", () => {
    expect(codeOf(() => sessionSetup(models, undefined, "high"))).toBe("INVALID");
  });

  test("an unknown model is refused when the computer's list is known", () => {
    expect(codeOf(() => sessionSetup(models, "gpt-9", undefined))).toBe("INVALID");
  });

  test("any model goes while the list is unknown or empty", () => {
    expect(sessionSetup(null, "gpt-9", "max")).toEqual({ model: "gpt-9", effort: "max", effortValue: "max" });
    expect(sessionSetup([], "gpt-9", undefined)).toEqual({ model: "gpt-9", effort: undefined, effortValue: undefined });
  });

  test("a thinking level is matched by id or by value: the bridge gets the id, the row the value", () => {
    expect(sessionSetup(models, " grok-4 ", "high")).toEqual({
      model: "grok-4",
      effort: "effort-hi",
      effortValue: "high",
    });
    expect(sessionSetup(models, "grok-4", "effort-hi")).toEqual({
      model: "grok-4",
      effort: "effort-hi",
      effortValue: "high",
    });
    expect(sessionSetup(models, "grok-4", "plain")).toEqual({ model: "grok-4", effort: "plain", effortValue: "plain" });
  });

  test("a thinking level the model does not offer is refused", () => {
    expect(codeOf(() => sessionSetup(models, "grok-4", "xhigh"))).toBe("INVALID");
    expect(codeOf(() => sessionSetup(models, "grok-3-mini", "low"))).toBe("INVALID");
  });

  test("a model alone", () => {
    expect(sessionSetup(models, "grok-3-mini", undefined)).toEqual({
      model: "grok-3-mini",
      effort: undefined,
      effortValue: undefined,
    });
  });
});

describe("embeddedModels", () => {
  const model = (i: number) => ({ id: `m${i}`, name: `M${i}`, efforts: [] });

  test("up to 200 models are embedded in sessions:get; a longer list is left to devices:models", () => {
    expect(EMBEDDED_MODELS_MAX).toBe(200);
    expect(embeddedModels(null)).toBeNull();
    const short = Array.from({ length: 200 }, (_, i) => model(i));
    expect(embeddedModels(short)).toBe(short);
    expect(embeddedModels([...short, model(200)])).toBeNull();
  });
});
