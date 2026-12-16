# 主题与外观自定义

Crok Build 的所有 TUI 颜色都来自一个集中的主题。你可以在 Crok 运行时切换主题，与 Crok Desktop 共用同一个主题设置，并通过配置文件调整滚动历史的布局、动画和块的样式。

---

## 可用主题

Crok 内置六个主题，另有一个 `auto` 选项：它在终端中为深色，在 Crok Desktop 中则跟随系统外观：

| 主题 | 配置名称 | 说明 | 需要 Truecolor |
|-------|-------------|-------------|--------------------|
| **GrokNight** | `groknight`, `grok-night`, `dark` | 中性的深色底色，带有品红色强调色。默认主题。在 256 色和 16 色终端上量化后表现干净。 | 否 |
| **GrokDay** | `grokday`, `grok-day`, `light`, `day` | 适合明亮终端背景的浅色主题。 | 否 |
| **TokyoNight** | `tokyonight`, `tokyo-night`, `tokyo` | 来自 Tokyo Night 调色板的、带蓝色调的深色背景。量化后会失去它的特色。 | 是 |
| **RosePineMoon** | `rosepine`, `rose-pine`, `rosepine-moon`, `rose-pine-moon` | 柔和的深色调色板，带有淡紫色强调色，出自 Rosé Pine 系列。 | 是 |
| **OscuraMidnight** | `oscura`, `oscura-midnight` | 深邃的深色底色，带有紫色强调色。 | 是 |
| **Terminal** | `terminal`, `terminal-default`, `transparent`, `native` | 你的终端自己的颜色：自身没有背景，因此终端画布（半透明、背景图片）会透出来。 | 否 |

