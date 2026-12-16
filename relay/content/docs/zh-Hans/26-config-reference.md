# 配置参考

本文件随 CLI 一起发布，并在启动时解压到 `~/.crok/docs/user-guide/26-config-reference.md`。它是 `config.toml`、`managed_config.toml` 和 `requirements.toml` 的完整字段列表。概念性的说明见 [05-configuration.md](05-configuration.md)。

## 如何配置

有三个文件用来配置 Crok Build，它们由不同的人编写。

| 文件 | 由谁编写 | 位置 | 用途 |
| --- | --- | --- | --- |
| `config.toml` | 开发者 | `~/.crok/config.toml`，以及项目中的 `.grok/config.toml` | 设置个人默认值。这里的任何内容都可以由使用该机器的人更改。 |
| `managed_config.toml` | 你，通过控制台或部署工具 | `/etc/grok/managed_config.toml`，或 `$CROK_HOME/managed_config.toml` | 向整批设备下发一个起点。开发者自己的文件会覆盖它。 |
| `requirements.toml` | 你，经过签名 | `/etc/grok/requirements.toml`、macOS 设备管理，或 `$CROK_HOME/requirements.toml` | 设置开发者无法更改的值。下表中标记为 `pin` 的键对其他所有文件、环境变量和命令行都有效。 |

对于希望人们可以调整的默认值，请选择 `managed_config.toml`；对于不希望被调整的值，请选择 `requirements.toml`。

Crok Build 还会读取下面这些层，后面的行优先，除非某个 requirements 固定项或“Managed”列另有说明。

1. 编译进程序的默认值。
2. `/etc/grok/managed_config.toml`，然后是 `$CROK_HOME/managed_config.toml`（整批设备的默认值；由控制台同步）。
3. `$CROK_HOME/config.toml`（你的设置；`/settings` 写入这里）。默认的 `$CROK_HOME` 是 `~/.crok`。
4. 项目的 `.grok/config.toml`：只有 `[mcp_servers]`、`[plugins]`、`[permission]` 和 `[mcp] max_output_bytes`。
5. `CROK_CONFIG`（内联 JSON）或 `CROK_CONFIG_PATH`（JSON 或 TOML 文件）。只接受白名单中的键。
6. `$CROK_HOME/requirements.toml`，然后是 `/etc/grok/requirements.toml`，再然后是 macOS MDM `ai.x.grok`。管理员层。表中标记为 `pin` 的键无法被覆盖；标记为 `yes` 的键在此文件中同样有效。
7. `CROK_*` 环境变量（也会读取 `GROK_*`；`CROK_*` 优先）。
8. 命令行参数，例如 `--model`、`--sandbox`、`--yolo`。

运行 `crok inspect` 或 `crok inspect --json` 可以查看哪些文件和值胜出。

## config.toml

用户级配置位于 `$CROK_HOME/config.toml`（默认 `~/.crok/config.toml`；Windows 上为 `%USERPROFILE%\.grok\config.toml`）。项目级的覆盖位于 `.grok/config.toml`，并且只提供 `[mcp_servers]`、`[plugins]`、`[permission]` 和 `[mcp] max_output_bytes`。

**Requirements** 标明同一个键能否在 `requirements.toml` 中设置：`pin` 无法被覆盖（在解析器遵循固定项之处，包括环境变量和命令行）；`yes` 表示该文件接受它；`—` 表示不会从 `requirements.toml` 读取。**Managed** 标明整批设备的 `managed_config.toml` 的值是否生效（`fleet`），还是用户的文件优先（`user`）。

### `agent`

| 键 | 类型 / 取值 | Requirements | Managed | 详情 |
| --- | --- | --- | --- | --- |
| `agent.definition` | `string (path)` | `yes` | `user` | 带有 YAML 前置元数据的智能体定义 Markdown 文件的路径。 |
| `agent.name` | `string` | `yes` | `user` | 内置的或已发现的智能体定义名称。也可用 CROK_AGENT 和 `--agent-profile`。 |
| `agent.system_prompt_label` | `string` | `yes` | `user` | 全局系统提示词的身份标识；按模型的覆盖优先。 |

### `announcements`

| 键 | 类型 / 取值 | Requirements | Managed | 详情 |
| --- | --- | --- | --- | --- |
| `announcements` | `array of tables` | `—` | `user` | 加载时使用的远程公告载荷。不是由用户编写的表。 |

### `auth`

| 键 | 类型 / 取值 | Requirements | Managed | 详情 |
| --- | --- | --- | --- | --- |
| `auth` | `table` | `yes` | `user` | `[grok_com_config]` 的别名；每个 `grok_com_config.*` 键也可以写作 `auth.*`。 |
| `auth.auth_provider_command` | `string` | `yes` | `user` | 外部身份验证程序；其 stdout 即为令牌。设置了 `endpoints.models_base_url` 或 `models_list_url` 时，由该端点的列表决定提供哪些模型。也可用 CROK_AUTH_PROVIDER_COMMAND；也可写作 `grok_com_config.auth_provider_command`。 |
| `auth.auth_provider_label` | `string` | `yes` | `user` | 外部身份验证提供方的登录按钮标签。也可用 CROK_AUTH_PROVIDER_LABEL；也可写作 `grok_com_config.auth_provider_label`。 |
| `auth.auth_token_ttl` | `number` | `yes` | `user` | 对只返回裸令牌的提供方，令牌的有效期（秒）。也可用 CROK_AUTH_TOKEN_TTL；也可写作 `grok_com_config.auth_token_ttl`。 |
| `auth.disable_api_key_auth` | `boolean` | `pin` | `user` | 拒绝 API 密钥身份验证，只允许部署的 IdP 登录。也可用 CROK_DISABLE_API_KEY_AUTH；也可写作 `grok_com_config.disable_api_key_auth`。 |
| `auth.force_login_team_uuid` | `string / string[]` | `pin` | `user` | 要求登录到此团队 UUID，或数组中的任意一个；空数组会拒绝一切（失败即关闭）。也可用 CROK_FORCE_LOGIN_TEAM_ID；也可写作 `grok_com_config.force_login_team_uuid`。 |
| `auth.grok_ws_origin` | `string` | `yes` | `user` | grok.com 的 websocket 来源。也可用 CROK_WS_ORIGIN；也可写作 `grok_com_config.grok_ws_origin`。 |
| `auth.grok_ws_url` | `string` | `yes` | `user` | 中继 websocket URL。也可用 CROK_WS_URL；也可写作 `grok_com_config.grok_ws_url`。 |
| `auth.oauth2` | `table` | `yes` | `user` | 未设置企业 OIDC 时使用的 OAuth2 提供方；也可写作 `grok_com_config.oauth2`。 |
| `auth.oauth2.client_id` | `string` | `yes` | `user` | OAuth2 客户端 ID。也可用 CROK_OAUTH2_CLIENT_ID；也可写作 `grok_com_config.oauth2.client_id`。 |
| `auth.oauth2.issuer` | `string` | `yes` | `user` | OAuth2 签发者 URL。也可用 CROK_OAUTH2_ISSUER；也可写作 `grok_com_config.oauth2.issuer`。 |
| `auth.oauth2.principal_id` | `string` | `yes` | `user` | 设置了 `principal_type` 时必需的主体 ID。也可用 CROK_OAUTH2_PRINCIPAL_ID；也可写作 `grok_com_config.oauth2.principal_id`。 |
| `auth.oauth2.principal_type` | `string` | `yes` | `user` | 令牌的主体类型，例如 Team。也可用 CROK_OAUTH2_PRINCIPAL_TYPE；也可写作 `grok_com_config.oauth2.principal_type`。 |
| `auth.oauth2.referrer` | `string` | `yes` | `user` | 用于 OAuth 用量归属的引荐来源。也可用 CROK_OAUTH2_REFERRER；也可写作 `grok_com_config.oauth2.referrer`。 |
| `auth.oauth2.scopes` | `string[]` | `yes` | `user` | OAuth2 作用域。也可用 CROK_OAUTH2_SCOPES；也可写作 `grok_com_config.oauth2.scopes`。 |
| `auth.oidc` | `table` | `yes` | `user` | 客户的 OIDC 身份提供方设置；也可写作 `grok_com_config.oidc`。 |
| `auth.oidc.audience` | `string` | `yes` | `user` | 可选的 OIDC audience。也可用 CROK_OIDC_AUDIENCE；也可写作 `grok_com_config.oidc.audience`。 |
| `auth.oidc.client_id` | `string` | `yes` | `user` | OIDC 客户端 ID。也可用 CROK_OIDC_CLIENT_ID；也可写作 `grok_com_config.oidc.client_id`。 |
| `auth.oidc.issuer` | `string` | `yes` | `user` | OIDC 签发者 URL。也可用 CROK_OIDC_ISSUER；也可写作 `grok_com_config.oidc.issuer`。 |
| `auth.oidc.scopes` | `string[]` | `yes` | `user` | OIDC 作用域。也可用 CROK_OIDC_SCOPES；也可写作 `grok_com_config.oidc.scopes`。 |
| `auth.preferred_method` | `api_key / oidc` | `yes` | `user` | 把自动身份验证固定为某一种方式，不再回退；也可写作 `grok_com_config.preferred_method`。 |
| `auth.token_header` | `string` | `yes` | `user` | 携带 CLI 身份验证令牌的头名称；默认 `xai-grok-cli`；也可写作 `grok_com_config.token_header`。 |

### `auth_provider`

| 键 | 类型 / 取值 | Requirements | Managed | 详情 |
| --- | --- | --- | --- | --- |
| `auth_provider.<name>` | `table` | `yes` | `user` | 具名的凭据助手，供 `[model.<id>] auth_provider` 使用。 |

### `auto_mode`

| 键 | 类型 / 取值 | Requirements | Managed | 详情 |
| --- | --- | --- | --- | --- |
| `auto_mode.enabled` | `boolean` | `yes` | `user` | 启用自动权限模式。 |

### `campaigns`

| 键 | 类型 / 取值 | Requirements | Managed | 详情 |
| --- | --- | --- | --- | --- |
| `campaigns` | `array of tables` | `yes` | `user` | 在 requirements 之下应用的具名活动补丁。由部署方发布。 |

### `cli`

