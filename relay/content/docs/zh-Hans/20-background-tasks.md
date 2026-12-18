# 后台任务与监控

Crok 可以运行长时间存活的进程而不阻塞对话。本文介绍后台命令、`/loop` 命令、`monitor` 工具和调度器。

---

## 后台命令

在 `run_terminal_command` 工具上设置 `background: true`，即可在后台运行命令。它会立即返回一个任务 ID；用 `get_command_or_subagent_output` 获取输出。

### 工作原理

1. 智能体以 `background: true` 调用 `run_terminal_command`。
2. 命令在后台启动。
3. 智能体收到一个 `task_id`，供之后引用。
4. 命令完成时，对话中会出现一条通知。

### 获取输出

使用 `get_command_or_subagent_output` 检查后台命令或子智能体。把 `task_ids` 作为列表传入（一个 ID 就是只有一个元素的数组；最多 20 个）：

- 省略 `timeout_ms`，或传入 `0`，则得到非阻塞的快照。
- 正数的 `timeout_ms` 会等待完成。传入多个 ID 时，会等到**全部**完成。

正数的 `timeout_ms` 会被限制在 **1 小时**（`3600000` 毫秒）以内。传输期限更短的宿主可设置 `CROK_MAX_WAIT_BLOCK_MS`（纯毫秒数；无法解析的值会沿用默认值）。

如果等待返回时子任务仍在运行，请不要管它：不要杀死它，也不要让它停止。完成时会自动唤醒父级。只有在需要再来一份快照时才再次轮询。

### 终止后台任务

使用 `kill_command_or_subagent(task_id)` 终止正在运行的后台任务或子智能体。该工具会先后向 shell 进程发送 SIGTERM 和 SIGKILL，并向子智能体发送 Cancel 和 Shutdown。如果任务被杀死或已经退出，它都会报告成功。

### 常见用例

- **开发服务器**：启动开发服务器并继续编码
- **测试套件**：在修复问题的同时，在后台运行测试
- **构建过程**：启动构建，稍后再查看结果
- **耗时的编译**：启动编译并继续做其他任务

---

## 把运行中的任务发送到后台

在交互式 TUI 中，按 `Ctrl+B` 可以把正在运行的前台命令发送到后台。这是唯一的转入后台的快捷键，不过在命令运行期间发送新消息，也会把该命令转入后台而不是杀死它。在以下情况可以这样做：

- 命令花的时间比预期长。
- 你想在命令运行期间问智能体别的事情。
- 进程启动之后你才意识到它要运行很久。

任务会继续运行，完成时你会收到通知。

---

## /loop 命令

`/loop` 按固定间隔重复运行一个提示词。它适用于轮询任务、定期检查和持续监控。

### 语法

```
/loop [interval] <prompt>
```

间隔格式支持：

| 格式 | 示例 | 描述        |
| ------ | ------- | ------------------ |
| `Ns`   | `60s`   | 每 N 秒（最少 60） |
| `Nm`   | `5m`    | 每 N 分钟    |
| `Nh`   | `2h`    | 每 N 小时      |
| `Nd`   | `1d`    | 每 N 天       |

### 示例

```
/loop 5m Check if the test suite passes and report any failures
/loop 2h Summarize new commits since the last check
/loop 60s Check if the dev server at localhost:3000 is responding
```

### 行为

- 提示词在创建时立即触发，然后按指定间隔重复
- 每次触发都在一个独立的后台子智能体中运行，而不是作为你对话中的一轮。这次触发看不到对话，所以保存的提示词必须自成一体；只有它的结果会传回来
- 周期性任务在 7 天后自动过期
- 同时最多可以有 50 个计划任务处于活动状态

---

## monitor 工具

`monitor` 工具会流式传输长时间运行的脚本产生的事件。输出的每一行都会成为对话中的一条通知。`monitor` 工具是 `/loop` 的流式对应物：定期检查用 `/loop`，实时事件流用 `monitor`。

### 工作原理

1. 你提供一条 shell 命令（`command`）和一个简短的 `description`，后者会出现在每条通知中。
2. Crok 把命令的 stdout 和 stderr 合并到同一个输出文件中。
3. 该文件中的每一行新内容都会成为发送到对话的一条通知。
4. 监视器会一直运行，直到命令退出或你停止它。

### 脚本准则

- **在管道中始终使用 `grep --line-buffered`。**否则管道缓冲会让事件延迟数分钟。
- **在轮询循环中处理暂时性故障**（`curl ... || true`）。一次失败的请求不应该让监视器停下来。
- **使用有选择性的过滤器。**每一行都会变成一条消息，所以绝不要直接管道传输原始日志。
- **让轮询间隔与数据源匹配。**对远程 API 使用 30 秒或更长，以遵守速率限制；对本地检查使用 0.5 到 1 秒。
- **stdout 和 stderr 都会产生事件。**把你不想作为事件的输出重定向——例如追加 `2>/dev/null`——或者把它过滤掉。

### 示例

```bash
# Watch for errors in a log file
tail -f /var/log/app.log | grep --line-buffered "ERROR"

# Monitor file changes in a directory
inotifywait -m --format '%e %f' /watched/dir

# Poll GitHub for new PR comments
last=$(date -u +%Y-%m-%dT%H:%M:%SZ)
while true; do
  now=$(date -u +%Y-%m-%dT%H:%M:%SZ)
  gh api "repos/owner/repo/issues/123/comments?since=$last" \
    --jq '.[] | "\(.user.login): \(.body)"'
  last=$now; sleep 30
done
```

