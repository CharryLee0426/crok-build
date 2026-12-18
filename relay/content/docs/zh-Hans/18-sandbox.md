# 沙盒模式

沙盒模式使用操作系统级的内核原语（Linux 上是 Landlock，macOS 上是 Seatbelt），限制智能体进程及其派生的命令可以访问你的文件系统和网络的哪些部分。内核会在进程的整个生命周期内强制执行这些限制。

沙盒模式默认关闭。

---

## 快速开始

```bash
# Run with workspace sandbox (read everywhere, write to CWD + temp dirs + ~/.crok/)
crok --sandbox workspace

# Read-only mode (read everywhere, write only to ~/.crok/ + temp dirs)
crok --sandbox read-only

# Most restrictive profile (read CWD + system paths + ~/.crok, write CWD + ~/.crok/sessions + temp dirs, no child network)
crok --sandbox strict
```

---

## 内置配置

| 配置               | 文件系统读取                        | 文件系统写入                                       | 子进程网络 | 用途                          |
| --------------------- | ------------------------------ | ---------------------------------------------- | ------------- | --------------------------------- |
| `off`（默认）       | 不受限制                   | 不受限制                                   | 不受限制  | 无沙盒                        |
| `workspace`           | 所有位置                     | CWD + `~/.crok/` + `/tmp` + `/var/tmp`         | 允许       | 日常开发                |
| `devbox`              | 所有位置                     | 除 `/data` 之外的所有顶层目录              | 允许       | 一次性的开发虚拟机                |
| `read-only`           | 所有位置                     | `~/.crok/` + `/tmp` + `/var/tmp`               | 阻止¹      | 探索、代码审查          |
| `strict`              | CWD + 系统路径 + `~/.crok` | CWD + `~/.crok/sessions` + `/tmp` + `/var/tmp` | 阻止¹      | 不受信任的代码                    |

¹ 阻止子进程网络仅在 **Linux** 上强制执行（通过 seccomp）。在 macOS 上它是空操作——这些配置在那里不会限制子进程的网络。

