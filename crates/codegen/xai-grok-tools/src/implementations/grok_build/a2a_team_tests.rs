//! Component tests for the `a2a_team` tool. Remote teammates are real in-process A2A servers on
//! 127.0.0.1; local teammates run through fake runners and a fake subagent backend. What the
//! user's clients would see is read off the session's notification channel.

use std::collections::BTreeMap;
use std::sync::Mutex as StdMutex;

use tokio::sync::mpsc::UnboundedReceiver;
use xai_grok_a2a::a2a::{A2aServerConfig, A2aServerHandle, A2aTaskExecutor, TaskExecutionContext};
use xai_grok_a2a::a2ui::encode_a2ui_data_part;
use xai_grok_a2a::team::ConfiguredA2aAgent;
use xai_grok_a2a::{A2aError, Artifact, Message, Part, TaskState};
use xai_tool_runtime::Tool as _;

use super::super::task::backend::{SubagentBackend, SubagentBackendResource};
use super::super::task::types::{
    SessionIdResource, SubagentCancelOutcome, SubagentDescribeOutcome, SubagentRequest,
    SubagentResult, SubagentSnapshot, SubagentValidateTypeOutcome,
};
use super::*;
use crate::types::resources::{Cwd, NotificationHandle, Resources};

/// A remote teammate: asks which branch when the request names none, fails on "explode", and
/// otherwise answers with text plus an A2UI card.
#[derive(Default)]
struct Reviewer {
    seen: StdMutex<Vec<Message>>,
}

#[async_trait::async_trait]
impl A2aTaskExecutor for Reviewer {
    async fn execute(&self, message: Message, ctx: TaskExecutionContext) -> Result<(), A2aError> {
        let text = message.text_content();
        self.seen.lock().unwrap().push(message);
        if text.contains("which branch") {
            ctx.update_status(
                TaskState::InputRequired,
                Some(Message::agent_text("Which branch?")),
                false,
            );
            return Ok(());
        }
        if text.contains("explode") {
            return Err(A2aError::Server("reviewer crashed".to_string()));
        }
        let card = A2uiMessage::from_wire_value(&json!({
            "version": "1.0",
            "createSurface": {
                "surfaceId": "review_card",
                "components": [{ "id": "root", "component": "Text", "text": "LGTM" }]
            }
        }))
        .expect("valid A2UI card");
        ctx.add_artifact(
            Artifact {
                artifact_id: "review".to_string(),
                name: Some("review".to_string()),
                description: None,
                parts: vec![
                    Part::text(format!("Reviewed: {text}")),
                    encode_a2ui_data_part(&[card]),
                ],
                metadata: BTreeMap::new(),
                extensions: Vec::new(),
            },
            None,
            Some(true),
        );
        ctx.update_status(TaskState::Completed, None, true);
        Ok(())
    }
}

struct Remote {
    url: String,
    reviewer: Arc<Reviewer>,
    _server: A2aServerHandle,
}

async fn remote(auth_token: Option<&str>) -> Remote {
    let reviewer = Arc::new(Reviewer::default());
    let server = A2aServerHandle::start(
        A2aServerConfig {
            bind_addr: "127.0.0.1:0".to_string(),
            agent_name: "Reviewer".to_string(),
            agent_description: "Reviews diffs".to_string(),
            auth_token: auth_token.map(str::to_owned),
            ..Default::default()
        },
        Arc::clone(&reviewer) as Arc<dyn A2aTaskExecutor>,
    )
    .await
    .expect("start A2A server");
    Remote {
        url: format!("http://{}", server.local_addr),
        reviewer,
        _server: server,
    }
}

/// A local runner that records each call and answers or fails on request.
#[derive(Default)]
struct FakeRunner {
    calls: StdMutex<Vec<Value>>,
    fail_with: Option<String>,
}

#[async_trait::async_trait]
impl LocalAgentRunner for FakeRunner {
    async fn run_local_member(
        &self,
        member_name: &str,
        role: &str,
        subagent_type: Option<&str>,
        model: Option<&str>,
        prompt: &str,
        context_id: &str,
    ) -> Result<String, A2aError> {
        self.calls.lock().unwrap().push(json!({
            "member": member_name,
            "role": role,
            "subagentType": subagent_type,
            "model": model,
            "prompt": prompt,
            "contextId": context_id,
        }));
        match &self.fail_with {
            Some(why) => Err(A2aError::Team(why.clone())),
            None => Ok(format!("{member_name} did: {prompt}")),
        }
    }
}

/// A subagent backend that records spawn requests and returns a scripted result.
struct FakeBackend {
    requests: StdMutex<Vec<SubagentRequest>>,
    result: Result<SubagentResult, String>,
}

impl FakeBackend {
    fn answering(result: Result<SubagentResult, String>) -> Arc<Self> {
        Arc::new(Self {
            requests: StdMutex::new(Vec::new()),
            result,
        })
    }
}