### 持久监视器

对应该在整个会话期间运行的监视器，设置 `persistent: true`：

- PR 监控
- 日志跟踪
- CI 状态监视

用 `kill_command_or_subagent(task_id)` 停止持久监视器。

### 数量控制

如果监视器产生的事件过多，Crok 会自动停止它。发生这种情况时，请用更严格的过滤器重新启动监视器。优先使用 `grep --line-buffered`、`awk` 或只输出你关心的事件的包装脚本。

---

## 调度器

调度器提供了创建周期性任务的更底层 API。`/loop` 是对调度器的便捷封装。

### scheduler_create

创建一个计划任务：

| 参数        | 描述                                              |
| ---------------- | -------------------------------------------------------- |
| `interval`       | 运行的频率：`"5m"`、`"2h"`、`"1d"`、`"60s"`       |
| `prompt`         | 每次触发时要执行的提示词文本                  |
| `fire_immediately`| 除了按间隔触发外，创建时也立即触发（默认：`false`） |
| `recurring`      | 重复运行（默认：`true`）或只触发一次（`false`）          |
| `durable`        | 跨会话持久保存（默认：`false`）               |

每次触发都在一个独立的后台子智能体中运行；没有任何选项可以让它作为对话中的一轮运行。

### scheduler_list

列出所有活动的计划任务，包括它们的 ID、提示词、间隔和下次触发时间。

### scheduler_delete

按 ID 取消一个计划任务。如果找到并移除了该任务，则返回成功。

---

## 任务窗格

在交互式 TUI 中，按 `Ctrl+G` 切换任务窗格。该窗格在一个视图中列出：

- 正在运行的子智能体及其进度
- 活动的后台任务及其状态
- monitor 和 `/loop` 任务，每个都带有实时的行数徽标
- 每个条目的任务 ID

要改为切换提示词队列，请按 `Ctrl+;`。

---

## “仍在运行”状态行

只要后台工作仍在运行而智能体看起来是空闲的——在两轮之间，或者某一轮阻塞在用户可中断的等待上——提示框上方就会出现一条常驻状态行：

```
◎ 1 command · 2 monitors · 1 loop · 1 subagent still running
```

它统计正在运行的后台命令、监视器、计划的 `/loop` 任务和后台子智能体，并在每一项结束时实时更新。其中任何一项都可以唤醒智能体开始新的一轮（命令和子智能体在完成时，监视器在有事件时，循环在计时器到期时），所以这个提示会一直保留，直到什么都不剩。运行中的计数只存在于这条状态行上：完成会以一个“任务已完成”标签落入转录，“已工作”标记保持朴素——转录从不重复或重述运行中的计数。

当某一轮正在等待后台工作（阻塞在 `get_command_or_subagent_output` 中）时，状态行会增加一个提示，说明输入会立即接管：

```
◎ 1 command still running · send a message to interrupt
```

当智能体在等待某个没有实时计数器的东西（休眠，或者已经完成的工作）时，同样的提示会显示为 `◎ waiting · send a message to interrupt`。发送消息会中断等待并立即运行你的消息。转录始终保持其通常的形态：一轮结束时有一个“已工作”标记。当某次完成唤醒了智能体且它做了回复时，该回复有自己的“已工作”标记；智能体静默应答的唤醒不会在转录中留下痕迹——除非它失败了，此时即使是静默唤醒也会出现一行“回合失败”，这样常驻的指示就不会在不可见的情况下停止执行。

---

## 用例与模式

### 开发服务器 + 编码

在后台启动开发服务器并继续编码：

```
Start the dev server with `npm run dev` in the background, then implement the login form.
```

智能体以 `background: true` 运行开发服务器并继续编写代码。服务器启动时，你会看到一条通知。

### 持续的测试监控

```
/loop 5m Run the test suite and report any new failures since the last run
```

每 5 分钟，智能体运行测试，并且只报告新的失败。

### 日志监控

使用 `monitor` 监视特定事件：

```
Monitor the application log for ERROR and WARN entries. Use:
tail -f /var/log/app.log | grep --line-buffered -E "ERROR|WARN"
```

每个错误或警告都会作为通知出现在对话中。

### 监视 CI 流水线

```
/loop 2m Check the status of the GitHub Actions run for this PR. Report when it completes.
```

---

## 最佳实践

- **对一次性的长命令使用 `background`**（构建、测试套件、启动服务器）
- **对周期性检查使用 `/loop`**（CI 状态、测试运行、健康检查）
- **对实时事件流使用 `monitor`**（日志跟踪、文件监视）
- **对延迟的一次性任务使用带 `recurring: false` 的 `scheduler_create`**
- **保持 monitor 的过滤器严格**——优先使用 `grep --line-buffered`，而不是原始日志流
- **不要在普通命令中使用 sleep 循环**来轮询——请改用带 `timeout_ms` 的 `get_command_or_subagent_output`
- **设置合理的轮询间隔**——对远程 API 使用 30 秒以上以避免速率限制，本地检查则更短
