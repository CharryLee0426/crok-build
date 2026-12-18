# 子智能体与角色

子智能体是并行处理任务的独立子会话。每个子智能体都有自己的上下文窗口，所以主智能体可以委派工作（研究、实现、测试和代码审查），而不消耗自己的上下文。子智能体完成后，会向父级回报一份摘要。

子智能体默认启用。

---

## 智能体与角色

智能体和角色都能自定义行为，但它们作用于不同的层面：

| | **智能体** | **角色** |
|---|---|---|
| **配置什么** | 整个会话：模型、工具、提示词模式、系统提示词 | 叠加在子智能体提示词之上的行为层 |
| **范围** | 主会话或子智能体 | 仅限子智能体 |
| **如何设置** | 在启动时，或通过智能体定义（`.grok/agents/` 或 `~/.crok/agents/` 中的 `.md` 文件） | 在 `config.toml`（`[subagents.personas]`）中，或 `.grok/personas/` 下的 `.toml` 文件中；在子智能体解析时应用 |
| **控制什么** | 模型、可用工具、提示词正文、技能 | 语气、输出格式、任务重点，以及输入/输出约定 |
| **谁来编辑** | 你——在智能体模态框中创建、删除或切换它们，或直接编辑文件 | 你——在配置或文件中定义自定义角色；内置角色是只读的 |
| **示例** | `crok-build`、`explore`、`plan` | `researcher`、`concise` |

智能体定义的是会话本身。角色塑造的是子智能体在会话中的行为方式。子智能体总是以某个智能体类型运行（例如 `general-purpose`），解析时可以在其上叠加一个角色。

在智能体模态框中管理这两者。用 `/config-agents`（别名 `/agents`）打开它，或用 `/personas` 直接打开“角色”标签页。该模态框有两个标签页：**助手**和**角色**。

---

## 禁用子智能体

可以通过 CLI 标志、环境变量或配置文件禁用子智能体（优先级从高到低）。同样的规则适用于交互式 `crok` TUI、`crok agent stdio` 和无头运行。

```bash
crok --no-subagents                  # This session only
export CROK_SUBAGENTS=0              # Environment variable
```

```toml
# ~/.crok/config.toml
[subagents]
enabled = false
```

只有显式的 `enabled = false` 才会关闭子智能体。设置了 `max_depth`、`[subagents.models]` 或 `[subagents.toggle]` 但没有 `enabled` 键的 `[subagents]` 表，仍会让它们保持开启。

---

## 子智能体如何工作

当主智能体识别出可以委派的工作时，它会调用 `spawn_subagent` 工具来启动一个子会话。子会话运行时具有：

- 自己的上下文窗口，独立于父级
- 由其智能体类型和可选的能力模式决定的工具集
- 在解析时应用的可选角色指令

子会话完成后，父级会收到它的输出——通常是一份摘要。

---

## 内置智能体类型

内置类型仍然作为宿主类型存在。模型不能按名称选择它们。省略 `subagent_type` 即为 `general-purpose`。

| 类型              | 说明                                          |
| ----------------- | ---------------------------------------------------- |
| `general-purpose` | 默认类型。能处理任何任务的全能力智能体。    |
| `explore`         | 研究型智能体。可以搜索、读取、grep 和运行 shell 命令，但不编辑文件。用它来调查代码库。 |
| `plan`            | 规划型智能体。探索代码库并生成结构化的实现计划；不编辑文件。 |

项目或用户定义的智能体可以添加新类型，或按名称覆盖这些内置类型。

当存在插件、项目或用户智能体时，`spawn_subagent` 会有一个可选的 `subagent_type` 枚举。它的取值就是这些智能体，例如 `my-plugin:reviewer`。内置名称和 xAI 自带的智能体不会列出。如果父级的 `tools` 列表用 `Agent(...)` 限制了启动，该枚举只显示被允许的类型。未知类型会使调用失败，并附上有效类型的列表。

---

## 角色

角色是一个有名字的行为叠加层。它的指令会以 `<system-reminder>` 的形式注入子智能体的对话，在不改变子智能体的智能体类型、模型或工具的前提下，塑造语气、输出格式和任务重点。

在 `config.toml` 或 `.toml` 文件中定义角色：

```toml
[subagents.personas.researcher]
instructions = "You are a thorough researcher. Always cite specific file paths."
description = "Deep investigator."
```

Crok Build 按优先级顺序从以下位置发现基于文件的角色：

- `.grok/personas/*.toml`（项目）
- `~/.crok/personas/*.toml`（用户）
- 内置的角色目录（优先级最低）

