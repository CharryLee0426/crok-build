//! `a2a_team` tool — orchestrates hybrid agent teams using Google's Agent2Agent (A2A v0.3.0) protocol.
//!
//! Supports discovering external A2A agents (`/.well-known/agent-card.json`), forming teams of remote
//! A2A servers and local Crok specialist subagents, delegating tasks, exchanging multi-turn messages,
//! canceling tasks, and automatically forwarding A2UI surfaces returned by remote A2A teammates.

use std::collections::BTreeMap;
use std::sync::Arc;

use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use xai_grok_a2a::a2a::A2aClient;
use xai_grok_a2a::a2ui::A2uiMessage;
use xai_grok_a2a::team::{
    AgentTeamManager, LocalAgentRunner, TeamMemberSpec, TeamObserver, TeamSnapshot,
};

use super::render_a2ui::{emit_a2ui_updates, get_or_init_a2ui_registry};
use crate::notification::types::{A2aTeamUpdated, ToolNotification, ToolNotificationHandle};
use crate::types::requirements::{Expr, ToolRequirement};
use crate::types::resources::SharedResources;
use crate::types::tool::{ToolKind, ToolNamespace};
use crate::types::tool_metadata::{ToolMetadata, shared_resources};

pub const A2A_TEAM_TOOL_NAME: &str = "a2a_team";

/// Resource wrapper holding the session's shared [`AgentTeamManager`].
#[derive(Clone)]
pub struct SharedA2aTeamManager(pub Arc<AgentTeamManager>);

/// Observer bridging [`AgentTeamManager`] updates into [`ToolNotificationHandle`] and [`A2uiSurfaceRegistry`].
pub struct NotificationTeamObserver {
    notif_handle: Option<ToolNotificationHandle>,
    a2ui_registry: Arc<xai_grok_a2a::A2uiSurfaceRegistry>,
}

impl NotificationTeamObserver {
    pub fn new(
        notif_handle: Option<ToolNotificationHandle>,
        a2ui_registry: Arc<xai_grok_a2a::A2uiSurfaceRegistry>,
    ) -> Self {
        Self {
            notif_handle,
            a2ui_registry,
        }
    }
}

impl TeamObserver for NotificationTeamObserver {
    fn on_team_updated(&self, snapshot: TeamSnapshot) {
        if let Some(handle) = &self.notif_handle {
            let snap_val = serde_json::to_value(&snapshot).unwrap_or(Value::Null);
            handle.send(ToolNotification::A2aTeamUpdated(A2aTeamUpdated {
                team_id: snapshot.team_id,
                name: snapshot.name,
                goal: snapshot.goal,
                snapshot: snap_val,
                disbanded: snapshot.disbanded,
            }));
        }
    }

    fn on_teammate_a2ui(&self, member_name: &str, messages: Vec<A2uiMessage>) {
        let _ = emit_a2ui_updates(
            &self.a2ui_registry,
            self.notif_handle.as_ref(),
            &messages,
            Some(format!("UI from {member_name}")),
        );
    }
}

#[derive(Debug, Clone, Deserialize, Serialize, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum A2aTeamAction {
    /// Discover a remote A2A agent by fetching its `/.well-known/agent-card.json`.
    DiscoverAgent,
    /// Create a new A2A agent team with remote A2A endpoints and/or local subagents.
    CreateTeam,
    /// Add a member to an existing team.
    AddMember,
    /// Delegate a task to a team member via Google A2A `message/send`.
    DelegateTask,
    /// Send a follow-up message on an existing A2A task (`task_id`).
    SendMessage,
    /// Inspect status, members, skills, and task history of a team (or all teams).
    GetStatus,
    /// List pre-configured remote A2A agents from configuration.
    ListConfiguredAgents,
    /// Cancel a running A2A task on a team member (`tasks/cancel`).
    CancelTask,
    /// Disband an active agent team.
    DisbandTeam,
}

