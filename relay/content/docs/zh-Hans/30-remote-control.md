# 远程控制

远程控制让你可以在手机（iOS 和 Android）上的 **Crok 应用**或**网页**中，查看并操控这台电脑上运行的会话：

- 查看每台已登录电脑上的所有会话及其状态（工作中、等待批准、空闲、离线）；
- 实时阅读会话记录：你的提示词、回复、工具调用、计划；
- 向会话发送提示词，就像在这里输入一样；
- 停止正在运行的轮次；
- 查看会话信息：模型、思考级别、文件夹、分支、token、费用和上下文。

它通过你自己运行的**中继**工作：一个 Convex 部署，加上 Vercel 上的一个小型网页应用（通过 Clerk 用 GitHub 或 Google 登录）。它的代码在仓库的 [`relay/`](../../../../../relay) 目录中。

在这里登录是**可选的**，并且与**模型提供商登录**相互独立：它只是把这台电脑关联到你的远程控制账号，与模型密钥无关。在你登录之前，任何内容都不会离开这台电脑。

---

## 登录

| 位置 | 方式 |
|---|---|
| 终端 | `crok remote login` |
| TUI | `/remote login` |
| Crok Desktop | **设置** → **远程控制** → **登录…** |

你会得到一个短代码（`BCDF-GHJK`）、一个链接，在终端中还有一个二维码。打开链接（Crok 会尽可能替你打开），用 GitHub 或 Google 登录，确认页面上显示的是这台电脑，然后批准。已经在 Crok 应用中登录的手机也可以批准：**设置** → **关联电脑**，然后扫描二维码。

只批准你刚刚亲自发起的登录。代码十分钟内有效。

无需输入地址：crok 已内置中继。关联信息保存在 `$CROK_HOME/remote/credentials.json` 中，仅你本人可读。测试版（crok-test、Crok Desktop Test）登录到单独的测试中继，并把关联信息保存在 `credentials-dev.json` 中，因此不会影响你真实的登录。

## 共享的内容

这台电脑登录期间，每个运行中的 crok 进程都会把它的会话镜像到中继：TUI，以及 Crok Desktop 中的每个任务。会话在有了提示词之后（或者在你恢复一个有历史记录的会话时立即）就会出现在你的手机上，并带有最近几轮对话。

你的手机和网页还会列出**这台电脑上的所有其他会话**，按项目分组（文件夹，或其所在的 git 仓库；工作树的会话归入它所来自的仓库）。只要这里有 crok 在运行，它就会在登录时以及每十分钟发送一次这份列表；其中不包含子智能体、一次性的 `crok -p` 运行，以及位于系统临时文件夹下的会话。在手机上打开这样的会话时，会由这里正在运行的 crok 从磁盘读取其最近几轮。没有 crok 在运行的会话在手机上是只读的：请在这里恢复它以继续。项目和会话可以在手机或网页上按任意顺序排列；这个顺序在两者之间共享（Crok Desktop 的侧边栏有自己的顺序）。

之后手机和网页就可以向它发送提示词。来自手机的提示词在这里的运行方式与你亲手输入的完全一样：TUI 会用 **Prompt from <phone>** 通知显示它，Crok Desktop 则显示一个小小的 **from <phone>** 标注。如果已有一轮正在运行，手机的提示词会等待，并在该轮结束后运行。权限提示仍然出现在这台电脑上；手机上显示 **Waiting for approval on <computer>**。

链接建立时，页脚显示 **● remote**（连接中时显示 **○ remote**）。

## 关闭

| | |
|---|---|
| 停止共享，保持登录 | `/remote off`、Crok Desktop 中的 **Share tasks with my phone** 开关，或 `[remote] enabled = false` |
| 让这台电脑退出登录 | `crok remote logout`、`/remote logout`，或 Crok Desktop 中的 **退出登录** |
| 从其他地方让它退出登录 | Crok 应用或网页中的 **设备** |

```toml
[remote]
enabled = true                                  # mirror sessions while signed in (default)
```

`CROK_REMOTE_CONTROL=0` 可以在单次运行中将其关闭。仅在运行你自己的中继时（`relay/`）：`[remote] url` 或 `CROK_REMOTE_URL` 会替换内置的中继。

## 检查

```sh
crok remote status          # signed in? as whom, which relay, is the link still valid
crok remote status --json
```

TUI 中的 `/remote` 显示相同的内容，外加链接此刻是否已建立。

## 限制

- 通过 leader 运行的会话（`[cli] use_leader = true`）、`crok agent serve` 以及无头的 `crok -p` 不会被镜像。
- 中继为每个条目保留最多 32 000 个字符的文本（这台电脑保留全部内容），并在会话最后一次活跃 30 天后删除它的副本。
- 暂时还不支持从手机回答权限提示、推送通知以及从手机启动新会话。
