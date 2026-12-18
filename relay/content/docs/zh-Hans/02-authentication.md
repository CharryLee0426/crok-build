# 身份验证

Crok 可以登录多家模型提供方：OpenAI Codex（ChatGPT 订阅）、OpenRouter、Claude API、DeepSeek、Meta Model API 以及 GLM Coding Plan。此版本不支持 xAI 账号。

## OpenRouter 与 OpenAI Codex

在浏览器中登录 OpenRouter：

```bash
crok login openrouter
crok models
crok --model openrouter/anthropic/claude-sonnet-4.6
```

你也可以设置 `OPENROUTER_API_KEY`，或者从标准输入保存密钥：

```bash
printenv OPENROUTER_API_KEY | crok login openrouter --with-api-key
```

环境变量中的密钥优先于已保存的 OpenRouter 凭据。OpenRouter 的 OAuth PKCE 流程会把浏览器中的授权换成提供方的 API 密钥，其推理路径与直接提供 API 密钥时完全相同。

如果你使用 ChatGPT 订阅，请登录 Codex：

```bash
crok login openai-codex
crok --model openai-codex/gpt-6-astra
```

浏览器回调运行在本地回环地址上（Codex 使用 `localhost:1455`，OpenRouter 使用一个空闲的本地端口）。命令也会打印登录链接。Codex 访问令牌会在使用前自动刷新；订阅可用的模型和额度取决于你的账号。这里使用的是 Codex 订阅端点，不走 OpenAI Platform API 的计费。

## Anthropic（Claude API）

