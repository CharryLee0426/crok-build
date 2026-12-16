# 配置

Crok 从配置文件、环境变量和 CLI 标志中读取设置。本页介绍常用选项。`config.toml`、`managed_config.toml` 和 `requirements.toml` 的字段列表见 [26-config-reference.md](26-config-reference.md)（启动时会解压到 `~/.crok/docs/user-guide/`）。

---

## 优先级

设置按优先级从高到低解析：

1. **CLI 标志**（例如 `--yolo`、`--model`、`--sandbox`）
2. **环境变量**（例如 `XAI_API_KEY`、`CROK_MEMORY`）
3. **`requirements.toml` / MDM**（由组织强制执行；会限制下面的每一个配置层，包括叠加层）
4. **`CROK_CONFIG` / `CROK_CONFIG_PATH` 叠加层**（高于 `config.toml` 和受管理的配置，低于 `requirements.toml` / MDM）
5. **config.toml**（`~/.crok/config.toml`）
6. **`managed_config.toml`**（由组织部署的默认值；低于 `config.toml`）
7. **内置默认值**

在配置文件这一层内部，各层按从低到高合并：`managed_config.toml` → `config.toml` → `CROK_CONFIG` 叠加层 → `requirements.toml` / MDM。因此 `requirements.toml` 和 MDM 会同时限制你的 `config.toml` 和叠加层。

`CROK_CONFIG` / `CROK_CONFIG_PATH`（第 4 层）是配置**叠加层**：一个合并后的配置层，而不是像 `XAI_API_KEY`（第 2 层）那样直接生效的环境变量。它们设置配置键（受下面的允许列表约束），所以请把它们视为配置文件这一层的一部分，而不是环境变量这一层。

### 用 `CROK_CONFIG` 注入配置

启动 `crok agent stdio` 的框架或 ACP 客户端，无需写入 `config.toml` 或迁移 `$CROK_HOME`，就可以注入设置：

- **`CROK_CONFIG`**：内联的 JSON 对象叠加层。
- **`CROK_CONFIG_PATH`**：一个*额外的*文件叠加层（不是 `config.toml` 的替代品），是按扩展名读取的 JSON 或 TOML 文件（`.json` → JSON，否则为 TOML）。如果两者都设置了，`CROK_CONFIG` 优先。空的 `CROK_CONFIG` 视为未设置，格式错误的 `CROK_CONFIG` 会记录警告并回退到 `CROK_CONFIG_PATH`。

叠加层会被**深度合并**到你的 `config.toml` 之上（只覆盖它所设置的键），位于用户/受管理的层之上，但**低于** `requirements.toml` / MDM，因此企业的固定项仍然生效。格式错误的内容会被忽略并给出警告。这与 `codex-acp` 适配器的 `CODEX_CONFIG` 类似（一个合并到会话配置中的 JSON 对象）；Crok 原生支持 ACP，所以叠加层存在于智能体本身之中。它只影响从合并后的配置中读取的设置，并且**不是**权限提升的途径。叠加层被限制（失败即关闭）在一份软设置的**允许列表**内（`models`、`features`、收窄后的 `toolset`，以及仅限于其过滤字段的 `shell_environment_policy`，这些字段在启动器已经控制的环境变量名称之中进行选择，无法把环境变量的值注入工具子进程）；其他每个表都会在这个关口被丢弃，所以叠加层无法生成命令、设置身份验证策略、重定向网络流量、提升信任或添加发现来源。即使对于允许列表中的设置，一组特定的安全开关也读取原始的磁盘层，而不是叠加层。`ConfigLayers::env_overlay` 的 rustdoc 是叠加层能触及什么、不能触及什么，以及哪些开关读取不含叠加层的配置的权威列表。无头模式的权限控制请使用 `CROK_DEFAULT_SELECTED_PERMISSION`。例如，设置默认的推理强度：

```bash
CROK_CONFIG='{"models": {"default_reasoning_effort": "high"}}' crok agent stdio
```

---

## config.toml（主配置）

位置：`~/.crok/config.toml`。如果文件不存在，Crok 会使用内置默认值，所以你只需要设置想要覆盖的值。

### 通用设置

```toml
[cli]
auto_update = true                     # check for updates on launch

[agent]
# name = "crok-build"                  # default agent on interactive `crok` (no --plan / --agent-profile)
# definition = "/path/to/agent.md"     # path wins over name if both are set

[models]
default = "grok-4.5"                   # model used for new sessions
web_search = "grok-4.5"                # model used by the web_search tool
# Optional picker allowlist (globs on catalog key or model id). Empty = unrestricted.
# A signed policy pin replaces this list (model id only) and cannot be widened from here.
# allowed_models = ["grok-4.5", "grok-4*"]

# Defaults applied to every model; a per-model [model.<id>] value always wins.
# See "Custom Models" for the per-model overrides and full details.
extra_headers = { "X-Request-Tags" = "team=example,env=prod" }
temperature = 0.7
top_p = 0.95
max_completion_tokens = 8192
max_retries = 8
inference_idle_timeout_secs = 600
subagent_rate_limit_max_attempts = 8
stream_tool_calls = true

[ui]
simple_mode = true                     # readline-style prompt editing (default); false = vim editing in the prompt
vim_mode = false                       # vim-style scrollback navigation keys (default: false)
max_thoughts_width = 120               # max column width for reasoning display
default_selected_permission = "always_allow_all_sessions" # preselected row on the FIRST approval prompt
remember_tool_approvals = true         # show per-command "Always allow" options on permission prompts;
                                       # grants are remembered per project (default: true); see 22-permissions-and-safety.md
show_thinking_blocks = true            # show agent thinking blocks in the TUI (default: true)
group_tool_verbs = true                # fold runs of read/search/list tool calls and subagent rows
                                       # — and finished thoughts among them — into one row (default: true)
collapsed_edit_blocks = false          # show edits as one-line +N/-M diffstat summaries and merge
                                       # back-to-back same-file edits into one row, expand for the
                                       # diffs (default: false)
page_flip_on_send = true               # pin a just-sent prompt at the top of the viewport so the
                                       # response starts on a fresh page (default: true); set false
                                       # so sending never moves the scroll position
follow_up_behavior = "queue"           # mid-turn follow-ups: "queue" (wait for turn end; default) or
                                       # "steer" (plain Enter still queues visibly, then injects at the
                                       # next tool/model safe gap). See Keyboard Shortcuts → Mid-turn.
screen_mode = "fullscreen"             # default render mode: "fullscreen" | "minimal"
                                       # (unset → fullscreen); set via /settings → Default screen mode
ui_language = "auto"                   # interface language: "auto" | "en" | "zh-Hans" | "ja" |
                                       # "es" | "fr" | "de" (unset/auto follows the process locale);
                                       # shared with Crok Desktop via /settings → Interface language;
                                       # a running terminal or desktop app follows a change made in
                                       # the other within a few seconds

[features]
telemetry = false                      # anonymous usage telemetry
feedback = true                        # feedback system (default: true)
feedback_prompt = true                 # ask /good, /not-so-well or /dont-show-again after a turn (default: true)
lsp_tools = false                      # expose the lsp tool
codebase_indexing = true               # code graph indexing (default: true)
two_pass_compaction = true             # prefire two-pass compaction (default: true)
remote_fetch = true                    # allow optional online model-catalog fetches (default: true;
                                       # set false for firewalled/air-gapped deployments; background
                                       # managed-config sync has its own switch: managed_config)
browser_use = false                    # the browser tool (default: false; see Browser and Computer Use)
computer_use = false                   # the computer tool, macOS only (default: false)
phone_use = true                       # the phone tool: iPhone via iPhone Mirroring, Android via adb
                                       # (default: true; see Phone Use)
agent_observability = true             # report model calls to Grafana Agent Observability (the built-in
                                       # destination, or ~/.crok/agento11y.env); applies while running (default: true)

[session]
auto_compact_threshold_percent = 85    # auto-compact at this % of context window (default: 85)
load_envrc = true                      # load .envrc environment variables

[tools]
respect_gitignore = false              # default: false; set true to make every tool skip gitignored files

# Optional caps on parallel media generation in a single model step.
# Per tool name. First 2×-or-more burst: discard that step and retry once.
# Any other over-cap (including a second 2× burst) keeps the first K.
# Defaults: image 8, video 4.
# Env vars CROK_MAX_PARALLEL_IMAGE_GEN_CALLS / CROK_MAX_PARALLEL_VIDEO_GEN_CALLS
# override these values (see environment-variables doc).
# [tools.media_gen]
# max_parallel_image_gen_calls = 8
# max_parallel_video_gen_calls = 4
```

