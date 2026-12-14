//! A2A-based Agent Team orchestration supporting both remote Google A2A servers and
//! local Crok subagents wrapped with A2A Agent Cards and Task lifecycles.

use std::collections::BTreeMap;
use std::sync::Arc;

use async_trait::async_trait;
use dashmap::DashMap;
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::a2a::{
    A2aAuth, A2aClient, A2aError, AgentCapabilities, AgentCard, AgentSkill, Artifact, Message,
    MessageSendConfiguration, MessageSendParams, Part, SendMessageResult, Task, TaskState,
    TaskStatus, TransportProtocol,
};
use crate::a2ui::{A2uiMessage, decode_a2ui_data_part};

/// Callback trait allowing [`AgentTeamManager`] to invoke local Crok subagents as A2A team members.
#[async_trait]
pub trait LocalAgentRunner: Send + Sync + 'static {
    async fn run_local_member(
        &self,
        member_name: &str,
        role: &str,
        subagent_type: Option<&str>,
        model: Option<&str>,
        prompt: &str,
        context_id: &str,
    ) -> Result<String, A2aError>;
}

/// Optional observer notified whenever team state or A2UI surfaces from teammates change.
pub trait TeamObserver: Send + Sync + 'static {
    fn on_team_updated(&self, snapshot: TeamSnapshot);
    fn on_teammate_a2ui(&self, member_name: &str, messages: Vec<A2uiMessage>);
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum TeamMemberKind {
    RemoteA2a {
        url: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        auth_token: Option<String>,
        #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
        headers: BTreeMap<String, String>,
    },
    LocalSubagent {
        #[serde(default, skip_serializing_if = "Option::is_none")]
        subagent_type: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        model: Option<String>,
    },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TeamMemberStatus {
    Idle,
    Working,
    InputRequired,
    Completed,
    Failed,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TeamMember {
    pub member_id: String,
    pub name: String,
    pub role: String,
    pub member_kind: TeamMemberKind,
    pub status: TeamMemberStatus,
    pub agent_card: AgentCard,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub active_task_id: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TeamTask {
    pub task_id: String,
    pub context_id: String,
    pub member_id: String,
    pub member_name: String,
    pub prompt: String,
    pub state: TaskState,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub summary: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub artifacts: Vec<Artifact>,
    pub updated_at: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Team {
    pub team_id: String,
    pub name: String,
    pub goal: String,
    pub context_id: String,
    pub members: Vec<TeamMember>,
    pub tasks: Vec<TeamTask>,
    pub created_at: String,
}

/// Compact wire snapshot of a team member for ACP/desktop/mobile UI updates.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TeamMemberSnapshot {
    pub member_id: String,
    pub name: String,
    pub role: String,
    pub transport: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub url: Option<String>,
    pub status: TeamMemberStatus,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub skills: Vec<String>,
}

/// Compact wire snapshot of a team task for ACP/desktop/mobile UI updates.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TeamTaskSnapshot {
    pub task_id: String,
    pub member_id: String,
    pub member_name: String,
    pub state: TaskState,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub summary: Option<String>,
}

/// Compact wire snapshot of an active A2A Agent Team.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TeamSnapshot {
    pub team_id: String,
    pub name: String,
    pub goal: String,
    pub members: Vec<TeamMemberSnapshot>,
    pub tasks: Vec<TeamTaskSnapshot>,
    #[serde(default)]
    pub disbanded: bool,
}

impl Team {
    pub fn to_snapshot(&self, disbanded: bool) -> TeamSnapshot {
        TeamSnapshot {
            team_id: self.team_id.clone(),
            name: self.name.clone(),
            goal: self.goal.clone(),
            members: self
                .members
                .iter()
                .map(|m| {
                    let (transport, url) = match &m.member_kind {
                        TeamMemberKind::RemoteA2a { url, .. } => {
                            ("a2a-remote".to_string(), Some(url.clone()))
                        }
                        TeamMemberKind::LocalSubagent { .. } => ("a2a-local".to_string(), None),
                    };
                    TeamMemberSnapshot {
                        member_id: m.member_id.clone(),
                        name: m.name.clone(),
                        role: m.role.clone(),
                        transport,
                        url,
                        status: m.status,
                        skills: m.agent_card.skills.iter().map(|s| s.name.clone()).collect(),
                    }
                })
                .collect(),
            tasks: self
                .tasks
                .iter()
                .map(|t| TeamTaskSnapshot {
                    task_id: t.task_id.clone(),
                    member_id: t.member_id.clone(),
                    member_name: t.member_name.clone(),
                    state: t.state,
                    summary: t.summary.clone(),
                })
                .collect(),
            disbanded,
        }
    }
}

/// Spec used when adding a member to a team.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TeamMemberSpec {
    #[serde(default)]
    pub member_id: Option<String>,
    pub name: String,
    pub role: String,
    #[serde(default)]
    pub url: Option<String>,
    #[serde(default)]
    pub auth_token: Option<String>,
    #[serde(default)]
    pub headers: BTreeMap<String, String>,
    #[serde(default)]
    pub subagent_type: Option<String>,
    #[serde(default)]
    pub model: Option<String>,
}

