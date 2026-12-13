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
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub root: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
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

/// Normalize A2UI v0.8/v0.9 property values (e.g. `{"literalString": "Hi"}`,
/// `{"explicitList": [...]}`, `{"template": {"componentId": ..., "dataBinding": ...}}`)
/// into canonical v1.0 shapes while preserving `{"@path": ...}` / `{"path": ...}` bindings.
fn normalize_a2ui_prop_value(val: &Value) -> Value {
    match val {
        Value::Array(items) => Value::Array(items.iter().map(normalize_a2ui_prop_value).collect()),
        Value::Object(map) => {
            if map.len() == 1 {
                if let Some(s) = map.get("literalString") {
                    return s.clone();
                }
                if let Some(n) = map.get("literalNumber") {
                    return n.clone();
                }
                if let Some(b) = map.get("literalBoolean") {
                    return b.clone();
                }
                if let Some(a) = map.get("literalArray") {
                    return normalize_a2ui_prop_value(a);
                }
                if let Some(list @ Value::Array(_)) = map.get("explicitList") {
                    return normalize_a2ui_prop_value(list);
                }
                if let Some(Value::Object(tpl)) = map.get("template") {
                    let mut out = Map::new();
                    if let Some(cid) = tpl.get("componentId") {
                        out.insert("componentId".to_string(), cid.clone());
                    }
                    if let Some(path) = tpl.get("path").or_else(|| tpl.get("dataBinding")) {
                        out.insert("path".to_string(), path.clone());
                    }
                    return Value::Object(out);
                }
            }
            // v0.8 literal + path combo (`{"literalString": "x", "path": "/y"}`): prefer binding path
            if let Some(path @ Value::String(_)) = map.get("path")
                && (map.contains_key("literalString")
                    || map.contains_key("literalNumber")
                    || map.contains_key("literalBoolean")
                    || map.contains_key("literalArray"))
            {
                let mut out = Map::new();
                out.insert("@path".to_string(), path.clone());
                return Value::Object(out);
            }
            let mut out = Map::with_capacity(map.len());
            for (k, v) in map {
                out.insert(k.clone(), normalize_a2ui_prop_value(v));
            }
            Value::Object(out)
        }
        other => other.clone(),
    }
}

/// Normalize a single raw component JSON object across v1.0, v0.9, and v0.8 (wrapped `component: {"Text": {...}}`).
fn normalize_a2ui_component(raw: &Value) -> Result<A2uiComponent, A2uiValidationError> {
    let obj = raw.as_object().ok_or_else(|| A2uiValidationError {
        code: "VALIDATION_FAILED".to_string(),
        path: None,
        message: "Component entry must be a JSON object".to_string(),
    })?;
    let id = obj
        .get("id")
        .and_then(Value::as_str)
        .ok_or_else(|| A2uiValidationError {
            code: "VALIDATION_FAILED".to_string(),
            path: None,
            message: "Component missing string 'id'".to_string(),
        })?
        .to_string();

    let (component_name, merged_props): (String, Map<String, Value>) = match obj.get("component") {
        Some(Value::String(name)) => {
            let mut props = obj.clone();
            props.remove("id");
            props.remove("component");
            (name.clone(), props)
        }
        Some(Value::Object(wrapped)) if wrapped.len() == 1 => {
            let (name, inner) = wrapped.iter().next().expect("len 1");
            let mut props = inner.as_object().cloned().unwrap_or_default();
            for (k, v) in obj {
                if k != "id" && k != "component" && !props.contains_key(k) {
                    props.insert(k.clone(), v.clone());
                }
            }
            (name.clone(), props)
        }
        _ => {
            return Err(A2uiValidationError {
                code: "VALIDATION_FAILED".to_string(),
                path: None,
                message: format!("Component '{id}' missing valid 'component' type"),
            });
        }
    };

    let mut normalized = Map::new();
    normalized.insert("id".to_string(), Value::String(id));
    normalized.insert("component".to_string(), Value::String(component_name));
    let has_variant = merged_props.contains_key("variant");
    for (k, v) in &merged_props {
        let target_key = if k == "usageHint" && !has_variant {
            "variant"
        } else {
            k.as_str()
        };
        let norm_val = if matches!(
            target_key,
            "@catalogId" | "@accessibility" | "@checks" | "@metadata"
        ) {
            v.clone()
        } else {
            normalize_a2ui_prop_value(v)
        };
        normalized.insert(target_key.to_string(), norm_val);
    }

    serde_json::from_value(Value::Object(normalized)).map_err(|e| A2uiValidationError {
        code: "VALIDATION_FAILED".to_string(),
        path: None,
        message: format!("Invalid component payload: {e}"),
    })
}