#[async_trait::async_trait]
impl SubagentBackend for FakeBackend {
    async fn spawn(
        &self,
        request: SubagentRequest,
        _registered_tx: Option<tokio::sync::oneshot::Sender<()>>,
    ) -> Result<SubagentResult, xai_tool_runtime::ToolError> {
        self.requests.lock().unwrap().push(request);
        self.result
            .clone()
            .map_err(|why| xai_tool_runtime::ToolError::custom("spawn_failed", why))
    }

    async fn query(&self, _: &str, _: bool, _: Option<u64>) -> Option<SubagentSnapshot> {
        None
    }

    async fn cancel(&self, _: &str) -> SubagentCancelOutcome {
        SubagentCancelOutcome::NotFound
    }

    async fn validate_type(&self, _: &str, _: &str) -> SubagentValidateTypeOutcome {
        SubagentValidateTypeOutcome::ValidationUnavailable
    }

    async fn describe_subagent_type(
        &self,
        _: &str,
        _: Option<&str>,
        _: &str,
    ) -> SubagentDescribeOutcome {
        SubagentDescribeOutcome::Unavailable
    }
}

/// A session's resources with a notification channel, plus whatever `extra` inserts.
fn session(
    extra: impl FnOnce(&mut Resources),
) -> (SharedResources, UnboundedReceiver<ToolNotification>) {
    let (tx, rx) = tokio::sync::mpsc::unbounded_channel();
    let mut resources = Resources::new();
    resources.insert(NotificationHandle(ToolNotificationHandle::new(tx)));
    extra(&mut resources);
    (resources.into_shared(), rx)
}

async fn run(shared: &SharedResources, input: Value) -> A2aTeamOutput {
    let mut ctx = xai_tool_runtime::ToolCallContext::default();
    ctx.extensions.insert(shared.clone());
    let input: A2aTeamInput = serde_json::from_value(input).expect("valid a2a_team input");
    A2aTeamTool
        .run(ctx, input)
        .await
        .expect("a2a_team never fails as a tool")
}

/// Runs an action that must succeed and returns its data.
async fn ok(shared: &SharedResources, input: Value) -> Value {
    let out = run(shared, input.clone()).await;
    assert!(out.ok, "{input} failed: {}", out.summary);
    out.data
}

/// Runs an action that must fail and returns its error text.
async fn failed(shared: &SharedResources, input: Value) -> String {
    let out = run(shared, input.clone()).await;
    assert!(!out.ok, "{input} unexpectedly succeeded: {}", out.summary);
    let error = out.data["error"].as_str().expect("error text").to_string();
    assert_eq!(out.summary, format!("A2A team operation failed: {error}"));
    error
}

fn drain(rx: &mut UnboundedReceiver<ToolNotification>) -> Vec<ToolNotification> {
    std::iter::from_fn(|| rx.try_recv().ok()).collect()
}

fn team_updates(notes: &[ToolNotification]) -> Vec<&A2aTeamUpdated> {
    notes
        .iter()
        .filter_map(|n| match n {
            ToolNotification::A2aTeamUpdated(update) => Some(update),
            _ => None,
        })
        .collect()
}

async fn local_team(shared: &SharedResources, members: Value) -> String {
    let team = ok(
        shared,
        json!({ "action": "create_team", "name": "Local", "members": members }),
    )
    .await;
    team["teamId"].as_str().unwrap().to_string()
}