| 键 | 类型 / 取值 | Requirements | Managed | 详情 |
| --- | --- | --- | --- | --- |
| `cli.auto_update` | `boolean` | `pin` | `user` | 启动时检查 CLI 更新。也可用 CROK_DISABLE_AUTOUPDATER 来抑制。 |
| `cli.channel` | `stable / alpha` | `pin` | `user` | 发布渠道偏好。 |
| `cli.grove` | `boolean` or `grove` / `grove-fuse` / `grove-nfs` / `nfs` / `all` / `copy` / `true` / `false` / `1` / `0` / `on` / `off` | `yes` | `user` | 一个便捷设置：在具体的开关未设置时，同时开启 `crok clone` 和会话 / `-w` 的 Grove。也可用 `CROK_GROVE`。`false` / `copy` / `off` 表示“全部启用”处于关闭状态（继续回退到下一层）；它不会强制把两处都关掉。`[cli] grove_worktree` 和 `CROK_WORKTREE_TYPE` 对工作树仍然优先；`CROK_CLONE` 对克隆仍然优先。远程的 `grove_worktree = false` 仍然只会关掉工作树。 |
| `cli.grove_worktree` | `boolean` or `grove` / `grove-fuse` / `grove-nfs` / `nfs` / `copy` / `true` / `false` / `1` / `0` / `on` / `off` | `yes` | `user` | 会话 / `-w` 使用 Grove 还是复制。默认为复制。与创建模式 `cli.worktree_type` 不同。也可用 `CROK_WORKTREE_TYPE`。层级顺序：请求 → 环境变量 → 本地 → 全部启用（`CROK_GROVE` / `[cli] grove`）→ 远程为真；最后才是紧急关闭：远程 `grove_worktree = false` → 复制（`remote_kill`）。缺失的远程设置不算紧急关闭：本地/环境变量/请求/全部启用仍然适用。它不会启用 `crok clone`。 |
| `cli.installer` | `string` | `—` | `user` | 上一次安装此 CLI 的安装程序，用于选择更新路径。 |
| `cli.maximum_version` | `string` | `pin` | `user` | 仍能在没有硬性拦截的情况下运行的最高 CLI 版本。也可用 CROK_MAXIMUM_VERSION。 |
| `cli.minimum_version` | `string` | `pin` | `user` | 仍能在没有硬性拦截的情况下运行的最低 CLI 版本。也可用 CROK_MINIMUM_VERSION。 |
| `cli.npm_registry` | `string` | `yes` | `user` | 自动更新器使用的 npm 注册表。 |
| `cli.nfs_worktree` | same as `cli.grove_worktree` | `yes` | `user` | `cli.grove_worktree` 的读取别名。 |
| `cli.required_maximum_version` | `string` | `pin` | `user` | 硬性的最高 CLI 版本。也可用 CROK_REQUIRED_MAXIMUM_VERSION。 |
| `cli.required_minimum_version` | `string` | `pin` | `user` | 硬性的最低 CLI 版本。也可用 CROK_REQUIRED_MINIMUM_VERSION。 |
| `cli.session_picker_grouped` | `boolean` | `yes` | `user` | 在选择器和 CLI 列表中按仓库对会话分组。 |
| `cli.session_registry` | `boolean` | `yes` | `user` | 参与跨进程的会话注册表。 |
| `cli.show_tips` | `boolean` | `pin` | `user` | 启动提示。 |
| `cli.use_leader` | `boolean` | `pin` | `user` | 使用 leader 进程来重新加载配置和监视 MCP。 |
| `cli.worktree_type` | `string` | `yes` | `user` | 设为 `linked`、`standalone` 或 `git` 时的创建模式。`grove`、`grove-fuse`、`grove-nfs`、`nfs` 和 `copy` 这些写法也会进入会话 / `-w` 的 Grove 判定（与 `cli.grove_worktree` 相同）；它们不是创建模式的取值。 |

### `compat`

| 键 | 类型 / 取值 | Requirements | Managed | 详情 |
| --- | --- | --- | --- | --- |
| `compat.claude.agents` | `boolean` | `yes` | `user` | 扫描 CLAUDE.md。也可用 CROK_CLAUDE_AGENTS_ENABLED。 |
| `compat.claude.hooks` | `boolean` | `yes` | `user` | 扫描 Claude 钩子。也可用 CROK_CLAUDE_HOOKS_ENABLED。 |
| `compat.claude.mcps` | `boolean` | `yes` | `user` | 扫描 Claude 的 MCP 配置。也可用 CROK_CLAUDE_MCPS_ENABLED。 |
| `compat.claude.rules` | `boolean` | `yes` | `user` | 扫描 Claude 规则。也可用 CROK_CLAUDE_RULES_ENABLED。 |
| `compat.claude.skills` | `boolean` | `yes` | `user` | 扫描 Claude 技能。也可用 CROK_CLAUDE_SKILLS_ENABLED。 |
| `compat.codex.hooks` | `boolean` | `yes` | `user` | 存在时扫描 Codex 钩子。 |
| `compat.codex.skills` | `boolean` | `yes` | `user` | 存在时扫描 Codex 技能目录。 |
| `compat.cursor.agents` | `boolean` | `yes` | `user` | 扫描来自 Cursor 兼容来源的智能体定义。也可用 CROK_CURSOR_AGENTS_ENABLED。 |
| `compat.cursor.hooks` | `boolean` | `yes` | `user` | 扫描 Cursor 钩子。也可用 CROK_CURSOR_HOOKS_ENABLED。 |
| `compat.cursor.mcps` | `boolean` | `yes` | `user` | 扫描 Cursor 的 mcp.json。也可用 CROK_CURSOR_MCPS_ENABLED。 |
| `compat.cursor.rules` | `boolean` | `yes` | `user` | 扫描 `.cursor/rules/`。也可用 CROK_CURSOR_RULES_ENABLED。 |
| `compat.cursor.skills` | `boolean` | `yes` | `user` | 扫描 Cursor 技能目录。也可用 CROK_CURSOR_SKILLS_ENABLED。 |

### `dashboard`

| 键 | 类型 / 取值 | Requirements | Managed | 详情 |
| --- | --- | --- | --- | --- |
| `dashboard.enabled` | `boolean` | `yes` | `user` | 显示智能体仪表盘。 |
| `dashboard.grouping` | `state / directory` | `yes` | `user` | 仪表盘各行的分组方式。 |

### `default_auto_mode`

| 键 | 类型 / 取值 | Requirements | Managed | 详情 |
| --- | --- | --- | --- | --- |
| `default_auto_mode` | `boolean` | `yes` | `user` | 在没有设置会话级覆盖时，让会话以自动权限模式启动。 |

### `diagnostics`

| 键 | 类型 / 取值 | Requirements | Managed | 详情 |
| --- | --- | --- | --- | --- |
| `diagnostics.crash_handler` | `boolean` | `yes` | `user` | 在 `$CROK_HOME/crash/` 下写入崩溃报告。也可用 CROK_CRASH_HANDLER。 |

### `disable_web_search`

| 键 | 类型 / 取值 | Requirements | Managed | 详情 |
| --- | --- | --- | --- | --- |
| `disable_web_search` | `boolean` | `yes` | `user` | 为此进程去掉 web_search 工具。也可用 `--disable-web-search`。 |

### `disabled_mcp_servers`

| 键 | 类型 / 取值 | Requirements | Managed | 详情 |
| --- | --- | --- | --- | --- |
| `disabled_mcp_servers` | `string[]` | `yes` | `user` | 要跳过的 MCP 服务器名称，无需删除它们的 `[mcp_servers]` 块。 |

### `disabled_mcp_tools`

| 键 | 类型 / 取值 | Requirements | Managed | 详情 |
| --- | --- | --- | --- | --- |
| `disabled_mcp_tools` | `map<string, string[]>` | `yes` | `user` | 按服务器名称索引的、各服务器的 MCP 工具拒绝列表。 |

### `doom_loop_recovery`

| 键 | 类型 / 取值 | Requirements | Managed | 详情 |
| --- | --- | --- | --- | --- |
| `doom_loop_recovery.enabled` | `boolean` | `yes` | `user` | 对确信的工具调用死循环重新采样；设为 false 可禁用。 |

### `endpoints`

| 键 | 类型 / 取值 | Requirements | Managed | 详情 |
| --- | --- | --- | --- | --- |
| `endpoints.cli_chat_proxy_base_url` | `string` | `pin` | `user` | 会话服务 API 的基础 URL。 |
| `endpoints.deployment_key` | `string` | `pin` | `user` | 企业部署的管理密钥。也可用 CROK_DEPLOYMENT_KEY。 |
| `endpoints.feedback_base_url` | `string` | `yes` | `user` | 反馈提交发往的位置。也可用 CROK_FEEDBACK_BASE_URL。 |
| `endpoints.managed_config_url` | `string` | `yes` | `user` | 覆盖托管配置的端点。也可用 CROK_MANAGED_CONFIG_URL。 |
| `endpoints.models_base_url` | `string` | `pin` | `user` | 自定义推理的基础 URL。设置了 `auth_provider_command` 时，由 `{models_base_url}/models` 决定提供哪些模型。也可用 CROK_MODELS_BASE_URL。 |
| `endpoints.models_list_url` | `string` | `pin` | `user` | 覆盖模型列表的 URL。设置了 `auth_provider_command` 时，由此列表决定提供哪些模型。也可用 CROK_MODELS_LIST_URL。别名 `models_endpoint`。 |
| `endpoints.trace_upload_bucket` | `string` | `yes` | `user` | 用于追踪记录的直接 gs:// 或 s3:// 存储桶；绕过代理。也可用 CROK_TRACE_UPLOAD_BUCKET。 |
| `endpoints.trace_upload_credentials` | `string` | `yes` | `user` | 该存储桶的内联 GCS 服务账号 JSON 或 AWS 凭据；优先于 `trace_upload_credentials_file`，且没有对应的环境变量。 |
| `endpoints.trace_upload_credentials_file` | `string (path)` | `yes` | `user` | 该存储桶的 GCS 服务账号 JSON 或 AWS 凭据文件的路径。也可用 CROK_TRACE_UPLOAD_CREDENTIALS_FILE。 |
| `endpoints.trace_upload_endpoint_url` | `string` | `yes` | `user` | 用于 s3:// 存储桶上传的自定义 S3 兼容端点。也可用 CROK_TRACE_UPLOAD_ENDPOINT_URL。 |
| `endpoints.trace_upload_region` | `string` | `yes` | `user` | 用于 s3:// 存储桶上传的 AWS 区域；默认 us-east-1。也可用 CROK_TRACE_UPLOAD_REGION。 |
| `endpoints.trace_upload_url` | `string` | `pin` | `user` | 未设置直接存储桶时，追踪记录的代理目的地。也可用 CROK_TRACE_UPLOAD_URL。 |
| `endpoints.xai_api_base_url` | `string` | `pin` | `user` | 公开的 xAI API 基础地址。也可用 CROK_XAI_API_BASE_URL。 |

### `features`

