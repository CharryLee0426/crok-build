//! Windows shell detection for terminal command execution.
//!
//! Default cascade: pwsh, then powershell.exe, then Git Bash, then powershell.exe as the fallback.
//!
//! PowerShell is preferred over Git Bash: MSYS2 path translation mangles every flag starting with `/` (e.g. MSBuild `/t:Build`, cl.exe `/nologo`).
//! This breaks native Windows C++/C#/.NET builds.
//!
//! Set `GROK_SHELL` to override auto-detection: `pwsh`, `powershell`, `bash`, or `cmd`.
//! The result is cached for the process lifetime.
//!
//! crok reads `CROK_SHELL` first (it copies every `CROK_*` variable onto `GROK_*` at startup; [`shell_override`]
//! reads both, so library users see the same). On macOS and Linux, `pwsh`/`powershell` (or a path to either) makes
//! the agent's shell tool and `!` commands run in PowerShell 7 instead of bash/zsh, when it is installed: see
//! [`unix_powershell`].

/// The shell `CROK_SHELL` (else `GROK_SHELL`) names, trimmed; `None` when neither is set to anything.
pub fn shell_override() -> Option<String> {
    ["CROK_SHELL", "GROK_SHELL"]
        .iter()
        .filter_map(|name| std::env::var(name).ok())
        .map(|value| value.trim().to_string())
        .find(|value| !value.is_empty())
}

/// What a `CROK_SHELL`/`GROK_SHELL` value names.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ShellOverride {
    /// PowerShell 7+ (`pwsh`).
    Pwsh,
    /// Windows PowerShell 5.1 (`powershell.exe`); on macOS and Linux, where only PowerShell 7 exists, the same as
    /// [`ShellOverride::Pwsh`].
    PowerShell,
    /// bash (Git Bash on Windows).
    Bash,
    /// zsh (macOS and Linux only).
    Zsh,
    /// `cmd.exe` (Windows only).
    Cmd,
}

impl ShellOverride {
    /// Whether this names PowerShell, either edition.
    pub fn is_powershell(self) -> bool {
        matches!(self, Self::Pwsh | Self::PowerShell)
    }
}

/// Reads a `CROK_SHELL`/`GROK_SHELL` value: a shell's name (`pwsh`, `powershell`, `bash`, `gitbash`, `git-bash`,
/// `zsh`, `cmd`) or a path to one (`/usr/bin/pwsh`, `C:\Program Files\PowerShell\7\pwsh.exe`), named by its
/// file name, with or without `.exe`, in any case. `None` for anything else.
pub fn parse_shell_override(value: &str) -> Option<ShellOverride> {
    let value = value.trim();
    let name = value
        .rsplit(['/', '\\'])
        .next()
        .unwrap_or(value)
        .to_ascii_lowercase();
    let name = name.strip_suffix(".exe").unwrap_or(&name);
    match name {
        "pwsh" | "pwsh-preview" | "pwsh-lts" => Some(ShellOverride::Pwsh),
        "powershell" => Some(ShellOverride::PowerShell),
        "bash" | "gitbash" | "git-bash" => Some(ShellOverride::Bash),
        "zsh" => Some(ShellOverride::Zsh),
        "cmd" => Some(ShellOverride::Cmd),
        _ => None,
    }
}

/// The arguments PowerShell runs `command` with: no profile, no prompts, the command as one argument.
pub const POWERSHELL_ARGS: [&str; 3] = ["-NoProfile", "-NonInteractive", "-Command"];

/// How to run `command` in the PowerShell at `program` (`pwsh`, `powershell.exe`, or a path to either).
pub fn powershell_invocation(program: &str, command: &str) -> ShellInvocation {
    let mut args: Vec<String> = POWERSHELL_ARGS.iter().map(|arg| arg.to_string()).collect();
    args.push(command.to_string());
    ShellInvocation {
        program: program.to_string(),
        args,
        env: Vec::new(),
    }
}

/// PowerShell on macOS and Linux: its path when `CROK_SHELL`/`GROK_SHELL` asks for it (`pwsh`, `powershell`, or
/// a path to either) and it is installed. The agent's shell tool and `!` commands then run in it, without the
/// persistent bash/zsh state; hooks and status-line commands stay POSIX `sh`, as their scripts are written for it.
/// Cached for the process lifetime.
#[cfg(unix)]
pub fn unix_powershell() -> Option<&'static str> {
    use std::sync::OnceLock;
    static CACHED: OnceLock<Option<String>> = OnceLock::new();
    CACHED
        .get_or_init(|| {
            let path = resolve_unix_powershell(shell_override().as_deref(), |name| {
                which::which(name).ok()
            });
            if let Some(path) = &path {
                tracing::info!(shell = %path, "shell (CROK_SHELL/GROK_SHELL override): PowerShell");
            }
            path
        })
        .as_deref()
}

