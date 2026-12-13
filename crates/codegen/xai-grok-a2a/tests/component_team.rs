//! Component tests for `AgentTeamManager` with fake members: hand-rolled A2A servers that
//! serve a card and canned JSON-RPC/REST answers, plus a scripted local runner. They check
//! what the manager sends, how each answer moves member and task state, and what reaches the
//! observer.

mod common;

use std::collections::BTreeMap;
use std::sync::{Arc, Mutex};

use common::{Fake, Reply, Seen};
use serde_json::{Value, json};
use xai_grok_a2a::a2a::types::JsonRpcError;
use xai_grok_a2a::a2ui::{A2UI_MIME_TYPE, A2uiMessage};
use xai_grok_a2a::team::{ConfiguredA2aAgent, TeamMemberKind, TeamMemberSpec, TeamObserver};
use xai_grok_a2a::{
    A2aClient, A2aError, AgentTeamManager, TaskState, TeamMemberStatus, TeamSnapshot,
};

#[derive(Default)]
struct Observer {
    snapshots: Mutex<Vec<TeamSnapshot>>,
    a2ui: Mutex<Vec<(String, Vec<A2uiMessage>)>>,
}

impl TeamObserver for Observer {
    fn on_team_updated(&self, snapshot: TeamSnapshot) {
        self.snapshots.lock().unwrap().push(snapshot);
    }

    fn on_teammate_a2ui(&self, member_name: &str, messages: Vec<A2uiMessage>) {
        self.a2ui
            .lock()
            .unwrap()
            .push((member_name.to_string(), messages));
    }
}

fn manager(observer: &Arc<Observer>) -> AgentTeamManager {
    AgentTeamManager::new(
        A2aClient::with_default_config().unwrap(),
        None,
        Some(observer.clone() as Arc<dyn TeamObserver>),
    )
}

fn host(seen: &Seen) -> String {
    seen.headers["host"].to_str().unwrap().to_string()
}

/// A card describing the fake itself, served at the well-known path.
fn card(seen: &Seen, name: &str, transport: &str) -> Value {
    let url = if transport == "HTTP+JSON" {
        format!("http://{}", host(seen))
    } else {
        format!("http://{}/rpc", host(seen))
    };
    json!({"name": name, "description": format!("{name} from its card"), "url": url,
           "version": "1", "preferredTransport": transport,
           "skills": [{"id": "s1", "name": "Reviewing", "description": "reviews", "tags": []}]})
}

fn rpc_result(seen: &Seen, result: Value) -> Reply {
    Reply::json(json!({"jsonrpc": "2.0", "id": seen.body["id"], "result": result}))
}

fn task(id: &str, state: &str, status_text: Option<&str>, parts: Value) -> Value {
    let mut task = json!({"kind": "task", "id": id, "contextId": "remote-ctx", "status": {"state": state},
                          "artifacts": [{"artifactId": "a1", "parts": parts}]});
    if let Some(text) = status_text {
        task["status"]["message"] =
            json!({"role": "agent", "messageId": "m", "parts": [{"kind": "text", "text": text}]});
    }
    task
}

fn a2ui_part(surface: &str) -> Value {
    json!({"kind": "data", "metadata": {"mimeType": A2UI_MIME_TYPE},
           "data": [{"version": "1.0", "createSurface": {"surfaceId": surface,
                     "components": [{"id": "root", "component": "Text", "text": "hi"}]}}]})
}

/// A fake member that answers `message/send` according to the prompt text.
async fn member(name: &'static str) -> Fake {
    Fake::start(move |seen| {
        if seen.path == "/.well-known/agent-card.json" {
            return Reply::json(card(seen, name, "JSONRPC"));
        }
        let method = seen.body["method"].as_str().unwrap_or_default();
        let text = seen.body["params"]["message"]["parts"][0]["text"].as_str().unwrap_or_default();
        match (method, text) {
            ("tasks/cancel", _) => rpc_result(seen, task(seen.body["params"]["id"].as_str().unwrap(), "canceled", None, json!([]))),
            (_, "ask") => rpc_result(seen, task("t-ask", "input-required", Some("Which branch?"), json!([]))),
            (_, "fail") => rpc_result(seen, task("t-fail", "failed", Some("tests failed"), json!([]))),
            (_, "reject") => rpc_result(seen, task("t-rej", "rejected", None, json!([]))),
            (_, "auth") => rpc_result(seen, task("t-auth", "auth-required", Some("sign in"), json!([]))),
            (_, "still working") => rpc_result(seen, task("t-work", "working", None, json!([]))),
            (_, "error") => Reply::json(json!({"jsonrpc": "2.0", "id": seen.body["id"],
                "error": {"code": JsonRpcError::INTERNAL_ERROR, "message": "member exploded"}})),
            (_, "message") => rpc_result(seen, json!({"kind": "message", "role": "agent", "messageId": "m-1",
                "contextId": "their-ctx",
                "parts": [{"kind": "text", "text": "quick answer"}, a2ui_part("from_message")]})),
            (_, "ui") => rpc_result(seen, {
                let mut t = task("t-ui", "completed", Some("see card"),
                    json!([{"kind": "text", "text": "with ui"}, a2ui_part("from_artifact"),
                           {"kind": "data", "metadata": {"mimeType": A2UI_MIME_TYPE}, "data": [{"bogus": {}}]}]));
                t["status"]["message"]["parts"]
                    .as_array_mut()
                    .unwrap()
                    .push(a2ui_part("from_status"));
                t
            }),
            _ => rpc_result(seen, task(&format!("t-{text}"), "completed", None,
                json!([{"kind": "text", "text": format!("{name}: {text}")}]))),
        }
    })
    .await
}

