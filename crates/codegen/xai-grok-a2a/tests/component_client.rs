//! Component tests for `A2aClient` against a hand-rolled fake A2A server that records every
//! request and answers with canned bodies: discovery and caching, JSON-RPC and REST calls,
//! error mapping, SSE parsing and timeouts.

mod common;

use std::time::Duration;

use axum::http::Method;
use common::{Fake, Reply, WAIT};
use futures::StreamExt;
use serde_json::{Value, json};
use xai_grok_a2a::a2a::types::{MessageSendParams, SendMessageResult, StreamEvent};
use xai_grok_a2a::a2a::{A2aAuth, A2aClientConfig};
use xai_grok_a2a::{A2aClient, A2aError, Message, TaskState, TransportProtocol};

fn card_json(url: &str) -> Value {
    json!({"protocolVersion": "0.3.0", "name": "Fake", "description": "fake agent", "url": url,
           "version": "9", "capabilities": {"streaming": true}, "skills": []})
}

fn task_json(id: &str, state: &str) -> Value {
    json!({"kind": "task", "id": id, "contextId": "ctx", "status": {"state": state},
           "artifacts": [{"artifactId": "a", "parts": [{"kind": "text", "text": "result text"}]}]})
}

fn rpc_ok(id: &Value, result: Value) -> Value {
    json!({"jsonrpc": "2.0", "id": id, "result": result})
}

fn client() -> A2aClient {
    A2aClient::with_default_config().unwrap()
}

fn params(text: &str) -> MessageSendParams {
    MessageSendParams {
        message: Message::user_text(text),
        configuration: None,
        metadata: Default::default(),
    }
}

/// Discovery fetches the well-known card, caches it per normalised URL (trailing slashes and
/// whitespace ignored) until invalidated, and sends the caller's auth headers.
#[tokio::test]
async fn discovery_fetches_caches_and_invalidates() {
    let fake = Fake::start(|seen| match seen.path.as_str() {
        "/.well-known/agent-card.json" => Reply::json(card_json("http://127.0.0.1:1/rpc")),
        _ => Reply::text(404, "no"),
    })
    .await;
    let client = client();
    let mut auth = A2aAuth::bearer("tok");
    auth.headers.insert("X-Tenant".into(), "acme".into());

    let card = client
        .discover_agent_card(&fake.base, Some(&auth))
        .await
        .unwrap();
    assert_eq!(card.name, "Fake");
    let again = client
        .discover_agent_card(&format!("  {}/ ", fake.base), None)
        .await
        .unwrap();
    assert_eq!(again, card);
    assert_eq!(
        fake.paths(),
        ["/.well-known/agent-card.json"],
        "second call was cached"
    );

    let first = &fake.seen()[0];
    assert_eq!(first.method, Method::GET);
    assert_eq!(first.headers["authorization"], "Bearer tok");
    assert_eq!(first.headers["x-tenant"], "acme");
    assert_eq!(first.headers["accept"], "application/json");
    assert!(
        first.headers["user-agent"]
            .to_str()
            .unwrap()
            .starts_with("crok-a2a/")
    );

    client.invalidate_card_cache(&format!("{}/", fake.base));
    client.discover_agent_card(&fake.base, None).await.unwrap();
    assert_eq!(fake.paths().len(), 2);
}

/// A server that only has the legacy `agent.json` is still discovered; one with neither path
/// reports the last HTTP status; a URL that already names a `.json` file is fetched as is.
#[tokio::test]
async fn discovery_falls_back_and_reports_failures() {
    let legacy = Fake::start(|seen| match seen.path.as_str() {
        "/.well-known/agent.json" => Reply::json(card_json("http://127.0.0.1:1/legacy")),
        _ => Reply::text(404, "missing"),
    })
    .await;
    let card = client()
        .discover_agent_card(&legacy.base, None)
        .await
        .unwrap();
    assert_eq!(card.url, "http://127.0.0.1:1/legacy");
    assert_eq!(
        legacy.paths(),
        ["/.well-known/agent-card.json", "/.well-known/agent.json"]
    );

    let none = Fake::start(|_| Reply::text(404, "nothing here")).await;
    let err = client()
        .discover_agent_card(&none.base, None)
        .await
        .unwrap_err();
    assert!(
        matches!(err, A2aError::HttpStatus { status: 404, ref body } if body == "nothing here"),
        "{err}"
    );

    let exact = Fake::start(|_| Reply::json(card_json("http://127.0.0.1:1/exact"))).await;
    let card = client()
        .discover_agent_card(&format!("{}/cards/agent-v2.json", exact.base), None)
        .await
        .unwrap();
    assert_eq!(card.url, "http://127.0.0.1:1/exact");
    assert_eq!(exact.paths(), ["/cards/agent-v2.json"]);

    // A body that is not an Agent Card is an error, not an empty card.
    let junk = Fake::start(|_| Reply::json(json!({"hello": "world"}))).await;
    assert!(matches!(
        client().discover_agent_card(&junk.base, None).await,
        Err(A2aError::Http(_))
    ));
}

