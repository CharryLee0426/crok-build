# ブラウザとコンピュータの操作

2 つの任意のツールにより、Crok はターミナルの外でも作業できます:

- **`browser`** は、あなたのアカウントにサインインした自分のウェブブラウザ、または Crok 専用のブラウザで動作します。ページを開き、読み取り、クリックし、入力し、フォームに記入し、タブを管理します。
- **`computer`** は、画面を見て、任意のアプリでマウスとキーボードを使います (macOS のみ)。

どちらも、オンにするまではオフです。これらは Crok 自身のツールなので、サインインできるすべてのモデルプロバイダー (OpenRouter、OpenAI Codex、Claude API、DeepSeek、Meta Model API、GLM Coding Plan) で動作し、Anthropic の API に限りません。アクションは Anthropic のブラウザとコンピュータのツールセット (`browser_toolset_20260801` と `computer_toolset_20260801`) に従うので、それらを知っているモデルは、同じ名前、入力、応答を見つけられます。

---

## オンにする

| 場所 | 方法 |
|---|---|
| ターミナル | `/browser-use` と `/computer-use` (`on`、`off`、または何も付けずに切り替え)、または `/settings` → **ブラウザ操作** / **コンピュータ操作** |
| Crok Desktop | **設定** → **ブラウザとコンピュータの操作**、または同じ 2 つのコマンド |
| `config.toml` | `[features]` の `browser_use` と `computer_use` |
| 環境変数 | `CROK_BROWSER_USE=1`、`CROK_COMPUTER_USE=1` |

```toml
[features]
browser_use = true
computer_use = true     # macOS only
```

このスイッチは、セッションの開始時に読み込まれます。ターミナルでは、変更したら Crok を再起動してください。Crok Desktop では、新しいタスクのすべてに変更が反映されます。

---

## ブラウザ

デフォルトでは、Crok は**あなた自身のブラウザ**で動作します。すでに使っている Chrome に Crok 専用のウィンドウを開き、最後に使ったプロファイルを使うので、サインインしているすべてのサイトはサインインしたままで、Crok のために改めてサインインする必要はありません。見つかった最初の Chromium ベースのブラウザ (Google Chrome、Chromium、Microsoft Edge、Brave)、または `[toolset.browser] executable` で指定したブラウザを使います。Crok が見て操作できるのは、自分が開いたタブだけです。あなた自身のタブとウィンドウが、モデルに見えることはありません。各セッションは自分専用のタブで作業し、終了時にそれらを閉じます。

### Crok を入れる

Chrome が別のアプリをブラウザに入れるのは、あなたが許可したときだけで、2 つのステップがあります:

1. **一度だけ:** Chrome で `chrome://inspect/#remote-debugging` を開き、**Allow remote debugging for this browser instance** をオンにします (Chrome 144 以降)。オフにするまで、再起動をまたいでオンのままです。
2. **セッションごと:** Crok のセッションが初めてブラウザを使うとき、Chrome が **Allow remote debugging?** と尋ねます。**Allow** をクリックしてください。これは、Crok Desktop のタスクごとに 1 回、ターミナルでは `crok` の実行ごとに 1 回です。Crok は、あなたの回答を 2 分間待ちます。

Crok が接続している間、Chrome はウィンドウ全体に「Chrome is being controlled by automated test software」と表示します。Chrome が起動していなければ、Crok が通常どおり起動します。セッションが終了しても、Chrome は動き続けます。ダウンロードは、ブラウザの設定で指定した場所に保存されます。

