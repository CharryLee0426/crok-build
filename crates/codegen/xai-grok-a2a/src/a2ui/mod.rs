//! Google A2UI (Agent-to-User Interface) Protocol v1.0 (+ v0.9 compatibility) types,
//! surface state materializer, validator, Basic Catalog specification, and A2A Extension helpers.

use std::collections::BTreeMap;

use dashmap::DashMap;
use indexmap::IndexMap;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};

use crate::a2a::{AgentExtension, Part};

/// Current A2UI protocol version.
pub const A2UI_PROTOCOL_VERSION: &str = "1.0";

/// Standardized MIME type for A2UI message payloads (v0.9.1 & v1.0).
pub const A2UI_MIME_TYPE: &str = "application/a2ui+json";

/// Legacy MIME type accepted on input for backwards compatibility.
pub const A2UI_LEGACY_MIME_TYPE: &str = "application/json+a2ui";

/// Canonical A2A Extension URI for A2UI v1.0.
pub const A2UI_A2A_EXTENSION_URI: &str = "https://a2ui.org/a2a-extension/a2ui/v1.0";

/// Canonical Basic Catalog ID for A2UI v1.0.
pub const A2UI_BASIC_CATALOG_ID: &str =
    "https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json";

/// Known Basic Catalog component types defined in the A2UI v1.0 Basic Catalog.
pub const BASIC_CATALOG_COMPONENTS: &[&str] = &[
    "Text",
    "Image",
    "Icon",
    "Video",
    "AudioPlayer",
    "Row",
    "Column",
    "List",
    "Card",
    "Tabs",
    "Divider",
    "Modal",
    "Button",
    "TextField",
    "CheckBox",
    "ChoicePicker",
    "Slider",
    "DateTimeInput",
];

/// A single UI component in an A2UI adjacency-list component tree.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct A2uiComponent {
    pub id: String,
    pub component: String,
    #[serde(
        rename = "@catalogId",
        default,
        skip_serializing_if = "Option::is_none"
    )]
    pub catalog_id: Option<String>,
    #[serde(
        rename = "@accessibility",
        default,
        skip_serializing_if = "Option::is_none"
    )]
    pub accessibility: Option<Value>,
    #[serde(rename = "@checks", default, skip_serializing_if = "Vec::is_empty")]
    pub checks: Vec<Value>,
    #[serde(rename = "@metadata", default, skip_serializing_if = "Option::is_none")]
    pub metadata: Option<Value>,
    #[serde(flatten)]
    pub props: Map<String, Value>,
}

