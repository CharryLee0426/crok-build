# 插件

插件把技能、斜杠命令、智能体、钩子和 MCP 服务器打包成一个可安装的单元。你从市场获取插件，安装想要的那些，Crok 就会加载它们所添加的内容。要构建并分享你自己的插件，请参见[创建你自己的市场](#create-your-own-marketplace)。

---

## 市场如何运作

市场是由某人发布并分享的插件目录。使用它需要两步，就像添加一个应用商店：添加市场之后你可以浏览其中的插件，然后再选择安装哪些。

1. **添加市场**，让 Crok 能显示它提供的内容。此时还不会安装任何东西。
2. **安装你想要的插件**，一次一个。

插件在你安装并启用之前一直保持关闭，而且在你[信任](#trust-and-security)它之前，插件的钩子和 MCP 服务器也保持未激活。

---

## 添加市场

市场来源可以是 GitHub 仓库、任何主机上的 git URL，或者本地文件夹。通过命令行添加：

```bash
crok plugin marketplace add my-org/team-plugins                  # GitHub shorthand (owner/repo)
crok plugin marketplace add https://gitlab.com/acme/plugins.git  # any git host, include https:// and .git
crok plugin marketplace add ./my-marketplace                     # a local folder
```

使用 `crok plugin marketplace list`、`crok plugin marketplace update [<name>]` 和 `crok plugin marketplace remove <url>` 来列出、刷新和移除来源。

你也可以在配置中声明来源，让它们始终存在。

### 在 config.toml 中

每个来源都需要一个 `name`，以及一个 `git` URL（可带可选的 `branch`）或者一个本地 `path`：

```toml
[[marketplace.sources]]
name = "My Team Plugins"
git = "https://github.com/my-org/plugins.git"

[[marketplace.sources]]
name = "Local Dev"
path = "~/dev/my-plugins"
```

### 在 settings.json 中

在 `extraKnownMarketplaces` 下添加来源，以名称为键。每个条目的 `source` 是 `git`（带 `url`）、`github`（带 `repo`）或 `local`（带 `path`）之一：

```json
{
  "extraKnownMarketplaces": {
    "my-marketplace": {
      "source": { "source": "git", "url": "git@github.com:my-org/plugins.git" }
    }
  }
}
```

把这个文件放在 `~/.crok/settings.json` 或 `~/.claude/settings.json`。

---

## 安装并使用插件

添加市场之后，按名称安装插件。你也可以直接从仓库或本地路径安装：

```bash
crok plugin install deploy-tools --trust
```

安装的来源接受多种形式：

- `owner/repo`（GitHub 简写）、`owner/repo@v1.0`（一个引用）、`owner/repo@<commit-sha>`（精确的提交，获取后会验证），或 `owner/repo#subdir`
- 完整的 git URL（`https://github.com/user/repo.git`）或 SSH（`git@github.com:user/repo.git`）
- 本地路径（`./local-dir` 或 `/absolute/path`）

不带 `--trust` 运行 `crok plugin install <source>` 时，Crok 会显示来源，警告安装会激活该插件的钩子、MCP 服务器和技能，然后停止。添加 `--trust` 才会继续。请只安装来自你信任的来源的插件（参见[信任与安全](#trust-and-security)）。

插件的技能会出现在斜杠菜单中。当某个技能名称有歧义时，Crok 会显示以插件名称为前缀的限定形式，例如 `/deploy-tools:release`。要加载新安装的插件，请在“插件”标签页中按 `r`，或开始一个新会话。

---

## 管理插件

### 通过命令行

```bash
crok plugin list [--json] [--available]   # installed plugins (--available requires --json)
crok plugin uninstall <name> [--confirm] [--keep-data]   # aliases: rm, remove
crok plugin update [<name>]               # omit the name to update every plugin
crok plugin enable <name>
crok plugin disable <name>
crok plugin details <name>                # show the plugin's component inventory
```

### 在终端界面中

用 `Ctrl+L`（VS Code 系列之外）或 `/plugins`（任何终端均可，在 VS Code 系列中必须使用它）打开插件模态框。它有六个标签页：**钩子**、**插件**、**市场**、**技能**、**工作流**和 **MCP 服务器**；用 `Tab` / `Shift+Tab` 切换。`/hooks`、`/marketplace`、`/skills`、`/workflows` 和 `/mcps` 命令会在对应的标签页打开该模态框。

在**插件**标签页中，按 `Enter` 展开某个插件，可以看到它的名称、版本、范围（`cli`、`project`、`user`、`custom path`，或市场来源名称）、技能、智能体、钩子、MCP 服务器（插件未被信任时显示为 `blocked`）、描述和路径。然后：

| 按键 | 操作 |
|-----|--------|
| `r` | 重新加载所有插件 |
| `a` | 从 `owner/repo`、URL 或本地路径添加插件 |
| `Space` | 启用或禁用所选插件 |
| `x` | 卸载所选插件 |
| `f` | 按状态过滤（全部、已启用或已禁用） |
| `/` | 按名称搜索 |

在**市场**标签页中，可以浏览你的来源并从中安装：

| 按键 | 操作 |
|-----|--------|
| `i` | 安装所选插件 |
| `d` | 卸载所选插件 |
| `a` | 添加市场来源 |
| `x` | 移除所选来源及其插件 |
| `r` | 刷新来源 |
| `u` | 更新所选插件 |

只有发布了 [`plugin-index.json`](#add-a-catalog-optional) 目录的市场，才会在市场标签页中显示组件摘要。破坏性操作会要求确认：按小写的 `y` 确认，按任何其他键（包括 `Esc`）取消。

在**工作流**标签页中（直接用 `/workflows` 打开，或从上述命令用 `Tab` 切换过去），可以浏览 Crok 发现的已保存工作流：内置的、项目的 `.grok/workflows/`，以及用户的 `~/.crok/workflows/`。每一行显示工作流的名称、来源和描述；按 `Enter` 展开它的路径和使用时机说明，按 `r` 重新加载列表，按 `/` 搜索。这些行仅供浏览——请用 `/workflow <name>` 或它自己的斜杠命令来运行。

### 在配置中开启或关闭插件

在 `~/.crok/config.toml` 中设置：

```toml
[plugins]
paths = ["~/my-plugins/custom-tools"]        # extra plugin directories
disabled = ["user/a1b2c3d4/noisy-plugin"]    # names or IDs to skip
enabled = ["project/9f8e7d6c/team-tools"]    # names or IDs to force on
```

插件默认是关闭的，因此把某个插件列入 `enabled` 即可开启它，列入 `disabled` 则会发现它但跳过加载。每个条目是一个普通的插件名称（来自 `crok plugin list`）或一个完整的 ID（`<scope>/<hash>/<name>`）。

要彻底隐藏插件和钩子界面，请在 `~/.crok/pager.toml` 中设置 `disable_plugins = true`。

---

## 信任与安全

插件以你的权限运行，所以请像对待你安装的任何软件一样对待它们：只添加来自你信任的来源的市场并安装插件。

已启用的插件需要获得信任，才能加载技能、命令、钩子、MCP 服务器和 LSP 服务器。未受信任的插件智能体仍然会列出，但只包含 frontmatter。Crok 会自动信任 `~/.crok/plugins/` 中的插件；`.grok/plugins/` 中的项目插件需要信任。安装时使用 `--trust` 即可授予信任：

```bash
crok plugin install <source> --trust
```

受信任的插件的 `.mcp.json` 服务器会像其他 MCP 配置一样附加到会话，子智能体会继承它们。插件智能体（`plugin-name:agent-name`）默认使用父会话的 MCP 服务器，与 `~/.crok/agents/` 下的用户智能体相同；可以用 `mcpInheritance` frontmatter 限制这一点（参见[子智能体](16-subagents.md#mcp-inheritance)）。出于安全考虑，插件智能体的 frontmatter 不能声明 `mcpServers` 或钩子，也不能设置 `permissionMode: bypassPermissions`。

---

## 创建你自己的市场

市场是一个 git 仓库（或本地文件夹），其中列出一组插件。添加市场就像添加应用商店：让人们可以浏览你的插件，并自己选择安装哪些。发布你自己的市场，是团队或组织在同一个地方分享其技能、命令、智能体、钩子和 MCP 服务器的方式。

你需要三样东西：一个 git 仓库、每个插件一个文件夹，以及一个列出它们的索引文件。

### 设置仓库

1. **创建一个 git 仓库。** 私有仓库也可以；访问使用每个人自己的 git 凭据。
2. **把每个插件作为一个文件夹添加。** 插件文件夹可以包含 `skills/`、`commands/`、`agents/`、`hooks/hooks.json`、`.mcp.json` 以及可选的 `plugin.json` 清单中的任意几项（参见[插件包含什么](#what-a-plugin-contains)）。
3. **在 `.grok-plugin/marketplace.json` 中列出插件。** 这是 Crok 读取的索引。
4. **推送仓库。**

一个典型的布局：

```
my-org-plugins/
  .grok-plugin/
    marketplace.json      # the index Crok reads (required)
    plugin-index.json     # optional catalog for richer browsing
  plugins/
    gdrive/
      plugin.json         # optional manifest
      skills/gdrive/SKILL.md
      .mcp.json           # MCP servers this plugin adds
```

Crok 从 `.grok-plugin/marketplace.json` 读取索引。它也接受 `.grok-plugin/plugin.json` 以及对应的 `.claude-plugin/` 路径。

### 编写索引

`marketplace.json` 给市场命名并列出每个插件：

```json
{
  "name": "My Org Plugins",
  "description": "Internal skills and tools",
  "owner": { "name": "Platform Team", "email": "platform@example.com" },
  "plugins": [
    {
      "name": "gdrive",
      "description": "Search and edit Google Drive, Docs, Sheets, and Slides",
      "category": "productivity",
      "source": { "type": "local", "path": "./plugins/gdrive" }
    }
  ]
}
```

每个插件的 `source` 通过两种方式之一指向它的文件：

- **在此仓库中**：`{ "type": "local", "path": "./plugins/gdrive" }`。纯字符串 `"./plugins/gdrive"` 也可以。
- **在另一个仓库中**：`{ "source": "url", "url": "https://github.com/my-org/gdrive.git", "sha": "<full commit sha>" }`。请固定一个 `sha`，让安装可复现（在你[要求固定版本](#require-pinned-versions)时是必需的）。

每个插件的可选字段：`version`、`author`、`homepage`、`tags` 和 `keywords`。

### 添加目录（可选）

`plugin-index.json` 目录让市场浏览器能在任何人安装之前显示每个插件的技能、命令、钩子和智能体。它仅用于显示，没有它也能安装，团队通常在 CI 中生成它：

```json
{
  "version": 1,
  "plugins": {
    "gdrive": {
      "components": {
        "skills": [{ "name": "gdrive", "description": "Google Drive access" }]
      }
    }
  }
}
```

### 检查并分享

在发布之前，用 `crok plugin validate [<path>]` 验证插件，并用 `crok plugin tag [<path>] [--push]` 根据清单中的版本打发布标签。然后把仓库告诉大家。他们只需添加一次，再安装想要的插件：

```bash
crok plugin marketplace add my-org/my-org-plugins   # GitHub shorthand, a git URL, or a local path
crok plugin install gdrive --trust
```

如果想为所有人自动安装，而不是一个人一个人地操作，请参见[在整个组织中分发](#distribute-across-an-organization)。

---

## 在整个组织中分发

管理员通过 crok 的 TOML 层以及一个可选的 Claude 策略文件来控制插件、市场和 MCP 服务器：

- **`managed_config.toml` / `requirements.toml`**（以及 macOS MDM）是**原生**策略。当 crok 需要对每个服务器和市场强制执行时，请把允许列表、拒绝列表和固定项放在这里，包括那些在用户自己的配置中或由插件定义的。`requirements.toml` / MDM 是防篡改的层级；用户可写的 `~/.crok` 副本只是自我约束。
- **Claude `managed-settings.json`** 是**建议性**的。它的 MCP 和市场限制只约束**外来**对象——项目文件（`.grok/config.toml`、`.mcp.json`）、导入的 Claude 配置、CLI 覆盖，以及客户端注入的服务器。它们从不约束 grok 原生对象（用户/系统 `config.toml`、插件提供的定义、管理员固定项）。**添加**市场或安装新来源始终被视为外来，因此建议性的严格列表仍会拒绝未列出的 `marketplace add` / `plugin install` 来源。

各层按**最严格者优先**合并：任何拒绝都生效，每个受限的来源都必须允许，布尔固定项只会收紧（`false` 会保持；之后的 `true` 无法取消固定）。TOML 中同时接受驼峰式的 Claude 键和蛇形的 crok 键。

`crok inspect`（以及 `crok inspect --json`）会在 **Enforced by policy** 下显示已加载的 MCP/市场列表、`allowManagedMcpServersOnly` 是 `off` / `advisory` / `enforced`、额外的市场固定项，以及仅收紧的固定项。

### 向所有人推出一个市场

在 `managed_config.toml` 中添加来源，并开启你想要的插件：

```toml
[[marketplace.sources]]
name = "My Org Plugins"
git = "https://github.com/my-org/my-org-plugins.git"

# Plugins stay off until enabled. List plugin names (from `crok plugin list`)
# or full IDs (`<scope>/<hash>/<name>`).
[plugins]
enabled = ["gdrive"]
```

如果想要无需每个人操作的免干预安装，还要把插件的文件放在 Crok 会自动发现并信任的位置：`~/.crok/plugins/`，或者由你的设备管理工具管理、并通过 `[plugins].paths` 指向的目录。然后用 `[plugins].enabled` 启用它们。

受管理的工作区还可以不通过插件，直接向用户同步技能。同步的技能以 `server` 范围出现，由工作区管理；用户自己的同名技能会遮蔽同步的那一个。参见[技能](08-skills.md)。

### 限制可以添加哪些市场

列出人们唯一可以添加的 git 来源。任何其他 git URL 都会被拒绝。有效的条目是 `{ "source": "git", "url": "…" }` 和 `{ "source": "github", "repo": "owner/repo" }`（会规范化为 `https://github.com/owner/repo.git`）。可选的 `ref` / `branch` 会存储在额外的固定项上；它不属于允许列表身份的一部分。严格列表中的 `local` 条目会被丢弃并给出警告；它们永远不会允许任何东西。

起限制作用的是这个键**存在**：空列表（`strict_known_marketplaces = []`）、每个条目都不受支持的列表，或者类型错误的键，都是完全锁定，会拒绝所有的添加和安装，直到修复为止。不写这个键，则对市场不加限制。

当存在有约束力的严格列表时，添加**本地路径**会被拒绝（路径永远不会匹配 git URL 允许列表；安全失败），除非**管理员**的 `extraKnownMarketplaces` 固定项指明了这个确切的路径。来自用户可写的 `~/.crok` 层的固定项无法开这个例外。未通过列表的现有 git 来源会在加载时被丢弃（`Marketplace source blocked by allowlist`）。

```toml
# /etc/grok/requirements.toml  (native: binds every marketplace)
[[strict_known_marketplaces]]
source = "git"
url = "git@github.enterprise.example:ACME/my-org-plugins.git"

[[strict_known_marketplaces]]
source = "github"
repo = "ACME/more-plugins"
```

同样的列表也适用于 Claude `managed-settings.json`（对已配置的 crok 原生来源是建议性的）。URL 比较只对**协议和主机**忽略大小写，并且恰好去掉一个末尾的 `.git`（`repo.git.git` 是另一个仓库）。使用 `crok inspect` 查看已加载的允许列表。

用 `extraKnownMarketplaces` / `extra_known_marketplaces` 通过策略预置额外的来源。第一个固定的层获得该名称；如果已配置的来源已占用这个名称且 URL 不同，则不会被覆盖（会记录日志）。额外固定项上的 `autoUpdate = false` 会关闭**全局**的会话启动时插件自动更新（crok 没有按市场设置的对应项）。

```toml
[extra_known_marketplaces.acme]
source = { source = "git", url = "https://github.com/ACME/my-org-plugins.git", ref = "main" }
```

### 限制可以运行哪些 MCP 服务器

Crok 会强制执行来自每个原生 TOML 策略层以及 Claude `managed-settings.json`（建议性；见上文）的 MCP 允许/拒绝列表。`crok inspect` 会打印合并后的列表。

每个允许或拒绝条目都是下列之一：

| 字段 | 匹配 |
| --- | --- |
| `serverUrl` / `server_url` | HTTP/SSE 服务器 URL。主机和路径在两个列表上都遵循 Claude 的 `serverUrl` 规则：`*` 通配符分别匹配主机和路径（`https://*.example.com/*` 无法匹配另一个主机上的相似路径）；不带路径的模式（`https://mcp.example.com`，或只带一个末尾 `/`）匹配该主机上的每一个路径；带路径的模式只匹配该路径，所以请用 `/mcp/*` 来限定授权范围。**允许条目**在协议和端口上比 Claude 更严格。协议是字面值或单独的 `*`（`*` 匹配受支持的远程协议，即 http 和 https，别无其他）；不带协议的 `*.example.com/*`，或者像 Claude 的 `http*://` 这样的部分协议通配符永远不会匹配，并会在启动时记录警告。端口保持字面值（https 上显式的 `:443` 与没有端口是同一个目标）；像 Claude 的 `http://localhost:*/*` 这样的通配端口永远不会匹配，并会在启动时记录警告——请逐个列出每个端口。**拒绝条目**对每种协议和端口都按主机和路径匹配：`mcp.untrusted.example/*` 和 `http://mcp.untrusted.example:*/*` 都会在任何协议和端口上阻止该主机，且没有警告。 |
| `command` | stdio 可执行文件名称，与已配置的命令精确匹配（不含 argv 的其余部分）。 |
| `serverCommand` / `server_command` | stdio 的 argv，与 `[command, args…]` 精确匹配。不完整的数组（含非字符串或为空）会匹配到错误的命令：在允许列表上它不授予任何东西；在拒绝列表上它会锁定该来源（见下文）。 |
| `serverName` / `server_name` | 任何传输方式上的配置名称。比较时不区分大小写，空格会先变成 `_`；运行时名称上的 `grok_com_` 前缀会被去掉。 |

**拒绝优先。** 匹配 `deniedMcpServers` 的服务器即使同时匹配 `allowedMcpServers` 也会被阻止。如果存在 `allowedMcpServers`，则每个未列出的服务器都会被阻止；存在但为空的列表（`allowed_mcp_servers = []`）会阻止该文件所约束的每一个服务器，所以不要把它作为脚手架发布出去。只有拒绝项的文件会阻止所列出的服务器，对其余服务器不作处理（空的拒绝列表是无害的）。跨层时，服务器必须通过**每一个**受限的来源。

**配置错误时会锁定，而不是放行。** 类型错误的策略键（本该是列表的地方是表或字符串）、以两种写法写出且值不同的键、每个条目都不受支持的允许列表，或者无法强制执行的拒绝条目（未知字段、不完整的 `serverCommand`、永远无法匹配的 `serverUrl`），都会锁定该文件的 MCP 策略：它所约束的每个服务器都会被阻止，原因是 `locked down by policy (<file>)`，直到文件被修复。启动日志会指明文件和有问题的键。无法使用的**允许**条目只会什么都不授予。

`allowManagedMcpServersOnly = true`（或 `allow_managed_mcp_servers_only`）是一种锁定：即使允许列表为空，也需要有一个肯定的允许条目匹配。原生 TOML 在 inspect 中显示为 `enforced`；仅 Claude 的显示为 `advisory`（grok 原生服务器除外）。

`enableAllProjectMcpServers = false` 会丢弃项目范围的 MCP，除非该服务器同时匹配某个允许条目。

```toml
# /etc/grok/requirements.toml
allow_managed_mcp_servers_only = true
enable_all_project_mcp_servers = false

[[allowed_mcp_servers]]
server_url = "https://*.example.com/*"

[[allowed_mcp_servers]]
command = "npx"

[[allowed_mcp_servers]]
server_command = ["npx", "@corp/mcp"]

[[allowed_mcp_servers]]
server_name = "linear"

[[denied_mcp_servers]]
command = "node"

[[denied_mcp_servers]]
server_url = "https://mcp.untrusted.example/*"
```

这些列表在 Crok 合并了用户、项目、插件和导入的 MCP 配置之后才会应用。被阻止的服务器会从会话中丢弃（记录为 `MCP server blocked by managed settings policy`），原因是匹配了 `deniedMcpServers`、不在 `allowedMcpServers` 中、被策略锁定或项目 MCP 固定项，外加策略文件路径（inspect/JSON/日志保留完整路径；面向用户的拒绝信息显示文件名）。

部署还可以直接向用户发送 MCP 服务器。原生允许列表仍然限定任何配置（无论是受管理的还是个人的）被允许运行什么。

### 关闭会话启动时的插件自动更新

`plugin_auto_update = false` / `pluginAutoUpdate = false` 只能收紧。这个全局固定项是 Crok 自己的键，在 Claude 中没有对应项。固定后，会话启动时不会扫描市场，也不会分发各个插件的更新（没有提示）。手动运行 `crok plugin update` 仍然有效。Claude 的按市场设置的 `extraKnownMarketplaces.<name>.autoUpdate: false` 会固定同一个全局开关。

### 要求固定版本

拒绝任何没有固定到完整提交 sha 的远程插件安装或更新：

```toml
[marketplace]
require_sha = true
```

你也可以设置 `CROK_MARKETPLACE_REQUIRE_SHA=1`。两者都只会收紧策略；都无法把它再关掉。请在你的市场的 `plugin-index.json` 中发布 `sha` 值，这样从中安装就能满足这条规则。直接内置在市场仓库中的插件是从该仓库的检出中复制的，所以要用同样的方式固定它们，即在 `plugin-index.json` 中写入 `sha` 值。

### 关闭插件界面

要隐藏插件和钩子界面，请在 `pager.toml` 中设置：

```toml
disable_plugins = true
```

### 这不涵盖什么

市场分发的是 Crok 内容：技能、命令、智能体、钩子和 MCP 服务器配置。它们不会把程序安装到机器上。运行辅助二进制文件的技能或 MCP 服务器（例如自定义的登录工具）仍然需要单独交付该二进制文件，可以随你的部署一起打包，或通过你的设备管理工具推送。

---

## 故障排查

**你安装的插件没有出现。** 插件在启用之前是关闭的。检查 `crok plugin list`，然后把插件的名称或 ID 添加到 `[plugins].enabled`，或者在“插件”标签页中对它按 `Space`。在“插件”标签页中用 `r` 重新加载，或开始一个新会话。

**插件的技能、钩子或 MCP 服务器没有加载。** 在插件被信任之前，它们保持未激活。请用 `--trust` 重新安装，或把插件放到 `~/.crok/plugins/` 下（自动信任）。参见[信任与安全](#trust-and-security)。

**来自市场的某个技能或 MCP 服务器缺失。** 用 `crok plugin marketplace update` 刷新来源，确认插件已安装并启用，并且如果你的组织限制了来源，请检查该市场是否仍被允许（参见[在整个组织中分发](#distribute-across-an-organization)）。有些 MCP 服务器需要登录，在你完成身份验证之前不会出现。

**MCP 服务器已配置但始终没有启动。** 可能是被组织策略阻止了。`crok inspect` 会列出 `allowedMcpServers` / `deniedMcpServers`、`mcpManagedServersOnly`、任何被锁定的策略文件，以及每个服务器的来源。匹配到拒绝项、没有授予该服务器的允许列表/锁定、被锁定的策略文件，或者项目范围服务器上的 `enableAllProjectMcpServers = false`，都会在启动之前把它丢弃。参见[限制可以运行哪些 MCP 服务器](#restrict-which-mcp-servers-can-run)。

**添加市场被拒绝。** `strictKnownMarketplaces` 列表正在生效。只能添加所列出的 git / GitHub URL；除非管理员的 `extraKnownMarketplaces` 固定项指明了这个确切的路径，否则添加本地路径会被拒绝。如果 `crok inspect` 显示该列表被锁定，说明这个键存在但为空、格式错误，或只指明了不受支持的来源，在修复之前什么都无法添加。

**安装因未固定而被拒绝。** 你的部署要求固定提交。请安装一个精确的提交（`owner/repo@<sha>`），或使用其 `plugin-index.json` 发布了 `sha` 值的市场。参见[要求固定版本](#require-pinned-versions)。

**查看到底加载了什么。** 运行 `crok inspect`（加上 `--json` 得到机器可读的输出），列出每个被发现的插件，以及它提供的技能、智能体、钩子和 MCP 服务器，每一项都标有它的 `plugin: <name>` 来源。

---

## 参考

### 插件包含什么

插件是一个目录，可以包含以下任意组合：

- **技能**：包含 SKILL.md 文件的 `skills/` 目录
- **斜杠命令**：`commands/` 目录
- **智能体**：`agents/` 目录
- **钩子**：`hooks/hooks.json` 文件
- **MCP 服务器**：`.mcp.json` 文件
- **LSP 服务器**：`.lsp.json` 文件

可选的 `plugin.json` 清单可以覆盖路径或添加元数据；没有它时，Crok 会从这些标准目录中发现组件。例如，一个 `team-tools` 插件可能捆绑了一个部署技能、一个代码审查智能体、提交前钩子和一个 Linear MCP 服务器，一步安装完成。

技能或命令可以在它的 SKILL.md 旁边附带一个**辅助脚本**（例如它所调用的 Python 文件）。把脚本放进插件里，并让技能通过相对路径运行它；它会随插件一起复制到机器上。脚本的运行时以及它导入的任何包必须已经存在，插件交付的是文件，而不是运行时或原生二进制文件（参见[这不涵盖什么](#what-this-does-not-cover)）。

### Crok 在哪里查找插件

Crok 按优先级顺序从这些位置发现插件。`.claude/plugins/` 的对应路径也有效，当两个插件同名时，优先级较高的获胜：

| 位置 | 范围 | 信任 |
|----------|-------|-------|
| `_meta.pluginDirs`（`session/new` / `session/load`） | 会话，仅限该会话 | 自动信任 |
| `--plugin-dir`（`crok agent … stdio` 的标志） | 进程，仅限该智能体进程 | 自动信任 |
| `.grok/plugins/` | 项目，通过版本控制共享 | 需要信任 |
| `~/.crok/plugins/` | 用户，每个项目 | 自动信任 |
| `[plugins].paths`（配置） | 你添加的自定义目录 | 取决于位置 |

`session/new` 和 `session/load` 请求上的 `_meta.pluginDirs` 字段只为单个会话加载插件；因为目录是调用方提供的，这些插件会被自动信任，并且在会话结束后不会保留。`--plugin-dir` 是针对专用的 `crok agent … stdio` 进程的进程级对应项，可以重复使用（`crok agent --no-leader --plugin-dir A --plugin-dir B stdio`），在 leader 模式下会被忽略，因为共享的 leader 会自己发现插件。

### 插件钩子中的环境变量

插件钩子除了标准的钩子环境之外，还会收到两个变量：

| 变量 | 说明 |
|----------|-------------|
| `GROK_PLUGIN_ROOT` | 插件安装目录的绝对路径。 |
| `GROK_PLUGIN_DATA` | 插件可写数据目录的绝对路径，用于状态、缓存和日志。 |

Crok 会设置这些变量，并覆盖钩子的 `env` 映射中任何同名的值（同时也会设置 `CLAUDE_PLUGIN_ROOT` 和 `CLAUDE_PLUGIN_DATA` 别名）。传给钩子的所有变量请参见[钩子指南](10-hooks.md)。

### 键盘快捷键

这些按键在插件模态框的每个标签页中都有效：

| 按键 | 操作 |
|-----|--------|
| `Tab` / `Shift+Tab` | 下一个 / 上一个标签页 |
| `j` / `k` 或方向键 | 移动选择 |
| `Enter` | 展开或折叠所选项 |
| `/` | 按名称搜索当前标签页 |
| `Esc` | 清除搜索，或关闭模态框 |