/// The whole remote path: discover a teammate's card, form a team with it, delegate by name, and
/// see its answer, its A2UI card, and the team's progress reach the user's clients.
#[tokio::test]
async fn a_remote_teammate_is_discovered_joined_and_delegated_to() {
    let remote = remote(None).await;
    let (shared, mut rx) = session(|_| {});

    let out = run(
        &shared,
        json!({ "action": "discover_agent", "url": remote.url }),
    )
    .await;
    assert!(out.ok, "{}", out.summary);
    assert_eq!(out.data["name"], "Reviewer");
    assert_eq!(out.data["url"], format!("{}/a2a/v1", remote.url));
    assert!(
        out.summary
            .starts_with("Discovered A2A agent 'Reviewer' (v"),
        "{}",
        out.summary
    );

    let team = ok(
        &shared,
        json!({
            "action": "create_team",
            "name": "Ship it",
            "goal": "Review the release",
            "members": [{ "member_id": "rev", "name": "", "role": "", "url": remote.url }]
        }),
    )
    .await;
    let team_id = team["teamId"].as_str().unwrap().to_string();
    let context_id = team["contextId"].as_str().unwrap().to_string();
    // A blank name and role are taken from the teammate's card.
    assert_eq!(team["members"][0]["name"], "Reviewer");
    assert_eq!(team["members"][0]["role"], "Reviews diffs");
    assert_eq!(team["members"][0]["memberKind"]["kind"], "remote_a2a");
    let created = drain(&mut rx);
    let created = team_updates(&created);
    assert_eq!(created.len(), 1);
    assert_eq!(created[0].team_id, team_id);
    assert_eq!(created[0].goal, "Review the release");
    assert!(!created[0].disbanded);

    // Members are found by name regardless of case.
    let out = run(
        &shared,
        json!({
            "action": "delegate_task",
            "team_id": team_id,
            "member_id": "REVIEWER",
            "message": "check the diff"
        }),
    )
    .await;
    assert!(out.ok, "{}", out.summary);
    assert_eq!(out.data["state"], "completed");
    assert_eq!(out.data["memberId"], "rev");
    assert_eq!(out.data["summary"], "Reviewed: check the diff");
    assert!(
        out.summary
            .ends_with("finished with state Completed: Reviewed: check the diff"),
        "{}",
        out.summary
    );

    // The teammate received the request in the team's context.
    {
        let seen = remote.reviewer.seen.lock().unwrap();
        assert_eq!(seen.len(), 1);
        assert_eq!(seen[0].context_id.as_deref(), Some(context_id.as_str()));
        assert_eq!(seen[0].text_content(), "check the diff");
    }

    let notes = drain(&mut rx);
    let surface = notes
        .iter()
        .find_map(|n| match n {
            ToolNotification::A2uiSurfaceUpdated(s) => Some(s),
            _ => None,
        })
        .expect("the teammate's card is forwarded");
    assert_eq!(surface.surface_id, "review_card");
    assert_eq!(surface.title.as_deref(), Some("UI from Reviewer"));
    assert!(!surface.deleted);
    assert_eq!(surface.messages.len(), 1);
    // The card lands in the same registry `render_a2ui` uses.
    let registry = get_or_init_a2ui_registry(&shared).await;
    assert!(registry.get("review_card").is_some());

    let updates = team_updates(&notes);
    let statuses: Vec<&Value> = updates
        .iter()
        .map(|u| &u.snapshot["members"][0]["status"])
        .collect();
    assert_eq!(statuses, [&json!("working"), &json!("completed")]);
    let last = updates.last().unwrap();
    assert_eq!(last.snapshot["members"][0]["transport"], "a2a-remote");
    assert_eq!(last.snapshot["members"][0]["url"], json!(remote.url));
    assert_eq!(last.snapshot["tasks"][0]["state"], "completed");
}

/// A teammate that asks a question leaves the task waiting; the answer goes to the same task,
/// which then completes in place rather than starting a second one.
#[tokio::test]
async fn an_input_request_is_answered_on_the_same_task() {
    let remote = remote(None).await;
    let (shared, _rx) = session(|_| {});
    let team = ok(
        &shared,
        json!({
            "action": "create_team",
            "members": [{ "name": "reviewer", "role": "Reviews", "url": remote.url }]
        }),
    )
    .await;
    assert_eq!(team["name"], "A2A Agent Team");
    let team_id = team["teamId"].as_str().unwrap();

    let asked = ok(
        &shared,
        json!({
            "action": "delegate_task",
            "team_id": team_id,
            "member_id": "reviewer",
            "message": "review it, which branch?"
        }),
    )
    .await;
    assert_eq!(asked["state"], "input-required");
    assert_eq!(asked["summary"], "Which branch?");
    let task_id = asked["taskId"].as_str().unwrap().to_string();

    let status = ok(
        &shared,
        json!({ "action": "get_status", "team_id": team_id }),
    )
    .await;
    assert_eq!(status["members"][0]["status"], "input_required");
    assert_eq!(status["members"][0]["activeTaskId"], json!(task_id));

    let answered = ok(
        &shared,
        json!({
            "action": "send_message",
            "team_id": team_id,
            "member_id": "reviewer",
            "task_id": task_id,
            "message": "main"
        }),
    )
    .await;
    assert_eq!(answered["taskId"], json!(task_id));
    assert_eq!(answered["state"], "completed");
    assert_eq!(answered["prompt"], "main");

    let status = ok(
        &shared,
        json!({ "action": "get_status", "team_id": team_id }),
    )
    .await;
    assert_eq!(status["tasks"].as_array().unwrap().len(), 1);
    assert_eq!(status["members"][0]["status"], "completed");
    assert!(status["members"][0].get("activeTaskId").is_none());
    let seen = remote.reviewer.seen.lock().unwrap();
    assert_eq!(seen.len(), 2);
    assert_eq!(seen[1].task_id.as_deref(), Some(task_id.as_str()));
}

/// A teammate that crashes reports a failed task (the call itself worked), and the member is
/// shown as failed.
#[tokio::test]
async fn a_teammate_crash_is_a_failed_task() {
    let remote = remote(None).await;
    let (shared, _rx) = session(|_| {});
    let team = ok(
        &shared,
        json!({
            "action": "create_team",
            "members": [{ "name": "reviewer", "role": "Reviews", "url": remote.url }]
        }),
    )
    .await;
    let team_id = team["teamId"].as_str().unwrap();
    let task = ok(
        &shared,
        json!({
            "action": "delegate_task",
            "team_id": team_id,
            "member_id": "reviewer",
            "message": "explode"
        }),
    )
    .await;
    assert_eq!(task["state"], "failed");
    assert!(
        task["summary"]
            .as_str()
            .unwrap()
            .contains("reviewer crashed"),
        "{task}"
    );
    let status = ok(
        &shared,
        json!({ "action": "get_status", "team_id": team_id }),
    )
    .await;
    assert_eq!(status["members"][0]["status"], "failed");
}

