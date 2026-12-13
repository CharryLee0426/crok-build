//! Core data objects for the Google Agent2Agent (A2A) Protocol v0.3.0.

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};
use serde_json::Value;

/// Current A2A protocol version supported by this crate.
pub const A2A_PROTOCOL_VERSION: &str = "0.3.0";

/// RFC 8615 well-known path for Agent Card discovery (A2A v0.3.0).
pub const WELL_KNOWN_AGENT_CARD_PATH: &str = "/.well-known/agent-card.json";

/// Legacy well-known path supported for backwards compatibility (A2A v0.1/v0.2).
pub const LEGACY_AGENT_CARD_PATH: &str = "/.well-known/agent.json";

/// Supported A2A transport protocols.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
pub enum TransportProtocol {
    #[default]
    #[serde(rename = "JSONRPC")]
    JsonRpc,
    #[serde(rename = "GRPC")]
    Grpc,
    #[serde(rename = "HTTP+JSON")]
    HttpJson,
    #[serde(untagged)]
    Other(String),
}

/// Self-describing manifest published by an A2A Server at `/.well-known/agent-card.json`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentCard {
    #[serde(default = "default_protocol_version")]
    pub protocol_version: String,
    pub name: String,
    pub description: String,
    pub url: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub preferred_transport: Option<TransportProtocol>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub additional_interfaces: Vec<AgentInterface>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub icon_url: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub provider: Option<AgentProvider>,
    pub version: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub documentation_url: Option<String>,
    #[serde(default)]
    pub capabilities: AgentCapabilities,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub security_schemes: BTreeMap<String, Value>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub security: Vec<BTreeMap<String, Vec<String>>>,
    #[serde(default = "default_modes")]
    pub default_input_modes: Vec<String>,
    #[serde(default = "default_modes")]
    pub default_output_modes: Vec<String>,
    #[serde(default)]
    pub skills: Vec<AgentSkill>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub supports_authenticated_extended_card: Option<bool>,
}

fn default_protocol_version() -> String {
    A2A_PROTOCOL_VERSION.to_string()
}

