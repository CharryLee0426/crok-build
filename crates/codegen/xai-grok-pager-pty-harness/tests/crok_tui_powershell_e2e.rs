//! crok's TUI in a real terminal (a PTY on macOS and Linux, ConPTY on Windows) with its shell set
//! to PowerShell (`CROK_SHELL=pwsh`): a `!` command typed into the composer runs in PowerShell 7,
//! its output and the `Run (user)` chrome render, a failing command's exit code is recorded, and crok
//! still quits cleanly. On Windows pwsh is also what crok picks with no override at all.
//!
//! Needs `pwsh` on `PATH` (skipped with a note when missing) and spawns the real binary, so it is
//! opt-in like the crate's other PTY families:
//!
//! ```bash
//! PAGER_BINARY=<target-dir>/debug/xai-grok-pager \
//!   cargo test -p xai-grok-pager-pty-harness --test crok_tui_powershell_e2e -- --ignored
//! ```
//!
//! On Windows `PAGER_BINARY` names `xai-grok-pager.exe`.

use std::time::Duration;

use anyhow::{Context, Result, ensure};
use xai_grok_pager_pty_harness::{ContentController, PtyHarness, keys, pager_binary};

const ROWS: u16 = 50;
const COLS: u16 = 140;
const READY_SENTINEL: &str = "PWSHTUIREADY";
/// Typed into the composer. The marker is joined at run time, so the echo of the typed line never
/// contains it and only PowerShell's output can.
const VERSION_COMMAND: &str =
    r#"! Write-Output ("PWSH" + "-TUI-" + $PSVersionTable.PSVersion.Major)"#;
const VERSION_MARKER: &str = "PWSH-TUI-";
const FAILING_COMMAND: &str = r#"! Write-Output ("PWSH" + "-FAIL-" + "SEEN"); exit 5"#;
const FAILING_MARKER: &str = "PWSH-FAIL-SEEN";

fn have_pwsh() -> bool {
    let found = std::process::Command::new("pwsh")
        .args(["-NoProfile", "-NonInteractive", "-Command", "exit 0"])
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .status()
        .is_ok_and(|status| status.success());
    if !found {
        eprintln!("skipped: pwsh (PowerShell 7) is not on PATH");
    }
    found
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
#[ignore] // opt-in: spawns the real binary in a PTY (see the module docs)
async fn bang_commands_run_in_powershell() {
    if !have_pwsh() {
        return;
    }
    run().await.expect("crok TUI PowerShell flow");
}

async fn run() -> Result<()> {
    let content = ContentController::start()
        .await
        .context("start mock model")?;
    content.set_response(format!("{READY_SENTINEL} session ready."));

    let project = tempfile::tempdir().context("project dir")?;
    std::fs::create_dir_all(project.path().join(".git")).context("create .git")?;
    let cwd = dunce::canonicalize(project.path()).context("canonicalize project")?;
    let binary = pager_binary().context("resolve the crok binary")?;
    let mut tui = PtyHarness::spawn_with_content_env_in_dir(
        &binary,
        ROWS,
        COLS,
        &content,
        &[],
        &[("CROK_SHELL", "pwsh")],
        Some(cwd.as_path()),
    )
    .context("spawn crok in a PTY")?;
    // ConPTY asks the terminal where the cursor is (ESC[6n) as it starts and draws nothing until it
    // hears back, so on Windows the harness answers like a real terminal.
    if cfg!(windows) {
        tui.set_respond_to_queries(true);
    }

    tui.wait_for_text("Quit", Duration::from_secs(30))
        .context("welcome screen")?;

    // A first turn starts the session, so `!` commands run through the session's shell tool.
    tui.inject_keys(b"hello").context("type prompt")?;
    tui.inject_keys(keys::ENTER).context("submit prompt")?;
    tui.wait_for_text(READY_SENTINEL, Duration::from_secs(30))
        .with_context(|| format!("first reply\n{}", tui.screen_contents()))?;
    tui.wait_for_turn_idle(Duration::from_secs(15))
        .context("turn idle")?;

    tui.inject_keys(VERSION_COMMAND.as_bytes())
        .context("type the ! command")?;
    tui.inject_keys(keys::ENTER).context("run the ! command")?;
    tui.wait_for_text(VERSION_MARKER, Duration::from_secs(60))
        .with_context(|| format!("PowerShell output on screen\n{}", tui.screen_contents()))?;
    tui.wait_for_text("Run (user)", Duration::from_secs(15))
        .with_context(|| format!("Run (user) chrome\n{}", tui.screen_contents()))?;
    let screen = tui.screen_contents();
    let major: u32 = screen
        .split(VERSION_MARKER)
        .nth(1)
        .map(|rest| {
            rest.chars()
                .take_while(char::is_ascii_digit)
                .collect::<String>()
        })
        .and_then(|digits| digits.parse().ok())
        .with_context(|| format!("no version after the marker:\n{screen}"))?;
    ensure!(
        major >= 7,
        "PowerShell 7 or later ran the command:\n{screen}"
    );
    ensure!(!screen.contains("panicked"), "crok panicked:\n{screen}");

    tui.inject_keys(FAILING_COMMAND.as_bytes())
        .context("type the failing ! command")?;
    tui.inject_keys(keys::ENTER)
        .context("run the failing ! command")?;
    tui.wait_for_text(FAILING_MARKER, Duration::from_secs(60))
        .with_context(|| format!("failing command output\n{}", tui.screen_contents()))?;
    // PowerShell's exit code is what the session records for the run.
    let deadline = std::time::Instant::now() + Duration::from_secs(15);
    let recorded = loop {
        let found = files_under(content.sandbox().grok_home())
            .into_iter()
            .filter(|path| path.file_name().is_some_and(|name| name == "updates.jsonl"))
            .any(|path| {
                std::fs::read_to_string(&path).is_ok_and(|text| {
                    text.lines().any(|line| {
                        line.contains(FAILING_MARKER) && line.contains("\"exit_code\":5")
                    })
                })
            });
        if found || std::time::Instant::now() >= deadline {
            break found;
        }
        tokio::time::sleep(Duration::from_millis(200)).await;
    };
    ensure!(
        recorded,
        "the session should record exit code 5 for the failing run\n{}",
        tui.screen_contents()
    );

    tui.quit().context("clean quit")?;
    Ok(())
}

/// Every file under `dir`, recursively.
fn files_under(dir: &std::path::Path) -> Vec<std::path::PathBuf> {
    let mut found = Vec::new();
    let Ok(entries) = std::fs::read_dir(dir) else {
        return found;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            found.extend(files_under(&path));
        } else {
            found.push(path);
        }
    }
    found
}
