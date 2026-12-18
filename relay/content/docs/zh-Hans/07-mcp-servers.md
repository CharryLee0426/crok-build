# MCP 服务器

MCP（Model Context Protocol）服务器通过外部工具集成来扩展 Crok。它们让 Crok 可以与任何实现了 MCP 标准的服务交互。

---

## 什么是 MCP 服务器？

MCP 服务器是一个通过标准化协议向 Crok 暴露工具的进程。配置好 MCP 服务器后，它的工具会与 Crok 的内置工具一起提供给模型。模型可以在会话中发现并调用这些工具。

例如，GitHub MCP 服务器可能会暴露 `create_issue`、`list_pull_requests` 和 `search_code` 这样的工具。数据库服务器可能会暴露 `query`、`list_tables` 和 `describe_schema`。

协议细节见 [MCP 规范](https://modelcontextprotocol.io)。

---

## 配置

MCP 服务器在 `~/.crok/config.toml` 的 `[mcp_servers.<name>]` 小节中配置。

如需向团队分发 MCP 服务器，或限制用户可以运行哪些服务器（`requirements.toml` / `managed_config.toml` 中的 `allowedMcpServers` / `deniedMcpServers`，Claude 的 `managed-settings.json` 对外部定义的服务器仅作参考），请参阅插件指南中的[在组织内分发](09-plugins.md#distribute-across-an-organization)。

### stdio 传输（本地进程）

Crok 会启动一个本地进程，并通过 stdin/stdout 通信：

```toml
[mcp_servers.my-server]
command = "/path/to/server"           # Server executable
args = ["--flag", "value"]            # Command arguments
env = { API_KEY = "sk-..." }          # Environment variables
enabled = true                        # Enable or disable the server (default: true)
startup_timeout_sec = 30              # Server startup timeout, seconds (default: 30)
tool_timeout_sec = 6000               # Per-tool-call timeout fallback, seconds (default: 6000)
tool_timeouts = { slow_op = 120 }     # Per-tool timeout overrides, seconds
```

> **全局启动超时覆盖：**与其为每个服务器单独设置 `startup_timeout_sec`，
> 你也可以通过 `MCP_TIMEOUT` 环境变量（毫秒，与 Claude Code 兼容）或
> `CROK_MCP_STARTUP_TIMEOUT_SECS`（秒）更改所有服务器的默认值。单个服务器的
> `startup_timeout_sec` 仍然优先于这两者。首次启动时需要下载
> 软件包的冷启动 `npx`/`uvx` 服务器常常需要这样做；默认值是 30 秒。
>
> **MCP 工具结果大小上限：**较大的 MCP / `use_tool` 结果会被
> 内联截断（完整载荷会转存到会话的 `mcp/` 文件夹下）。默认值是
> **20_000 字节**。可通过以下方式覆盖：
>
> - 环境变量 `CROK_MAX_MCP_OUTPUT_BYTES` 或 `MAX_MCP_OUTPUT_BYTES`（字节；两者都设置时
>   Crok 原生的优先；沿用了 Claude 风格的名称，但我们按**字节**而不是 token 限制）
> - `config.toml`——用户级（`~/.crok/config.toml`）**或仓库级**
>   （当前目录到 git 根目录这条链上任意位置的 `.grok/config.toml`；最深的
>   那个文件生效，且仓库的值只有在该文件夹被信任后才适用）：
>
> ```toml
> [mcp]
> max_output_bytes = 40000
> ```
>
> 优先级：requirements.toml > 环境变量 > 仓库 `.grok/config.toml` >
> 用户/托管配置 > 默认值。仓库中的修改会通过配置热重载应用到该目录中
> 正在运行的会话。

### HTTP/SSE 传输（远程服务器）

对于可通过 HTTP 访问的远程 MCP 服务器：

```toml
[mcp_servers.remote-api]
url = "https://mcp.example.com/api"
headers = { "Authorization" = "Bearer token" }
```

MCP 数据平面请求（JSON-RPC 和 SSE）以及匿名访问探测都带有默认的
`User-Agent: grok-cli/<version>` 头，其中 `<version>` 是 Crok 二进制文件的
版本。OAuth 发现、客户端注册和令牌请求由
rmcp OAuth 客户端发出，保持其自身行为（没有默认的 `User-Agent`）。服务器 `headers`
中有效的 `User-Agent` 条目会覆盖默认值；无效的
`User-Agent` 配置值会在头部解析时被丢弃（并给出警告），因此这样的
服务器仍会收到默认值。例外：Figma MCP 服务器（服务器名为 `figma`、
旧版托管名称 `grok_com_figma`，或 `figma.com` 主机——均不区分大小写）
会发送不带版本的纯令牌 `grok-cli`，除非配置中提供了自己的
`User-Agent`。

### 带会话 ID 的 Streamable HTTP

```toml
[mcp_servers.my-streamable-server]
url = "https://mcp.example.com/api/mcp"
headers = { "x-mcp-session-id" = "{{session_id}}" }
```

---

## 命令行管理

无需编辑配置文件，即可在命令行中管理 MCP 服务器：

```bash
# List configured MCP servers
crok mcp list
crok mcp list --json          # Machine-readable output

# Add a stdio server. Everything after -- is the server command, so flags
# like -y reach the server instead of being parsed by crok.
crok mcp add filesystem -- npx -y @modelcontextprotocol/server-filesystem /path/to/dir

# Add a stdio server with environment variables (-e is repeatable)
crok mcp add postgres -e DATABASE_URL=postgres://localhost/mydb -- npx -y @modelcontextprotocol/server-postgres

# Add a remote HTTP server
crok mcp add --transport http sentry https://mcp.sentry.dev/mcp

# Add a remote server with an authentication header (--header is repeatable)
crok mcp add --transport http api https://mcp.example.com/mcp --header "Authorization: Bearer YOUR_TOKEN"

# Add a remote SSE server
crok mcp add --transport sse linear https://mcp.linear.app/sse

# Remove a server
crok mcp remove github

# Enable or disable a local/TOML (or compat-sourced) server
crok mcp enable github
crok mcp disable github

# Diagnose a server's configuration and connectivity
crok mcp doctor               # Check every configured server
crok mcp doctor github        # Check one server
crok mcp doctor --json        # Machine-readable output
```

传输方式默认为 `stdio`；对于远程服务器，请传入 `--transport http` 或 `--transport sse`。

默认情况下，`crok mcp add` 写入 `~/.crok/config.toml`（`--scope user`）。使用 `--scope project` 则改为写入当前目录下的 `.grok/config.toml`，该文件可以提交并与团队共享（见[项目级 MCP 服务器](#project-scoped-mcp-servers)）。请求头和环境变量的值会原样保存，所以请把密钥写成 `${VAR}` 引用，而不要直接粘贴到会提交的项目配置中（见[配置示例](#example-configurations)）。`crok mcp list` 会列出两个作用域的服务器，项目级的标记为 `(project)`，已禁用的标记为 `(disabled)`。

`crok mcp remove` 会在两个作用域中查找，移除服务器后以 0 退出。如果找不到该名称，或者该名称同时在用户和项目作用域中定义，则以 1 退出——请传入 `--scope` 指明要移除哪一个。

`crok mcp enable` / `disable` 会把个人的开/关状态持久化到用户的 `~/.crok/config.toml`（`disabled_mcp_servers`，以及该条目存在时的 `[mcp_servers.<name>].enabled`）。适用范围：

- **已知名称：**用户/项目的 Crok TOML、已在禁用列表中的名称、兼容来源（`.mcp.json`、Claude、Cursor），以及**插件**的 MCP 服务器（与 doctor/`/mcps` 的发现方式相同）。
- **仅限启用：**如果离当前目录最近的项目定义带有固定的 `enabled = false`，只会清除这一个键（保留注释）；禁用从不改写项目配置。
- **与 `/mcps` 并不完全一致：**网关连接器（`managed_gateway:…`，保存在 `disabled_mcp_tools.__managed_gateway_connectors` 下）在 TUI 中仍然只能在 Space 中操作。具有幂等性；未知名称以 1 退出。

相对早期版本的不兼容变更：`--env` 现在每个参数只接受一个 `KEY=value`（使用 `-e A=1 -e B=2`，而不是 `--env A=1 B=2`），并且服务器名称只能包含字母、数字、连字符和下划线。

---

## 项目级 MCP 服务器

在仓库中放置一个 `.grok/config.toml`，就可以按项目配置 MCP 服务器：

```
my-project/
  .grok/
    config.toml
  src/
  ...
```

```toml
# .grok/config.toml
[mcp_servers.linear]
url = "https://mcp.linear.app/mcp"
enabled = true
```

当服务器暴露原生的 HTTP/SSE 端点时，优先使用 `url` 形式，而不是用 `npx mcp-remote <url>` 这样的 stdio 代理包装它。Crok 直接处理 HTTP/SSE 和 OAuth，所以原生形式可以避免每个会话多出一个子进程。它还会向提供方注册 Crok 自己的 OAuth 客户端。

Crok 会从当前目录向上走到 git 仓库根目录，在每一层加载 `.grok/config.toml`：

| 位置 | 作用域 | 优先级 |
|----------|-------|----------|
| `~/.crok/config.toml` | 所有项目 | 最低 |
| `<repo-root>/.grok/config.toml` | 此仓库 | 中 |
| `<cwd>/.grok/config.toml` | 当前目录 | 最高 |

如果项目定义了与全局服务器同名的服务器，项目版本会完全取代它（字段不会合并）。

项目级文件只提供 `[mcp_servers]`、`[plugins]` 和 `[permission]` 条目。Crok 读取大多数其他配置小节时只看 `~/.crok/config.toml`。

---

## 工具命名

MCP 工具会加上服务器名作为命名空间，以避免冲突。目录键是 `server__tool`（两个下划线）：

- 服务器 `filesystem` 的工具 `read_file` 变成 `filesystem__read_file`
- 服务器 `github` 的工具 `create_issue` 变成 `github__create_issue`
- 工具部分可以以数字开头：服务器 `auth` 的工具 `2fa_enable` 变成 `auth__2fa_enable`

### Crok 接纳什么

当以下条件全部满足时，Crok 会把列出的工具接纳进会话目录（`xai-grok-mcp` 的 `qualify_mcp_tool_name`）：

| 部分 | 规则 |
| --- | --- |
| 服务器名 | 以字母或下划线开头。之后只能是 ASCII 字母、数字、下划线和连字符。 |
| 工具名 | 非空。只能是 ASCII 字母、数字、下划线和连字符。可以以数字开头。 |
| 分隔符 | 恰好一个 `__`。含有第二个 `__` 或含有 `___` 的名称会被跳过。 |
| 目录键 | `server` + `__` + `tool` 最多 **256** 个字符。 |

被拒绝的工具会被跳过。日志行是 `Skipping MCP tool` 加上原因。该服务器的其余工具仍会加载。

**64 个字符**的上限是提供方对**函数名**的限制。它适用于元工具 `search_tool` 和 `use_tool` 本身，**不**适用于目录键。长度超过 64 个字符的 `server__tool` 名称会保留在目录中。模型仍然通过 `use_tool` 以完整名称调用它。Crok 以前会在 64 个字符处丢弃这些工具，现在不会了。

`[mcp_servers.<name>]` / `crok mcp add` 中的服务器名就是目录前缀。以数字开头的名称是合法的 TOML 键，但目录准入仍会拒绝它（`InvalidServerName`）。请重命名服务器，让它以字母或下划线开头。

以 `_` 结尾的服务器名会使 `server__tool` 含有 `___`。准入会跳过这个键（`InvalidOrAmbiguousQualifiedName`）。

`search_tool` / `use_tool` 接受限定后的目录键，而不是原始的 MCP 工具名。例如：`github__create_issue`，而不是 `create_issue`。

---

## 运行时切换服务器

你可以在不重启 Crok 的情况下启用或禁用 MCP 服务器（TUI 的 `/mcps` 或命令行——见[命令行管理](#cli-management)）。

### /mcps 弹窗

在 TUI 中打开 MCP 服务器弹窗：

- 以斜杠命令运行 `/mcps`
- 或者按 `Ctrl+L`（非 VS Code 系列）并导航到 MCP 服务器标签页；在 VS Code 系列中使用 `/plugins` 或 `/mcp` 并打开 MCP 服务器标签页

在弹窗中你可以：

- 查看每个服务器的来源、启用状态和工具数量
- 用 `Space` 启用或禁用服务器
- 展开服务器以查看它提供的工具
- 编辑 `config.toml` 之后，按 `r` 刷新列表
- 按 `i` 对 OAuth 服务器进行身份验证
- 按 `a` 添加服务器，或按 `x` 移除本地服务器（弹窗会要求确认；按小写 `y` 移除，按其他任意键取消）

### 工具发现

模型有两个用于处理 MCP 服务器的内置工具：

- `search_tool`——在所有已启用的 MCP 服务器中发现可用的集成工具。用它按名称或描述查找工具。
- `use_tool`——调用通过 `search_tool` 发现的集成工具。需要指定完全限定的工具名（例如 `github__create_issue`）。

---

## 基于文件的 MCP 参数

在 Rust shell 的本地文件系统上（Linux、macOS 和 Windows），`use_tool` 只接受以下一种形式：

| 形式 | 调用 | 文件内容 |
|------|------|---------------|
| 内联 | `{"tool_name":"example__update_page","tool_input":{"body":"Hello"}}` | 无 |
| 参数文件 | `{"tool_name":"example__update_page","tool_input_file":"/tmp/mcp-arguments.json"}` | 完整的远程对象，例如 `{"body":"Hello"}`；它不能覆盖目标。 |
| 调用文件 | `{"file":"/tmp/mcp-call.json"}` | 规范形式的 `{"tool_name":"example__update_page","tool_input":{"body":"Hello"}}`。 |

对于大型文档，或要求字符串内嵌 JSON 的服务器，请使用序列化器：

```python
import json
from pathlib import Path

body = Path("/tmp/page.html").read_text(encoding="utf-8")
arguments = {"input": json.dumps({"page_id": "123", "body": body})}
Path("/tmp/mcp-arguments.json").write_text(json.dumps(arguments), encoding="utf-8")
Path("/tmp/mcp-call.json").write_text(
    json.dumps({"tool_name": "example__update_page", "tool_input": arguments}),
    encoding="utf-8",
)
```

嵌套的 JSON 字符串不会被再次解码；远程的 `file` 和 `tool_input_file` 键仍是服务器数据。不要混用多种形式、委托给另一个文件，或指定原生工具。即使包装参数被重命名，磁盘上的调用键仍保持规范形式。

来源必须是完整的、常规的 UTF-8 JSON 对象，最大 **8 MiB**。格式错误或带尾随内容的 JSON、重复的信封键、缺失的字段、空路径以及非对象的调用参数都会被拒绝。每个准备好的批次允许 **16 MiB** 的来源输入和 **32 MiB** 的序列化有效调用（包括钩子改写）。文件操作有 **10 秒**的期限，不含等待权限的时间。这些限制不会改变普通的读取窗口，不保证远程接受，也不会打断内核 I/O。

读取授权以及路径、记忆、符号链接和显式选择纳入的被忽略文件的限制，在加载之前就会生效；传输层的读取不满足先读后编辑的要求。随后目标钩子会看到加载后的参数，单独的 MCP 批准会显示解析后的目标和来源。钩子可以改写参数，但不能重新指定目标或加载另一个文件。身份验证重试会复用已批准的快照，即使文件发生了变化。历史记录保留编写时的引用；受限的钩子/批准看到的是有效参数。服务器的回显和钩子添加的上下文保持不变。

ACP 客户端文件系统目前还不支持有界获取，并且在没有智能体本地回退时会拒绝文件模式。基于文件的调用只通过 Rust shell 的 `use_tool` 支持；其他嵌入宿主会拒绝未解析的文件输入，直接的 MCP API 保持不变。

---

## 兼容性

为了兼容，Crok 会从多个来源加载 MCP 服务器配置：

| 来源 | 格式 | 位置 | 可配置 |
|--------|--------|----------|-------------|
| `config.toml` | Crok 原生配置 | `~/.crok/config.toml`、`.grok/config.toml` | 始终开启 |
| `.claude.json` | Claude Code 格式 | `~/.claude.json` | `[compat.claude] mcps` |
| `.cursor/mcp.json` | Cursor 格式 | `~/.cursor/mcp.json`、`<project>/.cursor/mcp.json` | `[compat.cursor] mcps` |
| `.mcp.json` | MCP 标准格式 | 项目根目录（从当前目录到 git 根目录） | 除非你已导入或关闭了 Claude 导入提示（已设置导入标记），否则会加载 |

所有来源按优先级顺序合并：config.toml > Claude > Cursor > `.mcp.json`。名称冲突时，优先级更高的来源中的服务器优先。

默认会扫描 Claude 和 Cursor 的 MCP 来源。要关闭对某个厂商的扫描，请在 `~/.crok/config.toml` 中设置 `[compat.<vendor>] mcps = false`，或使用相应的环境变量（`CROK_CURSOR_MCPS_ENABLED`、`CROK_CLAUDE_MCPS_ENABLED`）。详情见[配置](05-configuration.md#harness-compatibility)。使用 `crok inspect` 可以查看加载了哪些 MCP 服务器及其厂商来源（`[cursor]`、`[claude]`）。

---

## MCP OAuth

对于需要 OAuth 身份验证的 MCP 服务器，Crok 会自动处理凭据流程。当 MCP 服务器请求 OAuth 凭据时，Crok 会打开基于浏览器的授权流程，并保存得到的令牌以备后用。

---

## 配置示例

托管的 MCP 服务器使用 `url` 形式，本地 stdio 工具使用 `command` / `args` 形式。

### 原生 HTTP（托管服务）

基于 OAuth 的 MCP 服务器必须先经过身份验证才能使用。Crok 把得到的令牌以本地明文形式保存在 `~/.crok/mcp_credentials.json` 下，文件权限仅限所有者（Unix 上为 `0600`）。建议在主机上使用全盘加密。编辑 `config.toml` 之后，在 `/mcps` 弹窗中按 `r` 刷新服务器列表。

```toml
[mcp_servers.linear]
url = "https://mcp.linear.app/mcp"
enabled = true

[mcp_servers.sentry]
url = "https://mcp.sentry.dev/mcp"
enabled = true

[mcp_servers.mixpanel]
url = "https://mcp.mixpanel.com/mcp"
enabled = true
```

对于使用静态 bearer 令牌而不是 OAuth 进行身份验证的内部或自托管服务器，请显式设置 `Authorization` 头：

```toml
[mcp_servers.internal-tools]
url = "https://mcp.internal.example.com/mcp"
enabled = true

[mcp_servers.internal-tools.headers]
Authorization = "Bearer <token>"
```

为避免把密钥放进配置文件，可以用 `${VAR}`（或 `${VAR:-default}`）引用环境变量。Crok 会在加载时展开 `[mcp_servers.*]` 中的字符串字段——`url`、`command`、`args`，以及 `env` 和 `headers` 中的值：

```toml
[mcp_servers.internal-tools]
url = "https://mcp.internal.example.com/mcp"
enabled = true
headers = { "Authorization" = "Bearer ${INTERNAL_MCP_TOKEN}" }
```

当另一个进程（凭据助手、边车或定时任务）把短期令牌保存在文件中时，可以让 `bearer_token_file` 指向它。Crok 在每次向该服务器发请求时都会读取该文件，并发送 `Authorization: Bearer <contents>`（去掉首尾空白），所以轮换后的令牌会在下一次请求时生效，无需重启 Crok 或重新连接服务器：

```toml
[mcp_servers.internal-tools]
url = "https://mcp.internal.example.com/mcp"
bearer_token_file = "~/.config/internal-tools/token"
```

路径必须是绝对路径或以 `~/` 开头，并且可以引用 `${VAR}`；其他任何路径都会使该服务器报错失败。`bearer_token_file` 适用于 HTTP 和 SSE 服务器，并会取代 `Authorization` 头或 `bearer_token_env_var`。使用令牌文件的服务器会跳过 OAuth 发现。当文件缺失、为空、大于 16 KiB、不是 UTF-8，或包含 HTTP 头中不允许的字符时，请求会失败，并给出指明该路径的错误。

请以原子方式替换令牌文件：把新令牌写入同一目录中的临时文件，然后用重命名覆盖旧文件。就地截断并重写文件的写入方式可能与请求发生竞争，导致请求失败或发送出不完整的令牌。

### 本地 stdio

对必须在本地运行的工具（文件系统访问、本地数据库、内部服务器）使用 stdio。

```toml
# Filesystem access scoped to a directory
[mcp_servers.filesystem]
command = "npx"
args = ["-y", "@modelcontextprotocol/server-filesystem", "/path/to/allowed/directory"]

# Local Postgres
[mcp_servers.postgres]
command = "npx"
args = ["-y", "@modelcontextprotocol/server-postgres", "postgresql://user:pass@localhost/db"]

# Custom server with a longer startup timeout and tuned per-tool timeouts
[mcp_servers.my-tools]
command = "/usr/local/bin/my-mcp-server"
args = ["--config", "/etc/my-mcp.json"]
startup_timeout_sec = 30
tool_timeout_sec = 120
tool_timeouts = { slow_analysis = 300, quick_lookup = 10 }
```

在 Windows 上，npm 会把 `npx`、`npm`、`pnpm` 和 `yarn` 这样的启动器安装为 `.cmd` 批处理垫片（不存在 `npx.exe`）。Crok 在启动前会把 `npx` 这样的裸 `command` 解析为 `PATH` 上真正的启动器路径（遵循 `PATHEXT`），所以无需手动用 `cmd /c` 包装它们。以绝对路径给出或包含路径分隔符的 `command` 会按原样使用。

---

## 可用的 MCP 服务器

下面是可以用上述 `url` 或 `command` 形式配置的部分 MCP 服务器。使用前请向各提供方确认当前的端点或软件包名称：

| 服务器 | 传输 | 端点 / 软件包 |
|--------|-----------|--------------------|
| Linear | HTTP（OAuth） | `https://mcp.linear.app/mcp` |
| Sentry | HTTP（OAuth） | `https://mcp.sentry.dev/mcp` |
| Mixpanel | HTTP（OAuth） | `https://mcp.mixpanel.com/mcp` |
| Filesystem | stdio | `@modelcontextprotocol/server-filesystem` |
| Git | stdio | `@modelcontextprotocol/server-git` |
| GitHub | stdio | `@modelcontextprotocol/server-github` |
| GitLab | stdio | `@modelcontextprotocol/server-gitlab` |
| PostgreSQL | stdio | `@modelcontextprotocol/server-postgres` |
| SQLite | stdio | `@modelcontextprotocol/server-sqlite` |
| Puppeteer | stdio | `@modelcontextprotocol/server-puppeteer` |

完整的社区服务器列表见 [MCP 服务器注册表](https://github.com/modelcontextprotocol/servers)，协议细节见 [MCP 规范](https://modelcontextprotocol.io)。

---

## 子智能体与 MCP

当同一个服务器名同时出现在 `config.toml` / `.mcp.json` 和当前智能体的 `mcpServers` 前置元数据中时，**以 agent.md 为准**（包括 HTTP 头）。该覆盖层会在配置热重载、插件重载和智能体切换时重新应用，因此磁盘重新生成不会恢复 toml 中的头。切换智能体只会用新智能体的设置替换覆盖层：新智能体省略的服务器会被丢弃，没有 `mcpServers` 的智能体会清除之前的覆盖层。

子智能体默认继承父会话已连接的 MCP 服务器，包括来自插件的智能体。使用智能体前置元数据 `mcpInheritance` 可以限制这个集合（`all`、`none`、`named` 或 `except`）。详情见[子智能体——MCP 继承](16-subagents.md#mcp-inheritance)。

如果子智能体列出了 `search_tool` / `use_tool` 但返回空目录，请检查：

1. 父会话确实连接了该服务器（见 Extensions / `crok inspect`）
2. 智能体的 `mcpInheritance` 不是 `none`，也不是排除该服务器的过滤条件
3. 插件智能体不能在前置元数据中声明自己的 `mcpServers`——它们只能看到父会话已连接的服务器

---

## 故障排查

### 服务器无法启动

```bash
# Test the server command manually
npx -y @modelcontextprotocol/server-filesystem /path

# Increase startup timeout
# In config.toml:
[mcp_servers.filesystem]
startup_timeout_sec = 30
```

对于 stdio 服务器，Crok 会把进程的标准错误捕获到 `~/.crok/logs/mcp/<server>.stderr.log`，每次启动时截断。当服务器启动了但握手失败时，请查看这个文件：

```bash
tail -f ~/.crok/logs/mcp/filesystem.stderr.log
```

### 被组织策略阻止

如果原生 TOML 策略或 Claude 的 `managed-settings.json` 设置了 `deniedMcpServers`、非空的 `allowedMcpServers` 或 `allowManagedMcpServersOnly`，Crok 会在合并时丢弃不匹配的服务器，并记录 `MCP server blocked by managed settings policy`。Crok 原生的层级约束所有服务器；Claude 文件只约束外部定义的服务器。`crok inspect` 会显示这些列表、锁定范围以及每个保留下来的服务器。详情和示例：[限制可以运行哪些 MCP 服务器](09-plugins.md#restrict-which-mcp-servers-can-run)。

### 列出的工具始终不出现

服务器已启动，`tools/list` 也返回了该工具，但 `/mcps` 和 `search_tool` 中没有它。

1. 在 `CROK_LOG_FILE` / `--debug` 中查找 `Skipping MCP tool`。原因会指明未通过的规则（无效的服务器名、无效的工具名、有歧义的 `__`，或目录键超过 256 个字符）。
2. 确认服务器配置键以字母或下划线开头。以数字开头的键永远进不了目录。以 `_` 结尾的键会因含有歧义的 `___` 名称而被跳过。
3. 确认工具名只使用 `[A-Za-z0-9_-]`。原始 MCP 名称中的点和冒号会被跳过。
4. 不要把 `server__tool` 键缩短到 64 个字符。目录键最多可以有 256 个。64 个字符的上限只针对作为函数名的 `search_tool` / `use_tool`。见[工具命名](#tool-naming)。

这与**第一条**提示词时工具缺失是两回事，后者是因为握手仍在进行。请在服务器就绪后发送第二条提示词，或运行 `crok mcp doctor`。

### 查看服务器状态

使用 `crok inspect` 可以查看所有已加载的 MCP 服务器及其来源：

```bash
crok inspect          # Human-readable
crok inspect --json   # Machine-readable
```

### 调试日志

```bash
RUST_LOG=debug CROK_LOG_FILE=/tmp/crok.log crok
tail -f /tmp/crok.log
```

查找包含 `mcp` 的日志条目，以追踪服务器启动、工具发现和工具调用的执行。
