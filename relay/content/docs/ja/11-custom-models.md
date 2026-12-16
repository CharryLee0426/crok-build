# カスタムモデル

Crok は、別のプロバイダー、セルフホストのモデル、組み込み設定の上書きのために、カスタムモデルのエンドポイントに接続できます。このガイドでは、モデルの選択、エンドポイントの設定、サードパーティプロバイダーとの統合について説明します。

## OpenRouter のモデル検出

`crok login openrouter` の後、または `OPENROUTER_API_KEY` が設定されている場合、Crok は、キャッシュが 1 時間より古いと、起動時に OpenRouter の公開モデルカタログを取得します。実行中のエージェントは 1 時間ごとに確認し、`/model` ピッカーを自動的に更新します。新しく公開されたモデルは、ソフトウェアの更新なしで表示されます。直近に成功したカタログは、ネットワーク障害時にも `~/.crok/openrouter-models.json` に保持されます。このキャッシュに認証情報の値が保存されることはありません。`[features] remote_fetch = false` は、ネットワークからの自動更新を無効にします。

```bash
crok models             # list available models
crok models --refresh   # request a refresh immediately
crok --model openrouter/<provider>/<model>
```

ピッカーに表示される OpenRouter のモデル ID には `openrouter/` プレフィックスが付きますが、リクエストでは元のプロバイダー/モデルのスラッグが使われます。ツールに対応していないものを含め、テキストを出力するすべてのチャットモデルが含まれます。ツールのないモデルはプロンプトに回答できますが、コーディングの操作は実行できません。画像のみ、音声のみ、埋め込み、その他のチャット以外のモデルは、このコーディングエージェントのテキスト会話のインターフェースの対象外です。

カタログのメタデータから、コンテキストの上限、出力の上限、機能が得られます。ユーザーの `[model.*]` による上書きは、検出より優先されます。デフォルトを選ぶには、次のようにします。

```toml
[models]
default = "openrouter/anthropic/claude-sonnet-4.6"
```

組み込みのプロバイダー ID の `openrouter`、`openai-codex`、`anthropic`、`deepseek`、`meta`、`glm`、`glm-cn` は、新しいモデルのスラッグを含め、カスタムのエイリアスでも使えます。

```toml
[model.my-router-model]
model_provider = "openrouter"
model = "anthropic/claude-sonnet-4.6"
context_window = 1000000

[model.my-codex]
model_provider = "openai-codex"
model = "gpt-6-astra"
context_window = 272000
```

これらは、プロバイダーのエンドポイント、プロトコル、保存済みの認証情報を継承します。任意の `[model_providers.openrouter]` の設定は、エイリアスだけでなく、検出されたモデルにも適用されます。明示的なモデルの API キー/環境変数のキーが、引き続き優先されます。組み込みプロバイダーのエンドポイントを変更するには、そのエンドポイント用の明示的な認証情報が必要です。保存済みのプロバイダーの認証情報は、正規のプロバイダー URL に限定されます。

### OpenRouter での出力の上限

OpenRouter のカタログには、各モデルが受け付ける出力の量が記載されており、Crok は、1 回の応答につき最大 131,072 トークンまで、その量を要求します。記載された数値が、モデルのプロバイダーが実際に受け付ける数値とは限りません。出力の要求が多すぎるという理由でプロバイダーがリクエストを拒否した場合、Crok は拒否の内容から上限を読み取り、その値でリクエストを再送し、`~/.crok/learned-output-limits.json` に 30 日間記憶します。そのため、新しく掲載されたモデルは、掲載内容が誤っていても動作し続けます。Crok に学習した内容を忘れさせるには、このファイルを削除してください。

上限を自分で決めるには、モデルに設定します。この方法で設定した値は、131,072 を超える場合も含めて、書かれたとおりに送信されます。ただし、プロバイダーが拒否した上限を超えることはありません。

```toml
[model."openrouter/minimax/minimax-m4"]
max_completion_tokens = 262144
```