/// Convert A2UI v0.8 `dataModelUpdate.contents` (`[{"key": ..., "valueString"|"valueNumber"|"valueBoolean"|"valueMap": ...}]`)
/// into a standard JSON object.
fn normalize_v08_data_contents(contents: &[Value]) -> Value {
    let mut map = Map::new();
    for entry in contents {
        let Some(obj) = entry.as_object() else {
            continue;
        };
        let Some(key) = obj.get("key").and_then(Value::as_str) else {
            continue;
        };
        let val = if let Some(v) = obj.get("valueString") {
            v.clone()
        } else if let Some(v) = obj.get("valueNumber") {
            v.clone()
        } else if let Some(v) = obj.get("valueBoolean") {
            v.clone()
        } else if let Some(Value::Array(nested)) = obj.get("valueMap") {
            normalize_v08_data_contents(nested)
        } else if let Some(v) = obj.get("value") {
            normalize_a2ui_prop_value(v)
        } else {
            Value::Null
        };
        map.insert(key.to_string(), val);
    }
    Value::Object(map)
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
            let p_obj = payload.as_object().ok_or_else(|| A2uiValidationError {
                code: "VALIDATION_FAILED".to_string(),
                path: Some("/createSurface".to_string()),
                message: "createSurface payload must be a JSON object".to_string(),
            })?;
            let surface_id = p_obj
                .get("surfaceId")
                .and_then(Value::as_str)
                .ok_or_else(|| A2uiValidationError {
                    code: "VALIDATION_FAILED".to_string(),
                    path: Some("/createSurface/surfaceId".to_string()),
                    message: "Invalid createSurface payload: missing field `surfaceId`".to_string(),
                })?
                .to_string();
            let catalog_id = p_obj
                .get("catalogId")
                .and_then(Value::as_str)
                .map(str::to_owned)
                .or_else(|| Some(A2UI_BASIC_CATALOG_ID.to_string()));
            let send_data_model = p_obj.get("sendDataModel").and_then(Value::as_bool);
            let root = p_obj
                .get("root")
                .or_else(|| p_obj.get("rootId"))
                .and_then(Value::as_str)
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_owned);
            let title = p_obj
                .get("title")
                .and_then(Value::as_str)
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_owned);
            let mut components = Vec::new();
            if let Some(raw_comps) = p_obj.get("components") {
                let arr = raw_comps.as_array().ok_or_else(|| A2uiValidationError {
                    code: "VALIDATION_FAILED".to_string(),
                    path: Some("/createSurface/components".to_string()),
                    message: "components must be a JSON array".to_string(),
                })?;
                for raw_c in arr {
                    components.push(normalize_a2ui_component(raw_c)?);
                }
            }
            let data_model = p_obj.get("dataModel").cloned();
            let metadata = p_obj.get("metadata").cloned();
            return Ok(Self::CreateSurface(CreateSurfacePayload {
                surface_id,
                catalog_id,
                send_data_model,
                root,
                title,
                components,
                data_model,
                metadata,
            }));
        }

        if let Some(payload) = obj
            .get("updateComponents")
            .or_else(|| obj.get("surfaceUpdate"))
        {
            let p_obj = payload.as_object().ok_or_else(|| A2uiValidationError {
                code: "VALIDATION_FAILED".to_string(),
                path: Some("/updateComponents".to_string()),
                message: "updateComponents payload must be a JSON object".to_string(),
            })?;
            let surface_id = p_obj
                .get("surfaceId")
                .and_then(Value::as_str)
                .ok_or_else(|| A2uiValidationError {
                    code: "VALIDATION_FAILED".to_string(),
                    path: Some("/updateComponents/surfaceId".to_string()),
                    message: "Invalid updateComponents payload: missing field `surfaceId`"
                        .to_string(),
                })?
                .to_string();
            let raw_comps = p_obj
                .get("components")
                .and_then(Value::as_array)
                .ok_or_else(|| A2uiValidationError {
                    code: "VALIDATION_FAILED".to_string(),
                    path: Some("/updateComponents/components".to_string()),
                    message: "Invalid updateComponents payload: missing array `components`"
                        .to_string(),
                })?;
            let mut components = Vec::with_capacity(raw_comps.len());
            for raw_c in raw_comps {
                components.push(normalize_a2ui_component(raw_c)?);
            }
            return Ok(Self::UpdateComponents(UpdateComponentsPayload {
                surface_id,
                components,
            }));
        }

        if let Some(payload) = obj
            .get("updateDataModel")
            .or_else(|| obj.get("dataModelUpdate"))
        {
            let p_obj = payload.as_object().ok_or_else(|| A2uiValidationError {
                code: "VALIDATION_FAILED".to_string(),
                path: Some("/updateDataModel".to_string()),
                message: "updateDataModel payload must be a JSON object".to_string(),
            })?;
            let surface_id = p_obj
                .get("surfaceId")
                .and_then(Value::as_str)
                .ok_or_else(|| A2uiValidationError {
                    code: "VALIDATION_FAILED".to_string(),
                    path: Some("/updateDataModel/surfaceId".to_string()),
                    message: "Invalid updateDataModel payload: missing field `surfaceId`"
                        .to_string(),
                })?
                .to_string();
            let path = p_obj.get("path").and_then(Value::as_str).map(str::to_owned);
            let value = if let Some(v) = p_obj.get("value") {
                v.clone()
            } else if let Some(Value::Array(contents)) = p_obj.get("contents") {
                normalize_v08_data_contents(contents)
            } else {
                Value::Null
            };
            return Ok(Self::UpdateDataModel(UpdateDataModelPayload {
                surface_id,
                path,
                value,
            }));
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

fn default_root_id() -> String {
    "root".to_string()
}

/// Materialized state of a single A2UI surface.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct A2uiSurfaceState {
    pub surface_id: String,
    pub catalog_id: String,
    #[serde(default)]
    pub send_data_model: bool,
    #[serde(default = "default_root_id")]
    pub root: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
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
            root: self.root.clone(),
            components: self.components.values().cloned().collect(),
            data_model: self.data_model.clone(),
            title: title.or_else(|| self.title.clone()),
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
                    let prev = self.surfaces.get(&sid).map(|e| e.clone());
                    let preserve_existing = prev.as_ref().is_some_and(|e| !e.deleted);
                    let mut components = if payload.components.is_empty() && preserve_existing {
                        prev.as_ref()
                            .map(|e| e.components.clone())
                            .unwrap_or_default()
                    } else {
                        IndexMap::new()
                    };
                    for comp in &payload.components {
                        components.insert(comp.id.clone(), comp.clone());
                    }
                    let data_model = match &payload.data_model {
                        Some(dm) => dm.clone(),
                        None if preserve_existing => prev
                            .as_ref()
                            .map(|e| e.data_model.clone())
                            .unwrap_or_else(|| Value::Object(Map::new())),
                        None => Value::Object(Map::new()),
                    };
                    let root = payload
                        .root
                        .clone()
                        .or_else(|| {
                            if preserve_existing {
                                prev.as_ref().map(|e| e.root.clone())
                            } else {
                                None
                            }
                        })
                        .unwrap_or_else(default_root_id);
                    let resolved_title =
                        title.clone().or_else(|| payload.title.clone()).or_else(|| {
                            if preserve_existing {
                                prev.as_ref().and_then(|e| e.title.clone())
                            } else {
                                None
                            }
                        });
                    let state = A2uiSurfaceState {
                        surface_id: sid.clone(),
                        catalog_id: payload
                            .catalog_id
                            .clone()
                            .unwrap_or_else(|| A2UI_BASIC_CATALOG_ID.to_string()),
                        send_data_model: payload.send_data_model.unwrap_or(true),
                        root,
                        title: resolved_title,
                        components,
                        data_model,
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
                                root: default_root_id(),
                                title: title.clone(),
                                components: IndexMap::new(),
                                data_model: Value::Object(Map::new()),
                                metadata: None,
                                deleted: false,
                            });
                    entry.deleted = false;
                    if let Some(ref t) = title {
                        entry.title = Some(t.clone());
                    }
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
                                root: default_root_id(),
                                title: title.clone(),
                                components: IndexMap::new(),
                                data_model: Value::Object(Map::new()),
                                metadata: None,
                                deleted: false,
                            });
                    if let Some(ref t) = title {
                        entry.title = Some(t.clone());
                    }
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
                                root: default_root_id(),
                                title: title.clone(),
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
                    && !state.components.contains_key(&state.root)
                {
                    return Err(A2uiValidationError {
                        code: "MISSING_ROOT".to_string(),
                        path: Some(format!("/{sid}/components")),
                        message: format!(
                            "Surface '{sid}' defines components but has no component with id \"{}\"",
                            state.root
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
                // As browsers do: drop tabs and newlines anywhere, and leading/trailing controls.
                let lower = raw_url
                    .chars()
                    .filter(|c| !matches!(c, '\t' | '\n' | '\r'))
                    .collect::<String>()
                    .trim_matches(|c: char| c <= ' ')
                    .to_ascii_lowercase();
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
/// Inside an array, a numeric segment addresses that element and `-` appends.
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
        let slot = match &*current {
            Value::Array(arr) => array_slot(seg, arr.len()),
            _ => None,
        };
        current = match (slot, current) {
            (Some(idx), Value::Array(arr)) => {
                if idx == arr.len() {
                    arr.push(Value::Object(Map::new()));
                }
                arr.get_mut(idx).expect("index within bounds")
            }
            (_, current) => {
                if !current.is_object() {
                    *current = Value::Object(Map::new());
                }
                let map = current.as_object_mut().expect("ensured object");
                map.entry(seg.clone())
                    .or_insert_with(|| Value::Object(Map::new()))
            }
        };
    }

    if let Value::Array(arr) = current
        && let Some(idx) = array_slot(&segments[segments.len() - 1], arr.len())
    {
        if idx == arr.len() {
            if !value.is_null() {
                arr.push(value);
            }
        } else if value.is_null() {
            arr.remove(idx);
        } else if let Some(slot) = arr.get_mut(idx) {
            *slot = value;
        }
        return;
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

/// The array index an RFC 6901 segment names in an array of `len` items: `-` (or `len`) is the
/// slot past the end. `None` for a segment that is not an index or lies beyond that slot.
fn array_slot(seg: &str, len: usize) -> Option<usize> {
    if seg == "-" {
        return Some(len);
    }
    if seg.is_empty()
        || !seg.bytes().all(|b| b.is_ascii_digit())
        || (seg.len() > 1 && seg.starts_with('0'))
    {
        return None;
    }
    seg.parse::<usize>().ok().filter(|idx| *idx <= len)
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
pub const A2UI_TOOL_PROMPT_SPEC: &str = r#"Render or update an interactive UI card inline in the conversation using Google's A2UI v1.0 protocol (works natively across Crok Desktop, WebUI, iOS, and Android with zero user setup).

Envelope messages (pass one or more objects in `messages`):
1. `{"version":"1.0","createSurface":{"surfaceId":"<id>","catalogId":"https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json","sendDataModel":true,"components":[...],"dataModel":{...}}}`
2. `{"version":"1.0","updateComponents":{"surfaceId":"<id>","components":[...]}}`
3. `{"version":"1.0","updateDataModel":{"surfaceId":"<id>","path":"/key","value":...}}`
4. `{"version":"1.0","deleteSurface":{"surfaceId":"<id>"}}`

Component Model (flat adjacency list — MUST include a component with `"id": "root"`, or specify `"root": "<id>"`):
- Layout: `Column` (`children: [id,...]`, `align`, `justify`), `Row` (`children`, `align`, `justify`), `List` (`children` or `children: {"componentId":"tpl","path":"/items"}`, `direction`: `vertical`|`horizontal`), `Card` (`child`), `Tabs` (`tabs: [{"title":"...","child":"id"}]`), `Divider` (`axis`: `horizontal`|`vertical`), `Modal` (`trigger`, `content`).
- Display: `Text` (`text`, `variant`: `h1`|`h2`|`h3`|`body`|`caption`), `Image` (`url`, `alt`, `fit`), `Icon` (`name`), `Video` (`url`), `AudioPlayer` (`url`, `description`).
- Interactive:
  - `Button` (`child` or `label`, `variant`: `primary`|`secondary`|`borderless`, `action: {"event":{"name":"submit","context":{...}}}` or `{"functionCall":{"call":"openUrl","args":{"url":"https://..."}}}`)
  - `TextField` (`label`, `value: {"@path":"/field"}`, `variant`: `shortText`|`longText`|`number`|`obscured`, `placeholder`)
  - `CheckBox` (`label`, `value: {"@path":"/flag"}`)
  - `ChoicePicker` (`label`, `variant`: `mutuallyExclusive`|`multipleSelection`, `displayStyle`: `chips`|`checkbox`, `options: [{"label":"...","value":"..."}]`, `value: {"@path":"/choice"}`)
  - `Slider` (`label`, `min`, `max`, `step`, `value: {"@path":"/num"}`)
  - `DateTimeInput` (`label`, `enableDate`, `enableTime`, `value: {"@path":"/date"}`)

Example (`render_a2ui` arguments):
```json
{
  "title": "Deploy Config",
  "messages": [{
    "version": "1.0",
    "createSurface": {
      "surfaceId": "deploy_card",
      "sendDataModel": true,
      "components": [
        {"id": "root", "component": "Column", "children": ["heading", "env", "submit"]},
        {"id": "heading", "component": "Text", "text": "Deploy Release", "variant": "h2"},
        {"id": "env", "component": "ChoicePicker", "label": "Environment", "variant": "mutuallyExclusive", "options": [{"label": "Staging", "value": "staging"}, {"label": "Production", "value": "prod"}], "value": {"@path": "/env"}},
        {"id": "submit", "component": "Button", "label": "Deploy", "variant": "primary", "action": {"event": {"name": "deploy", "context": {"env": {"@path": "/env"}}}}}
      ],
      "dataModel": {"env": "staging"}
    }
  }]
}
```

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

    #[test]
    fn a2ui_v08_streaming_order_wrapped_components_and_custom_root() {
        let registry = A2uiSurfaceRegistry::new();
        let msgs: Vec<A2uiMessage> = [
            json!({
                "surfaceUpdate": {
                    "surfaceId": "weather_v08",
                    "components": [
                        {
                            "id": "main_col",
                            "component": {
                                "Column": {
                                    "children": { "explicitList": ["hdr", "list_items"] }
                                }
                            }
                        },
                        {
                            "id": "hdr",
                            "component": {
                                "Text": {
                                    "text": { "literalString": "San Francisco" },
                                    "usageHint": "h2"
                                }
                            }
                        },
                        {
                            "id": "list_items",
                            "component": {
                                "List": {
                                    "children": {
                                        "template": {
                                            "componentId": "day_tpl",
                                            "dataBinding": "/forecast"
                                        }
                                    }
                                }
                            }
                        },
                        {
                            "id": "day_tpl",
                            "component": {
                                "Text": {
                                    "text": { "literalString": "fallback", "path": "label" }
                                }
                            }
                        }
                    ]
                }
            }),
            json!({
                "dataModelUpdate": {
                    "surfaceId": "weather_v08",
                    "path": "/",
                    "contents": [
                        { "key": "city", "valueString": "SF" },
                        { "key": "temp", "valueNumber": 68 },
                        { "key": "sunny", "valueBoolean": true },
                        {
                            "key": "meta",
                            "valueMap": [
                                { "key": "unit", "valueString": "F" }
                            ]
                        }
                    ]
                }
            }),
            json!({
                "beginRendering": {
                    "surfaceId": "weather_v08",
                    "root": "main_col",
                    "title": "SF Weather"
                }
            }),
        ]
        .iter()
        .map(|v| A2uiMessage::from_wire_value(v).expect("parse v0.8 envelope"))
        .collect();

        let snaps = registry.apply_messages(&msgs, None).expect("apply v0.8");
        assert_eq!(snaps.len(), 1);
        let snap = &snaps[0];
        assert_eq!(snap.surface_id, "weather_v08");
        assert_eq!(snap.root, "main_col");
        assert_eq!(snap.title.as_deref(), Some("SF Weather"));
        assert_eq!(snap.components.len(), 4);

        let col = snap.components.iter().find(|c| c.id == "main_col").unwrap();
        assert_eq!(col.component, "Column");
        assert_eq!(
            col.props.get("children"),
            Some(&json!(["hdr", "list_items"]))
        );

        let hdr = snap.components.iter().find(|c| c.id == "hdr").unwrap();
        assert_eq!(hdr.props.get("text"), Some(&json!("San Francisco")));
        assert_eq!(hdr.props.get("variant"), Some(&json!("h2")));

        let list = snap
            .components
            .iter()
            .find(|c| c.id == "list_items")
            .unwrap();
        assert_eq!(
            list.props.get("children"),
            Some(&json!({ "componentId": "day_tpl", "path": "/forecast" }))
        );

        let tpl = snap.components.iter().find(|c| c.id == "day_tpl").unwrap();
        assert_eq!(tpl.props.get("text"), Some(&json!({ "@path": "label" })));

        assert_eq!(
            resolve_json_pointer(&snap.data_model, "/city"),
            Some(&json!("SF"))
        );
        assert_eq!(
            resolve_json_pointer(&snap.data_model, "/temp"),
            Some(&json!(68))
        );
        assert_eq!(
            resolve_json_pointer(&snap.data_model, "/sunny"),
            Some(&json!(true))
        );
        assert_eq!(
            resolve_json_pointer(&snap.data_model, "/meta/unit"),
            Some(&json!("F"))
        );
    }

    #[test]
    fn a2ui_preserves_title_and_synced_client_data_model_across_updates() {
        let registry = A2uiSurfaceRegistry::new();
        let create = A2uiMessage::from_wire_value(&json!({
            "version": "1.0",
            "createSurface": {
                "surfaceId": "form_1",
                "components": [
                    { "id": "root", "component": "Column", "children": ["status"] },
                    { "id": "status", "component": "Text", "text": { "@path": "/status" } }
                ],
                "dataModel": { "env": "staging", "status": "Idle" }
            }
        }))
        .unwrap();
        let snaps = registry
            .apply_messages(&[create], Some("Release Form".to_string()))
            .unwrap();
        assert_eq!(snaps[0].title.as_deref(), Some("Release Form"));

        // Client edits `/env` to `"prod"` and submits an action.
        registry.sync_client_data_model("form_1", json!({ "env": "prod", "status": "Idle" }));

        // Agent subsequently updates components without re-sending title or dataModel.
        let comp_update = A2uiMessage::from_wire_value(&json!({
            "version": "1.0",
            "updateComponents": {
                "surfaceId": "form_1",
                "components": [
                    { "id": "status", "component": "Text", "text": "Deploying to prod..." }
                ]
            }
        }))
        .unwrap();
        let snaps2 = registry.apply_messages(&[comp_update], None).unwrap();
        assert_eq!(snaps2[0].title.as_deref(), Some("Release Form"));
        assert_eq!(
            resolve_json_pointer(&snaps2[0].data_model, "/env"),
            Some(&json!("prod"))
        );
    }

    #[test]
    fn a2ui_validation_and_json_pointer_escaping_and_deletion() {
        let reserved = A2uiMessage::from_wire_value(&json!({
            "version": "1.0",
            "createSurface": {
                "surfaceId": "bad_reserved",
                "components": [{ "id": "root", "component": "Surface" }]
            }
        }))
        .unwrap();
        assert_eq!(
            validate_message(&reserved).unwrap_err().code,
            "RESERVED_COMPONENT"
        );

        let unknown = A2uiMessage::from_wire_value(&json!({ "version": "1.0", "nope": {} }));
        assert_eq!(unknown.unwrap_err().code, "UNKNOWN_MESSAGE_TYPE");

        let mut model = json!({});
        apply_json_pointer_update(&mut model, "/a~1b/c~0d", json!("escaped"));
        assert_eq!(
            resolve_json_pointer(&model, "/a~1b/c~0d"),
            Some(&json!("escaped"))
        );
        apply_json_pointer_update(&mut model, "/a~1b/c~0d", Value::Null);
        assert_eq!(resolve_json_pointer(&model, "/a~1b/c~0d"), None);
    }

    fn parse(v: Value) -> A2uiMessage {
        A2uiMessage::from_wire_value(&v).expect("valid A2UI envelope")
    }

    fn parse_err(v: Value) -> A2uiValidationError {
        A2uiMessage::from_wire_value(&v).expect_err("invalid A2UI envelope")
    }

    fn component(raw: Value) -> A2uiComponent {
        let A2uiMessage::UpdateComponents(p) = parse(json!({
            "updateComponents": {"surfaceId": "s", "components": [raw]}
        })) else {
            panic!("expected updateComponents");
        };
        p.components.into_iter().next().unwrap()
    }

    /// v1.0 `createSurface`: the catalog defaults to the Basic Catalog, `rootId` is accepted as
    /// `root`, blank root/title are dropped and titles trimmed, and the data model and metadata
    /// are carried through untouched.
    #[test]
    fn create_surface_fields_and_defaults() {
        let A2uiMessage::CreateSurface(p) = parse(json!({
            "version": "1.0",
            "createSurface": {
                "surfaceId": "s1",
                "sendDataModel": false,
                "rootId": "main",
                "title": "  Release  ",
                "components": [{"id": "main", "component": "Column", "children": []}],
                "dataModel": {"a": [1, 2]},
                "metadata": {"origin": "test"}
            }
        })) else {
            panic!("expected createSurface");
        };
        assert_eq!(p.surface_id, "s1");
        assert_eq!(p.catalog_id.as_deref(), Some(A2UI_BASIC_CATALOG_ID));
        assert_eq!(p.send_data_model, Some(false));
        assert_eq!(p.root.as_deref(), Some("main"));
        assert_eq!(p.title.as_deref(), Some("Release"));
        assert_eq!(p.data_model, Some(json!({"a": [1, 2]})));
        assert_eq!(p.metadata, Some(json!({"origin": "test"})));

        let A2uiMessage::CreateSurface(p) = parse(json!({
            "createSurface": {"surfaceId": "s2", "catalogId": "https://example.com/catalog.json",
                              "root": "  ", "title": ""}
        })) else {
            panic!("expected createSurface");
        };
        assert_eq!(
            p.catalog_id.as_deref(),
            Some("https://example.com/catalog.json")
        );
        assert!(p.root.is_none() && p.title.is_none());
        assert!(p.components.is_empty() && p.data_model.is_none());
        assert!(p.send_data_model.is_none());
    }

    /// Each malformed envelope fails with a structured error that points at the offending field.
    #[test]
    fn malformed_envelopes_report_code_and_path() {
        let cases = [
            (json!("text"), "INVALID_ENVELOPE", None),
            (json!([]), "INVALID_ENVELOPE", None),
            (json!({}), "UNKNOWN_MESSAGE_TYPE", None),
            (
                json!({"createSurface": 1}),
                "VALIDATION_FAILED",
                Some("/createSurface"),
            ),
            (
                json!({"createSurface": {}}),
                "VALIDATION_FAILED",
                Some("/createSurface/surfaceId"),
            ),
            (
                json!({"createSurface": {"surfaceId": 5}}),
                "VALIDATION_FAILED",
                Some("/createSurface/surfaceId"),
            ),
            (
                json!({"createSurface": {"surfaceId": "s", "components": {}}}),
                "VALIDATION_FAILED",
                Some("/createSurface/components"),
            ),
            (
                json!({"updateComponents": []}),
                "VALIDATION_FAILED",
                Some("/updateComponents"),
            ),
            (
                json!({"updateComponents": {"components": []}}),
                "VALIDATION_FAILED",
                Some("/updateComponents/surfaceId"),
            ),
            (
                json!({"updateComponents": {"surfaceId": "s"}}),
                "VALIDATION_FAILED",
                Some("/updateComponents/components"),
            ),
            (
                json!({"updateDataModel": "x"}),
                "VALIDATION_FAILED",
                Some("/updateDataModel"),
            ),
            (
                json!({"updateDataModel": {"value": 1}}),
                "VALIDATION_FAILED",
                Some("/updateDataModel/surfaceId"),
            ),
            (
                json!({"deleteSurface": {}}),
                "VALIDATION_FAILED",
                Some("/deleteSurface"),
            ),
        ];
        for (raw, code, path) in cases {
            let err = parse_err(raw.clone());
            assert_eq!(err.code, code, "{raw}");
            assert_eq!(err.path.as_deref(), path, "{raw}");
            assert!(!err.message.is_empty());
            assert_eq!(err.to_string(), format!("[{}] {}", err.code, err.message));
        }
    }

    /// Component entries need a string id and a component type (a string, or a v0.8 single-key
    /// wrapper object); anything else is rejected.
    #[test]
    fn malformed_components_are_rejected() {
        for bad in [
            json!("Text"),
            json!({"component": "Text"}),
            json!({"id": 1, "component": "Text"}),
            json!({"id": "x"}),
            json!({"id": "x", "component": 3}),
            json!({"id": "x", "component": {"Text": {}, "Image": {}}}),
            json!({"id": "x", "component": {}}),
        ] {
            let err = parse_err(
                json!({"updateComponents": {"surfaceId": "s", "components": [bad.clone()]}}),
            );
            assert_eq!(err.code, "VALIDATION_FAILED", "{bad}");
        }
    }

    /// v0.8 literal wrappers collapse to plain values (recursively, inside arrays and objects),
    /// while v1.0 `@path` and v0.9 `path` bindings are left as they are.
    #[test]
    fn legacy_literal_values_are_normalised() {
        let c = component(json!({
            "id": "x", "component": "Slider",
            "label": {"literalString": "Volume"},
            "min": {"literalNumber": 0},
            "enabled": {"literalBoolean": true},
            "marks": {"literalArray": [{"literalNumber": 1}, {"literalNumber": 2}]},
            "options": [{"label": {"literalString": "A"}, "value": "a"}],
            "value": {"@path": "/volume"},
            "max": {"path": "/limits/max"},
            "plain": {"nested": {"literalString": "deep"}}
        }));
        assert_eq!(c.component, "Slider");
        assert_eq!(c.props["label"], json!("Volume"));
        assert_eq!(c.props["min"], json!(0));
        assert_eq!(c.props["enabled"], json!(true));
        assert_eq!(c.props["marks"], json!([1, 2]));
        assert_eq!(c.props["options"], json!([{"label": "A", "value": "a"}]));
        assert_eq!(c.props["value"], json!({"@path": "/volume"}));
        assert_eq!(c.props["max"], json!({"path": "/limits/max"}));
        assert_eq!(c.props["plain"], json!({"nested": "deep"}));
    }

    /// A v0.8 wrapped component takes its type from the wrapper key; the wrapper's props win
    /// over same-named outer props; `usageHint` becomes `variant` unless a `variant` is given.
    #[test]
    fn legacy_wrapped_components_and_usage_hint() {
        let c = component(json!({
            "id": "h", "weight": 2, "text": "outer",
            "component": {"Text": {"text": {"literalString": "inner"}, "usageHint": "h1"}}
        }));
        assert_eq!(c.component, "Text");
        assert_eq!(c.props["text"], json!("inner"));
        assert_eq!(c.props["weight"], json!(2));
        assert_eq!(c.props["variant"], json!("h1"));
        assert!(!c.props.contains_key("usageHint"));

        let both =
            component(json!({"id": "h", "component": "Text", "usageHint": "h1", "variant": "h3"}));
        assert_eq!(both.props["variant"], json!("h3"));
        assert_eq!(both.props["usageHint"], json!("h1"));

        // A wrapper whose body is not an object still names the type.
        let bare = component(json!({"id": "d", "component": {"Divider": null}}));
        assert_eq!(bare.component, "Divider");
        assert!(bare.props.is_empty());

        // A v0.8 template written with `path` keeps it.
        let list = component(json!({"id": "l", "component": "List",
            "children": {"template": {"componentId": "row", "path": "/items"}}}));
        assert_eq!(
            list.props["children"],
            json!({"componentId": "row", "path": "/items"})
        );
    }

    /// `@`-prefixed annotations are typed fields, kept verbatim (never literal-normalised), and
    /// serialise back under their `@` names next to the flattened props.
    #[test]
    fn component_annotations_are_preserved() {
        let c = component(json!({
            "id": "img", "component": "Image", "url": "https://example.com/a.png",
            "@catalogId": "https://example.com/cat.json",
            "@accessibility": {"label": {"literalString": "kept as is"}},
            "@checks": [{"rule": "required"}],
            "@metadata": {"k": 1}
        }));
        assert_eq!(
            c.catalog_id.as_deref(),
            Some("https://example.com/cat.json")
        );
        assert_eq!(
            c.accessibility,
            Some(json!({"label": {"literalString": "kept as is"}}))
        );
        assert_eq!(c.checks, [json!({"rule": "required"})]);
        assert_eq!(c.metadata, Some(json!({"k": 1})));
        assert_eq!(c.props.len(), 1, "{:?}", c.props);
        let wire = serde_json::to_value(&c).unwrap();
        assert_eq!(wire["@catalogId"], json!("https://example.com/cat.json"));
        assert_eq!(wire["url"], json!("https://example.com/a.png"));
        assert_eq!(serde_json::from_value::<A2uiComponent>(wire).unwrap(), c);

        let plain =
            serde_json::to_value(component(json!({"id": "t", "component": "Text"}))).unwrap();
        assert_eq!(plain, json!({"id": "t", "component": "Text"}));
    }

    /// v0.8 `dataModelUpdate.contents` (typed key/value entries, nested maps) becomes a plain
    /// object; entries without a key are skipped and an untyped entry is null.
    #[test]
    fn legacy_data_model_contents() {
        let A2uiMessage::UpdateDataModel(p) = parse(json!({
            "dataModelUpdate": {"surfaceId": "s", "contents": [
                {"key": "name", "valueString": "Ada"},
                {"key": "age", "valueNumber": 36},
                {"key": "ok", "valueBoolean": false},
                {"key": "addr", "valueMap": [{"key": "city", "valueString": "London"},
                                             {"key": "geo", "valueMap": [{"key": "lat", "valueNumber": 51.5}]}]},
                {"key": "tags", "value": {"literalArray": ["a", "b"]}},
                {"key": "empty"},
                {"valueString": "no key"},
                "not an object"
            ]}
        })) else {
            panic!("expected updateDataModel");
        };
        assert!(p.path.is_none());
        assert_eq!(
            p.value,
            json!({"name": "Ada", "age": 36, "ok": false,
                   "addr": {"city": "London", "geo": {"lat": 51.5}},
                   "tags": ["a", "b"], "empty": null})
        );

        // v1.0 shape; a missing value is null (a deletion).
        let A2uiMessage::UpdateDataModel(p) =
            parse(json!({"updateDataModel": {"surfaceId": "s", "path": "/x"}}))
        else {
            panic!("expected updateDataModel");
        };
        assert_eq!((p.path.as_deref(), &p.value), (Some("/x"), &Value::Null));
    }

    /// Every message kind survives `to_wire_value` → `from_wire_value`, and the wire form names
    /// the protocol version and exactly one message key.
    #[test]
    fn wire_round_trip_for_every_message_kind() {
        let msgs = [
            parse(
                json!({"createSurface": {"surfaceId": "s", "title": "T", "sendDataModel": true,
                "root": "r", "components": [{"id": "r", "component": "Text", "text": "hi"}],
                "dataModel": {"a": 1}, "metadata": {"m": true}}}),
            ),
            parse(
                json!({"updateComponents": {"surfaceId": "s", "components": [
                {"id": "b", "component": "Button", "label": "Go",
                 "action": {"event": {"name": "go", "context": {"v": {"@path": "/a"}}}}}]}}),
            ),
            parse(
                json!({"updateDataModel": {"surfaceId": "s", "path": "/a", "value": [1, {"b": 2}]}}),
            ),
            parse(json!({"deleteSurface": {"surfaceId": "s"}})),
        ];
        let keys = [
            "createSurface",
            "updateComponents",
            "updateDataModel",
            "deleteSurface",
        ];
        for (msg, key) in msgs.iter().zip(keys) {
            let wire = msg.to_wire_value();
            let obj = wire.as_object().unwrap();
            assert_eq!(obj["version"], json!(A2UI_PROTOCOL_VERSION));
            assert_eq!(obj.len(), 2);
            assert!(obj.contains_key(key), "{wire}");
            assert_eq!(&A2uiMessage::from_wire_value(&wire).unwrap(), msg);
            assert_eq!(msg.surface_id(), "s");
        }
    }

    /// Validation: blank ids, the reserved `Surface` type and script-capable URL schemes are
    /// rejected with the index of the offending component; data/delete messages only need a
    /// surface id.
    #[test]
    fn validation_rules() {
        let comps = |list: Value| {
            parse(json!({"updateComponents": {"surfaceId": "s", "components": list}}))
        };
        let code = |m: &A2uiMessage| validate_message(m).map_err(|e| (e.code, e.path));

        assert_eq!(
            code(&parse(json!({"deleteSurface": {"surfaceId": "  "}}))),
            Err((
                "INVALID_SURFACE_ID".to_string(),
                Some("/surfaceId".to_string())
            ))
        );
        assert_eq!(
            code(&comps(
                json!([{"id": "ok", "component": "Text"}, {"id": " ", "component": "Text"}])
            )),
            Err((
                "INVALID_COMPONENT_ID".to_string(),
                Some("/components/1/id".to_string())
            ))
        );
        assert_eq!(
            code(&comps(json!([{"id": "root", "component": "Surface"}]))),
            Err((
                "RESERVED_COMPONENT".to_string(),
                Some("/components/0/component".to_string())
            ))
        );
        for unsafe_url in [
            "javascript:alert(1)",
            "JavaScript:alert(1)",
            "  vbscript:msgbox",
            "data:text/html;base64,PHNjcmlwdD4=",
            "DATA:TEXT/HTML,<b>",
        ] {
            assert_eq!(
                code(&comps(
                    json!([{"id": "v", "component": "Video", "url": unsafe_url}])
                )),
                Err((
                    "UNSAFE_URL".to_string(),
                    Some("/components/0/url".to_string())
                )),
                "{unsafe_url}"
            );
            assert_eq!(
                code(&comps(
                    json!([{"id": "i", "component": "Image", "src": unsafe_url}])
                ))
                .unwrap_err()
                .0,
                "UNSAFE_URL"
            );
        }
        for safe in [
            "https://example.com/a.png",
            "data:image/png;base64,iVBORw0KGgo=",
            "/relative/path.png",
            "assets/javascript:file.png",
        ] {
            assert_eq!(
                code(&comps(
                    json!([{"id": "i", "component": "Image", "url": safe}])
                )),
                Ok(()),
                "{safe}"
            );
        }
        // A bound URL is resolved by the renderer, not checked here.
        assert_eq!(
            code(&comps(
                json!([{"id": "i", "component": "Image", "url": {"@path": "/u"}}])
            )),
            Ok(())
        );
        assert_eq!(
            code(&parse(
                json!({"updateDataModel": {"surfaceId": "s", "value": "javascript:x"}})
            )),
            Ok(())
        );
    }

    /// Browsers drop ASCII tabs and newlines inside a URL and ignore leading control
    /// characters, so `java\tscript:` runs as `javascript:`; the check must see through that.
    #[test]
    fn unsafe_url_check_ignores_whitespace_tricks() {
        for sneaky in [
            "java\tscript:alert(1)",
            "java\nscript:alert(1)",
            "\u{1}javascript:alert(1)",
            "vb\r\nscript:msgbox",
            "data:text\t/html,<b>",
        ] {
            let msg = parse(json!({"createSurface": {"surfaceId": "s", "components": [
                {"id": "root", "component": "Image", "url": sneaky}]}}));
            assert_eq!(
                validate_message(&msg).map_err(|e| e.code),
                Err("UNSAFE_URL".to_string()),
                "{sneaky:?}"
            );
        }
    }

    /// Updating components replaces same-id components in place and appends new ones in
    /// order; a surface first seen through an update gets the defaults.
    #[test]
    fn registry_merges_component_updates() {
        let registry = A2uiSurfaceRegistry::new();
        registry
            .apply_messages(
                &[parse(
                    json!({"createSurface": {"surfaceId": "s", "components": [
                    {"id": "root", "component": "Column", "children": ["a", "b"]},
                    {"id": "a", "component": "Text", "text": "A"},
                    {"id": "b", "component": "Text", "text": "B"}]}}),
                )],
                None,
            )
            .unwrap();
        let snaps = registry
            .apply_messages(
                &[parse(
                    json!({"updateComponents": {"surfaceId": "s", "components": [
                    {"id": "c", "component": "Text", "text": "C"},
                    {"id": "a", "component": "Text", "text": "A2"}]}}),
                )],
                None,
            )
            .unwrap();
        let ids: Vec<_> = snaps[0].components.iter().map(|c| c.id.as_str()).collect();
        assert_eq!(ids, ["root", "a", "b", "c"]);
        assert_eq!(snaps[0].components[1].props["text"], json!("A2"));

        let fresh = registry
            .apply_messages(
                &[parse(
                    json!({"updateComponents": {"surfaceId": "new", "components": [
                    {"id": "root", "component": "Text", "text": "hi"}]}}),
                )],
                Some("Given".into()),
            )
            .unwrap();
        assert_eq!(fresh[0].catalog_id, A2UI_BASIC_CATALOG_ID);
        assert!(fresh[0].send_data_model);
        assert_eq!(fresh[0].root, "root");
        assert_eq!(fresh[0].title.as_deref(), Some("Given"));
        assert_eq!(fresh[0].data_model, json!({}));
        assert_eq!(fresh[0].version, A2UI_PROTOCOL_VERSION);
    }

    /// Re-sending `createSurface` without components (v0.8 `beginRendering` after the parts were
    /// streamed) keeps what the surface already has; with components it starts over.
    #[test]
    fn registry_recreate_keeps_or_replaces_state() {
        let registry = A2uiSurfaceRegistry::new();
        registry
            .apply_messages(
                &[parse(
                    json!({"createSurface": {"surfaceId": "s", "root": "main", "title": "First",
                    "components": [{"id": "main", "component": "Text", "text": "x"}],
                    "dataModel": {"k": 1}}}),
                )],
                None,
            )
            .unwrap();
        let kept = registry
            .apply_messages(
                &[parse(
                    json!({"createSurface": {"surfaceId": "s", "sendDataModel": false}}),
                )],
                None,
            )
            .unwrap();
        assert_eq!(kept[0].root, "main");
        assert_eq!(kept[0].title.as_deref(), Some("First"));
        assert_eq!(kept[0].data_model, json!({"k": 1}));
        assert_eq!(kept[0].components.len(), 1);
        assert!(!kept[0].send_data_model);

        // A new tree replaces the old one; with no `root` given, the surface keeps its root, so
        // the new tree must contain it.
        let replaced = registry
            .apply_messages(
                &[parse(json!({"createSurface": {"surfaceId": "s",
                    "components": [{"id": "main", "component": "Card", "child": "t"},
                                   {"id": "t", "component": "Text", "text": "y"}]}}))],
                None,
            )
            .unwrap();
        assert_eq!(replaced[0].root, "main");
        assert_eq!(replaced[0].components.len(), 2);
        assert_eq!(replaced[0].components[0].component, "Card");
        assert_eq!(
            replaced[0].data_model,
            json!({"k": 1}),
            "no new data model was sent"
        );
        assert!(
            replaced[0].send_data_model,
            "sendDataModel defaults to true"
        );

        // After deletion, a new surface with the same id starts from nothing.
        registry
            .apply_messages(&[parse(json!({"deleteSurface": {"surfaceId": "s"}}))], None)
            .unwrap();
        let reborn = registry
            .apply_messages(&[parse(json!({"createSurface": {"surfaceId": "s"}}))], None)
            .unwrap();
        assert!(!reborn[0].deleted);
        assert!(reborn[0].components.is_empty());
        assert_eq!(reborn[0].data_model, json!({}));
        assert_eq!(reborn[0].root, "root");
        assert!(reborn[0].title.is_none());
    }

    /// Deleting clears components and hides the surface from `list`, but `get` still reports the
    /// tombstone; deleting an unknown surface records one too. Data updates revive nothing.
    #[test]
    fn registry_delete_list_and_get() {
        let registry = A2uiSurfaceRegistry::new();
        registry
            .apply_messages(
                &[
                    parse(json!({"createSurface": {"surfaceId": "a", "components": [{"id": "root", "component": "Text"}]}})),
                    parse(json!({"createSurface": {"surfaceId": "b"}})),
                ],
                None,
            )
            .unwrap();
        assert_eq!(registry.list().len(), 2);
        let snaps = registry
            .apply_messages(
                &[
                    parse(json!({"deleteSurface": {"surfaceId": "a"}})),
                    parse(json!({"deleteSurface": {"surfaceId": "ghost"}})),
                ],
                Some("Gone".into()),
            )
            .unwrap();
        assert_eq!(snaps.len(), 2);
        assert!(snaps.iter().all(|s| s.deleted && s.components.is_empty()));
        let listed: Vec<_> = registry.list().into_iter().map(|s| s.surface_id).collect();
        assert_eq!(listed, ["b"]);
        assert!(registry.get("a").unwrap().deleted);
        assert_eq!(
            registry.get("ghost").unwrap().title.as_deref(),
            Some("Gone")
        );
        assert!(registry.get("never").is_none());

        // updateComponents revives a deleted surface.
        let revived = registry
            .apply_messages(
                &[parse(json!({"updateComponents": {"surfaceId": "a", "components": [{"id": "root", "component": "Text"}]}}))],
                None,
            )
            .unwrap();
        assert!(!revived[0].deleted);
    }

    /// One snapshot per touched surface, in first-touch order, reflecting all of the batch.
    #[test]
    fn registry_returns_one_snapshot_per_surface_in_order() {
        let registry = A2uiSurfaceRegistry::new();
        let snaps = registry
            .apply_messages(
                &[
                    parse(json!({"updateDataModel": {"surfaceId": "z", "path": "/n", "value": 1}})),
                    parse(json!({"createSurface": {"surfaceId": "a"}})),
                    parse(json!({"updateDataModel": {"surfaceId": "z", "path": "/n", "value": 2}})),
                ],
                None,
            )
            .unwrap();
        let ids: Vec<_> = snaps.iter().map(|s| s.surface_id.as_str()).collect();
        assert_eq!(ids, ["z", "a"]);
        assert_eq!(snaps[0].data_model, json!({"n": 2}));

        // A data update without a path replaces the whole model.
        let whole = registry
            .apply_messages(
                &[parse(
                    json!({"updateDataModel": {"surfaceId": "z", "value": {"fresh": true}}}),
                )],
                None,
            )
            .unwrap();
        assert_eq!(whole[0].data_model, json!({"fresh": true}));
    }

    /// The root check uses the surface's own root, and an invalid message stops the batch with
    /// its error (messages before it have already been applied).
    #[test]
    fn registry_root_check_and_batch_errors() {
        let registry = A2uiSurfaceRegistry::new();
        let ok = registry
            .apply_messages(
                &[parse(
                    json!({"createSurface": {"surfaceId": "c", "root": "top",
                "components": [{"id": "top", "component": "Text"}]}}),
                )],
                None,
            )
            .unwrap();
        assert_eq!(ok[0].root, "top");

        let err = registry
            .apply_messages(
                &[
                    parse(json!({"createSurface": {"surfaceId": "first"}})),
                    parse(json!({"createSurface": {"surfaceId": "bad", "components": [{"id": "root", "component": "Surface"}]}})),
                    parse(json!({"createSurface": {"surfaceId": "never"}})),
                ],
                None,
            )
            .unwrap_err();
        assert_eq!(err.code, "RESERVED_COMPONENT");
        assert!(registry.get("first").is_some());
        assert!(registry.get("bad").is_none() && registry.get("never").is_none());

        let missing = registry
            .apply_messages(
                &[parse(
                    json!({"createSurface": {"surfaceId": "m", "root": "nope",
                "components": [{"id": "root", "component": "Text"}]}}),
                )],
                None,
            )
            .unwrap_err();
        assert_eq!(missing.code, "MISSING_ROOT");
        assert_eq!(missing.path.as_deref(), Some("/m/components"));
    }

    /// The client's data model replaces the stored one; an unknown surface is ignored.
    #[test]
    fn registry_syncs_client_data_model() {
        let registry = A2uiSurfaceRegistry::new();
        registry
            .apply_messages(
                &[parse(
                    json!({"createSurface": {"surfaceId": "s", "dataModel": {"a": 1}}}),
                )],
                None,
            )
            .unwrap();
        registry.sync_client_data_model("s", json!({"a": 2, "b": true}));
        registry.sync_client_data_model("unknown", json!({"x": 1}));
        assert_eq!(
            registry.get("s").unwrap().data_model,
            json!({"a": 2, "b": true})
        );
        assert!(registry.get("unknown").is_none());
    }

    /// RFC 6901 resolution: the empty pointer and `/` are the root, arrays are indexed, `~1` and
    /// `~0` decode in the right order, and anything that does not resolve is `None`.
    #[test]
    fn json_pointer_resolution() {
        let doc = json!({"a": {"b": [10, {"c": "deep"}]}, "x/y": 1, "m~n": 2, "~1": 3, "": 4});
        assert_eq!(resolve_json_pointer(&doc, ""), Some(&doc));
        assert_eq!(resolve_json_pointer(&doc, "/"), Some(&doc));
        assert_eq!(resolve_json_pointer(&doc, "/a/b/0"), Some(&json!(10)));
        assert_eq!(resolve_json_pointer(&doc, "/a/b/1/c"), Some(&json!("deep")));
        assert_eq!(resolve_json_pointer(&doc, "/x~1y"), Some(&json!(1)));
        assert_eq!(resolve_json_pointer(&doc, "/m~0n"), Some(&json!(2)));
        assert_eq!(resolve_json_pointer(&doc, "/~01"), Some(&json!(3)));
        assert_eq!(
            resolve_json_pointer(&doc, "a/b/0"),
            Some(&json!(10)),
            "leading slash optional"
        );
        for missing in [
            "/a/b/2",
            "/a/b/x",
            "/a/b/-",
            "/nope",
            "/a/b/0/deeper",
            "/x~1y/z",
        ] {
            assert_eq!(resolve_json_pointer(&doc, missing), None, "{missing}");
        }
    }

    /// Pointer updates create missing objects, overwrite scalars in the way, delete on null, and
    /// replace the whole model for the root pointer.
    #[test]
    fn json_pointer_updates_on_objects() {
        let mut model = json!({"keep": 1, "scalar": 5});
        apply_json_pointer_update(&mut model, "/new/deep/leaf", json!("v"));
        assert_eq!(model["new"]["deep"]["leaf"], json!("v"));
        apply_json_pointer_update(&mut model, "/scalar/child", json!(true));
        assert_eq!(model["scalar"], json!({"child": true}));
        apply_json_pointer_update(&mut model, "/keep", Value::Null);
        assert!(model.get("keep").is_none());
        apply_json_pointer_update(&mut model, "/absent", Value::Null);
        assert!(model.get("absent").is_none());
        apply_json_pointer_update(&mut model, "/", json!({"replaced": 1}));
        assert_eq!(model, json!({"replaced": 1}));
        apply_json_pointer_update(&mut model, "", json!([1]));
        assert_eq!(model, json!([1]));

        let mut scalar_root = json!("text");
        apply_json_pointer_update(&mut scalar_root, "/a", json!(1));
        assert_eq!(scalar_root, json!({"a": 1}));
    }

    /// A pointer through an array addresses its elements (A2UI lists bind to arrays): an index
    /// sets or deletes that element, `-` or the length appends, and the array is never turned
    /// into an object.
    #[test]
    fn json_pointer_updates_on_arrays() {
        let mut model = json!({"items": [{"name": "a"}, {"name": "b"}], "tags": ["x", "y", "z"]});
        apply_json_pointer_update(&mut model, "/items/1/name", json!("B"));
        assert_eq!(model["items"], json!([{"name": "a"}, {"name": "B"}]));
        apply_json_pointer_update(&mut model, "/tags/0", json!("X"));
        assert_eq!(model["tags"], json!(["X", "y", "z"]));
        apply_json_pointer_update(&mut model, "/tags/-", json!("w"));
        apply_json_pointer_update(&mut model, "/tags/4", json!("v"));
        assert_eq!(model["tags"], json!(["X", "y", "z", "w", "v"]));
        apply_json_pointer_update(&mut model, "/tags/1", Value::Null);
        assert_eq!(model["tags"], json!(["X", "z", "w", "v"]));
        apply_json_pointer_update(&mut model, "/items/-/name", json!("c"));
        assert_eq!(model["items"][2], json!({"name": "c"}));
        assert_eq!(
            resolve_json_pointer(&model, "/items/2/name"),
            Some(&json!("c"))
        );
    }

    /// The A2A extension declaration and the renderer capabilities both name the v1.0 Basic
    /// Catalog, so agents and renderers agree on what can be drawn.
    #[test]
    fn a2a_extension_and_renderer_capabilities() {
        let ext = a2ui_agent_extension();
        assert_eq!(ext.uri, A2UI_A2A_EXTENSION_URI);
        assert!(!ext.required);
        assert_eq!(
            ext.params.unwrap()["supportedCatalogIds"],
            json!([A2UI_BASIC_CATALOG_ID])
        );
        assert_eq!(
            a2ui_renderer_capabilities(),
            json!({"v1.0": {"supportedCatalogIds": [A2UI_BASIC_CATALOG_ID]}})
        );
    }

    /// Only DataParts labelled with the A2UI MIME type (or its legacy spelling) are decoded; a
    /// single envelope object or an array works; other payloads are reported, not ignored.
    #[test]
    fn data_part_decoding_rules() {
        let envelope = json!({"version": "1.0", "deleteSurface": {"surfaceId": "s"}});
        let legacy = Part::data_with_mime(envelope.clone(), A2UI_LEGACY_MIME_TYPE);
        assert_eq!(decode_a2ui_data_part(&legacy).unwrap().unwrap().len(), 1);
        let single = Part::data_with_mime(envelope.clone(), A2UI_MIME_TYPE);
        assert_eq!(
            decode_a2ui_data_part(&single).unwrap().unwrap()[0].surface_id(),
            "s"
        );

        assert!(decode_a2ui_data_part(&Part::text("x")).is_none());
        assert!(decode_a2ui_data_part(&Part::data(envelope.clone())).is_none());
        assert!(
            decode_a2ui_data_part(&Part::data_with_mime(envelope.clone(), "application/json"))
                .is_none()
        );

        let scalar = Part::data_with_mime(json!("nope"), A2UI_MIME_TYPE);
        assert_eq!(
            decode_a2ui_data_part(&scalar).unwrap().unwrap_err().code,
            "INVALID_PAYLOAD"
        );
        let one_bad = Part::data_with_mime(json!([envelope, {"bogus": {}}]), A2UI_MIME_TYPE);
        assert_eq!(
            decode_a2ui_data_part(&one_bad).unwrap().unwrap_err().code,
            "UNKNOWN_MESSAGE_TYPE"
        );

        let encoded = encode_a2ui_data_part(&[]);
        let Part::Data { data, metadata } = &encoded else {
            panic!("expected data part");
        };
        assert_eq!(data, &json!([]));
        assert_eq!(metadata["mimeType"], json!(A2UI_MIME_TYPE));
    }

    /// Renderer-to-agent events use the spec's externally tagged `action` / `error` shape.
    #[test]
    fn client_event_wire_shape() {
        let action: A2uiClientEvent = serde_json::from_value(json!({"action": {
            "name": "deploy", "surfaceId": "s", "sourceComponentId": "submit",
            "timestamp": "2026-01-01T00:00:00Z", "context": {"env": "prod"},
            "dataModel": {"env": "prod"}
        }}))
        .unwrap();
        let A2uiClientEvent::Action(a) = &action else {
            panic!("expected action");
        };
        assert_eq!(
            (a.name.as_str(), a.source_component_id.as_str()),
            ("deploy", "submit")
        );
        assert_eq!(a.context["env"], json!("prod"));
        assert_eq!(
            serde_json::from_value::<A2uiClientEvent>(serde_json::to_value(&action).unwrap())
                .unwrap(),
            action
        );

        let minimal = A2uiClientEvent::Action(A2uiActionEvent {
            name: "n".into(),
            surface_id: "s".into(),
            source_component_id: "c".into(),
            timestamp: None,
            context: Map::new(),
            data_model: None,
        });
        assert_eq!(
            serde_json::to_value(&minimal).unwrap(),
            json!({"action": {"name": "n", "surfaceId": "s", "sourceComponentId": "c"}})
        );

        let error: A2uiClientEvent = serde_json::from_value(json!({"error": {
            "code": "RENDER_FAILED", "surfaceId": "s", "message": "boom"}}))
        .unwrap();
        assert!(
            matches!(error, A2uiClientEvent::Error(ref e) if e.code == "RENDER_FAILED" && e.path.is_none())
        );
        assert!(serde_json::from_value::<A2uiClientEvent>(json!({"click": {}})).is_err());
    }

    /// The prompt given to the model documents every Basic Catalog component, and its worked
    /// example is itself a valid surface.
    #[test]
    fn tool_prompt_covers_the_catalog_and_its_example_is_valid() {
        assert_eq!(BASIC_CATALOG_COMPONENTS.len(), 18);
        for name in BASIC_CATALOG_COMPONENTS {
            assert!(
                A2UI_TOOL_PROMPT_SPEC.contains(&format!("`{name}`")),
                "{name} undocumented"
            );
        }
        let example = A2UI_TOOL_PROMPT_SPEC
            .split("```json")
            .nth(1)
            .and_then(|rest| rest.split("```").next())
            .expect("prompt has a JSON example");
        let args: Value = serde_json::from_str(example).expect("example is JSON");
        let messages: Vec<A2uiMessage> = args["messages"]
            .as_array()
            .unwrap()
            .iter()
            .map(|m| A2uiMessage::from_wire_value(m).unwrap())
            .collect();
        let snaps = A2uiSurfaceRegistry::new()
            .apply_messages(&messages, args["title"].as_str().map(str::to_owned))
            .unwrap();
        assert_eq!(snaps[0].surface_id, "deploy_card");
        assert_eq!(snaps[0].title.as_deref(), Some("Deploy Config"));
        for c in &snaps[0].components {
            assert!(
                BASIC_CATALOG_COMPONENTS.contains(&c.component.as_str()),
                "{}",
                c.component
            );
        }
    }

    /// A stored surface state deserialises with the default root when none was recorded.
    #[test]
    fn surface_state_defaults() {
        let state: A2uiSurfaceState = serde_json::from_value(json!({
            "surfaceId": "s", "catalogId": A2UI_BASIC_CATALOG_ID, "components": {}, "dataModel": {}
        }))
        .unwrap();
        assert_eq!(state.root, "root");
        assert!(!state.send_data_model && !state.deleted);
        let snap = state.to_snapshot(None);
        assert!(snap.title.is_none() && snap.components.is_empty());
        assert_eq!(
            state.to_snapshot(Some("T".into())).title.as_deref(),
            Some("T")
        );
    }
}
