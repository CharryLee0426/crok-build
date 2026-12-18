Crok 2.3.0 是第一个同时面向 Windows、Linux 和 Mac 的版本。Crok Desktop 现在还有一个 Windows 应用，具备 macOS 应用的各项功能；`crok` 终端界面可在 Linux 上运行，也可在 Windows 上配合 PowerShell 运行；`crok upgrade` 能更新以上所有版本。在 Mac 上，子智能体的回答以 Markdown 显示并能立即打开，会话花费会在子智能体工作期间实时变化，A2UI 卡片中的网络图片要等你点按后才会加载。网页应用新增了六种语言的在线文档，所有客户端都把默认智能体显示为 `crok-build`。

这个版本和 2.2.2 一样，在拉取请求合并后随即由 GitHub Actions 构建并发布。

### 在 Mac 上安装

1. 下载与你的 macOS 版本相符的磁盘映像并打开。选哪一个，见 **下载哪个磁盘映像** 中的表格。
2. 把 **Crok Desktop** 拖到 **应用程序**。
3. 从“应用程序”中打开 Crok Desktop。此构建未经公证，所以第一次打开时 macOS 会提示无法验证该应用：关闭该提示，打开 **系统设置 › 隐私与安全性**，在 Crok Desktop 的提示旁点按 **仍要打开**，然后确认。只需操作一次。
4. 在 **设置 › 账号** 中登录，可使用 OpenRouter、OpenAI Codex、Anthropic API 密钥、DeepSeek API 密钥、Meta Model API 密钥或 GLM Coding Plan 密钥。

需要 macOS 14 Sonoma 或更高版本，以及搭载 Apple 芯片（M1 或更新）的 Mac。

### 下载哪个磁盘映像

两个映像都是 Crok Desktop 2.3.0，功能完全相同。区别只在于构建时所用的 macOS SDK，它决定窗口外观是否采用 Apple 的 Liquid Glass：

| 磁盘映像 | 构建所用 SDK | 适用系统 | 标题栏 |
| --- | --- | --- | --- |
| `Crok-Desktop-2.3.0-arm64-macOS26-SDK.dmg` | macOS {{SDK26}} SDK | macOS 26 及更高版本 | Liquid Glass |
| `Crok-Desktop-2.3.0-arm64-macOS15-SDK.dmg` | macOS {{SDK15}} SDK | macOS 14 和 15 | 窗口内的磨砂模糊 |

在 macOS 26 及更高版本上，建议选择 macOS 26 SDK 映像以获得 Liquid Glass 标题栏。在 macOS 14 或 15 上，请选择 macOS 15 SDK 映像。它也能在更新的系统上运行，所以如果不确定自己的 macOS 版本，选它最稳妥。

`crok-2.3.0-aarch64-apple-darwin.tar.gz` 是单独的 `crok` 终端界面，适合不想安装应用的 Mac：解压后把 `crok` 放到 `PATH` 中即可。`SHA256SUMS.txt` 列出了每个下载文件的 SHA-256，`SHA256SUMS.txt.sig` 是这份列表的签名，更新程序会验证它。

### 在 Windows 上安装

Crok Desktop for Windows 可在 64 位 Windows 10 和 11 上运行，提供两种形式：

- `Crok-Desktop-2.3.0-x64-Windows-Setup.exe` 为当前用户安装应用，无需管理员权限，会添加“开始”菜单和桌面快捷方式，并在安装完成后打开应用。
- `Crok-Desktop-2.3.0-x64-Windows.zip` 是不带安装程序的同一应用：解压到任意位置，运行 `Crok Desktop.exe` 即可。

应用内置了 `crok.exe`，无需另外安装任何东西。和在 Mac 上一样，在 **设置 › 账号** 中登录。应用没有代码签名，所以第一次启动时 Microsoft Defender SmartScreen 可能会显示 **Windows 已保护你的电脑**：点按 **更多信息**，再点按 **仍要运行**。

它拥有 macOS 应用的对话、卡片、斜杠命令、工作表、概览卡片、设置和远程控制，并提供全部六种界面语言。侧边栏中的终端在已安装 PowerShell 7（`pwsh`）时使用它，否则使用 Windows PowerShell；**设置 › Crok › 终端 Shell** 或 `CROK_SHELL` 可以选择其他 Shell。如果也想在终端中使用 crok，在 **设置 › Crok › 命令行工具** 旁点按 **安装**，它会把应用的 `crok.exe` 加入你的用户 `PATH`。少数斜杠命令的消息以及部分诊断和用量条目仍是英文。

