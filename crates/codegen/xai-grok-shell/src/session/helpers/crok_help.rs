//! Built-in Crok Build TUI help reference and on-demand user-guide loader for `/btw`.
//!
//! `/btw` runs as a one-shot, tool-free side call so it cannot call `read_file` on
//! `~/.crok/docs/user-guide/`. When a side question asks about Crok TUI commands,
//! shortcuts, configuration, providers, or features, this helper attaches a compact
//! quick reference plus the best-matching excerpt(s) from `<grok_home>/docs/user-guide/`
//! directly on the `/btw` user turn (after the parent prompt-cache prefix).

use std::path::Path;

/// Maximum total bytes of on-disk user-guide excerpts attached to a `/btw` side question.
const MAX_GUIDE_EXCERPT_BYTES: usize = 14_000;
/// Maximum number of user-guide files attached to a single `/btw` side question.
const MAX_ATTACHED_GUIDES: usize = 2;

/// Compact, accurate quick reference of Crok Build TUI commands, shortcuts, CLI, and guides.
pub const CROK_TUI_QUICK_REFERENCE: &str = "\
# Crok Build TUI Quick Reference

Crok Build (`crok`) is a terminal-based AI coding assistant (personal fork of Grok Build) with a companion macOS app (Crok Desktop), phone apps (iOS/Android), and web remote control. State and config live in `~/.crok/` (project overrides in `.grok/`, `AGENTS.md`, `CLAUDE.md`).

## Help & Discovery
- `/help` or `Ctrl+P` (`?` in scrollback): Searchable command palette for commands, shortcuts, and guides.
- `Ctrl+.` (`Ctrl+X` fallback): Full interactive keyboard shortcuts cheatsheet.
- `/docs` (aliases `/howto`, `/guides`): Browse all built-in How-to Guides in the TUI, or `/docs <title>` to open one directly (also extracted to `~/.crok/docs/user-guide/`).
- `/tutorial` (aliases `/tour`, `/onboarding`): Short 9-topic interactive walkthrough.
- `/btw <question>`: Ask a one-shot side question (about the task or Crok TUI) without interrupting the running turn; works mid-message too (`Esc` dismisses and saves to scrollback).
- `/doctor`: Diagnose terminal, clipboard, color, keyboard, notification, and sandbox issues (`/doctor fix` for auto-fixes).
- `/release-notes` (alias `/changelog`): View release notes.

## Slash Commands
- **Session & History**: `/new` (`/clear`), `/resume`, `/fork`, `/dashboard` (`/sessions`), `/home`, `/rename <title>|--auto` (`/title`), `/delete`, `/session-info` (`/status`, `/info`), `/recap` (`/summarize`), `/usage` (`/cost`), `/copy [N] [file]`, `/export`, `/transcript` (`/log`), `/trace` (Agent Trace Explorer), `/git-graph` (`/graph`), `/find`, `/jump`, `/history`, `/tasks`, `/queue`, `/cd [path]` (dashboard), `/quit` (`/exit`).
- **Model & Permissions**: `/model <name>` (`/m`), `/effort <level>`, `/context-window <size>`, `/plan [desc]`, `/view-plan`, `/auto` (Auto-review mode), `/always-approve` (skip prompts), `/multiline` (`/ml`), `/voice`, `/edit-prompt`.
- **Context & Memory**: `/compact`, `/context`, `/rewind` (`/undo`), `/memory` (`/mem`), `/remember <note>` (or `# <note>`), `/flush`, `/dream`, `/expand` (minimal mode).
- **Extensions & Automation**: `/skills`, `/mcps`, `/plugins`, `/hooks`, `/marketplace`, `/workflows`, `/workflow <name|runs|pause|resume|stop|save>`, `/goal <objective|status|pause|resume|clear>`, `/deep-research <query>`, `/loop [interval] <prompt>`, `/config-agents` (`/agents`), `/personas`, `/imagine`, `/imagine-video`.
- **Device & Remote Control**: `/browser-use [on|off]`, `/computer-use [on|off]` (macOS), `/phone-use [on|off]`, `/remote [login|logout|on|off|status]`.
- **Display & Settings**: `/settings` (`/config`, `/prefs`), `/theme` (`/t`), `/vim-mode`, `/compact-mode`, `/timestamps`, `/timeline`, `/minimal`, `/fullscreen` (`/full`), `/toggle-mouse-reporting`, `/import-claude`, `/feedback [msg]`, `/good`, `/not-so-well`, `/dont-show-again`.

