# エージェントモード（ACP）と IDE 連携

エージェントモードは、Crok を長時間稼働するサーバーとして実行し、クライアントが [ACP](https://agentclientprotocol.com)（JSON-RPC）で通信します。IDE、SDK、評価ハーネス、カスタムアプリから使えます。出力して終了する 1 回限りのプロンプトには、代わりに `crok -p` を使ってください（[ヘッドレスモード](14-headless-mode.md)）。

---

## 自動化と SDK

スクリプト、CI、評価、エージェントサーバーでは、対話的な権限プロンプトなしでツールが実行されるよう、常に承認で開始してください。拒否ルールとフックは引き続き適用されます。

```bash
# stdio (local process / many SDKs)
crok agent --always-approve stdio

# WebSocket server
crok agent --always-approve serve --bind 127.0.0.1:2419 --secret <token>
```

`session/new` でセッションごとに常に承認を設定することもできます。

```json
{
  "cwd": "/path/to/project",
  "mcpServers": [],
  "_meta": { "yoloMode": true }
}
```

対話的な TUI のユーザーは、通常はデフォルトの確認モード（または自動）のままにします。[権限と安全性](22-permissions-and-safety.md)を参照してください。

---

## ACP とは

[Agent Client Protocol（ACP）](https://agentclientprotocol.com)は、クライアントが JSON-RPC でコーディングエージェントと通信する方法を定義します。Crok では、次の内容を扱います。

- セッション（作成、ロード、再開）
- プロンプトとストリーミングされる返信
- ツール呼び出しの更新
- 推論 / 思考のストリーム
- セッションが常に承認でない場合の権限プロンプト

---

## stdio トランスポート

stdio は、ローカルで連携する一般的な方法です。エージェントは、標準入力と標準出力で JSON-RPC をやり取りします。

```bash
crok agent --always-approve stdio
```

代表的なクライアントは、IDE 拡張機能（Zed、Neovim、Emacs）、カスタムツール、ACP SDK です。

### オプション

エージェントのオプションは、すべてのトランスポート（`stdio`、`serve`、`headless`、`leader`）に適用されます。`agent` の後ろ、モード名の前に置きます。モード固有のフラグは、モードの後ろに置きます（たとえば `serve --bind`）。

```bash
crok agent --always-approve --model grok-4.6 stdio
crok agent --always-approve serve --bind 127.0.0.1:2419 --secret <token>
```

| フラグ | 説明 |
| ---- | ----------- |
| `-m, --model <MODEL>` | モデル ID（たとえば `grok-4.6`）。 |
| `--always-approve` | 対話的なツール権限プロンプトなしで実行します。エイリアス: `--yolo`。 |
| `--reauth` | エージェントの起動前に認証します。 |
| `--agent-profile <PATH>` | ファイルからエージェントプロファイルを読み込みます。 |
| `--leader` / `--no-leader` | 共有のリーダープロセスに接続するか、ローカルのエージェントを強制します。`off` 以外のサンドボックスプロファイルが要求された場合、ツールがプロセス内にとどまるよう、リーダーモードは拒否されます（[サンドボックスモード](18-sandbox.md)を参照）。 |

---

## サーバーモード

```bash
crok agent --always-approve serve --bind 127.0.0.1:2419 --secret <token>
```

クライアントは WebSocket で接続し、シークレットトークンで認証します。`--secret` を省略すると、エージェントは起動時に生成したトークンを表示します。または `CROK_AGENT_SECRET` を設定してください。プロセスは、クライアントが再接続しても状態を保持します。権限はほかのエントリポイントと同じです。[権限と安全性](22-permissions-and-safety.md)を参照してください。

これは自分で運用するサーバーです。Crok のホスト型クラウドサンドボックスは `crok agent serve` を実行しません。

---

## WebSocket リレー

インターネット経由でエージェントに到達するには、エージェントをリレーに接続し、ブラウザーを同じリレーに向けます。

```bash
crok agent --always-approve headless --grok-ws-url wss://your-relay.example.com/ws
```

---

## ACP プロトコルの基本

通信は JSON-RPC 2.0 形式に従います。典型的なセッションのライフサイクルは次のとおりです。

1. **初期化** -- クライアントが機能を指定して `initialize` を送信する
2. **セッションの作成** -- クライアントが作業ディレクトリを指定して `session/new` を送信する
3. **プロンプトの送信** -- クライアントがユーザーのメッセージとともに `session/prompt` を送信する
4. **更新の受信** -- エージェントが、ストリーミングされるコンテンツを含む `session/update` 通知を送信する
5. **権限の処理** -- エージェントがツール実行の承認を求めることがある（または、権限モードに基づいて許可または拒否する）

### アーキテクチャ

```
+------------------------------------------+
|           ACP Client                     |
|  (IDE, Editor, Custom Application)       |
+-------------------+----------------------+
                    | JSON-RPC over stdio
+-------------------v----------------------+
|           crok agent stdio               |
|                                          |
|  +---------+  +---------+  +---------+   |
|  | Session |  |  Tools  |  |   MCP   |   |
|  | Manager |  | Registry|  | Servers |   |
|  +---------+  +---------+  +---------+   |
+------------------------------------------+
```

---

## ストリーミング更新

ACP は構造化されたイベントをストリーミングします。各 `session/update` 通知には、更新の種類を示す `sessionUpdate` フィールドがあります。

| `sessionUpdate` の値 | 説明                                            |
| --------------------- | ----------------------------------------------------- |
| `agent_message_chunk` | エージェントの応答テキストの一部。                 |
| `agent_thought_chunk` | エージェントの内部推論の一部。            |
| `tool_call`           | 新しいツール呼び出し（タイトル、種類、状態、入力）。   |
| `tool_call_update`    | 実行中のツール呼び出しの状態または結果の更新。 |
| `plan`                | エージェントの実行計画。                           |

各更新は自身の種類を示すので、クライアントは推論、ツール呼び出し、応答テキストをそれぞれ別のパネルで表示できます。

---

## 拡張メソッド

基本の ACP プロトコルに加えて、Crok は、基本プロトコルにない機能のために `x.ai/` プレフィックスの拡張メソッドを定義しています。対象は次のとおりです。

| カテゴリ                   | プレフィックス               | 例                                         |
| -------------------------- | -------------------- | ------------------------------------------------ |
| **ファイルシステム**             | `x.ai/fs/*`          | `list`, `exists`, `read_file`, `write_file`      |
| **Git**                    | `x.ai/git/*`         | `status`, `stage`, `commit`, `diffs`, `discard`  |
| **Git ワークツリー**           | `x.ai/git/worktree/*`| `create`, `remove`, `apply`, `list`, `gc`        |
| **検索**                 | `x.ai/search/*`      | `fuzzy/open`, `fuzzy/change`, `content`          |
| **ターミナル**               | `x.ai/terminal/*`    | `create`, `kill`, `output`, `wait_for_exit`      |
| **セッション管理**     | `x.ai/session/*`     | `fork`, `resolve_local_for_worktree_resume`      |
| **会話と履歴** | `x.ai/*`             | `prompt_history`, `rewind/*`, `compact_conversation` |
| **認証**         | `x.ai/auth/*`        | `get_url`, `submit_code`                         |
| **フィードバックとテレメトリ**   | `x.ai/*`             | `feedback`, `telemetry/*`                        |

ここでの表は、各カテゴリの代表的なメソッドを示しています。`x.ai/*` のセットはこのハーネス固有のもので、リリースごとに増える可能性があるため、網羅的なものとは考えず、利用可能なメソッドはエージェントの `initialize` レスポンスから確認してください。

### 通知（エージェントからクライアントへ）

エージェントは、リアルタイムの更新のために、クライアントにプッシュ通知を送信します。

| 通知               | 説明                          |
| -------------------------- | ------------------------------------ |
| `x.ai/search/fuzzy/status` | あいまい検索の結果の更新          |
| `x.ai/git/worktree/status` | ワークツリー作成の進捗           |
| `x.ai/fs_notify`           | ファイルシステム変更の通知       |
| `x.ai/fs/index`            | ファイルインデックス全体の更新            |
| `x.ai/fs/index/delta`      | ファイルインデックスの差分更新        |
| `x.ai/session_notification`| セッション固有の更新（差分レビュー、再試行の状態、自動コンパクト） |
| `x.ai/session/update`      | セッションの更新（ツール呼び出し、コンテンツ） |

---

## セッションの設定オプション

`session/new` と `session/load` のレスポンスには、型付きの `configOptions` リストが含まれます（標準の ACP であり、`x.ai/` の拡張ではありません）。実行中のオプションは `session/set_config_option` で変更します。

| `configId` | カテゴリ | 効果 |
|------------|----------|--------|
| `model` | `model` | セッションのモデルを切り替えます（`allowed_models`、チャットゲートウェイのルーティング）。値は文字列の ID である必要があります。 |
| `reasoning_effort` | `thought_level` | モデルを変更せずに、現在のモデルに推論の強度を適用します（プロンプトの書き換えも `allowed_models` のゲートもありません）。値は文字列の ID（`minimal`、`low`、`medium`、`high`、`xhigh`）である必要があります。モデルが `supportsReasoningEffort` を通知していない場合は、警告とともに破棄されます。 |

```json
{
  "sessionId": "…",
  "configId": "reasoning_effort",
  "value": { "value": "high" }
}
```

レスポンスは、**更新後の完全な**オプションリストです。`config_option_update` セッション通知が、それを購読しているすべてのクライアントに反映します。リーダーモードでは、プロキシが `configId: model` を監視し、各クライアントの `default_model` を同期した状態に保ちます。真偽値は拒否されます。真偽値のオプションの公開は、まだ実装されていません。

---

## セッションの `_meta` オプション

`session/new` の任意のフィールドです。

| フィールド | 説明 |
| ----- | ----------- |
| `rules` | システムプロンプトに追加される追加ルール。 |
| `systemPromptOverride` | 置き換え用のシステムプロンプト。 |
| `agentProfile` | エージェントプロファイルの名前または JSON オブジェクト。 |
| `yoloMode` | `true` の場合、このセッションで常に承認になります。 |
| `autoMode` | `true` の場合、このセッションで自動の権限モードになります。常に承認がすでにオンの場合は、そちらが優先されます。 |

```json
{
  "cwd": "/path/to/project",
  "mcpServers": [],
  "_meta": { "yoloMode": true }
}
```

---

## ACP SDK

公式の SDK ライブラリは、複数の言語で提供されています。

| 言語   | パッケージ                                                                                  |
| ---------- | ---------------------------------------------------------------------------------------- |
| TypeScript | [`@agentclientprotocol/sdk`](https://www.npmjs.com/package/@agentclientprotocol/sdk)     |
| Rust       | [`agent-client-protocol`](https://crates.io/crates/agent-client-protocol)                |
| Python     | [`agent-client-protocol-python`](https://github.com/PsiACE/agent-client-protocol-python) |
| Go         | [`acp-go-sdk`](https://github.com/coder/acp-go-sdk)                                     |
| Kotlin     | [`acp`](https://github.com/agentclientprotocol/kotlin-sdk)                               |

---

## 対応クライアント

| クライアント                                                   | 状況      |
| -------------------------------------------------------- | ----------- |
| [Zed](https://zed.dev/docs/ai/external-agents)           | 対応   |
| [Neovim](https://neovim.io)（CodeCompanion、avante.nvim） | 対応   |
| [Emacs](https://github.com/xenodium/agent-shell)         | 対応   |
| [marimo notebook](https://github.com/marimo-team/marimo) | 対応   |
| JetBrains                                                | 近日対応予定 |

---

## 連携の例: TypeScript の ACP クライアント

```typescript
import { spawn, ChildProcess } from "child_process";
import * as readline from "readline";

class CrokACPChat {
  private proc!: ChildProcess;
  private sessionId!: string;
  private rl!: readline.Interface;

  constructor(private cwd = ".") {}

  async init() {
    this.proc = spawn("crok", ["agent", "--always-approve", "stdio"]);
    this.rl = readline.createInterface({ input: this.proc.stdout! });

    await this.request("initialize", {
      protocolVersion: 1,
      clientCapabilities: {
        fs: { readTextFile: true, writeTextFile: true },
        terminal: true,
      },
    });

    const { sessionId } = await this.request("session/new", {
      cwd: this.cwd,
      mcpServers: [],
      _meta: { yoloMode: true },
    });
    this.sessionId = sessionId;
    return this;
  }

  private async request(method: string, params: any): Promise<any> {
    return new Promise((resolve) => {
      const msg = JSON.stringify({ jsonrpc: "2.0", id: 1, method, params });
      this.proc.stdin!.write(msg + "\n");

      this.rl.once("line", (line) => {
        resolve(JSON.parse(line).result || {});
      });
    });
  }

  async *streamPrompt(text: string) {
    const msg = JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "session/prompt",
      params: {
        sessionId: this.sessionId,
        prompt: [{ type: "text", text }],
      },
    });
    this.proc.stdin!.write(msg + "\n");

    for await (const line of this.rl) {
      const data = JSON.parse(line);

      if (data.method === "session/update") {
        const update = data.params.update;
        yield update; // { sessionUpdate, content, title, ... }
      } else if (data.result) {
        break; // Final response
      }
    }
  }
}

// Usage
const client = await new CrokACPChat(".").init();

for await (const update of client.streamPrompt("List the files in this project")) {
  switch (update.sessionUpdate) {
    case "agent_message_chunk":
      process.stdout.write(update.content?.text || "");
      break;
    case "agent_thought_chunk":
      console.log(`\n[Thinking: ${update.content?.text}]`);
      break;
    case "tool_call":
      console.log(`\n[Tool: ${update.title}]`);
      break;
  }
}
```

---

## リソース

- [ACP 仕様](https://agentclientprotocol.com/protocol/prompt-turn)
- [プロトコルの紹介](https://agentclientprotocol.com/overview/introduction)