Claude API 使用来自 [Claude Console](https://platform.claude.com/settings/keys) 的 API 密钥登录，按 token 从 Console 的额度中计费。这里没有浏览器登录。Claude 订阅（Pro 或 Max）是另一个产品，无法在这里登录。

```bash
crok login anthropic        # `crok login claude` is the same command
crok models
crok --model anthropic/claude-opus-5-5
```

`crok login anthropic` 会在终端中询问密钥，粘贴时不会显示。Crok 会先向 Anthropic 校验密钥再保存。另有两种凭据看起来像 API 密钥，却无法发送消息：Admin API 密钥（`sk-ant-admin...`）和 Claude 订阅令牌（`sk-ant-oat...`）。两者都会被拒绝，并且提示会说明是哪一种。你也可以设置 `ANTHROPIC_API_KEY`，或者从标准输入保存密钥：

```bash
printenv ANTHROPIC_API_KEY | crok login anthropic --with-api-key
```

`ANTHROPIC_API_KEY` 也是其他工具会设置的变量。如果它在你的环境中，Crok 会提供 Anthropic 模型，并在你选用时按该密钥计费。在没有登录其他提供方时，它会以 `anthropic/claude-opus-5-5` 启动。

登录时会获取你账号的模型列表，之后每小时刷新一次。`/effort` 提供各模型列出的级别（当前模型为 `low` 到 `max`），并预选该模型自己的默认值：Opus 5.5 和 Haiku 5.5 是 `medium`，其他是 `high`。只能用 token 预算来思考的模型（Haiku 4.5 和 4.5 这一代）不进行思考。

### 提示词缓存

Anthropic 对已缓存的输入按输入价格的十分之一或更低计费，而且只缓存到请求标出的位置为止。一个请求可以标出四处，Crok 全部用上：工具列表、系统提示词、上一个请求的末尾以及最新的消息。这样每个请求都会读取前一个请求发送过的全部内容，只为新增的部分支付全价。

缓存条目保留一小时。Anthropic 的默认值是五分钟，写入更便宜（输入价格的 1.25 倍，而不是 2 倍），但只要两个请求之间间隔超过五分钟就会失效：比如你在阅读回复时、长时间构建期间，或者权限提示等待期间。下一个请求就会把整段对话重新写入一遍。对于请求之间没有停顿的无人值守运行，五分钟的有效期花费更少：

```bash
CROK_ANTHROPIC_CACHE_TTL=5m crok agent ...
```

有些操作会让缓存重新开始，因为它们改变了模型读取的对话：切换模型或推理强度级别、压缩、回退，以及清理旧的工具结果；出于这个原因，清理每五个提示词执行一次（见 [`prune_every_n_turns`](13-memory.md#pruning-settings-compactionpruning)）。

`crok usage <session-id>` 会逐轮打印一个会话的用量。在正常的会话中，`cachedReadTokens` 接近 `inputTokens`，而 `cacheCreationTokens` 很小。

### 缓存诊断

当某个请求确实让缓存重新开始时，Crok 会说明原因。对话中的每个请求都会告诉 Anthropic 它之前的响应是哪一个，Anthropic 则回答两个请求第一处不同的位置（[缓存诊断](https://platform.claude.com/docs/en/build-with-claude/cache-diagnostics)）。只是在前一个请求之后追加内容的请求不会得到回答，也不会显示任何内容。否则，对话中会出现一行提示，终端和 Crok Desktop 中都是如此：

```text
Prompt cache: the system prompt changed since the previous request. About 41,850 input tokens after the change were not read from the cache.
```

它会指出四种情况之一：模型、系统提示词、工具列表，或者更早的消息。其中的 token 数字是 Anthropic 对请求中变更之后部分大小的估计。它是一个规模，不是计费金额，变更之前的部分仍然是从缓存读取的。在切换模型、压缩、回退或清理轮次之后，出现这一行是正常的。在其他情况下，它说明有东西在两个请求之间改变了提示词，而本不应如此，例如工具列表以不同的顺序到达。

同一发现会记录为 `shell.turn.prompt_cache_miss`（`crok logs`）。标题刷新和 `/btw` 旁支提问会重放对话以读取其缓存，所以也会与对话进行比对，那里的不匹配只写入日志。子智能体的请求在子智能体内部比对，同样只写入日志。

为此，Anthropic 会在短时间内保留每个此类请求的哈希值和 token 估计，不保留任何提示词文本。只会询问它自己的端点，绝不会询问其他使用 Messages 协议的主机。要关闭它：

```bash
CROK_ANTHROPIC_CACHE_DIAGNOSTICS=off crok
```

### 额度余额与用量

Anthropic 没有返回剩余额度的 API。余额在 Console 的[账单页面](https://platform.claude.com/settings/billing)上，你也可以在那里开启自动充值。

它确实有的是花费数据。Admin API 按天、模型、工作区和 API 密钥报告 token 和费用。它需要 Admin API 密钥（`sk-ant-admin01-...`），只有组织才能创建（Console，Settings，Organization）；个人账号没有 Admin API。报告比请求大约滞后五分钟。

```bash
# Cost in USD cents per day for one month, by model
curl "https://api.anthropic.com/v1/organizations/cost_report?starting_at=2026-10-01T00:00:00Z&ending_at=2026-11-01T00:00:00Z&group_by[]=description" \
  -H "anthropic-version: 2023-06-01" -H "x-api-key: $ANTHROPIC_ADMIN_KEY"

# Tokens per day, with cache reads and writes separated
curl "https://api.anthropic.com/v1/organizations/usage_report/messages?starting_at=2026-10-01T00:00:00Z&ending_at=2026-11-01T00:00:00Z&bucket_width=1d&group_by[]=model" \
  -H "anthropic-version: 2023-06-01" -H "x-api-key: $ANTHROPIC_ADMIN_KEY"
```

剩余额度就是某一天账单页面显示的余额，减去此后报告的费用。额度赠送及其到期时间不在报告中。

## Meta Model API

[Meta Model API](https://dev.meta.ai/docs/quickstart) 使用来自 Model API 控制台的 API 密钥登录。这里没有浏览器登录。

```bash
crok login meta
crok models
crok --model meta/muse-wonder-1.0
```

`crok login meta`（`crok login meta-code` 和 `crok login muse` 是同一个命令）会在终端中询问密钥且不显示，并在保存前向 Meta 校验。密钥以 `LLM_` 开头。你也可以设置 `META_API_KEY`（Meta 自己的 `muse` CLI 读取的变量）或 `MODEL_API_KEY`（Model API 文档使用的变量），或者从标准输入保存密钥：

```bash
printenv META_API_KEY | crok login meta --with-api-key
```

Muse Code 订阅只涵盖 Meta 的 `muse` CLI。你为 Model API 创建的密钥按用量后付费，记在你的 Meta 账号上，这里的登录用的就是它。

登录时会获取你账号的模型列表，之后每小时刷新一次。内置列表包括 Muse Wonder（`muse-wonder-1.0`）、Muse Spark 1.3、1.2 和 1.1（`muse-spark-1.3`、`muse-spark-1.2`、`muse-spark-1.1`）、它们的 Contributor 模式变体（`muse-spark-1.3-contributor`、`muse-spark-1.2-contributor`），以及 Muse Ember（`muse-ember-1.0`）。Meta 之后发布的模型可以立即通过带前缀的 ID 使用，例如 `crok --model meta/<new-model>`。

Muse 模型总是会推理。`/effort` 提供 `minimal`、`low`、`medium`、`high`、`xhigh` 和 `max`，并预选该模型自己的默认值：Muse Wonder 和 Muse Ember 是 `max`，Muse Spark 是 `high`。不提供 `none`，因为 Meta 会拒绝它。这些模型可以读取文本、图像、PDF、音频和视频；输出为文本。

## DeepSeek

DeepSeek 使用来自 [platform.deepseek.com](https://platform.deepseek.com/api_keys) 的 API 密钥登录。这里没有浏览器登录。

```bash
crok login deepseek
crok models
crok --model deepseek/deepseek-v4-pro
```

`crok login deepseek` 会在终端中询问密钥，粘贴时不会显示。Crok 会在保存前向 DeepSeek 校验密钥，所以输错的密钥会当场被拒绝。你也可以设置 `DEEPSEEK_API_KEY`，或者从标准输入保存密钥：

```bash
printenv DEEPSEEK_API_KEY | crok login deepseek --with-api-key
```

登录时会获取你账号的模型列表，之后每小时刷新一次，所以 DeepSeek 之后发布的模型无需更新 Crok 就会出现。用量计入你的 DeepSeek 余额。

思考默认开启。`/effort` 提供 DeepSeek 为该模型列出的级别（`low`、`high`、`max`）以及 `none`，后者会关闭思考。`deepseek-v4-pro` 只读取文本：对话中的图像会被替换为一条简短说明，而不会发送。

## GLM Coding Plan

[GLM Coding Plan](https://docs.z.ai/devpack/overview) 订阅使用持有该订阅的账号的 API 密钥登录。这里没有浏览器登录。该套餐在两个站点销售，两边的账号各自独立，一边的密钥会被另一边拒绝，所以请登录你订阅时所用的那个站点：

| 订阅站点 | 登录命令 | 创建密钥的位置 | 环境变量密钥 |
|---|---|---|---|
| z.ai | `crok login glm` | [z.ai/manage-apikey/apikey-list](https://z.ai/manage-apikey/apikey-list) | `ZAI_API_KEY` |
| bigmodel.cn（中国大陆） | `crok login glm-cn` | [bigmodel.cn/coding-plan/personal/overview](https://bigmodel.cn/coding-plan/personal/overview) | `ZHIPU_API_KEY` |

```bash
crok login glm
crok --model glm/glm-5.3

# or, for a subscription from bigmodel.cn
crok login glm-cn
crok --model glm-cn/glm-5.3
```

两个命令都会在终端中询问密钥且不显示，并在保存前向站点校验。被拒绝的密钥不会保存，提示中会指出另一个命令，因为密钥来自另一个站点是最常见的原因。如果想改为从标准输入保存密钥：

```bash
printenv ZAI_API_KEY | crok login glm --with-api-key
```

请求会发往该套餐自己的编码端点，这才会消耗订阅的额度。每个套餐档位都包含 `glm-5.3`（仅文本）和 `glm-5.3-flash`（也能读取图像）。这些模型总是会推理：`/effort` 提供 `low`、`high` 和 `max`，无法关闭推理。

该套餐的条款把使用范围限制在其提供方列出的编码工具内（[z.ai](https://docs.z.ai/devpack/tool/others)），而 Crok 不在那份列表中。是否在这里使用你的订阅由你自己决定；提供方可能会限制在其列出的工具之外使用订阅。

## 凭据

提供方凭据保存在 `~/.crok/provider-auth/`（设置了 `$CROK_HOME` 时位于其下），采用原子写入，并在 Unix 上设置仅所有者可访问的文件权限。要移除已保存的凭据：

```bash
crok logout openrouter
crok logout openai-codex
crok logout anthropic
crok logout deepseek
crok logout meta
crok logout glm        # or glm-cn
```

环境中的密钥（`OPENROUTER_API_KEY`、`ANTHROPIC_API_KEY`、`DEEPSEEK_API_KEY`、`META_API_KEY`、`MODEL_API_KEY`、`ZAI_API_KEY`、`ZHIPU_API_KEY`）优先于已保存的密钥，而 `crok logout` 不会移除它；如果你想停止使用它，也请取消设置。单独运行 `crok logout` 会退出所有提供方。目录刷新和提供方配置见[自定义模型](11-custom-models.md#openrouter-model-discovery)。

## 首次启动

在没有提供方凭据、也没有明确选择模型的情况下首次以交互方式启动时，Crok 会询问要登录哪家提供方：OpenAI Codex、OpenRouter、DeepSeek、来自 z.ai 或 bigmodel.cn 的 GLM Coding Plan、Claude API，或 Meta Model API。如果你跳过，或者在没有可用凭据的情况下启动 TUI，欢迎界面会提示你退出并使用某个提供方运行 `crok login`。

## 无头模式与 CI

在环境中设置提供方的密钥（`OPENROUTER_API_KEY`、`ANTHROPIC_API_KEY`、`DEEPSEEK_API_KEY`、`META_API_KEY`、`ZAI_API_KEY` 或 `ZHIPU_API_KEY`），或者把密钥通过管道传给 `crok login <provider> --with-api-key` 一次。Codex 登录需要浏览器，所以请在有浏览器的机器上运行 `crok login openai-codex`，必要时复制 `~/.crok/provider-auth/`。

## 自定义模型

带有自己的 `api_key` 或 `env_key` 的 `[model.<id>]` 条目可以自行完成身份验证，不需要登录提供方。见[自定义模型](11-custom-models.md)。

## xAI 账号

此版本已移除对 xAI 账号的支持：

- `crok login` 需要指定提供方；`--oauth`、`--device-auth` 以及通过浏览器登录 grok.com 都已移除，企业 OIDC/SSO 和外部身份验证提供方命令同样如此。
- `~/.crok/auth.json` 中已保存的 xAI 会话会被忽略。
- `/login`、`/logout` 和 `/privacy` 命令已移除，SuperGrok 计费和 xAI 语音提供方也一并移除。
- 由 xAI 自己的 API 提供的模型会从模型选择器中隐藏，除非环境中设置了 `XAI_API_KEY`（普通 API 密钥，不是账号登录）。Grok 模型也可以通过 OpenRouter 使用，例如 `crok --model openrouter/x-ai/grok-4`。
