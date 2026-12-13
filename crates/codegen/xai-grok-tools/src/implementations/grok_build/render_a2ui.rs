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
use crate::types::resources::{NotificationHandle, SharedResources};
use crate::types::tool::{ToolKind, ToolNamespace};
use crate::types::tool_metadata::{ToolMetadata, shared_resources};

pub const RENDER_A2UI_TOOL_NAME: &str = "render_a2ui";

/// Resource wrapper holding the session's shared [`A2uiSurfaceRegistry`].
#[derive(Clone)]
pub struct SharedA2uiRegistry(pub Arc<A2uiSurfaceRegistry>);

/// Accept `messages` as a JSON array of objects, a single envelope object, or a JSON-encoded string.
fn deserialize_a2ui_messages<'de, D>(deserializer: D) -> Result<Vec<Value>, D::Error>
where
    D: serde::Deserializer<'de>,
{
    let raw = Value::deserialize(deserializer)?;
    normalize_raw_messages(raw).map_err(serde::de::Error::custom)
}

fn normalize_raw_messages(raw: Value) -> Result<Vec<Value>, String> {
    match raw {
        Value::Array(items) => {
            let mut out = Vec::with_capacity(items.len());
            for item in items {
                match item {
                    Value::String(s) => {
                        let parsed: Value = serde_json::from_str(&s)
                            .map_err(|e| format!("invalid JSON string in messages: {e}"))?;
                        out.extend(normalize_raw_messages(parsed)?);
                    }
                    other => out.push(other),
                }
            }
            Ok(out)
        }
        Value::Object(_) => Ok(vec![raw]),
        Value::String(s) => {
            let parsed: Value = serde_json::from_str(&s)
                .map_err(|e| format!("invalid JSON string in messages: {e}"))?;
            normalize_raw_messages(parsed)
        }
        Value::Null => Ok(Vec::new()),
        _ => Err("messages must be an array of A2UI envelope objects".to_string()),
    }
}

#[derive(Debug, Clone, Deserialize, Serialize, JsonSchema)]
pub struct RenderA2uiInput {
    /// One or more A2UI v1.0 JSON envelope messages (`createSurface`, `updateComponents`,
    /// `updateDataModel`, or `deleteSurface`).
    #[serde(deserialize_with = "deserialize_a2ui_messages")]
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
    /// Materialized `A2uiSurfaceSnapshot` JSON objects carried in ACP `rawOutput` for direct client rendering.
    /// Excluded from model prompt formatting to avoid token overhead.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub snapshots: Vec<Value>,
}

