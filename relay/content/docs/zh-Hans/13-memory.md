# 跨会话记忆

记忆让 Crok 能够回忆起早先会话中的事实、决策和模式。Crok 会为你保存的信息建立索引并自动搜索，因此新会话可以复用相关的上下文。

---

## 什么是记忆？

没有记忆时，每个 Crok 会话都从零开始：模型对之前的会话一无所知。启用记忆后，Crok 可以：

- 回忆你之前说明过的项目约定。
- 复用奏效的调试步骤。
- 把架构决策延续到后续会话。
- 避免重复询问它已经有答案的问题。

记忆是实验性功能，默认关闭。

### 记忆如何组织

记忆有两个作用域。全局记忆保存适用于你所有项目的事实；
工作区记忆保存关于某一个仓库的事实。同一仓库的克隆和
工作树共享同一个工作区作用域。

每个作用域都把知识保存为普通的 Markdown 文件。`topics/` 存放
整理过的笔记，每个主题一个文件，是 Crok 在会话开始时读取的内容。
每一轮之后捕获的新事实（包括你在一轮结束前停止的那一轮）会以小型观察记录的形式落地，
之后的整合过程（`/dream`）会把它们并入主题。两个作用域的、
有上限的生成索引会在每个会话中向模型的上下文注入一次，
以便它决定打开哪些主题。

你用 Crok Build 早期版本记录的笔记会在更新后第一次打开工作区时
自动迁移过来：早期笔记的每个小节都会成为一个主题，而名称与已有主题
相符的小节会追加到该主题中，位于“From earlier sessions”标题之下。早期的
文件保持原样不动。

记忆的产品遥测只包含固定的枚举值、布尔值、计数和
时长。从不包含提示词、陈述、主题名、关键词、
路径、模型输出或自由格式的错误。

---

## 启用记忆

### 配置（持久）

```toml
# ~/.crok/config.toml
[memory]
enabled = true
```

### 环境变量

```bash
export CROK_MEMORY=1
crok
```

### 强制禁用

即使 TOML 或远程设置启用了记忆，也要为整个进程禁用它：

```bash
export CROK_MEMORY=0
```

### 会话中途切换

无需重启，即可在会话期间开启或关闭记忆：打开 `/memory`
并按 `t`。

该开关只作用于当前会话——它不会持久化到 `config.toml`，并且双向都可用：以 `[memory] enabled = true` 启动的会话可以关闭记忆，以 `[memory] enabled = false` 启动的会话可以开启记忆。新会话仍然遵循 `config.toml`。关闭会移除对记忆工具的访问以及系统提示词中的记忆说明，但会保留磁盘上已有的文件。开启会重新初始化记忆存储、注册记忆工具、恢复记忆说明，并在下一轮注入记忆索引。开启记忆会等待正在进行的轮次完成。

该开关无法覆盖进程级的强制禁用（`--no-memory` 或 `CROK_MEMORY=0`）；它们会在整个会话中隐藏 `/memory`。

### 优先级顺序

1. 进程级的强制禁用（`--no-memory` 兼容参数或
   `CROK_MEMORY=0`）会关闭记忆。
2. 生效的 TOML 中显式的 `[memory] enabled = false` 会关闭记忆，
   包括托管远程设置启用的任何内容。`/memory` 中的 `t`
   开关仍然可以为当前会话开启它。
3. 否则，记忆由 `CROK_MEMORY=1`、`[memory] enabled = true`
   或托管远程设置启用。

面向运维人员的分阶段发布和紧急开关控制记录在
内部加固说明中，不在此处。

---

## 记忆如何存储

当 v2 开启时（`[memory_v2] enabled`），每个作用域把 Markdown 存储在 `~/.crok/memory-v2/` 下：`topics/` 存放整理过的笔记，`observations/_inbox/` 存放新事实。当 v2 关闭而旧版记忆开启时，文件位于 `~/.crok/memory/` 下（`MEMORY.md` 加上经哈希命名的工作区目录）。`[memory] enabled` 和 `[memory_v2] enabled` 默认都是关闭。

