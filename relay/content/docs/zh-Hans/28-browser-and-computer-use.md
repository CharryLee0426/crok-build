# 浏览器与电脑使用

两个可选工具让 Crok 能在终端之外工作：

- **`browser`** 在你自己的网页浏览器中工作（保持你账号的登录状态），或在 Crok 自己的浏览器中工作：它能打开页面、阅读页面、点击、输入、填写表单和管理标签页。
- **`computer`** 能看到你的屏幕，并在任何应用中使用鼠标和键盘（仅限 macOS）。

两者在你打开之前都是关闭的。它们是 Crok 自己的工具，所以适用于你能登录的每个模型提供商（OpenRouter、OpenAI Codex、Claude API、DeepSeek、Meta Model API 和 GLM Coding Plan），而不只是 Anthropic 的 API。它们的操作遵循 Anthropic 的浏览器和电脑工具集（`browser_toolset_20260801` 和 `computer_toolset_20260801`），所以了解这些工具集的模型会发现相同的名称、输入和回复。

---

## 打开它们

| 位置 | 方式 |
|---|---|
| 终端 | `/browser-use` 和 `/computer-use`（`on`、`off`，或不带参数来切换），或 `/settings` → **浏览器使用** / **电脑使用** |
| Crok Desktop | **设置** → **浏览器与电脑使用**，或同样的两个命令 |
| `config.toml` | `[features]` 下的 `browser_use` 和 `computer_use` |
| 环境变量 | `CROK_BROWSER_USE=1`、`CROK_COMPUTER_USE=1` |

```toml
[features]
browser_use = true
computer_use = true     # macOS only
```

这些开关在会话启动时读取。在终端中，更改其中一个之后请重启 Crok；在 Crok Desktop 中，每个新任务都会应用该更改。

---

## 浏览器

默认情况下，Crok 在**你自己的浏览器**中工作：它会在你已经在用的 Chrome 中打开它自己的窗口，使用你上次用过的配置文件，所以你已登录的每个网站都保持登录，你永远不必为 Crok 再登录一次。它使用找到的第一个基于 Chromium 的浏览器（Google Chrome、Chromium、Microsoft Edge 或 Brave），或者 `[toolset.browser] executable` 所指定的浏览器。Crok 只能看到并控制它自己打开的标签页；你自己的标签页和窗口绝不会展示给模型。每个会话都在它自己的标签页中工作，并在结束时关闭它们。

### 让 Crok 进入

只有在你明确同意时，Chrome 才会让另一个应用进入你的浏览器，分两步：

1. **一次：** 在 Chrome 中打开 `chrome://inspect/#remote-debugging`，并打开 **Allow remote debugging for this browser instance**（Chrome 144 或更高版本）。它会一直保持开启，跨重启也一样，直到你在那里把它关掉。
2. **每个会话：** Crok 会话第一次使用浏览器时，Chrome 会询问 **Allow remote debugging?** 请点击 **Allow**。这对每个 Crok Desktop 任务是一次，对终端中每次运行 `crok` 也是一次；Crok 会等待你的回答两分钟。

Crok 连接期间，Chrome 会在其所有窗口上显示“Chrome is being controlled by automated test software”。如果 Chrome 没有运行，Crok 会像你那样启动它；会话结束时，Chrome 继续运行。下载会保存到你浏览器设置所指定的位置。