/// Canceling a recorded task marks it canceled and frees the member, even when the remote task
/// had already finished; an unknown task is an error.
#[tokio::test]
async fn cancel_marks_the_task_canceled_and_frees_the_member() {
    let remote = remote(None).await;
    let (shared, mut rx) = session(|_| {});
    let team = ok(
        &shared,
        json!({
            "action": "create_team",
            "members": [{ "name": "reviewer", "role": "Reviews", "url": remote.url }]
        }),
    )
    .await;
    let team_id = team["teamId"].as_str().unwrap();
    let task = ok(
        &shared,
        json!({
            "action": "delegate_task",
            "team_id": team_id,
            "member_id": "reviewer",
            "message": "check it"
        }),
    )
    .await;
    let task_id = task["taskId"].as_str().unwrap();
    drain(&mut rx);

    let out = run(
        &shared,
        json!({ "action": "cancel_task", "team_id": team_id, "task_id": task_id }),
    )
    .await;
    assert!(out.ok, "{}", out.summary);
    assert_eq!(out.data["state"], "canceled");
    assert_eq!(out.summary, format!("Canceled A2A task {task_id}"));
    let notes = drain(&mut rx);
    let updates = team_updates(&notes);
    assert_eq!(updates.len(), 1);
    assert_eq!(updates[0].snapshot["members"][0]["status"], "idle");
    assert_eq!(updates[0].snapshot["tasks"][0]["state"], "canceled");

    let error = failed(
        &shared,
        json!({ "action": "cancel_task", "team_id": team_id, "task_id": "nope" }),
    )
    .await;
    assert_eq!(error, "task not found: nope");
}

/// A protected teammate is reached with the member's bearer token or an `x-api-key` header; a
/// wrong token fails the delegation and leaves a failed task on the record.
#[tokio::test]
async fn credentials_reach_a_protected_teammate() {
    let remote = remote(Some("s3cret")).await;
    let (shared, _rx) = session(|_| {});
    let team = ok(
        &shared,
        json!({
            "action": "create_team",
            "members": [
                { "name": "bearer", "role": "r", "url": remote.url, "auth_token": "s3cret" },
                { "name": "keyed", "role": "r", "url": remote.url,
                  "headers": { "x-api-key": "s3cret" } },
                { "name": "wrong", "role": "r", "url": remote.url, "auth_token": "guess" }
            ]
        }),
    )
    .await;
    let team_id = team["teamId"].as_str().unwrap();
    // Tokens are kept with the member but the card is public, so all three joined.
    assert_eq!(team["members"].as_array().unwrap().len(), 3);

    for member in ["bearer", "keyed"] {
        let task = ok(
            &shared,
            json!({
                "action": "delegate_task", "team_id": team_id,
                "member_id": member, "message": "check it"
            }),
        )
        .await;
        assert_eq!(task["state"], "completed", "{member}");
    }
    let error = failed(
        &shared,
        json!({
            "action": "delegate_task", "team_id": team_id,
            "member_id": "wrong", "message": "check it"
        }),
    )
    .await;
    assert!(
        error.contains("401") || error.contains("Unauthorized"),
        "{error}"
    );
    assert_eq!(remote.reviewer.seen.lock().unwrap().len(), 2);

    let status = ok(
        &shared,
        json!({ "action": "get_status", "team_id": team_id }),
    )
    .await;
    assert_eq!(status["members"][2]["status"], "failed");
    let tasks = status["tasks"].as_array().unwrap();
    assert_eq!(tasks.len(), 3);
    assert_eq!(tasks[2]["state"], "failed");
    assert_eq!(tasks[2]["memberName"], "wrong");
}

/// Discovery of an address with no A2A server, or of a malformed URL, fails the call cleanly.
#[tokio::test]
async fn discovery_failures_are_reported() {
    let (shared, _rx) = session(|_| {});
    let unused = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let dead = format!("http://{}", unused.local_addr().unwrap());
    drop(unused);
    let error = failed(&shared, json!({ "action": "discover_agent", "url": dead })).await;
    assert!(!error.is_empty());
    let error = failed(
        &shared,
        json!({ "action": "discover_agent", "url": "not a url" }),
    )
    .await;
    assert!(error.starts_with("invalid URL 'not a url'"), "{error}");
    // A team whose remote member cannot be discovered is not created.
    let error = failed(
        &shared,
        json!({
            "action": "create_team",
            "members": [{ "name": "ghost", "role": "r", "url": dead }]
        }),
    )
    .await;
    assert!(!error.is_empty());
    let teams = ok(&shared, json!({ "action": "get_status" })).await;
    assert_eq!(teams, json!([]));
}

