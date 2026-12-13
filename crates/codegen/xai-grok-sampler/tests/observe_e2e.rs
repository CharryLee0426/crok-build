//! End to end: a sampler call against a fake OpenAI-compatible provider, observed by an installed
//! sink. Covers what the unit tests in `src/observe_tests.rs` stub out: the actor's retry loop
//! (one observation per HTTP attempt), the raw-stream taps reading the response id off real SSE
//! chunks, a multi-chunk streamed tool call, and side calls through `conversation_collect`.
//!
//! This binary installs its own process-wide sink, so it lives apart from the other test binaries.

use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::Duration;

use axum::Router;
use axum::body::Bytes;
use axum::http::StatusCode;
use axum::response::IntoResponse;
use axum::routing::post;
use serde_json::{Value, json};
use tokio::net::TcpListener;
use tokio::sync::mpsc;
use xai_grok_sampler::observe::{
    self, GenerationSink, HarnessEvent, ObservedCall, TurnEnd, TurnStart,
};
use xai_grok_sampler::{RequestId, RetryPolicy, SamplerActor, SamplerConfig, SamplingClient};
use xai_grok_sampling_types::{ConversationItem, ConversationRequest, ToolSpec};

/// Collects every call and harness event as the JSON line the bridge would read.
#[derive(Default)]
struct LineSink {
    calls: Mutex<Vec<String>>,
    events: Mutex<Vec<String>>,
}

impl GenerationSink for LineSink {
    fn record(&self, call: ObservedCall) {
        self.calls.lock().unwrap().push(call.to_json_line());
    }

    fn record_event(&self, event: HarnessEvent) {
        self.events.lock().unwrap().push(event.to_json_line());
    }
}

fn sink() -> &'static LineSink {
    static SINK: OnceLock<Arc<LineSink>> = OnceLock::new();
    SINK.get_or_init(|| {
        let sink = Arc::new(LineSink::default());
        assert!(observe::install_sink(sink.clone(), "  crok-e2e  "));
        observe::set_surface("tui");
        sink
    })
}

fn calls_for(conversation_id: &str) -> Vec<Value> {
    sink()
        .calls
        .lock()
        .unwrap()
        .iter()
        .map(|line| serde_json::from_str::<Value>(line).unwrap())
        .filter(|call| call["start"]["conversationId"] == conversation_id)
        .collect()
}

fn events_for(conversation_id: &str, kind: &str) -> Vec<Value> {
    sink()
        .events
        .lock()
        .unwrap()
        .iter()
        .map(|line| serde_json::from_str::<Value>(line).unwrap())
        .filter(|event| event["conversationId"] == conversation_id && event["type"] == kind)
        .collect()
}

fn chunk(choices: Value) -> String {
    json!({
        "id": "chatcmpl-e2e",
        "object": "chat.completion.chunk",
        "created": 1,
        "model": "fake-model-2026",
        "choices": choices,
    })
    .to_string()
}

/// A tool-call turn as a provider streams it: text, then the call's arguments split over three
/// chunks, then a usage-only chunk and `[DONE]`.
fn tool_call_turn_sse() -> String {
    let data = [
        chunk(json!([{
            "index": 0,
            "delta": { "role": "assistant", "content": "Let me read it." },
            "finish_reason": null
        }])),
        chunk(json!([{
            "index": 0,
            "delta": { "tool_calls": [{
                "index": 0, "id": "call_e2e", "type": "function",
                "function": { "name": "read_file", "arguments": "{\"pa" }
            }]},
            "finish_reason": null
        }])),
        chunk(json!([{
            "index": 0,
            "delta": { "tool_calls": [{ "index": 0, "function": { "arguments": "th\":\"src/" } }] },
            "finish_reason": null
        }])),
        chunk(json!([{
            "index": 0,
            "delta": { "tool_calls": [{ "index": 0, "function": { "arguments": "main.rs\"}" } }] },
            "finish_reason": "tool_calls"
        }])),
        json!({
            "id": "chatcmpl-e2e",
            "object": "chat.completion.chunk",
            "created": 1,
            "model": "fake-model-2026",
            "choices": [],
            "usage": {
                "prompt_tokens": 42,
                "completion_tokens": 7,
                "total_tokens": 49,
                "prompt_tokens_details": { "cached_tokens": 10 }
            }
        })
        .to_string(),
        "[DONE]".to_owned(),
    ];
    data.iter()
        .map(|line| format!("data: {line}\n\n"))
        .collect()
}

fn text_turn_sse(text: &str) -> String {
    [
        chunk(json!([{
            "index": 0,
            "delta": { "role": "assistant", "content": text },
            "finish_reason": "stop"
        }])),
        "[DONE]".to_owned(),
    ]
    .iter()
    .map(|line| format!("data: {line}\n\n"))
    .collect()
}

/// What the fake provider answers, by request number (0-based).
type Script = Arc<dyn Fn(u32) -> (StatusCode, String) + Send + Sync>;

struct FakeProvider {
    base_url: String,
    requests: Arc<Mutex<Vec<Value>>>,
}

