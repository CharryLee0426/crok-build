# 会话管理

Crok 会自动把每一次对话保存到磁盘。无论你是在 TUI、无头模式还是 agent stdio 中工作，Crok 都会把这些交流记录为一个会话。你可以恢复、回退或压缩它。本文介绍如何管理会话。

---

## 什么是会话

会话是带有完整历史的持久对话。它包含：

- 所有用户提示词和智能体的回复
- 工具调用及其结果
- TODO/任务列表的状态
- 用于撤销之后各轮的回退点
- token 用量和轮次数
- 子智能体会话（启用时）

会话由唯一的会话 ID 标识（由 Crok 生成时是 UUIDv7；客户端可以用 `-s` 提供自己的 ID），并存储在磁盘的 `~/.crok/sessions/` 下。设置 `CROK_HOME` 可以覆盖基础目录；未设置时，Crok 使用 `~/.crok`。

---

## 存储布局

如需可搜索地查看已保存的事件、工具输入/结果、用量和上下文，
请在会话中运行 `/trace`，或在 shell 中运行 `crok trace view <session-id>`。加上
`--html --open` 可获得离线的浏览器报告。见
[智能体追踪浏览器](27-agent-traces.md)。

Crok 把每个会话存放在各自的目录中，并按工作目录分组。它会对工作目录做 URL 编码来命名分组。当编码后的名称超过 255 字节时，则改用一个 slug 加哈希，并把原始路径记录在该分组内的 `.cwd` 文件中。

```
~/.crok/sessions/<encoded-cwd>/<session-id>/
  summary.json            # metadata: summary/title, timestamps, model ID, message counts
  updates.jsonl           # ACP session update stream (conversation + tool calls)
  chat_history.jsonl      # raw chat messages sent to the model
  system_prompt.txt       # the rendered system prompt, as sent to the model
  prompt_context.json     # the inputs the system prompt was rendered from
  tool_definitions.json   # function tools sent on the latest model call (no MCP server__tool entries)
  plan.json               # TODO/task list state
  rewind_points.jsonl     # rewind points for /rewind undo
  signals.json            # session signals (token usage, tool/turn counters)
  feedback.jsonl          # user feedback and ratings
  compaction_checkpoints/ # saved state from compaction (manual or auto)
  subagents/              # per-subagent metadata (meta.json); the child sessions live in the normal sessions tree
```

`summary.json` 是索引条目。它记录会话摘要和生成的标题、模型 ID、创建和更新时间戳、消息数量，以及分叉或恢复的会话所指向的父会话。它还记录最新一轮的摘要和会话回顾，以便列表界面展示它们。`updates.jsonl` 是权威的对话日志，驱动 `/resume` 和会话恢复。`tool_definitions.json` 省略了 MCP 的 `server__tool` 条目，因为模型是通过 `search_tool` 和 `use_tool` 访问它们的，而后两者是列出的。每轮的 token 和费用总数可通过 `crok usage` 获取。

### 会话标题

仪表盘和 `/resume` 中显示的会话标题会根据对话自动生成。提示框边框只有在手动执行 `/rename` 之后才会显示标题，并且在草稿被暂存时与“已暂存”标注一起显示。标题生成在你的第一条提示词之后立即开始，所以会话总有一个标题；之后会在最初的几轮根据整个对话重新生成标题，然后冻结。这样标题可以越过含糊的第一条提示词，反映会话真正的内容，同时之后保持稳定，让你不会弄丢自己的会话。手动 `/rename` 始终优先：一旦你重命名了会话，自动生成就绝不会覆盖它。使用 `/rename --auto` 可以把标题交还给自动生成。

---

## 开始和结束会话

### 新会话

TUI 每次启动都会创建一个新会话。要在会话中途明确地重新开始：

```
/new
```

这会清除当前上下文并开始一段新对话。别名：`/clear`。

### 退出

结束会话并退出 Crok：

```
/quit
```

别名：`/exit`。要离开当前会话但留在 Crok 中，请使用 `/home` 返回欢迎界面。

### 删除当前会话

```
/delete
```

先确认，然后永久删除会话历史。之后返回欢迎界面，如果你是从仪表盘打开该会话的，则返回仪表盘。在 `/resume` 或欢迎界面的会话列表中，依次按 `d` 和 `y`。在[助手仪表板](23-dashboard.md)上，按两次 `Ctrl+X`（或悬停 `[✗]`）会永久删除。

---

## 恢复会话

### 在 TUI 中

使用 `/resume` 命令浏览并恢复之前的会话：

```
/resume
```

