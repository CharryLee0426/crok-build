Crok Desktop 2.2.1 是本 fork 的原生 macOS 应用。它内置了 crok，也就是智能体运行时和 `crok` 终端界面，无需另外安装任何东西。它紧随 2.2.0 之后：那个版本聚焦于轨迹性能、可靠性与细节打磨。2.2.1 在后端和各端加入了 Google A2A 智能体团队协作与原生 A2UI v1.0 交互界面渲染，在 Crok Desktop 中新增概览侧边栏与模型提供商图标，在 Android 上内置了 GitHub Releases 更新检查与安装，并在终端界面带来了 Crok 版本显示、完整指南以及 `/btw` 图片闪烁修复。

这个版本和 2.2.0 一样，在拉取请求合并后随即由 GitHub Actions 构建并发布。

### 安装

1. 下载与你的 macOS 版本相符的磁盘映像并打开。选哪一个，见**下载哪个磁盘映像**中的表格。
2. 把 **Crok Desktop** 拖到**应用程序**。
3. 从“应用程序”中打开 Crok Desktop。此构建未经公证，所以第一次打开时 macOS 会提示无法验证该应用：关闭该提示，打开**系统设置 › 隐私与安全性**，在 Crok Desktop 的提示旁点按**仍要打开**，然后确认。只需操作一次。
4. 在**设置 › 账号**中登录，可使用 OpenRouter、OpenAI Codex、Anthropic API 密钥、DeepSeek API 密钥、Meta Model API 密钥或 GLM Coding Plan 密钥。

需要 macOS 14 Sonoma 或更高版本，以及搭载 Apple 芯片（M1 或更新）的 Mac。

### 下载哪个磁盘映像

两个映像都是 Crok Desktop 2.2.1，功能完全相同。区别只在于构建时所用的 macOS SDK，它决定窗口外观是否采用 Apple 的 Liquid Glass：

| 磁盘映像 | 构建所用 SDK | 适用系统 | 标题栏 |
| --- | --- | --- | --- |
| `Crok-Desktop-2.2.1-arm64-macOS26-SDK.dmg` | macOS {{SDK26}} SDK | macOS 26 及更高版本 | Liquid Glass |
| `Crok-Desktop-2.2.1-arm64-macOS15-SDK.dmg` | macOS {{SDK15}} SDK | macOS 14 和 15 | 窗口内的毛玻璃模糊 |

在 macOS 26 及更高版本上，建议选用 macOS 26 SDK 映像，以获得 Liquid Glass 标题栏。在 macOS 14 或 15 上，请选用 macOS 15 SDK 映像。它在更高版本上也能运行，所以如果不确定自己的 macOS 版本，选它最稳妥。两个映像中的输入区绘制方式相同。

`crok-2.2.1-aarch64-apple-darwin.tar.gz` 是单独的 `crok` 终端界面，适合不想安装应用的 Mac：解压后把 `crok` 放到 `PATH` 中的某个目录即可。手机应用的介绍见**手机应用**一节。`SHA256SUMS.txt` 列出每个下载文件的 SHA-256，`SHA256SUMS.txt.sig` 是这份清单的签名，更新程序会校验它。

### 手机应用

适用于 iPhone 和 Android 的 Crok 应用会跟进你各台电脑上的会话，显示它们的回复、权限请求、提问以及交互式 A2UI 界面，并让你在任何地方开始或操控任务。两款手机应用均带有发布版本号 `2.2.1`，并支持原生 A2UI v1.0 界面渲染（iOS 使用 SwiftUI，Android 使用 Jetpack Compose Material 3）。Android 应用还支持在**个人资料**页面检查 GitHub Releases 更新、校验已签名的校验和（`SHA256SUMS.txt` 与 `SHA256SUMS.txt.sig`）、查看对应语言的发布说明并直接启动安装。将它们覆盖安装到 2.2.0 的应用上即可获得这些功能。这三个文件都会登录到正式中继。

