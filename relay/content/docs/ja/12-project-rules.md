# プロジェクトルール (AGENTS.md)

プロジェクトルールを使うと、プロジェクトやディレクトリごとに Crok を設定できます。リポジトリに AGENTS.md ファイルを置くことで、コーディング規約、ビルド手順、スタイルガイド、そのコードベースで作業するときに Crok が従うべきその他の指示を設定できます。起動時の読み込みには、フォルダーの信頼（`--trust` または対話での許可）が必要です。

---

## プロジェクトルールとは

プロジェクトルールは、Crok が読み込んでコンテキストに追加する Markdown ファイルです。Crok は、そのツリー内のすべてのやり取りで、その内容に従います。

これは、プロジェクトの規約を Crok に教えるための主要な仕組みで、セッションごとに言い直す必要がなくなります。

---

## 対応するファイル名

Crok は、各ディレクトリで次のファイル名を（この順に）確認します。

- `Agents.md`
- `Claude.md`
- `CLAUDE.md`
- `CLAUDE.local.md`
- `AGENT.md`
- `AGENTS.md`

Crok は、ディレクトリ内で一致するファイルをすべて読み込むので、`AGENTS.md` と `CLAUDE.md` の両方があるフォルダーは、両方を反映します。大文字小文字を区別しないファイルシステムでは、同じファイルに解決される名前（`Agents.md` と `AGENTS.md` など）は重複が除かれ、1 つと数えられます。`Claude.md`、`CLAUDE.md`、`CLAUDE.local.md` は、Claude Code のワークフローとの互換性のためにサポートされています。Claude 互換が有効な場合（既定）、Crok は、ホームレベルの `~/.claude/` ディレクトリでもこれらのファイル名をスキャンし、各ディレクトリの階層で `.claude/CLAUDE.md` と `.claude/CLAUDE.local.md` も確認します。これらは Claude Code がプロジェクトのメモリに使う場所です。Cursor 互換が有効な場合は、ホームレベルの `~/.cursor/` ディレクトリも同じようにスキャンされます。

### ルールディレクトリ

AGENTS.md ファイルに加えて、Crok は、リポジトリのルートから現在の作業ディレクトリまでの各階層（`<dir>`）で、ルールディレクトリの `*.md` ファイルをスキャンします。

| 場所 | 備考 |
|----------|-------|
| `<dir>/.grok/rules/` | 常にスキャンされる |
| `<dir>/.claude/rules/` | Claude 互換（設定可能） |
| `<dir>/.cursor/rules/` | Cursor 互換（設定可能） |

Crok は、どこから起動しても、ホームレベルのルールもスキャンします。これらのルートはすでにベンダー固有なので、ルールは `rules/` の直下に置きます。

| 場所 | 備考 |
|----------|-------|
| `$CROK_HOME/rules/`（既定は `~/.crok/rules/`） | 常にスキャンされ、すべてのプロジェクトに適用される |
| `~/.claude/rules/` | `compat.claude.rules` で制御される |
| `~/.cursor/rules/` | `compat.cursor.rules` で制御される |
| `[paths] extra_rule_dirs` の各エントリー | `config.toml` に列挙した任意の絶対ディレクトリ。`~` は展開される |

ホームのルールが、表の順に最初に読み込まれ、続いて、リポジトリのルートから現在のディレクトリまでのプロジェクトファイルが読み込まれます。各ルールディレクトリの中では、ファイルはアルファベット順です。組み込みの場所にないディレクトリからルールを読み込むには、`[paths]` にそれを列挙します。

```toml
[paths]
extra_rule_dirs = ["~/team-rules", "/opt/company/grok-rules"]
```