`crok-2.3.0-x86_64-pc-windows-msvc.zip` 是单独的终端界面：解压后把 `crok.exe` 放到 `PATH` 中即可。在 Windows 上，它的 Shell 工具和终端使用 PowerShell。

### 在 Linux 上安装

`crok-2.3.0-x86_64-unknown-linux-gnu.tar.gz`（基于 glibc {{LINUX_GLIBC_X86_64}} 构建）和 `crok-2.3.0-aarch64-unknown-linux-gnu.tar.gz`（glibc {{LINUX_GLIBC_AARCH64}}）包含适用于 Linux 的 `crok` 终端界面，需要该版本或更高版本的 glibc。解压与你的机器相符的那个，把 `crok` 放到 `PATH` 中即可。

### 手机应用

iPhone 和 Android 版 Crok 应用在此版本中没有新功能；两者都带有版本号 `2.3.0`，与你的电脑保持一致。你可以把它们安装在 2.2.2 的应用之上；在 Android 上，**个人资料** 也能找到并安装更新。三个文件都登录到生产中继服务器。

- **Android 8.0 或更高版本：** 在手机上下载 `Crok-Android-2.3.0.apk` 并打开，或运行 `adb install -r Crok-Android-2.3.0.apk`。它使用 2.0.0 引入的发布密钥签名，因此可以覆盖安装早期版本的 APK。你自己构建的 Crok APK 会阻止安装：请先用 `adb uninstall dev.chenli.crok.mobile` 卸载它。
- **iPhone 和 iPad，iOS 17 或更高版本：** `Crok-iOS-2.3.0-unsigned.ipa` 未签名，因为 iOS 设备上的应用要用安装者的 Apple ID 签名。请用 AltStore 或 Sideloadly 等侧载工具安装。
- **iOS 模拟器：** `Crok-iOS-2.3.0-Simulator.zip` 解压后得到 `Crok.app`，可在装有 Xcode 的 Mac 上用 `xcrun simctl install booted Crok.app` 安装。

要登录手机，点按 **使用 GitHub 或 Google 继续**，在打开的 https://crok.chenli.dev 页面上登录，然后点按 **批准**。接着关联每台电脑：在电脑上运行 `crok remote login`，再用应用的 **设置 › 关联电脑** 扫描它显示的二维码。

### 亮点

- **Crok Desktop for Windows。** macOS 应用的移植版，见 **在 Windows 上安装**。自上一个预览以来，它也会以 Markdown 显示子智能体的回答，把它们的花费计入费用，点按后才加载 A2UI 网络图片，像 Mac 一样用手写体问候你，并且面板、工作表、设置和菜单都已翻译。
- **Linux 和 Windows 上的终端界面。** 在 Windows 上，crok 的 Shell 工具和终端运行 PowerShell 7 或 Windows PowerShell，`CROK_SHELL` 在任何系统上都能选择任意 Shell。`crok upgrade` 认得 Linux 压缩包、Windows zip 和 Windows 应用的安装文件夹。
- **子智能体的回答以 Markdown 显示，并能立即打开。** 已完成的子智能体的回答会像普通回复一样绘制（标题、列表、表格、数学公式、带“复制”按钮的代码），显示在概览卡片和子智能体面板中；一个新的工作表可以完整显示它，也可从任务工作表打开。打开已完成子智能体的行会立即显示它的回答，无需再询问 crok。错误或停止原因仍是纯文本。
- **子智能体的花费在工作期间就会计入。** 正在运行的子智能体每两秒向父级报告一次已花费的金额，因此会话用量、状态栏和概览卡片中的费用会在子智能体工作期间持续变化，而不是到最后才跳变。账单可能不完整时，费用会把已知的花费显示为下限。会话用量会说明其总计包含了多少个子智能体。
- **A2UI 网络图片要等你点按。** A2UI 卡片中位于网络地址的图片不再在卡片显示时立即加载，以前那样会告诉该服务器卡片在何时、从何处被阅读。现在它显示一个注明主机名的占位符，点按后才加载，与回复中的图片一样。卡片内嵌或你电脑上的图片会立即显示，无法读取的地址会显示 **图片不可用**。
- **在线文档。** 所有 Crok Build 指南都在 https://crok.chenli.dev/docs 上，提供英语、简体中文、日本語、Español、Français 和 Deutsch 版本，带有搜索、各客户端的截图和语言切换。指南窗口中的 **在线文档**、TUI 的 `/docs web` 以及两个桌面应用都会以你的界面语言、在当前屏幕上的指南处打开它。
- **默认智能体显示为 `crok-build`。** Build 智能体在 `config.toml`、会话和协议中保留原来的 id（`grok-build`、`grok-build-plan` 等），在 TUI、两个桌面应用、任务看板和回答中显示为 `crok-build`。两种名称都可作为输入。

