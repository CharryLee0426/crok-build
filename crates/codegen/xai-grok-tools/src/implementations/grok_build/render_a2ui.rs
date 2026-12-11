//! `render_a2ui` tool — lets agents generate declarative interactive UIs using Google's A2UI v1.0 protocol
//! across Crok Desktop, WebUI, iOS, and Android clients.

use std::sync::Arc;

use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use xai_grok_a2a::a2ui::{
    A2UI_TOOL_PROMPT_SPEC, A2uiMessage, A2uiSurfaceRegistry, A2uiSurfaceSnapshot,
};

use crate::notification::types::{A2uiSurfaceUpdated, ToolNotification, ToolNotificationHandle};
use crate::types::requirements::{Expr, ToolRequirement};
use crate::types::resources::SharedResources;
use crate::types::tool::{ToolKind, ToolNamespace};
use crate::types::tool_metadata::{ToolMetadata, shared_resources};

pub const RENDER_A2UI_TOOL_NAME: &str = "render_a2ui";

/// Resource wrapper holding the session's shared [`A2uiSurfaceRegistry`].
#[derive(Clone)]
pub struct SharedA2uiRegistry(pub Arc<A2uiSurfaceRegistry>);

#[derive(Debug, Clone, Deserialize, Serialize, JsonSchema)]
pub struct RenderA2uiInput {
    /// One or more A2UI v1.0 JSON envelope messages (`createSurface`, `updateComponents`,
    /// `updateDataModel`, or `deleteSurface`).
    pub messages: Vec<Value>,
    /// Optional human-readable title shown in desktop/mobile/web headers and session previews.
    #[serde(default)]
    pub title: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
pub struct RenderA2uiOutput {
    pub ok: bool,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub surface_ids: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
    pub message: String,
}

impl xai_tool_runtime::ToolOutput for RenderA2uiOutput {}

/// Ensure a session has an [`A2uiSurfaceRegistry`] inside `SharedResources` and return it.
pub async fn get_or_init_a2ui_registry(resources: &SharedResources) -> Arc<A2uiSurfaceRegistry> {
    let mut guard = resources.lock().await;
    if let Some(existing) = guard.get::<SharedA2uiRegistry>() {
        return Arc::clone(&existing.0);
    }
    let reg = Arc::new(A2uiSurfaceRegistry::new());
    guard.insert(SharedA2uiRegistry(Arc::clone(&reg)));
    reg
}

/// Apply parsed A2UI messages to the registry and emit [`ToolNotification::A2uiSurfaceUpdated`]
/// for each updated surface.
pub fn emit_a2ui_updates(
    registry: &A2uiSurfaceRegistry,
    notif_handle: Option<&ToolNotificationHandle>,
    parsed: &[A2uiMessage],
    title: Option<String>,
) -> Result<Vec<A2uiSurfaceSnapshot>, xai_grok_a2a::A2uiValidationError> {
    let snapshots = registry.apply_messages(parsed, title.clone())?;
    if let Some(handle) = notif_handle {
        for snap in &snapshots {
            let surface_msgs: Vec<Value> = parsed
                .iter()
                .filter(|m| m.surface_id() == snap.surface_id)
                .map(A2uiMessage::to_wire_value)
                .collect();
            let snap_val = serde_json::to_value(snap).unwrap_or(Value::Null);
            handle.send(ToolNotification::A2uiSurfaceUpdated(A2uiSurfaceUpdated {
                surface_id: snap.surface_id.clone(),
                catalog_id: snap.catalog_id.clone(),
                title: snap.title.clone().or_else(|| title.clone()),
                messages: surface_msgs,
                snapshot: snap_val,
                deleted: snap.deleted,
            }));
        }
    }
    Ok(snapshots)
}

#[derive(Debug, Default)]
pub struct RenderA2uiTool;

impl ToolMetadata for RenderA2uiTool {
    fn kind(&self) -> ToolKind {
        ToolKind::Other
    }

    fn tool_namespace(&self) -> ToolNamespace {
        ToolNamespace::GrokBuild
    }

    fn description_template(&self) -> &str {
        A2UI_TOOL_PROMPT_SPEC
    }

    fn is_read_only(&self) -> bool {
        true
    }

    fn emitted_notifications(&self) -> &'static [&'static str] {
        &["A2uiSurfaceUpdated"]
    }

    fn requires_expr(&self) -> Expr<ToolRequirement> {
        Expr::True
    }
}

impl xai_tool_runtime::Tool for RenderA2uiTool {
    type Args = RenderA2uiInput;
    type Output = RenderA2uiOutput;

    fn id(&self) -> xai_tool_protocol::ToolId {
        xai_tool_protocol::ToolId::new(RENDER_A2UI_TOOL_NAME).expect("valid tool id")
    }

    fn description(
        &self,
        _ctx: &xai_tool_runtime::ListToolsContext,
    ) -> xai_tool_types::ToolDescription {
        xai_tool_types::ToolDescription::new(
            RENDER_A2UI_TOOL_NAME,
            self.sanitized_description_template(),
        )
    }

    fn capabilities(&self) -> xai_tool_protocol::ToolCapabilities {
        xai_tool_protocol::ToolCapabilities {
            is_read_only: true,
            tool_scope: Some(xai_tool_protocol::ToolScope::Read),
            ..Default::default()
        }
    }

    #[tracing::instrument(name = "new_tool.render_a2ui", skip_all)]
    async fn run(
        &self,
        ctx: xai_tool_runtime::ToolCallContext,
        input: RenderA2uiInput,
    ) -> Result<RenderA2uiOutput, xai_tool_runtime::ToolError> {
        if input.messages.is_empty() {
            return Ok(RenderA2uiOutput {
                ok: false,
                surface_ids: Vec::new(),
                error: Some("EMPTY_MESSAGES: provide at least one A2UI envelope message".into()),
                message: "No A2UI messages were provided.".into(),
            });
        }

        let mut parsed = Vec::with_capacity(input.messages.len());
        for (idx, raw) in input.messages.iter().enumerate() {
            match A2uiMessage::from_wire_value(raw) {
                Ok(msg) => parsed.push(msg),
                Err(err) => {
                    return Ok(RenderA2uiOutput {
                        ok: false,
                        surface_ids: Vec::new(),
                        error: Some(format!("messages[{idx}]: {err}")),
                        message: format!(
                            "A2UI validation failed at messages[{idx}]: {err}. Fix the payload and retry."
                        ),
                    });
                }
            }
        }

        let resources = shared_resources(&ctx)?;
        let registry = get_or_init_a2ui_registry(&resources).await;
        let notif_handle = {
            let guard = resources.lock().await;
            guard.get::<ToolNotificationHandle>().cloned()
        };

        match emit_a2ui_updates(&registry, notif_handle.as_ref(), &parsed, input.title) {
            Ok(snapshots) => {
                let surface_ids: Vec<String> =
                    snapshots.iter().map(|s| s.surface_id.clone()).collect();
                Ok(RenderA2uiOutput {
                    ok: true,
                    message: format!(
                        "Rendered A2UI surface(s): {}. Clients (Desktop, WebUI, iOS, Android) have been updated.",
                        surface_ids.join(", ")
                    ),
                    surface_ids,
                    error: None,
                })
            }
            Err(err) => Ok(RenderA2uiOutput {
                ok: false,
                surface_ids: Vec::new(),
                error: Some(err.to_string()),
                message: format!("A2UI validation error: {err}. Please correct and retry."),
            }),
        }
    }
}