fn spec(name: &str, url: &str) -> TeamMemberSpec {
    TeamMemberSpec {
        member_id: None,
        name: name.into(),
        role: String::new(),
        url: Some(url.into()),
        auth_token: None,
        headers: BTreeMap::new(),
        subagent_type: None,
        model: None,
    }
}

fn sends(fake: &Fake) -> Vec<Seen> {
    fake.seen()
        .into_iter()
        .filter(|s| s.body["method"] == "message/send")
        .collect()
}

/// A remote member is described by its discovered card: name and role fall back to the
/// card's, and snapshots show it as `a2a-remote` with its URL and skills.
#[tokio::test]
async fn remote_members_come_from_their_cards() {
    let fake = member("Reviewer").await;
    let observer = Arc::new(Observer::default());
    let manager = manager(&observer);
    let team = manager
        .create_team("Team".into(), "Goal".into(), vec![spec("", &fake.base)])
        .await
        .unwrap();
    let m = &team.members[0];
    assert_eq!(m.name, "Reviewer");
    assert_eq!(m.role, "Reviewer from its card");
    assert_eq!(m.agent_card.url, format!("{}/rpc", fake.base));
    let snap = observer.snapshots.lock().unwrap()[0].clone();
    assert_eq!(snap.members[0].transport, "a2a-remote");
    assert_eq!(snap.members[0].url.as_deref(), Some(fake.base.as_str()));
    assert_eq!(snap.members[0].skills, ["Reviewing"]);

    // The manager can also just look at a card.
    let card = manager
        .discover_agent(&fake.base, Some("t".into()), BTreeMap::new())
        .await
        .unwrap();
    assert_eq!(card.name, "Reviewer");
}

/// A delegation is an A2A `message/send` in the team's context, blocking, asking for text,
/// JSON and A2UI output and ten messages of history, carrying the caller's metadata.
#[tokio::test]
async fn delegation_sends_a_blocking_message_in_the_team_context() {
    let fake = member("Coder").await;
    let observer = Arc::new(Observer::default());
    let manager = manager(&observer);
    let team = manager
        .create_team("T".into(), "G".into(), vec![spec("Coder", &fake.base)])
        .await
        .unwrap();
    let mut metadata = BTreeMap::new();
    metadata.insert("priority".to_string(), json!("high"));
    let done = manager
        .delegate_task(&team.team_id, "coder", "implement", None, metadata)
        .await
        .unwrap();
    assert_eq!(done.state, TaskState::Completed);
    assert_eq!(done.summary.as_deref(), Some("Coder: implement"));
    assert_eq!(done.task_id, "t-implement");
    assert_eq!(done.context_id, "remote-ctx");

    let sent = &sends(&fake)[0];
    assert_eq!(sent.path, "/rpc");
    let params = &sent.body["params"];
    assert_eq!(params["message"]["contextId"], team.context_id);
    assert!(params["message"].get("taskId").is_none());
    assert_eq!(params["message"]["role"], "user");
    assert_eq!(
        params["configuration"],
        json!({"acceptedOutputModes": ["text/plain", "application/json", A2UI_MIME_TYPE],
               "historyLength": 10, "blocking": true})
    );
    assert_eq!(params["metadata"], json!({"priority": "high"}));
    let stored = manager.get_team(&team.team_id).unwrap();
    assert_eq!(stored.members[0].status, TeamMemberStatus::Completed);
    assert!(stored.members[0].active_task_id.is_none());
}