## Essential Keyboard Shortcuts
- **Focus & Navigation**: `Tab` switch prompt/scrollback; `PageUp`/`PageDown` scroll from prompt; `↑`/`↓` select entry (or recall prompt history on empty prompt); `←`/`→` collapse/expand block; `Enter` open fullscreen viewer; `Shift+←`/`Shift+→` jump turns; `Ctrl+F` fold/unfold all. (With `/vim-mode`: `j`/`k`, `h`/`l`, `g`/`G`, `/` search, `n`/`N`, `y`/`Y` copy.)
- **Control**: `Enter` send (or queue while running; bare `Enter` on empty prompt interjects top queued item); `Shift+Enter` or `Alt+Enter` newline; `Ctrl+C` clear draft or cancel running turn; `Esc Esc` (idle) clear prompt or open rewind; `Ctrl+Z` undo prompt edit; `Ctrl+Q` twice quit (`Ctrl+D` in VS Code terminals).
- **Modes & Panes**: `Shift+Tab` cycle permission/plan mode (Normal → Plan → Auto → Always-approve); `Ctrl+O` toggle Always-approve; `Ctrl+T` todos pane; `Ctrl+G` tasks pane (external editor in minimal mode); `Ctrl+B` demote running command to background; `Ctrl+\\` Agent Dashboard; `Ctrl+N` new session; `Ctrl+R` resume session; `F2` settings; `Ctrl+Space` or `F8` voice dictation.
- **Attachments & Shell**: `@path` or `@path:10-50` attach files (`@!` includes hidden files); `Ctrl+V` / `Cmd+V` paste images; `!cmd` on empty prompt runs shell command inline; `# note` saves memory note.

## CLI, Providers & Upgrade
- **Launch**: `crok`, `crok -c` (continue latest), `crok --resume <id>`, `crok --worktree=<name>`, `crok -p \"...\"` (headless), `crok --minimal` / `--fullscreen`, `crok --yolo`.
- **Providers** (no xAI account login; use Grok models via OpenRouter): `crok login openrouter`, `crok login openai-codex` (ChatGPT subscription), `crok login anthropic` (`claude`), `crok login deepseek`, `crok login meta`, `crok login glm` (z.ai) or `crok login glm-cn` (bigmodel.cn). Env vars: `OPENROUTER_API_KEY`, `ANTHROPIC_API_KEY`, `DEEPSEEK_API_KEY`, `META_API_KEY`, `ZAI_API_KEY`, `ZHIPU_API_KEY`. List models with `crok models`.
- **Maintenance & Tools**: `crok upgrade` (install latest signed GitHub release; `crok update` is disabled), `crok version [--json]`, `crok remote login|logout|status`, `crok trace view <id>`, `crok usage <id>`, `crok inspect`, `crok doctor`, `crok clone <url>`, `crok agent stdio`.

## User Guides (`~/.crok/docs/user-guide/`)
01-getting-started, 02-authentication, 03-keyboard-shortcuts, 04-slash-commands, 05-configuration, 06-theming, 07-mcp-servers, 08-skills, 09-plugins, 10-hooks, 11-custom-models, 12-project-rules, 13-memory, 14-headless-mode, 15-agent-mode, 16-subagents, 17-sessions, 18-sandbox, 19-plan-mode, 20-background-tasks, 21-terminal-support, 22-permissions-and-safety, 23-dashboard, 24-monitoring-usage, 25-status-line, 26-config-reference, 27-agent-traces, 27-grok-clone, 28-browser-and-computer-use, 29-phone-use, 30-remote-control.";

