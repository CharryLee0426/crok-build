# 入门

Crok Build 是一款基于终端的 AI 编码助手，源自 Grok Build 的一个个人分支。它以 TUI（终端用户界面）的形式运行，能理解你的代码库、执行 shell 命令、编辑文件、搜索网页并管理任务。

你可以把它作为全屏 TUI 交互使用，也可以无头运行以用于脚本和 CI/CD，还可以通过 Agent Client Protocol (ACP) 将其集成到编辑器中。

---

## 安装

从已签名的 GitHub 发布版安装 Crok（macOS 上的 Crok Desktop `.dmg`，或独立的 `crok` 二进制压缩包），也可以从仓库检出的代码自行构建（Rust 工具链的要求见仓库 README）：

```bash
make deploy          # builds the release TUI and installs ~/.local/bin/crok
```

把 `~/.local/bin` 加入你的 `PATH`，然后验证安装：

```bash
crok --version
```

`crok upgrade` 会把这个分支的最新发布版从 GitHub 安装到现有安装之上：独立的 `crok` 装在它自己的路径，而当 Crok Desktop 里的是应用自带的副本时，则装在应用自己的包内（应用里的 **检查更新…** 做的是同一件事）。发布版必须满足已安装代码的签名要求，macOS 正是依据它来保留辅助功能、屏幕录制及其他权限，因此更新后这些权限不会丢失；不满足要求的版本会被拒绝，除非你加上 `--allow-new-signature`。检出目录中的源码构建不会被替换；请在那里拉取代码并再次运行 `make deploy`。grok 自己的 `crok update` 保持关闭，因为它会安装官方的 grok。在 macOS 上，Crok Desktop 自带一份 `crok`，并可以把它链接到 `/usr/local/bin`。

Crok 与官方的 `grok` 并存安装，并把状态保存在 `~/.crok`。如果想沿用现有 grok 的设置和会话，请在检出目录中运行一次 `make import-grok-config`。

要通过 Grove 获取仓库（macOS 上用 NFS，Linux 上用 FUSE），请启用
`crok clone`：在 Grove 配置中设置 `[clone] enabled = true`，或设置 `CROK_CLONE=1`，
或使用同时启用两者的便捷方式 `CROK_GROVE=1` / `~/.crok/config.toml` 中的 `[cli] grove = true`：

```bash
crok clone <url> [dir]
```

默认是所选分支的深度为 1 的检出。传入 `--full-history`
可获得完整克隆。克隆的启用与会话 / `-w` 的 Grove
工作树相互独立（上述便捷方式会同时打开两者；更具体的开关优先）。
参见 [crok clone](27-grok-clone.md) 和
[配置参考](26-config-reference.md)。

---

## 首次启动

运行以下命令启动 Crok：

```bash
crok
```

首次启动且没有提供商凭据时，Crok 会询问要登录哪个提供商：OpenAI Codex（ChatGPT 订阅）、OpenRouter、DeepSeek、GLM Coding Plan、Claude API 或 Meta Model API。你也可以提前登录：

```bash
crok login openai-codex
crok login openrouter
crok login deepseek      # asks for an API key
crok login anthropic     # Claude API; asks for an API key
crok login meta          # Meta Model API; asks for an API key
crok login glm           # GLM Coding Plan from z.ai; glm-cn for bigmodel.cn
```

提供商凭据存储在 `~/.crok/provider-auth/` 中，并在各会话间保持有效；Codex 令牌会自动刷新。对于 CI/CD 或没有浏览器的环境，请改为设置 `OPENROUTER_API_KEY`：

```bash
export OPENROUTER_API_KEY="sk-or-..."
crok
```

不支持 xAI 账号；请通过 OpenRouter 使用 Grok 模型（例如 `openrouter/x-ai/grok-4`）。详情参见[身份验证](02-authentication.md)。

---

## 基本交互

完成身份验证后，Crok 会呈现一个全屏 TUI，包含两个主要区域：

- **滚动区** -- 对话历史，显示你的提示词、Crok 的回复、工具调用、文件编辑等。
- **提示框** -- 位于底部的输入区，你在这里输入消息。

输入消息并按 `Enter` 发送。Crok 会按需读取文件、运行命令和编辑代码。每次工具运行都会实时流式显示在滚动区中。

