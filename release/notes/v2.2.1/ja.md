Crok Desktop 2.2.1 は、このフォークのネイティブ macOS アプリです。エージェントのランタイムと `crok` ターミナル UI である crok を同梱しているので、ほかにインストールするものはありません。2.2.0 の次のリリースです。2.2.0 はトレースの高速化、信頼性向上、細部の磨き込みに注力しました。2.2.1 では、バックエンドと全クライアントでの Google A2A エージェントチームおよびネイティブ A2UI v1.0 インタラクティブ UI 描画、Crok Desktop の新しい「概要」サイドパネルとモデルプロバイダーアイコン、Android アプリ内蔵の GitHub Releases アップデート機能、そしてターミナル UI での Crok バージョン表示・ガイド完備・`/btw` の画像ちらつき修正を追加しています。

このリリースも 2.2.0 と同様に、プルリクエストがマージされるとすぐに GitHub Actions がビルドして公開します。

### インストール

1. お使いの macOS のバージョンに合うディスクイメージをダウンロードして開きます。どちらを選ぶかは、**どのディスクイメージをダウンロードするか** の表にあります。
2. **Crok Desktop** を **アプリケーション** にドラッグします。
3. アプリケーションから Crok Desktop を開きます。このビルドは公証されていないため、初回は macOS がアプリを検証できないと表示します。メッセージを閉じ、**システム設定 › プライバシーとセキュリティ** を開いて、Crok Desktop のメッセージの横にある **このまま開く** をクリックし、確認してください。この操作は一度だけです。
4. **設定 › アカウント** で、OpenRouter、OpenAI Codex、Anthropic API キー、DeepSeek API キー、Meta Model API キー、または GLM Coding Plan のキーでサインインします。

macOS 14 Sonoma 以降、Apple シリコン（M1 以降）が必要です。

### どのディスクイメージをダウンロードするか

どちらのイメージも Crok Desktop 2.2.1 で、機能は同じです。違いはビルドに使った macOS SDK だけで、これによってウインドウの外観に Apple の Liquid Glass が使われるかどうかが決まります。

| ディスクイメージ | ビルドに使った SDK | 使う macOS | タイトルバー |
| --- | --- | --- | --- |
| `Crok-Desktop-2.2.1-arm64-macOS26-SDK.dmg` | macOS {{SDK26}} SDK | macOS 26 以降 | Liquid Glass |
| `Crok-Desktop-2.2.1-arm64-macOS15-SDK.dmg` | macOS {{SDK15}} SDK | macOS 14 と 15 | ウインドウ内のすりガラス風のぼかし |

macOS 26 以降では、Liquid Glass のタイトルバーを使うために macOS 26 SDK のイメージを選んでください。macOS 14 または 15 では、macOS 15 SDK のイメージを使ってください。より新しい macOS でも動くので、どちらの macOS か分からない場合はこちらが安全です。入力欄はどちらのイメージでも同じように描画されます。

`crok-2.2.1-aarch64-apple-darwin.tar.gz` は `crok` ターミナル UI 単体で、アプリを入れたくない Mac 向けです。展開して `crok` を `PATH` の通った場所に置いてください。スマートフォンアプリについては、**スマートフォンアプリ** で説明しています。`SHA256SUMS.txt` はすべてのダウンロードファイルの SHA-256 の一覧、`SHA256SUMS.txt.sig` はその一覧の署名で、アップデート機能がこれを検証します。

### スマートフォンアプリ

iPhone と Android 用の Crok アプリは、各コンピューターのセッションを追い、その返答・権限のリクエスト・質問・インタラクティブな A2UI サーフェスを表示し、どこからでもタスクを開始したり操作したりできます。両方のスマートフォンアプリはリリースバージョン `2.2.1` を持ち、ネイティブの A2UI v1.0 サーフェスを描画します（iOS は SwiftUI、Android は Jetpack Compose Material 3）。Android アプリでは **プロフィール** から GitHub Releases の新バージョンを確認し、署名付きチェックサム（`SHA256SUMS.txt` と `SHA256SUMS.txt.sig`）を検証して、各言語のリリースノートを表示したうえで直接インストールできるようになりました。これらの機能を使うには、2.2.0 のアプリの上にインストールしてください。3 つのファイルはいずれも本番リレーにサインインします。

