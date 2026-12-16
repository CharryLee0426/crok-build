# はじめに

Crok Build は、Grok Build の個人用フォークから作られた、ターミナルベースの AI コーディングアシスタントです。TUI (Terminal User Interface) として動作し、コードベースを理解し、シェルコマンドの実行、ファイルの編集、Web 検索、タスクの管理までこなします。

フルスクリーンの TUI として対話的に使えるほか、スクリプトや CI/CD 向けにヘッドレスで実行することも、Agent Client Protocol (ACP) を通じてエディターに組み込むこともできます。

---

## インストール

署名付きの GitHub リリース (macOS 用の Crok Desktop `.dmg`、またはスタンドアロンの `crok` バイナリの tarball) から Crok をインストールするか、リポジトリのチェックアウトからビルドします (Rust ツールチェーンの要件はリポジトリの README を参照してください):

```bash
make deploy          # builds the release TUI and installs ~/.local/bin/crok
```

`~/.local/bin` を `PATH` に追加してから、インストールを確認します:

```bash
crok --version
```

`crok upgrade` は、このフォークの最新リリースを GitHub から取得して、インストール済みのものに適用します。スタンドアロンの `crok` ならそのパスに、Crok Desktop のバンドル版ならアプリ自身のバンドル内に入ります (アプリの **アップデートを確認…** も同じ動作です)。リリースはインストール済みコードの署名要件を満たす必要があります。macOS はこの署名をもとにアクセシビリティ、画面収録などの権限を保持しているため、更新後も権限が維持されます。署名要件を満たさないものは、`--allow-new-signature` を付けない限り拒否されます。チェックアウト内のソースビルドは置き換えられません。その場合は pull してから、もう一度 `make deploy` を実行してください。grok 本来の `crok update` は無効にしてあります。公式の grok をインストールしてしまうためです。macOS では、Crok Desktop が独自の `crok` を同梱しており、`/usr/local/bin` にリンクできます。

Crok は公式の `grok` と並べてインストールでき、状態は `~/.crok` に保存されます。既存の grok の設定やセッションを引き継いで始めたいときは、チェックアウトで `make import-grok-config` を一度実行してください。

Grove (macOS では NFS、Linux では FUSE) 経由でリポジトリを取得するには、Grove の設定で `[clone] enabled = true`、`CROK_CLONE=1`、または両方を有効にする便利な `CROK_GROVE=1` / `~/.crok/config.toml` の `[cli] grove = true` のいずれかで
`crok clone` を有効にします:

```bash
crok clone <url> [dir]
```

デフォルトは、選択したブランチの深さ 1 のチェックアウトです。完全なクローンが必要なときは `--full-history` を指定します。クローンを有効にする設定は、セッション / `-w` の Grove ワークツリーとは独立しています (上の便利な設定は両方をオンにしますが、個別の設定が優先されます)。
[crok clone](27-grok-clone.md) と
[設定リファレンス](26-config-reference.md) を参照してください。

---

## 初回起動

次のコマンドで Crok を起動します:

```bash
crok
```

プロバイダーの認証情報がない状態で初めて起動すると、Crok はどのプロバイダーにサインインするかを尋ねます。選択肢は OpenAI Codex (ChatGPT のサブスクリプション)、OpenRouter、DeepSeek、GLM Coding Plan、Claude API、Meta Model API です。事前にサインインしておくこともできます:

```bash
crok login openai-codex
crok login openrouter
crok login deepseek      # asks for an API key
crok login anthropic     # Claude API; asks for an API key
crok login meta          # Meta Model API; asks for an API key
crok login glm           # GLM Coding Plan from z.ai; glm-cn for bigmodel.cn
```

プロバイダーの認証情報は `~/.crok/provider-auth/` に保存され、セッションをまたいで保持されます。Codex のトークンは自動的に更新されます。CI/CD やブラウザのない環境では、代わりに `OPENROUTER_API_KEY` を設定します:

```bash
export OPENROUTER_API_KEY="sk-or-..."
crok
```

xAI アカウントには対応していません。Grok モデルは OpenRouter 経由で使ってください (例: `openrouter/x-ai/grok-4`)。詳しくは [認証](02-authentication.md) を参照してください。

