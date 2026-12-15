//! End-to-end checks of headless crok (`crok -p`, for scripts and CI) against a scripted
//! OpenAI-compatible model: the answer on stdout, the session on disk, the agent loop running real
//! tools in a temp project, permission handling without a person to ask, model failures that must
//! end the run (never hang it), and `crok trace` on the sessions those runs left behind.
//! Runs on macOS, Linux and Windows (where the agent's shell is PowerShell).

mod common;

use std::time::Duration;

use common::*;
use serde_json::{Value, json};

/// The model's reply once a tool result is back: the result, so a test can read what the tool did.
fn after_tool(request: &ChatRequest) -> ModelTurn {
    let result = request.tool_results().pop().unwrap_or_default();
    ModelTurn::text(format!("TOOL RESULT >>> {result}"))
}

/// A model that calls `tool` once with `args` (filled out against the tool's schema), then answers
/// with the tool's result.
fn one_tool_model(tool: &'static str, args: Value) -> MockModel {
    MockModel::start(move |request| {
        if !request.is_agent_turn() {
            return ModelTurn::text("Mock title");
        }
        if request.last_role() == Some("tool") {
            return after_tool(request);
        }
        assert!(
            request.offers(tool),
            "crok did not offer `{tool}`; offered: {:?}",
            request.offered_tools()
        );
        ModelTurn::tool(tool, request.tool_args(tool, args.clone()))
    })
}

fn marker_command(path: &std::path::Path) -> String {
    // A redirect into a file is a write, which crok always asks about.
    format!("echo marker > '{}'", path.display())
}

// ── a plain prompt ────────────────────────────────────────────────────────────

/// `crok -p` prints the model's answer and exits 0; the request carried the configured model id and
/// key; nothing left loopback.
#[test]
fn prompt_prints_reply() {
    let model = MockModel::echo();
    let sandbox = Sandbox::with_model(&model);
    let run = sandbox.run(&["-p", "hello from the e2e suite"]);
    run.assert_success();
    assert_eq!(
        run.stdout.trim(),
        "Echo: hello from the e2e suite",
        "{}",
        run.describe()
    );

    let requests = model.agent_requests();
    assert_eq!(requests.len(), 1, "one prompt, one agent turn");
    let request = &requests[0].http;
    assert_eq!(request.header("authorization"), Some("Bearer e2e-test-key"));
    let body = request.json().unwrap();
    assert_eq!(body["model"], MOCK_MODEL_ID);
    assert_eq!(body["stream"], true);
    sandbox.assert_offline();
}

/// `--output-format json` reports the text, stop reason, session id and the model's usage, and the
/// session is on disk under `CROK_HOME` with the prompt and the answer in its history.
#[test]
fn json_output_and_session_persisted() {
    let model = MockModel::echo();
    let sandbox = Sandbox::with_model(&model);
    let run = sandbox.run(&["-p", "persist me", "--output-format", "json"]);
    run.assert_success();
    let result = run.stdout_json();
    assert_eq!(result["text"], "Echo: persist me", "{result}");
    assert_eq!(result["stopReason"], "end_turn", "{result}");
    assert_eq!(
        result["usage"]["input_tokens"], MOCK_PROMPT_TOKENS,
        "{result}"
    );
    assert_eq!(
        result["usage"]["output_tokens"], MOCK_COMPLETION_TOKENS,
        "{result}"
    );
    let session = result["sessionId"].as_str().expect("sessionId").to_owned();

    let dir = sandbox.session_dir(&session).unwrap_or_else(|| {
        panic!(
            "session {session} not under {}",
            sandbox.crok_home.display()
        )
    });
    let history = std::fs::read_to_string(dir.join("chat_history.jsonl")).expect("chat history");
    assert!(
        history.contains("persist me"),
        "prompt missing from the history"
    );
    assert!(
        history.contains("Echo: persist me"),
        "answer missing from the history"
    );
    let summary: Value =
        serde_json::from_str(&std::fs::read_to_string(dir.join("summary.json")).unwrap()).unwrap();
    assert!(
        summary.to_string().contains(&session),
        "summary.json should name its session: {summary}"
    );

    // The session can be continued: `--resume <id>` sends the earlier turn back to the model.
    let resumed = sandbox.run(&["-p", "second turn", "--resume", &session]);
    resumed.assert_success();
    assert_eq!(resumed.stdout.trim(), "Echo: second turn");
    let last = model.chat_bodies().pop().unwrap();
    assert!(
        last.to_string().contains("Echo: persist me"),
        "the resumed request should carry the earlier answer"
    );
    sandbox.assert_offline();
}