/// Pre-configured remote A2A agent entry from user/project configuration.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConfiguredA2aAgent {
    pub id: String,
    pub name: String,
    pub url: String,
    #[serde(default)]
    pub role: Option<String>,
    #[serde(default)]
    pub auth_token: Option<String>,
    #[serde(default)]
    pub headers: BTreeMap<String, String>,
}

/// Coordinates A2A-based Agent Teams across remote A2A servers and local subagents.
pub struct AgentTeamManager {
    client: A2aClient,
    teams: DashMap<String, Team>,
    configured_agents: DashMap<String, ConfiguredA2aAgent>,
    local_runner: Option<Arc<dyn LocalAgentRunner>>,
    observer: Option<Arc<dyn TeamObserver>>,
}

impl AgentTeamManager {
    pub fn new(
        client: A2aClient,
        local_runner: Option<Arc<dyn LocalAgentRunner>>,
        observer: Option<Arc<dyn TeamObserver>>,
    ) -> Self {
        Self {
            client,
            teams: DashMap::new(),
            configured_agents: DashMap::new(),
            local_runner,
            observer,
        }
    }

    pub fn register_configured_agents(&self, agents: Vec<ConfiguredA2aAgent>) {
        for agent in agents {
            self.configured_agents.insert(agent.id.clone(), agent);
        }
    }

    pub fn list_configured_agents(&self) -> Vec<ConfiguredA2aAgent> {
        self.configured_agents
            .iter()
            .map(|e| e.value().clone())
            .collect()
    }

    /// Discover an external A2A agent via its Agent Card.
    pub async fn discover_agent(
        &self,
        url: &str,
        auth_token: Option<String>,
        headers: BTreeMap<String, String>,
    ) -> Result<AgentCard, A2aError> {
        let auth = A2aAuth {
            bearer_token: auth_token,
            headers,
        };
        self.client.discover_agent_card(url, Some(&auth)).await
    }

    /// Create a new A2A Agent Team with initial members (remote A2A URLs and/or local subagents).
    pub async fn create_team(
        &self,
        name: String,
        goal: String,
        specs: Vec<TeamMemberSpec>,
    ) -> Result<Team, A2aError> {
        let team_id = format!("team-{}", uuid::Uuid::now_v7());
        let context_id = format!("ctx-{}", uuid::Uuid::now_v7());
        let mut members = Vec::with_capacity(specs.len());
        for spec in specs {
            members.push(self.build_member(spec).await?);
        }

        let team = Team {
            team_id: team_id.clone(),
            name,
            goal,
            context_id,
            members,
            tasks: Vec::new(),
            created_at: chrono::Utc::now().to_rfc3339(),
        };
        self.teams.insert(team_id, team.clone());
        self.notify(&team, false);
        Ok(team)
    }

    /// Add a member (remote A2A agent or local subagent) to an existing team.
    pub async fn add_member(
        &self,
        team_id: &str,
        spec: TeamMemberSpec,
    ) -> Result<TeamMember, A2aError> {
        if !self.teams.contains_key(team_id) {
            return Err(A2aError::Team(format!("Team '{team_id}' not found")));
        }
        let member = self.build_member(spec).await?;
        let mut team = self
            .teams
            .get_mut(team_id)
            .ok_or_else(|| A2aError::Team(format!("Team '{team_id}' not found")))?;
        team.members.push(member.clone());
        let snapshot_team = team.clone();
        drop(team);
        self.notify(&snapshot_team, false);
        Ok(member)
    }