/// A configured agent is used when a spec names it (by name or by member id) without a URL:
/// its URL, role, token and headers apply to discovery and to every call.
#[tokio::test]
async fn configured_agents_supply_url_role_and_credentials() {
    let fake = member("Secure").await;
    let observer = Arc::new(Observer::default());
    let manager = manager(&observer);
    let mut headers = BTreeMap::new();
    headers.insert("X-Team".to_string(), "t1".to_string());
    manager.register_configured_agents(vec![ConfiguredA2aAgent {
        id: "sec".into(),
        name: "Secure agent".into(),
        url: fake.base.clone(),
        role: Some("Security reviewer".into()),
        auth_token: Some("cfg-token".into()),
        headers,
    }]);
    let by_name = TeamMemberSpec {
        url: None,
        ..spec("sec", "unused")
    };
    let by_id = TeamMemberSpec {
        member_id: Some("sec".into()),
        role: "Explicit role".into(),
        url: None,
        auth_token: Some("own-token".into()),
        ..spec("Second", "unused")
    };
    let team = manager
        .create_team("T".into(), "G".into(), vec![by_name, by_id])
        .await
        .unwrap();
    assert_eq!(team.members[0].role, "Security reviewer");
    assert_eq!(team.members[1].role, "Explicit role");
    assert_eq!(team.members[1].member_id, "sec");

    for member_ref in ["sec", "Second"] {
        manager
            .delegate_task(&team.team_id, member_ref, "check", None, BTreeMap::new())
            .await
            .unwrap();
    }
    let seen = fake.seen();
    // Discovery was cached after the first member, so one card fetch for both.
    assert_eq!(seen[0].path, "/.well-known/agent-card.json");
    assert_eq!(seen[0].headers["authorization"], "Bearer cfg-token");
    assert_eq!(seen[0].headers["x-team"], "t1");
    let sent = sends(&fake);
    assert_eq!(sent.len(), 2);
    assert_eq!(sent[0].headers["authorization"], "Bearer cfg-token");
    assert_eq!(
        sent[1].headers["authorization"], "Bearer own-token",
        "the spec's token wins"
    );
    assert!(sent.iter().all(|s| s.headers["x-team"] == "t1"));
}

/// A spec may name a configured agent by its display name (any case) rather than its id: it
/// still becomes that remote agent, not a local subagent.
#[tokio::test]
async fn configured_agents_resolve_by_display_name() {
    let fake = member("Secure").await;
    let observer = Arc::new(Observer::default());
    let manager = manager(&observer);
    manager.register_configured_agents(vec![ConfiguredA2aAgent {
        id: "sec".into(),
        name: "Secure agent".into(),
        url: fake.base.clone(),
        role: Some("Security reviewer".into()),
        auth_token: Some("cfg-token".into()),
        headers: BTreeMap::new(),
    }]);
    let by_display_name = TeamMemberSpec {
        url: None,
        role: String::new(),
        ..spec("secure AGENT", "unused")
    };
    let team = manager
        .create_team("T".into(), "G".into(), vec![by_display_name])
        .await
        .unwrap();
    assert_eq!(team.members[0].role, "Security reviewer");
    assert!(matches!(
        &team.members[0].member_kind,
        TeamMemberKind::RemoteA2a { url, .. } if *url == fake.base
    ));
    manager
        .delegate_task(
            &team.team_id,
            "secure AGENT",
            "check",
            None,
            BTreeMap::new(),
        )
        .await
        .unwrap();
    let sent = sends(&fake);
    assert_eq!(sent.len(), 1);
    assert_eq!(sent[0].headers["authorization"], "Bearer cfg-token");
}

/// A member that answers with a Message (not a Task) is recorded as a completed task whose
/// artifact holds the message parts; A2UI parts in it reach the observer.
#[tokio::test]
async fn a_message_answer_becomes_a_completed_task() {
    let fake = member("Quick").await;
    let observer = Arc::new(Observer::default());
    let manager = manager(&observer);
    let team = manager
        .create_team("T".into(), "G".into(), vec![spec("Quick", &fake.base)])
        .await
        .unwrap();
    let task = manager
        .delegate_task(&team.team_id, "Quick", "message", None, BTreeMap::new())
        .await
        .unwrap();
    assert_eq!(task.state, TaskState::Completed);
    assert_eq!(task.context_id, "their-ctx");
    assert_eq!(task.artifacts[0].name.as_deref(), Some("response"));
    assert_eq!(task.artifacts[0].parts.len(), 2);
    assert_eq!(task.summary.as_deref(), Some("quick answer"));
    let a2ui = observer.a2ui.lock().unwrap();
    assert_eq!(a2ui.len(), 1);
    assert_eq!(a2ui[0].0, "Quick");
    assert_eq!(a2ui[0].1[0].surface_id(), "from_message");
}

