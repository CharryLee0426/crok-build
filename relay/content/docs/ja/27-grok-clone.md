# crok clone

`crok clone` は Git リポジトリを Grove のコンテンツストアに取得し、投影されたワーキングツリー（macOS では NFS、Linux では FUSE）をマウントします。呼び出しのたびに、このプロセス内の `CROK_CLONE` / `GROVE_CLONE`、次に crok の一括有効化（`CROK_GROVE` または `~/.crok/config.toml` の `[cli] grove`）、最後に `[clone] enabled` の順に読み取り、Clone IPC を許可するかどうかを決めます。

これは、セッション / `-w` のワークツリーで Grove を有効にするものではありません。そちらは別のゲート（`CROK_WORKTREE_TYPE` と `~/.crok/config.toml` の `[cli] grove_worktree`。[設定リファレンス](26-config-reference.md)を参照）を使います。`CROK_WORKTREE_TYPE` と `[cli] grove_worktree` は `crok clone` を有効に**しません**。`CROK_CLONE` / `GROVE_CLONE` / `[clone] enabled` も、セッション / `-w` の Grove を有効に**しません**。

個別の設定に触れずに**両方**の機能をオンにするには、次のようにします。

```bash
export CROK_GROVE=1
# or in ~/.crok/config.toml:
# [cli]
# grove = true
```

個別の設定が優先されます。`CROK_WORKTREE_TYPE=copy` ならセッションのワークツリーはコピーのままで、clone はオンのままにできます。`CROK_CLONE=0` なら `crok clone` はオフのままで、ワークツリーはオンのままにできます。

```bash
crok clone <url> [dir] [--branch NAME] [--full-history]
```

## 履歴

**デフォルトは深さ 1 のブートストラップ**で、選択したブランチだけを対象にします（`blob:none` + `--depth=1`）。リモート追跡参照として公開されるのは、そのブランチだけです。

完全なコミット履歴、タグ、またはクローン時点のすべてのリモートブランチが必要な場合は、`--full-history` を使ってください（以前のデフォルトの動作です）。

深さ 1 のクローンのあと、次のコマンドは**選択したブランチだけ**を深くします。

```bash
git fetch --deepen=N origin
git fetch --unshallow origin
```

別のブランチを取得するには、深さを制限した refspec を明示的に指定する必要があります。通常の `git fetch origin` や `git fetch origin other` では、デフォルトの refspec 経由でそのブランチの完全な履歴は取得されません。

```bash
git fetch --depth=1 origin refs/heads/NAME:refs/remotes/origin/NAME
```

`clone_shallow` RPC。クライアントが拒否した場合は、デーモンを再起動または更新するか（または `--full-history` を指定してください）。

```bash
```

macOS では、KeepAlive エージェントをインストールすることもできます。

```bash
```

## 認証

この 2 つは別々の世界です。

| 世界 | 対象 | コマンド | ストア |
|-------|--------|----------|-------|
| Crok | モデルと API | `crok login`、`crok logout` | `~/.crok/provider-auth/` |

`crok clone` は、Git のために Crok のモデル認証情報を読み取ることはありません。Crok にサインインしても、デーモンにリモート用の認証情報が渡されることはなく、`[clone] enabled = true` でも同じです。このフラグは `crok clone` を実行するかどうかを決める**プロダクトのゲート**であり、GitHub に対する認可ではありません。

Grove が失敗を認証情報の問題と分類した場合、クローンはリモート URL を含めずに、その分類と、それを管理するコマンドを表示します。

```
Grove Git credentials rejected (unavailable).
Check `grove status` then `grove reload-credentials`.
```

| 分類 | 意味 | 次の手順 |
|-------|---------|-----------|
| `unavailable` | デーモンに使える認証情報がなかったか、リモートに拒否された | `grove status` で実際に使われているプロバイダを確認し、そのソースを修正してから `grove reload-credentials` を実行する |
| `expired-static` | トークンの有効期限が切れ、このデプロイではトークンを更新しない | 新しいセッションを開始するか、`GROVE_TOKEN_ROTATION=expected` を有効にする |
| `carrier-stale` | デーモンがキャリアの書き換えを待ったが、拒否されたトークンを保持したままになっている | 書き換えを待つか、`grove reload-credentials` を実行する |
| `other` | 認証情報プロバイダが別の理由で失敗した | `grove status` を実行してから `grove reload-credentials` を実行する |

メッセージに専用の行が追加されるのは `expired-static` と `carrier-stale` だけです。`unavailable` に対する助言は、デーモンが保持しているプロバイダによって異なり、

分類されないままになる認証情報の拒否が 1 つあります。トークンからプライベートリポジトリが見えない場合、GitHub はそのリポジトリが存在しないかのように応答します。これは公開 URL の入力ミスと区別できないため、クローンは認証情報を推測せず、リポジトリが見つからないものとして報告します。

`grove status` は、マウントがなくても、デーモン単位の認証ブロックを表示します。

```
  auth: mode=auto live=git-delegate health=ok last=- reload=supported
        hint=credentials look healthy
```

`mode` は設定された `auth_mode` で、`live` はデーモンが実際に保持しているプロバイダです。`mode` と `live` が食い違うことがあり、`grove reload-credentials` はそれを解消するためのものです。たとえば `auth_mode = auto` の場合、トークンファイルが書き込まれる前に起動したデーモンは、セルが再構築されるまで `git-delegate` のままです。

```bash
grove reload-credentials
# grove: credentials reloaded → token-file
```

リロードは、環境変数とディスクからセルを再構築し、行き着いたプロバイダを表示します。シークレットは表示しません。ログインを作成することはできません。`auto` または `git` でキャリアのトークンがない場合は、先に `git credential` または `gh auth` を設定してからリロードしてください。

`auth.degraded`、`auth.unavailable`、`auth.daemon-down`、`auth.old-daemon`。

## デーモン

`crok` はデーモンもそのマウントも停止せず、ソケットを待ちます。

`grove` バイナリは、まず `PATH` から、次に `crok` 実行ファイルのあるディレクトリ（たとえば `crok` の隣にある `~/.crok/bin/grove`）から探されます。別のインストール先はありません。macOS には grove の PATH パッケージがないため、モノレポからビルドしてください。

```bash
cargo build -p grove --release
```

Linux では、デーモンを起動する前に、clone が使える FUSE を必要とします。`/dev/fuse` が存在し、このユーザーがそれを開けるか、setuid の `fusermount3` / `fusermount` があることが条件です。満たされていない場合、ハングせずに、インストール用のコマンド付きでエラーになります。すでにデーモンが実行中の場合、そのデーモンがこのプロセスにはない権限を持っている可能性があるため、このチェックはスキップされます。

Windows では、clone は ProjFS（Windows Projected File System）を通じてマウントし、それが有効かどうかを確認します。`target` や `node_modules` などのビルド出力ディレクトリは、NTFS ジャンクションとして投影ツリーの外にリダイレクトされます（`[redirects] windows_junction`、デフォルトでオン）。
