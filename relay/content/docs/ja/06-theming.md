# テーマと外観のカスタマイズ

Crok Build は、TUI のすべての色を、一元化されたテーマから取得します。Crok の実行中にテーマを切り替えたり、Crok Desktop と 1 つのテーマ設定を共有したり、設定ファイルでスクロールバックのレイアウト、アニメーション、ブロックのスタイルを調整したりできます。

---

## 利用できるテーマ

Crok には 6 つの組み込みテーマに加えて、`auto` オプションがあります。`auto` は、ターミナルではダークで、Crok Desktop ではシステムの外観に従います。

| テーマ | 設定での名前 | 説明 | トゥルーカラーが必要 |
|-------|-------------|-------------|--------------------|
| **GrokNight** | `groknight`, `grok-night`, `dark` | マゼンタのアクセントを持つ、ニュートラルなダークの基調。デフォルトのテーマです。256 色や 16 色のターミナルでも、量子化後もきれいに見えます。 | いいえ |
| **GrokDay** | `grokday`, `grok-day`, `light`, `day` | 明るいターミナルの背景向けのライトテーマ。 | いいえ |
| **TokyoNight** | `tokyonight`, `tokyo-night`, `tokyo` | Tokyo Night のパレットによる、青みがかったダークの背景。量子化されると持ち味が失われます。 | はい |
| **RosePineMoon** | `rosepine`, `rose-pine`, `rosepine-moon`, `rose-pine-moon` | Rosé Pine ファミリーの、モーヴのアクセントを持つ落ち着いたダークのパレット。 | はい |
| **OscuraMidnight** | `oscura`, `oscura-midnight` | 紫のアクセントを持つ、深いダークの基調。 | はい |
| **Terminal** | `terminal`, `terminal-default`, `transparent`, `native` | ターミナル自身の色。独自の背景を持たないので、ターミナルのキャンバス（透過、背景画像）がそのまま透けて見えます。 | いいえ |