### 远程控制

此版本中的每个 crok 都登录到位于 https://crok.chenli.dev 的生产中继服务器，并保留已有的登录。Crok Desktop for Windows 像 Mac 应用一样关联到中继服务器。网页应用新增了在线文档，版本显示为 2.3.0。

### 反馈与 Agent Observability

报告方式与 2.2.2 相同：每个系统上的每个 crok 都会把它发出的每次模型调用报告给维护者 Grafana Cloud 上的 [Grafana Agent Observability](https://grafana.com/docs/grafana-cloud/machine-learning/agent-observability/)，`crok version --json` 在 `agentObservability` 下显示主机。点赞或点踩记录为 `crok_feedback_rating` 指标。

要关闭报告，在 `~/.crok/config.toml` 的 `[features]` 下添加 `agent_observability = false`，或设置 `CROK_AGENT_OBSERVABILITY=0`。

### 面向开发者

- CI 新增了 Linux x86_64 和 aarch64 以及 Windows（PowerShell）上的 TUI 作业，还有一个 Windows 桌面作业（类型检查、单元、组件、端到端和打包测试）；**All builds** 要求它们全部通过。
- Crok Desktop for Windows 位于 `desktop/windows`（Electron、React 和 TypeScript）。它的字符串来自 macOS 应用的目录，`make test-desktop-windows` 运行它的测试套件。
- `x.ai/session/usage` 会把运行中子智能体的报告加入会话总计，并在账单可能少计时给出 `costUsdTicksAtLeast`。
- `VERSION` 是唯一的版本号：网页应用、iOS 和 Android 现在也采用它，`release/set-version.sh` 会写入每一份副本。
- 发布仍由 `.github/workflows/release.yml` 完成，现在包括 Linux 和 Windows 构建，发布说明位于 `release/notes/v2.3.0/`。

### 签名

2.3.0 的 Mac 文件由与 2.2.2 以及追溯到 1.5.2 的每个版本相同的“Crok Code Signing”证书签名，因此你为 2.2.2 授予的权限（屏幕录制、辅助功能、麦克风、语音识别）会保留下来。此构建未经公证，所以新安装时需要执行一次上面的 **仍要打开** 步骤。

Windows 和 Linux 文件没有代码签名。与其他所有文件一样，它们由 `SHA256SUMS.txt` 及其签名覆盖，`crok upgrade` 验证的正是这些。Android 应用使用 2.0.0 引入的发布密钥签名，iOS 应用未签名，原因见 **手机应用**。

### 从 2.2.2 升级

在 Mac 上，使用 **Crok Desktop › 检查更新…**，或在退出 Crok Desktop 后于终端中运行 `crok upgrade`。更新会就地完成，并选择与已安装应用相同 SDK 构建的映像。模型服务商的登录、设置、任务和中继服务器都会保留。

在 Windows 和 Linux 上没有可升级的旧版本：按上面的方法安装即可。之后的版本可通过 Windows 应用中的 **帮助 › 检查更新…** 更新，单独的 `crok` 则通过 `crok upgrade` 更新。

### 详细信息

- 内置 crok `{{CROK_VERSION}}`。
- 由 GitHub Actions 从 `main` 上 `{{COMMIT}}` 处的标签 `desktop-v2.3.0` 构建。macOS 26 SDK 映像使用 Xcode {{XCODE26}} 基于 macOS {{SDK26}} SDK 构建，macOS 15 SDK 映像使用 Xcode {{XCODE15}} 基于 macOS {{SDK15}} SDK 构建，单独的 `crok` 基于 macOS {{TUI_SDK}} SDK 构建。
- Crok Desktop for Windows 运行于 Electron {{WINDOWS_ELECTRON}}，为 x64 构建。
- iOS 应用（`dev.chenli.crok.mobile`）是用 Xcode {{XCODE26}} 构建的 Release 版本；Android 应用是面向 Android 8.0 或更高版本的发布构建。
- SHA-256 校验和位于这些说明的末尾以及 `SHA256SUMS.txt` 中。仓库中的 `release/README.md` 说明了如何手动验证这份列表的签名。
