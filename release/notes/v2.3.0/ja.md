Crok 2.3.0 は、Mac に加えて Windows と Linux にも対応した最初のリリースです。Crok Desktop には macOS アプリと同じ機能を備えた Windows アプリが加わり、`crok` ターミナル UI は Linux と、PowerShell を使う Windows で動作し、`crok upgrade` でそのすべてを更新できます。Mac では、サブエージェントの回答が Markdown で表示されてすぐに開き、サブエージェントの作業中にもセッションのコストが更新され、A2UI カード内の Web 画像はクリックするまで読み込まれません。Web アプリには 6 言語のオンラインドキュメントが加わり、すべてのクライアントでデフォルトのエージェントが `crok-build` と表示されます。

このリリースは 2.2.2 と同じく、プルリクエストがマージされるとすぐに GitHub Actions がビルドして公開します。

### Mac へのインストール

1. お使いの macOS に合ったディスクイメージをダウンロードして開きます。どちらを選ぶかは **どのディスクイメージをダウンロードするか** の表をご覧ください。
2. **Crok Desktop** を **アプリケーション** にドラッグします。
3. アプリケーションから Crok Desktop を開きます。このビルドは公証されていないため、初回は macOS がアプリを検証できないと表示します。**完了** をクリックし、**システム設定 › プライバシーとセキュリティ** を開いて、Crok Desktop のメッセージの横にある **このまま開く** をクリックし、確認してください。この操作は一度だけです。
4. **設定 › アカウント** から、OpenRouter、OpenAI Codex、Anthropic API キー、DeepSeek API キー、Meta Model API キー、または GLM Coding Plan キーでサインインします。

macOS 14 Sonoma 以降と Apple シリコン（M1 以降）が必要です。

### どのディスクイメージをダウンロードするか

どちらのイメージも Crok Desktop 2.3.0 で、機能は同じです。違いはビルドに使った macOS SDK だけで、これによりウインドウの外観が Apple の Liquid Glass になるかどうかが決まります。

| ディスクイメージ | ビルドに使った SDK | 対象 | タイトルバー |
| --- | --- | --- | --- |
| `Crok-Desktop-2.3.0-arm64-macOS26-SDK.dmg` | macOS {{SDK26}} SDK | macOS 26 以降 | Liquid Glass |
| `Crok-Desktop-2.3.0-arm64-macOS15-SDK.dmg` | macOS {{SDK15}} SDK | macOS 14 と 15 | ウインドウ内のすりガラス風ぼかし |

macOS 26 以降では、Liquid Glass のタイトルバーになる macOS 26 SDK イメージをおすすめします。macOS 14 または 15 では macOS 15 SDK イメージを選んでください。こちらは新しいバージョンでも動作するので、お使いの macOS がわからない場合はこちらが確実です。

`crok-2.3.0-aarch64-apple-darwin.tar.gz` は `crok` ターミナル UI 単体で、アプリが不要な Mac 向けです。展開して `crok` を `PATH` に置いてください。`SHA256SUMS.txt` には各ダウンロードの SHA-256 が載っており、`SHA256SUMS.txt.sig` はその一覧の署名で、アップデータが検証します。

### Windows へのインストール

Crok Desktop for Windows は 64 ビット版 Windows 10 と 11 で動作し、2 つの形式があります。

- `Crok-Desktop-2.3.0-x64-Windows-Setup.exe` は、管理者権限なしで現在のユーザーにアプリをインストールし、スタートメニューとデスクトップにショートカットを追加して、完了時にアプリを開きます。
- `Crok-Desktop-2.3.0-x64-Windows.zip` はインストーラーなしの同じアプリです。好きな場所に展開して `Crok Desktop.exe` を実行してください。

アプリには `crok.exe` が含まれているので、ほかに何もインストールする必要はありません。Mac と同じく **設定 › アカウント** からサインインします。アプリはコード署名されていないため、初回起動時に Microsoft Defender SmartScreen が **Windows によって PC が保護されました** と表示することがあります。**詳細情報** をクリックし、**実行** をクリックしてください。

macOS アプリの会話、カード、スラッシュコマンド、シート、概要カード、設定、リモートコントロールを備え、6 つの表示言語すべてに対応しています。サイドパネルのターミナルは、PowerShell 7（`pwsh`）がインストールされていればそれを、なければ Windows PowerShell を使います。**設定 › Crok › ターミナルシェル** または `CROK_SHELL` で別のシェルを選べます。ターミナルでも crok を使うには、**設定 › Crok › コマンドラインツール** の横の **インストール** をクリックすると、アプリの `crok.exe` がユーザーの `PATH` に追加されます。一部のスラッシュコマンドのメッセージと、診断や使用量の一部の行はまだ英語です。