#[derive(Debug, Clone, Deserialize, Serialize, JsonSchema)]
pub struct A2aTeamMemberInput {
    #[serde(default)]
    pub member_id: Option<String>,
    pub name: String,
    #[serde(default)]
    pub role: String,
    /// Base URL of a remote Google A2A agent server (omit for a local specialist subagent or a pre-configured agent name).
    #[serde(default)]
    pub url: Option<String>,
    /// Optional Bearer auth token for the remote A2A server.
    #[serde(default)]
    pub auth_token: Option<String>,
    /// Optional extra HTTP headers for the remote A2A server.
    #[serde(default)]
    pub headers: BTreeMap<String, String>,
    /// Optional local subagent type (e.g. `general-purpose`, `explore`, `plan`) when running locally.
    #[serde(default)]
    pub subagent_type: Option<String>,
    /// Optional model override for a local subagent member.
    #[serde(default)]
    pub model: Option<String>,
}

impl From<A2aTeamMemberInput> for TeamMemberSpec {
    fn from(m: A2aTeamMemberInput) -> Self {
        Self {
            member_id: m.member_id,
            name: m.name,
            role: m.role,
            url: m.url,
            auth_token: m.auth_token,
            headers: m.headers,
            subagent_type: m.subagent_type,
            model: m.model,
        }
    }
}

