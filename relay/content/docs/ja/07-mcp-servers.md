# MCP サーバー

MCP（Model Context Protocol）サーバーは、外部のツール連携で Crok を拡張します。MCP 標準を実装しているサービスであれば、どれとでも Crok をやり取りさせられます。

---

## MCP サーバーとは

MCP サーバーは、標準化されたプロトコルを通じて Crok にツールを公開するプロセスです。MCP サーバーを設定すると、そのツールが Crok の組み込みツールと並んでモデルから使えるようになります。モデルはセッション中に、これらのツールを見つけて呼び出せます。

たとえば GitHub の MCP サーバーは、`create_issue`、`list_pull_requests`、`search_code` のようなツールを公開するかもしれません。データベースサーバーなら、`query`、`list_tables`、`describe_schema` を公開するかもしれません。

プロトコルの詳細は、[MCP 仕様](https://modelcontextprotocol.io)を参照してください。

---

## 設定

MCP サーバーは、`~/.crok/config.toml` の `[mcp_servers.<name>]` セクションで設定します。

MCP サーバーをチームに配布したり、ユーザーが実行できるサーバーを制限したりするには（`requirements.toml` / `managed_config.toml` の `allowedMcpServers` / `deniedMcpServers`。外部で定義されたサーバーについては、Claude の `managed-settings.json` が助言として働きます）、プラグインガイドの[組織全体に配布する](09-plugins.md#distribute-across-an-organization)を参照してください。

### stdio トランスポート（ローカルプロセス）

Crok がローカルプロセスを起動し、stdin/stdout で通信します。

```toml
[mcp_servers.my-server]
command = "/path/to/server"           # Server executable
args = ["--flag", "value"]            # Command arguments
env = { API_KEY = "sk-..." }          # Environment variables
enabled = true                        # Enable or disable the server (default: true)
startup_timeout_sec = 30              # Server startup timeout, seconds (default: 30)
tool_timeout_sec = 6000               # Per-tool-call timeout fallback, seconds (default: 6000)
tool_timeouts = { slow_op = 120 }     # Per-tool timeout overrides, seconds
```

> **起動タイムアウトのグローバルな上書き:** サーバーごとに `startup_timeout_sec` を
> 設定する代わりに、`MCP_TIMEOUT` 環境変数（ミリ秒。Claude Code と互換）または
> `CROK_MCP_STARTUP_TIMEOUT_SECS`（秒）で、すべてのサーバーの既定値を変更できます。
> サーバーごとの `startup_timeout_sec` は、どちらよりも引き続き優先されます。初回の起動時に
> パッケージをダウンロードする、コールドスタートの `npx`/`uvx` サーバーでは、
> これが必要になることがよくあります。既定は 30 秒です。
>
> **MCP ツール結果のサイズ上限:** 大きな MCP / `use_tool` の結果は、
> インラインで切り詰められます（完全なペイロードはセッションの `mcp/` フォルダーに退避されます）。既定は
> **20_000 バイト**です。次の方法で上書きできます。
>
> - 環境変数 `CROK_MAX_MCP_OUTPUT_BYTES` または `MAX_MCP_OUTPUT_BYTES`（バイト。両方が設定されている場合は
>   Crok ネイティブが優先されます。Claude 風の名前ですが、トークンではなく**バイト**で制限します）
> - `config.toml`: ユーザーレベル（`~/.crok/config.toml`）**またはリポジトリレベル**
>   （cwd から git ルートまでの経路上のどこかにある `.grok/config.toml`。最も深い
>   ファイルが優先され、リポジトリの値はフォルダーが信頼された後にのみ適用されます）。
>
> ```toml
> [mcp]
> max_output_bytes = 40000
> ```
>
> 優先順位: requirements.toml > 環境変数 > リポジトリの `.grok/config.toml` >
> ユーザー/管理された設定 > 既定値。リポジトリでの編集は、設定のホットリロードにより、
> そのディレクトリで実行中のセッションに適用されます。

### HTTP/SSE トランスポート（リモートサーバー）

HTTP でアクセスできるリモートの MCP サーバー向けです。

```toml
[mcp_servers.remote-api]
url = "https://mcp.example.com/api"
headers = { "Authorization" = "Bearer token" }
```

MCP のデータプレーンのリクエスト（JSON-RPC と SSE）と匿名アクセスのプローブには、既定で
`User-Agent: grok-cli/<version>` ヘッダーが付きます。`<version>` は Crok バイナリの
バージョンです。OAuth のディスカバリー、クライアント登録、トークンのリクエストは、
rmcp OAuth クライアントが発行し、そのクライアント自身の動作のままです（既定の `User-Agent` はありません）。サーバーの `headers` にある有効な
`User-Agent` エントリーは、既定値を上書きします。設定された無効な `User-Agent` の値は、ヘッダーの解析で
（警告とともに）破棄されるので、そのようなサーバーも既定値を受け取ります。例外: Figma の MCP サーバー（サーバー名が `figma`、
従来の管理名 `grok_com_figma`、または `figma.com` のホスト。いずれも大文字小文字を区別しません）は、
設定に独自の `User-Agent` がない限り、バージョンなしの素のトークン `grok-cli` を送ります。

### セッション ID つきのストリーミング可能な HTTP

```toml
[mcp_servers.my-streamable-server]
url = "https://mcp.example.com/api/mcp"
headers = { "x-mcp-session-id" = "{{session_id}}" }
```

---

## CLI での管理

設定ファイルを編集せずに、コマンドラインから MCP サーバーを管理します。

```bash
# List configured MCP servers
crok mcp list
crok mcp list --json          # Machine-readable output

# Add a stdio server. Everything after -- is the server command, so flags
# like -y reach the server instead of being parsed by crok.
crok mcp add filesystem -- npx -y @modelcontextprotocol/server-filesystem /path/to/dir

# Add a stdio server with environment variables (-e is repeatable)
crok mcp add postgres -e DATABASE_URL=postgres://localhost/mydb -- npx -y @modelcontextprotocol/server-postgres

# Add a remote HTTP server
crok mcp add --transport http sentry https://mcp.sentry.dev/mcp

# Add a remote server with an authentication header (--header is repeatable)
crok mcp add --transport http api https://mcp.example.com/mcp --header "Authorization: Bearer YOUR_TOKEN"

# Add a remote SSE server
crok mcp add --transport sse linear https://mcp.linear.app/sse

# Remove a server
crok mcp remove github

# Enable or disable a local/TOML (or compat-sourced) server
crok mcp enable github
crok mcp disable github

# Diagnose a server's configuration and connectivity
crok mcp doctor               # Check every configured server
crok mcp doctor github        # Check one server
crok mcp doctor --json        # Machine-readable output
```

トランスポートの既定は `stdio` です。リモートサーバーには `--transport http` または `--transport sse` を指定します。

`crok mcp add` は、既定で `~/.crok/config.toml` に書き込みます（`--scope user`）。代わりにカレントディレクトリの `.grok/config.toml` に書き込むには、`--scope project` を使います。これはコミットしてチームと共有できます（[プロジェクトスコープの MCP サーバー](#project-scoped-mcp-servers)を参照）。ヘッダーと環境変数の値はそのまま保存されるので、コミットするプロジェクト設定に秘密情報を貼り付ける代わりに、`${VAR}` として参照してください（[設定例](#example-configurations)を参照）。`crok mcp list` は、両方のスコープのサーバーを表示し、プロジェクトスコープのものには `(project)`、無効なものには `(disabled)` を付けます。

`crok mcp remove` は両方のスコープを検索し、サーバーを削除した後に終了コード 0 で終了します。名前が見つからない場合や、名前がユーザースコープとプロジェクトスコープの両方で定義されている場合は、終了コード 1 で終了します。その場合は、どちらを削除するかを `--scope` で指定してください。

`crok mcp enable` / `disable` は、個人のオン/オフの状態を、ユーザーの `~/.crok/config.toml` に保存します（`disabled_mcp_servers`、およびそのエントリーがある場合は `[mcp_servers.<name>].enabled`）。範囲:

- **対象となる名前:** ユーザー/プロジェクトの Crok TOML、すでに無効リストにある名前、互換ソース（`.mcp.json`、Claude、Cursor）、**プラグイン**の MCP サーバー（doctor や `/mcps` と同じ検出）。
- **有効化のみ:** cwd に最も近いプロジェクト定義に、固定された `enabled = false` がある場合は、そのキーだけが削除されます（コメントは保持されます）。無効化がプロジェクト設定を書き換えることはありません。
- **`/mcps` との完全な同等性はありません:** ゲートウェイコネクター（`managed_gateway:…`。`disabled_mcp_tools.__managed_gateway_connectors` の下に保存）は、TUI では Space のみのままです。冪等です。不明な名前は終了コード 1 で終了します。

以前のリリースからの互換性のない変更: `--env` はフラグごとに 1 つの `KEY=value` を取るようになりました（`--env A=1 B=2` ではなく `-e A=1 -e B=2` を使います）。また、サーバー名に使えるのは、英字、数字、ハイフン、アンダースコアだけです。

---

## プロジェクトスコープの MCP サーバー

リポジトリに `.grok/config.toml` を置くことで、プロジェクトごとに MCP サーバーを設定できます。

```
my-project/
  .grok/
    config.toml
  src/
  ...
```

```toml
# .grok/config.toml
[mcp_servers.linear]
url = "https://mcp.linear.app/mcp"
enabled = true
```

サーバーがネイティブの HTTP/SSE エンドポイントを公開している場合は、`npx mcp-remote <url>` のような stdio プロキシで包むのではなく、`url` 形式を使ってください。Crok は HTTP/SSE と OAuth を直接扱うので、ネイティブな形式なら、セッションごとの余計なサブプロセスが不要になります。また、Crok 独自の OAuth クライアントがプロバイダーに登録されます。

Crok は、カレントディレクトリから git リポジトリのルートまでさかのぼり、各階層の `.grok/config.toml` を読み込みます。

| 場所 | スコープ | 優先度 |
|----------|-------|----------|
| `~/.crok/config.toml` | すべてのプロジェクト | 最低 |
| `<repo-root>/.grok/config.toml` | このリポジトリ | 中 |
| `<cwd>/.grok/config.toml` | カレントディレクトリ | 最高 |

プロジェクトがグローバルと同じ名前のサーバーを定義した場合は、プロジェクト側が完全に置き換えます（フィールドはマージされません）。

プロジェクトスコープのファイルが反映するのは、`[mcp_servers]`、`[plugins]`、`[permission]` のエントリーです。それ以外の設定セクションの多くは、Crok は `~/.crok/config.toml` からのみ読み込みます。

---

## ツールの命名

MCP ツールは、衝突を避けるため、サーバー名で名前空間が付けられます。カタログのキーは `server__tool`（アンダースコア 2 つ）です。

- サーバー `filesystem` のツール `read_file` は、`filesystem__read_file` になります
- サーバー `github` のツール `create_issue` は、`github__create_issue` になります
- ツールの部分は数字で始まってもかまいません。サーバー `auth` のツール `2fa_enable` は、`auth__2fa_enable` になります

### Crok が受け付けるもの

Crok は、次のすべてを満たす場合に、一覧にあるツールをセッションのカタログに受け入れます（`xai-grok-mcp` の `qualify_mcp_tool_name`）。

| 部分 | ルール |
| --- | --- |
| サーバー名 | 英字またはアンダースコアで始まる。続くのは ASCII の英字、数字、アンダースコア、ハイフンのみ。 |
| ツール名 | 空でない。ASCII の英字、数字、アンダースコア、ハイフンのみ。数字で始まってもよい。 |
| 区切り文字 | ちょうど 1 つの `__`。2 つ目の `__` を含む名前や、`___` を含む名前はスキップされます。 |
| カタログのキー | `server` + `__` + `tool` が、最大 **256** 文字。 |

拒否されたツールはスキップされます。ログの行は、理由つきの `Skipping MCP tool` です。そのサーバーの他のツールは、引き続き読み込まれます。

**64 文字**の上限は、プロバイダーの**関数名**の予算です。これはメタツールの `search_tool` と `use_tool` 自体に適用され、カタログのキーには適用**されません**。64 文字より長い `server__tool` の名前も、カタログに残ります。モデルは、その完全な名前で `use_tool` を通じて呼び出します。以前の Crok は、64 文字でそれらのツールを破棄していましたが、現在は破棄しません。

`[mcp_servers.<name>]` / `crok mcp add` のサーバー名が、カタログのプレフィックスになります。数字で始まる名前は、有効な TOML のキーです。それでも、カタログへの受け入れは拒否します（`InvalidServerName`）。サーバーの名前を、英字またはアンダースコアで始まるように変更してください。

`_` で終わるサーバー名では、`server__tool` に `___` が含まれてしまいます。受け入れの際に、そのキーはスキップされます（`InvalidOrAmbiguousQualifiedName`）。

`search_tool` / `use_tool` が受け取るのは、素の MCP ツール名ではなく、修飾されたカタログのキーです。例: `create_issue` ではなく `github__create_issue`。

---

## 実行時のサーバーの切り替え

Crok を再起動せずに、MCP サーバーを有効または無効にできます（TUI の `/mcps` または CLI。[CLI での管理](#cli-management)を参照）。

### /mcps モーダル

TUI で MCP サーバーのモーダルを開きます。

- スラッシュコマンドとして `/mcps` を実行する
- または `Ctrl+L`（VS Code 系以外）を押して、MCP サーバーのタブに移動する。VS Code 系では `/plugins` または `/mcp` を使い、MCP サーバーのタブを開く

モーダルからは、次のことができます。

- 各サーバーのソース、有効状態、ツール数を確認する
- `Space` でサーバーを有効または無効にする
- サーバーを展開して、提供しているツールを表示する
- `config.toml` を編集した後、`r` で一覧を更新する
- `i` で OAuth サーバーの認証を行う
- `a` でサーバーを追加するか、`x` でローカルサーバーを削除する（モーダルが確認を求めます。削除するには小文字の `y` を押し、それ以外のキーでキャンセルします）

### ツールの検出

モデルは、MCP サーバーを扱うための 2 つの組み込みツールを使えます。

- `search_tool`: 有効なすべての MCP サーバーにわたって、利用できる連携ツールを探します。名前や説明でツールを探すのに使います。
- `use_tool`: `search_tool` で見つけた連携ツールを呼び出します。完全修飾のツール名（例: `github__create_issue`）を指定します。

---

## ファイルベースの MCP 引数

Rust シェルのローカルファイルシステム（Linux、macOS、Windows）では、`use_tool` は次のいずれか 1 つの形式だけを受け付けます。

| 形式 | 呼び出し | ファイルの内容 |
|------|------|---------------|
| インライン | `{"tool_name":"example__update_page","tool_input":{"body":"Hello"}}` | なし |
| 引数ファイル | `{"tool_name":"example__update_page","tool_input_file":"/tmp/mcp-arguments.json"}` | `{"body":"Hello"}` のような、リモートに渡す完全なオブジェクト。対象を上書きすることはできません。 |
| 呼び出しファイル | `{"file":"/tmp/mcp-call.json"}` | 正規の `{"tool_name":"example__update_page","tool_input":{"body":"Hello"}}`。 |

大きなドキュメントや、文字列の中に JSON を必要とするサーバーには、シリアライザーを使ってください。

```python
import json
from pathlib import Path

body = Path("/tmp/page.html").read_text(encoding="utf-8")
arguments = {"input": json.dumps({"page_id": "123", "body": body})}
Path("/tmp/mcp-arguments.json").write_text(json.dumps(arguments), encoding="utf-8")
Path("/tmp/mcp-call.json").write_text(
    json.dumps({"tool_name": "example__update_page", "tool_input": arguments}),
    encoding="utf-8",
)
```

入れ子になった JSON 文字列は、再びデコードされません。リモートの `file` と `tool_input_file` のキーは、サーバーのデータのままです。形式を混在させたり、別のファイルに委譲したり、ネイティブツールを指定したりしないでください。ディスク上の呼び出しのキーは、ラッパーのパラメーター名が変更されても、正規のままです。

ソースは、完全な通常の UTF-8 の JSON オブジェクトで、最大 **8 MiB** です。不正な JSON や末尾に余分なものがある JSON、重複したエンベロープのキー、欠けているフィールド、null のパス、オブジェクトでない呼び出しの引数は、拒否されます。準備された各バッチで許されるのは、ソース入力 **16 MiB** と、フックによる書き換えを含む、シリアライズされた有効な呼び出し **32 MiB** です。ファイル操作には、権限の待機を除いて **10 秒**の期限があります。これらの制限は、通常の読み取りウィンドウを変えたり、リモートが受け付けることを保証したり、カーネル I/O を中断したりするものではありません。

読み取りの認可と、パス、メモリ、シンボリックリンク、オプトインされた無視ファイルの制限は、読み込みの前に適用されます。トランスポートの読み取りは、編集前の読み取りの要件を満たしません。その後、対象のフックは読み込まれた引数を見て、別の MCP の承認が、解決された対象とソースを示します。フックは引数を書き換えられますが、対象を変えたり、別のファイルを読み込んだりはできません。認証の再試行では、ファイルが変わっても、承認されたスナップショットが再利用されます。履歴には、作成された参照が残ります。上限つきのフックや承認は、有効な引数を見ます。サーバーのエコーと、フックが追加したコンテキストは、変わりません。

ACP クライアントのファイルシステムは、上限つきの取得にまだ対応しておらず、エージェントローカルのフォールバックなしでは、ファイルモードを拒否します。ファイルベースの呼び出しに対応しているのは、Rust シェルの `use_tool` だけです。他の組み込み先のホストは、解決されていないファイル入力を拒否し、MCP を直接扱う API は変わりません。

---

## 互換性

Crok は、互換性のため、複数のソースから MCP サーバーの設定を読み込みます。

| ソース | 形式 | 場所 | 設定可能 |
|--------|--------|----------|-------------|
| `config.toml` | Crok ネイティブの設定 | `~/.crok/config.toml`、`.grok/config.toml` | 常にオン |
| `.claude.json` | Claude Code 形式 | `~/.claude.json` | `[compat.claude] mcps` |
| `.cursor/mcp.json` | Cursor 形式 | `~/.cursor/mcp.json`、`<project>/.cursor/mcp.json` | `[compat.cursor] mcps` |
| `.mcp.json` | MCP 標準形式 | プロジェクトのルート（cwd から git ルートまで） | Claude のインポートのプロンプトをインポートまたは却下した（インポートのマーカーが設定されている）場合を除き、読み込まれる |

すべてのソースは、優先順位に従ってマージされます。config.toml > Claude > Cursor > `.mcp.json`。名前が衝突した場合は、優先度の高いソースのサーバーが優先されます。

Claude と Cursor の MCP ソースは、既定でスキャンされます。特定のベンダーのスキャンを無効にするには、`~/.crok/config.toml` に `[compat.<vendor>] mcps = false` を設定するか、対応する環境変数（`CROK_CURSOR_MCPS_ENABLED`、`CROK_CLAUDE_MCPS_ENABLED`）を使います。詳細は[設定](05-configuration.md#harness-compatibility)を参照してください。`crok inspect` を使うと、どの MCP サーバーが読み込まれたか、またそのベンダーの由来（`[cursor]`、`[claude]`）を確認できます。

---

## MCP OAuth

OAuth 認証が必要な MCP サーバーでは、Crok が認証情報のフローを自動的に処理します。MCP サーバーが OAuth の認証情報を要求すると、Crok はブラウザーでの認可フローを開き、得られたトークンを今後のために保存します。

---

## 設定例

ホスト型の MCP サーバーには `url` 形式を、ローカルの stdio ツールには `command` / `args` 形式を使います。

### ネイティブ HTTP（ホスト型サービス）

OAuth ベースの MCP サーバーは、使う前に認証する必要があります。Crok は、得られたトークンを `~/.crok/mcp_credentials.json` に、所有者のみのファイル権限（Unix では `0600`）のローカルの平文として保存します。ホストではディスク全体の暗号化を使うことをお勧めします。`config.toml` を編集したら、`/mcps` モーダルで `r` を押して、サーバーの一覧を更新してください。

```toml
[mcp_servers.linear]
url = "https://mcp.linear.app/mcp"
enabled = true

[mcp_servers.sentry]
url = "https://mcp.sentry.dev/mcp"
enabled = true

[mcp_servers.mixpanel]
url = "https://mcp.mixpanel.com/mcp"
enabled = true
```

OAuth ではなく、固定のベアラートークンで認証する社内またはセルフホストのサーバーでは、`Authorization` ヘッダーを明示的に設定します。

```toml
[mcp_servers.internal-tools]
url = "https://mcp.internal.example.com/mcp"
enabled = true

[mcp_servers.internal-tools.headers]
Authorization = "Bearer <token>"
```

設定ファイルに秘密情報を置かないよう、`${VAR}`（または `${VAR:-default}`）で環境変数を参照します。Crok は、読み込み時に、`[mcp_servers.*]` の文字列フィールド（`url`、`command`、`args`、および `env` と `headers` の値）を展開します。

```toml
[mcp_servers.internal-tools]
url = "https://mcp.internal.example.com/mcp"
enabled = true
headers = { "Authorization" = "Bearer ${INTERNAL_MCP_TOKEN}" }
```

別のプロセス（認証情報ヘルパー、サイドカー、cron ジョブ）が、有効期間の短いトークンをファイルに保持している場合は、`bearer_token_file` でそのファイルを指定します。Crok は、サーバーへのリクエストのたびにファイルを読み、前後の空白を取り除いた内容で `Authorization: Bearer <contents>` を送るので、ローテーションされたトークンは、Crok の再起動やサーバーの再接続なしに、次のリクエストから有効になります。

```toml
[mcp_servers.internal-tools]
url = "https://mcp.internal.example.com/mcp"
bearer_token_file = "~/.config/internal-tools/token"
```

パスは絶対パスか `~/` で始まる必要があり、`${VAR}` を参照することもできます。それ以外のパスでは、サーバーがエラーで失敗します。`bearer_token_file` は HTTP と SSE のサーバーで使え、`Authorization` ヘッダーや `bearer_token_env_var` を置き換えます。トークンファイルのあるサーバーは、OAuth のディスカバリーをスキップします。ファイルが存在しない、空、16 KiB より大きい、UTF-8 でない、または HTTP ヘッダーで許されない文字を含む場合は、リクエストが、パスを示すエラーで失敗します。

トークンファイルは、アトミックに置き換えてください。同じディレクトリの一時ファイルに新しいトークンを書き込み、古いファイルの上にリネームします。ファイルを切り詰めてその場で書き直す書き込み側は、リクエストと競合して、リクエストが失敗したり、途中までのトークンを送ったりすることがあります。

### ローカル stdio

ローカルで実行する必要があるツール（ファイルシステムへのアクセス、ローカルのデータベース、社内サーバー）には、stdio を使います。

```toml
# Filesystem access scoped to a directory
[mcp_servers.filesystem]
command = "npx"
args = ["-y", "@modelcontextprotocol/server-filesystem", "/path/to/allowed/directory"]

# Local Postgres
[mcp_servers.postgres]
command = "npx"
args = ["-y", "@modelcontextprotocol/server-postgres", "postgresql://user:pass@localhost/db"]

# Custom server with a longer startup timeout and tuned per-tool timeouts
[mcp_servers.my-tools]
command = "/usr/local/bin/my-mcp-server"
args = ["--config", "/etc/my-mcp.json"]
startup_timeout_sec = 30
tool_timeout_sec = 120
tool_timeouts = { slow_analysis = 300, quick_lookup = 10 }
```

Windows では、npm は `npx`、`npm`、`pnpm`、`yarn` のようなランチャーを、`.cmd` のバッチシムとしてインストールします（`npx.exe` はありません）。Crok は、起動する前に、`npx` のような素の `command` を、`PATH` 上の実際のランチャーのパスに解決します（`PATHEXT` に従います）。そのため、手動で `cmd /c` で包まなくても動作します。絶対パスで指定された `command`、またはパスの区切り文字を含む `command` は、そのまま使われます。

---

## 利用できる MCP サーバー

上に示した `url` 形式または `command` 形式で設定できる、MCP サーバーの一部の一覧です。使う前に、各プロバイダーで最新のエンドポイントやパッケージ名を確認してください。

| サーバー | トランスポート | エンドポイント / パッケージ |
|--------|-----------|--------------------|
| Linear | HTTP (OAuth) | `https://mcp.linear.app/mcp` |
| Sentry | HTTP (OAuth) | `https://mcp.sentry.dev/mcp` |
| Mixpanel | HTTP (OAuth) | `https://mcp.mixpanel.com/mcp` |
| Filesystem | stdio | `@modelcontextprotocol/server-filesystem` |
| Git | stdio | `@modelcontextprotocol/server-git` |
| GitHub | stdio | `@modelcontextprotocol/server-github` |
| GitLab | stdio | `@modelcontextprotocol/server-gitlab` |
| PostgreSQL | stdio | `@modelcontextprotocol/server-postgres` |
| SQLite | stdio | `@modelcontextprotocol/server-sqlite` |
| Puppeteer | stdio | `@modelcontextprotocol/server-puppeteer` |

コミュニティのサーバーの全一覧は [MCP Server Registry](https://github.com/modelcontextprotocol/servers) を、プロトコルの詳細は [MCP 仕様](https://modelcontextprotocol.io)を参照してください。

---

## サブエージェントと MCP

同じサーバー名が、`config.toml` / `.mcp.json` と、アクティブなエージェントの `mcpServers` フロントマターの両方にある場合は、**agent.md が優先されます**（HTTP ヘッダーを含みます）。オーバーレイは、設定のホットリロード、プラグインのリロード、エージェントの切り替えのたびに再適用されるので、ディスクの再生成で toml のヘッダーが復活することはありません。エージェントを切り替えると、オーバーレイは新しいエージェントのものだけに置き換わります。新しいエージェントが省略したサーバーは破棄され、`mcpServers` を持たないエージェントでは、以前のオーバーレイがクリアされます。

サブエージェントは、プラグイン由来のエージェントを含め、既定で親セッションの接続済みの MCP サーバーを引き継ぎます。その範囲を制限するには、エージェントのフロントマターの `mcpInheritance`（`all`、`none`、`named`、`except`）を使います。詳細は[サブエージェント: MCP の継承](16-subagents.md#mcp-inheritance)にあります。

子が `search_tool` / `use_tool` を持っているのに、空のカタログが返る場合は、次を確認してください。

1. 親セッションが、実際にそのサーバーに接続していたか（Extensions / `crok inspect` を参照）
2. エージェントの `mcpInheritance` が `none` でなく、サーバーを除外するフィルターでもないか
3. プラグインのエージェントは、フロントマターで独自の `mcpServers` を宣言できず、親が接続したサーバーしか見えない

---

## トラブルシューティング

### サーバーが起動しない

```bash
# Test the server command manually
npx -y @modelcontextprotocol/server-filesystem /path

# Increase startup timeout
# In config.toml:
[mcp_servers.filesystem]
startup_timeout_sec = 30
```

stdio サーバーでは、Crok がプロセスの標準エラーを `~/.crok/logs/mcp/<server>.stderr.log` に記録し、起動のたびに切り詰めます。サーバーは起動するのにハンドシェイクに失敗する場合は、このファイルを確認してください。

```bash
tail -f ~/.crok/logs/mcp/filesystem.stderr.log
```

### 組織のポリシーによるブロック

ネイティブの TOML ポリシーまたは Claude の `managed-settings.json` が、`deniedMcpServers`、空でない `allowedMcpServers`、または `allowManagedMcpServersOnly` を設定している場合、Crok は、マージ時に一致しないサーバーを破棄し、`MCP server blocked by managed settings policy` をログに記録します。Crok ネイティブのレイヤーはすべてのサーバーを拘束し、Claude のファイルは外部で定義されたサーバーだけを拘束します。`crok inspect` には、リスト、ロックダウンの範囲、残っている各サーバーが表示されます。詳細と例: [実行できる MCP サーバーを制限する](09-plugins.md#restrict-which-mcp-servers-can-run)。

### 一覧にあるツールが表示されない

サーバーは起動し、`tools/list` はそのツールを返すのに、`/mcps` と `search_tool` に表示されない場合です。

1. `CROK_LOG_FILE` / `--debug` で `Skipping MCP tool` を確認します。理由には、失敗したルール（無効なサーバー名、無効なツール名、あいまいな `__`、256 文字を超えるカタログのキー）が示されます。
2. サーバー設定のキーが、英字またはアンダースコアで始まっていることを確認します。数字で始まるキーは、カタログに入りません。`_` で終わるキーは、あいまいな `___` の名前として、スキップされます。
3. ツール名が `[A-Za-z0-9_-]` だけを使っていることを確認します。素の MCP 名にあるドットとコロンは、スキップされます。
4. `server__tool` のキーを、64 文字に縮めないでください。カタログのキーは、最大 256 文字まで許されます。64 文字の上限は、`search_tool` / `use_tool` の関数名にだけ適用されます。[ツールの命名](#tool-naming)を参照してください。

これは、ハンドシェイクがまだ実行中のため、**最初**のプロンプトでツールが見つからない場合とは別です。サーバーが起動してから 2 回目のプロンプトを送るか、`crok mcp doctor` を実行してください。

### サーバーの状態を表示する

`crok inspect` で、読み込まれたすべての MCP サーバーとそのソースを確認できます。

```bash
crok inspect          # Human-readable
crok inspect --json   # Machine-readable
```

### デバッグログ

```bash
RUST_LOG=debug CROK_LOG_FILE=/tmp/crok.log crok
tail -f /tmp/crok.log
```

`mcp` を含むログのエントリーを探すと、サーバーの起動、ツールの検出、ツール呼び出しの実行をたどれます。
