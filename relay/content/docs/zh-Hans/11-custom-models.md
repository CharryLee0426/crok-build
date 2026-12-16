# 自定义模型

Crok 可以连接自定义模型端点，用于替代提供商、自托管模型，以及覆盖内置设置。本指南介绍如何选择模型、配置端点以及集成第三方提供商。

## OpenRouter 模型发现

在 `crok login openrouter` 之后，或者设置了 `OPENROUTER_API_KEY` 时，只要缓存超过一小时，Crok 就会在启动时获取 OpenRouter 的公开模型目录。运行中的智能体每小时检查一次，并自动更新 `/model` 选择器。新发布的模型无需软件更新就会出现。在网络故障期间，最近一次成功获取的目录会保留在 `~/.crok/openrouter-models.json` 中；这个缓存从不存储凭据的值。`[features] remote_fetch = false` 会禁用自动网络刷新。

```bash
crok models             # list available models
crok models --refresh   # request a refresh immediately
crok --model openrouter/<provider>/<model>
```

选择器中的 OpenRouter 模型 ID 带有 `openrouter/` 前缀；请求使用原始的提供商/模型标识。所有输出文本的聊天模型都包含在内，包括不支持工具的模型。没有工具的模型可以回答提示词，但无法执行编码操作。仅输出图像、仅输出音频、嵌入以及其他非聊天模型，不在这个编码智能体的文本对话界面范围之内。

目录元数据提供上下文上限、输出上限和能力。用户的 `[model.*]` 覆盖优先于发现的结果。要选择默认模型：

```toml
[models]
default = "openrouter/anthropic/claude-sonnet-4.6"
```

内置的提供商 ID `openrouter`、`openai-codex`、`anthropic`、`deepseek`、`meta`、`glm` 和 `glm-cn` 也可以配合自定义别名使用，包括新的模型标识：

```toml
[model.my-router-model]
model_provider = "openrouter"
model = "anthropic/claude-sonnet-4.6"
context_window = 1000000

[model.my-codex]
model_provider = "openai-codex"
model = "gpt-6-astra"
context_window = 272000
```

它们继承提供商的端点、协议和已保存的凭据。可选的 `[model_providers.openrouter]` 设置既适用于发现的模型，也适用于别名。显式的模型 API 密钥/环境变量密钥保持优先。更改内置提供商的端点需要为该端点提供显式的凭据；已保存的提供商凭据仅限用于规范的提供商 URL。

### OpenRouter 上的输出上限

OpenRouter 的目录列出了每个模型能接受多少输出，Crok 就按这个数量请求，每次响应最多 131,072 个 token。列出的数字并不总是模型的提供商所接受的。当提供商因为请求的输出过多而拒绝请求时，Crok 会从拒绝信息中读出上限，用它重新发送请求，并把它记在 `~/.crok/learned-output-limits.json` 中保留 30 天，这样即使新列出的模型的目录信息有误，它也能继续工作。删除该文件即可让 Crok 忘掉学到的内容。

要自己选择上限，请在模型上设置。以这种方式设置的值会按原样发送，超过 131,072 也一样，但永远不会超过提供商已经拒绝过的上限：

```toml
[model."openrouter/minimax/minimax-m4"]
max_completion_tokens = 262144
```