/// Local teammates run through the session's runner with their type, model, prompt and the
/// team's context; their answer becomes a completed task named after the member.
#[tokio::test]
async fn local_teammates_run_through_the_session_runner() {
    let runner = Arc::new(FakeRunner::default());
    let shared_runner = Arc::clone(&runner) as Arc<dyn LocalAgentRunner>;
    let (shared, mut rx) = session(|r| r.insert(SharedLocalA2aRunner(shared_runner)));
    let team = ok(
        &shared,
        json!({
            "action": "create_team",
            "members": [{
                "member_id": "t1", "name": "tester", "role": "Writes tests",
                "subagent_type": "explore", "model": "grok-fast"
            }]
        }),
    )
    .await;
    let team_id = team["teamId"].as_str().unwrap();
    assert_eq!(team["members"][0]["memberKind"]["kind"], "local_subagent");
    assert_eq!(team["members"][0]["agentCard"]["url"], "a2a://local/t1");
    drain(&mut rx);

    let task = ok(
        &shared,
        json!({
            "action": "delegate_task", "team_id": team_id,
            "member_id": "t1", "message": "add tests"
        }),
    )
    .await;
    assert_eq!(task["state"], "completed");
    assert_eq!(task["summary"], "tester did: add tests");
    assert_eq!(task["artifacts"][0]["name"], "tester_result");
    assert_eq!(
        task["artifacts"][0]["description"],
        "Output from Writes tests"
    );
    let calls = runner.calls.lock().unwrap().clone();
    assert_eq!(
        calls,
        [json!({
            "member": "tester", "role": "Writes tests", "subagentType": "explore",
            "model": "grok-fast", "prompt": "add tests", "contextId": team["contextId"],
        })]
    );
    let notes = drain(&mut rx);
    let last = *team_updates(&notes).last().unwrap();
    assert_eq!(last.snapshot["members"][0]["transport"], "a2a-local");
    assert!(last.snapshot["members"][0].get("url").is_none());
    // Plain text answers carry no UI.
    assert!(
        !notes
            .iter()
            .any(|n| matches!(n, ToolNotification::A2uiSurfaceUpdated(_)))
    );

    // A follow-up keeps the given task id.
    let follow_up = ok(
        &shared,
        json!({
            "action": "send_message", "team_id": team_id, "member_id": "tester",
            "task_id": "task-7", "message": "and docs"
        }),
    )
    .await;
    assert_eq!(follow_up["taskId"], "task-7");
}

/// A local runner failure fails the call and marks the member failed.
#[tokio::test]
async fn a_failing_local_teammate_is_marked_failed() {
    let runner = Arc::new(FakeRunner {
        fail_with: Some("out of ideas".to_string()),
        ..Default::default()
    });
    let (shared, _rx) = session(|r| r.insert(SharedLocalA2aRunner(runner)));
    let team_id = local_team(&shared, json!([{ "name": "tester", "role": "r" }])).await;
    let error = failed(
        &shared,
        json!({
            "action": "delegate_task", "team_id": team_id,
            "member_id": "tester", "message": "go"
        }),
    )
    .await;
    assert_eq!(error, "team error: out of ideas");
    let status = ok(
        &shared,
        json!({ "action": "get_status", "team_id": team_id }),
    )
    .await;
    assert_eq!(status["members"][0]["status"], "failed");
    assert_eq!(status["tasks"][0]["state"], "failed");
    assert_eq!(status["tasks"][0]["summary"], "team error: out of ideas");
}

/// With neither a runner nor a subagent backend in the session, local teammates can join but not
/// run, and the error says to use a remote teammate.
#[tokio::test]
async fn without_a_runner_local_teammates_cannot_run() {
    let (shared, _rx) = session(|_| {});
    let team_id = local_team(&shared, json!([{ "name": "tester", "role": "r" }])).await;
    let error = failed(
        &shared,
        json!({
            "action": "delegate_task", "team_id": team_id,
            "member_id": "tester", "message": "go"
        }),
    )
    .await;
    assert!(
        error.contains("Local subagent runner is not wired"),
        "{error}"
    );
}

fn subagent_result(success: bool, output: &str, error: Option<&str>) -> SubagentResult {
    SubagentResult {
        success,
        output: Arc::from(output),
        error: error.map(str::to_owned),
        ..Default::default()
    }
}