每个文件定义一个角色，文件名（不含扩展名）即为角色名。`config.toml` 中的内联角色优先于文件。只会发现 `.toml` 文件。

在智能体模态框的“角色”标签页（`/personas`）中管理角色。内置角色是只读的；你自己定义的角色可以编辑。

> **注意：** Crok Build 通过子智能体解析和角色（roles）来应用角色（personas），而不是通过 `spawn_subagent` 的参数。主智能体在启动子会话时不会传入角色名。

### 角色字段

| 字段               | 说明                                                          |
| ------------------- | ------------------------------------------------------------------- |
| `instructions`      | 作为角色层应用的内联指令文本。               |
| `instructions_file` | 指令文件的路径，在启动时加载，并合并在 `instructions` 之后。 |
| `description`       | 在角色目录中显示的简短摘要。缺省时取 `instructions` 的第一段。 |
| `inputs` / `outputs`| 声明的输入和输出约定（见下文）。                     |
| `model`             | 使用该角色时应用的模型覆盖。                    |
| `reasoning_effort`  | 使用该角色时应用的推理强度。                  |
| `default_isolation` | 默认隔离模式（`none` 或 `worktree`）。                      |

### 输入/输出约定

角色可以声明它期望的输入和它产生的输出。父智能体读取这些声明，以了解需要提供什么上下文、会得到什么产物。这样你就能把角色串联起来，让一个角色的输出文件成为下一个角色的输入：

```toml
[[subagents.personas.reviewer.inputs]]
name = "review_file"
io_type = "file"
required = true
description = "Path to the code under review"

[[subagents.personas.reviewer.outputs]]
name = "summary_file"
io_type = "file"
required = false
description = "Path to write review notes"
```

每个字段都有 `name`、`io_type`（默认为 `file`）、`required` 标志和 `description`。

### 角色解析

当角色适用时，Crok Build 按以下顺序（优先级从高到低）确定实际生效的模型和推理强度：

1. 启动时的显式覆盖
2. 职责（role）默认值
3. 角色（persona）默认值
4. 父会话

隔离遵循前三步的同一顺序，但默认为 `none`（不使用工作树），而不是继承父会话。

如果请求了某个角色但无法解析它——找不到、没有指令，或其 `instructions_file` 无法读取——启动就会失败。

---

## 启动子智能体

主智能体调用 `spawn_subagent` 工具。它的参数：

| 参数           | 说明                                                       |
| ------------------- | ---------------------------------------------------------------- |
| `prompt`            | 给子智能体的完整任务提示词。                           |
| `description`       | 任务的简短标签（3-5 个词）。                          |
| `run_in_background` | 在后台运行并返回子智能体 ID。默认为 `true`。 |
| `isolation`         | `none`（共享工作区，默认）或 `worktree`（隔离的 git 工作树）。 |
| `resume_from`       | 延续一个已完成子智能体的对话。传入它的子智能体 ID。 |
| `cwd`               | 子智能体的工作目录。与 `isolation: worktree` 互斥；设置了 `resume_from` 时会被忽略（恢复出的子会话继承其来源的目录）。 |

当你在后台运行子智能体时，之后用 `get_command_or_subagent_output` 取回它的结果。

### 向子智能体发送消息

`send_subagent_message` 工具默认关闭。用 `CROK_ACTIVE_AGENT_MESSAGES` 或 `[features] active_agent_messages` 启用它。

根会话可以向它所拥有的子智能体发送后续消息。开启该标志后，被授权的子会话也会获得这个工具：

- `subagent_id: "parent"` 指向该子会话当前活跃的父子智能体。
- 持久的智能体 id 指向另一个本地子智能体。符合条件的已完成子智能体会以相同的身份恢复。

父级是根会话的子会话不能向根发消息。精选的框架工具集永远得不到该工具。排除此类的能力模式也会移除它。

子会话作为发送方是有上限的：每个发送方—目标对最多 4 条在途消息，每次发送方尝试最多 32 条外发消息。超出上限的发送会返回 `QuotaExceeded`。

处于非活跃状态的子智能体总是被这条消息唤醒，并把它作为下一回合。对活跃的子智能体，可选的 `delivery` 参数控制消息如何落地：

- `steer`（默认）在下一个安全点加入当前回合。
- `queue` 作为受保护的后续回合等待，而不进入活跃的回合。
- `interject` 是紧急的：它会在最早的安全点先于待处理的 steer 送达，并且会打断因等待后台工作而阻塞的子智能体，使其立即读到该消息。只有等待调用会提前结束。后台工作继续运行。