---

## 自动保存

会话结束时，Crok 会把一份结构化的元数据摘要保存到该会话当天的日志中。摘要包含：

- 消息数量（用户、助手和工具结果）。
- 主题：会话中前几条有实质内容的用户提示词，最多五条。
- 会话的日期和时间（UTC）。

Crok 根据对话元数据构建摘要，不调用 LLM，也不增加延迟。对于琐碎的会话——有实质内容的提示词少于三条，或用户文本少于 50 字节——Crok 会跳过保存。

摘要不会记录工具使用、文件路径或 shell 命令。会话 ID 是日志文件名的一部分。要关闭自动保存，请设置 `session.save_on_end = false`。若想更丰富地捕获决策、模式和推理过程，请使用 `/flush`。

---

## 用 /flush 保存丰富的知识

若想更丰富地捕获——决策、模式、调试工作流、API 发现——请在 TUI 中使用 `/flush`：

```
/flush
```

它会触发由 LLM 生成的、针对当前会话最重要内容的摘要，并把它写入带日期的会话日志。该摘要会被索引，并在未来的会话中可供搜索。

当你想保留重要上下文时，请使用 `/flush`：
- 在压缩之前（压缩会丢弃旧的对话轮次）
- 在一次富有成效的调试会话结束时
- 在发现重要的模式或约定之后

---

## 使用记忆

### 记住

让 Crok 记住某件事，它会把笔记追加到 `MEMORY.md` 文件中——针对项目的内容写入工作区文件，跨项目的偏好则写入全局的 `~/.crok/memory/MEMORY.md`：

```
> remember to always open PR links after pushing
```

Crok 会把条目作为持久的陈述记录在有条理的标题下，例如 `## Preferences`、`## Project Context` 或 `## Debugging`。文件监视器会在下一次记忆搜索时对改动重新建立索引，所以新条目在当前会话内就可以搜索到。

你也可以直接用 `/remember` 命令保存笔记：

```
/remember always open PR links after pushing
```

不带文本运行 `/remember` 会进入记住模式，你输入的下一行会成为笔记。无论哪种方式，Crok 都会打开一个审阅面板显示该笔记（还有一个可选的改写版本，可用 `Tab` 切换）；只有在你确认之后才会写入笔记。保存后，Crok 会显示 `Memory saved to ~/.crok/memory/MEMORY.md`。

### 忘记

让 Crok 忘记某件事，它会找到并删除匹配的条目：

```
> forget the snake_case convention
```

忘记是尽力而为的：模型会搜索记忆并删除匹配的条目。若要确保删除，请直接编辑 `~/.crok/memory/` 下的文件，自己删除该条目。要找到文件，请打开 `/memory` 浏览器并按 `y` 复制其路径。

### 回忆

询问 Crok 记得什么：

```
> what do you remember?
```

Crok 会搜索所有记忆文件，并按来源分组总结它所知道的内容：全局偏好、项目专属知识和会话历史。使用 `/memory` 可以浏览原始文件。

### 直接编辑

你可以直接编辑 `~/.crok/memory/` 下的记忆文件。文件监视器会在下一次记忆搜索时对你的改动重新建立索引。使用 `/flush` 立即保存当前会话，使用 `/dream` 把会话日志整合成有条理的主题。

---

## 用 /memory 浏览记忆

`/memory` 命令会打开一个显示所有记忆文件的弹窗：

```
/memory
```

文件按作用域分组：
- **全局**——跨项目的记忆（`MEMORY.md`）。
- **工作区**——项目专属的记忆（`MEMORY.md`）。
- **会话**——每个会话的摘要，按时间倒序排列。

弹窗采用分栏布局：左边是文件列表，右边是只读的内容预览。预览会随着你在列表中移动而更新。