    /// Delegate a task to a specific team member using Google A2A (`message/send` for remote
    /// agents, or local A2A-bridged subagent execution).
    pub async fn delegate_task(
        &self,
        team_id: &str,
        member_ref: &str,
        prompt: &str,
        existing_task_id: Option<String>,
        metadata: BTreeMap<String, Value>,
    ) -> Result<TeamTask, A2aError> {
        let (member, team_context_id) = {
            let mut team = self
                .teams
                .get_mut(team_id)
                .ok_or_else(|| A2aError::Team(format!("Team '{team_id}' not found")))?;
            let idx = team
                .members
                .iter()
                .position(|m| m.member_id == member_ref || m.name.eq_ignore_ascii_case(member_ref))
                .ok_or_else(|| {
                    A2aError::Team(format!(
                        "Member '{member_ref}' not found in team '{team_id}'"
                    ))
                })?;
            team.members[idx].status = TeamMemberStatus::Working;
            let member = team.members[idx].clone();
            let ctx_id = team.context_id.clone();
            let snapshot_team = team.clone();
            drop(team);
            self.notify(&snapshot_team, false);
            (member, ctx_id)
        };

        // Evaluated in its own block so a failure (`?`) lands in `result` and is recorded below
        // instead of returning early with the member still marked working.
        let result: Result<Task, A2aError> = async {
            match &member.member_kind {
                TeamMemberKind::RemoteA2a {
                    auth_token,
                    headers,
                    ..
                } => {
                    let (endpoint, transport) = A2aClient::select_endpoint(&member.agent_card);
                    let mut msg = Message::user_text(prompt);
                    msg.context_id = Some(team_context_id.clone());
                    msg.task_id = existing_task_id.clone();
                    let params = MessageSendParams {
                        message: msg,
                        configuration: Some(MessageSendConfiguration {
                            accepted_output_modes: vec![
                                "text/plain".to_string(),
                                "application/json".to_string(),
                                crate::a2ui::A2UI_MIME_TYPE.to_string(),
                            ],
                            history_length: Some(10),
                            blocking: Some(true),
                        }),
                        metadata,
                    };
                    let auth = A2aAuth {
                        bearer_token: auth_token.clone(),
                        headers: headers.clone(),
                    };
                    match self
                        .client
                        .send_message(&endpoint, &transport, params, Some(&auth))
                        .await?
                    {
                        SendMessageResult::Task(task) => Ok(task),
                        SendMessageResult::Message(msg) => {
                            let task_id = msg
                                .task_id
                                .clone()
                                .unwrap_or_else(|| uuid::Uuid::now_v7().to_string());
                            let text = msg.text_content();
                            let artifact = Artifact {
                                artifact_id: uuid::Uuid::now_v7().to_string(),
                                name: Some("response".to_string()),
                                description: None,
                                parts: msg.parts.clone(),
                                metadata: BTreeMap::new(),
                                extensions: Vec::new(),
                            };
                            Ok(Task {
                                id: task_id,
                                context_id: msg.context_id.unwrap_or(team_context_id.clone()),
                                status: TaskStatus::now(
                                    TaskState::Completed,
                                    Some(Message::agent_text(text)),
                                ),
                                history: Vec::new(),
                                artifacts: vec![artifact],
                                metadata: BTreeMap::new(),
                                kind: "task".to_string(),
                            })
                        }
                    }
                }
                TeamMemberKind::LocalSubagent {
                    subagent_type,
                    model,
                } => {
                    let runner = self.local_runner.as_ref().ok_or_else(|| {
                        A2aError::Team(
                            "Local subagent runner is not wired in this runtime; use a remote A2A agent URL"
                                .to_string(),
                        )
                    })?;
                    let output = runner
                        .run_local_member(
                            &member.name,
                            &member.role,
                            subagent_type.as_deref(),
                            model.as_deref(),
                            prompt,
                            &team_context_id,
                        )
                        .await?;
                    let task_id = existing_task_id
                        .clone()
                        .unwrap_or_else(|| uuid::Uuid::now_v7().to_string());
                    Ok(Task {
                        id: task_id,
                        context_id: team_context_id.clone(),
                        status: TaskStatus::now(
                            TaskState::Completed,
                            Some(Message::agent_text(output.clone())),
                        ),
                        history: Vec::new(),
                        artifacts: vec![Artifact {
                            artifact_id: uuid::Uuid::now_v7().to_string(),
                            name: Some(format!("{}_result", member.name)),
                            description: Some(format!("Output from {}", member.role)),
                            parts: vec![Part::text(output)],
                            metadata: BTreeMap::new(),
                            extensions: Vec::new(),
                        }],
                        metadata: BTreeMap::new(),
                        kind: "task".to_string(),
                    })
                }
            }
        }
        .await;

        // Forward any A2UI DataParts emitted by remote A2A teammates to the observer!
        if let Ok(task) = &result {
            let mut forwarded_a2ui = Vec::new();
            for artifact in &task.artifacts {
                for part in &artifact.parts {
                    if let Some(Ok(msgs)) = decode_a2ui_data_part(part) {
                        forwarded_a2ui.extend(msgs);
                    }
                }
            }
            if let Some(status_msg) = &task.status.message {
                for part in &status_msg.parts {
                    if let Some(Ok(msgs)) = decode_a2ui_data_part(part) {
                        forwarded_a2ui.extend(msgs);
                    }
                }
            }
            if !forwarded_a2ui.is_empty()
                && let Some(observer) = &self.observer
            {
                observer.on_teammate_a2ui(&member.name, forwarded_a2ui);
            }
        }

        let team_task = match result {
            Ok(task) => {
                let summary = task.summary_text();
                let new_member_status = match task.status.state {
                    TaskState::Completed => TeamMemberStatus::Completed,
                    TaskState::InputRequired | TaskState::AuthRequired => {
                        TeamMemberStatus::InputRequired
                    }
                    TaskState::Failed | TaskState::Rejected | TaskState::Canceled => {
                        TeamMemberStatus::Failed
                    }
                    _ => TeamMemberStatus::Idle,
                };
                let team_task = TeamTask {
                    task_id: task.id.clone(),
                    context_id: task.context_id.clone(),
                    member_id: member.member_id.clone(),
                    member_name: member.name.clone(),
                    prompt: prompt.to_string(),
                    state: task.status.state,
                    summary: (!summary.is_empty()).then_some(summary),
                    artifacts: task.artifacts,
                    updated_at: chrono::Utc::now().to_rfc3339(),
                };
                self.record_task_outcome(
                    team_id,
                    &member.member_id,
                    new_member_status,
                    team_task.clone(),
                );
                Ok(team_task)
            }
            Err(err) => {
                let failed_task = TeamTask {
                    task_id: existing_task_id.unwrap_or_else(|| uuid::Uuid::now_v7().to_string()),
                    context_id: team_context_id,
                    member_id: member.member_id.clone(),
                    member_name: member.name.clone(),
                    prompt: prompt.to_string(),
                    state: TaskState::Failed,
                    summary: Some(err.to_string()),
                    artifacts: Vec::new(),
                    updated_at: chrono::Utc::now().to_rfc3339(),
                };
                self.record_task_outcome(
                    team_id,
                    &member.member_id,
                    TeamMemberStatus::Failed,
                    failed_task,
                );
                Err(err)
            }
        }?;

        Ok(team_task)
    }