/// Without a dedicated runner, local teammates are spawned as blocking subagents of the session:
/// the prompt is prefixed with the team context and teammate, the type defaults to
/// `general-purpose`, and the session id, working directory and model are passed through.
#[tokio::test]
async fn local_teammates_fall_back_to_the_subagent_backend() {
    let backend = FakeBackend::answering(Ok(subagent_result(true, "tests added", None)));
    let backend_dyn = Arc::clone(&backend) as Arc<dyn SubagentBackend>;
    let (shared, _rx) = session(|r| {
        r.insert(SubagentBackendResource(backend_dyn));
        r.insert(SessionIdResource("parent-1".to_string()));
        r.insert(Cwd(std::path::PathBuf::from("/work/repo")));
    });
    let team = ok(
        &shared,
        json!({
            "action": "create_team",
            "members": [
                { "name": "tester", "role": "Writes tests", "model": "grok-x" },
                { "name": "scout", "role": "Explores", "subagent_type": "explore" }
            ]
        }),
    )
    .await;
    let team_id = team["teamId"].as_str().unwrap();
    let context_id = team["contextId"].as_str().unwrap();

    for member in ["tester", "scout"] {
        let task = ok(
            &shared,
            json!({
                "action": "delegate_task", "team_id": team_id,
                "member_id": member, "message": "add tests"
            }),
        )
        .await;
        assert_eq!(task["summary"], "tests added");
    }

    let requests = backend.requests.lock().unwrap();
    assert_eq!(requests.len(), 2);
    let first = &requests[0];
    assert_eq!(
        first.prompt,
        format!("[A2A Team Context: {context_id} | Teammate: tester (Writes tests)]\n\nadd tests")
    );
    assert_eq!(first.description, "A2A teammate tester: Writes tests");
    assert_eq!(first.subagent_type, "general-purpose");
    assert_eq!(first.parent_session_id, "parent-1");
    assert_eq!(first.cwd.as_deref(), Some("/work/repo"));
    assert_eq!(first.runtime_overrides.model.as_deref(), Some("grok-x"));
    assert!(first.await_to_completion);
    assert!(!first.run_in_background);
    assert!(!first.fork_context);
    assert_eq!(requests[1].subagent_type, "explore");
    assert_eq!(requests[1].runtime_overrides.model, None);
    assert_ne!(requests[0].id, requests[1].id);
}

/// A subagent that reports failure, or that cannot be spawned, fails the delegation with its
/// reason.
#[tokio::test]
async fn subagent_failures_fail_the_delegation() {
    let cases = [
        (
            Ok(subagent_result(false, "", Some("compile error"))),
            "team error: compile error",
        ),
        (
            Ok(subagent_result(false, "", None)),
            "team error: local subagent failed",
        ),
        (
            Err("no capacity".to_string()),
            "team error: local subagent spawn failed:",
        ),
    ];
    for (result, expected) in cases {
        let backend = FakeBackend::answering(result) as Arc<dyn SubagentBackend>;
        let (shared, _rx) = session(|r| r.insert(SubagentBackendResource(backend)));
        let team_id = local_team(&shared, json!([{ "name": "tester", "role": "r" }])).await;
        let error = failed(
            &shared,
            json!({
                "action": "delegate_task", "team_id": team_id,
                "member_id": "tester", "message": "go"
            }),
        )
        .await;
        assert!(error.starts_with(expected), "{error}");
    }
}

/// Configured agents are listed, and a member named by a configured agent's id joins as that
/// remote agent with its role and token filled in.
#[tokio::test]
async fn configured_agents_are_listed_and_joined_by_id() {
    let remote = remote(Some("cfg-token")).await;
    let configured = vec![ConfiguredA2aAgent {
        id: "rev".to_string(),
        name: "Release reviewer".to_string(),
        url: remote.url.clone(),
        role: Some("Code review".to_string()),
        auth_token: Some("cfg-token".to_string()),
        headers: BTreeMap::new(),
    }];
    let (shared, _rx) = session(|r| r.insert(ConfiguredA2aAgentsResource(configured)));

    let out = run(&shared, json!({ "action": "list_configured_agents" })).await;
    assert!(out.ok);
    assert_eq!(out.summary, "1 pre-configured remote A2A agent(s).");
    assert_eq!(out.data[0]["id"], "rev");
    assert_eq!(out.data[0]["url"], json!(remote.url));

    let team = ok(
        &shared,
        json!({
            "action": "create_team",
            "members": [
                { "name": "rev", "role": "" },
                { "member_id": "rev", "name": "second", "role": "Mine" }
            ]
        }),
    )
    .await;
    let members = team["members"].as_array().unwrap();
    assert_eq!(members[0]["role"], "Code review");
    assert_eq!(members[0]["memberKind"]["url"], json!(remote.url));
    assert_eq!(members[1]["role"], "Mine");
    assert_eq!(members[1]["memberKind"]["kind"], "remote_a2a");
    let task = ok(
        &shared,
        json!({
            "action": "delegate_task", "team_id": team["teamId"],
            "member_id": "second", "message": "check it"
        }),
    )
    .await;
    assert_eq!(task["state"], "completed");
}

