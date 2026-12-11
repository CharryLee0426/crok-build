//! Axum-based Google A2A v0.3.0 Server supporting Agent Card discovery, JSON-RPC 2.0,
//! HTTP+JSON REST binding, and Server-Sent Events (SSE) streaming.

use std::collections::BTreeMap;
use std::convert::Infallible;
use std::net::SocketAddr;
use std::sync::Arc;

use async_trait::async_trait;
use axum::extract::{Path, Query, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::sse::{Event, KeepAlive, Sse};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use dashmap::DashMap;
use serde::Deserialize;
use serde_json::{Value, json};
use tokio::sync::{broadcast, oneshot};

use super::types::{
    A2A_PROTOCOL_VERSION, A2aError, AgentCapabilities, AgentCard, AgentInterface, AgentProvider,
    AgentSkill, Artifact, JsonRpcError, JsonRpcRequest, JsonRpcResponse, LEGACY_AGENT_CARD_PATH,
    Message, MessageSendParams, StreamEvent, Task, TaskArtifactUpdateEvent, TaskIdParams,
    TaskQueryParams, TaskState, TaskStatus, TaskStatusUpdateEvent, TransportProtocol,
    WELL_KNOWN_AGENT_CARD_PATH,
};
use crate::a2ui::a2ui_agent_extension;

/// Configuration for running an A2A HTTP Server.
#[derive(Debug, Clone)]
pub struct A2aServerConfig {
    pub bind_addr: String,
    pub public_url: Option<String>,
    pub agent_name: String,
    pub agent_description: String,
    pub agent_version: String,
    pub skills: Vec<AgentSkill>,
    pub auth_token: Option<String>,
}

impl Default for A2aServerConfig {
    fn default() -> Self {
        Self {
            bind_addr: "127.0.0.1:8787".to_string(),
            public_url: None,
            agent_name: "Crok Coding Agent".to_string(),
            agent_description:
                "Autonomous software engineering and multi-agent orchestration assistant powered by Crok."
                    .to_string(),
            agent_version: env!("CARGO_PKG_VERSION").to_string(),
            skills: vec![
                AgentSkill {
                    id: "software_engineering".to_string(),
                    name: "Software Engineering".to_string(),
                    description:
                        "Read, write, refactor, debug, and test code across repositories."
                            .to_string(),
                    tags: vec![
                        "coding".to_string(),
                        "debugging".to_string(),
                        "testing".to_string(),
                    ],
                    examples: vec!["Fix failing tests and open a clean diff".to_string()],
                    input_modes: vec!["text/plain".to_string(), "application/json".to_string()],
                    output_modes: vec![
                        "text/plain".to_string(),
                        "application/json".to_string(),
                        crate::a2ui::A2UI_MIME_TYPE.to_string(),
                    ],
                },
                AgentSkill {
                    id: "generative_ui".to_string(),
                    name: "Interactive UI Generation (A2UI)".to_string(),
                    description:
                        "Generates declarative A2UI v1.0 interactive interfaces for desktop, mobile, and web clients."
                            .to_string(),
                    tags: vec!["a2ui".to_string(), "ui".to_string()],
                    examples: vec!["Render an interactive deployment checklist form".to_string()],
                    input_modes: vec!["text/plain".to_string(), "application/a2ui+json".to_string()],
                    output_modes: vec![
                        "text/plain".to_string(),
                        crate::a2ui::A2UI_MIME_TYPE.to_string(),
                    ],
                },
            ],
            auth_token: None,
        }
    }
}

impl A2aServerConfig {
    /// Build a compliant A2A v0.3.0 [`AgentCard`] for the given listening address.
    pub fn build_agent_card(&self, listen_addr: SocketAddr) -> AgentCard {
        let base_url = self
            .public_url
            .as_deref()
            .map(|u| u.trim_end_matches('/').to_string())
            .unwrap_or_else(|| format!("http://{listen_addr}"));
        let rpc_url = format!("{base_url}/a2a/v1");
        let mut security_schemes = BTreeMap::new();
        let mut security = Vec::new();
        if self.auth_token.is_some() {
            security_schemes.insert(
                "bearerAuth".to_string(),
                json!({
                    "type": "http",
                    "scheme": "bearer"
                }),
            );
            let mut req = BTreeMap::new();
            req.insert("bearerAuth".to_string(), Vec::new());
            security.push(req);
        }

        AgentCard {
            protocol_version: A2A_PROTOCOL_VERSION.to_string(),
            name: self.agent_name.clone(),
            description: self.agent_description.clone(),
            url: rpc_url.clone(),
            preferred_transport: Some(TransportProtocol::JsonRpc),
            additional_interfaces: vec![
                AgentInterface {
                    url: rpc_url,
                    transport: TransportProtocol::JsonRpc,
                },
                AgentInterface {
                    url: base_url,
                    transport: TransportProtocol::HttpJson,
                },
            ],
            icon_url: None,
            provider: Some(AgentProvider {
                organization: "Crok".to_string(),
                url: "https://github.com/CharryLee0426/crok-build".to_string(),
            }),
            version: self.agent_version.clone(),
            documentation_url: None,
            capabilities: AgentCapabilities {
                streaming: true,
                push_notifications: false,
                state_transition_history: true,
                extensions: vec![a2ui_agent_extension()],
            },
            security_schemes,
            security,
            default_input_modes: vec![
                "text/plain".to_string(),
                "application/json".to_string(),
                crate::a2ui::A2UI_MIME_TYPE.to_string(),
            ],
            default_output_modes: vec![
                "text/plain".to_string(),
                "application/json".to_string(),
                crate::a2ui::A2UI_MIME_TYPE.to_string(),
            ],
            skills: self.skills.clone(),
            supports_authenticated_extended_card: Some(false),
        }
    }
}

/// Execution handle passed to [`A2aTaskExecutor`] to publish status transitions and artifacts.
#[derive(Clone)]
pub struct TaskExecutionContext {
    pub task_id: String,
    pub context_id: String,
    store: Arc<TaskStore>,
}

impl TaskExecutionContext {
    pub fn update_status(&self, state: TaskState, message: Option<Message>, is_final: bool) {
        self.store
            .update_status(&self.task_id, state, message, is_final);
    }

    pub fn add_artifact(&self, artifact: Artifact, append: Option<bool>, last_chunk: Option<bool>) {
        self.store
            .add_artifact(&self.task_id, artifact, append, last_chunk);
    }

    pub fn is_canceled(&self) -> bool {
        self.store
            .get(&self.task_id)
            .map(|t| t.status.state == TaskState::Canceled)
            .unwrap_or(true)
    }
}

/// Backend executor trait plugged into the A2A server (e.g. a Crok session or local subagent).
#[async_trait]
pub trait A2aTaskExecutor: Send + Sync + 'static {
    async fn execute(&self, message: Message, ctx: TaskExecutionContext) -> Result<(), A2aError>;

    async fn cancel(&self, _task_id: &str) -> Result<(), A2aError> {
        Ok(())
    }
}