/// `message/send` over JSON-RPC: the request is a JSON-RPC 2.0 envelope with the params, the
/// A2UI extension header and renderer capabilities; a Task or a Message result is returned
/// as such.
#[tokio::test]
async fn json_rpc_send_request_shape_and_results() {
    let fake = Fake::start(|seen| {
        let text = seen.body["params"]["message"]["parts"][0]["text"]
            .as_str()
            .unwrap_or_default();
        if text == "as message" {
            Reply::json(rpc_ok(
                &seen.body["id"],
                json!({"kind": "message", "role": "agent", "messageId": "m1",
                       "parts": [{"kind": "text", "text": "direct reply"}]}),
            ))
        } else {
            Reply::json(rpc_ok(&seen.body["id"], task_json("t-1", "completed")))
        }
    })
    .await;
    let endpoint = format!("{}/rpc", fake.base);
    let client = client();

    let mut p = params("as task");
    p.message.metadata.insert("traceId".into(), json!("abc"));
    let result = client
        .send_message(
            &endpoint,
            &TransportProtocol::JsonRpc,
            p,
            Some(&A2aAuth::bearer("k")),
        )
        .await
        .unwrap();
    let SendMessageResult::Task(task) = result else {
        panic!("expected a task: {result:?}");
    };
    assert_eq!(task.status.state, TaskState::Completed);
    assert_eq!(task.summary_text(), "result text");

    let seen = &fake.seen()[0];
    assert_eq!(seen.method, Method::POST);
    assert_eq!(seen.path, "/rpc");
    assert_eq!(seen.body["jsonrpc"], "2.0");
    assert_eq!(seen.body["method"], "message/send");
    assert!(seen.body["id"].is_string());
    assert_eq!(seen.headers["content-type"], "application/json");
    assert_eq!(seen.headers["authorization"], "Bearer k");
    assert_eq!(
        seen.headers["x-a2a-extensions"],
        xai_grok_a2a::A2UI_A2A_EXTENSION_URI
    );
    let metadata = &seen.body["params"]["message"]["metadata"];
    assert_eq!(metadata["traceId"], "abc");
    assert_eq!(
        metadata["a2uiRendererCapabilities"]["v1.0"]["supportedCatalogIds"][0],
        xai_grok_a2a::A2UI_BASIC_CATALOG_ID
    );

    let result = client
        .send_message(
            &endpoint,
            &TransportProtocol::JsonRpc,
            params("as message"),
            None,
        )
        .await
        .unwrap();
    assert!(
        matches!(result, SendMessageResult::Message(ref m) if m.text_content() == "direct reply"),
        "{result:?}"
    );
    assert!(fake.seen()[1].headers.get("authorization").is_none());
}

/// A client that does not advertise A2UI sends neither the header nor the capabilities, and a
/// caller's own capabilities entry is never overwritten.
#[tokio::test]
async fn a2ui_advertising_is_optional_and_never_overwrites() {
    let fake =
        Fake::start(|seen| Reply::json(rpc_ok(&seen.body["id"], task_json("t", "completed"))))
            .await;
    let quiet = A2aClient::new(A2aClientConfig {
        advertise_a2ui: false,
        ..A2aClientConfig::default()
    })
    .unwrap();
    quiet
        .send_message(&fake.base, &TransportProtocol::JsonRpc, params("x"), None)
        .await
        .unwrap();
    let seen = &fake.seen()[0];
    assert!(seen.headers.get("x-a2a-extensions").is_none());
    assert!(seen.body["params"]["message"].get("metadata").is_none());

    let mut own = params("y");
    own.message
        .metadata
        .insert("a2uiRendererCapabilities".into(), json!({"custom": true}));
    client()
        .send_message(&fake.base, &TransportProtocol::JsonRpc, own, None)
        .await
        .unwrap();
    assert_eq!(
        fake.seen()[1].body["params"]["message"]["metadata"]["a2uiRendererCapabilities"],
        json!({"custom": true})
    );
}