async fn fake_provider(script: Script) -> FakeProvider {
    let requests = Arc::new(Mutex::new(Vec::new()));
    let seen = Arc::clone(&requests);
    let count = Arc::new(AtomicU32::new(0));
    let app = Router::new().route(
        "/v1/chat/completions",
        post(move |body: Bytes| {
            let seen = Arc::clone(&seen);
            let script = Arc::clone(&script);
            let n = count.fetch_add(1, Ordering::SeqCst);
            async move {
                seen.lock()
                    .unwrap()
                    .push(serde_json::from_slice(&body).unwrap_or(Value::Null));
                let (status, body) = script(n);
                let content_type = if status.is_success() {
                    "text/event-stream"
                } else {
                    "application/json"
                };
                (status, [("content-type", content_type)], body).into_response()
            }
        }),
    );
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    tokio::spawn(async move {
        let _ = axum::serve(listener, app).await;
    });
    FakeProvider {
        base_url: format!("http://{addr}/v1"),
        requests,
    }
}

fn config(base_url: &str) -> SamplerConfig {
    SamplerConfig {
        api_key: Some("fake-key".into()),
        base_url: base_url.to_owned(),
        model: "fake-model".into(),
        max_completion_tokens: Some(1024),
        context_window: 128_000,
        max_retries: Some(2),
        idle_timeout_secs: Some(10),
        ..Default::default()
    }
}

fn request(session_id: &str, conv_id: &str) -> ConversationRequest {
    ConversationRequest {
        items: vec![
            ConversationItem::system("You are crok."),
            ConversationItem::user("Open main.rs"),
        ],
        tools: vec![ToolSpec {
            name: "read_file".into(),
            description: Some("Read a file".into()),
            parameters: json!({"type":"object","properties":{"path":{"type":"string"}}}),
        }],
        x_grok_session_id: Some(session_id.to_owned()),
        x_grok_conv_id: Some(conv_id.to_owned()),
        x_grok_req_id: Some("prompt-e2e".to_owned()),
        ..Default::default()
    }
}

/// A main-loop turn through the sampler actor: the streamed tool call is reassembled, and its one
/// observation names the turn's span, the session's title and tags, the provider by host, and the
/// response id and model read off the raw chunks.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn an_actor_turn_with_a_streamed_tool_call_is_observed_under_its_turn() {
    sink();
    let provider = fake_provider(Arc::new(|_| (StatusCode::OK, tool_call_turn_sse()))).await;
    observe::register_session("e2e-turn", None, None);
    observe::set_session_title("e2e-turn", "  Read main  ");
    observe::set_session_tag("e2e-turn", "repo", "me/proj");
    let turn = observe::begin_turn(TurnStart {
        session_id: "e2e-turn",
        turn_index: Some(0),
        model: Some("fake-model"),
        permission_mode: Some("default"),
    })
    .expect("a sink is installed");
    let span = turn.span().clone();

    let (event_tx, _event_rx) = mpsc::unbounded_channel();
    let handle = SamplerActor::spawn(config(&provider.base_url), RetryPolicy::default(), event_tx);
    let (response, _metrics) = handle
        .submit_and_collect(
            RequestId::from("e2e-turn-1"),
            request("e2e-turn", "e2e-turn"),
        )
        .await
        .expect("the turn completes");
    turn.end(TurnEnd::Completed, None);

    let assistant = response.assistant().expect("an assistant reply");
    assert_eq!(assistant.content.as_ref(), "Let me read it.");
    let call = assistant.tool_calls.first().expect("one tool call");
    assert_eq!(call.id.as_ref(), "call_e2e");
    assert_eq!(call.arguments.as_ref(), r#"{"path":"src/main.rs"}"#);

    let sent = provider.requests.lock().unwrap().clone();
    assert_eq!(sent.len(), 1);
    assert_eq!(sent[0]["stream"], true);
    assert_eq!(sent[0]["tools"][0]["function"]["name"], "read_file");

    let calls = calls_for("e2e-turn");
    assert_eq!(calls.len(), 1, "{calls:?}");
    let record = &calls[0];
    let start = &record["start"];
    assert_eq!(
        start["agentName"], "crok-e2e",
        "the installed name, trimmed"
    );
    assert_eq!(start["conversationTitle"], "Read main");
    assert_eq!(start["model"]["provider"], "127.0.0.1");
    assert_eq!(start["model"]["name"], "fake-model");
    assert_eq!(start["tags"]["call_kind"], "turn");
    assert_eq!(start["tags"]["backend"], "chat_completions");
    assert_eq!(start["tags"]["surface"], "tui");
    assert_eq!(start["tags"]["repo"], "me/proj");
    assert_eq!(start["metadata"]["crok.call_path"], "turn");
    assert_eq!(start["metadata"]["crok.request_id"], "prompt-e2e");
    assert_eq!(start["systemPrompt"], "You are crok.");
    assert_eq!(start["maxTokens"], 1024, "the configured default");
    assert_eq!(record["parent"]["traceId"], span.trace_id.as_str());
    assert_eq!(record["parent"]["spanId"], span.span_id.as_str());
    assert!(record["firstTokenAtMs"].as_i64().is_some());

    let result = &record["result"];
    assert_eq!(result["responseId"], "chatcmpl-e2e");
    assert_eq!(result["responseModel"], "fake-model-2026");
    assert_eq!(result["input"][0]["parts"][0]["text"], "Open main.rs");
    let parts = result["output"][0]["parts"].as_array().unwrap();
    assert_eq!(parts.len(), 2, "{parts:?}");
    assert_eq!(parts[0]["text"], "Let me read it.");
    assert_eq!(parts[1]["toolCall"]["id"], "call_e2e");
    assert_eq!(
        parts[1]["toolCall"]["inputJSON"],
        r#"{"path":"src/main.rs"}"#
    );
    assert_eq!(result["usage"]["inputTokens"], 42);
    assert_eq!(result["usage"]["outputTokens"], 7);
    assert_eq!(result["usage"]["cacheReadInputTokens"], 10);
    assert!(record.get("error").is_none());

    let turns = events_for("e2e-turn", "turn");
    assert_eq!(turns.len(), 1);
    assert_eq!(turns[0]["span"]["spanId"], span.span_id.as_str());
    assert_eq!(turns[0]["attributes"]["crok.model_calls"], 1);
    assert_eq!(turns[0]["attributes"]["crok.permission_mode"], "default");
    assert_eq!(turns[0]["tags"]["surface"], "tui");
}

