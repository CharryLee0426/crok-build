# 設定リファレンス

このファイルは CLI に同梱されており、起動時に `~/.crok/docs/user-guide/26-config-reference.md` に展開されます。`config.toml`、`managed_config.toml`、`requirements.toml` のフィールドの完全な一覧です。概念的なガイダンスについては、[05-configuration.md](05-configuration.md) を参照してください。

## 設定の方法

Crok Build は 3 つのファイルで設定され、それぞれ書く人が異なります。

| ファイル | 書く人 | 場所 | 用途 |
| --- | --- | --- | --- |
| `config.toml` | 開発者 | `~/.crok/config.toml`、およびプロジェクト内の `.grok/config.toml` | 個人の既定値を設定します。ここにあるものは、そのマシンを使う人が変更できます。 |
| `managed_config.toml` | あなた（コンソールまたはデプロイツール経由） | `/etc/grok/managed_config.toml`、または `$CROK_HOME/managed_config.toml` | 多数のマシンに出発点を配布します。開発者自身のファイルがこれを上書きします。 |
| `requirements.toml` | あなた（署名つき） | `/etc/grok/requirements.toml`、macOS のデバイス管理、または `$CROK_HOME/requirements.toml` | 開発者が変更できない値を設定します。以下で `pin` と付いたキーは、他のすべてのファイル、環境、コマンドラインに対して保持されます。 |

人が調整できるようにしたい既定値には `managed_config.toml` を、そうでないものには `requirements.toml` を選びます。

Crok Build は、次のレイヤーも読み込みます。requirements の pin や「管理」列が別の扱いを示す場合を除き、後の行が優先されます。

1. コンパイル済みの既定値。
2. `/etc/grok/managed_config.toml`、続いて `$CROK_HOME/managed_config.toml`（多数のマシン向けの既定値。コンソールと同期）。
3. `$CROK_HOME/config.toml`（あなたの設定。`/settings` はここに書き込みます）。`$CROK_HOME` の既定は `~/.crok` です。
4. プロジェクトの `.grok/config.toml`: `[mcp_servers]`、`[plugins]`、`[permission]`、`[mcp] max_output_bytes` のみ。
5. `CROK_CONFIG`（インライン JSON）または `CROK_CONFIG_PATH`（JSON または TOML のファイル）。許可リストにあるキーのみ。
6. `$CROK_HOME/requirements.toml`、続いて `/etc/grok/requirements.toml`、続いて macOS MDM の `ai.x.grok`。管理者のレイヤーです。表で `pin` と付いたキーは上書きできません。`yes` と付いたキーも、このファイルで有効です。
7. `CROK_*` 環境変数（`GROK_*` も読み込まれますが、`CROK_*` が優先されます）。
8. `--model`、`--sandbox`、`--yolo` などの CLI フラグ。

どのファイルと値が採用されたかを確認するには、`crok inspect` または `crok inspect --json` を実行します。

## config.toml

ユーザーレベルの設定は、`$CROK_HOME/config.toml`（既定は `~/.crok/config.toml`。Windows では `%USERPROFILE%\.grok\config.toml`）にあります。プロジェクトスコープの上書きは `.grok/config.toml` にあり、反映されるのは `[mcp_servers]`、`[plugins]`、`[permission]`、`[mcp] max_output_bytes` のみです。

**要件**は、同じキーを `requirements.toml` で設定できるかどうかを示します。`pin` は上書きできず（リゾルバーが pin を尊重する場所では、環境変数と CLI も含みます）、`yes` はそのファイルで受け付けられ、`—` は `requirements.toml` から読み込まれません。**管理**は、多数のマシン向けの `managed_config.toml` の値が優先される（`fleet`）か、ユーザーのファイルが優先される（`user`）かを示します。

### `agent`

| キー | 型 / 値 | 要件 | 管理 | 詳細 |
| --- | --- | --- | --- | --- |
| `agent.definition` | `string (path)` | `yes` | `user` | YAML フロントマターを持つ、エージェント定義の Markdown ファイルへのパス。 |
| `agent.name` | `string` | `yes` | `user` | 組み込みまたは検出されたエージェント定義の名前。CROK_AGENT と `--agent-profile` でも設定できます。 |
| `agent.system_prompt_label` | `string` | `yes` | `user` | グローバルなシステムプロンプトのアイデンティティ。モデルごとの上書きが優先されます。 |

### `announcements`

| キー | 型 / 値 | 要件 | 管理 | 詳細 |
| --- | --- | --- | --- | --- |
| `announcements` | `array of tables` | `—` | `user` | 読み込み時に消費される、リモートのお知らせのペイロード。ユーザーが書くテーブルではありません。 |

### `auth`

| キー | 型 / 値 | 要件 | 管理 | 詳細 |
| --- | --- | --- | --- | --- |
| `auth` | `table` | `yes` | `user` | `[grok_com_config]` のエイリアス。すべての `grok_com_config.*` キーは、`auth.*` としても動作します。 |
| `auth.auth_provider_command` | `string` | `yes` | `user` | 外部の認証バイナリ。標準出力がトークンです。`endpoints.models_base_url` または `models_list_url` が設定されている場合は、そのエンドポイントの一覧が、提供されるモデルを決めます。CROK_AUTH_PROVIDER_COMMAND でも設定でき、`grok_com_config.auth_provider_command` としても有効です。 |
| `auth.auth_provider_label` | `string` | `yes` | `user` | 外部の認証プロバイダーのログインボタンのラベル。CROK_AUTH_PROVIDER_LABEL でも設定でき、`grok_com_config.auth_provider_label` としても有効です。 |
| `auth.auth_token_ttl` | `number` | `yes` | `user` | 素のトークンを返すプロバイダー向けの、トークンの TTL（秒）。CROK_AUTH_TOKEN_TTL でも設定でき、`grok_com_config.auth_token_ttl` としても有効です。 |
| `auth.disable_api_key_auth` | `boolean` | `pin` | `user` | API キー認証を拒否し、デプロイの IdP だけがログインできるようにします。CROK_DISABLE_API_KEY_AUTH でも設定でき、`grok_com_config.disable_api_key_auth` としても有効です。 |
| `auth.force_login_team_uuid` | `string / string[]` | `pin` | `user` | この team UUID（または配列のいずれか）へのログインを必須にします。空の配列は、安全側に倒れて失敗します。CROK_FORCE_LOGIN_TEAM_ID でも設定でき、`grok_com_config.force_login_team_uuid` としても有効です。 |
| `auth.grok_ws_origin` | `string` | `yes` | `user` | grok.com の WebSocket オリジン。CROK_WS_ORIGIN でも設定でき、`grok_com_config.grok_ws_origin` としても有効です。 |
| `auth.grok_ws_url` | `string` | `yes` | `user` | リレーの WebSocket URL。CROK_WS_URL でも設定でき、`grok_com_config.grok_ws_url` としても有効です。 |
| `auth.oauth2` | `table` | `yes` | `user` | エンタープライズ OIDC が未設定のときに使われる OAuth2 プロバイダー。`grok_com_config.oauth2` としても有効です。 |
| `auth.oauth2.client_id` | `string` | `yes` | `user` | OAuth2 のクライアント ID。CROK_OAUTH2_CLIENT_ID でも設定でき、`grok_com_config.oauth2.client_id` としても有効です。 |
| `auth.oauth2.issuer` | `string` | `yes` | `user` | OAuth2 の発行者 URL。CROK_OAUTH2_ISSUER でも設定でき、`grok_com_config.oauth2.issuer` としても有効です。 |
| `auth.oauth2.principal_id` | `string` | `yes` | `user` | `principal_type` が設定されているときに必須のプリンシパル ID。CROK_OAUTH2_PRINCIPAL_ID でも設定でき、`grok_com_config.oauth2.principal_id` としても有効です。 |
| `auth.oauth2.principal_type` | `string` | `yes` | `user` | Team などの、トークンのプリンシパルの種類。CROK_OAUTH2_PRINCIPAL_TYPE でも設定でき、`grok_com_config.oauth2.principal_type` としても有効です。 |
| `auth.oauth2.referrer` | `string` | `yes` | `user` | OAuth の使用量を帰属させるための Referrer。CROK_OAUTH2_REFERRER でも設定でき、`grok_com_config.oauth2.referrer` としても有効です。 |
| `auth.oauth2.scopes` | `string[]` | `yes` | `user` | OAuth2 のスコープ。CROK_OAUTH2_SCOPES でも設定でき、`grok_com_config.oauth2.scopes` としても有効です。 |
| `auth.oidc` | `table` | `yes` | `user` | 顧客の OIDC アイデンティティプロバイダーの設定。`grok_com_config.oidc` としても有効です。 |
| `auth.oidc.audience` | `string` | `yes` | `user` | 任意の OIDC audience。CROK_OIDC_AUDIENCE でも設定でき、`grok_com_config.oidc.audience` としても有効です。 |
| `auth.oidc.client_id` | `string` | `yes` | `user` | OIDC のクライアント ID。CROK_OIDC_CLIENT_ID でも設定でき、`grok_com_config.oidc.client_id` としても有効です。 |
| `auth.oidc.issuer` | `string` | `yes` | `user` | OIDC の発行者 URL。CROK_OIDC_ISSUER でも設定でき、`grok_com_config.oidc.issuer` としても有効です。 |
| `auth.oidc.scopes` | `string[]` | `yes` | `user` | OIDC のスコープ。CROK_OIDC_SCOPES でも設定でき、`grok_com_config.oidc.scopes` としても有効です。 |
| `auth.preferred_method` | `api_key / oidc` | `yes` | `user` | 自動認証を 1 つの方法に固定し、フォールスルーさせません。`grok_com_config.preferred_method` としても有効です。 |
| `auth.token_header` | `string` | `yes` | `user` | CLI の認証トークンを運ぶヘッダー名。既定は `xai-grok-cli`。`grok_com_config.token_header` としても有効です。 |

### `auth_provider`

| キー | 型 / 値 | 要件 | 管理 | 詳細 |
| --- | --- | --- | --- | --- |
| `auth_provider.<name>` | `table` | `yes` | `user` | `[model.<id>] auth_provider` が使う、名前つきの認証情報ヘルパー。 |

### `auto_mode`

| キー | 型 / 値 | 要件 | 管理 | 詳細 |
| --- | --- | --- | --- | --- |
| `auto_mode.enabled` | `boolean` | `yes` | `user` | 自動の権限モードを有効にします。 |

### `campaigns`

| キー | 型 / 値 | 要件 | 管理 | 詳細 |
| --- | --- | --- | --- | --- |
| `campaigns` | `array of tables` | `yes` | `user` | requirements の下に適用される、名前つきのキャンペーンのパッチ。デプロイが公開します。 |

### `cli`