struct GuideTopic {
    filename: &'static str,
    title: &'static str,
    keywords: &'static [&'static str],
}

const GUIDE_TOPICS: &[GuideTopic] = &[
    GuideTopic {
        filename: "01-getting-started.md",
        title: "Getting Started",
        keywords: &[
            "getting started",
            "install",
            "upgrade",
            "first launch",
            "入门",
            "安装",
            "升级",
            "更新",
        ],
    },
    GuideTopic {
        filename: "02-authentication.md",
        title: "Authentication",
        keywords: &[
            "auth",
            "login",
            "provider",
            "openrouter",
            "codex",
            "openai-codex",
            "anthropic",
            "claude",
            "deepseek",
            "glm",
            "meta",
            "api key",
            "登录",
            "认证",
            "密钥",
            "供应商",
        ],
    },
    GuideTopic {
        filename: "03-keyboard-shortcuts.md",
        title: "Keyboard Shortcuts",
        keywords: &[
            "shortcut",
            "keybind",
            "hotkey",
            "ctrl+",
            "shift+",
            "vim",
            "mouse",
            "scrollback",
            "快捷键",
            "按键",
            "键位",
        ],
    },
    GuideTopic {
        filename: "04-slash-commands.md",
        title: "Slash Commands",
        keywords: &[
            "slash command",
            "commands",
            "/help",
            "/btw",
            "/docs",
            "/tutorial",
            "/model",
            "/effort",
            "/rewind",
            "/compact",
            "/fork",
            "/git-graph",
            "/recap",
            "/voice",
            "/minimal",
            "/fullscreen",
            "斜杠命令",
            "命令",
        ],
    },
    GuideTopic {
        filename: "05-configuration.md",
        title: "Configuration",
        keywords: &[
            "config.toml",
            "pager.toml",
            "configuration",
            "settings",
            "ui_language",
            "language",
            "i18n",
            "配置",
            "设置",
            "语言",
        ],
    },
    GuideTopic {
        filename: "06-theming.md",
        title: "Theming and Appearance",
        keywords: &[
            "theme",
            "color",
            "appearance",
            "dark",
            "light",
            "主题",
            "配色",
            "外观",
        ],
    },
    GuideTopic {
        filename: "07-mcp-servers.md",
        title: "MCP Servers",
        keywords: &["mcp", "/mcps", "model context protocol"],
    },
    GuideTopic {
        filename: "08-skills.md",
        title: "Skills",
        keywords: &["skill", "skill.md", "/skills", "技能"],
    },
    GuideTopic {
        filename: "09-plugins.md",
        title: "Plugins and Marketplace",
        keywords: &[
            "plugin",
            "marketplace",
            "/plugins",
            "/marketplace",
            "插件",
            "市场",
        ],
    },
    GuideTopic {
        filename: "10-hooks.md",
        title: "Hooks",
        keywords: &["hook", "/hooks", "钩子"],
    },
    GuideTopic {
        filename: "11-custom-models.md",
        title: "Custom Models",
        keywords: &[
            "custom model",
            "byok",
            "ollama",
            "openai-compatible",
            "endpoint",
            "自定义模型",
        ],
    },
    GuideTopic {
        filename: "12-project-rules.md",
        title: "Project Rules (AGENTS.md)",
        keywords: &["agents.md", "claude.md", "project rule", "规则"],
    },
    GuideTopic {
        filename: "13-memory.md",
        title: "Memory",
        keywords: &["memory", "/memory", "/remember", "/flush", "/dream", "记忆"],
    },
    GuideTopic {
        filename: "14-headless-mode.md",
        title: "Headless Mode and Scripting",
        keywords: &["headless", "-p", "scripting", "ci/cd", "无头", "脚本"],
    },
    GuideTopic {
        filename: "15-agent-mode.md",
        title: "Agent Mode and IDE Integration",
        keywords: &["acp", "stdio", "agent mode", "ide"],
    },
    GuideTopic {
        filename: "16-subagents.md",
        title: "Subagents and Personas",
        keywords: &[
            "subagent",
            "persona",
            "/personas",
            "/config-agents",
            "子代理",
            "角色",
        ],
    },
    GuideTopic {
        filename: "17-sessions.md",
        title: "Session Management",
        keywords: &[
            "session",
            "resume",
            "rewind",
            "worktree",
            "compact",
            "fork",
            "会话",
            "恢复",
            "回滚",
            "工作树",
        ],
    },
    GuideTopic {
        filename: "18-sandbox.md",
        title: "Sandbox Mode",
        keywords: &["sandbox", "沙箱", "隔离"],
    },
    GuideTopic {
        filename: "19-plan-mode.md",
        title: "Plan Mode",
        keywords: &["plan mode", "/plan", "/view-plan", "计划模式"],
    },
    GuideTopic {
        filename: "20-background-tasks.md",
        title: "Background Tasks and Monitoring",
        keywords: &[
            "background",
            "/loop",
            "/tasks",
            "monitor",
            "scheduler",
            "后台任务",
            "定时",
        ],
    },
    GuideTopic {
        filename: "21-terminal-support.md",
        title: "Terminal Support and Troubleshooting",
        keywords: &[
            "tmux",
            "zellij",
            "ssh",
            "clipboard",
            "truecolor",
            "kitty",
            "iterm",
            "ghostty",
            "/doctor",
            "terminal",
            "终端",
            "剪贴板",
        ],
    },
    GuideTopic {
        filename: "22-permissions-and-safety.md",
        title: "Permissions and Safety",
        keywords: &[
            "permission",
            "always-approve",
            "/auto",
            "yolo",
            "allow",
            "deny",
            "权限",
            "安全",
            "审批",
        ],
    },
    GuideTopic {
        filename: "23-dashboard.md",
        title: "Agent Dashboard",
        keywords: &["dashboard", "/dashboard", "仪表盘", "面板"],
    },
    GuideTopic {
        filename: "24-monitoring-usage.md",
        title: "Monitoring Usage (External OpenTelemetry)",
        keywords: &[
            "telemetry",
            "otel",
            "opentelemetry",
            "observability",
            "agento11y",
            "grafana",
            "/usage",
            "用量",
            "费用",
            "可观测",
        ],
    },
    GuideTopic {
        filename: "25-status-line.md",
        title: "Status Line",
        keywords: &["status line", "status_line", "statusline", "状态栏"],
    },
    GuideTopic {
        filename: "26-config-reference.md",
        title: "Configuration Reference",
        keywords: &[
            "config reference",
            "managed_config",
            "requirements.toml",
            "配置参考",
        ],
    },
    GuideTopic {
        filename: "27-agent-traces.md",
        title: "Agent Trace Explorer",
        keywords: &["trace", "/trace", "crok trace", "追踪", "轨迹"],
    },
    GuideTopic {
        filename: "27-grok-clone.md",
        title: "crok clone",
        keywords: &["crok clone", "grove", "full-history"],
    },
    GuideTopic {
        filename: "28-browser-and-computer-use.md",
        title: "Browser and Computer Use",
        keywords: &[
            "browser-use",
            "browser use",
            "computer-use",
            "computer use",
            "浏览器控制",
            "电脑控制",
        ],
    },
    GuideTopic {
        filename: "29-phone-use.md",
        title: "Phone Use",
        keywords: &[
            "phone-use",
            "phone use",
            "iphone mirroring",
            "adb",
            "手机控制",
        ],
    },
    GuideTopic {
        filename: "30-remote-control.md",
        title: "Remote Control",
        keywords: &[
            "remote control",
            "/remote",
            "crok remote",
            "relay",
            "远程控制",
            "手机端",
        ],
    },
];

