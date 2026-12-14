import { describe, expect, it } from "vitest";
import {
  cardChoices,
  choiceName,
  composerCommands,
  currentModel,
  currentValue,
  levelName,
  matchChoice,
  parseSlash,
} from "@/components/session/BotCommands";
import type { CardSession } from "@/components/session/BotCommands";
import { FAKE_MODELS, FAKE_SLASH_COMMANDS } from "@/components/preview/fixtures";
import { translate } from "@/lib/i18n";
import type { Lang, MessageKey } from "@/lib/i18n";
import type { ModelChoice } from "@/lib/types";

/**
 * The slash-command logic behind the composer (components/session/BotCommands.tsx), without rendering: parsing a typed
 * command, matching `/model` and `/think` arguments to the computer's choices, finding the session's model under
 * older crok ids, naming thinking levels in the reader's language, and building the command list.
 */

const t = (key: MessageKey) => translate("en", key);
const tIn = (lang: Lang) => (key: MessageKey) => translate(lang, key);

function session(over: Partial<CardSession> = {}): CardSession {
  return { model: "grok-4", effort: null, deviceName: "MacBook Pro", deviceOnline: true, models: FAKE_MODELS, ...over };
}

describe("parseSlash", () => {
  it.each([
    ["/model", { name: "model", arg: "" }],
    ["  /MODEL  grok 4 ", { name: "model", arg: "grok 4" }],
    ["/new fix the\nbuild", { name: "new", arg: "fix the\nbuild" }],
    ["/think\thigh", { name: "think", arg: "high" }],
    ["/compact", { name: "compact", arg: "" }],
    ["/a-b_c:d x", { name: "a-b_c:d", arg: "x" }],
  ])("%j", (text, parsed) => {
    expect(parseSlash(text)).toEqual(parsed);
  });

  it.each(["model", "", "/", "/ model", "//model", "/usr/bin/ls", "hello /model", "/model/x"])("not a command: %j", (text) => {
    expect(parseSlash(text)).toBeNull();
  });
});

describe("matchChoice", () => {
  const claude = FAKE_MODELS[2].efforts;

  it("matches an id, name, or canonical value exactly, ignoring case", () => {
    expect(matchChoice(FAKE_MODELS, "GROK-4")).toEqual({ match: FAKE_MODELS[1] });
    expect(matchChoice(FAKE_MODELS, "grok code fast 1")).toEqual({ match: FAKE_MODELS[0] });
    expect(matchChoice(claude, "high")).toEqual({ match: claude[2] });
    expect(matchChoice(claude, "budget-4k")).toEqual({ match: claude[0] });
  });

  it("prefers an exact match over prefixes", () => {
    // "grok-4" is also a prefix of "grok-4-fast" through OpenRouter's name, but it is an exact id.
    expect(matchChoice(FAKE_MODELS, "grok-4")).toEqual({ match: FAKE_MODELS[1] });
  });

  it("takes the one choice an argument is a prefix of", () => {
    expect(matchChoice(FAKE_MODELS, "deepseek/")).toEqual({ match: FAKE_MODELS[3] });
    expect(matchChoice(claude, "med")).toEqual({ match: claude[1] });
  });

  it("says whether nothing or several matched", () => {
    expect(matchChoice(FAKE_MODELS, "gpt-9")).toEqual({ match: null, reason: "none" });
    expect(matchChoice(FAKE_MODELS, "grok")).toEqual({ match: null, reason: "several" });
    expect(matchChoice([], "x")).toEqual({ match: null, reason: "none" });
  });

  it("matches the trimmed argument", () => {
    expect(matchChoice(claude, "  LOW ")).toEqual({ match: claude[0] });
  });
});

