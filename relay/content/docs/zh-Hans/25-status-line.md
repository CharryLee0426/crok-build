# 状态栏

位于分页器底部的一个可选行——在全屏模式下位于快捷键栏上方，在最小模式下位于提示框信息行下方——默认禁用。它显示实时的会话上下文，例如模型、上下文窗口用量、费用、目录和 git 工作树，或者你所配置的任意脚本的输出。请在 `~/.crok/config.toml` 的 `[ui.status_line]` 中选择启用。

## 设置

### 内置

```toml
[ui.status_line]
type = "builtin"
items = ["cwd", "model", "context"]   # default when omitted
```

例如，这会渲染成 `grok-shell-status-line │ Grok 4.5 │ 12% ctx`。各项按你列出的顺序显示，过长的项会用 `…` 省略：目录和会话名在 40 列处，模型在 30 列处。

| 项 | 显示内容 |
| --- | --- |
| `cwd` | 当前目录（基本名） |
| `model` | 模型显示名称 |
| `context` | 上下文窗口百分比，到达自动压缩阈值时为琥珀色；智能体未报告阈值时，在 80% 处为琥珀色 |
| `cost` | 会话费用，低于 $0.005 时隐藏，这样就不会显示有误导性的 `$0.00` |
| `turn-timer` | 正在运行的回合的已用时间，从一秒起显示 |
| `session-name` | 会话名称（已设置时） |

### 命令