/// JSON-RPC failures map to typed errors: an error object is `Rpc` with its code and
/// message, a non-2xx status is `HttpStatus` with the body, a response with neither result nor
/// error is a server error, and a body that is not JSON-RPC is a transport/decoding error.
#[tokio::test]
async fn json_rpc_error_mapping() {
    let fake = Fake::start(|seen| match seen.path.as_str() {
        "/rpc-error" => Reply::json(json!({"jsonrpc": "2.0", "id": seen.body["id"],
            "error": {"code": -32001, "message": "Task 'x' not found"}})),
        "/http-error" => Reply::text(503, "overloaded"),
        "/empty" => Reply::json(json!({"jsonrpc": "2.0", "id": seen.body["id"]})),
        "/garbage" => Reply::text(200, "<html>"),
        _ => Reply::json(rpc_ok(&seen.body["id"], json!({"unexpected": "shape"}))),
    })
    .await;
    let client = client();
    let url = |p: &str| format!("{}{p}", fake.base);

    let err = client
        .get_task(
            &url("/rpc-error"),
            &TransportProtocol::JsonRpc,
            "x",
            None,
            None,
        )
        .await
        .unwrap_err();
    assert!(
        matches!(err, A2aError::Rpc { code: -32001, ref message } if message.contains("not found")),
        "{err}"
    );
    let err = client
        .cancel_task(&url("/http-error"), &TransportProtocol::JsonRpc, "x", None)
        .await
        .unwrap_err();
    assert!(
        matches!(err, A2aError::HttpStatus { status: 503, ref body } if body == "overloaded"),
        "{err}"
    );
    let err = client
        .get_task(&url("/empty"), &TransportProtocol::JsonRpc, "x", None, None)
        .await
        .unwrap_err();
    assert!(
        matches!(err, A2aError::Server(ref m) if m.contains("empty")),
        "{err}"
    );
    let err = client
        .get_task(
            &url("/garbage"),
            &TransportProtocol::JsonRpc,
            "x",
            None,
            None,
        )
        .await
        .unwrap_err();
    assert!(matches!(err, A2aError::Http(_)), "{err}");
    let err = client
        .get_task(&url("/shape"), &TransportProtocol::JsonRpc, "x", None, None)
        .await
        .unwrap_err();
    assert!(matches!(err, A2aError::Json(_)), "{err}");
}

/// `tasks/get` and `tasks/cancel` over JSON-RPC send the spec's params.
#[tokio::test]
async fn json_rpc_get_and_cancel_params() {
    let fake = Fake::start(|seen| {
        let state = if seen.body["method"] == "tasks/cancel" {
            "canceled"
        } else {
            "working"
        };
        Reply::json(rpc_ok(&seen.body["id"], task_json("t-9", state)))
    })
    .await;
    let client = client();
    let task = client
        .get_task(
            &fake.base,
            &TransportProtocol::JsonRpc,
            "t-9",
            Some(4),
            None,
        )
        .await
        .unwrap();
    assert_eq!(task.status.state, TaskState::Working);
    let canceled = client
        .cancel_task(&fake.base, &TransportProtocol::Grpc, "t-9", None)
        .await
        .unwrap();
    assert_eq!(canceled.status.state, TaskState::Canceled);
    let seen = fake.seen();
    assert_eq!(seen[0].body["method"], "tasks/get");
    assert_eq!(
        seen[0].body["params"],
        json!({"id": "t-9", "historyLength": 4})
    );
    assert_eq!(seen[1].body["method"], "tasks/cancel");
    assert_eq!(seen[1].body["params"], json!({"id": "t-9"}));
}