实现参考：[OpenRouter OAuth PKCE](https://openrouter.ai/docs/guides/overview/auth/oauth)、[OpenRouter 模型目录](https://openrouter.ai/docs/api/api-reference/models/list-all-models-and-their-properties)、[Pi Codex OAuth](https://github.com/badlogic/pi-mono/blob/main/packages/ai/src/auth/oauth/openai-codex.ts)，以及 [Codex 身份验证](https://developers.openai.com/codex/auth/)。

---

## 默认模型

Crok 的模型来自你登录的提供商：`crok login openai-codex` 会添加 Codex 订阅模型（`openai-codex/...`），`crok login openrouter` 或 `OPENROUTER_API_KEY` 会添加 OpenRouter 目录（`openrouter/...`，包括 `openrouter/x-ai/...` 下的 Grok 模型），`crok login deepseek` 或 `DEEPSEEK_API_KEY` 会添加你的 DeepSeek 账号的模型（`deepseek/...`，在登录时获取，之后每小时获取一次；`crok models --refresh` 会立即获取），`crok login glm` 或 `crok login glm-cn` 会添加 GLM Coding Plan 的模型（`glm/glm-5.3`、`glm/glm-5.3-flash`，或 `glm-cn/` 下的同名模型），`crok login anthropic` 或 `ANTHROPIC_API_KEY` 会添加你的 Claude API 账号的模型（`anthropic/...`，在登录时获取，之后每小时获取一次），`crok login meta` 或 `META_API_KEY` 会添加 Meta Model API 的模型（`meta/...`，在登录时获取，之后每小时获取一次）。提供商后来发布的模型可以立即通过带前缀的 ID 使用，例如 `crok --model glm/<new-model>`。通过 `XAI_API_KEY` 提供的模型（例如 `grok-4.5`）会被隐藏，除非设置了该密钥。设置 `[models] default` 可以选择新会话启动时使用的模型。

列出所有可用的模型：

```bash
crok models
```

---

## 选择模型

### CLI 标志

```bash
crok -p "Hello" -m grok-4.6
```

### 斜杠命令

在 TUI 中，可以在会话期间切换模型：

```
/model grok-4.6
```

或者使用别名：

```
/m grok-4.6
```

### 模型选择器（Ctrl+M）

在滚动历史窗格中按 `Ctrl+M` 打开模型选择器。它列出所有可用的模型，包括内置的和自定义的，只需按一下键就能切换。当提示词输入框有焦点时，`Ctrl+M` 会切换多行输入——请使用 `/model` 在不离开输入框的情况下切换。

### 集群允许列表（`requirements.toml`）

企业主机可以在签名的 `requirements.toml` 中固定**可选**的集合——而不仅仅是默认值。该列表**替换**任何用户的 `allowed_models`（不是并集），所以 `/model`、`Ctrl+M` 和 `-m` 都无法提供其之外的模型。

```toml
[models]
default = "grok-4.5"
allowed_models = ["grok-4.5", "grok-4*"]
```

集群固定项匹配的是**模型 ID**（而不是用户选择的目录键），所以本地的 `[model.<name>]` 条目无法扩大这个集合。用户配置中的 `allowed_models` 仍然匹配目录键或模型 ID。省略这个键则保留用户配置。空数组表示不受限制。存在但无法读取的固定项会安全失败（没有任何模型可选）。一旦获取了模型目录，位于固定集合之外的默认值或 `-m` 的值就会被拒绝——请联系你的管理员；这个列表用户无法编辑。

### 配置中的默认值

在 `~/.crok/config.toml` 中设置一个持久的默认值：

```toml
[models]
default = "grok-4.5"
```

---

## 支持的 API 后端

在你的 `[model.*]` 配置中设置 `api_backend`，以选择模型使用的协议：

| 值 | API | 默认 |
|-------|-----|---------|
| `"chat_completions"` | OpenAI Chat Completions（`/v1/chat/completions`） | 是 |
| `"responses"` | OpenAI Responses（`/v1/responses`） | |
| `"messages"` | Anthropic Messages（`/v1/messages`） | |
| `"openrouter"` | 支持提供商特定推理的 OpenRouter Chat Completions | |
| `"openai_codex"` | ChatGPT Codex 订阅 Responses | |
| `"deepseek"` | DeepSeek Chat Completions：思考按每次请求切换，之前的推理会通过工具循环回传 | |
| `"glm"` | 智谱 GLM Chat Completions，按 GLM Coding Plan 提供的方式：推理始终开启，工具调用以流式传输 | |
| `"meta"` | Meta Model API Chat Completions：推理始终开启，保留原生 JSON schema，强制工具调用会变为 `auto` | |

省略 `api_backend` 时，Crok 使用已配置提供商的后端，对独立的自定义模型则使用 `chat_completions`。

要发送特定于提供商的身份验证或版本请求头——例如 Anthropic 的 `x-api-key`——请使用下文介绍的 `extra_headers` 字段。Crok 会对该端点的每个请求原样发送这些请求头。

---

## 配置自定义模型

在 `~/.crok/config.toml` 中的 `[model.<name>]` 小节下添加自定义模型端点：

```toml
[model.my-model]
model = "model-id"                        # Model identifier sent to the API
base_url = "https://api.example.com/v1"   # OpenAI-compatible endpoint
name = "Display Name"                     # Shown in the model picker
description = "Model description"          # Optional description
api_key = "sk-..."                        # API key for this provider (optional)
env_key = "XAI_API_KEY"                   # Env var holding the API key (optional; string or array)
api_backend = "chat_completions"          # See the backend table above
reasoning_summary = "concise"             # Responses API only: "none", "auto", "concise", or "detailed"
temperature = 0.7                         # Sampling temperature
top_p = 0.95                              # Nucleus sampling parameter
max_completion_tokens = 8192              # Maximum tokens per response
context_window = 128000                   # Total context window in tokens
extra_headers = { "x-api-key" = "sk-..." } # Extra request headers, sent verbatim (optional)
query_params = { api-version = "2026-07-22" } # Query params appended to every request URL (optional)
env_http_headers = { "X-Tenant" = "TENANT_TOKEN" }    # Headers from env vars, resolved at client build (optional)
```

### 凭据解析

Crok 按以下顺序解析 API 密钥：

1. 模型配置中的 `api_key` 字段
2. 由 `env_key` 指定的环境变量——单个字符串或名称数组。第一个已设置且非空的值生效（例如，为 SSH 的 `LC_*` 转发使用 `env_key = ["ANTHROPIC_AUTH_TOKEN", "LC_ANTHROPIC_AUTH_TOKEN"]`）
3. 已登录的提供商凭据（来自 `crok login <provider>`，或提供商的环境变量密钥），适用于自身没有 `api_key`/`env_key` 的提供商模型。它只会发送到该提供商自己的端点：如果修改了某个提供商模型的 `base_url` 或 `api_backend`，它就得不到凭据
4. `XAI_API_KEY` 环境变量（全局后备；为了向后兼容，Crok 也接受 `CROK_CODE_XAI_API_KEY`）

### 上下文窗口

`context_window` 的值告诉 Crok 何时触发自动压缩。当你覆盖一个已知的模型时，Crok 会继承该模型的上下文窗口。当你定义一个新模型并省略 `context_window` 时，Crok 默认使用 200,000 个 token，所以请显式设置它以匹配你的提供商。

### 请求大小限制

`max_request_bytes` 是你的端点所接受的最大请求体。Crok 会从对话中逐出较早的内联图像，以保持在这个限制之下，因此包含大量截图的会话可以继续工作，而不会被拒绝。省略它时，Crok 会按 `api_backend` 选择默认值：`messages` 为 30 MB，`chat_completions` 和 `responses` 为 50 MiB。只有当你的主机强制使用不同的上限时才需要设置它。

这个上限是端点的属性，所以它也适用于共享的 `[model_providers.<id>]` 块，指向该提供商的每个模型都会继承它；模型自身的 `max_request_bytes` 会覆盖提供商的值。

```toml
[model_providers.messages-gateway]
base_url = "https://gateway.example/v1"
api_backend = "messages"
max_request_bytes = 25000000   # every model on this provider inherits it

[model.claude-sonnet]
model = "claude-sonnet"
model_provider = "messages-gateway"   # inherits 25 MB

[model.claude-opus]
model = "claude-opus"
model_provider = "messages-gateway"
max_request_bytes = 20000000   # per-model override
```

### 全局默认请求头

要把相同的请求头应用到目录中的*每个*模型——无论是内置的、从 `/v1/models` 预取的，还是自定义的——请在全局 `[models]` 小节下设置一次，而不是为每个模型重复设置：

```toml
[models]
extra_headers = { "X-Request-Tags" = "team=example,env=prod" }
```

它们是每个模型推理请求的基础。每个模型的 `[model.<id>].extra_headers` 条目会**按键**覆盖全局默认值（不区分大小写地匹配）：模型上设置的键优先，而仅在全局中设置的键仍会被该模型继承。与按模型设置的字段一样，它们只附加在该模型的推理调用上——不会附加在图像生成或视频生成等独立服务上——这让它们很适合用于归属标签（例如成本跟踪），而无需在每次出现新模型时重新声明。

### 全局默认值

少数常见的按模型设置，也可以在 `[models]` 下一次性设置，作为*每个*模型的默认值。按模型的 `[model.<id>]` 值始终优先；全局值只在模型（或服务器的模型列表）没有设置该字段时填补空缺：

```toml
[models]
temperature                 = 0.7
top_p                       = 0.95
max_completion_tokens       = 8192
max_retries                 = 8
rate_limit_retry_threshold  = 4
inference_idle_timeout_secs = 600
subagent_rate_limit_max_attempts = 8
stream_tool_calls           = true
```

这是一小组固定的、作用于整个环境的开关。用于标识特定模型的设置（`model`、`base_url`、`api_key`、`context_window` 等）无法以这种方式设置默认值，另外少数有专门配置位置的设置——自动压缩（`[session]`）、系统提示词标签（`[agent]`）和推理强度（`[models].default_reasoning_effort`）——保留在原来的位置。

`rate_limit_retry_threshold` 和 `subagent_rate_limit_max_attempts` 为子智能体选择不同的 429 重试路径。配置 `rate_limit_retry_threshold` 会让采样器接管这些重试，并禁用独立的子智能体等待循环，包括它 150 秒的累计等待预算和等待遥测。`subagent_rate_limit_max_attempts` 仅在未设置采样器阈值时适用。

> **关于 `stream_tool_calls` 的说明：** 这一项影响的是请求的*形态*，而不仅仅是采样。少数端点（一些 BYOK 提供商）要求不设置它；如果全局的 `stream_tool_calls = true` 给这样的模型带来问题，请在它的 `[model.<id>]` 块中用 `stream_tool_calls = false` 让该模型退出。

### 请求查询参数

有些网关根据查询字符串进行路由或版本选择。`query_params` 会把经过百分号编码的查询参数附加到 Crok 为某个模型发出的每个请求上。例如，一个通过这种方式选择 API 版本的网关：

```toml
[model.my-gateway]
model = "my-model"
base_url = "https://gateway.example/v1"
api_backend = "responses"
env_key = "GATEWAY_API_KEY"
query_params = { api-version = "2026-07-22" }
```

同样出现在 `base_url` 查询字符串中的键会被覆盖（最后一个值生效），而不是重复。查询参数会保存在会话中，所以不要在其中放入密钥：对于密钥，请使用 `env_http_headers`。

### 环境变量请求头

`env_http_headers` 把一个请求头映射到提供其值的环境变量的名称，这样每个请求的密钥就不必写进 `config.toml`：

```toml
[model.gateway]
model = "my-model"
base_url = "https://gateway.example/v1"
env_http_headers = { "X-Tenant-Token" = "GATEWAY_TENANT_TOKEN" }
```

Crok 在为会话构建客户端时读取每个变量，并且只把值放在请求头中，绝不写到磁盘上。当变量未设置或为空时，该请求头会被跳过，解析出的值会覆盖同名的 `extra_headers` 条目。静态的值使用 `extra_headers`，来自环境的值使用 `env_http_headers`。

这两个字段同样适用于共享的 `[model_providers.<id>]` 块。通过 `model_provider = "<id>"` 指向某个提供商的模型，在自己没有设置时会继承该提供商的 `query_params` 和 `env_http_headers`，与 `extra_headers` 的继承方式一致。

### 模型通知

`notice` 会在选中该模型期间，在提示词输入框上方显示一条消息。这个横幅无法被关闭。切换到没有通知的模型后，它就会消失。

```toml
[model.legacy]
model = "legacy-model"
base_url = "https://gateway.example/v1"
notice = { severity = "warning", text = "This model is deprecated on Oct 15. Switch to grok-4.6.", label = "deprecated" }
```

`severity` 设置横幅的颜色，取值为 `info`、`warning` 或 `critical`，默认为 `info`。`text` 是必需的，长文本会自动换行。`label` 是可选的短标签，显示在文本之前。自定义模型端点可以在模型条目上以 `notice` 或 `_meta.notice` 的形式发送同样的对象。要移除内置或远程模型自带的通知，请设置 `notice = { text = "" }`。

---

## 覆盖内置模型

你可以只覆盖内置模型的特定字段，而无需重新定义全部内容。只需指定你想要更改的字段：

```toml
# Override only the API key for a default model
[model.grok-4.6]
api_key = "my-api-key"

# Override temperature and add a custom API key
[model.grok-4.6]
temperature = 0.5
api_key = "sk-custom"
```

当你覆盖内置模型时，Crok 会从默认配置（包括正确的 `base_url`）开始，然后只应用你指定的字段。未指定的字段继承自默认值。

### 优先级顺序

1. 你的配置（`[model.*]`）——优先级最高
2. 从远程 `/v1/models` 预取的模型
3. 硬编码的默认值——优先级最低

---

## 提供商示例

### Anthropic（Claude）

对于 Claude API 本身，请登录而不是写一个条目：`crok login anthropic`（或 `ANTHROPIC_API_KEY`）会在 `anthropic/...` 下添加你的账号拥有的每个模型，密钥放在 Anthropic 期望的请求头中，请求的形态也适配它的提示词缓存。参见[身份验证](02-authentication.md#anthropic-claude-api)。

`[model.*]` 条目适用于网关或其他使用 Anthropic Messages 协议的服务：

```toml
[model.claude-gateway]
model = "claude-opus-5-5"
base_url = "https://gateway.example.com/v1"
name = "Claude Opus 5.5 (gateway)"
api_backend = "messages"
context_window = 1000000
extra_headers = { "x-api-key" = "gateway-key", "anthropic-version" = "2023-06-01" }
```

`messages` 后端使用 Anthropic Messages 协议。使用 `x-api-key` 请求头而不是 `Authorization: Bearer` 进行身份验证的服务，通过 `extra_headers` 传递它的密钥，Crok 会原样发送。

### OpenAI（Chat Completions）

```toml
[model.gpt-4o]
model = "gpt-4o"
base_url = "https://api.openai.com/v1"
name = "GPT-4o"
env_key = "OPENAI_API_KEY"
```

`api_backend` 默认为 `"chat_completions"`，所以对 OpenAI 不需要显式设置它。

### OpenAI（Responses API）

如果你的提供商支持较新的 Responses API：

```toml
[model.gpt-4o-responses]
model = "gpt-4o"
base_url = "https://api.openai.com/v1"
name = "GPT-4o (Responses)"
api_backend = "responses"
env_key = "OPENAI_API_KEY"
```

在 Responses API 上，Crok 默认请求 `concise` 的推理摘要；界面中显示的推理文本就来自它。`reasoning_summary` 会改变这个请求：`detailed` 或 `auto` 表示更完整的摘要，`none` 则为拒绝该字段的网关省略它。

### AWS Bedrock（Mantle）

Bedrock 兼容 OpenAI 的网关会拒绝 `reasoning.summary`，所以请设置 `reasoning_summary = "none"`。它使用 Bedrock API 密钥作为 bearer 令牌进行身份验证；下面的示例通过一个具名的身份验证提供方生成一个短期有效的令牌：

```toml
[auth_provider.bedrock]
command = "aws-bedrock-token"   # prints a Bedrock API key on stdout (e.g. via aws-bedrock-token-generator)
token_ttl_secs = 3600

[model."bedrock-grok-4.6"]
model = "xai.grok-4.6"
base_url = "https://bedrock-mantle.us-west-2.api.aws/openai/v1"
name = "Grok 4.6 (Bedrock)"
api_backend = "responses"
reasoning_summary = "none"
auth_provider = "bedrock"
context_window = 500000
```

### Ollama（本地模型）

使用 [Ollama](https://ollama.ai) 在本地运行模型：

```toml
[model.ollama-codellama]
model = "codellama"
base_url = "http://localhost:11434/v1"
name = "CodeLlama (Ollama)"
```

请确保 Ollama 正在运行（`ollama serve`），并且已拉取模型（`ollama pull codellama`）。

### Together AI

```toml
[model.together-mixtral]
model = "mistralai/Mixtral-8x7B-Instruct-v0.1"
base_url = "https://api.together.xyz/v1"
name = "Mixtral 8x7B"
env_key = "TOGETHER_API_KEY"
```

### 本地 OpenAI 兼容服务器

任何实现了 OpenAI Chat Completions 或 Responses API 的服务器：

```toml
[model.local-llama]
model = "llama-3.1-70b"
base_url = "http://localhost:8080/v1"
name = "Local Llama"
temperature = 0.8
```

---

## 自定义模型端点

让 Crok 指向自定义的、兼容 OpenAI 的 `/v1/models` 端点，而不是默认端点。当你的模型位于企业网关或自托管的推理服务之后时，请使用它。

### 环境变量

| 变量 | 是否必需 | 说明 |
|----------|----------|-------------|
| `CROK_MODELS_BASE_URL` | 是 | 推理的基础 URL。Crok 从 `{base_url}/models` 获取模型列表。 |
| `XAI_API_KEY` | 是 | 作为 `Authorization: Bearer` 发送的 API 密钥。Crok 也接受 `CROK_CODE_XAI_API_KEY`。 |
| `CROK_MODELS_LIST_URL` | 否 | 当模型列表 URL 与 `{base_url}/models` 不同时，用它覆盖。 |

### 设置

```bash
export CROK_MODELS_BASE_URL="https://api.acme.com/v1"
export XAI_API_KEY="xai-..."
crok
```

### 配置文件的替代方式

```toml
[endpoints]
models_base_url = "https://api.acme.com/v1"

# Override only the API key for a specific model
[model.grok-4.6]
api_key = "my-api-key"
```

当你结合 `[endpoints]` 和部分模型覆盖使用时，Crok 会从端点配置继承 `base_url`。你不需要在每个 `[model.*]` 小节中指定它。仍然需要 `XAI_API_KEY`。按模型设置的 `api_key` 或 `env_key` 会为该模型的推理请求进行身份验证。启动时获取模型列表始终使用 `XAI_API_KEY`。

### 身份验证行为

当你设置了 `models_base_url` 时，Crok 只用 `XAI_API_KEY`（`Authorization: Bearer`）为模型列表请求进行身份验证。该请求从不使用 `crok login` 会话。如果有外部身份验证提供方（`auth_provider_command`）而没有 `XAI_API_KEY`，则改为发送提供方的令牌。否则，如果未设置 `XAI_API_KEY`，获取会失败，并给出要求你设置它的错误。发往自定义主机的推理请求单独进行身份验证。每个模型上的 `api_key` 或 `env_key` 也会让这些请求使用 API 密钥。

---

## 网页搜索模型

`web_search` 工具使用一个独立的模型。配置如下：

```toml
[models]
web_search = "grok-4.5"
```

或者通过环境变量：

```bash
export CROK_WEB_SEARCH_MODEL="grok-4.5"
```

如果你把网页搜索指向自定义模型，还需要一个 `[model.*]` 条目，Crok 才能访问到它。服务端（“后端”）网页搜索仅在模型设置了 `supports_backend_search = true`（并且构建启用了后端搜索）时运行；它不依赖于 `api_backend`：

```toml
[models]
web_search = "my-custom-model"

[model.my-custom-model]
model = "my-custom-model"
supports_backend_search = true
```

---

## 使用自定义模型

```bash
# List available models (including custom)
crok models

# Use in the TUI via slash command
/model my-model

# Use in headless mode
crok -p "Hello" -m my-model

# Set as default in config.toml:
[models]
default = "my-model"
```

---

## 企业部署

一份用于带自定义模型的企业部署的完整配置：

```toml
[cli]
auto_update = false

[auth]
auth_provider_command = "/usr/local/bin/my-company-auth-provider"
auth_provider_label = "Acme Corp"
auth_token_ttl = 3600

[models]
default = "company-grok"

[model.company-grok]
model = "grok-4.6"
base_url = "https://grok-proxy.acme.com/"
name = "Grok 4.6 (Proxy)"
context_window = 128000

[features]
telemetry = false
```

---

## 故障排查

### 找不到模型

```bash
# List available models
crok models

# Check config.toml for typos in [model.*] sections
```

### 连接错误

验证端点是否可达：

```bash
curl -s https://api.example.com/v1/models \
  -H "Authorization: Bearer $XAI_API_KEY"
```

### 调试日志

```bash
RUST_LOG=debug CROK_LOG_FILE=/tmp/crok.log crok
tail -f /tmp/crok.log
```

查找包含 `model` 或 `sampling` 的日志条目，以追踪模型选择和 API 调用。
