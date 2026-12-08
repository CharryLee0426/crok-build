Crok Desktop 2.2.0 是本 fork 的原生 macOS 应用。它内置了 crok，也就是智能体运行时和 `crok` 终端界面，无需另外安装任何东西。它紧随 2.1.1 之后：那个版本把智能体的提问带到了每一台设备。2.2.0 是一次面向终端运行环境、Crok Desktop、远程控制中继以及两款手机应用的性能、可靠性与细节打磨版本：最多 500,000 条记录的轨迹在几秒内即可打开，高速无头运行不再被磁盘记账拖慢，列出输出上限高于后端实际限制的 OpenRouter 模型现在会自动适配，Crok Desktop 不再未经请求就拉取远程图片并消除了流式数学公式、代码块与辅助进程中的卡死风险，两款手机应用也终于带有正确的发布版本号，并在退出登录、历史加载和错误恢复上更干净可靠。

这个版本和 2.1.1 一样，在拉取请求合并后随即由 GitHub Actions 构建并发布。

### 安装

1. 下载与你的 macOS 版本相符的磁盘映像并打开。选哪一个，见**下载哪个磁盘映像**中的表格。
2. 把 **Crok Desktop** 拖到**应用程序**。
3. 从“应用程序”中打开 Crok Desktop。此构建未经公证，所以第一次打开时 macOS 会提示无法验证该应用：关闭该提示，打开**系统设置 › 隐私与安全性**，在 Crok Desktop 的提示旁点按**仍要打开**，然后确认。只需操作一次。
4. 在**设置 › 账号**中登录，可使用 OpenRouter、OpenAI Codex、Anthropic API 密钥、DeepSeek API 密钥、Meta Model API 密钥或 GLM Coding Plan 密钥。

需要 macOS 14 Sonoma 或更高版本，以及搭载 Apple 芯片（M1 或更新）的 Mac。

### 下载哪个磁盘映像

两个映像都是 Crok Desktop 2.2.0，功能完全相同。区别只在于构建时所用的 macOS SDK，它决定窗口外观是否采用 Apple 的 Liquid Glass：

| 磁盘映像 | 构建所用 SDK | 适用系统 | 标题栏 |
| --- | --- | --- | --- |
| `Crok-Desktop-2.2.0-arm64-macOS26-SDK.dmg` | macOS {{SDK26}} SDK | macOS 26 及更高版本 | Liquid Glass |
| `Crok-Desktop-2.2.0-arm64-macOS15-SDK.dmg` | macOS {{SDK15}} SDK | macOS 14 和 15 | 窗口内的毛玻璃模糊 |

在 macOS 26 及更高版本上，建议选用 macOS 26 SDK 映像，以获得 Liquid Glass 标题栏。在 macOS 14 或 15 上，请选用 macOS 15 SDK 映像。它在更高版本上也能运行，所以如果不确定自己的 macOS 版本，选它最稳妥。两个映像中的输入区绘制方式相同。

`crok-2.2.0-aarch64-apple-darwin.tar.gz` 是单独的 `crok` 终端界面，适合不想安装应用的 Mac：解压后把 `crok` 放到 `PATH` 中的某个目录即可。手机应用的介绍见**手机应用**一节。`SHA256SUMS.txt` 列出每个下载文件的 SHA-256，`SHA256SUMS.txt.sig` 是这份清单的签名，更新程序会校验它。

### 手机应用

适用于 iPhone 和 Android 的 Crok 应用会跟进你各台电脑上的会话，显示它们的回复、权限请求和提问，并让你在任何地方开始或操控任务。两款手机应用现在都会带有真正的发布版本号（`2.2.0`）和构建号，不再一直是 `1.0 (1)`；在长会话的记录拆分成多段后仍可继续加载更早的历史；在电脑处理失败或丢弃回答后可重新作答权限请求或提问；并在退出登录时清理缓存的照片和文件。将它们覆盖安装到 2.1.1 的应用上即可获得这些修复。这三个文件都会登录到正式中继。

- **Android 8.0 或更高版本：** 在手机上下载 `Crok-Android-2.2.0.apk` 并打开，Android 询问时允许浏览器安装应用；也可以运行 `adb install -r Crok-Android-2.2.0.apk`。它使用 2.0.0 引入的发布密钥签名，因此可以直接覆盖安装之前版本的 APK。你自己构建的 Crok APK 使用另一个密钥签名，会导致安装被阻止：请先用 `adb uninstall dev.chenli.crok.mobile` 或在手机的设置中将其移除。
- **iPhone 和 iPad，iOS 17 或更高版本：** `Crok-iOS-2.2.0-unsigned.ipa` 没有签名，因为用于 iOS 设备的应用要用安装者本人的 Apple ID 签名。请用 AltStore 或 Sideloadly 等侧载工具安装它，这类工具会用你的 Apple ID 为它签名。使用免费 Apple ID 时，7 天后 iOS 将不再打开该应用，直到你重新安装。如果想改为自己构建，请使用 **Release** 配置：Xcode 的 Run 按钮构建的是 Debug，它会登录到测试中继。
- **iOS 模拟器：** `Crok-iOS-2.2.0-Simulator.zip` 解压后是 `Crok.app`，可在装有 Xcode 的 Mac 上用 `xcrun simctl install booted Crok.app` 安装。

