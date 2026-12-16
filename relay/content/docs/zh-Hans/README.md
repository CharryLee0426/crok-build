# Crok Build 用户指南

了解如何安装、配置和扩展 Crok Build——一款基于终端的 AI 编码助手。

---

## 第 1 层：必读的用户文档

从这里开始。这些指南涵盖你第一天需要了解的内容。

| # | 文档 | 说明 |
|---|----------|-------------|
| 1 | [入门](01-getting-started.md) | 安装、首次启动、身份验证、基本交互和关键概念 |
| 2 | [身份验证](02-authentication.md) | OpenAI Codex、OpenRouter、Claude API、DeepSeek、Meta Model API 和 GLM Coding Plan |
| 3 | [键盘快捷键](03-keyboard-shortcuts.md) | TUI 中每个按键绑定和鼠标操作的参考 |
| 4 | [斜杠命令](04-slash-commands.md) | 每一个 `/` 命令，包括目标、深度研究和工作流运行管理 |
| 5 | [配置](05-configuration.md) | `config.toml`、`pager.toml`、环境变量和文件位置 |

---

## 第 2 层：核心功能文档

自定义并扩展 Crok Build。

| # | 文档 | 说明 |
|---|----------|-------------|
| 6 | [主题与外观](06-theming.md) | 主题、`/theme` 命令、`pager.toml` 和颜色支持检测 |
| 7 | [MCP 服务器](07-mcp-servers.md) | 通过 Model Context Protocol 集成外部工具 |
| 8 | [技能](08-skills.md) | SKILL.md 格式的可复用提示词包 |
| 9 | [插件](09-plugins.md) | 打包并分享技能、命令、智能体、钩子和 MCP 服务器；从市场安装、编写和管理市场（组织管控） |
| 10 | [钩子](10-hooks.md) | 用于工具使用前后事件的生命周期脚本和 HTTP 回调 |
| 11 | [自定义模型](11-custom-models.md) | 自带密钥、Ollama 和兼容 OpenAI 的端点 |
| 12 | [项目规则 (AGENTS.md)](12-project-rules.md) | 各目录的 AGENTS.md 指令及其优先级 |
| 13 | [记忆](13-memory.md) | 通过 `/flush`、`/dream` 和混合搜索实现跨会话的知识持久化 |

---

## 第 3 层：高级用法文档

自动化、脚本化 Crok Build，并将其与其他系统集成。

| # | 文档 | 说明 |
|---|----------|-------------|
| 14 | [无头模式与脚本化](14-headless-mode.md) | `crok -p`、输出格式、CI/CD 集成和管道 |
| 15 | [智能体模式与 IDE 集成](15-agent-mode.md) | ACP stdio 传输、WebSocket 中继和 SDK 集成 |
| 16 | [子智能体与角色](16-subagents.md) | 并行子会话、智能体类型、角色和能力模式 |
| 17 | [会话管理](17-sessions.md) | 保存、加载、恢复、回退、压缩，以及会话持久化格式 |
| 18 | [沙盒模式](18-sandbox.md) | 操作系统级的文件系统和网络隔离配置 |
| 19 | [计划模式](19-plan-mode.md) | 结构化规划、计划文件编辑，以及编码前的批准 |
| 20 | [后台任务与监控](20-background-tasks.md) | `background: true`、`/loop`、`monitor`，以及用 `Ctrl+B` 转入后台 |
| 21 | [终端支持与故障排查](21-terminal-support.md) | tmux、SSH、truecolor、剪贴板和 OSC 52 |
| 22 | [权限与安全](22-permissions-and-safety.md) | 模式（始终批准、自动、询问）、规则、匹配、钩子和示例 |
| 23 | [智能体仪表盘](23-dashboard.md) | 本地会话和分支的集中概览 |
| 24 | [用量监控（外部 OpenTelemetry）](24-monitoring-usage.md) | 客户侧 OTEL 导出 |
| 25 | [状态栏](25-status-line.md) | 底部状态行：内置分段、命令脚本和 stdin JSON 约定 |
| 26 | [配置参考](26-config-reference.md) | `config.toml`、`managed_config.toml` 和 `requirements.toml` 的字段列表 |
| 27 | [智能体追踪浏览器](27-agent-traces.md) | 在终端或离线 HTML 报告中查看智能体事件、工具、用量和上下文 |
| 27b | [crok clone](27-grok-clone.md) | 深度为 1 的 Grove 克隆、`--full-history`，以及安全的加深/切换命令 |
| 28 | [浏览器与电脑使用](28-browser-and-computer-use.md) | 让 Crok 在网页中工作并使用鼠标和键盘，支持任何模型提供商 |
| 29 | [手机使用](29-phone-use.md) | 让 Crok 使用你的 iPhone（通过 iPhone Mirroring）或 Android 手机（通过 adb），支持任何模型提供商 |
| 30 | [远程控制](30-remote-control.md) | 通过 Crok 手机应用或网页跟踪并操控这台电脑上的会话 |