    /// Cancel a remote A2A task on a team member.
    pub async fn cancel_task(&self, team_id: &str, task_id: &str) -> Result<TeamTask, A2aError> {
        let member = {
            let team = self
                .teams
                .get(team_id)
                .ok_or_else(|| A2aError::Team(format!("Team '{team_id}' not found")))?;
            let task = team
                .tasks
                .iter()
                .find(|t| t.task_id == task_id)
                .ok_or_else(|| A2aError::TaskNotFound(task_id.to_string()))?;
            team.members
                .iter()
                .find(|m| m.member_id == task.member_id)
                .cloned()
                .ok_or_else(|| A2aError::Team("Task member no longer in team".to_string()))?
        };

        if let TeamMemberKind::RemoteA2a {
            auth_token,
            headers,
            ..
        } = &member.member_kind
        {
            let (endpoint, transport) = A2aClient::select_endpoint(&member.agent_card);
            let auth = A2aAuth {
                bearer_token: auth_token.clone(),
                headers: headers.clone(),
            };
            let _ = self
                .client
                .cancel_task(&endpoint, &transport, task_id, Some(&auth))
                .await?;
        }

        let mut team = self
            .teams
            .get_mut(team_id)
            .ok_or_else(|| A2aError::Team(format!("Team '{team_id}' not found")))?;
        let updated = {
            let task = team
                .tasks
                .iter_mut()
                .find(|t| t.task_id == task_id)
                .ok_or_else(|| A2aError::TaskNotFound(task_id.to_string()))?;
            task.state = TaskState::Canceled;
            task.updated_at = chrono::Utc::now().to_rfc3339();
            task.clone()
        };
        if let Some(m) = team
            .members
            .iter_mut()
            .find(|m| m.member_id == member.member_id)
        {
            m.status = TeamMemberStatus::Idle;
            m.active_task_id = None;
        }
        let snapshot_team = team.clone();
        drop(team);
        self.notify(&snapshot_team, false);
        Ok(updated)
    }

    pub fn get_team(&self, team_id: &str) -> Option<Team> {
        self.teams.get(team_id).map(|t| t.clone())
    }

    pub fn list_teams(&self) -> Vec<Team> {
        self.teams.iter().map(|t| t.clone()).collect()
    }

    pub fn disband_team(&self, team_id: &str) -> Option<Team> {
        let (_, team) = self.teams.remove(team_id)?;
        self.notify(&team, true);
        Some(team)
    }

    fn record_task_outcome(
        &self,
        team_id: &str,
        member_id: &str,
        member_status: TeamMemberStatus,
        task: TeamTask,
    ) {
        if let Some(mut team) = self.teams.get_mut(team_id) {
            if let Some(m) = team.members.iter_mut().find(|m| m.member_id == member_id) {
                m.status = member_status;
                m.active_task_id = if task.state.is_terminal() {
                    None
                } else {
                    Some(task.task_id.clone())
                };
            }
            if let Some(existing) = team.tasks.iter_mut().find(|t| t.task_id == task.task_id) {
                *existing = task;
            } else {
                team.tasks.push(task);
            }
            let snapshot_team = team.clone();
            drop(team);
            self.notify(&snapshot_team, false);
        }
    }

    fn notify(&self, team: &Team, disbanded: bool) {
        if let Some(observer) = &self.observer {
            observer.on_team_updated(team.to_snapshot(disbanded));
        }
    }

    async fn build_member(&self, mut spec: TeamMemberSpec) -> Result<TeamMember, A2aError> {
        // Resolve pre-configured remote agent by id or name if no explicit URL was passed. The
        // registry is keyed by id, so a display name is matched against each entry's `name`.
        if spec.url.is_none()
            && let Some(cfg) = self
                .configured_agents
                .get(&spec.name)
                .or_else(|| {
                    spec.member_id
                        .as_deref()
                        .and_then(|id| self.configured_agents.get(id))
                })
                .map(|e| e.value().clone())
                .or_else(|| {
                    let wanted = spec.name.trim();
                    self.configured_agents
                        .iter()
                        .find(|e| e.value().name.trim().eq_ignore_ascii_case(wanted))
                        .map(|e| e.value().clone())
                })
        {
            spec.url = Some(cfg.url);
            if spec.auth_token.is_none() {
                spec.auth_token = cfg.auth_token;
            }
            if spec.headers.is_empty() {
                spec.headers = cfg.headers;
            }
            if spec.role.trim().is_empty()
                && let Some(role) = cfg.role
            {
                spec.role = role;
            }
        }

        let member_id = spec
            .member_id
            .unwrap_or_else(|| format!("member-{}", uuid::Uuid::now_v7()));

        if let Some(url) = spec.url {
            let auth = A2aAuth {
                bearer_token: spec.auth_token.clone(),
                headers: spec.headers.clone(),
            };
            let card = self.client.discover_agent_card(&url, Some(&auth)).await?;
            Ok(TeamMember {
                member_id,
                name: if spec.name.trim().is_empty() {
                    card.name.clone()
                } else {
                    spec.name
                },
                role: if spec.role.trim().is_empty() {
                    card.description.clone()
                } else {
                    spec.role
                },
                member_kind: TeamMemberKind::RemoteA2a {
                    url,
                    auth_token: spec.auth_token,
                    headers: spec.headers,
                },
                status: TeamMemberStatus::Idle,
                agent_card: card,
                active_task_id: None,
            })
        } else {
            let card = AgentCard {
                protocol_version: crate::a2a::A2A_PROTOCOL_VERSION.to_string(),
                name: spec.name.clone(),
                description: spec.role.clone(),
                url: format!("a2a://local/{member_id}"),
                preferred_transport: Some(TransportProtocol::Other("LOCAL-SUBAGENT".to_string())),
                additional_interfaces: Vec::new(),
                icon_url: None,
                provider: None,
                version: env!("CARGO_PKG_VERSION").to_string(),
                documentation_url: None,
                capabilities: AgentCapabilities {
                    streaming: true,
                    push_notifications: false,
                    state_transition_history: true,
                    extensions: vec![crate::a2ui::a2ui_agent_extension()],
                },
                security_schemes: BTreeMap::new(),
                security: Vec::new(),
                default_input_modes: vec!["text/plain".to_string()],
                default_output_modes: vec![
                    "text/plain".to_string(),
                    crate::a2ui::A2UI_MIME_TYPE.to_string(),
                ],
                skills: vec![AgentSkill {
                    id: member_id.clone(),
                    name: spec.name.clone(),
                    description: spec.role.clone(),
                    tags: vec!["local".to_string(), "subagent".to_string()],
                    examples: Vec::new(),
                    input_modes: vec!["text/plain".to_string()],
                    output_modes: vec!["text/plain".to_string()],
                }],
                supports_authenticated_extended_card: Some(false),
            };
            Ok(TeamMember {
                member_id,
                name: spec.name,
                role: spec.role,
                member_kind: TeamMemberKind::LocalSubagent {
                    subagent_type: spec.subagent_type,
                    model: spec.model,
                },
                status: TeamMemberStatus::Idle,
                agent_card: card,
                active_task_id: None,
            })
        }
    }
}