如果子智能体处于活跃状态但正好在两个回合之间，`steer` 和 `interject` 各自会成为一个受保护的排队回合，子智能体就从它开始。旧的 `queue: true` 标志仍被接受，含义是 `delivery: "queue"`。两者同时出现时，以 `delivery` 为准。

对话记录会把每次发送显示为一行 `Message` 行：用一个动词表示结果，然后是子智能体的标签（它的角色、职责、标记，或回退的 Subagent）及其用弯引号括起的描述，与它的 `Subagent …: “…”` 滚动区行所引用的相同，并截断为第一行和 40 个字符。动词体现送达方式，所以 steer 不带标记：

- `Message sent to Subagent “find callers”`（steer）
- `Message queued for Subagent “find callers”` / `Message interjected to Subagent “find callers”`
- 发送进行期间，带动画圆点的 `Message sending to …`
- 被拒绝的发送为 `Message rejected · Subagent “find callers”`，shell 无法确认的发送为 `Message unconfirmed · Subagent “find callers”`
- 子会话向其父级发消息时为 `Message sent to parent`

折叠的行从不显示消息内容或原因。**Right**（Vim 模式下为 `l`/`e`）会展开该行，显示请求的送达方式、完整的消息文本，以及被拒绝或未确认的发送的原因；**Left**（或 `h`）再次折叠它。在该行上按 **Enter**、**Ctrl+F** 或双击，会打开该子智能体的视图，与它的 `Subagent` 行完全一样（Right/Left 仍然用来折叠）。如果该子智能体从未在本会话中启动过（无头的 `crok export`，或来自另一个会话的 id），该行会用其 id 的最后 8 个字符把它命名为 `subagent …xxxxxxxx`，展开时显示原始的 `Subagent ID:`，并且无法打开它。

---

## 能力模式

能力模式不是启动参数。子会话的工具来自它的**智能体类型**以及任何**职责 / 定义的默认值**。`general-purpose` 不受限制（`all`）。内置的 `explore` 和 `plan` 类型可以读取、搜索和运行 shell 命令，但不能编辑文件。

| 模式         | 读取 | 写入 | 执行 | 说明                                  |
| ------------ | ---- | ----- | ------- | -------------------------------------------- |
| `read-only`  | 是  | 否    | 否      | 读取、搜索和检查（也包括网页搜索和 LSP）；不能编辑文件，也没有 shell。 |
| `read-write` | 是  | 是   | 否      | 读取，另外可创建、编辑、删除和移动文件。没有 shell。 |
| `execute`    | 是  | 否    | 是     | 读取，另外可运行 shell 命令和后台任务。不能编辑文件。 |
| `all`        | 是  | 是   | 是     | 不受限制的工具访问。`general-purpose` 的默认值。 |

---

## 上下文继承

### resume_from

`resume_from` 参数让新的子智能体从已完成的子智能体停下的地方继续，这对多阶段工作流很有用：

1. 启动一个研究子智能体来调查某个问题。
2. 启动第二个子智能体，把 `resume_from` 设为第一个子智能体的 ID，这样它就能带着完整的研究上下文接着做。

新的子智能体继承来源的对话记录、工具状态和模型；它的系统提示词和工具会根据当前的智能体定义重新渲染。来源必须已完成（未在运行）、属于当前会话，并且使用相同的智能体类型。

### MCP 继承

主会话会把当前智能体前置元数据中的 `mcpServers` 按名称叠加到磁盘/客户端合并的结果上（agent.md 的头部优先于 `config.toml`）。切换主智能体会把这层叠加替换为新席位的内容，仅此而已。子会话内联的 `mcpServers` 仍会成为自有的客户端，并优先于继承来的共享客户端。插件智能体不能声明 `mcpServers`。

子智能体默认继承父会话**已连接**的 MCP 服务器。这包括本地 stdio/HTTP 服务器和来自插件的智能体（例如 `my-plugin:reviewer`）。子会话用 `search_tool` / `use_tool` 发现并调用这些工具，方式与父级相同。

用智能体前置元数据 `mcpInheritance` 控制继承：

| 值 | 效果 |
| ----- | ------ |
| `all`（省略时的默认值） | 继承父级已连接的每个 MCP 服务器 |
| `none` | 不继承任何父级 MCP 服务器 |
| `named: [server, …]` | 只继承列出的服务器名称 |
| `except: [server, …]` | 继承除列出名称之外的所有父级服务器 |

示例：

```yaml
---
name: research-only
description: Read MCP tools but not internal connectors
tools: search_tool, use_tool, Read
mcpInheritance:
  except:
    - internal-tools
---
```