这会打开一个会话选择器，列出当前工作区最近的会话。选择一个会话即可恢复它。该命令不带参数。

在选择器中输入会按标题筛选列表，同时在你输入时也搜索对话内容；内容匹配项会出现在“扩展搜索结果”标题之下。按 `Ctrl+/` 可以立即搜索，无需短暂的停顿。

对于此 pager 中实时的顶层会话（父会话和分叉）——切换、重命名、查看、派发或关闭——请使用[助手仪表板](23-dashboard.md)：`/dashboard`（别名 `/sessions`、`/agents-dashboard`）或 `Ctrl+\`。

### 通过命令行

按 ID 或标题恢复指定会话：

```bash
crok --resume <session-id-or-title>
```

不是会话 ID 的值会与当前目录的会话标题进行匹配，忽略字母大小写（简单的小写比较）——在 `/rename` 之后很方便。如果有多个会话标题相同，则唯一一个手动重命名的会话胜过自动生成的重复项；否则命令会报错并列出匹配的 ID。UUID 形式的值始终被视为会话 ID，绝不当作标题。脚本应当优先使用 ID。

不带值运行 `crok --resume` 会恢复当前目录中最近的会话。

### 在欢迎界面

启动 `crok` 时，欢迎界面会列出当前目录最近的会话。选择一个即可恢复。

---

## 分叉与重命名会话

### 分叉

把当前会话分支为一个对等的智能体，它从对话的副本开始：

```
/fork [--worktree|--no-worktree] [directive]
```

传入可选的 `directive` 来设置新会话的第一条提示词。使用 `--worktree` 或 `--no-worktree` 选择分叉是否在新的 git 工作树中运行；两者都省略则每次都会询问。此版本不支持 `--at <turn>` 参数。

### 重命名

重命名当前会话的标题：

```
/rename <title>
/rename --auto
```

别名：`/title`。`/rename --auto` 会清除手动标题并重新启用自动命名。

---

## /rewind 命令

`/rewind`（别名 `/undo`）把对话回退到较早的一轮，丢弃之后的各轮。在那一轮之后对文件所做的更改会原样保留在磁盘上。

```
/rewind
/undo
```

当你运行 `/rewind` 或 `/undo`（或者在空闲、提示框为空且有对话消息时，在 800 毫秒内连按 **Esc Esc**）时，Crok 会：

1. 显示回退点列表（每条用户提示词一个）
2. 让你选择回退到哪个点
3. 把对话历史截断到该点

当**回退前确认**开启时（`/settings` 中的默认值），每次选择都会要求确认（是 / 是，且不再询问 / 否）。**是，且不再询问**会关闭该设置。设置关闭后，选择会立即执行。

**重要：**`/rewind` 不会恢复磁盘上的文件。只会截断对话历史。

---

## /compact 命令

`/compact` 会压缩对话历史以节省上下文窗口空间。在早期消息已不再相关的长会话中使用它。

```
/compact
```

### 自动压缩

当上下文窗口接近上限时，Crok 会自动压缩对话。自动压缩触发时你会看到通知。模型配置中的 `context_window` 设置控制何时达到这个阈值。

---

## /session-info 命令

查看当前会话的详情：

```
/session-info
```

它会显示：

- 会话标题（已设置时）
- Shell 版本
- 身份验证方式
- 会话 ID
- 工作目录
- 模型（编码模型附带模型哈希）
- API 后端和沙盒配置（已设置时）
- 上下文窗口用量（已用和总计 token，以及已用百分比）
- 输出速度：会话的平均值，即自会话开始以来（包括恢复）所有已计时回复的每秒输出 token 数（按生成时间计算）（回复被计时之后才有）

在“会话信息”标签页上，点击某个值即可复制，或拖动选择一个范围（与工具查看器相同的高亮）。`c` 复制会话 ID，`y` 复制整个区块。复制使用与 Crok 其他部分相同的剪贴板路径，包括 `crok wrap`。

---

## 无头会话管理

在无头模式下，你通过命令行参数管理会话：

```bash
# New session each time (default)
crok -p "Hello"

# Resume an existing session by ID or title (errors if it does not exist)
crok -p "Continue where we left off" -r <session-id-or-title>

