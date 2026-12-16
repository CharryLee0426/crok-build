# 設定

Crok は、設定ファイル、環境変数、CLI フラグから設定を読み込みます。このページでは、よく使うオプションを扱います。`config.toml`、`managed_config.toml`、`requirements.toml` のフィールド一覧は、[26-config-reference.md](26-config-reference.md) にあります（起動時に `~/.crok/docs/user-guide/` に展開されます）。

---

## 優先順位

設定は、優先度の高いものから順に解決されます。

1. **CLI フラグ**（例: `--yolo`、`--model`、`--sandbox`）
2. **環境変数**（例: `XAI_API_KEY`、`CROK_MEMORY`）
3. **`requirements.toml` / MDM**（組織による強制。オーバーレイを含め、下位のすべての設定レイヤーを制限します）
4. **`CROK_CONFIG` / `CROK_CONFIG_PATH` のオーバーレイ**（`config.toml` と管理設定より上、`requirements.toml` / MDM より下）
5. **config.toml**（`~/.crok/config.toml`）
6. **`managed_config.toml`**（組織が配布するデフォルト。`config.toml` より下）
7. **組み込みのデフォルト**

設定ファイルの階層の中では、レイヤーは、低いものから高いものへと統合されます。`managed_config.toml` → `config.toml` → `CROK_CONFIG` オーバーレイ → `requirements.toml` / MDM です。つまり、`requirements.toml` と MDM は、あなたの `config.toml` **と**オーバーレイの両方を制限します。

`CROK_CONFIG` / `CROK_CONFIG_PATH`（4 番目）は、設定の**オーバーレイ**です。統合される設定のレイヤーであり、`XAI_API_KEY`（2 番目）のように直接設定する環境変数ではありません。これらは、設定のキー（後述の許可リストの対象）を設定するため、環境変数の階層ではなく、設定ファイルの階層の一部として読んでください。

### `CROK_CONFIG` による設定の注入

`crok agent stdio` を起動するハーネスや ACP クライアントは、`config.toml` を書いたり `$CROK_HOME` を移動したりせずに、設定を注入できます。

- **`CROK_CONFIG`**: インラインの JSON オブジェクトのオーバーレイ。
- **`CROK_CONFIG_PATH`**: *追加の*ファイルのオーバーレイ（`config.toml` の代わりではありません）。拡張子で判別される JSON または TOML のファイルです（`.json` → JSON、それ以外は TOML）。両方が設定されている場合は、`CROK_CONFIG` が優先されます。空の `CROK_CONFIG` は未設定として扱われ、形式が不正な場合は警告がログに記録され、`CROK_CONFIG_PATH` にフォールスルーします。

オーバーレイは、あなたの `config.toml` の上に**ディープマージ**され（設定したキーだけを上書きします）、ユーザー/管理のレイヤーより上、`requirements.toml` / MDM より**下**に置かれるので、エンタープライズによる固定が引き続き優先されます。形式が不正なものは、警告とともに無視されます。これは、`codex-acp` アダプターの `CODEX_CONFIG`（セッション設定にマージされる JSON オブジェクト）に倣ったものです。Crok は ACP ネイティブなので、オーバーレイはエージェント自体の中にあります。影響するのは、統合された設定から読み取られる設定だけで、権限を昇格させる経路では**ありません**。オーバーレイは、ソフトな設定の**許可リスト**（`models`、絞り込まれた `toolset`、フィルターのフィールドに限定された `shell_environment_policy`。これはランチャーがすでに制御している環境変数名の中から選ぶもので、ツールのサブプロセスに環境変数の値を注入することはできません）に、フェイルクローズで限定され、それ以外のテーブルは、その入口で破棄されます。そのため、オーバーレイでコマンドを起動したり、認証ポリシーを設定したり、ネットワークトラフィックをリダイレクトしたり、信頼を昇格させたり、検出元を追加したりすることはできません。許可リストにある設定でも、特定のセキュリティゲートは、オーバーレイではなく、ディスク上の生のレイヤーを読み取ります。オーバーレイが到達できるもの、できないもの、そしてオーバーレイを介さずに読み取るゲートについての正式な一覧は、`ConfigLayers::env_overlay` の rustdoc にあります。ヘッドレスでの権限の制御には、`CROK_DEFAULT_SELECTED_PERMISSION` を使います。たとえば、デフォルトの推論の強度を設定するには、次のようにします。

```bash
CROK_CONFIG='{"models": {"default_reasoning_effort": "high"}}' crok agent stdio
```

---

## config.toml（メインの設定）

場所: `~/.crok/config.toml`。ファイルがない場合、Crok は組み込みのデフォルトを使うので、上書きしたい値だけを設定すれば済みます。

### 一般設定

```toml
[cli]
auto_update = true                     # check for updates on launch

[agent]
# name = "crok-build"                  # default agent on interactive `crok` (no --plan / --agent-profile)
# definition = "/path/to/agent.md"     # path wins over name if both are set

[models]
default = "grok-4.5"                   # model used for new sessions
web_search = "grok-4.5"                # model used by the web_search tool
# Optional picker allowlist (globs on catalog key or model id). Empty = unrestricted.
# A signed policy pin replaces this list (model id only) and cannot be widened from here.
# allowed_models = ["grok-4.5", "grok-4*"]

# Defaults applied to every model; a per-model [model.<id>] value always wins.
# See "Custom Models" for the per-model overrides and full details.
extra_headers = { "X-Request-Tags" = "team=example,env=prod" }
temperature = 0.7
top_p = 0.95
max_completion_tokens = 8192
max_retries = 8
inference_idle_timeout_secs = 600
subagent_rate_limit_max_attempts = 8
stream_tool_calls = true

[ui]
simple_mode = true                     # readline-style prompt editing (default); false = vim editing in the prompt
vim_mode = false                       # vim-style scrollback navigation keys (default: false)
max_thoughts_width = 120               # max column width for reasoning display
default_selected_permission = "always_allow_all_sessions" # preselected row on the FIRST approval prompt
remember_tool_approvals = true         # show per-command "Always allow" options on permission prompts;
                                       # grants are remembered per project (default: true); see 22-permissions-and-safety.md
show_thinking_blocks = true            # show agent thinking blocks in the TUI (default: true)
group_tool_verbs = true                # fold runs of read/search/list tool calls and subagent rows
                                       # — and finished thoughts among them — into one row (default: true)
collapsed_edit_blocks = false          # show edits as one-line +N/-M diffstat summaries and merge
                                       # back-to-back same-file edits into one row, expand for the
                                       # diffs (default: false)
page_flip_on_send = true               # pin a just-sent prompt at the top of the viewport so the
                                       # response starts on a fresh page (default: true); set false
                                       # so sending never moves the scroll position
follow_up_behavior = "queue"           # mid-turn follow-ups: "queue" (wait for turn end; default) or
                                       # "steer" (plain Enter still queues visibly, then injects at the
                                       # next tool/model safe gap). See Keyboard Shortcuts → Mid-turn.
screen_mode = "fullscreen"             # default render mode: "fullscreen" | "minimal"
                                       # (unset → fullscreen); set via /settings → Default screen mode
ui_language = "auto"                   # interface language: "auto" | "en" | "zh-Hans" | "ja" |
                                       # "es" | "fr" | "de" (unset/auto follows the process locale);
                                       # shared with Crok Desktop via /settings → Interface language;
                                       # a running terminal or desktop app follows a change made in
                                       # the other within a few seconds

[features]
telemetry = false                      # anonymous usage telemetry
feedback = true                        # feedback system (default: true)
feedback_prompt = true                 # ask /good, /not-so-well or /dont-show-again after a turn (default: true)
lsp_tools = false                      # expose the lsp tool
codebase_indexing = true               # code graph indexing (default: true)
two_pass_compaction = true             # prefire two-pass compaction (default: true)
remote_fetch = true                    # allow optional online model-catalog fetches (default: true;
                                       # set false for firewalled/air-gapped deployments; background
                                       # managed-config sync has its own switch: managed_config)
browser_use = false                    # the browser tool (default: false; see Browser and Computer Use)
computer_use = false                   # the computer tool, macOS only (default: false)
phone_use = true                       # the phone tool: iPhone via iPhone Mirroring, Android via adb
                                       # (default: true; see Phone Use)
agent_observability = true             # report model calls to Grafana Agent Observability (the built-in
                                       # destination, or ~/.crok/agento11y.env); applies while running (default: true)

[session]
auto_compact_threshold_percent = 85    # auto-compact at this % of context window (default: 85)
load_envrc = true                      # load .envrc environment variables

[tools]
respect_gitignore = false              # default: false; set true to make every tool skip gitignored files

# Optional caps on parallel media generation in a single model step.
# Per tool name. First 2×-or-more burst: discard that step and retry once.
# Any other over-cap (including a second 2× burst) keeps the first K.
# Defaults: image 8, video 4.
# Env vars CROK_MAX_PARALLEL_IMAGE_GEN_CALLS / CROK_MAX_PARALLEL_VIDEO_GEN_CALLS
# override these values (see environment-variables doc).
# [tools.media_gen]
# max_parallel_image_gen_calls = 8
# max_parallel_video_gen_calls = 4
```