/// Members can be added later; status lists every team or one, and disbanding removes a team
/// and tells the clients.
#[tokio::test]
async fn teams_grow_are_listed_and_disband() {
    let runner = Arc::new(FakeRunner::default()) as Arc<dyn LocalAgentRunner>;
    let (shared, mut rx) = session(|r| r.insert(SharedLocalA2aRunner(runner)));
    let first = local_team(&shared, json!([])).await;
    let _second = local_team(&shared, json!([{ "name": "a", "role": "r" }])).await;

    let added = run(
        &shared,
        json!({
            "action": "add_member", "team_id": first,
            "member": { "member_id": "m9", "name": "late", "role": "Joins late" }
        }),
    )
    .await;
    assert!(added.ok);
    assert_eq!(added.summary, format!("Added 'late' (m9) to team {first}"));

    let all = run(&shared, json!({ "action": "get_status" })).await;
    assert!(all.ok);
    assert_eq!(all.summary, "2 active A2A team(s).");
    let one = run(&shared, json!({ "action": "get_status", "team_id": first })).await;
    assert_eq!(
        one.summary,
        format!("Team 'Local' ({first}) has 1 member(s) and 0 task(s).")
    );
    drain(&mut rx);

    let out = run(
        &shared,
        json!({ "action": "disband_team", "team_id": first }),
    )
    .await;
    assert!(out.ok);
    assert_eq!(out.data, json!({ "teamId": first, "disbanded": true }));
    let notes = drain(&mut rx);
    let updates = team_updates(&notes);
    assert_eq!(updates.len(), 1);
    assert!(updates[0].disbanded);
    assert!(updates[0].snapshot["disbanded"].as_bool().unwrap());

    for action in ["get_status", "disband_team"] {
        let error = failed(&shared, json!({ "action": action, "team_id": first })).await;
        assert_eq!(error, format!("Team '{first}' not found"));
    }
    let error = failed(
        &shared,
        json!({
            "action": "add_member", "team_id": first,
            "member": { "name": "x", "role": "r" }
        }),
    )
    .await;
    assert_eq!(error, format!("team error: Team '{first}' not found"));
}

/// Each action names the argument it is missing instead of failing the tool call.
#[tokio::test]
async fn missing_arguments_are_named() {
    let (shared, _rx) = session(|_| {});
    let team_id = local_team(&shared, json!([{ "name": "a", "role": "r" }])).await;
    let cases = [
        (
            json!({ "action": "discover_agent" }),
            "discover_agent requires 'url'",
        ),
        (
            json!({ "action": "add_member" }),
            "add_member requires 'team_id'",
        ),
        (
            json!({ "action": "add_member", "team_id": team_id }),
            "add_member requires 'member'",
        ),
        (
            json!({ "action": "delegate_task", "member_id": "a", "message": "m" }),
            "delegate_task/send_message requires 'team_id'",
        ),
        (
            json!({ "action": "send_message", "team_id": team_id, "message": "m" }),
            "delegate_task/send_message requires 'member_id'",
        ),
        (
            json!({ "action": "delegate_task", "team_id": team_id, "member_id": "a" }),
            "delegate_task/send_message requires 'message'",
        ),
        (
            json!({ "action": "cancel_task", "task_id": "t" }),
            "cancel_task requires 'team_id'",
        ),
        (
            json!({ "action": "cancel_task", "team_id": team_id }),
            "cancel_task requires 'task_id'",
        ),
        (
            json!({ "action": "disband_team" }),
            "disband_team requires 'team_id'",
        ),
        (
            json!({ "action": "delegate_task", "team_id": "t0", "member_id": "a", "message": "m" }),
            "team error: Team 't0' not found",
        ),
    ];
    for (input, expected) in cases {
        assert_eq!(failed(&shared, input.clone()).await, expected, "{input}");
    }
    let error = failed(
        &shared,
        json!({
            "action": "delegate_task", "team_id": team_id,
            "member_id": "nobody", "message": "m"
        }),
    )
    .await;
    assert_eq!(
        error,
        format!("team error: Member 'nobody' not found in team '{team_id}'")
    );
}

/// The tool needs the session's resources; without them the call itself is an error.
#[tokio::test]
async fn running_without_session_resources_is_a_tool_error() {
    let input: A2aTeamInput = serde_json::from_value(json!({ "action": "get_status" })).unwrap();
    let result = A2aTeamTool
        .run(xai_tool_runtime::ToolCallContext::default(), input)
        .await;
    assert!(result.is_err());
}

/// One team manager per session: later calls reuse it, so a runner added afterwards is not
/// picked up, and teams persist across calls.
#[tokio::test]
async fn the_team_manager_is_made_once_per_session() {
    let (shared, _rx) = session(|_| {});
    let first = get_or_init_team_manager(&shared).await;
    let runner = Arc::new(FakeRunner::default()) as Arc<dyn LocalAgentRunner>;
    shared.lock().await.insert(SharedLocalA2aRunner(runner));
    let second = get_or_init_team_manager(&shared).await;
    assert!(Arc::ptr_eq(&first, &second));

    let team_id = local_team(&shared, json!([{ "name": "a", "role": "r" }])).await;
    assert!(first.get_team(&team_id).is_some());
    let error = failed(
        &shared,
        json!({
            "action": "delegate_task", "team_id": team_id,
            "member_id": "a", "message": "m"
        }),
    )
    .await;
    assert!(
        error.contains("Local subagent runner is not wired"),
        "{error}"
    );
}

