Crok Desktop 2.1.1 是本 fork 的原生 macOS 应用。它内置了 crok，也就是智能体运行时和 `crok` 终端界面，无需另外安装任何东西。它紧随 2.1.0 之后：那个版本加入了 Meta Model API 和开销更低的玻璃效果。2.1.1 的重点是智能体的提问：Crok Desktop 的提问卡片重新显示每个问题和每个选项，你不必再跳过它；网页和手机应用现在也能回答智能体在你任何一台电脑上提出的问题。在浅色模式下，侧边面板终端中粘贴的文字又能看清了。

这个版本和 2.1.0 一样，在拉取请求合并后随即由 GitHub Actions 构建并发布。

### 安装

1. 下载与你的 macOS 版本相符的磁盘映像并打开。选哪一个，见**下载哪个磁盘映像**中的表格。
2. 把 **Crok Desktop** 拖到**应用程序**。
3. 从“应用程序”中打开 Crok Desktop。此构建未经公证，所以第一次打开时 macOS 会提示无法验证该应用：关闭该提示，打开**系统设置 › 隐私与安全性**，在 Crok Desktop 的提示旁点按**仍要打开**，然后确认。只需操作一次。
4. 在**设置 › 账号**中登录，可使用 OpenRouter、OpenAI Codex、Anthropic API 密钥、DeepSeek API 密钥、Meta Model API 密钥或 GLM Coding Plan 密钥。

需要 macOS 14 Sonoma 或更高版本，以及搭载 Apple 芯片（M1 或更新）的 Mac。

### 下载哪个磁盘映像

两个映像都是 Crok Desktop 2.1.1，功能完全相同。区别只在于构建时所用的 macOS SDK，它决定窗口外观是否采用 Apple 的 Liquid Glass：

| 磁盘映像 | 构建所用 SDK | 适用系统 | 标题栏 |
| --- | --- | --- | --- |
| `Crok-Desktop-2.1.1-arm64-macOS26-SDK.dmg` | macOS {{SDK26}} SDK | macOS 26 及更高版本 | Liquid Glass |
| `Crok-Desktop-2.1.1-arm64-macOS15-SDK.dmg` | macOS {{SDK15}} SDK | macOS 14 和 15 | 窗口内的毛玻璃模糊 |

在 macOS 26 及更高版本上，建议选用 macOS 26 SDK 映像，以获得 Liquid Glass 标题栏。在 macOS 14 或 15 上，请选用 macOS 15 SDK 映像。它在更高版本上也能运行，所以如果不确定自己的 macOS 版本，选它最稳妥。两个映像中的输入区绘制方式相同。

`crok-2.1.1-aarch64-apple-darwin.tar.gz` 是单独的 `crok` 终端界面，适合不想安装应用的 Mac：解压后把 `crok` 放到 `PATH` 中的某个目录即可。手机应用的介绍见**手机应用**一节。`SHA256SUMS.txt` 列出每个下载文件的 SHA-256，`SHA256SUMS.txt.sig` 是这份清单的签名，更新程序会校验它。

### 手机应用

适用于 iPhone 和 Android 的 Crok 应用会跟进你各台电脑上的会话，显示它们的回复和权限请求，并让你在任何地方开始或操控任务。此版本的手机应用是新的：智能体提问时，输入区上方会出现一张提问卡片，你可以在上面选择答案或写下自己的回答，然后发送或跳过。把它们覆盖安装到 2.1.0 的手机应用上，就能用上这些。2.1.0 及更早版本的手机应用仍能工作：它们会把问题显示为文字，并附带一个 **Skip** 按钮。这三个文件都会登录到正式中继。

- **Android 8.0 或更高版本：** 在手机上下载 `Crok-Android-2.1.1.apk` 并打开，Android 询问时允许浏览器安装应用；也可以运行 `adb install -r Crok-Android-2.1.1.apk`。它使用 2.0.0 引入的发布密钥签名，因此可以直接覆盖安装之前版本的 APK。你自己构建的 Crok APK 使用另一个密钥签名，会导致安装被阻止：请先用 `adb uninstall dev.chenli.crok.mobile` 或在手机的设置中将其移除。
- **iPhone 和 iPad，iOS 17 或更高版本：** `Crok-iOS-2.1.1-unsigned.ipa` 没有签名，因为用于 iOS 设备的应用要用安装者本人的 Apple ID 签名。请用 AltStore 或 Sideloadly 等侧载工具安装它，这类工具会用你的 Apple ID 为它签名。使用免费 Apple ID 时，7 天后 iOS 将不再打开该应用，直到你重新安装。如果想改为自己构建，请使用 **Release** 配置：Xcode 的 Run 按钮构建的是 Debug，它会登录到测试中继。
- **iOS 模拟器：** `Crok-iOS-2.1.1-Simulator.zip` 解压后是 `Crok.app`，可在装有 Xcode 的 Mac 上用 `xcrun simctl install booted Crok.app` 安装。

