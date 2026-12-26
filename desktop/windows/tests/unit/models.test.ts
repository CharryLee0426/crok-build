// The model developer behind a model's id or name, for the logo in the composer's model picker.
import { describe, expect, it } from "vitest";
import { developerName, modelDeveloper } from "@shared/models";

describe("modelDeveloper", () => {
  it("reads the developer from a provider-qualified model id", () => {
    expect(modelDeveloper({ id: "anthropic/claude-opus-4.1", name: "Claude Opus 4.1" })).toBe("anthropic");
    expect(modelDeveloper({ id: "openai/gpt-5.2", name: "GPT-5.2" })).toBe("openai");
    expect(modelDeveloper({ id: "google/gemini-3-flash", name: "Gemini 3 Flash" })).toBe("google");
    expect(modelDeveloper({ id: "deepseek/deepseek-v4", name: "DeepSeek V4" })).toBe("deepseek");
    expect(modelDeveloper({ id: "x-ai/grok-4.6", name: "Grok 4.6" })).toBe("xai");
    expect(modelDeveloper({ id: "meta/muse-spark-1.3", name: "Muse Spark" })).toBe("meta");
    expect(modelDeveloper({ id: "z-ai/glm-5", name: "GLM-5" })).toBe("zai");
    expect(modelDeveloper({ id: "mistralai/mistral-large-2512", name: "Mistral Large" })).toBe("mistral");
    expect(modelDeveloper({ id: "qwen/qwen3.5-397b-a17b", name: "Qwen3.5" })).toBe("qwen");
    expect(modelDeveloper({ id: "moonshotai/kimi-k3", name: "Kimi K3" })).toBe("moonshot");
    expect(modelDeveloper({ id: "openai-codex/gpt-5.4-codex", name: "GPT-5.4 Codex" })).toBe("openai");
  });

  it("looks past OpenRouter and the tilde of an alias to the developer", () => {
    expect(modelDeveloper({ id: "openrouter/anthropic/claude-sonnet-4.5", name: "Claude Sonnet 4.5" })).toBe("anthropic");
    expect(modelDeveloper({ id: "openrouter/openai/gpt-5.2", name: "GPT-5.2" })).toBe("openai");
    expect(modelDeveloper({ id: "openrouter/~google/gemini-flash-latest", name: "Gemini Flash" })).toBe("google");
    expect(modelDeveloper({ id: "openrouter/~x-ai/grok-latest", name: "Grok" })).toBe("xai");
    expect(modelDeveloper({ id: "openrouter/~z-ai/glm-latest", name: "GLM" })).toBe("zai");
    expect(modelDeveloper({ id: "openrouter/meta/muse-glimmer-30b", name: "Muse Glimmer" })).toBe("meta");
    expect(modelDeveloper({ id: "openrouter/auto", name: "Auto" })).toBe("openrouter");
    expect(modelDeveloper({ id: "openrouter/openrouter/fusion", name: "Fusion" })).toBe("openrouter");
  });

  it("falls back to the model's name or id when the id names no provider", () => {
    expect(modelDeveloper({ id: "fixture-grok-build", name: "Grok Build (fixture)" })).toBe("xai");
    expect(modelDeveloper({ id: "fixture-grok-fast", name: "Grok Fast (fixture)" })).toBe("xai");
    expect(modelDeveloper({ id: "other-claude", name: "Claude Opus (Office PC)" })).toBe("anthropic");
    expect(modelDeveloper({ id: "other-gpt", name: "GPT-5 (Office PC)" })).toBe("openai");
    expect(modelDeveloper({ id: "custom-model", name: "Gemini Pro" })).toBe("google");
    expect(modelDeveloper({ id: "custom-model", name: "DeepSeek Chat" })).toBe("deepseek");
    expect(modelDeveloper({ id: "custom-model", name: "Llama 4 Scout" })).toBe("meta");
    expect(modelDeveloper({ id: "custom-model", name: "Kimi K2" })).toBe("moonshot");
    expect(modelDeveloper({ id: "custom-model", name: "MiniMax M3" })).toBe("minimax");
  });

  it("reports no developer for an unknown model", () => {
    expect(modelDeveloper({ id: "unknown-model", name: "Unknown Model" })).toBeNull();
    expect(modelDeveloper({ id: "", name: "" })).toBeNull();
  });
});

describe("developerName", () => {
  it("names the developers for tooltips", () => {
    expect(developerName("openai")).toBe("OpenAI");
    expect(developerName("anthropic")).toBe("Anthropic");
    expect(developerName("xai")).toBe("xAI");
    expect(developerName("deepseek")).toBe("DeepSeek");
    expect(developerName("zai")).toBe("Z.ai");
  });
});