/// General signals indicating a `/btw` question is asking about Crok Build / TUI usage.
const GENERAL_HELP_SIGNALS: &[&str] = &[
    "crok",
    "grok tui",
    "tui",
    "command palette",
    "how-to guide",
    "user guide",
    "slash command",
    "keyboard shortcut",
    "keybinding",
    "key binding",
    "hotkey",
    "crok desktop",
    "crok upgrade",
    "crok login",
    "crok remote",
    "crok trace",
    "crok doctor",
    "crok inspect",
    "crok usage",
    "crok clone",
    "config.toml",
    "pager.toml",
    "~/.crok",
    "快捷键",
    "斜杠命令",
    "命令面板",
    "使用指南",
    "帮助文档",
    "怎么用",
    "如何使用",
    "怎么配置",
    "怎么设置",
    "如何配置",
    "如何设置",
    "怎么升级",
    "怎么登录",
];

/// Returns true when `question` appears to ask about Crok TUI commands, shortcuts,
/// configuration, guides, or features.
pub fn is_crok_help_question(question: &str) -> bool {
    let lower = question.to_lowercase();
    if GENERAL_HELP_SIGNALS.iter().any(|sig| lower.contains(sig)) {
        return true;
    }
    if contains_slash_command_token(&lower) {
        return true;
    }
    // High-specificity Crok guide keywords also qualify directly (e.g. "how do I set up mcp?",
    // "what is /rewind?", "remote control", "browser use", "status line", "agent dashboard").
    const DIRECT_TOPIC_SIGNALS: &[&str] = &[
        "mcp",
        "skill.md",
        "agents.md",
        "claude.md",
        "worktree",
        "plan mode",
        "always-approve",
        "auto-review",
        "status line",
        "status_line",
        "agent dashboard",
        "browser use",
        "browser-use",
        "computer use",
        "computer-use",
        "phone use",
        "phone-use",
        "remote control",
        "openrouter",
        "openai-codex",
        "glm-cn",
        "agento11y",
        "vim mode",
        "vim-mode",
        "compact mode",
        "minimal mode",
        "fullscreen mode",
        "voice dictation",
        "mouse reporting",
        "trace explorer",
        "git graph",
        "git-graph",
        "release notes",
        "shortcut",
        "keybind",
        "subagent",
        "persona",
        "sandbox",
        "headless",
        "custom model",
        "byok",
        "ollama",
        "theme",
        "plugin",
        "marketplace",
        "hook",
        "memory",
        "rewind",
        "compact",
        "tutorial",
        "主题",
        "插件",
        "钩子",
        "沙箱",
        "子代理",
        "仪表盘",
        "状态栏",
        "远程控制",
        "浏览器控制",
        "电脑控制",
        "手机控制",
        "工作树",
        "计划模式",
        "后台任务",
        "自定义模型",
    ];
    let has_help_intent = lower.contains("how ")
        || lower.contains("what ")
        || lower.contains("where ")
        || lower.contains("which ")
        || lower.contains("help")
        || lower.contains("guide")
        || lower.contains("docs")
        || lower.contains("command")
        || lower.contains("setting")
        || lower.contains("config")
        || lower.contains("enable")
        || lower.contains("disable")
        || lower.contains("toggle")
        || lower.contains("switch")
        || lower.contains("open")
        || lower.contains("use ")
        || lower.contains("set up")
        || lower.contains("setup")
        || lower.contains('?')
        || lower.contains('？')
        || lower.contains("怎么")
        || lower.contains("如何")
        || lower.contains("什么")
        || lower.contains("哪")
        || lower.contains("帮")
        || lower.contains("教")
        || lower.contains("开启")
        || lower.contains("关闭")
        || lower.contains("切换")
        || lower.contains("打开")
        || lower.contains("配置")
        || lower.contains("设置");
    has_help_intent && DIRECT_TOPIC_SIGNALS.iter().any(|sig| lower.contains(sig))
}