- **Android 8.0 以降**：スマートフォンで `Crok-Android-2.2.1.apk` をダウンロードして開きます。Android に求められたら、ブラウザにアプリのインストールを許可してください。または `adb install -r Crok-Android-2.2.1.apk` を実行します。この APK は 2.0.0 で導入されたリリース用の鍵で署名されているため、以前のリリースの APK の上にそのままインストールできます。自分でビルドした Crok の APK は別の鍵で署名されていて、インストールを妨げます。先に `adb uninstall dev.chenli.crok.mobile` を実行するか、スマートフォンの設定から削除してください。
- **iPhone と iPad、iOS 17 以降**：`Crok-iOS-2.2.1-unsigned.ipa` は署名されていません。iOS デバイス向けのアプリは、インストールする人の Apple ID で署名されるためです。AltStore や Sideloadly などのサイドロードツールでインストールしてください。これらのツールがお使いの Apple ID で署名します。無料の Apple ID の場合、7 日たつと、もう一度インストールするまで iOS はアプリを開かなくなります。代わりに自分でビルドする場合は、**Release** 構成を使ってください。Xcode の Run ボタンは Debug をビルドし、そちらはテスト用リレーにサインインします。
- **iOS シミュレータ**：`Crok-iOS-2.2.1-Simulator.zip` を展開すると `Crok.app` になります。Xcode のある Mac で `xcrun simctl install booted Crok.app` を実行するためのものです。

スマートフォンをサインインさせるには、**GitHub または Google で続ける** をタップし、開いた https://crok.chenli.dev のページでサインインして、**承認** をタップします。続いて、各コンピューターをリンクします。そのコンピューターで `crok remote login` を実行し、表示された QR コードをアプリの **設定 › コンピュータをリンク** から読み取るか、開いた Web ページでそのコンピューターを承認してください。

### 主な変更

- **バックエンドと全クライアントでの Google A2A エージェントチームと A2UI v1.0 対応。** Crok が Google A2A v0.3.0（AgentCard 検出、JSON-RPC および HTTP+JSON のクライアント／サーバー、SSE ストリーミング、リモートとローカルのハイブリッドチーム管理）と Google A2UI v1.0 インタラクティブサーフェスに対応しました。エージェントは `a2a_team` でリモート・ローカルのピアと連携し、`render_a2ui` でインタラクティブな UI を描画できます。CLI には `crok a2a serve` と `crok a2a discover` を追加しました。Crok Desktop（A2A チームインスペクター付き）、Web アプリ、iOS、Android のすべてにネイティブ A2UI v1.0 Basic Catalog レンダラーとアクション送信を備えています。
- **Crok Desktop の概要サイドパネル。** 右サイドパネルが最初に **概要** タブを開くようになり、ワークスペースへのショートカット、GitHub プルリクエストの状態（`gh` CLI と公開 GitHub REST API フォールバックによる CI チェック、レビュー結果、差分統計）、実行中・完了済みのサブエージェント一覧（インライン確認、停止、メッセージ送信、アクティブ表示ドット付き）をまとめて表示します。
- **Crok Desktop のプロバイダー企業アイコン。** モデルピッカー、コンパクト設定行、モデルポップオーバー、Models パネルに OpenAI、Anthropic、xAI、Google、DeepSeek、Meta、Z.ai、OpenRouter、Mistral、Qwen、Moonshot、MiniMax のモノクロベクターロゴを表示します（OpenRouter モデルは作成元が分かる場合そのロゴを表示）。思考レベルピッカーの脳アイコンは削除しました。
- **Android での内蔵アップデート確認。** Android 版 Crok の **プロフィール** から GitHub Releases の新しいリリースを確認し、`SHA256SUMS.txt` の Ed25519 署名と APK の SHA-256 を検証したうえで、お使いの言語のリリースノートを表示してシステムインストーラーを起動できます。
- **TUI での Crok バージョン表示、`/btw` ちらつき修正、ガイド完備。** ターミナル UI のウェルカム表示、`/session-info`、ステータスライン、CLI バージョン出力に Crok 自身のリリースバージョン（`2.2.1`）を表示します（`crok version --json` では `upstreamVersion` も保持します）。タスク実行中に `/btw` を開いてもスクロールバック内のインライン画像がちらつかなくなりました。`/help` はエイリアス・説明検索と引数ピッカー付きで全コマンドに対応し、すべてのユーザーガイドを同梱、Crok TUI の使い方に関する `/btw` 質問にはローカルガイドの抜粋を添付します。

### リモートコントロール

このリリースのすべての crok は、2.2.0 と同じく https://crok.chenli.dev の本番リレーにサインインし、すでにあるサインインをそのまま使います。リレーは A2UI サーフェスイベント（`a2ui`）とインタラクティブ操作（`commands:sendA2uiAction` による `a2ui_action`）に対応しました。A2UI サーフェスのリモート操作と新しい Android アップデーターを使うには、各コンピューターを crok 2.2.1 に更新し、このリリースのスマートフォンアプリをインストールしてください。

### フィードバックと Agent Observability

