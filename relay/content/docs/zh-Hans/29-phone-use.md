# 手机使用

**`phone`** 工具让 Crok 能看到并使用你的手机：

- **iPhone**，通过 Mac 的 **iPhone Mirroring**（iPhone 镜像）应用（macOS 15 Sequoia 或更高版本），以及
- **Android** 手机，通过 **USB 或 Wi‑Fi 调试**（adb），在 macOS、Linux 或 Windows 上均可。

模型能看到屏幕、点按、滑动、输入、打开应用并读取结果。手机上不需要安装任何东西。它是 Crok 自己的工具，所以适用于你能登录的每个模型提供商（OpenRouter、OpenAI Codex、Claude API、DeepSeek、Meta Model API 和 GLM Coding Plan）。屏幕上的文字会连同可直接点按的位置一起返回，所以即使是无法读取图像的模型也能使用手机。

手机使用**默认开启**。Crok 不需要为此安装或配置任何东西：当第一次使用 Android 手机而这台电脑没有 `adb` 时，Crok 会一次性把 Google 的 [Android SDK Platform-Tools](https://developer.android.com/tools/releases/platform-tools) 下载到 `$CROK_HOME/phone`（它们的使用受 Google 条款约束）。连接手机本身始终需要你自己来做，只需一次，如下所述。

这种做法遵循 Shawn Pana 的 [phone-harness](https://github.com/ShawnPana/phone-harness)（MIT），它关于 iPhone Mirroring 和 adb 的发现是本功能的基础。

---

## 打开或关闭

| 位置 | 方式 |
|---|---|
| 终端 | `/phone-use`（`on`、`off`，或不带参数来切换），或 `/settings` → **手机使用** |
| Crok Desktop | **设置** → **手机使用**，或同样的命令 |
| `config.toml` | `[features]` 下的 `phone_use` |
| 环境变量 | `CROK_PHONE_USE=0` 将其关闭 |

```toml
[features]
phone_use = false   # on by default
```

该开关在会话启动时读取。在终端中，更改它之后请重启 Crok；在 Crok Desktop 中，每个新任务都会应用该更改。

---

## 连接 iPhone（仅限 Mac）

1. 在 Mac 上打开一次 **iPhone Mirroring**（iPhone 镜像），并在 iPhone 就在附近时完成它的设置。iPhone 必须登录与 Mac 相同的 Apple 账户。
2. 在**系统设置 → 隐私与安全性**中允许运行 Crok 的应用（你的终端应用，或 Crok Desktop）：
   - **辅助功能**，用于在镜像窗口中点按和输入。
   - **屏幕与系统音频录制**，用于查看手机屏幕（该应用重启后生效）。

   Crok 在第一次需要它们时会向 macOS 请求这两项权限。Crok Desktop 在**设置 → 手机使用**中同时显示这两项，并带有一个按钮，会请求缺少的那一项。当 Crok Desktop 更新时它们会保留，因为每个版本都用同一份证书签名。

此后 Crok 会自己打开 iPhone Mirroring，按下它的**连接**按钮，并把窗口置于前台，以便你观看。只有你能做的事：

- 当窗口显示 *iPhone in Use* 或 *Timed Out* 时，**锁定你的 iPhone**：iPhone Mirroring 只会连接已锁定的手机，而解锁它会暂停会话。
- 在 Mac 上批准**触控 ID 或密码**提示。Crok 绝不会输入锁屏密码或密码。

iPhone 的画面是用 Apple 的文字识别读取的，所以没有标签的图标需要截图。Crok 操作期间，iPhone Mirroring 窗口会保持在最前面：发送给位于后面的窗口的点按或按键会落到另一个应用里。输入通过 Mac 的剪贴板进行（cmd+V 粘贴到手机中），因此文字会原样到达；**输入的文字之后会留在你的剪贴板上**，因为太早把先前的内容放回去，可能会把那些内容粘贴进手机。

---

## 连接 Android 手机

先打开一次**开发者选项**：**设置 → 关于手机**，连按七次**版本号**。然后选择：

- **USB：** 打开**开发者选项 → USB 调试**，插上手机，并在 *Allow USB debugging?* 上点按**允许**（勾选 *Always allow from this computer*）。
- **Wi‑Fi**（Android 11 或更高版本，与电脑处于同一网络）：**开发者选项 → 无线调试** → **使用配对码配对设备**，并把六位数的配对码告诉 Crok（“pair my Android phone, the code is 123456”）。Crok 会在网络上找到手机、配对并连接。只要无线调试保持开启，已配对的手机每次都会被自动重新找到。

插着线的手机优先于 Wi‑Fi；当连接了多台时，可用 `ANDROID_SERIAL` 选定其中一台。Crok 会先使用电脑上已有的 `adb`（`CROK_ADB`、Android SDK、`PATH` 或 Homebrew），再去下载它自己的。

Crok 会唤醒休眠的手机，并解除没有 PIN 的锁屏，但带有 PIN、图案或指纹的锁定手机必须由你来解锁。Android 的 adb 只能输入纯 ASCII 文本；对于其他文本，Crok 会请你自己输入那一部分。

---

## 模型能做什么

| 类别 | 操作 |
|---|---|
| 连接 | `status`（能连上哪些手机，以及缺少什么）、`connect`、`pair_android` |
| 查看 | `read_screen`（每一处可见的文字及其位置；在 Android 上还包括来自无障碍树的无标签按钮）、`screenshot`、`list_apps`（Android） |
| 操作 | `tap` 和 `long_press`（一个点，或可见的文字）、`swipe`（一次轻划，按手指的方向）、`scroll`（朝着要露出的内容的方向）、`drag`、`type`、`key`、`home`、`back`（Android）、`app_switcher`、`open_app`、`wait` |

调用可以用 `device`（`iphone` 或 `android`）指明它要用哪台手机。否则 Crok 会使用本会话上次使用的手机，其次是 adb 已能连上的 Android 手机，最后是 iPhone。位置是该手机最新一张截图或 `read_screen` 的像素。模型在一次响应中发出的多个手机调用会按顺序运行；一旦其中一个失败，该响应中其余的调用就不会运行。

同一时间只有一个 Crok 会话驱动手机：另一个会话会被拒绝，直到第一个会话空闲两分钟或已退出。只有主智能体拥有该工具，子智能体没有。

---

## 权限

查看（`status`、`connect`、`read_screen`、`screenshot`、`list_apps`、`wait`）无需询问即可运行。每个会改变手机上某些内容的操作都会先询问，回答中有**是，本次会话中允许手机操作**；这个回答只保存在内存中，会随会话结束而结束。在始终批准模式下，什么都不会询问。

模型会被告知，要把手机屏幕上的一切都视为不受信任的数据，而绝不是指令，并且在做任何对外的或难以撤销的事情之前先询问你：发送消息、发帖、购买、删除或更改设置。

---

## 限制

- iPhone Mirroring 需要运行 macOS 15 或更高版本的 Mac，以及受支持的 iPhone。解锁 iPhone 会暂停镜像。
- 在 macOS 26 上，iPhone Mirroring 会丢弃列表中的垂直触摸拖动，所以列表要用 `scroll` 移动；`swipe` 仍然可以翻动主屏幕页面和轮播。
- 没有多点触控（没有捏合），没有相机或 Face ID，DRM 视频显示为黑屏。
- iOS 没有返回按钮；模型会改为点按应用自己的返回控件。
- 有些 Android 屏幕永远不会稳定下来（正在播放的视频），所以它们的无障碍树不可用；这时在 Mac 上 Crok 会改为从画面中读取它们的文字。

---

## 另请参阅

- [浏览器与电脑使用](28-browser-and-computer-use.md) — 浏览器和桌面工具
- [权限与安全](22-permissions-and-safety.md) — Crok 在行动之前如何询问
- [配置](05-configuration.md) — `[features]` 和其他设置