`crok-2.3.0-x86_64-pc-windows-msvc.zip` はターミナル UI 単体です。展開して `crok.exe` を `PATH` に置いてください。Windows では、そのシェルツールとターミナルは PowerShell を使います。

### Linux へのインストール

`crok-2.3.0-x86_64-unknown-linux-gnu.tar.gz`（glibc {{LINUX_GLIBC_X86_64}} でビルド）と `crok-2.3.0-aarch64-unknown-linux-gnu.tar.gz`（glibc {{LINUX_GLIBC_AARCH64}}）には、その glibc 以降の Linux 向けの `crok` ターミナル UI が入っています。お使いのマシンに合うものを展開し、`crok` を `PATH` に置いてください。

### スマートフォンアプリ

iPhone と Android の Crok アプリには、このリリースで新機能はありません。どちらもリリースバージョン `2.3.0` となり、コンピュータと揃います。必要なら 2.2.2 のアプリの上にインストールしてください。Android では **プロフィール** からも更新を見つけてインストールできます。3 つのファイルはいずれも本番リレーにサインインします。

- **Android 8.0 以降：** スマートフォンで `Crok-Android-2.3.0.apk` をダウンロードして開くか、`adb install -r Crok-Android-2.3.0.apk` を実行します。2.0.0 で導入されたリリースキーで署名されているので、以前のリリースの APK の上にインストールできます。自分でビルドした Crok APK があるとインストールできないため、先に `adb uninstall dev.chenli.crok.mobile` で削除してください。
- **iPhone と iPad（iOS 17 以降）：** `Crok-iOS-2.3.0-unsigned.ipa` は署名されていません。iOS デバイス向けのアプリは、インストールする人の Apple ID で署名されるためです。AltStore や Sideloadly などのサイドロードツールでインストールしてください。
- **iOS シミュレータ：** `Crok-iOS-2.3.0-Simulator.zip` を展開すると `Crok.app` になり、Xcode のある Mac で `xcrun simctl install booted Crok.app` を実行してインストールできます。

スマートフォンでサインインするには、**GitHub または Google で続ける** をタップし、開いた https://crok.chenli.dev のページでサインインして **承認** をタップします。次に各コンピュータをリンクします。コンピュータで `crok remote login` を実行し、表示された QR コードをアプリの **設定 › コンピュータをリンク** から読み取ってください。

### ハイライト

- **Crok Desktop for Windows。** macOS アプリの移植版で、詳しくは **Windows へのインストール** をご覧ください。前回のプレビュー以降、サブエージェントの回答を Markdown で表示し、その支出をコストに含め、A2UI の Web 画像をクリックで読み込み、Mac と同じく筆記体であいさつし、パネル、シート、設定、メニューも翻訳されました。
- **Linux と Windows のターミナル UI。** Windows では crok のシェルツールとターミナルが PowerShell 7 または Windows PowerShell を実行し、`CROK_SHELL` でどのシステムでも任意のシェルを選べます。`crok upgrade` は Linux のアーカイブ、Windows の zip、Windows アプリのインストールフォルダに対応します。
- **サブエージェントの回答を Markdown で、すぐに開けるように。** 完了したサブエージェントの回答は、返信と同じように（見出し、リスト、表、数式、コピーボタン付きのコード）概要カードとサブエージェントパネルに描画され、新しいシートで全文を表示できます。タスクシートからも開けます。完了したサブエージェントの行を開くと、crok への問い合わせなしにすぐ回答が表示されます。エラーや停止理由はプレーンテキストのままです。
- **サブエージェントの支出を作業中にも計上。** 実行中のサブエージェントは 2 秒ごとに支出を親に報告するため、セッションの使用量、ステータスライン、概要カードのコストが、最後にまとめて増えるのではなく作業中に更新されます。請求が不完全な可能性がある場合、コストは確実にかかった額を下限として表示します。セッションの使用量には、合計に含まれるサブエージェントの数が示されます。
- **A2UI の Web 画像はクリックまで待機。** A2UI カード内の Web アドレスの画像は、カードが表示された瞬間には読み込まれなくなりました。以前は、カードがいつどこから読まれたかをそのサーバーに知らせていました。代わりにホスト名を示すプレースホルダーを表示し、返信内の画像と同じくクリックで読み込みます。カード内に埋め込まれた画像やコンピュータ上の画像はすぐに表示され、読み取れないアドレスには **画像を利用できません** と表示されます。
- **オンラインドキュメント。** すべての Crok Build ガイドが https://crok.chenli.dev/docs で、英語、简体中文、日本語、Español、Français、Deutsch で読めます。検索、各クライアントのスクリーンショット、言語切り替えを備えています。ガイドウインドウの **オンラインドキュメント**、TUI の `/docs web`、両方のデスクトップアプリから、表示言語で、画面上のガイドの位置で開きます。
- **デフォルトのエージェントは `crok-build` と表示。** Build エージェントは `config.toml`、セッション、プロトコルでは元の id（`grok-build`、`grok-build-plan` など）を保ち、TUI、両方のデスクトップアプリ、タスクボード、回答では `crok-build` と表示されます。入力にはどちらの名前も使えます。

