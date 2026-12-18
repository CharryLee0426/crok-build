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

`computer` 工具会对主显示器截图，并用真实的鼠标和键盘移动指针、点击、滚动和输入。macOS 会为 Crok 所运行的应用（你的终端应用，或 Crok Desktop）请求两项权限：

- **屏幕录制**，用于截图。
- **辅助功能**，用于移动指针、点击和输入。

请在**系统设置 → 隐私与安全性**中授予它们。Crok Desktop 在**设置 → 浏览器与电脑使用**中同时显示这两项，并带有一个按钮，会向 macOS 请求缺少的那一项。

每个 Crok Desktop 版本都用同一份证书签名，所以这些权限在它更新时会保留。在终端中，它们属于终端应用，而 Crok 的更新不会触及它。

有几点让它保持可预测：

- 截图会被缩放到长边不超过 1568 像素（约 1.15 百万像素）。模型以截图像素来指点位置，Crok 会把它们映射回屏幕。
- 同一时间只有一个会话控制鼠标和键盘。尝试这样做的另一个会话会被告知电脑正在使用中，直到第一个会话空闲两分钟或已退出为止。
- 只有主智能体拥有 `computer` 工具；子智能体没有。
- 模型按住的按键和鼠标按钮，会在操作结束或失败时被释放。`hold_key` 和 `wait` 最长持续 60 秒，一次 `scroll` 最多移动 30 步。

要在操作中途让 Crok 停下，请停止该回合：在终端中按 `Ctrl+C`，或在 Crok Desktop 中点击停止按钮。

---

## 权限

两个工具都与其他所有工具一样走同样的批准流程（参见[权限与安全](22-permissions-and-safety.md)）：

- **查看无需询问即可运行**：截图、阅读页面、查找文本、打开和切换标签页、在浏览器中滚动、移动指针，以及读取控制台或网络请求，都被当作读取文件对待。
- **打开地址属于网页获取**：`navigate` 按网站询问，`WebFetch(domain:…)` 规则和已记住的域名适用于它。后退、前进或重新加载不会询问。
- **操作要先询问**：点击、输入，以及其他会改变页面或屏幕的操作。回答**是，本次会话中允许浏览器操作**（或**是，本次会话中允许使用电脑**），即可在会话结束之前不再被询问。
- **脚本和上传每次都询问**：`javascript_exec` 在页面中运行代码，`file_upload` 发送来自会话工作目录的文件（绝不会来自其外部）。可以用 `[toolset.browser] javascript = false` 或 `file_upload = false` 关闭其中任何一个。

始终批准和自动审查对它们的适用方式与其他工具相同。要让浏览器只停留在某些网站上，请在 `[toolset.browser]` 下设置 `allowed_domains` 或 `blocked_domains`；`navigate` 会拒绝其他网站。

---

## 选择模型

任何能调用工具的模型都可以同时使用这两个工具。截图需要能读取图像的模型：电脑使用依赖它们。对于纯文本模型，浏览器仍然可以通过 `read_page`、`find` 和 `get_page_text` 工作。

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
| 点击和输入没有任何反应 | 向 Crok 所运行的应用授予辅助功能权限。 |
| 系统设置显示 Crok Desktop 已开启，但 Crok 说它没有被允许 | 权限被授予了一个签名不同的副本（更新之前的一个临时签名版本）。请用 **−** 把 Crok Desktop 从该列表中移除，然后再次允许它。 |
| “Computer use is in use by another Crok session” | 另一个会话正在使用电脑；它会在那个会话最后一次操作的两分钟后，或在它退出时释放。 |
| 打开之后工具缺失 | 它们在会话启动时读取：请重启 Crok，或在 Crok Desktop 中开始一个新任务。 |