### 键盘快捷键

| 按键 | 操作 |
|-----|--------|
| `↑`/`↓` 或 `j`/`k` | 在文件列表中移动 |
| `PgUp`/`PgDn` | 跳过 10 个条目 |
| `/` | 筛选文件列表 |
| `Enter` | 阅读所选笔记：预览获得键盘焦点（方向键、`PgUp`/`PgDn`、`Home`/`End` 可滚动它） |
| `y` | 把所选文件的路径复制到剪贴板 |
| `x` | 删除所选笔记（再按一次 `x` 确认） |
| `t` | 开启或关闭记忆 |
| `Ctrl+F` | 切换全屏 |
| `Esc` | 关闭弹窗，或离开筛选或预览的焦点 |

筛选会匹配笔记名称和笔记内容；用空格分隔的多个词必须全部匹配。筛选时，预览会滚动到第一个匹配处。如果没有任何匹配，列表会这样提示；`Backspace` 清除筛选。

预览窗格是只读的。可以用鼠标滚轮、拖动它的滚动条，或在按 `Enter` 之后用键盘来滚动它。在预览文本上拖动即可把该文本复制到剪贴板；每次复制都会在文件列表下方短暂显示一条消息作为确认。生成的 `MEMORY.md` 索引无法删除。

当记忆弹窗的内容区域小于 64 列时，弹窗只显示文件列表并隐藏大小列；按 `Enter` 以全宽阅读所选笔记，按 `Esc` 返回列表。

你也可以从命令面板打开 `/memory`。

---

## 记忆通知

当你用 `/remember` 保存笔记时，Crok 会在滚动回看中确认：

```
Memory saved to ~/.crok/memory/MEMORY.md
```

后台保存——自动写入、自动 Dream 和会话结束时的保存——静默运行，不会在滚动回看中发布消息。当你自己运行 `/flush` 和 `/dream` 时，它们会在滚动回看中报告结果。随时可以用 `/memory` 浏览 Crok 保存的内容。

---

## 用 /dream 进行 Dream 整合

`/dream` 命令会把零散的记忆片段整合成有条理的主题：

```
/dream
```

Dream 会把单个会话日志和记忆条目重新组织成连贯、去重的知识库，随着时间推移减少噪声并提高搜索质量。`/dream` 需要启用记忆。

### 自动 Dream

Dream 也会自动运行。默认情况下，Crok 会在启动时以及会话期间定期检查整合的触发条件，并在经过足够时间、积累了足够多的会话之后运行 Dream：

```toml
[memory.dream]
enabled = true     # Run automatic consolidation (default: true)
min_hours = 24     # Minimum hours between consolidations
min_sessions = 5   # Minimum sessions since the last consolidation
check_interval_secs = 3600 # Also check the gates hourly
```

---

## 记忆如何影响提示词

### 第一轮注入

在每个会话的第一轮，Crok 会自动搜索与当前项目相关的记忆内容，并把它作为上下文注入。这意味着 Crok 无需提醒就带着之前会话的知识开始工作。

第一轮注入可以配置：

```toml
[memory.initial_injection]
enabled = true     # Enable or disable first-turn injection
min_score = 0.9    # Score threshold for first-turn injection
```

### 压缩之后

自动压缩之后也会搜索记忆，以找回可能已被丢弃的相关上下文。

---

## 记忆搜索

Crok 会自动搜索记忆，但你也可以在聊天中手动触发搜索：

```
Search memory for "auth middleware patterns"
Read my workspace MEMORY.md
```

模型可以使用两个记忆工具：
- `memory_search`——在所有记忆中搜索
- `memory_get`——按路径读取指定的记忆文件

### 搜索评分

默认的嵌入模型未设置，所以记忆以仅全文检索的模式启动。如果你配置了嵌入模型，搜索会把向量相似度（权重 `0.7`）与 BM25 文本相似度（权重 `0.3`）结合起来。结果会按最低分数阈值过滤（默认：`0.7`）。