### リモートコントロール

このリリースのすべての crok は https://crok.chenli.dev の本番リレーにサインインし、既存のサインインを保持します。Crok Desktop for Windows も Mac アプリと同じようにリレーにリンクします。Web アプリにはオンラインドキュメントが加わり、バージョンは 2.3.0 と表示されます。

### フィードバックと Agent Observability

レポートは 2.2.2 から変わりません。どのシステムのどの crok も、行ったモデル呼び出しをすべてメンテナーの Grafana Cloud スタック上の [Grafana Agent Observability](https://grafana.com/docs/grafana-cloud/machine-learning/agent-observability/) に報告し、`crok version --json` は `agentObservability` の下にホストを示します。高評価・低評価は `crok_feedback_rating` ゲージとして記録されます。

レポートをオフにするには、`~/.crok/config.toml` の `[features]` の下に `agent_observability = false` を追加するか、`CROK_AGENT_OBSERVABILITY=0` を設定してください。

### 開発者向け

- CI に Linux x86_64 と aarch64、および PowerShell を使う Windows の TUI ジョブと、Windows デスクトップジョブ（型チェック、ユニット、コンポーネント、エンドツーエンド、パッケージングのテスト）が加わり、**All builds** はこれらを必須とします。
- Crok Desktop for Windows は `desktop/windows`（Electron、React、TypeScript）にあります。文字列は macOS アプリのカタログから取り込まれ、`make test-desktop-windows` でテストスイートを実行します。
- `x.ai/session/usage` は実行中のサブエージェントの報告をセッションの合計に加え、請求が少なく数えられている可能性がある場合は `costUsdTicksAtLeast` を返します。
- `VERSION` が唯一のリリース番号です。Web アプリ、iOS、Android もこれを使うようになり、`release/set-version.sh` がすべてのコピーを書き込みます。
- リリースはこれまでどおり `.github/workflows/release.yml` が作成し、今回から Linux と Windows のビルドも含み、リリースノートは `release/notes/v2.3.0/` にあります。

### 署名

2.3.0 の Mac 向けファイルは、2.2.2 と 1.5.2 までのすべてのリリースと同じ「Crok Code Signing」証明書で署名されているので、2.2.2 に許可した権限（画面収録、アクセシビリティ、マイク、音声認識）はそのまま引き継がれます。このビルドは公証されていないため、新規インストールでは上記の **このまま開く** の手順が一度必要です。

Windows と Linux のファイルはコード署名されていません。ほかのすべてのファイルと同じく `SHA256SUMS.txt` とその署名の対象であり、`crok upgrade` はそれを検証します。Android アプリは 2.0.0 で導入されたリリースキーで署名され、iOS アプリは **スマートフォンアプリ** で説明したとおり署名されていません。

### 2.2.2 からのアップグレード

Mac では **Crok Desktop › アップデートを確認…** を使うか、Crok Desktop を終了してからターミナルで `crok upgrade` を実行します。更新はその場で行われ、インストール済みのアプリと同じ SDK でビルドされたイメージが選ばれます。モデルプロバイダへのサインイン、設定、タスク、リレーはすべて引き継がれます。

Windows と Linux にはアップグレード元がないので、上記の手順でインストールしてください。今後のリリースは、Windows アプリでは **ヘルプ › アップデートを確認…** から、単体の `crok` では `crok upgrade` で更新できます。

### 詳細

- crok `{{CROK_VERSION}}` を同梱しています。
- GitHub Actions が `main` 上の `{{COMMIT}}` にあるタグ `desktop-v2.3.0` からビルドしました。macOS 26 SDK イメージは Xcode {{XCODE26}} で macOS {{SDK26}} SDK を使って、macOS 15 SDK イメージは Xcode {{XCODE15}} で macOS {{SDK15}} SDK を使って、単体の `crok` は macOS {{TUI_SDK}} SDK を使ってビルドしました。
- Crok Desktop for Windows は Electron {{WINDOWS_ELECTRON}} で動作し、x64 向けにビルドされています。
- iOS アプリ（`dev.chenli.crok.mobile`）は Xcode {{XCODE26}} で作成した Release ビルドで、Android アプリは Android 8.0 以降向けのリリースビルドです。
- SHA-256 チェックサムはこのノートの末尾と `SHA256SUMS.txt` にあります。署名を手動で確認する方法は、リポジトリの `release/README.md` に記載されています。