把 `command` 指向一个脚本。Crok 会通过 stdin 把 [JSON](#available-data) 管道传给它，并显示它的 stdout。`~/` 前缀会展开为你的主目录。

```toml
[ui.status_line]
type = "command"
command = "~/.crok/statusline.sh"
```

字段名和嵌套结构遵循通行的状态栏约定，因此移植过来的脚本通常只需小改，而不必重写。下表没有列出的任何内容都不会被发送。

### 禁用

`type = "disabled"`（默认值）什么也不显示；`off`、`none` 和 `hidden` 也被接受为 `disabled` 的写法。

### 选项

| 键 | 类型 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `type` | 字符串 | `disabled` | `builtin`、`command` 或 `disabled`。 |
| `items` | 数组 | `["cwd", "model", "context"]` | 内置分段，按顺序。 |
| `command` | 字符串 | 无 | `type = "command"` 所用的脚本。 |
| `padding` | 整数 | `0` | 水平间距，每侧的字符数，上限为 16。如果内边距宽到不留任何列，则该行会被预留，但其中不绘制任何内容。 |
| `refresh_interval` | 整数 | 未设置 | 仅限 `command` 行，单位为秒，范围 1 到 86,400。即使没有任何变化，也按这个间隔重新运行脚本，这样空闲的会话也能显示变化——例如事故页面、CI 状态。不设置则让该行保持由事件驱动。它所调度的那次运行带有 `"trigger": "refresh_interval"`，其失败会保留上一次的输出，而不是绘制错误（参见[刷新运行](#refresh-runs)）。调用网络的脚本应倾向于使用更长的间隔，并在 `state` 运行时读取缓存。 |

## 工作原理

- **刷新。** 该行在会话状态变化时更新（会话启动、回合结束、切换模型或强度、HEAD 移动、压缩、客户端接入），并在回合运行期间持续更新，而不是按定时器。空闲的会话不会重新运行你的脚本，所以其中的时钟不会自己走动——除非你设置了 `refresh_interval`，它会在上述所有触发之外再加一个定时器。这些更新以固定的 300 ms 去抖，因此繁忙的回合不会让你的脚本每一帧都运行；必须立即显示的变化（调整大小、新的快照、切换智能体）只等待 100 ms。已经在运行的那次不会被取消：下一次变化会等它完成。Crok 在启动时读取 `[ui.status_line]`，所以对它的更改要到下次启动才生效。
- **输出。** 你打印的每一行成为该行的一行，最多五行，每行在 1024 个字符处截断（ANSI 转义序列本身也计入），所以颜色很多的行留给文字的空间更少。较矮的终端容纳的行数更少，会从底部丢弃多余的行。ANSI 颜色会被保留；其他所有转义（光标移动、行擦除、回车覆盖）都会被丢弃。OSC 8 超链接对 `http`、`https` 和 `mailto` 目标会被保留，其他任何目标都渲染成纯文本。超过 64 KiB 的 stdout 会被截断，脚本会被停止。成功但什么都不打印的脚本会让该行消失，而不是回退到内置分段，所以只在某些时候才打印的脚本，会随着它时有时无而让对话记录移动一行。
- **尺寸。** Crok 把 `COLUMNS` 和 `LINES` 设为你的输出所占据的那一行，而不是窗口：窗格的内边距和你的 `padding` 已经被扣除。`tput` 也会报告这些，因为在 stdout 不是终端时它读取的就是这些。`LINES` 是该行当前占据的行数，而不是它可以增长到的行数，所以在你打印更多之前它读作 `1`；无论它显示什么，上限都是五行。在该行第一次绘制之前，以及在没有空间容纳它的一帧上，尺寸取该行最后一次绘制时的尺寸，如果从未绘制过则为 80x1。
- **Shell。** `command` 是一条 shell 命令行，所以 `jq -r '…'` 和管道可以照写；当路径指向一个可执行文件时，它会被直接运行，否则通过 `sh -c` 运行，这正是运行缺少或写错 `#!` 行的脚本的方式。含有空格的路径请像在提示符下那样加引号。每次运行都是一个全新的进程，所以对脚本文件的修改会在下次运行时生效。
- **后台工作不会保留。** 脚本留在后台运行的任何东西，都会在这次运行结束时被杀掉，无论走哪条路径：正常退出、超时，或输出过多。运行在你的脚本退出时结束，所以在那之后后台作业打印的任何内容都会丢失。
- **环境。** 脚本在会话的工作目录中运行，其次是仓库根目录，再其次是分页器自己的目录，取其中第一个本地路径，超时为 10 秒，超时后该行显示 `[status line: timed out]`。`COLUMNS` 和 `LINES` 描述的是脚本所占据的那一行，而不是窗口。不会运行任何 shell rc 文件（`BASH_ENV` 和 `ENV` 被清除），并且 `GIT_OPTIONAL_LOCKS=0`。分页器和编辑器会以 Crok 其余部分处理它们的同样方式被中和，所以你脚本中的 `git` 或 `gh` 调用不会因等待其中之一而阻塞。
- **输入。** JSON 载荷以末尾带换行的形式写入 stdin，所以 `read -r line` 和 `input=$(cat)` 都能用。

## 刷新运行

在 `command` 行上设置 `refresh_interval`，脚本也会按定时器重新运行，这样事故页面或 CI 状态就能在会话空闲时到达该行：

```toml
[ui.status_line]
type = "command"
command = "~/.crok/statusline.sh"
refresh_interval = 300   # seconds
```

- **载荷会说明脚本为何运行。** 响应定时器的那次运行带有 `"trigger": "refresh_interval"`——在定时器触发待处理期间到来的状态变化会搭这次运行的便车——没有待处理触发的运行则带有 `"trigger": "state"`。请在 `refresh_interval` 时访问网络，在 `state` 时读取缓存，否则繁忙的回合——它会持续重新运行脚本——就会对脚本所调用的任何服务造成请求风暴。
- **载荷是 Crok 发送的最近一份。** 定时器运行会带着上一次状态变化的载荷重新运行你的脚本，所以它的会话数字——费用、上下文、令牌——是那次变化时的，而不是触发时的。只有你的脚本自己获取的内容才是新鲜的。
- **刷新失败会保留上一次的输出。** 一旦你的脚本回答过——打印了一行，或有意什么都不打印——失败或超时的定时器运行会让该行保持原样，无论那是上一次的输出，还是某次 state 运行已经绘制出的故障，并把故障写入 `~/.crok/logs/unified.jsonl`，这样不稳定的端点就不会在安静的夜里在行中画出一个错误。连续三次刷新失败说明脚本本身坏了，错误终究会显示；在脚本尚未回答过任何内容之前发生的刷新失败——全新的会话，或刚切换智能体之后——也会立即绘制，因为没有什么可保留的。由会话状态触发的运行仍然像往常一样立即报告它的失败。
- **错过的触发会合并。** 当该行被隐藏（全屏子智能体视图、欢迎界面）或已有一次运行占着名额时，这次触发会等待，该行在可以运行时被欠下一次运行——绝不会因挂起或长回合而跳过的那些触发补成一连串。无论你的脚本运行多久，定时器都保持它的节奏：当某次触发到期时仍有一次运行在进行，它会被带到下一次运行，而不是堆叠在其后。
- **定时器属于运行脚本的模式。** `builtin` 下的 `refresh_interval` 不调度任何东西，并通过 `crok inspect` 报告；在 `disabled` 下它与其他一切一起关闭。

## 可用数据

移植脚本时，请仔细阅读这些。`workspace.repo_root` 是仓库根目录，并且没有 `project_dir`——这个名称在别处用于启动目录。`context_window.session_usage` 和 `session_*` 令牌计数是整个会话的累计值，而不是某一次调用的，而实时窗口是 `context_window.context_tokens`。没有额外会话目录的列表，因为 Crok 没有这个概念。`transcript_path` 指的是 Crok 自己的更新流，而不是另一个工具格式的对话记录，并且 `prompt_id` 只在回合运行期间存在。在每种情况下，移植来的脚本读到的都是空，而不是错误的答案，所以请对你用到的字段做防护。

下表之外的任何内容都不会被发送。移植来的脚本如果读取智能体更改的行数、速率限制摘要、编辑器模式、思考或快速模式标志、输出样式、拉取请求、额外的会话目录，或工作树的创建来源目录，会发现它们都不存在：它们要么是 Crok 没有的功能，要么是它无法如实提供的数字。

| 字段 | 说明 |
| --- | --- |
| `cwd`、`session_id` | 工作目录和唯一的会话 id |
| `session_name` | 会话的标签页名称，由客户端填入。出现在 `command` 的 stdin 中，不出现在 `SessionStatus` 通知中 |
| `prompt_id` | 正在处理的提示词的 UUID。仅在回合期间存在 |
| `transcript_path` | 会话的 `updates.jsonl` 路径。该文件是 Crok 自己的更新流，所以解析另一个工具的对话记录格式的脚本无法读取它 |
| `model.id`、`model.display_name` | 模型标识符和显示名称。当智能体无法读取会话的模型时省略 |
| `workspace.current_dir` | 当前目录 |
| `workspace.repo_root` | 仓库根目录，不在仓库内时不存在。不是 `project_dir`——这个名称在别处用于启动目录 |
| `workspace.branch` | 已检出的分支，在任何仓库中都有。分离 HEAD 时不存在 |
| `workspace.git_worktree` | 工作树名称，位于链接的工作树内时存在 |
| `workspace.repo.{host,owner,name}` | 在 git 仓库内，从 `origin` 远程解析得到。对没有 owner 段的远程，省略 `owner` |
| `schema_version` | 载荷形状的修订号。添加字段绝不会使它递增；删除字段或更改其类型则会。请用 `>=` 来测试它，并依据它而不是 `version` 来分支 |
| `version` | Crok 发布版本，用于显示 |
| `cost.total_duration_ms` | 自此进程接入该会话以来的毫秒数。恢复的会话从恢复时开始计，其费用也是如此 |
| `cost.total_cost_usd`、`cost.total_api_duration_ms` | 会话费用和 API 等待的毫秒数。在会话中有东西带有价格之前，以及用量账本无法读取时，费用都不存在，所以请把不存在的费用视为未知，而不是零 |
| `context_window.context_window_size` | 最大上下文大小，以令牌计。在知道模型的窗口之前省略 |
| `context_window.context_tokens` | 对话此刻占用的令牌数，只计输入，所以压缩之后会下降。当智能体无法读取该计数时省略，所以 `0` 始终表示上下文为空 |
| `context_window.session_input_tokens`、`.session_output_tokens` | 整个会话期间计费的量，所以它们只会增长。以会话命名，因为它们统计的就是这个：`total_*` 在别处用于指窗口中此刻的内容，在这里那是 `context_tokens`。把这些除以 `context_window_size` 会超过 100% 并继续增长。用量账本无法读取时省略 |
| `context_window.used_percentage`、`.remaining_percentage` | 窗口此刻有多满，0 到 100 的整数。随 `context_window_size` 或 `context_tokens` 一起省略，因为未知窗口的百分比不是一个数字 |
| `context_window.session_usage.{input_tokens,output_tokens,cache_creation_input_tokens,cache_read_input_tokens}` | `input_tokens`、`cache_creation_input_tokens` 和 `cache_read_input_tokens`（三者相加得回 `session_input_tokens`），外加 `output_tokens`。整个会话的累计值，而不是某一回合的。第一次调用之前不存在 |
| `context_window.auto_compact_threshold_percent` | 会话自动压缩的位置。当智能体未报告时省略 |
| `effort.level` | 推理强度，模型支持时提供 |
| `turn.started_at_ms` | 进行中的回合开始时的 Unix 毫秒数，回合之间不存在。用你自己的时钟减去它即可得到已用时间 |
| `worktree.{name,path,branch,main_worktree_root}` | 活动的工作树，位于链接的工作树内时存在。对位于文件系统根目录的工作树，省略 `name`；`main_worktree_root` 是该工作树分出来的位置 |
| `trigger` | 这次运行为何被调用：定时器要求的运行为 `refresh_interval`，其他情况为 `state`。出现在 command 行的 stdin 中，不出现在 `SessionStatus` 通知中，后者描述的是会话而不是某次运行 |

Crok 无法提供的字段会被省略，而不是以占位符发送，因此该行绝不会显示捏造的值。请始终对它们做防护：对于缺失的键，`jq -r` 会打印字面文本 `null`，所以在 jq 中请写 `// 0` 或 `// "?"`，在 JavaScript 中请写 `?.`。

## 示例

保存一个脚本（例如 `~/.crok/statusline.sh`），用 `chmod +x` 使其可执行，并把它设为 `command`。这个脚本使用 [`jq`](https://jqlang.org/)；Python 和 Node.js 原生就能解析 JSON。载荷中没有脏文件计数，所以脚本为此调用 `git`。

```bash
#!/bin/bash
input=$(cat)
DIR=$(echo "$input" | jq -r '.workspace.current_dir')
MODEL=$(echo "$input" | jq -r '.model.display_name // "?"')
PCT=$(echo "$input" | jq -r '.context_window.used_percentage // 0')
BRANCH=$(echo "$input" | jq -r '.workspace.branch // "detached"')
DIRTY=$(git diff --numstat 2>/dev/null | wc -l | tr -d ' ')
printf '%b\n' "${DIR##*/} │ $MODEL │ ${PCT}% ctx │ \033[32m$BRANCH\033[0m ~$DIRTY"
```

## 提示

- 用模拟输入测试：`echo '{"session_id":"t","workspace":{"current_dir":"/tmp/demo"},"model":{"display_name":"Grok 4.5"},"context_window":{"used_percentage":25}}' | ./statusline.sh`
- 把 `git status` 这类慢命令缓存到以 `session_id` 为键的临时文件中，每隔几秒刷新一次。`session_id` 在每个会话内是稳定的，并且在各会话之间唯一。
- 请使用 `printf '%b'` 而不是 `echo -e`，以获得可靠的转义。

## 故障排查

- **什么都不显示。** Crok 在启动时读取 `[ui.status_line]`，所以编辑 `config.toml` 之后请重启它。重启就够了：新的客户端接入时，智能体会为仍在运行的会话打开该行。该行只有在智能体视图处于活动状态时才会渲染，所以不会出现在欢迎界面，也不会出现在子智能体视图全屏打开期间。请检查 `type` 不是 `disabled`，并且命令脚本可执行且写入 stdout。
- **行中有一条消息。** 以 `[ui.status_line]` 开头的行表示 Crok 无法按你写的方式使用该部分：它要么点出它无法读取的键，要么点出你选择的模式仍然需要什么。`crok inspect` 会列出同样的问题，包括此版本不认识的键，当该行被关闭时，这正是要查看的地方。它能读取的一切仍然适用，并且 Crok 会保持该部分原样，而不去重写一个它无法读取的部分。设置 `type = "disabled"` 会移除该行和这条消息。
- **空白行一直不被填充。** 智能体没有发送状态更新，这通常意味着有一个比此客户端更旧的 `crok` 或 leader 进程。请重启 leader 或更新 Crok。
- **只有你自己的配置才能设置它。** `command` 行会运行一个程序，所以它读取自你的 `~/.crok/config.toml` 以及你的管理员管理的配置。仓库无法设置它：仓库本地的 `.grok/config.toml` 只会被读取用于 MCP 服务器，而 `[ui.status_line]` 不在任何项目范围的层所能提供的键之列，所以克隆一个仓库无法让 Crok 运行它的脚本。
- **推送的配置没有效果。** `[ui.status_line]` 会从活动和版本覆盖补丁中被剥离，因为状态栏可能会指名一个你的机器会运行的命令。请在你自己的 `config.toml` 中设置它。
- **错误。** 你的脚本打印的任何内容都会显示，即使它以非零状态退出，所以 `printf …; [[ -n $dirty ]]` 的行为符合你的预期。什么都不打印就失败的脚本会显示 `[status line: exit N]`，并且一直保持到下一次运行成功——对由会话状态触发的运行是这样，它会立即报告失败；定时器运行的失败则保留上一次的输出（参见[刷新运行](#refresh-runs)）。你脚本的 stderr 从不被绘制，所以调试用的 `echo` 不会扰乱该行；用 `--debug` 运行 Crok 来阅读它。Crok 根本无法启动的脚本会显示 `[status line: could not start the script: …]`，缺少执行权限位的文件就会产生这个，被系统杀掉的则显示 `[status line: killed by signal]`。`#!` 行指向缺失的解释器时会改用 `sh` 重试，所以它会显示一个退出码。
