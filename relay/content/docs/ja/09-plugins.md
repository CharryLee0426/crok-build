# プラグイン

プラグインは、スキル、スラッシュコマンド、エージェント、フック、MCP サーバーを、インストール可能な 1 つの単位にまとめたものです。プラグインはマーケットプレイスから入手し、必要なものをインストールすると、Crok がそれらが追加するものを読み込みます。自分でプラグインを作って共有するには、[自分のマーケットプレイスを作成する](#create-your-own-marketplace)を参照してください。

---

## マーケットプレイスの仕組み

マーケットプレイスは、誰かが公開して共有したプラグインのカタログです。アプリストアを追加するのと同じように、2 つのステップで使います。マーケットプレイスを追加すると、そのプラグインを閲覧できるようになり、そのあと、どれをインストールするかを選びます。

1. **マーケットプレイスを追加**して、Crok が提供内容を表示できるようにします。この時点では、何もインストールされません。
2. **必要なプラグインをインストール**します。1 つずつ行います。

プラグインは、インストールして有効にするまでオフのままで、プラグインのフックと MCP サーバーは、[信頼](#trust-and-security)するまで無効のままです。

---

## マーケットプレイスを追加する

マーケットプレイスのソースは、GitHub リポジトリ、任意のホストの git URL、またはローカルフォルダーです。コマンドラインから追加します。

```bash
crok plugin marketplace add my-org/team-plugins                  # GitHub shorthand (owner/repo)
crok plugin marketplace add https://gitlab.com/acme/plugins.git  # any git host, include https:// and .git
crok plugin marketplace add ./my-marketplace                     # a local folder
```

ソースの一覧表示、更新、削除は、`crok plugin marketplace list`、`crok plugin marketplace update [<name>]`、`crok plugin marketplace remove <url>` で行います。

設定でソースを宣言して、常に存在するようにすることもできます。

### config.toml で

各ソースには `name` と、`git` URL（任意で `branch`）またはローカルの `path` のどちらかが必要です。

```toml
[[marketplace.sources]]
name = "My Team Plugins"
git = "https://github.com/my-org/plugins.git"

[[marketplace.sources]]
name = "Local Dev"
path = "~/dev/my-plugins"
```

### settings.json で

ソースは、名前をキーにして `extraKnownMarketplaces` の下に追加します。各エントリの `source` は、`git`（`url` 付き）、`github`（`repo` 付き）、`local`（`path` 付き）のいずれかです。

```json
{
  "extraKnownMarketplaces": {
    "my-marketplace": {
      "source": { "source": "git", "url": "git@github.com:my-org/plugins.git" }
    }
  }
}
```

このファイルは、`~/.crok/settings.json` または `~/.claude/settings.json` に置きます。

---

## プラグインをインストールして使う

マーケットプレイスを追加したら、名前を指定してプラグインをインストールします。リポジトリやローカルのパスから直接インストールすることもできます。

```bash
crok plugin install deploy-tools --trust
```

インストールするソースには、いくつかの形式を指定できます。

- `owner/repo`（GitHub の省略形）、`owner/repo@v1.0`（ref）、`owner/repo@<commit-sha>`（正確なコミット。取得後に検証されます）、または `owner/repo#subdir`
- 完全な git URL（`https://github.com/user/repo.git`）または SSH（`git@github.com:user/repo.git`）
- ローカルのパス（`./local-dir` または `/absolute/path`）

`--trust` を付けずに `crok plugin install <source>` を実行すると、Crok はソースを表示し、インストールするとプラグインのフック、MCP サーバー、スキルが有効になることを警告して、そこで止まります。続行するには `--trust` を付けてください。信頼できるソースのプラグインだけをインストールしてください（[信頼とセキュリティ](#trust-and-security)を参照）。

プラグインのスキルは、スラッシュメニューに表示されます。スキル名が曖昧な場合、Crok はプラグイン名を前に付けた修飾形式（たとえば `/deploy-tools:release`）を表示します。新しくインストールしたプラグインを反映するには、プラグインタブで `r` を押すか、新しいセッションを開始してください。

---

## プラグインを管理する

### コマンドラインから

```bash
crok plugin list [--json] [--available]   # installed plugins (--available requires --json)
crok plugin uninstall <name> [--confirm] [--keep-data]   # aliases: rm, remove
crok plugin update [<name>]               # omit the name to update every plugin
crok plugin enable <name>
crok plugin disable <name>
crok plugin details <name>                # show the plugin's component inventory
```

### ターミナル UI で

プラグインのモーダルは、`Ctrl+L`（VS Code 系以外）または `/plugins`（どのターミナルでも使え、VS Code 系では必須）で開きます。**フック**、**プラグイン**、**マーケットプレイス**、**スキル**、**ワークフロー**、**MCP サーバー**の 6 つのタブがあり、`Tab` / `Shift+Tab` で切り替えます。`/hooks`、`/marketplace`、`/skills`、`/workflows`、`/mcps` のコマンドは、対応するタブでモーダルを開きます。

**プラグイン**タブで `Enter` を押すとプラグインが展開され、名前、バージョン、スコープ（`cli`、`project`、`user`、`custom path`、またはマーケットプレイスのソース名）、スキル、エージェント、フック、MCP サーバー（プラグインが信頼されていない場合は `blocked` と表示）、説明、パスが表示されます。そこで、次の操作ができます。

| キー | 操作 |
|-----|--------|
| `r` | すべてのプラグインを再読み込みします |
| `a` | `owner/repo`、URL、またはローカルのパスからプラグインを追加します |
| `Space` | 選択したプラグインを有効または無効にします |
| `x` | 選択したプラグインをアンインストールします |
| `f` | 状態（すべて、有効、無効）で絞り込みます |
| `/` | 名前で検索します |

**マーケットプレイス**タブでは、ソースからプラグインを閲覧してインストールできます。

| キー | 操作 |
|-----|--------|
| `i` | 選択したプラグインをインストールします |
| `d` | 選択したプラグインをアンインストールします |
| `a` | マーケットプレイスのソースを追加します |
| `x` | 選択したソースとそのプラグインを削除します |
| `r` | ソースを更新します |
| `u` | 選択したプラグインを更新します |

マーケットプレイスタブのコンポーネントの概要は、[`plugin-index.json`](#add-a-catalog-optional) カタログを公開しているマーケットプレイスでだけ表示されます。破壊的な操作では確認が求められます。確認するには小文字の `y` を、キャンセルするにはそれ以外のキー（`Esc` を含む）を押してください。

**ワークフロー**タブ（`/workflows` で直接開くか、上記のコマンドから `Tab` で移動します）では、Crok が見つけた保存済みのワークフローを閲覧できます。組み込み、プロジェクトの `.grok/workflows/`、ユーザーの `~/.crok/workflows/` が対象です。各行にはワークフローの名前、ソース、説明が表示されます。`Enter` でパスと使いどころのメモを展開し、`r` で一覧を再読み込みし、`/` で検索します。行は閲覧専用です。実行するには、`/workflow <name>` またはそのワークフロー専用のスラッシュコマンドを使います。

### 設定でプラグインをオンまたはオフにする

`~/.crok/config.toml` に次のように設定します。

```toml
[plugins]
paths = ["~/my-plugins/custom-tools"]        # extra plugin directories
disabled = ["user/a1b2c3d4/noisy-plugin"]    # names or IDs to skip
enabled = ["project/9f8e7d6c/team-tools"]    # names or IDs to force on
```

プラグインはデフォルトでオフです。オンにするには `enabled` に、見つけても読み込まないようにするには `disabled` に、それぞれ記載します。各エントリは、（`crok plugin list` に表示される）プラグイン名そのもの、または完全な ID（`<scope>/<hash>/<name>`）です。

プラグインとフックのインターフェースを完全に非表示にするには、`~/.crok/pager.toml` で `disable_plugins = true` を設定します。

---

## 信頼とセキュリティ

プラグインはあなたの権限で実行されるため、インストールするほかのソフトウェアと同じように扱ってください。信頼できるソースのマーケットプレイスを追加し、信頼できるソースのプラグインだけをインストールしてください。

有効なプラグインのスキル、コマンド、フック、MCP サーバー、LSP サーバーを読み込むには、信頼が必要です。信頼されていないプラグインのエージェントは、フロントマターだけの状態で一覧に残ります。Crok は `~/.crok/plugins/` のプラグインを自動的に信頼しますが、`.grok/plugins/` のプロジェクトのプラグインには信頼が必要です。信頼を与えるには、`--trust` を付けてインストールします。

```bash
crok plugin install <source> --trust
```

信頼されたプラグインの `.mcp.json` のサーバーは、ほかの MCP 設定と同じようにセッションにアタッチされ、子エージェントがそれらを継承します。プラグインのエージェント（`plugin-name:agent-name`）は、`~/.crok/agents/` のユーザーのエージェントと同じように、デフォルトで親セッションの MCP サーバーを使います。これを制限するには、`mcpInheritance` フロントマターを使います（[サブエージェント](16-subagents.md#mcp-inheritance)を参照）。安全のため、プラグインのエージェントのフロントマターでは、`mcpServers` やフックを宣言したり、`permissionMode: bypassPermissions` を設定したりできません。

---

## 自分のマーケットプレイスを作成する

マーケットプレイスは、一連のプラグインを一覧にした git リポジトリ（またはローカルフォルダー）です。マーケットプレイスの追加は、アプリストアの追加に似ています。ほかの人があなたのプラグインを閲覧し、どれをインストールするかを選べます。自分のマーケットプレイスを公開することで、チームや組織が、スキル、コマンド、エージェント、フック、MCP サーバーを 1 か所から共有できます。

必要なものは 3 つです。git リポジトリ、プラグインごとに 1 つのフォルダー、それらを一覧にする 1 つのインデックスファイルです。

### リポジトリをセットアップする

1. **git リポジトリを作成します。** プライベートリポジトリでも構いません。アクセスには、各自の git の認証情報が使われます。
2. **各プラグインをフォルダーとして追加します。** プラグインのフォルダーには、`skills/`、`commands/`、`agents/`、`hooks/hooks.json`、`.mcp.json`、任意の `plugin.json` マニフェストのいずれかを置きます（[プラグインの内容](#what-a-plugin-contains)を参照）。
3. **`.grok-plugin/marketplace.json` にプラグインを一覧にします。** これが Crok が読み取るインデックスです。
4. **リポジトリをプッシュします。**

典型的なレイアウトは次のとおりです。

```
my-org-plugins/
  .grok-plugin/
    marketplace.json      # the index Crok reads (required)
    plugin-index.json     # optional catalog for richer browsing
  plugins/
    gdrive/
      plugin.json         # optional manifest
      skills/gdrive/SKILL.md
      .mcp.json           # MCP servers this plugin adds
```

Crok は、`.grok-plugin/marketplace.json` からインデックスを読み取ります。`.grok-plugin/plugin.json` と、`.claude-plugin/` の同等のファイルも受け付けます。

### インデックスを書く

`marketplace.json` には、マーケットプレイスの名前と、各プラグインを記載します。

```json
{
  "name": "My Org Plugins",
  "description": "Internal skills and tools",
  "owner": { "name": "Platform Team", "email": "platform@example.com" },
  "plugins": [
    {
      "name": "gdrive",
      "description": "Search and edit Google Drive, Docs, Sheets, and Slides",
      "category": "productivity",
      "source": { "type": "local", "path": "./plugins/gdrive" }
    }
  ]
}
```

各プラグインの `source` は、ファイルの場所を次の 2 通りのいずれかで指します。

- **このリポジトリ内**: `{ "type": "local", "path": "./plugins/gdrive" }`。単純な文字列 `"./plugins/gdrive"` でも動作します。
- **別のリポジトリ内**: `{ "source": "url", "url": "https://github.com/my-org/gdrive.git", "sha": "<full commit sha>" }`。インストールを再現可能にするため、`sha` を固定してください（[固定されたバージョンを必須にする](#require-pinned-versions)場合は必須です）。

プラグインごとの任意のフィールドは、`version`、`author`、`homepage`、`tags`、`keywords` です。

### カタログを追加する（任意）

`plugin-index.json` カタログを使うと、マーケットプレイスのブラウザーは、誰かがインストールする前に、各プラグインのスキル、コマンド、フック、エージェントを表示できます。これは表示専用で、なくてもインストールは動作し、チームは通常、CI で生成します。

```json
{
  "version": 1,
  "plugins": {
    "gdrive": {
      "components": {
        "skills": [{ "name": "gdrive", "description": "Google Drive access" }]
      }
    }
  }
}
```

### 検証して共有する

公開する前に、`crok plugin validate [<path>]` でプラグインを検証し、`crok plugin tag [<path>] [--push]` でマニフェストのバージョンからリリースにタグを付けます。そのあと、リポジトリを案内してください。各自は 1 回だけ追加して、必要なプラグインをインストールします。

```bash
crok plugin marketplace add my-org/my-org-plugins   # GitHub shorthand, a git URL, or a local path
crok plugin install gdrive --trust
```

1 人ずつではなく、全員に自動的にインストールするには、[組織全体に配布する](#distribute-across-an-organization)を参照してください。

---

## 組織全体に配布する

管理者は、crok の TOML レイヤーと、任意の Claude ポリシーファイルを通じて、プラグイン、マーケットプレイス、MCP サーバーを制御します。

- **`managed_config.toml` / `requirements.toml`**（および macOS の MDM）は、**ネイティブ**のポリシーです。ユーザー自身の設定やプラグインで定義されたものを含め、すべてのサーバーとマーケットプレイスに crok が強制すべき許可リスト、拒否リスト、固定は、ここに置きます。`requirements.toml` / MDM は改ざん耐性のある階層で、ユーザーが書き込める `~/.crok` のコピーは、自分で課す制限にすぎません。
- **Claude の `managed-settings.json`** は**助言的**です。MCP とマーケットプレイスに関するその制限が拘束するのは、**外来の**対象だけです。プロジェクトのファイル（`.grok/config.toml`、`.mcp.json`）、インポートされた Claude の設定、CLI の上書き、クライアントが注入するサーバーが該当します。grok ネイティブの対象（ユーザー/システムの `config.toml`、プラグインが提供する定義、管理者による固定）を拘束することはありません。マーケットプレイスの**追加**や新しいソースのインストールは、常に外来として扱われるため、助言的な厳格リストでも、一覧にないソースでの `marketplace add` / `plugin install` は拒否されます。

レイヤーは**最も厳しいものが優先**で組み合わされます。拒否が 1 つでもあればそれが優先され、制限されたすべてのソースが許可している必要があり、真偽値の固定は厳しくする方向にしか働きません（`false` は維持され、後からの `true` で固定を外すことはできません）。TOML では、Claude のキャメルケースのキーと、crok のスネークケースのキーのどちらも受け付けます。

`crok inspect`（および `crok inspect --json`）は、読み込まれた MCP/マーケットプレイスの一覧、`allowManagedMcpServersOnly` が `off` / `advisory` / `enforced` のどれか、追加のマーケットプレイスの固定、厳しくする方向にだけ働く固定を、**ポリシーにより強制**の下に表示します。

### マーケットプレイスを全員に展開する

`managed_config.toml` で、ソースを追加し、使用するプラグインをオンにします。

```toml
[[marketplace.sources]]
name = "My Org Plugins"
git = "https://github.com/my-org/my-org-plugins.git"

# Plugins stay off until enabled. List plugin names (from `crok plugin list`)
# or full IDs (`<scope>/<hash>/<name>`).
[plugins]
enabled = ["gdrive"]
```

各自の操作が不要な、手間のかからないインストールにするには、プラグインのファイルを、Crok が自動的に見つけて信頼する場所にも置きます。`~/.crok/plugins/`、またはデバイス管理ツールが管理し、`[plugins].paths` で指すディレクトリです。そのうえで、`[plugins].enabled` で有効にします。

管理対象のワークスペースは、プラグインを使わずに、スキルをユーザーに直接同期することもできます。同期されたスキルは `server` スコープで表示され、ワークスペースによって管理されます。ユーザー自身の同名のスキルは、同期されたスキルよりも優先されます。[スキル](08-skills.md)を参照してください。

### 追加できるマーケットプレイスを制限する

ユーザーが追加できる git ソースだけを一覧にします。それ以外の git URL は拒否されます。有効なエントリは、`{ "source": "git", "url": "…" }` と `{ "source": "github", "repo": "owner/repo" }` です（後者は `https://github.com/owner/repo.git` に正規化されます）。任意の `ref` / `branch` は、追加の固定に保存されますが、許可リストの識別には含まれません。厳格リストの `local` エントリは、警告とともに破棄され、何も許可しません。

制限をかけるのは、キーが**存在する**ことです。空のリスト（`strict_known_marketplaces = []`）、すべてのエントリがサポートされていないリスト、または型が誤ったキーは、完全なロックダウンとなり、修正されるまですべての追加とインストールを拒否します。マーケットプレイスを制限しない場合は、キーを書かないでください。

拘束力のある厳格リストがある状態で**ローカルパス**を追加することは拒否されます（パスは git URL の許可リストには一致しません。フェイルクローズです）。ただし、**管理者**の `extraKnownMarketplaces` による固定がそのパスを正確に指定している場合は除きます。ユーザーが書き込める `~/.crok` レイヤーの固定では、その例外を設けることはできません。リストに適合しない既存の git ソースは、読み込み時に破棄されます（`Marketplace source blocked by allowlist`）。

```toml
# /etc/grok/requirements.toml  (native: binds every marketplace)
[[strict_known_marketplaces]]
source = "git"
url = "git@github.enterprise.example:ACME/my-org-plugins.git"

[[strict_known_marketplaces]]
source = "github"
repo = "ACME/more-plugins"
```

同じリストは、Claude の `managed-settings.json` でも動作します（設定済みの crok ネイティブのソースに対しては助言的です）。URL の比較では、大文字と小文字の区別が**スキームとホストだけ**で無視され、末尾の `.git` がちょうど 1 つだけ取り除かれます（`repo.git.git` は別のリポジトリです）。読み込まれた許可リストを確認するには、`crok inspect` を使います。

ポリシーから追加のソースを提供するには、`extraKnownMarketplaces` / `extra_known_marketplaces` を使います。ある名前は、最初に固定したレイヤーが取得します。その名前をすでに別の URL で保持している設定済みのソースは、上書きされません（ログに記録されます）。追加の固定に `autoUpdate = false` を指定すると、**グローバルな**セッション開始時のプラグイン自動更新がオフになります（crok には、マーケットプレイスごとの同等の機能はありません）。

```toml
[extra_known_marketplaces.acme]
source = { source = "git", url = "https://github.com/ACME/my-org-plugins.git", ref = "main" }
```

### 実行できる MCP サーバーを制限する

Crok は、すべてのネイティブ TOML ポリシーレイヤーと、Claude の `managed-settings.json`（助言的。上記参照）から、MCP の許可/拒否リストを強制します。`crok inspect` は、統合されたリストを表示します。

許可または拒否の各エントリは、次のいずれかです。

| フィールド | 一致するもの |
| --- | --- |
| `serverUrl` / `server_url` | HTTP/SSE サーバーの URL。ホストとパスは、両方のリストで Claude の `serverUrl` のルールに従います。`*` のワイルドカードは、ホストとパスにそれぞれ別々に一致します（`https://*.example.com/*` は、別のホストの紛らわしいパスには一致できません）。パスのないパターン（`https://mcp.example.com`、または末尾が単なる `/` のもの）は、そのホストのすべてのパスに一致します。パスのあるパターンは、そのパスだけに一致するため、許可の範囲を絞るには `/mcp/*` を使います。**許可エントリ**は、スキームとポートについて Claude より厳格です。スキームはリテラルか、単独の `*` です（`*` は、サポートされるリモートのスキーム、つまり http と https だけに一致し、それ以外には一致しません）。スキームのない `*.example.com/*` や、Claude の `http*://` のような部分的なスキームのグロブは、決して一致せず、起動時に警告がログに記録されます。ポートはリテラルのままです（https での明示的な `:443` とポートなしは、同じ対象です）。Claude の `http://localhost:*/*` のようなグロブのポートは、決して一致せず、起動時に警告がログに記録されます。ポートはそれぞれ一覧にしてください。**拒否エントリ**は、すべてのスキームとポートにわたって、ホストとパスで一致します。`mcp.untrusted.example/*` と `http://mcp.untrusted.example:*/*` はどちらも、そのホストを、どのスキームとポートでもブロックし、警告は出ません。 |
| `command` | stdio の実行ファイル名。設定されたコマンドとの完全一致です（argv の残りは対象外）。 |
| `serverCommand` / `server_command` | stdio の argv。`[command, args…]` との完全一致です。部分的な配列（文字列でない、または空）は、誤ったコマンドに一致してしまうため、許可リストでは何も許可せず、拒否リストではそのソースをロックダウンします（下記参照）。 |
| `serverName` / `server_name` | あらゆるトランスポートでの設定上の名前。スペースが `_` になった後で、大文字と小文字を区別せずに比較されます。実行時の名前の `grok_com_` プレフィックスは取り除かれます。 |

**拒否が優先されます。** `deniedMcpServers` に一致するサーバーは、`allowedMcpServers` にも一致していても、ブロックされます。`allowedMcpServers` がある場合、一覧にないサーバーはすべてブロックされます。存在するが空のリスト（`allowed_mcp_servers = []`）は、そのファイルが拘束するすべてのサーバーをブロックするため、ひな形としてそのまま配布しないでください。拒否のみのファイルは、一覧にあるサーバーをブロックし、それ以外には影響しません（空の拒否リストは無害です）。複数のレイヤーにまたがる場合、サーバーは、制限されている**すべての**ソースを通過する必要があります。

**誤った設定は、フェイルオープンではなく、ロックダウンになります。** 型が誤ったポリシーのキー（リストであるべき場所のテーブルや文字列）、異なる値で両方の表記で書かれたキー、すべてのエントリがサポートされていない許可リスト、または強制できない拒否エントリ（不明なフィールド、部分的な `serverCommand`、決して一致しない `serverUrl`）があると、そのファイルの MCP ポリシーがロックダウンされます。そのファイルが拘束するすべてのサーバーが、ファイルが修正されるまで、`locked down by policy (<file>)` という理由でブロックされます。起動時のログには、ファイルと問題のあるキーが示されます。使えない**許可**エントリは、何も許可しないだけです。

`allowManagedMcpServersOnly = true`（または `allow_managed_mcp_servers_only`）はロックダウンです。許可リストが空であっても、許可エントリへの肯定的な一致が必要です。ネイティブの TOML は inspect で `enforced` と表示され、Claude のみの場合は `advisory` と表示されます（grok ネイティブのサーバーは対象外）。

`enableAllProjectMcpServers = false` は、サーバーが許可エントリにも一致しない限り、プロジェクトスコープの MCP を除外します。

```toml
# /etc/grok/requirements.toml
allow_managed_mcp_servers_only = true
enable_all_project_mcp_servers = false

[[allowed_mcp_servers]]
server_url = "https://*.example.com/*"

[[allowed_mcp_servers]]
command = "npx"

[[allowed_mcp_servers]]
server_command = ["npx", "@corp/mcp"]

[[allowed_mcp_servers]]
server_name = "linear"

[[denied_mcp_servers]]
command = "node"

[[denied_mcp_servers]]
server_url = "https://mcp.untrusted.example/*"
```

リストは、Crok がユーザー、プロジェクト、プラグイン、インポートされた MCP 設定を統合した後に適用されます。ブロックされたサーバーはセッションから除外され（`MCP server blocked by managed settings policy` としてログに記録）、理由として、`deniedMcpServers` への一致、`allowedMcpServers` にない、ポリシーによるロックダウン、またはプロジェクト MCP の固定のいずれかと、ポリシーファイルのパスが示されます（inspect/JSON/ログには完全なパスが残り、ユーザー向けの拒否メッセージにはファイル名が表示されます）。

デプロイから、MCP サーバーをユーザーに直接送ることもできます。ネイティブの許可リストは、管理対象か個人かを問わず、あらゆる設定が実行を許されるものを、引き続き制限します。

### セッション開始時のプラグイン自動更新をオフにする

`plugin_auto_update = false` / `pluginAutoUpdate = false` は、厳しくする方向にしか働きません。このグローバルな固定は Crok 独自のキーで、Claude には対応するものがありません。固定すると、セッションの開始時にマーケットプレイスのスキャンも、プラグインごとの更新の展開も行われません（トーストも表示されません）。手動の `crok plugin update` は、引き続き動作します。Claude のマーケットプレイスごとの `extraKnownMarketplaces.<name>.autoUpdate: false` も、同じグローバルなスイッチを固定します。

### 固定されたバージョンを必須にする

完全なコミット sha に固定されていない、リモートのプラグインのインストールと更新を、すべて拒否します。

```toml
[marketplace]
require_sha = true
```

`CROK_MARKETPLACE_REQUIRE_SHA=1` を設定することもできます。どちらもポリシーを厳しくするだけで、オフに戻すことはできません。マーケットプレイスの `plugin-index.json` に `sha` の値を公開しておくと、そこからのインストールがこのルールを満たします。マーケットプレイスのリポジトリ内に直接組み込まれたプラグインは、そのリポジトリのチェックアウトからコピーされるため、同じように、`plugin-index.json` の `sha` の値で固定してください。

### プラグイン UI をオフにする

プラグインとフックのインターフェースを非表示にするには、`pager.toml` に次のように設定します。

```toml
disable_plugins = true
```

### これがカバーしないもの

マーケットプレイスが配布するのは、Crok のコンテンツ（スキル、コマンド、エージェント、フック、MCP サーバーの設定）です。マシンにプログラムをインストールするものではありません。ヘルパーのバイナリ（たとえば、独自のサインインツール）を実行するスキルや MCP サーバーには、そのバイナリを別途、デプロイに同梱するか、デバイス管理ツールで配布する必要があります。

---

## トラブルシューティング

**インストールしたプラグインが表示されない。** プラグインは、有効にするまでオフです。`crok plugin list` を確認し、プラグインの名前または ID を `[plugins].enabled` に追加するか、プラグインタブでそのプラグインに対して `Space` を押してください。プラグインタブで `r` を押して再読み込みするか、新しいセッションを開始してください。

**プラグインのスキル、フック、MCP サーバーが読み込まれない。** プラグインが信頼されるまで、それらは無効のままです。`--trust` を付けて再インストールするか、プラグインを `~/.crok/plugins/`（自動的に信頼されます）に置いてください。[信頼とセキュリティ](#trust-and-security)を参照してください。

**マーケットプレイスのスキルまたは MCP サーバーが見つからない。** `crok plugin marketplace update` でソースを更新し、プラグインがインストールされて有効になっていることを確認し、組織がソースを制限している場合は、そのマーケットプレイスが引き続き許可されているかを確認してください（[組織全体に配布する](#distribute-across-an-organization)を参照）。一部の MCP サーバーは、サインインが必要で、認証するまで表示されません。

**MCP サーバーが設定されているのに起動しない。** 組織のポリシーによってブロックされている可能性があります。`crok inspect` には、`allowedMcpServers` / `deniedMcpServers`、`mcpManagedServersOnly`、ロックダウンされたポリシーファイル、各サーバーのソースが表示されます。拒否への一致、サーバーを許可しない許可リスト / ロックダウン、ロックダウンされたポリシーファイル、またはプロジェクトスコープのサーバーでの `enableAllProjectMcpServers = false` は、いずれも起動前にそのサーバーを除外します。[実行できる MCP サーバーを制限する](#restrict-which-mcp-servers-can-run)を参照してください。

**マーケットプレイスの追加が拒否される。** `strictKnownMarketplaces` リストが有効です。追加できるのは、一覧にある git / GitHub の URL だけです。ローカルパスの追加は、管理者の `extraKnownMarketplaces` による固定がそのパスを正確に指定していない限り、拒否されます。`crok inspect` でリストがロックダウンと表示される場合、そのキーは存在するものの、空であるか、形式が不正であるか、サポートされていないソースだけを指定しており、修正するまで何も追加できません。

**インストールが、固定されていないという理由で拒否される。** お使いのデプロイでは、固定されたコミットが必須です。正確なコミット（`owner/repo@<sha>`）をインストールするか、`plugin-index.json` に `sha` の値を公開しているマーケットプレイスを使ってください。[固定されたバージョンを必須にする](#require-pinned-versions)を参照してください。

**読み込まれたものを正確に確認する。** `crok inspect`（機械可読な出力には `--json` を追加）を実行すると、見つかったすべてのプラグインと、それらが提供するスキル、エージェント、フック、MCP サーバーが、それぞれ `plugin: <name>` のソースとともに一覧表示されます。

---

## リファレンス

### プラグインの内容

プラグインは、次のものを任意に組み合わせたディレクトリです。

- **スキル**: SKILL.md ファイルを含む `skills/` ディレクトリ
- **スラッシュコマンド**: `commands/` ディレクトリ
- **エージェント**: `agents/` ディレクトリ
- **フック**: `hooks/hooks.json` ファイル
- **MCP サーバー**: `.mcp.json` ファイル
- **LSP サーバー**: `.lsp.json` ファイル

任意の `plugin.json` マニフェストで、パスを上書きしたり、メタデータを追加したりできます。マニフェストがない場合、Crok はこれらの標準のディレクトリからコンポーネントを見つけます。たとえば、`team-tools` プラグインに、デプロイのスキル、コードレビューのエージェント、コミット前のフック、Linear の MCP サーバーをまとめて、1 回の操作でインストールできます。

スキルやコマンドは、SKILL.md の隣に**ヘルパースクリプト**（たとえば、呼び出す Python ファイル）を同梱できます。スクリプトをプラグインに入れ、スキルから相対パスで実行させると、プラグインとともにマシンにコピーされます。スクリプトのランタイムと、インポートするパッケージは、すでに存在している必要があります。プラグインが配布するのはファイルであり、ランタイムやネイティブバイナリではありません（[これがカバーしないもの](#what-this-does-not-cover)を参照）。

### Crok がプラグインを探す場所

Crok は、次の場所から、優先度の高い順にプラグインを見つけます。`.claude/plugins/` の同等の場所も動作し、2 つのプラグインの名前が同じ場合は、優先度の高いほうが採用されます。

| 場所 | スコープ | 信頼 |
|----------|-------|-------|
| `_meta.pluginDirs`（`session/new` / `session/load`） | セッション。そのセッションのみ | 自動的に信頼される |
| `--plugin-dir`（`crok agent … stdio` のフラグ） | プロセス。そのエージェントプロセスのみ | 自動的に信頼される |
| `.grok/plugins/` | プロジェクト。バージョン管理で共有される | 信頼が必要 |
| `~/.crok/plugins/` | ユーザー。すべてのプロジェクト | 自動的に信頼される |
| `[plugins].paths`（設定） | 追加するカスタムディレクトリ | 場所による |

`session/new` と `session/load` のリクエストの `_meta.pluginDirs` フィールドは、単一のセッションのためにプラグインを読み込みます。呼び出し元がディレクトリを指定するため、それらのプラグインは自動的に信頼され、セッションの後には保持されません。`--plugin-dir` は、専用の `crok agent … stdio` プロセス向けの、プロセス全体での同等の機能で、繰り返し指定できます（`crok agent --no-leader --plugin-dir A --plugin-dir B stdio`）。共有のリーダーが独自にプラグインを見つけるリーダーモードでは、無視されます。

### プラグインのフックの環境変数

プラグインのフックは、標準のフックの環境に加えて、2 つの変数を受け取ります。

| 変数 | 説明 |
|----------|-------------|
| `GROK_PLUGIN_ROOT` | プラグインのインストール先ディレクトリへの絶対パス。 |
| `GROK_PLUGIN_DATA` | プラグインの書き込み可能なデータディレクトリへの絶対パス。状態、キャッシュ、ログ用です。 |

Crok はこれらを設定し、フックの `env` マップ内の同名の値を上書きします（`CLAUDE_PLUGIN_ROOT` と `CLAUDE_PLUGIN_DATA` のエイリアスも設定されます）。フックに渡されるすべての変数については、[フックガイド](10-hooks.md)を参照してください。

### キーボードショートカット

これらのキーは、プラグインのモーダルのすべてのタブで使えます。

| キー | 操作 |
|-----|--------|
| `Tab` / `Shift+Tab` | 次のタブ / 前のタブ |
| `j` / `k` または矢印キー | 選択を移動します |
| `Enter` | 選択した項目を展開または折りたたみます |
| `/` | 現在のタブを名前で検索します |
| `Esc` | 検索をクリアするか、モーダルを閉じます |
