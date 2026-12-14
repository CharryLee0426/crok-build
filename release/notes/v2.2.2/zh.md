Crok Desktop 2.2.2 是本 fork 的原生 macOS 应用。它内置了 crok，也就是智能体运行时和 `crok` 终端界面，无需另外安装任何东西。它紧随 2.2.1 之后：那个版本加入了 Google A2A 智能体团队与 A2UI v1.0 交互界面。2.2.2 让这些交互卡片在每个客户端上都无需任何设置就能出现在对话中，把概览移到浮于对话之上的一张卡片中，这张卡片还会显示会话已产生的花费；`--permission-mode` 现在作用于整个会话；一套新的离线测试发现的错误也都已修复。

这个版本和 2.2.1 一样，在拉取请求合并后随即由 GitHub Actions 构建并发布。

### 安装

1. 下载与你的 macOS 版本相符的磁盘映像并打开。选哪一个，见**下载哪个磁盘映像**中的表格。
2. 把 **Crok Desktop** 拖到**应用程序**。
3. 从“应用程序”中打开 Crok Desktop。此构建未经公证，所以第一次打开时 macOS 会提示无法验证该应用：关闭该提示，打开**系统设置 › 隐私与安全性**，在 Crok Desktop 的提示旁点按**仍要打开**，然后确认。只需操作一次。
4. 在**设置 › 账号**中登录，可使用 OpenRouter、OpenAI Codex、Anthropic API 密钥、DeepSeek API 密钥、Meta Model API 密钥或 GLM Coding Plan 密钥。

需要 macOS 14 Sonoma 或更高版本，以及搭载 Apple 芯片（M1 或更新）的 Mac。

### 下载哪个磁盘映像

两个映像都是 Crok Desktop 2.2.2，功能完全相同。区别只在于构建时所用的 macOS SDK，它决定窗口外观是否采用 Apple 的 Liquid Glass：

| 磁盘映像 | 构建所用 SDK | 适用系统 | 标题栏 |
| --- | --- | --- | --- |
| `Crok-Desktop-2.2.2-arm64-macOS26-SDK.dmg` | macOS {{SDK26}} SDK | macOS 26 及更高版本 | Liquid Glass |
| `Crok-Desktop-2.2.2-arm64-macOS15-SDK.dmg` | macOS {{SDK15}} SDK | macOS 14 和 15 | 窗口内的毛玻璃模糊 |

在 macOS 26 及更高版本上，建议选用 macOS 26 SDK 映像，以获得 Liquid Glass 标题栏。在 macOS 14 或 15 上，请选用 macOS 15 SDK 映像。它在更高版本上也能运行，所以如果不确定自己的 macOS 版本，选它最稳妥。两个映像中的输入区绘制方式相同。

`crok-2.2.2-aarch64-apple-darwin.tar.gz` 是单独的 `crok` 终端界面，适合不想安装应用的 Mac：解压后把 `crok` 放到 `PATH` 中的某个目录即可。手机应用的介绍见**手机应用**一节。`SHA256SUMS.txt` 列出每个下载文件的 SHA-256，`SHA256SUMS.txt.sig` 是这份清单的签名，更新程序会校验它。

### 手机应用

适用于 iPhone 和 Android 的 Crok 应用会跟进你各台电脑上的会话，显示它们的回复、权限请求、提问以及交互式 A2UI 界面，并让你在任何地方开始或操控任务。两款手机应用均带有发布版本号 `2.2.2`。它们的 A2UI 卡片现在与 Crok Desktop 一致：除 v1.0 外，也接受旧版 A2UI v0.8 和 v0.9 格式的卡片，会在卡片文字中显示 Markdown，能打开卡片中的链接，并按各平台自己的方式绘制次要按钮。在 Android 上，单选选择器会保留所选的选项，卡片的操作只有在通过卡片的校验后才会发送，智能体关闭的卡片会留下一条简短提示，而不是直接消失。将它们覆盖安装到 2.2.1 的应用上即可获得这些改动；在 Android 上，也可以像 2.2.1 起支持的那样，在**个人资料**页面查找并安装此更新。这三个文件都会登录到正式中继。

