# 终端支持与故障排查

Crok Build 以全屏 TUI 的方式运行。它依赖终端对颜色、剪贴板、键盘输入、鼠标输入和全屏显示的支持。终端、多路复用器、容器和 SSH 会话对这些功能的处理可能各不相同。

## 诊断并修复终端问题

在 Crok 中运行 `/doctor`，检查当前会话并查看可用的修复。如果 Crok 无法启动，请在 shell 中运行 `crok doctor`。使用 `crok doctor --json` 可以得到机器可读的报告。

Doctor 会检查终端、多路复用器、颜色支持、键盘和换行行为、剪贴板路径，以及在包含音频采集时的麦克风可用性。应用内命令还可以检查实时会话的细节，例如通知焦点跟踪和沙盒配置文件冲突。

即使报告中包含问题或建议，也仍可能成功退出。通过管道输出时，`crok doctor --json` 会报告相同的颜色能力。麦克风检查不会开始录音，因此 Doctor 无法检测到那些在采集时仅表现为静音的 macOS 权限失败。

`/terminal-setup`、`/terminal-check` 和 `/terminal-info` 仍然是 `/doctor` 的别名。

当 Doctor 发现某项明确不健康的 tmux 设置时，`/doctor fix` 会列出可用的自动修复。每次应用一个指定的修复，例如 `/doctor fix tmux-clipboard` 或 `crok doctor fix dcs-passthrough --yes`。Doctor 可以持久化这四个 tmux 选项：

- `terminal.tmux-clipboard` — `set -g set-clipboard on`
- `terminal.dcs-passthrough` — `set -wg allow-passthrough on`
- `terminal.tmux-extended-keys` — `set -g extended-keys on`
- `terminal.tmux-truecolor` — `set -as terminal-features ",*:RGB"`

tmux 修复只会编辑托管受影响 tmux 服务器的那台电脑上的持久配置，包括远程会话。普通 tmux 使用真实的 `$HOME/.tmux.conf`；Byobu-tmux 使用其生效的 `BYOBU_CONFIG_DIR`，如果该目录不可用或不安全，则拒绝去猜测。Crok 会保留文件的行尾和权限模式，在修改已有文件时先做备份，并拒绝存在冲突或含糊不清的直接赋值。

Crok 有意**不会**运行 `tmux source-file`，也不会更改正在运行的 tmux 服务器。请使用应用后显示的确切命令重新加载，或者分离后再重新附加，然后再次运行 `/doctor`。在重新加载之前，实时检测结果预计仍会保留。这种保守的配置扫描只检查直接的全局赋值；被 source 的文件、条件语句、插件以及生成的 tmux 设置，请你自行检查。

---

## 检测到的终端

Crok 会根据环境变量检测这些终端模拟器：

- **Apple Terminal**
- **Ghostty**
- **iTerm2**
- **Warp**
- **WezTerm**
- **Kitty**
- **Alacritty**
- **Rio**
- **foot**（Wayland 原生，Linux）
- **VS Code**、**Cursor**、**Windsurf** 和 **Zed** 的集成终端
- **JetBrains** IDE 终端
- **Crok Desktop**
- 基于 **VTE** 的终端，例如 GNOME Terminal、GNOME Console 和 Tilix
- **Windows Terminal**

检测存在以下限制：

- 在 tmux 内部，用于识别外层终端的变量可能无法传到 Crok。
- 通过 SSH 时，许多终端变量不会被转发。
- tmux 的全局环境反映的是第一个附加到服务器的客户端，不一定是当前的终端。

---

## 常见问题与修复

### 颜色看起来不对或缺少 truecolor

运行 `/doctor`。完全受支持的设置会显示 `color truecolor` 和 `themes all`。如果没有，Doctor 会显示检测到的限制以及相应的修复。

在 tmux 内部有两个相互独立的问题：Crok 输出什么颜色，以及什么颜色能通过多路复用器保留下来。`color` 这一行回答的是第一个问题。对于第二个问题，当附加的客户端没有被标记为 `RGB` 时，tmux 会把每一种 24 位颜色改写成外层终端的 terminfo 所声明的最接近的颜色，这可能只有八种。这样即使 `color` 显示 `truecolor`，主题看起来也会很褪色。Doctor 把这种情况报告为 `terminal.tmux-truecolor`。请重新加载你的 tmux 配置，然后分离再重新附加：服务器只在重新加载时读取新选项，而客户端只在附加时确定其颜色深度，所以单做其中任何一步都不会有任何变化。

### 剪贴板问题

Crok 最多通过三条路径写入，可在 `/doctor` 的 **Clipboard** 下查看：

- **native** — 本地操作系统的剪贴板。
- **tmux** — Crok 在 tmux 内运行时使用的 tmux 粘贴缓冲区。
- **OSC 52** — 一种可以穿越 tmux、容器或 SSH 的转义序列。

#### Wayland

现代 Wayland 合成器无需让终端保持焦点就能更新剪贴板。较旧的合成器可能要求 Crok 保持焦点，直到出现复制消息。出现这种情况时，Crok 会显示启动警告；运行 `/doctor` 可以查看检测到的状态和步骤。