/// Pure part of [`unix_powershell`]: `value` is the override, `which` finds a program on `$PATH`.
#[cfg(unix)]
fn resolve_unix_powershell(
    value: Option<&str>,
    which: impl Fn(&str) -> Option<std::path::PathBuf>,
) -> Option<String> {
    let value = value?.trim();
    if !parse_shell_override(value)?.is_powershell() {
        return None;
    }
    let path = std::path::Path::new(value);
    if path.is_absolute() {
        if is_executable(path) {
            return Some(value.to_string());
        }
    } else if let Some(found) = which(value).or_else(|| which("pwsh")) {
        return Some(found.to_string_lossy().into_owned());
    }
    tracing::warn!(
        "CROK_SHELL/GROK_SHELL={value} names PowerShell, but no runnable pwsh was found; using bash/zsh"
    );
    None
}

/// The shell to name in a prompt: on macOS and Linux the PowerShell path with the override, else `$SHELL` (`None`
/// when unset); on Windows the detected shell's name (`pwsh`, `powershell`, `bash`, `cmd.exe`), as `$SHELL` is
/// not set there.
pub fn prompt_shell_path() -> Option<String> {
    #[cfg(unix)]
    {
        if let Some(pwsh) = unix_powershell() {
            return Some(pwsh.to_string());
        }
        std::env::var("SHELL").ok()
    }
    #[cfg(not(unix))]
    {
        Some(detect_windows_shell().name().to_string())
    }
}

/// The name of the shell the agent's commands run in, for the system prompt and diagnostics: `pwsh`,
/// `powershell`, `bash`, `cmd.exe` on Windows; on macOS and Linux `pwsh` with the PowerShell override, else the
/// file name of `$SHELL` (`bash` when unset).
pub fn active_shell_name() -> String {
    #[cfg(unix)]
    {
        if unix_powershell().is_some() {
            return "pwsh".to_string();
        }
        std::env::var("SHELL")
            .ok()
            .and_then(|shell| {
                std::path::Path::new(&shell)
                    .file_name()
                    .map(|name| name.to_string_lossy().into_owned())
            })
            .filter(|name| !name.is_empty())
            .unwrap_or_else(|| "bash".to_string())
    }
    #[cfg(not(unix))]
    {
        detect_windows_shell().name().to_string()
    }
}

/// Detected Windows shell and how to invoke it.
#[cfg(not(unix))]
#[derive(Clone, Debug)]
pub enum WindowsShell {
    GitBash(String),
    Pwsh,
    PowerShell,
    Cmd,
}

/// Detect the best available shell on Windows.
/// If `GROK_SHELL` is set, it takes precedence over auto-detection.
/// Result is cached for the process lifetime.
#[cfg(not(unix))]
pub fn detect_windows_shell() -> &'static WindowsShell {
    use std::sync::OnceLock;
    static CACHED: OnceLock<WindowsShell> = OnceLock::new();

    CACHED.get_or_init(|| {
        // Explicit override via CROK_SHELL / GROK_SHELL.
        if let Some(val) = shell_override() {
            match parse_shell_override(&val) {
                Some(ShellOverride::Pwsh) => {
                    tracing::info!("Windows shell (GROK_SHELL override): pwsh");
                    return WindowsShell::Pwsh;
                }
                Some(ShellOverride::PowerShell) => {
                    tracing::info!("Windows shell (GROK_SHELL override): powershell.exe");
                    return WindowsShell::PowerShell;
                }
                Some(ShellOverride::Bash) => {
                    // A path to a bash.exe is used as it is; a name goes through the Git Bash search.
                    let named = std::path::Path::new(&val);
                    let path = if named.is_absolute() && named.is_file() {
                        Some(val.clone())
                    } else {
                        find_git_bash()
                    };
                    if let Some(path) = path {
                        tracing::info!(
                            shell = path,
                            "Windows shell (GROK_SHELL override): Git Bash"
                        );
                        return WindowsShell::GitBash(path);
                    }
                    tracing::warn!(
                        "GROK_SHELL={val} but Git Bash not found; falling through to auto-detect"
                    );
                }
                Some(ShellOverride::Cmd) => {
                    tracing::info!("Windows shell (GROK_SHELL override): cmd.exe");
                    return WindowsShell::Cmd;
                }
                Some(ShellOverride::Zsh) | None => {
                    tracing::warn!(
                        "GROK_SHELL={val} is not recognized on Windows \
                         (expected pwsh|powershell|bash|cmd); falling through to auto-detect"
                    );
                }
            }
        }

        // Auto-detect: prefer PowerShell over Git Bash
        // PowerShell passes `/flag` arguments through unchanged, which is required for native Windows toolchains (MSBuild, cl.exe, dotnet)

        // pwsh (PowerShell 7+).
        if let Ok(output) = {
            let mut cmd = std::process::Command::new("where");
            xai_tty_utils::detach_std_command(&mut cmd);
            cmd.arg("pwsh.exe").stdin(std::process::Stdio::null());
            cmd.output()
        } {
            if output.status.success() {
                tracing::info!("Windows shell: pwsh");
                return WindowsShell::Pwsh;
            }
        }

        // powershell.exe (Windows PowerShell 5.1).
        if std::path::Path::new("C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe")
            .exists()
        {
            tracing::info!("Windows shell: powershell.exe");
            return WindowsShell::PowerShell;
        }

        // Git Bash: available but not preferred (MSYS2 path translation breaks `/flag` arguments for native toolchains)
        if let Some(path) = find_git_bash() {
            tracing::info!(shell = path, "Windows shell: Git Bash");
            return WindowsShell::GitBash(path);
        }

        tracing::info!("Windows shell: powershell.exe (fallback)");
        WindowsShell::PowerShell
    })
}