要让手机登录，请点按**使用 GitHub 或 Google 继续**，在打开的 https://crok.chenli.dev 页面上登录，然后点按**批准**。接着关联每台电脑：在电脑上运行 `crok remote login`，然后在应用的**设置 › 关联电脑**中扫描它显示的二维码，或在随之打开的网页上批准这台电脑。

### 主要更新

- **Crok Desktop 的提问卡片显示每个问题和每个选项。** 过去智能体提问时，对话下方的卡片被挤压到约 40 点高：只显示第一个问题及其第一个选项，填写你自己回答的输入框被隐藏，**继续**按钮一直是灰色，因此只能点**跳过**才能继续。现在卡片会占用所需的高度，最高 320 点，超出部分可以滚动。每个选项都是一整行，说明显示在标签下方；可以选多个答案的问题使用复选框，并标注**可多选**；已选的选项可以取消。只要回答了一个问题，**继续**就可以点按，并会计算目前已回答的问题数（**继续（已答 1/2）**）；你没有回答的问题会从回答中略去，而不是以空白发送。卡片上的文字已提供全部六种界面语言的版本。
- **在任何设备上回答智能体的提问。** 过去，在你远程跟进的会话中，智能体提出的问题只能在运行该会话的电脑上回答，所以网页和手机上只看到一个正在等待、却没有可回答内容的会话；从手机启动的会话，提问则会被拒绝。现在网页、iOS 和 Android 会在输入区上方显示一张提问卡片：单选，或在问题允许时多选；一个用来写自己回答的 **其他回答…** 输入框；**跳过**；以及**发送**，它会计算目前已回答的问题数（**发送（1/2）**）。卡片在自身内部滚动，因此输入区始终可见。电脑也会同时提问，任何设备上的第一个回答即为有效：其他所有设备上的卡片都会消失。
- **来自你其他电脑的提问。** 你在终端或 Crok Desktop 中打开的另一台电脑的会话，会像本地会话一样在这里提问，并把你的回答发回去。终端和 Crok Desktop 会关闭已由其他设备回答的提问卡片。
- **侧边面板终端中的粘贴内容清晰可读。** zsh 会以反色高亮显示粘贴的文字。侧边面板的终端背景是透明的，以便透出玻璃效果，因此在浅色模式下，粘贴的内容显示为近乎黑色的色块上的黑字。凡是终端必须把背景画成一种具体颜色的地方（反色显示、块状光标下的字符、程序查询终端的颜色），它现在都会使用黑色或白色，取在所绘制的底色上更醒目的那个。在浅色模式下查询背景色的程序会得到白色，而不是黑色。

### 远程控制

此版本中的每个 crok 都和 2.1.0 一样登录位于 https://crok.chenli.dev 的正式中继，并沿用已有的登录。正式中继会在此版本发布时用上此版本对网页的改动；电脑上的那部分改动，要等那台电脑装上 crok 2.1.1 才会有。

- **中继上的提问。** crok 2.1.1 会把智能体的提问作为一种新的待处理请求放到中继上，与权限请求并列，并附带每个问题及其选项。中继会对照所提的问题检查每个回答，智能体收到的回答就像是在电脑上作答的一样：所选的选项，以及作为备注的你自己的文字。
- **较旧的 crok。** 运行 crok 2.1.0 或更早版本的电脑和以前一样，不会把提问发出去：请在那台电脑上回答。把它更新到 crok 2.1.1，就能在任何地方回答。
- **较旧的手机应用。** 此版本一发布，网页就会显示新的卡片。2.1.0 及更早版本的手机应用会把问题显示为文字，并附带一个 **Skip** 按钮，让智能体可以继续；要回答问题，请按上文**手机应用**一节所述安装此版本的手机应用。

### 反馈与 Agent Observability