`CROK_CLIPBOARD_NO_DATA_CONTROL=1` 是一个高级的后备选项，用于禁用 data-control 路径。这样复制就会使用命令行剪贴板工具。

#### OSC 52 关闭开关

当该路径启用时，Crok 会在 Linux 上以及跨 tmux、SSH 或无显示的容器时发出 OSC 52。不支持 OSC 52 的终端可能会把编码后的内容显示为文本。请在启动 Crok 之前设置 `CROK_CLIPBOARD_NO_OSC52=1` 来禁用该路径。此时 `/doctor` 会显示 `osc 52 off`；native 和 tmux 路径不受影响。

#### Linux X11 选区

X11 的 **PRIMARY** 和 **CLIPBOARD** 是相互独立的：

- 不带修饰键的鼠标中键点击只有在设置了 `DISPLAY` 时才会读取 PRIMARY。在 XWayland 下，`PATH` 中必须有 `xclip` 或 `xsel`。
- `Ctrl+V` 读取 CLIPBOARD，绝不会回退到 PRIMARY。
- `Shift+Insert` 仍然是终端自身的选中文本粘贴。

#### SSH 与选中的文本

远程的 Crok 进程通常无法读取本地终端的选区。请使用终端原生的 `Shift+Insert`，或者在终端用该手势绕过鼠标上报时，按住 `Shift` 并点击鼠标中键。

当 Crok 在 SSH 下无法识别外层终端时，它会预测将发送 OSC 52，但会把这条路径标记为未验证。随后复制提示会指出备份文件的名称，方便你取回文本。运行 `/doctor` 可以查看其他复制选项。

#### 通过 SSH 使用 Apple Terminal

Apple Terminal 不支持 OSC 52，所以远程复制无法到达本地剪贴板。每次复制仍会保存到一个备份文件（默认是 `~/.crok/last-copy.txt`；可用 `CROK_COPY_FILE` 覆盖）；当送达未经验证或剪贴板无法访问时，提示会指出该路径。你也可以使用 `/copy <file>` 或 `/minimal`。

要直接转发剪贴板，请在本地电脑上通过 `crok wrap` 运行 SSH 命令，例如 `crok wrap ssh user@host`。同样的命令也可以包装容器和 pod 的 shell。它还会在连接断开后恢复终端模式。

当 SSH 会话没有使用 `crok wrap` 时，Crok 会显示一次性的提示“Run `/doctor` for details and fixes.”。会话通过 wrap 启动之后，这个提示就不再出现。可以用 `/settings` → **Show contextual hints** → **SSH wrap** 关闭它，或者在 `$CROK_HOME/config.toml` 的 `[ui.contextual_hints]` 下设置 `ssh_wrap = false`。这项设置不会隐藏 Doctor 的建议。

对于需要反复使用 SSH 的情况，Doctor 提供 `crok doctor fix ssh-wrap`。它还会显示一次性命令、将要更改的文件，以及应当绕过该别名的情形。ID `terminal.ssh-wrap` 仍然被接受，并出现在 JSON 中。

> **警告**：`crok wrap` 目前是实验性功能，可能无法在所有环境中正常工作。

#### iTerm2

iTerm2 可能需要授权才能访问 OSC 52 剪贴板。运行 `/doctor`；`terminal.iterm2-clipboard-permission` 建议会显示需要检查的设置。

### 全屏或备用屏幕无法启用

Zellij 和 tmux 控制模式可能会限制备用屏幕。在这些环境中，Crok 通常使用内联模式。运行 `/doctor` 可以查看检测到的情况。你可以在 `~/.crok/pager.toml` 中配置 `[terminal] alt_screen`，或者运行 `crok --no-alt-screen` 来确认内联模式可以正常工作。

### Zellij 的快捷键干扰 Crok

Zellij 可能会在 Ctrl/Alt 键到达 Crok 之前就拦截它们。在 Zellij 0.41 或更高版本上，请使用 **Unlock-First (non-colliding)** 预设：

1. 按 `Ctrl+o`，然后按 `c`。
2. 打开 **Change Mode Behavior**。
3. 选择 **Unlock-First (non-colliding)**。
4. 按 `Enter` 应用。

需要使用 Zellij 自己的窗格或会话控制时，按 `Ctrl+g`。在极简模式下，如果 `Ctrl+G` 仍然无法到达 Crok，请打开命令面板并选择**在外部编辑器中编辑提示**。这样会保留当前的草稿；输入 `/edit-prompt` 则会启动一个空的编辑器草稿，因为命令本身占用了输入框。

### 在 WezTerm 中 Ctrl+Enter 无法插话

WezTerm 默认禁用 Kitty 键盘协议。请在 Crok 中运行 `/doctor`。`terminal.wezterm-kitty` 检测结果会显示相应的设置和重启步骤。通过 SSH 时，Doctor 只会显示在当前会话中可行的变通方法。Apple Terminal 使用 `Ctrl+O` 来插话，因为它无法区分带修饰键的 Enter 组合键。

