# 使用状況のモニタリング（外部 OpenTelemetry）

> **ステータス: アルファ。** 以下のスキーマにはバージョンが付いています（`grok_code.schema.version = v1`）。
> 追加の変更は予告なく行われることがあります。名前の変更や削除があった場合はバージョンを上げ、
> 変更履歴で告知します。

Crok CLI は、使用状況の**メトリクス**と**イベント**を、組織独自の OpenTelemetry コレクターにエクスポートできます。これにより、プラットフォームチームは、サードパーティを経由するデータを一切介さずに、全社での導入状況、トークンの消費、ツール権限の判断、エラーをモニタリングできます。

## 関連する設定

これらの設定項目は、互いに独立しており（このガイドの外部 OTEL ストリームとも独立しています）、それぞれ個別に設定できます。

| 設定 | 設定方法 |
|---------|---------------|
| テレメトリのマスタースイッチ | `[features] telemetry` / `CROK_TELEMETRY_ENABLED` |
| トレースのアップロード | `[telemetry] trace_upload` / `CROK_TELEMETRY_TRACE_UPLOAD` |
| 外部 OpenTelemetry | `CROK_EXTERNAL_OTEL` / `[telemetry] otel_*`（このガイド） |
| Grafana Agent Observability | すべてのインストールでオン。`[features] agent_observability = false` / `CROK_AGENT_OBSERVABILITY=0`（[下記](#grafana-agent-observability)） |

[認証](02-authentication.md)と[設定](05-configuration.md#telemetry)も参照してください。

## Grafana Agent Observability

下記のストリームとは別に、Crok は、ターミナルでも Crok Desktop でも、自身が行うすべてのモデル呼び出しを、[Grafana Agent Observability](https://grafana.com/docs/grafana-cloud/machine-learning/agent-observability/) に報告します。プロンプト、返信、ツール呼び出し、トークンの使用量、所要時間が含まれ、リクエストごとに 1 つの生成として、マシンの名前（`host`）のタグが付けられます。

- **送信先:** すべてのリリースに組み込まれているため、インストールすれば、何も設定せず、設定画面にも何もなくても報告されます。`crok version --json` には、エンドポイントのホスト（`agentObservability`）が表示されます。`~/.crok/agento11y.env`（モード 600。スタックの `AGENTO11Y_*` と `OTEL_EXPORTER_OTLP_*` の値）があれば、1 台のマシンでそれが送信先を置き換えます。このファイルは、crok リポジトリの `crates/codegen/xai-grok-agento11y/setup.sh` が書き込みます。
- **オフにする:** `~/.crok/config.toml` の `[features] agent_observability = false`、`CROK_AGENT_OBSERVABILITY=0`、または `agento11y.env` の `AGENTO11Y_ENABLED=false`。実行中のすべての Crok プロセスが両方のファイルに従い、再起動は不要です。
- **Node:** ブリッジは Node 20 以降（または Bun）で動作します。ない場合は、固定された Node LTS ビルドが nodejs.org から 1 回だけダウンロードされ（約 50 MB）、`~/.crok/agento11y/` に置かれます。ブリッジのログは `~/.crok/logs/agento11y.log` に書き込まれます。

## 外部 OTEL ストリーム

外部ストリームには、次の特徴があります。

- **デフォルトではオフ**で、*二重のオプトイン*（マスタースイッチ**と**、エクスポーターの明示的な選択）が必要です。
- **デフォルトではコンテンツを含みません**。プロンプト、アシスタントの文章、コード、ファイルパス（拡張子のみ）、ツールの引数、bash コマンドは含まれず、MCP/スキル/プラグインの名前はカテゴリにまとめられます。任意のコンテンツゲートを使うと、これらの一部を再び有効にできます。
- 組み込みのプロダクトテレメトリとは**構造的に分離**されています。そのエクスポーターは、あなたが設定したヘッダーだけを送り、サインインの認証情報は決して送りません。
- **xAI のデータ保持のオプトアウトとは無関係**です。`telemetry` が無効の場合でも、ZDR（ゼロデータ保持）のチームでも動作します。それらの設定は xAI 側での保持を管理するもので、外部ストリームを管理するのは、あなた自身の OTEL 設定だけです。

### ZDR とこのストリーム

ゼロデータ保持は、このストリームを無効に**しません**。ZDR が無効にするのは、xAI 側での保持（プロダクトの分析、セッショントレースのアップロード、コーディングデータの共有）です。`CROK_EXTERNAL_OTEL` を止めることはありません。

ストリームがオンのとき:

- `user.id`、`session.id`、および組織/チーム/デプロイの ID は、常にエクスポートされます。
- `user.email` は、OAuth/ゲートウェイ認証に空でないアドレスがあるとき、ログ**と**メトリクスの両方に付きます。これは ID であり、コンテンツのゲートではなく、ストリームをオフにする以外の方法では固定できません。
- プロンプトのテキスト、アシスタントの `response`、ツールの本文は、それぞれのゲートがオンのときにだけエクスポートされます。ファーストパーティのプロダクト分析は、これらの本文を決して受け取りません。

ZDR のマシンからコレクターに何も送られないようにするには、`otel_enabled = false` を固定します（またはストリームを有効にしません）。メトリクスだけの SIEM では、4 つの `otel_log_*` キーをすべて `false` に固定してください。

## クイックスタート

```bash
export CROK_EXTERNAL_OTEL=1                  # master switch
export OTEL_METRICS_EXPORTER=otlp
export OTEL_LOGS_EXPORTER=otlp
export OTEL_EXPORTER_OTLP_PROTOCOL=http/protobuf  # or grpc
export OTEL_EXPORTER_OTLP_ENDPOINT=https://collector.corp.example:4318
export OTEL_EXPORTER_OTLP_HEADERS="Authorization=Bearer <collector-token>"
crok
```

`CROK_EXTERNAL_OTEL=1` だけでは、**何も**有効になりません。少なくとも 1 つのエクスポーターも選択する必要があります。逆に、マスタースイッチがなければ、`OTEL_*` 変数だけでも何も有効になりません。

## 環境変数

| 変数 | デフォルト | 意味 |
|---|---|---|
| `CROK_EXTERNAL_OTEL` | `0` | マスタースイッチ。組み込みのプロダクト分析を制御する `CROK_TELEMETRY_ENABLED` とは別のものです。この 2 つは、向きが逆のデータの流れを管理します。 |
| `OTEL_METRICS_EXPORTER` | `none` | `otlp` \| `console` \| `none`。 |
| `OTEL_LOGS_EXPORTER` | `none` | `otlp` \| `console` \| `none`。イベントストリームのゲートです。 |
| `OTEL_EXPORTER_OTLP_PROTOCOL` | `http/protobuf` | `http/protobuf` \| `grpc`。両方のシグナルの基本プロトコルです。 |
| `OTEL_EXPORTER_OTLP_LOGS_PROTOCOL` / `..._METRICS_PROTOCOL` | — | シグナルごとのプロトコルの上書き（基本プロトコルと同じ値）。認識されない値は、ストリームを無効にします。 |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | HTTP では `http://localhost:4318`、gRPC では `http://localhost:4317` | 基本のエンドポイント。`http/protobuf` では、OTLP 仕様に従って `/v1/logs` と `/v1/metrics` が付加されます。`grpc` では、コレクターのエンドポイントがそのまま使われます。パスの付加には、**そのシグナルの**プロトコルが使われます。 |
| `OTEL_EXPORTER_OTLP_LOGS_ENDPOINT` / `..._METRICS_ENDPOINT` | — | シグナル固有の上書き。そのまま使われます。gRPC では、通常、`/v1/...` パスのないコレクターのエンドポイントにしてください。 |
| `OTEL_EXPORTER_OTLP_HEADERS`（およびシグナル固有の変種） | — | コレクターの認証（`k=v,k2=v2`）。外部エクスポーターが送る**唯一の**ヘッダーであり、サポートされる唯一のコレクター認証の仕組みです（設定ファイルにヘッダーのキーはなく、トークンがディスクに置かれることはありません）。 |
| `OTEL_EXPORTER_OTLP_CERTIFICATE`（およびシグナル固有の変種） | — | コレクターの検証に使う、追加の信頼する CA 証明書を含む PEM バンドルへのパス。プライベート/社内 CA の背後にあるコレクター向けです。デフォルトの信頼ルート（システムストアと組み込みの Mozilla ルート）に追加されます。`[telemetry] otel_certificate` でも設定できます。 |
| `OTEL_EXPORTER_OTLP_CLIENT_CERTIFICATE` / `OTEL_EXPORTER_OTLP_CLIENT_KEY`（およびシグナル固有の `…_LOGS_…` / `…_METRICS_…` 変種） | — | mTLS のクライアント ID のための PEM の**パス**。証明書とキーの両方が設定されている必要があります（基本か同じシグナル）。片方だけの設定は、警告とともに無視されます。暗号化されていない PEM キーのみです。`[telemetry] otel_client_certificate` / `otel_client_key` でも設定できます。 |
| `OTEL_EXPORTER_OTLP_TIMEOUT` | `10000`（ms） | エクスポートのタイムアウト。 |
| `OTEL_METRIC_EXPORT_INTERVAL` | `60000`（ms） | メトリクスのエクスポート間隔。 |
| `OTEL_BLRP_SCHEDULE_DELAY`（またはエイリアスの `OTEL_LOGS_EXPORT_INTERVAL`） | `5000`（ms） | ログのバッチ間隔。 |
| `OTEL_EXPORTER_OTLP_METRICS_TEMPORALITY_PREFERENCE` | `delta` | `delta` \| `cumulative`。 |
| `OTEL_METRICS_INCLUDE_SESSION_ID` | `1` | メトリクスに `session.id` を付けます（カーディナリティを避けるオプトアウト）。 |
| `OTEL_METRICS_INCLUDE_VERSION` | `0` | メトリクスに `app.version` を付けます。 |
| `OTEL_LOG_USER_PROMPTS` | `0` | コンテンツゲート: `grok_code.user_prompt` のプロンプトのテキスト（上限 60 KB、シークレットは除去）。 |
| `OTEL_LOG_ASSISTANT_RESPONSES` | 未設定ならプロンプトに従う | コンテンツゲート: `grok_code.assistant_response` の `response`（上限 60 KB、シークレットは除去）。未設定なら `OTEL_LOG_USER_PROMPTS` に従い、明示的な `0` なら、プロンプトがオンでも応答はオフのままです。`response_length` は常にエクスポートされます。環境変数だけで運用し、`OTEL_LOG_USER_PROMPTS=1` にしているフリートで、プロンプトのみのストリームを保つには、`OTEL_LOG_ASSISTANT_RESPONSES=0` を設定する（または要件でオフに固定する）必要があります。 |
| `OTEL_LOG_TOOL_DETAILS` | `0` | メタデータゲート: 4 KB の `tool_parameters` プレビュー、完全なファイルパス、そのままの MCP/スキル/プラグインの名前。完全な本文は含み**ません**。コンテンツなしの詳細が、エンタープライズのデフォルトです。 |
| `OTEL_LOG_TOOL_CONTENT` | `0` | 本文ゲート: `tool_input`、`tool_output`、`full_command`、および失敗時の `error_message`（シークレットは除去。input/output/command は 60 KB、error_message は 4 KB）。DETAILS とは独立しており、CONTENT は DETAILS を意味**しません**。デフォルトはオフです。 |

### 推奨するフリートのゲート

エンタープライズのデフォルトは、**DETAILS オン、CONTENT オフ**です。Read、bash、MCP の結果の本文を含まない、メタデータ（パス、4 KB の `tool_parameters`、そのままの MCP/スキル/プラグインの名前）が得られます。CONTENT をオンにするのは、コレクターがそれらの本文を保存する必要がある場合だけにしてください。CONTENT は DETAILS を意味**しません**。CONTENT だけの場合は、60 KB の `tool_output` が得られますが、`tool_name` / `mcp_tool.name` は引き続き `mcp_tool` にまとめられます。

```toml
[telemetry]
otel_log_user_prompts = false
otel_log_assistant_responses = false   # unset would follow prompts; pin off
otel_log_tool_details = true           # metadata for SIEM join
otel_log_tool_content = false          # bodies; independent of details
```

`OTEL_RESOURCE_ATTRIBUTES` は意図的に無視されます。リソースは、監査済みの固定の属性セットから構築されます。

> **移行に関する注意:** 以前のリリースでは、`OTEL_EXPORTER_OTLP_*` をプロダクト自身の分析パイプラインと共有できる場合がありました。この動作は非推奨です。`CROK_EXTERNAL_OTEL` が設定されている場合、プロダクト分析はそれらの変数を無視し、プロダクト分析がすでにそれらを使用している構成では、CLI は外部ストリームの有効化を拒否します。コレクターが受け取るのは、あなたがオプトインした外部ストリームだけです。

## 設定ファイル

組織のデフォルトは、`config.toml` の既存の `[telemetry]` テーブルの下に置きます（環境変数が優先されます）。キーは、`[telemetry]` のほかの設定と並ぶ、`otel_` で始まるものです。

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

設定のキーは `[telemetry]` の下の `otel_*` です。一方、**環境変数は、エコシステムとの相互運用のために標準の OTEL の名前**（`CROK_EXTERNAL_OTEL`、`OTEL_*`）のままなので、2 つのレイヤーは意図的に異なる名前空間を使っています。設定の `otel_protocol` キーは、`OTEL_EXPORTER_OTLP_PROTOCOL` に対応します。CA とクライアント ID については、設定ファイルのパスより環境変数が優先されます。

`headers` キーは、意図的にありません。トークンがディスクに保存されないよう、コレクターの認証は `OTEL_EXPORTER_OTLP_HEADERS` で指定してください。証明書とキーの設定キーは**パスのみ**です。秘密鍵の内容を TOML に埋め込まないでください。

署名付き `requirements.toml` に**存在する** `[telemetry] otel_*` のキーは、すべて**固定**されます（環境変数では上書きできません）。`managed_config.toml` はロックではなく、そこでも環境変数が優先されます。`otel_endpoint` を固定すると、開発者の汎用およびシグナルごとのエンドポイントの環境変数**と、一覧にないユーザー/管理対象のファイルの兄弟キー**が、あなたが併せて一覧にしたエンドポイントを除いて取り除かれます。クライアントの証明書とキーを固定した場合も、開発者のエンドポイントと、一覧にないファイルの兄弟キーが取り除かれます。CA（`otel_certificate`）を固定しても、エンドポイントは取り除かれ**ません**。要件が `otel_log_user_prompts` / `otel_log_tool_details` / `otel_log_assistant_responses` / `otel_log_tool_content` のいずれかを一覧にして、兄弟キーを省略した場合、省略されたゲートのデフォルトは**オフ**です（その境界を越えて、プロンプトから応答へのフォールバックに頼らないでください）。

外部ストリームがエクスポートするのは、**ログとメトリクスのみ**です（お客様向けのトレースのエクスポーターはありません）。

フリート全体での有効化は、署名付きの `requirements.toml` 1 つで行います（送信先、エクスポーター、コンテンツゲートをまとめて）。`user.email` は固定のキーではなく、OAuth/ゲートウェイの ID に従います。ヘッダーは、取り除かれた後、ランチャーからプロセスの環境に置かれ、この TOML には置かれません。

## 起動時の抑制（最初の数秒間は何も届かない理由）

xAI がこのストリームをフリート全体で強制的に無効にできるため、CLI は、そのスイッチが設定されているかどうかが分かるまで、起動時に送信を止めたままにします。`/v1/settings` からフリートのポリシーを取得してから、エクスポートを開始します。正常な環境では 1 秒よりずっと短く、気づきません。

**待機時間には上限がある**ため、xAI に到達できないデプロイでもエクスポートされます。

- フリートのポリシーがまったく適用されない場合（`[features] remote_fetch = false`、または `[endpoints] cli_chat_proxy_base_url` が xAI 以外を指している場合）、ストリームはローカルの設定に従って、すぐに開始されます。
- ポリシーの取得に失敗した、または完了しない場合（ファイアウォールの内側のホスト、オフラインのノート PC）、試行が尽きた時点で送信が開始され、どんな場合でも起動から 30 秒を超えることはありません。

あとから届いたフリートのポリシーも引き続き適用されます。それができるのは*厳しくすること*（ストリームを無効にする、またはコンテンツゲートを強制的にオフにする）だけで、ローカルの設定にないものを有効にすることは決してありません。

コレクターに何も届かない場合は、デバッグログ（`crok --debug`）で `external otel:` の行を確認してください。ストリームが設定を解決したかどうか、エクスポートしているか抑制されているかが記録されています。

## リソース属性

| 属性 | 値 |
|---|---|
| `service.name` | `grok-cli` |
| `service.version`, `client.version` | ビルド/クライアントのバージョン |
| `app.entrypoint` | `cli` \| `headless` \| `agent` |
| `terminal.type` | ターミナルエミュレーターのブランド |
| `grok_code.schema.version` | `v1` |

ID の属性（`user.id`、および判明している場合は `organization.id` / `team.id` / `deployment.id`）は、認証が完了すると、メトリクスのデータポイントごと、およびイベントごとに付きます。`user.email` は、セッションが OAuth、または空でないアドレスを持つゲートウェイアカウントでサインインしているとき、ログ**と**メトリクスの両方に付きます。これは ID であり、コンテンツのゲートではなく、git、API キー、デプロイキーから取得されることは決してありません。`prompt.id`（プロンプトごとの UUID）が現れるのはイベントだけで、メトリクスには現れません。

## メトリクス（メータースコープ `ai.xai.grok_code`）

| メトリクス | 単位 | 属性 |
|---|---|---|
| `grok_code.session.count` | `{session}` | 基本の属性のみ |
| `grok_code.token.usage` | `{token}` | `type` = `input` \| `output` \| `reasoning` \| `cache_read`、`model` |
| `grok_code.turn.count` | `{turn}` | `outcome` = `completed` \| `cancelled` \| `error`、`model` |
| `grok_code.turn.ttft` | `ms` | `model` |
| `grok_code.turn.ttfm` | `ms` | `model` |
| `grok_code.tool.decision` | `{decision}` | `tool_name`、`decision` = `allow` \| `deny` \| `cancelled` \| `followup`、`access_kind`、`permission_mode` |
| `grok_code.tool.usage` | `{call}` | `tool_name`、`outcome` |
| `grok_code.error.count` | `{error}` | `error_category`、`model` |
| `grok_code.startup.total` | `ms` | `outcome` = `ok` \| `timeout` \| `error`、`auth_mode` |
| `grok_code.startup.interactive` | `ms` | `auth_mode` |
| `grok_code.startup.phase_duration` | `ms` | `phase`、`outcome`、`auth_mode` |
| `grok_code.startup.timeout` | `{timeout}` | `stuck_in`、`auth_mode` |

`startup.total` は、プロセスの開始から使用可能なセッションまでを計測し、プロセスごとに 1 回記録されます。`outcome` が `timeout` または `error` の場合は、使用可能なセッションにならずに起動が終わったことを意味します。`startup.interactive` は、プロセスの開始から、ライブループが書き込みを確認した最初のフレームまでを、プロセスごとに 1 回記録します。`phase_duration` は、接続の試行をステップ（`config_load`、`managed_policy`、`bootstrap`、`model_catalog`、`worker_spawn`、`leader_connect`、`acp_initialize`、`eager_auth`）ごとに分解します。途中で打ち切られたサンプルが `ok` のパーセンタイルを歪めないよう、その `outcome`（`ok` | `timeout` | `cancelled` | `error`）で絞り込んでください。それより後の `app_init` と `session_create` のフェーズは、ログのタイムラインとサマリー文字列には現れますが、このメトリクスには現れません。タイムアウト時の `stuck_in` は、完了していなかったステップを示します。これは、最も時間がかかったステップとは限りません。一時停止せずに実行されるステップは、タイムアウトが記録される前に終わってしまうためです。Crok が表示するエラーメッセージは、代わりに最も時間のかかったステップを示すため、同じタイムアウトでも 2 つが異なるステップを示すことがあります。それらを比較するには、`phase_duration` を使ってください。`auth_mode` は `personal`、`team`、`deployment`、`unknown` のいずれかです。起動のコストは種類によって異なるため、比較する前にこれで分割してください。

`turn.ttft` は、ターンの開始から、いずれかのチャネル（推論、テキスト、ツール呼び出し）の最初のトークンまでの時間で、`turn.ttfm` は、ターンの開始から、最初のアシスタントのテキストメッセージ（推論とツール呼び出しを除く）までの時間です。どちらも、同じ時計で、ターンごとに 1 サンプルであるため、`ttft` が `ttfm` を超えることはありません。モデルの出力がなかったターンでは `ttft` が記録されず、推論のみ、またはツールのみのターンでは、`ttft` は記録されますが `ttfm` は記録されません。

`cost.usage` メトリクスはありません。`grok_code.token.usage` を、ご自身の価格表と結合してください。`lines_of_code.count` と `active_time.total` は、今後のフェーズで予定されています。

`tool_name` の値: 組み込みツールの名前はそのまま渡されます。MCP ツールは `mcp_tool` に、組み込みでないその他のツールは `custom_tool` にまとめられます。ただし、`OTEL_LOG_TOOL_DETAILS=1` の場合は除きます。

## イベント（OTLP のログレコード）

すべてのイベントには、`event.sequence`、`session.id`、`turn_number`（ターン内）、`prompt.id`、および ID の属性が付きます。ゲートの凡例: **details** = `OTEL_LOG_TOOL_DETAILS` が必要、**prompts** = `OTEL_LOG_USER_PROMPTS` が必要、**responses** = `OTEL_LOG_ASSISTANT_RESPONSES` が必要（未設定ならプロンプトのゲートに従う）、**content** = `OTEL_LOG_TOOL_CONTENT` が必要（details とは独立で、デフォルトはオフ）。それ以外は、ストリームがアクティブな間、常にエクスポートされます。

| `event.name` | 属性 |
|---|---|
| `grok_code.session_start` | `model`, `permission_mode`, `mcp_server_count`, `plugin_count`, `skill_count`, `hook_count`, `memory_enabled`, `is_git_repo`, `client_identifier` |
| `grok_code.session_end` | `duration_secs`, `turn_count`, `tool_call_count`, `compaction_count`, `model` |
| `grok_code.user_prompt` | `prompt_length`, `model`, `screen_mode?`（`fullscreen` \| `inline` \| `minimal` \| `headless` \| `other`）, `command_name?`（スラッシュコマンド/スキルの名前、常にオンのメタデータ）; `prompt`（**prompts**） |
| `grok_code.assistant_response` | `response_length`; `response`（**responses**。ツールのみのターンでは省略） |
| `grok_code.turn_completed` | `outcome`, `duration_ms`, `tool_call_count`, `model`, `error_category?`, `cancellation_category?` |
| `grok_code.api_request` | `model`, `duration_ms`, `stop_reason?`, `input_tokens`, `output_tokens`, `reasoning_tokens`, `cache_read_tokens` |
| `grok_code.api_error` | `error_category`, `model`, `status_code?`, `duration_ms?` |
| `grok_code.tool_result` | `tool_name`, `outcome`, `success`, `duration_ms`, `file_extension`, `tool_use_id`; 簡略化された `mcp_tool.name` / `mcp_server.name` は常に（**details** ではそのまま）; `tool_parameters` のプレビュー + `file_path`（**details**）; `tool_input`, `tool_output`, `full_command`, `error_message`（**content**） |
| `grok_code.tool_decision` | `tool_name`, `decision`, `access_kind`, `permission_mode`, `source`, `tool_use_id`; 簡略化された MCP の名前は常に（**details** ではそのまま）; `tool_parameters` のプレビュー（**details**）; `tool_input`, `full_command`（**content**） |
| `grok_code.mcp_server_connection` | `status`, `transport_type`, `duration_ms`, `tool_count?`, `error_type?`; 簡略化された `mcp_server.name` は常に（**details** ではそのまま）; `error_message`（**content**） |
| `grok_code.permission_mode_changed` | `from_mode`, `to_mode`, `trigger` |
| `grok_code.skill_activated` | `skill_source`, `trigger` = `slash_command` \| `skill_md_read` \| `skill_tool`; `skill.name`（**details**） |
| `grok_code.plugin_loaded` | `install_kind?`, `success`, `error_category?`; `plugin_name`（**details**） |
| `grok_code.compaction` | `duration_ms`, `tokens_before`, `tokens_after`, `model?` |
| `grok_code.subagent` | `phase` = `launched` \| `completed`, `subagent_type?`, `outcome?`, `duration_ms?` |
| `grok_code.auth` | `auth_method` |
| `grok_code.internal_error` | `error_type`（クラスのみ。メッセージも場所も含まない） |
| `grok_code.model_switched` | `from_model`, `to_model`, `success`, `error_code?` |

## プライバシーモデル

ワイヤーフォーマットは、独立した 3 つのフェイルクローズの仕組みで守られています。

1. **型付きスキーマ**: 属性のキーは閉じた列挙型で、その外にあるものは付けられません。
2. **送出時のマスキング**: すべての文字列に対して、シークレットらしい形式の除去とホームディレクトリの除去が行われ、さらに切り詰めが適用されます（ネストされたツール引数の文字列は 512→128 文字、DETAILS の `tool_parameters` プレビューと CONTENT の `error_message` は 4 KB、`prompt` / `response` / `tool_input` / `tool_output` / `full_command` は 60 KB）。
3. **エクスポート時のバリデーター**: スキーマ外のキー、閉じたゲートのキー、または除去されていないシークレットらしい形式を含むレコードは、プロセスを出る前に破棄されます。スキーマ外の属性キーを含むメトリクスのエクスポートは、丸ごと破棄されます。

エクスポートされないもの: 思考/推論のテキスト、API リクエストの生の本文、`api_key.id`、マシンのフィンガープリント、サブスクリプションのティア。プロンプトのテキスト、アシスタントの `response`、ファイルパス、ツール引数のプレビュー、CONTENT の本文（`tool_input`、`tool_output`、`full_command`、`error_message`）は、それぞれのゲートがオンのときにだけエクスポートされます。ファーストパーティのプロダクト分析は、これらの本文を決して受け取りません。`user.email` は、OAuth/ゲートウェイ認証にアドレスがある限りエクスポートされます（コンテンツのゲートではありません）。

## コレクターの設定例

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

クエリの例（上記の Prometheus エクスポーターを使った PromQL）:

```promql
# Tokens by model and type across the org, 1h rate
sum by (model, type) (rate(grok_code_token_usage_total[1h]))

# Sessions per team per day
sum by (team_id) (increase(grok_code_session_count_total[1d]))

# Tool-permission denial ratio
sum(rate(grok_code_tool_decision_total{decision="deny"}[1h]))
  / sum(rate(grok_code_tool_decision_total[1h]))
```

## デバッグ

`OTEL_LOGS_EXPORTER=console` / `OTEL_METRICS_EXPORTER=console` を設定すると、マスキング済みのレコードが **stderr** に出力されます（キャプチャしたログをきれいに保つため、`agent`/`headless` のエントリポイントでは抑制されます）。エクスポートのエラーが TUI に表示されることはありません。デバッグログを確認してください。
