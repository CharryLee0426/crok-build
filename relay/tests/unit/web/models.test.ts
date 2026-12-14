import { describe, expect, it } from "vitest";
import { filterModels, middleSplit, modelSections, providerOf } from "@/lib/models";
import type { ModelChoice } from "@/lib/types";
import { FAKE_MODELS } from "@/components/preview/fixtures";

/**
 * The model picker's rules (lib/models.ts): sections by provider in the order the relay lists them, search over
 * name, id and description, and the composer pill's name shortened in the middle.
 */

const model = (id: string, name = id, description?: string): ModelChoice => ({ id, name, description, efforts: [] }) as ModelChoice;

describe("providerOf", () => {
  it.each([
    ["anthropic/claude-sonnet-4.5", "anthropic"],
    ["openrouter/deepseek/deepseek-chat", "openrouter"],
    ["grok-4", null],
    ["/leading-slash", null],
    ["", null],
  ])("%j → %j", (id, provider) => {
    expect(providerOf(id)).toBe(provider);
  });
});

describe("modelSections", () => {
  it("groups by provider in first-seen order; ids without one go under the computer", () => {
    const models = [model("grok-4"), model("anthropic/a"), model("grok-code"), model("openrouter/x/y"), model("anthropic/b")];
    expect(modelSections(models, "MacBook Pro")).toEqual([
      { title: "MacBook Pro", models: [models[0], models[2]] },
      { title: "anthropic", models: [models[1], models[4]] },
      { title: "openrouter", models: [models[3]] },
    ]);
  });

  it("is empty for no models", () => {
    expect(modelSections([], "x")).toEqual([]);
  });

  it("splits the preview's list into the computer's own, Anthropic, DeepSeek and OpenRouter", () => {
    const sections = modelSections(FAKE_MODELS, "MacBook Pro");
    expect(sections.map((s) => s.title)).toEqual(["MacBook Pro", "anthropic", "deepseek", "openrouter"]);
    expect(sections.reduce((n, s) => n + s.models.length, 0)).toBe(FAKE_MODELS.length);
  });
});

describe("filterModels", () => {
  const models = [model("grok-4", "Grok 4", "The most capable"), model("anthropic/claude", "Claude Sonnet"), model("qwen/coder", "Qwen3 Coder")];

  it("returns a copy of everything for a blank query", () => {
    const all = filterModels(models, "   ");
    expect(all).toEqual(models);
    expect(all).not.toBe(models);
  });

  it("matches name, id or description, case-insensitively and trimmed", () => {
    expect(filterModels(models, " SONNET ").map((m) => m.id)).toEqual(["anthropic/claude"]);
    expect(filterModels(models, "qwen/").map((m) => m.id)).toEqual(["qwen/coder"]);
    expect(filterModels(models, "capable").map((m) => m.id)).toEqual(["grok-4"]);
    expect(filterModels(models, "o").map((m) => m.id)).toEqual(["grok-4", "anthropic/claude", "qwen/coder"]);
    expect(filterModels(models, "gemini")).toEqual([]);
  });
});

describe("middleSplit", () => {
  it("keeps short names whole", () => {
    expect(middleSplit("Grok 4")).toEqual(["Grok 4", ""]);
    expect(middleSplit("a".repeat(16))).toEqual(["a".repeat(16), ""]);
  });

  it("splits a long name so the tail always shows", () => {
    expect(middleSplit("Claude Sonnet 4.5 Thinking")).toEqual(["Claude Sonnet 4.5 T", "hinking"]);
    expect(middleSplit("a".repeat(17))).toEqual(["a".repeat(10), "a".repeat(7)]);
  });

  it("takes a custom tail and counts characters, not UTF-16 units", () => {
    expect(middleSplit("abcdefghij", 3)).toEqual(["abcdefg", "hij"]);
    const [head, tail] = middleSplit("🧠".repeat(20));
    expect(Array.from(tail)).toHaveLength(7);
    expect(Array.from(head)).toHaveLength(13);
  });
});