/// The HTTP+JSON binding uses the REST paths (endpoint trailing slash trimmed), the
/// `historyLength` query parameter, and reports non-2xx statuses.
#[tokio::test]
async fn rest_binding_paths() {
    let fake = Fake::start(|seen| match (seen.method.as_str(), seen.path.as_str()) {
        ("POST", "/api/v1/message:send") => Reply::json(task_json("r-1", "completed")),
        ("GET", "/api/v1/tasks/r-1") => Reply::json(task_json("r-1", "completed")),
        ("POST", "/api/v1/tasks/r-1:cancel") => Reply::json(task_json("r-1", "canceled")),
        _ => Reply::status_json(404, json!({"error": "not found"})),
    })
    .await;
    let endpoint = format!("{}/api/", fake.base);
    let rest = TransportProtocol::HttpJson;
    let client = client();

    let sent = client
        .send_message(
            &endpoint,
            &rest,
            params("rest hi"),
            Some(&A2aAuth::bearer("r")),
        )
        .await
        .unwrap();
    assert!(matches!(sent, SendMessageResult::Task(ref t) if t.id == "r-1"));
    let got = client
        .get_task(&endpoint, &rest, "r-1", Some(2), None)
        .await
        .unwrap();
    assert_eq!(got.id, "r-1");
    let none = client
        .get_task(&endpoint, &rest, "r-1", None, None)
        .await
        .unwrap();
    assert_eq!(none.id, "r-1");
    let canceled = client
        .cancel_task(&endpoint, &rest, "r-1", None)
        .await
        .unwrap();
    assert_eq!(canceled.status.state, TaskState::Canceled);
    let err = client
        .get_task(&endpoint, &rest, "missing", None, None)
        .await
        .unwrap_err();
    assert!(
        matches!(err, A2aError::HttpStatus { status: 404, .. }),
        "{err}"
    );

    let seen = fake.seen();
    assert_eq!(seen[0].body["message"]["parts"][0]["text"], "rest hi");
    assert_eq!(seen[0].headers["authorization"], "Bearer r");
    assert_eq!(seen[0].headers["content-type"], "application/json");
    assert_eq!(seen[1].query.as_deref(), Some("historyLength=2"));
    assert_eq!(seen[2].query, None);
    assert_eq!(seen[3].method, Method::POST);
}

fn sse_frame(id: &str, result: Value) -> String {
    format!(
        "data: {}\n\n",
        json!({"jsonrpc": "2.0", "id": id, "result": result})
    )
}

/// The SSE reader yields each JSON-RPC result as a typed event in order, skipping comments,
/// empty data and a `[DONE]` sentinel; the request asks for an event stream.
#[tokio::test]
async fn stream_parses_events_in_order() {
    let body = [
        ": keep-alive comment\n\n".to_string(),
        sse_frame("s", task_json("t", "submitted")),
        "data: \n\n".to_string(),
        sse_frame("s", json!({"kind": "status-update", "taskId": "t", "contextId": "ctx",
                              "status": {"state": "working"}, "final": false})),
        sse_frame("s", json!({"kind": "artifact-update", "taskId": "t", "contextId": "ctx",
                              "artifact": {"artifactId": "a", "parts": [{"kind": "text", "text": "chunk"}]},
                              "append": false, "lastChunk": true})),
        "event: message\nid: 7\nretry: 100\n".to_string()
            + &sse_frame("s", json!({"kind": "status-update", "taskId": "t", "contextId": "ctx",
                                     "status": {"state": "completed"}, "final": true})),
        "data: [DONE]\n\n".to_string(),
    ]
    .concat();
    let fake = Fake::start(move |_| Reply::sse(&body)).await;
    let stream = client()
        .stream_message(&fake.base, params("go"), Some(&A2aAuth::bearer("sse")))
        .await
        .unwrap();
    let events: Vec<StreamEvent> = tokio::time::timeout(WAIT, stream.map(Result::unwrap).collect())
        .await
        .unwrap();
    assert_eq!(events.len(), 4);
    assert!(matches!(&events[0], StreamEvent::Task(t) if t.status.state == TaskState::Submitted));
    assert!(
        matches!(&events[1], StreamEvent::StatusUpdate(s) if s.status.state == TaskState::Working)
    );
    assert!(matches!(&events[2], StreamEvent::ArtifactUpdate(a) if a.last_chunk == Some(true)));
    assert!(matches!(&events[3], StreamEvent::StatusUpdate(s) if s.is_final));

    let seen = &fake.seen()[0];
    assert_eq!(seen.body["method"], "message/stream");
    assert_eq!(seen.headers["accept"], "text/event-stream");
    assert_eq!(seen.headers["authorization"], "Bearer sse");
}