テーマ名は、大文字と小文字を区別しません。`auto` オプション（エイリアスは `system`）については、[自動テーマ](#auto-theme)で説明しています。

### Terminal テーマ

`terminal` は、サーフェスの背景を一切描画せず、独自の色もほとんど定義しません。すべてがターミナルのプロファイルから来ます。スクロールバック、コンポーザー、モーダル、ステータスラインはターミナルのキャンバスをそのまま見せるので、透過ウィンドウや画像を背景にしたウィンドウは、シェルと同じように Crok でも透けて見えます。本文のテキストにはターミナルのデフォルトの前景色を使い、アクセント（エラー、差分、リンク、構文）にはプロファイルの 16 色の ANSI パレットを使います。明るい背景か暗い背景かを前提とせずに、プロファイルの色を借りるため、外観の検出なしで、どのプロファイルでも読みやすく、どの色深度でも同じように描画されます。

このテーマは背景をまったく描画しません。メッセージは帯の上ではなく、太字で描画され、メニューやプロンプトのパネルはターミナルのキャンバスの上に直接置かれ、どのメニューでも選択中またはホバー中の行には反転表示（ターミナル自身の前景色と背景色の入れ替え）が使われるため、どの組み合わせでも、どのプロファイルでも読みやすいままです。装飾（アイドル状態の枠線、区切り線、スクロールバーのつまみ）には、ANSI の *bright black* が前景色として使われます。これは、プロファイルが独自の減光した色として調整するパレットのスロットです。アクティブなコンポーザーの枠線のようなフォーカスされた要素は、デフォルトの前景色のままなので、フォーカスは引き続き目立ちます。このテーマでは、Crok はカーソルの色にも手を加えません（ほかのテーマは、カーソルの色をアクセントに合わせます）。

```toml
[ui]
theme = "terminal"
```

コントラストは、ターミナルのプロファイルしだいです。bright black のスロットが非常に暗いプロファイルでは、Crok が色をハードコードせず、すべてをパレットから導き出すため、区切り線がかすんで見えます。

このテーマは、段階的に提供されています。お使いのアカウントに提供が届くまでは、`/theme` と `/settings` には表示されず、その名前は解釈されず、設定された `theme = "terminal"` はデフォルトのテーマにフォールバックします。提供に先立ってローカルで有効にするには、`CROK_TERMINAL_THEME=1`（または `config.toml` の `[features] terminal_theme = true`）を設定してください。

### ミニマルモードにテーマはありません

**ミニマルモード**（`--minimal`）は、常に、ターミナルネイティブな固定の 1 つのパレットで描画し、`theme` の設定を完全に無視します（フル TUI では引き続き適用されます）。ミニマルはターミナル自身の背景に直接描画するため、ターミナルのデフォルトの前景色と背景色、および 16 色の ANSI パレットを使います。これは `git` や `ls` が使うのと同じ色で、検出や設定なしに、ライトでもダークでも、どのターミナルのプロファイルでも読みやすいままです。`/theme` と `/settings` のテーマの行は、ミニマルモードでは使えません。

ミニマルモードの構文ハイライトは、ライトとダークのテーマファイルを切り替え**ません**（極性の検出は意図的に避けています）。ほぼ灰色のトークンはターミナルのデフォルトの前景色を引き継ぎ、色味のあるトークンは基本の ANSI アクセント（赤/緑/黄/青/マゼンタ/シアン）を使うので、ファイルの読み取り結果やフェンス付きコードは、ライトとダークのどちらのプロファイルでも読みやすいままです。

---

## テーマを切り替える

### TUI で

`/theme` スラッシュコマンド（エイリアスは `/t`）を実行して、テーマピッカーを開きます。矢印キーでリストを移動すると、Crok は各テーマをリアルタイムでプレビューします。Enter を押すと選択を適用して保存し、Escape を押すと元に戻ります。入力すると、テーマの設定での名前のいずれかでリストが絞り込まれるため、`/theme transparent` で Terminal の行に絞り込めます。

ピッカーを使わずに切り替えるには、名前を直接渡します。

```
/theme tokyonight
```

ピッカーから選ばずに `/theme` だけを送信すると、次のテーマに切り替わります。

### 設定ファイルで

`~/.crok/config.toml` でテーマを設定します。

```toml
[ui]
theme = "tokyonight"
```

---

## 自動テーマ

`[ui].theme` は、ターミナルと Crok Desktop で共有されます。これを `auto` に設定すると、それぞれが独自のルールに従います。

```toml
[ui]
theme = "auto"
```

| クライアント | `theme = "auto"` の場合 |
|--------|-----------------------|
| **ターミナル** | オペレーティングシステムの外観にかかわらず、常にダーク。 |
| **Crok Desktop** | オペレーティングシステムのライト/ダークの外観に従い、それに合わせて切り替わります。 |

ターミナルでは、`auto` は **GrokNight** を表示します。別のダークテーマを選ぶには、`auto_dark_theme` を使います。

```toml
[ui]
theme = "auto"
auto_dark_theme = "tokyonight"
```

`auto_light_theme` も引き続き受け付けられますが、ターミナルがそれを使うことはありません。ライトのターミナルでは、`theme = "grokday"` のように、ライトテーマを名前で選んでください。

`theme = "system"` は `theme = "auto"` のエイリアスです。

`config.toml` を編集せずにテーマや `auto` を強制するには、`CROK_THEME`（または `LC_GROK_THEME`）を設定することもできます。これはターミナルにのみ適用されるため、`CROK_THEME=grokday crok` でターミナルはライトになり、Crok Desktop は引き続きシステムに従います。

### 設定ペインで

`/settings`（エイリアスは `/config`）を実行し、**外観**カテゴリを開くと、**自動ダークテーマ**を対話的に設定できます。`/theme` ピッカーで `auto` を選択すると、ターミナルがそれに切り替わります。

---

## 色のサポートの検出

起動時に、Crok はターミナルの色の機能レベルを検出します。

| レベル | 説明 | 検出 |
|-------|-------------|-----------|
| **トゥルーカラー**（24 ビット） | フル RGB カラー。すべてのテーマが設計どおりに描画されます。 | `COLORTERM=truecolor` または同等のターミナルの機能 |
| **256 色** | インデックス付きパレット。RGB の値は最も近いパレットの項目に対応づけられます。 | 標準の xterm-256color |
| **16 色** | ANSI の名前のみ。色は最も近い ANSI カラーに対応づけられます。 | 基本的なターミナルのサポート |

`NO_COLOR` を設定すると、Crok は色を出力せず、モノクロで描画します。

`/doctor` を実行すると、検出された色のレベルと、このターミナルで利用できるテーマが表示されます。トゥルーカラーが利用できない場合、Doctor は関連するセットアップ手順を表示するか、ターミナルの制限を説明します。

### 自動量子化

すべてのテーマは、完全な RGB の値で定義されています。起動時に、Crok はすべての色を、検出された機能レベルに合わせて量子化します。つまり、次のようになります。

- **トゥルーカラー**のターミナルでは、色はそのまま渡されます。
- **256 色**のターミナルでは、各 RGB の値が最も近いインデックス付きパレットの項目に対応づけられます。
- **16 色**のターミナルでは、色は ANSI の名前に対応づけられます。

GrokNight と GrokDay は、量子化してもきれいに見えるニュートラルな灰色を使っています。TokyoNight、RosePineMoon、OscuraMidnight は、特徴的な色味のある背景を使っており、量子化されると持ち味が失われます。そのため、テーマピッカーはトゥルーカラーでないターミナルでは、これらを非表示にします。

### 実行時に生成される色

実行時に生成される色（構文ハイライト、背景のブレンド）も、同じパイプラインで量子化されるため、あらゆる種類のターミナルで一貫した見た目になります。

---

## カーソルの色

Crok は、Crok のセッションがアクティブであることを示すため、OSC 12 エスケープシーケンスを使って、ターミナルのカーソルを現在のテーマの `accent_user` の色に設定します。カーソルの色は、次のようになります。

- 起動時とテーマの切り替え時に適用されます。
- 終了時に、OSC 112 でターミナルのデフォルトにリセットされます。

これは、OSC 12 をサポートするターミナル（最近のほとんどのターミナル）で動作します。

---

## コンパクトモード

`/compact-mode` スラッシュコマンドで、コンパクトモードを切り替えます。コンパクトモードでは、次のようになります。

- 外側の縦方向の余白を取り除きます（上下のマージンが 0 になります）。
- 横方向の余白を最小（1 列）に減らします。
- プロンプト領域と情報ブロックの上側の余白を減らします。

この設定は、`~/.crok/config.toml` の `[ui].compact_mode` に保存され、再起動後も維持されます。

小さな画面でコンテンツの領域を最大化するには、コンパクトモードを使ってください。

---

## 構文ハイライト

Crok は、コードブロックの構文ハイライト用に 3 つの `.tmTheme` ファイルを同梱しており、有効なテーマに応じて 1 つを選択します。

- `grok-night.tmTheme` -- GrokNight、RosePineMoon、OscuraMidnight
- `grok-day.tmTheme` -- GrokDay
- `tokyo-night.tmTheme` -- TokyoNight

テーマを切り替えると、Crok は対応するファイルを自動的に選択します。`.tmTheme` ファイルはバイナリに組み込まれているため、独自のものに置き換えることはできません。

---

## pager.toml による詳細なカスタマイズ

TUI の外観を細かく制御するには、`~/.crok/pager.toml` を作成します。このファイルで、スクロールバックのレイアウト、ブロックのスタイル、アニメーションなどを制御します。すべての設定にデフォルトがあるので、上書きする値だけを指定してください。（開発ビルドでは、このファイルがすべてのデフォルトをコメントアウトしたテンプレートとして生成されます。上書きするには行のコメントを外してください。コメントアウトされたままの値は、将来のデフォルトに追従し続けます。）

### レイアウト

ビューポートの余白とブロックの間隔を制御します。

```toml
[scrollback.layout]
outer_vpad = 1          # Vertical padding (top/bottom) for the viewport
outer_hpad_left = 2     # Left margin (minimum: 1)
outer_hpad_right = 2    # Right margin (minimum: 1)
block_pad_left = 2      # Padding between accent line and content
block_pad_right = 2     # Padding after content at right edge
```

### スクロールバー

```toml
[scrollback.scrollbar]
enabled = true          # Show/hide the scrollbar
gap_left = 0            # Gap between content and scrollbar (0 = adjacent)
gap_right = 0           # Gap between scrollbar and screen edge (0 = at edge)
# scrollbar_bg = "none" # Override background color (or "none" for theme default)
# scrollbar_fg = "none" # Override thumb color (or "none" for theme default)
```

### スクロールの動作

```toml
[scrollback.scroll]
margin = 0                  # Context lines above/below selected entry (0 = edge)
min_page_fraction = 0       # Minimum scroll as % of viewport (0-100)
follow_indicator = "center" # "center" = show the ▼/▲ scroll arrows, "none" = hidden
follow_auto_select = true   # Auto-select latest entry when following
follow_by_overscroll = true # Scrolling past bottom engages follow mode
anchor_on_fold = true       # Keep block header at same screen position when folding
```

### 表示オプション

```toml
[scrollback.display]
sticky_headers = true              # Pin user prompts as headers when scrolled past
tab_width = 4                      # Spaces per tab character (0 = pass through)
expandable_indicator = true        # Show "›" on foldable collapsed entries
expandable_indicator_char = "›"    # Character to use (default: "›")
collapsed_accent_char = "❙"        # Accent for collapsed groupable blocks (falls back to "|" on the legacy Windows console)
dim_accent = 0.5                   # Blend factor for dimmed accents (0.0-1.0)
line_under_last_entry = false      # Horizontal line below last entry
selection_buttons = false          # Show copy/view buttons on selection box
```

### アニメーション

```toml
[animation]
fps = 30           # Frame rate (1-60). Higher = smoother, more CPU
wave_rows = 32     # Rows per wave cycle for accent animation
```

### ブロックのスタイル: 編集の差分

```toml
[scrollback.blocks.edit]
indent = true                   # Indent diff content
vpad = false                    # Vertical padding around diffs
# expanded_by_default = true    # Unset follows Collapsed edit blocks. When that setting is on,
                                # edits start collapsed even if this line is true.
hunk_separator = "…"            # Separator between hunks ("…", "───", "⋯", or "" for none)
dual_line_numbers = false       # Two-column line numbers (old + new, like GitHub)
# line_summary = false          # Show +N/-M in the collapsed header; unset follows the same flag
# bg = "none"                   # Block background ("none", "light", "dark")
```

### ブロックのスタイル: 思考/推論

```toml
[scrollback.blocks.thinking]
accent_enabled = true       # Show accent line for thinking blocks
animate = true              # Animate accent line while thinking
truncated_lines = 3         # Lines to show in truncated mode
bg_blend = 70               # Markdown-color blend with background (0-100)
header = true               # Show "Thinking..." header
header_bright = false       # Bright header style (vs dim/muted)
```

### ブロックのスタイル: ツール呼び出し

```toml
[scrollback.blocks.tool]
muted_collapsed = true     # Gray out collapsed tool calls
dim_details = true          # Dim parenthetical details (line counts, match counts)
bullet = "diamond"          # Bullet style before tool headers
```

利用できる箇条書きのスタイルは次のとおりです。

| 設定値 | 文字 | 説明 |
|-------------|-----------|-------------|
| `none` | (none) | 箇条書きなし |
| `dot` | `·` | 中黒（最小） |
| `small-circle` | `•` | 箇条書きの点 |
| `circle` | `●` | 塗りつぶしの円 |
| `small-triangle` | `▸` | 右向きの小さな三角形 |
| `triangle` | `▶` | 右向きの三角形 |
| `diamond` | `◆` | 塗りつぶしのひし形（デフォルト） |

### ブロックのスタイル: 実行（シェルコマンド）

```toml
[scrollback.blocks.execute]
first_lines = 2                   # Output lines shown at start in truncated mode
last_lines = 3                    # Output lines shown at end in truncated mode
accent_enabled = true             # Show accent line (animated while running)
header_style = "label"            # "shell" ($ prefix) or "label" (Run prefix)
muted_command_collapsed = true    # Mute command text when collapsed
```

### ブロックのスタイル: ユーザーのプロンプト（スクロールバック）

```toml
[scrollback.blocks.prompt]
vpad = true            # Vertical padding
bg = "light"           # Background ("none", "light", "dark")
show_prefix = true     # Show the prompt prefix character
min_lines = 2          # Minimum content lines in truncated/sticky mode
```

### プロンプト入力ウィジェット

```toml
[prompt]
collapse_unfocused = true    # Collapse when scrollback is focused
mouse_hover = true           # Show hover highlight on mouse over
show_prefix = true           # Show the prompt prefix character
```

### ターミナルの動作

```toml
[terminal]
alt_screen = "auto"    # "auto", "always", or "never"
```

代替画面のポリシー:
- `auto` -- 通常のターミナルと通常の tmux ではフルスクリーン。tmux のコントロールモードと Zellij ではインライン。
- `always` -- 常にフルスクリーンに入ります。
- `never` -- フルスクリーンに入りません。メインのスクロールバック内でインライン実行します。

### プラグイン UI

```toml
disable_plugins = false   # Set to true to hide /hooks, /plugins commands and annotations
```

---

## テーマのカラースロット

各テーマは、TUI 全体で使われる次のカラースロットを定義しています。

**背景:** `bg_base`, `bg_light`, `bg_dark`, `bg_highlight`, `bg_hover`, `bg_terminal`, `bg_visual`

**アクセント:** `accent_user`, `accent_assistant`, `accent_thinking`, `accent_tool`, `accent_system`, `accent_error`, `accent_success`, `accent_running`, `accent_skill`, `accent_plan`, `accent_verify`, `accent_remember`, `accent_model`

**テキスト:** `text_primary`, `text_secondary`

**グレー:** `gray_dim`, `gray`, `gray_bright`

**セマンティック:** `command`, `path`, `running`, `warning`, `fuzzy_accent`

**枠線とスクロールバー:** `selection_border`, `hover_border`, `prompt_border`, `prompt_border_active`, `scrollbar_bg`, `scrollbar_fg`

**ペースト:** `paste_bg`, `paste_fg`, `paste_dim`

**差分:** `diff_delete_bg`, `diff_delete_fg`, `diff_insert_bg`, `diff_insert_fg`, `diff_equal_fg`, `diff_gutter_fg`

**Markdown:** 見出しの色（`md_heading_h1`-`md_heading_h6`）、`md_code`、`md_code_bg`、`md_text`、`md_muted`、`md_task_checked`、`md_task_unchecked`、`link_fg`

テーマシステムはこれらのスロットを内部で管理し、お使いのターミナルに合わせて自動的に量子化します。
