# 技能

技能是可复用的提示词包，用针对特定任务的指令来扩展 Crok。它们让你把可重复的流程一次性记录下来，而不必每次会话都重新解释。启动时的发现过程会跳过不受信任文件夹中的项目技能和命令。

---

## 什么是技能？

技能是包含一个 `SKILL.md` 文件的目录。它的 Markdown 正文告诉 Crok 如何处理某一类任务：分步指令、约定和工具使用模式。

对于某个可重复的流程，如果它对 AGENTS.md 来说过于具体，但又长到不想每次重新输入，就用技能。只有当技能适用于你当前的任务时，Crok 才会激活它。

---

## 技能位置

Crok 按优先级顺序从以下目录发现技能：

| 位置 | 范围 | 优先级 | 说明 |
|----------|-------|----------|-------|
| `./.grok/skills/`、`./.grok/commands/` | 本地（CWD） | 最高 | 当前目录的技能 / 旧版命令 Markdown |
| `<repo_root>/.grok/skills/`、`…/commands/` | 仓库 | 中 | 在整个仓库中共享 |
| `~/.crok/skills/`、`~/.crok/commands/` | 用户 | 最低 | 适用于所有项目的个人技能 |
| `~/.claude/skills/`、`~/.claude/commands/` | 用户 | 最低 | Claude Code 兼容（可配置） |
| `./.claude/skills/`、`./.claude/commands/` | 本地 / 仓库 | 高 | 项目的 Claude 技能和旧版自定义斜杠命令 |
| `~/.cursor/skills/` | 用户 | 最低 | Cursor 兼容（可配置） |
| `./.cursor/skills/` | 本地 / 仓库 | 高 | 项目的 Cursor 技能（启用 cursor 兼容技能时） |

Crok 按名称对技能去重——优先级更高的位置会覆盖较低的位置。Crok 还会在每一层扫描 `.agents/skills/`（以及 `commands/`）（与 `.grok/` 并列），并遍历工作目录与仓库根目录之间的每一个目录。

`commands/` 目录下的扁平 `*.md` 文件会成为用户可调用的斜杠命令（文件名主干 = 命令名），与 Claude Code 旧版自定义命令的布局一致。

技能和命令的发现**不**使用 `.gitignore`。已知技能根目录（`.grok/`、`.agents/`、`.claude/`、`.cursor/`）下的路径只要存在于磁盘上就一定会加载——团队经常把 `.claude/**` 当作仅限本地的配置而忽略，却仍期望 `/frontend` 这类项目命令能正常工作。要隐藏某个技能，请在配置中使用 `[skills] ignore`（而不是仓库的忽略规则）。

