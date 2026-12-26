// The model developer behind a model id or name, for the logo beside model names in the composer.
// Ids may come from a provider (`anthropic/claude-opus-4.1`), from OpenRouter
// (`openrouter/anthropic/claude-sonnet-4.5`, `openrouter/~google/gemini-flash-latest`), or have no
// provider at all (`fixture-grok-build`, `claude-sonnet-5-5`); the model's name is the fallback.

export type ModelDeveloper =
  | "openai" | "anthropic" | "google" | "deepseek" | "xai" | "meta" | "mistral" | "qwen"
  | "moonshot" | "zai" | "minimax" | "microsoft" | "amazon" | "nvidia" | "cohere" | "perplexity"
  | "bytedance" | "baidu" | "tencent" | "xiaomi" | "stepfun" | "liquid" | "nous" | "inclusionai"
  | "ibm" | "openrouter" | "upstage" | "reka" | "sakana" | "writer";

export interface ModelIdentity {
  id: string;
  name?: string;
}

/** Provider id segments, as they appear before the model name in an id. */
const DEVELOPER_ALIASES: Record<string, ModelDeveloper> = {
  openai: "openai",
  "openai-codex": "openai",
  codex: "openai",
  anthropic: "anthropic",
  claude: "anthropic",
  google: "google",
  gemini: "google",
  deepseek: "deepseek",
  "x-ai": "xai",
  xai: "xai",
  "x.ai": "xai",
  grok: "xai",
  meta: "meta",
  "meta-llama": "meta",
  llama: "meta",
  mistralai: "mistral",
  mistral: "mistral",
  qwen: "qwen",
  alibaba: "qwen",
  dashscope: "qwen",
  moonshotai: "moonshot",
  moonshot: "moonshot",
  kimi: "moonshot",
  "z-ai": "zai",
  zai: "zai",
  zhipu: "zai",
  glm: "zai",
  minimax: "minimax",
  microsoft: "microsoft",
  amazon: "amazon",
  nvidia: "nvidia",
  cohere: "cohere",
  perplexity: "perplexity",
  "bytedance-seed": "bytedance",
  bytedance: "bytedance",
  baidu: "baidu",
  tencent: "tencent",
  xiaomi: "xiaomi",
  stepfun: "stepfun",
  liquid: "liquid",
  nousresearch: "nous",
  nous: "nous",
  inclusionai: "inclusionai",
  ibm: "ibm",
  "ibm-granite": "ibm",
  openrouter: "openrouter",
  upstage: "upstage",
  rekaai: "reka",
  reka: "reka",
  sakana: "sakana",
  writer: "writer",
};

const OPENROUTER_MODELS = new Set(["auto", "auto-beta", "auto-code", "free", "bodybuilder", "fusion", "pareto-code"]);

/** The developer named by an id's leading provider segment(s); null when the id does not name one. */
function developerFromId(id: string): ModelDeveloper | null {
  const parts = id.split("/").map((part) => part.replace(/^~+/, "").trim().toLowerCase()).filter(Boolean);
  if (!parts.length) return null;
  if (parts[0] === "openrouter") {
    if (parts.length === 1) return "openrouter";
    if (parts.length === 2) {
      const second = parts[1];
      if (DEVELOPER_ALIASES[second]) return DEVELOPER_ALIASES[second];
      return OPENROUTER_MODELS.has(second) ? "openrouter" : null;
    }
    return DEVELOPER_ALIASES[parts[1]] ?? null;
  }
  return DEVELOPER_ALIASES[parts[0]] ?? null;
}

const NAME_RULES: readonly [RegExp, ModelDeveloper][] = [
  [/\bclaude\b|\banthropic\b|\bsonnet\b|\bopus\b|\bhaiku\b/i, "anthropic"],
  [/\bgrok\b|\bx-?ai\b/i, "xai"],
  [/\bgpt\b|\bopenai\b|\bcodex\b|\bo[134](?:-|$)/i, "openai"],
  [/\bgemini\b|\bgemma\b|\bgoogle\b/i, "google"],
  [/\bdeepseek\b/i, "deepseek"],
  [/\bmistral\b|\bmixtral\b|\bcodestral\b|\bpixtral\b|\bministral\b|\bvoxtral\b/i, "mistral"],
  [/\bqwen\b|\balibaba\b/i, "qwen"],
  [/\bkimi\b|\bmoonshot\b/i, "moonshot"],
  [/\bglm\b|\bz\.?ai\b|\bzhipu\b/i, "zai"],
  [/\bminimax\b/i, "minimax"],
  [/\bllama\b|\bmeta\b|\bmuse\b/i, "meta"],
  [/\bphi\b|\bmicrosoft\b/i, "microsoft"],
  [/\bnova\b|\bamazon\b|\btitan\b/i, "amazon"],
  [/\bnemotron\b|\bnvidia\b/i, "nvidia"],
  [/\bcommand\b|\bcohere\b/i, "cohere"],
  [/\bsonar\b|\bperplexity\b/i, "perplexity"],
  [/\bdoubao\b|\bbytedance\b|\bseed\b/i, "bytedance"],
  [/\bernie\b|\bbaidu\b/i, "baidu"],
  [/\bhunyuan\b|\btencent\b/i, "tencent"],
  [/\bmimo\b|\bxiaomi\b/i, "xiaomi"],
  [/\bstep\b|\bstepfun\b/i, "stepfun"],
  [/\blfm\b|\bliquid\b/i, "liquid"],
  [/\bhermes\b|\bnous\b/i, "nous"],
  [/\bling\b|\binclusionai\b/i, "inclusionai"],
  [/\bgranite\b|\bibm\b/i, "ibm"],
  [/\bsolar\b|\bupstage\b/i, "upstage"],
  [/\breka\b/i, "reka"],
  [/\bsakana\b|\bfugu\b/i, "sakana"],
  [/\bpalmyra\b|\bwriter\b/i, "writer"],
  [/\bopenrouter\b/i, "openrouter"],
];

/** The model's developer, or null when neither its id nor its name names one. */
export function modelDeveloper(model: ModelIdentity): ModelDeveloper | null {
  const fromId = developerFromId(model.id);
  if (fromId) return fromId;
  const text = `${model.id} ${model.name ?? ""}`;
  for (const [pattern, developer] of NAME_RULES) if (pattern.test(text)) return developer;
  return null;
}

const DEVELOPER_NAMES: Record<ModelDeveloper, string> = {
  openai: "OpenAI",
  anthropic: "Anthropic",
  google: "Google",
  deepseek: "DeepSeek",
  xai: "xAI",
  meta: "Meta",
  mistral: "Mistral AI",
  qwen: "Qwen",
  moonshot: "Moonshot AI",
  zai: "Z.ai",
  minimax: "MiniMax",
  microsoft: "Microsoft",
  amazon: "Amazon",
  nvidia: "NVIDIA",
  cohere: "Cohere",
  perplexity: "Perplexity",
  bytedance: "ByteDance",
  baidu: "Baidu",
  tencent: "Tencent",
  xiaomi: "Xiaomi",
  stepfun: "StepFun",
  liquid: "Liquid AI",
  nous: "Nous Research",
  inclusionai: "InclusionAI",
  ibm: "IBM",
  openrouter: "OpenRouter",
  upstage: "Upstage",
  reka: "Reka AI",
  sakana: "Sakana AI",
  writer: "Writer",
};

export function developerName(developer: ModelDeveloper): string {
  return DEVELOPER_NAMES[developer];
}
