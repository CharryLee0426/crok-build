# セッション管理

Crok は、すべての会話を自動的にディスクに保存します。TUI、ヘッドレスモード、エージェント stdio のどれで作業しても、Crok はそのやり取りをセッションとして記録します。セッションは、再開、巻き戻し、コンパクト化ができます。このドキュメントでは、セッションの管理方法を説明します。

---

## セッションとは

セッションは、完全な履歴を持つ、永続的な会話です。次のものが含まれます。

- すべてのユーザープロンプトとエージェントのレスポンス
- ツール呼び出しとその結果
- TODO/タスクリストの状態
- 後のターンを取り消すための巻き戻しポイント
- トークンの使用量とターン数
- サブエージェントのセッション（有効な場合）

セッションは、一意のセッション ID で識別され（Crok が生成する場合は UUIDv7。クライアントは `-s` で独自の ID を指定できます）、ディスクの `~/.crok/sessions/` の下に保存されます。`CROK_HOME` を設定すると、ベースディレクトリを上書きできます。未設定の場合、Crok は `~/.crok` を使います。

---

## ストレージのレイアウト

保存されたイベント、ツールの入力と結果、使用量、コンテキストを検索できるビューを見るには、
セッション内で `/trace` を実行するか、シェルから `crok trace view <session-id>` を実行します。オフラインのブラウザーレポートには、
`--html --open` を追加します。[エージェントトレースエクスプローラー](27-agent-traces.md)を参照してください。

Crok は、各セッションを、作業ディレクトリごとにグループ化した、専用のディレクトリに保存します。グループの名前には、作業ディレクトリを URL エンコードしたものを使います。エンコードした名前が 255 バイトを超える場合は、代わりにスラッグとハッシュを使い、元のパスをグループ内の `.cwd` ファイルに記録します。

```
~/.crok/sessions/<encoded-cwd>/<session-id>/
  summary.json            # metadata: summary/title, timestamps, model ID, message counts
  updates.jsonl           # ACP session update stream (conversation + tool calls)
  chat_history.jsonl      # raw chat messages sent to the model
  system_prompt.txt       # the rendered system prompt, as sent to the model
  prompt_context.json     # the inputs the system prompt was rendered from
  tool_definitions.json   # function tools sent on the latest model call (no MCP server__tool entries)
  plan.json               # TODO/task list state
  rewind_points.jsonl     # rewind points for /rewind undo
  signals.json            # session signals (token usage, tool/turn counters)
  feedback.jsonl          # user feedback and ratings
  compaction_checkpoints/ # saved state from compaction (manual or auto)
  subagents/              # per-subagent metadata (meta.json); the child sessions live in the normal sessions tree
```

`summary.json` は、インデックスのエントリーです。セッションの要約と生成されたタイトル、モデル ID、作成と更新のタイムスタンプ、メッセージ数、フォークまたは復元されたセッションの親セッションへの参照を記録します。また、最新の直近ターンの要約とセッションのリキャップも記録するので、一覧の画面にそれらを表示できます。`updates.jsonl` は、`/resume` とセッションの復元を駆動する、信頼できる会話ログです。`tool_definitions.json` には、MCP の `server__tool` のエントリーが含まれません。モデルはそれらに、一覧にある `search_tool` と `use_tool` を通じてアクセスするからです。ターンごとのトークンとコストの合計は、`crok usage` で取得できます。

### セッションのタイトル

ダッシュボードと `/resume` に表示されるセッションのタイトルは、会話から自動的に生成されます。プロンプトの枠にタイトルが表示されるのは、手動で `/rename` した後だけで、下書きが退避されているときは、`Stashed` のキャプションと並んで表示されます。タイトルの生成は、最初のプロンプトの直後に始まるので、セッションには常にタイトルがあります。その後、初期のいくつかのターンで会話全体からタイトルが再生成され、固定されます。これにより、あいまいな最初のプロンプトを超えて、セッションが本当に何についてのものかをタイトルが反映できるようになり、その後は安定しているので、セッションを見失いません。手動の `/rename` は常に優先されます。一度セッションの名前を変更すると、自動生成がそれを上書きすることはありません。タイトルを自動生成に戻すには、`/rename --auto` を使います。

---

## セッションの開始と終了

### 新しいセッション

TUI は、起動するたびに新しいセッションを作成します。セッションの途中で明示的に新しく始めるには、次のようにします。

```
/new
```

これにより、現在のコンテキストがクリアされ、新しい会話が始まります。エイリアス: `/clear`。