Crok 默认会扫描 Claude 和 Cursor 的技能目录。要停止扫描某个厂商，请在 `~/.crok/config.toml` 的 `[compat.cursor]` 或 `[compat.claude]` 下把它的 `skills` 单元设为 `false`，或把 `CROK_CURSOR_SKILLS_ENABLED` 或 `CROK_CLAUDE_SKILLS_ENABLED` 环境变量设为 `false`。详情参见[配置](05-configuration.md#harness-compatibility)。无论这些设置如何，Crok 始终会过滤掉已知的由厂商随附的默认技能（例如 Cursor 的 `shell`、`canvas` 和 `statusline`）。

### 额外的技能目录

通过 `~/.crok/config.toml` 中的 `[skills]` 添加目录、排除路径或禁用单个技能：

```toml
[skills]
paths = ["~/my-team-skills"]          # Additional directories to scan
ignore = ["~/my-team-skills/wip"]     # Paths to exclude (hidden entirely)
disabled = ["wip-skill"]              # Skill names to keep listed but inactive
```

`paths` 中的每一项是一个 `SKILL.md` 文件，或是 Crok 递归遍历的目录。`ignore` 会完全隐藏技能；`disabled` 会让技能留在列表中，但把它排除在系统提示词和调用之外。`paths` 和 `ignore` 接受文件系统路径并支持 `~` 展开；`disabled` 接受技能名称。

`[paths] extra_skill_dirs` 由 `/import-claude` 写入。它不会注入技能。请把额外的目录放进 `[skills] paths`。

---

## 创建技能

### 目录结构

每个技能放在自己的目录中，带一个 `SKILL.md` 文件：

```
~/.crok/skills/
  commit/
    SKILL.md
  review-pr/
    SKILL.md
  deploy/
    SKILL.md
```

### SKILL.md 格式

技能文件由 YAML 前置元数据加 Markdown 指令组成：

```markdown
---
name: commit
description: Create well-formatted git commits following conventional commit standards. Use when the user wants to commit changes or asks for /commit.
---

# Git Commit Skill

Review staged changes and create a commit with a clear, conventional message.

## Steps

1. Run `git diff --staged` to see changes
2. Summarize what changed and why
3. Create commit message following conventional commits format
4. Run `git commit -m "..."` with the message
```

### 核心前置元数据字段

| 字段 | 说明 |
|-------|-------------|
| `name` | 技能标识符。使用小写字母、数字和连字符，最多 64 个字符。Crok 会把空格和下划线规范化为连字符。如果省略 `name`，Crok 会使用技能的目录名。 |
| `description` | 技能做什么，以及何时使用。Crok 读取它来决定是否调用该技能。如果省略，Crok 会使用正文的第一段。 |

请写一个具体的 `description`。它决定了 Crok 何时自动调用该技能。写明触发短语和使用场景。

### 可选前置元数据字段

由多个单词组成的前置元数据键使用 kebab-case（像 `model` 这样的单词键按原样书写）。

| 字段 | 说明 |
|-------|-------------|
| `when-to-use` | 自动调用的触发短语，与 `description` 分开存放。 |
| `allowed-tools` | 技能使用的工具，可以是 YAML 列表，或用逗号或空格分隔的字符串。 |
| `argument-hint` | 在斜杠命令自动补全中显示的提示文字（例如 `commit message`）。 |
| `user-invocable` | 你是否可以把该技能作为斜杠命令运行。默认为 `true`；设为 `false` 可在斜杠命令中隐藏它。（要阻止模型调用某个技能，请改设 `disable-model-invocation`。） |
| `disable-model-invocation` | 为 `true` 时，只有你的斜杠命令才会运行该技能——模型无法自动调用它。默认为 `false`。 |
| `model` | 运行该技能时使用的模型覆盖。 |
| `effort` | 推理强度覆盖。 |
| `license` | 许可证标识符（例如 `Apache-2.0`）。 |
| `compatibility` | 环境要求（例如 `Requires git, docker, jq`）。 |
| `metadata` | 任意字符串键值对。Crok 会提升 `metadata.author` 和 `metadata.short-description` 用于显示。 |

---

## 用 /create-skill 创建技能

`/create-skill` 命令会带着你交互式地构建新技能。Crok 询问你想要什么、起草文件，并把它们写入磁盘。

### 工作方式

运行 `/create-skill` 时，Crok 会：

1. **收集需求。** Crok 会询问技能名称、保存范围，以及你想记录的工作流的描述。名称请使用小写字母、数字和连字符（2–64 个字符，以字母或数字开头和结尾）。

2. **起草描述。** Crok 会写一个 `description`，说明该技能做什么、触发它的短语，以及斜杠命令名称。你在继续之前批准或编辑这份草稿。

3. **创建技能目录。** Crok 会创建 `<scope>/.grok/skills/<name>/` 目录；如果技能需要，还会创建 `scripts/` 或 `references/` 子目录。

4. **写入 SKILL.md。** Crok 会写入前置元数据（`name` 和 `description`）以及由指令组成的 Markdown 正文，还有所有配套文件。

5. **验证并确认。** Crok 会把文件读回来，确认写入正确，并告诉你如何运行该技能。

### 选择范围

Crok 会询问把技能保存到哪里：

- **项目**（`<repo_root>/.grok/skills/<name>/`）——只在这个仓库中可用，并可通过版本控制与队友共享。在 git 仓库内，Crok 推荐这个范围。
- **用户**（`~/.crok/skills/<name>/`）——在你所有项目中都可用。

要把技能分发给整个团队或组织，请把它打包进插件并通过市场发布。参见[创建你自己的市场](09-plugins.md#create-your-own-marketplace)和[在整个组织中分发](09-plugins.md#distribute-across-an-organization)。

新技能会在几秒钟内出现在斜杠菜单中，因为 Crok 会在磁盘文件变化时重新加载技能。

---

## 使用技能

### 按名称运行技能

每个技能都是一个以技能名命名的斜杠命令。输入它的名称即可运行：

```
/commit              # Runs the "commit" skill
/review-pr           # Runs the "review-pr" skill
```

运行技能会把它的指令加载到对话中，并指示模型遵循它们。要传入参数，请把参数输入在名称之后：

```
/commit fix the build
```

要浏览你的技能，请输入 `/` 打开斜杠命令菜单。Crok 会列出所有内置命令和技能，并随着你的输入进行过滤。如果想从命令行列出技能，请运行 `crok inspect`（参见[查看技能详情](#viewing-skill-details)）。

### 限定名称

当某个技能的名称与另一个技能或内置命令冲突时，Crok 会让**两者**都可调用。内置命令保留裸名称（`/compact`、`/model` 等）。技能则以带范围前缀的限定名称公布——`local:`、`repo:`、`user:` 或插件名：

```
/local:commit        # The "commit" skill from ./.grok/skills/
/user:commit         # The "commit" skill from ~/.crok/skills/
/acme:login          # A plugin skill named "login" (built-in /login is unchanged)
```

在斜杠菜单中输入 `/compact` 会显示两行，右对齐的 **built-in** 或 **skill · plugin-name** 徽标可让你区分它们。如果你想让技能占用裸的 `/name`，请重命名该技能（或它的目录）。

`crok inspect` 会用 `[collides with /login → /acme:login]` 标记发生冲突的技能。

### 自动调用

当 Crok 识别出相关任务时，它可以自行调用技能。Crok 会把你的提示词与技能的 `description` 和 `when-to-use` 字段进行匹配，因此请把两者都写成对触发情境的描述。

例如，如果某个技能的描述写着“Use when the user wants to commit changes”，那么说“commit my changes”就可能自动触发该技能。要求必须显式使用斜杠命令、阻止自动调用，请在前置元数据中设置 `disable-model-invocation: true`。

---

## 查看技能详情

运行 `crok inspect`，查看 Crok 发现的每个技能以及你配置的其余部分：

```bash
crok inspect          # Human-readable summary
crok inspect --json   # Machine-readable report
```

在人类可读的输出中，“Skills”部分会列出每个技能的名称及其来源——`project`、`user`、`bundled`、`config`（`[skills].paths` 条目）、`server`（在受管工作区中从技能库同步的技能）或 `plugin: <name>`。通过 `[skills].disabled` 禁用的技能，或来自已禁用厂商入口的技能，Crok 会用 `[disabled]` 标记。

该报告对待你的 `[skills]` 配置的方式与实时会话相同：`paths` 中的技能会被列出，位于某个 `ignore` 前缀下的技能会被隐藏，`disabled` 中点名的技能仍会列出，但标记为 `[disabled]`。

`--json` 报告包含每个技能的完整详情：它的 `name`、`description`、`source`（带 SKILL.md 文件的路径）和 `userInvocable` 标志。其裸斜杠名称存在争用的技能——与内置命令或另一个技能冲突——还会包含 `collidesWith`（被争用的名称）和 `invocableAs`（应输入的限定命令）。

---

## 内置技能与插件技能

Crok 把平台技能与你的个人技能分开分发。内置技能缓存在 `~/.crok/bundled/skills/` 下；Crok 从不把它们写入 `~/.crok/skills/`。同名的本地、仓库或用户技能会覆盖内置的副本。`crok inspect` 按每个定义的实际来源给它打标签。（同名的插件技能不会覆盖原生技能；它仍可通过限定的 `plugin:name` 形式使用。）

技能也可以来自插件。安装包含技能的插件时，它们会与你的用户技能和项目技能一起出现。`crok inspect` 会用 `plugin: <name>` 标出每个由插件提供的技能的来源。

有关安装提供技能的插件的更多信息，请参见[插件指南](09-plugins.md)。

---

## 最佳实践

1. **写具体的描述。** 描述驱动自动调用。“Create git commits”太模糊；“Create well-formatted git commits following conventional commit standards. Use when the user wants to commit changes or asks for /commit.”效果更好。

2. **包含具体的步骤。** 当技能给 Crok 一个清晰、有序的流程可以遵循时，效果最好。

3. **按名称引用工具。** 当技能依赖特定工具（例如 `run_terminal_cmd` 或 `search_replace`）时，请写出它们的名称，让模型知道该用什么。

4. **保持技能专注。** 每个工作流写一个技能。一个“deploy”技能和一个“rollback”技能，比单独一个“deploy-and-rollback”技能效果更好。

5. **对项目技能做版本控制。** 把 `.grok/skills/` 提交到你的仓库，让整个团队受益。`~/.crok/skills/` 中的用户技能保持个人所有，不共享。

6. **通过运行来测试。** 调用 `/name` 并确认技能可用，再去依赖自动调用。

7. **让正文保持在文件读取上限之内。** Crok 最多内联技能正文的前 25,000 个令牌（与 `read_file` 的上限相同）。请把较长的参考资料放进同级文件，并告诉 Crok 带偏移量和限制去读取它们。