fn default_modes() -> Vec<String> {
    vec!["text/plain".to_string(), "application/json".to_string()]
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentProvider {
    pub organization: String,
    pub url: String,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentCapabilities {
    #[serde(default)]
    pub streaming: bool,
    #[serde(default)]
    pub push_notifications: bool,
    #[serde(default)]
    pub state_transition_history: bool,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub extensions: Vec<AgentExtension>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentExtension {
    pub uri: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    #[serde(default)]
    pub required: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub params: Option<BTreeMap<String, Value>>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentInterface {
    pub url: String,
    pub transport: TransportProtocol,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentSkill {
    pub id: String,
    pub name: String,
    pub description: String,
    #[serde(default)]
    pub tags: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub examples: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub input_modes: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub output_modes: Vec<String>,
}

/// Lifecycle state of an A2A Task.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum TaskState {
    Submitted,
    Working,
    InputRequired,
    Completed,
    Canceled,
    Failed,
    Rejected,
    AuthRequired,
    Unknown,
}

impl TaskState {
    pub fn is_terminal(self) -> bool {
        matches!(
            self,
            Self::Completed | Self::Canceled | Self::Failed | Self::Rejected
        )
    }
}

/// Status of an A2A Task at a point in time.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TaskStatus {
    pub state: TaskState,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub message: Option<Message>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub timestamp: Option<String>,
}

impl TaskStatus {
    pub fn now(state: TaskState, message: Option<Message>) -> Self {
        Self {
            state,
            message,
            timestamp: Some(chrono::Utc::now().to_rfc3339()),
        }
    }
}

/// Stateful unit of work managed by an A2A Server.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Task {
    pub id: String,
    pub context_id: String,
    pub status: TaskStatus,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub history: Vec<Message>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub artifacts: Vec<Artifact>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub metadata: BTreeMap<String, Value>,
    #[serde(default = "default_task_kind")]
    pub kind: String,
}

fn default_task_kind() -> String {
    "task".to_string()
}

impl Task {
    /// Extract concatenated text from the task's artifacts and status message.
    pub fn summary_text(&self) -> String {
        let mut chunks = Vec::new();
        for artifact in &self.artifacts {
            for part in &artifact.parts {
                if let Part::Text { text, .. } = part
                    && !text.trim().is_empty()
                {
                    chunks.push(text.clone());
                }
            }
        }
        if chunks.is_empty()
            && let Some(msg) = &self.status.message
        {
            let text = msg.text_content();
            if !text.is_empty() {
                chunks.push(text);
            }
        }
        chunks.join("\n\n")
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Role {
    User,
    Agent,
}

/// A single communication turn in an A2A interaction.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Message {
    pub role: Role,
    pub parts: Vec<Part>,
    #[serde(default = "default_message_id")]
    pub message_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub task_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub context_id: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub reference_task_ids: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub extensions: Vec<String>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub metadata: BTreeMap<String, Value>,
    #[serde(default = "default_message_kind")]
    pub kind: String,
}

fn default_message_id() -> String {
    uuid::Uuid::new_v4().to_string()
}

fn default_message_kind() -> String {
    "message".to_string()
}

impl Message {
    pub fn user_text(text: impl Into<String>) -> Self {
        Self {
            role: Role::User,
            parts: vec![Part::text(text)],
            message_id: uuid::Uuid::new_v4().to_string(),
            task_id: None,
            context_id: None,
            reference_task_ids: Vec::new(),
            extensions: Vec::new(),
            metadata: BTreeMap::new(),
            kind: default_message_kind(),
        }
    }

    pub fn agent_text(text: impl Into<String>) -> Self {
        Self {
            role: Role::Agent,
            parts: vec![Part::text(text)],
            message_id: uuid::Uuid::new_v4().to_string(),
            task_id: None,
            context_id: None,
            reference_task_ids: Vec::new(),
            extensions: Vec::new(),
            metadata: BTreeMap::new(),
            kind: default_message_kind(),
        }
    }

    pub fn text_content(&self) -> String {
        self.parts
            .iter()
            .filter_map(|part| match part {
                Part::Text { text, .. } => Some(text.as_str()),
                _ => None,
            })
            .collect::<Vec<_>>()
            .join("\n")
    }
}

/// Content unit inside a [`Message`] or [`Artifact`].
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum Part {
    Text {
        text: String,
        #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
        metadata: BTreeMap<String, Value>,
    },
    File {
        file: FileContent,
        #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
        metadata: BTreeMap<String, Value>,
    },
    Data {
        data: Value,
        #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
        metadata: BTreeMap<String, Value>,
    },
}

impl Part {
    pub fn text(text: impl Into<String>) -> Self {
        Self::Text {
            text: text.into(),
            metadata: BTreeMap::new(),
        }
    }

    pub fn data(data: Value) -> Self {
        Self::Data {
            data,
            metadata: BTreeMap::new(),
        }
    }

    pub fn data_with_mime(data: Value, mime_type: impl Into<String>) -> Self {
        let mut metadata = BTreeMap::new();
        metadata.insert("mimeType".to_string(), Value::String(mime_type.into()));
        Self::Data { data, metadata }
    }
}

/// File payload carried inside a [`Part::File`].
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FileContent {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mime_type: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub bytes: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub uri: Option<String>,
}

/// Output artifact generated by an A2A agent for a task.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Artifact {
    pub artifact_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    pub parts: Vec<Part>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub metadata: BTreeMap<String, Value>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub extensions: Vec<String>,
}

/// Streaming status update event (SSE).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TaskStatusUpdateEvent {
    pub task_id: String,
    pub context_id: String,
    pub status: TaskStatus,
    #[serde(rename = "final", default)]
    pub is_final: bool,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub metadata: BTreeMap<String, Value>,
    #[serde(default = "default_status_update_kind")]
    pub kind: String,
}

fn default_status_update_kind() -> String {
    "status-update".to_string()
}

/// Streaming artifact update event (SSE).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TaskArtifactUpdateEvent {
    pub task_id: String,
    pub context_id: String,
    pub artifact: Artifact,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub append: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub last_chunk: Option<bool>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub metadata: BTreeMap<String, Value>,
    #[serde(default = "default_artifact_update_kind")]
    pub kind: String,
}

fn default_artifact_update_kind() -> String {
    "artifact-update".to_string()
}

/// Union of results returned by `message/send`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum SendMessageResult {
    Task(Task),
    Message(Message),
}