- **Android 8.0 或更高版本：** 在手机上下载 `Crok-Android-2.2.2.apk` 并打开，Android 询问时允许浏览器安装应用；也可以运行 `adb install -r Crok-Android-2.2.2.apk`。它使用 2.0.0 引入的发布密钥签名，因此可以直接覆盖安装之前版本的 APK。你自己构建的 Crok APK 使用另一个密钥签名，会导致安装被阻止：请先用 `adb uninstall dev.chenli.crok.mobile` 或在手机的设置中将其移除。
- **iPhone 和 iPad，iOS 17 或更高版本：** `Crok-iOS-2.2.2-unsigned.ipa` 没有签名，因为用于 iOS 设备的应用要用安装者本人的 Apple ID 签名。请用 AltStore 或 Sideloadly 等侧载工具安装它，这类工具会用你的 Apple ID 为它签名。使用免费 Apple ID 时，7 天后 iOS 将不再打开该应用，直到你重新安装。如果想改为自己构建，请使用 **Release** 配置：Xcode 的 Run 按钮构建的是 Debug，它会登录到测试中继。
- **iOS 模拟器：** `Crok-iOS-2.2.2-Simulator.zip` 解压后是 `Crok.app`，可在装有 Xcode 的 Mac 上用 `xcrun simctl install booted Crok.app` 安装。

要让手机登录，请点按**使用 GitHub 或 Google 继续**，在打开的 https://crok.chenli.dev 页面上登录，然后点按**批准**。接着关联每台电脑：在电脑上运行 `crok remote login`，然后在应用的**设置 › 关联电脑**中扫描它显示的二维码，或在随之打开的网页上批准这台电脑。

### 主要更新

- **对话中的 A2UI 交互卡片，无需任何设置。** 智能体生成交互卡片后，它现在无需任何配置就会出现在 Crok Desktop、网页端、iOS 和 Android 的对话中；在 2.2.1 中，卡片工具不在默认工具集里，它的实时更新也始终没有送达应用。现在每个默认工具集都包含卡片工具，显示卡片从不请求权限，也从不阻塞计划模式或自动模式，智能体更新卡片时，你在卡片中输入或选择的内容会被保留。在 Crok Desktop 中，卡片是对话记录中的一行：它保持完整高度，重新打开对话时依然在原处，能被搜索找到，也会包含在 Markdown 导出中。旧版 A2UI v0.8 和 v0.9 格式的卡片可以与 v1.0 卡片并存使用。
- **概览成为对话上方的卡片，并显示会话花费。** 概览离开侧边栏，变成对话右上角的一张卡片。可以用它的工具栏按钮或 ⌥⌘O 显示或隐藏它，也可以把它收起为一行摘要；Crok Desktop 会记住你的选择。卡片保留了“审查”“拉取请求”和“子代理”三个部分，并新增会话到目前为止的花费，数据来自 crok 自己的记录。crok 尚未报告的花费显示为未知，绝不会显示为 $0.00；估算的或不完整的花费也会如实标注。卡片打开时，对话记录会向左移，你的消息绝不会被它遮住；如果窗口太窄、无法这样移动，卡片会改为收起。通往文件、终端、侧边聊天、浏览器和插件的入口仍保留在侧边栏中。
- **`--permission-mode` 作用于整个会话。** `crok -p … --permission-mode acceptEdits` 现在会自行批准编辑，无论是无头运行还是在终端界面中都是如此。此前，这个参数只会传到子智能体。你所在组织托管的 `defaultMode` 仍优先于该参数，而该参数优先于你自己的用户、项目和本地设置中的 `defaultMode`。
- **新测试套件发现的问题均已修复。** 本 fork 新增的每个部分现在都有离线测试，它们发现了以下错误，均已修复：
  - A2A：失败的委派不再一直停留在“working”状态；等待你输入或等待登录的任务不再被标记为已完成，并会结束其流式传输；已取消的任务在迟到的更新到达后仍保持已取消；格式错误的请求会得到正确的 JSON-RPC 错误；团队智能体除了用 id，也可以用显示名称来指定。
  - A2UI：借助制表符或控制字符隐藏脚本的链接会被判定为不安全而拒绝打开；对卡片内列表的更新不再被丢弃。
  - 网页端：拖动的行可以放到最后一个位置；在照片查看器中双指缩放后，松开手指时缩放不再被撤销。
  - Linux 上的 `crok upgrade` 不再因“text file busy”而失败。

### 远程控制

此版本中的每个 crok 都和 2.2.1 一样登录位于 https://crok.chenli.dev 的正式中继，并沿用已有的登录。中继的网页端现在会在卡片标题和说明文字中显示 Markdown，并接受旧版 A2UI v0.8 和 v0.9 卡片格式；电脑的命令、待回答的提问和附件没有变化时，中继也不再重复写入它们。请把每台电脑更新到 crok 2.2.2，并安装此版本的手机应用，以便在所有设备上获得这些 A2UI 修复。

### 反馈与 Agent Observability