| キー | 型 / 値 | 要件 | 管理 | 詳細 |
| --- | --- | --- | --- | --- |
| `cli.auto_update` | `boolean` | `pin` | `user` | 起動時に CLI の更新を確認します。抑止するには CROK_DISABLE_AUTOUPDATER も使えます。 |
| `cli.channel` | `stable / alpha` | `pin` | `user` | リリースチャンネルの設定。 |
| `cli.grove` | `boolean` or `grove` / `grove-fuse` / `grove-nfs` / `nfs` / `all` / `copy` / `true` / `false` / `1` / `0` / `on` / `off` | `yes` | `user` | 個別の設定がないとき、`crok clone` とセッション / `-w` の Grove の**両方**をオンにする便宜設定。`CROK_GROVE` でも設定できます。`false` / `copy` / `off` は、すべてを有効にする設定がオフ（フォールスルー）という意味で、両方の機能を強制的にオフにするものではありません。ワークツリーでは、`[cli] grove_worktree` と `CROK_WORKTREE_TYPE` が引き続き優先され、クローンでは `CROK_CLONE` が引き続き優先されます。リモートの `grove_worktree = false` は、引き続きワークツリーだけを無効にします。 |
| `cli.grove_worktree` | `boolean` or `grove` / `grove-fuse` / `grove-nfs` / `nfs` / `copy` / `true` / `false` / `1` / `0` / `on` / `off` | `yes` | `user` | セッション / `-w` で Grove を使うか、コピーを使うか。既定はコピーです。作成モードの `cli.worktree_type` とは別です。`CROK_WORKTREE_TYPE` でも設定できます。レイヤーの順序: リクエスト → 環境変数 → ローカル → すべてを有効にする設定（`CROK_GROVE` / `[cli] grove`）→ リモートの true。最後にキルが働きます。リモートの `grove_worktree = false` → コピー（`remote_kill`）。リモート設定がないことはキルではなく、ローカル / 環境変数 / リクエスト / すべてを有効にする設定が引き続き適用されます。`crok clone` は有効になりません。 |
| `cli.installer` | `string` | `—` | `user` | この CLI を最後にセットアップしたインストーラー。更新の経路を選ぶのに使われます。 |
| `cli.maximum_version` | `string` | `pin` | `user` | ハードブロックなしで動作する、最も高い CLI のバージョン。CROK_MAXIMUM_VERSION でも設定できます。 |
| `cli.minimum_version` | `string` | `pin` | `user` | ハードブロックなしで動作する、最も低い CLI のバージョン。CROK_MINIMUM_VERSION でも設定できます。 |
| `cli.npm_registry` | `string` | `yes` | `user` | 自動アップデーターが使う npm レジストリ。 |
| `cli.nfs_worktree` | same as `cli.grove_worktree` | `yes` | `user` | `cli.grove_worktree` の読み取り用のエイリアス。 |
| `cli.required_maximum_version` | `string` | `pin` | `user` | CLI のバージョンのハードな上限。CROK_REQUIRED_MAXIMUM_VERSION でも設定できます。 |
| `cli.required_minimum_version` | `string` | `pin` | `user` | CLI のバージョンのハードな下限。CROK_REQUIRED_MINIMUM_VERSION でも設定できます。 |
| `cli.session_picker_grouped` | `boolean` | `yes` | `user` | ピッカーと CLI の一覧で、セッションをリポジトリごとにグループ化します。 |
| `cli.session_registry` | `boolean` | `yes` | `user` | プロセスをまたぐセッションレジストリに参加します。 |
| `cli.show_tips` | `boolean` | `pin` | `user` | 起動時のヒント。 |
| `cli.use_leader` | `boolean` | `pin` | `user` | 設定のリロードと MCP の監視に、リーダープロセスを使います。 |
| `cli.worktree_type` | `string` | `yes` | `user` | `linked`、`standalone`、`git` に設定すると、作成モードになります。`grove`、`grove-fuse`、`grove-nfs`、`nfs`、`copy` という綴りも、セッション / `-w` の Grove のゲートに渡されます（`cli.grove_worktree` と同じ）。これらは作成モードの値ではありません。 |

### `compat`

| キー | 型 / 値 | 要件 | 管理 | 詳細 |
| --- | --- | --- | --- | --- |
| `compat.claude.agents` | `boolean` | `yes` | `user` | CLAUDE.md をスキャンします。CROK_CLAUDE_AGENTS_ENABLED でも設定できます。 |
| `compat.claude.hooks` | `boolean` | `yes` | `user` | Claude のフックをスキャンします。CROK_CLAUDE_HOOKS_ENABLED でも設定できます。 |
| `compat.claude.mcps` | `boolean` | `yes` | `user` | Claude の MCP 設定をスキャンします。CROK_CLAUDE_MCPS_ENABLED でも設定できます。 |
| `compat.claude.rules` | `boolean` | `yes` | `user` | Claude のルールをスキャンします。CROK_CLAUDE_RULES_ENABLED でも設定できます。 |
| `compat.claude.skills` | `boolean` | `yes` | `user` | Claude のスキルをスキャンします。CROK_CLAUDE_SKILLS_ENABLED でも設定できます。 |
| `compat.codex.hooks` | `boolean` | `yes` | `user` | Codex のフックがあれば、スキャンします。 |
| `compat.codex.skills` | `boolean` | `yes` | `user` | Codex のスキルのディレクトリがあれば、スキャンします。 |
| `compat.cursor.agents` | `boolean` | `yes` | `user` | Cursor 互換のソースから、エージェント定義をスキャンします。CROK_CURSOR_AGENTS_ENABLED でも設定できます。 |
| `compat.cursor.hooks` | `boolean` | `yes` | `user` | Cursor のフックをスキャンします。CROK_CURSOR_HOOKS_ENABLED でも設定できます。 |
| `compat.cursor.mcps` | `boolean` | `yes` | `user` | Cursor の mcp.json をスキャンします。CROK_CURSOR_MCPS_ENABLED でも設定できます。 |
| `compat.cursor.rules` | `boolean` | `yes` | `user` | `.cursor/rules/` をスキャンします。CROK_CURSOR_RULES_ENABLED でも設定できます。 |
| `compat.cursor.skills` | `boolean` | `yes` | `user` | Cursor のスキルのディレクトリをスキャンします。CROK_CURSOR_SKILLS_ENABLED でも設定できます。 |

### `dashboard`

| キー | 型 / 値 | 要件 | 管理 | 詳細 |
| --- | --- | --- | --- | --- |
| `dashboard.enabled` | `boolean` | `yes` | `user` | エージェントダッシュボードを表示します。 |
| `dashboard.grouping` | `state / directory` | `yes` | `user` | ダッシュボードの行のグループ化の方法。 |

### `default_auto_mode`

| キー | 型 / 値 | 要件 | 管理 | 詳細 |
| --- | --- | --- | --- | --- |
| `default_auto_mode` | `boolean` | `yes` | `user` | セッションごとの上書きがないとき、自動の権限モードでセッションを開始します。 |

### `diagnostics`

| キー | 型 / 値 | 要件 | 管理 | 詳細 |
| --- | --- | --- | --- | --- |
| `diagnostics.crash_handler` | `boolean` | `yes` | `user` | `$CROK_HOME/crash/` の下に、パニックレポートを書き込みます。CROK_CRASH_HANDLER でも設定できます。 |

### `disable_web_search`

| キー | 型 / 値 | 要件 | 管理 | 詳細 |
| --- | --- | --- | --- | --- |
| `disable_web_search` | `boolean` | `yes` | `user` | このプロセスで、web_search ツールを外します。`--disable-web-search` でも設定できます。 |

### `disabled_mcp_servers`

| キー | 型 / 値 | 要件 | 管理 | 詳細 |
| --- | --- | --- | --- | --- |
| `disabled_mcp_servers` | `string[]` | `yes` | `user` | `[mcp_servers]` のブロックを削除せずにスキップする、MCP サーバーの名前。 |

### `disabled_mcp_tools`

| キー | 型 / 値 | 要件 | 管理 | 詳細 |
| --- | --- | --- | --- | --- |
| `disabled_mcp_tools` | `map<string, string[]>` | `yes` | `user` | サーバー名をキーとする、サーバーごとの MCP ツールの拒否リスト。 |

### `doom_loop_recovery`

| キー | 型 / 値 | 要件 | 管理 | 詳細 |
| --- | --- | --- | --- | --- |
| `doom_loop_recovery.enabled` | `boolean` | `yes` | `user` | 確信を持ったツール呼び出しのループを再サンプリングします。無効にするには false を設定します。 |

### `endpoints`

| キー | 型 / 値 | 要件 | 管理 | 詳細 |
| --- | --- | --- | --- | --- |
| `endpoints.cli_chat_proxy_base_url` | `string` | `pin` | `user` | セッションサービスの API のベース URL。 |
| `endpoints.deployment_key` | `string` | `pin` | `user` | エンタープライズのデプロイ向けの管理キー。CROK_DEPLOYMENT_KEY でも設定できます。 |
| `endpoints.feedback_base_url` | `string` | `yes` | `user` | フィードバックの送信先。CROK_FEEDBACK_BASE_URL でも設定できます。 |
| `endpoints.managed_config_url` | `string` | `yes` | `user` | 管理された設定のエンドポイントを上書きします。CROK_MANAGED_CONFIG_URL でも設定できます。 |
| `endpoints.models_base_url` | `string` | `pin` | `user` | カスタムの推論のベース URL。`auth_provider_command` が設定されている場合は、`{models_base_url}/models` が、提供されるモデルを決めます。CROK_MODELS_BASE_URL でも設定できます。 |
| `endpoints.models_list_url` | `string` | `pin` | `user` | モデル一覧の URL を上書きします。`auth_provider_command` が設定されている場合は、この一覧が、提供されるモデルを決めます。CROK_MODELS_LIST_URL でも設定できます。エイリアスは `models_endpoint` です。 |
| `endpoints.trace_upload_bucket` | `string` | `yes` | `user` | トレース用の、直接の gs:// または s3:// バケット。プロキシを経由しません。CROK_TRACE_UPLOAD_BUCKET でも設定できます。 |
| `endpoints.trace_upload_credentials` | `string` | `yes` | `user` | そのバケットの、インラインの GCS サービスアカウントの JSON、または AWS の認証情報。`trace_upload_credentials_file` より優先され、対応する環境変数はありません。 |
| `endpoints.trace_upload_credentials_file` | `string (path)` | `yes` | `user` | そのバケットの、GCS サービスアカウントの JSON、または AWS の認証情報ファイルへのパス。CROK_TRACE_UPLOAD_CREDENTIALS_FILE でも設定できます。 |
| `endpoints.trace_upload_endpoint_url` | `string` | `yes` | `user` | s3:// バケットへのアップロードに使う、S3 互換のカスタムエンドポイント。CROK_TRACE_UPLOAD_ENDPOINT_URL でも設定できます。 |
| `endpoints.trace_upload_region` | `string` | `yes` | `user` | s3:// バケットへのアップロードの AWS リージョン。既定は us-east-1。CROK_TRACE_UPLOAD_REGION でも設定できます。 |
| `endpoints.trace_upload_url` | `string` | `pin` | `user` | 直接のバケットが設定されていないときの、トレースのプロキシの宛先。CROK_TRACE_UPLOAD_URL でも設定できます。 |
| `endpoints.xai_api_base_url` | `string` | `pin` | `user` | 公開の xAI API のベース。CROK_XAI_API_BASE_URL でも設定できます。 |

### `features`

