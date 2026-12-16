# 钩子

钩子让你在 Crok 会话的关键时刻运行脚本或发送 HTTP 请求。用它们来自动化任务、执行安全检查、记录活动、发送通知，以及集成你自己的工具。

---

## 什么是钩子？

钩子是一条 shell 命令或一个 HTTP 端点，在特定的生命周期事件发生时由 Crok 调用。钩子可以：

- **阻止操作**：`PreToolUse` 钩子可以在危险命令运行之前拒绝它。
- **让智能体继续工作**：`Stop` 钩子可以阻止智能体结束其回合，直到某个条件成立（例如测试套件通过），并把原因反馈给模型。
- **响应事件**：`PostToolUse` 钩子可以把每次工具执行记录到文件中。
- **在调用运行之后纠正它**：`PostToolUse` 钩子可以告诉模型工具结果意味着什么，或者替换模型读到的输出——遮蔽密钥、裁剪一大堆日志行——而真实结果仍保留在记录中。
- **准备上下文**：`SessionStart` 钩子可以导出环境变量或运行设置脚本。

---

## 常见用例

- **安全防护**：在 `rm -rf /` 之类的命令运行之前将其阻止。
- **审计日志**：把工具使用和会话记录到文件或外部服务。
- **通知**：任务完成时发送消息。
- **自动格式化**：编辑之后运行 `cargo fmt` 或 `prettier`。
- **环境设置**：在会话开始时导出变量。
- **自定义工作流**：在特定事件上触发构建、测试或部署。

---

## 快速开始

1. 创建钩子目录：

   ```sh
   mkdir -p ~/.crok/hooks
   ```

2. 创建一个钩子文件，例如 `~/.crok/hooks/session-start.json`：

   ```json
   {
     "hooks": {
       "SessionStart": [
         {
           "hooks": [
             { "type": "command", "command": "echo 'Crok session started in '$(pwd)" }
           ]
         }
       ]
     }
   }
   ```

3. 启动（或重启）一个 Crok 会话。钩子会在 `SessionStart` 时自动运行。

4. 在非 VS Code 系列终端上按 `Ctrl+L`（或在任何地方运行 `/hooks`——在 VS Code 系列上更推荐），并查看“钩子”标签页确认它已加载。

---

## 钩子位置

钩子会从多个位置被发现（全部合并）：