/// `--output-format streaming-json` emits one JSON object per line and ends with an `end` record
/// carrying the session id.
#[test]
fn streaming_json_lines() {
    let model = MockModel::echo();
    let sandbox = Sandbox::with_model(&model);
    let run = sandbox.run(&["-p", "stream please", "--output-format", "streaming-json"]);
    run.assert_success();
    let lines = run.stdout_json_lines();
    let end = lines.last().expect("at least one line");
    assert_eq!(end["type"], "end", "{end}");
    assert_eq!(end["stopReason"], "end_turn", "{end}");
    assert!(end["sessionId"].is_string(), "{end}");
    let text: Vec<&str> = lines
        .iter()
        .filter(|line| line["type"] == "text")
        .filter_map(|line| line["data"].as_str())
        .collect();
    assert!(
        text.len() > 1,
        "the answer should arrive in pieces:\n{}",
        run.describe()
    );
    assert_eq!(text.concat(), "Echo: stream please", "{}", run.describe());
    let usage = lines.iter().find(|line| line["type"] == "usage");
    assert_eq!(
        usage.map(|line| line["usage"]["output_tokens"].clone()),
        Some(json!(MOCK_COMPLETION_TOKENS)),
        "{}",
        run.describe()
    );
}

// ── the agent loop ────────────────────────────────────────────────────────────

/// The model asks to read a file in the project; crok really reads it (no permission needed) and
/// sends the contents back, and the final answer is printed.
#[test]
fn agent_reads_a_project_file() {
    let model = one_tool_model("read_file", json!({"target_file": "notes.txt"}));
    let sandbox = Sandbox::with_model(&model);
    std::fs::write(
        sandbox.project.join("notes.txt"),
        "the secret word is PELICAN-42\n",
    )
    .unwrap();

    let run = sandbox.run(&["-p", "what does notes.txt say?"]);
    run.assert_success();
    assert!(run.stdout.contains("TOOL RESULT >>>"), "{}", run.describe());
    assert!(
        run.stdout.contains("PELICAN-42"),
        "file contents never reached the model:\n{}",
        run.describe()
    );
    assert_eq!(model.agent_calls(), 2, "tool call, then the answer");
    sandbox.assert_offline();
}

/// The model runs several rounds of tools before answering; every round's result is sent back, in
/// order, and the run ends with the answer.
#[test]
fn agent_runs_multiple_rounds() {
    let model = MockModel::start(|request| {
        if !request.is_agent_turn() {
            return ModelTurn::text("Mock title");
        }
        let done = request.tool_results().len();
        if done < 3 {
            return ModelTurn::tool(
                "read_file",
                request.tool_args(
                    "read_file",
                    json!({"target_file": format!("step-{done}.txt")}),
                ),
            );
        }
        ModelTurn::text(format!(
            "All {done} steps read: {}",
            request.tool_results().join(" | ")
        ))
    });
    let sandbox = Sandbox::with_model(&model);
    for step in 0..3 {
        std::fs::write(
            sandbox.project.join(format!("step-{step}.txt")),
            format!("content of step {step}\n"),
        )
        .unwrap();
    }
    let run = sandbox.run(&["-p", "read the steps", "--output-format", "json"]);
    run.assert_success();
    let result = run.stdout_json();
    let text = result["text"].as_str().unwrap();
    assert!(text.starts_with("All 3 steps read"), "{result}");
    for step in 0..3 {
        assert!(
            text.contains(&format!("content of step {step}")),
            "{result}"
        );
    }
    assert_eq!(model.agent_calls(), 4);
}

/// Without a person to ask, headless crok refuses a command that needs permission: the command does
/// not run and the turn ends as cancelled. `--always-approve` lets the same command run.
#[test]
fn terminal_command_denied_unless_always_approve() {
    let sandbox_marker = |sandbox: &Sandbox| sandbox.project.join("marker.txt");
    let model_for = |marker: std::path::PathBuf| {
        let command = marker_command(&marker);
        one_tool_model("run_terminal_command", json!({"command": command}))
    };

    let sandbox = Sandbox::new();
    let marker = sandbox_marker(&sandbox);
    let model = model_for(marker.clone());
    sandbox.write_config(&model_config(&model.base_url(), ""));

    let denied = sandbox.run(&["-p", "run the marker command", "--output-format", "json"]);
    denied.assert_success();
    assert!(!marker.exists(), "the command ran without permission");
    assert_eq!(
        denied.stdout_json()["stopReason"],
        "cancelled",
        "{}",
        denied.describe()
    );

    let approved = sandbox.run(&["-p", "run the marker command", "--always-approve"]);
    approved.assert_success();
    assert_eq!(
        read_lf(&marker).as_deref(),
        Some("marker\n"),
        "--always-approve should have let the command run:\n{}",
        approved.describe()
    );
    assert!(
        approved.stdout.contains("TOOL RESULT >>>"),
        "{}",
        approved.describe()
    );
    sandbox.assert_offline();
}