上报方式与 2.2.1 相同：每个 crok 都会把它发出的每次模型调用，连同轮次、工具运行、步骤和守卫检查，上报到维护者 Grafana Cloud 栈上的 [Grafana Agent Observability](https://grafana.com/docs/grafana-cloud/machine-learning/agent-observability/)，`crok version --json` 会在 `agentObservability` 下显示上报的主机。来自 Crok Desktop 或终端的赞或踩，会记录在该轮次所属的会话上，同时记为 `crok_feedback_rating` 这个 gauge 指标；撤回评价会被记为中性。

要关闭上报，在 `~/.crok/config.toml` 的 `[features]` 下加上 `agent_observability = false`，或设置 `CROK_AGENT_OBSERVABILITY=0`。要上报到你自己的栈，用仓库中的 `crates/codegen/xai-grok-agento11y/setup.sh` 写好 `~/.crok/agento11y.env`。

### 面向开发者

- 测试：所有测试套件都离线运行，不需要模型、网络，也不需要已登录的 `~/.crok`。`make test` 运行快速测试，`make test-e2e` 运行需要构建完整二进制文件或驱动浏览器的测试；`README.md` 中的 **Testing** 一节列出了这些测试。它们覆盖本 fork 的各个 crate、针对脚本化模拟模型端到端运行的 `crok` 二进制文件（CLI、无头运行、ACP，以及在伪终端中运行的终端界面）、中继的各个单元、React 组件与 Convex 函数、遥测桥接，以及各个脚本。
- CI：`.github/workflows/a2ui-e2e.yml` 在 macOS、iOS 模拟器和 Android 上渲染 A2UI 卡片并保存截图，`.github/workflows/overview-e2e.yml` 对概览卡片做同样的事，Checks 作业现在也会运行中继的 vitest 测试套件。
- 权限：`--permission-mode` 现在是权限解析中的一个层级，位于托管的 `defaultMode` 与用户、项目和本地设置中的 `defaultMode` 之间，其来源记录为命令行。`bypassPermissions` 和 `auto` 仍取自启动参数；leader 模式下会发出警告，说明其他模式在该模式中不起作用。
- A2UI：`render_a2ui` 已加入默认工具集和主工具集，在权限判定中视为只读；收到 `x.ai/a2ui/action` 时，会先把卡片中经过编辑的数据模型同步回来，再向智能体发出提示。
- 发布仍由 `.github/workflows/release.yml` 完成：一个修改了 `VERSION` 的拉取请求合并进 `main` 后，它会构建、检查并签名每个文件，运行评测门禁，然后带着 `release/notes/v2.2.2/` 中的说明发布。

### 签名

2.2.2 与 2.2.1、2.2.0、2.1.1、2.1.0、2.0.4、2.0.3、2.0.2、2.0.1、2.0.0、1.5.2 和 1.5.3 由同一张“Crok Code Signing”证书签名。macOS 把隐私权限与签名绑定，因此你为 2.2.1 允许的权限（屏幕录制、辅助功能、麦克风、语音识别）会延续到 2.2.2。此构建未经公证，所以新安装时需要做一次上面的**仍要打开**步骤。

Android 应用使用 2.0.0 引入的发布密钥签名。iOS 应用没有签名，原因见**手机应用**一节。已签名的校验和清单是另一回事：它让更新程序能够校验下载的文件，并不改变 macOS 对待该应用的方式。

### 从 2.2.1 升级

使用 **Crok Desktop › 检查更新…**，或在退出 Crok Desktop 后于终端中运行 `crok upgrade`。这次更新是就地安装到已安装的 `Crok Desktop.app` 中，因此它在程序坞和访达中的位置保持不变，废纸篓里也不会留下旧副本。更新会选用与已安装应用构建时所用 SDK 相同的映像（macOS26-SDK 或 macOS15-SDK），绝不会选用另一个。

模型提供商的登录状态、设置、任务和远程控制的登录状态都会保留：2.2.2 与 2.2.1 连接的是同一个正式中继。请把你通过中继使用的每台电脑都更新到 crok 2.2.2，并按上文**手机应用**一节所述安装此版本的手机应用。

### 详细信息

- 内置 crok `{{CROK_VERSION}}`。
- 由 GitHub Actions 基于标签 `desktop-v2.2.2`（`main` 上的 `{{COMMIT}}`）构建。macOS 26 SDK 映像使用 Xcode {{XCODE26}} 针对 macOS {{SDK26}} SDK 构建，macOS 15 SDK 映像使用 Xcode {{XCODE15}} 针对 macOS {{SDK15}} SDK 构建，单独的 `crok` 则针对 macOS {{TUI_SDK}} SDK 构建。
- 两个映像均为 arm64，由 Crok Code Signing 证书签名且未经公证，均可在 macOS 14 Sonoma 或更高版本上运行。
- iOS 应用（`dev.chenli.crok.mobile`）是用 Xcode {{XCODE26}} 构建的 Release 版本；Android 应用是适用于 Android 8.0 或更高版本的 release 版本。
- SHA-256 校验和位于本说明末尾，也在 `SHA256SUMS.txt` 中，该文件也涵盖手机应用。仓库中的 `release/README.md` 说明了如何手动校验这份清单的签名。