上报与 2.1.0 相同：每个 crok 都会把它发出的每次模型调用，连同轮次、工具运行、步骤和守卫检查，上报到维护者 Grafana Cloud 栈上的 [Grafana Agent Observability](https://grafana.com/docs/grafana-cloud/machine-learning/agent-observability/)，`crok version --json` 会在 `agentObservability` 下显示上报的主机。来自 Crok Desktop 或终端的赞或踩，会记录在该轮次所属的会话上，同时记为 `crok_feedback_rating` 这个 gauge 指标；撤回评价会被记为中性。

要关闭上报，在 `~/.crok/config.toml` 的 `[features]` 下加上 `agent_observability = false`，或设置 `CROK_AGENT_OBSERVABILITY=0`。要上报到你自己的栈，用仓库中的 `crates/codegen/xai-grok-agento11y/setup.sh` 写好 `~/.crok/agento11y.env`。

### 面向开发者

- 中继：待处理请求可以是 `kind: "question"`，带有 `questions: [{question, multiSelect, options: [{label, description?}]}]`（最多 8 个问题，每个问题最多 12 个选项）。`commands:answer` 接受带 `answers: [{question, selected, text?}]` 的 `optionId: "answer"`，或 `optionId: "skip"`；如果回答与请求不符，会抛出 `INVALID`。对于早于提问功能的客户端，`detail` 会列出每个问题，`options` 只有一个 Skip。`relay/DESIGN.md` §2 的 “Questions from any device” 一节和 `mobile/DESIGN.md` 说明了这一约定。
- Bridge：镜像会话中的 `x.ai/ask_user_question` 会在前端提问的同时放到中继上；第一个回答胜出，另一侧的卡片通过 `x.ai/remote/permission_resolved` 撤回。只由 bridge 运行的会话会改为在中继上提问，而不是拒绝。权限请求也采用同样的竞争机制（`first_answer`）。
- `relay/scripts/questions-e2e.mjs`（28 项检查）针对本地中继运行整个流程，`mock-llm.py` 为此提供了一个 “ask me” 模式。
- 桌面端：`ConversationView.swift` 中的问题列表会自行测量高度，最高 320 点；部分作答时，未回答的问题会被略去（`QuestionResponseTests`）。内置的 SwiftTerm（`third_party/SwiftTerm`）在反色显示、反屏模式、块状光标以及 OSC 10/11 颜色报告中，用黑色或白色代替完全透明的默认背景（`TerminalColorTests`）。
- 发布仍由 `.github/workflows/release.yml` 完成：一个修改了 `VERSION` 的拉取请求合并进 `main` 后，它会构建、检查并签名每个文件，运行评测门禁，然后带着 `release/notes/v2.1.1/` 中的说明发布。

### 签名

2.1.1 与 2.1.0、2.0.4、2.0.3、2.0.2、2.0.1、2.0.0、1.5.2 和 1.5.3 由同一张“Crok Code Signing”证书签名。macOS 把隐私权限与签名绑定，因此你为 2.1.0 允许的权限（屏幕录制、辅助功能、麦克风、语音识别）会延续到 2.1.1。此构建未经公证，所以新安装时需要做一次上面的**仍要打开**步骤。

Android 应用使用 2.0.0 引入的发布密钥签名。iOS 应用没有签名，原因见**手机应用**一节。已签名的校验和清单是另一回事：它让更新程序能够校验下载的文件，并不改变 macOS 对待该应用的方式。

### 从 2.1.0 升级

使用 **Crok Desktop › 检查更新…**，或在退出 Crok Desktop 后于终端中运行 `crok upgrade`。这次更新是就地安装到已安装的 `Crok Desktop.app` 中，因此它在程序坞和访达中的位置保持不变，废纸篓里也不会留下旧副本。更新会选用与已安装应用构建时所用 SDK 相同的映像（macOS26-SDK 或 macOS15-SDK），绝不会选用另一个。

模型提供商的登录状态、设置、任务和远程控制的登录状态都会保留：2.1.1 与 2.1.0 连接的是同一个正式中继。请把你通过中继使用的每台电脑都更新到 crok 2.1.1，这样它的提问才能在任何地方回答；同时按上文**手机应用**一节所述，安装此版本的手机应用。

### 详细信息

- 内置 crok `{{CROK_VERSION}}`。
- 由 GitHub Actions 基于标签 `desktop-v2.1.1`（`main` 上的 `{{COMMIT}}`）构建。macOS 26 SDK 映像使用 Xcode {{XCODE26}} 针对 macOS {{SDK26}} SDK 构建，macOS 15 SDK 映像使用 Xcode {{XCODE15}} 针对 macOS {{SDK15}} SDK 构建，单独的 `crok` 则针对 macOS {{TUI_SDK}} SDK 构建。
- 两个映像均为 arm64，由 Crok Code Signing 证书签名且未经公证，均可在 macOS 14 Sonoma 或更高版本上运行。
- iOS 应用（`dev.chenli.crok.mobile`）是用 Xcode {{XCODE26}} 构建的 Release 版本；Android 应用是适用于 Android 8.0 或更高版本的 release 版本。
- SHA-256 校验和位于本说明末尾，也在 `SHA256SUMS.txt` 中，该文件也涵盖手机应用。仓库中的 `release/README.md` 说明了如何手动校验这份清单的签名。