describe("currentModel", () => {
  it("finds the model by id", () => {
    expect(currentModel(FAKE_MODELS, "grok-4")?.name).toBe("Grok 4");
  });

  it("finds an older crok's provider-less id, first in the computer's order", () => {
    expect(currentModel(FAKE_MODELS, "claude-sonnet-4-5")?.id).toBe("anthropic/claude-sonnet-4-5");
    expect(currentModel(FAKE_MODELS, "deepseek/deepseek-v3.2-exp")?.id).toBe("openrouter/deepseek/deepseek-v3.2-exp");
    const twice: ModelChoice[] = [
      { id: "a/m", name: "First", efforts: [] },
      { id: "b/m", name: "Second", efforts: [] },
    ];
    expect(currentModel(twice, "m")?.name).toBe("First");
  });

  it("finds the model by name, ignoring case", () => {
    expect(currentModel(FAKE_MODELS, "grok code fast 1")?.id).toBe("grok-code-fast-1");
  });

  it("is null without models, without a model, or for an unknown one", () => {
    expect(currentModel(null, "grok-4")).toBeNull();
    expect(currentModel(FAKE_MODELS, null)).toBeNull();
    expect(currentModel(FAKE_MODELS, "")).toBeNull();
    expect(currentModel(FAKE_MODELS, "gpt-9")).toBeNull();
  });
});

describe("cardChoices", () => {
  it("offers the computer's models, or the current model's levels", () => {
    expect(cardChoices(session(), "model")).toBe(FAKE_MODELS);
    expect(cardChoices(session(), "reasoning_effort")).toBe(FAKE_MODELS[1].efforts);
  });

  it("offers no levels for a model without them or an unknown model", () => {
    expect(cardChoices(session({ model: "deepseek/deepseek-chat" }), "reasoning_effort")).toEqual([]);
    expect(cardChoices(session({ model: "gpt-9" }), "reasoning_effort")).toEqual([]);
  });

  it("is null while the computer's models are unknown", () => {
    expect(cardChoices(session({ models: null }), "model")).toBeNull();
    expect(cardChoices(session({ models: null }), "reasoning_effort")).toBeNull();
  });
});

describe("currentValue", () => {
  it("is the current model's id, or the session's own name for it", () => {
    expect(currentValue(session({ model: "claude-sonnet-4-5" }), "model")).toBe("anthropic/claude-sonnet-4-5");
    expect(currentValue(session({ model: "gpt-9" }), "model")).toBe("gpt-9");
    expect(currentValue(session({ models: null }), "model")).toBe("grok-4");
  });

  it("is the model's default level when the session has none", () => {
    expect(currentValue(session(), "reasoning_effort")).toBe("high");
    expect(currentValue(session({ model: "anthropic/claude-sonnet-4-5" }), "reasoning_effort")).toBe("budget-16k");
    expect(currentValue(session({ model: "deepseek/deepseek-chat" }), "reasoning_effort")).toBeNull();
  });

  it("maps the canonical level to the level's own id", () => {
    expect(currentValue(session({ model: "anthropic/claude-sonnet-4-5", effort: "high" }), "reasoning_effort")).toBe(
      "budget-32k",
    );
    expect(currentValue(session({ effort: "low" }), "reasoning_effort")).toBe("low");
  });

  it("keeps a level the computer doesn't list", () => {
    expect(currentValue(session({ effort: "max" }), "reasoning_effort")).toBe("max");
    expect(currentValue(session({ models: null, effort: "high" }), "reasoning_effort")).toBe("high");
  });
});

describe("levelName", () => {
  it("translates a plain English level", () => {
    expect(levelName(tIn("de"), { id: "high", name: "High" })).toBe(translate("de", "effort_high"));
    expect(levelName(tIn("ja"), { id: "budget-4k", name: "low", value: "low" })).toBe(translate("ja", "effort_low"));
    expect(levelName(t, { id: "xhigh", name: "Extra high" })).toBe("Extra high");
  });

  it("keeps the computer's own wording", () => {
    expect(levelName(tIn("de"), { id: "budget-4k", name: "Low (4k tokens)", value: "low" })).toBe("Low (4k tokens)");
  });

  it("names a bare level from the dictionary", () => {
    expect(levelName(tIn("fr"), { id: "medium" })).toBe(translate("fr", "effort_medium"));
    expect(levelName(t, { id: "DEFAULT" })).toBe("Default");
  });

  it("keeps a level the dictionary has no word for", () => {
    expect(levelName(t, { id: "turbo", name: "Turbo" })).toBe("Turbo");
    expect(levelName(t, { id: "budget-64k" })).toBe("budget-64k");
  });
});