**插件智能体**以同样方式继承父级的 MCP。出于安全考虑，它们仍然不能：

- 在智能体前置元数据中声明自己的 `mcpServers`（会被忽略并给出警告）
- 在智能体前置元数据中声明钩子
- 设置 `permissionMode: bypassPermissions`

插件自带的 MCP 服务器（插件的 `.mcp.json`）在插件受信任之后仍会附加到**父级/会话**——它们不是仅限子会话的前置元数据声明。参见[插件](09-plugins.md)和 [MCP 服务器](07-mcp-servers.md)。

---

## 隔离：工作树模式

对于会修改文件的任务，用 `isolation: worktree` 让子智能体在隔离的 git 工作树中运行。这样子会话的编辑就不会与父级的冲突：

- 子智能体在它自己的工作树副本中工作。
- 在你合并之前，它的更改与父级保持隔离。
- 子智能体的结果包含工作树路径。

Crok Build 通过 `x.ai/git/worktree/*` 扩展方法来管理工作树，其中包括一个把更改合并回主工作目录的应用操作。

---

## 配置

### 按类型的开关与模型覆盖

禁用特定的智能体类型，或把它们路由到另一个模型：

```toml
[subagents.toggle]
explore = true                       # default -- omit to keep enabled
plan = false                         # disable the plan subagent

[subagents.models]
explore = "grok-4.6"                 # route explore to a specific model
```

按类型的模型覆盖对任何父级都生效。没有覆盖时，子智能体继承父级的模型。

### 由智能体选择模型

`spawn_subagent` 工具会向智能体提供一个 `model` 参数，其描述里列出了你可以选的模型，用于你明确要求使用另一个模型的子智能体的情形。设置 `[features] subagent_model_inheritance = true`（或 `CROK_SUBAGENT_MODEL_INHERITANCE=1`）后，只要你的选择器中的每个模型都是 xAI 模型，两者就都会被隐藏：子智能体于是总是继承父级的模型，而仍然指定了模型的启动会失败，并给出一条消息要求智能体去掉它重试。含有第三方模型、未声明系列的模型，或仍在加载中的目录，则保留该参数。`[subagents.models]` 的固定设置、职责和角色不受影响。它在会话启动时读取；更改它需要重启。优先级：`requirements.toml`/MDM 固定设置，然后是环境变量，然后是 `config.toml`，然后是远程设置，最后是默认值（关闭）。

你也可以通过 `/settings` → 模型 → **子代理模型继承**来切换它：

- 开：Crok 不能为子智能体设置模型
- 关：Crok 可以为子智能体选择不同的模型。重启后生效。
- 注意：此设置只在所有模型都是 xAI 的 "model_family" 时才适用。你很可能不需要配置它。

该行显示的是重启后适用的值。切换会写入 `[features] subagent_model_inheritance = true` 或 `= false`（显式的 `false` 会覆盖远程的 `true`）；`d`（重置）会删除该键，使 `managed_config.toml`、远程设置或默认值重新生效。已经在运行的智能体保持它们启动时的模式。当由你的 `config.toml` 无法覆盖的某一层决定该值时——`requirements.toml`/MDM 固定设置、环境变量、`CROK_CONFIG` 叠加层，或某个正在进行的活动——切换和重置都会被拒绝，并弹出一条点名该层的 toast。

### 自定义职责与角色

定义带有自己能力和模型默认值的自定义职责（roles）：

```toml
[subagents.roles.researcher]
description = "Deep research agent"
default_capability_mode = "read-only"
model = "grok-4.6"
prompt_file = ".grok/prompts/researcher.md"
```

定义带有行为指令的自定义角色（personas）：

```toml
[subagents.personas.concise]
instructions = "Be concise. No filler words."
# instructions_file = ".grok/personas/concise.md"  # or load from a file
```

Crok Build 还会从 `.grok/roles/*.toml` 发现职责，从 `.grok/personas/*.toml` 发现角色。`config.toml` 中的内联定义优先于文件。

---

## 任务窗格（TUI）

Crok Build 在智能体界面的侧边窗格中显示正在运行和已完成的工作：

- 按 `Ctrl+G` 切换任务窗格，它列出活跃和已完成的子智能体与后台命令及其状态。
- 按 `Ctrl+T` 切换单独的待办窗格。

要查看可用的智能体类型和角色，请按 `Ctrl+P` 打开命令面板，然后选择**管理助手**（`/config-agents`）。

子智能体显示在任务窗格顶部，位于它们自己的可折叠“子代理”分组中。

---

## 在 TUI 中查看子智能体

在交互式 TUI 中，子智能体会出现在多个位置：