/// `--allow` and `--deny` rules on a command that writes a file (`cp`), which headless crok refuses
/// by default: an allow rule lets it run, and a deny rule holds even with `--always-approve`.
#[test]
fn allow_and_deny_rules() {
    let sandbox = Sandbox::new();
    std::fs::write(sandbox.project.join("greeting.txt"), "hello\n").unwrap();
    let copy = sandbox.project.join("copy.txt");
    let model = one_tool_model(
        "run_terminal_command",
        json!({"command": "cp greeting.txt copy.txt"}),
    );
    sandbox.write_config(&model_config(&model.base_url(), ""));

    let refused = sandbox.run(&["-p", "copy the greeting", "--output-format", "json"]);
    refused.assert_success();
    assert_eq!(
        refused.stdout_json()["stopReason"],
        "cancelled",
        "{}",
        refused.describe()
    );
    assert!(!copy.exists(), "cp ran without permission");

    let denied = sandbox.run(&[
        "-p",
        "copy the greeting",
        "--always-approve",
        "--deny",
        "Bash(cp *)",
    ]);
    assert!(!denied.timed_out, "{}", denied.describe());
    assert!(
        !copy.exists(),
        "a --deny rule must beat --always-approve:\n{}",
        denied.describe()
    );

    let allowed = sandbox.run(&["-p", "copy the greeting", "--allow", "Bash(cp *)"]);
    allowed.assert_success();
    assert_eq!(
        std::fs::read_to_string(&copy).ok().as_deref(),
        Some("hello\n"),
        "an --allow rule should let the command run:\n{}",
        allowed.describe()
    );
    sandbox.assert_offline();
}

/// A model that edits `greeting.txt` with `search_replace`, or creates `created.txt` when asked to
/// create a file (an empty `old_string`).
fn editing_model() -> MockModel {
    MockModel::start(|request| {
        if !request.is_agent_turn() {
            return ModelTurn::text("Mock title");
        }
        if request.last_role() == Some("tool") {
            return after_tool(request);
        }
        let query = request.user_query();
        let args = if query.contains("create") {
            json!({"file_path": "created.txt", "old_string": "", "new_string": "made by crok\n"})
        } else {
            json!({"file_path": "greeting.txt", "old_string": "hello world", "new_string": "hello crok"})
        };
        ModelTurn::tool("search_replace", request.tool_args("search_replace", args))
    })
}

/// The model edits a file: refused by default, applied with an `Edit` allow rule or with the
/// Claude-compatible `defaultMode = "acceptEdits"`, and a new file is created through the same tool.
#[test]
fn agent_edits_and_creates_files() {
    let model = editing_model();
    let sandbox = Sandbox::with_model(&model);
    sandbox.git_init();
    let greeting = sandbox.project.join("greeting.txt");
    let reset = || std::fs::write(&greeting, "hello world\n").unwrap();

    reset();
    let refused = sandbox.run(&["-p", "edit the greeting", "--output-format", "json"]);
    refused.assert_success();
    assert_eq!(
        refused.stdout_json()["stopReason"],
        "cancelled",
        "{}",
        refused.describe()
    );
    assert_eq!(
        std::fs::read_to_string(&greeting).unwrap(),
        "hello world\n",
        "default mode must not edit without approval"
    );

    let allowed = sandbox.run(&["-p", "edit the greeting", "--allow", "Edit"]);
    allowed.assert_success();
    assert_eq!(
        std::fs::read_to_string(&greeting).unwrap(),
        "hello crok\n",
        "an Edit allow rule should apply the edit:\n{}",
        allowed.describe()
    );
    assert!(
        allowed.stdout.contains("TOOL RESULT >>>"),
        "{}",
        allowed.describe()
    );

    reset();
    let claude = sandbox.home.join(".claude");
    std::fs::create_dir_all(&claude).unwrap();
    std::fs::write(
        claude.join("settings.json"),
        r#"{"permissions": {"defaultMode": "acceptEdits"}}"#,
    )
    .unwrap();
    let accepted = sandbox.run(&["-p", "edit the greeting"]);
    accepted.assert_success();
    assert_eq!(
        std::fs::read_to_string(&greeting).unwrap(),
        "hello crok\n",
        "defaultMode acceptEdits should apply the edit:\n{}",
        accepted.describe()
    );
    std::fs::remove_dir_all(&claude).unwrap();

    let created = sandbox.run(&["-p", "create a file", "--always-approve"]);
    created.assert_success();
    assert_eq!(
        std::fs::read_to_string(sandbox.project.join("created.txt"))
            .ok()
            .as_deref(),
        Some("made by crok\n"),
        "{}",
        created.describe()
    );
    sandbox.assert_offline();
}

