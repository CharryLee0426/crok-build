# 权限与安全

控制 Crok 能访问什么、能做什么：权限模式、允许/询问/拒绝规则、钩子，以及可选的操作系统级沙盒。

- **模式**设定 Crok 多久请求一次批准（始终批准、自动、询问及相关模式）。
- **规则**设定在该基线之内，哪些工具被允许、被询问或被阻止。

---

## 权限模式

当 Crok 编辑文件、运行命令或调用外部工具时，它可能会暂停并请求批准。权限模式控制这种情况发生的频率。

模式设定的是基线。允许、询问和拒绝[规则](#configuring-permissions)在任何模式之上仍然适用。

### 起点

| 场景 | 模式 |
| --------- | ---- |
| 交互式 TUI | 默认（询问），或使用自动模式，借助后台检查减少提示 |
| 脚本、SDK、CI、智能体服务器 | 始终批准；添加[拒绝规则](#configuring-permissions)或钩子来设置硬性限制 |

```bash
crok -p "Run the tests" --always-approve
crok agent --always-approve stdio
crok agent --always-approve serve --bind 127.0.0.1:2419 --secret <token>
```

ACP 客户端可以在 `session/new` 上设置 `"_meta": { "yoloMode": true }`。参见[智能体模式](15-agent-mode.md#automation-and-sdks)。

### 可用模式

| 模式 | 无需询问即可运行的内容 | 最适合 |
| ---- | ------------------------ | -------- |
| `default`（**询问**） | 只读工具和内置的只读 shell 命令 | 交互式的日常使用 |
| `acceptEdits` | 无需提示的文件编辑 | 本地编码，之后再审查差异 |
| `plan` | 为兼容而接受；需要受关卡约束的规划时请使用[计划模式](19-plan-mode.md) | 与 Claude 兼容的设置 |
| `auto` | 安全检查允许的工作；其他调用会被阻止或升级 | 希望减少提示的交互式会话 |
| `dontAsk` | 只有预先批准的工具和内置的只读处理 | 严格的 CI 允许列表 |
| `bypassPermissions`（**始终批准**） | 一般的工具调用（`deny` 规则、钩子和某些 shell `ask` 规则仍然适用） | 受信任的自动化和智能体服务器 |

**始终批准**是产品名称；配置和与 Claude 兼容的设置可能对同一个模式使用 `bypassPermissions`。始终批准与自动互斥（当两者都被请求时，始终批准优先）。

### 如何设置模式

**交互式 TUI：** `Shift+Tab` / `Ctrl+O`、`/always-approve` 或 `/auto`，或 `/settings`（[快捷键](03-keyboard-shortcuts.md)、[命令](04-slash-commands.md)）。

**CLI：**

```bash
crok --always-approve -p "Run the test suite"
crok --permission-mode auto
crok agent --always-approve serve --bind 127.0.0.1:2419 --secret <token>
```

**配置：**

```toml
[ui]
permission_mode = "always-approve"   # or "auto", "ask", …
```

`.claude/settings.json` 中与 Claude 兼容的 `defaultMode` 也受支持（参见[与 Claude 兼容的设置](#3-claude-code-compatibility-claudesettingsjson)）。对该进程而言，CLI 优先于配置。

### 始终批准

跳过普通的权限提示，使工具无需等你点击就能运行。`deny` 规则、钩子和某些 shell `ask` 规则仍然适用。管理员可以把该模式锁定为关闭（见下文）。

| 机制 | 示例 |
| --------- | ------- |
| CLI | `--always-approve`（别名 `--yolo`），或 `--permission-mode bypassPermissions` |
| 配置 | `[ui] permission_mode = "always-approve"` |
| 交互式 | `/always-approve`、`Ctrl+O` |
| ACP | `session/new` 上的 `_meta.yoloMode: true` |

#### 带硬性限制的始终批准

在自动化中保持始终批准，并为你绝不想运行的路径或命令添加拒绝规则：

```toml
# project .grok/config.toml
[ui]
permission_mode = "always-approve"

[permission]
deny = [
  "Bash(rm -rf *)",
  "MCPTool(sales__delete_*)",
]
```

```bash
crok -p "Deploy the service" --always-approve --deny 'Bash(rm -rf *)'
```

拒绝始终压过允许，也压过始终批准通常的直接放行。参见[配置权限](#configuring-permissions)。

### 自动审查模式

`permission_mode = "auto"`、`/auto` 或 `Shift+Tab`。通过在许多工具调用运行之前对其进行检查来减少交互式提示。常规的本地工作通常会直接进行。分类器不会自动允许的调用，会弹出权限提示，让你允许或拒绝。在非交互式会话（`crok -p`、未标识的 stdio）中，同样的调用会失败，并向模型报告（例如 `Auto mode blocked this action …`）。

对于必须在没有交互式批准的情况下运行工具的自动化，请使用始终批准（如果需要硬性阻止，再加上拒绝规则），而不要只靠自动审查。

### 禁用始终批准（管理员）

组织可以阻止通过 CLI、TUI 或 `/always-approve` 启用始终批准。请在 `requirements.toml` 中设置（`~/.crok/` 下的用户级，或 `/etc/grok/` 下的系统级，后者是用户无法移除的强制设置）：

```toml
[ui]
disable_bypass_permissions_mode = true
```

不要用 `permission_mode` 来做这个锁定；那个键只是一个可切换的默认值。`requirements.toml` 中旧的 `[ui] yolo = false` 键为了兼容，同样会禁用始终批准。

Crok 仍然可以从托管设置中加载 Claude 风格的权限**规则**；始终批准则如上所示通过 `requirements.toml` 锁定。

---

## 工具调用如何被授权

当模型请求某个工具时，会按顺序进行以下检查：

1. **`PreToolUse` 钩子**。钩子可以在任何其他检查之前拒绝工具调用。允许某次调用的钩子不会跳过下面的检查；它只是不去拒绝。参见 [10-hooks.md](10-hooks.md)。

2. **权限规则**（来自配置文件或 `--allow`/`--deny` 标志）
   - 匹配的 `deny` 规则会拒绝该调用。`deny` 压过所有其他规则。
   - 匹配的 `ask` 规则会向你询问，包括对本来会被自动批准的文件读取、搜索和 shell 命令。
   - 匹配的 `allow` 规则会批准该调用。

3. **已记住的授权**。你在之前的提示中保存的逐条命令批准在这里生效，范围限于当前项目。已有的授权可以满足 `ask` 规则，而不必再次提示。[危险列表](#dangerous-commands)上的命令会再次提示，而不是使用已记住的前缀。参见[交互式批准](#interactive-approvals-and-where-they-persist)。

4. **内置的自动批准**。只读工具和一组固定的只读 shell 命令无需提示即可运行（见下文）。

5. **提示策略**（由[权限模式](#permission-modes)设定）：向你提示、自动批准，或自动拒绝该调用。

[始终批准](#always-approve)在第 2 步之后就会截断这条流水线：`deny` 规则、钩子，以及匹配 shell 命令各段的 `ask` 规则仍然适用，但不会查询已记住的授权（包括已记住的“绝不允许”条目），非 shell 工具上的 `ask` 规则也不会提示。

---

## 默认从不提示的操作

下面的操作被视为只读，在所有模式（包括 `dontAsk`）下都无需提示即可运行，除非匹配的 `deny` 规则或钩子阻止了它们。`ask` 规则会对文件读取、搜索和 shell 命令强制提示（参见[工具调用如何被授权](#how-a-tool-call-is-authorized)）。

### 只读工具

- `read_file`
- `list_dir`
- `grep`（内容搜索）
- `web_search`
- `todo_write`
- `get_command_or_subagent_output` / `kill_command_or_subagent`（子智能体控制）
- 调用技能

### 只读 shell 命令

在拆分链式命令（按 `&&`、`||`、`;` 和管道）之后，下列命令作为主命令出现时，会被识别为只读。该列表按单词边界匹配，所以 `ls` 不匹配 `lsof` 或 `less`。（你自己的 `Bash(...)` 规则的匹配方式不同；参见[规则匹配参考](#rule-matching-reference)。）

**文件系统（只读查看）：**
- `ls`, `cat`, `pwd`, `date`, `whoami`, `hostname`, `uptime`, `ps`
- `head`, `tail`, `wc`, `sort`, `uniq`, `tr`, `cut`

**Git（只读）：**
- `git status`, `git branch`, `git log`, `git diff`, `git ls-files`, `git show`, `git rev-parse`
- `git blame`, `git describe`, `git merge-base`, `git shortlog`
- `git check-ignore`, `git check-attr`, `git cat-file`, `git ls-tree`, `git show-ref`, `git for-each-ref`, `git rev-list`, `git name-rev`, `git count-objects`

**搜索与检查：**
- `grep`, `rg`（不包括 `rg --pre` / `rg --pre=…`，它们会为每个文件派生一个预处理器）

**Kubernetes（只读）：**
- `kubectl get`, `kubectl logs`, `kubectl describe`

> **注意：** `tee` 不在这个列表中，因为它可以把输入写入任意文件。`cargo check` 不在这个列表中，因为它会编译并运行仓库中的 `build.rs`、过程宏和任何 `build.rustc-wrapper`（因此在询问模式下它会提示；自动模式仍可能按启发式允许 `cargo`，把它当作项目代码运行器）。`sort --compress-program=…`（包括唯一的长选项缩写）、`git -c` / `--config-env` 覆盖，以及其本地/工作树配置安装了可执行钩子的 git 命令（`core.fsmonitor`、`diff.*.command`/`textconv`/`external` 驱动，或 shell 的 `alias.<safe-subcommand> = !…`），会提高请求级别的下限并提示，而不是自动批准，除非用户授予了那个确切的完整脚本，或启用了始终批准。

这些检查是按段应用的。在 `ls && rm -rf /` 这样的命令中，`ls` 段被识别为只读，但 `rm` 段不在列表上。在 `default` 模式下，`rm` 段会提示；在 `dontAsk` 下则会被拒绝。

---

---

## 配置权限

Crok 从三个兼容的来源读取权限规则。所有来源的规则会合并成一个集合；规则的效果取决于它的动作（`deny` > `ask` > `allow`），而不是它来自哪个文件。

### 权限规则放在哪里（范围）

权限规则可以是全局的（所有项目）、项目范围的（一个仓库），或是在项目内仅属于你个人的：

| 范围 | 文件 | 是否与队友共享 |
|-------|------|-----------------------|
| 全局（所有项目） | `~/.crok/config.toml` | 否 |
| 项目（已提交） | `<project>/.grok/config.toml` | 是（提交它） |
| 项目（个人） | `<project>/.claude/settings.local.json` | 否（把它加入 gitignore） |
| 交互式授权 | 由 Crok 按项目在内部存储 | 否 |

关于范围的说明：

- Crok 会在从仓库根目录到你工作目录的每一级目录中发现 `.grok/config.toml`，因此子目录可以在仓库根目录的规则之上再添加规则。
- 所有范围的规则会合并成一个规则集；`deny` > `ask` > `allow` 在各范围之间都适用，所以全局的 `deny` 不会被项目的 `allow` 覆盖。
- Crok 没有原生的 `config.local.toml`。对于项目中个人的、不提交的规则，请使用 `.claude/settings.local.json`；Crok 会直接读取它（参见 [Claude Code 兼容](#3-claude-code-compatibility-claudesettingsjson)）。
- 交互式的“始终允许”决定存储在仓库之外，范围限于该项目（参见[交互式批准](#interactive-approvals-and-where-they-persist)）。

要在某个项目中停止对特定命令的提示，请在该项目的 `.grok/config.toml`（或 `.claude/settings.json`）中添加一条窄范围的允许规则：

```toml
[permission]
allow = ["Bash(cargo test *)", "Bash(npm run build)"]
```

这只会批准列出的命令。相比之下，始终批准模式会批准所有工具调用。

### 1. CLI 标志

```bash
crok -p "Review the API changes" \
  --allow 'Bash(git *)' \
  --allow 'Bash(gh *)' \
  --allow 'Read' \
  --allow 'Grep' \
  --deny 'Bash(rm -rf *)'
```

`--allow RULE` 和 `--deny RULE` 可以重复使用，并且始终被强制执行。

规则语法示例：
- `Bash(git *)` — 任何以 `git ` 开头的命令
- `Bash(npm run build)` — 精确命令（或前缀）
- `Bash(git commit:*)` — `cmd:*` 后缀形式，等同于对 `git commit` 的前缀匹配
- `Read(src/**)` — `src/` 下的读取访问
- `Edit(**/*.rs)` — 编辑任何 Rust 文件
- `Grep` — 所有 grep 操作
- `MCPTool(my-server__*)` — 来自特定服务器的 MCP 工具

关于确切的匹配语义，包括链式命令和通配符如何求值，请参见[规则匹配参考](#rule-matching-reference)。

### 2. 原生配置（`~/.crok/config.toml` 和 `.grok/config.toml`）

```toml
[permission]
rules = [
  { action = "allow", tool = "bash", pattern = "git *" },
  { action = "allow", tool = "bash", pattern = "gh *" },
  { action = "allow", tool = "read" },
  { action = "allow", tool = "grep" },
  { action = "deny",  tool = "bash", pattern = "rm -rf *" },  # block a dangerous pattern
  { action = "ask",   tool = "edit" },
]
```

结构化的 `tool` 字段接受小写名称 `bash`、`read`、`edit`、`grep`、`mcp`、`webfetch` 和 `websearch`，对应[工具名称](#tool-names)中的工具类别。

由于 `deny` 始终胜出，你不能把这些 `allow` 规则与针对 `bash` 的兜底 `deny` 结合起来表示“只允许 git/gh”；`deny tool = "bash"` 规则会连 `git` 和 `gh` 也一并阻止。要做到默认拒绝，请在 `.claude/settings.json` 中使用 `defaultMode: "dontAsk"`，或使用 `PreToolUse` 钩子（见下文）。

来自全局 `~/.crok/config.toml` 和每个项目 `.grok/config.toml`（从仓库根目录到你工作目录）的规则，会与任何 `.claude/settings.json` 规则一起合并成一个规则集。

由你的组织部署的托管配置也会提供 `[permission]` 规则：系统级的 `/etc/grok/managed_config.toml`，以及由 Crok 自动维护在 `~/.crok/managed_config.toml` 的用户级副本。托管规则与来自任何其他来源的规则一样合并，不过托管的 `allow` 规则有两个特有的属性：你自己的 `deny` 和 `ask` 规则压过托管的 `allow`（严重程度排序），而当始终批准被锁定为关闭时，兜底的托管 `allow` 会被忽略。对于用户无法编辑掉的规则，请使用归 root 所有的系统级 `/etc/grok/requirements.toml`。

每个来源的权限规则都在会话启动时读取一次。更改会在下一个会话生效。

原生的 `[permission]` 部分也接受紧凑的 `allow` / `deny` / `ask` 字符串数组形式，使用与 `--allow` / `--deny` 标志和 `.claude/settings.json` 相同的规则字符串：

```toml
[permission]
deny = [
  "Read(/Users/you/private/**)",
  "Edit(/Users/you/private/**)",
  "Bash(rm -rf *)",
]
allow = [
  "Bash(git *)",
  "Bash(gh *)",
]
```

无论顺序或来源如何，`deny` 始终压过 `allow`（求值顺序为 `deny` > `ask` > `allow`）。要在操作系统层面同时阻止读取项目之外的路径，请把拒绝规则与 `strict` 沙盒配置结合使用（参见 [18-sandbox.md](18-sandbox.md)）。

### 3. Claude Code 兼容（`.claude/settings.json`）

Crok 会读取 `~/.claude/settings.json` 和 `~/.claude/settings.local.json`，以及项目级的 `<project>/.claude/settings.json` 和 `settings.local.json`（一直向上走到仓库根目录）。权限规则的原生 `.grok` 来源是 `config.toml`，见上一节。

示例：

```json
{
  "permissions": {
    "defaultMode": "dontAsk",
    "allow": [
      "Read",
      "Grep",
      "Bash(git *)",
      "Bash(gh *)"
    ],
    "deny": [
      "Bash(rm -rf *)"
    ]
  }
}
```

支持的 `defaultMode` 值包括 `default`、`auto`、`acceptEdits`、`bypassPermissions`、`dontAsk` 和 `plan`。Crok 从 `permissions` 下的规范位置读取 `defaultMode`；当嵌套的键不存在时，顶层的 `defaultMode` 也会被接受。

`permissions.allow`、`permissions.deny` 和 `permissions.ask` 条目会被转换成原生规则，然后按[规则匹配参考](#rule-matching-reference)中的语义进行匹配。转换说明：

- MCP 工具的规则既可以使用 `.claude/settings.json` 文件中的 `mcp__server__tool` 形式，也可以使用原生的 `MCPTool(server__tool)` 形式（参见 [MCP 规则](#mcp-rules)）。
- 指向无法识别的工具的规则，以及 `Agent(model:opus)` 之类的参数规则，会被跳过并给出警告，而不会导致加载失败。
- `permissions.additionalDirectories` 会被解析，但不被支持。

你可以用 **Ctrl+I**（“导入 Claude 设置”）交互式地导入现有的 Claude 设置。

---

## 规则匹配参考

本节精确定义规则是如何匹配的。

### Bash 规则

`Bash(...)` 模式以下面两种方式之一匹配一条命令（对 `allow` 规则，匹配的是每个链式的段——见下文“链式命令”）：

- **前缀**：命令以该模式文本开头，逐字符比较。没有单词边界的要求，所以 `Bash(git)` 既匹配 `git status`，也匹配 `gitleaks`。请包含末尾的空格和通配符（`Bash(git *)`），以要求前缀是一个完整的单词。
- **通配符**：该模式作为通配符匹配整条命令（或整个段）。`*` 可以出现在任何位置，并匹配任意字符，包括空格和斜杠，所以 `Bash(git * main)` 匹配 `git checkout main`。`?` 和 `[...]` 也受支持。

匹配区分大小写。匹配之前会去掉命令开头的空白。对 `deny` 和 `ask` 规则，原始命令字符串在其他方面不会被规范化；段级别的检查还会匹配规范化后的形式（见下文）。

Bash 规则末尾的 `:*` 后缀会被剥离成普通前缀：`Bash(git commit:*)` 变成前缀 `git commit`。由于前缀没有单词边界，写成 `Bash(sed:*)` 的 `deny` 也会阻止 `sed-custom` 之类的命令。

**链式命令。** Crok 像 shell 一样解析每条命令，并按 `&&`、`||`、`;`、`|` 和换行把它拆开。规则的各个动作对待各段的方式不同：

- `deny` 和 `ask` 规则会针对每一段以及整个字符串进行检查。只要有一段被拒绝，整条命令就被拒绝。
- `allow` 规则是合取的：只有当**每一**段都独立地匹配某条允许规则时，该命令才会被规则自动批准。`Bash(git *)` 批准 `git status && git diff`，但不批准 `git status && rm -rf /`——`rm` 段不匹配任何允许规则，所以该命令会落入该模式的常规处理（`default` 模式下是提示；`auto` 模式下是分类器，它仍可能批准或阻止；`dontAsk` 下则是拒绝）。因此，单条允许规则永远不可能批准夹带了无关命令的链。

> **允许规则不是封闭的允许列表。** 不匹配任何允许规则的命令并不会因此被拒绝——它会落入该模式的处理。在 `auto` 模式下，分类器可以批准你的规则从未提及的命令。对于默认拒绝的策略，请使用 `dontAsk`（或始终批准加上用于硬性阻止的 `deny` 规则），如[配置权限](#configuring-permissions)中所述。

无法拆分成简单段的命令（子 shell、命令替换 `$(...)`、反引号、后台 `&`、控制流），在配置了 Bash 限制时会作为单个整体进行提示。

匹配规则之前，每一段都会被规范化。开头的环境变量赋值（例如 `RUST_LOG=debug`）会被剥离，一组固定的包装器（`timeout`、`nice`、`ionice`、`chrt`、`stdbuf`、`env`）会被去掉，因此规则匹配的是内部的命令：`Bash(npm test *)` 批准 `RUST_LOG=debug timeout 30 npm test --workers=4`。这适用于 `deny`、`ask` 和 `allow` 规则、已记住的授权，以及只读命令列表。

更多一些匹配细节：

- 规则也适用于传给 `bash -c` 的字面脚本内部。对 `allow` 而言，该脚本内的每条命令本身都必须被允许。
- 不在列表上的包装器（`sudo`、`xargs`、`nohup` 等）不会被去掉。请编写显式指名它们的规则。
- 当解析器无法安全地剥离某种形式（例如 `env -S`）时，该命令会提示，而不是匹配 `allow` 规则。
- 匹配看到的是解析出的字面单词，以单个空格连接，不带 shell 引号。恢复出的文件名变量保留其书写的拼法；匹配规则时绝不会展开其值。
- 当带引号的文件名变量是 `ls` 或 `rg` 的文件操作数，并且跟在 `--` 之后、带有字面的 `/` 或 `./` 前缀，或在同一脚本中先前被赋予了字面路径时，`allow` 规则可以涵盖它；`echo`、`head` 和 `tail` 可以与之并列出现，但只能带字面参数，动态选项、写入、其他程序以及 Read/Edit 限制仍会提示。该变量保留其书写的拼法，包括引号（`rg -n ERROR "$LOG"`），所以请用 `*` 来匹配它。询问和自动两种模式都会在不经过分类器的情况下认可这样的涵盖性 `allow`（以及对整个脚本的精确已记住授权）；其他带变量参数的脚本在自动模式下会交给分类器。

### 危险命令

一个内置列表（`rm`、`chmod`、`chown`、`chgrp`、`chattr`、`pkill`、`kill`、`killall`、`git push`）即使某一段被已记住的命令前缀或只读命令列表涵盖，也会提示。配置中显式的 `allow` 规则确实会批准它们，始终批准模式也会像对待其他命令一样自动批准它们；要无条件阻止它们，请使用 `deny` 规则。在把 `Bash(rm *)` 之类的规则加为允许规则之前，请仔细审查。

### Read、Edit 和 Grep 规则

路径模式是通配符，在词法规范化之后与工具路径匹配（`.`/`..` 被折叠；相对路径与会话工作目录拼接）。以 `~` 开头的工具路径按字面匹配——绝不与工作目录拼接——因为工具只会在权限检查之后才把 `~` 展开为主目录：

- `*` 和 `?` 不跨越 `/`；`**` 可以。`Read(src/*)` 匹配 `src/main.rs`，但不匹配 `src/nested/mod.rs`；整棵目录树请使用 `Read(src/**)`。
- 单独的文件名只匹配那个确切的字符串。用 `**/.env` 来匹配任意深度的 `.env`。
- 没有锚点前缀：模式开头的 `//` 或 `~/` 被当作字面通配符文本。请改为编写绝对路径模式或 `**/` 模式。
- 由于 `.`/`..` 在匹配之前就被折叠，带根的模式无法通过路径穿越逃脱：`Read(./**)` 限定在工作目录内（像 `src/main.rs` 这样单独的相对路径会匹配；`./../../etc/passwd` 不会），而 `Read(src/**)` 保持在 `src/` 之下。不带根的模式（`*`，或像 `**/*.rs` 这样以 `**` 开头）有意在任何深度、任何位置匹配。
- `Read` 规则也管辖 `grep` 搜索；`Grep(...)` 规则只匹配 grep。
- 原生的 Read/Edit/Grep 检查会对 deny 和 ask 跟随路径中的符号链接，并针对解析后的目标。只匹配解析后目标的 allow，不会为该工具参数授予允许。
- 当任何 deny 或 ask 文件规则适用于该工具时，无法解析的路径内符号链接会提示。

`Read` 和 `Edit` 的拒绝规则还会适用于 shell 命令所接触的文件路径（例如对被拒绝路径执行 `cat` 或 `sed`），包括用 `-c` 传给 `bash`、`sh`、`dash`、`zsh` 或 `ksh` 的字面内联脚本。shell 层面的检查对 deny/ask 使用与上述直接的 Read/Edit/Grep 工具相同的、感知工作目录的规范化和符号链接跟随（位于工作目录之下的绝对操作数也匹配 `Read(src/**)` 之类带根的规则）。要获得涵盖每个进程的操作系统级强制执行，请把拒绝规则与沙盒（[18-sandbox.md](18-sandbox.md)）结合使用。

### MCP 规则

`MCPTool(...)` 模式以 `server__tool` 的形式匹配完整的 Crok 工具名，并支持通配符：`MCPTool(linear__*)` 匹配 `linear` 服务器的所有工具。Crok 的工具名不带 `mcp__` 前缀。

`.claude/settings.json` 文件中使用的 `mcp__` 规则写法也被接受，并被改写到同一个匹配器上：`mcp__linear`（`linear` 服务器上的每个工具）、`mcp__linear__get_issue`（一个工具）、`mcp__linear__*`（该服务器上的每个工具）和 `mcp__*`（每个 MCP 工具）。

### WebFetch 规则

- `WebFetch(domain:example.com)` 匹配该主机及其所有子域名（`api.example.com`），不区分大小写，并忽略开头的 `www.`。`domain:` 模式内不支持通配符。
- 不带 `domain:` 前缀的模式，会对整个 URL 做通配符匹配：`WebFetch(https://api.example.com/*)`。
- 浏览器工具的 `navigate` 被当作对它所打开地址的一次网页获取来授权，所以相同的规则和已记住的域名也适用于它。

### 工具名称

可识别的工具名称：`Bash`、`Read`、`Edit`（以及 `Write`）、`Grep`（以及 `Glob`）、`MCPTool`、`WebFetch`、`WebSearch`。单独的 `*` 规则匹配每个工具。工具名位置不支持通配符。

指向无法识别的工具的规则（例如 `Agent(model:opus)`）会被跳过并给出警告，而不会导致加载失败。

### 求值顺序

所有来源的规则会合并成一个集合，并按严重程度而不是顺序求值：任何匹配的 `deny` 都会拒绝，否则任何匹配的 `ask` 都会提示，否则任何匹配的 `allow` 都会批准。没有规则匹配时，请求会落入内置的自动批准，然后是提示策略，如[工具调用如何被授权](#how-a-tool-call-is-authorized)中所述。

---

## 交互式批准及其保存位置

当工具调用需要批准时，权限提示会提供这些选择：

- **允许一次**：批准这一次调用。
- **拒绝一次**：拒绝它，可以选择向模型附上一条消息。
- **启用始终批准模式**：批准之后所有的工具调用，而不只是正在被提示的这一个。
- **本次会话允许所有编辑**：针对文件编辑显示。这项授权只保存在内存中，重启后不会保留。
- **本次会话中允许浏览器操作 / 允许使用电脑**：针对[浏览器和电脑工具](28-browser-and-computer-use.md)显示。它涵盖点击、输入以及其他会改变页面或屏幕的操作；脚本（`javascript_exec`）和文件上传仍会逐项询问。与编辑授权一样，只保存在内存中。
- **本次会话允许手机操作**：针对[手机工具](29-phone-use.md)显示。它涵盖点按、输入、滑动以及其他会改变手机上某些内容的操作；查看屏幕从不询问。与编辑授权一样，只保存在内存中。

### 按命令“始终允许”

一组更窄的选项只记住正在被提示的那条具体命令、MCP 工具或网页获取域名，例如“始终允许 `cargo test`”。这些行默认开启。用以下设置禁用它们：

```toml
# ~/.crok/config.toml
[ui]
remember_tool_approvals = false
```

组织可以通过 `requirements.toml` 或托管配置中的同一个键来禁用它们。启用该开关（默认）时，提示会多出：

- **`Always allow: <command>`**（界面中显示为“始终允许：<command>”），它会为该命令前缀保存一条允许。
- 对应的“绝不允许”行，它会以同样方式保存一条拒绝。
- 针对 MCP 工具和网页获取域名的等价“始终允许”和“绝不允许”行。“绝不允许”行总是记住确切的工具（绝不是整个服务器）或正在被提示的确切域名；已记住的拒绝压过任何授权，被拒绝的域名也涵盖它的子域名。

被记住的前缀仅限于命令的一个简短形式：只读命令只保存它们列出的前缀（例如 `git status`，而不是完整的参数列表），其他命令保存一个简短的开头前缀。提示会在你确认之前，准确显示将被记住的内容。

[危险列表](#dangerous-commands)上的命令（例如 `git push` 和 `rm`）从不认可已记住的*前缀*：只有针对整条命令的精确授权才算数，所以它们的“始终允许”行默认是完整命令。批准它只会让该精确调用不再提示；任何不同的参数仍会再次提示。当没有任何可记住的授权能让某个脚本不再提示时——例如 `env` 前缀后面的危险命令，或者其他步骤仍需批准的链——就根本不提供“始终允许”行，而不是保存一条不起作用的规则。

### 持久化按项目进行

交互式授权存储在 Crok 自己位于你主目录下的状态目录中，范围限于你启动 Crok 所在的 git 仓库（它的仓库根目录），所以在仓库根目录接受的授权，也适用于从同一仓库子目录启动的会话。在 git 仓库之外，授权的范围是启动目录，每个 git 工作树各有自己的授权。在一个项目中做出的授权绝不会适用于另一个项目，授权不会写入仓库，也不应手动编辑。

要查看或重置某个项目的授权，请打开你的 Crok 主目录（你主目录下的 `.grok` 目录，或 `$CROK_HOME`）的 `sessions` 子目录：那里的每个项目目录（经 URL 编码的范围根）都包含一个 `permission.toml`（以及按客户端区分的 `permission_<client>.toml` 变体），列出已记住的命令前缀、通配符、MCP 工具/服务器、网页获取域名和“绝不允许”条目。删除该文件会重置该项目的授权；下一次匹配的工具调用会再次提示。请把它当作只读状态——要*添加*规则，请改用声明式的 `[permission]` 配置。

交互式授权是个人的、按机器的状态。如果想要一份可以在代码审查中审阅并与队友共享的允许列表，请改用项目的 `.grok/config.toml` 中的声明式规则。

---

## 用钩子把 Bash 限制为特定命令

`PreToolUse` 钩子可以对 `Bash` 工具强制执行一份在每种权限模式下都生效的允许列表。钩子先于权限系统求值；钩子的拒绝会阻止该调用，钩子的允许则落入常规权限检查（所以你的 `deny` 规则仍然适用）。

> **注意：** 钩子是失败放行。如果钩子脚本崩溃、超时或缺失，工具调用会照常进行，就像钩子允许了一样，并且故障会在界面中报告。用作安全边界的钩子必须自己处理错误，并且必须考虑链式命令，如下面的示例所做的那样。参见 [10-hooks.md](10-hooks.md)。

### 示例：只允许 `git` 和 `gh`

**`~/.crok/hooks/git-gh-only.json`**

```json
{
  "hooks": {
    "PreToolUse": [
      {
        "matcher": "Bash",
        "hooks": [
          {
            "type": "command",
            "command": "git-gh-only.sh",
            "timeout": 5
          }
        ]
      }
    ]
  }
}
```

**`~/.crok/hooks/git-gh-only.sh`**

```bash
#!/bin/sh
# Allow only git and gh commands, including within chained commands.

set -eu

deny() {
  echo '{"decision": "deny", "reason": "'"$1"'"}'
  exit 2
}

INPUT=$(cat)
CMD=$(echo "$INPUT" | jq -r '.toolInput.command // empty')

[ -n "$CMD" ] || deny "Empty command is not allowed"

# Normalize '&&' and '||' to ';' so chains can be checked segment by
# segment, then reject constructs this script cannot inspect.
CMD=$(echo "$CMD" | sed 's/&&/;/g; s/||/;/g')
case "$CMD" in
  *'$('*|*'`'*|*'&'*|*'>'*|*'<'*) deny "Substitution, background, and redirection are not permitted" ;;
esac

# Split on the separators and require every segment to start with git or gh.
echo "$CMD" | tr ';|' '\n\n' | while IFS= read -r SEGMENT; do
  SEGMENT=$(echo "$SEGMENT" | sed 's/^[[:space:]]*//')
  [ -n "$SEGMENT" ] || continue
  case "$SEGMENT" in
    git\ *|git|gh\ *|gh) ;;
    *) deny "Only git and gh commands are permitted. Blocked segment: $SEGMENT" ;;
  esac
done
```

```bash
chmod +x ~/.crok/hooks/git-gh-only.sh
```

除非每个链式段都以 `git` 或 `gh` 开头，否则这个钩子会拒绝每一条 `Bash` 命令；并且由于它无法验证命令替换、后台运行和重定向会执行什么，所以会直接拒绝它们。它在每种权限模式下都有效。

关于钩子的安装、JSON 格式、项目钩子的信任模型以及其他事件，请参见 [10-hooks.md](10-hooks.md)，其中还包含一个互补的“阻止危险模式”示例。

---

## 示例配置

### 仅限 git 和 gh 的无头模式（CI 与自动化）

```bash
crok -p "Implement the feature using only git and GitHub CLI" \
  --allow 'Read' \
  --allow 'Grep' \
  --allow 'Bash(git *)' \
  --allow 'Bash(gh *)'
```

安装上面的 `git-gh-only` 钩子，以拒绝所有其他 `Bash` 命令。要对所有工具做到默认拒绝，还要在 `.claude/settings.json` 中设置 `{"permissions": {"defaultMode": "dontAsk"}}`。

### 只读的代码审查者

```toml
# .grok/config.toml
[permission]
rules = [
  { action = "allow", tool = "read" },
  { action = "allow", tool = "grep" },
  { action = "deny",  tool = "edit" },
  { action = "deny",  tool = "bash" },
]
```

### 交互式开发

使用 `default` 模式，再为你最常运行的命令（`git`、`cargo test`、`rg` 等）加上窄范围的 `Bash(...)` 允许规则。

---

## 与沙盒结合

权限控制的是模型被允许请求什么。操作系统级的沙盒（参见 [18-sandbox.md](18-sandbox.md)）控制的是，即使命令已被批准，进程仍能做什么。

针对不受信任代码的推荐组合：

1. `dontAsk` 加窄范围的允许规则，或一个限制性的钩子
2. `--sandbox strict` 或自定义配置
3. 项目信任，加上对任何 `SessionStart` 钩子的审查

---

## 在 TUI 中管理权限

- 权限决定会出现在对话记录中。
- `/always-approve` 命令切换始终批准模式；其他模式通过 `defaultMode` 设置（参见[如何设置模式](#how-to-set-the-mode)）。
- 权限提示包含按命令的“始终允许”选项，仅对当前项目持久化（默认开启；用 `[ui] remember_tool_approvals = false` 禁用）。参见[交互式批准](#interactive-approvals-and-where-they-persist)。
- 要管理钩子和插件，请运行 `/hooks` 或 `/plugins`（在大多数终端上，**Ctrl+L** 也会打开“扩展”模态框；在 VS Code、Cursor、Windsurf 和 Zed 上，`Ctrl+L` 则是回合中插话）。参见 [10-hooks.md](10-hooks.md)。

---

## 最佳实践

1. **优先使用窄范围的模式。** `Bash(git *)` 授予的访问权限比单独一条 `Bash` 允许规则少。
2. **组合多层防护。** `dontAsk`、窄范围的允许规则、限制性钩子和沙盒各自独立地进行限制。
3. **审查来自陌生来源的项目配置。** 文件夹信任会把关 `.grok/config.toml` 和 `.claude/settings.json` 中的项目权限规则，以及启动时对项目指令和技能的加载。带着这些来源的无头启动需要 `--trust` 或事先的授权。在信任陌生的检出目录之前，请先审查它们以及任何项目钩子（参见 [10-hooks.md](10-hooks.md)）。
4. **测试你的策略。** 设置好 `defaultMode: "dontAsk"`（或安装好你的 `PreToolUse` 钩子）后，运行有代表性的命令，确认哪些被阻止。
5. **把只读命令列表当作一种便利，而不是安全边界。**

---

## 另请参阅

- [钩子](10-hooks.md) — PreToolUse 和其他生命周期脚本
- [无头模式](14-headless-mode.md) — 一次性 CLI 和自动化标志
- [智能体模式](15-agent-mode.md) — ACP、stdio 和智能体服务器
- [沙盒](18-sandbox.md) — 操作系统级隔离配置
- [配置](05-configuration.md) — 原生 `config.toml` 的结构
- [浏览器与电脑使用](28-browser-and-computer-use.md) — 浏览器和电脑工具在行动之前会询问什么
- [手机使用](29-phone-use.md) — 手机工具在行动之前会询问什么