若要在某个配置之上阻止特定文件（例如 `.env` 或凭据路径），请定义一个带有 `deny` 列表的[自定义配置](#custom-profiles)——它由内核强制执行（读取 + 写入/重命名），并支持 `**/*.pem` 这样的通配符模式。

### 配置详情

**workspace** -- 日常开发推荐的配置。智能体可以读取系统上的任何文件（用于了解依赖项、系统库等），但只能写入当前工作目录、`~/.crok/` 和临时目录（`/tmp`、`/var/tmp`，以及 macOS 的临时目录）。允许 `web_search` 和 MCP 服务器等工具访问网络。

**devbox** -- 为一次性开发虚拟机预留的内置配置。智能体可以在所有位置读取，并写入除 `/data` 和虚拟文件系统（`/proc`、`/sys`、`/dev`）之外的每个顶层目录，包括主目录。允许访问网络。`--sandbox devbox` 运行的是内置配置，它会遮蔽你在 `sandbox.toml` 中定义的任何 `[profiles.devbox]`。

**read-only** -- 当你希望智能体分析代码而不修改你的项目文件时使用。智能体可以读取一切，但只能写入 `~/.crok/`（会话持久化需要）和临时目录。子进程的网络访问在 Linux 上被阻止（macOS 上为空操作）。

**strict** -- 限制最严的配置，用于审查不受信任的代码。智能体可以读取当前工作目录、必要的系统路径和 `~/.crok`。写入仅限于 CWD、`~/.crok/sessions` 和临时目录——而不是整个 `~/.crok` 目录树。子进程的网络访问在 Linux 上被阻止（macOS 上为空操作）。

### 直接全局写入保护

在 `workspace`、`read-only` 和 `strict` 下（以及扩展这些基础配置的自定义配置），内核会对 Crok 自有的、用作用户全局钩子来源的直接磁盘路径，以及其配置和信任文件执行**禁止写入**（授予读取时它们仍可读取）。内置的 `strict` 可以读取 `~/.crok`（它们仍可读取）；写入仅限于 CWD + `~/.crok/sessions` + 临时目录，而不是整个目录树。在配置授予写入权限的地方，禁止写入仍然适用：

- `~/.crok/hooks/`（钩子目录）
- `~/.crok/hooks-paths`（注册文件；不会作为钩子 JSON 加载——只有其中的绝对路径目标才会）
- `hooks-paths` 中列出的绝对路径目标（相对路径行会被忽略；缺失的目标会使沙盒拒绝启动）
- `~/.crok/config.toml`、`~/.crok/trusted_folders.toml`、`~/.crok/managed_config.toml`、`~/.crok/requirements.toml`、`~/.crok/sandbox.toml`（设置、文件夹信任、托管策略、要求和沙盒配置）

由于这些文件在这些配置下是只读的，本应保存到它们里面的更改只对当前会话生效。接受文件夹信任提示、用 `/model` 切换模型，以及更改权限模式（`/auto` 或 Shift+Tab）都会对本会话生效，但不会被保存。要保存文件夹信任，请在启动沙盒之前在该目录中运行 `crok --trust`。要更改默认模型或权限模式，请直接编辑 `~/.crok/config.toml`。

在这些配置下首次启动时，如果 `hooks/` 目录和 `hooks-paths` 文件缺失，Crok 会创建真正的空 `hooks/` 目录和空 `hooks-paths` 文件（绝不是符号链接或错误的类型）。Claude/Cursor 的全局设置**不**受此禁止写入的涵盖；对这些厂商的发现仍由兼容性设置单独把关。

作为符号链接的 `$CROK_HOME`，或带有符号链接成分的 `hooks-paths` 条目，在沙盒启动时会被拒绝（防止重新指向）。受保护路径已存在的父目录会被固定，使它们无法在禁止规则之下被重命名走（同级目录仍可写入）。在 Linux 上，bubblewrap 内部的嵌套用户命名空间被禁用，因此挂载绑定无法被重新排布。项目钩子仍由文件夹信任把关。`devbox` 配置不应用此保护（一次性虚拟机）。需要此保护的配置，在无法应用内核策略时（包括没有经过验证的只读挂载的 Linux）会拒绝启动。

---

## 自定义配置

在 `~/.crok/sandbox.toml`（全局）或 `.grok/sandbox.toml`（按项目）中创建自定义沙盒配置：

```toml
[profiles.project]
# Start from a built-in profile, then add overrides
extends = "workspace"
restrict_network = true

# Paths the agent can read but NOT write/delete
read_only = ["/data"]

# Additional writable paths
read_write = ["/tmp/scratch"]

# Paths or globs to kernel-deny (read + write/rename, enforced; see notes below)
deny = ["/data/shared-secrets", "**/.env", "**/*.pem"]
```

使用该自定义配置：

```bash
crok --sandbox project
```

自定义配置不能重用内置名称。`--sandbox devbox` 始终运行内置的 `devbox` 配置，遮蔽你定义的任何 `[profiles.devbox]`。

如果用户文件和项目文件对同一个自定义配置给出了不同的定义，Crok 会使用用户配置，并显示启动警告。运行 `/doctor` 可以查看两个文件的位置以及如何解决冲突。完全相同的定义不会产生警告。

### 自定义配置字段

| 字段              | 类型     | 说明                                          |
| ------------------ | -------- | ---------------------------------------------------- |
| `extends`          | 字符串   | 要继承的基础内置配置（`workspace`、`devbox`、`read-only`、`strict`）。省略时默认为 `workspace` |
| `restrict_network` | 布尔值  | 阻止子进程的网络访问             |
| `read_only`        | 字符串[] | 额外的只读路径                           |
| `read_write`       | 字符串[] | 额外的读写路径                           |
| `deny`             | 字符串[] | 由内核拒绝的路径或通配符（读取 + 写入/重命名；见说明）。含有 `*`、`?` 或 `[` 的条目是通配符 |

> **关于 `read_only` / `read_write` 的说明：** 它们是**字面的目录授权**，
> 而不是通配符。末尾的 `/**`（或 `/*`）会被视为其父目录，所以
> `…/cache/**` 授予的是 `…/cache`（单独的 `/**` 授予的是 `/`）。在此之后
> 仍含有 `*`、`?` 或 `[` 的任何条目（例如 `/home/**/cache`，或者
> 名字字面上就是 `dir[1]` 的目录）会被跳过并给出警告——请列出
> 你需要的具体目录，或者把通配符放到 `deny` 下。首尾带有
> 空白的条目同样会被跳过并给出警告：空白在字面路径中是有意义的，
> 所以请修正该条目，而不要依赖自动去除空白。

> **关于 `deny` 的说明：** 非空的 `deny` 列表是**由内核强制执行**的。被拒绝的路径
> 会被**禁止读取，也禁止写入/重命名**，在 macOS 上通过 Seatbelt，在 Linux 上通过 bwrap
> 的覆盖绑定实现，因此被拒绝的路径既不能被读取（通过 `bash`、`grep` 或
> 子智能体），也不能被挪出拒绝集合后在别处读取（
> `mv secret x && cat x` 这种绕过方式已被堵上）。在 **Linux** 上，禁止读取需要
> `bubblewrap`：如果它缺失（或者任何一个 deny 路径无法绑定），Crok
> 会拒绝启动，而不是在被拒绝的路径暴露的情况下运行（`devbox` 只
> 禁止写入 `/data`，仍然会回退到 Landlock）。对**不在** `deny` 中的路径的写入，
> 由你在 `read_write` 中授予的内容控制。

> **`deny` 中的通配符：** 含有 `*`、`?` 或 `[` 的条目是**通配符**。
> 这些字符**始终**表示通配符——要拒绝名称中恰好含有它们的字面文件，
> 请改为指定其父目录。支持的、类似 gitignore 的
> 子集是：
>
> - `*` — 单个路径段内的任意一串字符（遇到 `/` 停止）
> - `?` — 一个路径段内恰好一个字符
> - `**` — 跨越多级目录（作为整个路径段，例如 `**/`、`a/**`）；`**/`
>   也匹配零级目录，所以 `**/.env` 同时匹配 `.env` 和 `sub/.env`
> - `[abc]` / `[a-z]` — 字符类；开头的 `!` **或** `^` 表示取反
>   （`[!a]` 和 `[^a]` 都表示“不是 `a`”）
>
> 花括号选择（`{a,b}`）、反斜杠转义、空路径段（连写的
> `//` 或末尾的 `/`）、`.` 或 `..` 段，以及不常见的字符类
> 形式 `[]…]`（开头是字面 `]`）和 POSIX 的 `[[:…:]]` **都不被支持**，
> 这样两个平台
> 就永远不会对同一个通配符作出不同的解释。使用了不被支持的
> 元字符或格式错误的通配符，会使 Crok 在**两个**平台上都**拒绝启动**（默认
> 关闭）——请把 `*.pem` 和 `*.key` 写成两个单独的条目，
> 而不是 `*.{pem,key}`。
>
> 相对通配符以工作区为锚点；绝对通配符（例如
> `/home/**/.ssh`）以它们的字面前缀为锚点。非通配符条目保持精确路径
> 匹配。相对通配符**只在工作区内**匹配。要拒绝
> 其他位置的文件，请把条目写成绝对路径。其他方面的强制执行
> 因平台而异：
>
> - **macOS 滴水不漏：** 每个通配符都会变成一条在运行时应用的 Seatbelt 正则，
>   所以匹配的文件即使**在 Crok 启动之后才创建**也会被拒绝。
> - **Linux 是尽力而为：** 挂载命名空间无法在运行时展开通配符，所以每个
>   通配符会被展开为**启动时存在**的文件，并对这些文件执行覆盖
>   绑定。**之后**创建的、匹配通配符的文件**不会**被涵盖——对于在 Linux 上
>   必须滴水不漏的任何内容，请写出确切路径。被匹配的符号链接
>   会连同其解析后的目标一起被屏蔽。如果通配符匹配的文件过多，或者其
>   目录树太深或太宽而无法扫描，Crok 会**拒绝
>   启动**，而不是执行不足；错误信息会点出这些通配符以及
>   扫描停止的目录。启动时的扫描从每个通配符的
>   字面前缀开始，并包括被 gitignore 忽略的文件和隐藏文件，因此在非常大的
>   工作区中，请优先使用带锚点的通配符（`certs/**/*.pem` 只扫描 `certs/`），
>   而不是单独的 `**` 模式。

---

## 工作原理

沙盒在启动时用内核原语应用于**整个 crok 进程**——而不是逐条命令包装。这意味着所有工具操作都被涵盖：

- `read_file`、`search_replace`、`list_dir` -- 由 Landlock/Seatbelt 在进程内限制
- `bash` 命令、`grep`（rg）-- 子进程自动继承文件系统限制
- 网络 -- 在 Linux 上，子进程可以通过 seccomp 被阻止；在 macOS 上这是空操作

当**请求**了非 `off` 的沙盒配置时（通过 CLI、`CROK_SANDBOX`、配置或托管要求）：

- 智能体在**进程内**运行，而不是通过共享的 leader，因此在该配置被强制执行时，工具调用都留在这个进程中。如果本来会启用 leader 模式，启动时会有一行说明提示这一点
- 如果内置配置应用失败，Crok 会发出警告并在不强制执行的情况下继续（参见[平台支持](#platform-support)），但仍会拒绝 leader，这样工具就不会被委派到别处
- `crok workspace start`、`restart` 和 `resume` 不可用；`pause`、`stop` 和 `status` 仍然可用

要使用被拒绝的命令，请在选定该配置的来源处禁用它。

沙盒一旦应用就是**不可逆**的。智能体无法在运行时放宽限制。

---

## 恢复会话

会话启动时所用的配置会随会话一起保存，并**在会话的整个生命周期内固定**。当你恢复它时（`crok --resume <id>`、
`crok --continue` 或 `crok -r`），Crok 会自动恢复同一个配置——
因此用 `--sandbox workspace` 启动的会话不会悄悄回到更严格的默认配置下，
导致之前能用的命令无法运行。

恢复**不会**改变会话的沙盒：

- 恢复时省略 `--sandbox`，使用会话保存的配置。
- 传入与保存的配置**一致**的 `--sandbox <profile>` 是允许的。
- 传入与保存的配置**不同**的 `--sandbox <profile>` 会
  **被拒绝并报错**——更改已恢复会话的沙盒是一个安全隐患
  （它可能放宽会话本应受限的访问，
  或者让一个依赖更宽访问权限的会话无法工作）。请启动新会话来使用
  不同的配置。

**新**会话的配置解析顺序：

1. 显式的 `--sandbox <profile>` 标志或 `CROK_SANDBOX` 环境变量
2. 配置中的 `[sandbox] profile`
3. `off`（无沙盒）

---

## 平台支持

| 平台 | 机制 | 最低版本        |
| -------- | --------- | ---------------------- |
| Linux    | Landlock  | 内核 5.13 或更高   |
| macOS    | Seatbelt  | macOS（所有版本）   |

如果无法应用沙盒（例如内核不受支持、缺少权限声明），Crok 会记录一条警告并在不强制执行的情况下继续。例外是显式请求的**自定义配置**：在 **macOS 和 Linux 上**，如果它无法应用（未知的配置、格式错误的 `sandbox.toml`，或者——在 Linux 上——非空 `deny` 却没有可用的 `bubblewrap`），Crok 会拒绝启动，而不是在被拒绝的路径暴露的情况下运行。

---

## 网络限制

在 Linux 上，带有 `restrict_network` 的配置会通过 seccomp 阻止**子进程**（bash 命令、脚本）的网络访问。在 macOS 上，网络阻止是空操作。在进程内发出 HTTP 请求的内置工具（网页搜索、LLM API 调用）永远不受影响——智能体需要网络才能工作。

实际上，在 Linux 上这意味着：

- `web_search`、`web_fetch` 和 LLM API 始终有网络访问
- 启用 `restrict_network` 时，`curl`、`wget` 和 `npm install` 之类的 `bash` 命令会被阻止

---

## Shell 环境策略

沙盒控制子进程可以访问哪些文件和网络。顶层的 `[shell_environment_policy]` 表控制它继承哪些环境变量，这样模型运行的工具命令就读不到恰好存放在你的 shell 环境中的密钥。

```toml
[shell_environment_policy]
inherit = "core"                 # all (default) | core | none
ignore_default_excludes = false  # also drop *KEY* / *SECRET* / *TOKEN*
exclude = ["ACME_*", "CI_*"]     # drop these names
include_only = ["PATH", "HOME"]  # if set, keep only these names
set = { MY_FLAG = "1" }          # force these values
```

Crok 按顺序构建子进程环境：从 `inherit` 开始（`all` 保留一切，`core` 保留一小组平台变量，例如 `PATH` 和 `HOME`，`none` 从空环境开始）；除非 `ignore_default_excludes = true`，否则丢弃内置的密钥模式 `*KEY*`、`*SECRET*` 和 `*TOKEN*`；丢弃任何匹配 `exclude` 的项；应用 `set`；并且当 `include_only` 非空时，只保留匹配的名称。模式是不区分大小写的通配符（`*`、`?`）。

默认值（`inherit = "all"`、`ignore_default_excludes = true`）保持环境不变，因此在你配置策略之前不会有任何改变。在非持久化后端上，该策略也会过滤从你的登录 shell 捕获的变量，所以 `.rc` 文件中的导出无法让密钥绕过 `exclude` 或 `include_only`。持久化 shell 是一个例外：它把策略应用到自己的基础环境，但 `.rc` 文件在登录期间导出的变量是从快照重放的，不会被重新过滤，所以在那里请不要把密钥放在 shell 启动文件中。强制执行涵盖 macOS、Linux 和 Windows 上的 bash 工具和终端。

---

## 事件日志

沙盒事件会被记录到 `~/.crok/sessions` 以便调试。事件包括：

- 已应用的配置（哪个配置、时间戳）
- 违规（试图访问被拒绝的路径）

---

## 何时使用沙盒模式

**在以下情况使用 `workspace`：**

- 在你自己的项目上工作，并且希望有基本的写入保护
- 在共享环境中运行，希望限制更改的范围

**在以下情况定义带 `deny` 列表的自定义配置：**

- 你需要在基础配置之上阻止特定文件（例如 `.env` 或凭据路径）
- 你需要内核强制执行，涵盖 `bash`、`grep` 和子智能体——而不仅仅是 `read_file` 工具

**在以下情况使用 `read-only`：**

- 审查你不信任的代码
- 在没有意外修改风险的情况下探索代码库
- 运行代码分析或审计

**在以下情况使用 `strict`：**

- 分析不受信任的或第三方的代码
- 在对安全敏感的环境中运行
- 你想要最大程度的隔离

**在以下情况跳过沙盒：**

- 智能体需要安装依赖（`npm install`、`pip install`）
- 智能体需要修改工作目录之外的文件
- 你在受信任的环境中工作，并且想要最大的灵活性

---

## 权衡

| 方面      | 无沙盒            | 有沙盒                    |
| ----------- | -------------------------- | ------------------------------- |
| 安全性      | 智能体拥有完整的系统访问权限 | 智能体受配置规则限制 |
| 能力  | 什么都能做            | 受配置限制              |
| 性能 | 无开销                | 开销可忽略              |
| 恢复    | 必须信任智能体       | 由内核强制执行边界      |

沙盒是在操作系统层面强制执行限制的——在 Linux 上通过 Landlock 或挂载命名空间，在 macOS 上通过 Seatbelt——而不是一个单独的虚拟机。