fn contains_slash_command_token(lower: &str) -> bool {
    const KNOWN_COMMANDS: &[&str] = &[
        "/help",
        "/docs",
        "/howto",
        "/guides",
        "/tutorial",
        "/btw",
        "/new",
        "/clear",
        "/resume",
        "/fork",
        "/dashboard",
        "/sessions",
        "/home",
        "/rename",
        "/delete",
        "/session-info",
        "/status",
        "/recap",
        "/summarize",
        "/usage",
        "/cost",
        "/trace",
        "/git-graph",
        "/transcript",
        "/export",
        "/copy",
        "/find",
        "/history",
        "/jump",
        "/tasks",
        "/queue",
        "/compact",
        "/context",
        "/rewind",
        "/undo",
        "/plan",
        "/view-plan",
        "/memory",
        "/remember",
        "/flush",
        "/dream",
        "/expand",
        "/model",
        "/effort",
        "/context-window",
        "/auto",
        "/always-approve",
        "/multiline",
        "/voice",
        "/edit-prompt",
        "/skills",
        "/mcps",
        "/plugins",
        "/hooks",
        "/marketplace",
        "/workflows",
        "/workflow",
        "/goal",
        "/deep-research",
        "/loop",
        "/config-agents",
        "/agents",
        "/personas",
        "/browser-use",
        "/computer-use",
        "/phone-use",
        "/remote",
        "/theme",
        "/settings",
        "/vim-mode",
        "/compact-mode",
        "/timestamps",
        "/timeline",
        "/minimal",
        "/fullscreen",
        "/toggle-mouse-reporting",
        "/doctor",
        "/release-notes",
        "/changelog",
        "/import-claude",
        "/feedback",
        "/imagine",
    ];
    KNOWN_COMMANDS.iter().any(|cmd| {
        lower.match_indices(cmd).any(|(idx, _)| {
            let before_ok = idx == 0
                || lower[..idx]
                    .chars()
                    .next_back()
                    .is_some_and(|c| !c.is_alphanumeric() && c != '/' && c != '_');
            let after_idx = idx + cmd.len();
            let after_ok = after_idx == lower.len()
                || lower[after_idx..]
                    .chars()
                    .next()
                    .is_some_and(|c| !c.is_alphanumeric() && c != '-' && c != '_' && c != '/');
            before_ok && after_ok
        })
    })
}