/// Union of streaming events emitted by `message/stream` and `tasks/resubscribe`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum StreamEvent {
    StatusUpdate(TaskStatusUpdateEvent),
    ArtifactUpdate(TaskArtifactUpdateEvent),
    Task(Task),
    Message(Message),
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MessageSendParams {
    pub message: Message,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub configuration: Option<MessageSendConfiguration>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub metadata: BTreeMap<String, Value>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MessageSendConfiguration {
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub accepted_output_modes: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub history_length: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub blocking: Option<bool>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TaskQueryParams {
    pub id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub history_length: Option<u32>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TaskIdParams {
    pub id: String,
}

/// Standard JSON-RPC 2.0 request envelope.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct JsonRpcRequest {
    pub jsonrpc: String,
    pub id: Value,
    pub method: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub params: Option<Value>,
}

impl JsonRpcRequest {
    pub fn new(id: impl Into<Value>, method: impl Into<String>, params: Option<Value>) -> Self {
        Self {
            jsonrpc: "2.0".to_string(),
            id: id.into(),
            method: method.into(),
            params,
        }
    }
}

/// Standard JSON-RPC 2.0 response envelope.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct JsonRpcResponse {
    pub jsonrpc: String,
    pub id: Value,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub result: Option<Value>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub error: Option<JsonRpcError>,
}

impl JsonRpcResponse {
    pub fn ok(id: Value, result: Value) -> Self {
        Self {
            jsonrpc: "2.0".to_string(),
            id,
            result: Some(result),
            error: None,
        }
    }

    pub fn err(id: Value, error: JsonRpcError) -> Self {
        Self {
            jsonrpc: "2.0".to_string(),
            id,
            result: None,
            error: Some(error),
        }
    }
}

/// JSON-RPC 2.0 / A2A error object.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct JsonRpcError {
    pub code: i32,
    pub message: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub data: Option<Value>,
}

impl JsonRpcError {
    pub const PARSE_ERROR: i32 = -32700;
    pub const INVALID_REQUEST: i32 = -32600;
    pub const METHOD_NOT_FOUND: i32 = -32601;
    pub const INVALID_PARAMS: i32 = -32602;
    pub const INTERNAL_ERROR: i32 = -32603;
    pub const TASK_NOT_FOUND: i32 = -32001;
    pub const TASK_NOT_CANCELABLE: i32 = -32002;
    pub const PUSH_NOTIFICATION_NOT_SUPPORTED: i32 = -32003;
    pub const UNSUPPORTED_OPERATION: i32 = -32004;
    pub const CONTENT_TYPE_NOT_SUPPORTED: i32 = -32005;

    pub fn new(code: i32, message: impl Into<String>) -> Self {
        Self {
            code,
            message: message.into(),
            data: None,
        }
    }
}

