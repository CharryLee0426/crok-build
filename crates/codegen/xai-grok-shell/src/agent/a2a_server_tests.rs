//! Tests for the `crok a2a serve` server. The executor runs `/bin/sh` as its "crok" binary, so
//! `sh agent -p <prompt> [--model <model>]` reads a stand-in script named `agent` from the task's
//! working directory: a real child process, without executing a file the test just wrote.

use std::path::Path;
use std::time::Duration;

use serde_json::{Value, json};
use xai_grok_tools::implementations::grok_build::a2a_team::{
    A2aTeamInput, A2aTeamOutput, A2aTeamTool,
};
use xai_grok_tools::notification::types::{ToolNotification, ToolNotificationHandle};
use xai_grok_tools::types::resources::{NotificationHandle, Resources, SharedResources};
use xai_tool_runtime::Tool as _;

use super::*;

/// Stands in for `crok agent -p <prompt> [--model <model>]`: some prompts fail in different
/// ways; the rest are answered with what the agent was given.
const FAKE_AGENT: &str = r#"prompt=$2
case "$prompt" in
  *crash-loud*) echo "half an answer"; echo "model refused the request" >&2; exit 2 ;;
  *crash-stdout*) echo "only stdout says why"; exit 3 ;;
  *crash-silent*) exit 4 ;;
  *say-nothing*) exit 0 ;;
  *slow*) sleep 1; echo late > done.txt; echo "late answer"; exit 0 ;;
esac
printf 'prompt=%s\n' "$prompt"
printf 'argc=%s flag=%s model=%s\n' "$#" "$1" "${4:-none}"
printf 'bridge=%s dir=%s\n' "$CROK_REMOTE_BRIDGE" "$(basename "$(pwd -P)")"
"#;

/// A working directory holding the stand-in agent.
fn workdir() -> tempfile::TempDir {
    let dir = tempfile::tempdir().unwrap();
    std::fs::write(dir.path().join("agent"), FAKE_AGENT).unwrap();
    dir
}

fn dir_name(dir: &Path) -> String {
    dir.file_name().unwrap().to_string_lossy().into_owned()
}

async fn serve(
    cwd: &Path,
    model: Option<&str>,
    auth_token: Option<&str>,
    crok_binary: &str,
) -> A2aServerHandle {
    let config = A2aServerConfig {
        bind_addr: "127.0.0.1:0".to_string(),
        agent_name: "Crok teammate".to_string(),
        agent_description: "Runs crok agent turns".to_string(),
        auth_token: auth_token.map(str::to_owned),
        ..Default::default()
    };
    let executor = Arc::new(SubprocessCrokA2aExecutor {
        crok_binary: crok_binary.into(),
        cwd: cwd.to_path_buf(),
        model: model.map(str::to_owned),
    });
    A2aServerHandle::start(config, executor).await.unwrap()
}

#[allow(clippy::disallowed_methods)] // loopback-only test client
fn http() -> reqwest::Client {
    reqwest::Client::new()
}

/// One JSON-RPC call; returns the HTTP status and the reply body.
async fn rpc(
    server: &A2aServerHandle,
    method: &str,
    params: Value,
    headers: &[(&str, &str)],
) -> (u16, Value) {
    let mut request = http()
        .post(format!("http://{}/a2a/v1", server.local_addr))
        .json(&json!({ "jsonrpc": "2.0", "id": 7, "method": method, "params": params }));
    for (name, value) in headers {
        request = request.header(*name, *value);
    }
    let response = request.send().await.unwrap();
    let status = response.status().as_u16();
    (status, response.json().await.unwrap())
}

/// Sends `text` as a user message and waits for the task to finish; returns the task.
async fn ask(server: &A2aServerHandle, text: &str) -> Value {
    let (status, reply) = rpc(
        server,
        "message/send",
        json!({ "message": { "role": "user", "parts": [{ "kind": "text", "text": text }] } }),
        &[],
    )
    .await;
    assert_eq!(status, 200, "{reply}");
    reply["result"].clone()
}

fn status_text(task: &Value) -> &str {
    task["status"]["message"]["parts"][0]["text"]
        .as_str()
        .unwrap_or_default()
}