### 滚动区（父会话的对话历史）

启动子智能体时，会向*父级*的滚动区添加一个紧凑的生命周期块：

- `Subagent running: "do the thing" (Implementer · grok-4.6) · Thinking`
- 或者对于后台子智能体：`Subagent started: "..."`

运行期间，该块会显示一个实时的活动后缀（例如 "Running: cargo test"、"Compacting"、"Retrying (2/3)"），取自子会话的回合跟踪器。圆点会根据状态产生动画（或着色）。

在该块上按 **Enter**（或 Ctrl-F）可打开该子智能体的完整对话记录。

对于阻塞式子智能体，子会话完成时，这唯一的条目会更新其圆点颜色。对于后台子智能体，会追加一个后续的 `Subagent completed/failed/cancelled in Xs: "..."` 块。

### 任务窗格（Ctrl+G）

如上所述——归在“子代理”之下，带有旋转指示器、耗时，以及用于终止或查看的快捷入口。按 `h` 切换隐藏已完成 / 显示全部。

### 停靠栏（启用时）

提示框上方的停靠栏列出子智能体。停靠栏获得焦点时，`h` 切换隐藏已完成 / 显示全部（与任务窗格相同的过滤器）。Left / Right 折叠和展开分区标题。

### 全屏带框视图（子会话的对话记录）

当你打开某个子智能体（从滚动区的块或任务窗格），一个带边框的框会取代父级视图，并显示该子会话的完整对话记录：

- 框内的标题栏：状态图标（旋转指示器 / ✓ / ✗）、标签 + 加粗的描述 + 模型、可选的 "resumed"/"forked" 徽标、实时活动 · 耗时，以及 [✗] 关闭按钮。
- 子会话自己的滚动区、思考和工具调用在框内渲染。
- 在查看期间，父级的任务窗格、待办窗格和停靠栏都会隐藏。

这个视图只用于观察。输入框是隐藏的（零行）。你无法聚焦它、输入提示词、暂存草稿，也无法从这里发送后续消息。提示词仍归父会话所有。要引导正在运行的子会话，请关闭该视图，并在父级中使用 `send_subagent_message`（参见[向子智能体发送消息](#sending-messages-to-subagents)）。

**仍然可用的功能**

- 在子会话的对话记录上滚动、折叠、复制、打开链接，以及打开块查看器。
- `Ctrl+C` 取消的是**这个子会话**的回合。它不会取消父级。
- `Ctrl+.` / `Ctrl+X` 会打开子会话按键的快捷键速查表。
- 子会话视图不绘制 `[Dashboard]` 按钮。在仪表盘覆盖层内，该按钮就是返回的途径。
- 在**块查看器**中空闲时按 `Enter`，会把所选行引用到父级的输入框中并关闭该视图。

**不起作用的功能（默认关闭）**

仅限根会话的组合键在这个界面上永远不会启动。它们不会在子会话上打开模态框，也不会泄漏到父级：

- 命令面板（`Ctrl+P`）、模型选择器（`Ctrl+M`）、会话选择器（`Ctrl+R`）
- 设置、扩展、始终批准（`Ctrl+O`）、送入后台（`Ctrl+B`）
- 外部提示词编辑器、Shift+Tab 模式循环

被拒绝的操作只是一次静默重绘。没有 toast。

如果出现提示词队列覆盖层，它是一个**只读镜像**。你无法编辑、立即发送或移除其中的行。队列 RPC 始终指向父会话。

**如何离开**

- 在没有其他东西的滚动区中按 `q` 或 `Esc`，或点击 [✗]。
- 如果滚动区搜索已打开，`q` / `Esc` 会先关闭搜索。再按一次才关闭该视图。
- `Ctrl+Q` 始终会退出 Crok。在这里它不会被吞掉。

关闭之后，父级的滚动区仍会继续显示该子智能体的状态。

---

## 深度限制

只有顶层会话才会启动子智能体。子智能体不能启动它自己的子智能体：最大嵌套深度为一。如果子智能体调用 `spawn_subagent`，该调用会因深度限制错误而失败。这让智能体树保持扁平，并防止失控的连续启动。

---

## 何时使用子智能体

**适合的用例：**

- 在父级继续做其他工作的同时研究代码库
- 在父级实现更改的同时并行运行测试
- 在提交之前审查生成的更改
- 委派彼此互不依赖的独立任务

**不适合的情形：**

- 父级可以直接处理的简单任务
- 需要与用户紧密来回交流的任务，因为子智能体是自主运行的，不适合交互式交流
- 搭建上下文的成本超过并行收益的任务
