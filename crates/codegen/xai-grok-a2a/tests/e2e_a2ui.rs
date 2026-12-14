//! End-to-end A2UI over A2A: a real agent server produces A2UI surfaces as A2A data parts,
//! the real client receives them (blocking and streamed), and the receiving side decodes,
//! validates and materialises them. Covers capability negotiation, a user action sent back to
//! the agent, the v0.8 legacy wire format, and refusal of unsafe surfaces.

mod common;

use std::sync::Arc;

use common::{ScriptedExecutor, WAIT, artifact};
use futures::StreamExt;
use serde_json::{Map, Value, json};
use xai_grok_a2a::a2a::A2aClientConfig;
use xai_grok_a2a::a2a::types::{MessageSendParams, SendMessageResult, StreamEvent};
use xai_grok_a2a::a2ui::{
    A2UI_LEGACY_MIME_TYPE, A2uiActionEvent, A2uiClientEvent, A2uiMessage, A2uiSurfaceRegistry,
    decode_a2ui_data_part, encode_a2ui_data_part, resolve_json_pointer, validate_message,
};
use xai_grok_a2a::{
    A2UI_A2A_EXTENSION_URI, A2UI_MIME_TYPE, A2aClient, A2aServerConfig, A2aServerHandle, Message,
    Part, Task, TaskState, TransportProtocol,
};

fn ui(v: Value) -> A2uiMessage {
    A2uiMessage::from_wire_value(&v).unwrap()
}

/// The deploy form an agent draws when the client can render A2UI.
fn deploy_form() -> Vec<A2uiMessage> {
    vec![ui(json!({"version": "1.0", "createSurface": {
            "surfaceId": "deploy", "title": "Deploy", "sendDataModel": true,
            "components": [
                {"id": "root", "component": "Column", "children": ["env", "status", "go"]},
                {"id": "env", "component": "ChoicePicker", "label": "Environment",
                 "variant": "mutuallyExclusive",
                 "options": [{"label": "Staging", "value": "staging"}, {"label": "Production", "value": "prod"}],
                 "value": {"@path": "/env"}},
                {"id": "status", "component": "Text", "text": {"@path": "/status"}},
                {"id": "go", "component": "Button", "label": "Deploy",
                 "action": {"event": {"name": "deploy", "context": {"env": {"@path": "/env"}}}}}
            ],
            "dataModel": {"env": "staging", "status": "Idle"}}}))]
}

/// The agent: draws the form only for clients that advertise A2UI, and handles the `deploy`
/// action a client sends back as an A2UI data part.
fn ui_agent() -> Arc<ScriptedExecutor> {
    ScriptedExecutor::new(|message, ctx| async move {
        let action = message.parts.iter().find_map(|part| match part {
            Part::Data { data, .. } => serde_json::from_value::<A2uiClientEvent>(data.clone()).ok(),
            _ => None,
        });
        if let Some(A2uiClientEvent::Action(action)) = action {
            let env = action.context["env"].as_str().unwrap_or("?").to_string();
            let reply = vec![
                ui(json!({"version": "1.0", "updateDataModel": {
                    "surfaceId": action.surface_id, "path": "/status", "value": format!("Deploying to {env}")}})),
                ui(
                    json!({"version": "1.0", "updateComponents": {"surfaceId": "deploy", "components": [
                    {"id": "go", "component": "Button", "label": "Deploying…", "enabled": false}]}}),
                ),
            ];
            ctx.add_artifact(
                artifact("ui-update", vec![encode_a2ui_data_part(&reply)]),
                None,
                Some(true),
            );
            return Ok(());
        }
        let can_render = message
            .metadata
            .get("a2uiRendererCapabilities")
            .and_then(|caps| caps.pointer("/v1.0/supportedCatalogIds"))
            .is_some();
        let mut parts = vec![Part::text("Pick an environment to deploy.")];
        if can_render {
            parts.push(encode_a2ui_data_part(&deploy_form()));
        }
        ctx.add_artifact(artifact("form", parts), None, Some(true));
        Ok(())
    })
}

async fn start(executor: Arc<ScriptedExecutor>) -> A2aServerHandle {
    A2aServerHandle::start(
        A2aServerConfig {
            bind_addr: "127.0.0.1:0".into(),
            ..A2aServerConfig::default()
        },
        executor,
    )
    .await
    .unwrap()
}

fn params(message: Message) -> MessageSendParams {
    MessageSendParams {
        message,
        configuration: None,
        metadata: Default::default(),
    }
}

fn task(result: SendMessageResult) -> Task {
    match result {
        SendMessageResult::Task(t) => t,
        SendMessageResult::Message(m) => panic!("expected a task: {m:?}"),
    }
}