/// Checks common install paths, then falls back to `where bash.exe` (filtering for Git paths to avoid WSL bash).
#[cfg(not(unix))]
fn find_git_bash() -> Option<String> {
    let candidates = [
        std::env::var("PROGRAMFILES")
            .map(|pf| format!("{pf}\\Git\\bin\\bash.exe"))
            .unwrap_or_default(),
        std::env::var("PROGRAMFILES(X86)")
            .map(|pf| format!("{pf}\\Git\\bin\\bash.exe"))
            .unwrap_or_default(),
        std::env::var("LOCALAPPDATA")
            .map(|la| format!("{la}\\Programs\\Git\\bin\\bash.exe"))
            .unwrap_or_default(),
    ];
    for candidate in &candidates {
        if !candidate.is_empty() && std::path::Path::new(candidate).exists() {
            return Some(candidate.clone());
        }
    }
    // Fall back to PATH; prefer Git Bash over WSL bash.
    if let Ok(output) = {
        let mut cmd = std::process::Command::new("where");
        xai_tty_utils::detach_std_command(&mut cmd);
        cmd.arg("bash.exe").stdin(std::process::Stdio::null());
        cmd.output()
    } {
        if output.status.success() {
            let stdout = String::from_utf8_lossy(&output.stdout);
            for line in stdout.lines() {
                let line = line.trim();
                if line.to_ascii_lowercase().contains("git") {
                    return Some(line.to_string());
                }
            }
        }
    }
    None
}

#[cfg(not(unix))]
impl WindowsShell {
    /// Short display name for user-facing contexts (e.g. "bash", "pwsh").
    pub fn name(&self) -> &'static str {
        match self {
            Self::GitBash(_) => "bash",
            Self::Pwsh => "pwsh",
            Self::PowerShell => "powershell",
            Self::Cmd => "cmd.exe",
        }
    }

    /// Whether this shell supports the `&&` pipeline chain operator for error-propagating command chaining.
    /// True for pwsh (`&&` arrived in PS 7.0) and Git Bash; powershell.exe 5.1 has no `&&`.
    /// `cmd.exe` has `&&` but we use `;` there for uniformity with the `-Command` invocation style used elsewhere.
    pub fn supports_chain_operator(&self) -> bool {
        matches!(self, Self::Pwsh | Self::GitBash(_))
    }

    /// Whether `grep`, `head`, `tail`, `sed`, `awk`, `find` are usable from this shell.
    /// True only for Git Bash, where MSYS2 bundles them inside the bash subprocess.
    pub fn has_unix_utilities(&self) -> bool {
        matches!(self, Self::GitBash(_))
    }

    /// How this shell interprets a bare `&` token.
    /// Drives the `run_terminal_cmd` background-operator validation, which must differ per shell.
    pub fn ampersand_semantics(&self) -> AmpersandSemantics {
        match self {
            Self::GitBash(_) => AmpersandSemantics::PosixBackground,
            Self::Pwsh => AmpersandSemantics::PowerShellCore,
            Self::PowerShell => AmpersandSemantics::WindowsPowerShell,
            Self::Cmd => AmpersandSemantics::CmdSeparator,
        }
    }
}

/// Unix: always `"&&"` (bash/zsh); Windows with pwsh or Git Bash: `"&&"` (both support pipeline chain operators); Windows with powershell.exe (5.1) or cmd.exe: `";"`.
pub fn chain_separator() -> &'static str {
    #[cfg(unix)]
    {
        "&&"
    }
    #[cfg(not(unix))]
    {
        if detect_windows_shell().supports_chain_operator() {
            "&&"
        } else {
            ";"
        }
    }
}