報告は 2.2.0 と同じです。このリリースのすべての crok は、行った各モデル呼び出しを、ターン、ツール実行、ステップ、ガードチェックとともに、メンテナーの Grafana Cloud スタック上の [Grafana Agent Observability](https://grafana.com/docs/grafana-cloud/machine-learning/agent-observability/) に報告します。`crok version --json` は報告先のホストを `agentObservability` に表示します。Crok Desktop またはターミナルの親指は、そのターンの会話に記録され、`crok_feedback_rating` ゲージにもなります。取り消すと中立として記録されます。

報告をやめるには、`~/.crok/config.toml` の `[features]` に `agent_observability = false` を追加するか、`CROK_AGENT_OBSERVABILITY=0` を設定します。自分のスタックに報告するには、リポジトリの `crates/codegen/xai-grok-agento11y/setup.sh` で `~/.crok/agento11y.env` を書きます。

### 開発者向け

- A2A と A2UI：新しい `xai-grok-a2a` クレートが A2A v0.3.0 と A2UI v1.0（サーフェスレジストリ、RFC 6901 JSON Pointer、Basic Catalog 検証、A2A DataPart ブリッジ）を実装します。`~/.crok/config.toml` の `[a2a]` と `[a2ui]` で設定でき、ACP 拡張として `x.ai/a2ui/action` と `x.ai/a2a/status` を追加しました。
- リレースキーマ：`relay/convex/schema.ts` に `a2ui` イベント種別と `a2ui_action` コマンド種別（`commands:sendA2uiAction`）を追加しました。いずれも既存レコードと後方互換です。
- リリースは従来どおり `.github/workflows/release.yml` が行います。`VERSION` を上げるプルリクエストが `main` にマージされると、すべてのファイルをビルド、検査、署名し、評価ゲートを実行して、`release/notes/v2.2.1/` のノートとともに公開します。

### 署名

2.2.1 は、2.2.0、2.1.1、2.1.0、2.0.4、2.0.3、2.0.2、2.0.1、2.0.0、1.5.2、1.5.3 と同じ "Crok Code Signing" 証明書で署名されています。macOS はプライバシー権限を署名に結び付けているため、2.2.0 に許可したもの（「画面収録」、「アクセシビリティ」、マイク、音声認識）は 2.2.1 に引き継がれます。このビルドは公証されていないので、新しくインストールする場合は上記の **このまま開く** の手順が一度必要です。

Android アプリは、2.0.0 で導入されたリリース用の鍵で署名されています。iOS アプリは、**スマートフォンアプリ** で説明しているとおり署名されていません。署名付きのチェックサム一覧は、これとは別のものです。アップデート機能がダウンロードしたファイルを検証するためのもので、macOS によるアプリの扱いは変わりません。

### 2.2.0 からのアップグレード

**Crok Desktop › アップデートを確認…** を使うか、Crok Desktop を終了してからターミナルで `crok upgrade` を実行します。今回のアップデートは、インストール済みの `Crok Desktop.app` にそのまま行われます。そのため Dock や Finder での位置はそのままで、古いコピーがゴミ箱に残ることもありません。アップデートは、インストール済みのアプリと同じ SDK でビルドされたイメージ（macOS26-SDK または macOS15-SDK）を取得し、もう一方になることはありません。

モデルプロバイダーへのサインイン、設定、タスク、リレーはいずれも引き継がれます。2.2.1 は 2.2.0 と同じ本番リレーと通信します。リレーで使うコンピューターはすべて crok 2.2.1 に更新し、上の **スマートフォンアプリ** で説明しているとおり、このリリースのスマートフォンアプリをインストールしてください。

### 詳細

- crok `{{CROK_VERSION}}` を同梱しています。
- GitHub Actions が、`main` のタグ `desktop-v2.2.1`（`{{COMMIT}}`）からビルドしました。macOS 26 SDK のイメージは Xcode {{XCODE26}} と macOS {{SDK26}} SDK、macOS 15 SDK のイメージは Xcode {{XCODE15}} と macOS {{SDK15}} SDK、単体の `crok` は macOS {{TUI_SDK}} SDK でビルドしています。
- どちらのイメージも arm64 で、Crok Code Signing 証明書で署名され、公証はされていません。どちらも macOS 14 Sonoma 以降で動きます。
- iOS アプリ（`dev.chenli.crok.mobile`）は Xcode {{XCODE26}} で作った Release ビルドです。Android アプリは Android 8.0 以降向けの release ビルドです。
- SHA-256 のチェックサムはこのノートの末尾と `SHA256SUMS.txt` にあり、スマートフォンアプリも含みます。リポジトリの `release/README.md` に、一覧の署名を手作業で確認する方法があります。