/// Agent-to-Renderer A2UI v1.0 envelope payload.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateSurfacePayload {
    pub surface_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub catalog_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub send_data_model: Option<bool>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub components: Vec<A2uiComponent>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub data_model: Option<Value>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub metadata: Option<Value>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateComponentsPayload {
    pub surface_id: String,
    pub components: Vec<A2uiComponent>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateDataModelPayload {
    pub surface_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub path: Option<String>,
    #[serde(default)]
    pub value: Value,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeleteSurfacePayload {
    pub surface_id: String,
}

/// Normalized A2UI v1.0 agent-to-renderer protocol message.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum A2uiMessage {
    CreateSurface(CreateSurfacePayload),
    UpdateComponents(UpdateComponentsPayload),
    UpdateDataModel(UpdateDataModelPayload),
    DeleteSurface(DeleteSurfacePayload),
}

impl A2uiMessage {
    pub fn surface_id(&self) -> &str {
        match self {
            Self::CreateSurface(p) => &p.surface_id,
            Self::UpdateComponents(p) => &p.surface_id,
            Self::UpdateDataModel(p) => &p.surface_id,
            Self::DeleteSurface(p) => &p.surface_id,
        }
    }

    /// Serialize into a standard A2UI v1.0 wire envelope object containing `"version": "1.0"`.
    pub fn to_wire_value(&self) -> Value {
        let mut obj = Map::new();
        obj.insert(
            "version".to_string(),
            Value::String(A2UI_PROTOCOL_VERSION.to_string()),
        );
        match self {
            Self::CreateSurface(p) => {
                obj.insert(
                    "createSurface".to_string(),
                    serde_json::to_value(p).unwrap_or(Value::Null),
                );
            }
            Self::UpdateComponents(p) => {
                obj.insert(
                    "updateComponents".to_string(),
                    serde_json::to_value(p).unwrap_or(Value::Null),
                );
            }
            Self::UpdateDataModel(p) => {
                obj.insert(
                    "updateDataModel".to_string(),
                    serde_json::to_value(p).unwrap_or(Value::Null),
                );
            }
            Self::DeleteSurface(p) => {
                obj.insert(
                    "deleteSurface".to_string(),
                    serde_json::to_value(p).unwrap_or(Value::Null),
                );
            }
        }
        Value::Object(obj)
    }

    /// Parse an A2UI v1.0 (or v0.9 / v0.8 legacy) JSON envelope object into a normalized [`A2uiMessage`].
    pub fn from_wire_value(val: &Value) -> Result<Self, A2uiValidationError> {
        let obj = val.as_object().ok_or_else(|| A2uiValidationError {
            code: "INVALID_ENVELOPE".to_string(),
            path: None,
            message: "A2UI message must be a JSON object".to_string(),
        })?;

        if let Some(payload) = obj
            .get("createSurface")
            .or_else(|| obj.get("beginRendering"))
        {
            let mut parsed: CreateSurfacePayload = serde_json::from_value(payload.clone())
                .map_err(|e| A2uiValidationError {
                    code: "VALIDATION_FAILED".to_string(),
                    path: Some("/createSurface".to_string()),
                    message: format!("Invalid createSurface payload: {e}"),
                })?;
            if parsed.catalog_id.is_none() {
                parsed.catalog_id = Some(A2UI_BASIC_CATALOG_ID.to_string());
            }
            return Ok(Self::CreateSurface(parsed));
        }

        if let Some(payload) = obj
            .get("updateComponents")
            .or_else(|| obj.get("surfaceUpdate"))
        {
            let parsed: UpdateComponentsPayload =
                serde_json::from_value(payload.clone()).map_err(|e| A2uiValidationError {
                    code: "VALIDATION_FAILED".to_string(),
                    path: Some("/updateComponents".to_string()),
                    message: format!("Invalid updateComponents payload: {e}"),
                })?;
            return Ok(Self::UpdateComponents(parsed));
        }

        if let Some(payload) = obj
            .get("updateDataModel")
            .or_else(|| obj.get("dataModelUpdate"))
        {
            let parsed: UpdateDataModelPayload =
                serde_json::from_value(payload.clone()).map_err(|e| A2uiValidationError {
                    code: "VALIDATION_FAILED".to_string(),
                    path: Some("/updateDataModel".to_string()),
                    message: format!("Invalid updateDataModel payload: {e}"),
                })?;
            return Ok(Self::UpdateDataModel(parsed));
        }

        if let Some(payload) = obj.get("deleteSurface") {
            let parsed: DeleteSurfacePayload =
                serde_json::from_value(payload.clone()).map_err(|e| A2uiValidationError {
                    code: "VALIDATION_FAILED".to_string(),
                    path: Some("/deleteSurface".to_string()),
                    message: format!("Invalid deleteSurface payload: {e}"),
                })?;
            return Ok(Self::DeleteSurface(parsed));
        }

        Err(A2uiValidationError {
            code: "UNKNOWN_MESSAGE_TYPE".to_string(),
            path: None,
            message:
                "Expected one of createSurface, updateComponents, updateDataModel, or deleteSurface"
                    .to_string(),
        })
    }
}

/// Renderer-to-Agent user interaction action event (A2UI v1.0 `action`).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct A2uiActionEvent {
    pub name: String,
    pub surface_id: String,
    pub source_component_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub timestamp: Option<String>,
    #[serde(default, skip_serializing_if = "Map::is_empty")]
    pub context: Map<String, Value>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub data_model: Option<Value>,
}