主题名称不区分大小写。`auto` 选项（别名 `system`）记录在[自动主题](#auto-theme)下。

### Terminal 主题

`terminal` 不绘制任何表面背景，自身几乎不定义颜色——一切都来自你的终端配置。滚动历史、输入框、模态框和状态栏都会让终端的画布保持可见（半透明或带图片背景的窗口透过 Crok 显示出来，就像透过你的 shell 一样），正文文本使用终端默认的前景色，而强调色（错误、差异、链接、语法）来自你的配置中的 16 色 ANSI 调色板。由于它借用的是你的配置中的颜色，而不是假定浅色或深色背景，所以它在任何配置下都保持可读，无需外观检测，并且在每一种色深下渲染结果都完全相同。

这个主题完全不绘制背景：你的消息以粗体而不是色带的形式呈现，菜单和提示面板直接放在终端画布上，任何菜单中被选中或悬停的行使用反色（你的终端自己的前景/背景互换），因此每种组合在任何配置下都保持可读。装饰元素——空闲时的边框、分隔线、滚动条滑块——以 ANSI *bright black* 作为前景色，这是你的配置用来调整为自己的暗淡色调的调色板槽位。获得焦点的外框，例如活动的输入框边框，保持完整的默认前景色，这样焦点依然醒目。在这个主题下，Crok 也不会改动你的光标颜色（其他主题会把它重新着色为各自的强调色）。

```toml
[ui]
theme = "terminal"
```

对比度完全取决于你的终端配置：如果某个配置的 bright-black 槽位非常暗，渲染出的分隔线就会很淡，因为 Crok 的一切颜色都来自你的调色板，而不是硬编码颜色。

该主题正在逐步推出。在推出覆盖到你的账号之前，它会从 `/theme` 和 `/settings` 中隐藏，它的名称无法被解析，并且已配置的 `theme = "terminal"` 会回退到默认主题。设置 `CROK_TERMINAL_THEME=1`（或在 `config.toml` 中设置 `[features] terminal_theme = true`），即可在推出之前在本地启用它。

### 极简模式没有主题

**极简模式**（`--minimal`）始终使用一套固定的、终端原生的调色板进行渲染，并完全忽略 `theme` 设置（它们仍然适用于完整 TUI）。极简模式直接绘制在你终端自己的背景上，所以它使用你终端的默认前景/背景以及它的 16 色 ANSI 调色板——与 `git` 或 `ls` 使用的颜色相同——这样无需检测或配置，在任何浅色或深色终端配置下都保持可读。极简模式下无法使用 `/theme` 和 `/settings` 中的主题行。

极简模式下的语法高亮**不会**在浅色和深色主题文件之间切换（有意避免了明暗极性检测）。接近灰色的标记沿用终端默认的前景色；有彩色的标记使用基础 ANSI 强调色（红/绿/黄/蓝/品红/青），因此读取文件的输出和围栏代码在浅色和深色配置下都清晰易读。

---

## 切换主题

### 在 TUI 中

运行 `/theme` 斜杠命令（别名 `/t`）打开主题选择器。当你用方向键在列表中移动时，Crok 会实时预览每个主题。按 Enter 应用并保存你的选择，或按 Escape 还原。输入文字可以按主题的任一配置名称过滤列表，所以 `/theme transparent` 会把列表缩小到 Terminal 这一行。

要不经选择器直接切换，可以直接传入名称：

```
/theme tokyonight
```

单独提交 `/theme`——不在选择器中做选择——会循环切换到下一个主题。

### 通过配置文件

在 `~/.crok/config.toml` 中设置主题：

```toml
[ui]
theme = "tokyonight"
```

---

## 自动主题

`[ui].theme` 由终端和 Crok Desktop 共用。把它设为 `auto`，两者就各自遵循自己的规则：

```toml
[ui]
theme = "auto"
```

| 客户端 | `theme = "auto"` 时 |
|--------|-----------------------|
| **终端** | 始终为深色，无论你的操作系统外观如何。 |
| **Crok Desktop** | 跟随你的操作系统的浅色/深色外观，并随之切换。 |

在终端中，`auto` 显示 **GrokNight**。用 `auto_dark_theme` 选择另一个深色主题：

```toml
[ui]
theme = "auto"
auto_dark_theme = "tokyonight"
```

`auto_light_theme` 仍然被接受，但终端从不使用它。对于浅色终端，请按名称选择一个浅色主题，例如 `theme = "grokday"`。

`theme = "system"` 是 `theme = "auto"` 的别名。

你也可以设置 `CROK_THEME`（或 `LC_GROK_THEME`），无需编辑 `config.toml` 就能强制使用某个主题或 `auto`。它只对终端生效，所以 `CROK_THEME=grokday crok` 会得到一个浅色终端，而 Crok Desktop 仍然跟随系统。

### 通过设置面板

运行 `/settings`（别名 `/config`），打开 **Appearance** 类别，即可交互式地设置 **Auto dark theme**。在 `/theme` 选择器中选择 `auto` 会让终端切换到它。

---

## 颜色支持检测

启动时，Crok 会检测你终端的颜色能力级别：

| 级别 | 说明 | 检测方式 |
|-------|-------------|-----------|
| **Truecolor**（24 位） | 完整的 RGB 颜色。所有主题都按设计渲染。 | `COLORTERM=truecolor` 或等效的终端能力 |
| **256 色** | 索引调色板。RGB 值会映射到最接近的调色板条目。 | 标准 xterm-256color |
| **16 色** | 仅有 ANSI 名称。颜色会映射到最接近的 ANSI 颜色。 | 基本的终端支持 |

当你设置了 `NO_COLOR` 时，Crok 不输出任何颜色，并以单色渲染。

运行 `/doctor` 可以查看检测到的颜色级别以及这个终端上可用的主题。如果 truecolor 不可用，Doctor 会显示相关的设置步骤，或说明终端的限制。

### 自动量化

每个主题都使用完整的 RGB 值定义。启动时，Crok 会把所有颜色量化到与检测到的能力级别相匹配。这意味着：

- 在 **truecolor** 终端上，颜色原样通过。
- 在 **256 色**终端上，每个 RGB 值映射到最接近的索引调色板条目。
- 在 **16 色**终端上，颜色映射到 ANSI 名称。

GrokNight 和 GrokDay 使用中性的灰色，量化后表现干净。TokyoNight、RosePineMoon 和 OscuraMidnight 使用独特的带色调背景，量化后会失去它们的特色，所以主题选择器在非 truecolor 终端上会隐藏它们。

### 运行时生成的颜色

运行时生成的颜色（语法高亮、背景混合）也会通过同一条管线量化，确保在所有终端类型上外观一致。

---

## 光标颜色

Crok 使用 OSC 12 转义序列，把你终端的光标设置为当前主题的 `accent_user` 颜色，以表明有一个活动的 Crok 会话。光标颜色会：

- 在启动时以及切换主题时应用。
- 退出时通过 OSC 112 重置为终端的默认值。

这在支持 OSC 12 的终端中有效（大多数现代终端都支持）。

---

## 紧凑模式

使用 `/compact-mode` 斜杠命令切换紧凑模式。紧凑模式会：

- 去掉外层的垂直内边距（上下边距变为 0）。
- 把水平内边距减到最小（1 列）。
- 减少提示区域和信息块的顶部内边距。

该设置会持久化到 `~/.crok/config.toml` 的 `[ui].compact_mode` 下，并在重启后保留。

在小屏幕上使用紧凑模式，可以最大化内容区域。

---

## 语法高亮

Crok 内置了三个 `.tmTheme` 文件用于代码块的语法高亮，并根据当前主题选择其中一个：

- `grok-night.tmTheme` -- GrokNight、RosePineMoon 和 OscuraMidnight
- `grok-day.tmTheme` -- GrokDay
- `tokyo-night.tmTheme` -- TokyoNight

切换主题时，Crok 会自动选择匹配的文件。`.tmTheme` 文件是内置在二进制文件中的，所以你无法用自己的文件替换它们。

---

## 使用 pager.toml 深度自定义

要对 TUI 外观进行精细控制，请创建 `~/.crok/pager.toml`。这个文件控制滚动历史的布局、块的样式、动画等等。所有设置都有默认值；只需指定你要覆盖的值。（开发版会把这个文件生成为模板，其中每个默认值都已被注释掉——取消注释某一行即可覆盖它；保持注释的值会继续跟随将来的默认值。）

### 布局

控制视口内边距和块间距：

```toml
[scrollback.layout]
outer_vpad = 1          # Vertical padding (top/bottom) for the viewport
outer_hpad_left = 2     # Left margin (minimum: 1)
outer_hpad_right = 2    # Right margin (minimum: 1)
block_pad_left = 2      # Padding between accent line and content
block_pad_right = 2     # Padding after content at right edge
```

### 滚动条

```toml
[scrollback.scrollbar]
enabled = true          # Show/hide the scrollbar
gap_left = 0            # Gap between content and scrollbar (0 = adjacent)
gap_right = 0           # Gap between scrollbar and screen edge (0 = at edge)
# scrollbar_bg = "none" # Override background color (or "none" for theme default)
# scrollbar_fg = "none" # Override thumb color (or "none" for theme default)
```

### 滚动行为

```toml
[scrollback.scroll]
margin = 0                  # Context lines above/below selected entry (0 = edge)
min_page_fraction = 0       # Minimum scroll as % of viewport (0-100)
follow_indicator = "center" # "center" = show the ▼/▲ scroll arrows, "none" = hidden
follow_auto_select = true   # Auto-select latest entry when following
follow_by_overscroll = true # Scrolling past bottom engages follow mode
anchor_on_fold = true       # Keep block header at same screen position when folding
```

### 显示选项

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

### 动画

```toml
[animation]
fps = 30           # Frame rate (1-60). Higher = smoother, more CPU
wave_rows = 32     # Rows per wave cycle for accent animation
```

### 块样式：编辑差异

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

### 块样式：思考/推理

```toml
[scrollback.blocks.thinking]
accent_enabled = true       # Show accent line for thinking blocks
animate = true              # Animate accent line while thinking
truncated_lines = 3         # Lines to show in truncated mode
bg_blend = 70               # Markdown-color blend with background (0-100)
header = true               # Show "Thinking..." header
header_bright = false       # Bright header style (vs dim/muted)
```

### 块样式：工具调用

```toml
[scrollback.blocks.tool]
muted_collapsed = true     # Gray out collapsed tool calls
dim_details = true          # Dim parenthetical details (line counts, match counts)
bullet = "diamond"          # Bullet style before tool headers
```

可用的项目符号样式：

| 配置值 | 字符 | 说明 |
|-------------|-----------|-------------|
| `none` | （无） | 没有项目符号 |
| `dot` | `·` | 中点（最小） |
| `small-circle` | `•` | 项目符号 |
| `circle` | `●` | 实心圆 |
| `small-triangle` | `▸` | 向右的小三角形 |
| `triangle` | `▶` | 向右的三角形 |
| `diamond` | `◆` | 实心菱形（默认） |

### 块样式：执行（Shell 命令）

```toml
[scrollback.blocks.execute]
first_lines = 2                   # Output lines shown at start in truncated mode
last_lines = 3                    # Output lines shown at end in truncated mode
accent_enabled = true             # Show accent line (animated while running)
header_style = "label"            # "shell" ($ prefix) or "label" (Run prefix)
muted_command_collapsed = true    # Mute command text when collapsed
```

### 块样式：用户提示词（滚动历史）

```toml
[scrollback.blocks.prompt]
vpad = true            # Vertical padding
bg = "light"           # Background ("none", "light", "dark")
show_prefix = true     # Show the prompt prefix character
min_lines = 2          # Minimum content lines in truncated/sticky mode
```

### 提示词输入组件

```toml
[prompt]
collapse_unfocused = true    # Collapse when scrollback is focused
mouse_hover = true           # Show hover highlight on mouse over
show_prefix = true           # Show the prompt prefix character
```

### 终端行为

```toml
[terminal]
alt_screen = "auto"    # "auto", "always", or "never"
```

备用屏幕策略：
- `auto` -- 在普通终端和正常的 tmux 中使用全屏；在 tmux 控制模式和 Zellij 中使用内联。
- `always` -- 始终进入全屏。
- `never` -- 从不进入全屏；在主滚动历史中内联运行。

### 插件界面

```toml
disable_plugins = false   # Set to true to hide /hooks, /plugins commands and annotations
```

---

## 主题颜色槽位

每个主题都定义了以下在整个 TUI 中使用的颜色槽位：

**背景：** `bg_base`, `bg_light`, `bg_dark`, `bg_highlight`, `bg_hover`, `bg_terminal`, `bg_visual`

**强调色：** `accent_user`, `accent_assistant`, `accent_thinking`, `accent_tool`, `accent_system`, `accent_error`, `accent_success`, `accent_running`, `accent_skill`, `accent_plan`, `accent_verify`, `accent_remember`, `accent_model`

**文本：** `text_primary`, `text_secondary`

**灰色：** `gray_dim`, `gray`, `gray_bright`

**语义：** `command`, `path`, `running`, `warning`, `fuzzy_accent`

**边框和滚动条：** `selection_border`, `hover_border`, `prompt_border`, `prompt_border_active`, `scrollbar_bg`, `scrollbar_fg`

**粘贴：** `paste_bg`, `paste_fg`, `paste_dim`

**差异：** `diff_delete_bg`, `diff_delete_fg`, `diff_insert_bg`, `diff_insert_fg`, `diff_equal_fg`, `diff_gutter_fg`

**Markdown：** 标题颜色（`md_heading_h1`-`md_heading_h6`）、`md_code`、`md_code_bg`、`md_text`、`md_muted`、`md_task_checked`、`md_task_unchecked`、`link_fg`

主题系统在内部管理这些槽位，并会根据你的终端自动对它们进行量化。