#[derive(Debug, Clone, Deserialize, Serialize, JsonSchema)]
pub struct A2aTeamInput {
    pub action: A2aTeamAction,
    /// Target team ID (for `add_member`, `delegate_task`, `send_message`, `get_status`, `cancel_task`, `disband_team`).
    #[serde(default)]
    pub team_id: Option<String>,
    /// Team name (for `create_team`).
    #[serde(default)]
    pub name: Option<String>,
    /// High-level team goal (for `create_team`).
    #[serde(default)]
    pub goal: Option<String>,
    /// Initial team members (for `create_team`).
    #[serde(default)]
    pub members: Vec<A2aTeamMemberInput>,
    /// Single member definition (for `add_member`).
    #[serde(default)]
    pub member: Option<A2aTeamMemberInput>,
    /// Member ID or name (for `delegate_task`, `send_message`).
    #[serde(default)]
    pub member_id: Option<String>,
    /// Task prompt / message content (for `delegate_task`, `send_message`).
    #[serde(default)]
    pub message: Option<String>,
    /// Existing A2A task ID (for `send_message` follow-up or `cancel_task`).
    #[serde(default)]
    pub task_id: Option<String>,
    /// Remote A2A agent URL (for `discover_agent`).
    #[serde(default)]
    pub url: Option<String>,
    /// Optional Bearer auth token (for `discover_agent`).
    #[serde(default)]
    pub auth_token: Option<String>,
    /// Optional extra HTTP headers (for `discover_agent`).
    #[serde(default)]
    pub headers: BTreeMap<String, String>,
    /// Optional structured metadata passed along with A2A `message/send`.
    #[serde(default)]
    pub metadata: BTreeMap<String, Value>,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
pub struct A2aTeamOutput {
    pub ok: bool,
    pub data: Value,
    pub summary: String,
}

impl xai_tool_runtime::ToolOutput for A2aTeamOutput {}

/// Optional resource wrapper providing a [`LocalAgentRunner`] bridged to Crok's subagent runtime.
#[derive(Clone)]
pub struct SharedLocalA2aRunner(pub Arc<dyn LocalAgentRunner>);

/// Optional resource wrapper seeding pre-configured remote A2A agents from config.
#[derive(Clone, Default)]
pub struct ConfiguredA2aAgentsResource(pub Vec<xai_grok_a2a::team::ConfiguredA2aAgent>);

/// Default [`LocalAgentRunner`] that bridges A2A local team members to Crok's [`SubagentBackend`].
struct SubagentBackendLocalA2aRunner {
    backend: Arc<dyn super::task::backend::SubagentBackend>,
    parent_session_id: String,
    cwd: Option<String>,
}

#[async_trait::async_trait]
impl LocalAgentRunner for SubagentBackendLocalA2aRunner {
    async fn run_local_member(
        &self,
        member_name: &str,
        role: &str,
        subagent_type: Option<&str>,
        model: Option<&str>,
        prompt: &str,
        context_id: &str,
    ) -> Result<String, xai_grok_a2a::A2aError> {
        let mut overrides = super::task::types::SubagentRuntimeOverrides::default();
        overrides.model = model.map(str::to_owned);
        let request = super::task::types::SubagentRequest {
            id: uuid::Uuid::now_v7().to_string(),
            prompt: format!(
                "[A2A Team Context: {context_id} | Teammate: {member_name} ({role})]\n\n{prompt}"
            ),
            description: format!("A2A teammate {member_name}: {role}"),
            subagent_type: subagent_type.unwrap_or("general-purpose").to_string(),
            parent_session_id: self.parent_session_id.clone(),
            parent_prompt_id: None,
            resume_from: None,
            cwd: self.cwd.clone(),
            runtime_overrides: overrides,
            run_in_background: false,
            surface_completion: false,
            await_to_completion: true,
            fork_context: false,
            owner: super::task::types::SubagentOwner::Task,
            cancel_token: tokio_util::sync::CancellationToken::new(),
            spawn_root: super::task::types::SpawnRootSpan::default(),
            tool_call_id: None,
        };
        let result = self.backend.spawn(request, None).await.map_err(|e| {
            xai_grok_a2a::A2aError::Team(format!("local subagent spawn failed: {e}"))
        })?;
        if result.success {
            Ok(result.output.to_string())
        } else {
            Err(xai_grok_a2a::A2aError::Team(
                result
                    .error
                    .unwrap_or_else(|| "local subagent failed".to_string()),
            ))
        }
    }
}

/// Ensure a session has an [`AgentTeamManager`] in `SharedResources` and return it.
pub async fn get_or_init_team_manager(resources: &SharedResources) -> Arc<AgentTeamManager> {
    let a2ui_registry = get_or_init_a2ui_registry(resources).await;
    let mut guard = resources.lock().await;
    if let Some(existing) = guard.get::<SharedA2aTeamManager>() {
        return Arc::clone(&existing.0);
    }
    let notif_handle = super::render_a2ui::extract_notification_handle(&guard);
    let local_runner: Option<Arc<dyn LocalAgentRunner>> = guard
        .get::<SharedLocalA2aRunner>()
        .map(|r| Arc::clone(&r.0))
        .or_else(|| {
            let backend = guard
                .get::<super::task::backend::SubagentBackendResource>()
                .map(|r| Arc::clone(&r.0))?;
            let parent_session_id = guard
                .get::<super::task::types::SessionIdResource>()
                .map(|s| s.0.clone())
                .unwrap_or_default();
            let cwd = guard
                .get::<crate::types::resources::Cwd>()
                .map(|c| c.0.to_string_lossy().into_owned());
            Some(Arc::new(SubagentBackendLocalA2aRunner {
                backend,
                parent_session_id,
                cwd,
            }) as Arc<dyn LocalAgentRunner>)
        });
    let configured = guard
        .get::<ConfiguredA2aAgentsResource>()
        .map(|c| c.0.clone())
        .unwrap_or_default();
    let client = A2aClient::with_default_config()
        .unwrap_or_else(|_| A2aClient::new(Default::default()).expect("default reqwest client"));
    let observer = Arc::new(NotificationTeamObserver::new(notif_handle, a2ui_registry));
    let manager = Arc::new(AgentTeamManager::new(client, local_runner, Some(observer)));
    if !configured.is_empty() {
        manager.register_configured_agents(configured);
    }
    guard.insert(SharedA2aTeamManager(Arc::clone(&manager)));
    manager
}

#[derive(Debug, Default)]
pub struct A2aTeamTool;

impl ToolMetadata for A2aTeamTool {
    fn kind(&self) -> ToolKind {
        ToolKind::Task
    }

    fn tool_namespace(&self) -> ToolNamespace {
        ToolNamespace::GrokBuild
    }

    fn description_template(&self) -> &str {
        "Orchestrate an Agent Team using Google's Agent2Agent (A2A v0.3.0) protocol. Discover external A2A agents via /.well-known/agent-card.json, form hybrid teams combining remote A2A agents and local specialist subagents, delegate tasks via A2A message/send, send follow-up messages, monitor status, and cancel tasks. Any A2UI v1.0 UI surfaces returned by A2A teammates are automatically forwarded to the user's Desktop, WebUI, iOS, or Android client."
    }