#[cfg(test)]
mod tests {
    use std::sync::Mutex;

    use super::*;
    use crate::a2a::{A2aServerConfig, A2aServerHandle, A2aTaskExecutor, TaskExecutionContext};
    use crate::a2ui::{A2uiComponent, CreateSurfacePayload, encode_a2ui_data_part};
    use serde_json::json;

    struct EchoUiExecutor;

    #[async_trait]
    impl A2aTaskExecutor for EchoUiExecutor {
        async fn execute(
            &self,
            message: Message,
            ctx: TaskExecutionContext,
        ) -> Result<(), A2aError> {
            let reply = format!("Reviewed: {}", message.text_content());
            let ui_msg = A2uiMessage::CreateSurface(CreateSurfacePayload {
                surface_id: "review_card".to_string(),
                catalog_id: None,
                send_data_model: Some(true),
                root: None,
                title: None,
                components: vec![A2uiComponent {
                    id: "root".to_string(),
                    component: "Text".to_string(),
                    catalog_id: None,
                    accessibility: None,
                    checks: Vec::new(),
                    metadata: None,
                    props: serde_json::from_value(json!({ "text": { "@path": "/summary" } }))
                        .unwrap(),
                }],
                data_model: Some(json!({ "summary": reply })),
                metadata: None,
            });
            ctx.add_artifact(
                Artifact {
                    artifact_id: "art-1".to_string(),
                    name: Some("review".to_string()),
                    description: None,
                    parts: vec![Part::text(reply.clone()), encode_a2ui_data_part(&[ui_msg])],
                    metadata: BTreeMap::new(),
                    extensions: Vec::new(),
                },
                None,
                Some(true),
            );
            ctx.update_status(TaskState::Completed, Some(Message::agent_text(reply)), true);
            Ok(())
        }
    }

    struct RecordingObserver {
        updates: Mutex<Vec<TeamSnapshot>>,
        a2ui: Mutex<Vec<(String, Vec<A2uiMessage>)>>,
    }

    impl TeamObserver for RecordingObserver {
        fn on_team_updated(&self, snapshot: TeamSnapshot) {
            self.updates.lock().unwrap().push(snapshot);
        }

        fn on_teammate_a2ui(&self, member_name: &str, messages: Vec<A2uiMessage>) {
            self.a2ui
                .lock()
                .unwrap()
                .push((member_name.to_string(), messages));
        }
    }

