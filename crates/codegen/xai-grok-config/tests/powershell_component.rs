//! Real PowerShell runs the commands the shell selection builds: output, exit codes, the environment, the working
//! folder, failures, `&&` chains, stderr and UTF-8 come back as crok's shell tool reads them.
//!
//! Needs `pwsh` (PowerShell 7) on `PATH`; each test says so and passes when it is missing. On Windows the
//! built-in `powershell.exe` (5.1) is exercised too.
//!
//! ```bash
//! cargo test -p xai-grok-config --test powershell_component
//! ```

use std::path::{Path, PathBuf};
use std::process::{Command, Output};

use xai_grok_config::shell::{self, ShellInvocation};

/// `pwsh` on `PATH`, or `None` (with a note) when it is not installed.
fn pwsh() -> Option<PathBuf> {
    match which::which("pwsh") {
        Ok(path) => Some(path),
        Err(_) => {
            eprintln!("skipped: pwsh (PowerShell 7) is not on PATH");
            None
        }
    }
}

/// Runs `invocation` the way the shell tool does: in `cwd`, with extra `env`, no stdin, and on Windows without a
/// console (`CREATE_NO_WINDOW`).
fn run_in(invocation: &ShellInvocation, cwd: &Path, env: &[(&str, &str)]) -> Output {
    let mut command = Command::new(&invocation.program);
    command
        .args(&invocation.args)
        .envs(invocation.env.iter().copied())
        .envs(env.iter().copied())
        .current_dir(cwd)
        .stdin(std::process::Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt as _;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        command.creation_flags(CREATE_NO_WINDOW);
    }
    command
        .output()
        .unwrap_or_else(|error| panic!("run {}: {error}", invocation.program))
}

fn run(program: &Path, script: &str) -> Output {
    let invocation = shell::powershell_invocation(&program.to_string_lossy(), script);
    run_in(&invocation, &std::env::temp_dir(), &[])
}

fn stdout(output: &Output) -> String {
    String::from_utf8(output.stdout.clone())
        .expect("PowerShell output is UTF-8")
        .replace("\r\n", "\n")
}

fn stderr(output: &Output) -> String {
    String::from_utf8_lossy(&output.stderr).replace("\r\n", "\n")
}

#[test]
fn output_reaches_stdout_with_the_major_version() {
    let Some(pwsh) = pwsh() else { return };
    let output = run(
        &pwsh,
        r#"Write-Output "PWSH-OK-$($PSVersionTable.PSVersion.Major)""#,
    );
    assert!(output.status.success(), "{}", stderr(&output));
    let text = stdout(&output);
    let major: u32 = text
        .trim()
        .strip_prefix("PWSH-OK-")
        .unwrap_or_else(|| panic!("unexpected output: {text:?}"))
        .parse()
        .expect("a version number");
    assert!(major >= 7, "pwsh is PowerShell 7 or later: {text}");
}

#[test]
fn exit_codes_come_back() {
    let Some(pwsh) = pwsh() else { return };
    let output = run(&pwsh, "Write-Output before; exit 7");
    assert_eq!(output.status.code(), Some(7));
    assert_eq!(stdout(&output), "before\n");
    let output = run(&pwsh, "exit 0");
    assert_eq!(output.status.code(), Some(0));
}

#[test]
fn a_failing_command_exits_non_zero_with_its_error_on_stderr() {
    let Some(pwsh) = pwsh() else { return };
    let missing = std::env::temp_dir().join("crok-no-such-file-7f3a");
    let script = format!(
        "Get-Item -LiteralPath '{}' -ErrorAction Stop",
        missing.display()
    );
    let output = run(&pwsh, &script);
    assert_eq!(output.status.code(), Some(1), "{}", stdout(&output));
    assert!(
        stderr(&output).contains("crok-no-such-file-7f3a"),
        "the error names the path: {}",
        stderr(&output)
    );
    // An unknown command is an error too, not silence.
    let output = run(&pwsh, "Invoke-CrokNoSuchCommand");
    assert_eq!(output.status.code(), Some(1));
    assert!(
        stderr(&output).contains("Invoke-CrokNoSuchCommand"),
        "{}",
        stderr(&output)
    );
}

#[test]
fn environment_variables_reach_the_command() {
    let Some(pwsh) = pwsh() else { return };
    let invocation = shell::powershell_invocation(
        &pwsh.to_string_lossy(),
        r#"Write-Output "[$env:CROK_PWSH_PROBE]""#,
    );
    let output = run_in(
        &invocation,
        &std::env::temp_dir(),
        &[("CROK_PWSH_PROBE", "value with spaces; and $dollars")],
    );
    assert!(output.status.success(), "{}", stderr(&output));
    assert_eq!(stdout(&output), "[value with spaces; and $dollars]\n");
}

