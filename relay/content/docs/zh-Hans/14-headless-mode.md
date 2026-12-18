# 无头模式与脚本编写

无头模式从命令行以非交互方式运行 Crok。它接受单个提示词，以完整的工具权限执行，并返回结果。可用它来自动化任务、编写工作流脚本、构建集成，以及以编程方式解析输出。

---

## 基本用法

以非交互方式传入提示词会触发无头模式。最常见的方式是 `-p` 标志（`--single` 的简写）；`--prompt-json` 和 `--prompt-file` 也会触发它：

```bash
crok -p "Your prompt here"
```

Crok 处理提示词，运行必要的工具，并把结果打印到 stdout。回复完成后进程退出。

---

## 命令行选项

| 标志                    | 说明                                           |
| ----------------------- | ----------------------------------------------------- |
| `-p, --single <PROMPT>` | 要发送的提示词（或使用 `--prompt-json` / `--prompt-file`） |
| `-m, --model <MODEL>`   | 要使用的模型（例如 `grok-4.6`）              |
| `-s, --session-id <ID>` | 用此 **UUID** 创建一个**新**会话（如果 UUID 无效，或在目标会话目录下已被使用，则报错；不会恢复会话，请使用 `-r`/`-c`） |
| `--fork-session`        | 与 `-r`/`-c` 一起使用，分叉为新的会话 ID，而不是追加到原会话 |
| `-r, --resume <ID_OR_TITLE>` | 按 ID 恢复现有会话，或按当前目录下的标题恢复（忽略大小写；在重复项中，唯一一个手动重命名过的匹配项优先；其余重复项会报错并列出它们的 ID；形如 UUID 的值始终按 ID 处理；脚本应优先使用 ID） |
| `-c, --continue`        | 继续当前目录中最近的会话  |
| `--cwd <PATH>`          | 设置工作目录                                 |
| `--output-format <FMT>` | 输出格式：`plain`、`json`、`streaming-json`、`streaming-messages-json` |
| `--include-partial-messages` | 输出原始的 `stream_event` 增量。只影响 `--output-format streaming-messages-json`；其他情况下会被忽略（并给出警告）。 |
| `--yolo`                | 自动批准所有工具执行                      |
| `--rules <TEXT>`        | 系统提示词的自定义规则                    |
| `--tools <TOOLS>`       | 内置工具的允许列表（以逗号分隔）。MCP 元工具仍然可用，除非被拒绝。仅限无头模式。 |
| `--disallowed-tools <TOOLS>` | 要移除的内置工具的拒绝列表（以逗号分隔）。支持 `Agent` 条目。仅限无头模式。 |
| `--max-turns <N>`       | 停止前智能体轮次的最大数量。仅限无头模式。 |
| `--reasoning-effort` / `--effort <LEVEL>` | 推理模型的推理强度。标准级别：`none`、`minimal`、`low`、`medium`、`high`、`xhigh`、`max`（各自是独立的档位；模型只接受其菜单中列出的级别）。也接受按模型的菜单选项 ID（例如 `deep` → 映射为传输值），与 `/effort` 相同。在 TUI 和无头模式下均可使用。 |
| `--permission-mode <MODE>` | 权限模式。`bypassPermissions` 启用始终批准（参见[权限与安全](22-permissions-and-safety.md#permission-modes)）；若要默认拒绝，请在 `.claude/settings.json` 中使用 `defaultMode`。 |
| `--allow <RULE>`        | 带 glob 模式的权限允许规则（可重复）。在 TUI 和无头模式下均可使用。 |
| `--deny <RULE>`         | 带 glob 模式的权限拒绝规则（可重复）。在 TUI 和无头模式下均可使用。 |
| `--prompt-json <JSON>`  | 以 JSON 内容块形式给出的提示词                         |
| `--prompt-file <PATH>`  | 从文件读取提示词                                    |
| `--verbatim`            | 原样发送提示词                          |
| `--no-auto-update`      | 为此会话禁用更新检查                |
| `--sandbox <PROFILE>`   | 用于文件系统/网络访问的沙盒配置         |

> **注意：** `--tools`、`--disallowed-tools`、`--max-turns` 和 `--agents` 是仅限无头模式的标志。如果在交互式 TUI 中使用，会打印警告并忽略该标志。`--reasoning-effort`/`--effort`、`--permission-mode`、`--allow` 和 `--deny` 在两种模式下都可使用。更多标志（智能体和工作树）请参见[其他无头标志](#additional-headless-flags)。

### 工具过滤

使用 `--tools` 把智能体限制在显式指定的工具集中（允许列表），或使用 `--disallowed-tools` 从默认集合中移除特定工具（拒绝列表）。两者都接受以逗号分隔的工具名称。

工具名称是内部的工具 ID（例如 shell 工具是 `run_terminal_cmd`，而不是 `bash`）。

```bash
# Only allow read-only tools
crok -p "Explain this codebase" --tools "read_file,grep,list_dir"

# Remove web access and file editing
crok -p "Review this code" --disallowed-tools "web_search,web_fetch,search_replace"

# Remove shell access
crok -p "Review this code" --disallowed-tools "run_terminal_cmd"
```

`--disallowed-tools` 还支持特殊的 `Agent` 条目，用来控制子智能体的生成：

| 条目                  | 效果                                  |
| ---------------------- | --------------------------------------- |
| `Agent`                | 阻止所有子智能体的生成             |
| `Agent(explore)`       | 只阻止 `explore` 子智能体类型  |
| `Agent(explore, plan)` | 阻止多个指定的类型           |

```bash
# Prevent the agent from spawning any subagents
crok -p "Fix this bug" --disallowed-tools "Agent"

# Block only the explore subagent
crok -p "Refactor this module" --disallowed-tools "Agent(explore)"
```

`--tools` 会保留所选智能体配置的注入策略：标准配置会先注入已启用的可选工具，然后再应用允许列表，而精选配置则保持严格。最终的工具集保留所请求的工具，外加始终启用的 MCP 元工具。当两个标志同时存在时，`--disallowed-tools` 优先。

### 权限规则（`--allow` / `--deny`）

权限规则控制特定的工具调用是自动批准、拒绝，还是需要用户确认。与 `--disallowed-tools`（完全移除工具）不同，权限规则让工具保持可用，但对其执行加以限制。

规则使用 `ToolPrefix(glob_pattern)` 语法：

| 前缀        | 控制的内容                   |
| ------------- | ---------------------------------- |
| `Bash(...)`   | Shell 命令执行            |
| `Edit(...)`   | 文件编辑（路径 glob）           |
| `Write(...)`  | 文件写入（路径 glob）           |
| `Read(...)`   | 文件读取（路径 glob）           |
| `Grep(...)`   | 搜索操作（路径 glob）      |
| `WebFetch(...)` | URL 获取（glob 或 `domain:host`） |
| `MCPTool(...)` | MCP 工具调用              |

对于路径规则（`Read`、`Edit`、`Write`、`Grep`），`*` 是单层通配符，`**` 是递归的。对于 `Bash` 规则，`*` 匹配包括空格在内的任意字符。不带括号的裸前缀匹配该类型的所有调用，`Bash(cmd:*)` 等价于对 `cmd` 的前缀匹配。完整的匹配语义请参见 [22-permissions-and-safety.md](22-permissions-and-safety.md#rule-matching-reference)。

```bash
# Deny shell commands matching "rm*"
crok -p "Clean up this project" --deny "Bash(rm*)"

# Allow npm commands, deny sudo
crok -p "Set up the project" --allow "Bash(npm*)" --deny "Bash(sudo*)"

# Allow all bash commands (auto-approve without prompting)
crok -p "Build the project" --allow "Bash"
```

`--allow` 和 `--deny` 可以重复使用。拒绝规则优先于允许规则。

---

## 输出格式

无头模式支持四种输出格式，用 `--output-format` 选择。

### plain（默认）

人类可读的文本，适合直接显示或通过管道传递：

```
Here's a summary of the codebase...
```

### json

在回复完成后输出单个 JSON 对象：回复文本、停止原因、会话 ID、请求 ID（有推理时还有 `thought`）。当提示词已到达模型时，同一个对象还会带有花费字段（`usage`、`num_turns`、`modelUsage`、费用）。`stopReason` 是 snake_case 形式的 ACP/Messages 标记（`end_turn`、`max_tokens` 等）。

```json
{
  "text": "Here's a summary of the codebase...",
  "stopReason": "end_turn",
  "sessionId": "abc123",
  "requestId": "xyz789",
  "num_turns": 7,
  "usage": {
    "input_tokens": 7210,
    "cache_read_input_tokens": 41000,
    "cache_creation_input_tokens": 0,
    "output_tokens": 1893,
    "reasoning_tokens": 412,
    "total_tokens": 50103
  },
  "modelUsage": {
    "grok-4.6": {
      "inputTokens": 7210,
      "outputTokens": 1893,
      "cacheReadInputTokens": 41000,
      "modelCalls": 7,
      "costUSD": 0.01268905
    }
  },
  "total_cost_usd": 0.01268905,
  "total_cost_usd_ticks": 126890500
}
```

使用说明：

- `usage` 汇总该提示词的 token，包括在轮次结束前已完成的子智能体（它们也在各自的 `modelUsage` 键下）。压缩和其他辅助模型调用不计入。
- **Token 字段策略（无头结果 / `end` / 错误花费）：**
  - `usage.input_tokens` 和 `modelUsage.*.inputTokens` **仅包含未缓存的部分**。
  - `cache_read_input_tokens` / `cacheReadInputTokens` 是缓存命中。
  - `total_tokens` 是完整的输入 + 输出（包含两种缓存桶）：
    `total_tokens = input_tokens + cache_read_input_tokens + cache_creation_input_tokens + output_tokens`。
  - ACP 的 `_meta.usage.inputTokens`（PromptUsage）仍然是**完整的**提示词总和；只有无头投影器会扣除缓存。做花费自动化时请优先使用无头字段。
- `num_turns` 统计在提示词账本上记录的主智能体模型轮数（报告了用量的工具循环轮次）。子智能体的采样器调用不会增加它。按模型的调用次数（包括子智能体）保留在 `modelUsage.*.modelCalls` 中。它与 `--max-turns` 属于同一个计数器系列，但当某些轮次缺少用量或触发了开关时，并不保证两者完全相等。
- 只有当服务器报告了**完整的**费用时，才会出现 `total_cost_usd`。没有它表示未报告或不完整，绝不代表免费。目前只为 API 密钥流量标注费用；池/OAuth 路径在服务器标注费用之前通常会省略它。当某些调用缺少费用时，`cost_is_partial` 为 true，并且**所有**费用浮点数都会被省略（`total_cost_usd` 以及每个 `modelUsage.*.costUSD`），这样使用方就无法把各模型的行相加，得出一张虚假的完整账单。
- 不报告费用的提供商（除 xAI 和 OpenRouter 之外的所有提供商，包括订阅计划）会按该模型的标准 API 价格计价，此时结果会在 `total_cost_usd` 旁带上 `cost_is_estimated: true`。对没有已知 API 价格的模型发起的调用，算作没有费用的调用。
- `total_cost_usd_ticks` 是同一个值，以精确的整数 tick 表示（1 USD = 10^10 tick），并在相同条件下出现。请把它用于账单核对：把每次调用的 tick 相加，会与服务器的用量导出完全一致，而浮点美元无法保证这一点。
- 当子智能体的用量无法应用、嵌套的子智能体用量不完整，或成功路径的排空超时（轮次任务上最多 120 秒）时，`usage_is_incomplete` 为 true，费用浮点数同样被省略（token 总数可能少算了子智能体）。取消时的快照不做那么长的排空，并在子智能体仍在运行时标记为不完整。在没有记录任何 token 的情况下不完整，只会输出 `usage_is_incomplete`（没有为零的 `usage` 对象）。
- 从未到达模型的提示词会省略花费字段。

`sessionId` 字段可用于稍后恢复对话。

失败时，Crok 会输出一个错误对象（进程以非零状态码退出）。当记录了用量时，提示词级别的失败也可能包含固定的花费字段：

```json
{"type":"error","message":"Couldn't start session: ..."}
```

### streaming-json

以换行分隔的 JSON，每行一个带 `type` 标签的对象，由智能体的 ACP 会话更新派生而来。叶子字段名（`toolCallId`、`kind`、`rawInput`、`rawOutput`）遵循 ACP；`toolName` 和 `usage` 行是 xAI 的扩展。使用时按 `type` 分支处理。

```json
{"type":"thought","data":"Analyzing the directory structure..."}
{"type":"tool_call","toolCallId":"call_1","title":"Read","kind":"read","status":"in_progress","toolName":"read_file","rawInput":{"path":"src/main.rs"},"content":[],"locations":[]}
{"type":"tool_call_update","toolCallId":"call_1","status":"completed","content":[],"rawOutput":{"lines":42},"locations":[]}
{"type":"text","data":"Here's a summary"}
{"type":"usage","messageId":"resp_1","stopReason":"end_turn","usage":{"input_tokens":812,"output_tokens":45,"cache_read_input_tokens":0,"cache_creation_input_tokens":0,"reasoning_tokens":0},"signature":"..."}
{"type":"end","stopReason":"end_turn","sessionId":"abc123","requestId":"xyz789","usage":{...},"num_turns":7,"modelUsage":{...}}
```

事件类型：

| 类型               | 说明                                                                                  |
| ------------------ | ------------------------------------------------------------------------------------------- |
| `text`             | 智能体回复文本的一个片段                                                          |
| `thought`          | 内部推理（思考 token）                                                          |
| `tool_call`        | 智能体发起的一次工具调用（`toolCallId`、`toolName`、`kind`、`status`、`rawInput`、`content`、`locations`） |
| `tool_call_update` | 工具调用的进度或结果（`status`、`rawOutput`、`content`、`locations`）            |
| `usage`            | 每次回复的边界（`messageId`、`stopReason`、`usage`、`signature`），每个模型回复一条 |
| `plan`             | 智能体当前的计划（`entries`）                                                          |
| `available_commands` | 工具和斜杠命令列表（`tools`、`commands`）                                          |
| `end`              | 最终事件，带有元数据，并在可用时带有花费字段                                    |
| `error`            | 发生了错误（带有 `message`，以及花费字段，如果有的话）                               |

`end` 始终是最后一个事件。`end` 上的花费字段与 json 对象的形态一致（snake_case 的未缓存 `input_tokens`、安全的费用浮点数）。`end.stopReason` 是 snake_case 形式的轮次停止原因（`end_turn`、`max_tokens`、`max_turn_requests`、`refusal`、`cancelled`）；每次回复中提供商原样的原因（例如 `tool_use`、`pause_turn`）在 `usage` 行的 `stopReason` 上。每次回复的 `message_id`/`stopReason`/`signature` 在 Messages API 后端上会被填充；其他后端报告它们所携带的内容。

Crok 还可能输出 `max_turns_reached` 和 `auto_compact_*` 事件；请不要把这个列表当作完整的，并按 `type` 分支处理。

### streaming-messages-json

以换行分隔的 JSON，采用 Messages API `stream-json` 的传输格式。携带数据的部分与 Messages 的形态完全一致。这包括 `assistant`/`user` 消息体、`usage`、`tool_use`/`tool_result`、内联的网页搜索、`stop_reason`，以及 `--include-partial-messages` 的事件分帧。重建消息、读取花费或检测错误的使用方无需任何改动即可工作。

`system`/`init` 行和最终的 `result` 行携带元数据。Crok 会输出它有真实数据的字段，并省略它无法填充的纯占位字段，而不是用零去填充。因此，这两行可能无法通过严格的 `init`/`result` schema 校验。各字段在下面列出。在把任何单个字段视为权威之前，请先阅读准确性说明。如果需要一个没有占位形态的、干净的 xAI 原生流，请使用 `streaming-json`。

流以一条 `system`/`init` 行开头，接着是 `assistant` 消息（其 `message.content[]` 包含 `text`、`thinking` 和 `tool_use` 块）、携带 `tool_result` 块的 `user` 消息，以及最终的 `result`：

```json
{"type":"system","subtype":"init","session_id":"abc123","apiKeySource":"user","model":"grok-4.6","cwd":"/repo","permissionMode":"default","tools":["read_file","bash"],"slash_commands":["review"],"mcp_servers":[{"name":"linear","status":"connected"}],"skills":[],"uuid":"..."}
{"type":"assistant","message":{"id":"msg_0","type":"message","role":"assistant","model":"grok-4.6","content":[{"type":"text","text":"Let me read the file."},{"type":"tool_use","id":"call_1","name":"read_file","input":{"path":"src/main.rs"}}],"stop_reason":"tool_use","stop_sequence":null,"usage":{...}},"parent_tool_use_id":null,"session_id":"abc123","uuid":"..."}
{"type":"user","message":{"role":"user","content":[{"type":"tool_result","tool_use_id":"call_1","content":"fn main() {}","is_error":false}]},"parent_tool_use_id":null,"session_id":"abc123","uuid":"..."}
{"type":"result","subtype":"success","is_error":false,"duration_ms":0,"duration_api_ms":0,"num_turns":7,"result":"Here's a summary...","stop_reason":"end_turn","total_cost_usd":0.0127,"usage":{"input_tokens":812,"output_tokens":210,"cache_read_input_tokens":0,"cache_creation_input_tokens":0,"server_tool_use":{"web_search_requests":0}},"modelUsage":{},"session_id":"abc123","uuid":"..."}
```

消息类型：

| 类型        | 说明                                                              |
| ----------- | ---------------------------------------------------------------------- |
| `system`    | 会话前导（`subtype: "init"`），带有模型、cwd、权限模式、工具、斜杠命令和 MCP 服务器。`subtype: "compact_boundary"` 标记一次自动压缩 |
| `assistant` | 一条模型消息；`message.content[]` 包含 `text`/`thinking`/`tool_use`，对于内联的后端网页搜索，还有 `server_tool_use`/`web_search_tool_result` |
| `user`      | 工具结果，以 `message.content[]` 中的 `tool_result` 块形式给出         |
| `result`    | 最终消息，带有最终文本、停止原因和花费字段         |

`assistant` 和 `user` 消息带有 `session_id`、`uuid` 和 `parent_tool_use_id`（主对话为 `null`）。`system`/`init` 行和最终的 `result` 行带有 `session_id` 和 `uuid`，但没有 `parent_tool_use_id`。

每一行上的 `uuid` 都是为每条输出的行新生成的。它不是提供商、消息或事件的 ID，也不是关联键。它与提供商的 `message.id` 不匹配（那个值在 `assistant.message.id` 上）。即使对于描述同一条消息的多行，它在每行上也是唯一的，并且不携带任何跨行或跨运行的身份。不要用它来做关联或去重。

文本和推理片段会被归并为每个模型回复一条 assistant 消息。一个回复中并行的 `tool_result` 块会被归并为一条 `user` 消息。`result.result` 是最终的智能体消息文本。在默认模式下，没有产生内容块的模型回复不会输出 `assistant` 行。只有 `--include-partial-messages` 才会把这样的回复以其空的 `message_start` … `message_stop` 包络体现出来。

在 `init` 上，`skills` 是实时的。它列出会话中用户可调用的技能名称，是来自会话所公布命令的 `slash_commands` 的一个子集；如果会话没有提供任何技能，则为 `[]`。`init` 行只输出一次，被推迟到第一条输出行，这样它能捕获会话所公布的 `tools`、`slash_commands` 和 `skills`。Messages schema 没有定义第二个 `init`，所以流开始之后才发生变化的命令列表不会被重新公布。

`init` 的其他字段携带真实数据：

- `apiKeySource` 对 API 密钥身份验证是 `user`，否则是 `oauth`。Crok 不区分 schema 中的 `project`、`org` 和 `temporary` 来源。
- `permissionMode` 是映射到 Messages 枚举的有效无头模式：`--permission-mode` 的值，或在 `--yolo` 下为 `bypassPermissions`，否则为 `default`。诸如 `auto` 之类仅 Crok 才有的模式会折叠为 `default`。
- `mcp_servers[].status` 是一次 `x.ai/mcp/list` 快照，只为 `streaming-messages-json` 输出：`connected`、`failed`、`needs-auth`、`pending` 或 `disabled`。仍在握手的服务器是 `pending`。只有在会话报告 `sessionMcpResolved` 之后才会标记 `disabled`；尚未解析的列表行即使 `enabled` 仍为 false 也是 `pending`。该快照不会等待 Blocking 启动宽限期；该宽限期仍然适用于提示词的工具集。其他输出格式会省略这个数组，也不会调用 `x.ai/mcp/list`。

Crok 会省略 schema 中它没有数据的纯占位 `init` 字段，而不是输出虚设的值：`claude_code_version`、`output_style` 和 `plugins`。

`result` 包含 `duration_ms`、`duration_api_ms`、`num_turns`、`stop_reason`、`total_cost_usd`、`usage`（Messages API 的 `message.usage` 形态）和 `modelUsage`。在错误子类型上还包含 `errors[]`。Crok 会省略 schema 中始终为空的 `permission_denials`，因为它不收集权限拒绝信息。`structured_output`（配合 `--json-schema`）是 snake_case，与 schema 一致。

`model` 出现在 `init` 和每个 `assistant` 帧上。已知时它是真实的模型 ID，只有在输出时不知道任何模型的情况下才是字面值 `"unknown"`。

assistant 帧的 `stop_sequence` 是端到端接通的。当模型因为某个已配置的停止序列而停止时（`stop_reason: "stop_sequence"`），它携带提供商匹配到的停止序列，在其他所有停止原因和后端上则为 `null`。在 `--include-partial-messages` 的分帧中，匹配到的序列会同时出现在刷出的 `assistant` 帧和部分的 `message_delta.stop_sequence` 中，所以部分重建与该帧一致。只有部分的 `message_start.stop_sequence` 保持为 `null`，因为在消息开始时还不知道匹配到的序列。

输出的错误子类型有 `error_max_turns`、`error_during_execution` 和 `error_max_structured_output_retries`。schema 中的 `error_max_budget_usd` 子类型从不输出，因为 crok 没有预算功能。

`result.usage` 报告 Messages 的 `message.usage` 形态，三个 token 桶互不相交：`input_tokens`（未缓存）、`cache_read_input_tokens` 和 `cache_creation_input_tokens`。Crok 从该轮次的聚合账本推导出它们，并按这些桶重新整形。子智能体的缓存创建包含在 `cache_creation_input_tokens` 中。聚合账本把它作为独立的桶来跟踪，所以它不再被并入 `input_tokens`。

`result.usage` 始终输出数值桶，即使数据缺失。当该轮次的用量账本不完整（与在 `json` 格式中出现 `usage_is_incomplete` 的条件相同），或者根本没有聚合账本到达归约器时，就会发生这种情况。crok 无法统计的任何桶都会回退到 `0`，因为 Messages API 的 schema 没有表示不完整或缺失用量的标记。在这两种情况下，归约器都会向 stderr 记录一条警告。请把这里全为零的 `usage` 理解为“未知”，而不是“免费”。

嵌套的 `server_tool_use` 计数器会被填充。`web_search_requests` 是本次运行中发出的*成功*后端网页搜索的数量。失败的搜索以及非搜索的 `WebSearch` 操作（例如 open_page）不计入，这与不对出错的搜索计费的 Messages API 一致。失败的后端搜索仍然会以错误的形态输出一个 `web_search_tool_result`（`content.type: "web_search_tool_result_error"`），但不计数。它的 `error_code` 是固定的 `"unavailable"` 占位值，而不是从后端转发的代码。没有 `web_fetch_requests` 键，因为 crok 没有服务端的 `web_fetch`，所以省略了这个占位项。

后端网页搜索是内联的。它会并入周围文本所在的同一个 `assistant` 帧。该帧带有一个 `server_tool_use` 块（`name: "web_search"`、`input.query`），紧接着是一个 `web_search_tool_result` 块。该结果块的 `tool_use_id` 与 `server_tool_use.id` 匹配，它的 `content` 是由 `{type, url, title}` 组成的 `web_search_result` 命中数组。这符合 Messages API 的内联服务端工具形态，而不是把回复拆分到多个帧中。

X 搜索和代码解释器是一处有文档记录的差异。它们保持通用的形态，表现为客户端的 `tool_use` 块加上一个 `user` 的 `tool_result`，因为 Messages API 没有为它们定义内联的块类型。其他所有客户端工具同样保持 `tool_use`/`tool_result` 的拆分。

`--include-partial-messages` 输出原始的事件分帧，让使用方可以用 Messages 的流式累加器重建每条消息。分帧包括 `message_start`、`content_block_start`/`content_block_delta`/`content_block_stop`、`message_delta` 和 `message_stop`。它携带累加器所需的结构性事件。这些增量比 Messages API 的 token 级流式更粗：工具输入以单个 `input_json_delta` 到达，并且从不产生 `citations_delta`（见下文）。结果是对每条消息的忠实重建，而不是逐 token 的回放。

在 Messages API 后端上，分帧是忠实的。`message_start` 携带真实的提供商 `message.id` 和输入侧的 `usage`。思考块会在该块的 `content_block_stop` 之前，按顺序输出它的 `signature_delta`。`message_start.usage` 的输入侧报告在消息开始时已知的全部三个提示词侧桶：`input_tokens`（未缓存的部分）、`cache_read_input_tokens` 和 `cache_creation_input_tokens`。因此缓存命中在 `message_start` 上就可见，而不是只在稍后的 `message_delta`/`result` 中才出现。`output_tokens` 在那里初始为 `0`，并在 `message_delta` 上最终确定。开始了但没有产生任何内容的回复，仍然会输出不含内容块的 `message_start` … `message_stop` 包络。

有些后端只在轮次结束时才提供每次回复的元数据。这些后端会回退到合成的 `message_start.id` 和初始为零的输入 `usage`。它们把推理的 `signature` 推迟到最终的 `assistant` 行，在这种情况下以它为准。

工具调用的输入以单个携带完整参数 JSON 的 `input_json_delta` 输出，随后是 `content_block_stop`。它不是一系列 token 级的片段。这是与 Messages API 增量式 `partial_json` 流式的有意差异。Crok 的 ACP 工具调用路径会在参数被完整解析之后，把每次工具调用作为一个经过验证的 JSON 对象交付，所以单个增量才是准确的表示。无论哪种方式，把 `partial_json` 拼接起来的使用方都会重新组装出相同的对象。后端网页搜索 `server_tool_use` 块的 `input.query` 也以同样的方式输出，即一个 `input_json_delta`。

Messages API 的 `citations_delta` 携带被引用文本片段的内联引用，例如来自网页搜索的引用。这个流不会产生它。Crok 的 Messages 内容增量仅限于文本、思考、签名和工具输入 JSON，所以没有引用数据可以作为 `citations_delta` 呈现。后端网页搜索的来源 URL 改为内联报告在已完成的 `web_search_tool_result` 块上（见上文），而不是作为按片段的文本引用。

少数字段存在准确性方面的注意事项。

`duration_ms` 是提示词执行的挂钟时间。`duration_api_ms` 是各次调用*已报告*的模型时间之和。不报告自身耗时的模型调用贡献 `0`，所以 `duration_api_ms` 可能少算真实的 API 时间。

`num_turns` 和 `total_cost_usd` 在已知时是权威的。不知道时，`num_turns` 回退为本轮已完成的模型回复数，而 `total_cost_usd` 回退为 `0`。已完成但没有内容的回复不会输出 `assistant` 行，但仍然算作一个轮次。花费绝不会多报。

`modelUsage` 携带 crok 跟踪的每个模型的 token 和费用字段，外加归属于当前模型的 `webSearchRequests`。归约器跟踪的是单个全局的网页搜索计数，而不是按模型的，所以整个计数落在当前或最后一个模型上，其他行保持 `0`。当某个模型的费用未知或被扣留时，每个模型的 `modelUsage.*.costUSD` 为 `0`。这与顶层 `total_cost_usd` 的“失败即归零”行为相同。`json` 格式在部分时会完全省略费用浮点数，而这个流保留该字段并置为 `0`。`contextWindow` 是当前模型真实的总上下文窗口（与 crok 用于自动压缩的值相同），并且只出现在当前模型的行上。其他行会省略它，窗口未知时当前行也会省略它。`maxOutputTokens` 在 crok 中没有目录，所以这个键被完全省略。当没有可用的按模型细分时，`modelUsage` 为 `{}`。

与 `streaming-json` 一样，这个流是只读的。工具批准和其他双向流程使用 ACP 接口（`crok agent`）。

---

## 无头模式下的会话管理

默认情况下，每次 `crok -p` 调用都会创建一个全新的会话。要在多次调用之间保持上下文，请使用会话标志。

### 命名会话（`-s`）

要在多次无头调用之间延续上下文，请使用 `-r/--resume` 或 `-c/--continue`。`-s/--session-id` 只用于创建带 **UUID** 的**新**会话（如果不是 UUID，或在目标目录下已被使用，则报错）。较早的、隐藏的 `-s` 更新或插入/恢复行为已经取消。请使用 `-r`/`-c` 来继续。与 `-r`/`-c` 一起使用时，`-s` 需要 `--fork-session`：

```bash
# Start a headless session and capture its ID
crok -p "Review the changes in this PR" --output-format json | jq -r '.sessionId'

# Continue in the same session
crok -p "Now check for security issues" --resume "<id>"

# Optional: create with a client-chosen UUID (must not already exist)
crok -p "hello" --session-id "$(uuidgen | tr '[:upper:]' '[:lower:]')" --output-format json
```

> **注意：** `-s/--session-id` 只会创建新会话（有效的 UUID；如果已被使用则报错）。请使用 `-r` 来恢复。

### 恢复（`-r`）

`-r/--resume` 标志按 ID 恢复指定的会话；当值不是 ID 时，则按当前目录下的标题恢复，忽略大小写（在重复项中，唯一一个手动重命名过的匹配项优先；其余重复项会报错并列出它们的 ID；形如 UUID 的值始终按 ID 处理，所以脚本应优先使用 ID）。如果会话不存在，则报错：

```bash
# Get the session ID from a previous JSON response
crok -p "Remember: the secret number is 42" --output-format json
# Output includes "sessionId": "abc123"

# Resume that exact session
crok -p "What's the secret number?" --resume abc123
```

### 继续（`-c`）

`-c/--continue` 标志继续当前工作目录中最近的会话：

```bash
crok -p "Continue where we left off" -c
```

### 提取会话 ID

使用 `--output-format json` 并解析 `sessionId` 字段：

```bash
crok -p "Hello" --output-format json | jq -r '.sessionId'
```

---

## 管道输入与输出

无头模式与 Unix 管道和重定向配合得很自然。

### 标准输出

```bash
# Pipe output to a file
crok -p "Generate a README" > README.md

# Parse JSON output with jq
crok -p "List files" --output-format json | jq -r '.text'
```

### 标准输入

无头模式不会把通过管道传入的 stdin 读入提示词。请通过命令替换或 `--prompt-file` 传入外部内容：

```bash
# Include git diff as context via command substitution
crok -p "Write a concise commit message for these changes:

$(git diff --staged)"

# Or read the prompt from a file
crok --prompt-file ./prompt.txt
```

---

## CI/CD 集成示例

### 自动化代码审查

```bash
crok -p "Review changes for bugs and security issues." \
  --output-format json --yolo | jq -r '.text' > review.md
```

### 提交前钩子

```bash
crok -p "Review staged changes for obvious bugs. Reply OK if fine, or list issues." \
  --yolo --output-format json | jq -r '.text' | grep -q "^OK" || exit 1
```

### 批处理

```bash
for file in src/*.js; do
  crok -p "Migrate $file from CommonJS to ES modules." --yolo
done
```

---

## 脚本编写模式

### Python 封装

Crok 的无头模式可以封装成兼容 OpenAI 的聊天补全 API：

```python
import asyncio
import json
import os

class CrokChat:
    """Simple OpenAI-compatible wrapper using headless mode."""

    def __init__(self, cwd="."):
        self.cwd = cwd
        self.env = {**os.environ}

    def _build_cmd(self, prompt, model, stream):
        return ["crok", "-p", prompt, "-m", model, "--cwd", self.cwd,
                "--output-format", "streaming-json" if stream else "json",
                "--yolo"]

    async def create(self, messages, model="grok-4.6", stream=False):
        prompt = messages[-1]["content"] if len(messages) == 1 else "\n".join(
            f"{m['role']}: {m['content']}" for m in messages
        )
        cmd = self._build_cmd(prompt, model, stream)

        if stream:
            return self._stream(cmd)

        proc = await asyncio.create_subprocess_exec(
            *cmd, env=self.env, stdout=asyncio.subprocess.PIPE
        )
        stdout, _ = await proc.communicate()
        data = json.loads(stdout.decode()) if stdout else {"text": ""}
        return {
            "choices": [{
                "message": {"role": "assistant", "content": data.get("text", "")},
                "finish_reason": "stop"
            }]
        }

    async def _stream(self, cmd):
        proc = await asyncio.create_subprocess_exec(
            *cmd, env=self.env, stdout=asyncio.subprocess.PIPE
        )
        async for line in proc.stdout:
            if not line.strip():
                continue
            event = json.loads(line)
            if event.get("type") == "text":
                yield {"choices": [{"delta": {"content": event["data"]}}]}
            elif event.get("type") == "end":
                yield {"choices": [{"delta": {}, "finish_reason": "stop"}]}


async def main():
    client = CrokChat(cwd=".")
    response = await client.create(
        [{"role": "user", "content": "What files are here?"}]
    )
    print(response["choices"][0]["message"]["content"])

asyncio.run(main())
```

### Shell 脚本

```bash
#!/bin/bash
# Run a code review and exit with failure if issues are found

RESULT=$(crok -p "Review this PR for bugs. Output JSON with 'issues' array." \
  --output-format json --yolo | jq -r '.text')

ISSUE_COUNT=$(echo "$RESULT" | jq '.issues | length' 2>/dev/null || echo "0")

if [ "$ISSUE_COUNT" -gt 0 ]; then
  echo "Found $ISSUE_COUNT issues"
  echo "$RESULT" | jq '.issues[]'
  exit 1
fi

echo "No issues found"
```

---

## 自动化场景下的始终批准

`--always-approve`（别名 `--yolo`，等同于 `--permission-mode bypassPermissions`）在没有交互式权限提示的情况下运行工具调用。拒绝规则、钩子和管理员锁定仍然生效（参见[权限与安全](22-permissions-and-safety.md#permission-modes)）。

```bash
crok -p "Format all files" --always-approve
crok -p "Run the tests and fix any failures" --cwd ~/projects/my-app --always-approve
```

对于智能体服务器和 SDK，请参见[智能体模式](15-agent-mode.md#automation-and-sdks)。

---

## 无头模式的环境变量

影响无头模式的关键环境变量：

| 变量                        | 说明                                                   |
| ------------------------------- | ------------------------------------------------------------- |
| `OPENROUTER_API_KEY`            | OpenRouter API 密钥（CI 中最简单的凭据）           |
| `ANTHROPIC_API_KEY`             | Claude API 密钥（`anthropic/...` 模型）                       |
| `CROK_ANTHROPIC_CACHE_TTL`      | `5m` 或 `1h`（默认）：Anthropic 在两次请求之间保留提示词缓存的时长。当请求连续发出、没有停顿时，`5m` 更便宜 |
| `CROK_ANTHROPIC_CACHE_DIAGNOSTICS` | `off` 会让请求不再询问 Anthropic 它们与上一个请求有何不同（参见[缓存诊断](02-authentication.md#cache-diagnostics)） |
| `DEEPSEEK_API_KEY`              | DeepSeek API 密钥                                              |
| `META_API_KEY`                  | Meta Model API 密钥（`meta/...` 模型）；`MODEL_API_KEY` 同样有效 |
| `ZAI_API_KEY`                   | 来自 z.ai 的 GLM Coding Plan 密钥（`glm/...` 模型）              |
| `ZHIPU_API_KEY`                 | 来自 bigmodel.cn 的 GLM Coding Plan 密钥（`glm-cn/...` 模型）    |
| `XAI_API_KEY`                   | 用于由 xAI 自己的 API 提供的模型的普通 xAI API 密钥（可选） |
| `CROK_HOME`                    | 覆盖配置目录（默认：`~/.crok`）                |
| `CROK_LOG_FILE`                | 日志文件的路径（原样用作路径；在无头模式和 TUI 中都有效，并遵循 `RUST_LOG`） |
| `RUST_LOG`                     | 日志级别过滤器（例如 `debug`）。无头模式把日志输出到 stderr。     |

对于没有浏览器访问的 CI 环境，请设置 `OPENROUTER_API_KEY`：

```bash
export OPENROUTER_API_KEY="sk-or-..."
crok -p "Run the test suite" --yolo -m openrouter/x-ai/grok-4
```

---

## 退出码

| 代码 | 含义                              |
| ---- | ------------------------------------ |
| `0`  | 成功。提示词正常完成 |
| `1`  | 错误。身份验证失败、网络错误或运行时错误 |
| `130` | 被 SIGINT（Ctrl+C）中断                                   |
| `143` | 被 SIGTERM 终止                                            |

---

## 无头环境的身份验证

在无头场景下，请用下列方式之一进行身份验证：

- **`OPENROUTER_API_KEY`**：CI 中最简单的方式。参见上文的[环境变量](#environment-variables-for-headless)。
- **`crok login openrouter --with-api-key`**：保存从 stdin 读取的密钥，无需浏览器。
- **`crok login openai-codex`**：通过浏览器登录 ChatGPT 订阅。请在有浏览器的机器上运行，必要时把 `~/.crok/provider-auth/` 复制到目标机器。

已保存的提供商凭据会被自动使用。参见[身份验证](02-authentication.md#headless-and-ci)。

---

## 小贴士

- 无头模式**默认启动一个全新的会话**。请使用 `-r/--resume` 或 `-c/--continue` 在多次调用之间保持上下文。
- `--output-format json` 的响应始终包含一个 `sessionId`，你可以在后续调用中配合 `--resume` 使用。
- 把 `--yolo` 与 `--rules` 结合使用来设置护栏：`crok -p "..." --yolo --rules "Never delete files"`。
- 调试时，请提高日志级别并捕获 stderr：`RUST_LOG=debug crok -p "..." 2> debug.log`。

---

## 项目根目录发现

Crok 启动时，会从 `--cwd`（或当前目录）向上遍历，直到找到 `.git` 目录，以此发现项目根目录。

注意：如果 `--cwd` 嵌套在一个大型仓库（例如 monorepo）中，Crok 会把该仓库发现为项目根目录，并把它的发现范围（AGENTS.md、技能、git 历史）限定在其中，这可能使启动变慢。请把 `--cwd` 指向你想要工作的具体子项目，以保持较小的范围。

---

## 文件位置

Crok 把数据存储在 `~/.crok` 中（用 `CROK_HOME` 覆盖；参见[无头模式的环境变量](#environment-variables-for-headless)）：

| 路径                     | 内容                              |
| ------------------------ | ------------------------------------- |
| `config.toml`            | 用户配置                    |
| `provider-auth/`         | 已保存的提供商凭据（OpenRouter、Codex、Anthropic、DeepSeek、GLM） |
| `sessions/`              | 会话记录（SQLite）          |
| `memory/`                | 跨会话记忆存储            |
| `logs/`                  | 内部日志文件（例如 `unified.jsonl`） |
| `logs/mcp/`              | MCP 服务器日志                       |
| `skills/`                | 用户技能定义                |
| `personas/`              | 用户范围的智能体角色        |
| `crash/`                 | 崩溃报告                         |
| `trace-exports/`         | 会话跟踪导出                 |
| `worktrees/`             | Git 工作树元数据                 |

### 只读的 `~/.crok`

对于容器或 CI，可以把 `~/.crok` 以只读方式挂载：

- 预先填充 `provider-auth/`，或使用 `OPENROUTER_API_KEY`
- 会话持久化会静默失败（临时性的）

```bash
export OPENROUTER_API_KEY="sk-or-..."
export CROK_DISABLE_AUTOUPDATER=1
crok -p "..." --no-auto-update
```

---

## 抑制更新检查

由这个分支构建的 Crok 从不检查更新，也不会自行更新，所以下面的设置对它没有任何作用。保留它们是为了与为 grok 编写的脚本兼容。

| 方法                          | 范围     |
| ------------------------------- | --------- |
| `--no-auto-update`              | 会话   |
| `CROK_DISABLE_AUTOUPDATER=1`    | 进程   |
| 非 TTY 的 stderr（自动检测）  | 自动 |
| `[cli] auto_update = false`     | 持久|

把 `CROK_DISABLE_AUTOUPDATER` 设为假值（`0`、`false`、`off`、`no` 或空，不区分大小写）等同于未设置。智能体 SDK 会为它们启动的非 leader 智能体注入 `CROK_DISABLE_AUTOUPDATER=1`（SDK 隔离环境中的假值会保持更新开启），并且 stdio 智能体会跳过它的后台更新，除非它是从受管理的安装（`$CROK_HOME/bin/grok`）运行的。

更新消息输出到 **stderr**。stdout 保持干净，以便用于 `--output-format json`。另请参见[无头模式的环境变量](#environment-variables-for-headless)。

---

## 其他无头标志

这些标志是对上面[命令行选项](#command-line-options)表的补充。那里已经列出的标志（`--prompt-json`、`--prompt-file`、`--verbatim`、`--sandbox`、`--no-auto-update`）不在这里重复。

| 标志                          | 说明                                       |
| ----------------------------- | ------------------------------------------------- |
| `--agent <NAME>`              | 智能体名称或定义文件路径                |
| `--agents <JSON>`             | 以 JSON 给出的内联子智能体定义               |
| `--system-prompt-override`    | 覆盖智能体的系统提示词                |
| `--no-plan`                   | 禁用计划模式                                 |
| `--no-subagents`              | 禁用子智能体的生成                         |
| `CROK_MEMORY=0`                | 为该进程禁用跨会话记忆      |
| `--disable-web-search`        | 禁用网页搜索和获取工具                |
| `--no-alt-screen`             | 内联运行（不使用备用屏幕）                  |
| `--worktree [NAME]`           | 从当前检出创建一个 git 工作树（包含未提交的更改），并在那里运行会话。从子目录启动时，会落在工作树中的同一个子目录。与 `-r` 一起使用时，会话会被恢复到新的工作树中。不能与 `--fork-session` 组合。 |
| `--ref <REF>` / `--worktree-ref <REF>` | 作为工作树基础的分支/标签/提交（与 `--worktree` 一起使用）；是一个干净的检出，没有未提交更改的叠加 |

---

## 被中断的无头运行

收到 SIGINT/SIGTERM 时：

- 会话状态会保存到最后一次完成的工具调用
- 工具对文件的修改**不会被回滚**
- SIGINT 的退出码是 **130**（`128 + 2`），SIGTERM 的是 **143**（`128 + 15`）；CI 流水线可以据此把它们与普通错误（退出码 `1`）区分开来
- 恢复：`crok -p "continue" --resume "<id>"` 或 `crok -p "continue" --continue`

有关命名会话以及 `-s`/`-r`/`-c` 标志的详细信息，请参见[无头模式下的会话管理](#session-management-in-headless-mode)。