    #[tokio::test]
    async fn end_to_end_a2a_server_team_and_a2ui_forwarding() {
        let mut cfg = A2aServerConfig::default();
        cfg.bind_addr = "127.0.0.1:0".to_string();
        cfg.agent_name = "Reviewer Agent".to_string();

        let server = A2aServerHandle::start(cfg, Arc::new(EchoUiExecutor))
            .await
            .expect("start A2A server");
        let base_url = format!("http://{}", server.local_addr);

        let observer = Arc::new(RecordingObserver {
            updates: Mutex::new(Vec::new()),
            a2ui: Mutex::new(Vec::new()),
        });
        let manager = AgentTeamManager::new(
            A2aClient::with_default_config().unwrap(),
            None,
            Some(observer.clone()),
        );

        let team = manager
            .create_team(
                "Release Team".to_string(),
                "Review PR and ship".to_string(),
                vec![TeamMemberSpec {
                    member_id: Some("rev-1".to_string()),
                    name: "Reviewer".to_string(),
                    role: "Code review specialist".to_string(),
                    url: Some(base_url.clone()),
                    auth_token: None,
                    headers: BTreeMap::new(),
                    subagent_type: None,
                    model: None,
                }],
            )
            .await
            .expect("create team");
        assert_eq!(team.members.len(), 1);
        assert_eq!(team.members[0].agent_card.name, "Reviewer Agent");

        let task = manager
            .delegate_task(
                &team.team_id,
                "Reviewer",
                "Check auth diff",
                None,
                BTreeMap::new(),
            )
            .await
            .expect("delegate task");
        assert_eq!(task.state, TaskState::Completed);
        assert_eq!(task.summary.as_deref(), Some("Reviewed: Check auth diff"));

        let forwarded = observer.a2ui.lock().unwrap();
        assert_eq!(forwarded.len(), 1);
        assert_eq!(forwarded[0].0, "Reviewer");
        assert_eq!(forwarded[0].1.len(), 1);
        assert_eq!(forwarded[0].1[0].surface_id(), "review_card");

        // Verify A2UI surface registry materialization & pointer updates
        let registry = crate::a2ui::A2uiSurfaceRegistry::new();
        let snaps = registry
            .apply_messages(&forwarded[0].1, Some("Review Card".to_string()))
            .expect("apply forwarded A2UI");
        assert_eq!(snaps.len(), 1);
        assert_eq!(
            crate::a2ui::resolve_json_pointer(&snaps[0].data_model, "/summary"),
            Some(&json!("Reviewed: Check auth diff"))
        );

        assert!(manager.disband_team(&team.team_id).is_some());
    }

    /// One runner call: member name, role, subagent type, model, prompt and context id.
    type RunnerCall = (
        String,
        String,
        Option<String>,
        Option<String>,
        String,
        String,
    );

    /// Records each call and answers with a canned output, or fails when told to.
    struct ScriptedRunner {
        calls: Mutex<Vec<RunnerCall>>,
        fail: bool,
    }

    impl ScriptedRunner {
        fn new(fail: bool) -> Arc<Self> {
            Arc::new(Self {
                calls: Mutex::new(Vec::new()),
                fail,
            })
        }
    }

    #[async_trait]
    impl LocalAgentRunner for ScriptedRunner {
        async fn run_local_member(
            &self,
            member_name: &str,
            role: &str,
            subagent_type: Option<&str>,
            model: Option<&str>,
            prompt: &str,
            context_id: &str,
        ) -> Result<String, A2aError> {
            self.calls.lock().unwrap().push((
                member_name.to_string(),
                role.to_string(),
                subagent_type.map(str::to_owned),
                model.map(str::to_owned),
                prompt.to_string(),
                context_id.to_string(),
            ));
            if self.fail {
                Err(A2aError::Team("subagent crashed".into()))
            } else {
                Ok(format!("{member_name} did: {prompt}"))
            }
        }
    }

    fn observer() -> Arc<RecordingObserver> {
        Arc::new(RecordingObserver {
            updates: Mutex::new(Vec::new()),
            a2ui: Mutex::new(Vec::new()),
        })
    }

    fn local_spec(name: &str, role: &str) -> TeamMemberSpec {
        TeamMemberSpec {
            member_id: None,
            name: name.to_string(),
            role: role.to_string(),
            url: None,
            auth_token: None,
            headers: BTreeMap::new(),
            subagent_type: Some("general".to_string()),
            model: Some("grok-4.6".to_string()),
        }
    }

    fn manager(
        runner: Option<Arc<ScriptedRunner>>,
        observer: Option<Arc<RecordingObserver>>,
    ) -> AgentTeamManager {
        AgentTeamManager::new(
            A2aClient::with_default_config().unwrap(),
            runner.map(|r| r as Arc<dyn LocalAgentRunner>),
            observer.map(|o| o as Arc<dyn TeamObserver>),
        )
    }

    /// Wire names: member kinds are tagged by `kind` in snake_case, statuses are snake_case,
    /// and specs/config entries need only their required fields.
    #[test]
    fn team_types_wire_shape() {
        let remote = TeamMemberKind::RemoteA2a {
            url: "http://127.0.0.1:1".into(),
            auth_token: None,
            headers: BTreeMap::new(),
        };
        assert_eq!(
            serde_json::to_value(&remote).unwrap(),
            json!({"kind": "remote_a2a", "url": "http://127.0.0.1:1"})
        );
        let local: TeamMemberKind =
            serde_json::from_value(json!({"kind": "local_subagent", "model": "m"})).unwrap();
        assert_eq!(
            local,
            TeamMemberKind::LocalSubagent {
                subagent_type: None,
                model: Some("m".into())
            }
        );
        assert_eq!(
            serde_json::to_value(TeamMemberStatus::InputRequired).unwrap(),
            json!("input_required")
        );

        let spec: TeamMemberSpec = serde_json::from_value(
            json!({"name": "A", "role": "r", "authToken": "t", "memberId": "m1"}),
        )
        .unwrap();
        assert_eq!(spec.auth_token.as_deref(), Some("t"));
        assert_eq!(spec.member_id.as_deref(), Some("m1"));
        assert!(spec.url.is_none() && spec.headers.is_empty());
        assert!(serde_json::from_value::<TeamMemberSpec>(json!({"name": "A"})).is_err());

        let cfg: ConfiguredA2aAgent = serde_json::from_value(
            json!({"id": "rev", "name": "Reviewer", "url": "http://127.0.0.1:1", "headers": {"X-K": "v"}}),
        )
        .unwrap();
        assert_eq!(cfg.headers["X-K"], "v");
        assert!(cfg.role.is_none());
    }