    fn emitted_notifications(&self) -> &'static [&'static str] {
        &["A2aTeamUpdated", "A2uiSurfaceUpdated"]
    }

    fn requires_expr(&self) -> Expr<ToolRequirement> {
        Expr::True
    }
}

impl xai_tool_runtime::Tool for A2aTeamTool {
    type Args = A2aTeamInput;
    type Output = A2aTeamOutput;

    fn id(&self) -> xai_tool_protocol::ToolId {
        xai_tool_protocol::ToolId::new(A2A_TEAM_TOOL_NAME).expect("valid tool id")
    }

    fn description(
        &self,
        _ctx: &xai_tool_runtime::ListToolsContext,
    ) -> xai_tool_types::ToolDescription {
        xai_tool_types::ToolDescription::new(
            A2A_TEAM_TOOL_NAME,
            self.sanitized_description_template(),
        )
    }

    fn capabilities(&self) -> xai_tool_protocol::ToolCapabilities {
        xai_tool_protocol::ToolCapabilities {
            is_read_only: false,
            tool_scope: Some(xai_tool_protocol::ToolScope::Read),
            ..Default::default()
        }
    }

    #[tracing::instrument(name = "new_tool.a2a_team", skip_all)]
    async fn run(
        &self,
        ctx: xai_tool_runtime::ToolCallContext,
        input: A2aTeamInput,
    ) -> Result<A2aTeamOutput, xai_tool_runtime::ToolError> {
        let resources = shared_resources(&ctx)?;
        let manager = get_or_init_team_manager(&resources).await;

        let res: Result<A2aTeamOutput, String> = async {
            match input.action {
                A2aTeamAction::DiscoverAgent => {
                    let url = input
                        .url
                        .as_deref()
                        .ok_or_else(|| "discover_agent requires 'url'".to_string())?;
                    match manager
                        .discover_agent(url, input.auth_token, input.headers)
                        .await
                    {
                        Ok(card) => {
                            let summary = format!(
                                "Discovered A2A agent '{}' (v{}, {} skills) at {}",
                                card.name,
                                card.version,
                                card.skills.len(),
                                card.url
                            );
                            Ok(A2aTeamOutput {
                                ok: true,
                                data: serde_json::to_value(&card).unwrap_or(Value::Null),
                                summary,
                            })
                        }
                        Err(err) => Err(err.to_string()),
                    }
                }
                A2aTeamAction::CreateTeam => {
                    let name = input.name.unwrap_or_else(|| "A2A Agent Team".to_string());
                    let goal = input.goal.unwrap_or_default();
                    let specs: Vec<TeamMemberSpec> =
                        input.members.into_iter().map(Into::into).collect();
                    match manager.create_team(name, goal, specs).await {
                        Ok(team) => {
                            let summary = format!(
                                "Created A2A team '{}' ({}) with {} member(s).",
                                team.name,
                                team.team_id,
                                team.members.len()
                            );
                            Ok(A2aTeamOutput {
                                ok: true,
                                data: serde_json::to_value(&team).unwrap_or(Value::Null),
                                summary,
                            })
                        }
                        Err(err) => Err(err.to_string()),
                    }
                }
                A2aTeamAction::AddMember => {
                    let team_id = input
                        .team_id
                        .as_deref()
                        .ok_or_else(|| "add_member requires 'team_id'".to_string())?;
                    let member = input
                        .member
                        .ok_or_else(|| "add_member requires 'member'".to_string())?;
                    match manager.add_member(team_id, member.into()).await {
                        Ok(added) => {
                            let summary = format!(
                                "Added '{}' ({}) to team {}",
                                added.name, added.member_id, team_id
                            );
                            Ok(A2aTeamOutput {
                                ok: true,
                                data: serde_json::to_value(&added).unwrap_or(Value::Null),
                                summary,
                            })
                        }
                        Err(err) => Err(err.to_string()),
                    }
                }
                A2aTeamAction::DelegateTask | A2aTeamAction::SendMessage => {
                    let team_id = input.team_id.as_deref().ok_or_else(|| {
                        "delegate_task/send_message requires 'team_id'".to_string()
                    })?;
                    let member_id = input.member_id.as_deref().ok_or_else(|| {
                        "delegate_task/send_message requires 'member_id'".to_string()
                    })?;
                    let message = input.message.as_deref().ok_or_else(|| {
                        "delegate_task/send_message requires 'message'".to_string()
                    })?;
                    match manager
                        .delegate_task(team_id, member_id, message, input.task_id, input.metadata)
                        .await
                    {
                        Ok(task) => {
                            let summary = format!(
                                "A2A task {} for '{}' finished with state {:?}{}",
                                task.task_id,
                                task.member_name,
                                task.state,
                                task.summary
                                    .as_deref()
                                    .map(|s| format!(": {s}"))
                                    .unwrap_or_default()
                            );
                            Ok(A2aTeamOutput {
                                ok: true,
                                data: serde_json::to_value(&task).unwrap_or(Value::Null),
                                summary,
                            })
                        }
                        Err(err) => Err(err.to_string()),
                    }
                }
                A2aTeamAction::GetStatus => {
                    if let Some(team_id) = input.team_id.as_deref() {
                        match manager.get_team(team_id) {
                            Some(team) => {
                                let summary = format!(
                                    "Team '{}' ({}) has {} member(s) and {} task(s).",
                                    team.name,
                                    team.team_id,
                                    team.members.len(),
                                    team.tasks.len()
                                );
                                Ok(A2aTeamOutput {
                                    ok: true,
                                    data: serde_json::to_value(&team).unwrap_or(Value::Null),
                                    summary,
                                })
                            }
                            None => Err(format!("Team '{team_id}' not found")),
                        }
                    } else {
                        let teams = manager.list_teams();
                        let summary = format!("{} active A2A team(s).", teams.len());
                        Ok(A2aTeamOutput {
                            ok: true,
                            data: serde_json::to_value(&teams).unwrap_or(Value::Null),
                            summary,
                        })
                    }
                }
                A2aTeamAction::ListConfiguredAgents => {
                    let agents = manager.list_configured_agents();
                    let summary = format!("{} pre-configured remote A2A agent(s).", agents.len());
                    Ok(A2aTeamOutput {
                        ok: true,
                        data: serde_json::to_value(&agents).unwrap_or(Value::Null),
                        summary,
                    })
                }
                A2aTeamAction::CancelTask => {
                    let team_id = input
                        .team_id
                        .as_deref()
                        .ok_or_else(|| "cancel_task requires 'team_id'".to_string())?;
                    let task_id = input
                        .task_id
                        .as_deref()
                        .ok_or_else(|| "cancel_task requires 'task_id'".to_string())?;
                    match manager.cancel_task(team_id, task_id).await {
                        Ok(task) => Ok(A2aTeamOutput {
                            ok: true,
                            data: serde_json::to_value(&task).unwrap_or(Value::Null),
                            summary: format!("Canceled A2A task {}", task.task_id),
                        }),
                        Err(err) => Err(err.to_string()),
                    }
                }
                A2aTeamAction::DisbandTeam => {
                    let team_id = input
                        .team_id
                        .as_deref()
                        .ok_or_else(|| "disband_team requires 'team_id'".to_string())?;
                    match manager.disband_team(team_id) {
                        Some(team) => Ok(A2aTeamOutput {
                            ok: true,
                            data: json!({ "teamId": team.team_id, "disbanded": true }),
                            summary: format!(
                                "Disbanded A2A team '{}' ({})",
                                team.name, team.team_id
                            ),
                        }),
                        None => Err(format!("Team '{team_id}' not found")),
                    }
                }
            }
        }
        .await;

        match res {
            Ok(out) => Ok(out),
            Err(err) => Ok(A2aTeamOutput {
                ok: false,
                data: json!({ "error": err }),
                summary: format!("A2A team operation failed: {err}"),
            }),
        }
    }
}

#[cfg(test)]
#[path = "a2a_team_tests.rs"]
mod tests;