struct StoredTask {
    task: Task,
    events: broadcast::Sender<StreamEvent>,
}

/// Thread-safe in-memory store for A2A tasks and live streaming channels.
#[derive(Default)]
pub struct TaskStore {
    tasks: DashMap<String, StoredTask>,
}

impl TaskStore {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn create_or_continue(&self, message: Message) -> (Task, broadcast::Receiver<StreamEvent>) {
        let task_id = message
            .task_id
            .clone()
            .unwrap_or_else(|| uuid::Uuid::now_v7().to_string());
        let context_id = message
            .context_id
            .clone()
            .unwrap_or_else(|| uuid::Uuid::now_v7().to_string());

        if let Some(mut existing) = self.tasks.get_mut(&task_id) {
            existing.task.history.push(message);
            existing.task.status = TaskStatus::now(TaskState::Working, None);
            let rx = existing.events.subscribe();
            return (existing.task.clone(), rx);
        }

        let (tx, rx) = broadcast::channel(128);
        let task = Task {
            id: task_id.clone(),
            context_id,
            status: TaskStatus::now(TaskState::Submitted, None),
            history: vec![message],
            artifacts: Vec::new(),
            metadata: BTreeMap::new(),
            kind: "task".to_string(),
        };
        self.tasks.insert(
            task_id,
            StoredTask {
                task: task.clone(),
                events: tx,
            },
        );
        (task, rx)
    }

    pub fn get(&self, task_id: &str) -> Option<Task> {
        self.tasks.get(task_id).map(|entry| entry.task.clone())
    }

    pub fn list(&self) -> Vec<Task> {
        self.tasks.iter().map(|entry| entry.task.clone()).collect()
    }