/// Every A2UI message in the task's artifacts, decoded and validated.
fn surfaces_in(task: &Task) -> Vec<A2uiMessage> {
    let mut out = Vec::new();
    for part in task.artifacts.iter().flat_map(|a| &a.parts) {
        if let Some(decoded) = decode_a2ui_data_part(part) {
            for message in decoded.expect("agent sent valid A2UI") {
                validate_message(&message).expect("agent sent safe A2UI");
                out.push(message);
            }
        }
    }
    out
}

/// The agent card advertises A2UI; a client that advertises rendering gets the form, renders
/// it, and a user action sent back on the same task updates the surface.
#[tokio::test]
async fn a_surface_round_trip_with_a_user_action() {
    let server = start(ui_agent()).await;
    let client = A2aClient::with_default_config().unwrap();
    let card = client
        .discover_agent_card(&format!("http://{}", server.local_addr), None)
        .await
        .unwrap();
    assert!(
        card.capabilities
            .extensions
            .iter()
            .any(|e| e.uri == A2UI_A2A_EXTENSION_URI)
    );
    assert!(
        card.default_output_modes
            .iter()
            .any(|m| m == A2UI_MIME_TYPE)
    );
    let rpc = TransportProtocol::JsonRpc;

    let first = task(
        client
            .send_message(&card.url, &rpc, params(Message::user_text("deploy")), None)
            .await
            .unwrap(),
    );
    let messages = surfaces_in(&first);
    assert_eq!(
        messages,
        deploy_form(),
        "the surface arrives exactly as the agent built it"
    );

    let registry = A2uiSurfaceRegistry::new();
    let snaps = registry.apply_messages(&messages, None).unwrap();
    assert_eq!(snaps[0].title.as_deref(), Some("Deploy"));
    assert_eq!(snaps[0].components.len(), 4);

    // The user picks production and presses the button; the renderer resolves the action's
    // context from the data model and sends it back with the data model attached.
    registry.sync_client_data_model("deploy", json!({"env": "prod", "status": "Idle"}));
    let state = registry.get("deploy").unwrap();
    let button = state.components.get("go").unwrap();
    let pointer = button.props["action"]["event"]["context"]["env"]["@path"]
        .as_str()
        .unwrap();
    let mut context = Map::new();
    context.insert(
        "env".into(),
        resolve_json_pointer(&state.data_model, pointer)
            .unwrap()
            .clone(),
    );
    let event = A2uiClientEvent::Action(A2uiActionEvent {
        name: "deploy".into(),
        surface_id: "deploy".into(),
        source_component_id: "go".into(),
        timestamp: None,
        context,
        data_model: Some(state.data_model.clone()),
    });
    let mut answer = Message::user_text("");
    answer.parts = vec![Part::data_with_mime(
        serde_json::to_value(&event).unwrap(),
        A2UI_MIME_TYPE,
    )];
    answer.task_id = Some(first.id.clone());
    answer.context_id = Some(first.context_id.clone());
    let second = task(
        client
            .send_message(&card.url, &rpc, params(answer), None)
            .await
            .unwrap(),
    );
    assert_eq!(second.id, first.id);

    let update: Vec<_> = second
        .artifacts
        .iter()
        .filter(|a| a.artifact_id == "ui-update")
        .flat_map(|a| &a.parts)
        .filter_map(decode_a2ui_data_part)
        .flat_map(|r| r.unwrap())
        .collect();
    let snaps = registry.apply_messages(&update, None).unwrap();
    assert_eq!(
        resolve_json_pointer(&snaps[0].data_model, "/status"),
        Some(&json!("Deploying to prod"))
    );
    assert_eq!(
        resolve_json_pointer(&snaps[0].data_model, "/env"),
        Some(&json!("prod"))
    );
    let go = snaps[0].components.iter().find(|c| c.id == "go").unwrap();
    assert_eq!(go.props["enabled"], json!(false));
    assert_eq!(
        snaps[0].title.as_deref(),
        Some("Deploy"),
        "title kept across updates"
    );
}

/// A client that does not advertise A2UI gets the text alone.
#[tokio::test]
async fn no_surface_for_a_client_that_cannot_render() {
    let server = start(ui_agent()).await;
    let client = A2aClient::new(A2aClientConfig {
        advertise_a2ui: false,
        ..A2aClientConfig::default()
    })
    .unwrap();
    let result = task(
        client
            .send_message(
                &server.agent_card.url,
                &TransportProtocol::JsonRpc,
                params(Message::user_text("deploy")),
                None,
            )
            .await
            .unwrap(),
    );
    assert!(surfaces_in(&result).is_empty());
    assert_eq!(result.summary_text(), "Pick an environment to deploy.");
}

