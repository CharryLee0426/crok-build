# 認証

Crok はモデルプロバイダーにサインインします。対応しているのは OpenAI Codex（ChatGPT サブスクリプション）、OpenRouter、Claude API、DeepSeek、Meta Model API、GLM Coding Plan です。xAI アカウントはこのビルドではサポートされていません。

## OpenRouter と OpenAI Codex

ブラウザーで OpenRouter にサインインします。

```bash
crok login openrouter
crok models
crok --model openrouter/anthropic/claude-sonnet-4.6
```

または `OPENROUTER_API_KEY` を設定するか、標準入力からキーを保存します。

```bash
printenv OPENROUTER_API_KEY | crok login openrouter --with-api-key
```

環境変数のキーは、保存済みの OpenRouter 認証情報より優先されます。OpenRouter の OAuth PKCE フローは、ブラウザーでの認可をプロバイダーの API キーに交換します。キーを直接指定した場合と同じ推論経路を使います。

ChatGPT サブスクリプションをお使いの場合は、Codex にサインインします。

```bash
crok login openai-codex
crok --model openai-codex/gpt-6-astra
```

ブラウザーのコールバックはループバックで動作します（Codex は `localhost:1455`、OpenRouter は空いているローカルポート）。コマンドはログイン URL も表示します。Codex のアクセストークンは使用前に自動で更新されます。サブスクリプションで使えるモデルや上限は、お使いのアカウントによって異なります。これは Codex のサブスクリプション用エンドポイントを使うもので、OpenAI Platform API の課金ではありません。

## Anthropic (Claude API)