/// Renderer-to-Agent error report event (A2UI v1.0 `error`).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct A2uiErrorEvent {
    pub code: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub surface_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub path: Option<String>,
    pub message: String,
}

/// Renderer-to-Agent A2UI client event envelope.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum A2uiClientEvent {
    Action(A2uiActionEvent),
    Error(A2uiErrorEvent),
}

/// Structured validation error following A2UI's prompt-generate-validate loop.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, thiserror::Error)]
#[error("[{code}] {message}")]
pub struct A2uiValidationError {
    pub code: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub path: Option<String>,
    pub message: String,
}

/// Materialized state of a single A2UI surface.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct A2uiSurfaceState {
    pub surface_id: String,
    pub catalog_id: String,
    #[serde(default)]
    pub send_data_model: bool,
    pub components: IndexMap<String, A2uiComponent>,
    pub data_model: Value,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub metadata: Option<Value>,
    #[serde(default)]
    pub deleted: bool,
}

/// Wire-ready snapshot of a materialized A2UI surface sent to desktop, web, iOS, and Android renderers.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct A2uiSurfaceSnapshot {
    pub version: String,
    pub surface_id: String,
    pub catalog_id: String,
    #[serde(default)]
    pub send_data_model: bool,
    pub root: String,
    pub components: Vec<A2uiComponent>,
    pub data_model: Value,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    #[serde(default)]
    pub deleted: bool,
}

impl A2uiSurfaceState {
    pub fn to_snapshot(&self, title: Option<String>) -> A2uiSurfaceSnapshot {
        A2uiSurfaceSnapshot {
            version: A2UI_PROTOCOL_VERSION.to_string(),
            surface_id: self.surface_id.clone(),
            catalog_id: self.catalog_id.clone(),
            send_data_model: self.send_data_model,
            root: "root".to_string(),
            components: self.components.values().cloned().collect(),
            data_model: self.data_model.clone(),
            title,
            deleted: self.deleted,
        }
    }
}

/// Session-scoped registry tracking all live A2UI surfaces.
#[derive(Default)]
pub struct A2uiSurfaceRegistry {
    surfaces: DashMap<String, A2uiSurfaceState>,
}

impl A2uiSurfaceRegistry {
    pub fn new() -> Self {
        Self::default()
    }