describe("choiceName", () => {
  it("names models and levels", () => {
    expect(choiceName(t, session(), "model", "grok-4")).toBe("Grok 4");
    expect(choiceName(t, session(), "model", "gpt-9")).toBe("gpt-9");
    expect(choiceName(t, session({ model: "anthropic/claude-sonnet-4-5" }), "reasoning_effort", "budget-32k")).toBe("High");
    expect(choiceName(tIn("de"), session(), "reasoning_effort", "xhigh")).toBe(translate("de", "effort_xhigh"));
    expect(choiceName(t, session(), "reasoning_effort", "weird")).toBe("weird");
  });

  it("is null without a value", () => {
    expect(choiceName(t, session(), "model", null)).toBeNull();
    expect(choiceName(t, session(), "model", "")).toBeNull();
  });
});

describe("composerCommands", () => {
  const names = (list: { name: string }[]) => list.map((c) => c.name);
  const idle = { status: "idle" as const, starting: false };

  it("lists the device's commands, then the session's", () => {
    const list = composerCommands(t, { ...session(), ...idle }, FAKE_SLASH_COMMANDS);
    expect(names(list).slice(0, 4)).toEqual(["new", "model", "think", "info"]);
    expect(list.slice(0, 4).every((c) => c.local)).toBe(true);
    expect(names(list).slice(4)).toEqual(FAKE_SLASH_COMMANDS.map((c) => c.name).filter((n) => !["new", "model", "think", "stop", "info"].includes(n)));
    expect(list.slice(4).every((c) => !c.local)).toBe(true);
  });

  it("describes and hints the device's commands", () => {
    const [first, model] = composerCommands(t, { ...session(), ...idle }, []);
    expect(first).toEqual({ name: "new", description: t("cmd_new"), hint: "[prompt]", takesArgs: true, local: true });
    expect(model).toMatchObject({ name: "model", hint: "[name]", takesArgs: true });
  });

  it("offers /stop only while a turn runs", () => {
    expect(names(composerCommands(t, { ...session(), status: "running", starting: false }, []))).toEqual([
      "new",
      "model",
      "think",
      "stop",
      "info",
    ]);
  });

  it("hides /model and /think until the session opened on its computer", () => {
    expect(names(composerCommands(t, { ...session(), status: "idle", starting: true }, []))).toEqual(["new", "info"]);
  });

  it("hides /think for a model without levels, but offers it while models are unknown", () => {
    expect(names(composerCommands(t, { ...session({ model: "deepseek/deepseek-chat" }), ...idle }, []))).toEqual([
      "new",
      "model",
      "info",
    ]);
    expect(names(composerCommands(t, { ...session({ models: null }), ...idle }, undefined))).toEqual([
      "new",
      "model",
      "think",
      "info",
    ]);
  });

  it("drops session commands the device's own shadow, and takes arguments when hinted", () => {
    const list = composerCommands(t, { ...session(), ...idle }, [
      { name: "Model", description: "agent's model" },
      { name: "stop", description: "agent's stop" },
      { name: "review", description: "Review", hint: "[pr]" },
      { name: "plain", description: "Plain" },
    ]);
    expect(names(list)).toEqual(["new", "model", "think", "info", "stop", "review", "plain"]);
    expect(list.find((c) => c.name === "stop")?.local).toBe(false);
    expect(list.find((c) => c.name === "review")).toEqual({
      name: "review",
      description: "Review",
      hint: "[pr]",
      takesArgs: true,
      local: false,
    });
    expect(list.find((c) => c.name === "plain")?.takesArgs).toBe(false);
  });
});