### 終了

セッションを終了して、Crok を終了します。

```
/quit
```

エイリアス: `/exit`。現在のセッションを離れても Crok に留まるには、`/home` でウェルカム画面に戻ります。

### 現在のセッションを削除する

```
/delete
```

確認の後、セッションの履歴を完全に削除します。ウェルカム画面に戻ります。ダッシュボードからセッションを開いた場合は、ダッシュボードに戻ります。`/resume` またはウェルカム画面のセッション一覧からは、`d` に続けて `y` を押します。[エージェントダッシュボード](23-dashboard.md)では、`Ctrl+X` を 2 回押す（または `[✗]` にホバーする）と、完全に削除されます。

---

## セッションの再開

### TUI から

`/resume` コマンドで、以前のセッションを閲覧して再開します。

```
/resume
```

これにより、現在のワークスペースの最近のセッションを一覧するセッションピッカーが開きます。セッションを選ぶと、再開されます。このコマンドは引数を取りません。

ピッカーで入力すると、タイトルで一覧が絞り込まれ、入力中に会話の内容も検索されます。内容の一致は、"Extended search results" の見出しの下に表示されます。短い待ち時間なしですぐに検索するには、`Ctrl+/` を押します。

このページャー内のライブのトップレベルセッション（親とフォーク）を、切り替え、名前変更、のぞき見、ディスパッチ、閉じるには、[エージェントダッシュボード](23-dashboard.md)を使います。`/dashboard`（エイリアス `/sessions`、`/agents-dashboard`）または `Ctrl+\` です。

### コマンドラインから

ID またはタイトルを指定して、特定のセッションを再開します。

```bash
crok --resume <session-id-or-title>
```

セッション ID でない値は、現在のディレクトリのセッションのタイトルと、大文字小文字を無視して（単純な小文字への変換による比較）照合されます。`/rename` の後に便利です。複数のセッションが同じタイトルを共有している場合は、手動で名前を変更した 1 つのセッションが、自動生成された重複より優先されます。そうでなければ、コマンドはエラーになり、一致する ID を一覧表示します。UUID の形の値は、常にセッション ID として扱われ、タイトルとしては扱われません。スクリプトでは、ID を使うことをお勧めします。

値なしで `crok --resume` を実行すると、現在のディレクトリで最も新しいセッションを再開します。

### ウェルカム画面から

`crok` を起動すると、ウェルカム画面に、現在のディレクトリの最近のセッションが一覧表示されます。1 つを選ぶと、再開されます。

---

## セッションのフォークと名前変更

### フォーク

現在のセッションを、会話のコピーから始まる対等なエージェントに分岐させます。

```
/fork [--worktree|--no-worktree] [directive]
```

任意の `directive` を渡すと、新しいセッションの最初のプロンプトを設定できます。フォークを新しい git ワークツリーで実行するかどうかは、`--worktree` または `--no-worktree` で選びます。両方を省略すると、毎回尋ねられます。`--at <turn>` フラグは、このバージョンではサポートされていません。

### 名前変更

現在のセッションのタイトルを変更します。

```
/rename <title>
/rename --auto
```

エイリアス: `/title`。`/rename --auto` は、手動のタイトルをクリアし、自動タイトル付けを再び有効にします。

---

## /rewind コマンド

`/rewind`（エイリアス `/undo`）は、会話を以前のターンまで巻き戻し、それ以降のターンを破棄します。そのターンの後に行われたファイルの変更は、ディスク上にそのまま残ります。

```
/rewind
/undo
```

`/rewind` または `/undo` を実行すると（または、アイドル状態で、プロンプトが空で、会話のメッセージがあるときに、800 ms 以内に **Esc Esc** を押すと）、Crok は次のことを行います。

1. 巻き戻しポイント（ユーザーのプロンプトごとに 1 つ）の一覧を表示する
2. どのポイントまで巻き戻すかを選べるようにする
3. 会話の履歴を、そのポイントまで切り詰める

**巻き戻し前に確認する**がオンのとき（`/settings` の既定）は、選択のたびに確認が求められます（はい / はい、今後は確認しない / いいえ）。**はい、今後は確認しない**を選ぶと、その設定がオフになります。設定がオフのときは、選択すると、すぐに実行されます。

**重要:** `/rewind` は、ディスク上のファイルを復元しません。切り詰められるのは、会話の履歴だけです。

---

## /compact コマンド

`/compact` は、会話の履歴を圧縮して、コンテキストウィンドウの空きを確保します。初期のメッセージがもう関係のない、長いセッションで使います。

```
/compact
```

### 自動コンパクト化

Crok は、コンテキストウィンドウが上限に近づくと、会話を自動的にコンパクト化します。自動コンパクト化が起動すると、通知が表示されます。このしきい値に達するタイミングは、モデル設定の `context_window` で制御されます。

---

## /session-info コマンド

現在のセッションの詳細を表示します。

```
/session-info
```

次の内容が表示されます。

- セッションのタイトル（設定されている場合）
- シェルのバージョン
- 認証方法
- セッション ID
- 作業ディレクトリ
- モデル（コーディングモデルでは、モデルのハッシュつき）
- API バックエンドとサンドボックスのプロファイル（設定されている場合）
- コンテキストウィンドウの使用量（使用済みと合計のトークン数、使用率）
- 出力速度: セッションの平均で、セッションの開始以降（再開を含む）に計測されたすべてのレスポンスの、生成時間あたりの 1 秒あたりの出力トークン数（レスポンスが計測された後に表示）

セッション情報タブでは、値をクリックするとコピーでき、ドラッグすると範囲を選択できます（ツールビューアーと同じハイライトです）。`c` でセッション ID を、`y` でブロック全体をコピーします。コピーは、`crok wrap` を含め、Crok の他の部分と同じクリップボードの経路を使います。

---

## ヘッドレスのセッション管理

ヘッドレスモードでは、コマンドラインのフラグでセッションを管理します。

```bash
# New session each time (default)
crok -p "Hello"