    pub fn subscribe(&self, task_id: &str) -> Option<(Task, broadcast::Receiver<StreamEvent>)> {
        self.tasks
            .get(task_id)
            .map(|entry| (entry.task.clone(), entry.events.subscribe()))
    }

    pub fn update_status(
        &self,
        task_id: &str,
        state: TaskState,
        message: Option<Message>,
        is_final: bool,
    ) {
        if let Some(mut entry) = self.tasks.get_mut(task_id) {
            if let Some(msg) = &message {
                entry.task.history.push(msg.clone());
            }
            let status = TaskStatus::now(state, message);
            entry.task.status = status.clone();
            let event = StreamEvent::StatusUpdate(TaskStatusUpdateEvent {
                task_id: entry.task.id.clone(),
                context_id: entry.task.context_id.clone(),
                status,
                is_final: is_final || state.is_terminal(),
                metadata: BTreeMap::new(),
                kind: "status-update".to_string(),
            });
            let _ = entry.events.send(event);
        }
    }

    pub fn add_artifact(
        &self,
        task_id: &str,
        artifact: Artifact,
        append: Option<bool>,
        last_chunk: Option<bool>,
    ) {
        if let Some(mut entry) = self.tasks.get_mut(task_id) {
            if append == Some(true)
                && let Some(existing) = entry
                    .task
                    .artifacts
                    .iter_mut()
                    .find(|a| a.artifact_id == artifact.artifact_id)
            {
                existing.parts.extend(artifact.parts.clone());
            } else {
                entry.task.artifacts.push(artifact.clone());
            }
            let event = StreamEvent::ArtifactUpdate(TaskArtifactUpdateEvent {
                task_id: entry.task.id.clone(),
                context_id: entry.task.context_id.clone(),
                artifact,
                append,
                last_chunk,
                metadata: BTreeMap::new(),
                kind: "artifact-update".to_string(),
            });
            let _ = entry.events.send(event);
        }
    }

    pub fn cancel(&self, task_id: &str) -> Option<Task> {
        let mut entry = self.tasks.get_mut(task_id)?;
        if entry.task.status.state.is_terminal() {
            return Some(entry.task.clone());
        }
        let status = TaskStatus::now(TaskState::Canceled, None);
        entry.task.status = status.clone();
        let event = StreamEvent::StatusUpdate(TaskStatusUpdateEvent {
            task_id: entry.task.id.clone(),
            context_id: entry.task.context_id.clone(),
            status,
            is_final: true,
            metadata: BTreeMap::new(),
            kind: "status-update".to_string(),
        });
        let _ = entry.events.send(event);
        Some(entry.task.clone())
    }
}

#[derive(Clone)]
struct ServerState {
    card: Arc<AgentCard>,
    store: Arc<TaskStore>,
    executor: Arc<dyn A2aTaskExecutor>,
    auth_token: Option<String>,
}

impl ServerState {
    fn authorize(&self, headers: &HeaderMap) -> bool {
        let Some(expected) = &self.auth_token else {
            return true;
        };
        if let Some(auth) = headers
            .get(axum::http::header::AUTHORIZATION)
            .and_then(|v| v.to_str().ok())
            && let Some(token) = auth.strip_prefix("Bearer ")
        {
            return token.trim() == expected.as_str();
        }
        if let Some(api_key) = headers.get("x-api-key").and_then(|v| v.to_str().ok()) {
            return api_key.trim() == expected.as_str();
        }
        false
    }

    fn spawn_execution(&self, task: &Task, message: Message) {
        let executor = Arc::clone(&self.executor);
        let store = Arc::clone(&self.store);
        let task_id = task.id.clone();
        let context_id = task.context_id.clone();
        tokio::spawn(async move {
            let ctx = TaskExecutionContext {
                task_id: task_id.clone(),
                context_id,
                store: Arc::clone(&store),
            };
            ctx.update_status(TaskState::Working, None, false);
            if let Err(err) = executor.execute(message, ctx.clone()).await {
                ctx.update_status(
                    TaskState::Failed,
                    Some(Message::agent_text(format!("Task execution failed: {err}"))),
                    true,
                );
            } else if let Some(current) = store.get(&task_id)
                && !current.status.state.is_terminal()
            {
                ctx.update_status(TaskState::Completed, None, true);
            }
        });
    }
}