/// Whether `grep`, `head`, `tail`, `sed`, `awk`, `find` are usable from the active shell.
/// True on Unix and on Windows with Git Bash; false on Windows with PowerShell or `cmd.exe`.
/// Tool descriptions branch on this to swap Unix-centric guidance for shell-aware guidance and avoid `'grep' is not recognized` failures.
pub fn has_unix_utilities() -> bool {
    #[cfg(unix)]
    {
        true
    }
    #[cfg(not(unix))]
    {
        detect_windows_shell().has_unix_utilities()
    }
}

/// Whether `name` resolves to an executable on the current `$PATH`.
/// The truncated-MCP steer uses this to name only tools present on the tool server's `$PATH`, with no "if available" hedge.
pub fn is_command_available(name: &str) -> bool {
    which::which(name).is_ok()
}

/// How a shell interprets a bare `&` token.
/// Drives `run_terminal_cmd` background-operator detection and remediation, which must differ per shell.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AmpersandSemantics {
    /// Bash/POSIX: a bare `&` backgrounds the command (Unix shells, Git Bash).
    PosixBackground,
    /// PowerShell 7+ (`pwsh`): a *leading* `&` is the call/invocation operator; a *trailing* `&` starts a background job.
    PowerShellCore,
    /// Windows PowerShell 5.1 (`powershell.exe`): a *leading* `&` is the call operator; a *trailing* `&` is a parse error.
    WindowsPowerShell,
    /// `cmd.exe`: `&` is an unconditional sequential command separator.
    CmdSeparator,
}

/// How the active shell interprets a bare `&`.
/// Unix shells are always [`AmpersandSemantics::PosixBackground`]; on Windows it depends on the detected shell.
pub fn ampersand_semantics() -> AmpersandSemantics {
    #[cfg(unix)]
    {
        if unix_powershell().is_some() {
            AmpersandSemantics::PowerShellCore
        } else {
            AmpersandSemantics::PosixBackground
        }
    }
    #[cfg(not(unix))]
    {
        detect_windows_shell().ampersand_semantics()
    }
}

/// How to invoke a command in the detected shell.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ShellInvocation {
    pub program: String,
    pub args: Vec<String>,
    /// Env vars that must be set on the child process, e.g. `MSYS_NO_PATHCONV` so Git Bash does not translate `/flags` to Windows paths.
    pub env: Vec<(&'static str, &'static str)>,
}

/// Build `(program, args, env)` for running `command` in the detected shell.
#[cfg(not(unix))]
pub fn shell_command_argv(command: &str) -> ShellInvocation {
    invocation_for(detect_windows_shell(), command)
}

/// Pure builder split out of `shell_command_argv` so tests can exercise every `WindowsShell` variant, not just the one installed on the test host.
#[cfg(not(unix))]
fn invocation_for(shell: &WindowsShell, command: &str) -> ShellInvocation {
    // Windows' legacy ANSI codepage (cp1252) makes locale-sensitive children mis-decode UTF-8 subprocess output
    // Applied before the per-request env, so an explicit caller value still overrides these defaults
    let utf8_env = [
        ("PYTHONUTF8", "1"),
        ("PYTHONIOENCODING", "utf-8:surrogateescape"),
    ];
    match shell {
        WindowsShell::GitBash(path) => ShellInvocation {
            program: path.clone(),
            args: vec!["-c".to_string(), command.to_string()],
            // Disable MSYS2 POSIX-to-Windows path translation so `/flag` arguments (MSBuild /t:, cl.exe /nologo, etc.) pass through
            env: vec![
                ("MSYS_NO_PATHCONV", "1"),
                ("MSYS2_ARG_CONV_EXCL", "*"),
                utf8_env[0],
                utf8_env[1],
            ],
        },
        WindowsShell::Pwsh => ShellInvocation {
            env: utf8_env.to_vec(),
            ..powershell_invocation("pwsh", command)
        },
        WindowsShell::PowerShell => ShellInvocation {
            env: utf8_env.to_vec(),
            ..powershell_invocation("powershell.exe", command)
        },
        WindowsShell::Cmd => ShellInvocation {
            program: "cmd".to_string(),
            args: vec!["/C".to_string(), command.to_string()],
            env: utf8_env.to_vec(),
        },
    }
}

// `$GROK_SHELL` override, if it names the requested kind and is runnable; `$SHELL`, if it names the requested kind and is runnable. Covers most NixOS / Homebrew / `nix-darwin` setups There the user's login shell already lives at the resolved path; `which::which(name)` walks `$PATH`. Catches NixOS profile shells in `/nix/store/...` or `/etc/profiles/per-user/<u>/bin/` when `/bin/bash` is absent; A fixed candidate list: `{/bin, /usr/bin, /usr/local/bin, /opt/homebrew/bin} × {bash,zsh}`; Hardcoded `/bin/<name>`: historical behavior, only reached when every earlier step has failed.
// The result is cached per kind in a process-wide `OnceLock`, so the cascade is run at most once per shell kind per process