# Resume an existing session by ID or title (errors if it does not exist)
crok -p "Continue where we left off" -r <session-id-or-title>

# Continue the most recent session in the current directory
crok -p "What were we doing?" -c
```

ヘッドレスモードでは、既存のセッションを `-r`/`--resume` で再開します（セッションが存在しない場合はエラーになります）。または、現在のディレクトリで最も新しいセッションを `-c`/`--continue` で続けます。ID でない値は、現在のディレクトリのセッションのタイトルと、大文字小文字を無視して照合されます（重複がある場合は、手動で名前を変更した唯一の一致が優先され、残りの重複は ID つきでエラーになり、UUID の形の値は常に ID の経路を取ります）。スクリプトでは、JSON 出力（後述）のセッション ID を `-r` に渡してください。

`-s`/`--session-id` は、**UUID** で新しいセッションを**作成**するためにだけ使います（値が UUID でない場合、またはその ID のセッションが対象のセッションディレクトリにすでにある場合は、エラーになります）。既存のセッションを再開するものでは**ありません**。それは以前の、非公開の upsert の動作でした。代わりに `-r`/`-c` を使ってください。`-s` を `-r`/`-c` と組み合わせるのは、`--fork-session` も渡す場合に限られます（履歴を新しい ID にフォークし、任意の `-s` が子の UUID を指定します）。これは、Claude Code の上書き防止のモデルに合わせたものです（書き込み先の cwd でのクライアント側の事前確認。順次の利用は確実で、同じ ID の同時利用はベストエフォートです）。

セッション ID を読み取るには、JSON 出力を要求します。

```bash
crok -p "Hello" --output-format json | jq -r '.sessionId'
```

---

## エージェント stdio のセッション管理

ACP で構築する場合、セッションはプロトコルのメソッドで管理されます。

```typescript
// Create new session
const { sessionId } = await connection.request("session/new", {
  cwd: "/path/to/project",
  mcpServers: [],
});

// Load existing session
await connection.request("session/load", {
  sessionId: "existing-session-id",
  cwd: "/path/to/project",
  mcpServers: [],
});

// Change a live option (model or reasoning_effort).
// session/new and session/load already return the typed configOptions list.
await connection.request("session/set_config_option", {
  sessionId,
  configId: "model",
  value: { value: "grok-4.6" },
});
```

エージェントは、すべてのセッションの更新を自動的に永続化します。クライアントは、再接続して、ID で以前のセッションを読み込めます。オプションの ID、値の形、リーダーモードのスヌープについては、[エージェントモード](15-agent-mode.md#session-config-options)を参照してください。

---

## crok sessions サブコマンド

コマンドラインから、セッションを一覧表示または検索します。`crok sessions` にはサブコマンドが必要です。

```bash
# List recent sessions for the current directory
crok sessions list

# Limit the number of results (default 20)
crok sessions list --limit 50