    /// Local members get a synthetic A2A card (local URL, LOCAL-SUBAGENT transport, one skill,
    /// A2UI extension) and show up as `a2a-local` in snapshots.
    #[tokio::test]
    async fn local_members_get_a_synthetic_card_and_snapshot() {
        let obs = observer();
        let manager = manager(None, Some(obs.clone()));
        let mut spec = local_spec("Writer", "Docs writer");
        spec.member_id = Some("w-1".into());
        let team = manager
            .create_team("Docs".into(), "Write docs".into(), vec![spec])
            .await
            .unwrap();
        assert!(team.team_id.starts_with("team-"));
        assert!(team.context_id.starts_with("ctx-"));
        let member = &team.members[0];
        assert_eq!(member.member_id, "w-1");
        assert_eq!(member.status, TeamMemberStatus::Idle);
        assert_eq!(member.agent_card.url, "a2a://local/w-1");
        assert_eq!(
            member.agent_card.preferred_transport,
            Some(TransportProtocol::Other("LOCAL-SUBAGENT".into()))
        );
        assert_eq!(member.agent_card.description, "Docs writer");
        assert_eq!(member.agent_card.skills[0].tags, ["local", "subagent"]);
        assert_eq!(
            member.agent_card.capabilities.extensions[0].uri,
            crate::a2ui::A2UI_A2A_EXTENSION_URI
        );
        assert_eq!(
            member.member_kind,
            TeamMemberKind::LocalSubagent {
                subagent_type: Some("general".into()),
                model: Some("grok-4.6".into())
            }
        );

        let snap = team.to_snapshot(false);
        assert_eq!(snap.members[0].transport, "a2a-local");
        assert!(snap.members[0].url.is_none());
        assert_eq!(snap.members[0].skills, ["Writer"]);
        assert!(!snap.disbanded);
        assert_eq!(obs.updates.lock().unwrap().len(), 1);

        let added = manager
            .add_member(&team.team_id, local_spec("Tester", "QA"))
            .await
            .unwrap();
        assert!(added.member_id.starts_with("member-"));
        assert_eq!(manager.get_team(&team.team_id).unwrap().members.len(), 2);
        assert_eq!(obs.updates.lock().unwrap().last().unwrap().members.len(), 2);
        assert!(matches!(
            manager
                .add_member("team-missing", local_spec("X", "x"))
                .await,
            Err(A2aError::Team(_))
        ));
    }

    /// Delegating to a local member runs it with the team's context, records a completed task
    /// with the output as an artifact, and moves the member Working → Completed.
    #[tokio::test]
    async fn delegating_to_a_local_member() {
        let runner = ScriptedRunner::new(false);
        let obs = observer();
        let manager = manager(Some(runner.clone()), Some(obs.clone()));
        let team = manager
            .create_team(
                "T".into(),
                "G".into(),
                vec![local_spec("Writer", "Docs writer")],
            )
            .await
            .unwrap();
        let member_id = team.members[0].member_id.clone();

        // Members are found by id or by case-insensitive name.
        let task = manager
            .delegate_task(
                &team.team_id,
                "writer",
                "Draft the README",
                None,
                BTreeMap::new(),
            )
            .await
            .unwrap();
        assert_eq!(task.state, TaskState::Completed);
        assert_eq!(
            task.summary.as_deref(),
            Some("Writer did: Draft the README")
        );
        assert_eq!(task.member_id, member_id);
        assert_eq!(task.context_id, team.context_id);
        assert_eq!(task.artifacts[0].name.as_deref(), Some("Writer_result"));
        assert_eq!(
            task.artifacts[0].description.as_deref(),
            Some("Output from Docs writer")
        );
        assert_eq!(
            runner.calls.lock().unwrap()[0],
            (
                "Writer".into(),
                "Docs writer".into(),
                Some("general".into()),
                Some("grok-4.6".into()),
                "Draft the README".into(),
                team.context_id.clone()
            )
        );

        let statuses: Vec<_> = obs
            .updates
            .lock()
            .unwrap()
            .iter()
            .map(|s| s.members[0].status)
            .collect();
        assert_eq!(
            statuses,
            [
                TeamMemberStatus::Idle,
                TeamMemberStatus::Working,
                TeamMemberStatus::Completed
            ]
        );

        // A follow-up on the same task id replaces the record instead of adding one.
        let again = manager
            .delegate_task(
                &team.team_id,
                &member_id,
                "Revise",
                Some(task.task_id.clone()),
                BTreeMap::new(),
            )
            .await
            .unwrap();
        assert_eq!(again.task_id, task.task_id);
        let stored = manager.get_team(&team.team_id).unwrap();
        assert_eq!(stored.tasks.len(), 1);
        assert_eq!(stored.tasks[0].prompt, "Revise");
        assert!(stored.members[0].active_task_id.is_none());
        assert!(obs.a2ui.lock().unwrap().is_empty());
    }

