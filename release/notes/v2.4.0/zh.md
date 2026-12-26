Crok 2.4.0 将提问、审批请求和已完成的工作集中到收件箱。macOS 新增实时电脑操作，Windows 上切换模型和 Git 分支也更方便了。

### 亮点

- 在全屏终端输入 `/inbox` 或在 Crok Desktop 打开收件箱。待处理请求排在最前面，其次是失败的会话和未读结果。运行中的会话不计入角标。打开原会话即可回答问题或审批。
- 在已启用子智能体的会话中，输入 `/coordinate` 并写明目标，即可委派相互独立的任务。用 `/coordinate status` 查看当前会话已保存的子任务进度，无需调用模型。
- 在 macOS 上，使用 `/computer-use mode guide` 查看屏幕操作指引。桌面应用默认在后台操作，终端默认只预演。驱动模式需要你授权使用鼠标和键盘。你也可以将屏幕捕获限制在一个应用内。
- 连接 Gemini Live 或 OpenAI Realtime 后，可在 Crok Desktop 中使用语音，在终端中使用文字。切换会话后屏幕仍会共享。运行 `/computer-use stop` 即可停止。滚动等常用命令可以在本地执行。
- 在 Windows 上，可在输入区搜索模型、切换 Git 分支并打开 Git 图。用 `/trace` 查看任务执行过程。概览会实时更新主任务和子智能体的费用。两款桌面应用都可以在其他电脑仍有任务运行时安装已就绪的更新。

### 在 Mac 上安装

1. 下载与你的 macOS 版本相符的磁盘映像并打开。选哪一个，见 **下载哪个磁盘映像** 中的表格。
2. 把 **Crok Desktop** 拖到 **应用程序**。
3. 从“应用程序”中打开 Crok Desktop。此构建未经公证，所以第一次打开时 macOS 会提示无法验证该应用：关闭该提示，打开 **系统设置 › 隐私与安全性**，在 Crok Desktop 的提示旁点按 **仍要打开**，然后确认。只需操作一次。
4. 在 **设置 › 账号** 中登录，可使用 OpenRouter、OpenAI Codex、Anthropic API 密钥、DeepSeek API 密钥、Meta Model API 密钥或 GLM Coding Plan 密钥。

需要 macOS 14 Sonoma 或更高版本，以及搭载 Apple 芯片（M1 或更新）的 Mac。

### 下载哪个磁盘映像

两个映像都是 Crok Desktop 2.4.0，功能完全相同。区别只在于构建时所用的 macOS SDK，它决定窗口外观是否采用 Apple 的 Liquid Glass：

| 磁盘映像 | 构建所用 SDK | 适用系统 | 标题栏 |
| --- | --- | --- | --- |
| `Crok-Desktop-2.4.0-arm64-macOS26-SDK.dmg` | macOS {{SDK26}} SDK | macOS 26 及更高版本 | Liquid Glass |
| `Crok-Desktop-2.4.0-arm64-macOS15-SDK.dmg` | macOS {{SDK15}} SDK | macOS 14 和 15 | 窗口内的磨砂模糊 |

在 macOS 26 及更高版本上，建议选择 macOS 26 SDK 映像以获得 Liquid Glass 标题栏。在 macOS 14 或 15 上，请选择 macOS 15 SDK 映像。它也能在更新的系统上运行，所以如果不确定自己的 macOS 版本，选它最稳妥。

`crok-2.4.0-aarch64-apple-darwin.tar.gz` 是单独的 `crok` 终端界面，适合不想安装应用的 Mac：解压后把 `crok` 放到 `PATH` 中即可。`SHA256SUMS.txt` 列出了每个下载文件的 SHA-256，`SHA256SUMS.txt.sig` 是这份列表的签名，更新程序会验证它。

### 在 Windows 上安装

Crok Desktop for Windows 可在 64 位 Windows 10 和 11 上运行，提供两种形式：

- `Crok-Desktop-2.4.0-x64-Windows-Setup.exe` 为当前用户安装应用，无需管理员权限，会添加“开始”菜单和桌面快捷方式，并在安装完成后打开应用。
- `Crok-Desktop-2.4.0-x64-Windows.zip` 是不带安装程序的同一应用：解压到任意位置，运行 `Crok Desktop.exe` 即可。

应用内置了 `crok.exe`，无需另外安装任何东西。和在 Mac 上一样，在 **设置 › 账号** 中登录。应用没有代码签名，所以第一次启动时 Microsoft Defender SmartScreen 可能会显示 **Windows 已保护你的电脑**：点按 **更多信息**，再点按 **仍要运行**。

它拥有 macOS 应用的对话、卡片、斜杠命令、工作表、概览卡片、设置和远程控制，并提供全部六种界面语言。侧边栏中的终端在已安装 PowerShell 7（`pwsh`）时使用它，否则使用 Windows PowerShell；**设置 › Crok › 终端 Shell** 或 `CROK_SHELL` 可以选择其他 Shell。如果也想在终端中使用 crok，在 **设置 › Crok › 命令行工具** 旁点按 **安装**，它会把应用的 `crok.exe` 加入你的用户 `PATH`。少数斜杠命令的消息以及部分诊断和用量条目仍是英文。