Chrome 自己的警告同样适用：你允许的应用，会获得与你相同的对浏览器的控制权，包括你已登录的网站。Crok 仍会在页面中操作之前，以及在打开每个新网站之前询问（参见[权限](#permissions)），而且这个开关只是让应用可以*提出请求*：没有你的 **Allow**，什么都进不来。在其他基于 Chromium 的浏览器中，只要它们的 inspect 页面有同样的开关，工作方式也相同。

### Crok 自己的配置文件

要让 Crok 与你自己的浏览分开，请给它一个它自己的浏览器配置文件：

```toml
[toolset.browser]
profile = "crok"
```

这样 Crok 就会运行一个使用配置文件 `$CROK_HOME/browser/profile`（或 `profile_dir`）的浏览器：Crok 需要登录的网站，你在那个窗口中登录一次即可。不需要允许任何东西，浏览器可以不带窗口运行（`headless = true`），下载会保存到 `$CROK_HOME/browser/downloads`。浏览器在第一次浏览器操作时启动，或者 Crok 连接到已经在用该配置文件运行的那个；当最后一个会话离开它而它没有标签页时，Crok 会将其退出。在 Crok Desktop 中，请在 **设置** → **浏览器与电脑使用** → **浏览器配置文件** 下选择它。

### 模型能做什么

| 类别 | 操作 |
|---|---|
| 查看 | `screenshot`、`zoom`、`read_page`（页面的元素，每个都带有形如 `ref_12` 的引用）、`find`、`get_page_text` |
| 操作 | `navigate`（地址、`back`、`forward` 或 `reload`）、`left_click`、`right_click`、`middle_click`、`double_click`、`triple_click`、`hover`、`left_click_drag`、`left_mouse_down`、`left_mouse_up`、`mouse_move`、`scroll`、`scroll_to`、`type`、`key`、`hold_key`、`form_input`、`file_upload`、`wait` |
| 标签页 | `new_tab`、`list_tabs`、`switch_tab`、`close_tab` |
| 调试 | `read_console`、`read_network`、`javascript_exec` |

点击和其他指针操作，既可以使用来自 `read_page` 或 `find` 的元素引用，也可以使用最后一张截图中的一个点。每条回复的末尾都会列出该会话的标签页以及哪一个是活动的。模型在一次响应中发出的多个浏览器调用会按顺序运行；一旦其中一个失败，该响应中其余的调用就不会运行，所以模型会先重新查看再继续。

页面无法用对话框来中止工作：警告框会被接受，确认框和提示框会被关闭，回复中会说明出现了哪些对话框。下载同样会被报告。

---

## 电脑（macOS）

仅在 macOS 上，**Crok Desktop** 和**终端 TUI** 都可通过 `computer` 工具使用 Skydive / Freefall 风格的桌面伴侣和自动化引擎。它能读取实时屏幕画面和辅助功能 `#N` 元素表，在本地直接执行即时命令，以 60 Hz 显示悬浮光标和引导标记。全局快捷键 **Esc × 2** 让你随时接管。

### 四种执行模式

| 模式 | 作用 |
|---|---|
| `background` | **Crok Desktop 默认模式。** 通过辅助功能（`press_element`、`type_element`、`focus_element`）向目标应用发送后台事件，鼠标指针保持原位，你可以继续操作其他应用。 |
| `dry-run` | **终端默认模式。** 规划操作，预览伴侣将操作的位置，不向系统发送输入。 |
| `drive` | 使用真实鼠标和键盘（`CGEventPost`），必须明确授权（`drive_consent = true`）。一旦你操作鼠标或键盘，智能体就会暂停。 |
| `guide` | 只读教学模式。只能指示位置、画圆和箭头、高亮及显示 Markdown 回答卡片。安全检查和执行器都会拒绝点击、输入和按键。 |

### 伴侣、Live 和 Fast Stream

在 TUI 中，Live 连接归启动它的会话所有。连接期间可以打开 `/inbox` 查看其他会话。发送请求或查看回复时，请返回原会话。在同一 TUI 的任意会话中运行 `/computer-use stop` 可以停止 Live，包括正在建立的连接。**切换会话后仍会共享屏幕。**

在 Crok Desktop 或终端启用电脑使用后，可使用以下功能。

- **菜单栏和悬浮命令框**。点击 macOS 菜单栏的光标图标，按 **`⇧⌘Space`**，或选择**任务 → 电脑使用伴侣**打开快捷命令框。打开命令框或按住 **`⌃Space`** 会提前初始化 ScreenCaptureKit 和辅助功能 `#N` 表，首轮无需等待采集冷启动。
- 点击命令框中的 **Live**，或在 TUI 运行 `/computer-use live start`，即可与 Gemini Live 或 OpenAI Realtime 建立持久 WebSocket 连接。两者都可接收屏幕画面并调用工具（`act`, `find`, `draw`, `say`, `stop`）。终端使用文本收发请求和回复，Crok Desktop 还支持语音。
- **逐行 SSE 快速流式传输**适用于所有 Crok 提供商。即使没有 Gemini Live 或 OpenAI Realtime 密钥，或 Crok Desktop **未打开项目**，Fast Stream（`live_backend = "fast"` 或自动回退）也能通过 SSE 从 OpenRouter、Anthropic、OpenAI 或 Gemini 接收纯文本 Freefall 命令。收到 `\n` 即执行第一行，此时第二行还在生成中。
- **本地即时命令（< 10 ms）**。无需调用模型即可运行 `scroll down`, `scroll up`, `page down`, `page up`, `again`, `undo`, `redo`, `copy`, `paste`, `next tab`, `zoom in`, `open Safari`, `open github.com`, `stop`。浏览器位于前台时，还可使用 `reload`, `back`, `forward`, `new tab`, `find`。
- **按语义 `@"target"` 和辅助功能编号 `#N` 定位**。模型和 Live 工具可用 `click @"Send button"`、`scroll @"second tab" 0 -5` 或 `action: "find"`（返回 `@t1`）指定控件。本地匹配辅助功能树只需 `< 2 ms`，优先考虑已打开的菜单和对话框，支持角色提示、序号和中日韩文字匹配。
- **专用 `<computer_use>` 系统提示词**。在 macOS 上启用 `[features].computer_use = true` 后，主智能体会自动收到动态 `<computer_use>` 提示词，涵盖当前模式（`background` / `guide` / `drive` / `dry-run`）、单应用隐私范围、`#N` / `@"target"` 寻址、`command_lines` 批处理（最多 6 步）、自动观察规则、不可信屏幕文字的防护和单独标记的应用备注。
- **降低延迟**。通过本机 `TCP_NODELAY` 持久连接和 `wait_change` 在画面稳定时立即响应。操作后自动观察（`auto_observe_after_act = true`）将模型往返次数减半。`CGEvent` 每次最多输入 20 个 UTF-16 代码单元，点击、拖动和组合键的间隔更短，伴侣移动也更快（`companion_speed = "fast"`）。
- **60 Hz 浮动伴侣和引导标记**。水滴形光标沿贝塞尔曲线飞到操作位置，显示点击波纹、实时麦克风波形、延迟、状态和悬停时暂停的确认按钮。确认按钮在 0.5 秒内忽略注入的输入，防止误点。引导模式支持 15 种图形，包括 `circle`, `box`, `arrow`, `highlight`, `step`, `card`, `answer`。
- **终端与桌面桥接**。Crok Desktop 打开时，终端中的 `crok` 会自动建立经过身份验证的本机持久连接（`127.0.0.1`，临时端口和 32 字节随机令牌保存在 `$CROK_HOME/computer-bridge.json`，权限为 `0600`），以便各终端会话共享 ScreenCaptureKit 画面、`wait_change`、辅助功能元素和悬浮伴侣。

### 隐私和安全保护

- **单应用采集**。将屏幕共享设为**隐私模式（单个应用）**（`capture_mode = "app"`、`target_app = "Safari"`），将采集、辅助功能元素表和点击限定到运行中的同一个应用实例（`pid + launch time`）。应用退出或没有窗口时，停止共享画面。
- **遮挡密码管理器和安全输入框**。默认启用 `hide_password_managers = true`。画面离开 Mac 前，Crok 会遮挡 1Password、Bitwarden、钥匙串访问、KeePassXC、Dashlane 等已知密码管理器的窗口。密码框获得焦点时暂停传输。
- **安全检查和强制确认**。拒绝危险或混淆的 shell 命令，以及锁屏、注销或强制退出的组合键。后台模式和隐私模式还会拒绝全局快捷键。退出应用（`⌘Q`）、关闭窗口或标签页（`⌘W`）和输入凭据或密码都必须确认，即使设置了 `confirmations = false` 或已批准整个会话。
- **紧急停止与接管**。无论哪种模式，在 1 秒内**连按两次 Esc** 都会停止当前电脑操作，释放按键和鼠标按钮。在 `drive` 和 `dry-run` 模式中，移动鼠标或打字会立即暂停智能体。灵敏度可选 `sensitive`、`standard` 或适合头部控制和游戏手柄的 `assistive`。
- **应用备注与六项计时回放**。将各应用的简短提示保存在 `$CROK_HOME/computer-app-notes.json`。仅在该应用处于活动状态时发送，发送前会清除提示词结构标记并将内容标为不可信数据。用 `/computer-use replay` 查看操作耗时。

### macOS 权限

macOS 会为运行 Crok 的应用（Crok Desktop 或终端应用）请求以下权限。

- **屏幕录制**用于捕获实时画面。
- **辅助功能**用于读取 `#N` 元素表、后台点击和发送输入。
- **输入监控**用于检测 Esc × 2 紧急停止，并在你操作鼠标或键盘时立即交还控制权。
- **麦克风**（可选）用于 Crok Desktop 的按住说话和持续 Live 语音对话。

在**系统设置 → 隐私与安全性**中授权。Crok Desktop 在**设置 → 浏览器与电脑使用**中列出四项权限，未授权的项目旁有**允许…**按钮。

每个 Crok Desktop 版本都用同一份证书签名，所以这些权限在它更新时会保留。在终端中，它们属于终端应用，而 Crok 的更新不会触及它。

### `/computer-use` 斜杠命令

| 命令 | 作用 |
|---|---|
| `/computer-use [on\|off]` | 切换或设置 `[features].computer_use` |
| `/computer-use mode <dry-run\|background\|drive\|guide>` | 切换执行模式 |
| `/computer-use live [start\|stop\|status\|backend <auto\|gemini\|openai\|fast>]` | 控制持续 Live WebSocket 连接或逐行 SSE 快速流 |
| `/computer-use speed <slow\|normal\|fast>` | 调整伴侣光标移动速度，默认为 `fast` |
| `/computer-use auto-observe <on\|off>` | 开关操作后自动观察，默认为 `on` |
| `/computer-use capture <screen\|app> [AppName]` | 在全屏和单应用隐私采集之间切换 |
| `/computer-use target <AppName\|clear>` | 设置或清除目标应用 |
| `/computer-use drive-consent <on\|off>` | 允许或禁止 `drive` 模式控制真实鼠标和键盘 |
| `/computer-use tolerance <sensitive\|standard\|assistive>` | 调整指针接管灵敏度 |
| `/computer-use confirm <on\|off>` | 开关一般确认，退出、关闭和凭据输入仍需确认 |
| `/computer-use privacy <on\|off>` | 开关密码管理器和安全输入框遮挡 |
| `/computer-use notes [list\|add <App> <note>\|rm <App> [idx]]` | 管理 `$CROK_HOME/computer-app-notes.json` 中的应用备注 |
| `/computer-use do <request>` | 本地执行即时命令，转发到当前 Live 会话，或通过逐行 SSE 快速流执行 |
| `/computer-use prompt` | 打印当前 `<computer_use>` 系统提示词 |
| `/computer-use status` / `doctor` | 检查模式、权限、桥接状态和近期遥测 |
| `/computer-use replay` | 显示最近一次运行的六项计时表（`$CROK_HOME/computer-runs/`） |
| `/computer-use stop` | 紧急停止、结束 Live 并释放按键和鼠标按钮 |

有几点让它保持可预测：

- 将截图长边缩放至最多 1568 像素（约 115 万像素），通过 256 × 160 亮度比较丢弃未变化的画面。若画面超过 1.5 秒且局部像素有变化，或元素偏移超过 1 点，点击前会拒绝过期操作。
- 同一时间只有一个会话控制鼠标和键盘。尝试这样做的另一个会话会被告知电脑正在使用中，直到第一个会话空闲两分钟或已退出为止。
- 只有主智能体拥有 `computer` 工具；子智能体没有。
- 操作结束、失败或中止时，会释放按键和鼠标按钮。`hold_key` 和 `wait` 最长 60 秒，一次 `scroll` 最多 30 步。

如需中途停止，**连按两次 Esc**，在 `drive` 模式下触碰鼠标或键盘，在终端按 `Ctrl+C`，或点击伴侣状态条的停止按钮。

---

## 权限

两个工具都与其他所有工具一样走同样的批准流程（参见[权限与安全](22-permissions-and-safety.md)）：

- **查看无需确认**。截图、`observe`、`find`、阅读页面、查找文字、打开和切换标签页、浏览器滚动、移动指针、引导模式中的 `point`/`draw`/`clear_drawings`/`say` 和查看控制台或网络请求，与读取文件一样处理。
- **打开地址属于网页获取**：`navigate` 按网站询问，`WebFetch(domain:…)` 规则和已记住的域名适用于它。后退、前进或重新加载不会询问。
- **操作要先询问**：点击、按下 `#N` 元素、输入，以及其他会改变页面或屏幕的操作。回答**是，本次会话中允许浏览器操作**（或**是，本次会话中允许使用电脑**），即可在会话结束之前不再被询问。
- **敏感操作每次都要求确认**。`javascript_exec`、`file_upload`、退出应用（`⌘Q`）、关闭窗口或标签页（`⌘W`）、破坏性快捷键和输入密码或凭据均不受会话授权覆盖。可用 `[toolset.browser] javascript = false` 或 `file_upload = false` 禁用浏览器脚本或文件上传。

始终批准和自动审查对它们的适用方式与其他工具相同。要让浏览器只停留在某些网站上，请在 `[toolset.browser]` 下设置 `allowed_domains` 或 `blocked_domains`；`navigate` 会拒绝其他网站。

---

## 选择模型

任何能调用工具的模型都可以使用这两种工具。查看截图需要支持图像的模型。纯文本模型仍可通过 `read_page`、`find` 和 `get_page_text` 使用浏览器，并通过电脑工具的 `#N` 元素表读取辅助功能信息（`observe`）。

---

## 配置

```toml
[toolset.browser]
profile = "user"                       # "user": your own browser, signed in as you; "crok": a profile of Crok's own
# executable = "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser"
headless = false                       # true = no window (profile = "crok" only)
# profile_dir = "/Users/me/crok-browser"   # absolute path; "crok": its profile (default: $CROK_HOME/browser/profile)
                                       # "user": the browser's user data folder, when it is not the usual one
# allowed_domains = ["example.com"]    # hosts navigate may open, subdomains included (default: any)
blocked_domains = []                   # hosts navigate refuses, subdomains included
javascript = true                      # offer javascript_exec
file_upload = true                     # offer file_upload

[toolset.computer]
mode = "dry-run"                       # "dry-run" | "background" (Desktop default) | "drive" | "guide"
drive_consent = false                  # required before "drive" mode can move the real mouse/keyboard
capture_mode = "screen"                # "screen" (whole display) | "app" (Private: single app only)
# target_app = "Safari"                # app name or bundle ID (required when capture_mode = "app")
confirmations = true                   # ask before send/delete/pay/credentials (quit & close always ask)
hide_password_managers = true          # black out password managers and pause on focused secure fields
pointer_tolerance = "standard"         # "sensitive" | "standard" | "assistive"
auto_observe_after_act = true          # reactively wait for screen settle and attach fresh frame after acting
companion_speed = "fast"               # "slow" | "normal" | "fast" (companion cursor flight speed)
live_backend = "auto"                  # "auto" | "gemini" | "openai" | "fast" (Live WebSocket or SSE Fast Stream)
# live_model = "gemini-2.5-flash-native-audio-preview-12-2025"  # optional override for Live WebSocket model
# fast_stream_model = "google/gemini-2.5-flash"                 # optional override for Fast SSE Stream model
live_audio_out = true                  # play native voice replies during Live WebSocket sessions with barge-in
speak_replies = false                  # opt-in macOS on-device speech for companion replies
drawings_visible = true                # let the model see its own guide drawings in full-screen frames
stale_ms = 1500                        # drop actions on frames older than this when local pixels changed
app_notes = true                       # include per-app hints from $CROK_HOME/computer-app-notes.json
show_companion = true                  # floating Skydive teardrop companion overlay (Crok Desktop)
follow_cursor = true                   # companion rests near pointer when idle (Crok Desktop)
menu_bar_companion = true              # menu bar icon and quick command popover (Crok Desktop)
```

所有键都列在[配置参考](26-config-reference.md)中。

---

## 故障排查

| 你看到的现象 | 该怎么办 |
|---|---|
| “No Chromium-based browser was found” | 安装 Chrome、Chromium、Edge 或 Brave，或设置 `[toolset.browser] executable`。 |
| “Google Chrome is running, but it does not let Crok connect” | 在 `chrome://inspect/#remote-debugging` 打开 **Allow remote debugging for this browser instance**（Chrome 144 或更高版本）。如果你的浏览器没有这样的开关，请设置 `[toolset.browser] profile = "crok"`。 |
| “Google Chrome refused the connection” | 当 Chrome 询问时，点击 **Allow**。**Cancel**、关闭对话框和 **Turn off in settings** 都会拒绝；下一次浏览器操作会再次询问。 |
| “refused the connection without asking” | Chrome 在它的某个窗口中询问，而当时没有打开任何窗口。请打开一个 Chrome 窗口并重试。 |
| “No one answered … within 120 s” | 对话框可能在其他窗口后面，或在另一个桌面上。请重试，并在 Chrome 中寻找它。 |
| 浏览器要求你再次登录 | 使用 `profile = "crok"` 时，Crok 的浏览器有它自己的配置文件：请在它的窗口中登录一次，或使用 `profile = "user"` 在你自己的浏览器中工作。 |
| 电脑截图失败，或只显示桌面 | 向 Crok 所运行的应用授予屏幕录制权限，然后退出并重新打开该应用。 |
| 点击和输入没有反应 | 向运行 Crok 的应用授予辅助功能权限，或检查 `[toolset.computer] mode` 是否为 `dry-run` 或 `guide`。 |
| 驱动模式提示 “drive_consent_required” | 在 Crok Desktop 设置中开启**允许驱动模式**，或运行 `/computer-use drive-consent on`。 |
| Esc × 2 或移动鼠标无法中止 | 在**系统设置 → 隐私与安全性**中为 Crok Desktop 或终端应用授予**输入监控**权限。 |
| “Screen paused: a password field is focused” | 隐私保护已生效。将焦点移出密码框或自行完成登录，即可恢复共享。 |
| 系统设置显示 Crok Desktop 已开启，但 Crok 说它没有被允许 | 权限被授予了一个签名不同的副本（更新之前的一个临时签名版本）。请用 **−** 把 Crok Desktop 从该列表中移除，然后再次允许它。 |
| “Computer use is in use by another Crok session” | 另一个会话正在使用电脑；它会在那个会话最后一次操作的两分钟后，或在它退出时释放。 |
| 打开之后工具缺失 | 它们在会话启动时读取：请重启 Crok，或在 Crok Desktop 中开始一个新任务。 |