/// A JSON-RPC error inside the stream ends it with an `Rpc` error; undecodable event data is a
/// JSON error; a refused stream is an HTTP status error before any event.
#[tokio::test]
async fn stream_errors() {
    let mid_error = [
        sse_frame("s", task_json("t", "submitted")),
        format!(
            "data: {}\n\n",
            json!({"jsonrpc": "2.0", "id": "s", "error": {"code": -32603, "message": "boom"}})
        ),
        sse_frame("s", task_json("t", "completed")),
    ]
    .concat();
    let fake = Fake::start(move |seen| match seen.path.as_str() {
        "/mid" => Reply::sse(&mid_error),
        "/bad" => Reply::sse("data: {not json}\n\n"),
        _ => Reply::text(401, "who are you"),
    })
    .await;
    let client = client();

    let mut stream = client
        .stream_message(&format!("{}/mid", fake.base), params("x"), None)
        .await
        .unwrap();
    assert!(matches!(
        stream.next().await,
        Some(Ok(StreamEvent::Task(_)))
    ));
    let err = stream.next().await.unwrap().unwrap_err();
    assert!(
        matches!(err, A2aError::Rpc { code: -32603, ref message } if message == "boom"),
        "{err}"
    );
    assert!(stream.next().await.is_none(), "an error ends the stream");

    let mut bad = client
        .stream_message(&format!("{}/bad", fake.base), params("x"), None)
        .await
        .unwrap();
    assert!(matches!(bad.next().await, Some(Err(A2aError::Json(_)))));

    let refused = client
        .stream_message(&format!("{}/denied", fake.base), params("x"), None)
        .await;
    assert!(
        matches!(refused, Err(A2aError::HttpStatus { status: 401, ref body }) if body == "who are you"),
        "refused stream"
    );
}

/// A server that answers `message/stream` with a plain JSON-RPC error (for example because it
/// does not stream) must surface that error, not an empty stream.
#[tokio::test]
async fn stream_surfaces_a_plain_json_rpc_error() {
    let fake = Fake::start(|seen| {
        Reply::json(json!({"jsonrpc": "2.0", "id": seen.body["id"],
            "error": {"code": -32004, "message": "Streaming is not supported"}}))
    })
    .await;
    let outcome = match client().stream_message(&fake.base, params("x"), None).await {
        Err(err) => Err(err),
        Ok(stream) => {
            let items: Vec<_> = tokio::time::timeout(WAIT, stream.collect::<Vec<_>>())
                .await
                .unwrap();
            items.into_iter().find_map(Result::err).map_or(Ok(()), Err)
        }
    };
    let err = outcome.expect_err("the server's error must reach the caller");
    assert!(matches!(err, A2aError::Rpc { code: -32004, .. }), "{err}");
}

/// A server that answers too slowly fails with a timeout error after the configured time
/// instead of hanging; an address with nothing listening fails promptly.
#[tokio::test]
async fn timeouts_and_unreachable_servers() {
    let slow = Fake::start(|seen| Reply {
        delay: Duration::from_secs(5),
        ..Reply::json(rpc_ok(&seen.body["id"], task_json("t", "completed")))
    })
    .await;
    let impatient = A2aClient::new(A2aClientConfig {
        timeout: Duration::from_millis(200),
        ..A2aClientConfig::default()
    })
    .unwrap();
    let started = std::time::Instant::now();
    let err = impatient
        .send_message(&slow.base, &TransportProtocol::JsonRpc, params("x"), None)
        .await
        .unwrap_err();
    assert!(
        matches!(err, A2aError::Http(ref e) if e.is_timeout()),
        "{err}"
    );
    assert!(started.elapsed() < Duration::from_secs(4));

    // Bind and drop a listener to get a port with nothing behind it.
    let port = {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        listener.local_addr().unwrap().port()
    };
    let err = client()
        .discover_agent_card(&format!("http://127.0.0.1:{port}"), None)
        .await
        .unwrap_err();
    assert!(
        matches!(err, A2aError::Http(ref e) if e.is_connect()),
        "{err}"
    );
}

/// A server that answers `message/stream` with a single JSON-RPC result yields that one event.
#[tokio::test]
async fn stream_accepts_a_single_json_result() {
    let fake =
        Fake::start(|seen| Reply::json(rpc_ok(&seen.body["id"], task_json("one", "completed"))))
            .await;
    let stream = client()
        .stream_message(&fake.base, params("x"), None)
        .await
        .unwrap();
    let events: Vec<_> = tokio::time::timeout(WAIT, stream.collect::<Vec<_>>())
        .await
        .unwrap();
    assert_eq!(events.len(), 1);
    assert!(matches!(&events[0], Ok(StreamEvent::Task(t)) if t.id == "one"));
}