    /// Apply and validate a batch of A2UI messages, returning the affected surface snapshots.
    pub fn apply_messages(
        &self,
        messages: &[A2uiMessage],
        title: Option<String>,
    ) -> Result<Vec<A2uiSurfaceSnapshot>, A2uiValidationError> {
        let mut touched_ids = Vec::new();
        for message in messages {
            validate_message(message)?;
            let sid = message.surface_id().to_string();
            match message {
                A2uiMessage::CreateSurface(payload) => {
                    if let Some(existing) = self.surfaces.get(&sid)
                        && !existing.deleted
                    {
                        // Allow recreating or replacing cleanly if re-emitted with same id;
                        // replace state cleanly so progressive re-renders work smoothly.
                    }
                    let mut components = IndexMap::new();
                    for comp in &payload.components {
                        components.insert(comp.id.clone(), comp.clone());
                    }
                    let state = A2uiSurfaceState {
                        surface_id: sid.clone(),
                        catalog_id: payload
                            .catalog_id
                            .clone()
                            .unwrap_or_else(|| A2UI_BASIC_CATALOG_ID.to_string()),
                        send_data_model: payload.send_data_model.unwrap_or(true),
                        components,
                        data_model: payload
                            .data_model
                            .clone()
                            .unwrap_or_else(|| Value::Object(Map::new())),
                        metadata: payload.metadata.clone(),
                        deleted: false,
                    };
                    self.surfaces.insert(sid.clone(), state);
                }
                A2uiMessage::UpdateComponents(payload) => {
                    let mut entry =
                        self.surfaces
                            .entry(sid.clone())
                            .or_insert_with(|| A2uiSurfaceState {
                                surface_id: sid.clone(),
                                catalog_id: A2UI_BASIC_CATALOG_ID.to_string(),
                                send_data_model: true,
                                components: IndexMap::new(),
                                data_model: Value::Object(Map::new()),
                                metadata: None,
                                deleted: false,
                            });
                    entry.deleted = false;
                    for comp in &payload.components {
                        entry.components.insert(comp.id.clone(), comp.clone());
                    }
                }
                A2uiMessage::UpdateDataModel(payload) => {
                    let mut entry =
                        self.surfaces
                            .entry(sid.clone())
                            .or_insert_with(|| A2uiSurfaceState {
                                surface_id: sid.clone(),
                                catalog_id: A2UI_BASIC_CATALOG_ID.to_string(),
                                send_data_model: true,
                                components: IndexMap::new(),
                                data_model: Value::Object(Map::new()),
                                metadata: None,
                                deleted: false,
                            });
                    let path = payload.path.as_deref().unwrap_or("/");
                    apply_json_pointer_update(&mut entry.data_model, path, payload.value.clone());
                }
                A2uiMessage::DeleteSurface(_) => {
                    if let Some(mut existing) = self.surfaces.get_mut(&sid) {
                        existing.deleted = true;
                        existing.components.clear();
                    } else {
                        self.surfaces.insert(
                            sid.clone(),
                            A2uiSurfaceState {
                                surface_id: sid.clone(),
                                catalog_id: A2UI_BASIC_CATALOG_ID.to_string(),
                                send_data_model: false,
                                components: IndexMap::new(),
                                data_model: Value::Object(Map::new()),
                                metadata: None,
                                deleted: true,
                            },
                        );
                    }
                }
            }
            if !touched_ids.contains(&sid) {
                touched_ids.push(sid);
            }
        }

        let mut snapshots = Vec::new();
        for sid in touched_ids {
            if let Some(state) = self.surfaces.get(&sid) {
                if !state.deleted
                    && !state.components.is_empty()
                    && !state.components.contains_key("root")
                {
                    return Err(A2uiValidationError {
                        code: "MISSING_ROOT".to_string(),
                        path: Some(format!("/{sid}/components")),
                        message: format!(
                            "Surface '{sid}' defines components but has no component with id \"root\""
                        ),
                    });
                }
                snapshots.push(state.to_snapshot(title.clone()));
            }
        }
        Ok(snapshots)
    }

    /// Update a surface's data model from a client action's attached data model snapshot.
    pub fn sync_client_data_model(&self, surface_id: &str, data_model: Value) {
        if let Some(mut entry) = self.surfaces.get_mut(surface_id) {
            entry.data_model = data_model;
        }
    }

    pub fn get(&self, surface_id: &str) -> Option<A2uiSurfaceState> {
        self.surfaces.get(surface_id).map(|e| e.clone())
    }

    pub fn list(&self) -> Vec<A2uiSurfaceState> {
        self.surfaces
            .iter()
            .filter(|e| !e.deleted)
            .map(|e| e.clone())
            .collect()
    }
}