実装の参考資料: [OpenRouter OAuth PKCE](https://openrouter.ai/docs/guides/overview/auth/oauth)、[OpenRouter model catalog](https://openrouter.ai/docs/api/api-reference/models/list-all-models-and-their-properties)、[Pi Codex OAuth](https://github.com/badlogic/pi-mono/blob/main/packages/ai/src/auth/oauth/openai-codex.ts)、[Codex authentication](https://developers.openai.com/codex/auth/)。

---

## デフォルトのモデル

Crok のモデルは、サインインしたプロバイダーから提供されます。`crok login openai-codex` は Codex サブスクリプションのモデル（`openai-codex/...`）を追加し、`crok login openrouter` または `OPENROUTER_API_KEY` は OpenRouter のカタログ（`openrouter/...`。`openrouter/x-ai/...` の Grok モデルを含む）を追加し、`crok login deepseek` または `DEEPSEEK_API_KEY` は DeepSeek アカウントのモデル（`deepseek/...`。サインイン時とその後 1 時間ごとに取得され、`crok models --refresh` で今すぐ取得できます）を追加し、`crok login glm` または `crok login glm-cn` は GLM Coding Plan のモデル（`glm/glm-5.3`、`glm/glm-5.3-flash`、または `glm-cn/` の同じもの）を追加し、`crok login anthropic` または `ANTHROPIC_API_KEY` は Claude API アカウントのモデル（`anthropic/...`。サインイン時とその後 1 時間ごとに取得されます）を追加し、`crok login meta` または `META_API_KEY` は Meta Model API のモデル（`meta/...`。サインイン時とその後 1 時間ごとに取得されます）を追加します。プロバイダーが後からリリースしたモデルは、プレフィックス付きの ID ですぐに使えます（たとえば `crok --model glm/<new-model>`）。`grok-4.5` など、`XAI_API_KEY` 経由で提供されるモデルは、そのキーが設定されていない限り表示されません。新しいセッションが開始するモデルを選ぶには、`[models] default` を設定します。

利用できるすべてのモデルを一覧表示します。

```bash
crok models
```

---

## モデルを選択する

### CLI フラグ

```bash
crok -p "Hello" -m grok-4.6
```

### スラッシュコマンド

TUI では、セッション中にモデルを切り替えられます。

```
/model grok-4.6
```

エイリアスを使うこともできます。

```
/m grok-4.6
```

### モデルピッカー（Ctrl+M）

スクロールバックのペインで `Ctrl+M` を押すと、モデルピッカーが開きます。組み込みとカスタムの両方を含む、利用できるすべてのモデルが一覧表示され、1 回のキー操作で切り替えられます。プロンプトにフォーカスがあるときは、`Ctrl+M` は複数行入力を切り替えます。プロンプトから離れずに切り替えるには、`/model` を使ってください。

### フリートの許可リスト（`requirements.toml`）

エンタープライズのホストは、署名付きの `requirements.toml` で、デフォルトだけでなく、**選択可能な**セット全体を固定できます。このリストは、ユーザーの `allowed_models` を**置き換える**ため（和集合ではありません）、`/model`、`Ctrl+M`、`-m` では、リスト外のモデルを提示できません。

```toml
[models]
default = "grok-4.5"
allowed_models = ["grok-4.5", "grok-4*"]
```

フリートの固定は、**モデル ID**（ユーザーが選んだカタログのキーではありません）に一致するため、ローカルの `[model.<name>]` のエントリでセットを広げることはできません。ユーザー設定の `allowed_models` は、引き続きカタログのキーまたはモデル ID に一致します。ユーザー設定をそのまま使うには、キーを書かないでください。空の配列は制限なしです。存在するが読み取れない固定は、フェイルクローズになります（何も選択できません）。固定されたセットの外にあるデフォルトまたは `-m` の値は、モデルカタログが取得された時点で拒否されます。管理者に連絡してください。このリストはユーザーが編集できません。

### 設定でのデフォルト

`~/.crok/config.toml` に、永続的なデフォルトを設定します。

```toml
[models]
default = "grok-4.5"
```

---

## サポートされる API バックエンド

`[model.*]` の設定で `api_backend` を設定して、モデルが使うプロトコルを選びます。

| 値 | API | デフォルト |
|-------|-----|---------|
| `"chat_completions"` | OpenAI Chat Completions（`/v1/chat/completions`） | はい |
| `"responses"` | OpenAI Responses（`/v1/responses`） | |
| `"messages"` | Anthropic Messages（`/v1/messages`） | |
| `"openrouter"` | プロバイダー固有の推論サポート付きの OpenRouter Chat Completions | |
| `"openai_codex"` | ChatGPT Codex サブスクリプションの Responses | |
| `"deepseek"` | DeepSeek Chat Completions: 思考はリクエストごとに切り替えられ、以前の推論はツールのループを通じて送り返されます | |
| `"glm"` | GLM Coding Plan が提供する形での、Zhipu GLM Chat Completions: 推論は常にオンで、ツール呼び出しはストリーミングされます | |
| `"meta"` | Meta Model API Chat Completions: 推論は常にオンで、ネイティブの JSON スキーマが保持され、強制されたツール呼び出しは `auto` になります | |

`api_backend` を省略すると、Crok は、設定されたプロバイダーのバックエンドを使い、単独のカスタムモデルでは `chat_completions` を使います。

プロバイダー固有の認証ヘッダーやバージョンヘッダー（たとえば Anthropic の `x-api-key`）を送るには、後述の `extra_headers` フィールドを使います。Crok は、エンドポイントへのすべてのリクエストで、それらのヘッダーをそのまま送信します。

---

## カスタムモデルを設定する

カスタムモデルのエンドポイントは、`~/.crok/config.toml` の `[model.<name>]` セクションに追加します。

```toml
[model.my-model]
model = "model-id"                        # Model identifier sent to the API
base_url = "https://api.example.com/v1"   # OpenAI-compatible endpoint
name = "Display Name"                     # Shown in the model picker
description = "Model description"          # Optional description
api_key = "sk-..."                        # API key for this provider (optional)
env_key = "XAI_API_KEY"                   # Env var holding the API key (optional; string or array)
api_backend = "chat_completions"          # See the backend table above
reasoning_summary = "concise"             # Responses API only: "none", "auto", "concise", or "detailed"
temperature = 0.7                         # Sampling temperature
top_p = 0.95                              # Nucleus sampling parameter
max_completion_tokens = 8192              # Maximum tokens per response
context_window = 128000                   # Total context window in tokens
extra_headers = { "x-api-key" = "sk-..." } # Extra request headers, sent verbatim (optional)
query_params = { api-version = "2026-07-22" } # Query params appended to every request URL (optional)
env_http_headers = { "X-Tenant" = "TENANT_TOKEN" }    # Headers from env vars, resolved at client build (optional)
```

### 認証情報の解決

Crok は、次の順序で API キーを解決します。

1. モデル設定の `api_key` フィールド
2. `env_key` で指定された環境変数（1 つの文字列または名前の配列）。設定されていて空でない最初の値が優先されます（たとえば、SSH の `LC_*` 転送向けに、`env_key = ["ANTHROPIC_AUTH_TOKEN", "LC_ANTHROPIC_AUTH_TOKEN"]`）
3. サインイン済みのプロバイダーの認証情報（`crok login <provider>` によるもの、またはプロバイダーの環境変数のキー）。独自の `api_key`/`env_key` を持たないプロバイダーのモデルが対象です。これは、そのプロバイダー自身のエンドポイントにだけ送信されます。`base_url` または `api_backend` が変更されたプロバイダーのモデルには、認証情報は渡されません
4. `XAI_API_KEY` 環境変数（グローバルなフォールバック。Crok は、後方互換性のため `CROK_CODE_XAI_API_KEY` も受け付けます）

### コンテキストウィンドウ

`context_window` の値は、Crok が自動コンパクションを開始するタイミングを決めます。既知のモデルを上書きする場合、Crok はそのモデルのコンテキストウィンドウを継承します。新しいモデルを定義して `context_window` を省略すると、Crok は 200,000 トークンをデフォルトにするため、プロバイダーに合わせて明示的に設定してください。

### リクエストサイズの上限

`max_request_bytes` は、エンドポイントが受け付ける、リクエスト本文の最大サイズです。Crok は、この上限に収まるよう、会話から古いインライン画像を削除するので、スクリーンショットが多いセッションも、拒否されずに動作し続けます。省略した場合、Crok は `api_backend` に応じたデフォルトを選びます。`messages` では 30 MB、`chat_completions` と `responses` では 50 MiB です。ホストが別の上限を適用している場合にだけ、設定してください。

この上限はエンドポイントの性質なので、共有の `[model_providers.<id>]` ブロックでも使え、そのプロバイダーを指すすべてのモデルが継承します。モデル自身の `max_request_bytes` は、プロバイダーの値を上書きします。

```toml
[model_providers.messages-gateway]
base_url = "https://gateway.example/v1"
api_backend = "messages"
max_request_bytes = 25000000   # every model on this provider inherits it

[model.claude-sonnet]
model = "claude-sonnet"
model_provider = "messages-gateway"   # inherits 25 MB

[model.claude-opus]
model = "claude-opus"
model_provider = "messages-gateway"
max_request_bytes = 20000000   # per-model override
```

### グローバルなデフォルトヘッダー

カタログ内の*すべての*モデル（組み込み、`/v1/models` から事前取得したもの、カスタムのもの）に同じヘッダーを適用するには、モデルごとに繰り返す代わりに、グローバルな `[models]` セクションで 1 回だけ設定します。

```toml
[models]
extra_headers = { "X-Request-Tags" = "team=example,env=prod" }
```

これらは、各モデルの推論リクエストの基礎になります。モデルごとの `[model.<id>].extra_headers` のエントリは、グローバルなデフォルトを**キーごとに**上書きします（大文字と小文字を区別せずに照合）。モデルに設定されたキーが優先され、グローバルにしかないキーは、そのモデルが引き続き継承します。モデルごとのフィールドと同様に、これらはそのモデルの推論呼び出しに付き、画像生成や動画生成のような別のサービスには付きません。そのため、新しいモデルが現れるたびに宣言し直さなくても、帰属を示すタグ（たとえばコスト追跡用）に便利です。

### グローバルなデフォルト値

よく使うモデルごとの設定のいくつかは、*すべての*モデルのデフォルトとして、`[models]` で 1 回だけ設定することもできます。モデルごとの `[model.<id>]` の値が常に優先され、グローバルな値が補うのは、モデル（またはサーバーのモデル一覧）がフィールドを未設定のままにした場合だけです。

```toml
[models]
temperature                 = 0.7
top_p                       = 0.95
max_completion_tokens       = 8192
max_retries                 = 8
rate_limit_retry_threshold  = 4
inference_idle_timeout_secs = 600
subagent_rate_limit_max_attempts = 8
stream_tool_calls           = true
```

これは、環境全体に適用される、小さな固定の設定のセットです。特定のモデルを識別する設定（`model`、`base_url`、`api_key`、`context_window` など）は、この方法でデフォルトにできません。また、専用の設定がある少数の設定、つまり自動コンパクション（`[session]`）、システムプロンプトのラベル（`[agent]`）、推論の強度（`[models].default_reasoning_effort`）は、これまでの場所に残ります。

`rate_limit_retry_threshold` と `subagent_rate_limit_max_attempts` は、サブエージェントの 429 のリトライについて、異なる経路を選びます。`rate_limit_retry_threshold` を設定すると、サンプラーがそれらのリトライを担当し、150 秒の累積待機予算と待機テレメトリを含む、別のサブエージェントの待機ループが無効になります。`subagent_rate_limit_max_attempts` が適用されるのは、サンプラーのしきい値が未設定の場合だけです。

> **`stream_tool_calls` についての注意:** この設定は、サンプリングだけでなく、リクエストの*形式*に影響します。一部のエンドポイント（一部の BYOK プロバイダー）は、未設定のままであることを前提としています。グローバルな `stream_tool_calls = true` がそのようなモデルで問題を起こす場合は、そのモデルの `[model.<id>]` ブロックで `stream_tool_calls = false` を指定して、そのモデルを対象外にしてください。

### リクエストのクエリパラメーター

ゲートウェイの中には、クエリ文字列でルーティングやバージョン指定を行うものがあります。`query_params` は、モデルに対して Crok が行うすべてのリクエストに、パーセントエンコードされたクエリパラメーターを付加します。たとえば、この方法で API バージョンを選択するゲートウェイでは、次のようにします。

```toml
[model.my-gateway]
model = "my-model"
base_url = "https://gateway.example/v1"
api_backend = "responses"
env_key = "GATEWAY_API_KEY"
query_params = { api-version = "2026-07-22" }
```

`base_url` のクエリ文字列にも現れるキーは、重複せずに上書きされます（最後の値が優先されます）。クエリパラメーターはセッションに保存されるため、シークレットを入れないでください。シークレットには `env_http_headers` を使います。

### 環境変数のヘッダー

`env_http_headers` は、リクエストヘッダーを、その値を供給する環境変数の名前に対応づけるので、リクエストごとのシークレットを `config.toml` に書き込む必要がありません。

```toml
[model.gateway]
model = "my-model"
base_url = "https://gateway.example/v1"
env_http_headers = { "X-Tenant-Token" = "GATEWAY_TENANT_TOKEN" }
```

Crok は、セッションのクライアントを構築するときに各変数を読み取り、その値をリクエストヘッダーにだけ置き、ディスクには書き込みません。変数が未設定または空の場合、そのヘッダーはスキップされ、解決された値は、同名の `extra_headers` のエントリを上書きします。静的な値には `extra_headers` を、環境から取得する値には `env_http_headers` を使ってください。

どちらのフィールドも、共有の `[model_providers.<id>]` ブロックで使えます。`model_provider = "<id>"` でプロバイダーを指すモデルは、自身で何も設定していなければ、プロバイダーの `query_params` と `env_http_headers` を継承します。これは `extra_headers` の継承と同じ動作です。

### モデルの通知

`notice` は、そのモデルが選択されている間、プロンプトの上にメッセージを表示します。このバナーは閉じられません。通知のないモデルに切り替えると、消えます。

```toml
[model.legacy]
model = "legacy-model"
base_url = "https://gateway.example/v1"
notice = { severity = "warning", text = "This model is deprecated on Oct 15. Switch to grok-4.6.", label = "deprecated" }
```

`severity` はバナーの色を決め、`info`、`warning`、`critical` のいずれかです。デフォルトは `info` です。`text` は必須で、長いテキストは折り返されます。`label` は、テキストの前に表示される、任意の短いタグです。カスタムモデルのエンドポイントは、モデルのエントリで、同じオブジェクトを `notice` または `_meta.notice` として送信できます。組み込みまたはリモートのモデルが持つ通知を取り除くには、`notice = { text = "" }` を設定します。

---

## 組み込みモデルを上書きする

すべてを再定義せずに、組み込みモデルの特定のフィールドを上書きできます。変更したいフィールドだけを指定してください。

```toml
# Override only the API key for a default model
[model.grok-4.6]
api_key = "my-api-key"

# Override temperature and add a custom API key
[model.grok-4.6]
temperature = 0.5
api_key = "sk-custom"
```

組み込みモデルを上書きすると、Crok はデフォルトの設定（正しい `base_url` を含む）から始め、指定したフィールドだけを適用します。指定しなかったフィールドは、デフォルトから継承されます。

### 優先順位

1. あなたの設定（`[model.*]`）-- 最も優先されます
2. リモートの `/v1/models` から事前取得したモデル
3. ハードコードされたデフォルト -- 最も優先度が低い

---

## プロバイダーの例

### Anthropic（Claude）

Claude API 自体については、エントリを書く代わりにサインインします。`crok login anthropic`（または `ANTHROPIC_API_KEY`）で、アカウントのすべてのモデルが `anthropic/...` として追加され、キーは Anthropic が想定するヘッダーに入り、リクエストはそのプロンプトキャッシュに合わせた形になります。[認証](02-authentication.md#anthropic-claude-api)を参照してください。

`[model.*]` のエントリは、Anthropic Messages プロトコルに対応するゲートウェイやその他のサービス向けです。

```toml
[model.claude-gateway]
model = "claude-opus-5-5"
base_url = "https://gateway.example.com/v1"
name = "Claude Opus 5.5 (gateway)"
api_backend = "messages"
context_window = 1000000
extra_headers = { "x-api-key" = "gateway-key", "anthropic-version" = "2023-06-01" }
```

`messages` バックエンドは、Anthropic Messages プロトコルを使います。`Authorization: Bearer` ではなく、`x-api-key` ヘッダーで認証するサービスは、キーを `extra_headers` 経由で渡します。Crok はそれをそのまま送信します。

### OpenAI（Chat Completions）

```toml
[model.gpt-4o]
model = "gpt-4o"
base_url = "https://api.openai.com/v1"
name = "GPT-4o"
env_key = "OPENAI_API_KEY"
```

`api_backend` のデフォルトは `"chat_completions"` なので、OpenAI では明示的に設定する必要はありません。

### OpenAI（Responses API）

プロバイダーが新しい Responses API に対応している場合:

```toml
[model.gpt-4o-responses]
model = "gpt-4o"
base_url = "https://api.openai.com/v1"
name = "GPT-4o (Responses)"
api_backend = "responses"
env_key = "OPENAI_API_KEY"
```

Responses API では、Crok はデフォルトで `concise` の推論の要約を要求します。UI に表示される推論のテキストは、これが元になっています。`reasoning_summary` でリクエストを変更できます。より詳しい要約には `detailed` または `auto` を、それを拒否するゲートウェイ向けにフィールドを省略するには `none` を指定します。

### AWS Bedrock（Mantle）

Bedrock の OpenAI 互換ゲートウェイは `reasoning.summary` を拒否するため、`reasoning_summary = "none"` を設定します。認証には、ベアラートークンとして Bedrock の API キーを使います。次の例では、名前付きの認証プロバイダーを通じて、有効期間の短いキーを発行します。

```toml
[auth_provider.bedrock]
command = "aws-bedrock-token"   # prints a Bedrock API key on stdout (e.g. via aws-bedrock-token-generator)
token_ttl_secs = 3600

[model."bedrock-grok-4.6"]
model = "xai.grok-4.6"
base_url = "https://bedrock-mantle.us-west-2.api.aws/openai/v1"
name = "Grok 4.6 (Bedrock)"
api_backend = "responses"
reasoning_summary = "none"
auth_provider = "bedrock"
context_window = 500000
```

### Ollama（ローカルモデル）

[Ollama](https://ollama.ai) で、モデルをローカルで実行します。

```toml
[model.ollama-codellama]
model = "codellama"
base_url = "http://localhost:11434/v1"
name = "CodeLlama (Ollama)"
```

Ollama が実行中（`ollama serve`）で、モデルがプル済み（`ollama pull codellama`）であることを確認してください。

### Together AI

```toml
[model.together-mixtral]
model = "mistralai/Mixtral-8x7B-Instruct-v0.1"
base_url = "https://api.together.xyz/v1"
name = "Mixtral 8x7B"
env_key = "TOGETHER_API_KEY"
```

### ローカルの OpenAI 互換サーバー

OpenAI Chat Completions または Responses API を実装している任意のサーバー:

```toml
[model.local-llama]
model = "llama-3.1-70b"
base_url = "http://localhost:8080/v1"
name = "Local Llama"
temperature = 0.8
```

---

## カスタムモデルのエンドポイント

デフォルトの代わりに、OpenAI 互換のカスタム `/v1/models` エンドポイントを Crok に指定します。モデルが社内ゲートウェイやセルフホストの推論サービスの背後にある場合に使います。

### 環境変数

| 変数 | 必須 | 説明 |
|----------|----------|-------------|
| `CROK_MODELS_BASE_URL` | はい | 推論のベース URL。Crok は `{base_url}/models` からモデル一覧を取得します。 |
| `XAI_API_KEY` | はい | `Authorization: Bearer` として送信される API キー。Crok は `CROK_CODE_XAI_API_KEY` も受け付けます。 |
| `CROK_MODELS_LIST_URL` | いいえ | モデル一覧の URL が `{base_url}/models` と異なる場合に、それを上書きします。 |

### セットアップ

```bash
export CROK_MODELS_BASE_URL="https://api.acme.com/v1"
export XAI_API_KEY="xai-..."
crok
```

### 設定ファイルでの代替方法

```toml
[endpoints]
models_base_url = "https://api.acme.com/v1"

# Override only the API key for a specific model
[model.grok-4.6]
api_key = "my-api-key"
```

`[endpoints]` を使って、モデルを部分的に上書きする場合、Crok は endpoints の設定から `base_url` を継承します。各 `[model.*]` セクションで指定する必要はありません。`XAI_API_KEY` は引き続き必須です。モデルごとの `api_key` または `env_key` は、そのモデルの推論リクエストを認証します。起動時のモデル一覧の取得には、常に `XAI_API_KEY` が使われます。

### 認証の動作

`models_base_url` を設定すると、Crok はモデル一覧のリクエストを `XAI_API_KEY` だけで認証します（`Authorization: Bearer`）。このリクエストが `crok login` のセッションを使うことはありません。外部の認証プロバイダー（`auth_provider_command`）があり、`XAI_API_KEY` がない場合は、代わりにそのプロバイダーのトークンが送信されます。それ以外で `XAI_API_KEY` が未設定の場合、取得はエラーで失敗し、設定するよう求められます。カスタムホストへの推論リクエストは、別に認証されます。各モデルの `api_key` または `env_key` があれば、それらのリクエストでも API キーが使われます。

---

## Web 検索モデル

`web_search` ツールは、別のモデルを使います。次のように設定します。

```toml
[models]
web_search = "grok-4.5"
```

または、環境変数で設定します。

```bash
export CROK_WEB_SEARCH_MODEL="grok-4.5"
```

Web 検索をカスタムモデルに向ける場合は、Crok がそれに到達できるよう、`[model.*]` のエントリも必要です。サーバーサイド（「バックエンド」）の Web 検索は、モデルが `supports_backend_search = true` を設定している場合（かつビルドでバックエンド検索が有効な場合）にだけ実行され、`api_backend` には依存しません。

```toml
[models]
web_search = "my-custom-model"

[model.my-custom-model]
model = "my-custom-model"
supports_backend_search = true
```

---

## カスタムモデルを使う

```bash
# List available models (including custom)
crok models

# Use in the TUI via slash command
/model my-model

# Use in headless mode
crok -p "Hello" -m my-model

# Set as default in config.toml:
[models]
default = "my-model"
```

---

## エンタープライズでのデプロイ

カスタムモデルを使ったエンタープライズのデプロイ向けの、完全な設定です。

```toml
[cli]
auto_update = false

[auth]
auth_provider_command = "/usr/local/bin/my-company-auth-provider"
auth_provider_label = "Acme Corp"
auth_token_ttl = 3600

[models]
default = "company-grok"

[model.company-grok]
model = "grok-4.6"
base_url = "https://grok-proxy.acme.com/"
name = "Grok 4.6 (Proxy)"
context_window = 128000

[features]
telemetry = false
```

---

## トラブルシューティング

### モデルが見つからない

```bash
# List available models
crok models

# Check config.toml for typos in [model.*] sections
```

### 接続エラー

エンドポイントに到達できることを確認します。

```bash
curl -s https://api.example.com/v1/models \
  -H "Authorization: Bearer $XAI_API_KEY"
```

### デバッグログ

```bash
RUST_LOG=debug CROK_LOG_FILE=/tmp/crok.log crok
tail -f /tmp/crok.log
```

モデルの選択と API 呼び出しを追跡するには、`model` または `sampling` を含むログのエントリを探してください。
