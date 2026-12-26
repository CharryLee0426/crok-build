Crok 2.4.0 では、質問や承認依頼、完了した作業を受信トレイにまとめました。macOS でリアルタイムのコンピュータ操作に対応し、Windows ではモデルと Git ブランチの切り替えが簡単になりました。

### ハイライト

- 全画面のターミナルで `/inbox` を入力するか、Crok Desktop で受信トレイを開きます。対応待ちの依頼、失敗したセッション、未読の結果の順に表示します。実行中のセッションはバッジの件数に含みません。回答や承認は元のセッションで行います。
- サブエージェントを使えるセッションでは、`/coordinate` の後に目標を入力すると、独立した作業を分担できます。`/coordinate status` で、モデルを呼び出さずに現在のセッションの子タスクの保存済み進捗を確認できます。
- macOS で画面上の案内を見るには `/computer-use mode guide` を使います。デスクトップはバックグラウンド操作、ターミナルは操作の予行演習が既定です。ドライブモードでマウスやキーボードを使うには許可が必要です。画面の収録を一つのアプリに限定できます。
- Gemini Live または OpenAI Realtime に接続すると、Crok Desktop では音声、ターミナルではテキストで指示できます。セッションを切り替えても画面共有は続きます。終了するには `/computer-use stop` を実行します。スクロールなどの基本操作はローカルで実行できます。
- Windows では入力欄からモデルを検索し、Git ブランチを切り替え、Git グラフを開けます。`/trace` でタスクの実行内容を確認できます。概要では親タスクとサブエージェントの費用を随時更新します。両デスクトップアプリで、別のコンピュータで作業中でも準備済みの更新を適用できます。

### Mac へのインストール

1. お使いの macOS に合ったディスクイメージをダウンロードして開きます。どちらを選ぶかは **どのディスクイメージをダウンロードするか** の表をご覧ください。
2. **Crok Desktop** を **アプリケーション** にドラッグします。
3. アプリケーションから Crok Desktop を開きます。このビルドは公証されていないため、初回は macOS がアプリを検証できないと表示します。**完了** をクリックし、**システム設定 › プライバシーとセキュリティ** を開いて、Crok Desktop のメッセージの横にある **このまま開く** をクリックし、確認してください。この操作は一度だけです。
4. **設定 › アカウント** から、OpenRouter、OpenAI Codex、Anthropic API キー、DeepSeek API キー、Meta Model API キー、または GLM Coding Plan キーでサインインします。

macOS 14 Sonoma 以降と Apple シリコン（M1 以降）が必要です。

### どのディスクイメージをダウンロードするか

どちらのイメージも Crok Desktop 2.4.0 で、機能は同じです。違いはビルドに使った macOS SDK だけで、これによりウインドウの外観が Apple の Liquid Glass になるかどうかが決まります。

| ディスクイメージ | ビルドに使った SDK | 対象 | タイトルバー |
| --- | --- | --- | --- |
| `Crok-Desktop-2.4.0-arm64-macOS26-SDK.dmg` | macOS {{SDK26}} SDK | macOS 26 以降 | Liquid Glass |
| `Crok-Desktop-2.4.0-arm64-macOS15-SDK.dmg` | macOS {{SDK15}} SDK | macOS 14 と 15 | ウインドウ内のすりガラス風ぼかし |

macOS 26 以降では、Liquid Glass のタイトルバーになる macOS 26 SDK イメージをおすすめします。macOS 14 または 15 では macOS 15 SDK イメージを選んでください。こちらは新しいバージョンでも動作するので、お使いの macOS がわからない場合はこちらが確実です。

`crok-2.4.0-aarch64-apple-darwin.tar.gz` は `crok` ターミナル UI 単体で、アプリが不要な Mac 向けです。展開して `crok` を `PATH` に置いてください。`SHA256SUMS.txt` には各ダウンロードの SHA-256 が載っており、`SHA256SUMS.txt.sig` はその一覧の署名で、アップデータが検証します。

### Windows へのインストール

Crok Desktop for Windows は 64 ビット版 Windows 10 と 11 で動作し、2 つの形式があります。

- `Crok-Desktop-2.4.0-x64-Windows-Setup.exe` は、管理者権限なしで現在のユーザーにアプリをインストールし、スタートメニューとデスクトップにショートカットを追加して、完了時にアプリを開きます。
- `Crok-Desktop-2.4.0-x64-Windows.zip` はインストーラーなしの同じアプリです。好きな場所に展開して `Crok Desktop.exe` を実行してください。

アプリには `crok.exe` が含まれているので、ほかに何もインストールする必要はありません。Mac と同じく **設定 › アカウント** からサインインします。アプリはコード署名されていないため、初回起動時に Microsoft Defender SmartScreen が **Windows によって PC が保護されました** と表示することがあります。**詳細情報** をクリックし、**実行** をクリックしてください。

macOS アプリの会話、カード、スラッシュコマンド、シート、概要カード、設定、リモートコントロールを備え、6 つの表示言語すべてに対応しています。サイドパネルのターミナルは、PowerShell 7（`pwsh`）がインストールされていればそれを、なければ Windows PowerShell を使います。**設定 › Crok › ターミナルシェル** または `CROK_SHELL` で別のシェルを選べます。ターミナルでも crok を使うには、**設定 › Crok › コマンドラインツール** の横の **インストール** をクリックすると、アプリの `crok.exe` がユーザーの `PATH` に追加されます。一部のスラッシュコマンドのメッセージと、診断や使用量の一部の行はまだ英語です。

