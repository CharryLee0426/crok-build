# crok clone

`crok clone` 会把一个 Git 仓库拉取到 Grove 内容存储中，并挂载一个投影的工作树（macOS 上用 NFS，Linux 上用 FUSE）。每次调用时，依次读取本进程中的 `CROK_CLONE` / `GROVE_CLONE`，然后是 crok 的全部启用开关（`CROK_GROVE` 或 `~/.crok/config.toml` 中的 `[cli] grove`），最后是 `[clone] enabled`，它们共同授权 Clone IPC。

这**不会**为会话 / `-w` 工作树启用 Grove。它们使用另一套开关（`CROK_WORKTREE_TYPE` 以及 `~/.crok/config.toml` 中的 `[cli] grove_worktree`；见[配置参考](26-config-reference.md)）。`CROK_WORKTREE_TYPE` 和 `[cli] grove_worktree` **不会**启用 `crok clone`。`CROK_CLONE` / `GROVE_CLONE` / `[clone] enabled` 也**不会**启用会话 / `-w` 的 Grove。

要在不改动各个具体开关的情况下同时打开**这两个**功能：

```bash
export CROK_GROVE=1
# or in ~/.crok/config.toml:
# [cli]
# grove = true
```

具体的开关仍然优先：`CROK_WORKTREE_TYPE=copy` 让会话工作树继续使用复制，而 clone 可以保持开启；`CROK_CLONE=0` 让 `crok clone` 保持关闭，而工作树可以保持开启。

```bash
crok clone <url> [dir] [--branch NAME] [--full-history]
```

## 历史

**默认是对所选分支做深度为 1 的引导**（`blob:none` + `--depth=1`）。只有该分支会作为远程跟踪引用公布。

当你需要完整的提交历史、标签，或在克隆时拿到每一个远程分支（此前的默认行为）时，请使用 `--full-history`。

在深度为 1 的克隆之后，下面这些命令只会加深**所选分支**：

```bash
git fetch --deepen=N origin
git fetch --unshallow origin
```

获取另一个分支需要显式的、限定深度的 refspec。普通的 `git fetch origin` 或 `git fetch origin other` 不会通过默认 refspec 拉取该分支的完整历史：

```bash
git fetch --depth=1 origin refs/heads/NAME:refs/remotes/origin/NAME
```

`clone_shallow` RPC。如果客户端拒绝，请重启或更新守护进程（或传入 `--full-history`）：

```bash
```

在 macOS 上你还可以安装一个 KeepAlive 代理：

```bash
```

## 身份验证

两者是各自独立的世界：

| 世界 | 涵盖 | 命令 | 存储 |
|-------|--------|----------|-------|
| Crok | 模型和 API | `crok login`、`crok logout` | `~/.crok/provider-auth/` |

`crok clone` 从不读取 Crok 的模型凭据来访问 Git。登录 Crok 并不会让守护进程获得访问远程仓库的凭据，`[clone] enabled = true` 同样不会：这个标志是一个**产品开关**，决定 `crok clone` 是否运行，而不是对 GitHub 的授权。

当 Grove 把一次失败归类为凭据问题时，clone 会输出该类别以及负责处理它的命令，但不包含远程 URL：

```
Grove Git credentials rejected (unavailable).
Check `grove status` then `grove reload-credentials`.
```

| 类别 | 含义 | 下一步 |
|-------|---------|-----------|
| `unavailable` | 守护进程没有可用的凭据，或远程仓库拒绝了它 | `grove status` 会指出当前使用的提供方；修复该来源，然后 `grove reload-credentials` |
| `expired-static` | 令牌已过期，且此部署不会刷新令牌 | 开始一个新会话，或启用 `GROVE_TOKEN_ROTATION=expected` |
| `carrier-stale` | 守护进程等待了载体重写，但仍持有被拒绝的令牌 | 等待重写，或 `grove reload-credentials` |
| `other` | 凭据提供方因其他原因失败 | `grove status`，然后 `grove reload-credentials` |

只有 `expired-static` 和 `carrier-stale` 会在消息中添加各自的一行。`unavailable` 的建议取决于守护进程持有哪个提供方，而

有一种凭据拒绝仍不做分类：当令牌看不到某个私有仓库时，GitHub 的回应就好像该仓库不存在一样。这与公开 URL 中的拼写错误无法区分，所以 clone 把它报告为仓库缺失，而不是去猜测凭据问题。

即使没有挂载，`grove status` 也会输出守护进程级别的身份验证块：

```
  auth: mode=auto live=git-delegate health=ok last=- reload=supported
        hint=credentials look healthy
```

`mode` 是配置的 `auth_mode`；`live` 是守护进程实际持有的提供方。`mode` 和 `live` 可能不一致——这正是 `grove reload-credentials` 要解决的情形。例如在 `auth_mode = auto` 下，一个在令牌文件写入之前启动的守护进程会一直停留在 `git-delegate`，直到重建 cell。

```bash
grove reload-credentials
# grove: credentials reloaded → token-file
```

重新加载会根据环境变量和磁盘重建 cell，并输出它最终采用的提供方；它不会输出任何密钥。它无法创建登录：在 `auto` 或 `git` 且没有载体令牌时，请先配置 `git credential` 或 `gh auth`，再重新加载。

`auth.degraded`、`auth.unavailable`、`auth.daemon-down` 或 `auth.old-daemon`。

## 守护进程

`crok` 不会关闭守护进程或它的挂载），并等待套接字。

`grove` 二进制文件会先从 `PATH` 中解析，再从 `crok` 可执行文件所在的目录中解析（例如与 `crok` 并排的 `~/.crok/bin/grove`）。没有单独的安装位置。macOS 没有 grove 的 PATH 软件包；请从 monorepo 构建它：

```bash
cargo build -p grove --release
```

在 Linux 上，clone 在启动守护进程之前需要一个可用的 FUSE：`/dev/fuse` 必须存在，并且要么当前用户可以打开它，要么有一个 setuid 的 `fusermount3` / `fusermount`
的错误以及安装命令，而不是卡住。当守护进程已在运行时会跳过这项检查，因为该守护进程可能持有本进程所没有的权限。

在 Windows 上，clone 通过 ProjFS（Windows Projected File System）挂载，
是否已启用。诸如 `target` 和 `node_modules` 之类的构建输出目录会作为 NTFS junction 被重定向到投影树之外（`[redirects] windows_junction`，默认开启）。