Chrome 自身の警告が当てはまります。許可したアプリは、サインイン済みのサイトを含め、あなたと同じブラウザの制御権を得ます。Crok は、ページ内で操作する前と、新しいサイトを開く前に、引き続き確認します ([権限](#permissions) を参照)。このスイッチは、アプリが*尋ねる*ことを可能にするだけで、あなたの **Allow** なしには何も入れません。ほかの Chromium ベースのブラウザも、inspect ページに同じスイッチがある場合は、同じように動作します。

### Crok 専用のプロファイル

Crok をあなた自身の閲覧と切り離すには、専用のブラウザプロファイルを与えます:

```toml
[toolset.browser]
profile = "crok"
```

すると Crok は、プロファイル `$CROK_HOME/browser/profile` (または `profile_dir`) でブラウザを実行します。Crok がサインインしておくべきサイトには、そのウィンドウで一度サインインします。許可する必要はなく、ブラウザはウィンドウなしで動かせ (`headless = true`)、ダウンロードは `$CROK_HOME/browser/downloads` に保存されます。ブラウザは、最初のブラウザ操作で起動するか、そのプロファイルですでに動いているものに Crok が接続し、最後のセッションがタブを残さずに離れると、Crok が終了させます。Crok Desktop では、**設定** → **ブラウザとコンピュータの操作** → **ブラウザのプロファイル** で選びます。

### モデルができること

| 種類 | アクション |
|---|---|
| 見る | `screenshot`、`zoom`、`read_page` (ページの要素。それぞれに `ref_12` のような参照が付きます)、`find`、`get_page_text` |
| 操作する | `navigate` (アドレス、`back`、`forward`、`reload`)、`left_click`、`right_click`、`middle_click`、`double_click`、`triple_click`、`hover`、`left_click_drag`、`left_mouse_down`、`left_mouse_up`、`mouse_move`、`scroll`、`scroll_to`、`type`、`key`、`hold_key`、`form_input`、`file_upload`、`wait` |
| タブ | `new_tab`、`list_tabs`、`switch_tab`、`close_tab` |
| デバッグ | `read_console`、`read_network`、`javascript_exec` |

クリックなどのポインターの操作は、`read_page` や `find` の要素の参照、または直前のスクリーンショット上の点のどちらかを受け取ります。各応答は、セッションのタブと、どれがアクティブかで終わります。モデルの 1 回の応答に含まれる複数のブラウザ呼び出しは、順に実行されます。1 つが失敗すると、その応答の残りの呼び出しは実行されないので、モデルは続ける前に改めて確認します。

ページがダイアログで作業を止めることはできません。alert は受け入れられ、confirm と prompt は閉じられ、どのダイアログが現れたかが応答で報告されます。ダウンロードも報告されます。

---

## コンピュータ (macOS)

macOS の **Crok Desktop** と**ターミナル TUI** では、`computer` ツールで Skydive / Freefall 方式のデスクトップコンパニオンと自動操作を利用できます。リアルタイムの画面とアクセシビリティの `#N` 要素一覧を読み取り、モデルを呼ばずに即時コマンドを実行します。60 Hz のフローティングカーソルとガイドを表示し、どこからでも **Esc × 2** で操作を止められます。

### 4 種類の実行モード

| モード | 動作 |
|---|---|
| `background` | **Crok Desktop の既定値です。** アクセシビリティ（`press_element`、`type_element`、`focus_element`）を使い、対象アプリにバックグラウンドでイベントを送ります。マウスポインタは動かず、ほかのアプリで作業を続けられます。 |
| `dry-run` | **ターミナルの既定値です。** 操作を計画して対象位置をプレビューします。OS には入力を送りません。 |
| `drive` | 実際のマウスとキーボードを使います（`CGEventPost`）。明示的な許可（`drive_consent = true`）が必要です。マウスやキーボードを操作すると、エージェントはすぐに一時停止します。 |
| `guide` | 読み取り専用の解説モードです。位置の指示、円、矢印、強調表示、Markdown の回答カードだけを使えます。安全チェックと実行側の両方で、クリック、文字入力、キー操作を拒否します。 |

### コンパニオン、Live、Fast Stream

TUI の Live 接続は、開始したセッションに属します。接続中に `/inbox` を開いてほかのセッションを確認できます。リクエストの送信や返信の確認は元のセッションに戻って行います。同じ TUI のどのセッションからでも `/computer-use stop` で、接続処理中も含めて Live を停止できます。**セッションを切り替えても画面共有は続きます。**

Crok Desktop またはターミナルでコンピュータ操作を有効にすると、次の機能が使えます。

- **メニューバーとコマンドボックス**。macOS のメニューバーのカーソルをクリックするか、**`⇧⌘Space`** を押すか、**タスク → コンピュータ操作コンパニオン** を選びます。ボックスを開くか **`⌃Space`** を押し続けると ScreenCaptureKit とアクセシビリティの `#N` 一覧を事前に準備し、初回のキャプチャ待ちを省きます。
- ボックスで **Live** をクリックするか、TUI で `/computer-use live start` を実行すると、Gemini Live または OpenAI Realtime と WebSocket の常時接続を確立します。どちらも画面を受信してツール（`act`, `find`, `draw`, `say`, `stop`）を呼び出せます。ターミナルのやり取りはテキストで行います。Crok Desktop では音声も使えます。
- **全プロバイダー対応の行単位 SSE 配信**。Gemini Live や OpenAI Realtime のキーがなくても、Crok Desktop で**プロジェクトを開いていなくても**、Fast Stream（`live_backend = "fast"` または自動切り替え）は OpenRouter、Anthropic、OpenAI、Gemini から Freefall のプレーンテキストコマンドを SSE で受信します。`\n` が届いた瞬間に 1 行目を実行し、その間に 2 行目の生成が進みます。
- **即時コマンド（10 ミリ秒未満）**。`scroll down`, `scroll up`, `page down`, `page up`, `again`, `undo`, `redo`, `copy`, `paste`, `next tab`, `zoom in`, `open Safari`, `open github.com`, `stop` はモデルを呼び出さずローカルで実行します。ブラウザが最前面にあるときは `reload`, `back`, `forward`, `new tab`, `find` も使えます。
- **意味による指定 `@"target"` と要素番号 `#N`**。モデルと Live ツールは `click @"Send button"`、`scroll @"second tab" 0 -5`、`action: "find"`（`@t1` を返します）で対象を指定できます。アクセシビリティツリーをローカルで照合し（`< 2 ms`）、開いているメニューやダイアログを優先します。役割、順序、日本語・中国語・韓国語にも対応します。
- **専用の `<computer_use>` システムプロンプト**。macOS で `[features].computer_use = true` にすると、メインエージェントに動的な `<computer_use>` ブロックを追加します。現在のモード（`background` / `guide` / `drive` / `dry-run`）、単一アプリへの制限、`#N` / `@"target"` の指定、`command_lines` による一括処理（最大 6 ステップ）、自動観察、画面上の信頼できないテキストへの対策、区切ったアプリ別メモを含みます。
- **応答時間の短縮**。`TCP_NODELAY` の常時ループバック接続と、画面が安定すると処理を再開する `wait_change` を利用します。操作後の自動観察（`auto_observe_after_act = true`）でモデルとの往復を半減し、`CGEvent` で UTF-16 を一度に最大 20 コード単位送ります。クリック、ドラッグ、同時押しの間隔を短縮し、コンパニオンも高速で移動します（`companion_speed = "fast"`）。
- **60 Hz のコンパニオンとガイド**。しずく形のカーソルがベジェ曲線に沿って操作位置に移動し、クリックの波紋、マイクの波形、遅延、状態、ホバー中に一時停止する確認ボタンを表示します。誤操作を防ぐため 0.5 秒間は合成入力を無視します。ガイドでは `circle`, `box`, `arrow`, `highlight`, `step`, `card`, `answer` など 15 種類の図形を描けます。
- **ターミナルとデスクトップの連携**。Crok Desktop が開いていると、ターミナルの `crok` が認証済みのループバック接続を自動で維持します（`127.0.0.1`、一時ポートと 32 バイトのランダムトークンを `$CROK_HOME/computer-bridge.json` に保存、権限 `0600`）。複数のターミナルセッションで ScreenCaptureKit の画面、`wait_change`、アクセシビリティ要素、コンパニオン表示を共有できます。

### プライバシーと安全対策

- **単一アプリのキャプチャ**。画面共有を**プライベート（1 つのアプリ）**（`capture_mode = "app"`、`target_app = "Safari"`）にすると、キャプチャ、要素一覧、クリックを 1 つの実行中のアプリ（`pid + launch time`）に限定します。アプリを終了した場合やウインドウがない場合は、画面を共有しません。
- **パスワードの保護**。既定の `hide_password_managers = true` では、Mac から送信する前に 1Password、Bitwarden、キーチェーンアクセス、KeePassXC、Dashlane などの既知のウインドウを黒く塗りつぶします。パスワード欄にフォーカスがある間は送信を停止します。
- **安全チェックと必須の確認**。危険なシェルコマンド、難読化したコマンド、ロック、ログアウト、強制終了のキー操作を拒否します。バックグラウンドとプライベートではグローバルショートカットも拒否します。アプリの終了（`⌘Q`）、ウインドウやタブを閉じる操作（`⌘W`）、認証情報やパスワードの入力は、`confirmations = false` の場合もセッションの承認後も毎回確認します。
- **緊急停止と手動操作**。どのモードでも 1 秒以内に **Esc を 2 回**押せば操作を停止し、押したままのキーやボタンを離します。`drive` と `dry-run` では、マウスを動かしたりキーを押したりするとすぐに一時停止します。感度は `sensitive`、`standard`、頭部やゲームパッドでの操作向けの `assistive` から選べます。
- **アプリ別のメモと 6 項目の計測**。`$CROK_HOME/computer-app-notes.json` に短いヒントを保存できます。そのアプリの使用中だけ、プロンプト構造を示す記号を除去し、信頼できないデータとして区切って送ります。`/computer-use replay` で各操作の所要時間を確認できます。

### macOS の権限

macOS は Crok を実行するアプリ（Crok Desktop またはターミナル）の権限を求めます。

- **画面収録**で画面をリアルタイムに取得します。
- **アクセシビリティ**で `#N` の一覧を読み取り、バックグラウンドでクリックし、入力を送信します。
- **入力監視**で Esc × 2 と手動のマウス・キーボード操作を検出し、すぐに制御を返します。
- **マイク**（任意）で Crok Desktop のプッシュトゥトークと Live の常時音声対話が使えます。

**システム設定 → プライバシーとセキュリティ**で許可してください。Crok Desktop の**設定 → ブラウザとコンピュータの操作**に 4 項目が表示され、未許可の項目には**許可…**ボタンが付きます。

Crok Desktop のすべてのバージョンは、同じ証明書で署名されているので、更新してもこれらの権限は引き継がれます。ターミナルでは、権限はターミナルアプリのものなので、Crok の更新で変わることはありません。

### `/computer-use` スラッシュコマンド

| コマンド | 動作 |
|---|---|
| `/computer-use [on\|off]` | `[features].computer_use` の切り替えまたは設定 |
| `/computer-use mode <dry-run\|background\|drive\|guide>` | 実行モードを変更 |
| `/computer-use live [start\|stop\|status\|backend <auto\|gemini\|openai\|fast>]` | 常時接続の Live WebSocket または行単位の高速 SSE 配信を制御 |
| `/computer-use speed <slow\|normal\|fast>` | コンパニオンの移動速度を調整（既定 `fast`） |
| `/computer-use auto-observe <on\|off>` | 操作後の自動観察を切り替え（既定 `on`） |
| `/computer-use capture <screen\|app> [AppName]` | 画面全体と単一アプリのキャプチャを切り替え |
| `/computer-use target <AppName\|clear>` | 対象アプリを設定または解除 |
| `/computer-use drive-consent <on\|off>` | `drive` でのマウスとキーボードの制御を許可または解除 |
| `/computer-use tolerance <sensitive\|standard\|assistive>` | 手動操作の検出感度を調整 |
| `/computer-use confirm <on\|off>` | 通常の確認を切り替え（終了、閉じる操作、認証情報は常に確認） |
| `/computer-use privacy <on\|off>` | パスワード管理アプリと保護された入力欄の非表示を切り替え |
| `/computer-use notes [list\|add <App> <note>\|rm <App> [idx]]` | `$CROK_HOME/computer-app-notes.json` のアプリ別メモを管理 |
| `/computer-use do <request>` | 即時コマンドをローカルで実行、接続中の Live に転送、または行単位の高速 SSE 配信で実行 |
| `/computer-use prompt` | 現在の `<computer_use>` システムプロンプトを表示 |
| `/computer-use status` / `doctor` | モード、権限、ブリッジ接続、最近の計測データを確認 |
| `/computer-use replay` | 直近の実行の 6 項目の計測表を表示（`$CROK_HOME/computer-runs/`） |
| `/computer-use stop` | 緊急停止し、Live を終了してキーとボタンを離す |

次のことが、動作を予測しやすくします:

- 画面は長辺 1568 ピクセル以内（約 115 万画素）に縮小し、256 × 160 の輝度比較で変化のない画像を除外します。1.5 秒以上前の画像で対象付近の画素が変わった場合や、要素が 1 ポイントを超えて移動した場合は、クリック前に操作を拒否します。
- マウスとキーボードを制御できるのは、一度に 1 つのセッションだけです。ほかのセッションが試みると、最初のセッションが 2 分間アイドルになるか終了するまで、コンピュータが使用中だと伝えられます。
- `computer` ツールを受け取るのはメインのエージェントだけで、サブエージェントは受け取りません。
- 操作が完了、失敗、中断するとキーやマウスボタンを離します。`hold_key` と `wait` は最長 60 秒、1 回の `scroll` は最大 30 ステップです。

途中で停止するには **Esc を 2 回**押すか、`drive` でマウスやキーボードを操作するか、ターミナルで `Ctrl+C` を押すか、コンパニオンの停止ボタンをクリックします。

---

## 権限

どちらのツールも、ほかのすべてのツールと同じ承認を経ます ([権限と安全性](22-permissions-and-safety.md) を参照):

- **閲覧に確認は不要です。** スクリーンショット、`observe`、`find`、ページの読み取り、テキスト検索、タブの作成や切り替え、ブラウザ内のスクロール、ポインタの移動、ガイドの `point`/`draw`/`clear_drawings`/`say`、コンソールとネットワークリクエストの読み取りはファイルの読み取りと同じ扱いです。
- **アドレスを開くことは、Web 取得です**: `navigate` はサイトごとに確認され、`WebFetch(domain:…)` ルールと記憶されたドメインが適用されます。戻る、進む、再読み込みは、確認されません。
- **操作するときは、先に確認されます**: クリック、`#N` 要素の押下、入力、そのほかページや画面を変えるアクションです。**はい、このセッション中はブラウザ操作を許可** (または **はい、このセッション中はコンピュータ操作を許可**) と答えると、セッションが終わるまで確認されなくなります。
- **機密性の高い操作は毎回確認します。** `javascript_exec`、`file_upload`、アプリの終了（`⌘Q`）、ウインドウやタブを閉じる操作（`⌘W`）、破壊的なショートカット、認証情報やパスワードの入力はセッションの一括承認に含みません。`[toolset.browser] javascript = false` または `file_upload = false` でスクリプトやアップロードを無効にできます。

Always-approve と Auto-review は、ほかのツールと同じように適用されます。ブラウザを特定のサイトにとどめるには、`[toolset.browser]` で `allowed_domains` または `blocked_domains` を設定します。それ以外は、`navigate` が拒否します。

---

## モデルを選ぶ

ツールを呼べるモデルなら両方を使えます。スクリーンショットの読み取りには画像対応モデルが必要です。テキスト専用でもブラウザでは `read_page`、`find`、`get_page_text` が使え、コンピュータではアクセシビリティの `#N` 要素一覧を `observe` で取得できます。

---

## 設定

```toml
[toolset.browser]
profile = "user"                       # "user": your own browser, signed in as you; "crok": a profile of Crok's own
# executable = "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser"
headless = false                       # true = no window (profile = "crok" only)
# profile_dir = "/Users/me/crok-browser"   # absolute path; "crok": its profile (default: $CROK_HOME/browser/profile)
                                       # "user": the browser's user data folder, when it is not the usual one
# allowed_domains = ["example.com"]    # hosts navigate may open, subdomains included (default: any)
blocked_domains = []                   # hosts navigate refuses, subdomains included
javascript = true                      # offer javascript_exec
file_upload = true                     # offer file_upload

[toolset.computer]
mode = "dry-run"                       # "dry-run" | "background" (Desktop default) | "drive" | "guide"
drive_consent = false                  # required before "drive" mode can move the real mouse/keyboard
capture_mode = "screen"                # "screen" (whole display) | "app" (Private: single app only)
# target_app = "Safari"                # app name or bundle ID (required when capture_mode = "app")
confirmations = true                   # ask before send/delete/pay/credentials (quit & close always ask)
hide_password_managers = true          # black out password managers and pause on focused secure fields
pointer_tolerance = "standard"         # "sensitive" | "standard" | "assistive"
auto_observe_after_act = true          # reactively wait for screen settle and attach fresh frame after acting
companion_speed = "fast"               # "slow" | "normal" | "fast" (companion cursor flight speed)
live_backend = "auto"                  # "auto" | "gemini" | "openai" | "fast" (Live WebSocket or SSE Fast Stream)
# live_model = "gemini-2.5-flash-native-audio-preview-12-2025"  # optional override for Live WebSocket model
# fast_stream_model = "google/gemini-2.5-flash"                 # optional override for Fast SSE Stream model
live_audio_out = true                  # play native voice replies during Live WebSocket sessions with barge-in
speak_replies = false                  # opt-in macOS on-device speech for companion replies
drawings_visible = true                # let the model see its own guide drawings in full-screen frames
stale_ms = 1500                        # drop actions on frames older than this when local pixels changed
app_notes = true                       # include per-app hints from $CROK_HOME/computer-app-notes.json
show_companion = true                  # floating Skydive teardrop companion overlay (Crok Desktop)
follow_cursor = true                   # companion rests near pointer when idle (Crok Desktop)
menu_bar_companion = true              # menu bar icon and quick command popover (Crok Desktop)
```

すべてのキーは、[設定リファレンス](26-config-reference.md) に一覧があります。

---

## トラブルシューティング

| 表示される内容 | 対処 |
|---|---|
| "No Chromium-based browser was found" | Chrome、Chromium、Edge、Brave のいずれかをインストールするか、`[toolset.browser] executable` を設定します。 |
| "Google Chrome is running, but it does not let Crok connect" | `chrome://inspect/#remote-debugging` で **Allow remote debugging for this browser instance** をオンにします (Chrome 144 以降)。使っているブラウザにそのようなスイッチがない場合は、`[toolset.browser] profile = "crok"` を設定します。 |
| "Google Chrome refused the connection" | Chrome が尋ねたら **Allow** をクリックします。**Cancel**、ダイアログを閉じる、**Turn off in settings** はすべて拒否になります。次のブラウザ操作で、再び尋ねられます。 |
| "refused the connection without asking" | Chrome はいずれかのウィンドウで尋ねますが、開いているウィンドウがありませんでした。Chrome のウィンドウを開いて、もう一度試してください。 |
| "No one answered … within 120 s" | ダイアログがほかのウィンドウの後ろ、または別のデスクトップにある可能性があります。もう一度試して、Chrome の中で探してください。 |
| ブラウザが再びサインインを求める | `profile = "crok"` では、Crok のブラウザは専用のプロファイルを持ちます。そのウィンドウで一度サインインするか、`profile = "user"` を使って自分のブラウザで作業してください。 |
| コンピュータのスクリーンショットが失敗する、またはデスクトップしか写らない | Crok が動いているアプリに画面収録を許可してから、そのアプリを終了して開き直してください。 |
| クリックや入力が効かない | Crok を実行するアプリにアクセシビリティを許可し、`[toolset.computer] mode` が `dry-run` や `guide` になっていないか確認してください。 |
| Drive で「drive_consent_required」と表示される | Crok Desktop の設定で**ドライブモードを許可**をオンにするか、`/computer-use drive-consent on` を実行してください。 |
| Esc × 2 やマウス操作で止まらない | **システム設定 → プライバシーとセキュリティ**で Crok Desktop またはターミナルに**入力監視**を許可してください。 |
| 「Screen paused: a password field is focused」と表示される | プライバシー保護のため停止しています。パスワード欄からフォーカスを外すか、自分でログインを完了すると共有を再開します。 |
| システム設定では Crok Desktop がオンなのに、Crok は許可されていないと言う | 権限が、署名の異なるコピー (更新前の ad hoc 署名のバージョン) に与えられています。その一覧から **−** で Crok Desktop を削除し、改めて許可してください。 |
| "Computer use is in use by another Crok session" | ほかのセッションがコンピュータを使っています。そのセッションの最後のアクションから 2 分後、または終了時に解放されます。 |
| オンにしたのにツールがない | セッションの開始時に読み込まれます。Crok を再起動するか、Crok Desktop で新しいタスクを開始してください。 |
