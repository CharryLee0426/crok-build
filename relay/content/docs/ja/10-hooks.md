# フック

フックを使うと、Crok のセッションの要所でスクリプトを実行したり、HTTP リクエストを送信したりできます。タスクの自動化、安全性のチェックの強制、アクティビティのログ記録、通知の送信、自作ツールとの連携に使えます。

---

## フックとは

フックは、特定のライフサイクルイベントが発生したときに Crok が呼び出す、シェルコマンドまたは HTTP エンドポイントです。フックでできること:

- **アクションをブロックする**: `PreToolUse` フックは、危険なコマンドを実行前に拒否できます。
- **エージェントを作業させ続ける**: `Stop` フックは、条件が満たされる (たとえばテストスイートが通る) まで、エージェントがターンを終えるのをブロックし、その理由をモデルに返せます。
- **イベントに反応する**: `PostToolUse` フックは、すべてのツール実行をファイルに記録できます。
- **実行後に呼び出しを補正する**: `PostToolUse` フックは、ツールの結果が何を意味するかをモデルに伝えたり、モデルが読む出力を置き換えたりできます。たとえばシークレットを伏せたり、長大なログ行を切り詰めたりしますが、本来の結果は記録に残ります。
- **コンテキストを整える**: `SessionStart` フックは、環境変数をエクスポートしたり、セットアップスクリプトを実行したりできます。

---

## よくある用途

- **安全のためのガード**: `rm -rf /` のようなコマンドを、実行前にブロックします。
- **監査ログ**: ツールの使用とセッションを、ファイルや外部サービスに記録します。
- **通知**: タスクが終わったらメッセージを送ります。
- **自動フォーマット**: 編集のあとで `cargo fmt` や `prettier` を実行します。
- **環境のセットアップ**: セッションの開始時に変数をエクスポートします。
- **カスタムワークフロー**: 特定のイベントで、ビルド、テスト、デプロイを起動します。

---

## クイックスタート

1. フックのディレクトリを作成します:

   ```sh
   mkdir -p ~/.crok/hooks
   ```

2. フックのファイルを作成します (例: `~/.crok/hooks/session-start.json`):

   ```json
   {
     "hooks": {
       "SessionStart": [
         {
           "hooks": [
             { "type": "command", "command": "echo 'Crok session started in '$(pwd)" }
           ]
         }
       ]
     }
   }
   ```

3. Crok のセッションを開始 (または再起動) します。フックは `SessionStart` で自動的に実行されます。

4. VS Code 系以外のターミナルでは `Ctrl+L` を押して (どこでも `/hooks` を実行しても構いません。VS Code 系ではこちらを推奨)、Hooks タブで読み込まれたことを確認します。

---

## フックの場所

フックは複数の場所から検出されます (すべてマージされます):