/// A2UI surfaces are forwarded from artifacts and the status message alike, in one batch per
/// delegation; a malformed A2UI part is skipped instead of failing the delegation.
#[tokio::test]
async fn a2ui_from_artifacts_and_status_is_forwarded() {
    let fake = member("Designer").await;
    let observer = Arc::new(Observer::default());
    let manager = manager(&observer);
    let team = manager
        .create_team("T".into(), "G".into(), vec![spec("Designer", &fake.base)])
        .await
        .unwrap();
    let task = manager
        .delegate_task(&team.team_id, "Designer", "ui", None, BTreeMap::new())
        .await
        .unwrap();
    assert_eq!(task.summary.as_deref(), Some("with ui"));
    let a2ui = observer.a2ui.lock().unwrap();
    assert_eq!(a2ui.len(), 1);
    let surfaces: Vec<_> = a2ui[0]
        .1
        .iter()
        .map(|m| m.surface_id().to_string())
        .collect();
    assert_eq!(surfaces, ["from_artifact", "from_status"]);
}

/// Each remote task state moves the member to the matching status; an interrupted task stays
/// the member's active task, and a follow-up on it sends its task id.
#[tokio::test]
async fn remote_states_map_to_member_statuses() {
    let fake = member("Worker").await;
    let observer = Arc::new(Observer::default());
    let manager = manager(&observer);
    let team = manager
        .create_team("T".into(), "G".into(), vec![spec("Worker", &fake.base)])
        .await
        .unwrap();
    let cases = [
        (
            "fail",
            TaskState::Failed,
            TeamMemberStatus::Failed,
            Some("tests failed"),
        ),
        (
            "reject",
            TaskState::Rejected,
            TeamMemberStatus::Failed,
            None,
        ),
        (
            "auth",
            TaskState::AuthRequired,
            TeamMemberStatus::InputRequired,
            Some("sign in"),
        ),
        (
            "still working",
            TaskState::Working,
            TeamMemberStatus::Idle,
            None,
        ),
        (
            "ask",
            TaskState::InputRequired,
            TeamMemberStatus::InputRequired,
            Some("Which branch?"),
        ),
    ];
    for (prompt, state, status, summary) in cases {
        let task = manager
            .delegate_task(&team.team_id, "Worker", prompt, None, BTreeMap::new())
            .await
            .unwrap();
        assert_eq!(task.state, state, "{prompt}");
        assert_eq!(task.summary.as_deref(), summary, "{prompt}");
        let stored = manager.get_team(&team.team_id).unwrap();
        assert_eq!(stored.members[0].status, status, "{prompt}");
        let active = stored.members[0].active_task_id.clone();
        assert_eq!(active.is_some(), !state.is_terminal(), "{prompt}");
    }
    assert_eq!(
        manager.get_team(&team.team_id).unwrap().members[0]
            .active_task_id
            .as_deref(),
        Some("t-ask")
    );

    let resumed = manager
        .delegate_task(
            &team.team_id,
            "Worker",
            "main branch",
            Some("t-ask".into()),
            BTreeMap::new(),
        )
        .await
        .unwrap();
    assert_eq!(resumed.state, TaskState::Completed);
    let last = sends(&fake).pop().unwrap();
    assert_eq!(last.body["params"]["message"]["taskId"], "t-ask");
    assert_eq!(manager.get_team(&team.team_id).unwrap().tasks.len(), 6);
}

/// A member's JSON-RPC error fails the delegation and is recorded as a failed task with the
/// error as its summary.
#[tokio::test]
async fn a_remote_error_is_returned_and_recorded() {
    let fake = member("Flaky").await;
    let observer = Arc::new(Observer::default());
    let manager = manager(&observer);
    let team = manager
        .create_team("T".into(), "G".into(), vec![spec("Flaky", &fake.base)])
        .await
        .unwrap();
    let err = manager
        .delegate_task(&team.team_id, "Flaky", "error", None, BTreeMap::new())
        .await
        .unwrap_err();
    assert!(matches!(err, A2aError::Rpc { code: -32603, .. }), "{err}");
    let stored = manager.get_team(&team.team_id).unwrap();
    assert_eq!(stored.members[0].status, TeamMemberStatus::Failed);
    assert_eq!(stored.tasks[0].state, TaskState::Failed);
    assert!(
        stored.tasks[0]
            .summary
            .as_deref()
            .unwrap()
            .contains("member exploded")
    );
    let last = observer.snapshots.lock().unwrap().last().unwrap().clone();
    assert_eq!(last.tasks[0].state, TaskState::Failed);
}

