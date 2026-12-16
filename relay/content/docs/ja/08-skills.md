# スキル

スキルは、タスク固有の指示で Crok を拡張する、再利用できるプロンプトのパッケージです。繰り返し使う手順を一度まとめておけば、セッションのたびに説明し直す必要がありません。起動時の検出では、信頼されていないフォルダーにあるプロジェクトのスキルとコマンドは対象外になります。

---

## スキルとは

スキルは、`SKILL.md` ファイルを含むディレクトリです。その Markdown の本文で、特定の種類のタスクをどう扱うかを Crok に伝えます。手順、規約、ツールの使い方のパターンなどです。

AGENTS.md に書くには個別的すぎて、毎回入力し直すには長すぎる、繰り返しの手順にスキルを使います。Crok は、現在のタスクに当てはまるときにだけスキルを有効にします。

---

## スキルの場所

Crok は、次のディレクトリからスキルを優先度の順に検出します:

| 場所 | スコープ | 優先度 | 備考 |
|----------|-------|----------|-------|
| `./.grok/skills/`、`./.grok/commands/` | ローカル (CWD) | 最高 | カレントディレクトリのスキル / レガシーなコマンドの Markdown |
| `<repo_root>/.grok/skills/`、`…/commands/` | リポジトリ | 中 | リポジトリ全体で共有 |
| `~/.crok/skills/`、`~/.crok/commands/` | ユーザー | 最低 | すべてのプロジェクトで使う個人のスキル |
| `~/.claude/skills/`、`~/.claude/commands/` | ユーザー | 最低 | Claude Code 互換 (設定可能) |
| `./.claude/skills/`、`./.claude/commands/` | ローカル / リポジトリ | 高 | プロジェクトの Claude スキルと、レガシーなカスタムスラッシュコマンド |
| `~/.cursor/skills/` | ユーザー | 最低 | Cursor 互換 (設定可能) |
| `./.cursor/skills/` | ローカル / リポジトリ | 高 | プロジェクトの Cursor スキル (Cursor 互換スキルが有効なとき) |

Crok はスキルを名前で重複排除します。優先度の高い場所のものが、低い場所のものを上書きします。また Crok は、各階層で (`.grok/` と並べて) `.agents/skills/` (と `commands/`) もスキャンし、作業ディレクトリからリポジトリのルートまでのすべてのディレクトリをたどります。

`commands/` ディレクトリ直下の通常の `*.md` ファイルは、ユーザーが呼び出せるスラッシュコマンドになります (ファイル名の語幹 = コマンド名)。これは Claude Code のレガシーなカスタムコマンドのレイアウトに合わせたものです。

スキルとコマンドの検出では `.gitignore` を使い**ません**。既知のスキルのルート (`.grok/`、`.agents/`、`.claude/`、`.cursor/`) 配下のパスは、ディスク上にあれば常に読み込まれます。チームは `.claude/**` をローカル専用の設定として無視しつつ、`/frontend` のようなプロジェクトコマンドが動くことを期待していることが多いためです。スキルを隠すには、設定の `[skills] ignore` を使ってください (リポジトリの ignore ルールではありません)。