/// Build an Axum [`Router`] exposing all Google A2A v0.3.0 endpoints (Agent Card,
/// JSON-RPC 2.0 + SSE, and HTTP+JSON REST).
pub fn a2a_router(
    card: AgentCard,
    executor: Arc<dyn A2aTaskExecutor>,
    auth_token: Option<String>,
) -> Router {
    let state = ServerState {
        card: Arc::new(card),
        store: Arc::new(TaskStore::new()),
        executor,
        auth_token,
    };

    Router::new()
        .route(WELL_KNOWN_AGENT_CARD_PATH, get(handle_agent_card))
        .route(LEGACY_AGENT_CARD_PATH, get(handle_agent_card))
        .route("/", post(handle_jsonrpc))
        .route("/a2a/v1", post(handle_jsonrpc))
        .route("/v1/message:send", post(handle_rest_send))
        .route("/v1/message:stream", post(handle_rest_stream))
        .route("/v1/tasks", get(handle_rest_list_tasks))
        .route(
            "/v1/tasks/{id}",
            get(handle_rest_get_task).post(handle_rest_task_action),
        )
        .route("/v1/card", get(handle_agent_card))
        .with_state(state)
}

async fn handle_agent_card(State(state): State<ServerState>) -> Json<AgentCard> {
    Json((*state.card).clone())
}

async fn handle_jsonrpc(
    State(state): State<ServerState>,
    headers: HeaderMap,
    Json(req): Json<JsonRpcRequest>,
) -> Response {
    if !state.authorize(&headers) {
        return (
            StatusCode::UNAUTHORIZED,
            Json(JsonRpcResponse::err(
                req.id,
                JsonRpcError::new(-32000, "Unauthorized"),
            )),
        )
            .into_response();
    }

    if req.jsonrpc != "2.0" {
        return Json(JsonRpcResponse::err(
            req.id,
            JsonRpcError::new(JsonRpcError::INVALID_REQUEST, "jsonrpc must be '2.0'"),
        ))
        .into_response();
    }

    match req.method.as_str() {
        "message/send" => {
            let params: MessageSendParams = match parse_params(req.params) {
                Ok(p) => p,
                Err(e) => return Json(JsonRpcResponse::err(req.id, e)).into_response(),
            };
            let blocking = params
                .configuration
                .as_ref()
                .and_then(|c| c.blocking)
                .unwrap_or(true);
            let (task, mut rx) = state.store.create_or_continue(params.message.clone());
            state.spawn_execution(&task, params.message);

            let final_task = if blocking {
                wait_for_terminal(&state.store, &task.id, &mut rx).await
            } else {
                task
            };
            match serde_json::to_value(final_task) {
                Ok(v) => Json(JsonRpcResponse::ok(req.id, v)).into_response(),
                Err(e) => Json(JsonRpcResponse::err(
                    req.id,
                    JsonRpcError::new(JsonRpcError::INTERNAL_ERROR, e.to_string()),
                ))
                .into_response(),
            }
        }
        "message/stream" => {
            let params: MessageSendParams = match parse_params(req.params) {
                Ok(p) => p,
                Err(e) => return Json(JsonRpcResponse::err(req.id, e)).into_response(),
            };
            let (task, rx) = state.store.create_or_continue(params.message.clone());
            state.spawn_execution(&task, params.message);
            sse_stream_response(req.id, task, rx).into_response()
        }
        "tasks/get" => {
            let params: TaskQueryParams = match parse_params(req.params) {
                Ok(p) => p,
                Err(e) => return Json(JsonRpcResponse::err(req.id, e)).into_response(),
            };
            match state.store.get(&params.id) {
                Some(mut task) => {
                    if let Some(limit) = params.history_length {
                        let keep = limit as usize;
                        if task.history.len() > keep {
                            let start = task.history.len() - keep;
                            task.history = task.history.split_off(start);
                        }
                    }
                    Json(JsonRpcResponse::ok(
                        req.id,
                        serde_json::to_value(task).unwrap_or(Value::Null),
                    ))
                    .into_response()
                }
                None => Json(JsonRpcResponse::err(
                    req.id,
                    JsonRpcError::new(
                        JsonRpcError::TASK_NOT_FOUND,
                        format!("Task '{}' not found", params.id),
                    ),
                ))
                .into_response(),
            }
        }
        "tasks/cancel" => {
            let params: TaskIdParams = match parse_params(req.params) {
                Ok(p) => p,
                Err(e) => return Json(JsonRpcResponse::err(req.id, e)).into_response(),
            };
            let _ = state.executor.cancel(&params.id).await;
            match state.store.cancel(&params.id) {
                Some(task) => Json(JsonRpcResponse::ok(
                    req.id,
                    serde_json::to_value(task).unwrap_or(Value::Null),
                ))
                .into_response(),
                None => Json(JsonRpcResponse::err(
                    req.id,
                    JsonRpcError::new(
                        JsonRpcError::TASK_NOT_FOUND,
                        format!("Task '{}' not found", params.id),
                    ),
                ))
                .into_response(),
            }
        }
        "tasks/resubscribe" => {
            let params: TaskIdParams = match parse_params(req.params) {
                Ok(p) => p,
                Err(e) => return Json(JsonRpcResponse::err(req.id, e)).into_response(),
            };
            match state.store.subscribe(&params.id) {
                Some((task, rx)) => sse_stream_response(req.id, task, rx).into_response(),
                None => Json(JsonRpcResponse::err(
                    req.id,
                    JsonRpcError::new(
                        JsonRpcError::TASK_NOT_FOUND,
                        format!("Task '{}' not found", params.id),
                    ),
                ))
                .into_response(),
            }
        }
        "agent/getAuthenticatedExtendedCard" => Json(JsonRpcResponse::ok(
            req.id,
            serde_json::to_value(&*state.card).unwrap_or(Value::Null),
        ))
        .into_response(),
        method => Json(JsonRpcResponse::err(
            req.id,
            JsonRpcError::new(
                JsonRpcError::METHOD_NOT_FOUND,
                format!("Unsupported A2A method '{method}'"),
            ),
        ))
        .into_response(),
    }
}