#[test]
fn the_command_runs_in_the_requested_folder() {
    let Some(pwsh) = pwsh() else { return };
    let dir = tempfile::tempdir().unwrap();
    let folder = dir.path().join("a folder with spaces");
    std::fs::create_dir(&folder).unwrap();
    std::fs::write(folder.join("marker.txt"), "x").unwrap();
    let invocation = shell::powershell_invocation(
        &pwsh.to_string_lossy(),
        "(Get-Location).Path; (Get-ChildItem -Name)",
    );
    let output = run_in(&invocation, &folder, &[]);
    assert!(output.status.success(), "{}", stderr(&output));
    let text = stdout(&output);
    let mut lines = text.lines();
    let reported = PathBuf::from(lines.next().expect("a location"));
    assert_eq!(
        dunce::canonicalize(&reported).unwrap(),
        dunce::canonicalize(&folder).unwrap()
    );
    assert_eq!(lines.collect::<Vec<_>>(), ["marker.txt"]);
}

#[test]
fn double_ampersand_chains_stop_at_the_first_failure() {
    let Some(pwsh) = pwsh() else { return };
    let output = run(&pwsh, "Write-Output one && Write-Output two");
    assert!(output.status.success(), "{}", stderr(&output));
    assert_eq!(stdout(&output), "one\ntwo\n");
    let output = run(
        &pwsh,
        "Get-Item -LiteralPath './crok-missing-4c1d' && Write-Output never",
    );
    assert!(!output.status.success());
    assert!(!stdout(&output).contains("never"), "{}", stdout(&output));
    // `;` runs on regardless, as in every PowerShell.
    let output = run(&pwsh, "Write-Output one; Write-Output two");
    assert_eq!(stdout(&output), "one\ntwo\n");
}

#[test]
fn stderr_and_unicode_come_back_apart_and_intact() {
    let Some(pwsh) = pwsh() else { return };
    // On Windows a console program's output is in the console's code page (OEM, not UTF-8) unless the
    // command asks for UTF-8; crok passes the command through as it is, so this test asks.
    let prelude = if cfg!(windows) {
        "[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false); "
    } else {
        ""
    };
    let output = run(
        &pwsh,
        &format!("{prelude}[Console]::Error.WriteLine('to-stderr'); Write-Output 'héllo ✓ 日本'"),
    );
    assert!(output.status.success(), "{}", stderr(&output));
    assert_eq!(stdout(&output), "héllo ✓ 日本\n");
    assert!(stderr(&output).contains("to-stderr"), "{}", stderr(&output));
    assert!(!stdout(&output).contains("to-stderr"));
}

#[test]
fn a_command_with_quotes_and_newlines_is_one_argument() {
    let Some(pwsh) = pwsh() else { return };
    let script = "$a = 'single \"double\" quotes'\nWrite-Output $a\nWrite-Output (1 + 2)";
    let output = run(&pwsh, script);
    assert!(output.status.success(), "{}", stderr(&output));
    assert_eq!(stdout(&output), "single \"double\" quotes\n3\n");
}

/// `CROK_SHELL=pwsh` selects PowerShell for the agent's commands, and the command line the shell tool builds runs
/// in it. The only test in this binary that reads the cached shell selection, so the variable it sets is the one
/// the cache sees.
#[test]
fn the_crok_shell_override_selects_powershell() {
    let Some(pwsh) = pwsh() else { return };
    // SAFETY: set before any shell selection is read in this process; no other test reads or writes it.
    unsafe { std::env::set_var("CROK_SHELL", "pwsh") };
    assert_eq!(shell::active_shell_name(), "pwsh");
    assert_eq!(
        shell::ampersand_semantics(),
        shell::AmpersandSemantics::PowerShellCore
    );
    assert_eq!(shell::chain_separator(), "&&");

    #[cfg(unix)]
    let invocation = {
        let found = shell::unix_powershell().expect("CROK_SHELL=pwsh finds pwsh");
        assert_eq!(
            dunce::canonicalize(found).unwrap(),
            dunce::canonicalize(&pwsh).unwrap()
        );
        shell::powershell_invocation(
            found,
            r#"Write-Output "PWSH-OK-$($PSVersionTable.PSVersion.Major)""#,
        )
    };
    #[cfg(windows)]
    let invocation = {
        let invocation = shell::shell_command_argv(
            r#"Write-Output "PWSH-OK-$($PSVersionTable.PSVersion.Major)""#,
        );
        assert_eq!(invocation.program, "pwsh", "pwsh is at {}", pwsh.display());
        invocation
    };
    let output = run_in(&invocation, &std::env::temp_dir(), &[]);
    assert!(output.status.success(), "{}", stderr(&output));
    assert!(
        stdout(&output).starts_with("PWSH-OK-"),
        "{}",
        stdout(&output)
    );
}

/// Windows PowerShell 5.1 has no `&&`; its commands chain with `;`, and exit codes still come back.
#[cfg(windows)]
#[test]
fn windows_powershell_runs_with_semicolons() {
    let Ok(powershell) = which::which("powershell.exe") else {
        eprintln!("skipped: powershell.exe is not on PATH");
        return;
    };
    let output = run(
        &powershell,
        "Write-Output one; Write-Output \"major-$($PSVersionTable.PSVersion.Major)\"; exit 4",
    );
    assert_eq!(output.status.code(), Some(4), "{}", stderr(&output));
    assert_eq!(stdout(&output), "one\nmajor-5\n");
    let output = run(&powershell, "Write-Output one && Write-Output two");
    assert!(
        !output.status.success(),
        "5.1 rejects `&&`: {}",
        stdout(&output)
    );
}