### デフォルトのエージェント

対話的な `crok` は、`--plan`、`--ask-user`、`--agent-profile` を指定しない場合、`config.toml` の `[agent]` を使います。

```toml
[agent]
name = "my-custom-agent"
# definition = "/path/to/agent.md"   # path wins over name
```

`definition` は、YAML フロントマター付きの Markdown ファイルです。`name` は、組み込み、または検出されたエージェント（`~/.crok/agents/`、`.grok/agents/`）です。指定した名前のエージェントがない場合、Crok は `CROK_AGENT`、次に組み込みのデフォルトを使います。`--agent-profile`、`--plan`、`--ask-user` は、引き続きそのセッションで優先されます。フィールドの一覧: [26-config-reference.md](26-config-reference.md)。

#### 入力モード

`[ui] simple_mode` は、**プロンプト**（入力エディター）でのテキストの編集方法を制御します。スクロールバックの移動方法とは関係ありません。それは [`vim_mode`](#vim-mode) です。

| 値 | 動作 |
|-------|----------|
| `true`（デフォルト） | **Readline 編集。** プレーンな readline 形式のテキスト入力です。 |
| `false` | **Vim 編集（実験的）。** Vim 形式のモーダル編集（ノーマルモードとインサートモード）です。プロンプトが空のときは、スクロールバックにフォーカスがあるノーマルモードで始まります。 |

プロンプトを vim 形式の編集に切り替えるには、次のようにします。

```toml
[ui]
simple_mode = false
```

設定ペイン（`/settings` → **Vim 入力モードを無効化**）から切り替えることもできます。Crok は、その選択を `[ui] simple_mode` に書き込みます。`simple_mode` と `vim_mode` は独立しています。一方はプロンプトのエディターを、もう一方はスクロールバックの移動を制御します。キーバインドの完全なリファレンスについては、[キーボードショートカット](03-keyboard-shortcuts.md)を参照してください。

#### デフォルトで選択される権限

エージェントがコマンドの実行（またはその他のツールの操作）の許可を求めると、承認メニューでは、デフォルトで 1 つの行がハイライトされます。`[ui] default_selected_permission` は、セッションの**最初の**プロンプトで、どの行がそうなるかを設定します。

| 値 | 事前に選択される行 |
|-------|-----------------|
| `always_allow_all_sessions`（デフォルト） | 「すべてのセッションで常に許可」の行。 |
| `allow_command_always` | 「このコマンドを常に許可」の行。 |
| `allow_once` | 「はい」/ 1 回だけ許可の行。 |
| `reject` | 拒否の行。 |

```toml
[ui]
default_selected_permission = "allow_once"
```

最初のプロンプトに答えると、カーソルは**固定**されます。以降のプロンプトでは、直前に確定した行が事前に選択されます（一度「いいえ」を選ぶと、それ以降のプロンプトは拒否の行から始まります）。これは編集/bash/MCP のプロンプトをまたいで、再起動するまで続きます。そのため、この設定は、開始位置を決めるだけです。

値は、大文字と小文字を区別せずに照合されます。未設定または認識されない値は、`always_allow_all_sessions` にフォールバックします。`allow_command_always` の行は、常に承認される特定の操作（コマンド/ツール/ドメイン/編集セッション）に限定され、すべてを許可するグローバルな許可にはなりません。それは `always_allow_all_sessions` の役割です。コマンドごとの「常に許可」の行は、`[ui] remember_tool_approvals` が有効な間（デフォルト。非表示にするには `false` を設定します）に表示されることに注意してください。[22-permissions-and-safety.md](22-permissions-and-safety.md) を参照してください。

`CROK_DEFAULT_SELECTED_PERMISSION` で上書きすることもできます。`config.toml` を変更したくない、ヘッドレスやエージェントのテスト実行で便利です。優先順位: 環境変数 → `config.toml` → `always_allow_all_sessions`。

#### Vim モード

`[ui] vim_mode` は、**スクロールバック**ペインで vim 形式のバインドを有効にするかどうかを制御します。プロンプトには影響しません。

| 値 | 動作 |
|-------|----------|
| `false`（デフォルト） | 文字だけのキーと `Shift+文字` のキー（`j`/`k`、`h`/`l`、`g`/`G`、`y`/`Y`、`o`/`O`、`r`、`x`、`e`/`E`、`H`/`L`、および `i`）は、スクロールバックでは抑制されます。押すとプロンプトにフォーカスが移り、その文字が入力されます。矢印、`Tab`、`Space`、`PageUp`/`PageDown`、およびすべての `Ctrl+文字` のショートカットは、引き続きナビゲーションに使えます。`Esc` はスクロールバックのキーでは**ありません**。実行中のターンをキャンセルすることは決してなく（キャンセルするのは `Ctrl+C` です）、アイドル中は、クリア/巻き戻しのポリシーに従います（[キーボードショートカット](03-keyboard-shortcuts.md#escape)を参照）。 |
| `true` | [キーボードショートカット](03-keyboard-shortcuts.md)に記載されているとおり、vim 形式のスクロールバックのバインドがすべて有効になります。Esc の動作は、どちらの設定でも同じです。 |

実行時には `/vim-mode` で、または `/settings` → **Vim スクロールバックナビゲーション**から切り替えます。Crok は変更をすぐに `[ui] vim_mode` に書き込み、同じプロセス内の新しいエージェントやサブエージェントを含め、今後のすべてのページャーセッションに適用します。セッションごとの上書きはありません。次回の起動時は、`config.toml` が正となります。`vim_mode` は `simple_mode` とは独立しています。

#### 画面モード

`[ui] screen_mode` は、通常の `crok` の起動時の**デフォルトの描画モード**です。`/settings` → **デフォルト画面モード**（再起動が必要）で設定するか、`config.toml` を手で編集してください。どちらもファイルに書き込みます。CLI フラグ（`--minimal` / `--fullscreen`）とスラッシュコマンド（`/minimal` / `/fullscreen`）は、セッション単位であり、このキーには書き込み**ません**。スラッシュコマンドで切り替えたあと、逆のコマンドを実行すると、そのセッションに限り元に戻ります。

| 値 | 動作 |
|-------|----------|
| 未設定 | 設定には**フルスクリーン**と表示されます。起動時に固定された設定はありません。従来の `pager.toml` の `[terminal] minimal` は引き続きミニマルを強制でき、マウスレポートが漏れるターミナル（JediTerm/Windows）では、明示的な値を設定するまで、自動的にミニマルで開くことがあります。それ以外の場合は、代替画面のポリシーが、フルスクリーンかインラインかを決めます。 |
| `"fullscreen"` | 固定の非ミニマル。フルスクリーンかインラインかは、引き続き代替画面のポリシー（`--no-alt-screen`、`[terminal] alt_screen`、ターミナルの自動検出）に従います。 |
| `"minimal"` | 固定のミニマル（スクロールバックネイティブ）モード。 |

CLI フラグは、その起動に関しては、常に設定の値より優先されます。

#### 送信時にプロンプトを先頭へ

デフォルトでは、プロンプトを送信すると、それがビューポートの先頭までスクロールされ、応答が新しいページから始まります。送信時にスクロール位置を動かさないようにするには、`[ui] page_flip_on_send = false` を設定します（または `/settings` → 外観の**送信時にプロンプトを先頭へ**を切り替えます）。次回の送信から有効になり、再起動は不要です。

#### スクロール

4 つの `[ui]` 設定で、マウスホイールとトラックパッドのスクロールを調整します。すべてすぐに反映され、設定ペイン（`/settings` → **スクロール速度** / **スクロール入力** / **スクロール行数** / **スクロールを反転**）から編集できます。

| キー | 値（デフォルト） | 動作 |
|-----|------------------|----------|
| `scroll_speed` | `1`–`100`（`50`） | ホイールとトラックパッドの速度の倍率。`50` = 1.0 倍、`1` = 0.1 倍、`100` = 6.0 倍。 |
| `scroll_mode` | `auto` \| `wheel` \| `trackpad`（`auto`） | ホイールとトラックパッドの判別はヒューリスティックです（ターミナルのスクロールイベントには大きさの情報がありません）。自動検出がデバイスを誤認する場合（たとえば、ホイールの 1 クリックで進みすぎる、トラックパッドの動きが段階的に感じられるなど）は、どちらかを強制してください。 |
| `scroll_lines` | `1`–`10`（未設定） | スクロールの 1 刻みあたりの行数。ホイールとトラックパッドの**両方**に適用されます。未設定の間は、各ターミナル自身のプロファイルが適用されます（たとえば、tmux 内では控えめな 1 行/イベント）。どんな値でも、設定ペインに表示される `3` でも、確定すると、その明示的な上書きに永続的に切り替わります。 |
| `invert_scroll` | `false` \| `true`（`false`） | 縦方向のスクロールの向きを反転します（「ナチュラル」スクロール）。 |

```toml
[ui]
scroll_speed = 50
scroll_mode = "auto"     # auto | wheel | trackpad
invert_scroll = false
# scroll_lines is unset by default: the per-terminal profile stays in charge.
# scroll_lines = 3
```

各設定には、環境変数による上書きもあり、最初の読み込み時にのみ適用されます（これもヘッドレスやテスト実行で便利です）。`CROK_SCROLL_SPEED`、`CROK_SCROLL_MODE`、`CROK_INVERT_SCROLL`（`1`/`true`/`0`/`false`）、`CROK_SCROLL_LINES` です。優先順位: 環境変数 → `config.toml` → デフォルト。認識されない値はデフォルトにフォールバックし、範囲外の数値は範囲内に丸められます。

### ツールの設定

```toml
[toolset.bash]
timeout_secs = 120.0                   # foreground command timeout in seconds (default: 120)
output_byte_limit = 20000              # max captured output in bytes (default: 20000)

[toolset.ask_user_question]
timeout_enabled = true                 # false = wait forever for answers (default: true)
timeout_secs = 1800                    # seconds to wait when enabled (default: 1800 / 30 min)

[toolset.web_fetch]
proxy_endpoint = "https://proxy.example.com"   # egress proxy URL
allowed_domains = ["docs.rs", "x.ai"]          # override the built-in allowlist
allow_local = false                            # true = allow localhost / 127.0.0.0/8 / ::1 only

[toolset.web_search]
# Restrict web_search to these domains (max 5). Mutually exclusive with excluded_domains.
allowed_domains = ["docs.x.ai", "arxiv.org"]
# ...or block these domains instead (leave allowed_domains unset):
# excluded_domains = ["reddit.com", "pinterest.com"]

[toolset.browser]                      # the browser tool, on with [features] browser_use
profile = "user"                       # "user": your own browser, signed in as you (default)
                                       # "crok": a browser with a profile of Crok's own
# executable = "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser"
                                       # default: the first Chromium-based browser found
headless = false                       # true = no window (profile = "crok" only)
# profile_dir = "/Users/me/crok-browser"   # absolute path; "crok": its profile (default: $CROK_HOME/browser/profile)
                                       # "user": the browser's user data folder, when it is not the usual one
# allowed_domains = ["example.com"]    # hosts navigate may open, subdomains included (default: any)
blocked_domains = []                   # hosts navigate refuses, subdomains included
javascript = true                      # offer javascript_exec (asked about every time)
file_upload = true                     # offer file_upload, for files inside the working directory
```

`[toolset.browser]` は、セッションの開始時に読み込まれます。ブラウザーツールとコンピューターツールの機能と、それらが権限を求める方法については、[ブラウザーとコンピューターの操作](28-browser-and-computer-use.md)を参照してください。

`allow_local` は、デフォルトでオフです（SSRF に対するフェイルクローズ）。これをオンにする（または `CROK_WEB_FETCH_ALLOW_LOCAL=1` を設定する）と、`web_fetch` は**明示的な**ループバックのホストだけに到達できます。プライベート、リンクローカル、クラウドのメタデータの範囲は、ブロックされたままです。解決順序: TOML > 環境変数 > デフォルトはオフ。

`[toolset.web_search]` は、`web_search` ツールのドメインを制約します。検索そのものが従う許可リスト/ブロックリストであり、後処理のフィルターではありません。`allowed_domains` と `excluded_domains` は**相互に排他的**です。両方を設定した場合は、許可リストが優先され、ブロックリストは警告とともに破棄されます。リストが空または存在しない場合は、制限なしです。これは、バックエンドがホストする検索（サーバーサイド検索を持つモデル）と、クライアント側のフォールバックの両方に適用されます。設定されたポリシーは**絶対的**です。モデルがそれを回避することはできません。ここで `allowed_domains` または `excluded_domains` を設定している間は、モデル自身の呼び出しごとの `allowed_domains` は無視されます（そのため、ブロックリストは本当に遮断します）。モデルの呼び出しごとの許可リストが適用されるのは、何も設定していない場合だけです。解決順序: requirements → ユーザーの `config.toml` → 管理設定 → デフォルト（未設定）。設定はセッションの開始時に読み込まれるため、セッションを開始する前に編集してください。セッション中の変更は適用されません。

`[toolset.ask_user_question]` は、**requirements.toml**、**管理設定**、ユーザーの **`config.toml`** にわたって有効です。優先順位: requirements → 環境変数（`CROK_ASK_USER_QUESTION_TIMEOUT_ENABLED` / `CROK_ASK_USER_QUESTION_TIMEOUT_SECS`）→ ユーザー設定 → 管理設定 → デフォルト。自分自身について、アンケートの自動タイムアウトを無効にするには、ユーザー設定で `timeout_enabled = false` を設定します。`timeout_secs` は正の整数である必要があります。`/settings` → **質問ツールのタイムアウト**（エージェントと承認の下）から、`timeout_enabled` を切り替えることもできます。変更は、新しく開始するセッションに適用されます。

### 認証

詳しくは、[認証](02-authentication.md)を参照してください。

```toml
[auth]
auth_provider_command = "/usr/local/bin/my-auth-provider"
auth_provider_label = "Acme Corp"
auth_token_ttl = 3600

[grok_com_config.oidc]
issuer = "https://acme.okta.com"
client_id = "0oa1b2c3d4e5f6g7h8i9"
# scopes = ["openid", "profile", "email", "offline_access", "api:access"]
# audience = "https://api.acme.com"
```

### カスタムモデル

別のプロバイダーやセルフホストのモデルを使うには、カスタムモデルのエンドポイントを追加します。

```toml
[model.my-model]
model = "model-id"                    # model identifier sent to API
base_url = "https://api.example.com/v1"  # OpenAI-compatible endpoint
name = "Display Name"                 # shown in model picker
description = "Model description"      # optional
api_key = "sk-..."                    # API key for this provider
env_key = "XAI_API_KEY"               # env var(s) holding the API key; string or array (first set, non-empty wins)
temperature = 0.7                     # sampling temperature (0.0-2.0)
top_p = 0.95                          # nucleus sampling parameter
max_completion_tokens = 8192          # max tokens per response
context_window = 128000               # context window size (for auto-compact)
query_params = { api-version = "2026-07-22" } # query params appended to every request URL
env_http_headers = { "X-Tenant" = "TENANT_TOKEN" }    # request headers from env vars, resolved at client build
```

認証情報の解決: `api_key` > `env_key` > サインイン済みのセッショントークン > `XAI_API_KEY`。`query_params` と `env_http_headers` については[カスタムモデル](11-custom-models.md#request-query-parameters)を、ツールのサブプロセスが継承する環境変数を制限する `[shell_environment_policy]` については[サンドボックスモード](18-sandbox.md#shell-environment-policy)を参照してください。

組み込みモデルを上書きするには、その名前をセクションのキーとして使い、必要なフィールドだけを設定します。

```toml
[model.grok-4.6]
api_key = "my-api-key"
```

### MCP サーバー

Model Context Protocol を介して、外部のツール連携を設定します。

```toml
[mcp_servers.github]
command = "npx"
args = ["-y", "@modelcontextprotocol/server-github"]
env = { GITHUB_PERSONAL_ACCESS_TOKEN = "ghp_xxx" }
enabled = true                        # enable/disable (default: true)
startup_timeout_sec = 30              # init timeout in seconds (default: 30)
tool_timeout_sec = 6000              # tool call timeout in seconds (default: 6000)
tool_timeouts = { create_issue = 120 }  # per-tool timeout overrides

[mcp_servers.postgres]
command = "npx"
args = ["-y", "@modelcontextprotocol/server-postgres", "postgresql://user:pass@localhost/db"]

[mcp_servers.my-streamable-server]
url = "https://mcp.example.com/api/mcp"  # HTTP/SSE transport
headers = { "x-mcp-session-id" = "{{session_id}}" }
```

リモート（HTTP/SSE）のサーバーは、デフォルトで `User-Agent: grok-cli/<version>` ヘッダーを受け取ります。`headers` に有効な `User-Agent` のエントリがあれば、それが優先されます（Figma のサーバーは、単なる `grok-cli` を受け取ります）。詳細は、[MCP サーバー](07-mcp-servers.md)を参照してください。

MCP サーバーは、`.grok/config.toml` でプロジェクトごとに設定することもできます。プロジェクトスコープの設定が提供するのは、`[mcp_servers]`、`[plugins]`、`[permission]` のルールで、そのほかのセクションは `~/.crok/config.toml` からのみ読み込まれます。

`[mcp_servers]` と `[plugins]` の優先順位: `.grok/config.toml`（現在のディレクトリ）> `<repo-root>/.grok/config.toml` > `~/.crok/config.toml`。`[permission]` のルールは、優先順位による上書きは行われず、すべてのファイルにわたって `deny` > `ask` > `allow` の順で統合されます（[22-permissions-and-safety.md](22-permissions-and-safety.md) を参照）。

### メモリ

セッションをまたいで知識を保持します。`[memory] enabled = true` または `CROK_MEMORY=1` で有効にします。管理されたリモート設定で有効にされている場合でも、明示的な `[memory] enabled = false` があればオフになります。以前のバージョンで記録されたメモは、自動的に引き継がれます。[13-memory.md](13-memory.md) を参照してください。

```toml
[memory]
enabled = true

[memory.session]
save_on_end = true                    # write metadata summary on session end

[memory.watcher]
enabled = true                        # watch memory files for external edits

[memory.search]
max_results = 6                       # default number of results
min_score = 0.7                       # minimum relevance score

[memory.initial_injection]
enabled = true                        # auto-inject memory on first turn
min_score = 0.9                       # score threshold for first-turn injection

[memory.embedding]
# model is unset by default, so retrieval uses full-text search only
dimensions = 1024                     # vector dimensions
```

### サブエージェント

```toml
[subagents]
enabled = true
sampling_limit = 12                   # concurrent in-flight subagent sampling calls per process; defaults to max_concurrent (32) when unset (CROK_SUBAGENT_SAMPLING_LIMIT)

[subagents.toggle]
explore = true                        # enable/disable specific types
plan = false

[subagents.models]
explore = "grok-4.6"               # route to different models
```

サブエージェントが使うモデルを固定するには、`[subagents.models]` にそのエントリを設定します。

### ゴールモードとバックグラウンドワークフロー

`/goal` には 2 つの駆動方式があり、バックグラウンドワークフローの設定によって選ばれます。ワークフローが有効な場合は、ホストが所有するワークフローエンジンがラウンドを評価し、完了の検証を行います。無効な場合、`/goal` は、従来のモデル向けの `update_goal` ツールにフォールバックします。`/goal` が使えるかどうか自体は、別のスイッチ（ゴール機能の設定）です。

バックグラウンドワークフロー、つまり `workflow` ツール、名前付きの `.grok/workflows/*.rhai` スクリプト、`/deep-research`、`/workflow` の起動は、**デフォルトでオン**です。設定、環境変数、またはリモート設定で無効にできます。

```toml
[workflows]
enabled = false                       # disable background workflows (or CROK_WORKFLOWS=0)
```

プロジェクトのワークフローは `<repo-root>/.grok/workflows/` から、ユーザーのワークフローは `~/.crok/workflows/` から検出されます。検出と呼び出しは、スクリプトの `meta.name` を基準にするため、各ファイル名を `meta.name` に合わせてください。組み込みはプロジェクトの名前より、プロジェクトの名前はユーザーの名前より優先されるため、スコープをまたいで名前が重複しないようにしてください。

起動のたびに、`deep-research-2` のような、セッション内で一意の表示用ハンドルが付きます。このハンドルが、`/workflow runs` ダッシュボードに表示され、`/workflow pause`、`resume`、`stop` に渡すものです。内部の実行 ID がコマンドに現れることはありません。番号付きのハンドルは、再利用できる定義名ではないため、新しい一意の `meta.name` を選び、編集したスクリプトを自分で保存するまで、ダッシュボードでは**保存**が無効になります。例は、[スラッシュコマンド](04-slash-commands.md)を参照してください。

### スキル

```toml
[skills]
paths = ["~/my-team-skills"]          # additional directories to scan
ignore = ["~/my-team-skills/wip"]     # paths to exclude
disabled = ["wip-skill"]              # skill names to keep listed but inactive
```

### ハーネスの互換性

Cursor、Claude、Codex に対する、ベンダー互換性を制御します。すべての項目のデフォルトは `true` です。セッションの項目は、外部セッションのスキャナーがそれを使うまで、ステージされたまま何もしません。各ツールには、`sessions` の項目と、対応する `resume-claude`、`resume-codex`、`resume-cursor` のスキルの両方が必要です。スキルがない場合、外部セッションに対するファイルシステムの I/O はゼロです。

```toml
[compat.cursor]
skills = true     # scan ~/.cursor/skills/ and <cwd>/.cursor/skills/
rules = true      # scan ~/.cursor/rules/ and <dir>/.cursor/rules/
agents = true     # scan ~/.cursor/ for named instruction files
mcps = true       # scan ~/.cursor/mcp.json and <cwd>/.cursor/mcp.json
hooks = true      # scan ~/.cursor/hooks.json and <cwd>/.cursor/hooks.json
sessions = true   # staged; no scanner consumer yet

[compat.claude]
skills = true     # scan ~/.claude/skills/ and <cwd>/.claude/skills/
rules = true      # scan ~/.claude/rules/ and <dir>/.claude/rules/
agents = true     # scan ~/.claude/ and <dir>/.claude/CLAUDE*.md
mcps = true       # scan ~/.claude.json for MCP servers
hooks = true      # scan ~/.claude/settings.json for hooks
sessions = true   # staged; no scanner consumer yet

[compat.codex]
sessions = true   # staged; no scanner consumer yet
```

Codex の `skills`、`rules`、`agents`、`mcps`、`hooks` の項目は予約されており、現在は何もしません。`.codex` の検出を有効にするものではありません。

Claude と Cursor では、`rules` と `agents` は独立しています。名前付きの指示ファイルをオフにしても、ホームやプロジェクトのルールディレクトリは無効にならず、ルールをオフにしても、名前付きのファイルは無効になりません。Claude の `agents` の項目は、ホームレベルの `~/.claude/` の名前付きファイルと、プロジェクトの `<dir>/.claude/CLAUDE*.md` を制御します。汎用の最上位の `Claude.md`、`CLAUDE.md`、`CLAUDE.local.md` は、引き続き認識されます。プロジェクトのルールのパスは、リポジトリのルートから現在のディレクトリまでの、すべてのディレクトリでスキャンされます。

各項目は、環境変数または `config.toml` で設定できます。名前については、環境変数のリファレンスを参照してください。解決順序: 環境変数 > config.toml > デフォルト（オン）。

`crok inspect` は、セッション開始時の解決がまだ必要な項目を、値が得られるまで `?` として報告します。環境変数または TOML の値が明示されている項目は、その値を使います。影響を受ける検出エントリは、JSON では `compatibilityStatus: "unresolved"`、人が読む出力では `[compat unresolved]` と報告されます。

### プラグイン

```toml
[plugins]
paths = ["~/my-plugins/custom-tools"]
disabled = ["user/a1b2c3d4/noisy-plugin"]
```

### ヒント

`[hints]` は、記憶された回答やモーダルのレイアウトなど、小さな永続的な UI の設定を保持します。Crok は、TUI を使うときにこれらを書き込みますが、手動で編集または削除することもできます。キーを削除すると、デフォルトに戻ります。

`[hints]` は、**有効な設定の統合結果**から、通常の優先順位で読み取られます。システムの管理設定 → ユーザーの `managed_config.toml` → ユーザーの `config.toml` → ユーザーの `requirements.toml` → システムの `requirements.toml` の順で、上位のレイヤーが優先されます。TUI が**書き込む**のは、常にユーザーの `~/.crok/config.toml` だけです。

```toml
[hints]
memory_modal_fullscreen = false        # remember the memory modal fullscreen state
new_session_worktree_mode = "never"    # /new worktree prompt: "ask" | "always" | "never"
fork_worktree_mode = "ask"             # /fork worktree prompt: "ask" | "always" | "never"
```

| キー | 型 | デフォルト | 説明 |
|-----|------|---------|-------------|
| `memory_modal_fullscreen` | bool | `false` | メモリのモーダルを最後にフルスクリーンで開いたかどうかを記憶します。 |
| `new_session_worktree_mode` | string | `"never"` | `/new` のワークツリーのプロンプト: `ask` はポップアップを表示し、`always` はワークツリーを作成し、`never` はスキップします。 |
| `fork_worktree_mode` | string | `"ask"` | `/fork` のワークツリーのプロンプト: `ask`、`always`、`never`。 |

### 通知

エージェントがターンを終えたとき、または承認が必要なときに、ターミナルの通知を送ります。ターミナルネイティブのプロトコル（OSC 9、OSC 99、OSC 777、BEL）を使い、デフォルトではフォーカスで制御されるため、ターミナルを見ていないときにだけ通知されます。

```toml
[ui.notifications]
method = "auto"           # auto|osc9|osc99|osc777|bel|none
condition = "unfocused"   # unfocused|always|never
idle_threshold_secs = 3   # seconds unfocused before a notification fires
events = ["turn_complete", "approval_required"]
sleep_prevention = true   # prevent display sleep during agent turns
progress_bar = true       # show tab progress bar (OSC 9;4)

[ui.notifications.title]
enabled = true
items = ["action-required", "spinner", "activity", "session-name", "crok"]
```

| オプション | 型 | デフォルト | 説明 |
|--------|------|---------|-------------|
| `method` | string | `"auto"` | 通知のプロトコル。`auto` は、お使いのターミナルに最適なものを選びます。 |
| `condition` | string | `"unfocused"` | 通知するタイミング: `unfocused`（ターミナルがフォーカスを失ったときのみ）、`always`、または `never`。 |
| `idle_threshold_secs` | integer | `3` | 通知が送られるまでの、フォーカスがない状態の最小秒数。 |
| `events` | array | `["turn_complete", "approval_required"]` | 通知のきっかけになるイベント。選択肢: `turn_complete`、`approval_required`、`session_ready`、`task_complete`、`agent_error`。 |
| `sleep_prevention` | bool | `true` | エージェントの作業中、ディスプレイをスリープさせません（macOS/Linux）。 |
| `progress_bar` | bool | `true` | ターミナルのタブに進捗インジケーターを表示します（OSC 9;4）。 |
| `title.enabled` | bool | `true` | エージェントの状態を反映するよう、ターミナルのタイトルを設定します。 |
| `title.items` | array | (上記を参照) | タイトルバーに表示される項目。選択肢: `action-required`、`spinner`、`activity`、`session-name`、`cwd`、`model`、`turn-timer`、`crok`。 |

#### ターミナルの対応状況

| ターミナル | 自動で選ばれるプロトコル | フォーカスの追跡 | プログレスバー |
|----------|---------------|----------------|--------------|
| iTerm2 | OSC 9 | あり | あり |
| Kitty | OSC 99 | あり | なし |
| Ghostty | OSC 777 | あり | あり |
| WezTerm | OSC 9 | あり | あり |
| Warp | OSC 9 | あり | なし |
| Alacritty | BEL | あり | なし |
| VS Code | BEL | あり | なし |
| Apple Terminal | BEL | なし | なし |
| VTE (GNOME Terminal) | OSC 777 | あり | なし |
| Crok Desktop | なし（ネイティブ） | 該当なし | 該当なし |
| 不明 | BEL | なし | なし |

`method = "auto"` の場合、Crok はターミナルのブランドを検出し、最適なプロトコルを選びます。上書きするには、`method` を明示的に設定します。

#### 通知フック

イベントが発生したときに、独自のコマンドを実行します。フックは、環境変数として `$GROK_EVENT`、`$GROK_MESSAGE`、`$GROK_SESSION_ID` を受け取ります。

```toml
# macOS native notification
[[ui.notifications.hooks]]
command = "terminal-notifier -title 'Crok' -message '$GROK_MESSAGE'"
events = ["turn_complete", "approval_required"]
only_unfocused = true
timeout_secs = 10

# Push to ntfy server
[[ui.notifications.hooks]]
command = "curl -s -d '$GROK_MESSAGE' ntfy.sh/my-crok-alerts"
events = ["turn_complete"]
only_unfocused = true
timeout_secs = 10

# Play a sound
[[ui.notifications.hooks]]
command = "afplay /System/Library/Sounds/Glass.aiff"
events = ["turn_complete"]
only_unfocused = true
timeout_secs = 5
```

| フックのオプション | 型 | デフォルト | 説明 |
|-------------|------|---------|-------------|
| `command` | string | (必須) | 実行するシェルコマンド。 |
| `events` | array | `[]` | このフックのきっかけになるイベント（空 = すべてのイベント）。 |
| `only_unfocused` | bool | `true` | ターミナルがフォーカスを失ったときのみ実行します。 |
| `timeout_secs` | integer | `10` | この秒数が過ぎたら、フックのプロセスを強制終了します。 |

#### トラブルシューティング

影響を受けているセッションで `/doctor` を実行してください。検出された通知とフォーカスの問題、関連する設定ファイル、解決の手順が表示されます。明示的な `method = "bel"` は、意図的なものとして扱われます。`method = "none"` は、通知とフォーカスに関する指摘をオフにします。

**スリープ防止が効かない:** macOS では、スリープ防止は CoreFoundation 経由の `IOPMAssertionCreateWithName` を使い、Linux では `systemd-inhibit`（`$PATH` 上にある必要があります）を使います。必要なツールが使えることを確認してください。防止が有効なのは、エージェントのターン中だけで、ターンが終わると自動的に解除されます。

### ステータスライン

フルスクリーンのページャーの下部にある、任意の行で、デフォルトでは無効です。`[ui.status_line]` で有効にします。

```toml
[ui.status_line]
type = "builtin"                # builtin | command | disabled
items = ["cwd", "model", "context"]
```

そのほかのキーは、`items`（表示する組み込みのセグメントを、順に指定）、`command`、`padding`、`refresh_interval`（秒単位。`command` の行をタイマーで再実行するため、障害ページや CI の状態がアイドル中のセッションにも届きます）です。[ステータスラインガイド](25-status-line.md)に、それらすべてと、`command` のスクリプトが stdin から読み取る JSON の仕様、スクリプトの例が記載されています。

ミニマルモードには、ステータスラインの行がありません。代わりに、ターミナルのタブのタイトルを使います（[通知](#notifications)の `title.items` を参照）。

### キーボードショートカット

キーボードショートカットは設定**できません**。すべてのバインドは組み込みです。完全なリファレンスについては、[キーボードショートカット](03-keyboard-shortcuts.md)を参照してください。

### テレメトリ

これらは独立した設定項目です（[使用状況のモニタリング](24-monitoring-usage.md#related-settings)を参照）。

- **`[features] telemetry`** / `CROK_TELEMETRY_ENABLED` — プロダクト分析のマスタースイッチ。
- **`[telemetry] trace_upload`** / `CROK_TELEMETRY_TRACE_UPLOAD` — セッショントレース。未設定の場合は、テレメトリに従います。
- **`[telemetry] otel_*`** / `CROK_EXTERNAL_OTEL` — 自分のコレクターへの外部 OTEL（下記）。

テレメトリがオンのとき、独自のコレクターを運用しているエンタープライズは、`[telemetry]` で、送信先を変更したり、一部をオフにしたりできます。

```toml
[telemetry]
events_url = "https://telemetry.your-company.com/events"  # send events to your own collector
events_api_key = "your-collector-token"                   # auth for your collector, if required
mixpanel_enabled = false                                  # disable Mixpanel product analytics
trace_upload = false                                      # disable session/trace uploads (inherits the telemetry toggle when unset)
```

これらは、テレメトリを自分のインフラストラクチャに向けるか、一部をオフにする場合にだけ設定してください。組み込みのエンドポイントと認証情報は Crok が管理しているため、デフォルトを使うには、未設定のままにしてください。

同じ `[telemetry]` テーブルは、**外部 OpenTelemetry ストリーム**も設定します。これは独立したオプトインで（上記のテレメトリの切り替えを必要としません）、厳選された、コンテンツを含まない使用状況のスキーマを、*自分の* OTLP コレクターに送ります。コレクターの認証は `OTEL_EXPORTER_OTLP_HEADERS` から取得され、ディスクに保存されることはありません。完全なスキーマ、環境変数、プライバシーモデルについては、[使用状況のモニタリング](24-monitoring-usage.md)を参照してください。

```toml
[telemetry]
otel_enabled = true                                       # external OTEL master switch (= CROK_EXTERNAL_OTEL)
otel_metrics_exporter = "otlp"                            # otlp | console | none
otel_logs_exporter = "otlp"                               # otlp | console | none
otel_endpoint = "https://collector.corp.example:4318"     # OTLP base endpoint
otel_protocol = "http/protobuf"                           # http/protobuf | grpc
otel_certificate = "/etc/ssl/corp-ca.pem"                 # optional: trust private CA (path only)
otel_client_certificate = "/etc/ssl/client.crt"           # optional: mTLS client cert (path only)
otel_client_key = "/etc/ssl/client.key"                   # optional: mTLS client key (path only)
otel_log_user_prompts = false                             # content gate (admins pin via requirements)
otel_log_assistant_responses = false                      # unset follows prompts; pin false for prompts-only
otel_log_tool_details = true                              # metadata/preview; enterprise default on for SIEM join
otel_log_tool_content = false                             # full-body gate; independent of details — does not imply names/paths
```

署名付き `requirements.toml` に記載された `[telemetry] otel_*` のキーは、プロセスの環境変数より**優先して固定**されます（送信先のロック）。`managed_config.toml` ではそうなりません。`headers` キーはありません。コレクターのトークンは、`OTEL_EXPORTER_OTLP_HEADERS` に置いたままにします。[使用状況のモニタリング](24-monitoring-usage.md)を参照してください。

### バージョンの固定

CLI が自動更新できるバージョンと、実行できるバージョンを制御します。これらは `[cli]` で設定するか、フリート全体のポリシーとして管理レイヤーで設定します。それぞれに環境変数による上書きがあり、CI やテスト向けに、範囲を厳しくする方向にだけ働きます。

> **変更:** `minimum_version` は、起動をブロックしなくなりました。現在は、アップデーターに対する、ソフトなダウングレード防止の下限です。古いバージョンの起動を妨げる、ハードな下限には、`required_minimum_version` を使ってください。

```toml
[cli]
minimum_version = "0.2.109"          # updater won't downgrade below this
maximum_version = "0.2.180"          # updater won't install above this
required_minimum_version = "0.2.100" # refuse to start below this
required_maximum_version = "0.2.200" # refuse to start above this
```

- `minimum_version`（`CROK_MINIMUM_VERSION`）は、ソフトなダウングレード防止の下限です。アップデーターは、これを下回る対象をスキップし、現在のバージョンを維持します。起動をブロックすることはありません。
- `maximum_version`（`CROK_MAXIMUM_VERSION`）は、ソフトな上限です。アップデーターは、対象をこの値までに制限し、これを超えてインストールすることはありません。
- `required_minimum_version`（`CROK_REQUIRED_MINIMUM_VERSION`）と `required_maximum_version`（`CROK_REQUIRED_MAXIMUM_VERSION`）は、ハードな境界です。実行中のバージョンが範囲外の場合、CLI は起動時に終了し、承認されたバージョンをインストールするようユーザーに指示します。範囲外のインストールから回復できるよう、`crok update` と `crok --version` は引き続き動作します。
- 境界は、設定レイヤーをまたいで、厳しくする方向にだけ解決されます。下限は最も高い値、上限は最も低い値を採用するため、管理されている境界を緩めることはできず、ユーザーや環境変数の境界が、管理されたハードな境界を打ち消すこともできません。無効な値は無視されるため、不正なポリシーが起動をブロックすることはありません。
- 明示的な `crok update --version X` は、新しすぎるインストールから回復できるよう、上限を超えても許可され、ハードな下限を下回る場合は拒否されます。

### エンタープライズでのデプロイ

エンタープライズで使うための、完全な設定です。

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

## pager.toml（外観の設定）

場所: `~/.crok/pager.toml`。TUI の見た目と操作感を制御します。変更は、再起動後に適用されます。

### ターミナル

```toml
[terminal]
alt_screen = "auto"                   # fullscreen mode: "auto", "always", "never"
```

- `auto`（デフォルト）: ターミナルが対応している場合に、代替画面を使います。
- `always`: 常に代替画面を使います。
- `never`: ターミナルのメインのスクロールバックバッファ内で、インラインで実行します。

### アニメーション

```toml
[animation]
fps = 30                              # animation frame rate (ticks per second)
wave_rows = 32                        # rows per wave cycle for accent animation
```

### プロンプト

```toml
[prompt]
collapse_unfocused = true             # collapse prompt when scrollback is focused
mouse_hover = true                    # show hover highlight on the prompt widget
show_prefix = true                    # show the prompt prefix character
```

コンパクトモードはここには保存されません。実行時に、`[ui] compact_mode` または `/compact-mode` コマンドで制御します。

### スクロールバック

```toml
[scrollback.layout]
outer_vpad = 1                        # vertical padding
outer_hpad_left = 2                   # left horizontal padding
outer_hpad_right = 2                  # right horizontal padding
block_pad_left = 2                    # padding inside block, left of content
block_pad_right = 2                   # padding inside block, right of content

[scrollback.scrollbar]
enabled = true                        # show scrollbar
gap_left = 0                          # gap between content and scrollbar
gap_right = 0                         # gap between scrollbar and screen edge

[scrollback.scroll]
margin = 0                            # minimum context lines above/below selection
min_page_fraction = 0                 # minimum scroll as % of viewport (0-100)
follow_indicator = "center"           # ▼/▲ scroll indicators: "center" or "none"
follow_auto_select = true             # auto-select latest entry in follow mode
follow_by_overscroll = true           # scrolling past bottom engages follow mode
anchor_on_fold = true                 # keep block position when folding
respect_manual_folds = true           # opt-in (default: false): keep manually folded blocks as-is during streaming/finish; expanding while following stops auto-scroll

[scrollback.display]
sticky_headers = true                 # pin user prompts as sticky headers
tab_width = 4                         # spaces per tab character
expandable_indicator = true           # show expand indicator on foldable entries
expandable_indicator_running = true   # show indicator on running entries
expandable_indicator_char = "›"       # character for the expand indicator (default: "›")
selection_buttons = false             # show copy/view buttons on selection
line_under_last_entry = false         # horizontal line below last entry
group_selection_split = true          # split selection box for expanded blocks
highlight_overlays_border = false     # highlight extends over selection box border
dim_accent = 0.5                      # dimming factor for collapsed accents (0.0-1.0)
```

`respect_manual_folds` は、デフォルトでオフです。オンにすると、手で折りたたんだブロックが固定されます。ストリーミングの更新や完了イベント（たとえば、思考ブロックの終了）は、その折りたたみ状態に影響せず、フォローモードで新しいコンテンツを追っている間にブロックを展開すると、自動スクロールが止まり、表示位置が維持されます。フォローは、`Shift+G`、最後のエントリでの `j`、下端を越えたスクロール、または新しいプロンプトの送信で再開されます。`Shift+E` はすべての固定を解除し、`Ctrl+E` は思考ブロックの固定を解除します。

### ブロックの設定

```toml
[scrollback.blocks.edit]
indent = true                         # indent diff content
vpad = false                          # vertical padding
# expanded_by_default = true          # Unset follows Collapsed edit blocks. When that setting is on,
                                      # edits start collapsed even if this line is true.
dual_line_numbers = false             # two-column line numbers (old + new)
# line_summary = false                # show +N/-M in the collapsed header; unset follows the same flag
hunk_separator = "…"                  # separator between diff hunks (default: "…")

[scrollback.blocks.prompt]
vpad = true                           # vertical padding
show_prefix = true                    # show prompt prefix character
min_lines = 2                         # minimum content lines in sticky mode

[scrollback.blocks.thinking]
animate = true                        # animated accent while thinking
truncated_lines = 3                   # lines in truncated mode
```

### プラグイン

```toml
disable_plugins = false               # hide hooks/plugins UI entirely
```

---

## 環境変数

主なものを挙げます。完全な一覧は、README を参照してください。

### 認証

| 変数 | 説明 |
|----------|-------------|
| `XAI_API_KEY` | console.x.ai の API キー |
| `CROK_AUTH_PROVIDER_COMMAND` | 外部の認証バイナリのパス |
| `CROK_AUTH_PROVIDER_LABEL` | TUI のログイン画面に表示される名前 |
| `CROK_AUTH_TOKEN_TTL` | トークンの有効期間（秒） |
| `CROK_AUTH_EARLY_INVALIDATION_SECS` | 有効期限の何秒前に更新するか（デフォルト: 300） |
| `CROK_OIDC_ISSUER` | OIDC の発行者 URL |
| `CROK_OIDC_CLIENT_ID` | OIDC のクライアント ID |

### エンドポイント

| 変数 | 説明 |
|----------|-------------|
| `CROK_CLI_CHAT_PROXY_BASE_URL` | API プロキシのベース URL を上書きします |

### 機能

| 変数 | 説明 |
|----------|-------------|
| `CROK_MEMORY` | セッションをまたぐメモリを有効（`1`）または無効（`0`）にします |
| `CROK_SUBAGENTS` | サブエージェントを有効（`1`）または無効（`0`）にします |
| `CROK_WORKFLOWS` | バックグラウンドワークフローを有効（`1`）または無効（`0`）にし、`/goal` の駆動方式を選びます（デフォルトはオン: ホストが所有するワークフローの駆動方式。オフ: 従来の `update_goal`） |
| `CROK_WEB_FETCH` | web_fetch ツールを有効（`1`）または無効（`0`）にします |
| `CROK_WEB_FETCH_ALLOW_LOCAL` | `web_fetch` が、明示的なループバックのホスト（`localhost` / `127.0.0.0/8` / `::1`）にのみ到達することを許可します。`[toolset.web_fetch] allow_local` と同じです。デフォルトはオフで、プライベート/メタデータはブロックされたままです。 |
| `CROK_AGENT` | カスタムのエージェント定義のパスまたは名前 |
| `CROK_SANDBOX` | サンドボックスプロファイル（off、workspace、devbox、read-only、strict、またはカスタムのプロファイル名） |
| `CROK_EXIT_TIMEOUT_SECS` | 終了が要求されてから、終了処理がハングした場合にプロセスを強制終了するまでの秒数（デフォルト: 20。`0` で無効。5 秒後にハード終了が続きます） |

### ログ

| 変数 | 説明 |
|----------|-------------|
| `CROK_LOG_FILE` | このファイルパスにログを書き込みます（そのままパスとして使われます） |
| `RUST_LOG` | ログレベルのフィルター（例: `debug`）。`CROK_LOG_FILE` のログとヘッドレスの stderr 出力を制御します |

### パス

| 変数 | 説明 |
|----------|-------------|
| `CROK_HOME` | 設定ディレクトリを上書きします（デフォルト: `~/.crok`） |
| `CROK_RESPECT_GITIGNORE` | gitignore によるフィルタリングを強制的にオン（`1`）またはオフ（`0`）にします。`[tools] respect_gitignore` を上書きします |

### テレメトリ

| 変数 | 説明 |
|----------|-------------|
| `CROK_TELEMETRY_ENABLED` | テレメトリの有効/無効 |
| `CROK_TELEMETRY_TRACE_UPLOAD` | セッショントレースのアップロードの有効/無効 |
| `CROK_TELEMETRY_MIXPANEL_ENABLED` | Mixpanel だけの有効/無効 |
| `CROK_EXTERNAL_OTEL` | 自分のコレクターへの外部 OTEL（[24-monitoring-usage.md](24-monitoring-usage.md) を参照） |
| `CROK_FEEDBACK_ENABLED` | フィードバックシステムの有効/無効 |
| `CROK_DEPLOYMENT_KEY` | エンタープライズ向けの管理 API キー |

---

## ファイルの場所

| パス | 説明 |
|------|-------------|
| `~/.crok/config.toml` | メインの設定ファイル |
| `~/.crok/pager.toml` | TUI の外観の設定 |
| `~/.crok/auth.json` | 認証情報（自動管理） |
| `~/.crok/sessions/` | 永続化されたセッション（作業ディレクトリごとに整理） |
| `~/.crok/memory/` | セッションをまたぐメモリのファイルとインデックス |
| `~/.crok/skills/` | ユーザースコープのスキル定義 |
| `~/.crok/plugins/` | ユーザースコープのプラグイン |
| `~/.crok/agents/` | ユーザースコープのエージェント定義 |
| `~/.crok/lsp.json` | LSP サーバーの設定（ユーザースコープ） |
| `~/.crok/logs/` | ログファイル: `unified.jsonl`（`crok logs` で読めます）と MCP サーバーのログ |
| `.grok/config.toml` | プロジェクトスコープの MCP サーバー、プラグイン、権限ルール |
| `.grok/skills/` | プロジェクトスコープのスキル定義 |
| `.grok/plugins/` | プロジェクトスコープのプラグイン |
| `.grok/agents/` | プロジェクトスコープのエージェント定義 |
| `.grok/hooks/` | プロジェクトスコープのフック |
| `.grok/lsp.json` | LSP サーバーの設定 |

### ログを読む

エージェント、ターミナル UI、Crok Desktop は、1 つのファイル `~/.crok/logs/unified.jsonl` に追記します。1 行に 1 つの JSON オブジェクトで、古い半分を破棄することで 5 MB 未満に保たれます。`crok logs` は、これをタイムラインとして出力します。

```bash
crok logs --errors                  # warnings and errors, newest last
crok logs -f                        # follow the log while you reproduce a problem
crok logs --session 01a0e1a1 -n 0   # everything logged for one session
crok logs --since 10m --src agent --grep acp.request_failed
crok logs --json | jq .ctx          # the stored lines, for your own tooling
```

`--level` は、表示する最も低い重要度のレベル（`error`、`warn`、`info`、`debug`）を、`--src` は書き込み元（`agent`、`tui`、`desktop`）を選び、`--path` はファイルの場所を表示します。

エージェントが失敗させたすべてのリクエストは、メソッド、エラーコード、エラーの `data`（メッセージが「Internal error」だけのときの原因を保持します）とともに、`acp.request_failed` としてログに記録されます。エージェントの警告とエラーは、それを発生させたソースの位置とともに、`ctx.target` と `ctx.at` に記録されます。繰り返されるソースは、1 分あたり 10 件までに制限され、次のエントリには、破棄された件数が `ctx.suppressed` として報告されます。

### Crok が `config.toml` を保存する方法

**`~/.crok/config.toml`** への書き込み（`/settings`、`/vim-mode`、その他のユーザー設定の保存）は、末端のシンボリックリンクをたどります。アトミックなリネームで、参照先（dotfiles リポジトリ内のファイル）に書き込まれます。リンクはリンクのままです。リンクが宙に浮いている場合は、書き込みによって、参照先が通常のファイルとして作成されます。

**プロジェクトの** `.grok/config.toml` への書き込み（MCP/プラグイン/権限の編集）は、末端のシンボリックリンクを通常のファイルで**置き換えます**。これにより、以降の保存がリンクをたどってリポジトリの外に出ることを防ぎます。

解析できないユーザーの `config.toml` は、上書きされません。構文を修正する（またはバックアップを復元する）してから、もう一度保存してください。

---

## プロジェクトスコープの設定

一部の設定は、リポジトリ内の `.grok/` にファイルを置くことで、プロジェクトごとに設定できます。

| ファイル | 設定するもの |
|------|--------------------|
| `.grok/config.toml` | MCP サーバー、プラグイン、権限ルール、`[mcp] max_output_bytes` のツール結果の上限（そのほかのセクションは `~/.crok/config.toml` からのみ読み込まれます） |
| `.grok/skills/` | プロジェクト固有のスキル |
| `.grok/hooks/` | プロジェクト固有のライフサイクルフック |
| `.grok/agents/` | プロジェクト固有のエージェント定義 |
| `.grok/lsp.json` | LSP サーバーの設定 |
| `.grok/sandbox.toml` | カスタムのサンドボックスプロファイル |
| `AGENTS.md` | プロジェクトの指示（システムプロンプト） |

プロジェクトスコープの MCP サーバーは、同じ名前のグローバルなものを上書きします（統合ではなく、完全な置き換えです）。

---

## LSP サーバー

言語サーバーは、パッシブな診断と、任意の `lsp` ツールの基盤です（[`lsp_tools`](#general-settings) の機能フラグを参照）。定義は 3 つのソースから取得され、サーバー名で統合されます。

| ソース | 場所 | スコープ |
|--------|----------|-------|
| ユーザー | `~/.crok/lsp.json` | すべてのプロジェクト |
| プロジェクト | `.grok/lsp.json` | 現在のリポジトリ |
| プラグイン | 信頼されたプラグインの `.lsp.json` ファイル、またはその `plugin.json` 内のインラインの `lspServers` ブロック | プラグインが有効なすべての場所 |

同じサーバー名が複数のソースから来る場合は、優先度の高い順に解決されます。

1. **プロジェクト** — `.grok/lsp.json`
2. **ユーザー** — `~/.crok/lsp.json`
3. **プラグイン** — ファイルベースの `.lsp.json`、次にインラインの `lspServers`。プラグインの読み込み順

プロジェクトとユーザーのエントリは、同名の優先度の低いものを置き換えます。プラグインのエントリは、ローカルのファイルですでに定義されていない名前のサーバーだけを追加するため、ローカルの `lsp.json` が常にプラグインより優先されます。プラグインの LSP サーバーは、プラグインが信頼された後にだけ読み込まれます（[プラグイン](09-plugins.md)を参照）。