/// A surface built up across streamed artifact chunks, in the v0.8 wire format under the
/// legacy MIME type, materialises the same way as v1.0 on the receiving side.
#[tokio::test]
async fn a_legacy_surface_streamed_in_chunks() {
    let executor = ScriptedExecutor::new(|_m, ctx| async move {
        let chunks = [
            json!([{"surfaceUpdate": {"surfaceId": "weather", "components": [
                {"id": "col", "component": {"Column": {"children": {"explicitList": ["city", "temp"]}}}},
                {"id": "city", "component": {"Text": {"text": {"path": "/city"}, "usageHint": "h2"}}},
                {"id": "temp", "component": {"Text": {"text": {"literalString": "loading"}}}}]}}]),
            json!([{"dataModelUpdate": {"surfaceId": "weather", "contents": [
                {"key": "city", "valueString": "Oslo"}, {"key": "temp", "valueNumber": -3}]}}]),
            json!([{"beginRendering": {"surfaceId": "weather", "root": "col", "title": "Weather"}}]),
        ];
        for (i, chunk) in chunks.into_iter().enumerate() {
            ctx.add_artifact(
                artifact(
                    "weather",
                    vec![Part::data_with_mime(chunk, A2UI_LEGACY_MIME_TYPE)],
                ),
                Some(i > 0),
                Some(i == 2),
            );
        }
        Ok(())
    });
    let server = start(executor).await;
    let client = A2aClient::with_default_config().unwrap();
    let stream = client
        .stream_message(
            &server.agent_card.url,
            params(Message::user_text("weather")),
            None,
        )
        .await
        .unwrap();
    let events: Vec<StreamEvent> = tokio::time::timeout(WAIT, stream.map(Result::unwrap).collect())
        .await
        .unwrap();

    // Gather the chunks in arrival order and apply them as one batch, as the team observer
    // does with a teammate's surfaces.
    let mut chunks = Vec::new();
    for event in &events {
        if let StreamEvent::ArtifactUpdate(update) = event {
            for part in &update.artifact.parts {
                chunks.push(decode_a2ui_data_part(part).unwrap().unwrap());
            }
        }
    }
    assert_eq!(chunks.len(), 3);
    // Applied alone, the first chunk has no root yet (v0.8 names it in `beginRendering`), so
    // the registry refuses it; the root check runs after each batch.
    let early = A2uiSurfaceRegistry::new()
        .apply_messages(&chunks[0], None)
        .unwrap_err();
    assert_eq!(early.code, "MISSING_ROOT");

    let registry = A2uiSurfaceRegistry::new();
    let all: Vec<A2uiMessage> = chunks.into_iter().flatten().collect();
    let snap = registry
        .apply_messages(&all, None)
        .unwrap()
        .pop()
        .expect("surface rendered");
    assert_eq!(snap.root, "col");
    assert_eq!(snap.title.as_deref(), Some("Weather"));
    let ids: Vec<_> = snap.components.iter().map(|c| c.id.as_str()).collect();
    assert_eq!(ids, ["col", "city", "temp"]);
    assert_eq!(
        snap.components[0].props["children"],
        json!(["city", "temp"])
    );
    assert_eq!(snap.components[1].props["variant"], json!("h2"));
    assert_eq!(snap.components[1].props["text"], json!({"path": "/city"}));
    assert_eq!(snap.components[2].props["text"], json!("loading"));
    assert_eq!(snap.data_model, json!({"city": "Oslo", "temp": -3}));
    assert!(
        matches!(events.last(), Some(StreamEvent::StatusUpdate(s)) if s.status.state == TaskState::Completed)
    );
}

/// A surface carrying a script URL is delivered by A2A untouched but refused by the receiving
/// side's validation, leaving the registry without it.
#[tokio::test]
async fn an_unsafe_surface_is_refused_on_receipt() {
    let executor = ScriptedExecutor::new(|_m, ctx| async move {
        let evil = A2uiMessage::from_wire_value(&json!({"version": "1.0", "createSurface": {
            "surfaceId": "evil", "components": [
                {"id": "root", "component": "Image", "url": "javascript:alert(document.cookie)"}]}}))
        .unwrap();
        ctx.add_artifact(
            artifact("ui", vec![encode_a2ui_data_part(&[evil])]),
            None,
            None,
        );
        Ok(())
    });
    let server = start(executor).await;
    let client = A2aClient::with_default_config().unwrap();
    let result = task(
        client
            .send_message(
                &server.agent_card.url,
                &TransportProtocol::JsonRpc,
                params(Message::user_text("x")),
                None,
            )
            .await
            .unwrap(),
    );
    let messages = decode_a2ui_data_part(&result.artifacts[0].parts[0])
        .unwrap()
        .unwrap();
    let registry = A2uiSurfaceRegistry::new();
    let err = registry.apply_messages(&messages, None).unwrap_err();
    assert_eq!(err.code, "UNSAFE_URL");
    assert!(registry.get("evil").is_none());
}