/// Truncate `text` to at most `max_bytes` along a valid UTF-8 line boundary.
fn truncate_utf8_lines(text: &str, max_bytes: usize) -> (&str, bool) {
    if text.len() <= max_bytes {
        return (text, false);
    }
    let mut end = max_bytes;
    while end > 0 && !text.is_char_boundary(end) {
        end -= 1;
    }
    let slice = &text[..end];
    if let Some(last_nl) = slice.rfind('\n')
        && last_nl > 0
    {
        return (&text[..last_nl], true);
    }
    (slice, true)
}

/// Build an optional `<crok_help_reference>` block for `/btw` side questions that ask about
/// Crok Build TUI. Reads matching guides from `<grok_home>/docs/user-guide/` when present.
pub fn build_btw_help_reference(question: &str, grok_home: &Path) -> Option<String> {
    if !is_crok_help_question(question) {
        return None;
    }
    let lower = question.to_lowercase();
    let mut scored: Vec<(usize, &GuideTopic)> = GUIDE_TOPICS
        .iter()
        .filter_map(|topic| {
            let mut score = 0usize;
            for kw in topic.keywords {
                if lower.contains(kw) {
                    score += kw.len().max(2);
                }
            }
            if lower.contains(&topic.title.to_lowercase()) {
                score += topic.title.len();
            }
            (score > 0).then_some((score, topic))
        })
        .collect();
    scored.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| a.1.filename.cmp(b.1.filename)));

    let mut out = String::new();
    out.push_str("<crok_help_reference>\n");
    out.push_str(&format!(
        "Crok Build version: {}\n\n",
        xai_grok_version::CROK_VERSION
    ));
    out.push_str(CROK_TUI_QUICK_REFERENCE);

    let docs_dir = grok_home.join("docs").join("user-guide");
    let mut remaining = MAX_GUIDE_EXCERPT_BYTES;
    let mut attached = 0usize;
    for (_, topic) in scored {
        if attached >= MAX_ATTACHED_GUIDES || remaining < 512 {
            break;
        }
        let path = docs_dir.join(topic.filename);
        let Ok(content) = std::fs::read_to_string(&path) else {
            continue;
        };
        let (excerpt, truncated) = truncate_utf8_lines(&content, remaining);
        out.push_str(&format!(
            "\n\n---\n## Relevant Guide: {} ({})\n\n{}",
            topic.title, topic.filename, excerpt
        ));
        if truncated {
            out.push_str(&format!(
                "\n\n[Truncated — open `/docs {}` in the TUI or read `~/.crok/docs/user-guide/{}` for the full guide.]",
                topic.title, topic.filename
            ));
        }
        remaining = remaining.saturating_sub(excerpt.len());
        attached += 1;
    }

    out.push_str("\n</crok_help_reference>");
    Some(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn unrelated_coding_question_returns_none() {
        let tmp = tempfile::tempdir().unwrap();
        assert!(build_btw_help_reference("what does this regex match?", tmp.path()).is_none());
        assert!(
            build_btw_help_reference("why did test_foo fail on line 42?", tmp.path()).is_none()
        );
        assert!(
            build_btw_help_reference("is src/app/mod.rs using tokio::select?", tmp.path())
                .is_none()
        );
    }

    #[test]
    fn crok_help_questions_attach_quick_reference_and_matching_guide() {
        let tmp = tempfile::tempdir().unwrap();
        let docs_dir = tmp.path().join("docs").join("user-guide");
        std::fs::create_dir_all(&docs_dir).unwrap();
        std::fs::write(
            docs_dir.join("30-remote-control.md"),
            "# Remote Control\nUse /remote login to pair this computer.\n",
        )
        .unwrap();

        let en = build_btw_help_reference("how do I set up remote control?", tmp.path())
            .expect("English remote control question should attach reference");
        assert!(en.contains("<crok_help_reference>"));
        assert!(en.contains(xai_grok_version::CROK_VERSION));
        assert!(en.contains("/help"));
        assert!(en.contains("Use /remote login to pair this computer."));

        let zh = build_btw_help_reference("crok 远程控制怎么配置？", tmp.path())
            .expect("Chinese remote control question should attach reference");
        assert!(zh.contains("30-remote-control.md"));
        assert!(zh.contains("Use /remote login to pair this computer."));
    }

    #[test]
    fn slash_command_mentions_trigger_help_reference_without_matching_paths() {
        let tmp = tempfile::tempdir().unwrap();
        assert!(build_btw_help_reference("what does /rewind do?", tmp.path()).is_some());
        assert!(build_btw_help_reference("快捷键有哪些？", tmp.path()).is_some());
        // File paths containing slash segments that look like commands must not false-trigger.
        assert!(build_btw_help_reference("check foo/copy/bar.rs please", tmp.path()).is_none());
        assert!(build_btw_help_reference("is /home/user/project clean?", tmp.path()).is_none());
    }

    #[test]
    fn utf8_truncation_respects_char_and_line_boundaries() {
        let content = format!("# 指南\n{}\n", "中文内容测试行\n".repeat(1500));
        let (excerpt, truncated) = truncate_utf8_lines(&content, 1024);
        assert!(truncated);
        assert!(excerpt.len() <= 1024);
        assert!(excerpt.starts_with("# 指南"));
    }

    fn write_guide(home: &Path, file: &str, body: &str) {
        let dir = home.join("docs").join("user-guide");
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join(file), body).unwrap();
    }

    /// At most two guides are attached, the best-matching first; a matching topic whose guide is
    /// not installed is passed over.
    #[test]
    fn the_two_best_matching_guides_are_attached_in_order() {
        let tmp = tempfile::tempdir().unwrap();
        write_guide(tmp.path(), "30-remote-control.md", "REMOTE BODY\n");
        write_guide(tmp.path(), "29-phone-use.md", "PHONE BODY\n");
        write_guide(
            tmp.path(),
            "28-browser-and-computer-use.md",
            "BROWSER BODY\n",
        );
        let reference = build_btw_help_reference(
            "how do I set up remote control, phone use over adb, and browser use?",
            tmp.path(),
        )
        .unwrap();
        assert_eq!(
            reference.matches("## Relevant Guide:").count(),
            2,
            "{reference}"
        );
        let remote = reference.find("REMOTE BODY").unwrap();
        let phone = reference.find("PHONE BODY").unwrap();
        assert!(remote < phone);
        assert!(!reference.contains("BROWSER BODY"));
        assert!(reference.ends_with("\n</crok_help_reference>"));

        let empty_home = tempfile::tempdir().unwrap();
        let bare =
            build_btw_help_reference("how do I set up remote control?", empty_home.path()).unwrap();
        assert!(!bare.contains("## Relevant Guide:"));
        assert!(bare.contains(CROK_TUI_QUICK_REFERENCE));
    }

    /// A guide longer than the budget is cut at a line, says where to read the rest, and leaves
    /// no room for a second guide.
    #[test]
    fn a_long_guide_is_cut_and_crowds_out_the_next() {
        let tmp = tempfile::tempdir().unwrap();
        let long: String = (0..2_000)
            .map(|i| format!("line {i} of the remote guide\n"))
            .collect();
        write_guide(tmp.path(), "30-remote-control.md", &long);
        write_guide(tmp.path(), "29-phone-use.md", "PHONE BODY\n");
        let reference =
            build_btw_help_reference("how do I use remote control and phone use?", tmp.path())
                .unwrap();
        assert!(
            reference.contains(
                "[Truncated — open `/docs Remote Control` in the TUI or read `~/.crok/docs/user-guide/30-remote-control.md` for the full guide.]"
            ),
            "{reference}"
        );
        assert!(!reference.contains("PHONE BODY"));
        let excerpt_start = reference.find("line 0 of").unwrap();
        let excerpt_end = reference.find("\n\n[Truncated").unwrap();
        assert!(excerpt_end - excerpt_start <= MAX_GUIDE_EXCERPT_BYTES);
        assert!(reference[..excerpt_end].ends_with("of the remote guide"));
    }

    /// A command counts only as a whole token: inside parentheses or at the end it does; glued to
    /// letters, a dash, an underscore or a path it does not.
    #[test]
    fn slash_commands_are_whole_tokens() {
        for text in ["(/help)", "try /model", "/rewind, then", "what is `/btw`"] {
            assert!(contains_slash_command_token(text), "{text}");
        }
        for text in [
            "/helpful",
            "/model-x",
            "/model_y",
            "a/help",
            "x_/help",
            "/help/more",
            "nothing here",
        ] {
            assert!(!contains_slash_command_token(text), "{text}");
        }
    }

    /// A topic word needs a question or request around it; without one it is not a help question.
    #[test]
    fn topic_words_need_help_intent() {
        assert!(!is_crok_help_question("Sandbox"));
        assert!(is_crok_help_question("Sandbox?"));
        assert!(is_crok_help_question("how do I enable plan mode"));
        assert!(!is_crok_help_question("refactor the payment module"));
    }

    /// Short text is kept whole; text without a usable newline is cut on a character boundary.
    #[test]
    fn truncation_without_a_line_break_cuts_on_a_character() {
        assert_eq!(truncate_utf8_lines("short", 10), ("short", false));
        let (cut, truncated) = truncate_utf8_lines("汉字汉字汉字", 7);
        assert!(truncated);
        assert_eq!(cut, "汉字");
        let (cut, _) = truncate_utf8_lines("\nabcdefgh", 5);
        assert_eq!(
            cut, "\nabcd",
            "a newline at the very start is not a cut point"
        );
    }
}