/// The observer forwards team snapshots and valid teammate UI, drops invalid UI without a
/// notification, and still updates the registry when the session has no notification channel.
#[test]
fn the_observer_forwards_snapshots_and_only_valid_ui() {
    let (tx, mut rx) = tokio::sync::mpsc::unbounded_channel();
    let registry = Arc::new(xai_grok_a2a::A2uiSurfaceRegistry::new());
    let observer =
        NotificationTeamObserver::new(Some(ToolNotificationHandle::new(tx)), Arc::clone(&registry));
    observer.on_team_updated(TeamSnapshot {
        team_id: "team-1".to_string(),
        name: "Crew".to_string(),
        goal: "Ship".to_string(),
        members: Vec::new(),
        tasks: Vec::new(),
        disbanded: true,
    });
    let bad = A2uiMessage::from_wire_value(&json!({
        "version": "1.0",
        "createSurface": {
            "surfaceId": "bad",
            "components": [{ "id": "not_root", "component": "Text", "text": "x" }]
        }
    }))
    .unwrap();
    observer.on_teammate_a2ui("helper", vec![bad]);

    let notes = drain(&mut rx);
    assert_eq!(notes.len(), 1, "{notes:?}");
    let ToolNotification::A2aTeamUpdated(update) = &notes[0] else {
        panic!("expected a team update, got {notes:?}");
    };
    assert_eq!(
        (
            update.team_id.as_str(),
            update.name.as_str(),
            update.goal.as_str()
        ),
        ("team-1", "Crew", "Ship")
    );
    assert!(update.disbanded);
    assert_eq!(update.snapshot["teamId"], "team-1");

    let silent = NotificationTeamObserver::new(None, Arc::clone(&registry));
    silent.on_team_updated(TeamSnapshot {
        team_id: "team-2".to_string(),
        name: String::new(),
        goal: String::new(),
        members: Vec::new(),
        tasks: Vec::new(),
        disbanded: false,
    });
    let good = A2uiMessage::from_wire_value(&json!({
        "version": "1.0",
        "createSurface": {
            "surfaceId": "good",
            "components": [{ "id": "root", "component": "Text", "text": "ok" }]
        }
    }))
    .unwrap();
    silent.on_teammate_a2ui("helper", vec![good]);
    let state = registry.get("good").expect("surface stored");
    assert_eq!(state.title.as_deref(), Some("UI from helper"));
}

/// Actions are snake_case, unknown actions are refused, and member fields carry over to the
/// team spec unchanged.
#[test]
fn inputs_parse_snake_case_actions_and_member_specs() {
    for action in [
        "discover_agent",
        "create_team",
        "add_member",
        "delegate_task",
        "send_message",
        "get_status",
        "list_configured_agents",
        "cancel_task",
        "disband_team",
    ] {
        let input: A2aTeamInput =
            serde_json::from_value(json!({ "action": action })).expect(action);
        assert_eq!(serde_json::to_value(&input.action).unwrap(), json!(action));
        assert!(input.members.is_empty() && input.headers.is_empty());
    }
    assert!(serde_json::from_value::<A2aTeamInput>(json!({ "action": "DelegateTask" })).is_err());
    assert!(serde_json::from_value::<A2aTeamInput>(json!({})).is_err());

    let member: A2aTeamMemberInput = serde_json::from_value(json!({
        "member_id": "m1", "name": "n", "role": "r", "url": "http://127.0.0.1:1",
        "auth_token": "t", "headers": { "x-team": "1" },
        "subagent_type": "explore", "model": "grok"
    }))
    .unwrap();
    let spec: TeamMemberSpec = member.into();
    assert_eq!(spec.member_id.as_deref(), Some("m1"));
    assert_eq!(spec.url.as_deref(), Some("http://127.0.0.1:1"));
    assert_eq!(spec.auth_token.as_deref(), Some("t"));
    assert_eq!(spec.headers.get("x-team").map(String::as_str), Some("1"));
    assert_eq!(spec.subagent_type.as_deref(), Some("explore"));
    assert_eq!(spec.model.as_deref(), Some("grok"));
}

/// The tool's identity: a task-kind, non-read-only tool that announces the notifications it sends.
#[test]
fn tool_metadata_describes_a_team_tool() {
    let tool = A2aTeamTool;
    assert_eq!(tool.id().as_str(), A2A_TEAM_TOOL_NAME);
    assert_eq!(tool.kind(), ToolKind::Task);
    assert_eq!(
        tool.emitted_notifications(),
        ["A2aTeamUpdated", "A2uiSurfaceUpdated"]
    );
    let capabilities = tool.capabilities();
    assert!(!capabilities.is_read_only);
    assert!(tool.description_template().contains("A2A"));
}