/// Bash and zsh are the only kinds supported by the persistent shell-state backend (the dump scripts are bash/zsh-specific).
/// Fish / dash / ksh users fall through to bash.
#[cfg(unix)]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum UnixShellKind {
    Bash,
    Zsh,
}

#[cfg(unix)]
impl UnixShellKind {
    /// Binary file name (`"bash"` / `"zsh"`).
    pub fn name(self) -> &'static str {
        match self {
            Self::Bash => "bash",
            Self::Zsh => "zsh",
        }
    }

    /// Hardcoded historical default. Only used as the last-resort fallback.
    fn hardcoded_default(self) -> &'static str {
        match self {
            Self::Bash => "/bin/bash",
            Self::Zsh => "/bin/zsh",
        }
    }
}

/// Detect the user's preferred Unix shell kind from `$SHELL`.
/// Defaults to `Bash` when `$SHELL` is unset or unrecognized; cheap and not cached.
#[cfg(unix)]
pub fn detect_unix_shell_kind() -> UnixShellKind {
    match std::env::var("SHELL") {
        Ok(s) if s.contains("zsh") => UnixShellKind::Zsh,
        _ => UnixShellKind::Bash,
    }
}

/// Absolute path to the requested Unix shell binary, computed via the cascade above.
/// The result is cached for the process lifetime.
#[cfg(unix)]
pub fn unix_shell_path(kind: UnixShellKind) -> &'static str {
    use std::sync::OnceLock;
    static BASH: OnceLock<String> = OnceLock::new();
    static ZSH: OnceLock<String> = OnceLock::new();
    let cache = match kind {
        UnixShellKind::Bash => &BASH,
        UnixShellKind::Zsh => &ZSH,
    };
    cache.get_or_init(|| {
        let path = resolve_unix_shell_path(kind);
        tracing::debug!(kind = ?kind, resolved = %path, "resolved Unix shell path");
        path
    })
}

#[cfg(unix)]
fn resolve_unix_shell_path(kind: UnixShellKind) -> String {
    let name = kind.name();
    let matches_kind = |p: &std::path::Path| p.file_name().and_then(|n| n.to_str()) == Some(name);

    // 1) Explicit override via $CROK_SHELL / $GROK_SHELL.
    if let Some(s) = shell_override() {
        let p = std::path::PathBuf::from(&s);
        if matches_kind(&p) && is_executable(&p) {
            return s;
        }
    }

    // 2) $SHELL, when it matches the requested kind.
    if let Ok(s) = std::env::var("SHELL") {
        let p = std::path::PathBuf::from(&s);
        if matches_kind(&p) && is_executable(&p) {
            return s;
        }
    }

    // 3) `which` walks $PATH (handles NixOS, Homebrew, custom profiles).
    if let Ok(p) = which::which(name)
        && is_executable(&p)
    {
        return p.to_string_lossy().into_owned();
    }

    // 4) Common install dirs.
    for dir in ["/bin", "/usr/bin", "/usr/local/bin", "/opt/homebrew/bin"] {
        let p = std::path::PathBuf::from(dir).join(name);
        if is_executable(&p) {
            return p.to_string_lossy().into_owned();
        }
    }

    // 5) Hardcoded fallback, same as historical behavior. Spawn will fail at runtime on a pure NixOS host with no bash.
    kind.hardcoded_default().to_string()
}

