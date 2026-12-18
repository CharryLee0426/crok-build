# 项目规则（AGENTS.md）

项目规则让你可以按项目或目录配置 Crok。在仓库中放置一个 AGENTS.md 文件，你就可以设定编码约定、构建说明、风格指南，以及 Crok 在该代码库中工作时应遵循的任何其他指示。启动时加载需要文件夹信任（`--trust` 或交互式授权）。

---

## 什么是项目规则？

项目规则是 Crok 会读取并加入其上下文的 Markdown 文件。在该目录树中的每次交互里，Crok 都会遵循其中的内容。

这是让 Crok 了解你项目约定的主要机制，这样你就不必在每个会话中重复说明。

---

## 支持的文件名

Crok 会在每个目录中按以下顺序检查这些文件名：

- `Agents.md`
- `Claude.md`
- `CLAUDE.md`
- `CLAUDE.local.md`
- `AGENT.md`
- `AGENTS.md`

Crok 会加载目录中每一个匹配的文件，所以同时包含 `AGENTS.md` 和 `CLAUDE.md` 的文件夹会把两者都纳入。在不区分大小写的文件系统上，解析到同一个文件的名称（例如 `Agents.md` 和 `AGENTS.md`）会被去重，只计一次。支持 `Claude.md`、`CLAUDE.md` 和 `CLAUDE.local.md` 是为了兼容 Claude Code 的工作流。启用 Claude 兼容（默认）时，Crok 还会扫描你主目录下的 `~/.claude/` 目录中的这些文件名，并在每一层目录检查 `.claude/CLAUDE.md` 和 `.claude/CLAUDE.local.md`——Claude Code 用于项目记忆的位置。启用 Cursor 兼容时，主目录下的 `~/.cursor/` 目录也会以同样方式扫描。

### 规则目录

除了 AGENTS.md 文件，Crok 还会在从仓库根目录到当前工作目录的每一层（`<dir>`）扫描规则目录中的 `*.md` 文件：

| 位置 | 说明 |
|----------|-------|
| `<dir>/.grok/rules/` | 始终扫描 |
| `<dir>/.claude/rules/` | Claude 兼容（可配置） |
| `<dir>/.cursor/rules/` | Cursor 兼容（可配置） |

无论从哪里启动，Crok 还会扫描主目录级的规则。这些根目录本身已经专属于某个厂商，所以规则直接放在 `rules/` 下：

| 位置 | 说明 |
|----------|-------|
| `$CROK_HOME/rules/`（默认 `~/.crok/rules/`） | 始终扫描；适用于所有项目 |
| `~/.claude/rules/` | 由 `compat.claude.rules` 控制 |
| `~/.cursor/rules/` | 由 `compat.cursor.rules` 控制 |
| `[paths] extra_rule_dirs` 的每一项 | 你在 `config.toml` 中列出的任何绝对目录；`~` 会被展开 |

主目录规则先按表中的顺序加载，然后是从仓库根目录到当前目录的项目文件。每个规则目录内的文件按字母顺序排列。要从不在内置位置的目录加载规则，请把它列在 `[paths]` 下：

```toml
[paths]
extra_rule_dirs = ["~/team-rules", "/opt/company/grok-rules"]
```