/// Validate a single A2UI message against A2UI v1.0 structural and security rules.
pub fn validate_message(message: &A2uiMessage) -> Result<(), A2uiValidationError> {
    if message.surface_id().trim().is_empty() {
        return Err(A2uiValidationError {
            code: "INVALID_SURFACE_ID".to_string(),
            path: Some("/surfaceId".to_string()),
            message: "surfaceId must not be empty".to_string(),
        });
    }

    let components = match message {
        A2uiMessage::CreateSurface(p) => &p.components,
        A2uiMessage::UpdateComponents(p) => &p.components,
        A2uiMessage::UpdateDataModel(_) | A2uiMessage::DeleteSurface(_) => return Ok(()),
    };

    for (idx, comp) in components.iter().enumerate() {
        if comp.id.trim().is_empty() {
            return Err(A2uiValidationError {
                code: "INVALID_COMPONENT_ID".to_string(),
                path: Some(format!("/components/{idx}/id")),
                message: "Component id must not be empty".to_string(),
            });
        }
        if comp.component == "Surface" {
            return Err(A2uiValidationError {
                code: "RESERVED_COMPONENT".to_string(),
                path: Some(format!("/components/{idx}/component")),
                message: "Component type 'Surface' is reserved by the A2UI protocol".to_string(),
            });
        }
        // Check media URL safety: prohibit javascript:, vbscript:, data:text/html
        for url_key in ["url", "src"] {
            if let Some(Value::String(raw_url)) = comp.props.get(url_key) {
                let lower = raw_url.trim().to_ascii_lowercase();
                if lower.starts_with("javascript:")
                    || lower.starts_with("vbscript:")
                    || lower.starts_with("data:text/html")
                {
                    return Err(A2uiValidationError {
                        code: "UNSAFE_URL".to_string(),
                        path: Some(format!("/components/{idx}/{url_key}")),
                        message: format!("Disallowed URL scheme in component '{}'", comp.id),
                    });
                }
            }
        }
    }

    Ok(())
}

/// Resolve an RFC 6901 JSON Pointer against a JSON value.
pub fn resolve_json_pointer<'a>(root: &'a Value, pointer: &str) -> Option<&'a Value> {
    if pointer.is_empty() || pointer == "/" {
        return Some(root);
    }
    let trimmed = pointer.strip_prefix('/').unwrap_or(pointer);
    let mut current = root;
    for raw_seg in trimmed.split('/') {
        let seg = raw_seg.replace("~1", "/").replace("~0", "~");
        match current {
            Value::Object(map) => current = map.get(&seg)?,
            Value::Array(arr) => {
                let idx: usize = seg.parse().ok()?;
                current = arr.get(idx)?;
            }
            _ => return None,
        }
    }
    Some(current)
}

/// Apply an A2UI `updateDataModel` patch at an RFC 6901 JSON Pointer path.
/// If `path` is empty or `"/"`, replaces the root data model. Setting `value` to `null` deletes the key.
pub fn apply_json_pointer_update(root: &mut Value, path: &str, value: Value) {
    if path.is_empty() || path == "/" {
        *root = value;
        return;
    }
    if !root.is_object() {
        *root = Value::Object(Map::new());
    }
    let trimmed = path.strip_prefix('/').unwrap_or(path);
    let segments: Vec<String> = trimmed
        .split('/')
        .map(|s| s.replace("~1", "/").replace("~0", "~"))
        .collect();
    if segments.is_empty() {
        *root = value;
        return;
    }

    let mut current = root;
    for seg in &segments[..segments.len() - 1] {
        if !current.is_object() {
            *current = Value::Object(Map::new());
        }
        let map = current.as_object_mut().expect("ensured object");
        current = map
            .entry(seg.clone())
            .or_insert_with(|| Value::Object(Map::new()));
    }

    if !current.is_object() {
        *current = Value::Object(Map::new());
    }
    let map = current.as_object_mut().expect("ensured object");
    let leaf = &segments[segments.len() - 1];
    if value.is_null() {
        map.remove(leaf);
    } else {
        map.insert(leaf.clone(), value);
    }
}

