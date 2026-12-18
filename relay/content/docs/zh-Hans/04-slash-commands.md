# 斜杠命令

在提示框中输入 `/` 即可打开命令菜单。输入时会进行模糊匹配，选中某个命令后会立即运行。

命令有两个来源：由智能体后端（xai-grok-shell）处理的 **shell 内置命令**，以及由 pager 前端（xai-grok-pager）处理的 **pager 内置命令**。两者出现在同一个菜单中，任何启用且带有 `user-invocable: true` 的技能也会出现在其中。如果某个技能与内置名称（例如 `help`）重名，内置命令保留 `/help`，技能则仍可通过 `/plugin-name:help` 使用——菜单会为两者都加上标记，让冲突一目了然。

下面的每个命令都会在有别名时列出别名。少数命令只有在某项功能或会话状态启用时才会出现，这些情况会在行文中注明。菜单还会按渲染模式过滤——见 [`/minimal` 和 `/fullscreen`](#minimal-and-fullscreen)。

---

## 会话管理

### `/new`

开始一个新会话并清除当前对话。别名：`/clear`。

### `/resume`

打开会话选择器，从磁盘重新加载之前的会话。

### `/dashboard`

打开[助手仪表板](23-dashboard.md)：此 pager 中所有顶层会话的实时名单（查看、回复、派发、置顶、重命名、停止、接入）。别名：`/agents-dashboard`、`/sessions`。

不要与 `/config-agents`（别名 `/agents`）混淆，后者管理智能体*定义*和角色。在 minimal 模式下隐藏；可用 `CROK_AGENT_DASHBOARD=0` 或 `[dashboard].enabled = false` 禁用。

### `/compact`

压缩对话历史，以回收上下文窗口空间。

当上下文窗口达到 85% 时，Crok 也会自动压缩（可用 `[session] auto_compact_threshold_percent` 调整）。

### `/context`

显示上下文窗口被划分为系统提示词、消息、推理/开销和空闲几部分。
工具定义、技能和 MCP 服务器这几行已经计入这些总数。

### `/session-info`

显示会话详情——身份验证方式、模型、轮次数、上下文用量，以及会话的平均输出速度。别名：`/status`、`/info`。点击某个值或拖动选择即可复制；`c` 复制会话 ID，`y` 复制整个区块。

### `/fork`

把当前会话分支为一个新的智能体，保留到此为止的历史。

### `/rewind`（别名：`/undo`）

把对话回滚到较早的一轮，并丢弃其后的全部内容。`/undo` 是同一个命令。

### `/copy`

把最近一条回复的 Markdown 源文本复制到剪贴板。传入数字可改为复制倒数第 N 条回复，传入文件路径则把文本写入文件而不是剪贴板（通过 SSH 时很方便，因为本地剪贴板往往无法访问）。

```
/copy
/copy 2
/copy out.txt
/copy 2 ~/exports/last-reply.md
```

每次复制还会写入一个备份文件——默认是 `~/.crok/last-copy.txt`，设置了 `CROK_COPY_FILE` 时则用它。确认成功的复制会短暂弹出提示（例如 `Copied!`）。未经确认的 OSC 52 传送和剪贴板无法访问时的回退方案会给出备份路径，方便你找回文本。

### `/export`

把对话导出到文件或剪贴板。

### `/trace`

不离开 TUI 即可打开当前会话的追踪浏览器。它在时间线上展示已记录的转录，系统、用户、推理、助手和工具条目各占一条泳道；每个条形跨越该条目记录的执行时间。选中一个条目即可阅读它的内容、工具输入与输出以及原始记录。按 `v` 查看所有原始记录（包括阶段变化和流式分块），按 `r` 为运行中的会话重新取一份快照，按 `Esc` 或 `q` 返回对话。仅限全屏。见[智能体追踪浏览器](27-agent-traces.md)。

### `/git-graph`

不离开 TUI 即可浏览你所在仓库的提交图。每个分支各占一条彩色泳道，合并与分叉由圆角线条连接；`●` 是提交，`○` 是合并，`◉` 是 HEAD 所指的提交，`◌` 是你尚未提交的更改。每一行显示分支和标签、标题、作者、时间和短哈希；所选提交的完整信息、父提交以及更改的文件（含新增和删除的行数）会显示在列表旁边，在窄终端上则替换列表显示（`Tab`）。按 `/` 搜索标题、作者、哈希和分支名（`n`/`N` 跳到下一个和上一个匹配），按 `a` 在所有分支和当前分支之间切换，按 `m` 读取更多历史，按 `r` 重新加载，按 `Esc` 或 `q` 返回对话。别名：`/graph`、`/gitgraph`。仅限全屏。

### `/quit`

退出应用。别名：`/exit`。

### `/home`

离开当前会话并返回欢迎界面。别名：`/welcome`。

### `/delete`

删除当前会话的历史。会先确认。在清除历史之前会停止所有正在运行的轮次、后台任务和子智能体。之后返回欢迎界面，如果你是从仪表盘打开该会话的，则返回仪表盘。

要删除一个你不在其中的会话，请打开 `/resume` 或欢迎界面的会话列表，依次按 `d` 和 `y`。在仪表盘上，按两次 `Ctrl+X` 或点击 `[✗]`。

### `/rename`

重命名当前会话。别名：`/title`。

```
/rename new session title
/rename --auto
```

`--auto` 会取消手动标题的固定，让自动命名恢复。它只适用于 Build 会话——聊天对话没有本地自动命名功能。它必须是唯一的参数（`/rename --auto Something` 会报错）。无法通过这个命令把会话命名为 `--auto`；这种极端情况请使用仪表盘的重命名编辑器（`Ctrl+R`）。

### `/recap`

把到目前为止的会话（“我做到哪儿了”）总结成一行简短的滚动回看内容，不会向模型对话中添加任何东西。别名：`/summarize`。在 shell 启用会话回顾时显示。

### `/transcript`

把当前会话的完整转录渲染成一个临时 Markdown 文件，并在 `$PAGER`（默认 `less`）中打开。别名：`/log`。全屏和 minimal 模式下都可使用。

### `/tasks`

在滚动回看中以只读摘要的形式列出正在运行的后台命令、子智能体和计划任务。全屏和 minimal 模式下都可使用。

### `/queue`

在滚动回看中以只读摘要的形式列出排在当前运行轮次之后的提示词。全屏和 minimal 模式下都可使用。

### `/find`

在对话的滚动回看中搜索文本并在匹配项之间跳转（`n`/`N` 或方向键，`Enter` 跳转，`Esc` 关闭）。仅限全屏；在 Vim 模式下，焦点位于滚动回看时按 `/` 会打开同样的搜索。

### `/jump`

打开一个选择器，列出当前会话中你的提示词，可直接跳到任意一轮。仅限全屏。

### `/cd [path]`

更改从[助手仪表板](23-dashboard.md)派生新会话时所用的工作目录。不带参数时，打开仪表盘的位置选择器。仅限仪表盘。

### `/share`

通过公开链接分享当前会话（此版本中暂时禁用）。

---

## 模型与模式

### `/model <name>`

切换模型。接受模型 ID 或显示名称（不区分大小写）。当模型提供多种上下文窗口时，你可以接着添加窗口大小。对于推理模型，最后还可以添加推理强度级别。选择器按同样的顺序询问：模型，然后是窗口，再是强度。别名：`/m`。

```
/model grok-4.6
/model Grok 4.6
/model Reasoning X high
/model Reasoning X 500k high
```

### `/effort <level>`

在**当前**模型上设置推理强度，无需重新选择模型。级别为 `low`、`medium`、`high` 和 `xhigh`，并且只有当前模型支持推理强度时才适用。

```
/effort high
```

### `/context-window <size>`

为当前模型设置上下文窗口。只有模型支持多种大小时才会列出此命令。它接受简短标签或原始 token 数。该选择在整个会话期间有效，并会延续到支持相同大小的新模型。小于当前用量的大小会触发一次自动压缩。

```
/context-window 500k
/context-window 256000
```

### `/always-approve` 和 `/auto`

两者都是权限模式的真正开关：它们会保留在菜单中，运行你当前所处的模式会把它重新关闭。

| 命令 | 关闭时 | 已开启时 |
|---|---|---|
| `/always-approve` | 跳过所有权限提示 | 回到询问 |
| `/auto` | 自动审查：由分类器批准安全的工具（危险的仍可能弹出提示） | 回到询问 |

在另一个模式启用时运行其中一个会切换模式——例如，在始终批准开启时运行 `/auto` 会切换到自动审查。`/auto` 只有在启用自动审查权限模式功能时才会出现。你也可以用 `Shift+Tab`（在 普通 / 计划 / 自动审查（启用时）/ 始终批准 之间循环）、`Ctrl+O` 或 `/settings` 更改模式。

### `/browser-use` 和 `/computer-use`

开启或关闭[浏览器和计算机工具](28-browser-and-computer-use.md)：传入 `on` 或 `off`，不传则切换。该选择保存在 `config.toml` 的 `[features]` 下，并在会话启动时读取，所以需要重启 Crok 才能生效（在 Crok Desktop 中，新任务会生效）。`/computer-use` 仅适用于 macOS。两个开关也在 `/settings` 中。

### `/phone-use`

开启或关闭[手机工具](29-phone-use.md)：传入 `on` 或 `off`，不传则切换。手机使用默认开启；该选择以 `phone_use` 保存在 `config.toml` 的 `[features]` 下，并在会话启动时读取，所以需要重启 Crok 才能生效（在 Crok Desktop 中，新任务会生效）。这个开关也在 `/settings` 中。

### `/remote`

[远程控制](30-remote-control.md)：在手机或网页上跟随并操控这台电脑上的会话。不带参数时，它会显示这台电脑是否已登录、以谁的身份登录，以及连接是否畅通。`/remote login` 让这台电脑登录（需要在网页上或从 Crok 应用中批准一个代码），`/remote logout` 让它退出登录，`/remote on` / `/remote off` 在不退出登录的情况下开始或停止共享（`[remote] enabled`）。当手机可以访问此会话时，底部栏会显示 **● remote**。在 TUI 之外：`crok remote login | logout | status`。

### `/multiline`

切换多行输入。开启后，`Enter` 插入换行，`Shift+Enter`（或 `Alt+Enter`）发送消息。在一轮进行中，在空输入框里单独按 `Enter` 仍会强制发送排在最前面的后续消息。别名：`/ml`。关闭多行后，输入内容不为空时输入框底部会显示换行的按键组合。

### `/history`

打开提示词历史搜索：对本会话的提示词按从新到旧模糊搜索，然后按 `Enter` 或 `Tab` 把匹配项放回提示框。

要快速回忆，可以在空提示框中按 `↑`。如果有排队的提示词，焦点会移入队列窗格并高亮最后一行；否则面板会打开，并已填入你最近的一条提示词，`↑`/`↓` 在各条目间移动（每个都会落入输入框），`↓` 越过最新条目会关闭面板，输入则会就地编辑所回忆的提示词。

### `/compact-mode`

切换紧凑显示——更少的内边距和更紧的间距，输出更密集。

### `/vim-mode`

切换 vim 风格的滚动回看按键（`j`/`k`、`h`/`l`、`g`/`G`、`y`/`Y` 等）。关闭时（默认），在滚动回看中按单独的字母或 `Shift+字母` 只会让焦点回到提示框并输入该字符。该设置会保存到 `[ui] vim_mode`。

### `/edit-prompt`

在任一渲染模式下，为提示词打开外部编辑器。Crok 依次查找 `$VISUAL`、`$EDITOR`，最后是 `vi`；命令值可以包含带引号的参数。保存会替换草稿但不发送，保存空文件会清空草稿。输入 `/edit-prompt` 必然会替换输入框的内容，所以编辑器从空草稿开始；要编辑**已有的**草稿，请从命令面板选择**在外部编辑器中编辑提示**（或在 minimal 模式下按 `Ctrl+G`），它会保留文本，并且遇到粘贴内容、文件引用或图片标签时会拒绝执行，而不会把它们压平。

```
/edit-prompt
```

### `/minimal` 和 `/fullscreen`

把当前会话就地切换到另一种渲染模式。`/minimal`（在全屏时提供）切换到实验性的原生滚动回看模式；`/fullscreen`（在 minimal 时提供；别名 `/full`）切换回标准全屏模式。切换发生在运行中的进程内——不会重启任何东西，所以运行中的轮次会继续流式输出，你的输入框草稿、排队的提示词和权限模式都会保留；一个标记（minimal 中是写入的一行，全屏中是弹出提示）会提醒你如何切换回来。两者都只作用于当前会话——不会改动 `config.toml`——`--minimal` / `--fullscreen` 命令行参数同样只作用于当前会话。要让直接运行 `crok` 默认以某种模式打开，请使用 `/settings` → **默认屏幕模式**，或设置 `[ui] screen_mode`。（如果就地切换在某些特殊终端中出问题，`CROK_SCREEN_MODE_SWITCH=exec` 可恢复旧的行为：在同一个会话上重新启动 pager。）

少数命令只能在两种模式之一中使用，因为它们所驱动的界面在另一种模式中并不存在：`/find`、`/jump`、`/timeline`、`/theme`、`/tutorial` 和 `/dashboard` 仅限全屏，而 `/expand` 仅限 minimal。（`/workflow runs` 不同：它在全屏中打开运行窗格，在 minimal 中降级为文本概览，而不是拒绝执行。）这些命令在无法运行的模式下会从命令菜单和面板中隐藏。如果你仍然把它们敲出来，Crok 会说明原因——并指向真正有用的做法。当另一种模式是获得它的唯一途径时，指向的就是模式切换：`/theme isn't available in minimal mode (minimal renders with your terminal's own palette). Run /fullscreen to switch this session.` 当当前模式已经有别的办法完成同样的事时，则会指出那个办法：`/expand isn't available in fullscreen mode: press Tab to focus the scrollback, then → on the block.` 其余命令在两种模式下都能用。请注意，`--no-alt-screen` 在这里仍算作全屏，所以它保留仅限全屏的命令。

### `/plan`

进入计划模式。

```
/plan [description]
```

### `/view-plan`

打开当前已保存计划的预览。别名：`/show-plan`、`/plan-view`。

---

## 记忆

`/flush` 和 `/dream` 需要通过 `CROK_MEMORY=1`、`[memory] enabled = true` 或托管的远程设置启用记忆。只要会话配置了记忆存储，`/memory` 就可用，包括 `[memory] enabled = false` 关闭了记忆的情况，这样你就可以浏览已保存的笔记，并在弹窗里为本会话开启记忆。它只有在没有配置记忆存储，或者 `--no-memory` / `CROK_MEMORY=0` 为整个进程关闭了记忆时才会隐藏。`/remember` 始终可用。

### `/memory`

浏览、查看和管理已保存的记忆。别名：`/mem`。在弹窗内，`t`
为本会话开启或关闭记忆，`x` 删除所选笔记，`s`
显示不含内容的队列、租约、保留和固定回合的诊断信息。
`t` 开关只作用于当前会话：它不会修改 `config.toml`，新会话仍然遵循配置。
它无法覆盖 `--no-memory` 或
`CROK_MEMORY=0`。

```
/memory
```

### `/flush`

立即把当前会话的知识保存到记忆中，由 LLM 对最重要的内容生成摘要。在压缩之前，或任何想锁定上下文的时候都可以使用。运行时状态行会显示“正在写入记忆…”，随后滚动回看中的一行会报告结果（例如“Memory flushed through turn 12”）。

### `/dream`

运行记忆整合——把会话日志合并成有条理的主题。运行时状态行会显示“正在整理记忆…”，随后滚动回看中的一行会报告发生了什么：有多少条观察被合并到了多少个主题、没有可整合的内容，或者另一个会话已在整合。

### `/remember`

立即把一条笔记保存到记忆，无需等待自动摘要。

```
/remember the staging deploy uses the eu-west cluster
```

---

## 钩子与插件

`/hooks`、`/plugins`、`/marketplace`、`/skills` 和 `/workflows` 都会打开同一个扩展弹窗，各自位于自己的标签页。

### `/hooks`

在“钩子”标签页打开扩展弹窗，你可以在其中查看已加载的钩子、添加或移除自定义钩子，并逐个切换它们。该弹窗不会授予项目信任——信任模型见 [10-hooks.md](10-hooks.md)。

shell 还提供单独的 `/hooks-list`、`/hooks-trust`、`/hooks-add`、`/hooks-remove` 和 `/hooks-untrust` 命令；在 pager 中，这些都已并入 `/hooks` 弹窗。

### `/plugins`

在“插件”标签页打开扩展弹窗，查看已安装的插件、从市场安装新插件并管理信任。

shell 另外支持子命令（`/plugins list`、`/plugins install <source>`、`/plugins uninstall <name>`、`/plugins update`、`/plugins reload`）。在 pager 中，弹窗以可视化方式完成同样的工作。

### `/marketplace`

在“市场”标签页打开扩展弹窗，浏览并安装插件。

### `/skills`

在“技能”标签页打开扩展弹窗，查看已安装的技能。

---

## 媒体生成

### `/imagine <description>`

根据文字描述生成图像。

```
/imagine a golden sunset over a calm ocean with silhouetted palm trees
```

### `/imagine-video <description>`

根据文字（或图像）描述生成视频。它会规划镜头、生成源图像，并用 `image_to_video` 让它们动起来。

```
/imagine-video a cat playing piano in a jazz club
```

---

## 计划任务

### `/loop [interval] <prompt>`

按固定间隔重复运行一个提示词。间隔可以写成 `30m`、`1 hour` 或 `every 2 days`；省略的话 Crok 会询问。

```
/loop 30m check deploy status
/loop check deploy status every hour
```

间隔写法有 `Ns`（秒，最少 60）、`Nm`（分钟）、`Nh`（小时）或 `Nd`（天）；不足 60 秒的会被提高到最小值。周期性任务在 7 天后过期，你可以使用创建循环时报告的作业 ID，通过 `scheduler_delete` 取消。

---

## 工作流与目标

### `/goal`

设置、管理或查看一个自主目标。Crok 会分多轮工作，只有在独立的证据审查确认结论之后才会把目标标记为完成；如果该审查无法复现结果或没有可用的证据，目标会保持活动，或者带着具体的缺口暂停。

```
/goal Migrate the auth module to the new API
/goal status
/goal pause
/goal resume
/goal clear
```

参数是 `<objective> [--budget <tokens>]`，或者 `status`、`pause`、`resume`、`clear` 之一。这里的 `--budget` 是目标运行的 **token** 预算，与工作流使用的智能体数量预算是分开的。`/goal` 在为会话启用目标模式时出现。由哪个驱动来运行它取决于后台工作流：开启时，主机会评估模型的每一轮，并对完成候选项进行对抗式验证；关闭时，则由旧版面向模型的 `update_goal` 路径报告进度并触发验证。

### `/deep-research <query>`

启动一个后台研究工作流。它会规划一组有限的问题，收集带有来源证据的结构化论断，在独立的验证分片上对每个论断交叉核对，并且只渲染通过核对的论断及其经过验证的来源定位。失败的分片、被丢弃的论断和研究者的不确定之处都会作为覆盖范围的局限报告出来，只要仍有局限，报告就会标记为**部分**。

```
/deep-research Compare the migration risks of PostgreSQL 17 and MySQL 9
```

该命令会立即返回——在 `/workflow runs` 中查看进度，最终报告会自行出现在对话中。

工作流对逻辑子智能体调用使用一个绝对的累计 `agent_budget` 上限：每次 `agent()` 调用以及 `parallel()` 面板中的每一项都会消耗一个名额，而 schema 纠正重试不会。默认值是 128，显式取值范围为 1–1,024，如果某个面板会超出剩余预算，则在启动其任何子智能体之前就会被拒绝。由模型启动的工作流在 `workflow` 工具上设置 `agent_budget`；具名的斜杠启动接受 `--agent-budget N`，或其 JSON 参数中的 `agent_budget` 字段。具名启动还可以用 `--effort LEVEL` 或 JSON 中的 `effort` 设置子智能体的推理强度，而不改变当前会话的 `/effort`；子脚本自己的 `effort` 选项优先。另外，主机配置的上限（默认 32）限制每次运行同时运行的子智能体数量；更大的面板会排队，并且仍然起到屏障作用。`budget()` 把上限报告为 `total`，把已接纳的调用报告为 `spent`，`reserved`（始终为零）和 `remaining`。

### `/workflow`

启动一个已保存的工作流，或者通过会话内唯一的显示名称管理一个运行中的工作流。同一个工作流启动两次时，显示名称会加上编号（`review-changes`、`review-changes-2`）；你永远不需要内部的运行 ID。单独的 `/workflow` 会打印本会话运行情况的文本概览。

输入 `/workflow` 和一个空格，可以自动补全已保存的工作流名称（内置、项目和用户的），以及管理动词 `runs`、`pause`、`resume`、`stop` 和 `save`。选中名称会把它填入并在你添加参数之前提供启动选项；在你按 `Enter` 之前不会启动。`pause` / `resume` / `stop` / `save` 随后会列出本会话的运行句柄——单独的 `/workflow stop` 不会自动选中某个运行。

```
/workflow review-changes --agent-budget 256 --effort high {"target":"origin/main...HEAD"}
/workflow review-changes {"target":"origin/main...HEAD","agent_budget":256,"effort":"high"}
/workflow runs
/workflow pause review-changes
/workflow resume review-changes
/workflow stop review-changes-2
/workflow save review-changes
```

`/workflow runs` 在全屏 TUI 中打开实时的**工作流运行记录**仪表盘——展示活动和保留的运行，而不是已保存定义的目录。每一行显示运行的显示名称、阶段、智能体名单、进度和结果。在某个运行的详情视图中，`p` 暂停，`r` 恢复普通的暂停，`x` 停止。受预算限制的运行无法直接恢复：`r` 会返回 shell 的拒绝信息（请通过模型/工具的恢复请求传入更高的 `agent_budget` 来提高上限），而 `x` 仍可停止。`s` 保存该运行的脚本，但对已知的内置工作流和带编号的重复句柄会隐藏——对这些，请选择一个新的唯一 `meta.name` 并显式保存编辑后的脚本。在 minimal 模式和非 TUI 客户端中，`/workflow runs` 会打印与单独 `/workflow` 相同的文本概览。

项目工作流位于 `.grok/workflows/*.rhai`；用户工作流位于 `~/.crok/workflows/*.rhai`。同一进程内的暂停/恢复会基于已提交的主机调用结果继续原有的不可变脚本、参数和 `agent_budget` 上限——要迭代，请编辑返回的脚本副本并把它作为新的运行启动。

受预算限制的运行则不同：它只能通过提供高于已接纳智能体数量的 `agent_budget` 的模型/工具恢复请求来恢复。单独的 `/workflow resume <name>` 无法提高上限，所以会拒绝受预算限制的运行。因进程重启而中断的运行根本不会恢复，因为外部副作用没有跨进程稳定的标识。而且恢复并非恰好一次：在同一进程内暂停之前尚未提交结果的外部副作用可能会再次执行。

### `/workflows`

在**工作流**标签页打开扩展弹窗——这是 Crok 发现的已保存工作流（内置的、项目的 `.grok/workflows/` 以及用户的 `~/.crok/workflows/`）的仅浏览目录，列出每一项的来源、描述和路径。同一份目录也会在会话前言的技能列表下面列给模型。用 `/workflow <name>`（或它自己的斜杠命令）启动一个，然后在 `/workflow runs` 中观察它。

---

## 其他

### `/theme`

切换配色主题。别名：`/t`。

### `/feedback [message]`

报告问题或发送反馈。单独的 `/feedback` 在所有模式下（包括 `--minimal`）都会打开反馈表单。它的**撰写**标签页是一个报告框：`Enter` 发送，`Esc` 关闭。它的**草稿**标签页（用 `Ctrl+Tab` 切换）保存稍后再处理的报告——发送失败的，以及智能体为你起草的反馈——按 `Enter` 会把其中一条载入撰写页，以便你检查、选择类型并发送。`/feedback <message>` 会在任何模式下立即发送该消息；如果发送失败，消息会保存到草稿。

```
/feedback
/feedback Something isn't working correctly
```

### `/good`、`/not-so-well`、`/dont-show-again`

回答已完成的一轮下方出现的单行反馈问题：

```
How was this response?  [ /good ]  [ /not-so-well ]  [ /dont-show-again ]
```

`/good` 为该轮记录一个点赞，`/not-so-well`（别名 `/bad`、`/not_so_well`）记录一个点踩，
`/dont-show-again` 会停止这个问题，并把 `[features] feedback_prompt = false` 写入
`config.toml`。把它改回 `true` 即可让这个问题回来。在 minimal
模式下、终端非常矮时，以及该轮被取消或失败时，这个问题会被跳过。

评价会发送到 Grafana Agent Observability，以及反馈评估背后的 `crok_feedback_rating` 指标。

### `/btw`

向智能体发出一句题外话，而不打断当前任务。在全屏模式下，答案会在提示框上方的停靠面板中打开（获得焦点时，`Up`/`Down`/`PageUp`/`PageDown` 滚动，`Esc` 关闭并把它作为折叠块保存到滚动回看）；在 minimal 模式（`--minimal`）下，`Esc` 关闭它，完成的答案会保存到原生滚动回看中，对已关闭面板的迟到回复会被丢弃。这个旁支问题及其答案不属于主轮次。

`/btw` 还可以回答关于 Crok Build 本身的问题——斜杠命令、键盘快捷键、提供方、配置、远程控制、设备使用以及操作指南——使用 Crok 内置的帮助参考和提取的指南，无需调用工具。

`/btw` 也可以出现在消息中间：整条消息（去掉这个标记）会成为旁支问题，主轮次不会收到任何内容。只有 `/btw` 这样工作；其他命令必须位于消息开头。要写多行的旁支问题，请使用 `Alt+Enter`（通过 SSH 时）或 `Shift+Enter`、行尾的 `\`，或 `/ml`。不要依赖 `Cmd+Enter`：Apple Terminal 会通过 CoreGraphics 在本地插入换行；送达的 `SUPER+Enter`（Kitty）同样是插入换行而不是发送；通过 SSH 时 Cmd 永远不会送达，该组合键会发送。

```
/btw also check the error handling
/btw what shortcut switches focus between scrollback and prompt?
fix the retry loop first. /btw what does WBC stand for?
```

### `/help`

打开可搜索的命令面板（与 `Ctrl+P` 相同的浏览器，或在滚动回看中按 `?`）。可按命令名、别名、标签或描述筛选，以运行斜杠命令、打开完整的**键盘快捷键**速查表（`Ctrl+.` / `Ctrl+X`）、浏览**操作指南**（`/docs`），或启动**教程**（`/tutorial`）。

### `/mcps`

打开 MCP 服务器管理弹窗。

### `/doctor`

检查当前会话的终端、剪贴板、颜色、输入、通知和沙盒问题。Doctor 会显示它发现了什么以及如何解决每个问题。运行 `/doctor fix` 可列出可用的自动修复；其他发现则包含手动步骤。`/terminal-setup`、`/terminal-check` 和 `/terminal-info` 仍是别名。

### `/release-notes`

查看当前版本的发行说明。别名：`/changelog`。

### `/announcements hide | show`

隐藏或显示会话公告横幅。仅在会话公告处于活动状态时才显示在菜单中。

### `/docs`

浏览内置的操作指南，打开在线 Build 文档，或者按标题直接跳到某个指南。别名：`/howto`、`/guides`。

```
/docs
/docs web
/docs Getting Started
```

- 单独的 `/docs`（或 `/docs how-to`）打开操作指南选择器。
- `/docs web` 会在浏览器中以界面语言打开在线文档 https://crok.chenli.dev/docs：这些指南被翻译成 English、简体中文、日本語、Español、Français 和 Deutsch，并附有截图。
- `/docs <title>` 按不区分大小写的标题匹配打开指定的指南。

### `/tutorial`

打开入门教程：一份简短的主题列表（你的第一条提示词、附加上下文、导航、斜杠命令、工作树、计划模式、自定义、从其他智能体工具切换过来）——每个大约 30 秒的阅读量，按 `→` 直接进入下一个主题。不会自动显示任何内容——进入的方式就是这个命令（或命令面板）。

```
/tutorial
```

别名：`/tour`、`/onboarding`

### `/import-claude`

打开 Claude 导入弹窗，导入 `~/.claude` 的设置：权限、环境变量、MCP 服务器、钩子和路径。

---

## 智能体与角色

### `/config-agents`

打开智能体弹窗，查看和管理智能体定义、设置默认智能体并切换当前使用的智能体。别名：`/agents`。

不要与实时的多会话[助手仪表板](23-dashboard.md)（`/dashboard` / `Ctrl+\`）混淆。

### `/personas`

创建、编辑和删除角色。子智能体可以套用角色来塑造自己的行为。

---

## 用量

### `/usage`

查看会话用量。别名：`/cost`。

```
/usage
```

在会话中，它会打开用量弹窗，显示该会话的上下文和 token 总数。总数涵盖会话开始以来的全部内容：包括 `/resume` 之前的轮次，以及来自 Crok Desktop 等其他客户端的轮次。

它的费用行在提供方给出费用时（xAI、OpenRouter）采用提供方报告的数字。其他所有提供方（包括订阅套餐）则按该模型的标准按量付费 API 价格计价，并且该行会标注 `(estimated at standard API prices)`。没有已知 API 价格的模型，费用显示为 `not available`。

状态栏会在上下文仪表旁边随变化显示同样的总数：`↑1.2M ↓45K │ 83% cached │ 61 tok/s`。`↑` 是本会话发送的所有提示词 token，`↓` 是生成的所有 token；`cached` 是提示词中由提供方缓存满足的比例；`tok/s` 是上一条回复的输出速度。在回复流式输出期间，输出数量和带 `~` 标记的速度是根据已收到的文本估算的，回复结束时会被提供方的数字取代。终端较窄时先去掉速度，再去掉缓存率。Minimal 模式把同样的数字显示在提示框下方一行、上下文用量之后。

要获取任何本地会话持久化保存的逐轮 token 和费用总数，请在 shell 中使用 `crok usage <session-id> [turn]`。见[会话管理](17-sessions.md#the-crok-usage-subcommand)。

xAI 账号命令（`/login`、`/logout`、`/privacy` 以及 `/usage manage` 计费）不可用；请在 shell 中用 `crok login <provider>`（`openai-codex`、`openrouter`、`anthropic`、`deepseek`、`meta`、`glm` 或 `glm-cn`）登录提供方。见[身份验证](02-authentication.md)。

---

## 配置与界面

### `/settings`

打开设置弹窗，以交互方式查看和更改配置。别名：`/config`、`/preferences`、`/prefs`。

### `/timestamps`

开启或关闭消息时间戳。

### `/timeline`

切换滚动回看侧边的轮次时间线栏。仅限全屏。

### `/expand`

在 minimal 模式下展开或折叠冗长的工具/思考块（仅限 minimal 模式；在全屏模式下，用 `Tab` 让焦点进入滚动回看，然后按 `→`/`←`）。

### `/voice`

切换向提示框的语音听写（`Ctrl+Space` 或 `F8`；`Esc` 或 `Enter` 停止，`Enter` 同时也会发送）。录音行为（在支持 Kitty 协议的终端上为 `toggle` 或 `hold`）遵循 `[ui] voice_capture_mode`。在启用语音模式时显示。

### `/toggle-mouse-reporting`

开启或关闭终端的鼠标捕获，这样你无需离开会话就能使用终端原生的点击拖动复制/粘贴。需要在 `~/.crok/config.toml` 中设置 `[ui] mouse_reporting_toggle = true`。

---

## 作为斜杠命令的技能

任何启用且在其 SKILL.md 前置元数据中带有 `user-invocable: true` 的技能都会显示为斜杠命令。（通过 `/skills` 关闭某个技能，它就不再被列出。）所以位于 `~/.crok/skills/commit/SKILL.md` 的技能可以这样运行：

```
/commit fix typo in README
```

来自插件的技能用法相同。当两个技能在不同作用域中重名时，请加上限定：

```
/local:commit      # Project-scoped skill
/user:commit       # User-scoped skill
```

内置命令始终优先占用裸名称。把一个技能命名为 "compact"，`/compact` 运行的仍是内置命令——该技能仍可通过 `/local:compact`（插件则是 `/acme:compact`）使用。两者都会出现在斜杠菜单中：内置命令标记为 `built-in`，技能标记为 `skill · local` / `skill · acme`。

---

## 自动补全

菜单支持模糊搜索：在 `/` 之后开始输入即可筛选。每个条目显示命令名、描述、带参数时的参数提示，以及它的来源（内置、技能作用域或插件名）。按 `Tab` 或 `Enter` 接受高亮的命令。