impl RenderA2uiOutput {
    /// Concise model-facing JSON without echoing the full materialized snapshot payload back to the LLM.
    pub fn to_prompt_json(&self) -> String {
        let mut obj = serde_json::Map::new();
        obj.insert("ok".to_string(), Value::Bool(self.ok));
        if !self.surface_ids.is_empty() {
            obj.insert(
                "surface_ids".to_string(),
                serde_json::to_value(&self.surface_ids).unwrap_or(Value::Null),
            );
        }
        if let Some(ref err) = self.error {
            obj.insert("error".to_string(), Value::String(err.clone()));
        }
        obj.insert("message".to_string(), Value::String(self.message.clone()));
        serde_json::to_string_pretty(&Value::Object(obj)).unwrap_or_else(|_| self.message.clone())
    }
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

/// Resolve the session's [`ToolNotificationHandle`] from [`SharedResources`].
/// Production sessions store the wrapper [`NotificationHandle`]; tests may insert either.
pub(crate) fn extract_notification_handle(
    guard: &crate::types::resources::Resources,
) -> Option<ToolNotificationHandle> {
    guard
        .get::<NotificationHandle>()
        .map(|h| h.0.clone())
        .or_else(|| guard.get::<ToolNotificationHandle>().cloned())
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
                snapshots: Vec::new(),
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
                        snapshots: Vec::new(),
                    });
                }
            }
        }

        let resources = shared_resources(&ctx)?;
        let registry = get_or_init_a2ui_registry(&resources).await;
        let notif_handle = {
            let guard = resources.lock().await;
            extract_notification_handle(&guard)
        };

        match emit_a2ui_updates(&registry, notif_handle.as_ref(), &parsed, input.title) {
            Ok(snapshots) => {
                let surface_ids: Vec<String> =
                    snapshots.iter().map(|s| s.surface_id.clone()).collect();
                let snapshot_values: Vec<Value> = snapshots
                    .iter()
                    .filter_map(|s| serde_json::to_value(s).ok())
                    .collect();
                Ok(RenderA2uiOutput {
                    ok: true,
                    message: format!(
                        "Rendered A2UI surface(s): {}. Clients (Desktop, WebUI, iOS, Android) have been updated.",
                        surface_ids.join(", ")
                    ),
                    surface_ids,
                    error: None,
                    snapshots: snapshot_values,
                })
            }
            Err(err) => Ok(RenderA2uiOutput {
                ok: false,
                surface_ids: Vec::new(),
                error: Some(err.to_string()),
                message: format!("A2UI validation error: {err}. Please correct and retry."),
                snapshots: Vec::new(),
            }),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::types::resources::Resources;
    use serde_json::json;
    use xai_tool_runtime::Tool as _;

    fn make_ctx_with_wrapped_notif() -> (
        xai_tool_runtime::ToolCallContext,
        tokio::sync::mpsc::UnboundedReceiver<ToolNotification>,
    ) {
        let (tx, rx) = tokio::sync::mpsc::unbounded_channel();
        let handle = ToolNotificationHandle::new(tx);
        let mut resources = Resources::new();
        // Production sessions insert `NotificationHandle(handle)` (NOT bare `ToolNotificationHandle`).
        resources.insert(NotificationHandle(handle));
        let mut ctx = xai_tool_runtime::ToolCallContext::default();
        ctx.extensions.insert(resources.into_shared());
        (ctx, rx)
    }

    #[tokio::test]
    async fn render_a2ui_delivers_notification_via_wrapped_notification_handle_and_excludes_snapshots_from_prompt()
     {
        let (ctx, mut rx) = make_ctx_with_wrapped_notif();
        let input: RenderA2uiInput = serde_json::from_value(json!({
            "title": "Deploy Release",
            "messages": [{
                "version": "1.0",
                "createSurface": {
                    "surfaceId": "deploy_card",
                    "sendDataModel": true,
                    "components": [
                        { "id": "root", "component": "Column", "children": ["hdr", "btn"] },
                        { "id": "hdr", "component": "Text", "text": { "@path": "/title" }, "variant": "h2" },
                        { "id": "btn", "component": "Button", "label": "Ship", "variant": "primary", "action": { "event": { "name": "ship" } } }
                    ],
                    "dataModel": { "title": "v2.4.0" }
                }
            }]
        }))
        .expect("parse RenderA2uiInput");

        let out = RenderA2uiTool
            .run(ctx, input)
            .await
            .expect("render_a2ui run");
        assert!(out.ok);
        assert_eq!(out.surface_ids, vec!["deploy_card"]);
        assert_eq!(out.snapshots.len(), 1);
        assert_eq!(out.snapshots[0]["surfaceId"], json!("deploy_card"));
        assert_eq!(out.snapshots[0]["title"], json!("Deploy Release"));

        // Model-facing prompt JSON omits full `snapshots` to keep context compact.
        let prompt_json: Value = serde_json::from_str(&out.to_prompt_json()).unwrap();
        assert_eq!(prompt_json["ok"], json!(true));
        assert!(prompt_json.get("snapshots").is_none());

        // Production NotificationHandle wrapper must receive the A2uiSurfaceUpdated notification!
        let notif = rx
            .try_recv()
            .expect("expected ToolNotification::A2uiSurfaceUpdated");
        match notif {
            ToolNotification::A2uiSurfaceUpdated(ev) => {
                assert_eq!(ev.surface_id, "deploy_card");
                assert_eq!(ev.title.as_deref(), Some("Deploy Release"));
                assert!(!ev.deleted);
                assert_eq!(ev.snapshot["dataModel"]["title"], json!("v2.4.0"));
                assert_eq!(ev.messages.len(), 1);
            }
            other => panic!("unexpected notification: {other:?}"),
        }
    }

    #[test]
    fn render_a2ui_input_accepts_single_object_and_json_encoded_strings() {
        let single: RenderA2uiInput = serde_json::from_value(json!({
            "messages": {
                "version": "1.0",
                "createSurface": { "surfaceId": "s1", "components": [{ "id": "root", "component": "Text", "text": "Hi" }] }
            }
        }))
        .expect("single envelope object");
        assert_eq!(single.messages.len(), 1);

        let stringified_array: RenderA2uiInput = serde_json::from_value(json!({
            "messages": r#"[{"version":"1.0","deleteSurface":{"surfaceId":"s1"}}]"#
        }))
        .expect("JSON-encoded string array");
        assert_eq!(stringified_array.messages.len(), 1);
    }

    #[tokio::test]
    async fn render_a2ui_returns_validation_feedback_when_root_missing() {
        let (ctx, mut rx) = make_ctx_with_wrapped_notif();
        let input: RenderA2uiInput = serde_json::from_value(json!({
            "messages": [{
                "version": "1.0",
                "createSurface": {
                    "surfaceId": "bad_card",
                    "components": [{ "id": "not_root", "component": "Text", "text": "Oops" }]
                }
            }]
        }))
        .unwrap();
        let out = RenderA2uiTool.run(ctx, input).await.unwrap();
        assert!(!out.ok);
        assert!(out.snapshots.is_empty());
        assert!(out.error.as_deref().unwrap_or("").contains("MISSING_ROOT"));
        assert!(rx.try_recv().is_err(), "invalid surface must not notify");
    }

    #[test]
    fn extract_notification_handle_supports_wrapped_and_bare_handles() {
        let (tx1, _rx1) = tokio::sync::mpsc::unbounded_channel();
        let mut r1 = Resources::new();
        r1.insert(NotificationHandle(ToolNotificationHandle::new(tx1)));
        assert!(extract_notification_handle(&r1).is_some());

        let (tx2, _rx2) = tokio::sync::mpsc::unbounded_channel();
        let mut r2 = Resources::new();
        r2.insert(ToolNotificationHandle::new(tx2));
        assert!(extract_notification_handle(&r2).is_some());

        let r3 = Resources::new();
        assert!(extract_notification_handle(&r3).is_none());
    }

    fn surface_updates(
        rx: &mut tokio::sync::mpsc::UnboundedReceiver<ToolNotification>,
    ) -> Vec<A2uiSurfaceUpdated> {
        std::iter::from_fn(|| rx.try_recv().ok())
            .map(|n| match n {
                ToolNotification::A2uiSurfaceUpdated(update) => update,
                other => panic!("unexpected notification: {other:?}"),
            })
            .collect()
    }

    async fn render(
        ctx: &xai_tool_runtime::ToolCallContext,
        input: serde_json::Value,
    ) -> RenderA2uiOutput {
        let input: RenderA2uiInput = serde_json::from_value(input).expect("valid input");
        RenderA2uiTool
            .run(ctx.clone(), input)
            .await
            .expect("render_a2ui never fails as a tool")
    }

    /// A surface's life on the clients: created with a title, its data updated (the title stays),
    /// then deleted, which drops it from the registry's live list.
    #[tokio::test]
    async fn a_surface_is_created_updated_and_deleted() {
        let (ctx, mut rx) = make_ctx_with_wrapped_notif();
        let created = render(
            &ctx,
            json!({
                "title": "Checklist",
                "messages": [{
                    "version": "1.0",
                    "createSurface": {
                        "surfaceId": "list",
                        "components": [{ "id": "root", "component": "Text", "text": { "@path": "/step" } }],
                        "dataModel": { "step": "build" }
                    }
                }]
            }),
        )
        .await;
        assert!(created.ok, "{created:?}");
        assert_eq!(surface_updates(&mut rx).len(), 1);

        let updated = render(
            &ctx,
            json!({ "messages": [{ "version": "1.0", "updateDataModel": { "surfaceId": "list", "path": "/step", "value": "test" } }] }),
        )
        .await;
        assert!(updated.ok, "{updated:?}");
        let notes = surface_updates(&mut rx);
        assert_eq!(notes.len(), 1);
        assert_eq!(notes[0].snapshot["dataModel"]["step"], json!("test"));
        assert_eq!(notes[0].title.as_deref(), Some("Checklist"));
        assert_eq!(
            notes[0].messages[0]["updateDataModel"]["value"],
            json!("test")
        );

        let resources = shared_resources(&ctx).unwrap();
        let registry = get_or_init_a2ui_registry(&resources).await;
        assert_eq!(registry.list().len(), 1);

        let deleted = render(
            &ctx,
            json!({ "messages": "{\"version\":\"1.0\",\"deleteSurface\":{\"surfaceId\":\"list\"}}" }),
        )
        .await;
        assert!(deleted.ok, "{deleted:?}");
        let notes = surface_updates(&mut rx);
        assert_eq!(notes.len(), 1);
        assert!(notes[0].deleted);
        assert!(registry.list().is_empty());
        assert!(registry.get("list").is_some_and(|s| s.deleted));
    }

    /// Several surfaces in one call each get their own notification carrying only their messages.
    #[tokio::test]
    async fn each_surface_in_a_batch_is_announced_with_its_own_messages() {
        let (ctx, mut rx) = make_ctx_with_wrapped_notif();
        let out = render(
            &ctx,
            json!({
                "messages": [
                    { "version": "1.0", "createSurface": { "surfaceId": "a", "components": [{ "id": "root", "component": "Text", "text": "A" }] } },
                    { "version": "1.0", "createSurface": { "surfaceId": "b", "components": [{ "id": "root", "component": "Text", "text": "B" }] } },
                    { "version": "1.0", "updateComponents": { "surfaceId": "a", "components": [{ "id": "root", "component": "Text", "text": "A2" }] } }
                ]
            }),
        )
        .await;
        assert!(out.ok, "{out:?}");
        assert_eq!(out.surface_ids, vec!["a", "b"]);
        assert_eq!(
            out.message,
            "Rendered A2UI surface(s): a, b. Clients (Desktop, WebUI, iOS, Android) have been updated."
        );
        let notes = surface_updates(&mut rx);
        let counts: Vec<(&str, usize)> = notes
            .iter()
            .map(|n| (n.surface_id.as_str(), n.messages.len()))
            .collect();
        assert_eq!(counts, vec![("a", 2), ("b", 1)]);
        assert_eq!(notes[0].catalog_id, xai_grok_a2a::A2UI_BASIC_CATALOG_ID);
    }

    /// Nothing to render, a malformed envelope, or an unsafe link is refused with the reason, and
    /// no client hears about it; an envelope later in the batch failing to parse applies nothing.
    #[tokio::test]
    async fn bad_payloads_are_refused_without_notifying() {
        let (ctx, mut rx) = make_ctx_with_wrapped_notif();
        for messages in [json!([]), serde_json::Value::Null] {
            let out = render(&ctx, json!({ "messages": messages })).await;
            assert!(!out.ok);
            assert!(out.error.as_deref().unwrap().starts_with("EMPTY_MESSAGES"));
        }

        let out = render(
            &ctx,
            json!({
                "messages": [
                    { "version": "1.0", "createSurface": { "surfaceId": "ok", "components": [{ "id": "root", "component": "Text", "text": "fine" }] } },
                    { "version": "1.0", "renderEverything": {} }
                ]
            }),
        )
        .await;
        assert!(!out.ok);
        assert!(
            out.error
                .as_deref()
                .unwrap()
                .starts_with("messages[1]: [UNKNOWN_MESSAGE_TYPE]"),
            "{out:?}"
        );
        let resources = shared_resources(&ctx).unwrap();
        let registry = get_or_init_a2ui_registry(&resources).await;
        assert!(
            registry.get("ok").is_none(),
            "nothing is applied when parsing fails"
        );

        // Browsers ignore tabs inside a scheme, so a split `javascript:` is still refused.
        let out = render(
            &ctx,
            json!({
                "messages": [{
                    "version": "1.0",
                    "createSurface": {
                        "surfaceId": "img",
                        "components": [{ "id": "root", "component": "Image", "url": " java\tscript:alert(1)" }]
                    }
                }]
            }),
        )
        .await;
        assert!(!out.ok);
        assert!(
            out.error.as_deref().unwrap().contains("[UNSAFE_URL]"),
            "{out:?}"
        );
        assert!(out.message.starts_with("A2UI validation error:"));
        assert!(rx.try_recv().is_err());

        assert!(
            serde_json::from_value::<RenderA2uiInput>(json!({ "messages": 42 })).is_err(),
            "a number is not a message list"
        );
        assert!(
            serde_json::from_value::<RenderA2uiInput>(json!({ "messages": "not json" })).is_err()
        );
    }

    /// A session without a notification channel still renders: the registry keeps the surface for
    /// clients that ask later.
    #[tokio::test]
    async fn rendering_without_a_notification_channel_still_records_the_surface() {
        let mut ctx = xai_tool_runtime::ToolCallContext::default();
        ctx.extensions.insert(Resources::new().into_shared());
        let out = render(
            &ctx,
            json!({ "messages": [{ "version": "1.0", "createSurface": { "surfaceId": "quiet", "components": [{ "id": "root", "component": "Text", "text": "hi" }] } }] }),
        )
        .await;
        assert!(out.ok, "{out:?}");
        let resources = shared_resources(&ctx).unwrap();
        let registry = get_or_init_a2ui_registry(&resources).await;
        assert!(registry.get("quiet").is_some());
        assert!(Arc::ptr_eq(
            &registry,
            &get_or_init_a2ui_registry(&resources).await
        ));
    }

    /// The tool is read-only and says which notification it sends.
    #[test]
    fn render_a2ui_metadata_is_read_only() {
        let tool = RenderA2uiTool;
        assert_eq!(tool.id().as_str(), RENDER_A2UI_TOOL_NAME);
        assert!(ToolMetadata::is_read_only(&tool));
        assert!(tool.capabilities().is_read_only);
        assert_eq!(tool.emitted_notifications(), ["A2uiSurfaceUpdated"]);
    }
}
