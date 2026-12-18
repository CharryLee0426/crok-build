# Crok Build ユーザーガイド

ターミナルベースの AI コーディングアシスタント Crok Build のインストール、設定、拡張の方法を紹介します。

---

## Tier 1: 基本のドキュメント

まずはここから。初日に必要な内容をまとめています。

| # | ドキュメント | 説明 |
|---|----------|-------------|
| 1 | [はじめに](01-getting-started.md) | インストール、初回起動、認証、基本的な操作、主要な概念 |
| 2 | [認証](02-authentication.md) | OpenAI Codex、OpenRouter、Claude API、DeepSeek、Meta Model API、GLM Coding Plan |
| 3 | [キーボードショートカット](03-keyboard-shortcuts.md) | TUI のすべてのキー割り当てとマウス操作のリファレンス |
| 4 | [スラッシュコマンド](04-slash-commands.md) | ゴール、ディープリサーチ、ワークフロー実行の管理を含む、すべての `/` コマンド |
| 5 | [設定](05-configuration.md) | `config.toml`、`pager.toml`、環境変数、ファイルの場所 |

---

## Tier 2: コア機能のドキュメント

Crok Build をカスタマイズして拡張します。

| # | ドキュメント | 説明 |
|---|----------|-------------|
| 6 | [テーマと外観](06-theming.md) | テーマ、`/theme` コマンド、`pager.toml`、カラー対応の検出 |
| 7 | [MCP サーバー](07-mcp-servers.md) | Model Context Protocol による外部ツールとの連携 |
| 8 | [スキル](08-skills.md) | SKILL.md 形式の再利用できるプロンプトパッケージ |
| 9 | [プラグイン](09-plugins.md) | スキル、コマンド、エージェント、フック、MCP サーバーをまとめて共有。マーケットプレイスからのインストール、作成、管理（組織向けの制御） |
| 10 | [フック](10-hooks.md) | ツール使用の前後のイベントで動くライフサイクルスクリプトと HTTP コールバック |
| 11 | [カスタムモデル](11-custom-models.md) | 自分のキーの持ち込み、Ollama、OpenAI 互換エンドポイント |
| 12 | [プロジェクトルール (AGENTS.md)](12-project-rules.md) | ディレクトリごとの AGENTS.md の指示と、その優先順位 |
| 13 | [メモリ](13-memory.md) | `/flush`、`/dream`、ハイブリッド検索によるセッションをまたぐ知識の保持 |

---

## Tier 3: 応用のドキュメント

Crok Build を自動化し、スクリプトから使い、ほかのシステムと連携させます。

| # | ドキュメント | 説明 |
|---|----------|-------------|
| 14 | [ヘッドレスモードとスクリプト](14-headless-mode.md) | `crok -p`、出力形式、CI/CD との連携、パイプ |
| 15 | [エージェントモードと IDE 連携](15-agent-mode.md) | ACP の stdio トランスポート、WebSocket リレー、SDK との連携 |
| 16 | [サブエージェントとペルソナ](16-subagents.md) | 並列の子セッション、エージェントの種類、ペルソナ、機能モード |
| 17 | [セッション管理](17-sessions.md) | 保存、読み込み、再開、巻き戻し、圧縮、セッションの永続化形式 |
| 18 | [サンドボックスモード](18-sandbox.md) | OS レベルのファイルシステムとネットワークの分離プロファイル |
| 19 | [プランモード](19-plan-mode.md) | 構造化された計画、プランファイルの編集、コーディング前の承認 |
| 20 | [バックグラウンドタスクとモニタリング](20-background-tasks.md) | `background: true`、`/loop`、`monitor`、`Ctrl+B` でのバックグラウンド化 |
| 21 | [ターミナルのサポートとトラブルシューティング](21-terminal-support.md) | tmux、SSH、トゥルーカラー、クリップボード、OSC 52 |
| 22 | [権限と安全性](22-permissions-and-safety.md) | モード (always-approve、auto、ask)、ルール、マッチング、フック、例 |
| 23 | [エージェントダッシュボード](23-dashboard.md) | ローカルのセッションとフォークをまとめて確認 |
| 24 | [使用状況のモニタリング (外部 OpenTelemetry)](24-monitoring-usage.md) | お客様向けの OTEL エクスポート |
| 25 | [ステータスライン](25-status-line.md) | 画面下部のステータス行: 組み込みセグメント、コマンドスクリプト、stdin の JSON 仕様 |
| 26 | [設定リファレンス](26-config-reference.md) | `config.toml`、`managed_config.toml`、`requirements.toml` のフィールド一覧 |
| 27 | [エージェントトレースエクスプローラー](27-agent-traces.md) | エージェントのイベント、ツール、使用量、コンテキストをターミナルまたはオフラインの HTML レポートで確認 |
| 27b | [crok clone](27-grok-clone.md) | 深さ 1 の Grove クローン、`--full-history`、安全な deepen/switch コマンド |
| 28 | [ブラウザとコンピュータ操作](28-browser-and-computer-use.md) | どのモデルプロバイダーでも、Crok に Web ページの操作とマウス・キーボードの利用を任せられます |
| 29 | [スマートフォン操作](29-phone-use.md) | どのモデルプロバイダーでも、Crok に iPhone (iPhone ミラーリング経由) や Android スマートフォン (adb 経由) を使わせられます |
| 30 | [リモートコントロール](30-remote-control.md) | このコンピュータのセッションを、Crok のスマートフォンアプリまたは Web から確認・操作 |