Claude API には、[Claude Console](https://platform.claude.com/settings/keys) の API キーでサインインします。料金はトークン単位で、Console のクレジットから差し引かれます。ブラウザーでのサインインはありません。Claude のサブスクリプション（Pro または Max）は別の製品で、ここではサインインできません。

```bash
crok login anthropic        # `crok login claude` is the same command
crok models
crok --model anthropic/claude-opus-5-5
```

`crok login anthropic` はターミナルでキーを尋ね、貼り付けても画面には表示しません。Crok は保存する前に Anthropic でキーを確認します。API キーに見えても、メッセージを送れない認証情報が 2 種類あります。Admin API キー（`sk-ant-admin...`）と、Claude サブスクリプションのトークン（`sk-ant-oat...`）です。どちらも、どの種類なのかを伝えるメッセージとともに拒否されます。または `ANTHROPIC_API_KEY` を設定するか、標準入力からキーを保存します。

```bash
printenv ANTHROPIC_API_KEY | crok login anthropic --with-api-key
```

`ANTHROPIC_API_KEY` は他のツールも設定する変数です。環境に設定されていると、Crok は Anthropic のモデルを選択肢に出し、選んだときにそのキーで課金されます。他のプロバイダーにサインインしていない場合は、`anthropic/claude-opus-5-5` で起動します。

サインインするとアカウントのモデル一覧を取得し、その後は 1 時間ごとに更新します。`/effort` には各モデルが挙げるレベルが表示されます（現行モデルでは `low` から `max`）。モデル自身の既定値が選択済みになります。Opus 5.5 と Haiku 5.5 では `medium`、それ以外では `high` です。トークン予算でのみ思考するモデル（Haiku 4.5 と 4.5 世代）は、思考なしで動作します。

### プロンプトキャッシュ

Anthropic は、キャッシュ済みの入力を入力価格の 10 分の 1 以下で課金します。キャッシュされるのは、リクエストが印を付けた位置までに限られます。1 つのリクエストには 4 か所まで印を付けられ、Crok は 4 か所すべてを使います。ツール一覧、システムプロンプト、直前のリクエストの末尾、そして最新のメッセージです。これにより、各リクエストは直前のリクエストが送った内容をすべてキャッシュから読み取り、追加された分だけ通常料金を支払います。

エントリーは 1 時間保持されます。Anthropic の既定は 5 分で、書き込みは安く（入力価格の 1.25 倍。1 時間は 2 倍）、2 つのリクエストの間隔が 5 分を超えると失われます。たとえば返信を読んでいる間、長いビルドの間、権限の確認を待っている間などです。すると次のリクエストで会話全体が再び書き込まれます。リクエストが間を置かずに続く無人の実行では、5 分の保持期間のほうが安くなります。

```bash
CROK_ANTHROPIC_CACHE_TTL=5m crok agent ...
```

モデルが読む会話が変わるため、キャッシュが最初からやり直しになる操作があります。モデルまたは effort レベルの切り替え、コンパクト化、巻き戻し、そして古いツール結果の整理（この理由から 5 回目のプロンプトごとに実行されます。[`prune_every_n_turns`](13-memory.md#pruning-settings-compactionpruning) を参照）です。

`crok usage <session-id>` は、セッションが使った量をターンごとに表示します。健全なセッションでは、`cachedReadTokens` が `inputTokens` に近く、`cacheCreationTokens` は小さくなります。

### キャッシュ診断

リクエストでキャッシュがやり直しになったとき、Crok はその理由を伝えます。会話のすべてのリクエストは、その前にあったレスポンスを Anthropic に伝え、Anthropic は 2 つのリクエストが最初に異なる箇所を返します（[キャッシュ診断](https://platform.claude.com/docs/en/build-with-claude/cache-diagnostics)）。直前のリクエストに追加しただけのリクエストには応答がなく、何も表示されません。それ以外の場合は、ターミナルでも Crok Desktop でも、会話に次のような行が表示されます。

```text
Prompt cache: the system prompt changed since the previous request. About 41,850 input tokens after the change were not read from the cache.
```

挙げられるのは、モデル、システムプロンプト、ツール一覧、以前のメッセージの 4 つのいずれかです。トークン数は、リクエストのうち変更箇所より後ろにあった量についての Anthropic の推定値です。課金額ではなく大きさの目安で、変更より前の部分は引き続きキャッシュから読み取られています。モデルの切り替え、コンパクト化、巻き戻し、整理ターンの後であれば、この行が出るのは想定どおりです。それ以外の場合は、2 つのリクエストの間でプロンプトを変えてはならないはずのものが変わっていることを示しています。たとえば、ツール一覧が異なる順序で届く場合です。

同じ検出結果は `shell.turn.prompt_cache_miss` として記録されます（`crok logs`）。タイトルの更新と `/btw` のサイドクエスチョンは、キャッシュを読むために会話を再生するので、これらも会話と比較され、不一致はログにだけ残ります。サブエージェントのリクエストはサブエージェントの中で比較され、こちらもログにだけ残ります。

このために Anthropic は、該当する各リクエストのハッシュとトークン推定値を短期間だけ保持し、プロンプトのテキストは一切保持しません。問い合わせ先は Anthropic 自身のエンドポイントのみで、Messages プロトコルを話す他のホストには送りません。オフにするには次のようにします。

```bash
CROK_ANTHROPIC_CACHE_DIAGNOSTICS=off crok
```

### クレジット残高と使用量

Anthropic には、残りのクレジットを返す API がありません。残高は Console の[請求ページ](https://platform.claude.com/settings/billing)で確認でき、自動チャージもそこでオンにできます。

あるのは支出の情報です。Admin API は、日、モデル、ワークスペース、API キーごとにトークン数とコストを報告します。Admin API キー（`sk-ant-admin01-...`）が必要で、作成できるのは組織だけです（Console の Settings、Organization）。個人アカウントには Admin API がありません。レポートはリクエストより 5 分ほど遅れます。

```bash
# Cost in USD cents per day for one month, by model
curl "https://api.anthropic.com/v1/organizations/cost_report?starting_at=2026-10-01T00:00:00Z&ending_at=2026-11-01T00:00:00Z&group_by[]=description" \
  -H "anthropic-version: 2023-06-01" -H "x-api-key: $ANTHROPIC_ADMIN_KEY"

# Tokens per day, with cache reads and writes separated
curl "https://api.anthropic.com/v1/organizations/usage_report/messages?starting_at=2026-10-01T00:00:00Z&ending_at=2026-11-01T00:00:00Z&bucket_width=1d&group_by[]=model" \
  -H "anthropic-version: 2023-06-01" -H "x-api-key: $ANTHROPIC_ADMIN_KEY"
```

残りのクレジットは、ある日に請求ページで表示された残高から、その後に報告されたコストを引いたものになります。クレジットの付与とその有効期限はレポートに含まれません。

## Meta Model API

[Meta Model API](https://dev.meta.ai/docs/quickstart) には、Model API ダッシュボードの API キーでサインインします。ブラウザーでのサインインはありません。

```bash
crok login meta
crok models
crok --model meta/muse-wonder-1.0
```

`crok login meta`（`crok login meta-code` と `crok login muse` も同じコマンドです）は、ターミナルでキーを表示せずに尋ね、保存する前に Meta で確認します。キーは `LLM_` で始まります。または `META_API_KEY`（Meta 自身の `muse` CLI が読む変数）か `MODEL_API_KEY`（Model API のドキュメントで使われる変数）を設定するか、標準入力からキーを保存します。

```bash
printenv META_API_KEY | crok login meta --with-api-key
```

Muse Code のサブスクリプションが対象とするのは、Meta の `muse` CLI のみです。Model API 用に作成したキーは、Meta アカウントに従量課金で請求され、このサインインが使うのはそちらです。

サインインするとアカウントのモデル一覧を取得し、その後は 1 時間ごとに更新します。組み込みの一覧は、Muse Wonder（`muse-wonder-1.0`）、Muse Spark 1.3、1.2、1.1（`muse-spark-1.3`、`muse-spark-1.2`、`muse-spark-1.1`）、それらの Contributor モード版（`muse-spark-1.3-contributor`、`muse-spark-1.2-contributor`）、そして Muse Ember（`muse-ember-1.0`）です。Meta が後からリリースしたモデルも、プレフィックス付きの ID で、たとえば `crok --model meta/<new-model>` のようにすぐに使えます。

Muse モデルは常に推論します。`/effort` には `minimal`、`low`、`medium`、`high`、`xhigh`、`max` が表示され、モデル自身の既定値が選択済みになります。Muse Wonder と Muse Ember では `max`、Muse Spark では `high` です。Meta が拒否するため、`none` は表示されません。モデルはテキスト、画像、PDF、音声、動画を読み取れますが、出力はテキストです。

## DeepSeek

DeepSeek には、[platform.deepseek.com](https://platform.deepseek.com/api_keys) の API キーでサインインします。ブラウザーでのサインインはありません。

```bash
crok login deepseek
crok models
crok --model deepseek/deepseek-v4-pro
```

`crok login deepseek` はターミナルでキーを尋ね、貼り付けても画面には表示しません。Crok は保存する前に DeepSeek でキーを確認するので、入力ミスのあるキーはその場で拒否されます。または `DEEPSEEK_API_KEY` を設定するか、標準入力からキーを保存します。

```bash
printenv DEEPSEEK_API_KEY | crok login deepseek --with-api-key
```

サインインするとアカウントのモデル一覧を取得し、その後は 1 時間ごとに更新するので、DeepSeek が後からリリースしたモデルも Crok を更新せずに表示されます。利用料金は DeepSeek の残高から差し引かれます。

思考は既定でオンです。`/effort` には、DeepSeek がそのモデルについて挙げるレベル（`low`、`high`、`max`）と、思考をオフにする `none` が表示されます。`deepseek-v4-pro` が読めるのはテキストのみです。会話中の画像は、送信されずに短い注記に置き換えられます。

## GLM Coding Plan

[GLM Coding Plan](https://docs.z.ai/devpack/overview) のサブスクリプションには、それを持つアカウントの API キーでサインインします。ブラウザーでのサインインはありません。このプランは、アカウントが別々の 2 つのサイトで販売されており、一方のキーはもう一方では拒否されるので、契約したほうのサイトにサインインしてください。

| Subscribed on | Sign in | Create the key at | Environment key |
|---|---|---|---|
| z.ai | `crok login glm` | [z.ai/manage-apikey/apikey-list](https://z.ai/manage-apikey/apikey-list) | `ZAI_API_KEY` |
| bigmodel.cn (China mainland) | `crok login glm-cn` | [bigmodel.cn/coding-plan/personal/overview](https://bigmodel.cn/coding-plan/personal/overview) | `ZHIPU_API_KEY` |

```bash
crok login glm
crok --model glm/glm-5.3

# or, for a subscription from bigmodel.cn
crok login glm-cn
crok --model glm-cn/glm-5.3
```

どちらのコマンドも、ターミナルでキーを表示せずに尋ね、保存する前にそのサイトで確認します。拒否されたキーは保存されず、メッセージにはもう一方のコマンド名が示されます。もう一方のサイトのキーであることが最もよくある原因だからです。標準入力からキーを保存するには次のようにします。

```bash
printenv ZAI_API_KEY | crok login glm --with-api-key
```

リクエストはプラン専用のコーディング用エンドポイントに送られ、これによってサブスクリプションの利用枠が消費されます。どのプランにも `glm-5.3`（テキストのみ）と `glm-5.3-flash`（画像も読み取れます）が含まれます。これらのモデルは常に推論します。`/effort` には `low`、`high`、`max` が表示され、推論をオフにする方法はありません。

このプランの利用規約は、プロバイダーが挙げているコーディングツール（[z.ai](https://docs.z.ai/devpack/tool/others)）に使用を限定しており、Crok はその一覧に含まれていません。ここでサブスクリプションを使うかどうかはご自身で判断してください。プロバイダーは、挙げたツール以外で使われたサブスクリプションを制限する場合があります。

## 認証情報

プロバイダーの認証情報は `~/.crok/provider-auth/`（`$CROK_HOME` が設定されている場合はその下）に保存されます。書き込みはアトミックで、Unix ではファイルの権限が所有者のみに設定されます。保存した認証情報を削除するには次のようにします。

```bash
crok logout openrouter
crok logout openai-codex
crok logout anthropic
crok logout deepseek
crok logout meta
crok logout glm        # or glm-cn
```

環境変数のキー（`OPENROUTER_API_KEY`、`ANTHROPIC_API_KEY`、`DEEPSEEK_API_KEY`、`META_API_KEY`、`MODEL_API_KEY`、`ZAI_API_KEY`、`ZHIPU_API_KEY`）は保存済みのキーより優先され、`crok logout` はそれを削除しません。使うのをやめたい場合は、環境変数も解除してください。引数なしの `crok logout` は、すべてのプロバイダーからサインアウトします。カタログの更新とプロバイダーの設定については、[カスタムモデル](11-custom-models.md#openrouter-model-discovery)を参照してください。

## 初回起動

プロバイダーの認証情報もモデルの明示的な指定もない状態で最初に対話的に起動すると、Crok はどのプロバイダーにサインインするかを尋ねます。選択肢は OpenAI Codex、OpenRouter、DeepSeek、z.ai または bigmodel.cn の GLM Coding Plan、Claude API、Meta Model API です。これをスキップした場合や、使える認証情報がないまま TUI を起動した場合は、ウェルカム画面が、終了してプロバイダーを指定した `crok login` を実行するよう案内します。

## ヘッドレスと CI

プロバイダーのキーを環境変数（`OPENROUTER_API_KEY`、`ANTHROPIC_API_KEY`、`DEEPSEEK_API_KEY`、`META_API_KEY`、`ZAI_API_KEY`、`ZHIPU_API_KEY`）に設定するか、キーを `crok login <provider> --with-api-key` にパイプして一度だけ渡します。Codex のサインインにはブラウザーが必要なので、ブラウザーのあるマシンで `crok login openai-codex` を実行し、必要に応じて `~/.crok/provider-auth/` をコピーしてください。

## カスタムモデル

独自の `api_key` または `env_key` を持つ `[model.<id>]` エントリーは、それ自体で認証されるため、プロバイダーへのサインインは不要です。[カスタムモデル](11-custom-models.md)を参照してください。

## xAI アカウント

xAI アカウントのサポートは、このビルドから削除されました。

- `crok login` にはプロバイダーの指定が必要です。`--oauth`、`--device-auth`、grok.com へのブラウザーログインは廃止され、エンタープライズの OIDC/SSO と外部認証プロバイダーのコマンドも同様です。
- `~/.crok/auth.json` に保存された xAI のセッションは無視されます。
- `/login`、`/logout`、`/privacy` コマンドは廃止され、SuperGrok の課金と xAI の音声プロバイダーも廃止されました。
- xAI 自身の API が提供するモデルは、環境変数に `XAI_API_KEY`（アカウントのサインインではなく、通常の API キー）が設定されていない限り、モデルピッカーに表示されません。Grok モデルは OpenRouter でも利用できます。たとえば `crok --model openrouter/x-ai/grok-4` です。