async fn handle_rest_send(
    State(state): State<ServerState>,
    headers: HeaderMap,
    Json(params): Json<MessageSendParams>,
) -> Response {
    if !state.authorize(&headers) {
        return StatusCode::UNAUTHORIZED.into_response();
    }
    let blocking = params
        .configuration
        .as_ref()
        .and_then(|c| c.blocking)
        .unwrap_or(true);
    let (task, mut rx) = state.store.create_or_continue(params.message.clone());
    state.spawn_execution(&task, params.message);
    let final_task = if blocking {
        wait_for_terminal(&state.store, &task.id, &mut rx).await
    } else {
        task
    };
    Json(final_task).into_response()
}

async fn handle_rest_stream(
    State(state): State<ServerState>,
    headers: HeaderMap,
    Json(params): Json<MessageSendParams>,
) -> Response {
    if !state.authorize(&headers) {
        return StatusCode::UNAUTHORIZED.into_response();
    }
    let (task, rx) = state.store.create_or_continue(params.message.clone());
    state.spawn_execution(&task, params.message);
    sse_stream_response(Value::String(task.id.clone()), task, rx).into_response()
}

async fn handle_rest_list_tasks(State(state): State<ServerState>, headers: HeaderMap) -> Response {
    if !state.authorize(&headers) {
        return StatusCode::UNAUTHORIZED.into_response();
    }
    Json(json!({ "tasks": state.store.list() })).into_response()
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RestTaskQuery {
    history_length: Option<u32>,
}

async fn handle_rest_get_task(
    State(state): State<ServerState>,
    headers: HeaderMap,
    Path(id): Path<String>,
    Query(query): Query<RestTaskQuery>,
) -> Response {
    if !state.authorize(&headers) {
        return StatusCode::UNAUTHORIZED.into_response();
    }
    match state.store.get(&id) {
        Some(mut task) => {
            if let Some(limit) = query.history_length {
                let keep = limit as usize;
                if task.history.len() > keep {
                    let start = task.history.len() - keep;
                    task.history = task.history.split_off(start);
                }
            }
            Json(task).into_response()
        }
        None => StatusCode::NOT_FOUND.into_response(),
    }
}

async fn handle_rest_task_action(
    State(state): State<ServerState>,
    headers: HeaderMap,
    Path(id_action): Path<String>,
) -> Response {
    if !state.authorize(&headers) {
        return StatusCode::UNAUTHORIZED.into_response();
    }
    let Some(id) = id_action.strip_suffix(":cancel") else {
        return StatusCode::NOT_FOUND.into_response();
    };
    let _ = state.executor.cancel(id).await;
    match state.store.cancel(id) {
        Some(task) => Json(task).into_response(),
        None => StatusCode::NOT_FOUND.into_response(),
    }
}

fn parse_params<T: serde::de::DeserializeOwned>(params: Option<Value>) -> Result<T, JsonRpcError> {
    let value = params.ok_or_else(|| {
        JsonRpcError::new(JsonRpcError::INVALID_PARAMS, "Missing required 'params'")
    })?;
    serde_json::from_value(value).map_err(|e| {
        JsonRpcError::new(JsonRpcError::INVALID_PARAMS, format!("Invalid params: {e}"))
    })
}

async fn wait_for_terminal(
    store: &TaskStore,
    task_id: &str,
    rx: &mut broadcast::Receiver<StreamEvent>,
) -> Task {
    loop {
        if let Some(task) = store.get(task_id)
            && (task.status.state.is_terminal() || task.status.state == TaskState::InputRequired)
        {
            return task;
        }
        match rx.recv().await {
            Ok(StreamEvent::StatusUpdate(ev)) if ev.is_final => {
                if let Some(task) = store.get(task_id) {
                    return task;
                }
            }
            Ok(_) => continue,
            Err(broadcast::error::RecvError::Lagged(_)) => continue,
            Err(broadcast::error::RecvError::Closed) => {
                return store.get(task_id).unwrap_or(Task {
                    id: task_id.to_string(),
                    context_id: String::new(),
                    status: TaskStatus::now(TaskState::Unknown, None),
                    history: Vec::new(),
                    artifacts: Vec::new(),
                    metadata: BTreeMap::new(),
                    kind: "task".to_string(),
                });
            }
        }
    }
}

fn sse_stream_response(
    rpc_id: Value,
    initial_task: Task,
    mut rx: broadcast::Receiver<StreamEvent>,
) -> Sse<impl futures::Stream<Item = Result<Event, Infallible>>> {
    let stream = async_stream::stream! {
        let initial_payload = JsonRpcResponse::ok(
            rpc_id.clone(),
            serde_json::to_value(StreamEvent::Task(initial_task.clone())).unwrap_or(Value::Null),
        );
        if let Ok(text) = serde_json::to_string(&initial_payload) {
            yield Ok(Event::default().data(text));
        }
        if initial_task.status.state.is_terminal() {
            return;
        }
        loop {
            match rx.recv().await {
                Ok(ev) => {
                    let is_final = matches!(&ev, StreamEvent::StatusUpdate(s) if s.is_final);
                    let payload = JsonRpcResponse::ok(
                        rpc_id.clone(),
                        serde_json::to_value(ev).unwrap_or(Value::Null),
                    );
                    if let Ok(text) = serde_json::to_string(&payload) {
                        yield Ok(Event::default().data(text));
                    }
                    if is_final {
                        break;
                    }
                }
                Err(broadcast::error::RecvError::Lagged(_)) => continue,
                Err(broadcast::error::RecvError::Closed) => break,
            }
        }
    };
    Sse::new(stream).keep_alive(KeepAlive::default())
}

/// Handle to a running background A2A HTTP Server.
pub struct A2aServerHandle {
    pub local_addr: SocketAddr,
    pub agent_card: AgentCard,
    shutdown_tx: Option<oneshot::Sender<()>>,
}

impl A2aServerHandle {
    /// Bind and spawn an A2A server in the background.
    pub async fn start(
        config: A2aServerConfig,
        executor: Arc<dyn A2aTaskExecutor>,
    ) -> Result<Self, A2aError> {
        let listener = tokio::net::TcpListener::bind(&config.bind_addr)
            .await
            .map_err(|e| A2aError::Server(format!("failed to bind {}: {e}", config.bind_addr)))?;
        let local_addr = listener
            .local_addr()
            .map_err(|e| A2aError::Server(format!("failed to read local addr: {e}")))?;
        let card = config.build_agent_card(local_addr);
        let router = a2a_router(card.clone(), executor, config.auth_token.clone());
        let (shutdown_tx, shutdown_rx) = oneshot::channel::<()>();

        tokio::spawn(async move {
            let server = axum::serve(listener, router).with_graceful_shutdown(async move {
                let _ = shutdown_rx.await;
            });
            if let Err(err) = server.await {
                tracing::error!(error = %err, "A2A HTTP server exited with error");
            }
        });

        Ok(Self {
            local_addr,
            agent_card: card,
            shutdown_tx: Some(shutdown_tx),
        })
    }

    pub fn shutdown(&mut self) {
        if let Some(tx) = self.shutdown_tx.take() {
            let _ = tx.send(());
        }
    }
}

impl Drop for A2aServerHandle {
    fn drop(&mut self) {
        self.shutdown();
    }
}