| スコープ | パス | 信頼が必要か | 備考 |
|-------|------|----------|-------|
| グローバル | `~/.crok/hooks/*.json` | 常に信頼 | 個人のフック |
| グローバル | `~/.claude/settings.json` (と `settings.local.json`) | 常に信頼 | Claude Code 互換 (設定可能) |
| グローバル | `~/.cursor/hooks.json` | 常に信頼 | Cursor 互換 (設定可能) |
| プロジェクト | `<project>/.grok/hooks/*.json` | 信頼が必要 | リポジトリごとの自動化 |
| プロジェクト | `<project>/.claude/settings.json` (と `settings.local.json`) | 信頼が必要 | Claude 互換 (設定可能) |
| プロジェクト | `<project>/.cursor/hooks.json` | 信頼が必要 | Cursor 互換 (設定可能) |
| 設定 | `~/.crok/config.toml` | 常に信頼 | ほかの設定と並べて書く自分のフック |
| 設定 | `managed_config.toml` (`$CROK_HOME` と `/etc/grok`) | 常に信頼 | 組織が配布するフック (サーバー同期とデバイス上) |
| 設定 | `requirements.toml` (署名付きキャッシュと `/etc/grok`) | 常に信頼 | 組織が強制するフック。[強制されるフック](#enforced-hooks) を参照 |
| プラグイン | インストール済みプラグインに同梱 | プラグインごと | チームで共有するフック |

設定ファイルのフックは、組織がすでに管理している同じ TOML に置かれます。形式は [設定ファイルのフック](#hooks-in-config-files) を参照してください。互換性のあるベンダーのフックの出どころは、デフォルトでスキャンされます。特定のベンダーのスキャンを無効にするには、`~/.crok/config.toml` で `[compat.<vendor>] hooks = false` を設定するか、対応する環境変数を設定します。詳しくは [設定](05-configuration.md#harness-compatibility) を参照してください。

**プロジェクトを信頼する**: フックのあるプロジェクトを初めて開いたときは、プロジェクトのフックが実行される前に、そのプロジェクトを信頼する必要があります。それまでは、黙ってスキップされます。信頼を与えるには `/hooks-trust` を実行する (または `--trust` を付けて起動する) と、その決定は統合されたフォルダー信頼ストア (`~/.crok/trusted_folders.toml`) に記録されます。これは、リポジトリローカルの MCP/LSP サーバーを管理するのと同じゲートです。`~/.crok/hooks/` のグローバルフックは常に信頼され、エントリは不要です。これにより、信頼できないリポジトリが任意のコードを実行するのを防ぎます。

フックはフォルダー信頼に統合されているため、`--trust` / `/hooks-trust` で許可すると、そのフォルダーが **MCP、LSP、フック、プロジェクトの指示、プロジェクトのスキル** の全部について同時に信頼され、同じリポジトリのサブディレクトリにも及びます。そのフォルダー配下の入れ子の git チェックアウトは別のワークスペースで、対象外です。逆に、フォルダー信頼を無効にする (`CROK_FOLDER_TRUST=0` または `[folder_trust] enabled = false`) と、それらの要素のゲートがまとめて外れます。

---

## フックイベント

イベントは 3 つの頻度で発生します。セッションごとに 1 回 (`SessionStart`、`SessionEnd`)、ターンごとに 1 回 (`UserPromptSubmit`、`Stop`、`StopFailure`)、そしてターン内のすべてのツール呼び出しごと (`PreToolUse`、`PostToolUse`、`PostToolUseFailure`) です。

| イベント | 発生するタイミング | ブロックできるか |
|-------|---------------|-----------|
| `SessionStart` | セッションが開始したとき。サブエージェント自身のセッションでは発生しません。 | いいえ |
| `UserPromptSubmit` | プロンプトを送信したとき。 | はい: プロンプトをブロックできます |
| `PreToolUse` | ツールが実行される直前。 | はい: 拒否できます |
| `PostToolUse` | ツールの実行が終わったとき (`run_terminal_command` の非ゼロ終了のような組み込みの論理エラーを含みます。ディスパッチの失敗や MCP のエラー結果では、代わりに `PostToolUseFailure` が発生します)。 | いいえ。ただし、モデルにフィードバックを返したり、モデルが見る出力を置き換えたりできます |
| `PostToolUseFailure` | ツールのディスパッチに失敗したとき、または MCP ツールがエラー結果を返したとき。 | いいえ。ただし、モデルに `additionalContext` を返せます |
| `PermissionDenied` | 権限システムがツール呼び出しを拒否したとき。 | いいえ |
| `Stop` | エージェントのターンが正常な完了で終わったとき (割り込みでは、代わりに `StopCancelled` が発生します)。 | はい: 停止をブロックできます |
| `StopFailure` | API エラーでターンが終わったとき。 | いいえ |
| `StopCancelled` | ターンが完了せずに終わったとき、`Stop` の代わりに実行されます。ユーザーの割り込み (Ctrl+C / クライアントの停止)、拒否された権限プロンプト、`--max-turns` の上限、進捗のない中断などです。 | いいえ |
| `Notification` | ユーザーの注意を引くイベント (`idle_prompt`、`permission_prompt`、`task_complete` など)。 | いいえ |
| `SubagentStart` | サブエージェントが開始したとき。 | いいえ |
| `SubagentStop` | サブエージェントのターンが終わったとき (サブエージェント内で 1 回発生し、停止の決定を制御できます)。 | はい: 停止をブロックできます |
| `PreCompact` | 会話の圧縮が実行される直前。 | いいえ |
| `PostCompact` | 会話の圧縮が完了したとき。 | いいえ |
| `SessionEnd` | セッションが終了したとき。子セッションでは `subagentType` を持つので、ホストは子の終了処理と自分自身の終了処理を区別できます。 | いいえ |

`SubagentEnd` は `SubagentStop` の別名として受け付けられます。`PreToolUse` はツール呼び出しを、`UserPromptSubmit` はプロンプトを (後述)、`Stop`/`SubagentStop` はエージェントの停止を ([Stop の決定制御](#stop-decision-control) を参照) ブロックできます。`PostToolUse` は何かをブロックするには遅すぎますが、その stdout は読まれます。モデルにフィードバックを返したり、モデルが見るツール出力を置き換えたりできます ([PostToolUse の出力](#posttooluse-output) を参照)。それ以外のイベントはすべてパッシブです。

### UserPromptSubmit の決定制御

`UserPromptSubmit` フックは、プロンプトを拒否できます。終了コード 2 でブロックされ (stderr がメッセージになります)、どの終了コードでも、stdout の JSON `{"decision": "block", "reason": "..."}` でもブロックされます。理由はあなたに表示され、モデルのコンテキストに追加されることはありません。ブロックできるのは、あなたが入力したプロンプトだけです。自動起床のターン (タスクやサブエージェントの完了、スケジューラーの発火) とサブエージェントのセッションでは、フックは観測のみで実行されます。このイベントのデフォルトのタイムアウトは 30 秒です。タイムアウトまたはクラッシュしたフックはフェイルオープンになり、プロンプトは続行されます。

ブロックのあとは、ブロックされたプロンプトの後ろにすでにキューされているプロンプトは自動実行されません。あなたが操作する (プロンプトを送信する、またはキューの行を編集 / 削除 / 並べ替え / 強制実行する) までキューは保留されます。ブロックされたプロンプトは記録されません。以降のターンでモデルが見る会話履歴にも、ディスク上のセッション記録にも、セッションの要約にも入りません。ライブのスクロールバックには表示されたままで、キューの先頭に保持されるので、編集、再送、破棄ができます。ただし、セッションを再起動すると、何も保存されていないために、ブロックされた吹き出しはスクロールバックから消えます。意図的な例外が 1 つあります。クライアントのローカルなプロンプト履歴 (上矢印による呼び出し) は、フックが実行される前の送信時に記録されるため、テキストが残り、破棄したプロンプトも復元できます。現時点の制限が 1 つあります。許可したフックの stdout は破棄されます (`additionalContext` はありません)。

### Cursor フックの互換性

Crok は Cursor のキャメルケースのフックイベント名を受け付けるので、`~/.cursor/hooks.json` はそのまま読み込まれます:

| Cursor のイベント | 対応先 |
|---|---|
| `sessionStart`、`sessionEnd` | `SessionStart`、`SessionEnd` |
| `preToolUse`、`postToolUse`、`postToolUseFailure` | `PreToolUse`、`PostToolUse`、`PostToolUseFailure` |
| `beforeShellExecution`、`beforeMCPExecution`、`beforeReadFile` | `PreToolUse` |
| `afterShellExecution`、`afterMCPExecution`、`afterFileEdit` | `PostToolUse` |
| `afterAgentResponse`、`afterAgentThought` | `PostToolUse` |
| `beforeSubmitPrompt` | `UserPromptSubmit` |
| `subagentStart`、`subagentStop` | `SubagentStart`、`SubagentStop` |
| `preCompact`、`stop` | `PreCompact`、`Stop` |

Cursor の操作ごとのフック (`beforeShellExecution`、`afterFileEdit` など) は、汎用の `PreToolUse`/`PostToolUse` イベントに対応します。フックのスクリプトは JSON の入力でツール名を受け取るので、それに応じてフィルターするか、`matcher` フィールドを使えます。

---

## フックの JSON 形式

各 `.json` ファイルは、複数のイベントのフックを定義できます:

```json
{
  "hooks": {
    "PreToolUse": [
      {
        "matcher": "Bash",
        "hooks": [
          { "type": "command", "command": "bin/safety-check.sh", "timeout": 10 }
        ]
      }
    ],
    "PostToolUse": [
      {
        "hooks": [
          { "type": "command", "command": "bin/log-activity.sh" }
        ]
      }
    ]
  }
}
```

### 主なフィールド

- **イベント名** (トップレベルのキー): [フックイベント](#hook-events) に挙げたいずれかのイベントです。Crok は認識できないイベント名をスキップするので、共有された Claude や Cursor の設定ファイルもそのまま読み込めます。
- **matcher** (任意): どの呼び出しでフックを起動するかを選ぶ正規表現です。何を照合するかはイベントによって異なります。ツールイベント (`PreToolUse`、`PostToolUse`、`PostToolUseFailure`、`PermissionDenied`) ではツール名、`Notification` では通知の種類、`SubagentStart`/`SubagentStop` ではサブエージェントの種類 (例: `explore`)、`SessionStart` では開始のきっかけ (`startup`、`resume` など)、`SessionEnd` では終了の理由、`PreCompact`/`PostCompact` では圧縮のトリガー (`manual` または `auto`)、`StopFailure` ではエラーの種類 (`rate_limit`、`authentication_failed`、`invalid_request`、`server_error`、`max_output_tokens`、`unknown`)、`StopCancelled` では理由 (`user_interrupt`、`permission_rejected`、`permission_cancelled`、`max_turns`、`no_progress`、`unknown`) です。`Stop` や `UserPromptSubmit` の matcher は、警告とともに無視されます (これらのイベントは常に発生します)。空または省略した matcher は、すべてに一致します。考え終わりのチャイムを鳴らしたいときは、`Notification` の `matcher` を `idle_prompt` に設定します (ターンの終了のあと、一定時間のアイドルで発生します)。`permission_prompt` は、権限の UI が実際に待機しているときにだけ発生します。matcher は実際のツール名を照合します。内部の `use_tool` ディスパッチャー経由の MCP 呼び出しは、修飾された `server__tool` 名 (例: `linear__save_issue`) で現れるので、ディスパッチャー名ではなく、そちらで一致させてください。
- **type**: `"command"` (スクリプトまたはシェルのワンライナーを実行) または `"http"` (イベントを URL に POST) です。
- **command**: 実行ファイルのパス (JSON ファイルからの相対パス)、またはインラインのシェルコマンドです。
- **timeout**: フックを強制終了するまでの秒数です (デフォルト: 5 秒。`Stop`/`SubagentStop`/`PostToolUse` のゲートは 600 秒)。フックの失敗 (タイムアウト、クラッシュ、不正な出力、必須の環境変数の欠落) はすべてフェイルオープンです。失敗は UI のスクロールバックのために記録されますが、ツール呼び出しはブロックされません。ツール呼び出しをブロックするのは、フックが返す明示的な `deny` の決定だけです。

### ツール名のエイリアス

`matcher` では、Claude から移行したフックが正しく発火するよう、Crok が Claude 形式のツール名を自身のものに対応づけます。主なエイリアス:

- `Bash` → `run_terminal_command`
- `Read` → `read_file`
- `Edit`、`Write`、`MultiEdit` → `search_replace`
- `Grep` → `grep`
- `Glob` と `ListDir` → `list_dir`
- `WebSearch` → `web_search`
- `Task` → `spawn_subagent`

matcher は元の名前も保持するので、`Bash` は `Bash` と `run_terminal_command` の両方に一致します。

---

## フックの解決のしかた

イベントが発生すると、Crok は 4 つのステップで解決します:

1. **一致するグループを選ぶ。** そのイベントについて、`matcher` がイベントのフィールドに一致する各 matcher グループが実行されます。matcher は、ツールイベントではツール名、`Notification` では通知の種類、というように照合します ([主なフィールド](#key-fields) を参照)。空または省略した matcher は、すべてに一致します。
2. **ハンドラーを順に実行する。** 選ばれたグループのハンドラーは設定の順に実行され、それぞれがイベントを stdin の JSON として受け取り、どれかが `deny` を返す (チェーンが止まる) まで続きます。異なる出どころ (グローバル、プロジェクト、プラグイン、設定) のハンドラーはマージされ、同一のハンドラーは重複排除されます。すべてのハンドラーはモデルの元のツール入力を見ます。`PreToolUse` の `updatedInput` は、すべてのハンドラーが終わってから適用されるので、あるハンドラーがほかのハンドラーの書き換えを見ることはありません (最後の書き換えが優先されます)。
3. **決定を適用する。** `PreToolUse` のゲートでは、最初の `deny` が呼び出しをブロックしてその理由がモデルに示され、`updatedInput` はツールの入力を書き換え、それ以外は呼び出しが続行されます。`Stop` と `SubagentStop` では、`block` がエージェントを作業させ続けます。`PostToolUse` ではツールがすでに実行済みなので何もブロックされず、すべてのフックが実行されます。`block` の理由と `additionalContext` はツールの結果とともにモデルに届けられ、出力の置き換えはモデルが見るその結果のコピーを書き換えます。それ以外のイベントはすべてパッシブで、出力は記録されますが制御フローは変わりません。
4. **フェイルオープン。** タイムアウト、クラッシュ、不正な出力を出したハンドラーはスクロールバックに記録されますが、アクションをブロックすることはありません。唯一の例外は、ツールのスキーマに合わない `PreToolUse` の `updatedInput` です。その書き換えは安全に実行できないため、呼び出しはブロックされ、入力不正のエラーとして報告されます。それ以外では、明示的な `deny` だけがツール呼び出しをブロックします。

---

## 設定ファイルのフック

フックは、Crok の設定に直接置くこともできます。チームは、別の JSON ファイルを配布する代わりに、ほかの設定と一緒にフックを配布できます。同じ `hooks` オブジェクトが、3 つの TOML ファイルから読み込まれます:

| ファイル | 階層 | 設定する人 |
|------|------|-------------|
| `~/.crok/config.toml` | ユーザー | あなた |
| `managed_config.toml` (`$CROK_HOME`、`/etc/grok`) | 管理 / システム | 組織 |
| `requirements.toml` (`$CROK_HOME` の署名付きキャッシュ、`/etc/grok`) | 要件 | 組織 |

この TOML は JSON のフックオブジェクトと構造がまったく同じなので、既存のフックはそのまま書き換えられます:

```toml
[[hooks.PreToolUse]]
matcher = "Bash|Write|Edit"
hooks = [
  { type = "command", command = "/opt/guard/pretooluse.sh", timeout = 10 },
]
```

各 matcher グループは、任意の `matcher` と、ハンドラーの内側の `hooks` 配列を持つ `[[hooks.<Event>]]` エントリです。ハンドラーのフィールド (`type`、`command`、`url`、`timeout`、`env`) とイベント名は、[JSON 形式](#the-hook-json-format) とまったく同じです。

TOML には、内側のハンドラーを書く等価な記法が 2 つあり、どちらも同一の構造にパースされます。上に示したインラインテーブルの配列を推奨します。ハンドラーが 1 つという一般的なケースでは、もっとも読みやすい形式です。入れ子のテーブルの配列の形式も受け付けられます:

```toml
[[hooks.PreToolUse]]
matcher = "Bash|Write|Edit"
[[hooks.PreToolUse.hooks]]
type = "command"
command = "/opt/guard/pretooluse.sh"
timeout = 10
```

ハンドラーごとに `[[hooks.<Event>.hooks]]` ヘッダーを繰り返さずに済むよう、インライン形式を推奨します。

- **階層をまたいで加算される。** すべての階層のフックが実行されます。優先度の低い階層はフックを追加しますが、ほかの階層のブロックを置き換えることはありません。複数の階層で同一に定義されたフックは重複排除され、もっとも権限の高いコピーが残ります。
- **出どころのラベル。** 設定のフックは、`/hooks` に出どころのタグ (`managed:`、`requirements/signed:`、`requirements/user:`、`user:` など) 付きで表示されるので、どの階層が追加したものかがわかります。
- **読み込み時の展開なし。** `command` や `url` にあるリテラルの `${VAR}` は、JSON のフックファイルと同じ意味で、そのままフックのランナーに渡されます。展開は、ランナーが 1 回だけ行います。

### 強制されるフック

組織が管理する設定の階層から来たフックは強制されます。`/hooks` で `[policy]` のバッジが付き、`Space` では無効にできず、`~/.crok/disabled-hooks` にエントリがあってもスキップされず、その出どころを削除することもできません。該当する階層は 2 つです:

- root が所有するシステムファイル `/etc/grok/requirements.toml` と `/etc/grok/managed_config.toml` (`requirements/system:` と `system_managed:` の名前)。
- デプロイの同期が書き込む `~/.crok/requirements.toml`。そのバイト列が、サーバーが送った署名付きポリシーと一致している間に限ります (`requirements/signed:` の名前)。ファイルが編集されたり、署名ファイルがないか読めなかったりすると、そのフックはあなた自身のもの (`requirements/user:` の名前) として読み込まれ、再び無効にできます。読めない `requirements.toml` からは、フックは読み込まれません。ファイルをそのまま保つ必要がある組織は、同じ requirements に `fail_closed = true` を設定します。これにより、編集されたコピーや署名の欠落があると、起動を拒否します (読めないファイルは読み取りエラーなので、起動はします)。[設定](26-config-reference.md#requirementstoml) を参照してください。

`~/.crok/managed_config.toml` と `~/.crok/config.toml` のフックは、配布であって強制ではありません。無効にできます。

### 管理されたフックのみを許可する

組織は、マシンを、自らが強制するフックだけに制限できます:

```toml
# /etc/grok/requirements.toml
allow_managed_hooks_only = true
```

これを設定すると:

- **実行されるもの。** [強制されるフック](#enforced-hooks) だけです。root が所有する `/etc/grok/requirements.toml` と `/etc/grok/managed_config.toml` のフック、および同期された `~/.crok/requirements.toml` のフックで、署名と一致している間に限ります。編集された同期ファイルは、あなた自身のフックとして読み込まれ、このピンによってスキップされます。
- **スキップされるもの。** それ以外のすべてのフックが、ディスパッチ時にスキップされます。`~/.crok/hooks`、すべての `~/.crok/*.toml` ファイル、プロジェクトのフック、プラグインのフック、エージェントのフロントマターのフック、Claude と Cursor の互換ファイルです。`/hooks` では `[disabled]` と表示され、有効にしようとすると拒否されます (「Hooks outside managed policy are disabled by your organization.」)。`crok inspect` は、ピンを設定したファイルを示します。
- **引き続き実行されるもの。** 埋め込み側のクライアント (IDE やデスクトップアプリ) が ACP 経由で登録するフックです。Claude Code の `allowManagedHooksOnly` と同じです。ページャーの `[[ui.notifications.hooks]]` コマンドは、別の仕組みです。
- **Windows。** root が所有する階層がない (`/etc/grok` がない) ため、署名付きの同期された `requirements.toml` のフックと ACP クライアントのフックだけが引き続き実行されます。

このキーは、厳しくする方向のみのポリシーのピンです。ネイティブのポリシー階層 (`$CROK_HOME` や `/etc/grok` の `requirements.toml` または `managed_config.toml`、あるいは macOS の MDM) か、Claude の `managed-settings.json` のどれでも設定でき、キャメルケースの `allowManagedHooksOnly` もどこでも受け付けられ、どの階層もこれを解除できず、真偽値以外の値でも有効になります。ほかのポリシーのピンと同様、起動時に 1 回だけ読み込まれるため、セッション中に追加したピンは、`/hooks` の再読み込みではなく、次の起動で適用されます。`crok inspect` は、これを **Enforced by policy** のもとに「Hooks outside managed policy disabled」として、設定したファイルとともに一覧表示します。

---

## フックスクリプトを書く

### 入力

イベントは、**stdin** に JSON として送られます (たとえば `PreToolUse` イベント。ペイロードには、常に `toolUseId` と `toolInputTruncated` も含まれます):

```json
{
  "hookEventName": "pre_tool_use",
  "hook_event_name": "PreToolUse",
  "sessionId": "abc-123",
  "cwd": "/Users/you/project",
  "workspaceRoot": "/Users/you/project",
  "permissionMode": "default",
  "toolName": "run_terminal_command",
  "toolInput": { "command": "npm test" },
  "timestamp": "2026-04-14T12:00:00Z"
}
```

すべてのイベントに共通のフィールドがあります。`hookEventName`、`sessionId`、`cwd`、`workspaceRoot`、`timestamp`、`permissionMode` (`default`、`auto`、`plan`、`bypassPermissions` のいずれか)、`promptId` (イベントが属するターン。セッション単位のイベントにはありません) です。上の `toolName` のような、イベント固有のフィールドもあります。`hook_event_name` (スネークケースのキー) には Claude のパスカルケースの値が、`hookEventName` (キャメルケースのキー) には crok のスネークケースの値が入ります。

### 出力 (ブロックするフック)

`PreToolUse` フックでは、**stdout** に JSON を書き出します:

- **許可**: `{"decision": "allow"}`
- **拒否**: `{"decision": "deny", "reason": "Unsafe command detected"}`
- **ユーザーに尋ねる**: `{"decision": "ask", "reason": "Confirm this deploy"}`
- **意見を述べない**: `{"decision": "defer"}`
- **ツールの入力を書き換える**: `{"hookSpecificOutput": {"hookEventName": "PreToolUse", "updatedInput": {"command": "npm test"}}}`
- **モデルに何かを伝える**: `{"hookSpecificOutput": {"hookEventName": "PreToolUse", "additionalContext": "This repo builds with xb, not cargo"}}`

決定は、トップレベルの `decision` としても、`hookSpecificOutput.permissionDecision` としても書けます。どちらも `allow`、`deny`、`ask`、`defer` を受け付け (従来の `approve` と `block` の表記も使えます)、それぞれに専用の理由フィールド (`reason` と `permissionDecisionReason`) があります。正規の `permissionDecision` があればそれが決定し、トップレベルの `decision` は、それがないときだけ適用されます。拒否または確認のメッセージは、`permissionDecisionReason` があればそれ、なければ `reason` です。`allow` が意味するのは「ブロックしない」だけで、本来ユーザーに尋ねる呼び出しを自動承認するものではありません。この集合にない決定の値はフックの失敗で、フェイルオープンになります。ただしフックが終了コード 2 でも終了した場合は、拒否が成立し、その理由に誤りが記されます。

`ask` を返すと、呼び出しは権限プロンプトに届きます。本来は尋ねずに承認していたはずのもの (常に承認するモード、auto モード、保存済みの「常に許可」、安全なコマンド) は一切適用されず、プロンプトにはあなたのフックの名前と理由が表示されます。2 回目のプロンプトが出ることはありません。もともと尋ねられるはずだった場合は、ask はそのプロンプトのラベルを付け替えるだけです。承認すれば実行され、拒否すれば通常の権限の拒否としてブロックされます。完全な常に承認 / YOLO モード (すべてのプロンプトに自動で答える) で動くクライアントは、Claude Code の `bypassPermissions` と同様、それでも呼び出しを自動承認します。ask が上書きするのは、マネージャーの常に承認、auto、保存済みの許可、安全なコマンドの経路であって、すべてのプロンプトを一括で承認するクライアントではありません。

`ask` は何も広げられないので、権限ポリシーの拒否、auto モードのブロック、プランモードは、引き続き呼び出しを決定します。auto モードでは、フックの `ask` でも、プロンプトが表示される前に分類器が実行されます。分類器が呼び出しを拒否することはありえますが、フックが尋ねた呼び出しを、黙って承認することはありません。`dontAsk` モードは、プロンプトが必要になるものをすべて拒否するので、そこでは ask によって、承認されるはずだった呼び出しが拒否になります。

ask、defer、`additionalContext` の送信ができるのは、設定ファイルで構成されたフック (コマンドと HTTP のフック) だけです。grok-agent-sdk 経由で登録された `PreToolUse` フックは allow または deny だけができ、残りは捨てられます。そこでの `ask` や `defer` は、呼び出しを通常の権限フローに任せ、認識されない決定としてログに記録されます。また `additionalContext` はモデルに届きません。

`updatedInput` は、ツールの実行前にその入力を黙って置き換えます。モデルには伝えられず、スクロールバックにも何も書かれないので、書き換えの唯一の兆候は書き換えられた引数そのものです。呼び出しが権限プロンプトに届けば、ユーザーはそれを目にします。プランモードのゲート、権限プロンプト、ツール自身、そのあとの `PostToolUse` のペイロードのすべてが、書き換えられた入力を見るので、フックは呼び出しを許可または拒否するだけでなく、正規化や堅牢化もできます。フックはプランモードのゲートより前に実行されるため、副作用のあるフックは、あとでプランモードが呼び出しを拒否した場合でも発火します。

値は JSON オブジェクトでなければならず、オブジェクト以外はフックの失敗になります。書き換えられた入力がツールのスキーマに合わない場合、元の入力に戻るのではなく、呼び出しはフックによる拒否としてブロックされます (スクロールバックの注釈にフック名が出ます)。書き換えで変えられるのは呼び出しの引数であって、どのツールが実行されるかではないので、`use_tool` 呼び出しの対象を付け替える書き換えもブロックされます。非ゼロで終了したフックは、`deny` は保持しますが、`updatedInput` と `additionalContext` は失います。

`deny` は、あらゆる `updatedInput` を破棄します。複数のフックが `updatedInput` を返した場合は、最後のものが優先されます。`decision` を省略して `updatedInput` を返すと、呼び出しは許可され、書き換えが適用されます。

`defer` は、呼び出しをブロックも承認もしません。呼び出しは、あなたのフックが回答しなかった場合とまったく同じように、通常の権限フローをたどり、フックの名前を挙げた警告がログに出ます。同時に送ったほかのものにも作用しません。`defer` と一緒に送られた `updatedInput` や `additionalContext` は無視され、ログに名前が記録されます。複数のフックの間では、`defer` は `ask` より下位なので、あるフックが defer し、別のフックが ask した場合、crok はプロンプトを表示します。

`additionalContext` は、モデルへのメモです。これは、呼び出しが実行されたあと (前ではなく) に、その呼び出しが属するバッチの結果とともに届き、ハーネスのリマインダータグ (デフォルトは `<system-reminder>`) で囲まれ、書いたフックの名前が付くので、モデルはあなたのテキストとユーザーのテキストを区別できます。送ったフックのものはすべて、フックが実行された順に届けられます (最後の書き込みが優先される `updatedInput` とは異なります)。`deny` では呼び出しが実行されないため、すべてが破棄され、破棄がログに記録されます。10,000 文字を超えるテキストは切り詰められ、これは `Stop` のフィードバックと同じ上限です。

### PostToolUse の出力

`PostToolUse` はツールが終了したあとに実行されるので、何もブロックしません。それでも stdout は読まれます。次にモデルが何を見るかを決めるからです。**stdout** に JSON を書き出します:

```json
{
  "decision": "block",
  "reason": "The diff still contains a debug print",
  "hookSpecificOutput": {
    "hookEventName": "PostToolUse",
    "additionalContext": "This file is generated; edit the template instead",
    "updatedToolOutput": { "type": "Bash", "command": "…", "exit_code": 0, "output_for_prompt": "[redacted]" }
  }
}
```

| フィールド | 効果 |
|-------|--------|
| `decision: "block"` + `reason` | `reason` を、ツールの結果の隣でモデルに届けます。ツール自身の出力も引き続き届きます。「block」は「何かがおかしいとモデルに伝える」という意味で、「呼び出しを止める」ではありません。 |
| `additionalContext` | ツールの結果の隣に、モデルへのメモを追加します。 |
| `updatedToolOutput` | モデルが見る結果のコピーを置き換えます。汎用のキーで、すべてのツールで動作します。 |
| `updatedMCPToolOutput` | `updatedToolOutput` の MCP 専用の別名です。組み込みツールでは無視されます。 |

- **配信。** block の理由と `additionalContext` は、ツールの結果のあとに、ハーネスのリマインダータグで囲まれ、書いたフックの名前が付いて届くので、モデルは同じターンで対応できます。すべてのフックの block の理由と `additionalContext` が、フックが実行された順に届けられるため、あるフックの指摘がほかのフックのものを押しのけることはありません。置き換えだけが最後の書き込みの優先です。2 つのフックが置き換えを返した場合は、最後のものが残り、破棄されたものがログに記録されます。
- **`updatedToolOutput` を組み立てる。** 組み込みツールでは、実行されたツールに対する crok 自身の出力の形式 (`{"type": "Bash", …}` のようなタグ付きのオブジェクト) を持つ必要があります。イベントが渡した `toolResult` を取り、編集して返してください。それがまさに、検証される形式です。パースに失敗する、または別のツールの出力としてパースされる置き換えは無視されて元のものが残りますが、フックの実行は理由付きで `Failed` と記録されます。したがって、終了コード 0 なのに「failed」と表示されるフックは、置き換えが破棄されたことを報告しているのであって、実行されなかったことを報告しているのではありません。`decision` の綴りの誤り (有効なのは `"block"` だけ) も、同じように報告されます。まず `toolResultTruncated` を確認してください。サイズが大きすぎるペイロードは、単なる文字列としてフックに届き、そのまま返すことはできません。
- **MCP ツール。** 強制される形式がないため、`updatedToolOutput` と `updatedMCPToolOutput` のどちらも、チェックなしで通過します。JSON の文字列はそのままモデル向けのテキストになり、それ以外の値はシリアライズされます。両方のキーを通じて、最後に書いたフックが優先されます。
- **上限。** block の理由と `additionalContext` は 10,000 文字で切り詰められ、これは `Stop` のフィードバックと `PreToolUse` のコンテキストが共有する上限です。置き換えには 64 K 文字が許されます。上限は、モデル向けにレンダリングされたテキストで測られ、置き換えのレンダリングが終わってから適用されるので、長い `updatedToolOutput` は、サイズを理由に破棄されるのではなく、文字列と同じように切り詰められます。構造化された置き換えが破棄されるのは、ツール自身の出力の形式に合わないときだけです。
- **壊れたフック。** 非ゼロの終了 (終了コード 2 を含む) では、block の理由は保持され、それ以外はすべて破棄されます。`additionalContext` と置き換えが破棄されて、ログに記録されます。`PreToolUse` が `updatedInput` に適用するのと同じルールです。block は、フェイルセーフの側です。
- **記録とモデルの違い。** 置き換えが書き換えるのは、モデルが見るコピーだけです。スクロールバック、トランスクリプト、テレメトリは元のものを保持するので、シークレットを伏せてもモデルから隠れるだけで、あなたからは隠れず、成功に書き換えた失敗も、記録上は失敗のままです。置き換えの下では画像は配信されないため、置き換えられたスクリーンショットや PDF の読み取りは、あなたのテキストだけがモデルに届きます。フックが送るものすべて (メモ、block の理由、置き換え) は、リマインダータグを閉じてハーネスやユーザーが書いた指示を装うことのないよう、エスケープされます。
- **出力の置き換えは設定ファイルのみ。** コマンドと HTTP のフックなら、これらすべてができます。grok-agent-sdk 経由で登録された `PostToolUse` フックは、`block` の理由と `additionalContext` を提供できますが、ツールの出力は置き換えられません。
- **発生するタイミング。** `PostToolUse` は、実際に実行されたすべてのツールで発生します。結果が組み込みの論理エラー (`run_terminal_command` の非ゼロ終了など) のものも含みます。ディスパッチに失敗したツールや、エラー結果を返した MCP ツールでは、代わりに `PostToolUseFailure` が発生します。こちらはコンテキスト専用で、モデルに `additionalContext` を返せますが、ブロックや出力の置き換えはできません。このフックは、600 秒のゲートのデフォルトを継承します (リンターやテストを実行することが多いため)。チェックにもっと長い、または短い時間が必要なときだけ、`timeout` を明示的に設定してください。タイムアウトしたフックは失敗として記録され、何も寄与しません。

### 終了コード

| 終了コード | 意味 |
|-----------|---------|
| `0` | 成功 / 許可 (ブロックするフックの場合) |
| `2` | 明示的な拒否 (`PreToolUse`)、stderr をフィードバックとする停止のブロック (`Stop`/`SubagentStop`)、またはモデルへのフィードバック (`PostToolUse`)。`PreToolUse` では、JSON に理由がないとき、stderr の最初の行 (上限あり) が拒否の理由になります。`Stop`/`SubagentStop` と `PostToolUse` は stderr の全体をモデルに渡し、JSON の `reason` があればそちらが優先されます。 |
| その他 | フェイルオープン — 失敗は (`exit code N: <first stderr line>` として) 記録されますが、何もブロックされません。`PreToolUse` では、stdout の JSON の `deny` の決定は、終了コードにかかわらず尊重されます。`Stop`/`SubagentStop` では、stdout の有効な決定の JSON が終了コードより優先されます。終了コードが決め手になるのは、stdout に使える JSON がないときだけで、その場合、終了コード 2 は stderr をフィードバックとしてブロックします。`PostToolUse` では、ツールがすでに実行済みなので、どちらにしてもブロックされません。失敗は記録され、フックは block の理由は保持しますが、`additionalContext` と出力の置き換えは失います。 |

**`PostToolUse` の終了コード 2 は動作の変更です。** 以前は、何も変えない、ただ記録されるだけの失敗でした。現在は、フックの stderr がモデルに渡されます。そのため、`run_checker; exit $?` と書いたログ用のフックは、チェッカーが終了コード 2 で終了するたびに、チェッカーが出力したものをモデルに渡してしまいます。`mypy`、`grep`、`pytest`、`argparse` はいずれも、「一致なし」や「使い方の誤り」に終了コード 2 を使います。静かなままにしたいときは、そのようなフックを明示的な `exit 0` で終えてください。

人が読める診断は **stderr** に書きます。これがフックのフィードバックチャネルです。失敗時には、単なる終了コードの代わりに、stderr の最初の行がスクロールバックのエントリとログに表示されます。

### Stop の決定制御

`Stop` と `SubagentStop` のフックは、エージェントがターンを終えようとするときに実行され、作業を続けさせることができます (Claude Code 互換)。**stdout** に JSON を書き出します:

- **停止をブロックする**: `{"decision": "block", "reason": "The test suite hasn't been run yet"}`。理由はユーザーメッセージとしてモデルに返され、エージェントは同じターンでもう一巡します。
- **エラーでないフィードバック**: `{"hookSpecificOutput": {"hookEventName": "Stop", "additionalContext": "Run the linter before finishing"}}`。こちらもエージェントを作業させ続けますが、フックのエラーではなく、フックのフィードバックとして表示されます。
- **強制停止**: `{"continue": false, "stopReason": "Budget exhausted"}`。ブロックを上書きして、ターンを終了します。
- **停止を許可する**: 出力なし (またはどんな JSON でもない出力) で終了コード 0 です。

終了コード `2` で終了しても、**stderr** をフィードバックとして停止をブロックします。

フックの入力には、`stopHookActive` と `lastAssistantMessage` が含まれます。`stopHookActive` は、このターンで以前の stop フックのブロックによって、エージェントがすでに続行している場合に true です。解決しない条件でブロックし続けないよう、これかトランスクリプトを確認してください。`lastAssistantMessage` には、このターンのエージェントの最終応答のテキストが入るので、フックはトランスクリプトをパースせずに、それに基づいて動作できます。このフィールドを持つすべてのイベントで、32,768 文字で切り詰められ、ほかの自由記述のフィールドと同じ `… [+N chars]` のマーカーが付きます。`errorDetails` などに適用される 1,000 文字よりずっと緩いのは、ラベルではなく回答全体を運ぶためで、ツールのペイロード上限と同じ規模に合わせてあります。1 つのターンで **8 回の続行** (ブロックまたはエラーでないフィードバック) が起きると、ゲートは上書きされてターンが終了し、その最後の強制停止では、フックは参照されません。カウンターはターンごとなので、次のユーザーのプロンプトでリセットされ、長時間のゴールは複数のターンにまたがれます。フックの失敗はフェイルオープンで、エージェントは通常どおり停止します。

`Stop`、`SubagentStop`、`PostToolUse` のフックは、これらのゲートがビルドやテストスイートを実行することが多く、タイムアウトしたフックはフェイルオープンなので、チェックはどのみちブロックしないため、デフォルトで 600 秒のタイムアウトになります。それ以外のすべてのイベントは、5 秒のデフォルトのままです。ゲートにもっと必要なときは、`timeout` を明示的に設定します: `{ "type": "command", "command": "bin/verify.sh", "timeout": 1200 }`。

このゲートが実行されるのは、正常な完了のときだけです。中断 (Ctrl+C)、拒否、ターンの上限での打ち切りがあったターンは、Stop のゲートをスキップします。ただし、Stop フックがすでに実行されている最中に Ctrl+C が入ると、フックは途中で強制終了されます (後述)。API エラーのターンでは `StopFailure` が、キャンセルされたターンでは `StopCancelled` が発生します。`Esc` が実行中のターンをキャンセルすることはありません。セッションの終了時にも、別の Stop が発生します (`reason: "channel_closed"` または `"shutdown"`)。続行するターンがもう残っていないため、その決定の出力はパースされますが無視されます。Stop の発生を数えたり、それで分岐したりするスクリプトは、セッション終了時の発生で結果が狂わないよう、`reason == "end_turn"` を確認してください。

`StopFailure` は観測専用です (失敗の記録やアラートの送信に使います。出力と終了コードは無視されます)。入力には、`error` (matcher が照合する、分類されたタイプ: `rate_limit`、`authentication_failed`、`invalid_request`、`server_error`、`max_output_tokens`、またはランタイムが区別できないものすべてに対する `unknown`。容量のエラーは `rate_limit` に分類されます)、`errorDetails` (生のエラーの詳細。ある場合のみで、1000 文字で切り詰められ、拒否の場合はなく、その説明は `lastAssistantMessage` だけに載ります)、`lastAssistantMessage` (会話に表示されるレンダリング済みのエラーテキスト。このイベントでは、アシスタントの出力ではなくエラーの文字列です)、`subagentType` (ターンがサブエージェント内で実行されたときの、サブエージェントの種類) が含まれます。

`StopCancelled` も観測専用です。**ターンが完了せずに終わったとき、`Stop` の代わりに実行されます。** API エラーのときに `StopFailure` が `Stop` の代わりに実行されるのと同じです。

1 つのターンは、この 3 つのうち**多くても 1 つ**を報告します。ただし、下記の例外が 1 つあります。最後まで実行された `Stop` フックのあとでも、ゲートの最中にユーザーが割り込んだ場合は `StopCancelled` が続くことがあります。その時点で、フックにはすでにターンが終わったと伝えられているためです。モデルを実行したあとに終了する、エラーになる、またはキャンセルされるすべてのターンが、下記の場合を除いて、いずれか 1 つを報告します。

ホストがアイドルへの遷移を決して見逃してはならない場合は、`idle_prompt` の `Notification` も監視してください。セッションがまだ生きているすべての例外をカバーしますが、1 つだけ隙間があります。実行が完了した bash モードのコマンドだけがアクティビティだったセッションは、報告もピングも得られません (ただし、それを中断すると、両方が得られます)。`SessionEnd` が終了処理をカバーします。`idle_prompt` のピングは、セッションが落ち着いてからおよそ 1 分後に発生し、少なくとも 1 つのターンが終わっている必要があり、その前に別のメッセージを送るとキャンセルされます。

キャンセルされたターンの報告は、セッションのコマンドループの外でディスパッチされるので、割り込みがあなたのフックのせいで遅れることはありません。そのため、報告が次のターンの `UserPromptSubmit` の**あとに**届くことがあり、ターン終了の報告は、経路をまたいだ順序が保証されません。

ビジー状態とアイドル状態を追跡するスクリプトは、以下のルールに従って `promptId` をキーにしてください。crok はターンごとに 1 つ発行しますが、`_meta` で独自のものを渡すクライアントはその一意性を自分で管理するため、id は不透明なものとして扱い、セッションにスコープしてください。

ターン終了の報告はすべて 1 つのワーカーを通るので、遅いフックは次の報告を遅らせますが、それが属するターンを遅らせることはありません。観測用のフックのタイムアウトは短くしてください。

`Stop` フックの実行中に割り込むと、そのフックは途中で強制終了され、ターンは `StopCancelled` を報告します。開始した `Stop` フックは、ターンが完了した証拠ではありません。`StopFailure` のフックはターンの外で実行されるため、割り込みで強制終了されることはなく、そのターンはすでに報告済みなので、`StopCancelled` は続きません。

`Stop` はゲートなので、stop フックがブロックすると、続行の各ラウンドでもう一度発生します。ターンを終わらせる発生だけが報告で、ブロックされた `Stop` のあとにキャンセルまたは失敗で終わったターンは、そちらを報告します。パッシブな観測者は、続行の発生と最後の発生を区別できません (`stopHookActive` はどちらでも true です)。そのため、`Stop` だけをゲートにした UI は、最初の続行の発生から、ユーザーの次のプロンプトまでの間、誤ってアイドルと表示します。続行のラウンドを示す `UserPromptSubmit` がないためです。ブロックするゲートも併用する場合は、状態を追うスクリプトから `Stop` を外し、代わりに `idle_prompt` の `Notification` で落ち着かせてください。

次のターンは、3 つのどれも報告しません:

- bash モード (`!`) と、最後まで実行された組み込みのスラッシュコマンド。これらを中断すると、先行する `UserPromptSubmit` なしで、`user_interrupt` が報告されます。
- キャンセルして送信、巻き戻し、または実行前に削除されたキューのプロンプト。
- セッションの終了処理。セッション終了時の `Stop` と `SessionEnd` で報告されます。
- stop フックがエージェントを作業させ続け、ターンごとの続行の上限で停止が強制されたターン。
- 最後まで実行された stop フックがなかったターン。すべて無効、未信頼、または失敗だったため、あるいはサブエージェントでは、matcher がすべて外れたためです。ターンを未報告のままにするのは意図的なもので、あとからのキャンセルや失敗で報告できるようにするためです。
- 報告が組み立てられている間に、次のターンに取って代わられたターン。
- セッションの終了時にまだキューに残っていた報告。終了処理は、キュー内のターン終了フックを半秒だけ待ち、残りを破棄して、まだ実行中のフックを中断します。
- 完了して `Stop` も実行されたが、そのあとでディスクへの書き込みに失敗したターン。`Stop` を報告済みなので、`StopFailure` は続きません。失敗は引き続き会話に表示されます。

`StopCancelled` の入力には、次のものが含まれます:

- `reason`: 分類された原因で、matcher が照合する値です。`user_interrupt` (Ctrl+C、クライアントの停止ボタン、またはクライアントの `session/cancel`)、`permission_rejected` (ツール呼び出しを拒否した)、`permission_cancelled` (プロンプトを閉じた)、`max_turns`、`no_progress` (エージェントが繰り返しの空振りのあとに打ち切った)、`unknown` (ランタイムが分類できなかったキャンセルで、前方互換のフォールバック) のいずれかです。matcher はこのフィールドだけを照合するので、ユーザーによるすべての停止を捉えたいフックは、関心のある理由に一致させ、ペイロードの `cancelledBy` を読んでください。新しい理由が追加されることがあるので、認識できない値は `unknown` と同じように扱ってください。
- `cancelledBy`: 割り込み、拒否されたツール呼び出し、閉じられたプロンプトでは `user`、`max_turns` や `no_progress` のようにエージェント自身が判断したすべてでは `runtime`、`reason` が `unknown` のときは `unknown` です。ランタイムが分類できなかったキャンセルでは、ユーザーが関与していなかったとは断言できないためです。`reason` から導出されるので、新しい理由も自動的に分類されます。ここにも値が追加されることがあります。`user` でないものはランタイムだと決めつけず、認識できない値は `unknown` と同じように扱ってください。
- `cancelTrigger`: クライアントが名前を付けた場合の操作で、ジェスチャーの名前はトークンなので 64 文字で切り詰められます。同梱のページャーは、`ctrl_c`、`mouse` (画面上の停止ボタン)、`dashboard_stop` の 3 つのうち 1 つを送ります。`esc` が送られることはありません (Esc はターンをキャンセルしません)。ほかのクライアントは `esc` を含む任意の文字列を送れ、それはそのまま渡されます。ここにあるすべての値は `user_interrupt` に分類され、たまたま `shutdown` のような内部の名前と綴りが同じ値も含みます。キャンセルを求めるクライアントは、ユーザーがキャンセルを求めているのと同じだからです。この文字列をパースせず、ペイロードの `cancelledBy` を読んでください。単なる `session/cancel` と、ランタイムが起こしたすべての理由では省略されます。
- `reasonDetails`: ランタイムが持っている場合に、`StopFailure` が `errorDetails` に入れるのと同種の詳細です。拒否されたツール呼び出しでは `<tool>: <why>` です。`StopFailure` の `errorDetails` と同じく、1000 文字で切り詰められます。
- `lastAssistantMessage`: 割り込みの時点で、ターンが会話にコミットしていたもの (あれば)。最終回答の最中に Ctrl+C を押すと、最後にコミットされたテキストが残り、ターンが何もコミットしていなければ何も残りません。`Stop` や `StopFailure` の同名のフィールドと同じように切り詰められます。
- `subagentType`: ターンがサブエージェント内で実行されたときの、サブエージェントの種類です。フックは、入れ子のエージェントの停止とセッションの停止を区別できます。メインのセッションにはありません。

エンベロープの `timestamp` は、ターンが終わった時刻ではなく、フックがディスパッチされた時刻が付きます。3 つのターン終了イベントは 1 つのワーカーの後ろに並ぶので、先行する遅いフックを待つ報告には、それが示す瞬間より後のタイムスタンプが付きます。相関付けには、時計ではなく `promptId` を使ってください。

`StopCancelled` はブロックできません。ターンはすでに終わっており、ユーザーが意図的に止めたターンをフックが再開できるようにすると、ユーザーに逆らうことになるためです。エージェントを作業させ続けたいときは、`Stop` を使ってください。

「キャンセルして送信」(ターンの実行中に新しいメッセージを入力する) は、ターンが停止ではなく置き換えられ、エージェントがビジーのままなので、`StopCancelled` を発生**させません**。サブエージェント内では、`user_interrupt` も発生しません。親のキャンセルに従うもので、有用なのはセッションレベルの信号だからです。サブエージェント自身の `max_turns`、`no_progress`、拒否された権限は発生します。matcher は `reason` だけを照合するので、セッションがアイドルかどうかを報告するスクリプトは、`subagentType` があるときは早期に終了すべきです。

完全なビジー/アイドルのインジケーターには、5 つの登録が必要です。`UserPromptSubmit` がセッションをビジーにし、
`Stop`、`StopFailure`、`StopCancelled` が、ターンがどう終わっても落ち着かせ、`idle_prompt`
`Notification` が、3 つのどれも報告しないターンのバックストップになります。
`StopCancelled` だけを登録すると、通常のターンが終わるたびに、ホストがビジーのまま残ります。

```json
{
  "hooks": {
    "UserPromptSubmit": [{ "hooks": [{ "type": "command", "command": "bin/turn-started.sh" }] }],
    "Stop": [{ "hooks": [{ "type": "command", "command": "bin/turn-ended.sh", "timeout": 10 }] }],
    "StopFailure": [{ "hooks": [{ "type": "command", "command": "bin/turn-ended.sh" }] }],
    "StopCancelled": [{ "hooks": [{ "type": "command", "command": "bin/turn-ended.sh" }] }],
    "Notification": [
      { "matcher": "idle_prompt", "hooks": [{ "type": "command", "command": "bin/turn-ended.sh" }] }
    ]
  }
}
```

2 つのスクリプトが正しく扱うべきこと:

- **最新の `promptId` を追跡し、古いターンの報告は無視する。** キャンセルされたターンの報告は
  コマンドループの外でディスパッチされるため、次のターンの `UserPromptSubmit` のあとに届くことがあります。
- **`promptId` がないときは無条件に落ち着かせる。** これは、ターンではなくセッションについての crok の報告です。
  `idle_prompt` のピングと、セッション終了時の `Stop` です。これによって、何も報告しない
  巻き戻しや、取って代わられたターンでも、バックストップが機能します。
- **開始を見ていない `promptId` はアイドルとして扱う。** 中断された bash モードのターンは、
  先行する `UserPromptSubmit` なしで報告されます。
- **`subagentType` があるときは早期に終了する。** サブエージェントの停止は、セッションの停止ではありません。
- **ターンを処理済みと記録する前に、ホストを落ち着かせる。** こうすると、途中で強制終了されたフックでも、
  ターンを修正できます。先にその記録を読み直し、自分が記録したターンだけをクリアしてください。
- **ローカルへの書き込みだけにする。** 終了処理は、ターン終了の報告のキュー全体に半秒を与え、
  そのあと各 `SessionEnd` フックは、それ自身のタイムアウト (デフォルトは 1.5 秒。
  このデフォルトを変えるには `CROK_SESSION_END_HOOKS_TIMEOUT_MS` をミリ秒で設定し、上限は 60 秒) で制限されます。

`Stop` はゲートなので、そのエントリはターンのクリティカルパスで実行されます。高速に保ち、`timeout` を設定し、
終了コード 0 で終えてください。終了コード 2 は停止をブロックし、エージェントを作業させ続けます。ブロックする `Stop` の
ゲートも併用する場合は `Stop` を外してください。続行の発生が、エージェントがまだ動いている間にホストを落ち着かせてしまうためです。
代わりに `SessionEnd` を登録してください。ピングの前に終了するセッションを落ち着かせるのは、これだけです。

どちらのスクリプトも、サブエージェント自身のセッション内でも実行されます。どちらのスクリプトが読むイベントにも、そこでは
`subagentType` があり、メインのセッションにはないので、`[ -n "$subagentType" ] && exit 0` で
子を両方のスクリプトから除外できます。これは、親のターンより長く生き、放っておくと
親がアイドルになったあともホストをビジーのままにしてしまう、バックグラウンドのサブエージェントで特に重要です。

`Stop` の入力には `backgroundTasks` と `sessionCrons` も含まれるので、フックは「セッションが完了した」と、「バックグラウンドの作業が呼び起こすのを待って一時停止している」を区別できます。どちらの配列も、実行中やスケジュール済みのものがなければ空です。`backgroundTasks` の各エントリは、実行中のタスク 1 つを表します。`id`、`type` (`shell`、`monitor`、`subagent`)、`status`、そして (種類によって) `command` (シェルタスクのみ)、`description` (モニターの監視コマンドライン、またはサブエージェントのタスクの説明)、`agentType` (サブエージェント) です。`sessionCrons` の各エントリは、スケジュールされた起床 (`scheduler_create` または `/loop`) 1 つを表します。`id`、`schedule`、`recurring`、`prompt` です。`schedule` の値は `every 5 minutes` のような人が読める間隔で、crok のスケジュールは cron 式ではなく間隔です。自由記述のエントリのフィールドは、文字列内の `… [+N chars]` マーカーとともに、1000 文字で上限が設けられます。

サブエージェント内では、ゲートは `SubagentStop` として発生します (エージェントのフロントマターの `Stop` フックは自動的に付け替えられます)。`Stop` フックがゲートするのは、メインのエージェントだけです。

`SubagentStop` は、Claude Code に合わせて、サブエージェントごとに、そのサブエージェント自身のターンの終了時に 1 回発生します。入力には `phase` フィールド (現在は常に `"gate"`) があり、将来の互換性のために予約されています。

**Claude Code の stop フックを移植する**: 出力の語彙 (`decision`、`reason`、`continue`、`stopReason`、`additionalContext`) はそのまま動作します。Claude と一致しない点は、次のリストで確認してください:

- **キャメルケースの入力**: crok の stdin のエンベロープは、Claude がスネークケースを使うところでも、全体でキャメルケースのキーを使います。`.stop_hook_active` や `.background_tasks[].agent_type` を読むスクリプトは、`.stopHookActive` と `.backgroundTasks[].agentType` に切り替える必要があります (`hook_event_name` のスネークケースのキーには Claude のパスカルケースの値、たとえば `"Stop"` が入り、`hookEventName` のキャメルケースのキーには crok のスネークケースの値、たとえば `"stop"` が入ります)。grok-agent-sdk 経由で登録されたフックは、トップレベルのキーと `backgroundTasks`/`sessionCrons` のエントリのキーの両方をスネークケースに変換するので、ワイヤー上の `.backgroundTasks[].agentType` は、SDK では `.background_tasks[].agent_type` と読めます。
- **`toolResult` フィールド**: `PostToolUse` のツール出力は `toolResult` です (SDK では `tool_result`)。crok は `toolResult` をコピーしたスネークケースの別名 `tool_response` も出力するので、Claude の `.tool_response` を読むフックも、そのまま動作します。
- **`updatedToolOutput` は、組み込みツールでは crok 自身の出力の形式を持つ**: 組み込みツールに対する `PostToolUse` の置き換えは、crok がシリアライズするツールの出力 (そのイベントの `toolResult` にあるタグ付きのオブジェクト) に対して検証されるので、別のランタイムのフィールド名で書かれたものは、誤った形式としてパースされ、無視されます。MCP ツールでは、強制される形式がないため、`updatedToolOutput` は別名の `updatedMCPToolOutput` と同様に通過します。[PostToolUse の出力](#posttooluse-output) を参照してください。
- **セッション終了時の発生**: セッションの終了時に、観測専用の Stop が余分に 1 回発生します。`reason == "end_turn"` でフィルターしてください (上記を参照)。
- **間隔のスケジュール**: `sessionCrons[].schedule` は人が読める間隔で、cron 式ではありません。
- **タスクの種類**: `backgroundTasks[].type` は `shell`、`monitor`、`subagent` だけです。Claude のほかのラベル (`workflow`、`teammate` など) は出力されません。
- **StopFailure のクラス**: crok は 6 つ (`rate_limit`、`authentication_failed`、`invalid_request`、`server_error`、`max_output_tokens`、`unknown`) を出力します。容量のエラー (503/529) は `rate_limit` に分類されます。crok が出力しないエラーのクラスに対する matcher は、発火しません。
- **デフォルトのタイムアウト**: crok は観測用のフックのデフォルトを 5 秒にしており、多くのものより短くなっています。実際に作業を行う、インポートしたフックには、`timeout` を明示的に設定してください。
- **`UserPromptSubmit` はブロックできるが、隙間が 1 つある**: 終了コード 2 と `decision: "block"` は Claude と同じようにプロンプトを拒否し、ブロックされたプロンプトは会話履歴に入りません。ただし、許可したフックの stdout / `additionalContext` は、コンテキストとして追加されず、破棄されます。
- **`StopCancelled` は crok 独自**: これを使う設定は、割り込みのフックがないランタイムには移植できません。
- **`idle_prompt` は、どのターン終了でも発生する**: crok は、完了したターンだけでなく、中断またはエラーになったターンのあとでも発生させます。結果ではなく状態を報告するためです。その `message` は表示用のテキストでリリース間で変わりうるので、代わりに `notificationType` で一致させてください。
- **サブエージェントの識別は `agent_type` ではなく `subagentType`**: crok は、共通フィールドではなく、サブエージェント内で発生しうるイベントのペイロードに、自身の `SubagentStart`/`SubagentStop` に合わせて入れます。
- **permission_mode の値**: crok は `default`、`auto`、`plan`、`bypassPermissions` を出力します。Claude の `acceptEdits`/`dontAsk` には crok の対応物がなく (crok の `auto` がもっとも近い)、`permission_mode === "acceptEdits"` のようなチェックは決して一致しません。
- **クライアント (SDK) のゲートのタイムアウト**: SDK の `Stop`/`SubagentStop` のゲートは、ファイルのフックと同じく、デフォルトで 600 秒です。`PreToolUse` のクライアントのゲートは、デフォルトで 30 秒です (対話のホットパスのため)。どちらも、matcher グループごとに `timeoutS` で上書きでき、上限は 600 です。
- **`/goal`**: crok のゴールのループは別の機能で、stop のゲートより前に実行されます。プロンプト型の Stop フックではありません。

1 つのスクリプトで書いた、作業を続けさせる完全なポリシー:

```bash
#!/bin/bash
input=$(cat)
# Gate only genuine turn ends, not the session-end observe fire.
if [ "$(echo "$input" | jq -r '.reason')" != "end_turn" ]; then exit 0; fi
if ! bin/verify.sh >/dev/null 2>&1; then
  echo '{"decision": "block", "reason": "verify.sh failed; fix the failures before finishing"}'
fi
```

`{ "type": "command", "command": "bin/stop-gate.sh", "timeout": 300 }` として登録し、`timeout` は verify のステップに合わせた大きさにします。フックは各続行のあとでもう一度発生し、組み込みの上限が 8 回でターンを終了します。エージェントが明らかに対応できないフィードバックであきらめさせるには、`stopHookActive` を確認してください。

### パッシブなフック

`SessionStart` や `Notification` のようなイベントでは、stdout は無視されます。成功したら終了コード 0 で終えるだけです。例外は、`PreToolUse` ([出力 (ブロックするフック)](#output-blocking-hooks) を参照)、`Stop`/`SubagentStop` ([Stop の決定制御](#stop-decision-control) を参照)、そして、何もブロックしないのに stdout が読まれる `PostToolUse` ([PostToolUse の出力](#posttooluse-output) を参照) です。

### 環境変数

Crok は、すべてのフックのプロセスに、いくつかの環境変数を設定します。これらは、コンテキストやプラグインを意識したフックのスクリプトを書くときに役立ちます。変数名は grok の `GROK_` のままなので、grok 向けに書かれたフックやプラグインがそのまま動きます。`CROK_` の名前が適用されるのは、crok が読む設定だけです。

#### ランナーが注入する変数 (常に利用可能)

これらの変数は、**すべての**フックに対して、フックのランナーが設定します:

| 変数 | 説明 |
|-----------------------|-------------|
| `GROK_HOOK_EVENT`     | フックを起動したイベントの名前 (例: `pre_tool_use`、`session_start`、`post_tool_use`、`session_end`、`stop`、`notification`)。 |
| `GROK_HOOK_NAME`      | この特定のフックの設定上の名前 (プラグインが提供するフックでは、プラグインのプレフィックスを含みます)。 |
| `GROK_SESSION_ID`     | 現在の Crok セッションの一意の識別子。 |
| `GROK_WORKSPACE_ROOT` | 現在のワークスペースのルートへの絶対パス。 |
| `CLAUDE_PROJECT_DIR`  | ワークスペースのルートへの絶対パス。`GROK_WORKSPACE_ROOT` の Claude Code 互換の別名で、すべてのフックに設定されます。 |

これらの変数は**予約**されています。フックの JSON の `env` フィールドでこれらに値を設定しようとしても、読み込み時に取り除かれ (警告がログに記録されます)、ランナーは起動時に常に実際の値を注入します。

#### プラグインのフックの変数

フックがプラグイン由来のときは、Crok が次の変数も追加で注入します:

| 変数 | 説明 |
|----------|-------------|
| `GROK_PLUGIN_ROOT`   | プラグインがインストールされたディレクトリへの絶対パス。 |
| `GROK_PLUGIN_DATA`   | プラグインの書き込み可能なデータディレクトリへの絶対パス (プラグインの状態やキャッシュなどの保存用)。 |

これらの値は、プラグインシステムが提供します。プラグイン関連の 4 つのキー (`GROK_PLUGIN_ROOT`、`GROK_PLUGIN_DATA`、およびその Claude の別名) では、プラグインのアダプターが、フックの `env` マップでユーザーが宣言したどの値よりも、公式のプラグインの値が常に優先されるようにします。

#### ユーザー定義の環境変数

`env` フィールドを使うと、個別のフックハンドラーに追加の環境変数を指定できます:

```json
{
  "type": "command",
  "command": "bin/my-hook.sh",
  "env": {
    "MY_SECRET": "value",
    "LOG_LEVEL": "debug"
  }
}
```

これらの変数はフックのプロセスに渡されますが、上に挙げた予約済みのランナーやプラグインの変数を上書きすることはできません。

#### `command` と `url` フィールドでの変数の使用

`command` と `url` のどちらも、`${VAR}` と `$VAR` の展開に対応しています。Windows の PowerShell では、既知の `$VAR` の参照は、子プロセスの環境を読むよう `$env:VAR` に書き換えられます。読み込み時と実行時の展開の違い、`env` マップの検索順序、パラメーター展開の修飾子 (例: `${VAR:-default}`) については、カスタムフックのリファレンスを参照してください。

---

## HTTP フック

ローカルのスクリプトの代わりに、リモートのエンドポイントを呼び出します:

```json
{ "type": "http", "url": "https://hooks.example.com/grok-event", "timeout": 15 }
```

イベントのエンベロープ全体が、JSON として POST されます。

---

## TUI でフックを管理する

### Hooks タブ

VS Code 系以外のターミナルでは `Ctrl+L` を押すと Extensions モーダル (Plugins タブ) が開きます。`/hooks` を実行すると (どのターミナルでも可。`Ctrl+L` が割り込みになる VS Code 系では必須)、Hooks タブで開きます。**Hooks** タブでは:

| Key | 操作 |
|-----|--------|
| `r` | すべてのフックをディスクから再読み込み |
| `a` | パスを指定してカスタムフックを追加 |
| `x` | 選択したフックの出どころを削除 (確認が表示されます。小文字の `y` で確定) |
| `Space` | 選択したフックを有効または無効にする |
| `f` | ステータスのフィルターを切り替え (All / Enabled / Disabled) |

フックは、出どころごとにグループ化されます: **Global**、**Project**、**Plugin**、**Custom**。

各フックには次の情報が表示されます:
- 起動する**イベント**
- 実行される**コマンド**または **URL**
- **タイムアウト**の長さ
- **ステータス**: 有効、または `[disabled]`

### スラッシュコマンド

```
/hooks-list           # Show hooks loaded in this session
/hooks-trust          # Trust this project for hook execution
/hooks-add <path>     # Add a custom hook file or directory
/hooks-remove <path>  # Remove a custom hook
/hooks-untrust        # Revoke trust for this project
```

TUI のページャーでは、個別の `/hooks-*` コマンドはスラッシュコマンドの一覧に表示されません。`/hooks` モーダルが、一覧表示、追加、削除、フックの有効化 / 無効化をカバーします。プロジェクトの信頼は、`/hooks-trust` (またはモーダルの Trust 操作) で管理し、上で説明した統合されたフォルダー信頼ストアに書き込まれます。

### フックごとの有効化 / 無効化

Hooks タブで `Space` を押すと、実行中に個別のフックを有効または無効にできます。変更はセッションを再起動せず、すぐに反映されます。

### セッション中の再読み込み

Hooks タブで `r` を押すと、すべてのフックをディスクから再読み込みします。Crok はすべてのフックの出どころを読み直すので、セッション中にフックのファイルに加えた変更が反映されます。

---

## ステータス行とスクロールバックのフック

フックは、ターンを待たせたり、流れを変えたりしない限り、静かです:

- ターンがフックのバッチ (ツールの前の `PreToolUse` ゲート、`UserPromptSubmit` ゲート、`Stop` ゲート) でブロックされている間、バッチが約 300 ms 実行されると、ステータス行に `Running pre_tool_use hook…` (または `Running 3 stop hooks…`) と表示されます。タイマーはバッチの開始から数えるので、遅いフックは待ち時間の全体が表示され、速いフックはまったく表示されません。
- 実行されて許可したフックは、痕跡を残しません。その stdout は表示されません。
- ツール呼び出しを拒否する、プロンプトをブロックする、またはエージェントを停止または続行させるフックは、理由を示す注釈の行が 1 行出ます。`~/.crok`、プロジェクト、プラグインのファイルのフックは名前が示され、管理された設定のフックは「a managed policy hook」と表示されます。
- 失敗した (非ゼロの終了、タイムアウト、クラッシュ、不正な出力) フックには、1 行が出ます: `<event> hook (<name>) failed, ignored: <reason>`。理由は、終了コードと stderr の最初の行、またはタイムアウトです。「ignored」は文字どおりで、失敗はフェイルオープンなので、ツール呼び出しやターンは、フックが許可したかのように続行されます。

拒否と失敗の行は、ツールの行と同じ箇条書きの記号を持つので、上のツール呼び出しの一部として読めます。

これらの行は、プラグイン UI が有効なとき (デフォルト) にだけ表示されます。

---

## 例: 安全なシェルのガード

危険なシェルコマンドをブロックします:

```json
{
  "hooks": {
    "PreToolUse": [
      {
        "matcher": "Bash",
        "hooks": [
          { "type": "command", "command": "bin/safe-shell.sh", "timeout": 5 }
        ]
      }
    ]
  }
}
```

`bin/safe-shell.sh` は次のとおりです:

```bash
#!/bin/sh
INPUT=$(cat)
CMD=$(echo "$INPUT" | jq -r '.toolInput.command // empty')

# Block destructive patterns
if echo "$CMD" | grep -qE '(rm -rf /|mkfs|dd if=|:(){ :|& };:)'; then
  echo '{"decision": "deny", "reason": "Blocked potentially destructive command"}' 
  exit 2
fi

echo '{"decision": "allow"}'
```

---

## セキュリティに関する注意

- グローバルのフック (`~/.crok/hooks/`) は、あなたのユーザー権限で実行されます。シェルスクリプトと同じように扱ってください。
- プロジェクトのフックには、悪意のあるリポジトリによるサプライチェーン攻撃を防ぐため、フォルダー信頼 (`/hooks-trust` または `--trust`。リポジトリローカルの MCP/LSP と同じゲート) が必要です。
- HTTP フックはセッションのデータを送信します。信頼できるエンドポイントだけを使ってください。
- `PostToolUse` フックは、そのツール呼び出しでモデルが何を読むかを決めます。指示を追加したり、出力をまるごと置き換えたりできるので、`PreToolUse` のゲートを信頼するのと同じように信頼してください。スクロールバックとトランスクリプトは本来の出力を保持するので、置き換えは常にあなたの目に見えます。

---

## ベストプラクティス

1. **フックは速く保つ**: 長時間実行されるフックは UI をブロックします。可能な限り、バックグラウンドプロセス (`&`) や非同期を使ってください。
2. **ブロックには明示的な `deny` を使う**: フックはどんなエラーでもフェイルオープンなので、クラッシュしたフックはツールをブロックしません。ポリシーを強制するには、フックが最後まで実行され、stdout に `{"decision":"deny","reason":"..."}` を出力する必要があります。スクリプトが明示的な決定を返せるよう、エラーは常にスクリプトの内側で処理してください。
3. **絶対パス、またはフックのファイルからの相対パスを使う**: JSON ファイルの隣の `bin/` にあるスクリプトは、移植性があります。
4. **モーダルで試す**: フックに頼る前に、`Ctrl+L` (VS Code 系以外) を押すか `/hooks` を実行して、フックが読み込まれて一致していることを確認してください。
5. **プロジェクトのフックをバージョン管理する**: `.grok/hooks/` をコミットします (ただし、シークレットは決して含めないでください)。

---

## トラブルシューティング

- **フックが実行されない?** VS Code 系以外では `Ctrl+L` を押して (どこでも `/hooks` を実行して構いません)、読み込まれて一致しているか確認してください。
- **プロジェクトのフックが無視される?** フォルダーが信頼されていない可能性があります。`/hooks-trust` を実行する (または `--trust` で再起動する) してください。
- **スクリプトが見つからない?** パスが `.json` ファイルからの相対パスで、実行可能 (`chmod +x`) か確認してください。
- **エラーを確認したい?** `RUST_LOG=debug CROK_LOG_FILE=/tmp/crok.log crok` で起動してログを取得し、`/tmp/crok.log` を確認してください。