`crok-2.4.0-x86_64-pc-windows-msvc.zip` はターミナル UI 単体です。展開して `crok.exe` を `PATH` に置いてください。Windows では、そのシェルツールとターミナルは PowerShell を使います。

### Linux へのインストール

`crok-2.4.0-x86_64-unknown-linux-gnu.tar.gz`（glibc {{LINUX_GLIBC_X86_64}} でビルド）と `crok-2.4.0-aarch64-unknown-linux-gnu.tar.gz`（glibc {{LINUX_GLIBC_AARCH64}}）には、その glibc 以降の Linux 向けの `crok` ターミナル UI が入っています。お使いのマシンに合うものを展開し、`crok` を `PATH` に置いてください。

### スマートフォンアプリ

iOS、Android、ウェブではセッション一覧から受信トレイを開くと、連携したすべてのコンピュータの作業を確認できます。次の項目に進むと優先度が最も高いセッションが開きます。

- **Android 8.0 以降：** スマートフォンで `Crok-Android-2.4.0.apk` をダウンロードして開くか、`adb install -r Crok-Android-2.4.0.apk` を実行します。2.0.0 で導入されたリリースキーで署名されているので、以前のリリースの APK の上にインストールできます。自分でビルドした Crok APK があるとインストールできないため、先に `adb uninstall dev.chenli.crok.mobile` で削除してください。
- **iPhone と iPad（iOS 17 以降）：** `Crok-iOS-2.4.0-unsigned.ipa` は署名されていません。iOS デバイス向けのアプリは、インストールする人の Apple ID で署名されるためです。AltStore や Sideloadly などのサイドロードツールでインストールしてください。
- **iOS シミュレータ：** `Crok-iOS-2.4.0-Simulator.zip` を展開すると `Crok.app` になり、Xcode のある Mac で `xcrun simctl install booted Crok.app` を実行してインストールできます。

スマートフォンでサインインするには、**GitHub または Google で続ける** をタップし、開いた https://crok.chenli.dev のページでサインインして **承認** をタップします。次に各コンピュータをリンクします。コンピュータで `crok remote login` を実行し、表示された QR コードをアプリの **設定 › コンピュータをリンク** から読み取ってください。

### フィードバックと Agent Observability

Windows ではシステムパスに Node がない場合も、モデルの使用量をメンテナーの [Grafana Agent Observability](https://grafana.com/docs/grafana-cloud/machine-learning/agent-observability/) に報告します。`crok version --json` の `agentObservability` で送信先を確認できます。評価は `crok_feedback_rating` に記録されます。

レポートをオフにするには、`~/.crok/config.toml` の `[features]` の下に `agent_observability = false` を追加するか、`CROK_AGENT_OBSERVABILITY=0` を設定してください。

### 署名

2.4.0 の Mac 向けファイルは、2.3.0 と 1.5.2 までのすべてのリリースと同じ「Crok Code Signing」証明書で署名されているので、2.3.0 に許可した権限（画面収録、アクセシビリティ、マイク、音声認識）はそのまま引き継がれます。このビルドは公証されていないため、新規インストールでは上記の **このまま開く** の手順が一度必要です。

Windows と Linux のファイルはコード署名されていません。ほかのすべてのファイルと同じく `SHA256SUMS.txt` とその署名の対象であり、`crok upgrade` はそれを検証します。Android アプリは 2.0.0 で導入されたリリースキーで署名され、iOS アプリは **スマートフォンアプリ** で説明したとおり署名されていません。

### 2.3.0 からのアップグレード

Mac では **Crok Desktop › アップデートを確認…** を使うか、Crok Desktop を終了してからターミナルで `crok upgrade` を実行します。更新はその場で行われ、インストール済みのアプリと同じ SDK でビルドされたイメージが選ばれます。モデルプロバイダへのサインイン、設定、タスク、リレーはすべて引き継がれます。

Windows アプリでは「ヘルプ › アップデートを確認…」を選びます。Windows と Linux の単体ターミナル版では `crok upgrade` を実行します。

### 詳細

- crok `{{CROK_VERSION}}` を同梱しています。
- GitHub Actions が `main` 上の `{{COMMIT}}` にあるタグ `desktop-v2.4.0` からビルドしました。macOS 26 SDK イメージは Xcode {{XCODE26}} で macOS {{SDK26}} SDK を使って、macOS 15 SDK イメージは Xcode {{XCODE15}} で macOS {{SDK15}} SDK を使って、単体の `crok` は macOS {{TUI_SDK}} SDK を使ってビルドしました。
- Crok Desktop for Windows は Electron {{WINDOWS_ELECTRON}} で動作し、x64 向けにビルドされています。
- iOS アプリ（`dev.chenli.crok.mobile`）は Xcode {{XCODE26}} で作成した Release ビルドで、Android アプリは Android 8.0 以降向けのリリースビルドです。
- SHA-256 チェックサムはこのノートの末尾と `SHA256SUMS.txt` にあります。署名を手動で確認する方法は、リポジトリの `release/README.md` に記載されています。