/// Canceling a remote member's task asks the member (`tasks/cancel`) before marking it
/// canceled locally; if the member cannot be reached, nothing changes locally.
#[tokio::test]
async fn canceling_a_remote_task() {
    let fake = member("Worker").await;
    let observer = Arc::new(Observer::default());
    let manager = manager(&observer);
    let team = manager
        .create_team("T".into(), "G".into(), vec![spec("Worker", &fake.base)])
        .await
        .unwrap();
    manager
        .delegate_task(&team.team_id, "Worker", "ask", None, BTreeMap::new())
        .await
        .unwrap();
    let canceled = manager.cancel_task(&team.team_id, "t-ask").await.unwrap();
    assert_eq!(canceled.state, TaskState::Canceled);
    let cancel = fake
        .seen()
        .into_iter()
        .find(|s| s.body["method"] == "tasks/cancel")
        .expect("member was asked to cancel");
    assert_eq!(cancel.body["params"], json!({"id": "t-ask"}));
    let stored = manager.get_team(&team.team_id).unwrap();
    assert_eq!(stored.members[0].status, TeamMemberStatus::Idle);
    assert!(stored.members[0].active_task_id.is_none());

    // A member that refuses the cancel leaves the local record alone.
    let refusing = Fake::start(|seen| match seen.path.as_str() {
        "/.well-known/agent-card.json" => Reply::json(card(seen, "Stubborn", "JSONRPC")),
        _ if seen.body["method"] == "tasks/cancel" => Reply::text(500, "no"),
        _ => rpc_result(seen, task("t-s", "input-required", Some("?"), json!([]))),
    })
    .await;
    let other = manager
        .create_team(
            "T2".into(),
            "G".into(),
            vec![spec("Stubborn", &refusing.base)],
        )
        .await
        .unwrap();
    manager
        .delegate_task(&other.team_id, "Stubborn", "x", None, BTreeMap::new())
        .await
        .unwrap();
    let err = manager
        .cancel_task(&other.team_id, "t-s")
        .await
        .unwrap_err();
    assert!(
        matches!(err, A2aError::HttpStatus { status: 500, .. }),
        "{err}"
    );
    assert_eq!(
        manager.get_team(&other.team_id).unwrap().tasks[0].state,
        TaskState::InputRequired
    );
}

/// A member whose card cannot be fetched stops team creation (no half-built team) and is not
/// added to an existing team.
#[tokio::test]
async fn unreachable_members_are_rejected() {
    let missing = Fake::start(|_| Reply::text(404, "no card")).await;
    let good = member("Good").await;
    let observer = Arc::new(Observer::default());
    let manager = manager(&observer);
    let err = manager
        .create_team(
            "T".into(),
            "G".into(),
            vec![spec("Good", &good.base), spec("Ghost", &missing.base)],
        )
        .await
        .unwrap_err();
    assert!(
        matches!(err, A2aError::HttpStatus { status: 404, .. }),
        "{err}"
    );
    assert!(manager.list_teams().is_empty());
    assert!(observer.snapshots.lock().unwrap().is_empty());

    let team = manager
        .create_team("T".into(), "G".into(), vec![spec("Good", &good.base)])
        .await
        .unwrap();
    assert!(
        manager
            .add_member(&team.team_id, spec("Ghost", &missing.base))
            .await
            .is_err()
    );
    assert_eq!(manager.get_team(&team.team_id).unwrap().members.len(), 1);
}

/// A member whose card prefers HTTP+JSON is called over the REST binding.
#[tokio::test]
async fn rest_preferring_members_are_called_over_rest() {
    let fake = Fake::start(|seen| match seen.path.as_str() {
        "/.well-known/agent-card.json" => Reply::json(card(seen, "Rest", "HTTP+JSON")),
        "/v1/message:send" => Reply::json(task("t-rest", "completed", None,
            json!([{"kind": "text", "text": format!("REST got {}", seen.body["message"]["parts"][0]["text"])}]))),
        _ => Reply::text(404, "no"),
    })
    .await;
    let observer = Arc::new(Observer::default());
    let manager = manager(&observer);
    let team = manager
        .create_team("T".into(), "G".into(), vec![spec("Rest", &fake.base)])
        .await
        .unwrap();
    let task = manager
        .delegate_task(&team.team_id, "Rest", "hello", None, BTreeMap::new())
        .await
        .unwrap();
    assert_eq!(task.summary.as_deref(), Some("REST got \"hello\""));
    assert!(fake.paths().contains(&"/v1/message:send".to_string()));
}
