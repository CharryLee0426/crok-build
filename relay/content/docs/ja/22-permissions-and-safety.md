# 権限と安全性

Crok がアクセスできるものと実行できることを制御します。権限モード、許可/確認/拒否のルール、フック、そして任意の OS レベルのサンドボックスです。

- **モード** は、Crok がどのくらいの頻度で承認を求めるかを決めます (always-approve、auto、ask など)。
- **ルール** は、その基準の中で、どのツールを許可し、確認し、ブロックするかを決めます。

---

## 権限モード

Crok がファイルを編集したり、コマンドを実行したり、外部のツールを呼び出したりするとき、承認のために一時停止することがあります。権限モードは、その頻度を制御します。

モードは基準を決めます。許可、確認、拒否の [ルール](#configuring-permissions) は、どのモードの上でも引き続き適用されます。

### 出発点

| 状況 | モード |
| --------- | ---- |
| 対話型の TUI | デフォルト (ask)、またはバックグラウンドのチェック付きでプロンプトを減らす auto |
| スクリプト、SDK、CI、エージェントサーバー | Always-approve。厳格な制限には [拒否ルール](#configuring-permissions) やフックを追加します |

```bash
crok -p "Run the tests" --always-approve
crok agent --always-approve stdio
crok agent --always-approve serve --bind 127.0.0.1:2419 --secret <token>
```

ACP クライアントは、`session/new` で `"_meta": { "yoloMode": true }` を設定できます。[エージェントモード](15-agent-mode.md#automation-and-sdks) を参照してください。

### 利用できるモード

| モード | 確認なしで実行されるもの | 向いている用途 |
| ---- | ------------------------ | -------- |
| `default` (**ask**) | 読み取り専用のツールと、組み込みの読み取り専用のシェルコマンド | 日々の対話的な利用 |
| `acceptEdits` | プロンプトなしのファイル編集 | あとで diff をレビューするローカルのコーディング |
| `plan` | 互換性のために受け付けられます。ゲート付きの計画には [プランモード](19-plan-mode.md) を使ってください | Claude 互換の設定 |
| `auto` | 安全性チェックが許可する作業。それ以外の呼び出しはブロックまたはエスカレートされます | プロンプトを減らしたい対話型セッション |
| `dontAsk` | 事前に承認されたツールと、組み込みの読み取り専用の処理だけ | 厳格な CI の許可リスト |
| `bypassPermissions` (**always-approve**) | ツール呼び出し全般 (`deny` ルール、フック、一部のシェルの `ask` ルールは引き続き適用されます) | 信頼できる自動化とエージェントサーバー |

**Always-approve** は製品上の名前です。設定や Claude 互換の設定では、同じモードに `bypassPermissions` が使われることがあります。Always-approve と auto は相互に排他です (両方が要求された場合は、always-approve が優先されます)。

### モードの設定方法

**対話型の TUI:** `Shift+Tab` / `Ctrl+O`、`/always-approve` または `/auto`、あるいは `/settings` ([ショートカット](03-keyboard-shortcuts.md)、[コマンド](04-slash-commands.md))。

**CLI:**

```bash
crok --always-approve -p "Run the test suite"
crok --permission-mode auto
crok agent --always-approve serve --bind 127.0.0.1:2419 --secret <token>
```

**設定:**

```toml
[ui]
permission_mode = "always-approve"   # or "auto", "ask", …
```

`.claude/settings.json` の Claude 互換の `defaultMode` もサポートされています ([Claude 互換の設定](#3-claude-code-compatibility-claudesettingsjson) を参照)。そのプロセスでは、CLI が設定より優先されます。

### Always-approve

通常の権限プロンプトをスキップし、クリックを待たずにツールが実行されます。`deny` ルール、フック、一部のシェルの `ask` ルールは引き続き適用されます。管理者は、このモードをオフにロックできます (後述)。

| 方法 | 例 |
| --------- | ------- |
| CLI | `--always-approve` (別名 `--yolo`)、または `--permission-mode bypassPermissions` |
| 設定 | `[ui] permission_mode = "always-approve"` |
| 対話型 | `/always-approve`、`Ctrl+O` |
| ACP | `session/new` の `_meta.yoloMode: true` |

#### 厳格な制限付きの Always-approve

自動化には always-approve を使い続け、決して実行したくないパスやコマンドには拒否ルールを追加します:

```toml
# project .grok/config.toml
[ui]
permission_mode = "always-approve"

[permission]
deny = [
  "Bash(rm -rf *)",
  "MCPTool(sales__delete_*)",
]
```

```bash
crok -p "Deploy the service" --always-approve --deny 'Bash(rm -rf *)'
```

拒否は、許可や、always-approve の通常の素通りより、常に優先されます。[権限の設定](#configuring-permissions) を参照してください。

### Auto-review モード

`permission_mode = "auto"`、`/auto`、または `Shift+Tab`。多くのツール呼び出しを実行前にチェックすることで、対話的なプロンプトを減らします。日常的なローカルの作業は、多くの場合そのまま進みます。分類器が自動で許可しない呼び出しでは、権限プロンプトが表示され、許可するか拒否するかを選べます。非対話のセッション (`crok -p`、識別されない stdio) では、同じ呼び出しが失敗し、モデルに報告されます (たとえば `Auto mode blocked this action …`)。

対話的な承認なしでツールを実行する必要がある自動化には、Auto-review だけでなく、always-approve (厳格なブロックが必要なら拒否ルールも) を使ってください。

### Always-approve を無効にする (管理者向け)

組織は、CLI、TUI、`/always-approve` のいずれからも、always-approve を有効にできないようにできます。`requirements.toml` で設定します (ユーザーレベルは `~/.crok/` の下、ユーザーが取り除けない強制のためにはシステム全体の `/etc/grok/` の下):

```toml
[ui]
disable_bypass_permissions_mode = true
```

このロックに `permission_mode` を使わないでください。そのキーは、切り替え可能なデフォルトです。`requirements.toml` の従来の `[ui] yolo = false` キーも、互換性のために always-approve を無効にします。

Crok は、管理された設定から Claude 形式の権限**ルール**を読み込めます。always-approve は、上に示したとおり、`requirements.toml` でロックされます。

---

## ツール呼び出しが承認される流れ

モデルがツールを要求すると、次のチェックが順に行われます:

1. **`PreToolUse` フック**。フックは、ほかのどのチェックよりも前に、ツール呼び出しを拒否できます。呼び出しを許可するフックは、以下のチェックをスキップするわけではなく、拒否しないというだけです。[10-hooks.md](10-hooks.md) を参照してください。

2. **権限ルール** (設定ファイル、または `--allow`/`--deny` フラグから)
   - 一致する `deny` ルールは、呼び出しを拒否します。`deny` は、ほかのすべてのルールより優先されます。
   - 一致する `ask` ルールは、あなたに確認します。本来は自動承認されるはずのファイルの読み取り、検索、シェルコマンドも含みます。
   - 一致する `allow` ルールは、呼び出しを承認します。

3. **記憶された許可**。以前のプロンプトで保存したコマンドごとの承認がここで適用され、現在のプロジェクトにスコープされます。既存の許可は、再度尋ねる代わりに、`ask` ルールを満たせます。[危険なコマンドの一覧](#dangerous-commands) にあるコマンドは、記憶されたプレフィックスを使わず、再びプロンプトを表示します。[対話的な承認](#interactive-approvals-and-where-they-persist) を参照してください。

4. **組み込みの自動承認**。読み取り専用のツールと、決まった読み取り専用のシェルコマンドは、プロンプトなしで実行されます (後述)。

5. **プロンプトのポリシー** ([権限モード](#permission-modes) で設定): 呼び出しについて、あなたに尋ねる、自動承認する、自動拒否する、のいずれかです。

[Always-approve](#always-approve) は、ステップ 2 のあとでこのパイプラインを短絡します。`deny` ルール、フック、シェルコマンドのセグメントに一致する `ask` ルールは引き続き適用されますが、記憶された許可 (記憶された「常に拒否」のエントリを含む) は参照されず、シェル以外のツールの `ask` ルールではプロンプトが出ません。

---

## デフォルトでプロンプトが出ない操作

以下の操作は、読み取り専用として扱われ、`dontAsk` を含むすべてのモードで、一致する `deny` ルールやフックにブロックされない限り、プロンプトなしで実行されます。`ask` ルールは、ファイルの読み取り、検索、シェルコマンドでプロンプトを強制します ([ツール呼び出しが承認される流れ](#how-a-tool-call-is-authorized) を参照)。

### 読み取り専用のツール

- `read_file`
- `list_dir`
- `grep` (内容の検索)
- `web_search`
- `todo_write`
- `get_command_or_subagent_output` / `kill_command_or_subagent` (サブエージェントの制御)
- スキルの呼び出し

### 読み取り専用のシェルコマンド

連結されたコマンドを (`&&`、`||`、`;`、パイプで) 分割したあと、次のコマンドは、主たるコマンドとして現れたとき、読み取り専用と認識されます。この一覧は単語の境界で照合されるので、`ls` は `lsof` や `less` に一致しません。(あなた自身の `Bash(...)` ルールは、異なる方法で一致します。[ルール照合のリファレンス](#rule-matching-reference) を参照してください。)

**ファイルシステム (読み取り専用の表示):**
- `ls`、`cat`、`pwd`、`date`、`whoami`、`hostname`、`uptime`、`ps`
- `head`、`tail`、`wc`、`sort`、`uniq`、`tr`、`cut`

**Git (読み取り専用):**
- `git status`、`git branch`、`git log`、`git diff`、`git ls-files`、`git show`、`git rev-parse`
- `git blame`、`git describe`、`git merge-base`、`git shortlog`
- `git check-ignore`、`git check-attr`、`git cat-file`、`git ls-tree`、`git show-ref`、`git for-each-ref`、`git rev-list`、`git name-rev`、`git count-objects`

**検索と調査:**
- `grep`、`rg` (ファイルごとにプリプロセッサーを起動する `rg --pre` / `rg --pre=…` は含みません)

**Kubernetes (読み取り専用):**
- `kubectl get`、`kubectl logs`、`kubectl describe`

> **注:** `tee` は、入力を任意のファイルに書き込めるため、この一覧にありません。`cargo check` は、リポジトリの `build.rs`、proc-macro、`build.rustc-wrapper` をコンパイルして実行するため、この一覧にありません (そのため Ask モードではプロンプトが出ます。Auto モードでは、プロジェクトのコードランナーとして `cargo` をヒューリスティックに許可することがあります)。`sort --compress-program=…` (一意な長いオプションの省略形を含む)、`git -c` / `--config-env` による上書き、およびローカル/ワークツリーの設定が実行可能なフック (`core.fsmonitor`、`diff.*.command`/`textconv`/`external` ドライバー、またはシェルの `alias.<safe-subcommand> = !…`) をインストールする git コマンドは、リクエストレベルの下限を引き上げ、自動承認ではなくプロンプトを表示します。ただし、ユーザーがその正確なスクリプト全体を許可した場合や、always-approve が有効な場合を除きます。

これらのチェックはセグメントごとに適用されます。`ls && rm -rf /` のようなコマンドでは、`ls` のセグメントは読み取り専用と認識されますが、`rm` のセグメントは一覧にありません。`default` モードでは `rm` のセグメントでプロンプトが出て、`dontAsk` では拒否されます。

---

---

## 権限の設定

Crok は、権限ルールを、互換性のある 3 つの出どころから読み込みます。すべての出どころのルールは 1 つのセットにマージされます。ルールの効果は、どのファイルから来たかではなく、そのアクション (`deny` > `ask` > `allow`) で決まります。

### 権限ルールの場所 (スコープ)

権限ルールは、グローバル (すべてのプロジェクト)、プロジェクトスコープ (1 つのリポジトリ)、またはプロジェクト内であなた個人のものにできます:

| スコープ | ファイル | チームメイトと共有 |
|-------|------|-----------------------|
| グローバル (すべてのプロジェクト) | `~/.crok/config.toml` | いいえ |
| プロジェクト (コミットする) | `<project>/.grok/config.toml` | はい (コミットする) |
| プロジェクト (個人) | `<project>/.claude/settings.local.json` | いいえ (gitignore する) |
| 対話的な許可 | プロジェクトごとに、Crok が内部に保存 | いいえ |

スコープに関する注意:

- Crok は、リポジトリのルートから作業ディレクトリまでのすべてのディレクトリ階層で `.grok/config.toml` を検出するので、サブディレクトリでは、リポジトリのルートのルールの上にルールを追加できます。
- すべてのスコープのルールは 1 つのルールセットにマージされます。`deny` > `ask` > `allow` はスコープをまたいで適用されるので、グローバルの `deny` を、プロジェクトの `allow` で上書きすることはできません。
- Crok にネイティブの `config.local.toml` はありません。プロジェクトでコミットしない個人のルールには、`.claude/settings.local.json` を使ってください。Crok はこれを直接読み込みます ([Claude Code 互換](#3-claude-code-compatibility-claudesettingsjson) を参照)。
- 対話的な「常に許可」の決定は、リポジトリの外に、プロジェクトにスコープして保存されます ([対話的な承認](#interactive-approvals-and-where-they-persist) を参照)。

1 つのプロジェクトで、特定のコマンドのプロンプトを止めるには、そのプロジェクトの `.grok/config.toml` (または `.claude/settings.json`) に、絞り込んだ許可ルールを追加します:

```toml
[permission]
allow = ["Bash(cargo test *)", "Bash(npm run build)"]
```

これは、列挙したコマンドだけを承認します。対照的に、always-approve モードはすべてのツール呼び出しを承認します。

### 1. CLI フラグ

```bash
crok -p "Review the API changes" \
  --allow 'Bash(git *)' \
  --allow 'Bash(gh *)' \
  --allow 'Read' \
  --allow 'Grep' \
  --deny 'Bash(rm -rf *)'
```

`--allow RULE` と `--deny RULE` は繰り返し指定でき、常に強制されます。

ルールの構文の例:
- `Bash(git *)` — `git ` で始まるすべてのコマンド
- `Bash(npm run build)` — 正確なコマンド (またはプレフィックス)
- `Bash(git commit:*)` — `cmd:*` という接尾辞の形式で、`git commit` のプレフィックス一致と同等
- `Read(src/**)` — `src/` 配下の読み取りアクセス
- `Edit(**/*.rs)` — あらゆる Rust ファイルの編集
- `Grep` — すべての grep 操作
- `MCPTool(my-server__*)` — 特定のサーバーの MCP ツール

連結されたコマンドやワイルドカードがどのように評価されるかを含む、正確な照合の意味は、[ルール照合のリファレンス](#rule-matching-reference) を参照してください。

### 2. ネイティブの設定 (`~/.crok/config.toml` と `.grok/config.toml`)

```toml
[permission]
rules = [
  { action = "allow", tool = "bash", pattern = "git *" },
  { action = "allow", tool = "bash", pattern = "gh *" },
  { action = "allow", tool = "read" },
  { action = "allow", tool = "grep" },
  { action = "deny",  tool = "bash", pattern = "rm -rf *" },  # block a dangerous pattern
  { action = "ask",   tool = "edit" },
]
```

構造化された `tool` フィールドは、小文字の名前 `bash`、`read`、`edit`、`grep`、`mcp`、`webfetch`、`websearch` を受け付けます。これらは [ツール名](#tool-names) のツールクラスに対応します。

`deny` が常に優先されるため、これらの `allow` ルールに、`bash` のすべてを対象にする `deny` を組み合わせて「git/gh だけを許可」とすることはできません。`deny tool = "bash"` のルールは、`git` と `gh` もブロックしてしまいます。デフォルトで拒否にするには、`.claude/settings.json` の `defaultMode: "dontAsk"`、または `PreToolUse` フック (後述) を使ってください。

グローバルの `~/.crok/config.toml` と、すべてのプロジェクトの `.grok/config.toml` (リポジトリのルートから作業ディレクトリまで) のルールは、`.claude/settings.json` のルールとともに、1 つのルールセットにマージされます。

組織が展開する管理された設定も、`[permission]` ルールを提供します。システムの `/etc/grok/managed_config.toml` と、Crok が `~/.crok/managed_config.toml` に自動的に維持するユーザーレベルのコピーです。管理されたルールは、ほかの出どころのルールと同じようにマージされますが、管理された `allow` ルールに固有の 2 つの性質があります。あなた自身の `deny` と `ask` のルールは、管理された `allow` に優先します (深刻度の順序)。また、すべてを対象にする管理された `allow` は、always-approve がオフにロックされているときは無視されます。ユーザーが編集して無効にできないルールには、root が所有するシステムの `/etc/grok/requirements.toml` を使ってください。

すべての出どころの権限ルールは、セッションの開始時に 1 回だけ読み込まれます。変更は、次のセッションに適用されます。

ネイティブの `[permission]` セクションは、コンパクトな `allow` / `deny` / `ask` の文字列配列の形式も受け付けます。`--allow` / `--deny` フラグや `.claude/settings.json` と同じルールの文字列を使います:

```toml
[permission]
deny = [
  "Read(/Users/you/private/**)",
  "Edit(/Users/you/private/**)",
  "Bash(rm -rf *)",
]
allow = [
  "Bash(git *)",
  "Bash(gh *)",
]
```

`deny` は、順序や出どころにかかわらず、常に `allow` に優先します (評価は `deny` > `ask` > `allow`)。プロジェクトの外のパスの読み取りを OS レベルでもブロックするには、拒否ルールを `strict` サンドボックスプロファイルと組み合わせてください ([18-sandbox.md](18-sandbox.md) を参照)。

### 3. Claude Code 互換 (`.claude/settings.json`)

Crok は、`~/.claude/settings.json` と `~/.claude/settings.local.json`、およびプロジェクトレベルの `<project>/.claude/settings.json` と `settings.local.json` (リポジトリのルートまでさかのぼって) を読み込みます。権限ルールのネイティブな `.grok` の出どころは、上のセクションで説明した `config.toml` です。

例:

```json
{
  "permissions": {
    "defaultMode": "dontAsk",
    "allow": [
      "Read",
      "Grep",
      "Bash(git *)",
      "Bash(gh *)"
    ],
    "deny": [
      "Bash(rm -rf *)"
    ]
  }
}
```

サポートされる `defaultMode` の値には、`default`、`auto`、`acceptEdits`、`bypassPermissions`、`dontAsk`、`plan` があります。Crok は、`permissions` 配下の正規の場所から `defaultMode` を読み込みます。入れ子のキーがない場合は、トップレベルの `defaultMode` も受け付けられます。

`permissions.allow`、`permissions.deny`、`permissions.ask` のエントリは、ネイティブのルールに変換され、[ルール照合のリファレンス](#rule-matching-reference) の意味で照合されます。変換に関する注意:

- MCP ツールのルールには、`.claude/settings.json` ファイルにある `mcp__server__tool` 形式、またはネイティブの `MCPTool(server__tool)` 形式のどちらも使えます ([MCP ルール](#mcp-rules) を参照)。
- 認識されないツールを名指すルールや、`Agent(model:opus)` のようなパラメーターのルールは、読み込みを失敗させる代わりに、警告とともにスキップされます。
- `permissions.additionalDirectories` はパースされますが、サポートされていません。

既存の Claude の設定は、**Ctrl+I** (「Claude の設定をインポート」) で対話的にインポートできます。

---

## ルール照合のリファレンス

このセクションでは、ルールがどのように照合されるかを正確に定義します。

### Bash ルール

`Bash(...)` のパターンは、コマンド (`allow` ルールでは連結された各セグメント。下記の「連結されたコマンド」を参照) に、次の 2 つのいずれかの方法で一致します:

- **プレフィックス**: コマンドが、パターンのテキストで始まります。文字単位で比較されます。単語の境界の要件はないので、`Bash(git)` は `git status` だけでなく `gitleaks` にも一致します。プレフィックスを単語全体にするには、末尾にスペースとワイルドカードを付けます (`Bash(git *)`)。
- **グロブ**: パターンが、コマンド全体 (またはセグメント全体) にグロブとして一致します。`*` は任意の位置に現れ、スペースやスラッシュを含む任意の文字に一致するので、`Bash(git * main)` は `git checkout main` に一致します。`?` と `[...]` もサポートされます。

照合は大文字小文字を区別します。コマンドの先頭の空白は、照合の前に取り除かれます。`deny` と `ask` のルールでは、それ以外の生のコマンド文字列は正規化されません。セグメント単位のチェックは、さらに正規化された形式にも一致します (後述)。

Bash ルールの末尾の `:*` は、単純なプレフィックスに取り除かれます。`Bash(git commit:*)` は、プレフィックス `git commit` になります。プレフィックスには単語の境界がないので、`Bash(sed:*)` と書いた `deny` は、`sed-custom` のようなコマンドもブロックします。

**連結されたコマンド。** Crok は、各コマンドをシェルのようにパースし、`&&`、`||`、`;`、`|`、改行で分割します。ルールのアクションは、セグメントを別々に扱います:

- `deny` と `ask` のルールは、すべてのセグメントと、文字列全体に対してチェックされます。拒否されたセグメントが 1 つあれば、コマンド全体が拒否されます。
- `allow` ルールは連言です。コマンドがルールによって自動承認されるのは、**すべての**セグメントが、それぞれ独立して許可ルールに一致したときだけです。`Bash(git *)` は `git status && git diff` を承認しますが、`git status && rm -rf /` は承認しません。`rm` のセグメントはどの許可ルールにも一致しないため、コマンドはモードの通常の処理に落ちます (`default` モードではプロンプト、`auto` モードでは分類器 (それでも承認またはブロックされることがあります)、`dontAsk` では拒否)。そのため、1 つの許可ルールが、無関係なコマンドを紛れ込ませた連鎖を承認することはありえません。

> **許可ルールは、閉じた許可リストではありません。** どの許可ルールにも一致しないコマンドが、それだけで拒否されるわけではなく、モードに落ちます。`auto` モードでは、分類器が、ルールにまったく書かれていないコマンドを承認することがあります。デフォルトで拒否するポリシーには、[権限の設定](#configuring-permissions) で説明したとおり、`dontAsk` (または厳格なブロックのための always-approve と `deny` ルール) を使ってください。

単純なセグメントに分割できないコマンド (サブシェル、コマンド置換 `$(...)`、バッククォート、バックグラウンドの `&`、制御フロー) は、Bash の制限が設定されている場合、1 つの単位としてプロンプトが出ます。

ルールが照合される前に、各セグメントは正規化されます。`RUST_LOG=debug` のような先頭の環境変数の代入は取り除かれ、決まったラッパー (`timeout`、`nice`、`ionice`、`chrt`、`stdbuf`、`env`) は剥がされるので、ルールは内側のコマンドに一致します。`Bash(npm test *)` は `RUST_LOG=debug timeout 30 npm test --workers=4` を承認します。これは、`deny`、`ask`、`allow` のルール、記憶された許可、読み取り専用のコマンドの一覧に適用されます。

照合に関する、さらにいくつかの詳細:

- ルールは、`bash -c` に渡されたリテラルのスクリプトの内側にも適用されます。`allow` では、そのスクリプトの内側のすべてのコマンドが、それ自体で許可されている必要があります。
- 一覧にないラッパー (`sudo`、`xargs`、`nohup` など) は剥がされません。それらを明示的に名指すルールを書いてください。
- パーサーが、ある形式を安全に剥がせないとき (たとえば `env -S`)、コマンドは `allow` ルールに一致する代わりに、プロンプトが出ます。
- 照合では、パースされたリテラルの単語が、シェルの引用符なしで、1 つのスペースで連結されて扱われます。復元されたファイル名の変数は、書かれた綴りのまま保持されます。照合のために値が展開されることはありません。
- `allow` ルールが、引用符付きのファイル名の変数を対象にできるのは、それが `ls` または `rg` のファイルオペランドで、`--` に続く、リテラルの `/` または `./` のプレフィックスを持つ、または同じスクリプトの前のほうでリテラルのパスが代入されている場合です。`echo`、`head`、`tail` は、リテラルの引数だけで並んで現れることができ、動的なオプション、書き込み、ほかのプログラム、Read/Edit の制限では、引き続きプロンプトが出ます。変数は、引用符を含む書かれた綴りのまま保持される (`rg -n ERROR "$LOG"`) ので、`*` で一致させてください。Ask と Auto のどちらも、そのような対象となる `allow` (とスクリプト全体に対する正確な記憶された許可) を、分類器なしで尊重します。変数の引数を持つほかのスクリプトは、Auto では分類器に送られます。

### 危険なコマンド

組み込みの一覧 (`rm`、`chmod`、`chown`、`chgrp`、`chattr`、`pkill`、`kill`、`killall`、`git push`) は、セグメントが記憶されたコマンドのプレフィックスや読み取り専用コマンドの一覧でカバーされていても、プロンプトが出ます。設定の明示的な `allow` ルールは、これらを承認します。また、always-approve モードは、ほかのコマンドと同じようにこれらを自動承認します。無条件にブロックするには、`deny` ルールを使ってください。`Bash(rm *)` のようなルールを許可ルールとして追加する前に、慎重にレビューしてください。

### Read、Edit、Grep ルール

パスのパターンは、字句的な正規化 (`.`/`..` を畳み込み、相対パスはセッションの作業ディレクトリと結合) のあとの、ツールのパスに対して照合されるグロブです。`~` で始まるツールのパスは、リテラルとして照合されます。作業ディレクトリとは結合されません。ツールが `~` をホームディレクトリに展開するのは、権限チェックのあとだからです:

- `*` と `?` は `/` をまたぎません。`**` はまたぎます。`Read(src/*)` は `src/main.rs` に一致しますが、`src/nested/mod.rs` には一致しません。ツリー全体には `Read(src/**)` を使ってください。
- 単独のファイル名は、その正確な文字列だけに一致します。どの深さの `.env` にも一致させるには、`**/.env` を使います。
- アンカーのプレフィックスはありません。パターンの先頭の `//` や `~/` は、リテラルなグロブのテキストとして扱われます。代わりに、絶対パスのパターンや `**/` のパターンを書いてください。
- `.`/`..` は照合の前に畳み込まれるため、ルート指定のパターンは、トラバーサルで逃れられません。`Read(./**)` は作業ディレクトリに限定され (`src/main.rs` のような単独の相対パスは一致し、`./../../etc/passwd` は一致しません)、`Read(src/**)` は `src/` の下にとどまります。ルート指定のないパターン (`*`、または `**/*.rs` のような先頭の `**`) は、意図的に、どの深さのどこにでも一致します。
- `Read` ルールは `grep` の検索も管理します。`Grep(...)` ルールは grep だけに一致します。
- ネイティブの Read/Edit/Grep のチェックは、deny と ask について、パス内のシンボリックリンクをたどって、解決された対象で判定します。解決された対象にだけ一致する allow は、ツールの引数に対する allow を与えません。
- 解決できないパス内のシンボリックリンクは、そのツールに deny または ask のファイルルールが適用されるとき、プロンプトが出ます。

`Read` と `Edit` の deny ルールは、シェルコマンドが触れるファイルパス (たとえば、拒否されたパスに対する `cat` や `sed`) にも適用されます。`-c` 付きで `bash`、`sh`、`dash`、`zsh`、`ksh` に渡されたリテラルのインラインスクリプトも含みます。シェルレベルのチェックは、上で説明した直接の Read/Edit/Grep ツールと同じ、作業ディレクトリを意識した正規化と、deny/ask のシンボリックリンクの追跡を使います (作業ディレクトリ配下の絶対パスのオペランドは、`Read(src/**)` のようなルート指定のルールにも一致します)。すべてのプロセスを対象にする OS レベルの強制には、拒否ルールをサンドボックス ([18-sandbox.md](18-sandbox.md)) と組み合わせてください。

### MCP ルール

`MCPTool(...)` のパターンは、`server__tool` 形式の Crok のツール名全体に、グロブ対応で一致します。`MCPTool(linear__*)` は、`linear` サーバーのすべてのツールに一致します。Crok のツール名には `mcp__` プレフィックスがありません。

`.claude/settings.json` ファイルで使われる `mcp__` のルール表記も受け付けられ、同じマッチャーに書き換えられます。`mcp__linear` (`linear` サーバーのすべてのツール)、`mcp__linear__get_issue` (1 つのツール)、`mcp__linear__*` (サーバーのすべてのツール)、`mcp__*` (すべての MCP ツール) です。

### WebFetch ルール

- `WebFetch(domain:example.com)` は、そのホストとすべてのサブドメイン (`api.example.com`) に、大文字小文字を区別せず、先頭の `www.` を無視して一致します。`domain:` パターンの内部では、ワイルドカードはサポートされません。
- `domain:` プレフィックスのないパターンは、URL 全体に対するグロブになります: `WebFetch(https://api.example.com/*)`。
- ブラウザツールの `navigate` は、それが開くアドレスの Web 取得として承認されるので、同じルールと記憶されたドメインが適用されます。

### ツール名

認識されるツール名: `Bash`、`Read`、`Edit` (と `Write`)、`Grep` (と `Glob`)、`MCPTool`、`WebFetch`、`WebSearch`。単独の `*` ルールは、すべてのツールに一致します。ツール名の位置では、グロブはサポートされません。

認識されないツールを名指すルール (たとえば `Agent(model:opus)`) は、読み込みを失敗させる代わりに、警告とともにスキップされます。

### 評価の順序

すべての出どころのルールは 1 つのセットにマージされ、順序ではなく深刻度で評価されます。一致する `deny` があれば拒否、なければ一致する `ask` があればプロンプト、なければ一致する `allow` があれば承認します。どのルールにも一致しない場合、リクエストは、[ツール呼び出しが承認される流れ](#how-a-tool-call-is-authorized) で説明したとおり、組み込みの自動承認、次にプロンプトのポリシーに落ちます。

---

## 対話的な承認と、その保存先

ツール呼び出しに承認が必要なとき、権限プロンプトには次の選択肢が表示されます:

- **一度だけ許可**: この 1 回の呼び出しを承認します。
- **一度だけ拒否**: 拒否します。任意で、モデルへのメッセージを添えられます。
- **always-approve モードを有効にする**: プロンプトが出ているものだけでなく、今後のすべてのツール呼び出しを承認します。
- **このセッションでのすべての編集を許可**: ファイルの編集で表示されます。この許可はメモリ上にのみ保持され、再起動すると失われます。
- **このセッションでのブラウザ操作 / コンピュータ操作を許可**: [ブラウザとコンピュータのツール](28-browser-and-computer-use.md) で表示されます。クリック、入力、そのほかページや画面を変える操作が対象です。スクリプト (`javascript_exec`) とファイルのアップロードは、引き続き 1 件ずつ確認されます。編集の許可と同じく、メモリ上にのみ保持されます。
- **このセッションでのスマートフォン操作を許可**: [スマートフォンのツール](29-phone-use.md) で表示されます。タップ、入力、スワイプ、そのほかスマートフォンの何かを変える操作が対象です。画面を見るだけの操作では、確認されません。編集の許可と同じく、メモリ上にのみ保持されます。

### コマンドごとの「常に許可」

より絞った選択肢では、プロンプトが出ている特定のコマンド、MCP ツール、Web 取得のドメインだけが記憶されます。たとえば「`cargo test` を常に許可」です。これらの行は、デフォルトでオンです。次の設定で無効にできます:

```toml
# ~/.crok/config.toml
[ui]
remember_tool_approvals = false
```

組織は、`requirements.toml` や管理された設定の同じキーで、これらを無効にできます。ゲートが有効な (デフォルトの) とき、プロンプトには次のものが加わります:

- **`Always allow: <command>`**。コマンドのプレフィックスに対する許可を保存します。
- 対応する「常に拒否」の行。同じ方法で拒否を保存します。
- MCP ツールと Web 取得のドメインに対する、同等の「常に許可」と「常に拒否」の行。「常に拒否」の行は、常にプロンプトが出ている正確なツール (サーバー全体ではありません) または正確なドメインを記憶します。記憶された拒否は、どの許可にも優先し、拒否されたドメインは、そのサブドメインも対象にします。

記憶されるプレフィックスは、コマンドの短い形式に限られます。読み取り専用のコマンドは、一覧にあるプレフィックスだけ (たとえば、引数リスト全体ではなく `git status`) を保存し、そのほかのコマンドは、先頭の短いプレフィックスを保存します。確定する前に、プロンプトに、何が記憶されるかが正確に表示されます。

[危険なコマンドの一覧](#dangerous-commands) にあるコマンド (たとえば `git push` と `rm`) は、記憶された*プレフィックス*を決して尊重しません。コマンド全体に対する正確な許可だけが有効なので、その「常に許可」の行は、デフォルトでコマンド全体になります。これを承認しても、その正確な呼び出しのプロンプトが止まるだけで、引数が異なれば再びプロンプトが出ます。記憶できる許可では、スクリプトが再びプロンプトを出すのを止められない場合 -- `env` のプレフィックスの後ろにある危険なコマンドや、ほかのステップがまだ承認を必要とする連鎖など -- は、機能しないルールを保存する代わりに、「常に許可」の行そのものが提示されません。

### 保存はプロジェクトごと

対話的な許可は、ホームディレクトリの下の Crok 自身の状態ディレクトリに、Crok を起動した git リポジトリ (そのリポジトリのルート) にスコープして保存されます。そのため、リポジトリのルートで承認した許可は、同じリポジトリのサブディレクトリから開始したセッションにも適用されます。git リポジトリの外では、許可は起動したディレクトリにスコープされ、各 git ワークツリーは、それぞれ自分の許可を保持します。あるプロジェクトでした許可が、別のプロジェクトに適用されることはなく、許可はリポジトリに書き込まれず、手で編集する想定でもありません。

プロジェクトの許可を確認またはリセットするには、Crok のホーム (ホームディレクトリの下の `.grok` ディレクトリ、または `$CROK_HOME`) の `sessions` サブディレクトリを開きます。そこにある各プロジェクトのディレクトリ (URL エンコードされたスコープのルート) には、記憶されたコマンドのプレフィックス、グロブ、MCP のツール/サーバー、Web 取得のドメイン、「常に拒否」のエントリを一覧にした `permission.toml` (とクライアントごとの `permission_<client>.toml` の亜種) があります。ファイルを削除すると、そのプロジェクトの許可がリセットされ、次に一致するツール呼び出しで、再びプロンプトが出ます。これは読み取り専用の状態として扱ってください。ルールを*追加*するには、宣言的な `[permission]` の設定を使ってください。

対話的な許可は、個人の、マシンごとの状態です。コードレビューで確認でき、チームメイトと共有できる許可リストには、代わりにプロジェクトの `.grok/config.toml` の宣言的なルールを使ってください。

---

## フックで Bash を特定のコマンドに制限する

`PreToolUse` フックは、`Bash` ツールに対する許可リストを、すべての権限モードで適用できます。フックは権限システムより先に評価されます。フックの deny は呼び出しを止め、フックの allow は通常の権限チェックに落ちます (そのため、あなたの `deny` ルールは引き続き適用されます)。

> **注:** フックはフェイルオープンです。フックのスクリプトがクラッシュしたり、タイムアウトしたり、見つからなかったりすると、フックが許可したかのようにツール呼び出しが進み、失敗は UI に報告されます。セキュリティの境界として使うフックは、自分でエラーを処理し、下の例のように、連結されたコマンドも考慮する必要があります。[10-hooks.md](10-hooks.md) を参照してください。

### 例: `git` と `gh` だけを許可する

**`~/.crok/hooks/git-gh-only.json`**

```json
{
  "hooks": {
    "PreToolUse": [
      {
        "matcher": "Bash",
        "hooks": [
          {
            "type": "command",
            "command": "git-gh-only.sh",
            "timeout": 5
          }
        ]
      }
    ]
  }
}
```

**`~/.crok/hooks/git-gh-only.sh`**

```bash
#!/bin/sh
# Allow only git and gh commands, including within chained commands.

set -eu

deny() {
  echo '{"decision": "deny", "reason": "'"$1"'"}'
  exit 2
}

INPUT=$(cat)
CMD=$(echo "$INPUT" | jq -r '.toolInput.command // empty')

[ -n "$CMD" ] || deny "Empty command is not allowed"

# Normalize '&&' and '||' to ';' so chains can be checked segment by
# segment, then reject constructs this script cannot inspect.
CMD=$(echo "$CMD" | sed 's/&&/;/g; s/||/;/g')
case "$CMD" in
  *'$('*|*'`'*|*'&'*|*'>'*|*'<'*) deny "Substitution, background, and redirection are not permitted" ;;
esac

# Split on the separators and require every segment to start with git or gh.
echo "$CMD" | tr ';|' '\n\n' | while IFS= read -r SEGMENT; do
  SEGMENT=$(echo "$SEGMENT" | sed 's/^[[:space:]]*//')
  [ -n "$SEGMENT" ] || continue
  case "$SEGMENT" in
    git\ *|git|gh\ *|gh) ;;
    *) deny "Only git and gh commands are permitted. Blocked segment: $SEGMENT" ;;
  esac
done
```

```bash
chmod +x ~/.crok/hooks/git-gh-only.sh
```

このフックは、連結された各セグメントが `git` または `gh` で始まらない限り、すべての `Bash` コマンドを拒否します。また、コマンド置換、バックグラウンド実行、リダイレクトは、何を実行するかを検証できないため、一律に拒否します。すべての権限モードで動作します。

フックのインストール、JSON 形式、プロジェクトのフックの信頼モデル、そのほかのイベントについては、[10-hooks.md](10-hooks.md) を参照してください。補完的な「危険なパターンをブロックする」例も載っています。

---

## 設定の例

### git と gh だけのヘッドレス (CI と自動化)

```bash
crok -p "Implement the feature using only git and GitHub CLI" \
  --allow 'Read' \
  --allow 'Grep' \
  --allow 'Bash(git *)' \
  --allow 'Bash(gh *)'
```

上の `git-gh-only` フックをインストールすると、ほかのすべての `Bash` コマンドが拒否されます。すべてのツールをデフォルトで拒否するには、`.claude/settings.json` に `{"permissions": {"defaultMode": "dontAsk"}}` も設定してください。

### 読み取り専用のコードレビュアー

```toml
# .grok/config.toml
[permission]
rules = [
  { action = "allow", tool = "read" },
  { action = "allow", tool = "grep" },
  { action = "deny",  tool = "edit" },
  { action = "deny",  tool = "bash" },
]
```

### 対話的な開発

`default` モードに、もっともよく実行するコマンド (`git`、`cargo test`、`rg` など) に絞った `Bash(...)` の許可ルールを組み合わせて使います。

---

## サンドボックスとの組み合わせ

権限は、モデルが要求することを許される内容を制御します。OS レベルのサンドボックス ([18-sandbox.md](18-sandbox.md) を参照) は、コマンドが承認されたあとでも、プロセスができることを制御します。

信頼できないコードに推奨される組み合わせ:

1. `dontAsk` に絞った許可ルールを加えたもの、または制限的なフック
2. `--sandbox strict` またはカスタムプロファイル
3. プロジェクトの信頼と、あらゆる `SessionStart` フックのレビュー

---

## TUI で権限を管理する

- 権限の決定は、トランスクリプトに表示されます。
- `/always-approve` コマンドは、always-approve モードを切り替えます。ほかのモードは `defaultMode` で設定します ([モードの設定方法](#how-to-set-the-mode) を参照)。
- 権限プロンプトには、現在のプロジェクトにのみ保持される、コマンドごとの「常に許可」の選択肢があります (デフォルトでオン。`[ui] remember_tool_approvals = false` で無効にできます)。[対話的な承認](#interactive-approvals-and-where-they-persist) を参照してください。
- フックとプラグインを管理するには、`/hooks` または `/plugins` を実行します (ほとんどのターミナルでは、**Ctrl+L** でも Extensions モーダルが開きます。VS Code、Cursor、Windsurf、Zed では、`Ctrl+L` はターン中の割り込みです)。[10-hooks.md](10-hooks.md) を参照してください。

---

## ベストプラクティス

1. **絞ったパターンを選ぶ。** `Bash(git *)` は、単独の `Bash` の許可ルールより、与えるアクセスが少なくなります。
2. **層を組み合わせる。** `dontAsk`、絞った許可ルール、制限的なフック、サンドボックスは、それぞれ独立して制限します。
3. **なじみのない出どころのプロジェクト設定をレビューする。** フォルダー信頼は、`.grok/config.toml` と `.claude/settings.json` のプロジェクトの権限ルールと、プロジェクトの指示とスキルの起動時の読み込みをゲートします。これらの出どころを使うヘッドレスの起動には、`--trust` または以前の許可が必要です。なじみのないチェックアウトを信頼する前に、それらとプロジェクトのフックをレビューしてください ([10-hooks.md](10-hooks.md) を参照)。
4. **ポリシーを試す。** `defaultMode: "dontAsk"` を設定した状態 (または `PreToolUse` フックをインストールした状態) で、代表的なコマンドを実行し、何がブロックされるかを確認してください。
5. **読み取り専用コマンドの一覧は、セキュリティの境界ではなく、利便性として扱う。**

---

## 関連項目

- [フック](10-hooks.md) — PreToolUse などのライフサイクルスクリプト
- [ヘッドレスモード](14-headless-mode.md) — ワンショットの CLI と自動化のフラグ
- [エージェントモード](15-agent-mode.md) — ACP、stdio、エージェントサーバー
- [サンドボックス](18-sandbox.md) — OS レベルの分離プロファイル
- [設定](05-configuration.md) — ネイティブの `config.toml` の構造
- [ブラウザとコンピュータ操作](28-browser-and-computer-use.md) — ブラウザとコンピュータのツールが、操作の前に確認する内容
- [スマートフォン操作](29-phone-use.md) — スマートフォンのツールが、操作の前に確認する内容