所列目录下直接存在的每个 `*.md` 都会作为规则加载（不扫描子目录），在每个项目中都生效，并且不受文件夹信任、仓库的 `.gitignore` 或兼容性设置影响；模型会把它们当作用户规则接收，`crok inspect` 会把它们列为 `global`。条目必须是绝对路径或以 `~/` 开头；相对路径或不存在的条目不会加载任何内容。`/import-claude` 会把你已有的 `~/.claude/rules/` 写到这里，这样在关闭 Claude 兼容扫描之后它仍会继续加载。厂商的 `rules` 设置同时独立控制主目录规则和项目规则，不受对应的 `agents` 设置影响。Claude 的 `agents` 设置控制 `~/.claude/` 下的具名文件和项目的 `<dir>/.claude/CLAUDE*.md`；`Claude.md`、`CLAUDE.md` 和 `CLAUDE.local.md` 这类通用的顶层名称仍然会被识别。见[配置](05-configuration.md#harness-compatibility)。

---

## 发现机制如何工作

Crok 按以下顺序扫描项目规则：

1. **主目录规则**：`$CROK_HOME`，然后是已启用的 `~/.claude/` 和 `~/.cursor/` 来源，再然后是 `[paths] extra_rule_dirs`
2. **仓库规则**：如果在 git 仓库内，则是从仓库根目录一直到当前工作目录（含）的每一个目录
3. **仅当前目录**：如果不在 git 仓库内，则只有当前工作目录

### 示例

假设项目结构如下：

```
~/projects/my-app/
  AGENTS.md              # "Use TypeScript. Follow ESLint rules."
  src/
    AGENTS.md            # "Prefer functional components."
    components/
      AGENTS.md          # "Use CSS modules for styling."
```

当 Crok 在 `~/projects/my-app/src/components/` 中运行时，它会加载这三个文件。指示是累加的，所以 Crok 会看到所有这些指示。

### 更深层的文件优先

Crok 按从仓库根目录到当前工作目录的顺序排列这些文件，所以更深层目录中的文件出现在它上下文的更靠后位置，并且在指示冲突时优先。在上面的例子中，如果根目录写的是“Use styled-components”，而 `components/AGENTS.md` 写的是“Use CSS modules”，那么 CSS modules 的指示获胜，因为它出现得更靠后。

### 自动加载行为

- Crok 会在会话启动时自动加载从仓库根目录到当前工作目录的文件。
- 当 Crok 读取、列出或编辑那组初始目录之外的目录中的文件时，它会检测到那里的任何项目指示文件，记下它们的路径，并在适用于当前任务时读取它们。

---

## 项目规则里该写什么

### 编码约定

```markdown
# Coding Standards

- Use TypeScript for all new code
- Prefer functional components with hooks over class components
- Use `const` by default; only use `let` when reassignment is needed
- Maximum line length: 100 characters
```

### 构建与测试说明

```markdown
# Build & Test

- Run `npm test` before committing
- Use `npm run lint` to check code style
- Build with `npm run build` -- ensure no TypeScript errors
- Integration tests: `npm run test:e2e` (requires Docker)
```

### 风格指南

```markdown
# Style Guide

- Follow the Airbnb JavaScript Style Guide
- Use 2-space indentation
- Always use trailing commas in multi-line arrays/objects
- Prefer template literals over string concatenation
```

### PR 与提交要求

```markdown
# Version Control

- Write commit messages in conventional commits format
- Prefix branch names with `feature/`, `fix/`, or `chore/`
- All PRs require at least one approval before merge
- Squash-merge feature branches
```

### 架构说明

```markdown
# Architecture

- API routes go in `src/routes/` with one file per resource
- Business logic goes in `src/services/`
- Database queries go in `src/repositories/`
- Never import from `src/routes/` in `src/services/`
```

---

## 把规则限定到子目录

AGENTS.md 文件的作用范围是以其所在文件夹为根的整个目录树。你可以借此为代码库的不同部分提供不同的指示：

```
my-monorepo/
  AGENTS.md                    # Monorepo-wide rules
  packages/
    frontend/
      AGENTS.md                # "Use React. Prefer CSS modules."
    backend/
      AGENTS.md                # "Use Express. Follow REST conventions."
    shared/
      AGENTS.md                # "No framework-specific code in this package."
```

---

## 会话规则参数

如果想只为单个会话添加规则而不编辑文件，请传入 `--rules`（别名 `--append-system-prompt`）：

```bash
crok --rules "Always use TypeScript. Prefer functional components."
```

Crok 会把这段文字追加到会话的系统提示词中。适合用于针对某个会话的自定义。

要完全替换系统提示词，请传入 `--system-prompt-override`（别名 `--system-prompt`）。Crok 会原样使用该文本，并跳过默认的系统提示词和 `--rules`。（相比之下，用 `--rules` 传入的文本会被包在 `<human_rules>` 块中，追加到默认提示词之后。）

---

## 文件大小

Crok 会完整加载每个项目指示文件；没有字符数上限，也不会截断。即便如此，还是请保持指示简洁、重点突出。简短而具体的规则比冗长的规则更容易让 Crok 遵循，而且你加载的每个文件都会占用上下文。

---

## Gitignore 过滤

被 `.gitignore` 忽略的文件在发现过程中会被跳过。要让个人覆盖设置不进入共享仓库，请用 gitignore 忽略一个被识别的文件名，例如 `CLAUDE.local.md`：

```gitignore
# .gitignore
CLAUDE.local.md
```

作为顶层指示文件，Crok 只会发现[支持的文件名](#supported-file-names)下列出的那些被识别的文件名——而不是 `AGENTS.local.md` 或 `notes.md` 这样的自定义名称。（在 `.grok/rules/` 这样的规则目录内，每个 `*.md` 文件无论名称如何都会被加载。）

---

## .grok/ 项目目录

除了 AGENTS.md 文件，项目根目录下的 `.grok/` 目录还可以包含其他项目级配置：

| 路径 | 用途 |
|------|---------|
| `.grok/config.toml` | 项目级的 MCP 服务器、插件和权限规则（其他设置只从 `~/.crok/config.toml` 加载） |
| `.grok/skills/` | 项目级的技能定义 |
| `.grok/plugins/` | 项目级的插件 |
| `.grok/agents/` | 项目级的智能体定义 |
| `.grok/hooks/` | 项目级的生命周期钩子 |
| `.grok/lsp.json` | LSP 服务器配置 |

这些都是可选的。各项的详情见相应的指南。

---

## 查看已加载的规则

使用 `crok inspect` 可以查看所有已加载的项目指示：

```bash
crok inspect
```

它会显示发现的每个项目指示文件，以及其路径和大致的 token 数。用它来确认 Crok 读取了你的规则。

---

## 最佳实践

1. **从根目录开始。**把最重要的、适用于整个项目的规则放在仓库根目录的 AGENTS.md 中。

2. **要具体。**“Use TypeScript”比“Use modern JavaScript”好。“Run `cargo fmt` before committing”比“Format your code”好。

3. **保持简短。**简洁的指示比冗长的更有可能被遵循。

4. **大型仓库使用子目录作用域。**monorepo 的不同部分可能有不同的约定。使用各目录自己的 AGENTS.md 来合理地限定规则范围。

5. **对规则做版本控制。**把 AGENTS.md 提交到仓库，让整个团队受益。用户专属的覆盖设置应放在 `~/.crok/`（全局规则）中。

6. **不要重复文档。**AGENTS.md 应该包含可执行的指示，而不是你项目 README 的副本。需要时链接到外部文档。

7. **定期回顾。**随着项目演进，更新你的规则以匹配当前的约定。