# Search sessions by keyword (matches titles and prompts)
crok sessions search "rate limit"
```

`crok sessions list` は、現在の作業ディレクトリのセッションを、ワークツリーのラベルごとにグループ化して表示します。各行には、セッション ID、作成日と更新日、ソースの状態、要約が表示されます。`crok sessions search` は、ローカルの SQLite インデックスとリモートの結果を組み合わせます。

---

## crok usage サブコマンド

セッションの、永続化されたトークンとコストの使用量を表示します。セッションファイルを読む代わりに、これを使います。

```bash
# Session totals plus every recorded turn
crok usage <session-id>

# One turn
crok usage <session-id> 3
```

出力は、`sessionId`、`updatedAt`、`session`、`turns` を持つ JSON です。特定のターンでも、`turns` に 1 つの要素を持つ、同じエンベロープを使います。セッションの合計は、再開やフォークで引き継いだ履歴を含め、会話全体を対象とします。`costUsdTicks` は、1 USD あたり 10¹⁰ ティックです（ドルにするには `1e10` で割ります）。存在しないターン番号はエラーです。対話的なクレジットと請求は、TUI の `/usage` にあります。

---

## ワークツリーセッション

サブエージェントやセッションのフォークで作業するとき、Crok は、セッションごとに分離された git ワークツリーを作成できます。各ワークツリーは、作業ディレクトリの独自のコピーを持つので、あるセッションでのファイルの変更が、別のセッションに影響しません。

ワークツリーセッションは、`x.ai/git/worktree/*` の拡張メソッドを通じて内部的に管理されます。主な操作は次のとおりです。

- **作成**: 分離されたセッション用に、新しいワークツリーを作成する
- **適用**: ワークツリーの変更を、メインの作業ディレクトリにマージして戻す
- **削除**: セッションが終わったら、ワークツリーをクリーンアップする

新しいワークツリーでセッションを再開するには、`crok -w -r <session-id>` を使います。

`crok worktree create [NAME]` は、`crok -w [NAME]` が作成するのと同じワークツリーを、セッションを開始せずに作成します。セッションが開くはずだったディレクトリを表示します。そのパスが標準出力の唯一の出力なので、`cd "$(crok worktree create my-fix)"` が動作します。既定では、ワークツリーは HEAD から始まり、コミットしていない変更がコピーされます。ブランチ、タグ、コミットのクリーンなチェックアウトから始めるには、`--ref <ref>` を渡します。新しいワークツリーに、実行したディレクトリがない場合（それより前の `--ref` のチェックアウトや、無視されたディレクトリなど）は、コマンドがワークツリーのルートを表示します。

### Grove のリダイレクトを管理する

Grove のワークツリーは、`target` や `node_modules` のような、無視された成果物のディレクトリを、投影されたツリーの外のストレージにリダイレクトできます。リダイレクトのコマンドは、最初の引数にマウントのパスを取ります。

```bash
crok worktree redirect list /path/to/worktree
crok worktree redirect list /path/to/worktree --json
crok worktree redirect add /path/to/worktree target bind
crok worktree redirect del /path/to/worktree target
crok worktree redirect fixup /path/to/worktree
crok worktree redirect unmount /path/to/worktree target
```

`list` は、`repo_path`、`type`、`mechanism`、`target`、`source`、`state` を表示します。リポジトリ相対のパスなしで `unmount` を実行すると、そのマウントのすべてのリダイレクトが解除されます。Grove が所有する残骸を置き換えるには、`fixup --force` を使います。内容のある通常のディレクトリを拒否するには、`fixup --strict` を使います。


```bash
crok clone https://example.com/org/repo.git --redirect-ignored
crok clone https://example.com/org/repo.git \
  --redirect-ignored --redirect-dir build --redirect-dir '**/node_modules'
crok clone https://example.com/org/repo.git --no-redirects
```

`GROVE_REDIRECTS=0` は、引き続きランタイムのキルスイッチです。Crok は、このキルスイッチを、クローンのリダイレクトの選択として保存しません。

### ディスク使用量の確認

`crok du`（エイリアス: `crok disk-usage`）は、crok ホーム（`~/.crok`）がディスクで使っている量を報告します。トップレベルの各ディレクトリを大きい順に一覧表示し、続いて各ワークツリーを、サイズ、種類、経過時間、ラベル、パスとともに表示します。レジストリが追跡していないワークツリーは、`untracked` と表示されます。機械可読の同じレポートを得るには、`--json` を渡します。

```text
Disk usage for ~/.crok
    412.3 GB  worktrees
      1.2 GB  sessions
    412.0 MB  (top-level files)
    413.9 GB  total
  Worktree clones share storage with their source, so the total can exceed real disk use.