/// `--permission-mode acceptEdits` lets file edits run without a prompt, as the permissions guide
/// documents: the flag reaches the main session's permission rules the way a settings
/// `defaultMode: acceptEdits` does, not only the agent definitions.
#[test]
fn permission_mode_accept_edits_flag_applies_edits() {
    let model = editing_model();
    let sandbox = Sandbox::with_model(&model);
    sandbox.git_init();
    let greeting = sandbox.project.join("greeting.txt");
    std::fs::write(&greeting, "hello world\n").unwrap();
    let run = sandbox.run(&[
        "-p",
        "edit the greeting",
        "--permission-mode",
        "acceptEdits",
    ]);
    run.assert_success();
    assert_eq!(
        std::fs::read_to_string(&greeting).unwrap(),
        "hello crok\n",
        "{}",
        run.describe()
    );
}

/// `--permission-mode` outranks a settings `defaultMode`, in both directions: `default` keeps the
/// edit behind a prompt over a settings `acceptEdits`, and `acceptEdits` applies it over `dontAsk`.
#[test]
fn permission_mode_flag_outranks_settings_default_mode() {
    let model = editing_model();
    let sandbox = Sandbox::with_model(&model);
    sandbox.git_init();
    let greeting = sandbox.project.join("greeting.txt");
    let claude = sandbox.home.join(".claude");
    std::fs::create_dir_all(&claude).unwrap();
    let settings_mode = |mode: &str| {
        std::fs::write(
            claude.join("settings.json"),
            format!(r#"{{"permissions": {{"defaultMode": "{mode}"}}}}"#),
        )
        .unwrap();
    };

    std::fs::write(&greeting, "hello world\n").unwrap();
    settings_mode("acceptEdits");
    let held = sandbox.run(&[
        "-p",
        "edit the greeting",
        "--output-format",
        "json",
        "--permission-mode",
        "default",
    ]);
    held.assert_success();
    assert_eq!(
        held.stdout_json()["stopReason"],
        "cancelled",
        "{}",
        held.describe()
    );
    assert_eq!(
        std::fs::read_to_string(&greeting).unwrap(),
        "hello world\n",
        "--permission-mode default must outrank settings acceptEdits:\n{}",
        held.describe()
    );

    settings_mode("dontAsk");
    let applied = sandbox.run(&[
        "-p",
        "edit the greeting",
        "--permission-mode",
        "acceptEdits",
    ]);
    applied.assert_success();
    assert_eq!(
        std::fs::read_to_string(&greeting).unwrap(),
        "hello crok\n",
        "--permission-mode acceptEdits must outrank settings dontAsk:\n{}",
        applied.describe()
    );
    sandbox.assert_offline();
}

// ── failures end the run ──────────────────────────────────────────────────────

/// Retries off, so each failure is reported at once: `CROK_MAX_RETRIES` (the sampler's) and
/// `CROK_TURN_TRANSIENT_RETRY` (the turn's resubmits).
fn no_retries(sandbox: &mut Sandbox) {
    sandbox.set_env("CROK_MAX_RETRIES", "0");
    sandbox.set_env("CROK_TURN_TRANSIENT_RETRY", "0");
}

/// A failed run: non-zero exit, well inside the deadline, with the error on stderr.
#[track_caller]
fn assert_failed_fast(run: &Finished, needles: &[&str]) {
    assert!(!run.timed_out, "crok hung:\n{}", run.describe());
    assert_ne!(
        run.code,
        Some(0),
        "crok reported success:\n{}",
        run.describe()
    );
    assert!(
        run.elapsed < Duration::from_secs(45),
        "took {:?} to give up:\n{}",
        run.elapsed,
        run.describe()
    );
    let stderr = run.stderr.to_lowercase();
    assert!(
        needles.iter().any(|n| stderr.contains(&n.to_lowercase())),
        "stderr should mention one of {needles:?}:\n{}",
        run.describe()
    );
}

/// A 401 from the model is not retried: the run fails at once and says the key was refused.
#[test]
fn model_401_fails_without_retry() {
    let model = MockModel::start(|_| {
        ModelTurn::Http(HttpReply::status(
            401,
            json!({"error": {"message": "Incorrect API key provided", "type": "invalid_request_error"}}),
        ))
    });
    let sandbox = Sandbox::with_model(&model);
    let run = sandbox.run(&["-p", "hello"]);
    assert_failed_fast(&run, &["401", "unauthorized", "api key", "authentication"]);
    assert_eq!(model.agent_calls(), 1, "a 401 is not retried");
    sandbox.assert_offline();
}

/// A 500 with retries off fails the run with the status in the message.
#[test]
fn model_500_fails_with_status() {
    let model = MockModel::start(|_| {
        ModelTurn::Http(HttpReply::status(
            500,
            json!({"error": {"message": "the mock model fell over"}}),
        ))
    });
    let mut sandbox = Sandbox::with_model(&model);
    no_retries(&mut sandbox);
    let run = sandbox.run(&["-p", "hello"]);
    assert_failed_fast(&run, &["500", "fell over", "internal server error"]);
}

/// With the default retry policy one 500 is retried and the run then succeeds.
#[test]
fn model_500_once_is_retried() {
    let model = MockModel::start({
        let calls = std::sync::atomic::AtomicUsize::new(0);
        move |request| {
            if request.is_agent_turn()
                && calls.fetch_add(1, std::sync::atomic::Ordering::SeqCst) == 0
            {
                return ModelTurn::Http(HttpReply::status(
                    500,
                    json!({"error": {"message": "transient"}}),
                ));
            }
            ModelTurn::text("recovered")
        }
    });
    let sandbox = Sandbox::with_model(&model);
    let run = sandbox.run(&["-p", "hello"]);
    run.assert_success();
    assert_eq!(run.stdout.trim(), "recovered", "{}", run.describe());
    assert!(model.agent_calls() >= 2);
}

/// A stream that is not SSE JSON (garbage, then the connection closes) fails the run.
#[test]
fn malformed_stream_fails() {
    let model = MockModel::start(|_| {
        ModelTurn::Http(HttpReply::Sse {
            events: vec![
                "data: {\"id\": \"x\", \"choices\": [{\"delta\": {\"content\": \"par".into(),
                "\n\ndata: this is not json at all\n\n".into(),
            ],
            delay: Duration::from_millis(5),
        })
    });
    let mut sandbox = Sandbox::with_model(&model);
    no_retries(&mut sandbox);
    let run = sandbox.run(&["-p", "hello"]);
    assert_failed_fast(&run, &["error", "decode", "parse", "stream", "json"]);
}

/// The model's connection is dropped before any answer: the run fails.
#[test]
fn model_hangup_fails() {
    let model = MockModel::start(|_| ModelTurn::Http(HttpReply::Hangup));
    let mut sandbox = Sandbox::with_model(&model);
    no_retries(&mut sandbox);
    let run = sandbox.run(&["-p", "hello"]);
    assert_failed_fast(&run, &["error"]);
}

/// Nothing listens at the model's address: the run fails and names the URL it could not reach.
#[test]
fn connection_refused_fails_and_names_the_url() {
    let dead = MockHttp::start(|_| HttpReply::Hangup);
    let url = format!("{}/v1", dead.url());
    drop(dead);
    let mut sandbox = Sandbox::new();
    sandbox.write_config(&model_config(&url, ""));
    no_retries(&mut sandbox);
    let run = sandbox.run(&["-p", "hello"]);
    assert_failed_fast(&run, &[&url]);
    sandbox.assert_offline();
}

/// With no model configured and no provider key, headless crok refuses at once with how to sign in,
/// without falling back to any built-in service.
#[test]
fn no_credentials_fails_with_sign_in_help() {
    let sandbox = Sandbox::new();
    let run = sandbox.run(&["-p", "hello"]);
    assert_failed_fast(&run, &["not signed in", "no model provider"]);
    assert!(run.stderr.contains("crok login"), "{}", run.describe());
    sandbox.assert_offline();
}

// ── crok trace ────────────────────────────────────────────────────────────────

/// `crok trace view <session> --format html` writes one self-contained page (no external scripts,
/// styles or images) that carries the session's turns and tool calls; `--format json` exposes the
/// same counts; an exported bundle opens the same way; and none of it touches the network.
#[test]
fn trace_view_html_and_json_for_a_headless_session() {
    let model = one_tool_model("read_file", json!({"target_file": "notes.txt"}));
    let sandbox = Sandbox::with_model(&model);
    std::fs::write(
        sandbox.project.join("notes.txt"),
        "TRACE-ME-7 is in the file\n",
    )
    .unwrap();
    let run = sandbox.run(&[
        "-p",
        "read notes.txt for the trace",
        "--output-format",
        "json",
    ]);
    run.assert_success();
    let session = run.stdout_json()["sessionId"].as_str().unwrap().to_owned();

    let html_path = sandbox.root().join("trace.html");
    let html_run = sandbox.run(&[
        "trace",
        "view",
        &session,
        "--format",
        "html",
        "-o",
        html_path.to_str().unwrap(),
    ]);
    html_run.assert_success();
    assert!(
        html_run.stderr.contains("Trace saved to"),
        "{}",
        html_run.describe()
    );
    let html = std::fs::read_to_string(&html_path).expect("html written");
    assert!(html.starts_with("<!DOCTYPE html") || html.starts_with("<!doctype html"));
    for external in [
        "<script src=",
        "<link ",
        "src=\"http",
        "href=\"http",
        "@import",
        "url(http",
    ] {
        assert!(
            !html.contains(external),
            "the trace page must be self-contained, found `{external}`"
        );
    }
    assert!(html.contains("id=\"trace-data\""));
    for content in [
        session.as_str(),
        "read_file",
        "TRACE-ME-7",
        "read notes.txt for the trace",
    ] {
        assert!(
            html.contains(content),
            "`{content}` missing from the trace page"
        );
    }
    // Trace data is data: no raw `</script>` from recorded content can end the data element early.
    let payload = html
        .split("id=\"trace-data\">")
        .nth(1)
        .and_then(|rest| rest.split("</script>").next())
        .expect("trace data element");
    let data: Value = serde_json::from_str(payload).expect("embedded trace data is JSON");
    assert_eq!(data["session_id"], session.as_str());

    let json_run = sandbox.run(&["trace", "view", &session, "--format", "json", "-o", "-"]);
    json_run.assert_success();
    let trace = json_run.stdout_json();
    assert_eq!(trace["session_id"], session.as_str());
    assert!(
        trace["summary"]["turn_count"].as_u64() >= Some(1),
        "{}",
        trace["summary"]
    );
    assert!(
        trace["summary"]["tool_count"].as_u64() >= Some(1),
        "{}",
        trace["summary"]
    );
    assert_eq!(trace["summary"]["error_count"], 0, "{}", trace["summary"]);
    assert!(
        trace["tools"].to_string().contains("read_file"),
        "the tool call should be in the trace's tools"
    );

    // The legacy export writes a bundle locally; the viewer reads the bundle like the session.
    let bundle = sandbox.root().join("bundle.tar.gz");
    let export = sandbox.run(&["trace", &session, "--local", "-o", bundle.to_str().unwrap()]);
    export.assert_success();
    assert!(bundle.is_file(), "{}", export.describe());
    let from_bundle = sandbox.run(&[
        "trace",
        "view",
        bundle.to_str().unwrap(),
        "--format",
        "json",
        "-o",
        "-",
    ]);
    from_bundle.assert_success();
    let bundled = from_bundle.stdout_json();
    assert_eq!(bundled["session_id"], session.as_str());
    assert_eq!(
        bundled["summary"]["tool_count"],
        trace["summary"]["tool_count"]
    );

    sandbox.assert_offline();
}

/// `crok trace view` on an id that does not exist fails with a message naming it.
#[test]
fn trace_view_unknown_session_fails() {
    let sandbox = Sandbox::new();
    let run = sandbox.run(&[
        "trace",
        "view",
        "no-such-session-id",
        "--format",
        "json",
        "-o",
        "-",
    ]);
    assert_eq!(run.code, Some(1), "{}", run.describe());
    assert!(
        run.stderr.contains("no-such-session-id"),
        "{}",
        run.describe()
    );
    assert!(run.stderr.contains("not found"), "{}", run.describe());
    sandbox.assert_offline();
}