/// A prompt runs as `crok agent -p <prompt> --model <model>` in the configured directory with
/// the remote bridge off, and its trimmed output comes back as the task's artifact and message.
#[cfg(unix)]
#[tokio::test]
async fn a_prompt_runs_a_headless_agent_turn_in_the_working_directory() {
    let dir = workdir();
    let server = serve(dir.path(), Some("grok-x"), None, "/bin/sh").await;
    let task = ask(&server, "review the diff").await;
    assert_eq!(task["status"]["state"], "completed", "{task}");
    let expected = format!(
        "prompt=review the diff\nargc=4 flag=-p model=grok-x\nbridge=0 dir={}",
        dir_name(dir.path())
    );
    assert_eq!(status_text(&task), expected);
    let artifact = &task["artifacts"][0];
    assert_eq!(artifact["name"], "response");
    assert_eq!(artifact["description"], "Crok agent response");
    assert_eq!(artifact["parts"][0]["text"], json!(expected));
}

/// Without a model no `--model` is passed; a prompt full of shell syntax arrives as one argument,
/// unexpanded; several text parts are joined into one prompt.
#[cfg(unix)]
#[tokio::test]
async fn prompts_are_passed_as_one_argument_without_a_model() {
    let dir = workdir();
    let server = serve(dir.path(), None, None, "/bin/sh").await;
    let task = ask(&server, "it's $(echo pwned) `uname` ; exit 9").await;
    assert_eq!(task["status"]["state"], "completed", "{task}");
    let text = status_text(&task);
    assert!(
        text.starts_with("prompt=it's $(echo pwned) `uname` ; exit 9\nargc=2 flag=-p model=none\n"),
        "{text}"
    );

    let (_, reply) = rpc(
        &server,
        "message/send",
        json!({ "message": { "role": "user", "parts": [
            { "kind": "text", "text": "first" },
            { "kind": "data", "data": { "ignored": true } },
            { "kind": "text", "text": "second" }
        ] } }),
        &[],
    )
    .await;
    assert!(
        status_text(&reply["result"]).starts_with("prompt=first\nsecond\n"),
        "{reply}"
    );
}

/// A failed turn fails the task with what the agent said: stderr first, then stdout, then the
/// exit status; a turn that printed nothing still completes, saying so.
#[cfg(unix)]
#[tokio::test]
async fn failed_and_silent_turns_say_what_happened() {
    let dir = workdir();
    let server = serve(dir.path(), None, None, "/bin/sh").await;

    let loud = ask(&server, "crash-loud").await;
    assert_eq!(loud["status"]["state"], "failed");
    assert_eq!(status_text(&loud), "model refused the request");
    assert!(loud.get("artifacts").is_none(), "{loud}");

    let stdout = ask(&server, "crash-stdout").await;
    assert_eq!(stdout["status"]["state"], "failed");
    assert_eq!(status_text(&stdout), "only stdout says why");

    let silent = ask(&server, "crash-silent").await;
    assert_eq!(silent["status"]["state"], "failed");
    let why = status_text(&silent);
    assert!(why.starts_with("crok agent exited with status"), "{why}");
    assert!(why.contains('4'), "{why}");

    let quiet = ask(&server, "say-nothing").await;
    assert_eq!(quiet["status"]["state"], "completed");
    assert_eq!(status_text(&quiet), "(completed with no text output)");
}

/// A message without text fails at once, before any agent is started.
#[cfg(unix)]
#[tokio::test]
async fn an_empty_prompt_fails_without_running_the_agent() {
    let dir = workdir();
    let server = serve(dir.path(), None, None, "/nonexistent/crok").await;
    let task = ask(&server, "   ").await;
    assert_eq!(task["status"]["state"], "failed");
    assert_eq!(status_text(&task), "Empty A2A prompt message");
}

/// An agent binary that cannot be started fails the task with the reason.
#[cfg(unix)]
#[tokio::test]
async fn a_missing_agent_binary_fails_the_task() {
    let dir = workdir();
    let server = serve(dir.path(), None, None, "/nonexistent/crok").await;
    let task = ask(&server, "hello").await;
    assert_eq!(task["status"]["state"], "failed");
    let why = status_text(&task);
    assert!(
        why.starts_with("Task execution failed: server error: failed to spawn crok agent:"),
        "{why}"
    );
}