### 来源权重

每个记忆来源都有一个权重乘数作用于其分数。所有来源默认都是 `1.0`，你可以在 `[memory.search.source_weights]` 下调整其中任何一个：

| 来源 | 权重 | 描述 |
|--------|--------|-------------|
| `workspace` | 1.0 | 项目专属的记忆 |
| `session` | 1.0 | 会话日志 |
| `global` | 1.0 | 跨项目的记忆 |

### 时间衰减

会话记忆会随时间衰减，因此较新的会话会被优先考虑：

```toml
[memory.search.temporal_decay]
enabled = true           # Enable time-based decay
half_life_days = 30.0    # Score halves after this many days
```

只有会话片段会衰减。全局和工作区记忆不受影响，因为它们包含整理过的长期知识。

### MMR（最大边际相关性）

MMR 重排会惩罚冗余的结果，以提高多样性：

```toml
[memory.search.mmr]
enabled = true           # Enable diversity re-ranking
lambda = 0.7             # 0.0 = max diversity, 1.0 = pure relevance
```

---

## 命令行命令

`crok memory` 命令可在 shell 中管理记忆。它有一个子命令 `clear`：

```bash
# Clear workspace memory (MEMORY.md, sessions/, and index.sqlite). This is the default scope.
crok memory clear

# The same scope, stated explicitly
crok memory clear --workspace

# Clear the global MEMORY.md
crok memory clear --global

# Clear both workspace and global memory
crok memory clear --all

# Skip the confirmation prompt (-y is the short form)
crok memory clear --yes
```

要在 shell 中编辑记忆，请直接在编辑器中打开这些文件——例如 `$EDITOR ~/.crok/memory/MEMORY.md`。

---

## 配置参考

### 核心设置（`[memory]`）

| 键 | 默认值 | 描述 |
|-----|---------|-------------|
| `enabled` | `false` | 启用记忆 |
| `session.save_on_end` | `true` | 会话结束时写入元数据摘要 |
| `watcher.enabled` | `true` | 监视 `~/.crok/memory/` 的外部编辑并重新建立索引 |

### 索引设置（`[memory.index]`）

| 键 | 默认值 | 描述 |
|-----|---------|-------------|
| `max_chunk_chars` | `1600` | 分块的最大字符数 |
| `chunk_overlap_chars` | `320` | 分块之间重叠的字符数 |

### 嵌入设置（`[memory.embedding]`）

| 键 | 默认值 | 描述 |
|-----|---------|-------------|
| `provider` | `"api"` | 嵌入提供方（目前为 `"api"`） |
| `model` | 未设置 | 嵌入模型名称。未设置或为 `""` 时使用仅全文检索。 |
| `dimensions` | `1024` | 嵌入向量的维度 |

### 搜索设置（`[memory.search]`）

| 键 | 默认值 | 描述 |
|-----|---------|-------------|
| `max_results` | `6` | 搜索结果的最大数量 |
| `min_score` | `0.7` | 最低相关性分数 |
| `vector_weight` | `0.7` | 向量相似度的权重 |
| `text_weight` | `0.3` | BM25 文本相似度的权重 |

### 初始注入设置（`[memory.initial_injection]`）

| 键 | 默认值 | 描述 |
|-----|---------|-------------|
| `enabled` | `true` | 启用第一轮记忆注入 |
| `min_score` | `0.9` | 第一轮结果的分数阈值 |

### Dream 设置（`[memory.dream]`）

| 键 | 默认值 | 描述 |
|-----|---------|-------------|
| `enabled` | `true` | 启用自动 Dream 整合 |
| `min_hours` | `24` | 两次整合之间的最少小时数 |
| `min_sessions` | `5` | 自上次整合以来的最少会话数 |
| `stale_lock_secs` | `3600` | 过期的整合锁被回收之前的秒数 |
| `check_interval_secs` | `3600` | 定期检查 Dream 触发条件的间隔（秒）。设为 `0` 可禁用定期检查。 |