/// Build the A2A `AgentExtension` declaration advertising A2UI v1.0 Basic Catalog support.
pub fn a2ui_agent_extension() -> AgentExtension {
    let mut params = BTreeMap::new();
    params.insert(
        "supportedCatalogIds".to_string(),
        json!([A2UI_BASIC_CATALOG_ID]),
    );
    AgentExtension {
        uri: A2UI_A2A_EXTENSION_URI.to_string(),
        description: Some(
            "Supports rendering declarative A2UI v1.0 interactive user interfaces.".to_string(),
        ),
        required: false,
        params: Some(params),
    }
}

/// Build the `a2uiRendererCapabilities` metadata object attached to outbound A2A messages.
pub fn a2ui_renderer_capabilities() -> Value {
    json!({
        "v1.0": {
            "supportedCatalogIds": [A2UI_BASIC_CATALOG_ID]
        }
    })
}

/// Encode a list of A2UI messages into an A2A `DataPart` with `mimeType = "application/a2ui+json"`.
pub fn encode_a2ui_data_part(messages: &[A2uiMessage]) -> Part {
    let wire_list: Vec<Value> = messages.iter().map(A2uiMessage::to_wire_value).collect();
    Part::data_with_mime(Value::Array(wire_list), A2UI_MIME_TYPE)
}

/// Extract A2UI messages from an A2A [`Part`] if its metadata advertises `application/a2ui+json`
/// (or legacy `application/json+a2ui`).
pub fn decode_a2ui_data_part(part: &Part) -> Option<Result<Vec<A2uiMessage>, A2uiValidationError>> {
    let Part::Data { data, metadata } = part else {
        return None;
    };
    let mime = metadata.get("mimeType").and_then(Value::as_str)?;
    if mime != A2UI_MIME_TYPE && mime != A2UI_LEGACY_MIME_TYPE {
        return None;
    }
    match data {
        Value::Array(items) => Some(items.iter().map(A2uiMessage::from_wire_value).collect()),
        Value::Object(_) => Some(A2uiMessage::from_wire_value(data).map(|m| vec![m])),
        _ => Some(Err(A2uiValidationError {
            code: "INVALID_PAYLOAD".to_string(),
            path: None,
            message: "A2UI DataPart must contain a JSON object or array of message envelopes"
                .to_string(),
        })),
    }
}

/// Concise Basic Catalog guide included in the `render_a2ui` tool description for the LLM.
pub const A2UI_TOOL_PROMPT_SPEC: &str = r#"Render or update an interactive UI surface using Google's A2UI v1.0 protocol for Crok Desktop, WebUI, iOS, and Android clients.

Envelope messages (pass one or more in `messages`):
1. `{"version":"1.0","createSurface":{"surfaceId":"<id>","catalogId":"https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json","sendDataModel":true,"components":[...],"dataModel":{...}}}`
2. `{"version":"1.0","updateComponents":{"surfaceId":"<id>","components":[...]}}`
3. `{"version":"1.0","updateDataModel":{"surfaceId":"<id>","path":"/key","value":...}}`
4. `{"version":"1.0","deleteSurface":{"surfaceId":"<id>"}}`

Component Model (adjacency list — MUST include a component with `"id": "root"`):
- Layout: `Column` (`children: [id,...]`, `align`, `justify`), `Row` (`children`, `align`, `justify`), `List` (`children` or `children: {"componentId":"tpl","path":"/items"}`), `Card` (`child`), `Tabs` (`tabs: [{"title":"...","child":"id"}]`), `Divider` (`axis`), `Modal` (`trigger`, `content`).
- Display: `Text` (`text`, `variant`: `h1`|`h2`|`h3`|`body`|`caption`), `Image` (`url`, `alt`, `fit`), `Icon` (`name`), `Video` (`url`), `AudioPlayer` (`url`, `description`).
- Interactive:
  - `Button` (`child` or `label`, `variant`: `primary`|`secondary`|`borderless`, `action: {"event":{"name":"submit","context":{...}}}`)
  - `TextField` (`label`, `value: {"@path":"/field"}`, `variant`: `shortText`|`longText`|`number`|`obscured`, `placeholder`)
  - `CheckBox` (`label`, `value: {"@path":"/flag"}`)
  - `ChoicePicker` (`label`, `variant`: `mutuallyExclusive`|`multipleSelection`, `displayStyle`: `chips`|`checkbox`, `options: [{"label":"...","value":"..."}]`, `value: {"@path":"/choice"}`)
  - `Slider` (`label`, `min`, `max`, `step`, `value: {"@path":"/num"}`)
  - `DateTimeInput` (`label`, `enableDate`, `enableTime`, `value: {"@path":"/date"}`)

