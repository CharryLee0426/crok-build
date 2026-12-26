//! End-to-end checks that crok's agent runs its shell commands in PowerShell when `CROK_SHELL` (or
//! `GROK_SHELL`) names it: headless crok against a scripted model whose only move is to call the
//! shell tool with a PowerShell command, then repeat what the tool returned. The command's output
//! must reach the model, the final answer and the saved transcript; a PowerShell failure must come
//! back as a failure with its exit code; and the model must be told it is talking to PowerShell.
//!
//! Needs `pwsh` (PowerShell 7) on `PATH`: on macOS and Linux nothing else would run the command, and
//! on Windows it is the shell crok picks first. Each test says so and passes when it is missing.
//!
//! ```bash
//! cargo test -p xai-grok-pager-bin --test powershell_e2e
//! ```

mod common;

use common::*;
use serde_json::{Value, json};

/// The command the model runs: PowerShell-only syntax (a subexpression over `$PSVersionTable`), so
/// bash or sh could not print the marker.
const PWSH_COMMAND: &str = r#"Write-Output "PWSH-OK-$($PSVersionTable.PSVersion.Major)""#;

/// Whether `pwsh` is installed; says why a test is skipped when it is not.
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

/// A model that runs `command` in the shell tool once, then answers with what the tool returned.
fn shell_model(command: &'static str) -> MockModel {
    MockModel::start(move |request| {
        if !request.is_agent_turn() {
            return ModelTurn::text("Mock title");
        }
        if request.last_role() == Some("tool") {
            let result = request.tool_results().pop().unwrap_or_default();
            return ModelTurn::text(format!("TOOL RESULT >>> {result}"));
        }
        assert!(
            request.offers("run_terminal_command"),
            "crok did not offer its shell tool; offered: {:?}",
            request.offered_tools()
        );
        let args = request.tool_args("run_terminal_command", json!({"command": command}));
        ModelTurn::tool("run_terminal_command", args)
    })
}

/// The major version in the first `PWSH-OK-<major>` marker in `text` with a major version of 7 or
/// later (the command itself, `PWSH-OK-$(...)`, is skipped).
fn pwsh_marker(text: &str) -> Option<u32> {
    text.match_indices("PWSH-OK-").find_map(|(at, marker)| {
        let digits: String = text[at + marker.len()..]
            .chars()
            .take_while(char::is_ascii_digit)
            .collect();
        digits.parse().ok().filter(|major| *major >= 7)
    })
}

/// Runs the PowerShell marker command under `variable=value` and checks it end to end.
fn marker_reaches_model_answer_and_transcript(variable: &str, value: &str) {
    let model = shell_model(PWSH_COMMAND);
    let mut sandbox = Sandbox::with_model(&model);
    sandbox.set_env(variable, value);

    let run = sandbox.run(&[
        "-p",
        "print the PowerShell version marker",
        "--always-approve",
        "--output-format",
        "json",
    ]);
    run.assert_success();
    let result = run.stdout_json();
    assert_eq!(result["stopReason"], "end_turn", "{}", run.describe());

    // The tool result the model got back carries PowerShell's output.
    let requests = model.agent_requests();
    let tool_results: Vec<String> = requests
        .iter()
        .flat_map(ChatRequest::tool_results)
        .collect();
    assert!(
        tool_results.iter().any(|text| pwsh_marker(text).is_some()),
        "PowerShell's output never reached the model: {tool_results:?}\n{}",
        run.describe()
    );
    assert!(
        !tool_results
            .iter()
            .any(|text| text.contains("$PSVersionTable")),
        "the command was echoed back unrun (not PowerShell?): {tool_results:?}"
    );

    // The model is told which shell its commands run in.
    let first = requests[0].body.to_string().to_lowercase();
    assert!(
        first.contains("shell: ") && first.contains("pwsh"),
        "the model should be told its shell is PowerShell"
    );

    // The final answer repeats it, and the saved transcript holds it.
    let text = result["text"].as_str().unwrap_or_default();
    assert!(
        text.starts_with("TOOL RESULT >>>") && pwsh_marker(text).is_some(),
        "{}",
        run.describe()
    );
    let session = result["sessionId"].as_str().expect("sessionId");
    let dir = sandbox
        .session_dir(session)
        .unwrap_or_else(|| panic!("session {session} not saved"));
    let history = std::fs::read_to_string(dir.join("chat_history.jsonl")).expect("chat history");
    assert!(
        pwsh_marker(&history).is_some(),
        "the transcript should hold PowerShell's output"
    );
    assert!(
        history.contains("PSVersionTable"),
        "the transcript should hold the command"
    );
    sandbox.assert_offline();
}

/// `CROK_SHELL=pwsh`: the shell tool runs the command in PowerShell 7.
#[test]
fn crok_shell_runs_the_tool_in_powershell() {
    if !have_pwsh() {
        return;
    }
    marker_reaches_model_answer_and_transcript("CROK_SHELL", "pwsh");
}

/// `GROK_SHELL=pwsh`, the existing name, works the same.
#[test]
fn grok_shell_runs_the_tool_in_powershell() {
    if !have_pwsh() {
        return;
    }
    marker_reaches_model_answer_and_transcript("GROK_SHELL", "pwsh");
}

/// A failing PowerShell command is reported as a failure, with its exit code and its error output,
/// and crok's run still ends normally.
#[test]
fn a_failing_powershell_command_comes_back_as_a_failure() {
    if !have_pwsh() {
        return;
    }
    let model = shell_model(
        "Write-Output PWSH-BEFORE-FAIL; [Console]::Error.WriteLine('PWSH-STDERR'); exit 3",
    );
    let mut sandbox = Sandbox::with_model(&model);
    sandbox.set_env("CROK_SHELL", "pwsh");
    let run = sandbox.run(&[
        "-p",
        "run a failing command",
        "--always-approve",
        "--output-format",
        "json",
    ]);
    run.assert_success();
    let tool_results: Vec<String> = model
        .agent_requests()
        .iter()
        .flat_map(ChatRequest::tool_results)
        .collect();
    let result = tool_results
        .iter()
        .find(|text| text.contains("PWSH-BEFORE-FAIL"))
        .unwrap_or_else(|| panic!("no tool result with the output: {tool_results:?}"));
    assert!(
        result.contains("exit: 3"),
        "the exit code should be reported: {result}"
    );
    assert!(
        result.contains("PWSH-STDERR"),
        "stderr should be reported: {result}"
    );
    let answer: Value = run.stdout_json();
    assert_eq!(answer["stopReason"], "end_turn", "{}", run.describe());
    sandbox.assert_offline();
}
