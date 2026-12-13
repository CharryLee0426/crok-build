//! End-to-end team tests: several real in-process A2A servers (one token-protected) and a
//! local subagent, coordinated through `AgentTeamManager` with the real client. Work flows
//! from one member to the next, every remote agent sees the team's context, A2UI from a
//! teammate reaches the observer, and cancellation reaches the remote server.

mod common;

use std::collections::BTreeMap;
use std::sync::{Arc, Mutex};

use async_trait::async_trait;
use common::{ScriptedExecutor, text_artifact};
use serde_json::json;
use xai_grok_a2a::a2a::A2aTaskExecutor;
use xai_grok_a2a::a2ui::{
    A2uiMessage, A2uiSurfaceRegistry, encode_a2ui_data_part, resolve_json_pointer,
};
use xai_grok_a2a::team::{ConfiguredA2aAgent, TeamMemberSpec, TeamObserver};
use xai_grok_a2a::{
    A2aClient, A2aError, A2aServerConfig, A2aServerHandle, AgentTeamManager, LocalAgentRunner,
    Message, TaskState, TeamMemberStatus, TeamSnapshot, TransportProtocol,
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

struct DocsRunner;

#[async_trait]
impl LocalAgentRunner for DocsRunner {
    async fn run_local_member(
        &self,
        member_name: &str,
        _role: &str,
        _subagent_type: Option<&str>,
        _model: Option<&str>,
        prompt: &str,
        _context_id: &str,
    ) -> Result<String, A2aError> {
        Ok(format!("{member_name} documented [{prompt}]"))
    }
}

/// Every message the agent received, as (context id, text).
type Inbox = Arc<Mutex<Vec<(Option<String>, String)>>>;

async fn agent(
    name: &str,
    token: Option<&str>,
    reply: impl Fn(&str) -> String + Send + Sync + 'static,
) -> (A2aServerHandle, Inbox) {
    let inbox: Inbox = Arc::default();
    let log = inbox.clone();
    let reply = Arc::new(reply);
    let executor = ScriptedExecutor::new(move |message: Message, ctx| {
        let log = log.clone();
        let reply = reply.clone();
        async move {
            let text = message.text_content();
            log.lock()
                .unwrap()
                .push((message.context_id.clone(), text.clone()));
            if text.starts_with("WAIT") {
                ctx.update_status(
                    TaskState::InputRequired,
                    Some(Message::agent_text("waiting")),
                    true,
                );
                return Ok(());
            }
            ctx.add_artifact(text_artifact("out", &reply(&text)), None, Some(true));
            Ok(())
        }
    });
    let server = start(name, token, executor).await;
    (server, inbox)
}

async fn start(
    name: &str,
    token: Option<&str>,
    executor: Arc<dyn A2aTaskExecutor>,
) -> A2aServerHandle {
    A2aServerHandle::start(
        A2aServerConfig {
            bind_addr: "127.0.0.1:0".into(),
            agent_name: name.into(),
            agent_description: format!("{name} agent"),
            auth_token: token.map(str::to_owned),
            ..A2aServerConfig::default()
        },
        executor,
    )
    .await
    .unwrap()
}

fn remote(name: &str, url: String) -> TeamMemberSpec {
    TeamMemberSpec {
        member_id: None,
        name: name.into(),
        role: String::new(),
        url: Some(url),
        auth_token: None,
        headers: BTreeMap::new(),
        subagent_type: None,
        model: None,
    }
}

/// A reviewer that answers with text and an A2UI review card bound to its verdict.
fn reviewer_executor() -> Arc<ScriptedExecutor> {
    ScriptedExecutor::new(|message, ctx| async move {
        let verdict = format!("LGTM: {}", message.text_content());
        let card = A2uiMessage::from_wire_value(&json!({
            "version": "1.0",
            "createSurface": {
                "surfaceId": "review",
                "components": [
                    {"id": "root", "component": "Card", "child": "verdict"},
                    {"id": "verdict", "component": "Text", "text": {"@path": "/verdict"}}
                ],
                "dataModel": {"verdict": verdict}
            }
        }))
        .unwrap();
        ctx.add_artifact(
            common::artifact(
                "review",
                vec![
                    xai_grok_a2a::Part::text(verdict.clone()),
                    encode_a2ui_data_part(&[card]),
                ],
            ),
            None,
            Some(true),
        );
        Ok(())
    })
}

/// Planner → Coder → (token-protected) Reviewer → local Docs: each output feeds the next
/// prompt, every remote agent receives the team's context id, the reviewer's A2UI card reaches
/// the observer and renders, and the final snapshot shows the whole team done.
#[tokio::test]
async fn a_team_of_real_agents_works_a_pipeline() {
    let (planner, planner_inbox) = agent("Planner", None, |t| format!("plan({t})")).await;
    let (coder, coder_inbox) = agent("Coder", None, |t| format!("code({t})")).await;
    let reviewer = start("Reviewer", Some("review-token"), reviewer_executor()).await;

    let observer = Arc::new(Observer::default());
    let manager = AgentTeamManager::new(
        A2aClient::with_default_config().unwrap(),
        Some(Arc::new(DocsRunner)),
        Some(observer.clone() as Arc<dyn TeamObserver>),
    );
    manager.register_configured_agents(vec![ConfiguredA2aAgent {
        id: "Reviewer".into(),
        name: "Reviewer".into(),
        url: format!("http://{}", reviewer.local_addr),
        role: Some("Reviews code".into()),
        auth_token: Some("review-token".into()),
        headers: BTreeMap::new(),
    }]);

    let team = manager
        .create_team(
            "Ship it".into(),
            "Add a feature".into(),
            vec![
                remote("Planner", format!("http://{}", planner.local_addr)),
                remote("Coder", format!("http://{}/", coder.local_addr)),
                TeamMemberSpec {
                    url: None,
                    ..remote("Reviewer", String::new())
                },
                TeamMemberSpec {
                    url: None,
                    role: "Writes docs".into(),
                    ..remote("Docs", String::new())
                },
            ],
        )
        .await
        .unwrap();
    assert_eq!(team.members.len(), 4);
    assert_eq!(team.members[0].agent_card.name, "Planner");
    assert_eq!(team.members[2].role, "Reviews code");

    let mut input = "feature X".to_string();
    for member in ["Planner", "Coder", "Reviewer", "Docs"] {
        let task = manager
            .delegate_task(&team.team_id, member, &input, None, BTreeMap::new())
            .await
            .unwrap();
        assert_eq!(task.state, TaskState::Completed, "{member}");
        input = task.summary.unwrap();
    }
    assert_eq!(input, "Docs documented [LGTM: code(plan(feature X))]");

    for inbox in [&planner_inbox, &coder_inbox] {
        let seen = inbox.lock().unwrap();
        assert_eq!(seen.len(), 1);
        assert_eq!(seen[0].0.as_deref(), Some(team.context_id.as_str()));
    }

    let a2ui = observer.a2ui.lock().unwrap().clone();
    assert_eq!(a2ui.len(), 1);
    assert_eq!(a2ui[0].0, "Reviewer");
    let snaps = A2uiSurfaceRegistry::new()
        .apply_messages(&a2ui[0].1, None)
        .unwrap();
    assert_eq!(
        resolve_json_pointer(&snaps[0].data_model, "/verdict"),
        Some(&json!("LGTM: code(plan(feature X))"))
    );

    let last = observer.snapshots.lock().unwrap().last().unwrap().clone();
    assert!(
        last.members
            .iter()
            .all(|m| m.status == TeamMemberStatus::Completed)
    );
    assert_eq!(last.tasks.len(), 4);
    let transports: Vec<_> = last.members.iter().map(|m| m.transport.as_str()).collect();
    assert_eq!(
        transports,
        ["a2a-remote", "a2a-remote", "a2a-remote", "a2a-local"]
    );
}

/// Work delegated to several real agents at once runs concurrently and lands on the right
/// member.
#[tokio::test]
async fn parallel_delegation_to_several_agents() {
    let mut servers = Vec::new();
    let mut specs = Vec::new();
    for name in ["A", "B", "C"] {
        let (server, _) = agent(name, None, move |t| format!("{name} handled {t}")).await;
        specs.push(remote(name, format!("http://{}", server.local_addr)));
        servers.push(server);
    }
    let manager = AgentTeamManager::new(A2aClient::with_default_config().unwrap(), None, None);
    let team = manager
        .create_team("P".into(), "G".into(), specs)
        .await
        .unwrap();
    let jobs = ["A", "B", "C"].map(|name| {
        let manager = &manager;
        let team_id = team.team_id.clone();
        async move {
            manager
                .delegate_task(
                    &team_id,
                    name,
                    &format!("job-{name}"),
                    None,
                    BTreeMap::new(),
                )
                .await
                .unwrap()
        }
    });
    let results = futures::future::join_all(jobs).await;
    for (task, name) in results.iter().zip(["A", "B", "C"]) {
        assert_eq!(task.member_name, name);
        assert_eq!(
            task.summary.as_deref(),
            Some(format!("{name} handled job-{name}").as_str())
        );
    }
    assert_eq!(manager.get_team(&team.team_id).unwrap().tasks.len(), 3);
}

/// A remote task waiting for input can be canceled through the team: the remote server's
/// task becomes canceled too.
#[tokio::test]
async fn canceling_through_the_team_reaches_the_server() {
    let (server, _) = agent("Waiter", None, |t| t.to_string()).await;
    let manager = AgentTeamManager::new(A2aClient::with_default_config().unwrap(), None, None);
    let team = manager
        .create_team(
            "C".into(),
            "G".into(),
            vec![remote("Waiter", format!("http://{}", server.local_addr))],
        )
        .await
        .unwrap();
    let waiting = manager
        .delegate_task(
            &team.team_id,
            "Waiter",
            "WAIT for me",
            None,
            BTreeMap::new(),
        )
        .await
        .unwrap();
    assert_eq!(waiting.state, TaskState::InputRequired);
    assert_eq!(
        manager.get_team(&team.team_id).unwrap().members[0].status,
        TeamMemberStatus::InputRequired
    );

    let canceled = manager
        .cancel_task(&team.team_id, &waiting.task_id)
        .await
        .unwrap();
    assert_eq!(canceled.state, TaskState::Canceled);
    let remote_task = A2aClient::with_default_config()
        .unwrap()
        .get_task(
            &server.agent_card.url,
            &TransportProtocol::JsonRpc,
            &waiting.task_id,
            None,
            None,
        )
        .await
        .unwrap();
    assert_eq!(remote_task.status.state, TaskState::Canceled);
}

/// A member whose server needs a token it was not given fails the delegation with the
/// server's 401, and the team records the failure.
#[tokio::test]
async fn a_member_without_its_token_fails_cleanly() {
    let (server, inbox) = agent("Locked", Some("right"), |t| t.to_string()).await;
    let manager = AgentTeamManager::new(A2aClient::with_default_config().unwrap(), None, None);
    let team = manager
        .create_team(
            "L".into(),
            "G".into(),
            vec![remote("Locked", format!("http://{}", server.local_addr))],
        )
        .await
        .unwrap();
    let err = manager
        .delegate_task(&team.team_id, "Locked", "hi", None, BTreeMap::new())
        .await
        .unwrap_err();
    assert!(
        matches!(err, A2aError::HttpStatus { status: 401, .. }),
        "{err}"
    );
    assert!(inbox.lock().unwrap().is_empty());
    let stored = manager.get_team(&team.team_id).unwrap();
    assert_eq!(stored.members[0].status, TeamMemberStatus::Failed);
    assert_eq!(stored.tasks[0].state, TaskState::Failed);
}