/// A task canceled while its turn runs stays canceled: the late answer is dropped.
#[cfg(unix)]
#[tokio::test]
async fn a_canceled_task_ignores_the_late_answer() {
    let dir = workdir();
    let server = serve(dir.path(), None, None, "/bin/sh").await;
    let (_, reply) = rpc(
        &server,
        "message/send",
        json!({
            "message": { "role": "user", "parts": [{ "kind": "text", "text": "slow job" }] },
            "configuration": { "blocking": false }
        }),
        &[],
    )
    .await;
    let task_id = reply["result"]["id"].as_str().unwrap().to_string();
    let (_, canceled) = rpc(&server, "tasks/cancel", json!({ "id": task_id }), &[]).await;
    assert_eq!(
        canceled["result"]["status"]["state"], "canceled",
        "{canceled}"
    );

    let done = dir.path().join("done.txt");
    let deadline = std::time::Instant::now() + Duration::from_secs(20);
    while !done.exists() {
        assert!(std::time::Instant::now() < deadline, "the turn never ended");
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
    for _ in 0..10 {
        tokio::time::sleep(Duration::from_millis(50)).await;
        let (_, got) = rpc(&server, "tasks/get", json!({ "id": task_id }), &[]).await;
        assert_eq!(got["result"]["status"]["state"], "canceled", "{got}");
        assert!(got["result"].get("artifacts").is_none(), "{got}");
    }
}

/// `start_a2a_server` publishes a card with the configured name, description and public URL, and
/// requires the token for JSON-RPC calls while the card stays public.
#[tokio::test]
async fn the_served_card_and_token_follow_the_options() {
    let cwd = tempfile::tempdir().unwrap();
    let server = start_a2a_server(A2aServeOptions {
        bind_addr: "127.0.0.1:0".to_string(),
        public_url: Some("https://crok.example/team/".to_string()),
        agent_name: Some("Build buddy".to_string()),
        agent_description: Some("Pairs on builds".to_string()),
        auth_token: Some("s3cret".to_string()),
        cwd: cwd.path().to_path_buf(),
        model: None,
    })
    .await
    .unwrap();
    assert_eq!(server.agent_card.name, "Build buddy");

    let card: Value = http()
        .get(format!(
            "http://{}/.well-known/agent-card.json",
            server.local_addr
        ))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(card["name"], "Build buddy");
    assert_eq!(card["description"], "Pairs on builds");
    assert_eq!(card["url"], "https://crok.example/team/a2a/v1");
    assert_eq!(card["preferredTransport"], "JSONRPC");
    assert_eq!(card["securitySchemes"]["bearerAuth"]["scheme"], "bearer");
    assert!(
        card["skills"]
            .as_array()
            .unwrap()
            .iter()
            .any(|s| s["id"] == "software_engineering")
    );

    let (status, reply) = rpc(&server, "tasks/get", json!({ "id": "t-1" }), &[]).await;
    assert_eq!(status, 401, "{reply}");
    let (status, reply) = rpc(
        &server,
        "tasks/get",
        json!({ "id": "t-1" }),
        &[("authorization", "Bearer wrong")],
    )
    .await;
    assert_eq!(status, 401, "{reply}");
    for header in [("authorization", "Bearer s3cret"), ("x-api-key", "s3cret")] {
        let (status, reply) = rpc(&server, "tasks/get", json!({ "id": "t-1" }), &[header]).await;
        assert_eq!(status, 200, "{reply}");
        assert!(
            reply["error"]["message"].as_str().unwrap().contains("t-1"),
            "{reply}"
        );
    }
}

/// With no name or description given, the card keeps Crok's defaults.
#[tokio::test]
async fn the_card_defaults_to_crok() {
    let cwd = tempfile::tempdir().unwrap();
    let server = start_a2a_server(A2aServeOptions {
        bind_addr: "127.0.0.1:0".to_string(),
        public_url: None,
        agent_name: None,
        agent_description: None,
        auth_token: None,
        cwd: cwd.path().to_path_buf(),
        model: None,
    })
    .await
    .unwrap();
    let defaults = A2aServerConfig::default();
    assert_eq!(server.agent_card.name, defaults.agent_name);
    assert_eq!(server.agent_card.description, defaults.agent_description);
    assert_eq!(
        server.agent_card.url,
        format!("http://{}/a2a/v1", server.local_addr)
    );
    assert!(server.agent_card.security_schemes.is_empty());
}

/// A port already taken is reported, not panicked on.
#[tokio::test]
async fn a_taken_port_is_an_error() {
    let cwd = tempfile::tempdir().unwrap();
    let taken = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let options = A2aServeOptions {
        bind_addr: taken.local_addr().unwrap().to_string(),
        public_url: None,
        agent_name: None,
        agent_description: None,
        auth_token: None,
        cwd: cwd.path().to_path_buf(),
        model: None,
    };
    let Err(error) = start_a2a_server(options).await else {
        panic!("binding a taken port must fail");
    };
    assert!(error.to_string().contains("failed to bind"), "{error}");
}

fn session() -> (
    SharedResources,
    tokio::sync::mpsc::UnboundedReceiver<ToolNotification>,
) {
    let (tx, rx) = tokio::sync::mpsc::unbounded_channel();
    let mut resources = Resources::new();
    resources.insert(NotificationHandle(ToolNotificationHandle::new(tx)));
    (resources.into_shared(), rx)
}

async fn team_call(shared: &SharedResources, input: Value) -> A2aTeamOutput {
    let mut ctx = xai_tool_runtime::ToolCallContext::default();
    ctx.extensions.insert(shared.clone());
    let input: A2aTeamInput = serde_json::from_value(input).unwrap();
    A2aTeamTool.run(ctx, input).await.unwrap()
}

/// End to end in one process: one Crok session's `a2a_team` tool discovers another Crok served
/// over A2A on a real socket, makes it a teammate with its token, delegates work and a failing
/// request to it, and reads the outcomes and team state back.
#[cfg(unix)]
#[tokio::test]
async fn a_crok_session_delegates_to_a_served_crok_over_a2a() {
    let dir = workdir();
    let server = serve(dir.path(), Some("grok-team"), Some("team-token"), "/bin/sh").await;
    let url = format!("http://{}", server.local_addr);
    let (shared, mut rx) = session();

    let found = team_call(&shared, json!({ "action": "discover_agent", "url": url })).await;
    assert!(found.ok, "{}", found.summary);
    assert_eq!(found.data["name"], "Crok teammate");

    let team = team_call(
        &shared,
        json!({
            "action": "create_team",
            "name": "Release",
            "goal": "Ship 1.0",
            "members": [{ "name": "builder", "role": "Builds", "url": url, "auth_token": "team-token" }]
        }),
    )
    .await;
    assert!(team.ok, "{}", team.summary);
    let team_id = team.data["teamId"].as_str().unwrap().to_string();

    let done = team_call(
        &shared,
        json!({ "action": "delegate_task", "team_id": team_id, "member_id": "builder", "message": "build it" }),
    )
    .await;
    assert!(done.ok, "{}", done.summary);
    assert_eq!(done.data["state"], "completed");
    let summary = done.data["summary"].as_str().unwrap();
    assert!(
        summary.starts_with("prompt=build it\nargc=4 flag=-p model=grok-team\nbridge=0"),
        "{summary}"
    );

    let failed = team_call(
        &shared,
        json!({ "action": "delegate_task", "team_id": team_id, "member_id": "builder", "message": "crash-loud" }),
    )
    .await;
    assert!(failed.ok, "{}", failed.summary);
    assert_eq!(failed.data["state"], "failed");
    assert_eq!(failed.data["summary"], "model refused the request");

    let status = team_call(
        &shared,
        json!({ "action": "get_status", "team_id": team_id }),
    )
    .await;
    assert_eq!(status.data["tasks"].as_array().unwrap().len(), 2);
    assert_eq!(status.data["members"][0]["status"], "failed");

    let disbanded = team_call(
        &shared,
        json!({ "action": "disband_team", "team_id": team_id }),
    )
    .await;
    assert!(disbanded.ok);
    let updates: Vec<bool> = std::iter::from_fn(|| rx.try_recv().ok())
        .filter_map(|n| match n {
            ToolNotification::A2aTeamUpdated(update) => Some(update.disbanded),
            _ => None,
        })
        .collect();
    assert_eq!(updates.last(), Some(&true));
    assert!(updates.len() >= 5, "{updates:?}");
}

/// Without the server's token the teammate's work is refused, and nothing runs.
#[cfg(unix)]
#[tokio::test]
async fn a_teammate_without_the_token_is_refused() {
    let dir = workdir();
    let server = serve(dir.path(), None, Some("team-token"), "/bin/sh").await;
    let url = format!("http://{}", server.local_addr);
    let (shared, _rx) = session();
    let team = team_call(
        &shared,
        json!({ "action": "create_team", "members": [{ "name": "builder", "role": "r", "url": url }] }),
    )
    .await;
    assert!(team.ok, "the card is public: {}", team.summary);
    let refused = team_call(
        &shared,
        json!({ "action": "delegate_task", "team_id": team.data["teamId"], "member_id": "builder", "message": "slow" }),
    )
    .await;
    assert!(!refused.ok);
    assert!(refused.summary.contains("401"), "{}", refused.summary);
    assert!(!dir.path().join("done.txt").exists());
}
