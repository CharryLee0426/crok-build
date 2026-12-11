//! `x.ai/a2ui/action` and `x.ai/a2a/status` ACP extension handlers.
//!
//! When a user interacts with a rendered A2UI v1.0 surface on Crok Desktop, WebUI, iOS, or Android
//! (e.g. clicking a Button or submitting a form), the client invokes `x.ai/a2ui/action`. This
//! handler formats the structured A2UI `action` event (with resolved context and surface data model)
//! and delivers it into the target session as a prompt turn so the agent can react and optionally
//! emit `updateComponents` / `updateDataModel` / `deleteSurface` updates.

use agent_client_protocol::{self as acp, Agent as _};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};

use super::{ExtResult, parse_params};
use crate::agent::MvpAgent;

pub const A2UI_ACTION_METHOD: &str = "x.ai/a2ui/action";
pub const A2A_STATUS_METHOD: &str = "x.ai/a2a/status";

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct A2uiActionRequest {
    pub session_id: String,
    pub surface_id: String,
    pub name: String,
    #[serde(default)]
    pub source_component_id: String,
    #[serde(default)]
    pub context: Map<String, Value>,
    #[serde(default)]
    pub data_model: Option<Value>,
}

/// Format an A2UI client action into a structured prompt message understood by the agent.
pub fn format_a2ui_action_prompt(req: &A2uiActionRequest) -> String {
    let payload = json!({
        "version": xai_grok_a2a::A2UI_PROTOCOL_VERSION,
        "action": {
            "name": req.name,
            "surfaceId": req.surface_id,
            "sourceComponentId": req.source_component_id,
            "timestamp": chrono::Utc::now().to_rfc3339(),
            "context": req.context,
        },
        "dataModel": req.data_model,
    });
    let pretty = serde_json::to_string_pretty(&payload).unwrap_or_else(|_| payload.to_string());
    format!(
        "[A2UI Action] User triggered action `{}` on surface `{}` (component `{}`).\n```json\n{}\n```",
        req.name, req.surface_id, req.source_component_id, pretty
    )
}

/// Handle `x.ai/a2ui/action`: deliver an A2UI user interaction into the session.
pub async fn handle_a2ui_action(agent: &MvpAgent, args: &acp::ExtRequest) -> ExtResult {
    let req: A2uiActionRequest = parse_params(args)?;
    let sid: acp::SessionId = req.session_id.clone().into();
    if let Some(ref data_model) = req.data_model
        && let Some(handle) = agent.get_session_handle(&sid)
    {
        handle
            .sync_a2ui_data_model(req.surface_id.clone(), data_model.clone())
            .await;
    }
    let prompt_text = format_a2ui_action_prompt(&req);
    let prompt_req = acp::PromptRequest::new(sid, vec![acp::ContentBlock::from(prompt_text)]);
    let resp = agent.prompt(prompt_req).await?;
    super::to_ext_response(Ok(json!({
        "ok": true,
        "surfaceId": req.surface_id,
        "action": req.name,
        "stopReason": format!("{:?}", resp.stop_reason),
    })))
}

/// Handle `x.ai/a2a/status`: return configured A2A & A2UI capabilities for this Crok instance.
pub async fn handle_a2a_status(agent: &MvpAgent, _args: &acp::ExtRequest) -> ExtResult {
    let cfg = agent.cfg.borrow();
    super::to_ext_response(Ok(json!({
        "a2aProtocolVersion": xai_grok_a2a::A2A_PROTOCOL_VERSION,
        "a2uiProtocolVersion": xai_grok_a2a::A2UI_PROTOCOL_VERSION,
        "a2uiCatalogId": cfg.a2ui.catalog_id,
        "a2aEnabled": cfg.a2a.enabled,
        "a2uiEnabled": cfg.a2ui.enabled,
        "configuredAgents": cfg.a2a.agents.iter().map(|a| json!({
            "id": a.id,
            "name": a.name,
            "url": a.url,
            "role": a.role,
        })).collect::<Vec<_>>(),
    })))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn action_request_deserializes_camel_case_and_formats_prompt() {
        let raw = json!({
            "sessionId": "sess-1",
            "surfaceId": "deploy_card",
            "name": "deploy",
            "sourceComponentId": "go_btn",
            "context": { "env": "prod" },
            "dataModel": { "env": "prod", "confirm": true }
        });
        let req: A2uiActionRequest = serde_json::from_value(raw).expect("deserialize action");
        assert_eq!(req.session_id, "sess-1");
        assert_eq!(req.surface_id, "deploy_card");
        assert_eq!(req.name, "deploy");
        assert_eq!(req.source_component_id, "go_btn");
        assert_eq!(req.context.get("env"), Some(&json!("prod")));
        assert_eq!(
            req.data_model.as_ref().and_then(|v| v.get("confirm")),
            Some(&json!(true))
        );

        let prompt = format_a2ui_action_prompt(&req);
        assert!(prompt.contains("[A2UI Action]"));
        assert!(prompt.contains("`deploy`"));
        assert!(prompt.contains("`deploy_card`"));
        assert!(prompt.contains("`go_btn`"));
        assert!(prompt.contains("\"dataModel\""));
        assert!(prompt.contains("\"prod\""));
    }
}
