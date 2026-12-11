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
}
