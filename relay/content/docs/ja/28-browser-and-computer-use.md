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

`computer` ツールは、メインのディスプレイのスクリーンショットを撮り、実際のマウスとキーボードで、ポインターの移動、クリック、スクロール、入力を行います。macOS は、Crok が動いているアプリ (ターミナルアプリ、または Crok Desktop) に対して、2 つの権限を求めます:

- **画面収録**。スクリーンショットを撮るため。
- **アクセシビリティ**。ポインターの移動、クリック、入力のため。

**システム設定 → プライバシーとセキュリティ** で許可してください。Crok Desktop は、**設定 → ブラウザとコンピュータの操作** に両方を表示し、足りないほうを macOS に求めるボタンがあります。

Crok Desktop のすべてのバージョンは、同じ証明書で署名されているので、更新してもこれらの権限は引き継がれます。ターミナルでは、権限はターミナルアプリのものなので、Crok の更新で変わることはありません。

次のことが、動作を予測しやすくします:

- スクリーンショットは、長辺が 1568 ピクセルに収まるよう縮小されます (約 1.15 メガピクセル)。モデルはスクリーンショットのピクセルで指し示し、Crok がそれを画面上の位置に対応させます。
- マウスとキーボードを制御できるのは、一度に 1 つのセッションだけです。ほかのセッションが試みると、最初のセッションが 2 分間アイドルになるか終了するまで、コンピュータが使用中だと伝えられます。
- `computer` ツールを受け取るのはメインのエージェントだけで、サブエージェントは受け取りません。
- モデルが押し続けているキーとマウスのボタンは、アクションが終わるか失敗したときに離されます。`hold_key` と `wait` は最大 60 秒で、1 回の `scroll` は最大 30 ステップ動きます。

Crok を操作の途中で止めるには、ターンを止めます。ターミナルでは `Ctrl+C`、Crok Desktop では停止ボタンです。

---

## 権限

どちらのツールも、ほかのすべてのツールと同じ承認を経ます ([権限と安全性](22-permissions-and-safety.md) を参照):

- **見るだけなら、確認なしで実行されます**: スクリーンショット、ページの読み取り、テキストの検索、タブの開閉と切り替え、ブラウザ内のスクロール、ポインターの移動、コンソールやネットワークリクエストの読み取りは、ファイルの読み取りと同じように扱われます。
- **アドレスを開くことは、Web 取得です**: `navigate` はサイトごとに確認され、`WebFetch(domain:…)` ルールと記憶されたドメインが適用されます。戻る、進む、再読み込みは、確認されません。
- **操作するときは、先に確認されます**: クリック、入力、そのほかページや画面を変えるアクションです。**はい、このセッション中はブラウザ操作を許可** (または **はい、このセッション中はコンピュータ操作を許可**) と答えると、セッションが終わるまで確認されなくなります。
- **スクリプトとアップロードは、毎回確認されます**: `javascript_exec` はページ内でコードを実行し、`file_upload` はセッションの作業ディレクトリのファイル (その外からは決して送りません) を送ります。どちらも、`[toolset.browser] javascript = false` または `file_upload = false` でオフにできます。

Always-approve と Auto-review は、ほかのツールと同じように適用されます。ブラウザを特定のサイトにとどめるには、`[toolset.browser]` で `allowed_domains` または `blocked_domains` を設定します。それ以外は、`navigate` が拒否します。

---

## モデルを選ぶ

ツールを呼び出せるモデルなら、どれでも両方を使えます。スクリーンショットには画像を読めるモデルが必要で、コンピュータの操作はそれに依存します。テキストのみのモデルでも、ブラウザは `read_page`、`find`、`get_page_text` で動作します。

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
| クリックと入力が何も起こらない | Crok が動いているアプリにアクセシビリティを許可してください。 |
| システム設定では Crok Desktop がオンなのに、Crok は許可されていないと言う | 権限が、署名の異なるコピー (更新前の ad hoc 署名のバージョン) に与えられています。その一覧から **−** で Crok Desktop を削除し、改めて許可してください。 |
| "Computer use is in use by another Crok session" | ほかのセッションがコンピュータを使っています。そのセッションの最後のアクションから 2 分後、または終了時に解放されます。 |
| オンにしたのにツールがない | セッションの開始時に読み込まれます。Crok を再起動するか、Crok Desktop で新しいタスクを開始してください。 |