### 在 VS Code 中 Shift+Enter 不会插入换行

VS Code、Cursor、Windsurf 和 Zed 的终端使用 xterm.js，它只部分实现了 Kitty 键盘协议，并且会错误编码某些带 Shift 的可打印按键。因此 Crok 不会在那里协商该协议，Shift+Enter 可能会和 Enter 一样以 `CR` 的形式到达。当 `TERM_PROGRAM` 没有被转发时，通过 SSH 连接的 VS Code 也会受到影响。请使用 `Alt+Enter` 插入换行；`/doctor` 会报告 `terminal.newline-fallback`，并附上检测到的原因说明和变通方法。

### Cmd+Enter 不是公开支持的发送或换行组合键

`Cmd+Enter` 不是公开支持的发送或换行组合键。Crok 只把 `Shift+Enter` 和 `Alt+Enter` 作为换行键公开。许多终端把 Cmd+Enter 绑定为全屏，所以 `SUPER` 被排除在换行匹配器之外，而送达的 `SUPER+Enter` 也不匹配智能体的纯 Enter 发送绑定。当 Kitty（或另一种能够传递 `SUPER` 的协议）确实传来 `SUPER+Enter` 时，输入框仍会插入换行：这个按键没有命中发送，落入文本区域，而文本区域会把任何 Enter 都当作换行。Apple Terminal 是另一条本地路径：CoreGraphics 补救机制会把按住的 Cmd 视为带修饰键的 Enter，并对到达时表现为纯 Enter 的按键插入换行。通过 SSH 时，Cmd 修饰键永远不会到达，所以这个组合键看起来就像纯 Enter，会直接发送。

草稿非空时，输入框页脚会显示可用的换行组合键。通过 SSH 时它优先显示 `Alt+Enter`。你也可以输入 `\` 再按 Enter，或者输入 `/ml`。不要指望在远程会话中 Cmd+Enter 能插入换行。

### 鼠标滚动失效

如果 Crok 不再收到鼠标输入，请在终端中重新启用鼠标上报：

- **Apple Terminal**：**视图 → 允许鼠标报告**（`Cmd+R`）。
- **iTerm2**：**Settings → Profiles → Terminal → Enable mouse reporting**。

### 语音听写什么也没录到

在大约 10 秒内没有转录结果后，Crok 会停止采集，并显示**“No speech was detected. Voice stopped.”**以及修复麦克风的步骤。在 macOS 上，被拒绝的麦克风授权看起来可能与静音没有区别，因为权限属于托管 Crok 的终端。请打开**系统设置 → 隐私与安全性 → 麦克风**，启用该终端，然后重启它。如果访问权限本来就已开启，请在**系统设置 → 声音 → 输入**下检查输入设备和音量，然后重试。

运行 `crok doctor`，或者在语音模式开启时运行 `/doctor`。**Voice** 部分会显示 Crok 将要使用的麦克风。如果没有可用的输入设备，Doctor 会显示 `voice.no-input-device` 和后续步骤。当 macOS 提供的是静音时，Doctor 无法被动地检测到被拒绝的 macOS 麦克风访问。

在 macOS 上，每次听写都会使用一个短生命周期的采集辅助进程，这样在采集结束时音频栈的内存就会被释放。如果问题可能出在辅助进程本身，请设置 `CROK_VOICE_CAPTURE=inprocess`，改用进程内的后备方案来对比。

### 使用 GNU screen 的 Byobu

基于 GNU screen 的 Byobu 只有有限的支持。`/doctor` 会报告 `terminal.byobu-screen`，并说明如何切换到 Byobu 的 tmux 后端。

### 阿拉伯语和波斯语（RTL）文本

许多终端本身就会重排从右到左的文本（基于 VTE 的终端、Terminal.app、Konsole、mlterm 等）。因此 Crok Build 默认**不会**重排 RTL。

如果**滚动历史**（或列表内容）中的阿拉伯语或波斯语读起来是反的，请在 `~/.crok/pager.toml`（或项目配置）中启用应用端重排：

```toml
[scrollback.display]
rtl_bidi = true
```

该设置会随外观配置一起重新加载（无需完全重启）。如果文本在默认设置下看起来正确，启用此项后反而出错，请把它关回去——你的终端已经在处理双向文本了。

启用后：

- 会重排滚动历史、列表内容和全屏块查看器中的整行内容（以及与滚动历史保持一致的仪表盘预览和钩子弹窗）。外框、下拉菜单和模态框保持逻辑顺序，以便它们的点击检测保持一致。
- Markdown 表格的列保持不变。
- 搜索高亮、选择/拖动复制、双击选择单词/URL，以及链接点击目标，都会在绘制出来的（视觉）单元格与同一行的逻辑文本之间建立映射，因此屏幕上的高亮会落在正确的字形上，而粘贴到剪贴板的内容仍保持逻辑顺序。
- 基础方向按每个绘制的行来确定。以英文开头的软换行续行，可能与段落首行采用不同的基础方向。

这并不是完整的镜像 RTL 界面。

---

## 仍然没解决？

运行 `/feedback` 来报告问题。
