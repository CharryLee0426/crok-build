//! Google A2A (Agent2Agent v0.3.0) protocol, A2A-based Agent Teams, and
//! Google A2UI (Agent-to-User Interface v1.0) declarative UI protocol support.

pub mod a2a;
pub mod a2ui;
pub mod team;

pub use a2a::{
    A2A_PROTOCOL_VERSION, A2aClient, A2aError, A2aServerConfig, A2aServerHandle, A2aTaskExecutor,
    AgentCapabilities, AgentCard, AgentExtension, AgentInterface, AgentProvider, AgentSkill,
    Artifact, FileContent, Message, Part, Role, Task, TaskArtifactUpdateEvent, TaskState,
    TaskStatus, TaskStatusUpdateEvent, TaskStore, TransportProtocol,
};
pub use a2ui::{
    A2UI_A2A_EXTENSION_URI, A2UI_BASIC_CATALOG_ID, A2UI_MIME_TYPE, A2UI_PROTOCOL_VERSION,
    A2uiActionEvent, A2uiClientEvent, A2uiComponent, A2uiErrorEvent, A2uiMessage,
    A2uiSurfaceRegistry, A2uiSurfaceSnapshot, A2uiSurfaceState, A2uiValidationError,
};
pub use team::{
    AgentTeamManager, LocalAgentRunner, Team, TeamMember, TeamMemberKind, TeamMemberSnapshot,
    TeamMemberStatus, TeamSnapshot, TeamTask, TeamTaskSnapshot,
};
