# ヘッドレスモードとスクリプティング

ヘッドレスモードは、コマンドラインから Crok を非対話で実行します。1 つのプロンプトを受け取り、すべてのツールにアクセスできる状態で実行して、結果を返します。タスクの自動化、ワークフローのスクリプト化、連携の構築、出力のプログラムによる解析に使えます。

---

## 基本的な使い方

プロンプトを非対話で渡すと、ヘッドレスモードになります。最も一般的な方法は `-p` フラグ（`--single` の短縮形）で、`--prompt-json` と `--prompt-file` でも同様になります。

```bash
crok -p "Your prompt here"
```

Crok はプロンプトを処理し、必要なツールを実行して、結果を stdout に出力します。応答が完了すると、プロセスは終了します。

---

## コマンドラインオプション

| フラグ                    | 説明                                           |
| ----------------------- | ----------------------------------------------------- |
| `-p, --single <PROMPT>` | 送信するプロンプト（または `--prompt-json` / `--prompt-file` を使用） |
| `-m, --model <MODEL>`   | 使用するモデル（例: `grok-4.6`）              |
| `-s, --session-id <ID>` | この **UUID** で**新しい**セッションを作成します（UUID が無効な場合や、対象のセッションディレクトリですでに使われている場合はエラー。再開はしません。再開には `-r`/`-c` を使います） |
| `--fork-session`        | `-r`/`-c` と併用して、元のセッションに追記せず、新しいセッション ID にフォークします |
| `-r, --resume <ID_OR_TITLE>` | 既存のセッションを、ID で、または現在のディレクトリのタイトルで、大文字と小文字を区別せずに再開します（重複がある場合は、手動で名前を変更した唯一の一致が優先され、残りの重複は ID を示してエラーになります。UUID 形式の値は常に ID として扱われます。スクリプトでは ID を使うことを推奨します） |
| `-c, --continue`        | 現在のディレクトリで最新のセッションを続けます  |
| `--cwd <PATH>`          | 作業ディレクトリを設定します                                 |
| `--output-format <FMT>` | 出力形式: `plain`、`json`、`streaming-json`、`streaming-messages-json` |
| `--include-partial-messages` | 生の `stream_event` の差分を出力します。`--output-format streaming-messages-json` にのみ影響し、それ以外では（警告とともに）無視されます。 |
| `--yolo`                | すべてのツールの実行を自動承認します                      |
| `--rules <TEXT>`        | システムプロンプトへのカスタムルール                    |
| `--tools <TOOLS>`       | 組み込みツールの許可リスト（カンマ区切り）。拒否されない限り、MCP のメタツールは引き続き利用できます。ヘッドレス専用です。 |
| `--disallowed-tools <TOOLS>` | 削除する組み込みツールの拒否リスト（カンマ区切り）。`Agent` のエントリに対応しています。ヘッドレス専用です。 |
| `--max-turns <N>`       | 停止するまでのエージェントのターンの最大数。ヘッドレス専用です。 |
| `--reasoning-effort` / `--effort <LEVEL>` | 推論モデルの推論の強度。標準のレベルは `none`、`minimal`、`low`、`medium`、`high`、`xhigh`、`max` です（それぞれ別の段階で、モデルが受け付けるのは、そのメニューに表示されるレベルだけです）。`/effort` と同様に、モデルごとのメニューのオプション ID（例: `deep` → 対応するワイヤー値）も受け付けます。TUI とヘッドレスの両方で動作します。 |
| `--permission-mode <MODE>` | 権限モード。`bypassPermissions` は常に承認を有効にします（[権限と安全性](22-permissions-and-safety.md#permission-modes)を参照）。デフォルトで拒否にするには、`.claude/settings.json` の `defaultMode` を使います。 |
| `--allow <RULE>`        | グロブパターンによる権限の許可ルール（繰り返し指定可）。TUI とヘッドレスの両方で動作します。 |
| `--deny <RULE>`         | グロブパターンによる権限の拒否ルール（繰り返し指定可）。TUI とヘッドレスの両方で動作します。 |
| `--prompt-json <JSON>`  | JSON コンテンツブロックとしてのプロンプト                         |
| `--prompt-file <PATH>`  | ファイルからのプロンプト                                    |
| `--verbatim`            | プロンプトを与えられたとおりに送信します                          |
| `--no-auto-update`      | このセッションでは更新の確認を無効にします                |
| `--sandbox <PROFILE>`   | ファイルシステムとネットワークへのアクセス用のサンドボックスプロファイル         |

> **注意:** `--tools`、`--disallowed-tools`、`--max-turns`、`--agents` は、ヘッドレス専用のフラグです。対話的な TUI で使うと、警告が表示され、フラグは無視されます。`--reasoning-effort`/`--effort`、`--permission-mode`、`--allow`、`--deny` は、どちらのモードでも動作します。そのほかのフラグ（エージェントとワークツリー）については、[ヘッドレスの追加フラグ](#additional-headless-flags)を参照してください。

### ツールのフィルタリング

`--tools` を使うと、エージェントを明示的なツールのセットに制限（許可リスト）でき、`--disallowed-tools` を使うと、デフォルトのセットから特定のツールを削除（拒否リスト）できます。どちらも、カンマ区切りのツール名を受け付けます。

ツール名は、内部のツール ID です（たとえば、シェルツールは `bash` ではなく `run_terminal_cmd` です）。

```bash
# Only allow read-only tools
crok -p "Explain this codebase" --tools "read_file,grep,list_dir"

# Remove web access and file editing
crok -p "Review this code" --disallowed-tools "web_search,web_fetch,search_replace"

# Remove shell access
crok -p "Review this code" --disallowed-tools "run_terminal_cmd"
```

`--disallowed-tools` は、サブエージェントの起動を制御する、特別な `Agent` のエントリにも対応しています。

| エントリ                  | 効果                                  |
| ---------------------- | --------------------------------------- |
| `Agent`                | すべてのサブエージェントの起動をブロックします             |
| `Agent(explore)`       | `explore` のサブエージェントタイプだけをブロックします  |
| `Agent(explore, plan)` | 特定の複数のタイプをブロックします           |

```bash
# Prevent the agent from spawning any subagents
crok -p "Fix this bug" --disallowed-tools "Agent"

# Block only the explore subagent
crok -p "Refactor this module" --disallowed-tools "Agent(explore)"
```

`--tools` は、選択したエージェントプロファイルの注入ポリシーを維持します。標準のプロファイルは、許可リストを適用する前に、有効な任意のツールを注入し、厳選されたプロファイルは厳格なままです。最終的なツールセットには、要求されたツールと、常にオンの MCP のメタツールが残ります。両方のフラグがある場合は、`--disallowed-tools` が優先されます。

### 権限ルール（`--allow` / `--deny`）

権限ルールは、特定のツールの呼び出しを、自動承認する、拒否する、またはユーザーの確認を必要とするかを制御します。ツールを完全に削除する `--disallowed-tools` とは異なり、権限ルールはツールを利用可能なままにして、その実行を制御します。

ルールは、`ToolPrefix(glob_pattern)` の構文を使います。

| プレフィックス        | 制御するもの                   |
| ------------- | ---------------------------------- |
| `Bash(...)`   | シェルコマンドの実行            |
| `Edit(...)`   | ファイルの編集（パスのグロブ）           |
| `Write(...)`  | ファイルの書き込み（パスのグロブ）           |
| `Read(...)`   | ファイルの読み取り（パスのグロブ）           |
| `Grep(...)`   | 検索操作（パスのグロブ）      |
| `WebFetch(...)` | URL の取得（グロブまたは `domain:host`） |
| `MCPTool(...)` | MCP ツールの呼び出し              |

パスのルール（`Read`、`Edit`、`Write`、`Grep`）では、`*` は 1 階層のワイルドカードで、`**` は再帰的です。`Bash` のルールでは、`*` はスペースを含む任意の文字に一致します。括弧のないプレフィックスだけの指定は、その種類のすべての呼び出しに一致し、`Bash(cmd:*)` は `cmd` の前方一致と同等です。マッチングの完全な仕様については、[22-permissions-and-safety.md](22-permissions-and-safety.md#rule-matching-reference) を参照してください。

```bash
# Deny shell commands matching "rm*"
crok -p "Clean up this project" --deny "Bash(rm*)"

# Allow npm commands, deny sudo
crok -p "Set up the project" --allow "Bash(npm*)" --deny "Bash(sudo*)"

# Allow all bash commands (auto-approve without prompting)
crok -p "Build the project" --allow "Bash"
```

`--allow` と `--deny` は、繰り返し指定できます。拒否ルールは、許可ルールより優先されます。

---

## 出力形式

ヘッドレスモードは、`--output-format` で選択する 4 つの出力形式に対応しています。

### plain（デフォルト）

人間が読めるテキストで、そのまま表示したり、パイプに渡したりするのに適しています。

```
Here's a summary of the codebase...
```

### json

応答の完了後に出力される、単一の JSON オブジェクトです。応答のテキスト、停止理由、セッション ID、リクエスト ID（推論がある場合は `thought` も）が含まれます。プロンプトがモデルに到達した場合は、同じオブジェクトに、使用量のフィールド（`usage`、`num_turns`、`modelUsage`、コスト）も含まれます。`stopReason` は、スネークケースの ACP/Messages のトークン（`end_turn`、`max_tokens`、…）です。

```json
{
  "text": "Here's a summary of the codebase...",
  "stopReason": "end_turn",
  "sessionId": "abc123",
  "requestId": "xyz789",
  "num_turns": 7,
  "usage": {
    "input_tokens": 7210,
    "cache_read_input_tokens": 41000,
    "cache_creation_input_tokens": 0,
    "output_tokens": 1893,
    "reasoning_tokens": 412,
    "total_tokens": 50103
  },
  "modelUsage": {
    "grok-4.6": {
      "inputTokens": 7210,
      "outputTokens": 1893,
      "cacheReadInputTokens": 41000,
      "modelCalls": 7,
      "costUSD": 0.01268905
    }
  },
  "total_cost_usd": 0.01268905,
  "total_cost_usd_ticks": 126890500
}
```

使用上の注意:

- `usage` は、プロンプトのトークンを合計したもので、ターンの終了前に完了したサブエージェントも含まれます（サブエージェントは、それぞれの `modelUsage` のキーにも表示されます）。コンパクションやその他のサイドモデルの呼び出しは含まれません。
- **トークンのフィールドのポリシー（ヘッドレスの結果 / `end` / エラー時の使用量）:**
  - `usage.input_tokens` と `modelUsage.*.inputTokens` は、**キャッシュされていない分のみ**です。
  - `cache_read_input_tokens` / `cacheReadInputTokens` は、キャッシュヒットです。
  - `total_tokens` は、入力全体と出力の合計です（両方のキャッシュのバケットを含みます）:
    `total_tokens = input_tokens + cache_read_input_tokens + cache_creation_input_tokens + output_tokens`。
  - ACP の `_meta.usage.inputTokens`（PromptUsage）は、引き続きプロンプト**全体**の合計です。キャッシュを差し引くのは、ヘッドレスのプロジェクターだけです。使用量の自動化には、ヘッドレスのフィールドを使うことを推奨します。
- `num_turns` は、プロンプトの台帳に記録された、メインエージェントのモデルのラウンド数（使用量を報告したツールループのラウンド）を数えます。サブエージェントのサンプラーの呼び出しでは増えません。（サブエージェントを含む）モデルごとの呼び出し回数は、`modelUsage.*.modelCalls` に残ります。これは `--max-turns` と同じ系統のカウンターで、ラウンドに使用量がなかった場合やゲートに達した場合に、正確に一致することを保証するものではありません。
- `total_cost_usd` が現れるのは、サーバーが**完全な**コストを報告した場合だけです。ない場合は、未報告または不完全という意味で、無料という意味では決してありません。現在、コストが記録されるのは API キーでのトラフィックで、プール/OAuth の経路では、サーバーがコストを記録するまで省略されることがよくあります。一部の呼び出しにコストがなかった場合は、`cost_is_partial` が true になり、コストの浮動小数点数は**すべて**省略されます（`total_cost_usd` と、すべての `modelUsage.*.costUSD`）。そのため、利用側がモデルごとの行を合計して、実際には不完全な請求を完全なものに見せかけることはできません。
- コストを報告しないプロバイダー（xAI と OpenRouter 以外のすべて。サブスクリプションプランを含む）は、そのモデルの標準の API 価格で計算され、結果には `total_cost_usd` と並んで `cost_is_estimated: true` が付きます。既知の API 価格のないモデルの呼び出しは、コストのない呼び出しとして数えられます。
- `total_cost_usd_ticks` は、同じ値を正確な整数のティック（1 USD = 10^10 ティック）で表したもので、同じ条件で現れます。請求の照合に使ってください。呼び出しごとのティックを合計すると、サーバーの使用量エクスポートと正確に一致します。浮動小数点のドルでは、これを保証できません。
- サブエージェントの使用量を適用できなかった場合、ネストされたサブエージェントの使用量が不完全だった場合、または成功時の経路のドレインがタイムアウトした場合（ターンのタスクで最大 120 秒）は、`usage_is_incomplete` が true になり、コストの浮動小数点数も同じように省略されます（トークンの合計は、サブエージェントの分が少なく数えられている可能性があります）。キャンセルのスナップショットは、その長いドレインなしで取得され、サブエージェントがまだ稼働している間は不完全としてマークされます。不完全で、記録されたトークンがない場合は、`usage_is_incomplete` だけが出力されます（ゼロの `usage` オブジェクトは出力されません）。
- モデルに到達しなかったプロンプトでは、使用量のフィールドは省略されます。

`sessionId` フィールドは、あとで会話を再開するときに役立ちます。

失敗した場合、Crok はエラーオブジェクトを出力します（プロセスの終了コードは 0 以外）。プロンプトレベルの失敗では、使用量が記録されていれば、確定した使用量のフィールドも含まれることがあります。

```json
{"type":"error","message":"Couldn't start session: ..."}
```

### streaming-json

改行区切りの JSON で、1 行につき `type` のタグが付いたオブジェクトが 1 つ含まれます。エージェントの ACP セッション更新から導出されます。リーフのフィールド名（`toolCallId`、`kind`、`rawInput`、`rawOutput`）は ACP に従い、`toolName` と `usage` の行は xAI による追加です。`type` で切り替えて処理してください。

```json
{"type":"thought","data":"Analyzing the directory structure..."}
{"type":"tool_call","toolCallId":"call_1","title":"Read","kind":"read","status":"in_progress","toolName":"read_file","rawInput":{"path":"src/main.rs"},"content":[],"locations":[]}
{"type":"tool_call_update","toolCallId":"call_1","status":"completed","content":[],"rawOutput":{"lines":42},"locations":[]}
{"type":"text","data":"Here's a summary"}
{"type":"usage","messageId":"resp_1","stopReason":"end_turn","usage":{"input_tokens":812,"output_tokens":45,"cache_read_input_tokens":0,"cache_creation_input_tokens":0,"reasoning_tokens":0},"signature":"..."}
{"type":"end","stopReason":"end_turn","sessionId":"abc123","requestId":"xyz789","usage":{...},"num_turns":7,"modelUsage":{...}}
```

イベントの種類:

| 種類               | 説明                                                                                  |
| ------------------ | ------------------------------------------------------------------------------------------- |
| `text`             | エージェントの応答テキストの一部                                                          |
| `thought`          | 内部の推論（思考トークン）                                                          |
| `tool_call`        | エージェントが開始したツール呼び出し（`toolCallId`、`toolName`、`kind`、`status`、`rawInput`、`content`、`locations`） |
| `tool_call_update` | ツール呼び出しの進捗または結果（`status`、`rawOutput`、`content`、`locations`）            |
| `usage`            | 応答ごとの区切り（`messageId`、`stopReason`、`usage`、`signature`）。モデルの応答 1 つにつき 1 つ |
| `plan`             | エージェントの現在の計画（`entries`）                                                          |
| `available_commands` | ツールとスラッシュコマンドの一覧（`tools`、`commands`）                                          |
| `end`              | メタデータと、利用可能な場合は使用量のフィールドを含む、最後のイベント                                    |
| `error`            | エラーが発生しました（`message` と、あれば使用量のフィールドを含みます）                               |

`end` は、常に最後のイベントです。`end` の使用量のフィールドは、json オブジェクトの形式と一致します（スネークケースの、キャッシュされていない `input_tokens` と、安全なコストの浮動小数点数）。`end.stopReason` は、スネークケースのターンの停止理由（`end_turn`、`max_tokens`、`max_turn_requests`、`refusal`、`cancelled`）です。応答ごとの、プロバイダーのそのままの理由（例: `tool_use`、`pause_turn`）は、`usage` の行の `stopReason` にあります。応答ごとの `message_id`/`stopReason`/`signature` は、Messages API バックエンドで設定され、それ以外のバックエンドは、持っているものを報告します。

Crok は、`max_turns_reached` と `auto_compact_*` のイベントも出力することがあります。このリストは網羅的ではないものとして扱い、`type` で切り替えて処理してください。

### streaming-messages-json

Messages API の `stream-json` ワイヤーフォーマットによる、改行区切りの JSON です。データを運ぶ部分は、Messages の形式と完全に一致します。これには、`assistant`/`user` のメッセージ本文、`usage`、`tool_use`/`tool_result`、インラインの Web 検索、`stop_reason`、`--include-partial-messages` のイベントのフレーミングが含まれます。メッセージを再構築したり、使用量を読み取ったり、エラーを検出したりする利用側は、変更なしで動作します。

`system`/`init` と、終端の `result` の行には、メタデータが含まれます。Crok は、実際のデータを持つフィールドを出力し、埋められない、単なるプレースホルダーのフィールドは、ゼロで埋めずに省略します。そのため、これら 2 つの行は、`init`/`result` の厳密なスキーマ検証に通らない場合があります。個々のフィールドは以下に挙げます。どれか 1 つのフィールドを正式なものとして扱う前に、忠実度に関する注意を読んでください。プレースホルダーの形のない、きれいな xAI ネイティブのストリームには、`streaming-json` を使ってください。

ストリームは `system`/`init` の行で始まり、続いて、`message.content[]` に `text`、`thinking`、`tool_use` のブロックを含む `assistant` メッセージ、`tool_result` のブロックを運ぶ `user` メッセージ、そして終端の `result` が続きます。

```json
{"type":"system","subtype":"init","session_id":"abc123","apiKeySource":"user","model":"grok-4.6","cwd":"/repo","permissionMode":"default","tools":["read_file","bash"],"slash_commands":["review"],"mcp_servers":[{"name":"linear","status":"connected"}],"skills":[],"uuid":"..."}
{"type":"assistant","message":{"id":"msg_0","type":"message","role":"assistant","model":"grok-4.6","content":[{"type":"text","text":"Let me read the file."},{"type":"tool_use","id":"call_1","name":"read_file","input":{"path":"src/main.rs"}}],"stop_reason":"tool_use","stop_sequence":null,"usage":{...}},"parent_tool_use_id":null,"session_id":"abc123","uuid":"..."}
{"type":"user","message":{"role":"user","content":[{"type":"tool_result","tool_use_id":"call_1","content":"fn main() {}","is_error":false}]},"parent_tool_use_id":null,"session_id":"abc123","uuid":"..."}
{"type":"result","subtype":"success","is_error":false,"duration_ms":0,"duration_api_ms":0,"num_turns":7,"result":"Here's a summary...","stop_reason":"end_turn","total_cost_usd":0.0127,"usage":{"input_tokens":812,"output_tokens":210,"cache_read_input_tokens":0,"cache_creation_input_tokens":0,"server_tool_use":{"web_search_requests":0}},"modelUsage":{},"session_id":"abc123","uuid":"..."}
```

メッセージの種類:

| 種類        | 説明                                                              |
| ----------- | ---------------------------------------------------------------------- |
| `system`    | モデル、cwd、権限モード、ツール、スラッシュコマンド、MCP サーバーを含む、セッションの冒頭部分（`subtype: "init"`）。`subtype: "compact_boundary"` は、自動コンパクションを示します |
| `assistant` | モデルのメッセージ。`message.content[]` には `text`/`thinking`/`tool_use` が入り、インラインのバックエンド Web 検索では `server_tool_use`/`web_search_tool_result` も入ります |
| `user`      | ツールの結果。`message.content[]` 内の `tool_result` ブロックとして入ります         |
| `result`    | 最終的なテキスト、停止理由、使用量のフィールドを含む、終端のメッセージ         |

`assistant` と `user` のメッセージには、`session_id`、`uuid`、`parent_tool_use_id`（メインの会話では `null`）が含まれます。`system`/`init` と終端の `result` の行には、`session_id` と `uuid` はありますが、`parent_tool_use_id` はありません。

各行の `uuid` は、出力される行ごとに新しく生成されます。プロバイダー、メッセージ、イベントの ID ではなく、相関キーでもありません。プロバイダーの `message.id` とは一致しません（その値は `assistant.message.id` に入っています）。同じメッセージを表す行であっても、行ごとに一意で、行をまたぐ、または実行をまたぐ同一性は持ちません。相関付けや重複排除には使わないでください。

テキストと推論のチャンクは、モデルの応答ごとに 1 つのアシスタントメッセージにまとめられます。1 つの応答の並列の `tool_result` ブロックは、1 つの `user` メッセージにまとめられます。`result.result` は、最終的なアシスタントメッセージのテキストです。コンテンツブロックを生成しなかったモデルの応答は、デフォルトのモードでは `assistant` の行を出力しません。そのような応答を見せるのは `--include-partial-messages` だけで、空の `message_start` … `message_stop` のエンベロープとして現れます。

`init` では、`skills` は実際の値です。セッションのユーザーが呼び出せるスキル名の一覧で、セッションが通知するコマンドに由来する `slash_commands` のサブセットです。セッションがスキルを公開していない場合は `[]` です。`init` の行は、1 回だけ出力され、セッションが通知する `tools`、`slash_commands`、`skills` を取り込めるよう、最初の出力行まで遅延されます。Messages のスキーマには 2 つ目の `init` が定義されていないため、ストリーミングの開始後に変わるコマンドの一覧は、再通知されません。

そのほかの `init` のフィールドには、実際のデータが入ります。

- `apiKeySource` は、API キー認証では `user`、それ以外では `oauth` です。Crok は、スキーマの `project`、`org`、`temporary` のソースを区別しません。
- `permissionMode` は、Messages の列挙型に対応づけた、実際のヘッドレスのモードです。`--permission-mode` の値、`--yolo` の場合は `bypassPermissions`、それ以外は `default` です。`auto` のような Crok 独自のモードは、`default` にまとめられます。
- `mcp_servers[].status` は、`x.ai/mcp/list` の 1 回のスナップショットで、`streaming-messages-json` の場合にだけ出力されます。`connected`、`failed`、`needs-auth`、`pending`、`disabled` のいずれかです。まだハンドシェイク中のサーバーは `pending` です。`disabled` が設定されるのは、セッションが `sessionMcpResolved` を報告した後だけで、解決されていない一覧の行は、`enabled` がまだ false であっても `pending` です。スナップショットは、ブロッキングの起動の猶予を待ちません。その猶予は、プロンプトのツールセットには引き続き適用されます。ほかの出力形式は、この配列を省略し、`x.ai/mcp/list` を呼び出しません。

Crok は、データを持たない、スキーマの単なるプレースホルダーの `init` のフィールド（`claude_code_version`、`output_style`、`plugins`）を、ダミーの値を出力せずに省略します。

`result` には、`duration_ms`、`duration_api_ms`、`num_turns`、`stop_reason`、`total_cost_usd`、`usage`（Messages API の `message.usage` の形式）、`modelUsage` が含まれます。エラーのサブタイプでは、`errors[]` も含まれます。Crok は、権限の拒否を収集しないため、スキーマの常に空の `permission_denials` を省略します。`structured_output`（`--json-schema` 使用時）は、スキーマに合わせて、スネークケースです。

`model` は、`init` とすべての `assistant` フレームに現れます。判明していれば実際のモデル ID で、出力時にモデルが不明な場合に限り、リテラルの `"unknown"` です。

アシスタントフレームの `stop_sequence` は、エンドツーエンドで接続されています。設定された停止シーケンスでモデルが停止した場合（`stop_reason: "stop_sequence"`）は、プロバイダーが一致した停止シーケンスを運び、それ以外のすべての停止理由とバックエンドでは `null` です。`--include-partial-messages` のフレーミングでは、一致したシーケンスは、フラッシュされた `assistant` フレームと、部分的な `message_delta.stop_sequence` の両方に入るため、部分的な再構築がフレームと一致します。部分的な `message_start.stop_sequence` だけは `null` のままです。メッセージを開く時点では、一致したシーケンスが分からないためです。

出力されるエラーのサブタイプは、`error_max_turns`、`error_during_execution`、`error_max_structured_output_retries` です。スキーマの `error_max_budget_usd` のサブタイプは、crok に予算の機能がないため、出力されることはありません。

`result.usage` は、3 つのトークンのバケットが互いに重ならない、Messages の `message.usage` の形式で報告します。`input_tokens`（キャッシュされていない分）、`cache_read_input_tokens`、`cache_creation_input_tokens` です。Crok は、これらをターンの集計台帳から導出し、そのバケットに整形します。サブエージェントのキャッシュ作成は、`cache_creation_input_tokens` に含まれます。集計台帳はそれを独自のバケットとして追跡するため、もはや `input_tokens` に畳み込まれません。

`result.usage` は、データが欠けている場合でも、常に数値のバケットを出力します。これは、ターンの使用量の台帳が不完全な場合（`json` 形式で `usage_is_incomplete` が現れるのと同じ条件）や、集計の台帳がリデューサーにまったく届かなかった場合に起こります。Messages API のスキーマには、不完全または不在の使用量を示すマーカーがないため、crok が説明できないバケットは `0` にフォールバックします。どちらの場合も、リデューサーは stderr に警告を記録します。ここですべてがゼロの `usage` は、「無料」ではなく「不明」と読んでください。

ネストされた `server_tool_use` のカウンターには、値が入ります。`web_search_requests` は、この実行で出力された、*成功した*バックエンドの Web 検索の数です。失敗した検索と、open_page のような検索以外の `WebSearch` のアクションは、エラーになった検索を課金しない Messages API に合わせて、除外されます。失敗したバックエンド検索も、エラー形式（`content.type: "web_search_tool_result_error"`）の `web_search_tool_result` を出力しますが、カウントはされません。その `error_code` は、バックエンドから転送されたコードではなく、固定の `"unavailable"` というプレースホルダーです。crok にはサーバーサイドの `web_fetch` がないため、`web_fetch_requests` というキーはなく、プレースホルダーは省略されます。

バックエンドの Web 検索は、インラインです。前後のテキストと同じ `assistant` フレームに畳み込まれます。フレームには、`server_tool_use` ブロック（`name: "web_search"`、`input.query`）があり、すぐ後に `web_search_tool_result` ブロックが続きます。その結果ブロックの `tool_use_id` は `server_tool_use.id` に一致し、`content` は、`{type, url, title}` の `web_search_result` のヒットの配列です。これは、応答を複数のフレームに分割するのではなく、Messages API のインラインのサーバーツールの形式に合わせたものです。

X 検索とコードインタープリターは、文書化された相違点です。Messages API には、それらのインラインのブロックタイプが定義されていないため、汎用のままで、クライアントの `tool_use` ブロックと、`user` の `tool_result` として現れます。ほかのすべてのクライアントツールも同様に、`tool_use`/`tool_result` の分割を維持します。

`--include-partial-messages` は、生のイベントのフレーミングを出力するため、利用側は、Messages のストリーミングのアキュムレーターで各メッセージを再構築できます。フレーミングは、`message_start`、`content_block_start`/`content_block_delta`/`content_block_stop`、`message_delta`、`message_stop` です。アキュムレーターに必要な構造上のイベントが含まれます。差分は、Messages API のトークン単位のストリーミングより粗くなっています。ツールの入力は、単一の `input_json_delta` として届き、`citations_delta` は生成されません（下記参照）。その結果は、トークンごとのリプレイではなく、各メッセージの忠実な再構築です。

Messages API バックエンドでは、フレーミングは忠実です。`message_start` は、実際のプロバイダーの `message.id` と、入力側の `usage` を運びます。思考ブロックは、`signature_delta` を、ブロックの `content_block_stop` の前に、順序どおりに出力します。`message_start.usage` の入力側は、メッセージを開く時点で分かっている、プロンプト側の 3 つのバケットすべてを報告します。`input_tokens`（キャッシュされていない分）、`cache_read_input_tokens`、`cache_creation_input_tokens` です。そのため、キャッシュヒットは、あとの `message_delta`/`result` だけではなく、`message_start` でも確認できます。`output_tokens` は、そこでは `0` で始まり、`message_delta` で確定します。開始したものの、コンテンツを生成しなかった応答でも、コンテンツブロックのない `message_start` … `message_stop` のエンベロープが出力されます。

バックエンドによっては、応答ごとのメタデータを、ターンの終了時にしか提供しません。それらのバックエンドは、合成された `message_start.id` と、ゼロで初期化された入力の `usage` にフォールバックします。推論の `signature` は、最終的な `assistant` の行まで遅延され、その場合は、そちらが正式なものです。

ツール呼び出しの入力は、完全な引数の JSON を運ぶ、単一の `input_json_delta` として出力され、そのあとに `content_block_stop` が続きます。トークン単位の断片の連続ではありません。これは、Messages API の増分的な `partial_json` のストリーミングとの、意図的な相違点です。Crok の ACP のツール呼び出しの経路は、引数が完全に解析されると、各ツール呼び出しを 1 つの検証済みの JSON オブジェクトとして渡すため、単一の差分が正確な表現です。`partial_json` を連結する利用側は、どちらの方法でも同一のオブジェクトを再構築します。バックエンドの Web 検索の `server_tool_use` ブロックの `input.query` も、同じように、1 つの `input_json_delta` として出力されます。

Messages API の `citations_delta` は、Web 検索などから引用されたテキストの範囲に対する、インラインの引用を運びます。このストリームは、それを生成しません。Crok の Messages のコンテンツの差分は、テキスト、思考、署名、ツール入力の JSON に限られるため、`citations_delta` として提示できる引用のデータがありません。バックエンドの Web 検索のソース URL は、代わりに、完了した `web_search_tool_result` ブロックでインラインで報告されます（上記参照）。スパンごとのテキストの引用としては報告されません。

いくつかのフィールドには、忠実度に関する注意が当てはまります。

`duration_ms` は、プロンプトの実行にかかった実時間です。`duration_api_ms` は、*報告された*呼び出しごとのモデルの時間の合計です。自身の所要時間を報告しないモデル呼び出しは `0` として加算されるため、`duration_api_ms` は、実際の API 時間より少なく見積もられることがあります。

`num_turns` と `total_cost_usd` は、判明している場合は正式な値です。判明していない場合、`num_turns` は、このターンで完了したモデルの応答の数にフォールバックし、`total_cost_usd` は `0` にフォールバックします。完了したがコンテンツのない応答は、`assistant` の行を出力しませんが、それでもターンとして数えられます。使用量が過大に報告されることはありません。

`modelUsage` には、crok が追跡するモデルごとのトークンとコストのフィールドと、アクティブなモデルに帰属する `webSearchRequests` が含まれます。リデューサーは、モデルごとではなく、単一のグローバルな Web 検索の数を追跡するため、全体の数は、現在または最後のモデルに集約され、ほかの行は `0` のままです。モデルごとの `modelUsage.*.costUSD` は、そのモデルのコストが不明、または非公開の場合は `0` です。これは、最上位の `total_cost_usd` と同じ、フェイルクローズでゼロになる動作です。`json` 形式は、部分的な場合にコストの浮動小数点数を完全に省略しますが、このストリームは、そのフィールドを存在させたまま `0` にします。`contextWindow` は、現在のモデルの実際の合計コンテキストウィンドウ（crok が自動コンパクションに使うのと同じ値）で、現在のモデルの行にだけ現れます。ほかの行では省略され、ウィンドウが不明な場合は現在の行でも省略されます。`maxOutputTokens` には crok のカタログがないため、そのキーは完全に省略されます。モデルごとの内訳が得られない場合、`modelUsage` は `{}` です。

`streaming-json` と同様に、このストリームは読み取り専用です。ツールの承認やその他の双方向のフローには、ACP インターフェース（`crok agent`）を使います。

---

## ヘッドレスモードでのセッション管理

デフォルトでは、`crok -p` を呼び出すたびに、新しいセッションが作成されます。呼び出しをまたいでコンテキストを維持するには、セッションのフラグを使います。

### 名前付きセッション（`-s`）

ヘッドレスの呼び出しをまたいでコンテキストを引き継ぐには、`-r/--resume` または `-c/--continue` を使います。`-s/--session-id` は、**UUID** を指定した**新しい**セッション専用です（UUID でない場合や、対象のディレクトリですでに使われている場合はエラー）。以前の、非公開の `-s` による upsert/再開の動作はなくなりました。続けるには `-r`/`-c` を使ってください。`-r`/`-c` と併用する場合、`-s` には `--fork-session` が必要です。

```bash
# Start a headless session and capture its ID
crok -p "Review the changes in this PR" --output-format json | jq -r '.sessionId'

# Continue in the same session
crok -p "Now check for security issues" --resume "<id>"

# Optional: create with a client-chosen UUID (must not already exist)
crok -p "hello" --session-id "$(uuidgen | tr '[:upper:]' '[:lower:]')" --output-format json
```

> **注意:** `-s/--session-id` は、新しいセッションを作成するだけです（有効な UUID で、すでに使われている場合はエラー）。再開には `-r` を使ってください。

### 再開（`-r`）

`-r/--resume` フラグは、特定のセッションを ID で再開します。値が ID でない場合は、現在のディレクトリのタイトルで、大文字と小文字を区別せずに再開します（重複がある場合は、手動で名前を変更した唯一の一致が優先され、残りの重複は ID を示してエラーになります。UUID 形式の値は常に ID として扱われるため、スクリプトでは ID を使うことを推奨します）。セッションが存在しない場合は、エラーになります。

```bash
# Get the session ID from a previous JSON response
crok -p "Remember: the secret number is 42" --output-format json
# Output includes "sessionId": "abc123"

# Resume that exact session
crok -p "What's the secret number?" --resume abc123
```

### 続行（`-c`）

`-c/--continue` フラグは、現在の作業ディレクトリで最新のセッションを続けます。

```bash
crok -p "Continue where we left off" -c
```

### セッション ID の取り出し

`--output-format json` を使い、`sessionId` フィールドを解析します。

```bash
crok -p "Hello" --output-format json | jq -r '.sessionId'
```

---

## 入力と出力のパイプ

ヘッドレスモードは、Unix のパイプやリダイレクトと自然に組み合わせられます。

### 標準出力

```bash
# Pipe output to a file
crok -p "Generate a README" > README.md

# Parse JSON output with jq
crok -p "List files" --output-format json | jq -r '.text'
```

### 標準入力

ヘッドレスモードは、パイプされた stdin をプロンプトに読み込みません。外部のコンテンツは、コマンド置換または `--prompt-file` で渡してください。

```bash
# Include git diff as context via command substitution
crok -p "Write a concise commit message for these changes:

$(git diff --staged)"

# Or read the prompt from a file
crok --prompt-file ./prompt.txt
```

---

## CI/CD 連携の例

### 自動コードレビュー

```bash
crok -p "Review changes for bugs and security issues." \
  --output-format json --yolo | jq -r '.text' > review.md
```

### コミット前のフック

```bash
crok -p "Review staged changes for obvious bugs. Reply OK if fine, or list issues." \
  --yolo --output-format json | jq -r '.text' | grep -q "^OK" || exit 1
```

### バッチ処理

```bash
for file in src/*.js; do
  crok -p "Migrate $file from CommonJS to ES modules." --yolo
done
```

---

## スクリプティングのパターン

### Python ラッパー

Crok のヘッドレスモードは、OpenAI 互換のチャット補完 API としてラップできます。

```python
import asyncio
import json
import os

class CrokChat:
    """Simple OpenAI-compatible wrapper using headless mode."""

    def __init__(self, cwd="."):
        self.cwd = cwd
        self.env = {**os.environ}

    def _build_cmd(self, prompt, model, stream):
        return ["crok", "-p", prompt, "-m", model, "--cwd", self.cwd,
                "--output-format", "streaming-json" if stream else "json",
                "--yolo"]

    async def create(self, messages, model="grok-4.6", stream=False):
        prompt = messages[-1]["content"] if len(messages) == 1 else "\n".join(
            f"{m['role']}: {m['content']}" for m in messages
        )
        cmd = self._build_cmd(prompt, model, stream)

        if stream:
            return self._stream(cmd)

        proc = await asyncio.create_subprocess_exec(
            *cmd, env=self.env, stdout=asyncio.subprocess.PIPE
        )
        stdout, _ = await proc.communicate()
        data = json.loads(stdout.decode()) if stdout else {"text": ""}
        return {
            "choices": [{
                "message": {"role": "assistant", "content": data.get("text", "")},
                "finish_reason": "stop"
            }]
        }

    async def _stream(self, cmd):
        proc = await asyncio.create_subprocess_exec(
            *cmd, env=self.env, stdout=asyncio.subprocess.PIPE
        )
        async for line in proc.stdout:
            if not line.strip():
                continue
            event = json.loads(line)
            if event.get("type") == "text":
                yield {"choices": [{"delta": {"content": event["data"]}}]}
            elif event.get("type") == "end":
                yield {"choices": [{"delta": {}, "finish_reason": "stop"}]}


async def main():
    client = CrokChat(cwd=".")
    response = await client.create(
        [{"role": "user", "content": "What files are here?"}]
    )
    print(response["choices"][0]["message"]["content"])

asyncio.run(main())
```

### シェルスクリプト

```bash
#!/bin/bash
# Run a code review and exit with failure if issues are found

RESULT=$(crok -p "Review this PR for bugs. Output JSON with 'issues' array." \
  --output-format json --yolo | jq -r '.text')

ISSUE_COUNT=$(echo "$RESULT" | jq '.issues | length' 2>/dev/null || echo "0")

if [ "$ISSUE_COUNT" -gt 0 ]; then
  echo "Found $ISSUE_COUNT issues"
  echo "$RESULT" | jq '.issues[]'
  exit 1
fi

echo "No issues found"
```

---

## 自動化のための常に承認

`--always-approve`（エイリアスは `--yolo`、`--permission-mode bypassPermissions` と同じ）は、対話的な権限プロンプトなしでツール呼び出しを実行します。拒否ルール、フック、管理者によるロックは、引き続き適用されます（[権限と安全性](22-permissions-and-safety.md#permission-modes)を参照）。

```bash
crok -p "Format all files" --always-approve
crok -p "Run the tests and fix any failures" --cwd ~/projects/my-app --always-approve
```

エージェントサーバーと SDK については、[エージェントモード](15-agent-mode.md#automation-and-sdks)を参照してください。

---

## ヘッドレス用の環境変数

ヘッドレスモードに影響する主な環境変数は、次のとおりです。

| 変数                        | 説明                                                   |
| ------------------------------- | ------------------------------------------------------------- |
| `OPENROUTER_API_KEY`            | OpenRouter の API キー（CI で最も簡単な認証情報）           |
| `ANTHROPIC_API_KEY`             | Claude の API キー（`anthropic/...` のモデル）                       |
| `CROK_ANTHROPIC_CACHE_TTL`      | `5m` または `1h`（デフォルト）: Anthropic がリクエスト間でプロンプトキャッシュを保持する時間。リクエストが間を空けずに続く場合は、`5m` のほうが安価です |
| `CROK_ANTHROPIC_CACHE_DIAGNOSTICS` | `off` にすると、直前のリクエストとの違いを Anthropic に問い合わせなくなります（[キャッシュ診断](02-authentication.md#cache-diagnostics)を参照） |
| `DEEPSEEK_API_KEY`              | DeepSeek の API キー                                              |
| `META_API_KEY`                  | Meta Model API のキー（`meta/...` のモデル）。`MODEL_API_KEY` も使えます |
| `ZAI_API_KEY`                   | z.ai の GLM Coding Plan のキー（`glm/...` のモデル）              |
| `ZHIPU_API_KEY`                 | bigmodel.cn の GLM Coding Plan のキー（`glm-cn/...` のモデル）    |
| `XAI_API_KEY`                   | xAI 自身の API で提供されるモデル用の、通常の xAI API キー（任意） |
| `CROK_HOME`                    | 設定ディレクトリを上書きします（デフォルト: `~/.crok`）                |
| `CROK_LOG_FILE`                | ログファイルのパス（そのままパスとして使われます。ヘッドレスと TUI の両方で動作し、`RUST_LOG` に従います） |
| `RUST_LOG`                     | ログレベルのフィルター（例: `debug`）。ヘッドレスは stderr にログを出力します。     |

ブラウザーにアクセスできない CI 環境では、`OPENROUTER_API_KEY` を設定します。

```bash
export OPENROUTER_API_KEY="sk-or-..."
crok -p "Run the test suite" --yolo -m openrouter/x-ai/grok-4
```

---

## 終了コード

| コード | 意味                              |
| ---- | ------------------------------------ |
| `0`  | 成功。プロンプトが正常に完了しました |
| `1`  | エラー。認証の失敗、ネットワークエラー、または実行時エラー |
| `130` | SIGINT（Ctrl+C）により中断されました                                   |
| `143` | SIGTERM により終了しました                                            |

---

## ヘッドレス環境での認証

ヘッドレスで使う場合は、次のいずれかで認証します。

- **`OPENROUTER_API_KEY`**: CI で最も簡単です。上記の[環境変数](#environment-variables-for-headless)を参照してください。
- **`crok login openrouter --with-api-key`**: stdin から読み取ったキーを、ブラウザーなしで保存します。
- **`crok login openai-codex`**: ChatGPT サブスクリプションへのブラウザーでのサインインです。ブラウザーのあるマシンで実行し、必要に応じて `~/.crok/provider-auth/` を対象にコピーしてください。

保存済みのプロバイダーの認証情報は、自動的に使われます。[認証](02-authentication.md#headless-and-ci)を参照してください。

---

## ヒント

- ヘッドレスモードは、**デフォルトで新しいセッション**を開始します。呼び出しをまたいでコンテキストを維持するには、`-r/--resume` または `-c/--continue` を使ってください。
- `--output-format json` の応答には、常に `sessionId` が含まれ、フォローアップの呼び出しで `--resume` とともに使えます。
- `--yolo` と `--rules` を組み合わせて、ガードレールを設定できます: `crok -p "..." --yolo --rules "Never delete files"`。
- デバッグには、ログレベルを上げて stderr をキャプチャします: `RUST_LOG=debug crok -p "..." 2> debug.log`。

---

## プロジェクトルートの検出

Crok は、起動時に、`--cwd`（または現在のディレクトリ）から上方向にたどり、`.git` ディレクトリが見つかるところまでをプロジェクトのルートとして検出します。

注意: `--cwd` が大きなリポジトリ（モノレポなど）の内側にある場合、Crok はそのリポジトリをプロジェクトのルートとして検出し、検出の範囲（AGENTS.md、スキル、git の履歴）をそこに限定するため、起動が遅くなることがあります。範囲を小さく保つには、`--cwd` を、作業したい特定のサブプロジェクトに向けてください。

---

## ファイルの場所

Crok は、データを `~/.crok` に保存します（`CROK_HOME` で上書きできます。[ヘッドレス用の環境変数](#environment-variables-for-headless)を参照）。

| パス                     | 内容                              |
| ------------------------ | ------------------------------------- |
| `config.toml`            | ユーザー設定                    |
| `provider-auth/`         | 保存済みのプロバイダーの認証情報（OpenRouter、Codex、Anthropic、DeepSeek、GLM） |
| `sessions/`              | セッションのトランスクリプト（SQLite）          |
| `memory/`                | セッションをまたぐメモリのストア            |
| `logs/`                  | 内部のログファイル（たとえば `unified.jsonl`） |
| `logs/mcp/`              | MCP サーバーのログ                       |
| `skills/`                | ユーザーのスキル定義                |
| `personas/`              | ユーザースコープのエージェントのペルソナ            |
| `crash/`                 | クラッシュレポート                         |
| `trace-exports/`         | セッショントレースのエクスポート                 |
| `worktrees/`             | git ワークツリーのメタデータ                 |

### 読み取り専用の `~/.crok`

コンテナや CI では、`~/.crok` を読み取り専用でマウントします。

- `provider-auth/` をあらかじめ用意するか、`OPENROUTER_API_KEY` を使います
- セッションの永続化は、通知なしに失敗します（一時的なものになります）

```bash
export OPENROUTER_API_KEY="sk-or-..."
export CROK_DISABLE_AUTOUPDATER=1
crok -p "..." --no-auto-update
```

---

## 更新確認の抑制

このフォークからビルドされた Crok は、更新を確認することも、自分自身を更新することもないため、以下の設定は何も変更しません。grok 向けに書かれたスクリプトとの互換性のために残されています。

| 方法                          | 範囲     |
| ------------------------------- | --------- |
| `--no-auto-update`              | セッション   |
| `CROK_DISABLE_AUTOUPDATER=1`    | プロセス   |
| stderr が TTY でない場合（自動検出）  | 自動 |
| `[cli] auto_update = false`     | 永続|

`CROK_DISABLE_AUTOUPDATER` に偽の値（`0`、`false`、`off`、`no`、または空。大文字と小文字は問いません）を設定した場合は、未設定として扱われます。エージェント SDK は、起動するリーダー以外のエージェントに `CROK_DISABLE_AUTOUPDATER=1` を注入し（SDK の分離環境で偽の値にすると、更新はオンのままになります）、stdio エージェントは、管理対象のインストール（`$CROK_HOME/bin/grok`）から実行されない限り、バックグラウンドの更新をスキップします。

更新のメッセージは、**stderr** に出力されます。`--output-format json` のために、stdout はきれいなままです。[ヘッドレス用の環境変数](#environment-variables-for-headless)も参照してください。

---

## ヘッドレスの追加フラグ

これらのフラグは、上記の[コマンドラインオプション](#command-line-options)の表を補足するものです。そこにすでに挙げたフラグ（`--prompt-json`、`--prompt-file`、`--verbatim`、`--sandbox`、`--no-auto-update`）は、ここでは繰り返しません。

| フラグ                          | 説明                                       |
| ----------------------------- | ------------------------------------------------- |
| `--agent <NAME>`              | エージェント名または定義ファイルのパス                |
| `--agents <JSON>`             | JSON によるインラインのサブエージェント定義               |
| `--system-prompt-override`    | エージェントのシステムプロンプトを上書きします                |
| `--no-plan`                   | 計画モードを無効にします                                 |
| `--no-subagents`              | サブエージェントの起動を無効にします                |
| `CROK_MEMORY=0`                | このプロセスで、セッションをまたぐメモリを無効にします      |
| `--disable-web-search`        | Web 検索と取得のツールを無効にします                |
| `--no-alt-screen`             | インラインで実行します（代替画面を使いません）                  |
| `--worktree [NAME]`           | 現在のチェックアウトから git ワークツリーを作成し（未コミットの変更を含む）、そこでセッションを実行します。サブディレクトリから起動した場合は、ワークツリーの同じサブディレクトリに入ります。`-r` と併用すると、セッションは新しいワークツリーで再開されます。`--fork-session` とは併用できません。 |
| `--ref <REF>` / `--worktree-ref <REF>` | ワークツリーの基点にするブランチ/タグ/コミット（`--worktree` と併用）。未コミットの変更を重ねない、クリーンなチェックアウトです |

---

## 中断されたヘッドレスの実行

SIGINT/SIGTERM を受け取った場合:

- セッションの状態は、最後に完了したツール呼び出しまで保存されます
- ツールによるファイルの変更は、**ロールバックされません**
- 終了コードは、SIGINT では **130**（`128 + 2`）、SIGTERM では **143**（`128 + 15`）です。CI のパイプラインは、これらを通常のエラー（終了コード `1`）と区別できます
- 再開: `crok -p "continue" --resume "<id>"` または `crok -p "continue" --continue`

名前付きセッションと `-s`/`-r`/`-c` フラグの詳細については、[ヘッドレスモードでのセッション管理](#session-management-in-headless-mode)を参照してください。