/// Whether `path` is an executable file.
/// First tries the file's mode bits (any-x); if that's inconclusive, falls back to invoking `<path> --version`.
/// The fallback exists for Nix: some overlay filesystems there expose binaries whose mode bits don't reflect their real executability.
#[cfg(unix)]
fn is_executable(path: &std::path::Path) -> bool {
    use std::os::unix::fs::PermissionsExt;
    if let Ok(meta) = std::fs::metadata(path)
        && meta.is_file()
        && meta.permissions().mode() & 0o111 != 0
    {
        return true;
    }

    // Nix fallback. Detach from the controlling TTY via xai_tty_utils so the probe cannot leak escapes onto the parent's terminal.
    // The resolver may run this during interactive TUI/pager startup; a misbehaving shell could otherwise spew garbage onto the pager screen
    // See `codegen-conventions` SKILL.md for the workspace-wide subprocess rule
    let mut cmd = std::process::Command::new(path);
    cmd.arg("--version")
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null());
    xai_tty_utils::detach_std_command(&mut cmd);
    cmd.status().map(|s| s.success()).unwrap_or(false)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn is_command_available_detects_present_and_absent() {
        // `cmd` resolves via PATHEXT on Windows, `sh` lives on $PATH on Unix
        #[cfg(windows)]
        let present = "cmd";
        #[cfg(not(windows))]
        let present = "sh";
        assert!(is_command_available(present));
        assert!(!is_command_available(
            "xai-definitely-not-a-real-command-xyz"
        ));
    }

    #[cfg(unix)]
    #[test]
    fn unix_shell_path_returns_a_bash() {
        // The resolver guarantees the result's file_name matches the requested kind, even for the hardcoded `/bin/bash` fallback
        let p = unix_shell_path(UnixShellKind::Bash);
        assert!(
            std::path::Path::new(p).file_name().and_then(|n| n.to_str()) == Some("bash"),
            "expected a path ending in 'bash', got {p}"
        );
    }

    #[cfg(unix)]
    #[test]
    fn is_executable_recognizes_bin_sh() {
        // /bin/sh is the one path POSIX promises across every Unix variant we care about; on macOS and Linux distros it's always executable
        // (Pure NixOS images may lack it, in which case this test is skipped.)
        if !std::path::Path::new("/bin/sh").exists() {
            return;
        }
        assert!(is_executable(std::path::Path::new("/bin/sh")));
    }

    #[cfg(unix)]
    #[test]
    fn is_executable_rejects_non_executable() {
        let tmp = tempfile::NamedTempFile::new().unwrap();
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(tmp.path(), std::fs::Permissions::from_mode(0o644)).unwrap();
        assert!(!is_executable(tmp.path()));
    }

    /// Only Git Bash bundles the Unix utilities; the PowerShell and cmd variants do not.
    #[cfg(not(unix))]
    #[test]
    fn has_unix_utilities_only_true_for_gitbash() {
        assert!(
            WindowsShell::GitBash("C:\\Program Files\\Git\\bin\\bash.exe".into())
                .has_unix_utilities()
        );
        assert!(!WindowsShell::Pwsh.has_unix_utilities());
        assert!(!WindowsShell::PowerShell.has_unix_utilities());
        assert!(!WindowsShell::Cmd.has_unix_utilities());
    }

    /// Git Bash backgrounds with a bare `&`; PowerShell uses `&` as the call operator; `cmd.exe` uses it as a sequential separator.
    #[cfg(not(unix))]
    #[test]
    fn ampersand_semantics_per_windows_shell() {
        assert_eq!(
            WindowsShell::GitBash("C:\\Program Files\\Git\\bin\\bash.exe".into())
                .ampersand_semantics(),
            AmpersandSemantics::PosixBackground
        );
        assert_eq!(
            WindowsShell::Pwsh.ampersand_semantics(),
            AmpersandSemantics::PowerShellCore
        );
        assert_eq!(
            WindowsShell::PowerShell.ampersand_semantics(),
            AmpersandSemantics::WindowsPowerShell
        );
        assert_eq!(
            WindowsShell::Cmd.ampersand_semantics(),
            AmpersandSemantics::CmdSeparator
        );
    }

    /// Every Windows shell variant injects the UTF-8 env defaults.
    /// Builds all four variants directly so it doesn't depend on the test host's shell.
    #[cfg(not(unix))]
    #[test]
    fn invocation_for_sets_utf8_env_on_every_variant() {
        let variants = [
            WindowsShell::GitBash("C:\\Program Files\\Git\\bin\\bash.exe".into()),
            WindowsShell::Pwsh,
            WindowsShell::PowerShell,
            WindowsShell::Cmd,
        ];
        for shell in &variants {
            let inv = invocation_for(shell, "echo hi");
            assert!(
                inv.env.contains(&("PYTHONUTF8", "1")),
                "expected PYTHONUTF8=1 in env for {shell:?}, got {:?}",
                inv.env
            );
            assert!(
                inv.env
                    .contains(&("PYTHONIOENCODING", "utf-8:surrogateescape")),
                "expected PYTHONIOENCODING=utf-8:surrogateescape in env for {shell:?}, got {:?}",
                inv.env
            );
        }
    }

    /// GitBash keeps its MSYS2 path-translation guards in addition to the UTF-8 defaults (the UTF-8 entries are appended, not replacing).
    #[cfg(not(unix))]
    #[test]
    fn invocation_for_gitbash_keeps_msys_vars() {
        let inv = invocation_for(
            &WindowsShell::GitBash("C:\\Program Files\\Git\\bin\\bash.exe".into()),
            "echo hi",
        );
        assert!(
            inv.env.contains(&("MSYS_NO_PATHCONV", "1")),
            "{:?}",
            inv.env
        );
        assert!(
            inv.env.contains(&("MSYS2_ARG_CONV_EXCL", "*")),
            "{:?}",
            inv.env
        );
    }

    /// Every way a `CROK_SHELL`/`GROK_SHELL` value names a shell: by name or by path, with or without `.exe`, in
    /// any case. Pure, so it runs on every OS.
    #[test]
    fn shell_overrides_are_read_by_file_name() {
        let cases = [
            ("pwsh", Some(ShellOverride::Pwsh)),
            ("PWSH", Some(ShellOverride::Pwsh)),
            (" pwsh.exe ", Some(ShellOverride::Pwsh)),
            ("/usr/bin/pwsh", Some(ShellOverride::Pwsh)),
            (
                "/opt/microsoft/powershell/7/pwsh",
                Some(ShellOverride::Pwsh),
            ),
            (
                r"C:\Program Files\PowerShell\7\pwsh.exe",
                Some(ShellOverride::Pwsh),
            ),
            ("pwsh-preview", Some(ShellOverride::Pwsh)),
            ("powershell", Some(ShellOverride::PowerShell)),
            ("PowerShell.exe", Some(ShellOverride::PowerShell)),
            (
                r"C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe",
                Some(ShellOverride::PowerShell),
            ),
            ("bash", Some(ShellOverride::Bash)),
            ("gitbash", Some(ShellOverride::Bash)),
            ("git-bash", Some(ShellOverride::Bash)),
            (
                r"C:\Program Files\Git\bin\bash.exe",
                Some(ShellOverride::Bash),
            ),
            ("/bin/bash", Some(ShellOverride::Bash)),
            ("zsh", Some(ShellOverride::Zsh)),
            ("/usr/local/bin/zsh", Some(ShellOverride::Zsh)),
            ("cmd", Some(ShellOverride::Cmd)),
            ("cmd.exe", Some(ShellOverride::Cmd)),
            ("fish", None),
            ("", None),
            ("   ", None),
            ("pwsh7", None),
            ("/usr/bin/", None),
        ];
        for (value, expected) in cases {
            assert_eq!(parse_shell_override(value), expected, "{value:?}");
        }
        assert!(ShellOverride::Pwsh.is_powershell());
        assert!(ShellOverride::PowerShell.is_powershell());
        for other in [ShellOverride::Bash, ShellOverride::Zsh, ShellOverride::Cmd] {
            assert!(!other.is_powershell(), "{other:?}");
        }
    }

    /// PowerShell runs a command with no profile and no prompts, the command as one argument, whatever it holds.
    #[test]
    fn powershell_invocations_pass_the_command_as_one_argument() {
        let command = r#"Write-Output "PWSH-OK-$($PSVersionTable.PSVersion.Major)"; exit 3"#;
        let inv = powershell_invocation("/usr/bin/pwsh", command);
        assert_eq!(inv.program, "/usr/bin/pwsh");
        assert_eq!(
            inv.args,
            ["-NoProfile", "-NonInteractive", "-Command", command]
        );
        assert!(inv.env.is_empty());
        let inv = powershell_invocation("powershell.exe", "Get-Location");
        assert_eq!(inv.program, "powershell.exe");
        assert_eq!(inv.args.last().map(String::as_str), Some("Get-Location"));
        assert_eq!(&inv.args[..3], POWERSHELL_ARGS);
    }

    /// `CROK_SHELL` wins over `GROK_SHELL`; blank values count as unset.
    #[test]
    fn the_crok_variable_overrides_the_grok_one() {
        static ENV: std::sync::Mutex<()> = std::sync::Mutex::new(());
        let _guard = ENV.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        let saved: Vec<_> = ["CROK_SHELL", "GROK_SHELL"]
            .iter()
            .map(|name| (*name, std::env::var_os(name)))
            .collect();
        let set = |crok: Option<&str>, grok: Option<&str>| {
            // SAFETY: test-only; serialized by ENV, and nothing else in this test binary sets these.
            unsafe {
                for (name, value) in [("CROK_SHELL", crok), ("GROK_SHELL", grok)] {
                    match value {
                        Some(value) => std::env::set_var(name, value),
                        None => std::env::remove_var(name),
                    }
                }
            }
        };
        set(Some(" /opt/pwsh/pwsh "), Some("bash"));
        assert_eq!(shell_override().as_deref(), Some("/opt/pwsh/pwsh"));
        set(None, Some("powershell"));
        assert_eq!(shell_override().as_deref(), Some("powershell"));
        set(Some("  "), Some("cmd"));
        assert_eq!(shell_override().as_deref(), Some("cmd"));
        set(None, None);
        assert_eq!(shell_override(), None);
        // SAFETY: as above.
        unsafe {
            for (name, value) in saved {
                match value {
                    Some(value) => std::env::set_var(name, value),
                    None => std::env::remove_var(name),
                }
            }
        }
    }

    /// On macOS and Linux only a PowerShell override is PowerShell; a name is looked up on `$PATH` (falling back to
    /// `pwsh` for `powershell`), a path is taken when it is runnable, and nothing found means bash/zsh as before.
    #[cfg(unix)]
    #[test]
    fn unix_powershell_resolves_only_a_runnable_powershell() {
        let found = |name: &str| {
            (name == "pwsh").then(|| std::path::PathBuf::from("/opt/microsoft/powershell/7/pwsh"))
        };
        assert_eq!(resolve_unix_powershell(None, found), None);
        for value in ["bash", "zsh", "cmd", "fish", ""] {
            assert_eq!(resolve_unix_powershell(Some(value), found), None, "{value}");
        }
        for value in ["pwsh", "powershell", "PowerShell", " pwsh "] {
            assert_eq!(
                resolve_unix_powershell(Some(value), found).as_deref(),
                Some("/opt/microsoft/powershell/7/pwsh"),
                "{value}"
            );
        }
        assert_eq!(resolve_unix_powershell(Some("pwsh"), |_| None), None);
        // An absolute path is used as it is when it can run, and refused when it cannot.
        let dir = tempfile::tempdir().unwrap();
        let pwsh = dir.path().join("pwsh");
        std::fs::write(&pwsh, "#!/bin/sh\nexit 0\n").unwrap();
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(&pwsh, std::fs::Permissions::from_mode(0o755)).unwrap();
        let value = pwsh.to_string_lossy().into_owned();
        assert_eq!(
            resolve_unix_powershell(Some(&value), |_| None).as_deref(),
            Some(value.as_str())
        );
        let missing = dir.path().join("missing").join("pwsh");
        assert_eq!(
            resolve_unix_powershell(Some(&missing.to_string_lossy()), found),
            None
        );
    }

    /// Each Windows shell's invocation: PowerShell editions with `-NoProfile -NonInteractive -Command`, cmd with
    /// `/C`, Git Bash with `-c`; and which of them chain with `&&`.
    #[cfg(not(unix))]
    #[test]
    fn invocation_for_builds_each_windows_shell() {
        let inv = invocation_for(&WindowsShell::Pwsh, "Get-ChildItem");
        assert_eq!(inv.program, "pwsh");
        assert_eq!(
            inv.args,
            ["-NoProfile", "-NonInteractive", "-Command", "Get-ChildItem"]
        );
        let inv = invocation_for(&WindowsShell::PowerShell, "Get-ChildItem");
        assert_eq!(inv.program, "powershell.exe");
        assert_eq!(&inv.args[..3], POWERSHELL_ARGS);
        let inv = invocation_for(&WindowsShell::Cmd, "dir");
        assert_eq!(
            (inv.program.as_str(), inv.args.as_slice()),
            ("cmd", &["/C".to_string(), "dir".to_string()][..])
        );
        let bash = WindowsShell::GitBash(r"C:\Program Files\Git\bin\bash.exe".into());
        let inv = invocation_for(&bash, "ls");
        assert_eq!(inv.program, r"C:\Program Files\Git\bin\bash.exe");
        assert_eq!(inv.args, ["-c", "ls"]);
        assert!(WindowsShell::Pwsh.supports_chain_operator());
        assert!(bash.supports_chain_operator());
        assert!(!WindowsShell::PowerShell.supports_chain_operator());
        assert!(!WindowsShell::Cmd.supports_chain_operator());
        assert_eq!(WindowsShell::Pwsh.name(), "pwsh");
        assert_eq!(WindowsShell::PowerShell.name(), "powershell");
        assert_eq!(WindowsShell::Cmd.name(), "cmd.exe");
        assert_eq!(bash.name(), "bash");
        // The process-wide choice agrees with the shell it names.
        let detected = detect_windows_shell();
        assert_eq!(
            chain_separator(),
            if detected.supports_chain_operator() {
                "&&"
            } else {
                ";"
            }
        );
        assert_eq!(active_shell_name(), detected.name());
        assert_eq!(
            shell_command_argv("echo hi").program,
            invocation_for(detected, "echo hi").program
        );
    }

    /// Without a PowerShell override (the test environment sets none), macOS and Linux keep their POSIX shell.
    #[cfg(unix)]
    #[test]
    fn unix_shells_chain_with_double_ampersands() {
        assert_eq!(chain_separator(), "&&");
        assert!(has_unix_utilities());
        if shell_override().is_none() {
            assert_eq!(ampersand_semantics(), AmpersandSemantics::PosixBackground);
            assert_ne!(active_shell_name(), "pwsh");
        }
    }
}