- **Android 8.0 或更高版本：** 在手机上下载 `Crok-Android-2.2.1.apk` 并打开，Android 询问时允许浏览器安装应用；也可以运行 `adb install -r Crok-Android-2.2.1.apk`。它使用 2.0.0 引入的发布密钥签名，因此可以直接覆盖安装之前版本的 APK。你自己构建的 Crok APK 使用另一个密钥签名，会导致安装被阻止：请先用 `adb uninstall dev.chenli.crok.mobile` 或在手机的设置中将其移除。
- **iPhone 和 iPad，iOS 17 或更高版本：** `Crok-iOS-2.2.1-unsigned.ipa` 没有签名，因为用于 iOS 设备的应用要用安装者本人的 Apple ID 签名。请用 AltStore 或 Sideloadly 等侧载工具安装它，这类工具会用你的 Apple ID 为它签名。使用免费 Apple ID 时，7 天后 iOS 将不再打开该应用，直到你重新安装。如果想改为自己构建，请使用 **Release** 配置：Xcode 的 Run 按钮构建的是 Debug，它会登录到测试中继。
- **iOS 模拟器：** `Crok-iOS-2.2.1-Simulator.zip` 解压后是 `Crok.app`，可在装有 Xcode 的 Mac 上用 `xcrun simctl install booted Crok.app` 安装。

要让手机登录，请点按**使用 GitHub 或 Google 继续**，在打开的 https://crok.chenli.dev 页面上登录，然后点按**批准**。接着关联每台电脑：在电脑上运行 `crok remote login`，然后在应用的**设置 › 关联电脑**中扫描它显示的二维码，或在随之打开的网页上批准这台电脑。

### 主要更新

- **跨后端与全客户端的 Google A2A 智能体团队与 A2UI v1.0 支持。** Crok 现已支持 Google A2A v0.3.0（AgentCard 发现、JSON-RPC 与 HTTP+JSON 客户端/服务端、SSE 流式传输以及远程与本地混合团队管理）和 Google A2UI v1.0 交互界面。智能体可通过 `a2a_team` 协同远程与本地同伴，通过 `render_a2ui` 渲染富交互界面；CLI 新增 `crok a2a serve` 和 `crok a2a discover`。Crok Desktop（同时带 A2A 团队检查器）、网页端、iOS 和 Android 均内置原生 A2UI v1.0 Basic Catalog 渲染器与交互动作回传。
- **Crok Desktop 概览侧边栏。** 右侧面板现在默认打开**概览**标签页，提供工作区快捷入口、GitHub 拉取请求状态（通过 `gh` CLI 获取 CI 检查、评审结论与 diff 统计，并支持公开 GitHub REST API 回退），以及运行中或已结束的子智能体列表，支持就地查看、停止、发消息及活跃状态指示点。
- **Crok Desktop 中的提供商公司图标。** 模型选择器、紧凑会话设置行、模型弹出列表和模型面板现在会为 OpenAI、Anthropic、xAI、Google、DeepSeek、Meta、Z.ai、OpenRouter、Mistral、Qwen、Moonshot 和 MiniMax 显示单色矢量品牌图标（识别到 OpenRouter 模型的底层厂商时会显示对应图标），并移除了思考强度选择器上的大脑图标。
- **Android 内置更新检查与安装。** 在**个人资料**中，Crok Android 现可直接检查 GitHub Releases 上的新版本，校验 `SHA256SUMS.txt` 的 Ed25519 签名与 APK 的 SHA-256 摘要，以当前语言展示发布说明并唤起系统安装器。
- **终端界面显示 Crok 版本、修复 `/btw` 闪烁并补全指南。** 终端界面现会在欢迎横幅、`/session-info`、状态栏和 CLI 版本输出中展示 Crok 自身发布版本（`2.2.1`），同时在 `crok version --json` 中保留 `upstreamVersion`。运行任务期间打开 `/btw` 不再导致回滚区里的内联图片闪烁。`/help` 现涵盖完整命令目录，支持别名与描述搜索及参数选择器；所有用户指南均已内嵌，针对 Crok 终端用法的 `/btw` 提问也会附带精简的本地指南摘录。

### 远程控制

此版本中的每个 crok 都和 2.2.0 一样登录位于 https://crok.chenli.dev 的正式中继，并沿用已有的登录。中继新增了对 A2UI 界面事件（`a2ui`）与交互界面操作（通过 `commands:sendA2uiAction` 发送的 `a2ui_action`）的支持。请把每台电脑更新到 crok 2.2.1，并安装此版本的手机应用，以远程使用 A2UI 界面及新版 Android 更新器。

### 反馈与 Agent Observability