---

## 基本的な操作

認証が済むと、Crok は 2 つの主要なエリアを持つフルスクリーンの TUI を表示します:

- **スクロールバック** -- あなたのプロンプト、Crok の応答、ツール呼び出し、ファイル編集などを表示する会話履歴です。
- **プロンプト** -- 画面下部にある、メッセージを入力するエリアです。

メッセージを入力して `Enter` を押すと送信されます。Crok は必要に応じてファイルを読み、コマンドを実行し、コードを編集します。各ツールの実行は、リアルタイムでスクロールバックに流れます。

`Tab` を押すと、プロンプトとスクロールバックの間でフォーカスが移ります。ターンの実行中は、入力欄が空であれば `Ctrl+C` でキャンセルできます。下書きがある場合は、最初の 1 回で下書きがクリアされるだけです。`Esc` でターンがキャンセルされることはありません。ターンの途中で押すと、`Ctrl+C` を使うようリマインダーが表示されます。アイドル状態では、`Esc` を 800ms 以内に 2 回押すと、入力済みのプロンプトをクリアします。プロンプトが空で会話メッセージがある場合は、巻き戻しが開きます。詳しくは [キーボードショートカット](03-keyboard-shortcuts.md#escape) を参照してください。スクロールバックにフォーカスがあるときは、矢印キーでエントリを選択し、折りたたみ・展開ができます。代わりに `j`/`k` で移動し、`h`/`l` で折りたたみたい場合は、Vim モードを有効にしてください。

### ファイルの参照

プロンプトで `@` を使うと、ファイルを添付できます:

```
@src/main.rs              # Attach a file
@src/main.rs:10-50        # Attach lines 10-50
@src/                     # Browse a directory
```

`@` を入力すると、あいまい検索のファイルピッカーが開きます。デフォルトでは `.gitignore` を尊重し、ドットファイルは表示しません。隠しファイルを検索するには、先頭に `!` を付けます:

```
@!.github                 # Search hidden files
@!.env                    # Attach a .env file
```

### 権限

デフォルトでは、Crok はシェルコマンドの実行やファイルの編集の前に許可を求めます。個別に承認することも、常に承認するモードに切り替えることもできます:

- `Ctrl+O` を押すと、常に承認するモードを切り替えます
- 起動時に `--yolo` フラグを使います: `crok --yolo`
- プロンプトに `/always-approve` と入力して、モードを切り替えます

---

## 主要な概念

### セッション

すべての会話は **セッション** です。セッションは自動的に `~/.crok/sessions/` に保存され、あとから再開できます。各セッションは、会話履歴の全体、ツール呼び出し、ファイル編集、タスクの状態を記録します。

- 新しいセッションを開始する: `Ctrl+N` または `/new`
- 以前のセッションを再開する: TUI では `/resume`、CLI からは `--resume <ID>`
- 直近のセッションを続ける: `crok -c`

### スクロールバック

スクロールバックはメインの表示エリアです。次の内容が表示されます:

- **ユーザーのプロンプト** -- あなたのメッセージ。固定ヘッダーとして表示されます
- **エージェントのメッセージ** -- Markdown の完全なレンダリングとシンタックスハイライト付きの Crok の応答
- **思考ブロック** -- Crok の推論の過程 (折りたたみ可能)
- **ツール呼び出し** -- ファイル編集 (インライン diff 付き)、コマンドの実行、検索結果など
- **タスクリスト** -- 進捗を追跡する TODO 項目

選択中のエントリは、`Left`/`Right` の矢印キー (Vim モードでは `h`/`l` と `e`) で折りたたみ・展開できます。Vim モードでは、`y` で内容を、`Y` でメタデータ (たとえば実行したコマンド) をコピーします。`Enter` を押すと、(どのモードでも) フルスクリーンのビューアで開きます。

### ツール

Crok には次の組み込みツールがあります:

| ツール | 説明 |
|------|-------------|
| `read_file` / `search_replace` | 行単位で正確にファイルを読み、編集します |
| `grep` | コードベース全体を正規表現で検索します (ripgrep を使用) |
| `list_dir` | ディレクトリの内容を一覧表示します |
| `run_terminal_command` | シェルコマンドを実行します |
| `web_search` / `web_fetch` | Web を検索し、URL を取得します |
| `todo_write` | タスクリストを作成・管理します |
| `spawn_subagent` | 並列のサブエージェントセッションを起動します |
| `memory_search` | セッションをまたぐメモリを検索します |

ツールは [MCP サーバー](05-configuration.md#mcp-servers) で拡張でき、GitHub やデータベースなどと連携できます。

### スラッシュコマンド

プロンプトで `/` を入力すると、コマンドを使えます。プロンプト全体を書かなくても、すばやく操作できます:

```
/model openrouter/x-ai/grok-4     # Switch model
/compact                          # Compress conversation history
/always-approve                   # Toggle always-approve mode
/new                              # Start a new session
```

完全なリファレンスは [スラッシュコマンド](04-slash-commands.md) を参照してください。

---

## 主な起動オプション

```bash
# Launch the interactive TUI and submit an initial prompt as the first turn
crok "fix the failing auth test and run it"

# Initial prompt in a new git worktree. Use --worktree=<name> (with `=`) so the
# prompt isn't swallowed as the worktree name — `crok -w "refactor module X"`
# would treat "refactor module X" as the worktree label, not the prompt.
crok --worktree=feat "refactor module X"

# Base the worktree on a specific branch (e.g. main) instead of the current HEAD:
crok -w --ref main "implement feature from main"


# Start in a specific project directory
crok --cwd ~/projects/my-app

# Add project-specific rules
crok --rules "Always use TypeScript. Prefer functional components."

# Auto-approve all tool executions
crok --yolo

# Use a specific model
crok -m openrouter/x-ai/grok-4

# Resume a previous session
crok --resume <session-id>

# Continue the most recent session
crok -c

# Experimental scrollback-native render mode. Sticky: plain `crok` reopens in
# the mode last chosen via --minimal/--fullscreen (or /minimal//fullscreen).
crok --minimal

# Back to the standard fullscreen TUI (and make it sticky again)
crok --fullscreen

# Headless mode (for scripts)
crok -p "Explain this codebase"
```

---

## ヘッドレスモード

スクリプト、CI/CD、自動化のために、Crok を非対話で実行します:

```bash
crok -p "Your prompt here"
```

出力形式:

| 形式 | フラグ | 説明 |
|--------|------|-------------|
| `plain` | (デフォルト) | 人間が読めるテキスト |
| `json` | `--output-format json` | `text`、`stopReason`、`sessionId`、`requestId` を持つ単一の JSON オブジェクト |
| `streaming-json` | `--output-format streaming-json` | リアルタイム処理向けの NDJSON イベントストリーム |

CI/CD での使用例:

```bash
crok -p "Review changes for bugs" --output-format json --yolo | jq -r '.text'
```

---

## プロジェクトルール (AGENTS.md)

リポジトリに `AGENTS.md` ファイルを作成すると、プロジェクトごとの指示を追加できます。Crok はこれらのファイルを読み込み、会話の冒頭にプロジェクト指示のメッセージとして挿入します:

```
~/.crok/AGENTS.md           # Global rules (apply to all projects)
<repo-root>/AGENTS.md       # Repository-level rules
<cwd>/AGENTS.md             # Directory-level rules (highest priority)
```

より深い階層のファイルが優先されます。Crok は互換性のため、`CLAUDE.md` ファイルも読み込みます。

---

## 次に読むもの

| ドキュメント | 学べること |
|----------|-------------------|
| [認証](02-authentication.md) | OpenRouter と OpenAI Codex のサインイン、Claude API、DeepSeek、Meta Model API、GLM Coding Plan のキー |
| [キーボードショートカット](03-keyboard-shortcuts.md) | すべてのキー割り当てを網羅したリファレンス |
| [スラッシュコマンド](04-slash-commands.md) | 使えるすべての `/` コマンド |
| [設定](05-configuration.md) | config.toml、pager.toml、環境変数 |