列挙したディレクトリの直下にあるすべての `*.md` が、ルールとして読み込まれます（サブディレクトリはスキャンされません）。どのプロジェクトでも、フォルダーの信頼、リポジトリの `.gitignore`、互換性のセルに関係なく読み込まれます。モデルはこれらをユーザールールとして受け取り、`crok inspect` は `global` として一覧表示します。エントリーは絶対パスか `~/` で始まる必要があり、相対パスや存在しないエントリーは何も読み込みません。`/import-claude` は、既存の `~/.claude/rules/` をここに書き込むので、Claude 互換のスキャンをオフにした後も、読み込まれ続けます。ベンダーの `rules` セルは、対応する `agents` セルとは独立に、ホームとプロジェクトの両方のルールを制御します。Claude の `agents` セルは、`~/.claude/` の下の名前つきのファイルと、プロジェクトの `<dir>/.claude/CLAUDE*.md` を制御します。`Claude.md`、`CLAUDE.md`、`CLAUDE.local.md` のような一般的なトップレベルの名前は、引き続き認識されます。[設定](05-configuration.md#harness-compatibility)を参照してください。

---

## 検出の仕組み

Crok は、次の順序でプロジェクトルールをスキャンします。

1. **ホームのルール**: `$CROK_HOME`、次に有効な `~/.claude/` と `~/.cursor/` のソース、次に `[paths] extra_rule_dirs`
2. **リポジトリのルール**: git リポジトリの内側にいる場合は、リポジトリのルートから現在の作業ディレクトリまで（含む）のすべてのディレクトリ
3. **cwd のみ**: git リポジトリの内側にいない場合は、現在の作業ディレクトリだけ

### 例

次のようなプロジェクト構成があるとします。

```
~/projects/my-app/
  AGENTS.md              # "Use TypeScript. Follow ESLint rules."
  src/
    AGENTS.md            # "Prefer functional components."
    components/
      AGENTS.md          # "Use CSS modules for styling."
```

Crok を `~/projects/my-app/src/components/` で実行すると、3 つのファイルすべてが読み込まれます。指示は累積されるので、Crok にはそのすべてが見えます。

### より深いファイルが優先される

Crok は、ファイルをリポジトリのルートから現在の作業ディレクトリへ向かう順に並べるので、より深いディレクトリのファイルほどコンテキストの後ろに現れ、指示が競合したときは優先されます。上の例で、ルートが "Use styled-components" と言い、`components/AGENTS.md` が "Use CSS modules" と言っている場合は、後ろに現れる CSS modules の指示が優先されます。

### 自動読み込みの動作

- Crok は、セッションの開始時に、リポジトリのルートから現在の作業ディレクトリまでのファイルを自動的に読み込みます。
- Crok が、その最初の範囲の外にあるディレクトリのファイルを読み取り、一覧表示、編集するときは、そこにあるプロジェクトの指示ファイルを検出し、そのパスを記録して、タスクに該当するときにそれを読み取ります。

---

## プロジェクトルールに書くこと

### コーディング規約

```markdown
# Coding Standards

- Use TypeScript for all new code
- Prefer functional components with hooks over class components
- Use `const` by default; only use `let` when reassignment is needed
- Maximum line length: 100 characters
```

### ビルドとテストの手順

```markdown
# Build & Test

- Run `npm test` before committing
- Use `npm run lint` to check code style
- Build with `npm run build` -- ensure no TypeScript errors
- Integration tests: `npm run test:e2e` (requires Docker)
```

### スタイルガイド

```markdown
# Style Guide

- Follow the Airbnb JavaScript Style Guide
- Use 2-space indentation
- Always use trailing commas in multi-line arrays/objects
- Prefer template literals over string concatenation
```

### PR とコミットの要件

```markdown
# Version Control

- Write commit messages in conventional commits format
- Prefix branch names with `feature/`, `fix/`, or `chore/`
- All PRs require at least one approval before merge
- Squash-merge feature branches
```

### アーキテクチャのメモ

```markdown
# Architecture

- API routes go in `src/routes/` with one file per resource
- Business logic goes in `src/services/`
- Database queries go in `src/repositories/`
- Never import from `src/routes/` in `src/services/`
```

---

## ルールをサブディレクトリに限定する

AGENTS.md ファイルは、そのフォルダーを根とするディレクトリツリー全体に適用されます。これを使って、コードベースの部分ごとに異なる指示を与えられます。

```
my-monorepo/
  AGENTS.md                    # Monorepo-wide rules
  packages/
    frontend/
      AGENTS.md                # "Use React. Prefer CSS modules."
    backend/
      AGENTS.md                # "Use Express. Follow REST conventions."
    shared/
      AGENTS.md                # "No framework-specific code in this package."
```

---

## セッションルールのフラグ

ファイルを編集せずに、1 つのセッションだけにルールを追加するには、`--rules`（エイリアス `--append-system-prompt`）を渡します。

```bash
crok --rules "Always use TypeScript. Prefer functional components."
```

Crok は、このテキストをセッションのシステムプロンプトに追記します。セッション固有のカスタマイズに使ってください。

システムプロンプトを完全に置き換えるには、`--system-prompt-override`（エイリアス `--system-prompt`）を渡します。Crok はそのテキストをそのまま使い、既定のシステムプロンプトと `--rules` の両方をスキップします。（対照的に、`--rules` で渡したテキストは、`<human_rules>` ブロックで包まれ、既定のプロンプトに追記されます。）

---

## ファイルサイズ

Crok は、各プロジェクトの指示ファイルを全文読み込みます。文字数の上限も、切り詰めもありません。それでも、指示は簡潔で焦点を絞ったものにしてください。短く具体的なルールのほうが、長いものより Crok が従いやすく、読み込むファイルはすべてコンテキストを消費します。

---

## Gitignore によるフィルタリング

`.gitignore` で無視されるファイルは、検出の際にスキップされます。個人用の上書きを共有リポジトリに入れないようにするには、`CLAUDE.local.md` のような認識されるファイル名を gitignore に追加します。

```gitignore
# .gitignore
CLAUDE.local.md
```

トップレベルの指示ファイルとして、Crok が検出するのは、[対応するファイル名](#supported-file-names)に挙げた、認識されるファイル名だけです。`AGENTS.local.md` や `notes.md` のような独自の名前は検出されません。（`.grok/rules/` のようなルールディレクトリの中では、名前に関係なく、すべての `*.md` ファイルが読み込まれます。）

---

## .grok/ プロジェクトディレクトリ

AGENTS.md ファイルのほかに、プロジェクトルートの `.grok/` ディレクトリには、プロジェクトレベルの追加の設定を置けます。

| パス | 用途 |
|------|---------|
| `.grok/config.toml` | プロジェクトスコープの MCP サーバー、プラグイン、権限ルール（他の設定は `~/.crok/config.toml` からのみ読み込まれる） |
| `.grok/skills/` | プロジェクトスコープのスキル定義 |
| `.grok/plugins/` | プロジェクトスコープのプラグイン |
| `.grok/agents/` | プロジェクトスコープのエージェント定義 |
| `.grok/hooks/` | プロジェクトスコープのライフサイクルフック |
| `.grok/lsp.json` | LSP サーバーの設定 |

これらはすべてオプションです。それぞれの詳細は、対応するガイドを参照してください。

---

## 読み込まれたルールの確認

`crok inspect` で、読み込まれたすべてのプロジェクトの指示を確認できます。

```bash
crok inspect
```

見つかった各プロジェクトの指示ファイルが、そのパスとおおよそのトークン数とともに表示されます。Crok がルールを認識していることを確認するのに使ってください。

---

## ベストプラクティス

1. **ルートから始める。** 最も重要な、プロジェクト全体のルールは、リポジトリのルートの AGENTS.md に置きます。

2. **具体的に書く。** 「最新の JavaScript を使う」より「TypeScript を使う」のほうが優れています。「コードを整形する」より「コミットする前に `cargo fmt` を実行する」のほうが優れています。

3. **短く保つ。** 簡潔な指示のほうが、長いものより従われやすくなります。

4. **大きなリポジトリではサブディレクトリでスコープを分ける。** モノレポの部分ごとに、規約が異なることがあります。ディレクトリごとの AGENTS.md を使って、ルールを適切な範囲に限定します。

5. **ルールをバージョン管理する。** AGENTS.md をリポジトリにコミットすると、チーム全体が恩恵を受けられます。ユーザー固有の上書きは、`~/.crok/`（グローバルなルール）に置きます。

6. **ドキュメントを重複させない。** AGENTS.md には、プロジェクトの README のコピーではなく、実行できる指示を書きます。必要なら、外部のドキュメントにリンクします。

7. **定期的に見直す。** プロジェクトが進化したら、現在の規約に合わせてルールを更新します。