按 `Tab` 在提示框和滚动区之间切换焦点。一轮对话运行期间，当输入框为空时，`Ctrl+C` 会取消该轮——如果有草稿，第一次按下只会清空草稿。`Esc` 从不取消一轮对话；对话进行中按它只会提示改用 `Ctrl+C`。空闲时，在 800ms 内连按两次 `Esc` 可清空非空的提示框，或者（提示框为空且已有对话消息时）打开回退——参见[键盘快捷键](03-keyboard-shortcuts.md#escape)。焦点在滚动区时，用方向键选择条目并折叠或展开它们。若想改用 `j`/`k` 导航、用 `h`/`l` 折叠，请启用 Vim 模式。

### 文件引用

在提示词中使用 `@` 附加文件：

```
@src/main.rs              # Attach a file
@src/main.rs:10-50        # Attach lines 10-50
@src/                     # Browse a directory
```

`@` 运算符会打开模糊文件选择器。默认情况下它遵循 `.gitignore` 并隐藏点文件。加上 `!` 前缀可搜索隐藏文件：

```
@!.github                 # Search hidden files
@!.env                    # Attach a .env file
```

### 权限

默认情况下，Crok 会在执行 shell 命令或编辑文件之前请求权限。你可以逐项批准，也可以切换始终批准模式：

- 按 `Ctrl+O` 切换始终批准模式
- 启动时使用 `--yolo` 标志：`crok --yolo`
- 在提示框中输入 `/always-approve` 切换该模式

---

## 关键概念

### 会话

每次对话都是一个**会话**。会话会自动保存到 `~/.crok/sessions/`，之后可以恢复。每个会话都会记录完整的对话历史、工具调用、文件编辑和任务状态。

- 开始新会话：`Ctrl+N` 或 `/new`
- 恢复之前的会话：在 TUI 中用 `/resume`，或在命令行中用 `--resume <ID>`
- 继续最近一次会话：`crok -c`

### 滚动区

滚动区是主要的显示区域。它显示：

- **用户提示词** -- 你的消息，渲染为置顶标题
- **智能体消息** -- Crok 的回复，带完整的 Markdown 渲染和语法高亮
- **思考块** -- Crok 的推理过程（可折叠）
- **工具调用** -- 文件编辑（带内联差异）、命令执行、搜索结果等
- **任务列表** -- 跟踪进度的 TODO 项

用 `Left`/`Right` 方向键折叠或展开所选条目（Vim 模式下用 `h`/`l` 和 `e`）。在 Vim 模式下，按 `y` 复制其内容，按 `Y` 复制其元数据（例如运行的命令）。按 `Enter` 可在全屏查看器中打开它（任何模式下都适用）。

### 工具

Crok 内置的工具可用于：

| 工具 | 说明 |
|------|-------------|
| `read_file` / `search_replace` | 读取和编辑文件，精确到行的修改 |
| `grep` | 在整个代码库中进行正则搜索（由 ripgrep 提供支持） |
| `list_dir` | 列出目录内容 |
| `run_terminal_command` | 执行 shell 命令 |
| `web_search` / `web_fetch` | 搜索网页并获取 URL |
| `todo_write` | 创建和管理任务列表 |
| `spawn_subagent` | 启动并行的子智能体会话 |
| `memory_search` | 搜索跨会话记忆 |

可以通过 [MCP 服务器](05-configuration.md#mcp-servers)扩展工具，集成 GitHub、数据库等。

### 斜杠命令

在提示框中输入 `/` 即可访问命令。它们无需写完整的提示词就能快速执行操作：

```
/model openrouter/x-ai/grok-4     # Switch model
/compact                          # Compress conversation history
/always-approve                   # Toggle always-approve mode
/new                              # Start a new session
```

完整参考请见[斜杠命令](04-slash-commands.md)。

---

## 常用启动选项

```bash
# Launch the interactive TUI and submit an initial prompt as the first turn
crok "fix the failing auth test and run it"

# Initial prompt in a new git worktree. Use --worktree=<name> (with `=`) so the
# prompt isn't swallowed as the worktree name — `crok -w "refactor module X"`
# would treat "refactor module X" as the worktree label, not the prompt.
crok --worktree=feat "refactor module X"

# Base the worktree on a specific branch (e.g. main) instead of the current HEAD:
crok -w --ref main "implement feature from main"


# Start in a specific project directory
crok --cwd ~/projects/my-app

# Add project-specific rules
crok --rules "Always use TypeScript. Prefer functional components."

# Auto-approve all tool executions
crok --yolo

# Use a specific model
crok -m openrouter/x-ai/grok-4

# Resume a previous session
crok --resume <session-id>

# Continue the most recent session
crok -c

# Experimental scrollback-native render mode. Sticky: plain `crok` reopens in
# the mode last chosen via --minimal/--fullscreen (or /minimal//fullscreen).
crok --minimal

# Back to the standard fullscreen TUI (and make it sticky again)
crok --fullscreen

# Headless mode (for scripts)
crok -p "Explain this codebase"
```

---

## 无头模式

以非交互方式运行 Crok，用于脚本、CI/CD 和自动化：

```bash
crok -p "Your prompt here"
```

输出格式：

| 格式 | 标志 | 说明 |
|--------|------|-------------|
| `plain` | （默认） | 人类可读的文本 |
| `json` | `--output-format json` | 单个 JSON 对象，包含 `text`、`stopReason`、`sessionId` 和 `requestId` |
| `streaming-json` | `--output-format streaming-json` | 用于实时处理的 NDJSON 事件流 |

CI/CD 用法示例：

```bash
crok -p "Review changes for bugs" --output-format json --yolo | jq -r '.text'
```

---

## 项目规则 (AGENTS.md)

在仓库中创建 `AGENTS.md` 文件，即可添加针对项目的指令。Crok 会读取这些文件，并在对话开头把其内容作为项目指令消息注入：

```
~/.crok/AGENTS.md           # Global rules (apply to all projects)
<repo-root>/AGENTS.md       # Repository-level rules
<cwd>/AGENTS.md             # Directory-level rules (highest priority)
```

更深层的文件优先。Crok 也会读取 `CLAUDE.md` 文件以保持兼容。

---

## 接下来读什么

| 文档 | 你将学到什么 |
|----------|-------------------|
| [身份验证](02-authentication.md) | OpenRouter 和 OpenAI Codex 登录，以及 Claude API、DeepSeek、Meta Model API 和 GLM Coding Plan 的密钥 |
| [键盘快捷键](03-keyboard-shortcuts.md) | 所有按键绑定的完整参考 |
| [斜杠命令](04-slash-commands.md) | 所有可用的 `/` 命令 |
| [配置](05-configuration.md) | config.toml、pager.toml、环境变量 |