`crok-2.4.0-x86_64-pc-windows-msvc.zip` 是单独的终端界面：解压后把 `crok.exe` 放到 `PATH` 中即可。在 Windows 上，它的 Shell 工具和终端使用 PowerShell。

### 在 Linux 上安装

`crok-2.4.0-x86_64-unknown-linux-gnu.tar.gz`（基于 glibc {{LINUX_GLIBC_X86_64}} 构建）和 `crok-2.4.0-aarch64-unknown-linux-gnu.tar.gz`（glibc {{LINUX_GLIBC_AARCH64}}）包含适用于 Linux 的 `crok` 终端界面，需要该版本或更高版本的 glibc。解压与你的机器相符的那个，把 `crok` 放到 `PATH` 中即可。

### 手机应用

在 iOS、Android 和网页端，从会话列表打开收件箱，即可查看所有已关联电脑上的工作。点按“查看下一项”可打开优先级最高的会话。

- **Android 8.0 或更高版本：** 在手机上下载 `Crok-Android-2.4.0.apk` 并打开，或运行 `adb install -r Crok-Android-2.4.0.apk`。它使用 2.0.0 引入的发布密钥签名，因此可以覆盖安装早期版本的 APK。你自己构建的 Crok APK 会阻止安装：请先用 `adb uninstall dev.chenli.crok.mobile` 卸载它。
- **iPhone 和 iPad，iOS 17 或更高版本：** `Crok-iOS-2.4.0-unsigned.ipa` 未签名，因为 iOS 设备上的应用要用安装者的 Apple ID 签名。请用 AltStore 或 Sideloadly 等侧载工具安装。
- **iOS 模拟器：** `Crok-iOS-2.4.0-Simulator.zip` 解压后得到 `Crok.app`，可在装有 Xcode 的 Mac 上用 `xcrun simctl install booted Crok.app` 安装。

要登录手机，点按 **使用 GitHub 或 Google 继续**，在打开的 https://crok.chenli.dev 页面上登录，然后点按 **批准**。接着关联每台电脑：在电脑上运行 `crok remote login`，再用应用的 **设置 › 关联电脑** 扫描它显示的二维码。

### 反馈与 Agent Observability

即使系统路径中没有 Node，Windows 也能向维护者的 [Grafana Agent Observability](https://grafana.com/docs/grafana-cloud/machine-learning/agent-observability/) 服务上报模型用量。运行 `crok version --json` 可在 `agentObservability` 下查看主机。评分指标为 `crok_feedback_rating`。

要关闭报告，在 `~/.crok/config.toml` 的 `[features]` 下添加 `agent_observability = false`，或设置 `CROK_AGENT_OBSERVABILITY=0`。

### 签名

2.4.0 的 Mac 文件由与 2.3.0 以及追溯到 1.5.2 的每个版本相同的“Crok Code Signing”证书签名，因此你为 2.3.0 授予的权限（屏幕录制、辅助功能、麦克风、语音识别）会保留下来。此构建未经公证，所以新安装时需要执行一次上面的 **仍要打开** 步骤。

Windows 和 Linux 文件没有代码签名。与其他所有文件一样，它们由 `SHA256SUMS.txt` 及其签名覆盖，`crok upgrade` 验证的正是这些。Android 应用使用 2.0.0 引入的发布密钥签名，iOS 应用未签名，原因见 **手机应用**。

### 从 2.3.0 升级

在 Mac 上，使用 **Crok Desktop › 检查更新…**，或在退出 Crok Desktop 后于终端中运行 `crok upgrade`。更新会就地完成，并选择与已安装应用相同 SDK 构建的映像。模型服务商的登录、设置、任务和中继服务器都会保留。

在 Windows 上，选择“帮助 › 检查更新…”。如果在 Windows 或 Linux 上单独安装了终端版，请运行 `crok upgrade`。

### 详细信息

- 内置 crok `{{CROK_VERSION}}`。
- 由 GitHub Actions 从 `main` 上 `{{COMMIT}}` 处的标签 `desktop-v2.4.0` 构建。macOS 26 SDK 映像使用 Xcode {{XCODE26}} 基于 macOS {{SDK26}} SDK 构建，macOS 15 SDK 映像使用 Xcode {{XCODE15}} 基于 macOS {{SDK15}} SDK 构建，单独的 `crok` 基于 macOS {{TUI_SDK}} SDK 构建。
- Crok Desktop for Windows 运行于 Electron {{WINDOWS_ELECTRON}}，为 x64 构建。
- iOS 应用（`dev.chenli.crok.mobile`）是用 Xcode {{XCODE26}} 构建的 Release 版本；Android 应用是面向 Android 8.0 或更高版本的发布构建。
- SHA-256 校验和位于这些说明的末尾以及 `SHA256SUMS.txt` 中。仓库中的 `release/README.md` 说明了如何手动验证这份列表的签名。