Crok は、デフォルトで Claude と Cursor のスキルディレクトリをスキャンします。特定のベンダーのスキャンをやめるには、`~/.crok/config.toml` の `[compat.cursor]` または `[compat.claude]` で、その `skills` を `false` に設定するか、環境変数 `CROK_CURSOR_SKILLS_ENABLED` または `CROK_CLAUDE_SKILLS_ENABLED` を `false` に設定します。詳しくは [設定](05-configuration.md#harness-compatibility) を参照してください。Crok は、これらの設定に関係なく、ベンダーが同梱する既知のデフォルトスキル (Cursor の `shell`、`canvas`、`statusline` など) を常に除外します。

### 追加のスキルディレクトリ

`~/.crok/config.toml` の `[skills]` で、ディレクトリの追加、パスの除外、個別のスキルの無効化ができます:

```toml
[skills]
paths = ["~/my-team-skills"]          # Additional directories to scan
ignore = ["~/my-team-skills/wip"]     # Paths to exclude (hidden entirely)
disabled = ["wip-skill"]              # Skill names to keep listed but inactive
```

`paths` の各項目は、`SKILL.md` ファイル、または Crok が再帰的にたどるディレクトリです。`ignore` はスキルを完全に隠します。`disabled` はスキルを一覧には残しますが、システムプロンプトと呼び出しから除外します。`paths` と `ignore` はファイルシステムのパスを受け取り、`~` の展開に対応します。`disabled` はスキル名を受け取ります。

`[paths] extra_skill_dirs` は `/import-claude` が書き込みます。これはスキルを注入するものではありません。追加のディレクトリは `[skills] paths` に入れてください。

---

## スキルを作成する

### ディレクトリ構成

各スキルは、`SKILL.md` ファイルを持つ専用のディレクトリに置きます:

```
~/.crok/skills/
  commit/
    SKILL.md
  review-pr/
    SKILL.md
  deploy/
    SKILL.md
```

### SKILL.md の形式

スキルファイルは、YAML のフロントマターと、それに続く Markdown の指示で構成されます:

```markdown
---
name: commit
description: Create well-formatted git commits following conventional commit standards. Use when the user wants to commit changes or asks for /commit.
---

# Git Commit Skill

Review staged changes and create a commit with a clear, conventional message.

## Steps

1. Run `git diff --staged` to see changes
2. Summarize what changed and why
3. Create commit message following conventional commits format
4. Run `git commit -m "..."` with the message
```

### 基本のフロントマターフィールド

| フィールド | 説明 |
|-------|-------------|
| `name` | スキルの識別子です。小文字、数字、ハイフンを使い、64 文字までです。Crok はスペースとアンダースコアをハイフンに正規化します。`name` を省略すると、Crok はスキルのディレクトリ名を使います。 |
| `description` | スキルが何をするか、いつ使うかです。Crok はこれを読んで、スキルを呼び出すかどうかを判断します。省略すると、Crok は本文の最初の段落を使います。 |

`description` は具体的に書いてください。これが、Crok がスキルを自動で呼び出すタイミングを決めます。きっかけとなる表現や使う場面を明記しましょう。

### 任意のフロントマターフィールド

複数の単語からなるフロントマターのキーはケバブケースを使います (`model` のような単語 1 つのキーはそのまま書きます)。

| フィールド | 説明 |
|-------|-------------|
| `when-to-use` | 自動呼び出しのきっかけとなる表現を、`description` とは別に記述します。 |
| `allowed-tools` | スキルが使うツールを、YAML のリスト、またはカンマ区切りかスペース区切りの文字列で指定します。 |
| `argument-hint` | スラッシュコマンドのオートコンプリートに表示するヒントのテキストです (例: `commit message`)。 |
| `user-invocable` | スキルをスラッシュコマンドとして実行できるかどうかです。デフォルトは `true` で、`false` にするとスラッシュコマンドから隠れます。(モデルによるスキルの呼び出しを止めるには、代わりに `disable-model-invocation` を設定します。) |
| `disable-model-invocation` | `true` にすると、あなたのスラッシュコマンドだけがスキルを実行します。モデルが自動で呼び出すことはできません。デフォルトは `false` です。 |
| `model` | スキルの実行に使うモデルの上書きです。 |
| `effort` | 推論の強度 (effort) の上書きです。 |
| `license` | ライセンスの識別子です (例: `Apache-2.0`)。 |
| `compatibility` | 環境の要件です (例: `Requires git, docker, jq`)。 |
| `metadata` | 任意の文字列のキーと値のペアです。Crok は表示のために `metadata.author` と `metadata.short-description` を取り上げます。 |

---

## /create-skill でスキルを作成する

`/create-skill` コマンドは、新しいスキルを対話的に作る手順を案内します。Crok が望むことを尋ね、ファイルの下書きを作り、ディスクに書き込みます。

### 仕組み

`/create-skill` を実行すると、Crok は次のように進めます:

1. **要件を集める。** Crok は、スキルの名前、保存するスコープ、まとめたいワークフローの説明を尋ねます。名前には、小文字、数字、ハイフンを使います (2〜64 文字で、先頭と末尾は文字か数字)。

2. **description を下書きする。** Crok は、スキルが何をするか、きっかけとなる表現、スラッシュコマンド名を記した `description` を書きます。続行する前に、下書きを承認または編集します。

3. **スキルのディレクトリを作る。** Crok は `<scope>/.grok/skills/<name>/` ディレクトリを作ります。スキルが必要とする場合は、`scripts/` や `references/` のサブディレクトリも作ります。

4. **SKILL.md を書く。** Crok は、フロントマター (`name` と `description`) と、指示の Markdown 本文を、必要な補助ファイルとともに書き込みます。

5. **検証して確認する。** Crok はファイルを読み戻して正しく書けたことを確かめ、スキルの実行方法を伝えます。

### スコープの選択

Crok は、スキルをどこに保存するかを尋ねます:

- **プロジェクト** (`<repo_root>/.grok/skills/<name>/`) -- このリポジトリだけで使え、バージョン管理を通じてチームメイトと共有できます。git リポジトリ内では、Crok はこのスコープを勧めます。
- **ユーザー** (`~/.crok/skills/<name>/`) -- すべてのプロジェクトで使えます。

スキルをチームや組織全体に配布するには、プラグインにパッケージして、マーケットプレイス経由で公開します。[独自のマーケットプレイスを作成する](09-plugins.md#create-your-own-marketplace) と [組織全体に配布する](09-plugins.md#distribute-across-an-organization) を参照してください。

Crok はディスク上のファイルが変わるとスキルを再読み込みするため、新しいスキルは数秒でスラッシュメニューに表示されます。

---

## スキルを使う

### 名前でスキルを実行する

各スキルは、スキル名のスラッシュコマンドです。名前を入力して実行します:

```
/commit              # Runs the "commit" skill
/review-pr           # Runs the "review-pr" skill
```

スキルを実行すると、その指示が会話に読み込まれ、モデルはそれに従うよう指示されます。引数を渡すには、名前のあとに入力します:

```
/commit fix the build
```

スキルを一覧で見るには、`/` を入力してスラッシュコマンドのメニューを開きます。Crok はすべての組み込みコマンドとスキルを一覧表示し、入力に合わせて絞り込みます。代わりにコマンドラインからスキルを一覧するには、`crok inspect` を実行します ([スキルの詳細を表示する](#viewing-skill-details) を参照)。

### 修飾名

スキルの名前がほかのスキルや組み込みコマンドと衝突したとき、Crok は**両方**を呼び出せる状態にします。組み込みコマンドは素の名前 (`/compact`、`/model` など) のままです。スキルは、スコープを前に付けた修飾名 -- `local:`、`repo:`、`user:`、またはプラグイン名 -- で表示されます:

```
/local:commit        # The "commit" skill from ./.grok/skills/
/user:commit         # The "commit" skill from ~/.crok/skills/
/acme:login          # A plugin skill named "login" (built-in /login is unchanged)
```

スラッシュメニューで `/compact` と入力すると、両方の行が表示され、右寄せの **組み込み** または **スキル · プラグイン名** のバッジで見分けられます。スキルに素の `/name` を使いたい場合は、スキル (またはそのディレクトリ) の名前を変更してください。

`crok inspect` は、衝突しているスキルに `[collides with /login → /acme:login]` というタグを付けます。

### 自動呼び出し

Crok は、関連するタスクだと判断すると、スキルを自分で呼び出せます。Crok はあなたのプロンプトを、スキルの `description` と `when-to-use` のフィールドと照合するので、両方にきっかけとなる状況を書いてください。

たとえば、スキルの description が「Use when the user wants to commit changes」なら、「commit my changes」と言うと、そのスキルが自動で呼び出されることがあります。明示的なスラッシュコマンドを必須にして自動呼び出しを防ぐには、フロントマターに `disable-model-invocation: true` を設定します。

---

## スキルの詳細を表示する

`crok inspect` を実行すると、Crok が検出したすべてのスキルを、そのほかの設定とあわせて確認できます:

```bash
crok inspect          # Human-readable summary
crok inspect --json   # Machine-readable report
```

人が読める形式の出力では、スキルのセクションに、各スキルの名前とその出どころが一覧表示されます。出どころは `project`、`user`、`bundled`、`config` (`[skills].paths` の項目)、`server` (管理されたワークスペースのスキルストアから同期されたスキル)、または `plugin: <name>` です。`[skills].disabled` や無効化されたベンダーの画面によって無効になっているスキルには、Crok が `[disabled]` のタグを付けます。

このレポートは、実際のセッションと同じように `[skills]` の設定を反映します。`paths` のスキルは一覧に載り、`ignore` のプレフィックス配下のスキルは隠れ、`disabled` に挙げたスキルは一覧に残ったまま `[disabled]` のタグが付きます。

`--json` のレポートには、各スキルの詳細がすべて含まれます。`name`、`description`、`source` (SKILL.md ファイルへのパス付き)、`userInvocable` フラグです。素のスラッシュ名が競合しているスキル (組み込みコマンドやほかのスキルとの競合) には、`collidesWith` (競合している名前) と `invocableAs` (入力すべき修飾コマンド) も含まれます。

---

## 同梱スキルとプラグインのスキル

Crok は、プラットフォームのスキルを、あなたの個人のスキルとは別に配布します。同梱スキルは `~/.crok/bundled/skills/` にキャッシュされ、Crok が `~/.crok/skills/` に書き込むことはありません。同じ名前のローカル、リポジトリ、ユーザーのスキルが、同梱のコピーを上書きします。`crok inspect` は、各定義を実際の出どころでラベル付けします。(同じ名前のプラグインのスキルがネイティブのスキルを上書きすることはありません。修飾された `plugin:name` の形で引き続き使えます。)

スキルはプラグインからも提供されます。スキルを含むプラグインをインストールすると、ユーザーやプロジェクトのスキルと並んで表示されます。`crok inspect` は、プラグインが提供する各スキルを、出どころ `plugin: <name>` でラベル付けします。

スキルを提供するプラグインのインストールについては、[プラグインガイド](09-plugins.md) を参照してください。

---

## ベストプラクティス

1. **具体的な description を書く。** description が自動呼び出しを左右します。「Create git commits」では漠然としすぎています。「Create well-formatted git commits following conventional commit standards. Use when the user wants to commit changes or asks for /commit.」のほうがうまく機能します。

2. **具体的な手順を含める。** スキルは、Crok が従える明確で順序立った手順を与えたときに、もっとも効果を発揮します。

3. **ツールは名前で参照する。** スキルが特定のツール (`run_terminal_cmd` や `search_replace` など) に頼るときは、モデルが何を使うべきかわかるよう、名前を挙げてください。

4. **スキルは焦点を絞る。** ワークフローごとに 1 つのスキルを書きます。「deploy」と「rollback」の 2 つのスキルのほうが、「deploy-and-rollback」という 1 つのスキルよりうまく機能します。

5. **プロジェクトのスキルをバージョン管理する。** チーム全体が恩恵を受けられるよう、`.grok/skills/` をリポジトリにコミットしてください。`~/.crok/skills/` のユーザースキルは個人のもので、共有されません。

6. **実行して試す。** 自動呼び出しに頼る前に、`/name` を呼び出して、スキルが動作することを確認してください。

7. **本文をファイル読み込みの上限に収める。** Crok は、スキルの本文の最初の 25,000 トークンまでをインライン展開します (`read_file` と同じ上限です)。長い参考資料は隣のファイルに置き、行のオフセットと上限を指定して読むよう Crok に伝えてください。