### 写入设置（`[compaction.memory_flush]`）

写入在 `[compaction]` 下配置，而不是 `[memory]`，因为它是一种压缩行为。

| 键 | 默认值 | 描述 |
|-----|---------|-------------|
| `enabled` | `true` | 启用压缩前的记忆写入 |
| `soft_threshold_tokens` | `4000` | 在压缩阈值之前触发写入的 token 余量 |
| `max_flush_write_chars` | `8000` | 一次写入最多可向记忆写入的字符数 |
| `flush_model` | 未设置 | 写入轮次所用的模型。未设置或为 `""` 时，Crok 使用会话的主模型。 |
| `idle_timeout_secs` | `300` | 后台写入之前的空闲秒数。设为 `0` 可禁用空闲写入。 |
| `semantic_dedup_threshold` | 未设置 | 对写入内容去重的余弦相似度阈值。未设置时默认为 `0.92`。 |

### 清理设置（`[compaction.pruning]`）

清理在 `[compaction]` 下配置，而不是 `[memory]`，因为它是一种压缩行为。

| 键 | 默认值 | 描述 |
|-----|---------|-------------|
| `enabled` | `true` | 启用工具结果清理 |
| `keep_last_n_turns` | `3` | 其工具结果永不被清理的最近轮次数 |
| `soft_trim_threshold` | `4000` | 超过该字符数的旧工具结果会被软裁剪 |
| `soft_trim_head` | `1500` | 软裁剪后的结果保留的开头字符数 |
| `soft_trim_tail` | `1500` | 软裁剪后的结果保留的结尾字符数 |
| `hard_clear_age_turns` | `10` | 超过该轮龄后，工具结果会被替换为占位符 |
| `prune_every_n_turns` | `5` | 仅在每第 N 个提示词时清理。清理会改写旧的工具结果，之后提供方的提示词缓存在第一处被改写的位置之后就什么都不剩，所以从那里开始的对话会作为新输入计费一次。`1` 表示每个提示词都清理 |

---

## 记忆陈旧提示

当某条会话记忆很旧时，Crok 会在搜索结果中为它附上陈旧提示。越旧的结果，提醒你在依赖它们之前先核实当前状态的语气越强。这些提示帮助你发现可能已经不准确的已存事实。全局和工作区记忆从不附带陈旧提示，因为它们保存的是整理过的长期知识。

---

## 文件监视器

默认情况下，Crok 会监视 `~/.crok/memory/` 的外部文件变化。如果你直接编辑记忆文件（例如在编辑器中），这些改动会在下一次记忆搜索时被自动采纳：

- 新建或修改的文件会重新建立索引。
- 被删除的文件，其过期的分块会从索引中移除。

```toml
[memory.watcher]
enabled = true    # default
```

---

## 故障排查

### 记忆不起作用

1. 确认记忆已启用：查看 `crok inspect` 的输出。
2. 检查生效的 TOML 中的 `CROK_MEMORY` 或 `[memory] enabled`。
3. 检查是否有 `CROK_MEMORY=0` 或已弃用的兼容参数覆盖了配置。

### 记忆没有出现在会话中

记忆是在第一轮注入的。如果你在启用记忆之前就启动了会话，请用 `/new` 开启一个新会话。

### 查看记忆文件

在 TUI 中使用 `/memory` 可以浏览所有记忆文件并预览。你也可以直接访问它们：

```bash
ls ~/.crok/memory/
cat ~/.crok/memory/MEMORY.md
$EDITOR ~/.crok/memory/MEMORY.md
```

### 调试日志

```bash
RUST_LOG=debug CROK_LOG_FILE=/tmp/crok.log crok
grep "memory" /tmp/crok.log
```