上报方式与 2.2.0 相同：每个 crok 都会把它发出的每次模型调用，连同轮次、工具运行、步骤和守卫检查，上报到维护者 Grafana Cloud 栈上的 [Grafana Agent Observability](https://grafana.com/docs/grafana-cloud/machine-learning/agent-observability/)，`crok version --json` 会在 `agentObservability` 下显示上报的主机。来自 Crok Desktop 或终端的赞或踩，会记录在该轮次所属的会话上，同时记为 `crok_feedback_rating` 这个 gauge 指标；撤回评价会被记为中性。

要关闭上报，在 `~/.crok/config.toml` 的 `[features]` 下加上 `agent_observability = false`，或设置 `CROK_AGENT_OBSERVABILITY=0`。要上报到你自己的栈，用仓库中的 `crates/codegen/xai-grok-agento11y/setup.sh` 写好 `~/.crok/agento11y.env`。

### 面向开发者

- A2A 与 A2UI：新增 `xai-grok-a2a` crate 实现 A2A v0.3.0 与 A2UI v1.0（界面注册表、RFC 6901 JSON Pointer、Basic Catalog 校验与 A2A DataPart 桥接）；在 `~/.crok/config.toml` 中通过 `[a2a]` 与 `[a2ui]` 配置，并新增 ACP 扩展 `x.ai/a2ui/action` 与 `x.ai/a2a/status`。
- 中继模式：`relay/convex/schema.ts` 新增 `a2ui` 事件类型与 `a2ui_action` 命令类型（`commands:sendA2uiAction`），两项均为增量变更，向后兼容现有记录。
- 发布仍由 `.github/workflows/release.yml` 完成：一个修改了 `VERSION` 的拉取请求合并进 `main` 后，它会构建、检查并签名每个文件，运行评测门禁，然后带着 `release/notes/v2.2.1/` 中的说明发布。

### 签名

2.2.1 与 2.2.0、2.1.1、2.1.0、2.0.4、2.0.3、2.0.2、2.0.1、2.0.0、1.5.2 和 1.5.3 由同一张“Crok Code Signing”证书签名。macOS 把隐私权限与签名绑定，因此你为 2.2.0 允许的权限（屏幕录制、辅助功能、麦克风、语音识别）会延续到 2.2.1。此构建未经公证，所以新安装时需要做一次上面的**仍要打开**步骤。

Android 应用使用 2.0.0 引入的发布密钥签名。iOS 应用没有签名，原因见**手机应用**一节。已签名的校验和清单是另一回事：它让更新程序能够校验下载的文件，并不改变 macOS 对待该应用的方式。

### 从 2.2.0 升级

使用 **Crok Desktop › 检查更新…**，或在退出 Crok Desktop 后于终端中运行 `crok upgrade`。这次更新是就地安装到已安装的 `Crok Desktop.app` 中，因此它在程序坞和访达中的位置保持不变，废纸篓里也不会留下旧副本。更新会选用与已安装应用构建时所用 SDK 相同的映像（macOS26-SDK 或 macOS15-SDK），绝不会选用另一个。

模型提供商的登录状态、设置、任务和远程控制的登录状态都会保留：2.2.1 与 2.2.0 连接的是同一个正式中继。请把你通过中继使用的每台电脑都更新到 crok 2.2.1，并按上文**手机应用**一节所述安装此版本的手机应用。

### 详细信息

- 内置 crok `{{CROK_VERSION}}`。
- 由 GitHub Actions 基于标签 `desktop-v2.2.1`（`main` 上的 `{{COMMIT}}`）构建。macOS 26 SDK 映像使用 Xcode {{XCODE26}} 针对 macOS {{SDK26}} SDK 构建，macOS 15 SDK 映像使用 Xcode {{XCODE15}} 针对 macOS {{SDK15}} SDK 构建，单独的 `crok` 则针对 macOS {{TUI_SDK}} SDK 构建。
- 两个映像均为 arm64，由 Crok Code Signing 证书签名且未经公证，均可在 macOS 14 Sonoma 或更高版本上运行。
- iOS 应用（`dev.chenli.crok.mobile`）是用 Xcode {{XCODE26}} 构建的 Release 版本；Android 应用是适用于 Android 8.0 或更高版本的 release 版本。
- SHA-256 校验和位于本说明末尾，也在 `SHA256SUMS.txt` 中，该文件也涵盖手机应用。仓库中的 `release/README.md` 说明了如何手动校验这份清单的签名。
