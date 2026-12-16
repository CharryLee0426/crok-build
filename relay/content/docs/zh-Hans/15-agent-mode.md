# 智能体模式（ACP）与 IDE 集成

智能体模式让 Crok 作为长期运行的服务器运行，客户端通过 [ACP](https://agentclientprotocol.com)（JSON-RPC）与它通信。可用于 IDE、SDK、评测框架和自定义应用。如果只需要一次性的提示词、打印结果后退出，请改用 `crok -p`（[无头模式](14-headless-mode.md)）。

---

## 自动化与 SDK

对于脚本、CI、评测和智能体服务器，请以始终批准模式启动，这样工具无需交互式权限提示即可运行。拒绝规则和钩子仍然生效。

```bash
# stdio (local process / many SDKs)
crok agent --always-approve stdio

# WebSocket server
crok agent --always-approve serve --bind 127.0.0.1:2419 --secret <token>
```

你也可以在 `session/new` 上为每个会话单独设置始终批准：

```json
{
  "cwd": "/path/to/project",
  "mcpServers": [],
  "_meta": { "yoloMode": true }
}
```

使用交互式 TUI 的用户通常保留默认的询问模式（或使用自动模式）。参见[权限与安全](22-permissions-and-safety.md)。

---

## 什么是 ACP？

[Agent Client Protocol（ACP）](https://agentclientprotocol.com)定义了客户端如何通过 JSON-RPC 与编码智能体通信。在 Crok 中，它涵盖：

- 会话（创建、加载、恢复）
- 提示词和流式回复
- 工具调用更新
- 推理 / 思考流
- 会话不处于始终批准模式时的权限提示

---

## stdio 传输

stdio 是最常见的本地集成方式。智能体通过 stdin 和 stdout 使用 JSON-RPC 通信：

```bash
crok agent --always-approve stdio
```

典型的客户端：IDE 扩展（Zed、Neovim、Emacs）、自定义工具和 ACP SDK。

### 选项

智能体选项适用于每一种传输方式（`stdio`、`serve`、`headless`、`leader`）。它们放在 `agent` 之后、模式名称之前。特定于模式的标志放在模式之后（例如 `serve --bind`）。

```bash
crok agent --always-approve --model grok-4.6 stdio
crok agent --always-approve serve --bind 127.0.0.1:2419 --secret <token>
```

| 标志 | 说明 |
| ---- | ----------- |
| `-m, --model <MODEL>` | 模型 ID（例如 `grok-4.6`）。 |
| `--always-approve` | 不使用交互式工具权限提示运行。别名：`--yolo`。 |
| `--reauth` | 在智能体启动前进行身份验证。 |
| `--agent-profile <PATH>` | 从文件加载智能体配置。 |
| `--leader` / `--no-leader` | 连接到共享的 leader 进程，或强制使用本地智能体。当请求了非 `off` 的沙盒配置时，会拒绝 leader 模式，这样工具会留在进程内（参见[沙盒模式](18-sandbox.md)）。 |

---

## 服务器模式

```bash
crok agent --always-approve serve --bind 127.0.0.1:2419 --secret <token>
```

客户端通过 WebSocket 连接，并使用密钥令牌进行身份验证。如果省略 `--secret`，智能体会在启动时打印一个生成的令牌，或者你也可以设置 `CROK_AGENT_SECRET`。该进程会在客户端重新连接之间保留状态。权限与其他入口一致；参见[权限与安全](22-permissions-and-safety.md)。

这是你自己运行的服务器——Crok 托管的云沙盒不会运行 `crok agent serve`。

---

## WebSocket 中继

要通过互联网访问智能体，请把智能体连接到一个中继，并让浏览器指向同一个中继：

```bash
crok agent --always-approve headless --grok-ws-url wss://your-relay.example.com/ws
```

---

## ACP 协议基础

通信遵循 JSON-RPC 2.0 格式。一个典型的会话生命周期：

1. **初始化** -- 客户端发送带有能力声明的 `initialize`
2. **创建会话** -- 客户端发送带有工作目录的 `session/new`
3. **发送提示词** -- 客户端发送带有用户消息的 `session/prompt`
4. **接收更新** -- 智能体发送带有流式内容的 `session/update` 通知
5. **处理权限** -- 智能体可能请求工具执行的批准（或根据权限模式自动允许或拒绝）

### 架构

```
+------------------------------------------+
|           ACP Client                     |
|  (IDE, Editor, Custom Application)       |
+-------------------+----------------------+
                    | JSON-RPC over stdio
+-------------------v----------------------+
|           crok agent stdio               |
|                                          |
|  +---------+  +---------+  +---------+   |
|  | Session |  |  Tools  |  |   MCP   |   |
|  | Manager |  | Registry|  | Servers |   |
|  +---------+  +---------+  +---------+   |
+------------------------------------------+
```

---

## 流式更新

ACP 以流的形式发送结构化事件。每个 `session/update` 通知都带有一个 `sessionUpdate` 字段，用来标识更新的类型：

| `sessionUpdate` 值 | 说明                                            |
| --------------------- | ----------------------------------------------------- |
| `agent_message_chunk` | 智能体回复文本的一个片段。                 |
| `agent_thought_chunk` | 智能体内部推理的一个片段。            |
| `tool_call`           | 一次新的工具调用（标题、类型、状态、输入）。   |
| `tool_call_update`    | 进行中的工具调用的状态或结果更新。 |
| `plan`                | 智能体的执行计划。                           |

每个更新都会标明自己的类型，因此客户端可以为推理、工具调用和回复文本分别渲染不同的面板。

---

## 扩展方法

在基础 ACP 协议之外，Crok 还在 `x.ai/` 前缀下定义了扩展方法，用来提供基础协议所缺少的功能。它们涵盖：

| 类别                   | 前缀               | 示例                                         |
| -------------------------- | -------------------- | ------------------------------------------------ |
| **文件系统**             | `x.ai/fs/*`          | `list`, `exists`, `read_file`, `write_file`      |
| **Git**                    | `x.ai/git/*`         | `status`, `stage`, `commit`, `diffs`, `discard`  |
| **Git 工作树**           | `x.ai/git/worktree/*`| `create`, `remove`, `apply`, `list`, `gc`        |
| **搜索**                 | `x.ai/search/*`      | `fuzzy/open`, `fuzzy/change`, `content`          |
| **终端**               | `x.ai/terminal/*`    | `create`, `kill`, `output`, `wait_for_exit`      |
| **会话管理**     | `x.ai/session/*`     | `fork`, `resolve_local_for_worktree_resume`      |
| **对话与历史** | `x.ai/*`             | `prompt_history`, `rewind/*`, `compact_conversation` |
| **身份验证**         | `x.ai/auth/*`        | `get_url`, `submit_code`                         |
| **反馈与遥测**   | `x.ai/*`             | `feedback`, `telemetry/*`                        |

这里的表格列出了每个类别中有代表性的方法。`x.ai/*` 这一组是此框架特有的，并可能在不同版本中扩充，因此请不要把它当作完整列表，而应从智能体的 `initialize` 响应中发现可用的方法。

### 通知（智能体到客户端）

智能体会向客户端推送通知，用于实时更新：

| 通知               | 说明                          |
| -------------------------- | ------------------------------------ |
| `x.ai/search/fuzzy/status` | 模糊搜索结果更新          |
| `x.ai/git/worktree/status` | 工作树创建进度           |
| `x.ai/fs_notify`           | 文件系统变更通知       |
| `x.ai/fs/index`            | 完整文件索引更新               |
| `x.ai/fs/index/delta`      | 增量文件索引更新        |
| `x.ai/session_notification`| 特定于会话的更新（差异审阅、重试状态、自动压缩） |
| `x.ai/session/update`      | 会话更新（工具调用、内容） |

---

## 会话配置选项

`session/new` 和 `session/load` 的响应中包含一个带类型的 `configOptions` 列表（标准 ACP，不是 `x.ai/` 扩展）。使用 `session/set_config_option` 修改运行中的选项。

| `configId` | 类别 | 效果 |
|------------|----------|--------|
| `model` | `model` | 切换会话的模型（`allowed_models`，聊天网关路由）。值必须是字符串 ID。 |
| `reasoning_effort` | `thought_level` | 在不更换模型的情况下，为当前模型应用推理强度（不改写提示词，不受 `allowed_models` 限制）。值必须是字符串 ID（`minimal`、`low`、`medium`、`high`、`xhigh`）。当模型没有声明 `supportsReasoningEffort` 时，该设置会被丢弃并给出警告。 |

```json
{
  "sessionId": "…",
  "configId": "reasoning_effort",
  "value": { "value": "high" }
}
```

响应是**完整的、更新后的**选项列表。一条 `config_option_update` 会话通知会把它同步给每一个已订阅的客户端。在 leader 模式下，代理会窥探 `configId: model`，使每个客户端的 `default_model` 保持同步。布尔值会被拒绝；暴露布尔选项的功能尚未实现。

---

## 会话 `_meta` 选项

`session/new` 上的可选字段：

| 字段 | 说明 |
| ----- | ----------- |
| `rules` | 追加到系统提示词的额外规则。 |
| `systemPromptOverride` | 替换用的系统提示词。 |
| `agentProfile` | 智能体配置名称或 JSON 对象。 |
| `yoloMode` | 为 `true` 时，此会话使用始终批准。 |
| `autoMode` | 为 `true` 时，此会话使用自动权限模式。如果已经开启始终批准，则以后者为准。 |

```json
{
  "cwd": "/path/to/project",
  "mcpServers": [],
  "_meta": { "yoloMode": true }
}
```

---

## ACP SDK

多种语言都有官方的 SDK 库：

| 语言   | 包                                                                                  |
| ---------- | ---------------------------------------------------------------------------------------- |
| TypeScript | [`@agentclientprotocol/sdk`](https://www.npmjs.com/package/@agentclientprotocol/sdk)     |
| Rust       | [`agent-client-protocol`](https://crates.io/crates/agent-client-protocol)                |
| Python     | [`agent-client-protocol-python`](https://github.com/PsiACE/agent-client-protocol-python) |
| Go         | [`acp-go-sdk`](https://github.com/coder/acp-go-sdk)                                     |
| Kotlin     | [`acp`](https://github.com/agentclientprotocol/kotlin-sdk)                               |

---

## 兼容的客户端

| 客户端                                                   | 状态      |
| -------------------------------------------------------- | ----------- |
| [Zed](https://zed.dev/docs/ai/external-agents)           | 已支持   |
| [Neovim](https://neovim.io)（CodeCompanion、avante.nvim） | 已支持   |
| [Emacs](https://github.com/xenodium/agent-shell)         | 已支持   |
| [marimo notebook](https://github.com/marimo-team/marimo) | 已支持   |
| JetBrains                                                | 即将推出 |

---

## 集成示例：TypeScript ACP 客户端

```typescript
import { spawn, ChildProcess } from "child_process";
import * as readline from "readline";

class CrokACPChat {
  private proc!: ChildProcess;
  private sessionId!: string;
  private rl!: readline.Interface;

  constructor(private cwd = ".") {}

  async init() {
    this.proc = spawn("crok", ["agent", "--always-approve", "stdio"]);
    this.rl = readline.createInterface({ input: this.proc.stdout! });

    await this.request("initialize", {
      protocolVersion: 1,
      clientCapabilities: {
        fs: { readTextFile: true, writeTextFile: true },
        terminal: true,
      },
    });

    const { sessionId } = await this.request("session/new", {
      cwd: this.cwd,
      mcpServers: [],
      _meta: { yoloMode: true },
    });
    this.sessionId = sessionId;
    return this;
  }

  private async request(method: string, params: any): Promise<any> {
    return new Promise((resolve) => {
      const msg = JSON.stringify({ jsonrpc: "2.0", id: 1, method, params });
      this.proc.stdin!.write(msg + "\n");

      this.rl.once("line", (line) => {
        resolve(JSON.parse(line).result || {});
      });
    });
  }

  async *streamPrompt(text: string) {
    const msg = JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "session/prompt",
      params: {
        sessionId: this.sessionId,
        prompt: [{ type: "text", text }],
      },
    });
    this.proc.stdin!.write(msg + "\n");

    for await (const line of this.rl) {
      const data = JSON.parse(line);

      if (data.method === "session/update") {
        const update = data.params.update;
        yield update; // { sessionUpdate, content, title, ... }
      } else if (data.result) {
        break; // Final response
      }
    }
  }
}

// Usage
const client = await new CrokACPChat(".").init();

for await (const update of client.streamPrompt("List the files in this project")) {
  switch (update.sessionUpdate) {
    case "agent_message_chunk":
      process.stdout.write(update.content?.text || "");
      break;
    case "agent_thought_chunk":
      console.log(`\n[Thinking: ${update.content?.text}]`);
      break;
    case "tool_call":
      console.log(`\n[Tool: ${update.title}]`);
      break;
  }
}
```

---

## 资源

- [ACP 规范](https://agentclientprotocol.com/protocol/prompt-turn)
- [协议简介](https://agentclientprotocol.com/overview/introduction)