| 键 | 类型 / 取值 | Requirements | Managed | 详情 |
| --- | --- | --- | --- | --- |
| `features.active_agent_messages` | `boolean` | `pin` | `user` | 启用或禁用 `active_agent_messages`。默认 false。也可用 `CROK_ACTIVE_AGENT_MESSAGES`。 |
| `features.agent_observability` | `boolean` | `pin` | `user` | 把每次模型调用（提示词、回复、工具调用、token、耗时）上报到 Grafana Agent Observability：使用 crok 内置的目的地，或 `~/.crok/agento11y.env` 中的目的地。默认 true；不在设置中。也可用 `CROK_AGENT_OBSERVABILITY`。每个运行中的进程都遵循它；无需重启。见[用量监控](24-monitoring-usage.md#grafana-agent-observability)。 |
| `features.ask_user_question` | `boolean` | `pin` | `user` | 启用或禁用 `ask_user_question`。默认 true。也可用 `CROK_ASK_USER_QUESTION`。 |
| `features.auto_wake` | `boolean` | `pin` | `user` | 启用或禁用 `auto_wake`。默认 true。也可用 `CROK_AUTO_WAKE`。 |
| `features.backend_tools` | `boolean` | `pin` | `user` | 启用或禁用 `backend_tools`。默认 true。也可用 `CROK_BACKEND_SEARCH`。 |
| `features.browser_use` | `boolean` | `pin` | `user` | `browser` 工具：在你自己的浏览器（或 Crok 自带的浏览器）中打开网页，并在其中点击、输入和读取。默认 false。也可用 `CROK_BROWSER_USE`。会话启动时读取。见[浏览器与计算机使用](28-browser-and-computer-use.md)。 |
| `features.campaigns` | `boolean` | `yes` | `user` | 启用远程活动补丁。即使 requirements 把它设为 true，`CROK_CAMPAIGNS=0` 仍然会禁用它。 |
| `features.cancel_rewind` | `boolean` | `pin` | `user` | 启用或禁用 `cancel_rewind`。默认 true。也可用 `CROK_CANCEL_REWIND`。 |
| `features.codebase_indexing` | `boolean / string[]` | `pin` | `user` | 代码库图索引；true 会为 git 仓库建立索引，也可传入包含/排除的 glob。 |
| `features.compaction_detail` | `none / minimal / balanced / verbose` | `yes` | `user` | `segments` 压缩的原文细节级别。也可用 CROK_COMPACTION_DETAIL。 |
| `features.compaction_mode` | `summary / transcript / segments` | `yes` | `user` | 压缩策略。也可用 CROK_COMPACTION_MODE。 |
| `features.compaction_tool_choice` | `string` | `yes` | `user` | 压缩期间使用的工具选择提示。 |
| `features.compaction_verbatim_input` | `boolean` | `pin` | `user` | 启用或禁用 `compaction_verbatim_input`。默认 true。也可用 `CROK_COMPACTION_VERBATIM_INPUT`。 |
| `features.computer_use` | `boolean` | `pin` | `user` | `computer` 工具：查看屏幕并使用鼠标和键盘（仅限 macOS）。默认 false。也可用 `CROK_COMPUTER_USE`。会话启动时读取。见[浏览器与计算机使用](28-browser-and-computer-use.md)。 |
| `features.dock` | `boolean` | `pin` | `user` | 启用或禁用 `dock`。默认 false。也可用 `CROK_DOCK`。 |
| `features.feedback` | `boolean` | `pin` | `user` | 启用或禁用 `feedback`。默认 true。也可用 `CROK_FEEDBACK_ENABLED`。 |
| `features.feedback_prompt` | `boolean` | `pin` | `user` | 在 TUI 一轮结束后询问单行反馈问题（`/good`、`/not-so-well`、`/dont-show-again`）。默认 true。也可用 `CROK_FEEDBACK_PROMPT`。 |
| `features.feedback_trace_card` | `boolean` | `pin` | `user` | 在 `/feedback` 之后显示追踪记录上传的同意提问。默认 false。也可用 `CROK_FEEDBACK_TRACE_CARD`。 |
| `features.file_acceleration` | `boolean` | `pin` | `user` | 当构建安装了文件加速器时，把本地会话的文件系统交给它。默认 false。也可用 `CROK_FILE_ACCELERATION`。 |
| `features.image_edit_model_override` | `string` | `yes` | `user` | image_edit 使用的 Imagine 模型 ID。 |
| `features.image_gen` | `boolean` | `pin` | `user` | 启用 image_gen / `/imagine`。 |
| `features.image_gen_model_override` | `string` | `yes` | `user` | image_gen 使用的 Imagine 模型 ID。为空则沿用远程配置的默认值。 |
| `features.lsp_tools` | `boolean` | `pin` | `user` | 启用或禁用 `lsp_tools`。默认 false。也可用 `CROK_LSP_TOOLS`。 |
| `features.managed_config` | `boolean` | `yes` | `user` | 从部署方获取 managed_config.toml 和 requirements.toml。 |
| `features.mcp_auto_restart` | `boolean` | `yes` | `user` | stdio MCP 服务器在传输失败后自动重启。也可用 CROK_MCP_AUTO_RESTART。 |
| `features.mcp_liveness_watchers` | `boolean` | `yes` | `user` | 轮询 MCP 传输并推送 server_status 更新。为 false 时是紧急关闭开关。 |
| `features.mcp_push_server_status` | `boolean` | `yes` | `user` | pager 订阅 MCP 的 server_status 推送。启动时进程环境变量 CROK_MCP_PUSH_SERVER_STATUS 优先。 |
| `features.mcp_recursive_config_watch` | `boolean` | `yes` | `user` | 监视 `<cwd>/` 和 `<cwd>/.grok/` 中项目 MCP 配置的编辑。这个名字不准确；监视是非递归的。 |
| `features.non_git_warning` | `boolean` | `yes` | `user` | 当 Crok 在 Git 仓库之外启动时显示阻塞式警告。 |
| `features.phone_use` | `boolean` | `pin` | `user` | `phone` 工具：查看并使用用户的 iPhone（通过 Mac 的 iPhone 镜像）或 Android 手机（通过 adb，缺失时下载一次）。默认 true。也可用 `CROK_PHONE_USE`。会话启动时读取。见[手机使用](29-phone-use.md)。 |
| `features.remember_mode` | `boolean` | `—` | `—` | 跨会话记住上一次的权限模式。只从用户的 `config.toml` 读取。 |
| `features.remote_fetch` | `boolean` | `pin` | `fleet` | 固定远程模型目录和资源的获取。两者都设置时，托管值优先于用户文件。 |
| `features.session_recap` | `boolean` | `pin` | `user` | 启用或禁用 `session_recap`。默认 true。也可用 `CROK_SESSION_RECAP`。 |
| `features.session_search` | `boolean` | `pin` | `user` | 启用或禁用 `session_search`。默认 true。也可用 `CROK_SESSION_SEARCH`。 |
| `features.subagent_model_inheritance` | `boolean` | `pin` | `user` | 当你可选的每个模型都是 xAI 模型时，隐藏子智能体的 `model` 参数，让子智能体继承父级的模型。默认 false。也可用 `CROK_SUBAGENT_MODEL_INHERITANCE`。会话启动时读取；更改后需要重启。 |
| `features.subagent_worktree_snapshot` | `boolean` | `pin` | `user` | 启用或禁用 `subagent_worktree_snapshot`。默认 false。也可用 `CROK_SUBAGENT_WORKTREE_SNAPSHOT`。 |
| `features.support_permission` | `boolean` | `yes` | `user` | 允许智能体在执行工具之前请求权限。 |
| `features.telemetry` | `boolean / session_metrics / off` | `pin` | `user` | 产品遥测模式。企业默认为 off。 |
| `features.terminal_theme` | `boolean` | `pin` | `user` | 在推出期间显示终端原生的 `terminal` 配色主题。默认 false。也可用 `CROK_TERMINAL_THEME`。 |
| `features.title_refresh` | `boolean` | `pin` | `user` | 会话早期的自动标题刷新。在 requirements 中固定它可以压过 CROK_TITLE_REFRESH。 |
| `features.turn_summary` | `boolean` | `pin` | `user` | 启用或禁用 `turn_summary`。默认 true。也可用 `CROK_TURN_SUMMARY`。 |
| `features.two_pass_compaction` | `boolean` | `pin` | `user` | 启用或禁用 `two_pass_compaction`。默认 true。也可用 `CROK_TWO_PASS_COMPACTION`。 |
| `features.video_gen` | `boolean` | `pin` | `user` | 启用视频工具 / `/imagine-video`。 |
| `features.voice_mode` | `boolean` | `pin` | `user` | 启用或禁用 `voice_mode`。默认 true。也可用 `CROK_VOICE_MODE`。 |
| `features.web_fetch` | `boolean` | `pin` | `user` | 启用或禁用 `web_fetch`。默认 false。也可用 `CROK_WEB_FETCH`。 |
| `features.write_file` | `boolean` | `pin` | `user` | 启用或禁用 `write_file`。默认 true。也可用 `CROK_WRITE_FILE`。 |
| `features.zdr_access_enabled` | `boolean` | `pin` | `user` | 当团队处于零数据保留（ZDR）状态时，宣告与 ZDR 不兼容的工具。也可用 `CROK_ZDR_ACCESS_ENABLED`。 |

### `feedback`

| 键 | 类型 / 取值 | Requirements | Managed | 详情 |
| --- | --- | --- | --- | --- |
| `feedback.user.command` | `string` | `yes` | `user` | 为反馈提交输出姓名和邮箱 JSON 的 shell 命令。 |
| `feedback.user.email` | `string[]` | `yes` | `user` | 反馈作者邮箱的来源（`git_email` 或字面值）。 |
| `feedback.user.name` | `string[]` | `yes` | `user` | 反馈作者姓名的来源（`os_user` 或字面值）。 |

### `file_acceleration`

| 键 | 类型 / 取值 | Requirements | Managed | 详情 |
| --- | --- | --- | --- | --- |
| `file_acceleration.routes` | `string` | `yes` | `user` | 不经解析、原样传给已安装文件加速器的路由覆盖；为空表示未设置。也可用 `CROK_FILE_ACCELERATION_ROUTES`。 |

### `goal`

| 键 | 类型 / 取值 | Requirements | Managed | 详情 |
| --- | --- | --- | --- | --- |
| `goal.enabled` | `boolean` | `yes` | `user` | 启用 `/goal`。 |

### `grok_com_config`

| 键 | 类型 / 取值 | Requirements | Managed | 详情 |
| --- | --- | --- | --- | --- |
| `grok_com_config` | `table` | `yes` | `user` | Grok.com 的 websocket 以及 OAuth/OIDC 设置。`[auth]` 是它的别名。 |
| `grok_com_config.auth_provider_command` | `string` | `yes` | `user` | 外部身份验证程序；其 stdout 即为令牌。设置了 `endpoints.models_base_url` 或 `models_list_url` 时，由该端点的列表决定提供哪些模型。也可用 CROK_AUTH_PROVIDER_COMMAND。 |
| `grok_com_config.auth_provider_label` | `string` | `yes` | `user` | 外部身份验证提供方的登录按钮标签。也可用 CROK_AUTH_PROVIDER_LABEL。 |
| `grok_com_config.auth_token_ttl` | `number` | `yes` | `user` | 对只返回裸令牌的提供方，令牌的有效期（秒）。也可用 CROK_AUTH_TOKEN_TTL。 |
| `grok_com_config.disable_api_key_auth` | `boolean` | `pin` | `user` | 拒绝 API 密钥身份验证，只允许部署的 IdP 登录。也可用 CROK_DISABLE_API_KEY_AUTH。 |
| `grok_com_config.force_login_team_uuid` | `string / string[]` | `pin` | `user` | 要求登录到此团队 UUID，或数组中的任意一个；空数组会拒绝一切（失败即关闭）。也可用 CROK_FORCE_LOGIN_TEAM_ID。 |
| `grok_com_config.grok_ws_origin` | `string` | `yes` | `user` | grok.com 的 websocket 来源。也可用 CROK_WS_ORIGIN。 |
| `grok_com_config.grok_ws_url` | `string` | `yes` | `user` | 中继 websocket URL。也可用 CROK_WS_URL。 |
| `grok_com_config.oauth2` | `table` | `yes` | `user` | 未设置企业 OIDC 时使用的 OAuth2 提供方。 |
| `grok_com_config.oauth2.client_id` | `string` | `yes` | `user` | OAuth2 客户端 ID。也可用 CROK_OAUTH2_CLIENT_ID。 |
| `grok_com_config.oauth2.issuer` | `string` | `yes` | `user` | OAuth2 签发者 URL。也可用 CROK_OAUTH2_ISSUER。 |
| `grok_com_config.oauth2.principal_id` | `string` | `yes` | `user` | 设置了 `principal_type` 时必需的主体 ID。也可用 CROK_OAUTH2_PRINCIPAL_ID。 |
| `grok_com_config.oauth2.principal_type` | `string` | `yes` | `user` | 令牌的主体类型，例如 Team。也可用 CROK_OAUTH2_PRINCIPAL_TYPE。 |
| `grok_com_config.oauth2.referrer` | `string` | `yes` | `user` | 用于 OAuth 用量归属的引荐来源。也可用 CROK_OAUTH2_REFERRER。 |
| `grok_com_config.oauth2.scopes` | `string[]` | `yes` | `user` | OAuth2 作用域。也可用 CROK_OAUTH2_SCOPES。 |
| `grok_com_config.oidc` | `table` | `yes` | `user` | 客户的 OIDC 身份提供方设置。 |
| `grok_com_config.oidc.audience` | `string` | `yes` | `user` | 可选的 OIDC audience。也可用 CROK_OIDC_AUDIENCE。 |
| `grok_com_config.oidc.client_id` | `string` | `yes` | `user` | OIDC 客户端 ID。也可用 CROK_OIDC_CLIENT_ID。 |
| `grok_com_config.oidc.issuer` | `string` | `yes` | `user` | OIDC 签发者 URL。也可用 CROK_OIDC_ISSUER。 |
| `grok_com_config.oidc.scopes` | `string[]` | `yes` | `user` | OIDC 作用域。也可用 CROK_OIDC_SCOPES。 |
| `grok_com_config.preferred_method` | `api_key / oidc` | `yes` | `user` | 把自动身份验证固定为某一种方式，不再回退。 |
| `grok_com_config.token_header` | `string` | `yes` | `user` | 携带 CLI 身份验证令牌的头名称；默认 `xai-grok-cli`。 |

### `harness`

| 键 | 类型 / 取值 | Requirements | Managed | 详情 |
| --- | --- | --- | --- | --- |
| `harness.wait_for_uploads` | `boolean` | `yes` | `user` | 在返回提示词响应之前，等待每轮结束时的追踪记录上传完成。默认关闭；一次性的无头运行则会在退出时，在强制的最短时限内（约 150 秒：解析窗口加一次上传尝试）把待处理的轮末上传排空，如果 `upload_flush_timeout_secs` 更大，则以它延长。 |
| `harness.disable_workspace_teleport` | `boolean` | `pin` | `user` | 逐轮工作区快照的紧急关闭开关。 |

### `hints`

| 键 | 类型 / 取值 | Requirements | Managed | 详情 |
| --- | --- | --- | --- | --- |
| `hints.fork_worktree_mode` | `ask / always / never` | `yes` | `user` | `/fork` 是否提供工作树选项。 |
| `hints.new_session_worktree_mode` | `ask / always / never` | `yes` | `user` | `/new` 是否提供工作树选项。 |

### `hooks`

| 键 | 类型 / 取值 | Requirements | Managed | 详情 |
| --- | --- | --- | --- | --- |
| `hooks.<event>` | `array of tables` | `yes` | `user` | 某个生命周期事件（例如 PreToolUse 或 Stop）的匹配器分组。见钩子。 |
| `hooks.<event>[].hooks[].command` | `string` | `yes` | `user` | 此钩子要运行的命令。`$VAR` 在加载时不会被展开。 |
| `hooks.<event>[].hooks[].type` | `command` | `yes` | `user` | 钩子处理程序的类型。支持命令钩子。 |
| `hooks.<event>[].matcher` | `string` | `yes` | `user` | 此钩子分组的工具名匹配器。 |

### `long_reasoning_reminder`

| 键 | 类型 / 取值 | Requirements | Managed | 详情 |
| --- | --- | --- | --- | --- |
| `long_reasoning_reminder.enabled` | `boolean` | `yes` | `user` | 在一次带有很长隐藏推理的模型调用之后，在轮次中途注入一条提醒，让它简短推理。默认 false。也可用 `CROK_LONG_REASONING_REMINDER`（一个布尔词，或与此表结构相同的 JSON 对象）。 |
| `long_reasoning_reminder.tokens` | `integer` | `yes` | `user` | 一次模型调用中被视为“很长”的推理 token 数。默认 1000，限制在 100–200000 之间。也可用 `CROK_LONG_REASONING_REMINDER` JSON 对象中的 `tokens`。 |
| `long_reasoning_reminder.delay` | `integer` | `yes` | `user` | 在那次长调用之后、提醒之前要等待的模型调用次数。默认 1，限制在 0–10 之间。也可用 `CROK_LONG_REASONING_REMINDER` JSON 对象中的 `delay`。 |

### `managed_mcps`

| 键 | 类型 / 取值 | Requirements | Managed | 详情 |
| --- | --- | --- | --- | --- |
| `managed_mcps.enabled` | `boolean` | `pin` | `user` | 启动时获取托管的 MCP 配置。也可用 CROK_MANAGED_MCPS_ENABLED。 |
| `managed_mcps.gateway_tools_enabled` | `boolean` | `yes` | `user` | 暴露托管的 MCP 网关工具。也可用 CROK_MANAGED_MCP_GATEWAY_TOOLS_ENABLED。 |

### `marketplace`

| 键 | 类型 / 取值 | Requirements | Managed | 详情 |
| --- | --- | --- | --- | --- |
| `marketplace.sources` | `array of tables` | `yes` | `user` | `[[marketplace.sources]]` 插件市场仓库。 |
| `marketplace.require_sha` | `boolean` | `yes` | `user` | 只收紧不放宽：远程插件的安装和更新必须固定到完整的提交 sha。也可用 `CROK_MARKETPLACE_REQUIRE_SHA`。这个键和环境变量都无法把这道关卡重新关掉。 |

### `mcp`

| 键 | 类型 / 取值 | Requirements | Managed | 详情 |
| --- | --- | --- | --- | --- |
| `mcp.max_output_bytes` | `number` | `yes` | `user` | 以字节为单位限制 MCP 工具输出的大小。项目文件可以设置它。 |

### `mcp_servers`

| 键 | 类型 / 取值 | Requirements | Managed | 详情 |
| --- | --- | --- | --- | --- |
| `mcp_servers.<name>.args` | `string[]` | `yes` | `user` | stdio 或 HTTP MCP 服务器上的 `[mcp_servers.<name>]` `args`。 |
| `mcp_servers.<name>.bearer_token_env_var` | `string` | `yes` | `user` | stdio 或 HTTP MCP 服务器上的 `[mcp_servers.<name>]` `bearer_token_env_var`。 |
| `mcp_servers.<name>.bearer_token_file` | `string` | `yes` | `user` | HTTP MCP 服务器上的 `[mcp_servers.<name>]` `bearer_token_file`：bearer 令牌的绝对路径或 `~/` 路径，每次请求都会重新读取。 |
| `mcp_servers.<name>.command` | `string` | `yes` | `user` | stdio 或 HTTP MCP 服务器上的 `[mcp_servers.<name>]` `command`。 |
| `mcp_servers.<name>.cwd` | `string` | `yes` | `user` | stdio 或 HTTP MCP 服务器上的 `[mcp_servers.<name>]` `cwd`。 |
| `mcp_servers.<name>.enabled` | `boolean` | `yes` | `user` | stdio 或 HTTP MCP 服务器上的 `[mcp_servers.<name>]` `enabled`。 |
| `mcp_servers.<name>.env` | `table` | `yes` | `user` | stdio 或 HTTP MCP 服务器上的 `[mcp_servers.<name>]` `env`。 |
| `mcp_servers.<name>.expose_image_base64` | `boolean` | `yes` | `user` | stdio 或 HTTP MCP 服务器上的 `[mcp_servers.<name>]` `expose_image_base64`。 |
| `mcp_servers.<name>.headers` | `table` | `yes` | `user` | stdio 或 HTTP MCP 服务器上的 `[mcp_servers.<name>]` `headers`。 |
| `mcp_servers.<name>.oauth` | `table` | `yes` | `user` | stdio 或 HTTP MCP 服务器上的 `[mcp_servers.<name>]` `oauth`。 |
| `mcp_servers.<name>.oauth_client_id` | `string` | `yes` | `user` | stdio 或 HTTP MCP 服务器上的 `[mcp_servers.<name>]` `oauth_client_id`。 |
| `mcp_servers.<name>.oauth_client_secret_env_var` | `string` | `yes` | `user` | stdio 或 HTTP MCP 服务器上的 `[mcp_servers.<name>]` `oauth_client_secret_env_var`。 |
| `mcp_servers.<name>.oauth_scopes` | `string[]` | `yes` | `user` | stdio 或 HTTP MCP 服务器上的 `[mcp_servers.<name>]` `oauth_scopes`。 |
| `mcp_servers.<name>.setup` | `table` | `yes` | `user` | stdio 或 HTTP MCP 服务器上的 `[mcp_servers.<name>]` `setup`。 |
| `mcp_servers.<name>.startup_timeout_sec` | `number` | `yes` | `user` | stdio 或 HTTP MCP 服务器上的 `[mcp_servers.<name>]` `startup_timeout_sec`。 |
| `mcp_servers.<name>.tool_timeout_sec` | `number` | `yes` | `user` | stdio 或 HTTP MCP 服务器上的 `[mcp_servers.<name>]` `tool_timeout_sec`。 |
| `mcp_servers.<name>.tool_timeouts` | `table` | `yes` | `user` | stdio 或 HTTP MCP 服务器上的 `[mcp_servers.<name>]` `tool_timeouts`。 |
| `mcp_servers.<name>.type` | `string` | `yes` | `user` | stdio 或 HTTP MCP 服务器上的 `[mcp_servers.<name>]` `type`。 |
| `mcp_servers.<name>.url` | `string` | `yes` | `user` | stdio 或 HTTP MCP 服务器上的 `[mcp_servers.<name>]` `url`。 |

### `memory`

| 键 | 类型 / 取值 | Requirements | Managed | 详情 |
| --- | --- | --- | --- | --- |
| `memory.enabled` | `boolean` | `pin` | `user` | 旧版记忆开关。也可用 `CROK_MEMORY`；当 v2 开关启用时被取代。 |
| `memory_v2.enabled` | `boolean` | `pin` | `user` | memory-v2 的主开关。为 true 时，v2 优先于旧版的 `memory.enabled`。为 false 或缺失时，按正常方式解析旧版的启用状态。默认：`false`。 |
| `memory_v2.rollout` | `"off"`, `"record_only"`, `"shadow"`, `"active"` | — | `user` | 针对新 v2 会话的高级分阶段发布控制。默认：启用 v2 之后为 `"active"`。大多数用户应当保持不设置。 |
| `memory_v2.capture_status_enabled` | `boolean` | — | `user` | 在界面中显示 memory-v2 捕获生命周期的消息，用于调试。成功的捕获可以展开，并包含生成的内容以及指向已提交观察文件的链接。遥测和调试日志始终会记录。默认：`false`。 |
| `memory_v2.capture_enabled` | `boolean` | — | `user` | 启用 memory-v2 的提取和观察捕获。默认：`true`。 |
| `memory_v2.automatic_dream_enabled` | `boolean` | — | `user` | 启用由事件驱动的 memory-v2 Dream。默认：`true`。 |
| `memory_v2.manual_dream_enabled` | `boolean` | — | `user` | 启用显式请求的 memory-v2 Dream。默认：`true`。 |
| `memory_v2.batch_dream_enabled` | `boolean` | — | `user` | 把活动的 memory-v2 Dream 作为批量 Dream 运行，借助完整的主题目录分批把笔记并入主题；本地的值优先于远程的 `memory_v2.batch_dream_enabled`，否则默认为 `false`。 |
| `memory_v2.batch_dream_max_run_secs` | `number` | — | `user` | 以秒为单位限制一次批量 Dream 运行的时长，默认 `1800`，限制在 `60`–`3600` 之间；未完成的笔记留在收件箱中。本地的值优先于远程的 `memory_v2.batch_dream_max_run_secs`。 |
| `memory_v2.batch_dream_max_calls_per_batch` | `number` | — | `user` | 限制批量 Dream 每个批次的模型调用次数，默认 `6`，限制在 `2`–`16` 之间。本地的值优先于远程的 `memory_v2.batch_dream_max_calls_per_batch`。 |
| `memory_v2.batch_dream_max_batch_note_bytes` | `number` | — | `user` | 限制批量 Dream 一个批次中的笔记字节数，默认 `98304`，限制在 `16384`–`262144` 之间。本地的值优先于远程的 `memory_v2.batch_dream_max_batch_note_bytes`。 |
| `memory_v2.compact_index_enabled` | `boolean` | — | `user` | 向系统提示词注入仅含标题的记忆索引（没有主题描述，也没有待处理的观察），以便在 8 KiB 的预算内容纳更多主题；带标题的条目按智能体读取每个主题的频率排序，磁盘上的 `MEMORY.md` 也以同样方式渲染。本地的值优先于远程的 `memory_v2.compact_index_enabled`。默认：`false`。 |
| `memory_v2.file_writes_enabled` | `boolean` | — | `user` | 启用所有 memory-v2 的文件变更；为 `false` 时会在创建脚手架之前就拒绝（失败即关闭）。默认：`true`。 |
| `memory_v2.archived_retention_days` | `number` | — | `user` | 把已归档的 memory-v2 观察文件保留这么多天。默认：`30`。 |
| `memory_v2.job_retention_days` | `number` | — | `user` | 把已终结的 memory-v2 捕获任务元数据保留这么多天。默认：`14`。 |

### `model`

| 键 | 类型 / 取值 | Requirements | Managed | 详情 |
| --- | --- | --- | --- | --- |
| `model.<id>` | `table` | `yes` | `user` | 按模型的覆盖或 BYOK 定义。优先使用 `env_key`，而不是内联的 `api_key`。 |
| `model.<id>.agent_type` | `string` | `yes` | `user` | 与此模型关联的智能体定义类型。 |
| `model.<id>.api_backend` | `chat_completions / responses / messages` | `yes` | `user` | 此模型的通信协议。 |
| `model.<id>.api_base_url` | `string` | `yes` | `user` | 与 XAI_API_KEY 解析一起使用的备用 API 基础地址。 |
| `model.<id>.api_key` | `string` | `yes` | `user` | 内联的 API 密钥。优先使用 `env_key`。不应把它放进共享仓库，因为它是机密。 |
| `model.<id>.auth_provider` | `string` | `yes` | `user` | 为此模型签发 bearer 令牌的 `[auth_provider.<name>]` 助手的名称。 |
| `model.<id>.auto_compact_threshold_percent` | `integer` | `yes` | `user` | 按模型的自动压缩阈值（0-100）。 |
| `model.<id>.base_url` | `string` | `yes` | `user` | 提供方端点的基础 URL。 |
| `model.<id>.compaction_at_tokens` | `number / table` | `yes` | `user` | 触发此模型压缩的 token 阈值。 |
| `model.<id>.compactions_remaining` | `string / table` | `yes` | `user` | 压缩后剩余的上下文如何发送。别名 `send_compactions_remaining`。 |
| `model.<id>.context_window` | `number` | `yes` | `user` | 上下文窗口的 token 数；决定自动压缩的时机。 |
| `model.<id>.description` | `string` | `yes` | `user` | 在选择器中显示的可选描述。 |
| `model.<id>.env_http_headers` | `map<string,string>` | `yes` | `user` | 在已设置时由环境变量填充的 HTTP 头。 |
| `model.<id>.env_key` | `string / string[]` | `yes` | `user` | 保存提供方 API 密钥的环境变量名称。 |
| `model.<id>.extra_headers` | `map<string,string>` | `yes` | `user` | 此模型每个请求的头。 |
| `model.<id>.hidden` | `boolean` | `yes` | `user` | 在选择器中隐藏此模型。仍可通过 `-m` 使用。 |
| `model.<id>.inference_idle_timeout_secs` | `number` | `yes` | `user` | 此模型流式推理的空闲超时。 |
| `model.<id>.max_completion_tokens` | `number` | `yes` | `user` | 按模型的最大补全 token 数。 |
| `model.<id>.max_request_bytes` | `number` | `yes` | `user` | 提供方对请求体的上限，内联图像会被逐出以保持在此上限之内。未设置则继承 `[model_providers.<id>]` 的值，然后是 `api_backend` 的默认值：`messages` 为 30 MB，其他为 50 MiB。 |
| `model.<id>.max_retries` | `number` | `yes` | `user` | 此模型的推理重试次数。 |
| `model.<id>.model` | `string` | `yes` | `user` | 发送给 API 的模型 ID。 |
| `model.<id>.model_family` | `string` | `yes` | `user` | 用于压缩和能力分组的系列 ID。 |
| `model.<id>.model_provider` | `string` | `yes` | `user` | 此模型所用、具名的 `[model_providers.<name>]` 提供方 ID。 |
| `model.<id>.mtls_cert_dir` | `string` | `yes` | `user` | 包含模型端点 mTLS 身份的目录，文件为 `client.crt` 和 `client.key`，或 `tls.crt` 和 `tls.key`；除非同一个模型恰好有一个 HTTPS `base_url` 且没有 `api_base_url`，否则配置会被拒绝，并且请求不会跟随重定向。 |
| `model.<id>.name` | `string` | `yes` | `user` | 在模型选择器中显示的标签。 |
| `model.<id>.notice` | `table` (`severity` = `info / warning / critical`, `text`, `label`) | `yes` | `user` | 选中此模型时显示在提示框上方的消息，对该模型把 `text` 留空即可清除。 |
| `model.<id>.query_params` | `map<string,string>` | `yes` | `user` | 此模型请求上的额外查询参数。 |
| `model.<id>.rate_limit_retry_threshold` | `number` | `yes` | `user` | 受速率限制的请求的总尝试次数上限，受解析后的 `max_retries` 限制；配置之后，它会禁用单独的子智能体 429 等待循环。 |
| `model.<id>.reasoning_effort` | `string` | `yes` | `user` | 已弃用的按模型强度；请优先使用 `reasoning_efforts`。 |
| `model.<id>.reasoning_efforts` | `array of tables` | `yes` | `user` | 此模型允许的推理强度取值。省略时，菜单取自端点的 `/v1/models` 行（`reasoning_efforts`，若它不存在则取 `capabilities.reasoning_effort`）。 |
| `model.<id>.reasoning_summary` | `none / auto / concise / detailed` | `yes` | `user` | 此模型的 Responses API `reasoning.summary`；默认 `concise`。`none` 会为拒绝该字段的端点（例如 AWS Bedrock Mantle）省略它。 |
| `model.<id>.show_model_fingerprint` | `boolean` | `yes` | `user` | 当存在时，在界面中显示提供方的模型指纹。 |
| `model.<id>.stream_tool_calls` | `boolean` | `yes` | `user` | 按模型的工具调用流式请求形式。 |
| `model.<id>.subagent_rate_limit_max_attempts` | `number` | `yes` | `user` | 未设置 `rate_limit_retry_threshold` 时，子智能体 429 等待循环的最大尝试次数；默认 8，最大 32，`0` 禁用该等待循环。 |
| `model.<id>.supported_in_api` | `boolean` | `yes` | `user` | 此目录条目是否作为公开 API 模型提供。 |
| `model.<id>.supports_backend_search` | `boolean` | `yes` | `user` | 端点是否支持 Grok 托管的服务端搜索工具。 |
| `model.<id>.supports_reasoning_effort` | `boolean` | `yes` | `user` | 已弃用；请优先使用 `reasoning_efforts`。显式的 `false` 会让该模型不进入它本来会从端点或同一模型的目录条目继承的任何菜单。 |
| `model.<id>.system_prompt_label` | `string` | `yes` | `user` | 按模型的系统提示词身份标签。 |
| `model.<id>.temperature` | `number` | `yes` | `user` | 按模型的采样温度。 |
| `model.<id>.top_p` | `number` | `yes` | `user` | 按模型的 top_p。 |
| `model.<id>.use_concise` | `boolean` | `yes` | `user` | 为此模型使用简洁的工具描述包。 |

### `model_providers`

| 键 | 类型 / 取值 | Requirements | Managed | 详情 |
| --- | --- | --- | --- | --- |
| `model_providers.<name>` | `table` | `yes` | `user` | 具名的自定义模型提供方定义。 |

### `models`

| 键 | 类型 / 取值 | Requirements | Managed | 详情 |
| --- | --- | --- | --- | --- |
| `models.agent_type` | `string` | `yes` | `user` | 没有按模型覆盖的模型所用的后备 agent_type。 |
| `models.allowed_models` | `string[]` | `pin` | `user` | 模型选择器、默认模型和 `-m` 的 glob 允许列表；在设置了 `auth_provider_command` 和自定义模型端点时，在 `requirements.toml` 之外会被忽略。为空表示没有限制。 |
| `models.default` | `string` | `pin` | `user` | 新会话使用的模型。也可用 `CROK_DEFAULT_MODEL`、`--model`、`-m`。 |
| `models.default_reasoning_effort` | `string` | `yes` | `user` | 当默认模型支持时，它的默认推理强度。 |
| `models.disabled_models` | `string[]` | `yes` | `user` | 从目录中移除这些模型 ID。优先于 `hidden_models`。 |
| `models.extra_headers` | `map<string,string>` | `yes` | `user` | 应用于每个模型的请求头；按模型的键优先。 |
| `models.hidden_models` | `string[]` | `yes` | `user` | 在选择器中隐藏这些模型 ID；`-m` 仍然可以选中它们。 |
| `models.image_description` | `string` | `yes` | `user` | 用于转写用户提供的图像的视觉模型。 |
| `models.inference_idle_timeout_secs` | `number` | `yes` | `user` | 当模型未设置时，流式推理的全局空闲超时。 |
| `models.max_completion_tokens` | `number` | `yes` | `user` | 当模型未设置时，全局的最大补全 token 默认值。 |
| `models.max_retries` | `number` | `yes` | `user` | 当模型未设置时，全局的推理重试默认值。 |
| `models.prompt_suggestion` | `string` | `yes` | `user` | 为下一条提示词的灰色提示文字固定使用的模型。未设置则依次回退到远程设置，然后是会话的模型。 |
| `models.rate_limit_retry_threshold` | `number` | `yes` | `user` | 当模型未设置时，受速率限制的请求的全局总尝试次数上限，受解析后的 `max_retries` 限制；配置之后，它会禁用单独的子智能体 429 等待循环。 |
| `models.session_summary` | `string` | `yes` | `user` | 为兼容而接受。会话标题使用会话当前的模型。 |
| `models.stream_tool_calls` | `boolean` | `yes` | `user` | 全局的工具调用流式请求形式；有些 BYOK 端点需要设为 false。 |
| `models.subagent_rate_limit_max_attempts` | `number` | `yes` | `user` | 未设置 `rate_limit_retry_threshold` 时，子智能体 429 等待循环尝试次数的全局默认值；默认 8，最大 32，`0` 禁用该等待循环。 |
| `models.temperature` | `number` | `yes` | `user` | 当模型未设置时，全局的采样温度默认值。 |
| `models.top_p` | `number` | `yes` | `user` | 当模型未设置时，全局的 top_p 默认值。 |
| `models.web_search` | `string` | `pin` | `user` | 客户端 `web_search` 工具使用的模型。也可用 `CROK_WEB_SEARCH_MODEL`。 |

### `path_not_found_hints`

| 键 | 类型 / 取值 | Requirements | Managed | 详情 |
| --- | --- | --- | --- | --- |
| `path_not_found_hints` | `boolean` | `yes` | `user` | 为“路径未找到”的错误补充 CWD 提醒和相似名称的建议。 |

### `paths`

| 键 | 类型 / 取值 | Requirements | Managed | 详情 |
| --- | --- | --- | --- | --- |
| `paths.extra_rule_dirs` | `string[]` | `yes` | `user` | 更多规则目录（绝对路径或 `~/…`；每个目录包含 `*.md`），在主目录规则之后加载。 |
| `paths.extra_skill_dirs` | `string[]` | `yes` | `user` | 记录 `/import-claude` 的技能目录，技能注入会忽略它们，转而采用 `[skills] paths`。 |

### `permission`

| 键 | 类型 / 取值 | Requirements | Managed | 详情 |
| --- | --- | --- | --- | --- |
| `permission.allow` | `string[]` | `yes` | `user` | 紧凑的允许规则，例如 `Bash(git *)`。拒绝优先于询问，询问优先于允许。项目文件可以设置它。 |
| `permission.ask` | `string[]` | `yes` | `user` | 紧凑的询问规则。项目文件可以设置它。 |
| `permission.deny` | `string[]` | `yes` | `user` | 紧凑的拒绝规则。项目文件可以设置它。 |
| `permission.rules` | `array of tables` | `yes` | `user` | 详细的操作/工具/模式对象规则。项目文件可以设置它。 |

### `plugins`

| 键 | 类型 / 取值 | Requirements | Managed | 详情 |
| --- | --- | --- | --- | --- |
| `plugins.disabled` | `string[]` | `yes` | `user` | 要发现但不加载的插件 ID。项目文件可以设置它。 |
| `plugins.enabled` | `string[]` | `yes` | `user` | 要启用的插件 ID；默认关闭的项目插件需要它。 |
| `plugins.paths` | `string[]` | `yes` | `user` | 额外的插件目录。当文件夹受信任时，项目文件可以设置它。 |

### `privacy`

| 键 | 类型 / 取值 | Requirements | Managed | 详情 |
| --- | --- | --- | --- | --- |
| `privacy.privacy_banner_acked` | `string` | `—` | `—` | 本地隐私横幅被关闭时的 RFC 3339 UTC 时间戳。pager 只读取用户的 `config.toml`。 |

### `relay`

| 键 | 类型 / 取值 | Requirements | Managed | 详情 |
| --- | --- | --- | --- | --- |
| `relay.enabled` | `boolean` | `yes` | `user` | 启用会话中继同步。 |

### `remote`

| 键 | 类型 / 取值 | Requirements | Managed | 详情 |
| --- | --- | --- | --- | --- |
| `remote.enabled` | `boolean` | `no` | `user` | 在这台电脑登录[远程控制](30-remote-control.md)期间，镜像它的会话，并接收来自手机和网页的提示词。默认 true。也可用 `CROK_REMOTE_CONTROL`。运行中的会话每隔几秒检查一次。 |
| `remote.url` | `string` | `no` | `user` | 你自己的远程控制中继（Convex 部署 URL，`https://<name>.convex.cloud`），取代 crok 内置的那个。默认未设置。也可用 `CROK_REMOTE_URL`。 |

### `sandbox`

| 键 | 类型 / 取值 | Requirements | Managed | 详情 |
| --- | --- | --- | --- | --- |
| `sandbox.auto_allow_bash` | `boolean` | `pin` | `user` | 沙盒配置处于活动状态时，跳过 bash 权限提示。也可用 CROK_SANDBOX_AUTO_ALLOW_BASH。 |
| `sandbox.profile` | `off / workspace / read-only / strict / string` | `pin` | `user` | 文件系统沙盒配置。也可用 `--sandbox` 和 CROK_SANDBOX。 |

### `session`

| 键 | 类型 / 取值 | Requirements | Managed | 详情 |
| --- | --- | --- | --- | --- |
| `session.auto_compact_threshold_percent` | `integer` | `yes` | `user` | 上下文用量达到这个百分比（0–100）时自动压缩。 |
| `session.load_envrc` | `boolean` | `yes` | `user` | 把 `.envrc` 中的变量注入 bash。 |

### `shell_environment_policy`

| 键 | 类型 / 取值 | Requirements | Managed | 详情 |
| --- | --- | --- | --- | --- |
| `shell_environment_policy.exclude` | `string[]` | `yes` | `user` | 要从 bash 中去掉的环境变量名。在覆盖层白名单中。 |
| `shell_environment_policy.ignore_default_excludes` | `boolean` | `yes` | `user` | 跳过内置的环境变量拒绝列表。在覆盖层白名单中。 |
| `shell_environment_policy.include_only` | `string[]` | `yes` | `user` | 设置后，bash 只继承这些环境变量名。在覆盖层白名单中。 |
| `shell_environment_policy.inherit` | `string` | `yes` | `user` | bash 继承父进程的哪些环境变量名。在覆盖层白名单中；无法注入值。 |
| `shell_environment_policy.set` | `map<string,string>` | `yes` | `user` | 向 bash 注入环境变量的值。不在覆盖层白名单中。 |

### `skills`

| 键 | 类型 / 取值 | Requirements | Managed | 详情 |
| --- | --- | --- | --- | --- |
| `skills.disabled` | `string[]` | `yes` | `user` | 要发现但不激活的技能名称。 |
| `skills.paths` | `string[]` | `yes` | `user` | 额外的技能目录。 |

### `storage`

| 键 | 类型 / 取值 | Requirements | Managed | 详情 |
| --- | --- | --- | --- | --- |
| `storage.cleanup_ttl_days` | `integer` | `yes` | `user` | 会话可以空闲多少天，之后它的文件夹会被删除；比这更旧的媒体和终端日志会从活动会话中清理掉；未设置或为 `0` 则禁用清理。 |

### `subagents`

| 键 | 类型 / 取值 | Requirements | Managed | 详情 |
| --- | --- | --- | --- | --- |
| `subagents.enabled` | `boolean` | `pin` | `user` | 子智能体 / 任务工具的总开关，即使设置了其他 `subagents.*` 键，默认也是 true。也可用 CROK_SUBAGENTS 或 `--no-subagents`。 |
| `subagents.limit_behavior` | `queue / fail` | `yes` | `user` | 达到并发子智能体上限时的处理方式。 |
| `subagents.max_concurrent` | `integer` | `yes` | `user` | 最大并发子智能体数。 |
| `subagents.max_depth` | `integer` | `yes` | `user` | 子智能体嵌套的最大深度（限制为 ≥1）。 |
| `subagents.models.<name>` | `string` | `yes` | `user` | 按子智能体覆盖的模型 ID。 |
| `subagents.toggle.<name>` | `boolean` | `yes` | `user` | 启用或禁用某个子智能体类型。省略的智能体默认启用。 |

### `telemetry`

| 键 | 类型 / 取值 | Requirements | Managed | 详情 |
| --- | --- | --- | --- | --- |
| `telemetry.otel_enabled` | `boolean` | `pin` | `user` | 外部 OTEL 的总开关。也可用 CROK_EXTERNAL_OTEL。 |
| `telemetry.otel_metrics_exporter` | `otlp / console / none` | `pin` | `user` | 外部 OTEL 指标导出器。也可用 OTEL_METRICS_EXPORTER。 |
| `telemetry.otel_logs_exporter` | `otlp / console / none` | `pin` | `user` | 外部 OTEL 日志导出器。也可用 OTEL_LOGS_EXPORTER。 |
| `telemetry.otel_endpoint` | `string` | `pin` | `user` | 外部 OTLP 的基础端点。也可用 OTEL_EXPORTER_OTLP_ENDPOINT。固定它会剥离开发者的环境变量，以及未列出的用户/托管文件中的同级项（列出的除外）。 |
| `telemetry.otel_logs_endpoint` | `string` | `pin` | `user` | 日志信号的 OTLP 端点（原样使用）。也可用 OTEL_EXPORTER_OTLP_LOGS_ENDPOINT。 |
| `telemetry.otel_metrics_endpoint` | `string` | `pin` | `user` | 指标信号的 OTLP 端点（原样使用）。也可用 OTEL_EXPORTER_OTLP_METRICS_ENDPOINT。 |
| `telemetry.otel_protocol` | `http/protobuf / grpc` | `pin` | `user` | 外部 OTLP 的传输方式。也可用 OTEL_EXPORTER_OTLP_PROTOCOL。固定它会剥离各信号的协议环境变量，以及未列出的文件同级项（列出的除外）。 |
| `telemetry.otel_logs_protocol` | `http/protobuf / grpc` | `pin` | `user` | 日志信号的 OTLP 协议。也可用 OTEL_EXPORTER_OTLP_LOGS_PROTOCOL。 |
| `telemetry.otel_metrics_protocol` | `http/protobuf / grpc` | `pin` | `user` | 指标信号的 OTLP 协议。也可用 OTEL_EXPORTER_OTLP_METRICS_PROTOCOL。 |
| `telemetry.otel_timeout` | `number` | `pin` | `user` | 导出超时，单位为毫秒。也可用 OTEL_EXPORTER_OTLP_TIMEOUT。 |
| `telemetry.otel_metric_export_interval` | `number` | `pin` | `user` | 指标导出间隔，单位为毫秒。也可用 OTEL_METRIC_EXPORT_INTERVAL。 |
| `telemetry.otel_certificate` | `string` | `pin` | `user` | 收集器额外 CA 证书的 PEM 路径。也可用 OTEL_EXPORTER_OTLP_CERTIFICATE。固定 CA **不会**剥离端点。 |
| `telemetry.otel_logs_certificate` | `string` | `pin` | `user` | 日志信号的 CA PEM 路径。也可用 OTEL_EXPORTER_OTLP_LOGS_CERTIFICATE。 |
| `telemetry.otel_metrics_certificate` | `string` | `pin` | `user` | 指标信号的 CA PEM 路径。也可用 OTEL_EXPORTER_OTLP_METRICS_CERTIFICATE。 |
| `telemetry.otel_client_certificate` | `string` | `pin` | `user` | mTLS 客户端证书的 PEM 路径。也可用 OTEL_EXPORTER_OTLP_CLIENT_CERTIFICATE。固定它会剥离凭据副本、开发者的端点以及未列出的文件同级项。 |
| `telemetry.otel_client_key` | `string` | `pin` | `user` | mTLS 客户端密钥的 PEM 路径。令牌绝不保存在这个文件中。也可用 OTEL_EXPORTER_OTLP_CLIENT_KEY。 |
| `telemetry.otel_logs_client_certificate` | `string` | `pin` | `user` | 日志信号的 mTLS 客户端证书 PEM 路径。也可用 OTEL_EXPORTER_OTLP_LOGS_CLIENT_CERTIFICATE。 |
| `telemetry.otel_logs_client_key` | `string` | `pin` | `user` | 日志信号的 mTLS 客户端密钥 PEM 路径。也可用 OTEL_EXPORTER_OTLP_LOGS_CLIENT_KEY。 |
| `telemetry.otel_metrics_client_certificate` | `string` | `pin` | `user` | 指标信号的 mTLS 客户端证书 PEM 路径。也可用 OTEL_EXPORTER_OTLP_METRICS_CLIENT_CERTIFICATE。 |
| `telemetry.otel_metrics_client_key` | `string` | `pin` | `user` | 指标信号的 mTLS 客户端密钥 PEM 路径。也可用 OTEL_EXPORTER_OTLP_METRICS_CLIENT_KEY。 |
| `telemetry.otel_metrics_include_session_id` | `boolean` | `pin` | `user` | 把 session.id 附加到指标上。也可用 OTEL_METRICS_INCLUDE_SESSION_ID。 |
| `telemetry.otel_log_user_prompts` | `boolean` | `pin` | `user` | grok_code.user_prompt 上提示词文本的内容开关。也可用 OTEL_LOG_USER_PROMPTS。固定任何一个内容开关而不列出它的同级项时，被省略的同级项默认关闭。 |
| `telemetry.otel_log_tool_details` | `boolean` | `pin` | `user` | 工具参数预览、路径和原样名称的元数据开关。建议为 SIEM 关联开启。也可用 OTEL_LOG_TOOL_DETAILS。不包含完整正文。 |
| `telemetry.otel_log_assistant_responses` | `boolean` | `pin` | `user` | grok_code.assistant_response 文本的内容开关。未设置时跟随 otel_log_user_prompts，除非在 requirements 中固定了某个同级开关。仅通过环境变量设置的 OTEL_LOG_USER_PROMPTS=1，必须把它设为 0（或把它固定为 false），才能得到只含提示词的流。也可用 OTEL_LOG_ASSISTANT_RESPONSES。 |
| `telemetry.otel_log_tool_content` | `boolean` | `pin` | `user` | tool_input、tool_output、full_command 和 error_message 的正文开关。独立于详情开关；默认关闭。只开启内容开关会失去原样的 MCP 名称和路径。也可用 OTEL_LOG_TOOL_CONTENT。 |
| `telemetry.trace_upload` | `boolean` | `pin` | `user` | 上传会话追踪记录。requirements 的固定项优先于用户配置。 |

### `tools`

| 键 | 类型 / 取值 | Requirements | Managed | 详情 |
| --- | --- | --- | --- | --- |
| `tools.disable_zdr_incompatible_tools` | `boolean` | `yes` | `user` | 在 ZDR 之下限制需要 xAI 托管输出的工具。也可用 CROK_DISABLE_ZDR_INCOMPATIBLE_TOOLS。 |
| `tools.media_gen.max_parallel_image_gen_calls` | `integer` | `yes` | `user` | 限制一个模型步骤中并行的 image_gen/image_edit 调用数。也可用 CROK_MAX_PARALLEL_IMAGE_GEN_CALLS。 |
| `tools.media_gen.max_parallel_video_gen_calls` | `integer` | `yes` | `user` | 限制一个模型步骤中并行的 video_gen 调用数。也可用 CROK_MAX_PARALLEL_VIDEO_GEN_CALLS。 |
| `tools.respect_gitignore` | `boolean` | `pin` | `user` | 为 true 时，搜索和读取工具会跳过被 gitignore 的文件。也可用 CROK_RESPECT_GITIGNORE。 |
| `tools.zdr_video_output_s3` | `table` | `yes` | `user` | 用于 ZDR 视频输出的团队 S3 存储桶。见 ZDR 视频存储。 |

### `toolset`

| 键 | 类型 / 取值 | Requirements | Managed | 详情 |
| --- | --- | --- | --- | --- |
| `toolset.ask_user_question.timeout_secs` | `number` | `yes` | `user` | ask_user_question 工具的超时。 |
| `toolset.bash.auto_background_on_timeout` | `boolean` | `yes` | `user` | 前台超时触发时，把命令转入后台。 |
| `toolset.bash.login_shell_capture` | `boolean` | `yes` | `user` | 为 bash 捕获用户登录 shell 的环境。在覆盖层白名单中。 |
| `toolset.bash.max_timeout_secs` | `number` | `yes` | `user` | 对模型请求的前台超时的上限。 |
| `toolset.bash.output_byte_limit` | `number` | `yes` | `user` | 捕获的 bash 输出的最大字节数。 |
| `toolset.bash.timeout_secs` | `number` | `yes` | `user` | 前台 bash 命令的超时，单位为秒。 |
| `toolset.browser.allowed_domains` | `string[]` | `yes` | `user` | 浏览器工具的 `navigate` 可以打开的主机，包括其子域名。未设置则允许所有主机。 |
| `toolset.browser.blocked_domains` | `string[]` | `yes` | `user` | `navigate` 拒绝的主机，包括其子域名。 |
| `toolset.browser.executable` | `string` | `yes` | `user` | 要运行的基于 Chromium 的浏览器。默认：找到的第一个 Chrome、Chromium、Edge 或 Brave。 |
| `toolset.browser.file_upload` | `boolean` | `yes` | `user` | 提供 `file_upload`，用于会话工作目录内的文件。默认 true。 |
| `toolset.browser.headless` | `boolean` | `yes` | `user` | 不带窗口运行浏览器（仅限 `profile = "crok"`）。默认 false。 |
| `toolset.browser.javascript` | `boolean` | `yes` | `user` | 提供 `javascript_exec`；每个脚本都单独批准。默认 true。 |
| `toolset.browser.profile` | `string` | `yes` | `user` | `"user"`：你自己浏览器的一个窗口，使用你上次用过的配置文件，已登录你的账号（请在 `chrome://inspect/#remote-debugging` 开启一次远程调试；Chrome 会询问是否允许每个会话）。`"crok"`：使用 Crok 自己配置文件的浏览器。默认 `"user"`。 |
| `toolset.browser.profile_dir` | `string` | `yes` | `user` | 绝对路径。在 `profile = "crok"` 时，是浏览器的配置文件（默认 `$CROK_HOME/browser/profile`）；在 `"user"` 时，是你的浏览器的用户数据文件夹（当它不在常见位置时）。 |
| `toolset.file_toolset` | `standard / hashline` | `yes` | `user` | 文件编辑工具的方案。 |
| `toolset.web_fetch.allowed_domains` | `string[]` | `yes` | `user` | web_fetch 的域名允许列表覆盖。 |
| `toolset.web_fetch.proxy_endpoint` | `string` | `yes` | `user` | web_fetch 的出口代理 URL。也可用 CROK_WEB_FETCH_PROXY。 |
| `toolset.web_search.allowed_domains` | `string[]` | `yes` | `user` | 客户端 web_search 的域名允许列表。在覆盖层白名单中。 |
| `toolset.web_search.excluded_domains` | `string[]` | `yes` | `user` | 客户端 web_search 的域名拒绝列表。在覆盖层白名单中。 |

### `ui`

| 键 | 类型 / 取值 | Requirements | Managed | 详情 |
| --- | --- | --- | --- | --- |
| `ui.approval_mode` | `string` | `yes` | `user` | 已弃用；请使用 `ui.permission_mode`。 |
| `ui.auto_dark_theme` | `string` | `yes` | `user` | 当 `theme = auto` 时终端显示的主题。 |
| `ui.auto_light_theme` | `string` | `yes` | `user` | 未使用：当 `theme = auto` 时终端始终是深色。 |
| `ui.cancel_subagents_on_turn_cancel` | `ask / always_stop / always_continue` | `yes` | `user` | 取消父级的一轮时，如何处理正在运行的子智能体。 |
| `ui.collapsed_edit_blocks` | `boolean` | `yes` | `user` | 把编辑显示为一行的 +N/-M 摘要。也可用 CROK_COLLAPSED_EDIT_BLOCKS。 |
| `ui.combine_queued_prompts` | `boolean` | `yes` | `user` | 把连续的普通后续消息合并为一轮。 |
| `ui.compact_mode` | `boolean` | `yes` | `user` | 更紧凑的消息内边距。也可用 `/compact-mode`。 |
| `ui.confirm_before_rewind` | `boolean` | `yes` | `user` | 在回退对话历史之前询问。 |
| `ui.dashboard_preview` | `boolean` | `yes` | `user` | 仪表盘的预览和回复面板默认显示（`/settings` 中的外观）。 |
| `ui.contextual_hints.image_input` | `boolean` | `yes` | `user` | 当模型接受图像时，提示可以从剪贴板粘贴图像。 |
| `ui.contextual_hints.plan_mode` | `boolean` | `yes` | `user` | 对规划类的提示词建议使用计划模式（Shift+Tab）。 |
| `ui.contextual_hints.send_now` | `boolean` | `yes` | `user` | 在轮次中途排入后续消息之后，在空提示框上按 Enter 会立即发送。 |
| `ui.contextual_hints.small_screen` | `boolean` | `yes` | `user` | 在较矮的终端上建议使用 `/compact-mode`。 |
| `ui.contextual_hints.ssh_wrap` | `boolean` | `yes` | `user` | 当 SSH 没有剪贴板出口时，推荐使用 `crok wrap`。 |
| `ui.contextual_hints.undo` | `boolean` | `yes` | `user` | 提示可用 Ctrl+Z 恢复被清除的提示词草稿。 |
| `ui.contextual_hints.word_select` | `boolean` | `yes` | `user` | 在使用折叠/导航选择的双击之后，指向设置中的按词选择。 |
| `ui.cursor_blink` | `boolean` | `yes` | `user` | 强制块状光标闪烁（true）或常亮（false）。未设置则继承终端。 |
| `ui.default_selected_permission` | `string` | `yes` | `user` | 会话第一个提示中预先选中的批准行。也可用 CROK_DEFAULT_SELECTED_PERMISSION。 |
| `ui.display_refresh.auto_cadence_enabled` | `boolean` | `yes` | `user` | 让流式输出/滚动的节奏匹配显示器的刷新率。也可用 CROK_DISPLAY_REFRESH_AUTO_CADENCE。 |
| `ui.follow_up_behavior` | `queue / steer` | `yes` | `user` | 轮次中途后续消息的处理方式。 |
| `ui.fork_secondary_model` | `string` | `yes` | `user` | 分叉时第二个智能体所用的模型。默认为主默认模型。 |
| `ui.group_tool_verbs` | `boolean` | `yes` | `user` | 折叠连续的读取/搜索/列出工具行。也可用 CROK_GROUP_TOOL_VERBS。 |
| `ui.hunk_tracker_mode` | `agent_only / all_dirty / off` | `yes` | `user` | 文件更改的代码块跟踪。也可用 CROK_HUNK_TRACKER 和 `--hunk-tracker-mode`。 |
| `ui.invert_scroll` | `boolean` | `yes` | `user` | 反转垂直滚动方向。也可用 CROK_INVERT_SCROLL。 |
| `ui.keep_text_selection` | `flash / hold / word_select` | `yes` | `user` | 应用内选择：短暂闪烁、保持，或双击按词选择。 |
| `ui.max_thoughts_width` | `number` | `yes` | `user` | 思考面板的列宽（40–500）。 |
| `ui.mouse_reporting_toggle` | `boolean` | `yes` | `user` | 在滚动回看中按 Ctrl+R 切换终端的鼠标捕获。也可用 CROK_MOUSE_REPORTING_TOGGLE。 |
| `ui.page_flip_on_send` | `boolean` | `yes` | `user` | 把刚发送的提示词对齐到视口顶部。 |
| `ui.permission_mode` | `default / ask / auto / always-approve` | `yes` | `user` | 默认的工具权限行为。企业锁定使用 requirements.toml。 |
| `ui.prompt_suggestions` | `boolean` | `yes` | `user` | 每一轮之后显示下一条提示词的灰色提示文字。也可用 CROK_PROMPT_SUGGESTIONS；远程紧急开关可以在整批设备上禁用它。 |
| `prompt_suggestions.max_output_tokens` | `number` | `yes` | `user` | 建议调用的可见输出 token 数；限制在 16–256 之间，默认 64，另为推理单独预留。可被远程覆盖。 |
| `prompt_suggestions.temperature` | `number` | `yes` | `user` | 建议调用的采样温度（默认 0.2）。可被远程覆盖。 |
| `prompt_suggestions.reasoning_effort` | `none / minimal / low / medium / high` | `yes` | `user` | 建议调用的推理强度；默认值和 `none` 会禁用推理，其他取值则使用模型支持的强度。可被远程覆盖。 |
| `ui.remember_tool_approvals` | `boolean` | `yes` | `user` | 显示每个工具的“始终允许”选项。也可用 CROK_REMEMBER_TOOL_APPROVALS。 |
| `ui.render_mermaid` | `auto / on / off` | `yes` | `user` | mermaid 代码块如何渲染：可点击的打开行，或原始源码。 |
| `ui.screen_mode` | `fullscreen / minimal` | `yes` | `user` | 直接运行 `crok` 时的默认渲染模式。需要重启。 |
| `ui.scroll_lines` | `integer` | `yes` | `user` | 每次滚动的行数（1–10）。也可用 CROK_SCROLL_LINES。 |
| `ui.scroll_mode` | `auto / wheel / trackpad` | `yes` | `user` | 滚动输入的分类。也可用 CROK_SCROLL_MODE。 |
| `ui.scroll_speed` | `integer` | `yes` | `user` | 鼠标/触控板的滚动速度倍数（1–100）。也可用 CROK_SCROLL_SPEED。 |
| `ui.show_thinking_blocks` | `boolean` | `yes` | `user` | 流式输出时显示思考/推理块。也可用 CROK_SHOW_THINKING_BLOCKS。 |
| `ui.show_timeline` | `boolean` | `yes` | `user` | 用逐轮的刻度栏取代滚动条。 |
| `ui.show_timestamps` | `boolean` | `yes` | `user` | 在消息旁显示时钟时间。也可用 `/timestamps`。 |
| `ui.simple_mode` | `boolean` | `yes` | `user` | 为 true 时使用 readline 的提示词编辑；为 false 时使用实验性的 vim 提示词按键。 |
| `ui.status_line.command` | `string` | `yes` | `user` | `command` 状态行所用的脚本。活动会剥离这条路径；requirements 层仍会合并它。 |
| `ui.status_line.type` | `disabled / command` | `yes` | `user` | 快捷键栏上方的可选状态行。默认关闭。见状态行的用户指南。 |
| `ui.theme` | `string` | `yes` | `user` | 配色主题名称，或 `auto`/`system`：在终端中为深色，在 Crok Desktop 中跟随操作系统。也可用 `/theme` 和 CROK_THEME。 |
| `ui.ui_theme` | `string` | `yes` | `user` | `ui.theme` 的旧版别名。 |
| `ui.vim_mode` | `boolean` | `yes` | `user` | 在滚动回看中使用 Vim 按键，而不是在提示框中。也可用 `/vim-mode`。 |
| `ui.voice_capture_mode` | `hold / toggle` | `yes` | `user` | 按住说话，或按一下切换的语音捕获。 |
| `ui.voice_keybind_enabled` | `boolean` | `yes` | `user` | 启用 Ctrl+Space / F8 进行语音听写。为 false 时 `/voice` 仍可用。 |
| `ui.voice_stt_language` | `string` | `yes` | `user` | 语音转文字的语言代码或 `auto`。在会话期间覆盖 `[voice].language`。 |
| `ui.yolo` | `boolean` | `pin` | `user` | 始终批准工具调用。requirements 可以把它固定为 false 并阻止 `--yolo`。 |

### `version_overrides`

| 键 | 类型 / 取值 | Requirements | Managed | 详情 |
| --- | --- | --- | --- | --- |
| `version_overrides` | `array of tables` | `yes` | `user` | 在合并之前应用的、按 CLI 版本的配置补丁。见 `[[version_overrides]]`。 |

### `voice`

| 键 | 类型 / 取值 | Requirements | Managed | 详情 |
| --- | --- | --- | --- | --- |
| `voice.api_base` | `string` | `yes` | `user` | 语音转文字的 HTTPS API 根地址。未设置则继承 `[endpoints].xai_api_base_url`。 |
| `voice.language` | `string` | `yes` | `user` | 首选的语音转文字语言目录代码，或 `auto`。 |
| `voice.sample_rate` | `number` | `yes` | `user` | 语音转文字的采集采样率，单位为 Hz。 |

### `workflows`

| 键 | 类型 / 取值 | Requirements | Managed | 详情 |
| --- | --- | --- | --- | --- |
| `workflows.enabled` | `boolean` | `yes` | `user` | 启用工作流。 |

### `worktree`

| 键 | 类型 / 取值 | Requirements | Managed | 详情 |
| --- | --- | --- | --- | --- |
| `worktree.auto_gc` | `table` | `yes` | `user` | 工作树的自动垃圾回收策略。 |

## managed_config.toml

`managed_config.toml` 接受上面各表中的每一个键。它设置整批设备的默认值，所以开发者自己的 `config.toml` 会覆盖它。对于希望人们可以调整的值请使用它，对于他们不能更改的值请使用 `requirements.toml`。

这条规则有一个例外：

| 键 | 行为 |
| --- | --- |
| `features.remote_fetch` | 托管的值优先于开发者的值。 |

Crok Build 先读取 `/etc/grok/managed_config.toml`，再读取由控制台保持同步的 `$CROK_HOME/managed_config.toml`。后者的值会替换前者的值。

上面各表中的 **Managed** 列就是针对每个键的答案：`fleet` 表示整批设备的值生效，`user` 表示用户的文件优先，`—` 表示此文件被忽略。

## requirements.toml

`requirements.toml` 是由管理员强制执行的文件。位置：`$CROK_HOME/requirements.toml`（签名缓存），然后是 `/etc/grok/requirements.toml`，再然后是 macOS MDM `ai.x.grok`。`config.toml` 各表上的 **Requirements** 列列出了此文件接受的每个 `config.toml` 键（`pin` 或 `yes`）。省略的键保持不受约束。

这些键只存在于 `requirements.toml` 中：

| 键 | 类型 / 取值 | 默认值 | 详情 |
| --- | --- | --- | --- |
| `fail_closed` | `boolean` | `false` | 当已签名的 requirements 或 version_overrides 无法应用时，拒绝启动；默认 false。 |
| `features.image_edit` | `boolean` | — | 固定 image_edit 的可用性。仅限 requirements；用户文件中的条目无法识别，未设置则沿用远程配置的默认值。 |
| `ui.disable_bypass_permissions_mode` | `boolean` | — | 把始终批准锁定为关闭。该锁定只在 requirements 层中强制执行；用户或托管文件中的 true 会被忽略。 |

`allow_managed_hooks_only` 这样的策略固定项（见[钩子](10-hooks.md#allow-only-managed-hooks)）以及 MCP 和插件市场的列表（见[插件](09-plugins.md#restrict-which-mcp-servers-can-run)）在 `requirements.toml` 和 `managed_config.toml` 中同样被接受，并且只会收紧。

`[[hooks.<Event>]]` 表在每个配置文件中都被接受。来自已签名 requirements 缓存和归 root 所有的 `/etc/grok` 文件的钩子会被强制执行；见[钩子](10-hooks.md#enforced-hooks)。

## 设置被拒绝时会发生什么

| 情形 | Crok Build 的做法 |
| --- | --- |
| 开发者设置了你固定的键 | 固定的值生效。`crok inspect` 会列出提供它的 requirements 文件。 |
| 开发者设置了你在 `managed_config.toml` 中下发的键 | 他们的值生效，`features.remote_fetch` 除外。如果它必须保持不变，请改为固定该键。 |
| `requirements.toml` 缺失，或其签名无法验证 | 固定项不会生效，Crok Build 在没有它们的情况下启动。设置 `fail_closed = true` 则会改为拒绝启动。 |
| 被固定的键指定了此版本无法识别的值 | 该键被忽略，文件的其余部分仍然生效。 |

## 查看实际生效的内容

在开发者的机器上运行 `crok inspect`。它会列出每个提供了内容的配置文件，包括 requirements 和托管层，因此一条没有生效的策略只需一个命令就能看出来。