### 默认智能体

当你没有传入 `--plan`、`--ask-user` 或 `--agent-profile` 时，交互式的 `crok` 会使用 `config.toml` 中的 `[agent]`：

```toml
[agent]
name = "my-custom-agent"
# definition = "/path/to/agent.md"   # path wins over name
```

`definition` 是带有 YAML frontmatter 的 markdown 文件。`name` 是内置的或被发现的智能体（`~/.crok/agents/`、`.grok/agents/`）。如果指定名称的智能体不存在，Crok 会使用 `CROK_AGENT`，然后是内置的默认值。`--agent-profile`、`--plan` 和 `--ask-user` 仍然会覆盖该会话。字段列表：[26-config-reference.md](26-config-reference.md)。

#### 输入模式

`[ui] simple_mode` 控制你在**提示词**（输入编辑器）中如何编辑文本。它与你在滚动历史中如何移动无关；那是 [`vim_mode`](#vim-mode) 的事。

| 值 | 行为 |
|-------|----------|
| `true`（默认） | **Readline 编辑。** 普通的 readline 风格文本输入。 |
| `false` | **Vim 编辑（实验性）。** Vim 风格的模态编辑（普通模式和插入模式）。当提示词为空时，它以普通模式启动，焦点在滚动历史上。 |

要把提示词切换为 vim 风格的编辑：

```toml
[ui]
simple_mode = false
```

你也可以在设置面板中切换它（`/settings` → **禁用 Vim 输入模式**）；Crok 会把你的选择写入 `[ui] simple_mode`。`simple_mode` 和 `vim_mode` 是相互独立的——一个管辖提示词编辑器，另一个管辖滚动历史的导航。完整的按键绑定参考请参见[键盘快捷键](03-keyboard-shortcuts.md)。

#### 默认选中的权限

当智能体请求运行命令（或执行其他工具操作）时，批准菜单默认会高亮一行。`[ui] default_selected_permission` 设置会话中**第一个**提示上高亮的是哪一行。

| 值 | 预选的行 |
|-------|-----------------|
| `always_allow_all_sessions`（默认） | “在所有会话中始终允许”这一行。 |
| `allow_command_always` | “始终允许此命令”这一行。 |
| `allow_once` | “是” / 仅允许一次这一行。 |
| `reject` | 拒绝这一行。 |

```toml
[ui]
default_selected_permission = "allow_once"
```

在你回答第一个提示之后，光标会变得**黏滞**：之后的每个提示都会预选你上一次确认的那一项（选一次“否”，后续的提示就会从它们的拒绝行开始），在编辑 / bash / MCP 提示之间延续，直到你重启。所以这个设置只决定起点。

值不区分大小写；未设置或无法识别的值会回退到 `always_allow_all_sessions`。`allow_command_always` 这一行始终限定在正被批准的具体操作上（命令 / 工具 / 域名 / 编辑会话），绝不是全局的允许一切——那是 `always_allow_all_sessions` 的用途。请注意，按命令的“始终允许”行只在 `[ui] remember_tool_approvals` 启用时出现（默认启用；设为 `false` 可隐藏它们）。参见 [22-permissions-and-safety.md](22-permissions-and-safety.md)。

你也可以用 `CROK_DEFAULT_SELECTED_PERMISSION` 覆盖它，这对不应改动 `config.toml` 的无头或智能体测试运行很方便。优先级：环境变量 → `config.toml` → `always_allow_all_sessions`。

#### Vim 模式

`[ui] vim_mode` 控制 vim 风格的按键绑定是否在**滚动历史**窗格中生效。它不影响提示词。

| 值 | 行为 |
|-------|----------|
| `false`（默认） | 在滚动历史中，单个字母键和 `Shift+字母` 键（`j`/`k`、`h`/`l`、`g`/`G`、`y`/`Y`、`o`/`O`、`r`、`x`、`e`/`E`、`H`/`L`，外加 `i`）被抑制：按下其中一个会让提示词获得焦点并输入该字符。方向键、`Tab`、`Space`、`PageUp`/`PageDown` 以及每个 `Ctrl+字母` 快捷键仍然可以导航。`Esc` **不是**滚动历史的按键——它从不取消正在运行的轮次（`Ctrl+C` 才会），空闲时遵循清除 / 回退策略（参见[键盘快捷键](03-keyboard-shortcuts.md#escape)）。 |
| `true` | 所有 vim 风格的滚动历史按键绑定都生效，与[键盘快捷键](03-keyboard-shortcuts.md)中列出的完全一致。两种设置下 Esc 的行为相同。 |

可以在运行时用 `/vim-mode` 切换，或在 `/settings` → **Vim 回滚导航**中切换。Crok 会立即把更改写入 `[ui] vim_mode`，并把它应用到之后每一个 pager 会话，包括同一进程中的新智能体和子智能体。没有按会话的覆盖——下次启动时以 `config.toml` 为准。`vim_mode` 独立于 `simple_mode`。

#### 屏幕模式

`[ui] screen_mode` 是直接运行 `crok` 时的**默认渲染模式**。可以通过 `/settings` → **默认屏幕模式**（需要重启）设置，或手动编辑 `config.toml`——两者都会写入文件。CLI 标志（`--minimal` / `--fullscreen`）和斜杠命令（`/minimal` / `/fullscreen`）只对当前会话有效，**不会**写入这个键；用斜杠命令切换之后，反向命令只会为该会话把你切换回来。

| 值 | 行为 |
|-------|----------|
| 未设置 | 设置中显示**全屏**。启动时没有黏滞的偏好：旧版 `pager.toml` 中的 `[terminal] minimal` 仍然可以强制进入极简模式，而会泄漏鼠标上报的终端（JediTerm/Windows）可能会自动打开极简模式，直到你设置一个显式的值。否则由备用屏幕策略来选择全屏还是内联。 |
| `"fullscreen"` | 黏滞的非极简模式。全屏还是内联仍然遵循备用屏幕策略（`--no-alt-screen`、`[terminal] alt_screen`、终端自动检测）。 |
| `"minimal"` | 黏滞的极简（原生滚动历史）模式。 |

对于本次调用，CLI 标志始终优先于配置值。

#### 发送时将提示置顶

默认情况下，发送提示词会把它滚动到视口顶部，让回复从新的一页开始。设置 `[ui] page_flip_on_send = false`（或在 `/settings` → 外观中切换**发送时将提示置顶**），即可在发送时不改变滚动位置。它在下一次发送时生效——无需重启。

#### 滚动

四个 `[ui]` 设置用于调节鼠标滚轮和触控板的滚动。它们都立即生效，并且可以在设置面板中编辑（`/settings` → **滚动速度** / **滚动设备** / **滚动行数** / **反转滚动**）。

| 键 | 取值（默认） | 行为 |
|-----|------------------|----------|
| `scroll_speed` | `1`–`100`（`50`） | 滚轮和触控板的速度倍数。`50` = 1.0x，`1` = 0.1x，`100` = 6.0x。 |
| `scroll_mode` | `auto` \| `wheel` \| `trackpad`（`auto`） | 滚轮与触控板的检测是启发式的（终端的滚动事件不带幅度）；当自动检测误判你的设备时，可以强制指定一个——例如，滚轮一格跳得太远，或者触控板感觉一顿一顿的。 |
| `scroll_lines` | `1`–`10`（未设置） | 每个滚动刻度的行数，同时适用于滚轮**和**触控板。未设置时，使用每个终端自己的配置（例如在 tmux 下保守的每个事件 1 行）。提交任何值——即使是设置面板显示的 `3`——都会永久切换为这个显式的覆盖值。 |
| `invert_scroll` | `false` \| `true`（`false`） | 反转垂直滚动方向（“自然”滚动）。 |

```toml
[ui]
scroll_speed = 50
scroll_mode = "auto"     # auto | wheel | trackpad
invert_scroll = false
# scroll_lines is unset by default: the per-terminal profile stays in charge.
# scroll_lines = 3
```

每个设置还有对应的环境变量覆盖，仅在首次加载时应用（同样适合无头 / 测试运行）：`CROK_SCROLL_SPEED`、`CROK_SCROLL_MODE`、`CROK_INVERT_SCROLL`（`1`/`true`/`0`/`false`）和 `CROK_SCROLL_LINES`。优先级：环境变量 → `config.toml` → 默认值。无法识别的值回退到默认值，超出范围的数字会被截取到范围内。

### 工具配置

```toml
[toolset.bash]
timeout_secs = 120.0                   # foreground command timeout in seconds (default: 120)
output_byte_limit = 20000              # max captured output in bytes (default: 20000)

[toolset.ask_user_question]
timeout_enabled = true                 # false = wait forever for answers (default: true)
timeout_secs = 1800                    # seconds to wait when enabled (default: 1800 / 30 min)

[toolset.web_fetch]
proxy_endpoint = "https://proxy.example.com"   # egress proxy URL
allowed_domains = ["docs.rs", "x.ai"]          # override the built-in allowlist
allow_local = false                            # true = allow localhost / 127.0.0.0/8 / ::1 only

[toolset.web_search]
# Restrict web_search to these domains (max 5). Mutually exclusive with excluded_domains.
allowed_domains = ["docs.x.ai", "arxiv.org"]
# ...or block these domains instead (leave allowed_domains unset):
# excluded_domains = ["reddit.com", "pinterest.com"]

[toolset.browser]                      # the browser tool, on with [features] browser_use
profile = "user"                       # "user": your own browser, signed in as you (default)
                                       # "crok": a browser with a profile of Crok's own
# executable = "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser"
                                       # default: the first Chromium-based browser found
headless = false                       # true = no window (profile = "crok" only)
# profile_dir = "/Users/me/crok-browser"   # absolute path; "crok": its profile (default: $CROK_HOME/browser/profile)
                                       # "user": the browser's user data folder, when it is not the usual one
# allowed_domains = ["example.com"]    # hosts navigate may open, subdomains included (default: any)
blocked_domains = []                   # hosts navigate refuses, subdomains included
javascript = true                      # offer javascript_exec (asked about every time)
file_upload = true                     # offer file_upload, for files inside the working directory
```

`[toolset.browser]` 在会话启动时读取。浏览器和计算机工具的作用，以及它们如何请求权限，请参见[浏览器与计算机使用](28-browser-and-computer-use.md)。

`allow_local` 默认关闭（SSRF 失败即关闭）。把它打开（或设置 `CROK_WEB_FETCH_ALLOW_LOCAL=1`），`web_fetch` 就可以访问**显式的**回环主机——私有、链路本地和云元数据范围仍然被阻止。解析顺序：TOML > 环境变量 > 默认关闭。

`[toolset.web_search]` 约束 `web_search` 工具的域名——搜索本身所遵循的允许列表/阻止列表（而不是事后过滤）。`allowed_domains` 和 `excluded_domains` 是**互斥的**；如果两者都设置了，允许列表优先，阻止列表会被丢弃并给出警告。空列表或没有列表表示不设限。这同时适用于后端托管的搜索（具备服务端搜索的模型）和客户端的后备方案。已配置的策略是**权威的**：模型无法绕过它——只要你在这里设置了 `allowed_domains` 或 `excluded_domains`，模型自己每次调用的 `allowed_domains` 就会被忽略（所以阻止列表是真正的阻止）。只有当你什么都没有配置时，模型每次调用的允许列表才适用。解析顺序：requirements → 用户 `config.toml` → 受管理的配置 → 默认（未设置）。配置在会话启动时读取，所以请在启动会话之前编辑它——更改不会在会话中途生效。

`[toolset.ask_user_question]` 在 **requirements.toml**、**受管理的配置**以及你的用户 **`config.toml`** 中都会被遵循。优先级：requirements → 环境变量（`CROK_ASK_USER_QUESTION_TIMEOUT_ENABLED` / `CROK_ASK_USER_QUESTION_TIMEOUT_SECS`）→ 用户配置 → 受管理的配置 → 默认值。在你的用户配置中设置 `timeout_enabled = false`，可以为你自己禁用问卷的自动超时；`timeout_secs` 必须是正整数。你也可以在 `/settings` → **提问超时**（位于智能体与批准之下）中切换 `timeout_enabled`；更改会应用到新启动的会话。

### 身份验证

完整说明请参见[身份验证](02-authentication.md)。

```toml
[auth]
auth_provider_command = "/usr/local/bin/my-auth-provider"
auth_provider_label = "Acme Corp"
auth_token_ttl = 3600

[grok_com_config.oidc]
issuer = "https://acme.okta.com"
client_id = "0oa1b2c3d4e5f6g7h8i9"
# scopes = ["openid", "profile", "email", "offline_access", "api:access"]
# audience = "https://api.acme.com"
```

### 自定义模型

添加自定义模型端点，以使用替代提供商或自托管模型。

```toml
[model.my-model]
model = "model-id"                    # model identifier sent to API
base_url = "https://api.example.com/v1"  # OpenAI-compatible endpoint
name = "Display Name"                 # shown in model picker
description = "Model description"      # optional
api_key = "sk-..."                    # API key for this provider
env_key = "XAI_API_KEY"               # env var(s) holding the API key; string or array (first set, non-empty wins)
temperature = 0.7                     # sampling temperature (0.0-2.0)
top_p = 0.95                          # nucleus sampling parameter
max_completion_tokens = 8192          # max tokens per response
context_window = 128000               # context window size (for auto-compact)
query_params = { api-version = "2026-07-22" } # query params appended to every request URL
env_http_headers = { "X-Tenant" = "TENANT_TOKEN" }    # request headers from env vars, resolved at client build
```

凭据解析顺序：`api_key` > `env_key` > 已登录的会话令牌 > `XAI_API_KEY`。关于 `query_params` 和 `env_http_headers`，请参见[自定义模型](11-custom-models.md#request-query-parameters)；关于限制工具子进程所继承的环境变量的 `[shell_environment_policy]`，请参见[沙盒模式](18-sandbox.md#shell-environment-policy)。

要覆盖内置模型，请以它的名称作为小节键，只设置你需要的字段：

```toml
[model.grok-4.6]
api_key = "my-api-key"
```

### MCP 服务器

通过 Model Context Protocol 配置外部工具集成。

```toml
[mcp_servers.github]
command = "npx"
args = ["-y", "@modelcontextprotocol/server-github"]
env = { GITHUB_PERSONAL_ACCESS_TOKEN = "ghp_xxx" }
enabled = true                        # enable/disable (default: true)
startup_timeout_sec = 30              # init timeout in seconds (default: 30)
tool_timeout_sec = 6000              # tool call timeout in seconds (default: 6000)
tool_timeouts = { create_issue = 120 }  # per-tool timeout overrides

[mcp_servers.postgres]
command = "npx"
args = ["-y", "@modelcontextprotocol/server-postgres", "postgresql://user:pass@localhost/db"]

[mcp_servers.my-streamable-server]
url = "https://mcp.example.com/api/mcp"  # HTTP/SSE transport
headers = { "x-mcp-session-id" = "{{session_id}}" }
```

远程（HTTP/SSE）服务器会收到默认的 `User-Agent: grok-cli/<version>` 请求头；`headers` 中有效的 `User-Agent` 条目会覆盖它（Figma 服务器收到的是单纯的 `grok-cli`）。详情请参见 [MCP 服务器](07-mcp-servers.md)。

MCP 服务器也可以在 `.grok/config.toml` 中按项目设置。项目范围的配置提供 `[mcp_servers]`、`[plugins]` 和 `[permission]` 规则；其他每个小节只从 `~/.crok/config.toml` 加载。

`[mcp_servers]` 和 `[plugins]` 的优先级：`.grok/config.toml`（当前目录）> `<repo-root>/.grok/config.toml` > `~/.crok/config.toml`。`[permission]` 规则不按优先级覆盖——它们在所有文件之间合并，规则为 `deny` > `ask` > `allow`（参见 [22-permissions-and-safety.md](22-permissions-and-safety.md)）。

### 记忆

跨会话保存知识。用 `[memory] enabled = true` 或 `CROK_MEMORY=1` 启用它；即使受管理的远程设置启用了它，显式的 `[memory] enabled = false` 也会把它关闭。早期版本记录的笔记会被自动沿用。参见 [13-memory.md](13-memory.md)。

```toml
[memory]
enabled = true

[memory.session]
save_on_end = true                    # write metadata summary on session end

[memory.watcher]
enabled = true                        # watch memory files for external edits

[memory.search]
max_results = 6                       # default number of results
min_score = 0.7                       # minimum relevance score

[memory.initial_injection]
enabled = true                        # auto-inject memory on first turn
min_score = 0.9                       # score threshold for first-turn injection

[memory.embedding]
# model is unset by default, so retrieval uses full-text search only
dimensions = 1024                     # vector dimensions
```

### 子智能体

```toml
[subagents]
enabled = true
sampling_limit = 12                   # concurrent in-flight subagent sampling calls per process; defaults to max_concurrent (32) when unset (CROK_SUBAGENT_SAMPLING_LIMIT)

[subagents.toggle]
explore = true                        # enable/disable specific types
plan = false

[subagents.models]
explore = "grok-4.6"               # route to different models
```

要固定子智能体所使用的模型，请在 `[subagents.models]` 下设置它的条目。

### 目标模式与后台工作流

`/goal` 有两种驱动方式，由后台工作流设置决定。启用工作流时，由宿主拥有的工作流引擎评估各轮并驱动完成情况的验证；禁用时，`/goal` 会回退到旧版的、面向模型的 `update_goal` 工具。`/goal` 是否可用，是另一个独立的开关（目标功能设置）。

后台工作流——`workflow` 工具、命名的 `.grok/workflows/*.rhai` 脚本、`/deep-research` 以及 `/workflow` 的启动——**默认开启**。可通过配置、环境变量或远程设置禁用。

```toml
[workflows]
enabled = false                       # disable background workflows (or CROK_WORKFLOWS=0)
```

项目工作流从 `<repo-root>/.grok/workflows/` 发现；用户工作流从 `~/.crok/workflows/` 发现。发现和调用都依据脚本的 `meta.name`，所以请让每个文件名与它的 `meta.name` 保持一致。内置名称优先于项目名称，项目名称优先于用户名称，所以请在各个范围之间保持名称唯一。

每次启动都会得到一个会话内唯一的显示句柄，例如 `deep-research-2`。这个句柄就是你在 `/workflow runs` 仪表盘中看到的，也是你传给 `/workflow pause`、`resume` 或 `stop` 的——内部的运行 ID 从不出现在命令中。带编号的句柄不是可复用的定义名称，所以仪表盘会禁用**保存**，直到你选择一个新的唯一 `meta.name` 并自己保存编辑后的脚本。示例请参见[斜杠命令](04-slash-commands.md)。

### 技能

```toml
[skills]
paths = ["~/my-team-skills"]          # additional directories to scan
ignore = ["~/my-team-skills/wip"]     # paths to exclude
disabled = ["wip-skill"]              # skill names to keep listed but inactive
```

### 框架兼容性

控制对 Cursor、Claude 和 Codex 的厂商兼容性。每个单元默认都是 `true`。会话单元保持暂存且不起作用，直到外来会话的扫描器使用它们，并且每个工具既需要它的 `sessions` 单元，也需要对应的 `resume-claude`、`resume-codex` 或 `resume-cursor` 技能——缺少技能就意味着对外来会话的文件系统 I/O 为零。

```toml
[compat.cursor]
skills = true     # scan ~/.cursor/skills/ and <cwd>/.cursor/skills/
rules = true      # scan ~/.cursor/rules/ and <dir>/.cursor/rules/
agents = true     # scan ~/.cursor/ for named instruction files
mcps = true       # scan ~/.cursor/mcp.json and <cwd>/.cursor/mcp.json
hooks = true      # scan ~/.cursor/hooks.json and <cwd>/.cursor/hooks.json
sessions = true   # staged; no scanner consumer yet

[compat.claude]
skills = true     # scan ~/.claude/skills/ and <cwd>/.claude/skills/
rules = true      # scan ~/.claude/rules/ and <dir>/.claude/rules/
agents = true     # scan ~/.claude/ and <dir>/.claude/CLAUDE*.md
mcps = true       # scan ~/.claude.json for MCP servers
hooks = true      # scan ~/.claude/settings.json for hooks
sessions = true   # staged; no scanner consumer yet

[compat.codex]
sessions = true   # staged; no scanner consumer yet
```

Codex 的 `skills`、`rules`、`agents`、`mcps` 和 `hooks` 单元是保留的，目前不起作用——它们不会启用 `.codex` 的发现。

对于 Claude 和 Cursor，`rules` 和 `agents` 是相互独立的：关闭具名的指令文件不会禁用主目录或项目的规则目录，关闭规则也不会禁用具名文件。Claude 的 `agents` 单元控制主目录级别的 `~/.claude/` 具名文件和项目的 `<dir>/.claude/CLAUDE*.md`；通用的顶层 `Claude.md`、`CLAUDE.md` 和 `CLAUDE.local.md` 仍会被识别。项目规则路径会在从仓库根目录到当前目录的每一级目录中扫描。

每个单元都可以通过环境变量或 `config.toml` 设置；名称请参见环境变量参考。解析顺序：环境变量 > config.toml > 默认（开启）。

`crok inspect` 会把仍需要在会话启动时解析的单元报告为 `?`，直到有可用的值；带有显式环境变量或 TOML 值的单元则使用那个值。受影响的发现条目在 JSON 中报告 `compatibilityStatus: "unresolved"`，在人类可读的输出中显示为 `[compat unresolved]`。

### 插件

```toml
[plugins]
paths = ["~/my-plugins/custom-tools"]
disabled = ["user/a1b2c3d4/noisy-plugin"]
```

### 提示

`[hints]` 保存少量持久化的界面偏好：被记住的回答和模态框布局。你在使用 TUI 时 Crok 会替你写入这些内容，但你也可以手动编辑或删除它们；删除某个键即可恢复默认值。

`[hints]` 从**生效的配置合并结果**中读取，遵循通常的优先级：系统受管理的配置 → 用户 `managed_config.toml` → 用户 `config.toml` → 用户 `requirements.toml` → 系统 `requirements.toml`，较高的层优先。TUI 只会把它们**写入**你的用户 `~/.crok/config.toml`。

```toml
[hints]
memory_modal_fullscreen = false        # remember the memory modal fullscreen state
new_session_worktree_mode = "never"    # /new worktree prompt: "ask" | "always" | "never"
fork_worktree_mode = "ask"             # /fork worktree prompt: "ask" | "always" | "never"
```

| 键 | 类型 | 默认值 | 说明 |
|-----|------|---------|-------------|
| `memory_modal_fullscreen` | bool | `false` | 记住记忆模态框上一次是否以全屏方式打开。 |
| `new_session_worktree_mode` | string | `"never"` | `/new` 的工作树提示：`ask` 显示弹窗，`always` 创建工作树，`never` 跳过。 |
| `fork_worktree_mode` | string | `"ask"` | `/fork` 的工作树提示：`ask`、`always` 或 `never`。 |

### 通知

当智能体完成一个轮次或需要批准时，触发终端通知。它们使用终端原生协议（OSC 9、OSC 99、OSC 777 或 BEL），并且默认受焦点控制，所以只有在你没有看着终端时才会触发。

```toml
[ui.notifications]
method = "auto"           # auto|osc9|osc99|osc777|bel|none
condition = "unfocused"   # unfocused|always|never
idle_threshold_secs = 3   # seconds unfocused before a notification fires
events = ["turn_complete", "approval_required"]
sleep_prevention = true   # prevent display sleep during agent turns
progress_bar = true       # show tab progress bar (OSC 9;4)

[ui.notifications.title]
enabled = true
items = ["action-required", "spinner", "activity", "session-name", "crok"]
```

| 选项 | 类型 | 默认值 | 说明 |
|--------|------|---------|-------------|
| `method` | string | `"auto"` | 通知协议。`auto` 会为你的终端选择最合适的。 |
| `condition` | string | `"unfocused"` | 何时通知：`unfocused`（仅在终端失去焦点时）、`always` 或 `never`。 |
| `idle_threshold_secs` | integer | `3` | 触发通知之前，失去焦点的最短秒数。 |
| `events` | array | `["turn_complete", "approval_required"]` | 触发通知的事件。可选项：`turn_complete`、`approval_required`、`session_ready`、`task_complete`、`agent_error`。 |
| `sleep_prevention` | bool | `true` | 在智能体工作期间保持显示器唤醒（macOS/Linux）。 |
| `progress_bar` | bool | `true` | 在终端标签页中显示进度指示（OSC 9;4）。 |
| `title.enabled` | bool | `true` | 设置终端标题以反映智能体的状态。 |
| `title.items` | array | （见上文） | 标题栏中显示的项目。可选项：`action-required`、`spinner`、`activity`、`session-name`、`cwd`、`model`、`turn-timer`、`crok`。 |

#### 终端支持矩阵

| 终端 | 自动协议 | 焦点跟踪 | 进度条 |
|----------|---------------|----------------|--------------|
| iTerm2 | OSC 9 | 是 | 是 |
| Kitty | OSC 99 | 是 | 否 |
| Ghostty | OSC 777 | 是 | 是 |
| WezTerm | OSC 9 | 是 | 是 |
| Warp | OSC 9 | 是 | 否 |
| Alacritty | BEL | 是 | 否 |
| VS Code | BEL | 是 | 否 |
| Apple Terminal | BEL | 否 | 否 |
| VTE (GNOME Terminal) | OSC 777 | 是 | 否 |
| Crok Desktop | 无（原生） | 不适用 | 不适用 |
| 未知 | BEL | 否 | 否 |

当 `method = "auto"` 时，Crok 会检测终端品牌并选择最合适的协议。显式设置 `method` 可以覆盖它。

#### 通知钩子

事件触发时运行你自己的命令。钩子会在环境中收到 `$GROK_EVENT`、`$GROK_MESSAGE` 和 `$GROK_SESSION_ID`。

```toml
# macOS native notification
[[ui.notifications.hooks]]
command = "terminal-notifier -title 'Crok' -message '$GROK_MESSAGE'"
events = ["turn_complete", "approval_required"]
only_unfocused = true
timeout_secs = 10

# Push to ntfy server
[[ui.notifications.hooks]]
command = "curl -s -d '$GROK_MESSAGE' ntfy.sh/my-crok-alerts"
events = ["turn_complete"]
only_unfocused = true
timeout_secs = 10

# Play a sound
[[ui.notifications.hooks]]
command = "afplay /System/Library/Sounds/Glass.aiff"
events = ["turn_complete"]
only_unfocused = true
timeout_secs = 5
```

| 钩子选项 | 类型 | 默认值 | 说明 |
|-------------|------|---------|-------------|
| `command` | string | （必填） | 要运行的 shell 命令。 |
| `events` | array | `[]` | 触发此钩子的事件（空 = 所有事件）。 |
| `only_unfocused` | bool | `true` | 仅在终端失去焦点时触发。 |
| `timeout_secs` | integer | `10` | 超过这个秒数后终止钩子进程。 |

#### 故障排查

在受影响的会话中运行 `/doctor`。它会显示检测到的通知和焦点问题、相关的配置文件，以及解决它们的步骤。显式的 `method = "bel"` 会被视为有意为之。`method = "none"` 会关闭通知和焦点方面的检测结果。

**睡眠阻止没有生效：** 在 macOS 上，睡眠阻止通过 CoreFoundation 使用 `IOPMAssertionCreateWithName`；在 Linux 上则使用 `systemd-inhibit`（它必须在 `$PATH` 中）。请确保相关工具可用。阻止仅在智能体轮次期间生效，并在轮次结束时自动释放。

### 状态栏

全屏 pager 底部的可选一行，默认禁用。通过 `[ui.status_line]` 选择启用：

```toml
[ui.status_line]
type = "builtin"                # builtin | command | disabled
items = ["cwd", "model", "context"]
```

其他键有 `items`（按顺序显示哪些内置片段）、`command`、`padding` 和 `refresh_interval`（单位为秒；定时重新运行 `command` 行，这样事件页面或 CI 状态也能传达到空闲的会话）。[状态栏指南](25-status-line.md)记录了所有这些，以及 `command` 脚本从 stdin 读取的 JSON 约定和一个示例脚本。

极简模式没有状态栏这一行；它改用终端标签页标题（参见[通知](#notifications)中的 `title.items`）。

### 键盘快捷键

键盘快捷键**不可**配置——所有按键绑定都是内置的。完整参考请参见[键盘快捷键](03-keyboard-shortcuts.md)。

### 遥测

这些是相互独立的开关（参见[监控使用情况](24-monitoring-usage.md#related-settings)）：

- **`[features] telemetry`** / `CROK_TELEMETRY_ENABLED` —— 产品分析的总开关。
- **`[telemetry] trace_upload`** / `CROK_TELEMETRY_TRACE_UPLOAD` —— 会话跟踪；未设置时跟随遥测。
- **`[telemetry] otel_*`** / `CROK_EXTERNAL_OTEL` —— 发送到你自己收集器的外部 OTEL（见下文）。

当遥测开启时，运行自己收集器的企业可以在 `[telemetry]` 下重定向它，或关闭其中一部分：

```toml
[telemetry]
events_url = "https://telemetry.your-company.com/events"  # send events to your own collector
events_api_key = "your-collector-token"                   # auth for your collector, if required
mixpanel_enabled = false                                  # disable Mixpanel product analytics
trace_upload = false                                      # disable session/trace uploads (inherits the telemetry toggle when unset)
```

只有在把遥测指向你自己的基础设施，或关闭其中一部分时，才需要设置这些。内置的端点和凭据由 Crok 管理——保持未设置即可使用默认值。

同一个 `[telemetry]` 表还配置**外部 OpenTelemetry 流**，这是一个独立的选择加入项（它不需要上面的遥测开关），会把一份经过整理的、不含内容的使用情况 schema 发送到你*自己的* OTLP 收集器。收集器的身份验证来自 `OTEL_EXPORTER_OTLP_HEADERS`，绝不会存储在磁盘上。完整的 schema、环境变量和隐私模型请参见[监控使用情况](24-monitoring-usage.md)。

```toml
[telemetry]
otel_enabled = true                                       # external OTEL master switch (= CROK_EXTERNAL_OTEL)
otel_metrics_exporter = "otlp"                            # otlp | console | none
otel_logs_exporter = "otlp"                               # otlp | console | none
otel_endpoint = "https://collector.corp.example:4318"     # OTLP base endpoint
otel_protocol = "http/protobuf"                           # http/protobuf | grpc
otel_certificate = "/etc/ssl/corp-ca.pem"                 # optional: trust private CA (path only)
otel_client_certificate = "/etc/ssl/client.crt"           # optional: mTLS client cert (path only)
otel_client_key = "/etc/ssl/client.key"                   # optional: mTLS client key (path only)
otel_log_user_prompts = false                             # content gate (admins pin via requirements)
otel_log_assistant_responses = false                      # unset follows prompts; pin false for prompts-only
otel_log_tool_details = true                              # metadata/preview; enterprise default on for SIEM join
otel_log_tool_content = false                             # full-body gate; independent of details — does not imply names/paths
```

签名的 `requirements.toml` 中列出的 `[telemetry] otel_*` 键会**固定**，优先于进程环境变量（目的地锁定）。`managed_config.toml` 则不会。没有 `headers` 键——收集器令牌保留在 `OTEL_EXPORTER_OTLP_HEADERS` 中。参见[监控使用情况](24-monitoring-usage.md)。

### 版本固定

控制 CLI 可以自动更新到哪些版本，以及哪些版本可以运行。在 `[cli]` 中设置这些，或在受管理的层中设置以实现整个集群的策略。每一项都有一个只能收紧边界的环境变量覆盖，用于 CI 和测试。

> **已更改：** `minimum_version` 不再阻止启动。它现在是更新程序的软性防降级下限。若需要阻止旧版本启动的硬性下限，请使用 `required_minimum_version`。

```toml
[cli]
minimum_version = "0.2.109"          # updater won't downgrade below this
maximum_version = "0.2.180"          # updater won't install above this
required_minimum_version = "0.2.100" # refuse to start below this
required_maximum_version = "0.2.200" # refuse to start above this
```

- `minimum_version`（`CROK_MINIMUM_VERSION`）是软性的防降级下限。更新程序会跳过低于它的目标，并保持当前版本。它从不阻止启动。
- `maximum_version`（`CROK_MAXIMUM_VERSION`）是软性的上限。更新程序把它的目标限制在这个值以内，从不安装高于它的版本。
- `required_minimum_version`（`CROK_REQUIRED_MINIMUM_VERSION`）和 `required_maximum_version`（`CROK_REQUIRED_MAXIMUM_VERSION`）是硬性边界。如果正在运行的版本超出这个范围，CLI 会在启动时退出，并指示用户安装一个获批的版本。`crok update` 和 `crok --version` 仍然可用，这样超出范围的安装可以恢复。
- 边界在各配置层之间只会收紧地解析：下限取最高值，上限取最低值，所以受管理的边界无法被放宽，用户或环境变量的边界也无法取消受管理的硬性边界。无效的值会被忽略，这样错误的策略就不会阻止启动。
- 显式的 `crok update --version X` 允许高于上限，以便从版本过新的安装中恢复，而低于硬性下限则会被拒绝。

### 企业部署

一份用于企业场景的完整配置：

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

## pager.toml（外观配置）

位置：`~/.crok/pager.toml`。它控制 TUI 的外观和手感。更改在重启后生效。

### 终端

```toml
[terminal]
alt_screen = "auto"                   # fullscreen mode: "auto", "always", "never"
```

- `auto`（默认）：在终端支持时使用备用屏幕。
- `always`：始终使用备用屏幕。
- `never`：在终端的主滚动历史缓冲区中内联运行。

### 动画

```toml
[animation]
fps = 30                              # animation frame rate (ticks per second)
wave_rows = 32                        # rows per wave cycle for accent animation
```

### 提示词

```toml
[prompt]
collapse_unfocused = true             # collapse prompt when scrollback is focused
mouse_hover = true                    # show hover highlight on the prompt widget
show_prefix = true                    # show the prompt prefix character
```

紧凑模式不在这里持久化——请在运行时通过 `[ui] compact_mode` 或 `/compact-mode` 命令控制它。

### 滚动历史

```toml
[scrollback.layout]
outer_vpad = 1                        # vertical padding
outer_hpad_left = 2                   # left horizontal padding
outer_hpad_right = 2                  # right horizontal padding
block_pad_left = 2                    # padding inside block, left of content
block_pad_right = 2                   # padding inside block, right of content

[scrollback.scrollbar]
enabled = true                        # show scrollbar
gap_left = 0                          # gap between content and scrollbar
gap_right = 0                         # gap between scrollbar and screen edge

[scrollback.scroll]
margin = 0                            # minimum context lines above/below selection
min_page_fraction = 0                 # minimum scroll as % of viewport (0-100)
follow_indicator = "center"           # ▼/▲ scroll indicators: "center" or "none"
follow_auto_select = true             # auto-select latest entry in follow mode
follow_by_overscroll = true           # scrolling past bottom engages follow mode
anchor_on_fold = true                 # keep block position when folding
respect_manual_folds = true           # opt-in (default: false): keep manually folded blocks as-is during streaming/finish; expanding while following stops auto-scroll

[scrollback.display]
sticky_headers = true                 # pin user prompts as sticky headers
tab_width = 4                         # spaces per tab character
expandable_indicator = true           # show expand indicator on foldable entries
expandable_indicator_running = true   # show indicator on running entries
expandable_indicator_char = "›"       # character for the expand indicator (default: "›")
selection_buttons = false             # show copy/view buttons on selection
line_under_last_entry = false         # horizontal line below last entry
group_selection_split = true          # split selection box for expanded blocks
highlight_overlays_border = false     # highlight extends over selection box border
dim_accent = 0.5                      # dimming factor for collapsed accents (0.0-1.0)
```

`respect_manual_folds` 默认关闭。打开它之后，你手动折叠的块就会被固定：流式更新和结束事件（例如一个思考块结束）不会改动它的折叠状态，而在跟随模式正在追踪新内容时展开某个块，会停止自动滚动，让视图保持不动。可以通过 `Shift+G`、在最后一个条目上按 `j`、滚动越过底部或发送新的提示词来恢复跟随。`Shift+E` 会清除所有固定；`Ctrl+E` 会清除思考块上的固定。

### 块配置

```toml
[scrollback.blocks.edit]
indent = true                         # indent diff content
vpad = false                          # vertical padding
# expanded_by_default = true          # Unset follows Collapsed edit blocks. When that setting is on,
                                      # edits start collapsed even if this line is true.
dual_line_numbers = false             # two-column line numbers (old + new)
# line_summary = false                # show +N/-M in the collapsed header; unset follows the same flag
hunk_separator = "…"                  # separator between diff hunks (default: "…")

[scrollback.blocks.prompt]
vpad = true                           # vertical padding
show_prefix = true                    # show prompt prefix character
min_lines = 2                         # minimum content lines in sticky mode

[scrollback.blocks.thinking]
animate = true                        # animated accent while thinking
truncated_lines = 3                   # lines in truncated mode
```

### 插件

```toml
disable_plugins = false               # hide hooks/plugins UI entirely
```

---

## 环境变量

主要的几个。完整列表请参见 README。

### 身份验证

| 变量 | 说明 |
|----------|-------------|
| `XAI_API_KEY` | 来自 console.x.ai 的 API 密钥 |
| `CROK_AUTH_PROVIDER_COMMAND` | 外部身份验证程序的路径 |
| `CROK_AUTH_PROVIDER_LABEL` | TUI 登录界面上的显示名称 |
| `CROK_AUTH_TOKEN_TTL` | 令牌有效期（秒） |
| `CROK_AUTH_EARLY_INVALIDATION_SECS` | 在过期前多少秒刷新（默认：300） |
| `CROK_OIDC_ISSUER` | OIDC 颁发者 URL |
| `CROK_OIDC_CLIENT_ID` | OIDC 客户端 ID |

### 端点

| 变量 | 说明 |
|----------|-------------|
| `CROK_CLI_CHAT_PROXY_BASE_URL` | 覆盖 API 代理的基础 URL |

### 功能

| 变量 | 说明 |
|----------|-------------|
| `CROK_MEMORY` | 启用（`1`）或禁用（`0`）跨会话记忆 |
| `CROK_SUBAGENTS` | 启用（`1`）或禁用（`0`）子智能体 |
| `CROK_WORKFLOWS` | 启用（`1`）或禁用（`0`）后台工作流，并选择 `/goal` 的驱动方式（默认开启：由宿主拥有的工作流驱动；关闭：旧版 `update_goal`） |
| `CROK_WEB_FETCH` | 启用（`1`）或禁用（`0`）web_fetch 工具 |
| `CROK_WEB_FETCH_ALLOW_LOCAL` | 仅允许 `web_fetch` 访问显式的回环主机（`localhost` / `127.0.0.0/8` / `::1`）。与 `[toolset.web_fetch] allow_local` 相同。默认关闭；私有/元数据范围仍被阻止。 |
| `CROK_AGENT` | 自定义智能体定义的路径或名称 |
| `CROK_SANDBOX` | 沙盒配置（off、workspace、devbox、read-only、strict；或自定义配置名称） |
| `CROK_EXIT_TIMEOUT_SECS` | 请求退出后，如果清理卡住，强制结束进程之前等待的秒数（默认：20，`0` 表示禁用；5 秒后会进行硬性退出） |

### 日志

| 变量 | 说明 |
|----------|-------------|
| `CROK_LOG_FILE` | 把日志写入这个文件路径（原样用作路径） |
| `RUST_LOG` | 日志级别过滤器（例如 `debug`）；控制 `CROK_LOG_FILE` 日志和无头模式的 stderr 输出 |

### 路径

| 变量 | 说明 |
|----------|-------------|
| `CROK_HOME` | 覆盖配置目录（默认：`~/.crok`） |
| `CROK_RESPECT_GITIGNORE` | 强制开启（`1`）或关闭（`0`）gitignore 过滤；覆盖 `[tools] respect_gitignore` |

### 遥测

| 变量 | 说明 |
|----------|-------------|
| `CROK_TELEMETRY_ENABLED` | 启用/禁用遥测 |
| `CROK_TELEMETRY_TRACE_UPLOAD` | 启用/禁用会话跟踪上传 |
| `CROK_TELEMETRY_MIXPANEL_ENABLED` | 单独启用/禁用 Mixpanel |
| `CROK_EXTERNAL_OTEL` | 发送到你的收集器的外部 OTEL（参见 [24-monitoring-usage.md](24-monitoring-usage.md)） |
| `CROK_FEEDBACK_ENABLED` | 启用/禁用反馈系统 |
| `CROK_DEPLOYMENT_KEY` | 企业使用的管理 API 密钥 |

---

## 文件位置

| 路径 | 说明 |
|------|-------------|
| `~/.crok/config.toml` | 主配置文件 |
| `~/.crok/pager.toml` | TUI 外观配置 |
| `~/.crok/auth.json` | 身份验证凭据（自动管理） |
| `~/.crok/sessions/` | 持久化的会话（按工作目录组织） |
| `~/.crok/memory/` | 跨会话的记忆文件和索引 |
| `~/.crok/skills/` | 用户范围的技能定义 |
| `~/.crok/plugins/` | 用户范围的插件 |
| `~/.crok/agents/` | 用户范围的智能体定义 |
| `~/.crok/lsp.json` | LSP 服务器配置（用户范围） |
| `~/.crok/logs/` | 日志文件：`unified.jsonl`（用 `crok logs` 读取）和 MCP 服务器日志 |
| `.grok/config.toml` | 项目范围的 MCP 服务器、插件和权限规则 |
| `.grok/skills/` | 项目范围的技能定义 |
| `.grok/plugins/` | 项目范围的插件 |
| `.grok/agents/` | 项目范围的智能体定义 |
| `.grok/hooks/` | 项目范围的钩子 |
| `.grok/lsp.json` | LSP 服务器配置 |

### 读取日志

智能体、终端界面和 Crok Desktop 都会追加写入同一个文件 `~/.crok/logs/unified.jsonl`：每行一个 JSON 对象，通过丢弃较旧的一半，使其保持在 5 MB 以下。`crok logs` 会把它打印成时间线：

```bash
crok logs --errors                  # warnings and errors, newest last
crok logs -f                        # follow the log while you reproduce a problem
crok logs --session 01a0e1a1 -n 0   # everything logged for one session
crok logs --since 10m --src agent --grep acp.request_failed
crok logs --json | jq .ctx          # the stored lines, for your own tooling
```

`--level` 设置显示的最低严重级别（`error`、`warn`、`info`、`debug`），`--src` 选择写入方（`agent`、`tui`、`desktop`），`--path` 会打印文件所在的位置。

智能体失败的每个请求都会记录为 `acp.request_failed`，带有方法、错误代码以及错误的 `data`；当消息只是“Internal error”时，原因就在这个 `data` 里。智能体的警告和错误会连同引发它们的源码位置一起记录，位于 `ctx.target` 和 `ctx.at`。重复出现的来源每分钟限制为十条；下一条记录会以 `ctx.suppressed` 报告被丢弃了多少条。

### Crok 如何保存 `config.toml`

对 **`~/.crok/config.toml`** 的写入（`/settings`、`/vim-mode` 以及其他用户配置的保存）会跟随叶子符号链接。原子重命名会写入被指向的文件（你的 dotfiles 仓库中的文件）。链接仍然是链接。如果链接是悬空的，写入会把被指向的文件创建为普通文件。

对**项目** `.grok/config.toml` 的写入（MCP / 插件 / 权限的编辑）会用普通文件**替换**叶子符号链接。这样可以避免之后的保存顺着链接跑到仓库之外。

无法解析的用户 `config.toml` 不会被覆盖。请修复语法（或恢复备份）后再保存。

---

## 项目范围的配置

有些设置可以通过在仓库内的 `.grok/` 中放置文件来按项目设置：

| 文件 | 配置的内容 |
|------|--------------------|
| `.grok/config.toml` | MCP 服务器、插件、权限规则，以及 `[mcp] max_output_bytes` 工具结果上限（其他小节只从 `~/.crok/config.toml` 加载） |
| `.grok/skills/` | 项目专用的技能 |
| `.grok/hooks/` | 项目专用的生命周期钩子 |
| `.grok/agents/` | 项目专用的智能体定义 |
| `.grok/lsp.json` | LSP 服务器配置 |
| `.grok/sandbox.toml` | 自定义沙盒配置 |
| `AGENTS.md` | 项目说明（系统提示词） |

项目范围的 MCP 服务器会覆盖同名的全局服务器（完全替换，而不是合并）。

---

## LSP 服务器

语言服务器为被动诊断和可选的 `lsp` 工具提供支持（参见 [`lsp_tools`](#general-settings) 功能开关）。定义来自三个来源，并按服务器名称合并：

| 来源 | 位置 | 范围 |
|--------|----------|-------|
| 用户 | `~/.crok/lsp.json` | 所有项目 |
| 项目 | `.grok/lsp.json` | 当前仓库 |
| 插件 | 受信任插件的 `.lsp.json` 文件，或其 `plugin.json` 中内联的 `lspServers` 块 | 插件被启用的任何地方 |

当同一个服务器名称来自多个来源时，按优先级从高到低解析：

1. **项目** — `.grok/lsp.json`
2. **用户** — `~/.crok/lsp.json`
3. **插件** — 基于文件的 `.lsp.json`，然后是内联的 `lspServers`，按插件加载顺序

项目和用户的条目会替换同名的较低优先级条目。插件的条目只会添加本地文件尚未定义的名称的服务器，所以本地的 `lsp.json` 始终优先于插件。插件的 LSP 服务器只有在插件被信任之后才会加载（参见[插件](09-plugins.md)）。