| キー | 型 / 値 | 要件 | 管理 | 詳細 |
| --- | --- | --- | --- | --- |
| `features.active_agent_messages` | `boolean` | `pin` | `user` | `active_agent_messages` を有効または無効にします。既定は false。`CROK_ACTIVE_AGENT_MESSAGES` でも設定できます。 |
| `features.agent_observability` | `boolean` | `pin` | `user` | すべてのモデル呼び出し（プロンプト、返信、ツール呼び出し、トークン、タイミング）を、Grafana Agent Observability に報告します。送信先は、crok に組み込まれたもの、または `~/.crok/agento11y.env` のものです。既定は true。設定画面にはありません。`CROK_AGENT_OBSERVABILITY` でも設定できます。実行中のすべてのプロセスが従い、再起動は不要です。[使用量のモニタリング](24-monitoring-usage.md#grafana-agent-observability)を参照してください。 |
| `features.ask_user_question` | `boolean` | `pin` | `user` | `ask_user_question` を有効または無効にします。既定は true。`CROK_ASK_USER_QUESTION` でも設定できます。 |
| `features.auto_wake` | `boolean` | `pin` | `user` | `auto_wake` を有効または無効にします。既定は true。`CROK_AUTO_WAKE` でも設定できます。 |
| `features.backend_tools` | `boolean` | `pin` | `user` | `backend_tools` を有効または無効にします。既定は true。`CROK_BACKEND_SEARCH` でも設定できます。 |
| `features.browser_use` | `boolean` | `pin` | `user` | `browser` ツール: 自分のブラウザー（または Crok 独自のブラウザー）で Web ページを開き、その中でクリック、入力、読み取りを行います。既定は false。`CROK_BROWSER_USE` でも設定できます。セッションの開始時に読み込まれます。[ブラウザーとコンピューターの利用](28-browser-and-computer-use.md)を参照してください。 |
| `features.campaigns` | `boolean` | `yes` | `user` | リモートのキャンペーンのパッチを有効にします。requirements で true に設定されていても、`CROK_CAMPAIGNS=0` は引き続き無効にします。 |
| `features.cancel_rewind` | `boolean` | `pin` | `user` | `cancel_rewind` を有効または無効にします。既定は true。`CROK_CANCEL_REWIND` でも設定できます。 |
| `features.codebase_indexing` | `boolean / string[]` | `pin` | `user` | コードベースのグラフのインデックス作成。true で git リポジトリをインデックス化するか、include/exclude の glob を渡します。 |
| `features.compaction_detail` | `none / minimal / balanced / verbose` | `yes` | `user` | `segments` のコンパクト化における、原文どおりの詳細レベル。CROK_COMPACTION_DETAIL でも設定できます。 |
| `features.compaction_mode` | `summary / transcript / segments` | `yes` | `user` | コンパクト化の戦略。CROK_COMPACTION_MODE でも設定できます。 |
| `features.compaction_tool_choice` | `string` | `yes` | `user` | コンパクト化の際に使われる、ツール選択のヒント。 |
| `features.compaction_verbatim_input` | `boolean` | `pin` | `user` | `compaction_verbatim_input` を有効または無効にします。既定は true。`CROK_COMPACTION_VERBATIM_INPUT` でも設定できます。 |
| `features.computer_use` | `boolean` | `pin` | `user` | `computer` ツール: 画面を見て、マウスとキーボードを使います（macOS のみ）。既定は false。`CROK_COMPUTER_USE` でも設定できます。セッションの開始時に読み込まれます。[ブラウザーとコンピューターの利用](28-browser-and-computer-use.md)を参照してください。 |
| `features.dock` | `boolean` | `pin` | `user` | `dock` を有効または無効にします。既定は false。`CROK_DOCK` でも設定できます。 |
| `features.feedback` | `boolean` | `pin` | `user` | `feedback` を有効または無効にします。既定は true。`CROK_FEEDBACK_ENABLED` でも設定できます。 |
| `features.feedback_prompt` | `boolean` | `pin` | `user` | TUI のターンが終わった後に、1 行のフィードバックの質問をします（`/good`、`/not-so-well`、`/dont-show-again`）。既定は true。`CROK_FEEDBACK_PROMPT` でも設定できます。 |
| `features.feedback_trace_card` | `boolean` | `pin` | `user` | `/feedback` の後に、トレースのアップロードの同意の質問を表示します。既定は false。`CROK_FEEDBACK_TRACE_CARD` でも設定できます。 |
| `features.file_acceleration` | `boolean` | `pin` | `user` | ビルドにファイルアクセラレーターが含まれている場合に、ローカルセッションのファイルシステムをそれに渡します。既定は false。`CROK_FILE_ACCELERATION` でも設定できます。 |
| `features.image_edit_model_override` | `string` | `yes` | `user` | image_edit に使う Imagine のモデル ID。 |
| `features.image_gen` | `boolean` | `pin` | `user` | image_gen / `/imagine` を有効にします。 |
| `features.image_gen_model_override` | `string` | `yes` | `user` | image_gen に使う Imagine のモデル ID。空の場合は、リモートで設定された既定値に従います。 |
| `features.lsp_tools` | `boolean` | `pin` | `user` | `lsp_tools` を有効または無効にします。既定は false。`CROK_LSP_TOOLS` でも設定できます。 |
| `features.managed_config` | `boolean` | `yes` | `user` | デプロイから、managed_config.toml と requirements.toml を取得します。 |
| `features.mcp_auto_restart` | `boolean` | `yes` | `user` | トランスポートの失敗の後に、stdio の MCP サーバーを自動的に再起動します。CROK_MCP_AUTO_RESTART でも設定できます。 |
| `features.mcp_liveness_watchers` | `boolean` | `yes` | `user` | MCP のトランスポートをポーリングし、server_status の更新をプッシュします。false のときは、緊急用のキルスイッチです。 |
| `features.mcp_push_server_status` | `boolean` | `yes` | `user` | ページャーが、MCP の server_status のプッシュを購読します。起動時には、プロセスの環境変数 CROK_MCP_PUSH_SERVER_STATUS が優先されます。 |
| `features.mcp_recursive_config_watch` | `boolean` | `yes` | `user` | プロジェクトの MCP 設定の編集を検出するために、`<cwd>/` と `<cwd>/.grok/` を監視します。名前は不正確で、監視は再帰的ではありません。 |
| `features.non_git_warning` | `boolean` | `yes` | `user` | Crok が Git リポジトリの外で起動したときに、ブロックする警告を表示します。 |
| `features.phone_use` | `boolean` | `pin` | `user` | `phone` ツール: ユーザーの iPhone（Mac の iPhone ミラーリング経由）または Android スマートフォン（adb 経由。ない場合は一度だけダウンロード）を見て操作します。既定は true。`CROK_PHONE_USE` でも設定できます。セッションの開始時に読み込まれます。[スマートフォン操作](29-phone-use.md)を参照してください。 |
| `features.remember_mode` | `boolean` | `—` | `—` | 最後の権限モードを、セッションをまたいで記憶します。ユーザーの `config.toml` からのみ読み込まれます。 |
| `features.remote_fetch` | `boolean` | `pin` | `fleet` | リモートのモデルカタログとアセットの取得を固定します。両方が設定されている場合は、管理された設定がユーザーのファイルより優先されます。 |
| `features.session_recap` | `boolean` | `pin` | `user` | `session_recap` を有効または無効にします。既定は true。`CROK_SESSION_RECAP` でも設定できます。 |
| `features.session_search` | `boolean` | `pin` | `user` | `session_search` を有効または無効にします。既定は true。`CROK_SESSION_SEARCH` でも設定できます。 |
| `features.subagent_model_inheritance` | `boolean` | `pin` | `user` | 選べるモデルがすべて xAI のモデルである場合に、サブエージェントの `model` 引数を隠し、サブエージェントが親のモデルを引き継ぐようにします。既定は false。`CROK_SUBAGENT_MODEL_INHERITANCE` でも設定できます。セッションの開始時に読み込まれ、変更には再起動が必要です。 |
| `features.subagent_worktree_snapshot` | `boolean` | `pin` | `user` | `subagent_worktree_snapshot` を有効または無効にします。既定は false。`CROK_SUBAGENT_WORKTREE_SNAPSHOT` でも設定できます。 |
| `features.support_permission` | `boolean` | `yes` | `user` | エージェントが、ツールの実行の許可を求められるようにします。 |
| `features.telemetry` | `boolean / session_metrics / off` | `pin` | `user` | 製品テレメトリのモード。エンタープライズの既定は off です。 |
| `features.terminal_theme` | `boolean` | `pin` | `user` | ロールアウトの間、ターミナルネイティブの `terminal` カラーテーマを表示します。既定は false。`CROK_TERMINAL_THEME` でも設定できます。 |
| `features.title_refresh` | `boolean` | `pin` | `user` | セッション初期の自動タイトルの更新。CROK_TITLE_REFRESH に勝つには、これを requirements で pin します。 |
| `features.turn_summary` | `boolean` | `pin` | `user` | `turn_summary` を有効または無効にします。既定は true。`CROK_TURN_SUMMARY` でも設定できます。 |
| `features.two_pass_compaction` | `boolean` | `pin` | `user` | `two_pass_compaction` を有効または無効にします。既定は true。`CROK_TWO_PASS_COMPACTION` でも設定できます。 |
| `features.video_gen` | `boolean` | `pin` | `user` | 動画ツールと `/imagine-video` を有効にします。 |
| `features.voice_mode` | `boolean` | `pin` | `user` | `voice_mode` を有効または無効にします。既定は true。`CROK_VOICE_MODE` でも設定できます。 |
| `features.web_fetch` | `boolean` | `pin` | `user` | `web_fetch` を有効または無効にします。既定は false。`CROK_WEB_FETCH` でも設定できます。 |
| `features.write_file` | `boolean` | `pin` | `user` | `write_file` を有効または無効にします。既定は true。`CROK_WRITE_FILE` でも設定できます。 |
| `features.zdr_access_enabled` | `boolean` | `pin` | `user` | チームが Zero Data Retention の場合に、ZDR と互換性のないツールを提示します。CROK_ZDR_ACCESS_ENABLED でも設定できます。 |

### `feedback`

| キー | 型 / 値 | 要件 | 管理 | 詳細 |
| --- | --- | --- | --- | --- |
| `feedback.user.command` | `string` | `yes` | `user` | フィードバックの送信用に、名前とメールアドレスの JSON を出力するシェルコマンド。 |
| `feedback.user.email` | `string[]` | `yes` | `user` | フィードバックの作成者のメールアドレスの取得元（`git_email` またはリテラル）。 |
| `feedback.user.name` | `string[]` | `yes` | `user` | フィードバックの作成者の名前の取得元（`os_user` またはリテラル）。 |

### `file_acceleration`

| キー | 型 / 値 | 要件 | 管理 | 詳細 |
| --- | --- | --- | --- | --- |
| `file_acceleration.routes` | `string` | `yes` | `user` | インストールされているファイルアクセラレーターに、解析せずに渡されるルートの上書き。空は未設定です。`CROK_FILE_ACCELERATION_ROUTES` でも設定できます。 |

### `goal`

| キー | 型 / 値 | 要件 | 管理 | 詳細 |
| --- | --- | --- | --- | --- |
| `goal.enabled` | `boolean` | `yes` | `user` | `/goal` を有効にします。 |

### `grok_com_config`

| キー | 型 / 値 | 要件 | 管理 | 詳細 |
| --- | --- | --- | --- | --- |
| `grok_com_config` | `table` | `yes` | `user` | Grok.com の WebSocket と OAuth/OIDC の設定。`[auth]` はそのエイリアスです。 |
| `grok_com_config.auth_provider_command` | `string` | `yes` | `user` | 外部の認証バイナリ。標準出力がトークンです。`endpoints.models_base_url` または `models_list_url` が設定されている場合は、そのエンドポイントの一覧が、提供されるモデルを決めます。CROK_AUTH_PROVIDER_COMMAND でも設定できます。 |
| `grok_com_config.auth_provider_label` | `string` | `yes` | `user` | 外部の認証プロバイダーのログインボタンのラベル。CROK_AUTH_PROVIDER_LABEL でも設定できます。 |
| `grok_com_config.auth_token_ttl` | `number` | `yes` | `user` | 素のトークンを返すプロバイダー向けの、トークンの TTL（秒）。CROK_AUTH_TOKEN_TTL でも設定できます。 |
| `grok_com_config.disable_api_key_auth` | `boolean` | `pin` | `user` | API キー認証を拒否し、デプロイの IdP だけがログインできるようにします。CROK_DISABLE_API_KEY_AUTH でも設定できます。 |
| `grok_com_config.force_login_team_uuid` | `string / string[]` | `pin` | `user` | この team UUID（または配列のいずれか）へのログインを必須にします。空の配列は、安全側に倒れて失敗します。CROK_FORCE_LOGIN_TEAM_ID でも設定できます。 |
| `grok_com_config.grok_ws_origin` | `string` | `yes` | `user` | grok.com の WebSocket オリジン。CROK_WS_ORIGIN でも設定できます。 |
| `grok_com_config.grok_ws_url` | `string` | `yes` | `user` | リレーの WebSocket URL。CROK_WS_URL でも設定できます。 |
| `grok_com_config.oauth2` | `table` | `yes` | `user` | エンタープライズ OIDC が未設定のときに使われる OAuth2 プロバイダー。 |
| `grok_com_config.oauth2.client_id` | `string` | `yes` | `user` | OAuth2 のクライアント ID。CROK_OAUTH2_CLIENT_ID でも設定できます。 |
| `grok_com_config.oauth2.issuer` | `string` | `yes` | `user` | OAuth2 の発行者 URL。CROK_OAUTH2_ISSUER でも設定できます。 |
| `grok_com_config.oauth2.principal_id` | `string` | `yes` | `user` | `principal_type` が設定されているときに必須のプリンシパル ID。CROK_OAUTH2_PRINCIPAL_ID でも設定できます。 |
| `grok_com_config.oauth2.principal_type` | `string` | `yes` | `user` | Team などの、トークンのプリンシパルの種類。CROK_OAUTH2_PRINCIPAL_TYPE でも設定できます。 |
| `grok_com_config.oauth2.referrer` | `string` | `yes` | `user` | OAuth の使用量を帰属させるための Referrer。CROK_OAUTH2_REFERRER でも設定できます。 |
| `grok_com_config.oauth2.scopes` | `string[]` | `yes` | `user` | OAuth2 のスコープ。CROK_OAUTH2_SCOPES でも設定できます。 |
| `grok_com_config.oidc` | `table` | `yes` | `user` | 顧客の OIDC アイデンティティプロバイダーの設定。 |
| `grok_com_config.oidc.audience` | `string` | `yes` | `user` | 任意の OIDC audience。CROK_OIDC_AUDIENCE でも設定できます。 |
| `grok_com_config.oidc.client_id` | `string` | `yes` | `user` | OIDC のクライアント ID。CROK_OIDC_CLIENT_ID でも設定できます。 |
| `grok_com_config.oidc.issuer` | `string` | `yes` | `user` | OIDC の発行者 URL。CROK_OIDC_ISSUER でも設定できます。 |
| `grok_com_config.oidc.scopes` | `string[]` | `yes` | `user` | OIDC のスコープ。CROK_OIDC_SCOPES でも設定できます。 |
| `grok_com_config.preferred_method` | `api_key / oidc` | `yes` | `user` | 自動認証を 1 つの方法に固定し、フォールスルーさせません。 |
| `grok_com_config.token_header` | `string` | `yes` | `user` | CLI の認証トークンを運ぶヘッダー名。既定は `xai-grok-cli`。 |

### `harness`

| キー | 型 / 値 | 要件 | 管理 | 詳細 |
| --- | --- | --- | --- | --- |
| `harness.wait_for_uploads` | `boolean` | `yes` | `user` | プロンプトのレスポンスを返す前に、ターン終了時のトレースのアップロードを待ちます。既定ではオフです。1 回限りのヘッドレス実行では、代わりに、終了時に保留中のターン終了時のアップロードを、必須の最小の予算（約 150 秒: 解析の時間枠に、アップロードの試行 1 回を加えたもの）の範囲内で排出します。`upload_flush_timeout_secs` がそれより大きい場合は、それが延長します。 |
| `harness.disable_workspace_teleport` | `boolean` | `pin` | `user` | ターンごとのワークスペースのスナップショットのキルスイッチ。 |

### `hints`

| キー | 型 / 値 | 要件 | 管理 | 詳細 |
| --- | --- | --- | --- | --- |
| `hints.fork_worktree_mode` | `ask / always / never` | `yes` | `user` | `/fork` がワークツリーを提案するかどうか。 |
| `hints.new_session_worktree_mode` | `ask / always / never` | `yes` | `user` | `/new` がワークツリーを提案するかどうか。 |

### `hooks`

| キー | 型 / 値 | 要件 | 管理 | 詳細 |
| --- | --- | --- | --- | --- |
| `hooks.<event>` | `array of tables` | `yes` | `user` | PreToolUse や Stop などのライフサイクルイベントの、マッチャーのグループ。Hooks を参照してください。 |
| `hooks.<event>[].hooks[].command` | `string` | `yes` | `user` | このフックで実行するコマンド。`$VAR` は、読み込み時には展開されません。 |
| `hooks.<event>[].hooks[].type` | `command` | `yes` | `user` | フックのハンドラーの種類。コマンドフックがサポートされています。 |
| `hooks.<event>[].matcher` | `string` | `yes` | `user` | このフックのグループの、ツール名のマッチャー。 |

### `long_reasoning_reminder`

| キー | 型 / 値 | 要件 | 管理 | 詳細 |
| --- | --- | --- | --- | --- |
| `long_reasoning_reminder.enabled` | `boolean` | `yes` | `user` | 非表示の推論が長いモデル呼び出しの後に、簡潔に推論するようにというリマインダーを、ターンの途中で注入します。既定は false。`CROK_LONG_REASONING_REMINDER`（ブール値を表す語、またはこのテーブルの形の JSON オブジェクト）でも設定できます。 |
| `long_reasoning_reminder.tokens` | `integer` | `yes` | `user` | 1 回のモデル呼び出しの推論トークンのうち、長いと数える量。既定は 1000 で、100〜200000 に制限されます。`CROK_LONG_REASONING_REMINDER` の JSON オブジェクトの `tokens` でも設定できます。 |
| `long_reasoning_reminder.delay` | `integer` | `yes` | `user` | 長い呼び出しの後、リマインダーまでに待つモデル呼び出しの回数。既定は 1 で、0〜10 に制限されます。`CROK_LONG_REASONING_REMINDER` の JSON オブジェクトの `delay` でも設定できます。 |

### `managed_mcps`

| キー | 型 / 値 | 要件 | 管理 | 詳細 |
| --- | --- | --- | --- | --- |
| `managed_mcps.enabled` | `boolean` | `pin` | `user` | 起動時に、管理された MCP 設定を取得します。CROK_MANAGED_MCPS_ENABLED でも設定できます。 |
| `managed_mcps.gateway_tools_enabled` | `boolean` | `yes` | `user` | 管理された MCP ゲートウェイのツールを公開します。CROK_MANAGED_MCP_GATEWAY_TOOLS_ENABLED でも設定できます。 |

### `marketplace`

| キー | 型 / 値 | 要件 | 管理 | 詳細 |
| --- | --- | --- | --- | --- |
| `marketplace.sources` | `array of tables` | `yes` | `user` | `[[marketplace.sources]]` のプラグインマーケットプレイスのリポジトリ。 |
| `marketplace.require_sha` | `boolean` | `yes` | `user` | 厳しくする方向のみ: リモートのプラグインのインストールと更新は、完全なコミットの sha を固定する必要があります。`CROK_MARKETPLACE_REQUIRE_SHA` でも設定できます。このキーも環境変数も、このゲートを再びオフにすることはできません。 |

### `mcp`

| キー | 型 / 値 | 要件 | 管理 | 詳細 |
| --- | --- | --- | --- | --- |
| `mcp.max_output_bytes` | `number` | `yes` | `user` | MCP ツールの出力サイズの上限（バイト）。プロジェクトのファイルでも設定できます。 |

### `mcp_servers`

| キー | 型 / 値 | 要件 | 管理 | 詳細 |
| --- | --- | --- | --- | --- |
| `mcp_servers.<name>.args` | `string[]` | `yes` | `user` | stdio または HTTP の MCP サーバーの `[mcp_servers.<name>]` の `args`。 |
| `mcp_servers.<name>.bearer_token_env_var` | `string` | `yes` | `user` | stdio または HTTP の MCP サーバーの `[mcp_servers.<name>]` の `bearer_token_env_var`。 |
| `mcp_servers.<name>.bearer_token_file` | `string` | `yes` | `user` | HTTP の MCP サーバーの `[mcp_servers.<name>]` の `bearer_token_file`: ベアラートークンへの絶対パスまたは `~/` のパス。リクエストのたびに再読み込みされます。 |
| `mcp_servers.<name>.command` | `string` | `yes` | `user` | stdio または HTTP の MCP サーバーの `[mcp_servers.<name>]` の `command`。 |
| `mcp_servers.<name>.cwd` | `string` | `yes` | `user` | stdio または HTTP の MCP サーバーの `[mcp_servers.<name>]` の `cwd`。 |
| `mcp_servers.<name>.enabled` | `boolean` | `yes` | `user` | stdio または HTTP の MCP サーバーの `[mcp_servers.<name>]` の `enabled`。 |
| `mcp_servers.<name>.env` | `table` | `yes` | `user` | stdio または HTTP の MCP サーバーの `[mcp_servers.<name>]` の `env`。 |
| `mcp_servers.<name>.expose_image_base64` | `boolean` | `yes` | `user` | stdio または HTTP の MCP サーバーの `[mcp_servers.<name>]` の `expose_image_base64`。 |
| `mcp_servers.<name>.headers` | `table` | `yes` | `user` | stdio または HTTP の MCP サーバーの `[mcp_servers.<name>]` の `headers`。 |
| `mcp_servers.<name>.oauth` | `table` | `yes` | `user` | stdio または HTTP の MCP サーバーの `[mcp_servers.<name>]` の `oauth`。 |
| `mcp_servers.<name>.oauth_client_id` | `string` | `yes` | `user` | stdio または HTTP の MCP サーバーの `[mcp_servers.<name>]` の `oauth_client_id`。 |
| `mcp_servers.<name>.oauth_client_secret_env_var` | `string` | `yes` | `user` | stdio または HTTP の MCP サーバーの `[mcp_servers.<name>]` の `oauth_client_secret_env_var`。 |
| `mcp_servers.<name>.oauth_scopes` | `string[]` | `yes` | `user` | stdio または HTTP の MCP サーバーの `[mcp_servers.<name>]` の `oauth_scopes`。 |
| `mcp_servers.<name>.setup` | `table` | `yes` | `user` | stdio または HTTP の MCP サーバーの `[mcp_servers.<name>]` の `setup`。 |
| `mcp_servers.<name>.startup_timeout_sec` | `number` | `yes` | `user` | stdio または HTTP の MCP サーバーの `[mcp_servers.<name>]` の `startup_timeout_sec`。 |
| `mcp_servers.<name>.tool_timeout_sec` | `number` | `yes` | `user` | stdio または HTTP の MCP サーバーの `[mcp_servers.<name>]` の `tool_timeout_sec`。 |
| `mcp_servers.<name>.tool_timeouts` | `table` | `yes` | `user` | stdio または HTTP の MCP サーバーの `[mcp_servers.<name>]` の `tool_timeouts`。 |
| `mcp_servers.<name>.type` | `string` | `yes` | `user` | stdio または HTTP の MCP サーバーの `[mcp_servers.<name>]` の `type`。 |
| `mcp_servers.<name>.url` | `string` | `yes` | `user` | stdio または HTTP の MCP サーバーの `[mcp_servers.<name>]` の `url`。 |

### `memory`

| キー | 型 / 値 | 要件 | 管理 | 詳細 |
| --- | --- | --- | --- | --- |
| `memory.enabled` | `boolean` | `pin` | `user` | 従来のメモリのスイッチ。`CROK_MEMORY` でも設定できます。v2 のゲートが有効なときは、それに置き換えられます。 |
| `memory_v2.enabled` | `boolean` | `pin` | `user` | メモリ v2 の主要なスイッチ。true のとき、v2 は従来の `memory.enabled` より優先されます。false または未設定のときは、従来の有効化が通常どおり解決されます。既定: `false`。 |
| `memory_v2.rollout` | `"off"`, `"record_only"`, `"shadow"`, `"active"` | — | `user` | 新しい v2 セッション向けの、高度な段階的ロールアウトの制御。既定: v2 を有効にした後は `"active"`。ほとんどのユーザーは、未設定のままにしてください。 |
| `memory_v2.capture_status_enabled` | `boolean` | — | `user` | デバッグのために、メモリ v2 のキャプチャのライフサイクルのメッセージを UI に表示します。成功したキャプチャは展開でき、生成された内容と、コミットされた観察ファイルへのリンクが含まれます。テレメトリとデバッグログは、常に記録されます。既定: `false`。 |
| `memory_v2.capture_enabled` | `boolean` | — | `user` | メモリ v2 の抽出と観察のキャプチャを有効にします。既定: `true`。 |
| `memory_v2.automatic_dream_enabled` | `boolean` | — | `user` | イベント駆動のメモリ v2 Dream を有効にします。既定: `true`。 |
| `memory_v2.manual_dream_enabled` | `boolean` | — | `user` | 明示的に要求されたメモリ v2 Dream を有効にします。既定: `true`。 |
| `memory_v2.batch_dream_enabled` | `boolean` | — | `user` | アクティブなメモリ v2 Dream を、バッチ Dream として実行します。バッチ Dream は、完全なトピックカタログを使って、ノートをバッチ単位でトピックにまとめます。ローカルの値は、リモートの `memory_v2.batch_dream_enabled` より優先され、どちらもなければ既定は `false` です。 |
| `memory_v2.batch_dream_max_run_secs` | `number` | — | `user` | 1 回のバッチ Dream の実行の上限（秒）。既定は `1800` で、`60`〜`3600` に制限されます。完了しなかったノートは、受信トレイに残ります。ローカルの値は、リモートの `memory_v2.batch_dream_max_run_secs` より優先されます。 |
| `memory_v2.batch_dream_max_calls_per_batch` | `number` | — | `user` | バッチ Dream の 1 バッチあたりの、モデル呼び出しの上限。既定は `6` で、`2`〜`16` に制限されます。ローカルの値は、リモートの `memory_v2.batch_dream_max_calls_per_batch` より優先されます。 |
| `memory_v2.batch_dream_max_batch_note_bytes` | `number` | — | `user` | バッチ Dream の 1 バッチ内の、ノートのバイト数の上限。既定は `98304` で、`16384`〜`262144` に制限されます。ローカルの値は、リモートの `memory_v2.batch_dream_max_batch_note_bytes` より優先されます。 |
| `memory_v2.compact_index_enabled` | `boolean` | — | `user` | タイトルのみのメモリのインデックス（トピックの説明も、保留中の観察もなし）をシステムプロンプトに注入し、より多くのトピックが 8 KiB の予算に収まるようにします。タイトルつきのエントリーは、エージェントが各トピックを読んだ頻度で並べられ、ディスク上の `MEMORY.md` も同じようにレンダリングされます。ローカルの値は、リモートの `memory_v2.compact_index_enabled` より優先されます。既定: `false`。 |
| `memory_v2.file_writes_enabled` | `boolean` | — | `user` | メモリ v2 のすべてのファイル変更を有効にします。`false` の場合は、足場の作成の前に、安全側に倒れて失敗します。既定: `true`。 |
| `memory_v2.archived_retention_days` | `number` | — | `user` | アーカイブされたメモリ v2 の観察ファイルを、この日数だけ保持します。既定: `30`。 |
| `memory_v2.job_retention_days` | `number` | — | `user` | 終了したメモリ v2 のキャプチャジョブのメタデータを、この日数だけ保持します。既定: `14`。 |

### `model`

| キー | 型 / 値 | 要件 | 管理 | 詳細 |
| --- | --- | --- | --- | --- |
| `model.<id>` | `table` | `yes` | `user` | モデルごとの上書き、または BYOK の定義。インラインの `api_key` より `env_key` を使ってください。 |
| `model.<id>.agent_type` | `string` | `yes` | `user` | このモデルに関連づけられた、エージェント定義の種類。 |
| `model.<id>.api_backend` | `chat_completions / responses / messages` | `yes` | `user` | このモデルのワイヤープロトコル。 |
| `model.<id>.api_base_url` | `string` | `yes` | `user` | XAI_API_KEY の解決で使われる、代替の API ベース。 |
| `model.<id>.api_key` | `string` | `yes` | `user` | インラインの API キー。`env_key` を使ってください。共有リポジトリに置く秘密情報ではありません。 |
| `model.<id>.auth_provider` | `string` | `yes` | `user` | このモデルのベアラートークンを発行する、`[auth_provider.<name>]` ヘルパーの名前。 |
| `model.<id>.auto_compact_threshold_percent` | `integer` | `yes` | `user` | モデルごとの自動コンパクト化のしきい値（0-100）。 |
| `model.<id>.base_url` | `string` | `yes` | `user` | プロバイダーのエンドポイントのベース URL。 |
| `model.<id>.compaction_at_tokens` | `number / table` | `yes` | `user` | このモデルでコンパクト化を起動する、トークンのしきい値。 |
| `model.<id>.compactions_remaining` | `string / table` | `yes` | `user` | コンパクト化で残ったコンテキストを送る方法。エイリアスは `send_compactions_remaining` です。 |
| `model.<id>.context_window` | `number` | `yes` | `user` | コンテキストウィンドウのトークン数。自動コンパクト化のタイミングを決めます。 |
| `model.<id>.description` | `string` | `yes` | `user` | ピッカーに表示される、任意の説明。 |
| `model.<id>.env_http_headers` | `map<string,string>` | `yes` | `user` | 設定されている場合に、環境変数から値が入る HTTP ヘッダー。 |
| `model.<id>.env_key` | `string / string[]` | `yes` | `user` | プロバイダーの API キーを保持する環境変数の名前。 |
| `model.<id>.extra_headers` | `map<string,string>` | `yes` | `user` | このモデルのリクエストごとのヘッダー。 |
| `model.<id>.hidden` | `boolean` | `yes` | `user` | このモデルをピッカーから隠します。`-m` では引き続き使えます。 |
| `model.<id>.inference_idle_timeout_secs` | `number` | `yes` | `user` | このモデルでのストリーミング推論のアイドルタイムアウト。 |
| `model.<id>.max_completion_tokens` | `number` | `yes` | `user` | モデルごとの、完了トークンの最大数。 |
| `model.<id>.max_request_bytes` | `number` | `yes` | `user` | プロバイダーのリクエスト本文の上限。これに収まるよう、インラインの画像が退避されます。未設定の場合は、`[model_providers.<id>]` の値を引き継ぎ、次に `api_backend` の既定値になります。`messages` では 30 MB、それ以外では 50 MiB です。 |
| `model.<id>.max_retries` | `number` | `yes` | `user` | このモデルの推論の再試行回数。 |
| `model.<id>.model` | `string` | `yes` | `user` | API に送られるモデル ID。 |
| `model.<id>.model_family` | `string` | `yes` | `user` | コンパクト化と機能のグループ化に使われる、ファミリー ID。 |
| `model.<id>.model_provider` | `string` | `yes` | `user` | このモデルの、名前つきの `[model_providers.<name>]` のプロバイダー ID。 |
| `model.<id>.mtls_cert_dir` | `string` | `yes` | `user` | モデルのエンドポイントの mTLS のアイデンティティを、`client.crt` と `client.key`、または `tls.crt` と `tls.key` として含むディレクトリ。同じモデルに、HTTPS の `base_url` が 1 つあり、`api_base_url` がない場合を除き、設定は拒否され、リクエストはリダイレクトに従いません。 |
| `model.<id>.name` | `string` | `yes` | `user` | モデルピッカーに表示されるラベル。 |
| `model.<id>.notice` | `table` (`severity` = `info / warning / critical`, `text`, `label`) | `yes` | `user` | このモデルが選択されている間、プロンプトの上に表示されるメッセージ。空の `text` で、このモデルについてはクリアされます。 |
| `model.<id>.query_params` | `map<string,string>` | `yes` | `user` | このモデルのリクエストに付く、追加のクエリパラメーター。 |
| `model.<id>.rate_limit_retry_threshold` | `number` | `yes` | `user` | レート制限されたリクエストの、合計の試行回数の上限。解決された `max_retries` で制限されます。設定されている場合は、別のサブエージェントの 429 待機ループを無効にします。 |
| `model.<id>.reasoning_effort` | `string` | `yes` | `user` | 非推奨のモデルごとの effort。`reasoning_efforts` を使ってください。 |
| `model.<id>.reasoning_efforts` | `array of tables` | `yes` | `user` | このモデルで許可される、推論の effort の値。省略した場合、メニューはエンドポイントの `/v1/models` の行（`reasoning_efforts`。それがなければ `capabilities.reasoning_effort`）から作られます。 |
| `model.<id>.reasoning_summary` | `none / auto / concise / detailed` | `yes` | `user` | このモデルの Responses API の `reasoning.summary`。既定は `concise`。`none` は、それを拒否するエンドポイント（AWS Bedrock Mantle など）向けに、このフィールドを省略します。 |
| `model.<id>.show_model_fingerprint` | `boolean` | `yes` | `user` | プロバイダーのモデルのフィンガープリントがあれば、UI に表示します。 |
| `model.<id>.stream_tool_calls` | `boolean` | `yes` | `user` | モデルごとの、ツール呼び出しのストリーミングのリクエストの形。 |
| `model.<id>.subagent_rate_limit_max_attempts` | `number` | `yes` | `user` | `rate_limit_retry_threshold` が未設定のときの、サブエージェントの 429 待機ループの最大試行回数。既定は 8、最大は 32 で、`0` は待機ループを無効にします。 |
| `model.<id>.supported_in_api` | `boolean` | `yes` | `user` | このカタログのエントリーが、公開 API のモデルとして提供されるかどうか。 |
| `model.<id>.supports_backend_search` | `boolean` | `yes` | `user` | エンドポイントが、Grok がホストするサーバー側の検索ツールをサポートしているかどうか。 |
| `model.<id>.supports_reasoning_effort` | `boolean` | `yes` | `user` | 非推奨。`reasoning_efforts` を使ってください。明示的な `false` は、そのモデルを、エンドポイントや、同じモデルのカタログのエントリーから引き継ぐはずのメニューから外します。 |
| `model.<id>.system_prompt_label` | `string` | `yes` | `user` | モデルごとのシステムプロンプトのアイデンティティのラベル。 |
| `model.<id>.temperature` | `number` | `yes` | `user` | モデルごとのサンプリング温度。 |
| `model.<id>.top_p` | `number` | `yes` | `user` | モデルごとの top_p。 |
| `model.<id>.use_concise` | `boolean` | `yes` | `user` | このモデルに、簡潔なツール説明のパックを使います。 |

### `model_providers`

| キー | 型 / 値 | 要件 | 管理 | 詳細 |
| --- | --- | --- | --- | --- |
| `model_providers.<name>` | `table` | `yes` | `user` | 名前つきの、カスタムのモデルプロバイダーの定義。 |

### `models`

| キー | 型 / 値 | 要件 | 管理 | 詳細 |
| --- | --- | --- | --- | --- |
| `models.agent_type` | `string` | `yes` | `user` | モデルごとの上書きがないモデルのための、フォールバックの agent_type。 |
| `models.allowed_models` | `string[]` | `pin` | `user` | モデルピッカー、既定値、`-m` の glob の許可リスト。`auth_provider_command` とカスタムのモデルエンドポイントが設定されている場合は、`requirements.toml` の外では無視されます。空は、制限なしを意味します。 |
| `models.default` | `string` | `pin` | `user` | 新しいセッションに使われるモデル。`CROK_DEFAULT_MODEL`、`--model`、`-m` でも設定できます。 |
| `models.default_reasoning_effort` | `string` | `yes` | `user` | モデルが対応している場合の、既定のモデルの既定の推論 effort。 |
| `models.disabled_models` | `string[]` | `yes` | `user` | これらのモデル ID を、カタログから削除します。`hidden_models` より優先されます。 |
| `models.extra_headers` | `map<string,string>` | `yes` | `user` | すべてのモデルに適用されるリクエストヘッダー。モデルごとのキーが優先されます。 |
| `models.hidden_models` | `string[]` | `yes` | `user` | これらのモデル ID を、ピッカーから隠します。`-m` では引き続き選べます。 |
| `models.image_description` | `string` | `yes` | `user` | ユーザーが渡した画像を文字に起こすのに使う、ビジョンモデル。 |
| `models.inference_idle_timeout_secs` | `number` | `yes` | `user` | モデルが未設定のままのときの、ストリーミング推論のグローバルなアイドルタイムアウト。 |
| `models.max_completion_tokens` | `number` | `yes` | `user` | モデルが未設定のままのときの、完了トークンの最大数のグローバルな既定値。 |
| `models.max_retries` | `number` | `yes` | `user` | モデルが未設定のままのときの、推論の再試行回数のグローバルな既定値。 |
| `models.prompt_suggestion` | `string` | `yes` | `user` | 次のプロンプトのゴーストテキスト用の、モデルの固定。未設定の場合は、リモートに、次にセッションのモデルにフォールスルーします。 |
| `models.rate_limit_retry_threshold` | `number` | `yes` | `user` | モデルが未設定のままのときの、レート制限されたリクエストの、合計の試行回数のグローバルな上限。解決された `max_retries` で制限されます。設定されている場合は、別のサブエージェントの 429 待機ループを無効にします。 |
| `models.session_summary` | `string` | `yes` | `user` | 互換性のために受け付けられます。セッションのタイトルは、セッションの現在のモデルを使います。 |
| `models.stream_tool_calls` | `boolean` | `yes` | `user` | ツール呼び出しのストリーミングのリクエストの形のグローバルな設定。一部の BYOK のエンドポイントでは、false が必要です。 |
| `models.subagent_rate_limit_max_attempts` | `number` | `yes` | `user` | `rate_limit_retry_threshold` が未設定のときの、サブエージェントの 429 待機ループの試行回数のグローバルな既定値。既定は 8、最大は 32 で、`0` は待機ループを無効にします。 |
| `models.temperature` | `number` | `yes` | `user` | モデルが未設定のままのときの、サンプリング温度のグローバルな既定値。 |
| `models.top_p` | `number` | `yes` | `user` | モデルが未設定のままのときの、top_p のグローバルな既定値。 |
| `models.web_search` | `string` | `pin` | `user` | クライアントの `web_search` ツールが使うモデル。`CROK_WEB_SEARCH_MODEL` でも設定できます。 |

### `path_not_found_hints`

| キー | 型 / 値 | 要件 | 管理 | 詳細 |
| --- | --- | --- | --- | --- |
| `path_not_found_hints` | `boolean` | `yes` | `user` | パスが見つからないエラーに、cwd のリマインダーと、似た名前の候補を加えます。 |

### `paths`

| キー | 型 / 値 | 要件 | 管理 | 詳細 |
| --- | --- | --- | --- | --- |
| `paths.extra_rule_dirs` | `string[]` | `yes` | `user` | 追加のルールディレクトリ（絶対パスまたは `~/…`。それぞれに `*.md` を含む）。ホームのルールの後に読み込まれます。 |
| `paths.extra_skill_dirs` | `string[]` | `yes` | `user` | スキルの注入が `[skills] paths` を優先して無視する、`/import-claude` のスキルのディレクトリを記録します。 |

### `permission`

| キー | 型 / 値 | 要件 | 管理 | 詳細 |
| --- | --- | --- | --- | --- |
| `permission.allow` | `string[]` | `yes` | `user` | `Bash(git *)` のような、簡潔な許可ルール。拒否は確認に、確認は許可に勝ちます。プロジェクトのファイルでも設定できます。 |
| `permission.ask` | `string[]` | `yes` | `user` | 簡潔な確認ルール。プロジェクトのファイルでも設定できます。 |
| `permission.deny` | `string[]` | `yes` | `user` | 簡潔な拒否ルール。プロジェクトのファイルでも設定できます。 |
| `permission.rules` | `array of tables` | `yes` | `user` | 冗長な、アクション/ツール/パターンのオブジェクトのルール。プロジェクトのファイルでも設定できます。 |

### `plugins`

| キー | 型 / 値 | 要件 | 管理 | 詳細 |
| --- | --- | --- | --- | --- |
| `plugins.disabled` | `string[]` | `yes` | `user` | 検出はするが読み込まないプラグインの ID。プロジェクトのファイルでも設定できます。 |
| `plugins.enabled` | `string[]` | `yes` | `user` | 有効にするプラグインの ID。既定でオフのプロジェクトのプラグインに必要です。 |
| `plugins.paths` | `string[]` | `yes` | `user` | 追加のプラグインのディレクトリ。フォルダーが信頼されている場合は、プロジェクトのファイルでも設定できます。 |

### `privacy`

| キー | 型 / 値 | 要件 | 管理 | 詳細 |
| --- | --- | --- | --- | --- |
| `privacy.privacy_banner_acked` | `string` | `—` | `—` | ローカルのプライバシーバナーが閉じられたときの、RFC 3339 の UTC のタイムスタンプ。ページャーは、ユーザーの `config.toml` からのみ読み込みます。 |

### `relay`

| キー | 型 / 値 | 要件 | 管理 | 詳細 |
| --- | --- | --- | --- | --- |
| `relay.enabled` | `boolean` | `yes` | `user` | セッションのリレー同期を有効にします。 |

### `remote`

| キー | 型 / 値 | 要件 | 管理 | 詳細 |
| --- | --- | --- | --- | --- |
| `remote.enabled` | `boolean` | `no` | `user` | このコンピューターが[リモートコントロール](30-remote-control.md)にサインインしている間、そのセッションをミラーし、スマートフォンと Web からのプロンプトを受け付けます。既定は true。`CROK_REMOTE_CONTROL` でも設定できます。実行中のセッションが、数秒ごとに確認します。 |
| `remote.url` | `string` | `no` | `user` | crok に組み込まれているものの代わりに使う、独自のリモートコントロールのリレー（Convex のデプロイの URL、`https://<name>.convex.cloud`）。既定では未設定です。`CROK_REMOTE_URL` でも設定できます。 |

### `sandbox`

| キー | 型 / 値 | 要件 | 管理 | 詳細 |
| --- | --- | --- | --- | --- |
| `sandbox.auto_allow_bash` | `boolean` | `pin` | `user` | サンドボックスのプロファイルがアクティブなときに、bash の権限プロンプトをスキップします。CROK_SANDBOX_AUTO_ALLOW_BASH でも設定できます。 |
| `sandbox.profile` | `off / workspace / read-only / strict / string` | `pin` | `user` | ファイルシステムのサンドボックスのプロファイル。`--sandbox` と CROK_SANDBOX でも設定できます。 |

### `session`

| キー | 型 / 値 | 要件 | 管理 | 詳細 |
| --- | --- | --- | --- | --- |
| `session.auto_compact_threshold_percent` | `integer` | `yes` | `user` | コンテキストの使用量がこのパーセント（0–100）に達したときに、自動でコンパクト化します。 |
| `session.load_envrc` | `boolean` | `yes` | `user` | `.envrc` の変数を bash に注入します。 |

### `shell_environment_policy`

| キー | 型 / 値 | 要件 | 管理 | 詳細 |
| --- | --- | --- | --- | --- |
| `shell_environment_policy.exclude` | `string[]` | `yes` | `user` | bash から除外する環境変数の名前。オーバーレイの許可リストにあります。 |
| `shell_environment_policy.ignore_default_excludes` | `boolean` | `yes` | `user` | 組み込みの環境変数の拒否リストをスキップします。オーバーレイの許可リストにあります。 |
| `shell_environment_policy.include_only` | `string[]` | `yes` | `user` | 設定されている場合、bash はこれらの環境変数の名前だけを引き継ぎます。オーバーレイの許可リストにあります。 |
| `shell_environment_policy.inherit` | `string` | `yes` | `user` | bash が引き継ぐ、親の環境変数の名前。オーバーレイの許可リストにあり、値を注入することはできません。 |
| `shell_environment_policy.set` | `map<string,string>` | `yes` | `user` | 環境変数の値を bash に注入します。オーバーレイの許可リストにはありません。 |

### `skills`

| キー | 型 / 値 | 要件 | 管理 | 詳細 |
| --- | --- | --- | --- | --- |
| `skills.disabled` | `string[]` | `yes` | `user` | 検出はするが有効にしないスキルの名前。 |
| `skills.paths` | `string[]` | `yes` | `user` | 追加のスキルのディレクトリ。 |

### `storage`

| キー | 型 / 値 | 要件 | 管理 | 詳細 |
| --- | --- | --- | --- | --- |
| `storage.cleanup_ttl_days` | `integer` | `yes` | `user` | セッションのフォルダーが削除されるまでに、セッションがアイドルでいられる日数。これより古いメディアとターミナルのログは、ライブのセッションから整理されます。未設定または `0` の場合は、クリーンアップが無効になります。 |

### `subagents`

| キー | 型 / 値 | 要件 | 管理 | 詳細 |
| --- | --- | --- | --- | --- |
| `subagents.enabled` | `boolean` | `pin` | `user` | サブエージェント / タスクツールのマスタースイッチ。他の `subagents.*` キーが設定されていても、既定は true です。CROK_SUBAGENTS や `--no-subagents` でも設定できます。 |
| `subagents.limit_behavior` | `queue / fail` | `yes` | `user` | 同時実行のサブエージェントの上限に達したときの動作。 |
| `subagents.max_concurrent` | `integer` | `yes` | `user` | 同時に実行できるサブエージェントの最大数。 |
| `subagents.max_depth` | `integer` | `yes` | `user` | サブエージェントの入れ子の最大の深さ（1 以上に制限されます）。 |
| `subagents.models.<name>` | `string` | `yes` | `user` | サブエージェントごとの、モデル ID の上書き。 |
| `subagents.toggle.<name>` | `boolean` | `yes` | `user` | 個別のサブエージェントの種類を、有効または無効にします。省略されたエージェントは、既定でオンです。 |

### `telemetry`

| キー | 型 / 値 | 要件 | 管理 | 詳細 |
| --- | --- | --- | --- | --- |
| `telemetry.otel_enabled` | `boolean` | `pin` | `user` | 外部の OTEL のマスタースイッチ。CROK_EXTERNAL_OTEL でも設定できます。 |
| `telemetry.otel_metrics_exporter` | `otlp / console / none` | `pin` | `user` | 外部の OTEL のメトリクスエクスポーター。OTEL_METRICS_EXPORTER でも設定できます。 |
| `telemetry.otel_logs_exporter` | `otlp / console / none` | `pin` | `user` | 外部の OTEL のログエクスポーター。OTEL_LOGS_EXPORTER でも設定できます。 |
| `telemetry.otel_endpoint` | `string` | `pin` | `user` | 外部の OTLP のベースのエンドポイント。OTEL_EXPORTER_OTLP_ENDPOINT でも設定できます。pin は、開発者の環境変数と、リストにないユーザー/管理されたファイルの兄弟の設定を、リストにあるものを除いて取り除きます。 |
| `telemetry.otel_logs_endpoint` | `string` | `pin` | `user` | ログのシグナルの OTLP のエンドポイント（そのまま）。OTEL_EXPORTER_OTLP_LOGS_ENDPOINT でも設定できます。 |
| `telemetry.otel_metrics_endpoint` | `string` | `pin` | `user` | メトリクスのシグナルの OTLP のエンドポイント（そのまま）。OTEL_EXPORTER_OTLP_METRICS_ENDPOINT でも設定できます。 |
| `telemetry.otel_protocol` | `http/protobuf / grpc` | `pin` | `user` | 外部の OTLP のトランスポート。OTEL_EXPORTER_OTLP_PROTOCOL でも設定できます。pin は、シグナルごとのプロトコルの環境変数と、リストにないファイルの兄弟の設定を、リストにあるものを除いて取り除きます。 |
| `telemetry.otel_logs_protocol` | `http/protobuf / grpc` | `pin` | `user` | ログのシグナルの OTLP のプロトコル。OTEL_EXPORTER_OTLP_LOGS_PROTOCOL でも設定できます。 |
| `telemetry.otel_metrics_protocol` | `http/protobuf / grpc` | `pin` | `user` | メトリクスのシグナルの OTLP のプロトコル。OTEL_EXPORTER_OTLP_METRICS_PROTOCOL でも設定できます。 |
| `telemetry.otel_timeout` | `number` | `pin` | `user` | エクスポートのタイムアウト（ミリ秒）。OTEL_EXPORTER_OTLP_TIMEOUT でも設定できます。 |
| `telemetry.otel_metric_export_interval` | `number` | `pin` | `user` | メトリクスのエクスポート間隔（ミリ秒）。OTEL_METRIC_EXPORT_INTERVAL でも設定できます。 |
| `telemetry.otel_certificate` | `string` | `pin` | `user` | コレクター用の、追加の CA 証明書の PEM のパス。OTEL_EXPORTER_OTLP_CERTIFICATE でも設定できます。CA の pin は、エンドポイントを取り除き**ません**。 |
| `telemetry.otel_logs_certificate` | `string` | `pin` | `user` | ログのシグナルの CA の PEM のパス。OTEL_EXPORTER_OTLP_LOGS_CERTIFICATE でも設定できます。 |
| `telemetry.otel_metrics_certificate` | `string` | `pin` | `user` | メトリクスのシグナルの CA の PEM のパス。OTEL_EXPORTER_OTLP_METRICS_CERTIFICATE でも設定できます。 |
| `telemetry.otel_client_certificate` | `string` | `pin` | `user` | mTLS のクライアント証明書の PEM のパス。OTEL_EXPORTER_OTLP_CLIENT_CERTIFICATE でも設定できます。pin は、認証情報のコピー、開発者のエンドポイント、リストにないファイルの兄弟の設定を取り除きます。 |
| `telemetry.otel_client_key` | `string` | `pin` | `user` | mTLS のクライアント鍵の PEM のパス。トークンがこのファイルに置かれることはありません。OTEL_EXPORTER_OTLP_CLIENT_KEY でも設定できます。 |
| `telemetry.otel_logs_client_certificate` | `string` | `pin` | `user` | ログのシグナルの mTLS のクライアント証明書の PEM のパス。OTEL_EXPORTER_OTLP_LOGS_CLIENT_CERTIFICATE でも設定できます。 |
| `telemetry.otel_logs_client_key` | `string` | `pin` | `user` | ログのシグナルの mTLS のクライアント鍵の PEM のパス。OTEL_EXPORTER_OTLP_LOGS_CLIENT_KEY でも設定できます。 |
| `telemetry.otel_metrics_client_certificate` | `string` | `pin` | `user` | メトリクスのシグナルの mTLS のクライアント証明書の PEM のパス。OTEL_EXPORTER_OTLP_METRICS_CLIENT_CERTIFICATE でも設定できます。 |
| `telemetry.otel_metrics_client_key` | `string` | `pin` | `user` | メトリクスのシグナルの mTLS のクライアント鍵の PEM のパス。OTEL_EXPORTER_OTLP_METRICS_CLIENT_KEY でも設定できます。 |
| `telemetry.otel_metrics_include_session_id` | `boolean` | `pin` | `user` | メトリクスに session.id を付けます。OTEL_METRICS_INCLUDE_SESSION_ID でも設定できます。 |
| `telemetry.otel_log_user_prompts` | `boolean` | `pin` | `user` | grok_code.user_prompt のプロンプトのテキストに対する、内容のゲート。OTEL_LOG_USER_PROMPTS でも設定できます。兄弟のゲートを挙げずに、いずれかの内容のゲートを pin すると、省略された兄弟は、既定でオフになります。 |
| `telemetry.otel_log_tool_details` | `boolean` | `pin` | `user` | ツールの引数のプレビュー、パス、そのままの名前に対する、メタデータのゲート。SIEM との結合のためには、オンにすることをお勧めします。OTEL_LOG_TOOL_DETAILS でも設定できます。完全な本文は含まれません。 |
| `telemetry.otel_log_assistant_responses` | `boolean` | `pin` | `user` | grok_code.assistant_response のテキストに対する、内容のゲート。未設定の場合は、requirements で兄弟のゲートが pin されていない限り、otel_log_user_prompts に従います。環境変数だけで OTEL_LOG_USER_PROMPTS=1 を設定した場合は、プロンプトだけのストリームにするには、これを 0 に設定する（または false に pin する）必要があります。OTEL_LOG_ASSISTANT_RESPONSES でも設定できます。 |
| `telemetry.otel_log_tool_content` | `boolean` | `pin` | `user` | tool_input、tool_output、full_command、error_message に対する、本文のゲート。details とは独立で、既定はオフです。CONTENT のみの場合は、そのままの MCP の名前とパスが失われます。OTEL_LOG_TOOL_CONTENT でも設定できます。 |
| `telemetry.trace_upload` | `boolean` | `pin` | `user` | セッションのトレースをアップロードします。requirements の pin が、ユーザーの設定に勝ちます。 |

### `tools`

| キー | 型 / 値 | 要件 | 管理 | 詳細 |
| --- | --- | --- | --- | --- |
| `tools.disable_zdr_incompatible_tools` | `boolean` | `yes` | `user` | ZDR のもとで、xAI がホストする出力を必要とするツールを制限します。CROK_DISABLE_ZDR_INCOMPATIBLE_TOOLS でも設定できます。 |
| `tools.media_gen.max_parallel_image_gen_calls` | `integer` | `yes` | `user` | 1 回のモデルのステップでの、image_gen/image_edit の並列呼び出しの上限。CROK_MAX_PARALLEL_IMAGE_GEN_CALLS でも設定できます。 |
| `tools.media_gen.max_parallel_video_gen_calls` | `integer` | `yes` | `user` | 1 回のモデルのステップでの、video_gen の並列呼び出しの上限。CROK_MAX_PARALLEL_VIDEO_GEN_CALLS でも設定できます。 |
| `tools.respect_gitignore` | `boolean` | `pin` | `user` | true の場合、検索と読み取りのツールは、gitignore されたファイルをスキップします。CROK_RESPECT_GITIGNORE でも設定できます。 |
| `tools.zdr_video_output_s3` | `table` | `yes` | `user` | ZDR の動画の出力用の、チームの S3 バケット。ZDR Video Storage を参照してください。 |

### `toolset`

| キー | 型 / 値 | 要件 | 管理 | 詳細 |
| --- | --- | --- | --- | --- |
| `toolset.ask_user_question.timeout_secs` | `number` | `yes` | `user` | ask_user_question ツールのタイムアウト。 |
| `toolset.bash.auto_background_on_timeout` | `boolean` | `yes` | `user` | フォアグラウンドのタイムアウトが発生したときに、コマンドをバックグラウンドにします。 |
| `toolset.bash.login_shell_capture` | `boolean` | `yes` | `user` | bash のために、ユーザーのログインシェルの環境をキャプチャします。オーバーレイの許可リストにあります。 |
| `toolset.bash.max_timeout_secs` | `number` | `yes` | `user` | モデルが要求する、フォアグラウンドのタイムアウトの上限。 |
| `toolset.bash.output_byte_limit` | `number` | `yes` | `user` | キャプチャされる bash の出力の最大バイト数。 |
| `toolset.bash.timeout_secs` | `number` | `yes` | `user` | フォアグラウンドの bash コマンドのタイムアウト（秒）。 |
| `toolset.browser.allowed_domains` | `string[]` | `yes` | `user` | browser ツールの `navigate` が開いてよいホスト（サブドメインを含む）。未設定の場合は、すべてのホストを許可します。 |
| `toolset.browser.blocked_domains` | `string[]` | `yes` | `user` | `navigate` が拒否するホスト（サブドメインを含む）。 |
| `toolset.browser.executable` | `string` | `yes` | `user` | 実行する Chromium ベースのブラウザー。既定: Chrome、Chromium、Edge、Brave のうち、最初に見つかったもの。 |
| `toolset.browser.file_upload` | `boolean` | `yes` | `user` | セッションの作業ディレクトリ内のファイル向けに、`file_upload` を提供します。既定は true。 |
| `toolset.browser.headless` | `boolean` | `yes` | `user` | ウィンドウなしでブラウザーを実行します（`profile = "crok"` のみ）。既定は false。 |
| `toolset.browser.javascript` | `boolean` | `yes` | `user` | `javascript_exec` を提供します。各スクリプトは、個別に承認されます。既定は true。 |
| `toolset.browser.profile` | `string` | `yes` | `user` | `"user"`: 自分のブラウザーのウィンドウで、最後に使ったプロファイルを使い、アカウントにサインインした状態になります（`chrome://inspect/#remote-debugging` でリモートデバッグを一度オンにします。Chrome がセッションごとに許可を求めます）。`"crok"`: Crok 独自のプロファイルを持つブラウザー。既定は `"user"`。 |
| `toolset.browser.profile_dir` | `string` | `yes` | `user` | 絶対パス。`profile = "crok"` の場合は、ブラウザーのプロファイル（既定は `$CROK_HOME/browser/profile`）。`"user"` の場合は、通常と異なるときの、お使いのブラウザーのユーザーデータフォルダー。 |
| `toolset.file_toolset` | `standard / hashline` | `yes` | `user` | ファイル編集ツールの方式。 |
| `toolset.web_fetch.allowed_domains` | `string[]` | `yes` | `user` | web_fetch のドメインの許可リストの上書き。 |
| `toolset.web_fetch.proxy_endpoint` | `string` | `yes` | `user` | web_fetch の送信用プロキシの URL。CROK_WEB_FETCH_PROXY でも設定できます。 |
| `toolset.web_search.allowed_domains` | `string[]` | `yes` | `user` | クライアントの web_search のドメインの許可リスト。オーバーレイの許可リストにあります。 |
| `toolset.web_search.excluded_domains` | `string[]` | `yes` | `user` | クライアントの web_search のドメインの拒否リスト。オーバーレイの許可リストにあります。 |

### `ui`

| キー | 型 / 値 | 要件 | 管理 | 詳細 |
| --- | --- | --- | --- | --- |
| `ui.approval_mode` | `string` | `yes` | `user` | 非推奨。`ui.permission_mode` を使ってください。 |
| `ui.auto_dark_theme` | `string` | `yes` | `user` | `theme = auto` のときに、ターミナルに表示されるテーマ。 |
| `ui.auto_light_theme` | `string` | `yes` | `user` | 未使用: `theme = auto` のとき、ターミナルは常にダークです。 |
| `ui.cancel_subagents_on_turn_cancel` | `ask / always_stop / always_continue` | `yes` | `user` | 親のターンをキャンセルするときの、実行中のサブエージェントの扱い。 |
| `ui.collapsed_edit_blocks` | `boolean` | `yes` | `user` | 編集を、1 行の +N/-M の要約として表示します。CROK_COLLAPSED_EDIT_BLOCKS でも設定できます。 |
| `ui.combine_queued_prompts` | `boolean` | `yes` | `user` | 連続する通常のフォローアップを、1 つのターンにまとめます。 |
| `ui.compact_mode` | `boolean` | `yes` | `user` | メッセージの余白をより詰めます。`/compact-mode` でも設定できます。 |
| `ui.confirm_before_rewind` | `boolean` | `yes` | `user` | 会話の履歴を巻き戻す前に、確認します。 |
| `ui.dashboard_preview` | `boolean` | `yes` | `user` | ダッシュボードのプレビューと返信パネルが、既定で表示されます（`/settings` の外観）。 |
| `ui.contextual_hints.image_input` | `boolean` | `yes` | `user` | モデルが画像を受け付けるときの、クリップボードの画像の貼り付けのヒント。 |
| `ui.contextual_hints.plan_mode` | `boolean` | `yes` | `user` | 計画のようなプロンプトに、プランモード（Shift+Tab）を提案します。 |
| `ui.contextual_hints.send_now` | `boolean` | `yes` | `user` | ターンの途中でフォローアップをキューに入れた後、空のプロンプトで Enter を押すと、すぐに送信されます。 |
| `ui.contextual_hints.small_screen` | `boolean` | `yes` | `user` | 短いターミナルで、`/compact-mode` を提案します。 |
| `ui.contextual_hints.ssh_wrap` | `boolean` | `yes` | `user` | SSH にクリップボードの出力先がないときに、`crok wrap` を勧めます。 |
| `ui.contextual_hints.undo` | `boolean` | `yes` | `user` | Ctrl+Z で、消去されたプロンプトの下書きを復元するヒント。 |
| `ui.contextual_hints.word_select` | `boolean` | `yes` | `user` | 折りたたみ/ナビゲーションの選択でダブルクリックした後に、設定の単語選択を案内します。 |
| `ui.cursor_blink` | `boolean` | `yes` | `user` | ブロックカーソルを、点滅（true）または点灯のまま（false）に固定します。未設定の場合は、ターミナルに従います。 |
| `ui.default_selected_permission` | `string` | `yes` | `user` | セッションの最初のプロンプトで、あらかじめ選択される承認の行。CROK_DEFAULT_SELECTED_PERMISSION でも設定できます。 |
| `ui.display_refresh.auto_cadence_enabled` | `boolean` | `yes` | `user` | ストリームとスクロールの間隔を、ディスプレイのリフレッシュレートに合わせます。CROK_DISPLAY_REFRESH_AUTO_CADENCE でも設定できます。 |
| `ui.follow_up_behavior` | `queue / steer` | `yes` | `user` | ターンの途中のフォローアップの扱い。 |
| `ui.fork_secondary_model` | `string` | `yes` | `user` | フォークするときの、2 つ目のエージェントのモデル。既定は、メインの既定のモデルです。 |
| `ui.group_tool_verbs` | `boolean` | `yes` | `user` | 連続する読み取り/検索/一覧のツールの行を、まとめます。CROK_GROUP_TOOL_VERBS でも設定できます。 |
| `ui.hunk_tracker_mode` | `agent_only / all_dirty / off` | `yes` | `user` | ファイル変更のハンクの追跡。CROK_HUNK_TRACKER と `--hunk-tracker-mode` でも設定できます。 |
| `ui.invert_scroll` | `boolean` | `yes` | `user` | 縦スクロールの向きを反転します。CROK_INVERT_SCROLL でも設定できます。 |
| `ui.keep_text_selection` | `flash / hold / word_select` | `yes` | `user` | アプリ内の選択: 短い点滅、保持、またはダブルクリックでの単語選択。 |
| `ui.max_thoughts_width` | `number` | `yes` | `user` | 思考パネルの桁幅（40–500）。 |
| `ui.mouse_reporting_toggle` | `boolean` | `yes` | `user` | スクロールバックでの Ctrl+R で、ターミナルのマウスキャプチャを切り替えます。CROK_MOUSE_REPORTING_TOGGLE でも設定できます。 |
| `ui.page_flip_on_send` | `boolean` | `yes` | `user` | 送信したプロンプトを、ビューポートの先頭に合わせます。 |
| `ui.permission_mode` | `default / ask / auto / always-approve` | `yes` | `user` | ツールの権限の既定の動作。エンタープライズでのロックには、requirements.toml を使います。 |
| `ui.prompt_suggestions` | `boolean` | `yes` | `user` | 各ターンの後の、次のプロンプトのゴーストテキスト。CROK_PROMPT_SUGGESTIONS でも設定できます。リモートのキルスイッチで、多数のマシンで一斉に無効にできます。 |
| `prompt_suggestions.max_output_tokens` | `number` | `yes` | `user` | 提案の呼び出しの、表示される出力のトークン数。16〜256 に制限され、既定は 64 で、推論には別に予備があります。リモートから上書きできます。 |
| `prompt_suggestions.temperature` | `number` | `yes` | `user` | 提案の呼び出しのサンプリング温度（既定は 0.2）。リモートから上書きできます。 |
| `prompt_suggestions.reasoning_effort` | `none / minimal / low / medium / high` | `yes` | `user` | 提案の呼び出しの推論の effort。既定と `none` は推論を無効にし、それ以外の値は、モデルが対応する effort を使います。リモートから上書きできます。 |
| `ui.remember_tool_approvals` | `boolean` | `yes` | `user` | ツールごとの「常に許可」のオプションを表示します。CROK_REMEMBER_TOOL_APPROVALS でも設定できます。 |
| `ui.render_mermaid` | `auto / on / off` | `yes` | `user` | mermaid のフェンスの表示方法: クリックして開ける行か、生のソース。 |
| `ui.screen_mode` | `fullscreen / minimal` | `yes` | `user` | 素の `crok` の既定のレンダリングモード。再起動が必要です。 |
| `ui.scroll_lines` | `integer` | `yes` | `user` | スクロールの 1 目盛りあたりの行数（1–10）。CROK_SCROLL_LINES でも設定できます。 |
| `ui.scroll_mode` | `auto / wheel / trackpad` | `yes` | `user` | スクロール入力の分類。CROK_SCROLL_MODE でも設定できます。 |
| `ui.scroll_speed` | `integer` | `yes` | `user` | マウス/トラックパッドのスクロール速度の倍率（1–100）。CROK_SCROLL_SPEED でも設定できます。 |
| `ui.show_thinking_blocks` | `boolean` | `yes` | `user` | ストリーミング中に、思考/推論のブロックを表示します。CROK_SHOW_THINKING_BLOCKS でも設定できます。 |
| `ui.show_timeline` | `boolean` | `yes` | `user` | スクロールバーの代わりに、ターンごとの目盛りのレールを表示します。 |
| `ui.show_timestamps` | `boolean` | `yes` | `user` | メッセージの横に、時刻を表示します。`/timestamps` でも設定できます。 |
| `ui.simple_mode` | `boolean` | `yes` | `user` | true の場合は readline のプロンプト編集、false の場合は実験的な vim のプロンプトキー。 |
| `ui.status_line.command` | `string` | `yes` | `user` | `command` のステータス行のスクリプト。キャンペーンはこのパスを取り除きますが、requirements のレイヤーは、引き続きそれをマージします。 |
| `ui.status_line.type` | `disabled / command` | `yes` | `user` | ショートカットバーの上の、任意のステータス行。既定ではオフです。ステータス行のユーザーガイドを参照してください。 |
| `ui.theme` | `string` | `yes` | `user` | カラーテーマの名前、または `auto`/`system`: ターミナルではダーク、Crok Desktop では OS に従います。`/theme` と CROK_THEME でも設定できます。 |
| `ui.ui_theme` | `string` | `yes` | `user` | `ui.theme` の従来のエイリアス。 |
| `ui.vim_mode` | `boolean` | `yes` | `user` | プロンプトではなく、スクロールバックでの Vim キー。`/vim-mode` でも設定できます。 |
| `ui.voice_capture_mode` | `hold / toggle` | `yes` | `user` | 押している間だけ話すか、押して切り替える音声キャプチャ。 |
| `ui.voice_keybind_enabled` | `boolean` | `yes` | `user` | 音声ディクテーション用の Ctrl+Space / F8 を有効にします。false でも、`/voice` は使えます。 |
| `ui.voice_stt_language` | `string` | `yes` | `user` | 音声認識の言語コード、または `auto`。そのセッションでは、`[voice].language` を上書きします。 |
| `ui.yolo` | `boolean` | `pin` | `user` | ツール呼び出しを常に承認します。requirements は false に pin でき、`--yolo` をブロックできます。 |

### `version_overrides`

| キー | 型 / 値 | 要件 | 管理 | 詳細 |
| --- | --- | --- | --- | --- |
| `version_overrides` | `array of tables` | `yes` | `user` | マージの前に適用される、CLI のバージョンごとの設定のパッチ。`[[version_overrides]]` を参照してください。 |

### `voice`

| キー | 型 / 値 | 要件 | 管理 | 詳細 |
| --- | --- | --- | --- | --- |
| `voice.api_base` | `string` | `yes` | `user` | 音声認識の HTTPS API のルート。未設定の場合は、`[endpoints].xai_api_base_url` を引き継ぎます。 |
| `voice.language` | `string` | `yes` | `user` | 優先する音声認識の言語のカタログコード、または `auto`。 |
| `voice.sample_rate` | `number` | `yes` | `user` | 音声認識のキャプチャのレート（Hz）。 |

### `workflows`

| キー | 型 / 値 | 要件 | 管理 | 詳細 |
| --- | --- | --- | --- | --- |
| `workflows.enabled` | `boolean` | `yes` | `user` | ワークフローを有効にします。 |

### `worktree`

| キー | 型 / 値 | 要件 | 管理 | 詳細 |
| --- | --- | --- | --- | --- |
| `worktree.auto_gc` | `table` | `yes` | `user` | ワークツリーの自動ガベージコレクションのポリシー。 |

## managed_config.toml

`managed_config.toml` は、上の表のすべてのキーを受け付けます。多数のマシン向けの既定値を設定するので、開発者自身の `config.toml` がこれを上書きします。人が調整できるようにしたい値にはこれを、そうでない値には `requirements.toml` を使ってください。

このルールには、1 つ例外があります。

| キー | 動作 |
| --- | --- |
| `features.remote_fetch` | 管理された値が、開発者の値に勝ちます。 |

Crok Build は、最初に `/etc/grok/managed_config.toml` を読み込み、次に、コンソールが同期を保つ `$CROK_HOME/managed_config.toml` を読み込みます。2 つ目の値が、1 つ目の値を置き換えます。

上の表の**管理**列が、キーごとの答えです。`fleet` は多数のマシン向けの値が優先されること、`user` はユーザーのファイルが優先されること、`—` はこのファイルが無視されることを意味します。

## requirements.toml

`requirements.toml` は、管理者が強制するファイルです。場所: `$CROK_HOME/requirements.toml`（署名つきのキャッシュ）、次に `/etc/grok/requirements.toml`、次に macOS MDM の `ai.x.grok`。`config.toml` の表の**要件**列には、このファイルが受け付ける `config.toml` のすべてのキー（`pin` または `yes`）が挙げられています。省略されたキーは、制約されないままです。

次のキーは、`requirements.toml` にのみ存在します。

| キー | 型 / 値 | 既定値 | 詳細 |
| --- | --- | --- | --- |
| `fail_closed` | `boolean` | `false` | 署名つきの requirements や version_overrides を適用できないときに、起動を拒否します。既定は false。 |
| `features.image_edit` | `boolean` | — | image_edit の利用可否を pin します。requirements のみです。ユーザーのファイルのエントリーは認識されず、未設定の場合は、リモートで設定された既定値が残ります。 |
| `ui.disable_bypass_permissions_mode` | `boolean` | — | 常に承認をオフにしたままロックします。このロックは、requirements のレイヤーからのみ強制されます。ユーザーまたは管理されたファイルでの true は、無視されます。 |

`allow_managed_hooks_only`（[フック](10-hooks.md#allow-only-managed-hooks)を参照）のようなポリシーの pin や、MCP とマーケットプレイスのリスト（[プラグイン](09-plugins.md#restrict-which-mcp-servers-can-run)を参照）は、`requirements.toml` でも `managed_config.toml` でも受け付けられ、常に厳しくする方向にのみ働きます。

`[[hooks.<Event>]]` のテーブルは、すべての設定ファイルで受け付けられます。署名つきの requirements のキャッシュと、root が所有する `/etc/grok` のファイルからのフックは、強制されます。[フック](10-hooks.md#enforced-hooks)を参照してください。

## 設定が拒否されたときに起こること

| 状況 | Crok Build の動作 |
| --- | --- |
| 開発者が、あなたが pin したキーを設定した | pin された値が適用されます。`crok inspect` に、寄与した requirements ファイルが表示されます。 |
| 開発者が、あなたが `managed_config.toml` で配布したキーを設定した | `features.remote_fetch` を除き、開発者の値が適用されます。保持させたい場合は、代わりにそのキーを pin してください。 |
| `requirements.toml` がない、または署名が検証できない | pin は適用されず、Crok Build は、それなしで起動します。代わりに起動を拒否するには、`fail_closed = true` を設定します。 |
| pin されたキーが、このバージョンが認識しない値を指している | そのキーは無視され、ファイルの残りは引き続き適用されます。 |

## 有効な設定を確認する

開発者のマシンで `crok inspect` を実行します。requirements と管理されたレイヤーを含め、寄与したすべての設定ファイルが一覧表示されるので、適用されていないポリシーが、1 つのコマンドで見えるようになります。