| 范围 | 路径 | 受信任？ | 说明 |
|-------|------|----------|-------|
| 全局 | `~/.crok/hooks/*.json` | 始终 | 个人钩子 |
| 全局 | `~/.claude/settings.json`（以及 `settings.local.json`） | 始终 | Claude Code 兼容（可配置） |
| 全局 | `~/.cursor/hooks.json` | 始终 | Cursor 兼容（可配置） |
| 项目 | `<project>/.grok/hooks/*.json` | 需要信任 | 按仓库的自动化 |
| 项目 | `<project>/.claude/settings.json`（以及 `settings.local.json`） | 需要信任 | Claude 兼容（可配置） |
| 项目 | `<project>/.cursor/hooks.json` | 需要信任 | Cursor 兼容（可配置） |
| 配置 | `~/.crok/config.toml` | 始终 | 与你其余配置放在一起的钩子 |
| 配置 | `managed_config.toml`（`$CROK_HOME` 和 `/etc/grok`） | 始终 | 组织分发的钩子（服务器同步和设备本地） |
| 配置 | `requirements.toml`（签名缓存，以及 `/etc/grok`） | 始终 | 组织强制的钩子；参见[强制钩子](#enforced-hooks) |
| 插件 | 随已安装插件一并提供 | 按插件 | 团队共享的钩子 |

配置文件中的钩子位于你的组织已在掌控的同一份 TOML 中；格式参见[配置文件中的钩子](#hooks-in-config-files)。兼容的厂商钩子来源默认都会被扫描。要对某个特定厂商禁用扫描，请在 `~/.crok/config.toml` 中设置 `[compat.<vendor>] hooks = false`，或设置相应的环境变量。详情参见[配置](05-configuration.md#harness-compatibility)。

**信任项目**：第一次打开带有钩子的项目时，你必须先信任它，其项目钩子才会运行；在此之前它们会被静默跳过。运行 `/hooks-trust`（或用 `--trust` 启动）即可授予信任；该决定会记录在统一的文件夹信任存储（`~/.crok/trusted_folders.toml`）中，它与管控仓库本地 MCP/LSP 服务器的是同一道门。`~/.crok/hooks/` 中的全局钩子始终受信任，无需条目。这可以防止不受信任的仓库运行任意代码。

由于钩子统一纳入文件夹信任，一次 `--trust` / `/hooks-trust` 授权会同时信任整个文件夹的 **MCP、LSP、钩子、项目指令和项目技能**，并涵盖同一仓库的子目录。该文件夹下嵌套的 git 检出是一个独立的工作区，不在涵盖范围内。反过来，禁用文件夹信任（`CROK_FOLDER_TRUST=0` 或 `[folder_trust] enabled = false`）会同时解除对这些入口的限制。

---

## 钩子事件

事件以三种节奏触发：每个会话一次（`SessionStart`、`SessionEnd`），每个回合一次（`UserPromptSubmit`、`Stop`、`StopFailure`），以及回合内每次工具调用时（`PreToolUse`、`PostToolUse`、`PostToolUseFailure`）。

| 事件 | 触发时机 | 是否阻塞？ |
|-------|---------------|-----------|
| `SessionStart` | 会话启动。子智能体自己的会话不会触发。 | 否 |
| `UserPromptSubmit` | 你提交提示词。 | 是：可以阻止该提示词 |
| `PreToolUse` | 工具即将运行。 | 是：可以拒绝 |
| `PostToolUse` | 工具运行结束（包括内置的逻辑错误，例如 `run_terminal_command` 以非零状态退出；调度失败或 MCP 错误结果会改为触发 `PostToolUseFailure`）。 | 否，但它可以向模型反馈，并替换模型看到的输出 |
| `PostToolUseFailure` | 工具调度失败，或 MCP 工具返回错误结果。 | 否，但它可以向模型反馈 `additionalContext` |
| `PermissionDenied` | 权限系统拒绝了一次工具调用。 | 否 |
| `Stop` | 智能体回合正常完成而结束（中断会改为触发 `StopCancelled`）。 | 是：可以阻止停止 |
| `StopFailure` | 回合因 API 错误而结束。 | 否 |
| `StopCancelled` | 当回合未完成就结束时，代替 `Stop` 运行：用户中断（Ctrl+C / 客户端停止）、被拒绝的权限提示、`--max-turns` 限制，或无进展而中止。 | 否 |
| `Notification` | 需要用户注意的事件（`idle_prompt`、`permission_prompt`、`task_complete` 等）。 | 否 |
| `SubagentStart` | 子智能体启动。 | 否 |
| `SubagentStop` | 子智能体的回合结束（在子智能体内触发一次，带有停止决策控制）。 | 是：可以阻止停止 |
| `PreCompact` | 对话压缩即将运行。 | 否 |
| `PostCompact` | 对话压缩完成。 | 否 |
| `SessionEnd` | 会话结束。对子会话会携带 `subagentType`，因此宿主可以区分子会话的收尾与自己的收尾。 | 否 |

`SubagentEnd` 被接受为 `SubagentStop` 的别名。`PreToolUse` 可以阻止工具调用，`UserPromptSubmit` 可以阻止提示词（见下文），`Stop`/`SubagentStop` 可以阻止智能体停止（参见[停止决策控制](#stop-decision-control)）。`PostToolUse` 来不及阻止任何事情，但它的 stdout 会被读取：它可以向模型反馈，并替换模型看到的工具输出（参见 [PostToolUse 输出](#posttooluse-output)）。其他所有事件都是被动的。

### UserPromptSubmit 决策控制

`UserPromptSubmit` 钩子可以拒绝一条提示词：以 2 退出会阻止（stderr 成为消息），在 stdout 上输出 JSON `{"decision": "block", "reason": "..."}` 同样会阻止，无论退出码是什么。原因会显示给你，绝不会加入模型的上下文。只有你亲自输入的提示词才能被阻止：自动唤醒的回合（任务和子智能体完成、调度器触发）以及子智能体会话运行该钩子时仅作观察。此事件的默认超时为 30 秒；超时或崩溃的钩子会失败放行，提示词继续进行。

被阻止之后，排在被阻止提示词后面已入队的提示词不会自动运行：队列会保持等待，直到你采取操作（发送提示词，或编辑 / 移除 / 重新排序 / 强制运行某个已入队的行）。被阻止的提示词不会被记录：它绝不会进入模型在之后回合中看到的对话历史、磁盘上的会话记录或会话摘要。它仍在实时滚动区中可见，并被保留在队列最前面，供你编辑、重发或丢弃——但会话重启后，被阻止的气泡会从滚动区消失，原因正是什么都没有存储。有一个刻意的例外：你客户端本地的提示词历史（上箭头调出）会保留这段文本，它在钩子运行之前的提交时刻就已记录，所以被丢弃的提示词仍可找回。当前的一个限制：允许类钩子的 stdout 会被丢弃（没有 `additionalContext`）。

### Cursor 钩子兼容

Crok 接受 Cursor 的驼峰式钩子事件名，因此 `~/.cursor/hooks.json` 可以原样加载：

| Cursor 事件 | 映射到 |
|---|---|
| `sessionStart`、`sessionEnd` | `SessionStart`、`SessionEnd` |
| `preToolUse`、`postToolUse`、`postToolUseFailure` | `PreToolUse`、`PostToolUse`、`PostToolUseFailure` |
| `beforeShellExecution`、`beforeMCPExecution`、`beforeReadFile` | `PreToolUse` |
| `afterShellExecution`、`afterMCPExecution`、`afterFileEdit` | `PostToolUse` |
| `afterAgentResponse`、`afterAgentThought` | `PostToolUse` |
| `beforeSubmitPrompt` | `UserPromptSubmit` |
| `subagentStart`、`subagentStop` | `SubagentStart`、`SubagentStop` |
| `preCompact`、`stop` | `PreCompact`、`Stop` |

Cursor 的按操作划分的钩子（`beforeShellExecution`、`afterFileEdit` 等）会映射到通用的 `PreToolUse`/`PostToolUse` 事件。钩子脚本在 JSON 输入中收到工具名，可以据此过滤，或使用 `matcher` 字段。

---

## 钩子 JSON 格式

每个 `.json` 文件可以为多个事件定义钩子：

```json
{
  "hooks": {
    "PreToolUse": [
      {
        "matcher": "Bash",
        "hooks": [
          { "type": "command", "command": "bin/safety-check.sh", "timeout": 10 }
        ]
      }
    ],
    "PostToolUse": [
      {
        "hooks": [
          { "type": "command", "command": "bin/log-activity.sh" }
        ]
      }
    ]
  }
}
```

### 关键字段

- **事件名**（顶层键）：[钩子事件](#hook-events)中列出的任意事件。Crok 会跳过无法识别的事件名，因此共享的 Claude 或 Cursor 设置文件仍然可以加载。
- **matcher**（可选）：一个正则表达式，用来选出哪些调用会触发该钩子。它匹配的内容取决于事件：工具事件（`PreToolUse`、`PostToolUse`、`PostToolUseFailure`、`PermissionDenied`）匹配工具名，`Notification` 匹配通知类型，`SubagentStart`/`SubagentStop` 匹配子智能体类型（例如 `explore`），`SessionStart` 匹配启动来源（`startup`、`resume` 等），`SessionEnd` 匹配结束原因，`PreCompact`/`PostCompact` 匹配压缩触发方式（`manual` 或 `auto`），`StopFailure` 匹配错误类型（`rate_limit`、`authentication_failed`、`invalid_request`、`server_error`、`max_output_tokens` 或 `unknown`），`StopCancelled` 匹配原因（`user_interrupt`、`permission_rejected`、`permission_cancelled`、`max_turns`、`no_progress` 或 `unknown`）。`Stop` 或 `UserPromptSubmit` 上的 matcher 会被忽略并给出警告（这些事件总是触发）。空的或省略的 matcher 匹配一切。想要“思考完成”提示音的话，应在 `Notification` 上把 `matcher` 设为 `idle_prompt`（任何回合结束后持续空闲）；`permission_prompt` 只在确实有权限界面在等待时才触发。matcher 匹配的是真实的工具名；经由内部 `use_tool` 调度器路由的 MCP 调用会显示为限定的 `server__tool` 名称（例如 `linear__save_issue`），所以请匹配它，而不是调度器的名称。
- **type**：`"command"`（运行脚本或 shell 单行命令）或 `"http"`（把事件 POST 到某个 URL）。
- **command**：可执行文件的路径（相对于该 JSON 文件）或内联 shell 命令。
- **timeout**：终止钩子前的秒数（默认：5，对 `Stop`/`SubagentStop`/`PostToolUse` 的关卡为 600）。所有钩子故障（超时、崩溃、输出格式错误、缺少必需的环境变量）都是失败放行：故障会记录到界面的滚动区，但工具调用不会被阻止。只有钩子返回的明确 `deny` 决定才会阻止工具调用。

### 工具名别名

在 `matcher` 中，Crok 会把 Claude 风格的工具名映射成它自己的，使从 Claude 迁移来的钩子能正确触发。常见别名包括：

- `Bash` → `run_terminal_command`
- `Read` → `read_file`
- `Edit`、`Write` 和 `MultiEdit` → `search_replace`
- `Grep` → `grep`
- `Glob` 和 `ListDir` → `list_dir`
- `WebSearch` → `web_search`
- `Task` → `spawn_subagent`

matcher 也保留其原始名称，因此 `Bash` 既匹配 `Bash` 也匹配 `run_terminal_command`。

---

## 钩子如何解析

事件触发时，Crok 分四步解析它：

1. **选出匹配的组。** 对该事件，每个 `matcher` 与事件字段匹配的 matcher 组都会运行。工具事件匹配工具名，`Notification` 匹配通知类型，依此类推（参见[关键字段](#key-fields)）。空的或省略的 matcher 匹配一切。
2. **按顺序运行处理器。** 被选中的组中的处理器按配置顺序运行，每个都在 stdin 上以 JSON 形式收到事件，直到某个返回 `deny`（它会终止链条）。来自不同来源（全局、项目、插件、配置）的处理器会被合并，完全相同的处理器会去重。每个处理器看到的都是模型原始的工具输入；`PreToolUse` 的 `updatedInput` 只在所有处理器都完成后才应用，因此一个处理器看不到另一个的改写（以最后一次改写为准）。
3. **应用决定。** 对 `PreToolUse` 关卡，第一个 `deny` 会阻止该调用并把原因显示给模型，`updatedInput` 会改写工具输入，否则调用继续进行。对 `Stop` 和 `SubagentStop`，`block` 会让智能体继续工作。对 `PostToolUse`，工具已经运行，因此不会阻止任何事情，每个钩子都会运行：`block` 的原因和任何 `additionalContext` 会随工具结果一起交给模型，输出替换则会改写模型手里的那份结果。其他所有事件都是被动的：它们的输出会被记录，但不改变控制流。
4. **失败放行。** 超时、崩溃或输出格式错误的处理器会记录在滚动区中，但绝不会阻止该操作。唯一的例外是未通过工具 schema 校验的 `PreToolUse` `updatedInput`：这种改写无法安全运行，因此该调用会被阻止，并作为无效输入错误报告。除此之外，只有明确的 `deny` 才会阻止工具调用。

---

## 配置文件中的钩子

钩子也可以直接放在你的 Crok 配置中，这样团队就能把它们与其余配置一起分发，而不必另外交付 JSON 文件。同样的 `hooks` 对象会从三个 TOML 文件中读取：

| 文件 | 层级 | 谁来设置 |
|------|------|-------------|
| `~/.crok/config.toml` | 用户 | 你 |
| `managed_config.toml`（`$CROK_HOME`、`/etc/grok`） | 托管 / 系统 | 你的组织 |
| `requirements.toml`（`$CROK_HOME` 签名缓存、`/etc/grok`） | 要求 | 你的组织 |

这份 TOML 在结构上与 JSON 钩子对象完全相同，所以现有的钩子可以直接转写：

```toml
[[hooks.PreToolUse]]
matcher = "Bash|Write|Edit"
hooks = [
  { type = "command", command = "/opt/guard/pretooluse.sh", timeout = 10 },
]
```

每个 matcher 组是一个 `[[hooks.<Event>]]` 条目，带有可选的 `matcher` 和一个包含处理器的内层 `hooks` 数组。处理器字段（`type`、`command`、`url`、`timeout`、`env`）和事件名与 [JSON 格式](#the-hook-json-format)完全相同。

对于内层处理器，TOML 提供了两种等价的写法，二者解析出的结构完全一致。推荐上面所示的内联表数组：对常见的单处理器情形，它读起来最顺。嵌套的表数组形式也被接受：

```toml
[[hooks.PreToolUse]]
matcher = "Bash|Write|Edit"
[[hooks.PreToolUse.hooks]]
type = "command"
command = "/opt/guard/pretooluse.sh"
timeout = 10
```

请优先使用内联形式，以免为每个处理器重复写 `[[hooks.<Event>.hooks]]` 头。

- **跨层叠加。** 每一层的钩子都会运行；优先级较低的层会增加钩子，但绝不会替换另一层的块。在多个层中定义完全相同的钩子会被去重，保留权限最高的那一份。
- **来源标签。** 配置中的钩子在 `/hooks` 中会按来源加上标签（`managed:`、`requirements/signed:`、`requirements/user:`、`user:` 等），让你看出每一个来自哪一层。
- **读取时不展开。** `command` 或 `url` 中字面的 `${VAR}` 会原样到达钩子运行器，与 JSON 钩子文件的语义一致；展开只由运行器执行一次。

### 强制钩子

来自你的组织所掌控的配置层的钩子是强制的：它们在 `/hooks` 中带有 `[policy]` 徽标，`Space` 拒绝禁用它们，`~/.crok/disabled-hooks` 中的条目不会跳过它们，并且它们的来源无法被移除。有两个层符合条件：

- 归 root 所有的系统文件 `/etc/grok/requirements.toml` 和 `/etc/grok/managed_config.toml`（名称为 `requirements/system:` 和 `system_managed:`）。
- 部署同步写入的 `~/.crok/requirements.toml`，前提是其字节与服务器发送的签名策略一致（名称为 `requirements/signed:`）。如果该文件被编辑，或其签名文件缺失或无法读取，它的钩子会作为你自己的钩子加载（名称为 `requirements/user:`），可以再次被禁用；无法读取的 `requirements.toml` 不提供任何钩子。需要保持该文件完好的组织，会在同一份 requirements 中设置 `fail_closed = true`，这样遇到被编辑过的副本或缺失的签名就会拒绝启动（无法读取的文件属于读取错误，仍会启动）。参见[配置](26-config-reference.md#requirementstoml)。

`~/.crok/managed_config.toml` 和 `~/.crok/config.toml` 中的钩子属于分发而非强制：你可以禁用它们。

### 仅允许托管钩子

组织可以把一台机器限制为只运行它所强制的钩子：

```toml
# /etc/grok/requirements.toml
allow_managed_hooks_only = true
```

设置之后：

- **运行什么。** 只有[强制钩子](#enforced-hooks)：来自归 root 所有的 `/etc/grok/requirements.toml` 和 `/etc/grok/managed_config.toml` 的钩子，以及已同步的 `~/.crok/requirements.toml` 中在其与签名一致期间的钩子。被编辑过的同步文件会作为你自己的钩子加载，而该固定设置会跳过它们。
- **跳过什么。** 分发时跳过其他所有钩子：`~/.crok/hooks`、每一个 `~/.crok/*.toml` 文件、项目钩子、插件钩子、智能体前置元数据中的钩子，以及 Claude 和 Cursor 的兼容文件。在 `/hooks` 中它们显示为 `[disabled]`，并且拒绝启用它们（“Hooks outside managed policy are disabled by your organization.”）；`crok inspect` 会指出设置该固定项的文件。
- **仍然运行什么。** 嵌入式客户端通过 ACP 注册的钩子（IDE 或桌面应用），与 Claude Code 的 `allowManagedHooksOnly` 一致。分页器的 `[[ui.notifications.hooks]]` 命令是另一套独立的机制。
- **Windows。** 没有归 root 所有的层（没有 `/etc/grok`），因此只有经签名同步的 `requirements.toml` 钩子和 ACP 客户端钩子仍会运行。

这个键是一个只收紧的策略固定项：任何原生策略层（`$CROK_HOME` 或 `/etc/grok` 中的 `requirements.toml` 或 `managed_config.toml`，或 macOS MDM），或 Claude 的 `managed-settings.json` 都可以设置它，驼峰式的 `allowManagedHooksOnly` 在各处都被接受，没有任何层能解除它，非布尔值也会使其生效。与其他策略固定项一样，它只在启动时读取一次，因此会话中途加入的固定项要到下次启动才生效，而不是在 `/hooks` 重新加载时。`crok inspect` 会把它列在**由策略强制**下，显示为“Hooks outside managed policy disabled”，并附上设置它的文件。

---

## 编写钩子脚本

### 输入

事件以 JSON 形式通过 **stdin** 发送（例如一个 `PreToolUse` 事件；载荷中还始终包含 `toolUseId` 和 `toolInputTruncated`）：

```json
{
  "hookEventName": "pre_tool_use",
  "hook_event_name": "PreToolUse",
  "sessionId": "abc-123",
  "cwd": "/Users/you/project",
  "workspaceRoot": "/Users/you/project",
  "permissionMode": "default",
  "toolName": "run_terminal_command",
  "toolInput": { "command": "npm test" },
  "timestamp": "2026-04-14T12:00:00Z"
}
```

每个事件都带有相同的公共字段：`hookEventName`、`sessionId`、`cwd`、`workspaceRoot`、`timestamp`、`permissionMode`（`default`、`auto`、`plan` 或 `bypassPermissions`）和 `promptId`（事件所属的回合；会话级事件中没有），外加上面 `toolName` 这样的事件特有字段。`hook_event_name`（蛇形键）携带 Claude 的 PascalCase 值；`hookEventName`（驼峰键）携带 crok 的 snake_case 值。

### 输出（阻塞型钩子）

对于 `PreToolUse` 钩子，把 JSON 写到 **stdout**：

- **允许**：`{"decision": "allow"}`
- **拒绝**：`{"decision": "deny", "reason": "Unsafe command detected"}`
- **询问用户**：`{"decision": "ask", "reason": "Confirm this deploy"}`
- **不表态**：`{"decision": "defer"}`
- **改写工具输入**：`{"hookSpecificOutput": {"hookEventName": "PreToolUse", "updatedInput": {"command": "npm test"}}}`
- **告诉模型一些信息**：`{"hookSpecificOutput": {"hookEventName": "PreToolUse", "additionalContext": "This repo builds with xb, not cargo"}}`

决定可以写成顶层的 `decision`，也可以写成 `hookSpecificOutput.permissionDecision`。两者都接受 `allow`、`deny`、`ask` 或 `defer`（旧的 `approve` 和 `block` 写法也可用），且各有自己的原因字段——`reason` 和 `permissionDecisionReason`。存在时以规范的 `permissionDecision` 为准；顶层 `decision` 仅在它缺失时才适用。拒绝或询问的消息在 `permissionDecisionReason` 存在时用它，否则用 `reason`。`allow` 只表示“未被阻止”——它不会自动批准用户本来会被询问的调用。该集合之外的决定值属于钩子故障，会失败放行；除非钩子同时以 2 退出，这时拒绝成立，并把这个错误写进它的原因。

`ask` 会让调用走到权限提示：任何本来无需询问就会批准它的途径——始终批准模式、自动模式、已保存的“始终允许”授权、安全命令——都不再适用，提示会点出你的钩子并显示你的原因。绝不会有第二次提示：在本来就会询问你的地方，ask 只是给那一次提示换个标签。批准则运行它；拒绝则作为普通的权限拒绝将其阻止。以完全始终批准/YOLO 模式运行的客户端（自动回答每个提示）仍会自动批准该调用，与 Claude Code 的 `bypassPermissions` 一致：ask 压过的是管理器的始终批准、自动、已保存授权和安全命令这几条途径，而不是对每个提示一概批准的客户端。

`ask` 不能放宽任何东西，因此权限策略的拒绝、自动模式的阻止或计划模式仍然决定该调用的去留。在自动模式下，钩子的 `ask` 仍会在提示出现之前运行分类器：分类器可能拒绝该调用，但绝不会悄悄批准钩子所询问的调用。`dontAsk` 模式会拒绝所有本需提示的内容，因此在那里 ask 会把本来获批的调用变成拒绝。

只有在设置文件中配置的钩子（命令和 HTTP 钩子）才能 ask、defer 或发送 `additionalContext`：通过 grok-agent-sdk 注册的 `PreToolUse` 钩子可以允许或拒绝，其余都会被丢弃——那里的 `ask` 或 `defer` 会把调用交给正常的权限流程，并作为无法识别的决定记入日志，而 `additionalContext` 永远到不了模型。

`updatedInput` 会在工具运行之前替换其输入，且是静默的：不会告诉模型，也不会向滚动区写入任何内容，因此改写的唯一迹象就是被改写后的参数本身——如果调用走到权限提示，用户就能看到。计划模式关卡、权限提示、工具本身以及之后的 `PostToolUse` 载荷看到的都是改写后的输入，所以钩子可以对调用做规范化或加固，而不只是允许或拒绝。钩子在计划模式关卡之前运行，因此即使计划模式之后拒绝了该调用，带副作用的钩子也会触发。

该值必须是 JSON 对象；非对象会使该钩子失败。如果改写后的输入未通过工具的 schema，该调用会作为钩子拒绝被阻止——滚动区的注释会点出该钩子——而不是回退到原始输入。改写可以更改调用的参数，但不能更改运行哪个工具，所以把 `use_tool` 调用改指向别处的改写同样会被阻止。以非零状态退出的钩子保留它的 `deny`，但会丢掉它的 `updatedInput` 和 `additionalContext`。

`deny` 会丢弃任何 `updatedInput`；当多个钩子都返回时，以最后一个为准。省略 `decision` 而返回 `updatedInput`，会允许该调用并应用改写。

`defer` 既不阻止调用也不批准它：调用走正常的权限流程，就像你的钩子没有回答一样，并且会向日志写入一条点出该钩子的警告。它也不作用于你发送的其他任何内容——与 `defer` 并列的 `updatedInput` 或 `additionalContext` 会被忽略并在日志中点名。在多个钩子之间，`defer` 的优先级低于 `ask`，因此当你的一个钩子 defer、另一个 ask 时，crok 会提示。

`additionalContext` 是写给模型的一条备注。它在调用运行之后——绝不会在之前——随该调用所属那一批的结果一起到达，并包裹在你的宿主框架的提醒标签中（默认为 `<system-reminder>`），同时点出写下它的钩子，这样模型就能分辨你的文本和用户的文本。每个发送它的钩子都会被送达，按钩子运行的顺序排列（与 `updatedInput` 不同，后者以最后写入者为准）。`deny` 会丢弃全部这些内容，因为调用从不运行，并在日志中点出这次丢弃。超过 10,000 个字符的文本会被截断，与 `Stop` 反馈的上限相同。

### PostToolUse 输出

`PostToolUse` 在工具结束之后运行，因此它不阻止任何事情。它的 stdout 仍会被读取，因为它决定模型接下来看到什么。把 JSON 写到 **stdout**：

```json
{
  "decision": "block",
  "reason": "The diff still contains a debug print",
  "hookSpecificOutput": {
    "hookEventName": "PostToolUse",
    "additionalContext": "This file is generated; edit the template instead",
    "updatedToolOutput": { "type": "Bash", "command": "…", "exit_code": 0, "output_for_prompt": "[redacted]" }
  }
}
```

| 字段 | 效果 |
|-------|--------|
| `decision: "block"` + `reason` | 把 `reason` 与工具结果一起交给模型。工具自己的输出仍会到达；“block”的意思是“告诉模型出了问题”，而不是“停止这次调用”。 |
| `additionalContext` | 在工具结果旁为模型添加一条备注。 |
| `updatedToolOutput` | 替换模型手里的那份结果。通用的键；对所有工具都有效。 |
| `updatedMCPToolOutput` | `updatedToolOutput` 的 MCP 专用别名。对内置工具会被忽略。 |

- **送达。** 阻止原因和 `additionalContext` 在工具结果之后到达，包裹在你的宿主框架的提醒标签中并点出写下它们的钩子，这样模型就能在同一回合中采取行动。每个钩子的阻止原因和 `additionalContext` 都按钩子运行的顺序送达，因此一个钩子的发现不会吞掉另一个的。只有替换是最后写入者为准：当两个钩子都返回替换时，最后一个保留，并在日志中点出被丢弃的那个。
- **构造 `updatedToolOutput`。** 对内置工具，它必须带有 crok 自己为所运行工具定义的输出形状，即类似 `{"type": "Bash", …}` 的带标签对象。取事件交给你的 `toolResult`，编辑它，再发回来——这正是校验所依据的形状。解析失败或被解析为另一个工具输出的替换会被忽略，原结果保留，但该钩子的运行会被记录为 `Failed` 并附上原因，所以一个以 0 退出却显示“failed”的钩子，是在报告一次被丢弃的替换，而不是说它从未运行。输错的 `decision`（只认 `"block"`）也会以同样方式报告。请先检查 `toolResultTruncated`：过大的载荷到达钩子时是纯字符串，无法回显。
- **MCP 工具。** 没有可强制的形状，所以 `updatedToolOutput` 和 `updatedMCPToolOutput` 都不经检查地通过——JSON 字符串原样成为面向模型的文本，其他任何值会被序列化——两个键之间以最后写入的钩子为准。
- **上限。** 阻止原因和 `additionalContext` 被截断在 10,000 个字符，这是 `Stop` 反馈和 `PreToolUse` 上下文共用的上限。替换获得 64 K 个字符。上限是针对渲染后面向模型的文本来衡量的，并在替换渲染完成后才应用，因此过长的 `updatedToolOutput` 会像字符串一样被截断，而不是因大小被丢弃。结构化的替换只有在与该工具自身的输出形状不匹配时才会被丢弃。
- **损坏的钩子。** 非零退出——包括退出码 2——会保留阻止原因，并丢掉其余一切：`additionalContext` 和替换都会被丢弃，并在日志中点出这次丢弃，这与 `PreToolUse` 对 `updatedInput` 适用的规则相同。阻止是出于安全的那个方向。
- **记录与模型。** 替换只会改写模型手里的那份。滚动区、对话记录和遥测保留原始内容，因此遮蔽密钥只是对模型隐藏它，而不是对你；被改写成成功的失败在记录中依然是真实的。替换之下不会送达图片，所以被替换的截图或 PDF 读取结果到达模型时只剩你的文本。钩子发送的一切（备注、阻止原因、替换）都经过转义，因此它无法关闭提醒标签并冒充宿主框架或用户撰写的指令。
- **输出替换仅限设置文件。** 命令和 HTTP 钩子都可以做到以上全部。通过 grok-agent-sdk 注册的 `PostToolUse` 钩子可以提供 `block` 原因和 `additionalContext`，但不能替换工具输出。
- **何时触发。** `PostToolUse` 会为每个确实运行过的工具触发，包括其结果是内置逻辑错误的工具，例如 `run_terminal_command` 以非零状态退出。调度失败的工具，或返回错误结果的 MCP 工具，会改为触发 `PostToolUseFailure`——它只提供上下文：可以向模型反馈 `additionalContext`，但不能阻止或替换输出。该钩子沿用 600 秒的关卡默认值（它通常会运行 linter 或测试）；只有当检查需要更长或更短时间时，才显式设置 `timeout`。超时的钩子被记录为失败，并且不贡献任何内容。

### 退出码

| 退出码 | 含义 |
|-----------|---------|
| `0` | 成功 / 允许（对阻塞型钩子） |
| `2` | 明确拒绝（`PreToolUse`）、以 stderr 作为反馈阻止停止（`Stop`/`SubagentStop`），或向模型反馈（`PostToolUse`）。对 `PreToolUse`，当 JSON 中没有原因时，stderr 的第一行（有长度上限）会成为拒绝原因；`Stop`/`SubagentStop` 和 `PostToolUse` 会把完整的 stderr 反馈给模型，JSON 中的 `reason` 优先于它。 |
| 其他 | 失败放行——故障会被记录（记为 `exit code N: <first stderr line>`），但不阻止任何事情。对 `PreToolUse`，无论退出码如何，stdout JSON 中的 `deny` 决定都会被采纳。对 `Stop`/`SubagentStop`，stdout 上有效的决定 JSON 优先于退出码；只有当 stdout 没有可用的 JSON 时才由退出码决定，此时退出码 2 会以 stderr 作为反馈进行阻止。对 `PostToolUse`，工具已经运行，所以无论如何都不会阻止任何事情；故障仍会被记录，该钩子保留它的阻止原因，但会丢掉它的 `additionalContext` 和输出替换。 |

**`PostToolUse` 以 2 退出是一个行为变更。** 它过去只是一次不改变任何事情的普通已记录故障；现在它会把钩子的 stderr 反馈给模型。因此，写成 `run_checker; exit $?` 的日志钩子，只要检查器以 2 退出，就会把检查器打印的任何内容交给模型——`mypy`、`grep`、`pytest` 和 `argparse` 都用退出码 2 表示“没有匹配”或“用法错误”。请用显式的 `exit 0` 结束这类钩子，让它保持静默。

请把人类可读的诊断信息写到 **stderr**：它是钩子的反馈通道。发生故障时，滚动区条目和日志中显示的是 stderr 的第一行，而不是光秃秃的退出码。

### 停止决策控制

`Stop` 和 `SubagentStop` 钩子在智能体即将结束其回合时运行，并且可以让它继续工作（与 Claude Code 兼容）。把 JSON 写到 **stdout**：

- **阻止停止**：`{"decision": "block", "reason": "The test suite hasn't been run yet"}`。原因会作为用户消息反馈给模型，智能体在同一回合中再运行一轮。
- **非错误反馈**：`{"hookSpecificOutput": {"hookEventName": "Stop", "additionalContext": "Run the linter before finishing"}}`。同样会让智能体继续工作，但它作为钩子反馈而不是钩子错误呈现。
- **强制停止**：`{"continue": false, "stopReason": "Budget exhausted"}`。结束该回合，并压过任何阻止。
- **允许停止**：以 0 退出且不输出任何内容（或输出任何非 JSON 内容）。

以退出码 `2` 退出同样会阻止停止，并以 **stderr** 作为反馈。

钩子输入包含 `stopHookActive` 和 `lastAssistantMessage`。当智能体因本回合中先前的某次 stop 钩子阻止而已经在继续时，`stopHookActive` 为 true；请检查它或对话记录，避免对一个永远无法解决的条件进行阻止。`lastAssistantMessage` 携带智能体本回合最终回复的文本，因此钩子无需解析对话记录就能据此行动。每个携带此字段的事件都会把它截断在 32,768 个字符，使用与其他自由文本字段相同的 `… [+N chars]` 标记。它比用于 `errorDetails` 及类似字段的 1,000 宽松得多，因为它携带的是一整段回答而不是一个标签，其大小与工具载荷上限处于同一量级。在一个回合中经过 **8 次延续**（阻止或非错误反馈）后，关卡会被覆盖，回合结束；对那最后被强制的停止，不会再征询钩子。该计数器按回合计算：下一条用户提示词会重新开始，所以长期运行的目标可以跨越多个回合。钩子故障是失败放行：智能体正常停止。

`Stop`、`SubagentStop` 和 `PostToolUse` 钩子默认超时为 600 秒，因为这些关卡通常运行构建或测试套件，而超时的钩子会失败放行，所以检查无论如何都不会阻止。其他所有事件保持 5 秒的默认值。当关卡需要更多时间时，请显式设置 `timeout`：`{ "type": "command", "command": "bin/verify.sh", "timeout": 1200 }`。

关卡只对正常完成的回合运行。被中断（Ctrl+C）、被拒绝或在回合上限处被截断的回合会跳过 Stop 关卡，不过如果 Ctrl+C 恰好落在某个 Stop 钩子已经在运行的时候，它会把该钩子当场杀掉（见下文）；API 错误的回合会触发 `StopFailure`，被取消的回合会触发 `StopCancelled`。`Esc` 从不取消正在运行的回合。会话结束时还会另外触发一次 Stop（`reason: "channel_closed"` 或 `"shutdown"`）；它的决定输出会被解析但被忽略，因为已经没有可以继续的回合。对 Stop 触发进行计数或把它当关卡的脚本，应检查 `reason == "end_turn"`，以免会话结束时的那次触发造成偏差。

`StopFailure` 仅用于观察（用它来记录故障或发送警报；输出和退出码都会被忽略）。它的输入携带 `error`（matcher 所匹配的分类类型：`rate_limit`、`authentication_failed`、`invalid_request`、`server_error`、`max_output_tokens`，运行时无法区分的任何情况则为 `unknown`；容量错误归为 `rate_limit`）、`errorDetails`（原始错误详情，可用时提供，截断在 1000 个字符；拒绝类情况下没有，其说明单独放在 `lastAssistantMessage` 中）、`lastAssistantMessage`（对话中显示的渲染后的错误文本；对此事件而言它是错误字符串，而不是智能体的输出）以及 `subagentType`（当该回合在子智能体内运行时的子智能体类型）。

`StopCancelled` 同样仅用于观察。**它在回合未完成就结束时代替 `Stop` 运行**，就像 `StopFailure` 在 API 错误时代替 `Stop` 运行一样。

一个回合**至多**报告这三者之一，下面注明了一个例外：一个已运行完成的 `Stop` 钩子，如果用户在关卡期间中断，仍然可能随后出现 `StopCancelled`，因为那时钩子已经被告知回合结束了。每个运行了模型之后结束、出错或被取消的回合都会报告其中一个，下面列出的情形除外。

如果你的宿主绝不能错过任何一次空闲转换，请同时监听 `idle_prompt` `Notification`。它涵盖了会话仍然存活的所有例外情形，只有一处缺口：唯一的活动是一条运行完成的 bash 模式命令的会话，既得不到报告也得不到该 ping，不过中断这样的命令则两者都有。`SessionEnd` 涵盖收尾。`idle_prompt` ping 在会话平静下来大约一分钟后触发，要求至少有一个回合已经结束，并且如果你先发送了另一条消息就会被取消。

被取消回合的报告是在会话命令循环之外分派的，所以中断绝不会被你的钩子拖慢。因此该报告可能在下一回合的 `UserPromptSubmit` **之后**才到达，而且各条路径上的回合结束报告之间没有顺序保证。

跟踪忙碌与空闲的脚本应当以 `promptId` 为键，并遵循下面的规则。crok 为每个回合生成一个，但自行在 `_meta` 中提供的客户端要自己负责其唯一性，因此请把该 id 视为不透明的，并将其限定在会话范围内。

每一份回合结束报告都经过同一个工作线程，所以缓慢的钩子会延迟下一份报告，但绝不会延迟它所属的那个回合。请让观察型钩子的超时保持较短。

在某个 `Stop` 钩子运行期间的中断会把该钩子当场杀掉，随后该回合报告 `StopCancelled`：一个已启动的 `Stop` 钩子并不承诺回合已经完成。`StopFailure` 钩子运行在回合之外，所以中断杀不掉它，并且那个回合已经报告过，因此之后不会再有 `StopCancelled`。

`Stop` 是一道关卡，所以当 stop 钩子阻止时，每一轮延续都会再次触发它；只有让回合得以结束的那次触发才是报告，而在一次被阻止的 `Stop` 之后以取消或失败结束的回合，则改为报告后者。被动的观察者无法区分延续时的触发与最终的触发（两者的 `stopHookActive` 都为 true），所以仅以 `Stop` 为关卡的界面，会从第一次延续触发起一直显示出虚假的空闲，直到用户的下一条提示词，因为没有 `UserPromptSubmit` 来标记延续的一轮。如果你同时还运行一个阻塞型关卡，请把 `Stop` 排除在状态脚本之外，改以 `idle_prompt` `Notification` 为准。

有些回合这三者都不报告：

- bash 模式（`!`）和运行完成的内置斜杠命令。中断其中一个仍会报告 `user_interrupt`，且前面没有 `UserPromptSubmit`。
- 取消并发送、回退，或在运行之前就被移除的已入队提示词。
- 会话收尾，由会话结束时的 `Stop` 和 `SessionEnd` 报告。
- 一个回合，其 stop 钩子一直让智能体继续工作，直到每回合的延续上限强制停止。
- 没有任何 stop 钩子运行完成的回合，因为它们全被禁用、不受信任或失败了，或者在子智能体中，因为它们的 matcher 全都没有命中。让该回合保持未报告是有意为之：之后的取消或故障便可以对它进行报告。
- 在报告仍在构建时就被下一回合取代的回合。
- 会话退出时仍在排队的报告：收尾会为排队的回合结束钩子等待半秒，然后丢弃剩下的并中止仍在运行的钩子。
- 一个已完成并运行过其 `Stop`，随后才在写入磁盘时失败的回合：它报告的是 `Stop`，所以之后不会有 `StopFailure`。该故障仍会在对话中显现。

`StopCancelled` 的输入携带：

- `reason`：分类后的原因，也是 matcher 所匹配的值。`user_interrupt`（Ctrl+C、客户端的停止按钮，或客户端的 `session/cancel`）、`permission_rejected`（你拒绝了某次工具调用）、`permission_cancelled`（你关闭了提示）、`max_turns`、`no_progress`（智能体在多次空操作轮次后放弃），或 `unknown`（运行时无法分类的取消，也是向前兼容的回退值）。matcher 只匹配这一个字段，所以想要所有用户发起的停止的钩子，应匹配它关心的那些原因，并从载荷中读取 `cancelledBy`。以后可能会增加新的原因，因此请像对待 `unknown` 那样对待无法识别的值。
- `cancelledBy`：中断、被拒绝的工具调用或被关闭的提示为 `user`；智能体自己决定的一切（例如 `max_turns` 和 `no_progress`）为 `runtime`；当 `reason` 为 `unknown` 时为 `unknown`，因为运行时无法分类的取消，不能断言用户没有参与。它由 `reason` 推导而来，所以新增的原因会被自动分类。这里的值也可能增加：请像对待 `unknown` 那样对待你无法识别的值，而不要假定凡不是 `user` 的就是运行时。
- `cancelTrigger`：手势，当客户端给出了名称时提供，截断在 64 个字符，因为手势名是一个标记。随附的分页器会发送三者之一：`ctrl_c`、`mouse`（屏幕上的停止按钮）或 `dashboard_stop`。它从不发送 `esc`（Esc 不会取消回合）。其他客户端可以发送任何字符串，包括 `esc`，并且会原样透传。这里的每个值都归类为 `user_interrupt`，包括恰好拼写成内部名称（例如 `shutdown`）的值，因为请求取消的客户端就是用户在要求取消；请从载荷中读取 `cancelledBy`，而不要解析这个字符串。对于单纯的 `session/cancel` 以及每一个由运行时发起的原因，该字段会省略。
- `reasonDetails`：与 `StopFailure` 放在 `errorDetails` 中的同类详情，当运行时有时提供。对被拒绝的工具调用，它是 `<tool>: <why>`。与 `StopFailure` 的 `errorDetails` 一样，截断在 1000 个字符。
- `lastAssistantMessage`：中断时该回合已提交到对话中的任何内容（如果有）。在最终回答期间按 Ctrl+C，会留下最后已提交的文本；如果该回合从未提交任何内容，则什么都没有。截断方式与 `Stop` 和 `StopFailure` 上的同名字段相同。
- `subagentType`：当该回合在子智能体内运行时的子智能体类型，让钩子能区分嵌套智能体的停止与会话的停止。在主会话中不存在。

信封的 `timestamp` 是在钩子分派时盖上的，而不是回合结束时。三种回合结束事件都排在同一个工作线程后面，所以排在慢速钩子后面等待的报告，所带的时间戳会晚于它所描述的那一刻。请用 `promptId` 来关联，而不要用时钟。

`StopCancelled` 不能阻止：回合已经结束，而让钩子重新打开一个用户刻意停止的回合，会与用户作对。想让智能体继续工作时请使用 `Stop`。

“取消并发送”（在回合运行时输入新消息）**不会**触发 `StopCancelled`，因为该回合是被替换而不是被停止，智能体仍保持忙碌。在子智能体内，`user_interrupt` 同样不会触发：它跟随父级的取消，而会话级的信号才是有用的那个。子智能体自身的 `max_turns`、`no_progress` 或被拒绝的权限则会触发。matcher 只匹配 `reason`，所以用来报告会话是否空闲的脚本，应在 `subagentType` 存在时提前退出。

一个完整的忙碌与空闲指示器需要五处注册。`UserPromptSubmit` 把会话标记为忙碌；
`Stop`、`StopFailure` 和 `StopCancelled` 无论回合如何结束都把它置为空闲；`idle_prompt`
`Notification` 是对这三者都不报告的那些回合的兜底。只注册
`StopCancelled` 会让宿主在每个正常回合之后仍保持忙碌。

```json
{
  "hooks": {
    "UserPromptSubmit": [{ "hooks": [{ "type": "command", "command": "bin/turn-started.sh" }] }],
    "Stop": [{ "hooks": [{ "type": "command", "command": "bin/turn-ended.sh", "timeout": 10 }] }],
    "StopFailure": [{ "hooks": [{ "type": "command", "command": "bin/turn-ended.sh" }] }],
    "StopCancelled": [{ "hooks": [{ "type": "command", "command": "bin/turn-ended.sh" }] }],
    "Notification": [
      { "matcher": "idle_prompt", "hooks": [{ "type": "command", "command": "bin/turn-ended.sh" }] }
    ]
  }
}
```

这两个脚本必须做对的事：

- **跟踪最新的 `promptId`，并忽略针对更旧回合的报告。** 被取消回合的报告是在命令循环之外分派的，所以它可能在下一回合的 `UserPromptSubmit` 之后才到达。
- **没有 `promptId` 时无条件置为空闲。** 这是 crok 在对会话而不是某个回合做报告：`idle_prompt` ping 和会话结束时的 `Stop`。正是它让兜底机制对回退或被取代的回合（它们什么都不报告）也能奏效。
- **把你从未见过其开始的 `promptId` 视为空闲。** 被中断的 bash 模式回合在报告时前面没有 `UserPromptSubmit`。
- **存在 `subagentType` 时提前退出。** 子智能体的停止不是会话的停止。
- **先让宿主置为空闲，再把该回合记录为已处理，** 这样当钩子被当场杀掉时，该回合仍可纠正。请先重新读取那条记录，这样你清除的只会是你自己记录的回合。
- **只做本地写入。** 收尾会给整个回合结束报告队列半秒钟，
  随后每个 `SessionEnd` 钩子受其自身超时的限制（默认 1.5 秒；设置
  `CROK_SESSION_END_HOOKS_TIMEOUT_MS`（单位为毫秒）可更改该默认值，上限为 60 秒）。

`Stop` 是一道关卡，所以那一项运行在回合的关键路径上：保持它快速，给它设一个 `timeout`，
并以 0 退出，因为退出码 2 会阻止停止并让智能体继续工作。如果你还运行一个阻塞型 `Stop` 关卡，请不要用 `Stop`，
因为延续时的触发会在智能体仍在运行时把宿主置为空闲；请改为注册 `SessionEnd`，它是唯一能让
在 ping 之前就退出的会话置为空闲的东西。

这两个脚本也会在子智能体自己的会话内运行。这两个脚本读取的每个事件，在那里都带有
`subagentType`，而在主会话中则省略，所以 `[ -n "$subagentType" ] && exit 0`
可以把子级从两半逻辑中过滤掉。这对后台子智能体最为重要，它比
父回合活得更久，否则会在父级已空闲之后让宿主一直保持忙碌。

`Stop` 输入还携带 `backgroundTasks` 和 `sessionCrons`，因此钩子可以区分“会话已完成”与“会话因等待后台工作将其唤醒而暂停”。当没有任何进行中或已调度的内容时，这两个数组都为空。每个 `backgroundTasks` 条目描述一个进行中的任务：`id`、`type`（`shell`、`monitor` 或 `subagent`）、`status`，以及（视类型而定）`command`（仅限 shell 任务）、`description`（monitor 所监视的命令行，或子智能体的任务描述）和 `agentType`（子智能体）。每个 `sessionCrons` 条目描述一次已调度的唤醒（`scheduler_create` 或 `/loop`）：`id`、`schedule`、`recurring` 和 `prompt`。`schedule` 的值是人类可读的间隔，例如 `every 5 minutes`；crok 的调度是间隔，而不是 cron 表达式。自由文本条目字段上限为 1000 个字符，字符串内带有 `… [+N chars]` 标记。

在子智能体内，关卡以 `SubagentStop` 的形式触发（智能体前置元数据中的 `Stop` 钩子会被自动重新映射）。`Stop` 钩子只对主智能体起关卡作用。

`SubagentStop` 对每个子智能体只触发一次，在子智能体自己的回合结束时，与 Claude Code 一致。它的输入携带一个 `phase` 字段（目前总是 `"gate"`），为向前兼容而保留。

**移植 Claude Code 的 stop 钩子**：输出词汇（`decision`、`reason`、`continue`、`stopReason`、`additionalContext`）无需改动即可使用。请查看这份清单，了解与 Claude 不一致的地方：

- **驼峰式输入**：crok 的 stdin 信封通篇使用驼峰式键，而 Claude 使用蛇形键。读取 `.stop_hook_active` 或 `.background_tasks[].agent_type` 的脚本必须改为 `.stopHookActive` 和 `.backgroundTasks[].agentType`（蛇形键 `hook_event_name` 携带 Claude 的 PascalCase 值，例如 `"Stop"`；驼峰键 `hookEventName` 携带 crok 的 snake_case 值，例如 `"stop"`）。通过 grok-agent-sdk 注册的钩子会把顶层键以及 `backgroundTasks`/`sessionCrons` 条目的键都转换为蛇形，所以线路上的 `.backgroundTasks[].agentType` 在 SDK 中读作 `.background_tasks[].agent_type`。
- **`toolResult` 字段**：`PostToolUse` 的工具输出是 `toolResult`（SDK：`tool_result`）；crok 还会发出一个复制 `toolResult` 的 `tool_response` 蛇形别名，所以读取 Claude 的 `.tool_response` 的钩子无需改动即可使用。
- **在内置工具上，`updatedToolOutput` 携带 crok 自己的输出形状**：对内置工具的 `PostToolUse` 替换，是依据 crok 序列化出的该工具输出进行校验的——即该事件的 `toolResult` 中的带标签对象——所以按另一个运行时的字段名写成的替换会被解析成错误的形状而被忽略。对 MCP 工具没有可强制的形状，所以 `updatedToolOutput` 会像它的别名 `updatedMCPToolOutput` 一样直接通过。参见 [PostToolUse 输出](#posttooluse-output)。
- **会话结束时的触发**：会话结束时会额外触发一次仅作观察的 Stop；请按 `reason == "end_turn"` 过滤（见上文）。
- **间隔式调度**：`sessionCrons[].schedule` 是人类可读的间隔，绝不是 cron 表达式。
- **任务类型**：`backgroundTasks[].type` 只有 `shell`、`monitor` 或 `subagent`；Claude 的其他标签（`workflow`、`teammate` 等）不会发出。
- **StopFailure 类别**：crok 发出六种（`rate_limit`、`authentication_failed`、`invalid_request`、`server_error`、`max_output_tokens`、`unknown`）。容量错误（503/529）归为 `rate_limit`。针对 crok 不发出的错误类别的 matcher 永远不会触发。
- **默认超时**：crok 把观察型钩子默认设为 5 秒，比大多数都短。对于确实要做实际工作的导入钩子，请显式设置 `timeout`。
- **`UserPromptSubmit` 会阻止，但有一处缺口**：退出码 2 和 `decision: "block"` 会像 Claude 一样拒绝提示词，被阻止的提示词绝不会进入对话历史——但允许类钩子的 stdout / `additionalContext` 会被丢弃，而不是作为上下文加入。
- **`StopCancelled` 是 crok 特有的**：使用它的配置无法移植到没有中断钩子的运行时。
- **`idle_prompt` 在任何回合结束时触发**：crok 在被中断或出错的回合之后也会触发它，而不只是在已完成的回合之后，因为它报告的是状态而不是结果。它的 `message` 是显示文本，不同版本之间可能改变，所以请改为匹配 `notificationType`。
- **子智能体身份是 `subagentType`，而不是 `agent_type`**：crok 把它放在可能在子智能体内触发的那些事件的载荷中，与它自己的 `SubagentStart`/`SubagentStop` 一致，而不是放在公共字段里。
- **permission_mode 的取值**：crok 发出 `default`、`auto`、`plan` 或 `bypassPermissions`。Claude 的 `acceptEdits`/`dontAsk` 在 crok 中没有对应项（crok 的 `auto` 最接近），所以像 `permission_mode === "acceptEdits"` 这样的检查永远不会匹配。
- **客户端（SDK）关卡超时**：SDK 的 `Stop`/`SubagentStop` 关卡与文件钩子一样默认为 600 秒；`PreToolUse` 客户端关卡默认为 30 秒（交互热路径）。两者都可以按 matcher 组通过 `timeoutS` 覆盖，上限为 600。
- **`/goal`**：crok 的目标循环是一个独立的功能，在 stop 关卡之前运行；它不是提示词类型的 Stop 钩子。

一个脚本中的完整“保持工作”策略：

```bash
#!/bin/bash
input=$(cat)
# Gate only genuine turn ends, not the session-end observe fire.
if [ "$(echo "$input" | jq -r '.reason')" != "end_turn" ]; then exit 0; fi
if ! bin/verify.sh >/dev/null 2>&1; then
  echo '{"decision": "block", "reason": "verify.sh failed; fix the failures before finishing"}'
fi
```

注册为 `{ "type": "command", "command": "bin/stop-gate.sh", "timeout": 300 }`，其中 `timeout` 按验证步骤的耗时来定。该钩子在每次延续之后都会再次触发，而内置上限会在 8 次之后结束回合；请检查 `stopHookActive`，以便对智能体显然无法据以行动的反馈提前放弃。

### 被动钩子

对于 `SessionStart` 或 `Notification` 之类的事件，stdout 会被忽略。成功时直接以 0 退出即可。例外是 `PreToolUse`（参见[输出（阻塞型钩子）](#output-blocking-hooks)）、`Stop`/`SubagentStop`（参见[停止决策控制](#stop-decision-control)），以及 `PostToolUse`——尽管它不阻止任何事情，其 stdout 仍会被读取（参见 [PostToolUse 输出](#posttooluse-output)）。

### 环境变量

Crok 会在每个钩子进程上设置若干环境变量。在编写感知上下文或感知插件的钩子脚本时，它们很有用。它们保留 grok 的 `GROK_` 名称，因此为 grok 编写的钩子和插件无需改动即可运行；`CROK_` 名称只适用于 crok 读取的设置。

#### 运行器注入的变量（始终可用）

这些变量由钩子运行器为**每个**钩子设置：

| 变量              | 说明 |
|-----------------------|-------------|
| `GROK_HOOK_EVENT`     | 触发该钩子的事件名称（例如 `pre_tool_use`、`session_start`、`post_tool_use`、`session_end`、`stop`、`notification`）。 |
| `GROK_HOOK_NAME`      | 这个特定钩子的配置名称（对插件提供的钩子，包含插件前缀）。 |
| `GROK_SESSION_ID`     | 当前 Crok 会话的唯一标识符。 |
| `GROK_WORKSPACE_ROOT` | 当前工作区根目录的绝对路径。 |
| `CLAUDE_PROJECT_DIR`  | 工作区根目录的绝对路径。是 `GROK_WORKSPACE_ROOT` 的 Claude Code 兼容别名，为每个钩子设置。 |

这些变量是**保留的**。你试图通过钩子 JSON 中的 `env` 字段为它们设置的任何值，都会在加载时被剥离（并记录一条警告），运行器始终在启动时注入真实的值。

#### 插件钩子变量

当钩子来自某个插件时，Crok 还会额外注入以下变量：

| 变量             | 说明 |
|----------------------|-------------|
| `GROK_PLUGIN_ROOT`   | 插件安装目录的绝对路径。 |
| `GROK_PLUGIN_DATA`   | 插件可写数据目录的绝对路径（用于存放插件状态、缓存等）。 |

这些值由插件系统提供。对于四个与插件相关的键（`GROK_PLUGIN_ROOT`、`GROK_PLUGIN_DATA` 及其 Claude 别名），插件适配器会确保官方的插件值始终压过钩子 `env` 映射中用户声明的任何值。

#### 用户自定义环境变量

你可以用 `env` 字段为单个钩子处理器提供额外的环境变量：

```json
{
  "type": "command",
  "command": "bin/my-hook.sh",
  "env": {
    "MY_SECRET": "value",
    "LOG_LEVEL": "debug"
  }
}
```

这些变量会传递给钩子进程，但它们无法覆盖上面列出的保留的运行器变量或插件变量。

#### 在 `command` 和 `url` 字段中使用变量

`command` 和 `url` 都支持 `${VAR}` 和 `$VAR` 展开。在 Windows PowerShell 上，已知的 `$VAR` 引用会被改写为 `$env:VAR`，以便读取子进程环境。有关加载时与运行时展开、`env` 映射的查找顺序，以及参数展开修饰符（例如 `${VAR:-default}`），请参见自定义钩子参考。

---

## HTTP 钩子

不用本地脚本，而是调用远程端点：

```json
{ "type": "http", "url": "https://hooks.example.com/grok-event", "timeout": 15 }
```

完整的事件信封会以 JSON 形式 POST 出去。

---

## 在 TUI 中管理钩子

### 钩子标签页

在非 VS Code 系列终端上按 `Ctrl+L` 打开“扩展”模态框（插件标签页），或运行 `/hooks`（任何终端；在 `Ctrl+L` 用于插话的 VS Code 系列上必须用它）直接在钩子标签页中打开它。在**钩子**标签页中：

| 按键 | 操作 |
|-----|--------|
| `r` | 从磁盘重新加载所有钩子 |
| `a` | 按路径添加自定义钩子 |
| `x` | 移除所选的钩子来源（会请求确认；按小写 `y` 确认） |
| `Space` | 启用或禁用所选钩子 |
| `f` | 循环切换状态过滤器（全部 / 已启用 / 已禁用） |

钩子按来源分组：**全局**、**项目**、**插件**和**自定义**。

每个钩子显示：
- 它所触发的**事件**
- 运行的**命令**或 **URL**
- **超时**时长
- **状态**：已启用或 `[disabled]`

### 斜杠命令

```
/hooks-list           # Show hooks loaded in this session
/hooks-trust          # Trust this project for hook execution
/hooks-add <path>     # Add a custom hook file or directory
/hooks-remove <path>  # Remove a custom hook
/hooks-untrust        # Revoke trust for this project
```

在 TUI 分页器中，各个 `/hooks-*` 命令不会出现在斜杠命令列表里。`/hooks` 模态框涵盖列出、添加、移除以及启用或禁用钩子；项目信任通过 `/hooks-trust`（或模态框的“信任”操作）管理，它会写入上文所述的统一文件夹信任存储。

### 逐个钩子启用/禁用

在钩子标签页中按 `Space`，即可在运行时启用或禁用单个钩子。更改立即生效，无需重启会话。

### 会话中重新加载

在钩子标签页中按 `r`，即可从磁盘重新加载所有钩子。Crok 会重新读取每个钩子来源，因此这样能拾取你在会话期间对钩子文件所做的更改。

---

## 状态行与滚动区中的钩子

除非钩子拖住了回合或改变了它的走向，否则它们是安静的：

- 当回合因一批钩子而阻塞时（工具之前的 `PreToolUse` 关卡、`UserPromptSubmit` 关卡、`Stop` 关卡），一旦这批钩子运行了大约 300 ms，状态行就会显示“正在运行 pre_tool_use 钩子…”（或“正在运行 3 个 stop 钩子…”）。计时从这批钩子开始时算起，所以慢速钩子会显示它完整的等待时间；快速的则根本不会显示。
- 运行过并且允许了的钩子不会留下任何痕迹。它的 stdout 不会显示。
- 拒绝工具调用、阻止提示词，或让智能体停止或继续的钩子，会得到一行带原因的注释。来自 `~/.crok`、项目和插件文件的钩子会被点名；来自托管配置的钩子则显示为“某个托管策略钩子”。
- 失败的钩子（非零退出、超时、崩溃、输出格式错误）会得到一行：`<event> hook (<name>) failed, ignored: <reason>`，其中原因是退出码加 stderr 的第一行，或超时。“忽略”是字面意思：故障是失败放行，所以工具调用或回合会照常继续，就像该钩子已经允许了一样。

拒绝和失败的行带有与工具行相同的圆点，所以它们读起来就是它们上方那次工具调用的一部分。

只有启用了插件界面（默认启用）时才会出现这些行。

---

## 示例：安全的 Shell 防护

阻止危险的 shell 命令：

```json
{
  "hooks": {
    "PreToolUse": [
      {
        "matcher": "Bash",
        "hooks": [
          { "type": "command", "command": "bin/safe-shell.sh", "timeout": 5 }
        ]
      }
    ]
  }
}
```

其中 `bin/safe-shell.sh` 为：

```bash
#!/bin/sh
INPUT=$(cat)
CMD=$(echo "$INPUT" | jq -r '.toolInput.command // empty')

# Block destructive patterns
if echo "$CMD" | grep -qE '(rm -rf /|mkfs|dd if=|:(){ :|& };:)'; then
  echo '{"decision": "deny", "reason": "Blocked potentially destructive command"}' 
  exit 2
fi

echo '{"decision": "allow"}'
```

---

## 安全说明

- 全局钩子（`~/.crok/hooks/`）以你的用户权限运行；请把它们当作 shell 脚本对待。
- 项目钩子需要文件夹信任（`/hooks-trust` 或 `--trust`，与仓库本地 MCP/LSP 是同一道门），以防止来自恶意仓库的供应链攻击。
- HTTP 钩子会发送会话数据；请只使用受信任的端点。
- `PostToolUse` 钩子决定模型为该工具调用读到什么——它可以添加指令或直接替换输出——所以请像信任 `PreToolUse` 关卡那样信任它。滚动区和对话记录保留真实的输出，因此替换对你始终是可见的。

---

## 最佳实践

1. **让钩子保持快速**：长时间运行的钩子会阻塞界面。尽可能使用后台进程（`&`）或异步。
2. **用显式的 `deny` 来阻止**：钩子在任何错误上都是失败放行，所以崩溃的钩子不会阻止工具。要强制执行策略，你的钩子必须运行完成，并在 stdout 上输出 `{"decision":"deny","reason":"..."}`。请务必在脚本内部处理错误，让它能够返回明确的决定。
3. **使用绝对路径或相对于钩子文件的路径**：JSON 文件旁边 `bin/` 中的脚本是可移植的。
4. **用模态框测试**：按 `Ctrl+L`（非 VS Code 系列）或运行 `/hooks`，在依赖钩子之前确认它们已加载且能匹配。
5. **对项目钩子做版本控制**：提交 `.grok/hooks/`（但绝不要提交密钥）。

---

## 故障排查

- **钩子没有运行？** 在非 VS Code 系列上按 `Ctrl+L`（或在任何地方运行 `/hooks`），查看它是否已加载并匹配。
- **项目钩子被忽略？** 该文件夹可能不受信任。运行 `/hooks-trust`（或用 `--trust` 重新启动）。
- **找不到脚本？** 检查路径是否相对于 `.json` 文件，并且可执行（`chmod +x`）。
- **想看错误？** 用 `RUST_LOG=debug CROK_LOG_FILE=/tmp/crok.log crok` 启动来捕获日志，然后查看 `/tmp/crok.log`。