Worktrees
        SIZE  TYPE                AGE        LABEL  PATH
    380.0 GB  session             12d ago    my-fix ~/.crok/worktrees/xai/worktree-abc
     32.3 GB  untracked (session) 40d ago           ~/.crok/worktrees/xai/worktree-old

To reclaim space, run `crok worktree gc --max-age 7d --dry-run`, then the same command without `--dry-run`. Without `--max-age`, gc expires nothing, and it keeps a worktree whose work it cannot find elsewhere, naming each one.
Untracked rows are not in the registry, so gc never visits them. Remove one with `crok worktree rm --dry-run <path>`, then without `--dry-run`.
```

crok ホームの表の後に、`crok du` は **Redirections**、**Orphaned redirections**、**Unattributed redirect directories** を表示することがあります。これらのバイト数は、crok ホームの合計ではなく、Grove のエスケープジェイルにあります。スキャン結果が空の場合は、何も表示されません。有効なジェイルを解放するには、`crok worktree clean-artifacts` を使います。有効なジェイルと、確認済みの孤立したものをまとめて削除するには、`crok du --clean --yes` を使います。確認済みの孤立したものだけを削除するには、`crok du --clean-orphaned --yes` を使います。

`AGE` は、`crok worktree gc` が測る値です。ワークツリーが最後にアクセスされてからの時間、またはその方が新しい場合は、作成されてからの時間です。セッションとエージェントの活動はこれを更新しますが、そのディレクトリで開いたままのシェルやエディターは更新しません。追跡されていないワークツリーには、レジストリのエントリーがないので、経過時間は、その下にある最も新しいファイルから決まります。

サイズは、Unix では物理的なブロック数、それ以外では論理的なファイルサイズで、`crok worktree show` が報告するものと一致します。ワークツリーのクローンは、元とストレージを共有しますが、各コピーは全体が数えられるので、合計が `du -sh` と実際に使われている容量の両方を超えることがあります。合計がボリュームの使用済みの容量を超えると、レポートがそう伝えます。`--json` は、同じ数値を `volume_capacity_bytes` と `volume_available_bytes` で保持します。

レポートが測るのは、単一のファイルシステム、つまり crok ホームがあるものです。他のファイルシステムにあるディレクトリは、合計に含まれず、`other_filesystem_dirs` に数えられ、そのワークツリーの行のサイズには `-`（`--json` では `null`）が表示されます。`worktrees` を移したときのような、ディレクトリへのトップレベルのシンボリックリンクは、`unfollowed_dir_symlinks` に数えられます。その対象は合計に含まれませんが、その下の行のサイズは計測されます。レポートが読み取れなかったディレクトリとエントリーは、`unreadable_dirs` と `unstatable_entries` に数えられます。それぞれを特定するには、`RUST_LOG=debug crok du` を実行します。

`--json` のすべてのワークツリーの行は、unix 秒の `created_at`、`last_accessed_at`、`last_modified_at`、および `repo_name` と `git_ref` も持ちます。追跡されていない行では、レジストリのフィールドは `null` です。`git_ref` は、ワークツリーが登録されたときに記録されたブランチで、現在チェックアウトされているブランチではありません。

レジストリが利用できないときは、すべての行が `untracked` と表示され、レポートが理由を示します。`--json` の `registry` フィールドも、同じ値を持ちます。`read`、`absent`、`busy`、`unopenable`、`corrupt` のいずれかです。`busy` のレジストリは別のプロセスが保持しているので、再試行してください。`unopenable` は、権限または I/O の問題なので、ファイルを確認してください。削除が必要なのは、`corrupt` の場合だけです。レポートが示すファイルを削除してから、`crok worktree db rebuild` を実行します。

空き容量を取り戻すには、`crok worktree gc --max-age 7d` を実行します。指定した期間より古い、追跡されているワークツリーを削除します。`--max-age` がないと、gc は何も期限切れにせず、レジストリが追跡しているワークツリーだけを対象にします。追跡されていないワークツリーは、`crok worktree rm <path>` で削除します。どちらのコマンドも `--dry-run` を取り、実行する内容を報告します。gc は削除するワークツリーの数を数え、`rm` はパスを示します。

1 回の実行は、約 1 分で判断できる限りのワークツリーを判断します。同じ処理が、セッションの横でタイマーによって実行され、作業ツリー全体の読み取りは軽くないからです。届かなかったものは、`Not judged this pass` として数えられ、次の実行を待ちます。そのため、取り戻すものが多いマシンでは、その数がゼロになるまで gc を再び実行してください。

期限切れのワークツリーを削除する前に、gc は、削除が作業を失わせないかを確認します。コミットしていないファイル、追跡されていないファイル、無視されたファイル、どの残っている ref も保持していないコミット、そのワークツリーの git ディレクトリにだけ保存されている状態です。確認できないワークツリーも、保持されます。レポートは、保持されたワークツリーの数と理由を、動作中のプロセスが止めたものとは別に示します。`--force` は確認をスキップせず、`crok worktree rm` は確認を適用しません。指定したパスを削除します。

無視されたファイルは、作業として数えられますが、例外が 1 つあります。リポジトリ自身の無視ルールが除外しているディレクトリで、ツールのキャッシュタグを持つか、その出力ディレクトリのような名前（`target`、`node_modules`、`.venv` など）が付いているものです。名前だけでは決して十分ではないので、誰も除外していない手書きの `build/` は、引き続きワークツリーを保持します。

ワークツリー自身の reflog だけが指しているコミット（`reset --hard` やアメンドで残るもの）には、そのワークツリーの元のリポジトリの `refs/grok/reclaimed/<worktree>/<commit>` の下に、永続的な名前が付けられます。Git は、プルーニングの際に reflog を到達可能性として数えるので、その名前がなければ、ワークツリーの削除がそのコミットを到達不能にしてしまいます。復元するには、`git log refs/grok/reclaimed/` と `git branch <name> <commit>` を使います。

これらの名前は、積み重なりません。gc の各パスは、もう何も保持していないものを削除します。コミットが、実際の ref から到達可能になったか、30 日より古くなったものです。レポートは、それらを `names_collected` として数えます。

---

## セッションのストレージの詳細

### 永続化の形式

Crok は、会話を、改行区切りの JSON（JSONL）として保存します。`updates.jsonl` の各行は、それ自体で完結した、ACP のセッション更新イベントです。この形式は、次のことをサポートします。

- 増分の書き込み（セッション中は追記のみ）
- 効率的なストリーミング読み取り（セッションの復元用）
- 簡単なデバッグ（各行が有効な JSON）

より小さな状態ファイル（`summary.json`、`plan.json`、`signals.json`）は、JSONL ではなく通常の JSON です。セッションの内容については、JSONL が信頼できる情報源です。`crok sessions search` は、さらに、高速なキーワード検索のため、セッションのタイトルとプロンプトに対するローカルの SQLite FTS5 インデックスを保持します。

### セッションのメタデータ

`summary.json` は、とりわけ次のフィールドを記録します。

- `info`: セッション ID と作業ディレクトリ
- `session_summary` と `generated_title`: セッションの要約と、モデルが生成したタイトル
- `title_is_manual`: 手動の `/rename` でタイトルが設定された場合は true（自動生成はそれに手を触れません）
- `created_at` と `updated_at`: 作成と最終更新のタイムスタンプ
- `num_messages` と `num_chat_messages`: 更新とチャットメッセージの数
- `current_model_id`: 使用中のモデル
- `parent_session_id`: フォークまたは復元の元のセッション
- `agent_name`: 名前つきのエージェントは、これだけを永続化します。インラインの `--agent-profile` のセッションは、`agent_profile` の JSON も永続化します
- `last_turn_summary`: 直近のターンの、ごく短い要約
- `last_recap`: 最新のセッションのリキャップの、上限つきのプレビュー

### ディスク使用量

長いセッションでは、セッションの履歴（`updates.jsonl`、`chat_history.jsonl`）がディスク使用量の大半を占めます。履歴のサイズを減らすには、`/compact` を使います。

---

## ヒント

- 現在のコンテキストがもう関係ないときは、`/new` で新しく始めます。
- 長いセッションでは、コンテキストウィンドウを有効に保つため、`/compact` を先回りして使います。
- 間違いを取り消すには、`/rewind` を使います。会話を以前のターンまで巻き戻します（削除されたターンのファイルの変更は、そのまま残ります）。
- ヘッドレスモードでは、JSON 出力から `sessionId` を取得して `-r` に渡すと、コンテキストを維持する複数ステップの自動化を構築できます。
- コンテキストウィンドウをどれだけ使ったかは、`/session-info` で確認します。