要让手机登录，请点按**使用 GitHub 或 Google 继续**，在打开的 https://crok.chenli.dev 页面上登录，然后点按**批准**。接着关联每台电脑：在电脑上运行 `crok remote login`，然后在应用的**设置 › 关联电脑**中扫描它显示的二维码，或在随之打开的网页上批准这台电脑。

### 主要更新

- **支持多达 500,000 条记录的轨迹，几秒内打开。** 轨迹查看器把上限从 100,000 条提升到 500,000 条记录（单文件 256 MiB、总计 512 MiB、解压归档 1 GiB），长会话不再被截断。对话构建器改用索引查找，可搜索浏览器的数据也在后台准备，约 465,000 条记录的轨迹打开时间从几分钟缩短到几秒；git 提交图重新加载时不再打断正在进行的搜索。
- **更快的会话持久化与启动。** 会话持久化现在按追加批次合并重写 `summary.json` 计数器，并在 macOS 上避免多余的 `F_FULLFSYNC` 刷盘，使高速无头运行在最终回答后的等待时间从约 20 秒降至半秒以内。启动时会立即使用已缓存的提供商模型列表并在后台刷新，不再因慢速网络请求而阻塞。
- **自动适配标高输出上限的 OpenRouter 模型。** OpenRouter 模型的默认 `max_tokens` 上限限制为 131,072（`config.toml` 中按模型显式配置的 `max_completion_tokens` 仍会照常生效）；当提供商拒绝输出上限时，crok 会解析允许的最大值，立即重试该请求，并将学到的上限在 `~/.crok/learned-output-limits.json` 中保留 30 天。
- **Crok Desktop 的隐私与渲染稳定性。** 回复和侧边对话不再未经请求自动拉取远程网页图片（改为显示需点击加载的链接或占位符，单张上限 32 MiB）；本地回复图片跟随已保存的副本并在重绘时同步更新；保存图片改为原子写入；图片查看器的“实际大小”在 Retina 屏幕上按图片自身像素计算。流式输出的 LaTeX 数学公式和 Dockerfile/Makefile 代码块不再导致应用卡死或崩溃。
- **更可靠的桌面状态与响应迅速的辅助进程。** 无法读取的 `state.json` 现在会连同其对话记录一起备份搁置，不再在下次启动时清空历史；点赞/点踩评价和远程来源元数据会正确写入磁盘；导入的 harness 任务保留亚秒级时间戳；取消更新不再误报失败；超时的 CLI 运行以及子进程仍占着管道的异常 harness 会被及时清理；文件面板的筛选移至后台线程执行。
- **更稳健的浏览器、电脑操作与终端工具。** 电脑操作不再在组合键后残留修饰键状态，也不再在 UTF-16 边界处截断表情符号。浏览器工具不再把繁忙的浏览器误判为已退出，也不再在最后一个标签页关闭后把新标签页开到用户自己的窗口里。语言环境检测遵循 POSIX 顺序（`LC_ALL`、`LC_MESSAGES`、`LANG`），反馈斜杠命令也已保留，避免与技能名称冲突。
- **更强韧的远程控制（桥接、中继、网页与手机）。** 电脑端桥接在令牌刷新暂时失败时不再登出，安全截断超大 diff，丢弃离线积压的过期操作，并在空闲时从磁盘补发丢失的对话记录。中继在单台主机超过 500 个离线会话时仍可平稳扩展，并为卡住的历史和配置命令加上超时。网页、iOS 和 Android 在权限或提问回答失败或 20 秒无响应后会重新启用卡片；两款手机应用修复了分段历史分页、退出登录清理缓存附件以及错误提示。

### 远程控制

此版本中的每个 crok 都和 2.1.1 一样登录位于 https://crok.chenli.dev 的正式中继，并沿用已有的登录。请把每台电脑更新到 crok 2.2.0，并安装此版本的手机应用，以获得桥接、历史分页和退出登录修复。

### 反馈与 Agent Observability