    /// A delegation that fails (no runner wired, or the runner errors) is returned as an error
    /// and also recorded: the member is marked failed and a failed task with the reason is kept,
    /// so the team view does not show the member working forever.
    #[tokio::test]
    async fn failed_delegations_are_recorded() {
        for runner in [None, Some(ScriptedRunner::new(true))] {
            let obs = observer();
            let manager = manager(runner.clone(), Some(obs.clone()));
            let team = manager
                .create_team("T".into(), "G".into(), vec![local_spec("Writer", "w")])
                .await
                .unwrap();
            let err = manager
                .delegate_task(
                    &team.team_id,
                    "Writer",
                    "do it",
                    Some("task-x".into()),
                    BTreeMap::new(),
                )
                .await
                .unwrap_err();
            assert!(matches!(err, A2aError::Team(_)), "{err}");

            let stored = manager.get_team(&team.team_id).unwrap();
            assert_eq!(stored.members[0].status, TeamMemberStatus::Failed);
            assert_eq!(stored.tasks.len(), 1, "runner wired: {}", runner.is_some());
            assert_eq!(stored.tasks[0].task_id, "task-x");
            assert_eq!(stored.tasks[0].state, TaskState::Failed);
            assert_eq!(
                stored.tasks[0].summary.as_deref(),
                Some(err.to_string().as_str())
            );
            assert_eq!(
                obs.updates.lock().unwrap().last().unwrap().members[0].status,
                TeamMemberStatus::Failed
            );
        }
    }

    /// Unknown teams, members and tasks are errors that name what was missing.
    #[tokio::test]
    async fn unknown_team_member_and_task() {
        let manager = manager(Some(ScriptedRunner::new(false)), None);
        let team = manager
            .create_team("T".into(), "G".into(), vec![local_spec("Writer", "w")])
            .await
            .unwrap();
        let err = manager
            .delegate_task("team-nope", "Writer", "x", None, BTreeMap::new())
            .await
            .unwrap_err();
        assert!(err.to_string().contains("team-nope"), "{err}");
        let err = manager
            .delegate_task(&team.team_id, "Nobody", "x", None, BTreeMap::new())
            .await
            .unwrap_err();
        assert!(err.to_string().contains("Nobody"), "{err}");
        assert!(matches!(
            manager.cancel_task("team-nope", "t").await,
            Err(A2aError::Team(_))
        ));
        assert!(matches!(
            manager.cancel_task(&team.team_id, "t-missing").await,
            Err(A2aError::TaskNotFound(ref id)) if id == "t-missing"
        ));
    }

    /// Canceling a local member's task marks it canceled and frees the member without any
    /// network call.
    #[tokio::test]
    async fn canceling_a_local_task() {
        let obs = observer();
        let manager = manager(Some(ScriptedRunner::new(false)), Some(obs.clone()));
        let team = manager
            .create_team("T".into(), "G".into(), vec![local_spec("Writer", "w")])
            .await
            .unwrap();
        let task = manager
            .delegate_task(&team.team_id, "Writer", "x", None, BTreeMap::new())
            .await
            .unwrap();
        let canceled = manager
            .cancel_task(&team.team_id, &task.task_id)
            .await
            .unwrap();
        assert_eq!(canceled.state, TaskState::Canceled);
        let stored = manager.get_team(&team.team_id).unwrap();
        assert_eq!(stored.tasks[0].state, TaskState::Canceled);
        assert_eq!(stored.members[0].status, TeamMemberStatus::Idle);
        assert_eq!(
            obs.updates.lock().unwrap().last().unwrap().tasks[0].state,
            TaskState::Canceled
        );
    }

    /// Teams are listed until disbanded; disbanding tells the observer with `disbanded: true`.
    #[tokio::test]
    async fn listing_and_disbanding_teams() {
        let obs = observer();
        let manager = manager(None, Some(obs.clone()));
        let a = manager
            .create_team("A".into(), "g".into(), Vec::new())
            .await
            .unwrap();
        let b = manager
            .create_team("B".into(), "g".into(), Vec::new())
            .await
            .unwrap();
        assert_ne!(a.team_id, b.team_id);
        assert_eq!(manager.list_teams().len(), 2);
        let gone = manager.disband_team(&a.team_id).unwrap();
        assert_eq!(gone.name, "A");
        assert!(manager.get_team(&a.team_id).is_none());
        assert!(manager.disband_team(&a.team_id).is_none());
        assert_eq!(manager.list_teams().len(), 1);
        let last = obs.updates.lock().unwrap().last().unwrap().clone();
        assert!(last.disbanded);
        assert_eq!(last.team_id, a.team_id);
    }

    /// Configured agents are kept by id; registering the same id again replaces the entry.
    #[test]
    fn configured_agents_registry() {
        let manager = manager(None, None);
        let agent = |id: &str, url: &str| ConfiguredA2aAgent {
            id: id.into(),
            name: id.to_uppercase(),
            url: url.into(),
            role: None,
            auth_token: None,
            headers: BTreeMap::new(),
        };
        manager.register_configured_agents(vec![
            agent("a", "http://127.0.0.1:1"),
            agent("b", "http://127.0.0.1:2"),
        ]);
        manager.register_configured_agents(vec![agent("a", "http://127.0.0.1:3")]);
        let mut listed = manager.list_configured_agents();
        listed.sort_by(|x, y| x.id.cmp(&y.id));
        assert_eq!(listed.len(), 2);
        assert_eq!(listed[0].url, "http://127.0.0.1:3");
    }
}