/// Error type returned by A2A client and server operations.
#[derive(Debug, thiserror::Error)]
pub enum A2aError {
    #[error("HTTP transport error: {0}")]
    Http(#[from] reqwest::Error),
    #[error("JSON serialization error: {0}")]
    Json(#[from] serde_json::Error),
    #[error("invalid URL '{0}': {1}")]
    InvalidUrl(String, String),
    #[error("A2A RPC error ({code}): {message}")]
    Rpc { code: i32, message: String },
    #[error("HTTP status {status}: {body}")]
    HttpStatus { status: u16, body: String },
    #[error("task not found: {0}")]
    TaskNotFound(String),
    #[error("team error: {0}")]
    Team(String),
    #[error("server error: {0}")]
    Server(String),
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    /// An Agent Card shaped like the A2A v0.3.0 specification's sample, with fields this crate
    /// does not model, parses and keeps every field it does model.
    #[test]
    fn spec_shaped_agent_card_parses_and_ignores_unknown_fields() {
        let raw = json!({
            "protocolVersion": "0.3.0",
            "name": "GeoSpatial Route Planner Agent",
            "description": "Provides advanced route planning.",
            "url": "https://georoute-agent.example.com/a2a/v1",
            "preferredTransport": "JSONRPC",
            "additionalInterfaces": [
                {"url": "https://georoute-agent.example.com/a2a/v1", "transport": "JSONRPC"},
                {"url": "https://georoute-agent.example.com/a2a/grpc", "transport": "GRPC"},
                {"url": "https://georoute-agent.example.com/a2a/json", "transport": "HTTP+JSON"}
            ],
            "provider": {"organization": "Example Geo Services Inc.", "url": "https://www.examplegeoservices.com"},
            "iconUrl": "https://georoute-agent.example.com/icon.png",
            "version": "1.2.0",
            "documentationUrl": "https://docs.examplegeoservices.com/georoute-agent/api",
            "capabilities": {"streaming": true, "pushNotifications": true, "stateTransitionHistory": false,
                             "futureCapability": {"x": 1}},
            "securitySchemes": {"google": {"type": "openIdConnect", "openIdConnectUrl": "https://accounts.google.com/.well-known/openid-configuration"}},
            "security": [{"google": ["openid", "profile", "email"]}],
            "defaultInputModes": ["application/json", "text/plain"],
            "defaultOutputModes": ["application/json", "image/png"],
            "skills": [{
                "id": "route-optimizer-traffic",
                "name": "Traffic-Aware Route Optimizer",
                "description": "Calculates the optimal driving route.",
                "tags": ["maps", "routing"],
                "examples": ["Plan a route from A to B."],
                "inputModes": ["application/json", "text/plain"],
                "outputModes": ["application/json", "application/vnd.geo+json"],
                "security": [{"google": ["https://www.googleapis.com/auth/maps"]}]
            }],
            "supportsAuthenticatedExtendedCard": true,
            "signatures": [{"protected": "eyJhbGciOiJFUzI1NiJ9", "signature": "QFdkNLNszlGj3z3u0YQGt_T9LixY3qtdQpZmsTdDHDe3fXV9y9-B3m2-XgCpzuhiLt8E0tV6HXoZKHv4GtHgKQ"}]
        });
        let card: AgentCard = serde_json::from_value(raw).expect("spec card parses");
        assert_eq!(card.protocol_version, "0.3.0");
        assert_eq!(card.preferred_transport, Some(TransportProtocol::JsonRpc));
        assert_eq!(
            card.additional_interfaces
                .iter()
                .map(|i| i.transport.clone())
                .collect::<Vec<_>>(),
            [
                TransportProtocol::JsonRpc,
                TransportProtocol::Grpc,
                TransportProtocol::HttpJson
            ]
        );
        assert!(card.capabilities.streaming && card.capabilities.push_notifications);
        assert!(!card.capabilities.state_transition_history);
        assert_eq!(card.security[0]["google"], ["openid", "profile", "email"]);
        assert!(card.security_schemes.contains_key("google"));
        assert_eq!(card.skills[0].output_modes[1], "application/vnd.geo+json");
        assert_eq!(card.supports_authenticated_extended_card, Some(true));
        assert_eq!(
            card.provider.as_ref().map(|p| p.organization.as_str()),
            Some("Example Geo Services Inc.")
        );

        // What is modelled survives a round trip unchanged.
        let again: AgentCard =
            serde_json::from_value(serde_json::to_value(&card).unwrap()).unwrap();
        assert_eq!(again, card);
    }

    /// A minimal card (only the required fields) takes the documented defaults, and optional
    /// empty collections are left off the wire so other implementations see a clean card.
    #[test]
    fn minimal_agent_card_takes_defaults_and_serialises_compactly() {
        let card: AgentCard = serde_json::from_value(json!({
            "name": "n", "description": "d", "url": "http://127.0.0.1:1/", "version": "1"
        }))
        .unwrap();
        assert_eq!(card.protocol_version, A2A_PROTOCOL_VERSION);
        assert_eq!(card.default_input_modes, ["text/plain", "application/json"]);
        assert_eq!(
            card.default_output_modes,
            ["text/plain", "application/json"]
        );
        assert_eq!(card.capabilities, AgentCapabilities::default());
        assert!(card.skills.is_empty() && card.preferred_transport.is_none());

        let wire = serde_json::to_value(&card).unwrap();
        let obj = wire.as_object().unwrap();
        for absent in [
            "preferredTransport",
            "additionalInterfaces",
            "iconUrl",
            "provider",
            "documentationUrl",
            "securitySchemes",
            "security",
            "supportsAuthenticatedExtendedCard",
        ] {
            assert!(!obj.contains_key(absent), "{absent} should be omitted");
        }
        // Required collections stay present, even when empty.
        assert_eq!(wire["skills"], json!([]));
        assert_eq!(wire["capabilities"]["streaming"], json!(false));
    }

    /// Each required Agent Card field is enforced: a card missing one is rejected rather than
    /// silently filled with an empty string.
    #[test]
    fn agent_card_missing_a_required_field_is_rejected() {
        let full = json!({"name": "n", "description": "d", "url": "u", "version": "1"});
        for field in ["name", "description", "url", "version"] {
            let mut partial = full.clone();
            partial.as_object_mut().unwrap().remove(field);
            let err = serde_json::from_value::<AgentCard>(partial).unwrap_err();
            assert!(err.to_string().contains(field), "{field}: {err}");
        }
    }

    /// Transport names are the spec's exact strings; an unknown transport is kept verbatim
    /// (untagged `Other`) so a card advertising e.g. a future binding still parses.
    #[test]
    fn transport_protocol_names_and_unknown_values() {
        for (wire, parsed) in [
            ("JSONRPC", TransportProtocol::JsonRpc),
            ("GRPC", TransportProtocol::Grpc),
            ("HTTP+JSON", TransportProtocol::HttpJson),
            ("WEBSOCKET", TransportProtocol::Other("WEBSOCKET".into())),
        ] {
            assert_eq!(
                serde_json::from_value::<TransportProtocol>(json!(wire)).unwrap(),
                parsed
            );
            assert_eq!(serde_json::to_value(&parsed).unwrap(), json!(wire));
        }
        // Case matters: the spec's names are upper case.
        assert_eq!(
            serde_json::from_value::<TransportProtocol>(json!("jsonrpc")).unwrap(),
            TransportProtocol::Other("jsonrpc".into())
        );
        assert_eq!(TransportProtocol::default(), TransportProtocol::JsonRpc);
    }

    /// Task states use the spec's kebab-case names, and only completed/canceled/failed/rejected
    /// are terminal (input-required and auth-required are interruptions, not ends).
    #[test]
    fn task_state_names_and_terminality() {
        let all = [
            ("submitted", TaskState::Submitted, false),
            ("working", TaskState::Working, false),
            ("input-required", TaskState::InputRequired, false),
            ("completed", TaskState::Completed, true),
            ("canceled", TaskState::Canceled, true),
            ("failed", TaskState::Failed, true),
            ("rejected", TaskState::Rejected, true),
            ("auth-required", TaskState::AuthRequired, false),
            ("unknown", TaskState::Unknown, false),
        ];
        for (wire, state, terminal) in all {
            assert_eq!(serde_json::to_value(state).unwrap(), json!(wire));
            assert_eq!(
                serde_json::from_value::<TaskState>(json!(wire)).unwrap(),
                state
            );
            assert_eq!(state.is_terminal(), terminal, "{wire}");
        }
        // Neither British spelling nor snake_case is accepted.
        for bad in ["cancelled", "input_required", "COMPLETED"] {
            assert!(
                serde_json::from_value::<TaskState>(json!(bad)).is_err(),
                "{bad}"
            );
        }
    }

    /// Parts are discriminated by `kind`; each kind round-trips and metadata is omitted when empty.
    #[test]
    fn parts_are_tagged_by_kind() {
        let text: Part = serde_json::from_value(json!({"kind": "text", "text": "hi"})).unwrap();
        assert_eq!(text, Part::text("hi"));
        assert_eq!(
            serde_json::to_value(&text).unwrap(),
            json!({"kind": "text", "text": "hi"})
        );

        let file: Part = serde_json::from_value(json!({
            "kind": "file",
            "file": {"name": "a.png", "mimeType": "image/png", "bytes": "iVBORw0KGgo="},
            "metadata": {"source": "camera"}
        }))
        .unwrap();
        let Part::File {
            file: content,
            metadata,
        } = &file
        else {
            panic!("expected a file part: {file:?}");
        };
        assert_eq!(content.mime_type.as_deref(), Some("image/png"));
        assert_eq!(content.bytes.as_deref(), Some("iVBORw0KGgo="));
        assert!(content.uri.is_none());
        assert_eq!(metadata["source"], json!("camera"));
        let uri_file = FileContent {
            name: None,
            mime_type: None,
            bytes: None,
            uri: Some("https://example.com/f.pdf".into()),
        };
        assert_eq!(
            serde_json::to_value(&uri_file).unwrap(),
            json!({"uri": "https://example.com/f.pdf"})
        );

        let data = Part::data_with_mime(json!({"a": 1}), "application/vnd.test+json");
        let wire = serde_json::to_value(&data).unwrap();
        assert_eq!(
            wire,
            json!({"kind": "data", "data": {"a": 1}, "metadata": {"mimeType": "application/vnd.test+json"}})
        );
        assert_eq!(serde_json::from_value::<Part>(wire).unwrap(), data);
        assert_eq!(
            serde_json::to_value(Part::data(json!([1]))).unwrap(),
            json!({"kind": "data", "data": [1]})
        );
    }

    /// A part with no `kind`, an unknown `kind`, or a kind missing its payload is an error, so
    /// a malformed message is reported instead of being misread as another kind.
    #[test]
    fn malformed_parts_are_rejected() {
        for bad in [
            json!({"text": "no kind"}),
            json!({"kind": "video", "url": "x"}),
            json!({"kind": "text"}),
            json!({"kind": "file"}),
            json!({"kind": "data"}),
            json!({"kind": "TEXT", "text": "case matters"}),
        ] {
            assert!(
                serde_json::from_value::<Part>(bad.clone()).is_err(),
                "{bad}"
            );
        }
    }

    /// Messages use camelCase on the wire, lowercase roles, and a missing `messageId`/`kind` is
    /// filled in (some peers omit them); explicit values are kept.
    #[test]
    fn message_wire_shape_and_defaults() {
        let msg: Message = serde_json::from_value(json!({
            "role": "user",
            "parts": [{"kind": "text", "text": "a"}, {"kind": "data", "data": {}}, {"kind": "text", "text": "b"}],
            "taskId": "t1",
            "contextId": "c1",
            "referenceTaskIds": ["t0"],
            "extensions": ["https://example.com/ext"],
            "metadata": {"k": "v"},
            "unknownField": true
        }))
        .unwrap();
        assert_eq!(msg.role, Role::User);
        assert!(!msg.message_id.is_empty(), "messageId is generated");
        assert_eq!(msg.kind, "message");
        assert_eq!(msg.task_id.as_deref(), Some("t1"));
        assert_eq!(msg.reference_task_ids, ["t0"]);
        assert_eq!(msg.text_content(), "a\nb");

        let wire = serde_json::to_value(&msg).unwrap();
        assert_eq!(wire["taskId"], json!("t1"));
        assert_eq!(wire["contextId"], json!("c1"));
        assert_eq!(wire["messageId"], json!(msg.message_id));
        assert_eq!(wire["kind"], json!("message"));
        assert!(wire.get("unknownField").is_none());

        let explicit: Message = serde_json::from_value(json!({
            "role": "agent", "parts": [], "messageId": "m-1", "kind": "message"
        }))
        .unwrap();
        assert_eq!(explicit.role, Role::Agent);
        assert_eq!(explicit.message_id, "m-1");
        assert_eq!(explicit.text_content(), "");

        // Role and parts are required; roles are lower case.
        assert!(serde_json::from_value::<Message>(json!({"parts": []})).is_err());
        assert!(serde_json::from_value::<Message>(json!({"role": "user"})).is_err());
        assert!(serde_json::from_value::<Message>(json!({"role": "User", "parts": []})).is_err());
        assert!(serde_json::from_value::<Message>(json!({"role": "system", "parts": []})).is_err());
    }

    /// The text constructors produce distinct ids and empty routing fields.
    #[test]
    fn message_constructors() {
        let a = Message::user_text("hello");
        let b = Message::agent_text("world");
        assert_eq!(a.role, Role::User);
        assert_eq!(b.role, Role::Agent);
        assert_ne!(a.message_id, b.message_id);
        assert_eq!(a.parts, [Part::text("hello")]);
        assert!(a.task_id.is_none() && a.context_id.is_none() && a.metadata.is_empty());
        let wire = serde_json::to_value(&a).unwrap();
        // Sorted: serde_json keeps insertion order when another crate in the build enables its
        // `preserve_order` feature, and only the set of fields matters on the wire.
        let mut keys: Vec<_> = wire.as_object().unwrap().keys().cloned().collect();
        keys.sort();
        assert_eq!(keys, ["kind", "messageId", "parts", "role"]);
    }

    fn task_with(artifacts: Vec<Artifact>, status_message: Option<Message>) -> Task {
        Task {
            id: "t".into(),
            context_id: "c".into(),
            status: TaskStatus {
                state: TaskState::Completed,
                message: status_message,
                timestamp: None,
            },
            history: Vec::new(),
            artifacts,
            metadata: BTreeMap::new(),
            kind: "task".into(),
        }
    }

    fn artifact(parts: Vec<Part>) -> Artifact {
        Artifact {
            artifact_id: "a".into(),
            name: None,
            description: None,
            parts,
            metadata: BTreeMap::new(),
            extensions: Vec::new(),
        }
    }

    /// `summary_text` prefers artifact text (joined by a blank line, skipping blank and non-text
    /// parts) and only falls back to the status message when no artifact has text.
    #[test]
    fn task_summary_text_prefers_artifacts_then_status_message() {
        let task = task_with(
            vec![
                artifact(vec![
                    Part::text("first"),
                    Part::text("   "),
                    Part::data(json!({})),
                ]),
                artifact(vec![Part::text("second")]),
            ],
            Some(Message::agent_text("status says")),
        );
        assert_eq!(task.summary_text(), "first\n\nsecond");

        let only_status = task_with(
            vec![artifact(vec![Part::data(json!(1))])],
            Some(Message::agent_text("status says")),
        );
        assert_eq!(only_status.summary_text(), "status says");
        assert_eq!(task_with(Vec::new(), None).summary_text(), "");
    }

    /// A spec-shaped Task parses with its kind defaulted, and its status timestamp from
    /// `TaskStatus::now` is RFC 3339.
    #[test]
    fn task_wire_shape() {
        let task: Task = serde_json::from_value(json!({
            "id": "363422be-b0f9-4692-a24d-278670e7c7f1",
            "contextId": "c295ea44-7543-4f78-b524-7a38915ad6e4",
            "status": {"state": "completed", "timestamp": "2025-04-02T16:59:35.331844Z"},
            "artifacts": [{"artifactId": "9b6934dd", "name": "joke", "parts": [{"kind": "text", "text": "Why?"}]}],
            "history": [{"role": "user", "parts": [{"kind": "text", "text": "tell me a joke"}], "messageId": "m"}],
            "metadata": {}
        }))
        .unwrap();
        assert_eq!(task.kind, "task");
        assert_eq!(task.status.state, TaskState::Completed);
        assert_eq!(task.summary_text(), "Why?");
        assert_eq!(task.history.len(), 1);

        // id, contextId and status are required.
        for field in ["id", "contextId", "status"] {
            let mut raw = serde_json::to_value(&task).unwrap();
            raw.as_object_mut().unwrap().remove(field);
            assert!(serde_json::from_value::<Task>(raw).is_err(), "{field}");
        }

        let status = TaskStatus::now(TaskState::Working, None);
        let stamp = status.timestamp.clone().expect("timestamp is set");
        assert!(
            chrono::DateTime::parse_from_rfc3339(&stamp).is_ok(),
            "{stamp}"
        );
        assert!(
            serde_json::to_value(&status)
                .unwrap()
                .get("message")
                .is_none()
        );
    }

    /// Streaming events: `final` is the wire name of `is_final`, defaults keep `kind` right, and
    /// the untagged `StreamEvent` union resolves each payload to its own variant.
    #[test]
    fn stream_events_resolve_to_their_variant() {
        let status: StreamEvent = serde_json::from_value(json!({
            "taskId": "t", "contextId": "c", "kind": "status-update",
            "status": {"state": "working"}, "final": false
        }))
        .unwrap();
        let StreamEvent::StatusUpdate(ev) = &status else {
            panic!("expected status update: {status:?}");
        };
        assert!(!ev.is_final);
        assert_eq!(ev.status.state, TaskState::Working);

        let final_ev: TaskStatusUpdateEvent = serde_json::from_value(json!({
            "taskId": "t", "contextId": "c", "status": {"state": "completed"}, "final": true
        }))
        .unwrap();
        assert!(final_ev.is_final);
        assert_eq!(final_ev.kind, "status-update");
        let wire = serde_json::to_value(&final_ev).unwrap();
        assert_eq!(wire["final"], json!(true));
        assert!(wire.get("isFinal").is_none());

        let art: StreamEvent = serde_json::from_value(json!({
            "taskId": "t", "contextId": "c", "kind": "artifact-update",
            "artifact": {"artifactId": "a", "parts": [{"kind": "text", "text": "x"}]},
            "append": true, "lastChunk": false
        }))
        .unwrap();
        let StreamEvent::ArtifactUpdate(ev) = &art else {
            panic!("expected artifact update: {art:?}");
        };
        assert_eq!((ev.append, ev.last_chunk), (Some(true), Some(false)));
        assert_eq!(ev.kind, "artifact-update");

        let task = task_with(Vec::new(), None);
        let as_event: StreamEvent =
            serde_json::from_value(serde_json::to_value(&task).unwrap()).unwrap();
        assert_eq!(as_event, StreamEvent::Task(task.clone()));

        let msg = Message::agent_text("m");
        let as_event: StreamEvent =
            serde_json::from_value(serde_json::to_value(&msg).unwrap()).unwrap();
        assert_eq!(as_event, StreamEvent::Message(msg.clone()));

        // `message/send` results resolve the same way.
        assert_eq!(
            serde_json::from_value::<SendMessageResult>(serde_json::to_value(&task).unwrap())
                .unwrap(),
            SendMessageResult::Task(task)
        );
        assert_eq!(
            serde_json::from_value::<SendMessageResult>(serde_json::to_value(&msg).unwrap())
                .unwrap(),
            SendMessageResult::Message(msg)
        );
        assert!(serde_json::from_value::<StreamEvent>(json!({"nothing": "here"})).is_err());
    }

    /// Request params use the spec's camelCase names and omit unset options.
    #[test]
    fn request_params_wire_shape() {
        let params = MessageSendParams {
            message: Message::user_text("x"),
            configuration: Some(MessageSendConfiguration {
                accepted_output_modes: vec!["text/plain".into()],
                history_length: Some(3),
                blocking: Some(false),
            }),
            metadata: BTreeMap::new(),
        };
        let wire = serde_json::to_value(&params).unwrap();
        assert_eq!(
            wire["configuration"],
            json!({"acceptedOutputModes": ["text/plain"], "historyLength": 3, "blocking": false})
        );
        assert!(wire.get("metadata").is_none());
        assert_eq!(
            serde_json::to_value(MessageSendConfiguration::default()).unwrap(),
            json!({})
        );
        assert_eq!(
            serde_json::to_value(TaskQueryParams {
                id: "t".into(),
                history_length: None
            })
            .unwrap(),
            json!({"id": "t"})
        );
        let q: TaskQueryParams =
            serde_json::from_value(json!({"id": "t", "historyLength": 2})).unwrap();
        assert_eq!(q.history_length, Some(2));
        assert!(serde_json::from_value::<TaskIdParams>(json!({})).is_err());
    }

    /// JSON-RPC envelopes: version is "2.0", ids of any JSON type are echoed, and a response
    /// carries exactly one of `result` / `error`.
    #[test]
    fn json_rpc_envelopes() {
        let req = JsonRpcRequest::new(7, "tasks/get", Some(json!({"id": "t"})));
        assert_eq!(
            serde_json::to_value(&req).unwrap(),
            json!({"jsonrpc": "2.0", "id": 7, "method": "tasks/get", "params": {"id": "t"}})
        );
        let no_params = JsonRpcRequest::new("abc", "agent/getAuthenticatedExtendedCard", None);
        assert!(
            serde_json::to_value(&no_params)
                .unwrap()
                .get("params")
                .is_none()
        );

        for id in [json!(1), json!("s"), Value::Null] {
            let ok =
                serde_json::to_value(JsonRpcResponse::ok(id.clone(), json!({"x": 1}))).unwrap();
            assert_eq!(ok, json!({"jsonrpc": "2.0", "id": id, "result": {"x": 1}}));
            let err = serde_json::to_value(JsonRpcResponse::err(
                id.clone(),
                JsonRpcError::new(JsonRpcError::TASK_NOT_FOUND, "gone"),
            ))
            .unwrap();
            assert_eq!(
                err,
                json!({"jsonrpc": "2.0", "id": id, "error": {"code": -32001, "message": "gone"}})
            );
        }

        let parsed: JsonRpcResponse = serde_json::from_value(json!({
            "jsonrpc": "2.0", "id": 1, "error": {"code": -32602, "message": "bad", "data": {"field": "id"}}
        }))
        .unwrap();
        let err = parsed.error.unwrap();
        assert_eq!(err.code, JsonRpcError::INVALID_PARAMS);
        assert_eq!(err.data, Some(json!({"field": "id"})));
        assert!(parsed.result.is_none());
    }

    /// Error codes are the JSON-RPC 2.0 and A2A v0.3.0 specification values.
    #[test]
    fn json_rpc_error_codes_match_the_spec() {
        assert_eq!(JsonRpcError::PARSE_ERROR, -32700);
        assert_eq!(JsonRpcError::INVALID_REQUEST, -32600);
        assert_eq!(JsonRpcError::METHOD_NOT_FOUND, -32601);
        assert_eq!(JsonRpcError::INVALID_PARAMS, -32602);
        assert_eq!(JsonRpcError::INTERNAL_ERROR, -32603);
        assert_eq!(JsonRpcError::TASK_NOT_FOUND, -32001);
        assert_eq!(JsonRpcError::TASK_NOT_CANCELABLE, -32002);
        assert_eq!(JsonRpcError::PUSH_NOTIFICATION_NOT_SUPPORTED, -32003);
        assert_eq!(JsonRpcError::UNSUPPORTED_OPERATION, -32004);
        assert_eq!(JsonRpcError::CONTENT_TYPE_NOT_SUPPORTED, -32005);
        assert_eq!(JsonRpcError::new(1, "m").data, None);
    }

    /// Error messages name what went wrong, since they surface in team task summaries.
    #[test]
    fn a2a_error_display() {
        assert_eq!(
            A2aError::Rpc {
                code: -32001,
                message: "Task 'x' not found".into()
            }
            .to_string(),
            "A2A RPC error (-32001): Task 'x' not found"
        );
        assert_eq!(
            A2aError::HttpStatus {
                status: 401,
                body: "no".into()
            }
            .to_string(),
            "HTTP status 401: no"
        );
        assert_eq!(
            A2aError::InvalidUrl("x".into(), "bad".into()).to_string(),
            "invalid URL 'x': bad"
        );
        assert_eq!(
            A2aError::TaskNotFound("t".into()).to_string(),
            "task not found: t"
        );
        assert_eq!(A2aError::Team("t".into()).to_string(), "team error: t");
        assert_eq!(A2aError::Server("s".into()).to_string(), "server error: s");
        let json_err = serde_json::from_str::<Value>("{").unwrap_err();
        assert!(
            A2aError::from(json_err)
                .to_string()
                .starts_with("JSON serialization error")
        );
    }

    /// The discovery paths are the RFC 8615 well-known names from the spec.
    #[test]
    fn well_known_paths() {
        assert_eq!(WELL_KNOWN_AGENT_CARD_PATH, "/.well-known/agent-card.json");
        assert_eq!(LEGACY_AGENT_CARD_PATH, "/.well-known/agent.json");
        assert_eq!(A2A_PROTOCOL_VERSION, "0.3.0");
    }
}