上报方式与 2.1.1 相同：每个 crok 都会把它发出的每次模型调用，连同轮次、工具运行、步骤和守卫检查，上报到维护者 Grafana Cloud 栈上的 [Grafana Agent Observability](https://grafana.com/docs/grafana-cloud/machine-learning/agent-observability/)，`crok version --json` 会在 `agentObservability` 下显示上报的主机。来自 Crok Desktop 或终端的赞或踩，会记录在该轮次所属的会话上，同时记为 `crok_feedback_rating` 这个 gauge 指标；撤回评价会被记为中性。在 2.2.0 中，无法读取的可观测性配置文件不再静默回退为开启上报，同时运行的多个 crok 版本也会将彼此的桥接运行时保留 30 天。

要关闭上报，在 `~/.crok/config.toml` 的 `[features]` 下加上 `agent_observability = false`，或设置 `CROK_AGENT_OBSERVABILITY=0`。要上报到你自己的栈，用仓库中的 `crates/codegen/xai-grok-agento11y/setup.sh` 写好 `~/.crok/agento11y.env`。

### 面向开发者

- CI 与本地检查：`make check` 和 CI 的 **Checks** 任务会检查 `cargo fmt`、本 fork 脚本的 shellcheck、Python 语法、评测与可观测性单元测试、桌面教程一致性、96 项跨端常量一致性、桌面与终端命令一致性以及文档引用；**All builds** 任务现在始终运行，避免手动取消的运行被视为通过。
- 发布流程：手机应用根据 `VERSION` 生成版本号和递增构建号，`release/publish.sh` 在构建前先检查现有标签并使用 `--locked` 构建，`release/notes/assemble.py` 会提前检查 GitHub 发布说明的长度上限。
- 评测与可观测性：评测用例检查会剥离敏感环境变量、施加 5 分钟超时并禁用 Python 字节码缓存；发布评测任务会拒绝包含提供商密钥的产物；可观测性回填会记录已导出的分数 id，并保留指标暂时静默时的告警规则。
- 发布仍由 `.github/workflows/release.yml` 完成：一个修改了 `VERSION` 的拉取请求合并进 `main` 后，它会构建、检查并签名每个文件，运行评测门禁，然后带着 `release/notes/v2.2.0/` 中的说明发布。

### 签名

2.2.0 与 2.1.1、2.1.0、2.0.4、2.0.3、2.0.2、2.0.1、2.0.0、1.5.2 和 1.5.3 由同一张“Crok Code Signing”证书签名。macOS 把隐私权限与签名绑定，因此你为 2.1.1 允许的权限（屏幕录制、辅助功能、麦克风、语音识别）会延续到 2.2.0。此构建未经公证，所以新安装时需要做一次上面的**仍要打开**步骤。

Android 应用使用 2.0.0 引入的发布密钥签名。iOS 应用没有签名，原因见**手机应用**一节。已签名的校验和清单是另一回事：它让更新程序能够校验下载的文件，并不改变 macOS 对待该应用的方式。

### 从 2.1.1 升级

使用 **Crok Desktop › 检查更新…**，或在退出 Crok Desktop 后于终端中运行 `crok upgrade`。这次更新是就地安装到已安装的 `Crok Desktop.app` 中，因此它在程序坞和访达中的位置保持不变，废纸篓里也不会留下旧副本。更新会选用与已安装应用构建时所用 SDK 相同的映像（macOS26-SDK 或 macOS15-SDK），绝不会选用另一个。

模型提供商的登录状态、设置、任务和远程控制的登录状态都会保留：2.2.0 与 2.1.1 连接的是同一个正式中继。请把你通过中继使用的每台电脑都更新到 crok 2.2.0，并按上文**手机应用**一节所述安装此版本的手机应用。

### 详细信息

- 内置 crok `{{CROK_VERSION}}`。
- 由 GitHub Actions 基于标签 `desktop-v2.2.0`（`main` 上的 `{{COMMIT}}`）构建。macOS 26 SDK 映像使用 Xcode {{XCODE26}} 针对 macOS {{SDK26}} SDK 构建，macOS 15 SDK 映像使用 Xcode {{XCODE15}} 针对 macOS {{SDK15}} SDK 构建，单独的 `crok` 则针对 macOS {{TUI_SDK}} SDK 构建。
- 两个映像均为 arm64，由 Crok Code Signing 证书签名且未经公证，均可在 macOS 14 Sonoma 或更高版本上运行。
- iOS 应用（`dev.chenli.crok.mobile`）是用 Xcode {{XCODE26}} 构建的 Release 版本；Android 应用是适用于 Android 8.0 或更高版本的 release 版本。
- SHA-256 校验和位于本说明末尾，也在 `SHA256SUMS.txt` 中，该文件也涵盖手机应用。仓库中的 `release/README.md` 说明了如何手动校验这份清单的签名。