/// A request the actor retries is observed once per HTTP attempt: the refused attempt with its
/// status, then the one that answered.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn each_retried_attempt_is_its_own_observation() {
    sink();
    let provider = fake_provider(Arc::new(|n| {
        if n == 0 {
            (
                StatusCode::SERVICE_UNAVAILABLE,
                json!({"error": {"message": "overloaded", "type": "server_error"}}).to_string(),
            )
        } else {
            (StatusCode::OK, text_turn_sse("Recovered."))
        }
    }))
    .await;
    let (event_tx, _event_rx) = mpsc::unbounded_channel();
    let handle = SamplerActor::spawn(config(&provider.base_url), RetryPolicy::default(), event_tx);
    let (response, _metrics) = tokio::time::timeout(
        Duration::from_secs(20),
        handle.submit_and_collect(
            RequestId::from("e2e-retry-1"),
            request("e2e-retry", "e2e-retry"),
        ),
    )
    .await
    .expect("the retry finishes in time")
    .expect("the second attempt completes");
    assert_eq!(response.assistant().unwrap().content.as_ref(), "Recovered.");
    assert_eq!(provider.requests.lock().unwrap().len(), 2);

    let calls = calls_for("e2e-retry");
    assert_eq!(calls.len(), 2, "{calls:?}");
    assert_eq!(calls[0]["error"]["statusCode"], 503);
    assert!(calls[0]["result"]["output"].as_array().unwrap().is_empty());
    assert!(calls[1].get("error").is_none());
    assert_eq!(
        calls[1]["result"]["output"][0]["parts"][0]["text"],
        "Recovered."
    );
    assert_ne!(
        calls[0]["start"]["id"], calls[1]["start"]["id"],
        "each attempt is its own generation"
    );
}

/// A side call through `conversation_collect` is named by its synthetic conversation id and filed
/// under its session; a refused one keeps the provider's status.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn side_calls_are_named_by_kind_and_a_refusal_keeps_its_status() {
    sink();
    let answering = fake_provider(Arc::new(|_| (StatusCode::OK, text_turn_sse("A title")))).await;
    let client = SamplingClient::new(config(&answering.base_url)).unwrap();
    let conv_id = format!("title-{}", uuid::Uuid::new_v4());
    let response = client
        .conversation_collect(request("e2e-side", &conv_id))
        .await
        .expect("the side call completes");
    assert_eq!(response.assistant().unwrap().content.as_ref(), "A title");

    let refusing = fake_provider(Arc::new(|_| {
        (
            StatusCode::BAD_REQUEST,
            json!({"error": {"message": "bad tools", "type": "invalid_request_error"}}).to_string(),
        )
    }))
    .await;
    let client = SamplingClient::new(config(&refusing.base_url)).unwrap();
    let recap = format!("recap-{}", uuid::Uuid::new_v4());
    assert!(
        client
            .conversation_collect(request("e2e-side", &recap))
            .await
            .is_err()
    );

    let calls = calls_for("e2e-side");
    assert_eq!(calls.len(), 2, "{calls:?}");
    assert_eq!(calls[0]["start"]["agentName"], "crok-e2e/title");
    assert_eq!(calls[0]["start"]["tags"]["call_kind"], "title");
    assert_eq!(calls[0]["start"]["metadata"]["crok.call_path"], "side_call");
    assert_eq!(calls[0]["result"]["responseId"], "chatcmpl-e2e");
    assert!(
        calls[0].get("parent").is_none(),
        "no turn is running for this session"
    );
    assert_eq!(calls[1]["start"]["agentName"], "crok-e2e/recap");
    assert_eq!(calls[1]["error"]["statusCode"], 400);
    assert!(
        calls[1]["error"]["message"]
            .as_str()
            .unwrap()
            .contains("bad tools")
    );
}