# Continue the most recent session in the current directory
crok -p "What were we doing?" -c
```

在无头模式下，用 `-r`/`--resume` 恢复已有会话（会话不存在时会报错），或用 `-c`/`--continue` 继续当前目录中最近的会话。非 ID 的值会与当前目录的会话标题进行匹配，忽略字母大小写（在重复项中唯一一个手动重命名的匹配项胜出；其余重复项会报错并给出它们的 ID；UUID 形式的值始终走 ID 路径）——脚本应当把 JSON 输出中的会话 ID（见下文）传给 `-r`。

`-s`/`--session-id` 只用于以一个 **UUID** **创建**新会话（如果该值不是 UUID，或者该 ID 在目标会话目录下已有会话，则会报错）。它**不会**恢复已有会话——那是旧的隐藏 upsert 行为；请改用 `-r`/`-c`。只有在同时传入 `--fork-session` 时才能把 `-s` 与 `-r`/`-c` 组合使用（把历史分叉到新 ID；可选的 `-s` 为子会话指定 UUID）。这与 Claude Code 的防覆盖模型一致（在写入目录下进行客户端预检；顺序使用是可靠的，并发使用同一 ID 则是尽力而为）。

要读回会话 ID，请请求 JSON 输出：

```bash
crok -p "Hello" --output-format json | jq -r '.sessionId'
```

---

## Agent stdio 会话管理

使用 ACP 构建时，会话通过协议方法管理：

```typescript
// Create new session
const { sessionId } = await connection.request("session/new", {
  cwd: "/path/to/project",
  mcpServers: [],
});

// Load existing session
await connection.request("session/load", {
  sessionId: "existing-session-id",
  cwd: "/path/to/project",
  mcpServers: [],
});

// Change a live option (model or reasoning_effort).
// session/new and session/load already return the typed configOptions list.
await connection.request("session/set_config_option", {
  sessionId,
  configId: "model",
  value: { value: "grok-4.6" },
});
```

智能体会自动持久化所有会话更新。客户端可以重新连接并按 ID 加载之前的会话。选项 ID、取值形状以及 leader 模式的 snoop 见[智能体模式](15-agent-mode.md#session-config-options)。

---

## crok sessions 子命令

在命令行中列出或搜索会话。`crok sessions` 需要一个子命令：

```bash
# List recent sessions for the current directory
crok sessions list

# Limit the number of results (default 20)
crok sessions list --limit 50

# Search sessions by keyword (matches titles and prompts)
crok sessions search "rate limit"
```

`crok sessions list` 显示当前工作目录的会话，并按工作树标签分组。每一行列出会话 ID、创建和更新日期、来源状态以及摘要。`crok sessions search` 把本地 SQLite 索引与远程结果结合起来。

---

## crok usage 子命令

打印某个会话持久化保存的 token 和费用用量。请用它来代替读取会话文件：

```bash
# Session totals plus every recorded turn
crok usage <session-id>

# One turn
crok usage <session-id> 3
```

输出是带有 `sessionId`、`updatedAt`、`session` 和 `turns` 的 JSON。指定某一轮时使用同样的结构，`turns` 中只有一个元素。会话总数涵盖整个对话，包括通过恢复或分叉继承的历史。`costUsdTicks` 为每美元 10¹⁰ 个单位（除以 `1e10` 得到美元）。缺少轮次编号会报错。交互式的额度和账单仍在 TUI 的 `/usage` 中。

---

## 工作树会话

在使用子智能体或会话分叉时，Crok 可以为每个会话创建隔离的 git 工作树。每个工作树都有自己的工作目录副本，所以一个会话中的文件更改不会影响另一个会话。

工作树会话在内部通过 `x.ai/git/worktree/*` 扩展方法管理。关键操作：

- **创建**：为隔离的会话创建一个新的工作树
- **应用**：把工作树的更改合并回主工作目录
- **移除**：会话结束后清理工作树

使用 `crok -w -r <session-id>` 可以在全新的工作树中恢复会话。

`crok worktree create [NAME]` 会创建与 `crok -w [NAME]` 相同的工作树，但不启动会话。它会打印会话本应打开的目录。该路径是 stdout 上唯一的输出，所以 `cd "$(crok worktree create my-fix)"` 可以直接使用。默认情况下，工作树从 HEAD 开始，并复制你未提交的更改。传入 `--ref <ref>` 则从某个分支、标签或提交的干净检出开始。如果新工作树中没有你运行命令时所在的目录，例如早于该目录的 `--ref` 检出或被忽略的目录，命令会打印工作树根目录。

### 管理 Grove 重定向

Grove 工作树可以把 `target` 和 `node_modules` 这样被忽略的产物目录重定向到投影树之外的存储。重定向命令把挂载路径作为第一个参数。

```bash
crok worktree redirect list /path/to/worktree
crok worktree redirect list /path/to/worktree --json
crok worktree redirect add /path/to/worktree target bind
crok worktree redirect del /path/to/worktree target
crok worktree redirect fixup /path/to/worktree
crok worktree redirect unmount /path/to/worktree target
```

`list` 会打印 `repo_path`、`type`、`mechanism`、`target`、`source` 和 `state`。运行 `unmount` 时不带仓库相对路径，会撤下该挂载上的所有重定向。使用 `fixup --force` 来替换 Grove 拥有的残留。使用 `fixup --strict` 来拒绝已有内容的普通目录。


```bash
crok clone https://example.com/org/repo.git --redirect-ignored
crok clone https://example.com/org/repo.git \
  --redirect-ignored --redirect-dir build --redirect-dir '**/node_modules'
