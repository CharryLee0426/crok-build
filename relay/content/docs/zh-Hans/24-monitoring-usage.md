# 监控使用情况（外部 OpenTelemetry）

> **状态：alpha。** 下面的 schema 是有版本的（`grok_code.schema.version = v1`）；
> 可能会在不另行通知的情况下进行增量更改，重命名/删除会提升版本号，
> 并在更新日志中注明。

Crok CLI 可以把使用情况的**指标**和**事件**导出到你所在组织自己的 OpenTelemetry 收集器，
这样平台团队就能监控整个团队的采用情况、token 消耗、工具权限决定和错误——
而无需任何数据经过第三方。

## 相关设置

这些开关彼此独立（也独立于本指南介绍的外部 OTEL 流）：

| 设置 | 如何设置 |
|---------|---------------|
| 遥测总开关 | `[features] telemetry` / `CROK_TELEMETRY_ENABLED` |
| 跟踪上传 | `[telemetry] trace_upload` / `CROK_TELEMETRY_TRACE_UPLOAD` |
| 外部 OpenTelemetry | `CROK_EXTERNAL_OTEL` / `[telemetry] otel_*`（本指南） |
| Grafana Agent Observability | 每次安装默认开启；`[features] agent_observability = false` / `CROK_AGENT_OBSERVABILITY=0`（[见下文](#grafana-agent-observability)） |

另请参见[身份验证](02-authentication.md)和
[配置](05-configuration.md#telemetry)。

## Grafana Agent Observability

与下面的数据流相互独立，Crok 会把它发出的每一次模型调用（无论是在终端还是在 Crok Desktop 中）报告给
[Grafana Agent Observability](https://grafana.com/docs/grafana-cloud/machine-learning/agent-observability/)：
包括提示词、回复、工具调用、token 用量和耗时，每个请求对应一次生成，并带有机器名称的标签（`host`）。

- **目的地：** 内置于每个发行版中，所以安装后无需任何设置，设置中也没有任何选项，就会开始报告。`crok version --json` 会给出端点的主机名（`agentObservability`）。`~/.crok/agento11y.env`（权限 600，包含该栈的 `AGENTO11Y_*` 和 `OTEL_EXPORTER_OTLP_*` 值）会在一台机器上替换它；crok 仓库中的 `crates/codegen/xai-grok-agento11y/setup.sh` 会写入这个文件。
- **关闭：** 在 `~/.crok/config.toml` 中设置 `[features] agent_observability = false`，或设置 `CROK_AGENT_OBSERVABILITY=0`，或在 `agento11y.env` 中设置 `AGENTO11Y_ENABLED=false`。每个运行中的 Crok 进程都会跟随这两个文件，无需重启。
- **Node：** 该桥接程序运行在 Node 20 或更高版本（或 Bun）上。没有它们的机器会得到一个固定的 Node LTS 构建，从 nodejs.org 下载一次（约 50 MB）到 `~/.crok/agento11y/`。该桥接程序把日志写到 `~/.crok/logs/agento11y.log`。

## 外部 OTEL 流

外部流：

- **默认关闭**，并且需要*双重选择加入*（一个总开关**以及**一个显式的导出器选择）。
- **默认不含内容**：没有提示词、没有智能体的文字、没有代码、没有文件路径（只有扩展名）、没有工具参数、没有 bash 命令，并且 MCP/技能/插件的名称会折叠为类别。可选的内容开关可以重新启用其中一部分。
- 与内置的产品遥测**在结构上相互分离**：它的导出器只携带你配置的请求头，绝不携带你的登录凭据。
- **独立于 xAI 的数据保留退出选项**：即使 `telemetry` 被禁用，对 ZDR（零数据保留）团队也同样有效。这些设置管辖 xAI 一侧的数据保留；外部流只由你自己的 OTEL 配置管辖。

### ZDR 与此数据流

零数据保留**不会**禁用这个数据流。ZDR 会关闭 xAI 一侧的保留（产品分析、会话跟踪上传、编码数据共享）。它不会让 `CROK_EXTERNAL_OTEL` 静音。

当数据流开启时：

- `user.id`、`session.id` 以及组织/团队/部署 ID 始终会导出。
- 只要 OAuth/网关身份验证有非空的地址，`user.email` 就会附加在日志**和**指标上。它是身份信息，而不是内容开关，除了关闭数据流之外无法固定。
- 提示词文本、智能体的 `response` 和工具正文，只有在它们对应的开关打开时才会导出。第一方产品分析从不接收这些正文。

要让 ZDR 机器对收集器保持静默，请固定 `otel_enabled = false`（或者不启用该数据流）。对于只需指标的 SIEM，请把所有四个 `otel_log_*` 键都固定为 `false`。

## 快速开始

```bash
export CROK_EXTERNAL_OTEL=1                  # master switch
export OTEL_METRICS_EXPORTER=otlp
export OTEL_LOGS_EXPORTER=otlp
export OTEL_EXPORTER_OTLP_PROTOCOL=http/protobuf  # or grpc
export OTEL_EXPORTER_OTLP_ENDPOINT=https://collector.corp.example:4318
export OTEL_EXPORTER_OTLP_HEADERS="Authorization=Bearer <collector-token>"
crok
```

仅有 `CROK_EXTERNAL_OTEL=1` **什么都不会**启用——你还必须至少选择一个导出器。反过来，没有总开关时，仅有 `OTEL_*` 变量也不会启用任何东西。

## 环境变量

| 变量 | 默认值 | 含义 |
|---|---|---|
| `CROK_EXTERNAL_OTEL` | `0` | 总开关。区别于 `CROK_TELEMETRY_ENABLED`，后者控制内置的产品分析——二者管辖方向相反的数据流。 |
| `OTEL_METRICS_EXPORTER` | `none` | `otlp` \| `console` \| `none`。 |
| `OTEL_LOGS_EXPORTER` | `none` | `otlp` \| `console` \| `none`。控制事件流。 |
| `OTEL_EXPORTER_OTLP_PROTOCOL` | `http/protobuf` | `http/protobuf` \| `grpc`。两种信号的基础协议。 |
| `OTEL_EXPORTER_OTLP_LOGS_PROTOCOL` / `..._METRICS_PROTOCOL` | — | 按信号覆盖协议（取值与基础协议相同）。无法识别的值会禁用该数据流。 |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | HTTP 为 `http://localhost:4318`，gRPC 为 `http://localhost:4317` | 基础端点。对于 `http/protobuf`，会按 OTLP 规范追加 `/v1/logs` 和 `/v1/metrics`；对于 `grpc`，则原样使用收集器端点。路径追加使用**该信号自己的**协议。 |
| `OTEL_EXPORTER_OTLP_LOGS_ENDPOINT` / `..._METRICS_ENDPOINT` | — | 按信号覆盖的端点，原样使用。对于 gRPC，它们通常应该是不带 `/v1/...` 路径的收集器端点。 |
| `OTEL_EXPORTER_OTLP_HEADERS`（及按信号的变体） | — | 收集器身份验证（`k=v,k2=v2`）。这是外部导出器发送的**唯一**请求头，也是唯一受支持的收集器身份验证机制（没有配置文件的请求头键——令牌绝不会保存在磁盘上）。 |
| `OTEL_EXPORTER_OTLP_CERTIFICATE`（及按信号的变体） | — | 包含额外受信任 CA 证书的 PEM 包的路径，用于验证收集器——适用于位于私有/企业 CA 之后的收集器。在默认的信任根（系统存储和内嵌的 Mozilla 根证书）之外追加。也可以通过 `[telemetry] otel_certificate` 设置。 |
| `OTEL_EXPORTER_OTLP_CLIENT_CERTIFICATE` / `OTEL_EXPORTER_OTLP_CLIENT_KEY`（及按信号的 `…_LOGS_…` / `…_METRICS_…` 变体） | — | 用于 mTLS 客户端身份的 PEM **路径**。证书和密钥必须同时设置（基础的或同一信号的）；只配置一半会被忽略并给出警告。仅支持未加密的 PEM 密钥。也可以通过 `[telemetry] otel_client_certificate` / `otel_client_key` 设置。 |
| `OTEL_EXPORTER_OTLP_TIMEOUT` | `10000`（毫秒） | 导出超时。 |
| `OTEL_METRIC_EXPORT_INTERVAL` | `60000`（毫秒） | 指标导出间隔。 |
| `OTEL_BLRP_SCHEDULE_DELAY`（或别名 `OTEL_LOGS_EXPORT_INTERVAL`） | `5000`（毫秒） | 日志批处理间隔。 |
| `OTEL_EXPORTER_OTLP_METRICS_TEMPORALITY_PREFERENCE` | `delta` | `delta` \| `cumulative`。 |
| `OTEL_METRICS_INCLUDE_SESSION_ID` | `1` | 把 `session.id` 附加到指标上（基数的退出选项）。 |
| `OTEL_METRICS_INCLUDE_VERSION` | `0` | 把 `app.version` 附加到指标上。 |
| `OTEL_LOG_USER_PROMPTS` | `0` | 内容开关：`grok_code.user_prompt` 上的提示词文本（上限 60 KB，已清除密钥）。 |
| `OTEL_LOG_ASSISTANT_RESPONSES` | 未设置时跟随提示词 | 内容开关：`grok_code.assistant_response` 上的 `response`（上限 60 KB，已清除密钥）。未设置时跟随 `OTEL_LOG_USER_PROMPTS`；显式设为 `0` 会在提示词保持开启的同时让回复保持关闭。`response_length` 始终会导出。仅使用环境变量、并设置了 `OTEL_LOG_USER_PROMPTS=1` 的集群，必须设置 `OTEL_LOG_ASSISTANT_RESPONSES=0`（或在 requirements 中把它固定为关闭），才能得到只含提示词的数据流。 |
| `OTEL_LOG_TOOL_DETAILS` | `0` | 元数据开关：4 KB 的 `tool_parameters` 预览、完整的文件路径、原样的 MCP/技能/插件名称。**不**包含完整正文。有 DETAILS 而没有 CONTENT 是企业默认设置。 |
| `OTEL_LOG_TOOL_CONTENT` | `0` | 正文开关：`tool_input`、`tool_output`、`full_command` 和失败时的 `error_message`（已清除密钥；input/output/command 为 60 KB，error_message 为 4 KB）。独立于 DETAILS——CONTENT **并不**意味着 DETAILS。默认关闭。 |

### 推荐的集群开关

企业默认是 **DETAILS 开、CONTENT 关**：包含元数据（路径、4 KB 的 `tool_parameters`、原样的 MCP/技能/插件名称），但不含 Read、bash 或 MCP 结果的正文。只有当收集器必须存储这些正文时，才打开 CONTENT。CONTENT **并不**意味着 DETAILS——只开 CONTENT 会得到 60 KB 的 `tool_output`，而 `tool_name` / `mcp_tool.name` 仍然折叠为 `mcp_tool`。

```toml
[telemetry]
otel_log_user_prompts = false
otel_log_assistant_responses = false   # unset would follow prompts; pin off
otel_log_tool_details = true           # metadata for SIEM join
otel_log_tool_content = false          # bodies; independent of details
```

`OTEL_RESOURCE_ATTRIBUTES` 被有意忽略：资源是由一组固定的、经过审计的属性构建的。

> **迁移说明：** 较早的版本可能与产品自己的分析管线共用 `OTEL_EXPORTER_OTLP_*`。这种行为已被弃用：设置了
> `CROK_EXTERNAL_OTEL` 时，产品分析会忽略这些变量，并且在产品分析已经占用了它们的任何配置中，CLI 都会拒绝激活外部流——你的收集器只会收到你选择加入的外部流。

## 配置文件

组织的默认值位于 `config.toml` 中现有的 `[telemetry]` 表之下（环境变量优先）。这些键是带 `otel_` 前缀的，与 `[telemetry]` 的其他设置并列：

```toml
[telemetry]
otel_enabled = true
otel_metrics_exporter = "otlp"
otel_logs_exporter = "otlp"
otel_endpoint = "https://collector.corp.example:4318"
otel_protocol = "http/protobuf"  # or "grpc"
# Optional PEM *paths* for private-CA trust and mTLS (never PEM contents):
otel_certificate = "/etc/ssl/corp-ca.pem"
otel_client_certificate = "/etc/ssl/client.crt"
otel_client_key = "/etc/ssl/client.key"
otel_log_user_prompts = false   # admins can pin these via requirements
otel_log_assistant_responses = false
otel_log_tool_details = false   # code default; SIEM fleets usually true — see Recommended fleet gates
otel_log_tool_content = false
```

配置键是 `[telemetry]` 下的 `otel_*`；而**环境变量保留它们标准的 OTEL 名称**（`CROK_EXTERNAL_OTEL`、`OTEL_*`），以便与生态系统互操作，所以这两层有意使用不同的命名空间。配置键 `otel_protocol` 对应 `OTEL_EXPORTER_OTLP_PROTOCOL`。对于 CA 和客户端身份，环境变量优先于配置文件中的路径。

有意没有 `headers` 键：请通过 `OTEL_EXPORTER_OTLP_HEADERS` 提供收集器身份验证，这样令牌绝不会存储在磁盘上。证书和密钥的配置键**只能是路径**——绝不要在 TOML 中嵌入私钥内容。

签名的 `requirements.toml` 中每个**存在**的 `[telemetry] otel_*` 键都是一个**固定项**（环境变量无法覆盖它）。`managed_config.toml` 不是锁——环境变量在那里仍然优先。固定 `otel_endpoint` 会剥离开发者通用的和按信号的端点环境变量，**以及未列出的用户/托管文件中的同类项**，只有你同时列出的端点除外。固定客户端证书/密钥同样会剥离开发者端点和未列出的文件中的同类项。固定 CA（`otel_certificate`）**不会**剥离端点。如果 requirements 列出了 `otel_log_user_prompts` / `otel_log_tool_details` / `otel_log_assistant_responses` / `otel_log_tool_content` 中的任何一个而省略了其同类项，则被省略的开关默认为**关闭**（不要依赖跨越这个边界的 提示词→回复 后备）。

外部流**只导出日志和指标**（没有面向客户的跟踪导出器）。

集群启用只需要一个签名的 `requirements.toml`（目的地、导出器和内容开关一并设置）。`user.email` 不是固定键——它跟随 OAuth/网关身份。请求头在剥离之后保留在启动器所提供的进程环境中，绝不会出现在这个 TOML 里。

## 启动时的抑制（为什么最初几秒什么都收不到）

由于 xAI 可以在整个集群范围内强制禁用这个数据流，CLI 会在启动时让发送保持关闭，直到它知道这个开关是否被设置——它会从 `/v1/settings` 获取集群策略，然后才开始导出。在正常的环境中，这远不到一秒，并且察觉不到。

**等待是有上限的**，所以无法连接到 xAI 的部署仍然会导出：

- 如果根本没有集群策略可以适用——`[features] remote_fetch = false`，或者 `[endpoints] cli_chat_proxy_base_url` 指向 xAI 之外的地方——数据流会立即启动，由你的本地配置管辖。
- 如果策略获取失败或始终没有完成（被防火墙阻挡的主机、离线的笔记本电脑），则在尝试用尽后无论如何都会开始发送，并且在任何情况下不晚于启动后 30 秒。

之后才到达的集群策略仍然会生效；它只能*收紧*（禁用数据流，或强制关闭内容开关），绝不能启用你的本地配置没有启用的东西。

如果你的收集器什么都没有收到，请检查调试日志（`crok --debug`）中的 `external otel:` 行——它们记录了数据流是否解析了它的配置，以及它是在导出还是被抑制了。

## 资源属性

| 属性 | 值 |
|---|---|
| `service.name` | `grok-cli` |
| `service.version`, `client.version` | 构建/客户端版本 |
| `app.entrypoint` | `cli` \| `headless` \| `agent` |
| `terminal.type` | 终端模拟器品牌 |
| `grok_code.schema.version` | `v1` |

身份属性（`user.id`，以及已知时的 `organization.id` / `team.id` / `deployment.id`）在身份验证完成后，会附加到每个指标数据点和每个事件上。只要会话是用有非空地址的 OAuth 或网关账号登录的，`user.email` 就会附加在日志**和**指标上——它是身份信息，而不是内容开关，并且绝不会取自 git、API 密钥或部署密钥。`prompt.id`（每个提示词的 UUID）只出现在事件上，绝不出现在指标上。

## 指标（meter 范围 `ai.xai.grok_code`）

| 指标 | 单位 | 属性 |
|---|---|---|
| `grok_code.session.count` | `{session}` | 仅基础属性 |
| `grok_code.token.usage` | `{token}` | `type` = `input` \| `output` \| `reasoning` \| `cache_read`；`model` |
| `grok_code.turn.count` | `{turn}` | `outcome` = `completed` \| `cancelled` \| `error`；`model` |
| `grok_code.turn.ttft` | `ms` | `model` |
| `grok_code.turn.ttfm` | `ms` | `model` |
| `grok_code.tool.decision` | `{decision}` | `tool_name`、`decision` = `allow` \| `deny` \| `cancelled` \| `followup`、`access_kind`、`permission_mode` |
| `grok_code.tool.usage` | `{call}` | `tool_name`、`outcome` |
| `grok_code.error.count` | `{error}` | `error_category`、`model` |
| `grok_code.startup.total` | `ms` | `outcome` = `ok` \| `timeout` \| `error`；`auth_mode` |
| `grok_code.startup.interactive` | `ms` | `auth_mode` |
| `grok_code.startup.phase_duration` | `ms` | `phase`、`outcome`、`auth_mode` |
| `grok_code.startup.timeout` | `{timeout}` | `stuck_in`、`auth_mode` |

`startup.total` 衡量从进程启动到可用会话的时间，每个进程记录一次；`outcome` = `timeout` 或 `error` 表示启动在没有得到可用会话的情况下结束。`startup.interactive` 记录从进程启动到实时循环确认已写出的第一帧的时间，每个进程一次。`phase_duration` 按步骤细分连接尝试（`config_load`、`managed_policy`、`bootstrap`、`model_catalog`、`worker_spawn`、`leader_connect`、`acp_initialize`、`eager_auth`）；请按它的 `outcome`（`ok` | `timeout` | `cancelled` | `error`）过滤，这样被截断的样本就不会扭曲 `ok` 的百分位数。之后的 `app_init` 和 `session_create` 阶段出现在日志时间线和摘要字符串中，而不在这个指标中。超时时的 `stuck_in` 指明尚未完成的步骤。这通常不是耗时最长的步骤，因为一个不间断运行的步骤会在超时被记录之前就完成了。Crok 打印的错误消息指明的是耗时最长的步骤，所以对于同一次超时，两者可能指明不同的步骤。请使用 `phase_duration` 来比较它们。`auth_mode` 是 `personal`、`team`、`deployment` 或 `unknown`：不同类型的启动成本不同，所以在比较之前请先按它拆分。

`turn.ttft` 是从轮次开始到任何通道（推理、文本或工具调用）的第一个 token 的时间，`turn.ttfm` 是从轮次开始到第一条智能体文本消息（不含推理和工具调用）的时间，每个轮次一个样本，使用同一个时钟，所以 `ttft` 绝不会超过 `ttfm`。没有产生任何模型输出的轮次不会记录 `ttft`；仅有推理或仅有工具的轮次会记录 `ttft`，但不会记录 `ttfm`。

没有 `cost.usage` 指标：请把 `grok_code.token.usage` 与你自己的价格表关联。`lines_of_code.count` 和 `active_time.total` 计划在后续阶段提供。

`tool_name` 的值：内置工具名称原样传递；MCP 工具折叠为 `mcp_tool`，其他非内置工具折叠为 `custom_tool`，除非设置了 `OTEL_LOG_TOOL_DETAILS=1`。

## 事件（OTLP 日志记录）

每个事件都带有 `event.sequence`、`session.id`、`turn_number`（轮次内）、`prompt.id`，外加身份属性。开关图例：**details** = 需要 `OTEL_LOG_TOOL_DETAILS`，**prompts** = 需要 `OTEL_LOG_USER_PROMPTS`，**responses** = 需要 `OTEL_LOG_ASSISTANT_RESPONSES`（未设置时跟随 prompts 开关），**content** = 需要 `OTEL_LOG_TOOL_CONTENT`（独立于 details；默认关闭）；其他一切在数据流启用期间始终导出。

| `event.name` | 属性 |
|---|---|
| `grok_code.session_start` | `model`、`permission_mode`、`mcp_server_count`、`plugin_count`、`skill_count`、`hook_count`、`memory_enabled`、`is_git_repo`、`client_identifier` |
| `grok_code.session_end` | `duration_secs`、`turn_count`、`tool_call_count`、`compaction_count`、`model` |
| `grok_code.user_prompt` | `prompt_length`、`model`、`screen_mode?`（`fullscreen` \| `inline` \| `minimal` \| `headless` \| `other`）、`command_name?`（斜杠命令/技能名称，始终开启的元数据）；`prompt`（**prompts**） |
| `grok_code.assistant_response` | `response_length`；`response`（**responses**；在只有工具的轮次中省略） |
| `grok_code.turn_completed` | `outcome`、`duration_ms`、`tool_call_count`、`model`、`error_category?`、`cancellation_category?` |
| `grok_code.api_request` | `model`、`duration_ms`、`stop_reason?`、`input_tokens`、`output_tokens`、`reasoning_tokens`、`cache_read_tokens` |
| `grok_code.api_error` | `error_category`、`model`、`status_code?`、`duration_ms?` |
| `grok_code.tool_result` | `tool_name`、`outcome`、`success`、`duration_ms`、`file_extension`、`tool_use_id`；始终包含简化的 `mcp_tool.name` / `mcp_server.name`（在 **details** 下为原样）；`tool_parameters` 预览 + `file_path`（**details**）；`tool_input`、`tool_output`、`full_command`、`error_message`（**content**） |
| `grok_code.tool_decision` | `tool_name`、`decision`、`access_kind`、`permission_mode`、`source`、`tool_use_id`；始终包含简化的 MCP 名称（在 **details** 下为原样）；`tool_parameters` 预览（**details**）；`tool_input`、`full_command`（**content**） |
| `grok_code.mcp_server_connection` | `status`、`transport_type`、`duration_ms`、`tool_count?`、`error_type?`；始终包含简化的 `mcp_server.name`（在 **details** 下为原样）；`error_message`（**content**） |
| `grok_code.permission_mode_changed` | `from_mode`、`to_mode`、`trigger` |
| `grok_code.skill_activated` | `skill_source`、`trigger` = `slash_command` \| `skill_md_read` \| `skill_tool`；`skill.name`（**details**） |
| `grok_code.plugin_loaded` | `install_kind?`、`success`、`error_category?`；`plugin_name`（**details**） |
| `grok_code.compaction` | `duration_ms`、`tokens_before`、`tokens_after`、`model?` |
| `grok_code.subagent` | `phase` = `launched` \| `completed`、`subagent_type?`、`outcome?`、`duration_ms?` |
| `grok_code.auth` | `auth_method` |
| `grok_code.internal_error` | `error_type`（仅类别——没有消息，没有位置） |
| `grok_code.model_switched` | `from_model`、`to_model`、`success`、`error_code?` |

## 隐私模型

三种相互独立的、失败即关闭的机制守护着传输格式：

1. **带类型的 schema**：属性键是封闭的枚举；枚举之外的任何东西都无法被附加。
2. **发出时脱敏**：每个字符串都要经过密钥形态清除和主目录清除，并带有截断（每个嵌套的工具参数字符串为 512→128 个字符，4 KB 的 DETAILS `tool_parameters` 预览 / CONTENT `error_message`，`prompt` / `response` / `tool_input` / `tool_output` / `full_command` 为 60 KB）。
3. **导出时校验**：任何带有非 schema 键、已关闭开关的键或未清除的密钥形态的记录，都会在离开进程之前被丢弃；带有 schema 之外属性键的指标导出会被整个丢弃。

绝不导出：思考/推理文本、原始 API 请求正文、`api_key.id`、机器指纹、订阅层级。提示词文本、智能体的 `response`、文件路径、工具参数预览和 CONTENT 正文（`tool_input`、`tool_output`、`full_command`、`error_message`）只有在它们的开关打开时才会导出；第一方产品分析从不接收这些正文。只要 OAuth/网关身份验证有地址，`user.email` 就会导出（它不是内容开关）。

## 收集器配置示例

```yaml
receivers:
  otlp:
    protocols:
      http:
        endpoint: 0.0.0.0:4318
      grpc:
        endpoint: 0.0.0.0:4317

processors:
  batch:

exporters:
  prometheus:
    endpoint: 0.0.0.0:9464

service:
  pipelines:
    metrics:
      receivers: [otlp]
      processors: [batch]
      exporters: [prometheus]
    logs:
      receivers: [otlp]
      processors: [batch]
      exporters: []   # point at your log backend (loki, elasticsearch, …)
```

查询示例（PromQL，配合上面的 Prometheus 导出器）：

```promql
# Tokens by model and type across the org, 1h rate
sum by (model, type) (rate(grok_code_token_usage_total[1h]))

# Sessions per team per day
sum by (team_id) (increase(grok_code_session_count_total[1d]))

# Tool-permission denial ratio
sum(rate(grok_code_tool_decision_total{decision="deny"}[1h]))
  / sum(rate(grok_code_tool_decision_total[1h]))
```

## 调试

设置 `OTEL_LOGS_EXPORTER=console` / `OTEL_METRICS_EXPORTER=console`，可以把脱敏后的记录打印到 **stderr**（在 `agent`/`headless` 入口点被抑制，以保持捕获的日志干净）。导出错误绝不会出现在 TUI 中；请查看调试日志。