Data Binding: Bind any dynamic property with `{"@path": "/json/pointer"}`. When the user clicks a Button, the client resolves `@path` references in `action.event.context` and sends the action + current `dataModel` back to you."#;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a2ui_surface_lifecycle_and_json_pointer() {
        let registry = A2uiSurfaceRegistry::new();
        let create = A2uiMessage::from_wire_value(&json!({
            "version": "1.0",
            "createSurface": {
                "surfaceId": "deploy_form",
                "components": [
                    { "id": "root", "component": "Column", "children": ["title", "env"] },
                    { "id": "title", "component": "Text", "text": "Deploy", "variant": "h2" },
                    { "id": "env", "component": "TextField", "label": "Environment", "value": { "@path": "/deploy/env" } }
                ],
                "dataModel": { "deploy": { "env": "staging" } }
            }
        }))
        .expect("parse createSurface");

        let update = A2uiMessage::from_wire_value(&json!({
            "version": "1.0",
            "updateDataModel": {
                "surfaceId": "deploy_form",
                "path": "/deploy/env",
                "value": "production"
            }
        }))
        .expect("parse updateDataModel");

        let snaps = registry
            .apply_messages(&[create, update], Some("Deploy".to_string()))
            .expect("apply messages");
        assert_eq!(snaps.len(), 1);
        assert_eq!(
            resolve_json_pointer(&snaps[0].data_model, "/deploy/env"),
            Some(&json!("production"))
        );

        let delete = A2uiMessage::from_wire_value(&json!({
            "version": "1.0",
            "deleteSurface": { "surfaceId": "deploy_form" }
        }))
        .expect("parse deleteSurface");
        let deleted = registry
            .apply_messages(&[delete], None)
            .expect("delete surface");
        assert!(deleted[0].deleted);
    }

    #[test]
    fn a2ui_rejects_unsafe_urls_and_missing_root() {
        let unsafe_msg = A2uiMessage::from_wire_value(&json!({
            "version": "1.0",
            "createSurface": {
                "surfaceId": "bad",
                "components": [
                    { "id": "root", "component": "Image", "url": "javascript:alert(1)" }
                ]
            }
        }))
        .unwrap();
        let err = validate_message(&unsafe_msg).unwrap_err();
        assert_eq!(err.code, "UNSAFE_URL");

        let registry = A2uiSurfaceRegistry::new();
        let missing_root = A2uiMessage::from_wire_value(&json!({
            "version": "1.0",
            "createSurface": {
                "surfaceId": "no_root",
                "components": [
                    { "id": "header", "component": "Text", "text": "Hi" }
                ]
            }
        }))
        .unwrap();
        let err = registry.apply_messages(&[missing_root], None).unwrap_err();
        assert_eq!(err.code, "MISSING_ROOT");
    }

    #[test]
    fn a2ui_a2a_data_part_round_trip() {
        let msg = A2uiMessage::from_wire_value(&json!({
            "version": "1.0",
            "createSurface": {
                "surfaceId": "card_1",
                "components": [{ "id": "root", "component": "Text", "text": "Hello" }]
            }
        }))
        .unwrap();
        let part = encode_a2ui_data_part(&[msg.clone()]);
        let decoded = decode_a2ui_data_part(&part)
            .expect("recognized mime")
            .expect("valid messages");
        assert_eq!(decoded, vec![msg]);
    }
}