crok clone https://example.com/org/repo.git --no-redirects
```

`GROVE_REDIRECTS=0` 仍然是运行时的紧急开关。Crok 不会把这个开关保存为该克隆的重定向选择。

### 检查磁盘用量

`crok du`（别名：`crok disk-usage`）报告 crok 主目录（`~/.crok`）占用的磁盘空间。它按从大到小列出每个顶层目录，然后列出每个工作树的大小、类型、存在时间、标签和路径。注册表中没有跟踪的工作树显示为 `untracked`。传入 `--json` 可得到同样的报告，以机器可读的形式输出。

```text
Disk usage for ~/.crok
    412.3 GB  worktrees
      1.2 GB  sessions
    412.0 MB  (top-level files)
    413.9 GB  total
  Worktree clones share storage with their source, so the total can exceed real disk use.

Worktrees
        SIZE  TYPE                AGE        LABEL  PATH
    380.0 GB  session             12d ago    my-fix ~/.crok/worktrees/xai/worktree-abc
     32.3 GB  untracked (session) 40d ago           ~/.crok/worktrees/xai/worktree-old

To reclaim space, run `crok worktree gc --max-age 7d --dry-run`, then the same command without `--dry-run`. Without `--max-age`, gc expires nothing, and it keeps a worktree whose work it cannot find elsewhere, naming each one.
Untracked rows are not in the registry, so gc never visits them. Remove one with `crok worktree rm --dry-run <path>`, then without `--dry-run`.
```

在 crok 主目录的表格之后，`crok du` 可能会打印 **Redirections**、**Orphaned redirections** 和 **Unattributed redirect directories**。这些字节存放在 Grove 的逃逸隔离区中，不计入 crok 主目录的总数。如果扫描结果为空，则不打印任何内容。用 `crok worktree clean-artifacts` 回收一个在用的隔离区。用 `crok du --clean --yes` 清除在用的隔离区以及已证实的孤儿。用 `crok du --clean-orphaned --yes` 只删除已证实的孤儿。

`AGE` 是 `crok worktree gc` 所衡量的值：自工作树上次被访问以来的时间，或者自创建以来的时间（取较近者）。会话和智能体的活动会更新它；在该目录中一直开着的 shell 或编辑器则不会。未跟踪的工作树没有注册表条目，所以它的存在时间取自其下最新的文件。

大小在 Unix 上是物理块计数，在其他系统上是逻辑文件大小，与 `crok worktree show` 报告的一致。工作树克隆与其来源共享存储，每个副本都按完整大小计算，所以总数可能同时超过 `du -sh` 和实际使用的空间。当总数超过卷上已用空间时，报告会这样说明。`--json` 以 `volume_capacity_bytes` 和 `volume_available_bytes` 给出同样的数字。

该报告只测量单个文件系统，即存放 crok 主目录的那个。位于其他文件系统上的目录不计入总数，而是计入 `other_filesystem_dirs`，它的工作树行大小显示为 `-`（`--json` 中为 `null`）。指向目录的顶层符号链接，例如被迁移的 `worktrees`，会计入 `unfollowed_dir_symlinks`；它的目标不计入总数，不过其下的各行仍会计算大小。报告无法读取的目录和条目分别计入 `unreadable_dirs` 和 `unstatable_entries`。运行 `RUST_LOG=debug crok du` 可以指明每一个。

`--json` 中的每个工作树行还带有以 unix 秒表示的 `created_at`、`last_accessed_at` 和 `last_modified_at`，以及 `repo_name` 和 `git_ref`。未跟踪的行中，注册表字段为 `null`。`git_ref` 是工作树注册时记录的分支，而不是现在检出的分支。

当注册表不可用时，每一行都显示为 `untracked`，报告会指明原因。`--json` 的 `registry` 字段携带同样的值：`read`、`absent`、`busy`、`unopenable` 或 `corrupt`。`busy` 的注册表被另一个进程占用，请重试。`unopenable` 表示存在权限或 I/O 问题，请检查该文件。只有 `corrupt` 需要删除：请删除报告指明的文件，然后运行 `crok worktree db rebuild`。

要回收空间，请运行 `crok worktree gc --max-age 7d`，它会移除存在时间超过你所给时长的被跟踪工作树。没有 `--max-age` 时，gc 不会让任何东西过期，并且只会处理注册表跟踪的工作树。用 `crok worktree rm <path>` 移除未跟踪的工作树。这两个命令都支持 `--dry-run` 并报告它们将会做什么：gc 统计它将移除的工作树数量，`rm` 则指出路径。

每次运行大约在一分钟内尽可能多地评判工作树，因为同样的过程会在你的会话旁按定时器运行，而且读取整个工作树并不是没有代价的。没来得及处理的会计为 `Not judged this pass`，等待下一次运行，所以在要回收的内容很多的机器上，请重复运行 gc，直到这个数字为零。

在移除过期的工作树之前，gc 会检查移除是否会毁掉工作成果：未提交、未跟踪或被忽略的文件，没有任何存活引用持有的提交，或者只保存在该工作树 git 目录中的状态。无法检查的工作树同样会被保留。报告会统计被保留的工作树并指明原因，与被存活进程拦下的那些分开统计。`--force` 不会跳过这项检查，而 `crok worktree rm` 不适用这项检查：它会移除你指定的路径。

被忽略的文件算作工作成果，只有一个例外：仓库自己的忽略规则所排除的目录，并且它要么带有工具的缓存标记，要么以其输出目录之一命名（`target`、`node_modules`、`.venv` 等）。仅凭名称永远不够，所以一个没有人排除的手写 `build/` 仍然会让该工作树被保留。

只有工作树自己的 reflog 提到的提交（`reset --hard` 或修订提交后留下的就是这种），会在该工作树所来自的仓库中获得一个持久的名称，位于 `refs/grok/reclaimed/<worktree>/<commit>` 之下。Git 在清理时把 reflog 算作可达性，所以如果没有这个名称，移除工作树就会让该提交变得不可达。用 `git log refs/grok/reclaimed/` 和 `git branch <name> <commit>` 来找回其中一个。

这些名称不会不断累积。每次 gc 都会丢弃那些不再保存任何内容的名称：该提交现在已经可以从真正的引用到达，或者已经超过 30 天。报告把它们计为 `names_collected`。

---

## 会话存储详情

### 持久化格式

Crok 把对话存储为以换行分隔的 JSON（JSONL）。`updates.jsonl` 中的每一行都是一个自包含的 ACP 会话更新事件。这种格式支持：

- 增量写入（会话期间只追加）
- 高效的流式读取（用于会话恢复）
- 易于调试（每一行都是合法的 JSON）

较小的状态文件——`summary.json`、`plan.json` 和 `signals.json`——是普通 JSON，而不是 JSONL。JSONL 是会话内容的事实来源；`crok sessions search` 还会在会话标题和提示词上维护一个本地 SQLite FTS5 索引，以便快速进行关键词搜索。

### 会话元数据

`summary.json` 记录的字段包括：

- `info`——会话 ID 和工作目录
- `session_summary` 和 `generated_title`——会话摘要及其由模型生成的标题
- `title_is_manual`——当标题由手动 `/rename` 设置时为 true（因此自动生成不会去动它）
- `created_at` 和 `updated_at`——创建和最后更新的时间戳
- `num_messages` 和 `num_chat_messages`——更新数量和聊天消息数量
- `current_model_id`——正在使用的模型
- `parent_session_id`——分叉或恢复所对应的来源会话
- `agent_name`——具名智能体只持久化这一项；内联的 `--agent-profile` 会话还会持久化 `agent_profile` JSON
- `last_turn_summary`——最近一轮的极简摘要
- `last_recap`——最新会话回顾的有限预览

### 磁盘用量

在长会话中，会话历史（`updates.jsonl`、`chat_history.jsonl`）占据了磁盘用量的大头。使用 `/compact` 可以减小历史的大小。

---

## 小贴士

- 当前上下文不再相关时，用 `/new` 重新开始。
- 在长会话中主动使用 `/compact`，以保持上下文窗口的有效性。
- 用 `/rewind` 撤销错误；它会把对话回退到较早的一轮（被移除各轮产生的文件更改会原样保留）。
- 在无头模式下，从 JSON 输出中获取 `sessionId` 并传给 `-r`，即可构建保持上下文的多步骤自动化。
- 查看 `/session-info` 了解已经用掉了多少上下文窗口。
