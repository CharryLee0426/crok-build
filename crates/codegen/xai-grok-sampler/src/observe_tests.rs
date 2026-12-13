use std::sync::{Arc, Mutex, OnceLock};

use futures_util::StreamExt;
use futures_util::stream;
use serde_json::Value;
use xai_grok_sampling_types::{
    ApiBackend, ConversationItem, ConversationRequest, ConversationResponse, StopReason,
    TokenUsage, ToolCall, ToolSpec, rs,
};

use super::*;
use crate::config::SamplerConfig;
use crate::events::SamplingEvent;
use crate::metrics::InferenceLatencyStats;
use crate::types::RequestId;

/// The process-wide sink every test in this file records into; tests tell their calls apart by session id.
/// The second list holds the harness events (turns, tool runs, steps, scores, ratings, guard checks).
struct TestSink(Mutex<Vec<String>>, Mutex<Vec<String>>);

thread_local! {
    /// Switches the shared sink off for one test's thread only, so tests running beside it still record.
    static SWITCHED_OFF: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}

impl GenerationSink for TestSink {
    fn record(&self, call: ObservedCall) {
        self.0.lock().unwrap().push(call.to_json_line());
    }

    fn record_event(&self, event: HarnessEvent) {
        self.1.lock().unwrap().push(event.to_json_line());
    }

    fn is_active(&self) -> bool {
        !SWITCHED_OFF.get()
    }
}

fn sink() -> &'static TestSink {
    static TEST_SINK: OnceLock<Arc<TestSink>> = OnceLock::new();
    TEST_SINK.get_or_init(|| {
        let sink = Arc::new(TestSink(Mutex::new(Vec::new()), Mutex::new(Vec::new())));
        install_sink(sink.clone(), "crok");
        sink
    })
}

fn records_for(conversation_id: &str) -> Vec<Value> {
    sink()
        .0
        .lock()
        .unwrap()
        .iter()
        .map(|line| serde_json::from_str::<Value>(line).unwrap())
        .filter(|record| record["start"]["conversationId"] == conversation_id)
        .collect()
}

fn events_for(conversation_id: &str) -> Vec<Value> {
    sink()
        .1
        .lock()
        .unwrap()
        .iter()
        .map(|line| serde_json::from_str::<Value>(line).unwrap())
        .filter(|event| event["conversationId"] == conversation_id)
        .collect()
}

fn events_of(conversation_id: &str, kind: &str) -> Vec<Value> {
    events_for(conversation_id)
        .into_iter()
        .filter(|event| event["type"] == kind)
        .collect()
}

fn anthropic_client() -> SamplingClient {
    SamplingClient::new(SamplerConfig {
        api_key: Some("test-key".to_owned()),
        base_url: "https://api.anthropic.com/v1".to_owned(),
        model: "claude-test".to_owned(),
        api_backend: ApiBackend::Messages,
        context_window: 200_000,
        ..Default::default()
    })
    .unwrap()
}

fn turn_request(session_id: &str) -> ConversationRequest {
    let read_file = ToolCall {
        id: "call_1".into(),
        name: "read_file".to_owned(),
        arguments: r#"{"path":"a.rs"}"#.into(),
    };
    ConversationRequest {
        items: vec![
            ConversationItem::system("You are crok."),
            ConversationItem::user("Why does the test fail?"),
            ConversationItem::assistant_tool_calls(vec![read_file]),
            ConversationItem::tool_result("call_1", "fn main() {}"),
        ],
        tools: vec![ToolSpec {
            name: "read_file".to_owned(),
            description: Some("Read a file".to_owned()),
            parameters: serde_json::json!({"type": "object"}),
        }],
        x_grok_conv_id: Some(session_id.to_owned()),
        x_grok_session_id: Some(session_id.to_owned()),
        x_grok_req_id: Some("prompt-1".to_owned()),
        x_grok_turn_idx: Some("3".to_owned()),
        reasoning_effort: Some(xai_grok_sampling_types::ReasoningEffort::High),
        ..Default::default()
    }
}

fn response(text: &str) -> ConversationResponse {
    let reasoning = rs::ReasoningItem {
        id: "rs_1".to_owned(),
        summary: Vec::new(),
        content: Some(vec![rs::ReasoningTextContent {
            text: "The fixture is missing.".to_owned(),
        }]),
        encrypted_content: None,
        status: None,
    };
    let mut assistant = ConversationItem::assistant_with_model(text, "claude-test-20261001");
    if let ConversationItem::Assistant(a) = &mut assistant {
        a.tool_calls.push(ToolCall {
            id: "call_2".into(),
            name: "edit_file".to_owned(),
            arguments: "{}".into(),
        });
    }
    ConversationResponse {
        items: vec![ConversationItem::Reasoning(reasoning), assistant],
        stop_reason: Some(StopReason::ToolCalls),
        usage: Some(TokenUsage {
            prompt_tokens: 1_200,
            completion_tokens: 80,
            total_tokens: 1_280,
            reasoning_tokens: 20,
            cached_prompt_tokens: 1_000,
            cache_creation_prompt_tokens: 150,
        }),
        cost_usd_ticks: None,
        message_chunks_emitted: 1,
        doom_loop_signals: Vec::new(),
        stop_message: None,
        message_id: Some("msg_123".to_owned()),
        raw_stop_reason: Some("tool_use".to_owned()),
        stop_sequence: None,
    }
}

async fn run_turn(client: &SamplingClient, request: &ConversationRequest, path: CallPath) {
    run_with(client, request, path, response("Found it.")).await;
}

async fn run_with(
    client: &SamplingClient,
    request: &ConversationRequest,
    path: CallPath,
    response: ConversationResponse,
) {
    let observation = Observation::start(client, request, path);
    assert!(observation.is_some(), "a sink is installed");
    let events = stream::iter(vec![
        SamplingEvent::FirstToken {
            request_id: RequestId::from("r"),
        },
        SamplingEvent::Completed {
            request_id: RequestId::from("r"),
            response: Box::new(response),
            metrics: InferenceLatencyStats::default(),
        },
    ]);
    let _: Vec<_> = watch(observation, events).collect().await;
}

fn client(base_url: &str, model: &str, api_backend: ApiBackend, one_hour: bool) -> SamplingClient {
    SamplingClient::new(SamplerConfig {
        api_key: Some("test-key".to_owned()),
        base_url: base_url.to_owned(),
        model: model.to_owned(),
        api_backend,
        context_window: 200_000,
        anthropic: one_hour.then(xai_grok_sampling_types::AnthropicOptions::default),
        ..Default::default()
    })
    .unwrap()
}

#[tokio::test]
async fn a_completed_turn_records_new_input_output_and_inclusive_usage() {
    sink();
    let client = anthropic_client();
    run_turn(&client, &turn_request("obs-turn"), CallPath::Turn).await;

    let records = records_for("obs-turn");
    assert_eq!(records.len(), 1, "{records:?}");
    let record = &records[0];
    let start = &record["start"];
    assert_eq!(record["type"], "generation");
    assert_eq!(start["mode"], "STREAM");
    assert_eq!(start["agentName"], "crok");
    assert_eq!(start["model"]["provider"], "anthropic");
    assert_eq!(start["model"]["name"], "claude-test");
    assert_eq!(start["systemPrompt"], "You are crok.");
    assert_eq!(start["thinkingEnabled"], true);
    assert_eq!(start["tools"][0]["name"], "read_file");
    assert_eq!(start["tools"][0]["inputSchemaJSON"], r#"{"type":"object"}"#);
    assert_eq!(start["tags"]["call_kind"], "turn");
    assert_eq!(start["tags"]["backend"], "messages");
    assert_eq!(start["metadata"]["crok.request_id"], "prompt-1");
    assert_eq!(start["metadata"]["crok.turn_index"], "3");
    assert_eq!(start["metadata"]["crok.reasoning_effort"], "high");
    assert!(start["id"].as_str().unwrap().starts_with("gen_"));
    assert!(record["firstTokenAtMs"].as_i64().unwrap() >= start["startedAtMs"].as_i64().unwrap());

    // Only what was added since the model last spoke: the tool result, named after its call.
    let result = &record["result"];
    let input = result["input"].as_array().unwrap();
    assert_eq!(input.len(), 1, "{input:?}");
    assert_eq!(input[0]["role"], "tool");
    assert_eq!(input[0]["parts"][0]["type"], "tool_result");
    assert_eq!(input[0]["parts"][0]["toolResult"]["toolCallId"], "call_1");
    assert_eq!(input[0]["parts"][0]["toolResult"]["name"], "read_file");
    assert_eq!(
        input[0]["parts"][0]["toolResult"]["content"],
        "fn main() {}"
    );

    let parts = result["output"][0]["parts"].as_array().unwrap();
    let kinds: Vec<&str> = parts.iter().map(|p| p["type"].as_str().unwrap()).collect();
    assert_eq!(kinds, ["thinking", "text", "tool_call"]);
    assert_eq!(parts[2]["toolCall"]["name"], "edit_file");
    assert_eq!(result["responseId"], "msg_123");
    assert_eq!(result["responseModel"], "claude-test-20261001");
    assert_eq!(result["stopReason"], "tool_use");
    assert_eq!(result["usage"]["inputTokens"], 1_200);
    assert_eq!(result["usage"]["cacheReadInputTokens"], 1_000);
    assert_eq!(result["usage"]["cacheWriteInputTokens"], 150);
    assert_eq!(result["usage"]["reasoningTokens"], 20);
    assert_eq!(result["usage"]["inputSemantics"], "inclusive");
    assert!(record.get("error").is_none());
    // `claude-test` has no standard price, so the span says nothing about cost.
    assert_eq!(
        record["spanAttributes"],
        serde_json::json!({"crok.backend": "messages"})
    );
}

#[tokio::test]
async fn a_priced_call_reports_its_standard_cost_at_the_cache_lifetime_it_wrote() {
    sink();
    // The response names `claude-test-20261001`, which no list prices, so the requested model is.
    let five_minutes = client(
        "https://api.anthropic.com/v1",
        "claude-sonnet-5-5",
        ApiBackend::Messages,
        false,
    );
    run_turn(&five_minutes, &turn_request("obs-cost-5m"), CallPath::Turn).await;
    let one_hour = client(
        "https://api.anthropic.com/v1",
        "claude-sonnet-5-5",
        ApiBackend::Messages,
        true,
    );
    run_turn(&one_hour, &turn_request("obs-cost-1h"), CallPath::Turn).await;

    // 50 uncached input at $2, 1,000 cache reads at $0.10, 150 writes at $2.50 (5 min) or $4 (1 h),
    // 80 output at $10, per million tokens.
    let span = |id| records_for(id)[0]["spanAttributes"].clone();
    assert_eq!(span("obs-cost-5m")["crok.cost.source"], "list_price");
    let usd = |id| span(id)["crok.cost.usd"].as_f64().unwrap();
    assert!(
        (usd("obs-cost-5m") - 0.001_375).abs() < 1e-12,
        "{}",
        usd("obs-cost-5m")
    );
    assert!(
        (usd("obs-cost-1h") - 0.001_6).abs() < 1e-12,
        "{}",
        usd("obs-cost-1h")
    );
}

#[tokio::test]
async fn a_provider_reported_cost_wins_over_the_list_price() {
    sink();
    let openrouter = client(
        "https://openrouter.ai/api/v1",
        "anthropic/claude-sonnet-5-5",
        ApiBackend::OpenRouter,
        false,
    );
    let mut billed = response("Found it.");
    billed.cost_usd_ticks = Some(123_400_000);
    run_with(
        &openrouter,
        &turn_request("obs-cost-billed"),
        CallPath::Turn,
        billed,
    )
    .await;

    let span = &records_for("obs-cost-billed")[0]["spanAttributes"];
    assert_eq!(span["crok.backend"], "openrouter");
    assert_eq!(span["crok.cost.source"], "provider");
    assert!((span["crok.cost.usd"].as_f64().unwrap() - 0.012_34).abs() < 1e-12);
    assert!(span.get("crok.cancelled").is_none());
}

#[tokio::test]
async fn a_codex_call_is_estimated_at_the_openai_price() {
    sink();
    let codex = client(
        "https://chatgpt.com/backend-api/codex",
        "gpt-5.3-codex",
        ApiBackend::OpenAiCodex,
        false,
    );
    run_turn(&codex, &turn_request("obs-cost-codex"), CallPath::Turn).await;

    let record = &records_for("obs-cost-codex")[0];
    assert_eq!(record["start"]["model"]["provider"], "openai");
    let span = &record["spanAttributes"];
    assert_eq!(span["crok.backend"], "openai_codex");
    // 50 at $1.75, 1,000 at $0.175, 150 at $1.75, 80 at $14 per million tokens.
    assert!((span["crok.cost.usd"].as_f64().unwrap() - 0.001_645).abs() < 1e-12);
}

#[tokio::test]
async fn a_first_prompt_sends_the_user_message_and_keeps_the_system_prompt_apart() {
    sink();
    let client = anthropic_client();
    let mut request = turn_request("obs-first");
    request.items.truncate(2);
    run_turn(&client, &request, CallPath::Turn).await;

    let records = records_for("obs-first");
    let input = records[0]["result"]["input"].as_array().unwrap();
    assert_eq!(input.len(), 1);
    assert_eq!(input[0]["role"], "user");
    assert_eq!(input[0]["parts"][0]["text"], "Why does the test fail?");
    assert_eq!(records[0]["start"]["systemPrompt"], "You are crok.");
}

#[tokio::test]
async fn a_send_error_keeps_the_status_and_a_dropped_stream_is_recorded_as_cancelled() {
    sink();
    let client = anthropic_client();
    let request = turn_request("obs-errors");
    let observation = Observation::start(&client, &request, CallPath::Turn);
    record_send_error(
        observation,
        &xai_grok_sampling_types::SamplingError::Api {
            status: reqwest::StatusCode::TOO_MANY_REQUESTS,
            message: "slow down".to_owned(),
            model_metadata: None,
            retry_after_secs: None,
            should_retry: None,
            error_code: None,
        },
    );
    let observation = Observation::start(&client, &request, CallPath::Turn);
    let events = watch(observation, stream::pending::<SamplingEvent>());
    drop(events);

    let records = records_for("obs-errors");
    assert_eq!(records.len(), 2);
    assert_eq!(records[0]["error"]["statusCode"], 429);
    assert!(
        records[0]["error"]["message"]
            .as_str()
            .unwrap()
            .contains("slow down")
    );
    assert_eq!(records[0]["result"]["input"].as_array().unwrap().len(), 1);
    assert!(
        records[1]["error"]["message"]
            .as_str()
            .unwrap()
            .starts_with("cancelled")
    );
    assert!(records[1]["result"].get("usage").is_none());
    // Only the cancelled one says so: a failure carries no flag.
    assert!(records[0]["spanAttributes"].get("crok.cancelled").is_none());
    assert_eq!(records[1]["spanAttributes"]["crok.cancelled"], true);
    assert!(records[1]["spanAttributes"].get("crok.cost.usd").is_none());
}

#[tokio::test]
async fn a_side_call_is_named_by_its_kind_and_filed_under_its_session() {
    sink();
    let client = anthropic_client();
    let mut request = turn_request("obs-side");
    request.x_grok_conv_id = Some(format!("recap-{}", uuid::Uuid::new_v4()));
    run_turn(&client, &request, CallPath::SideCall).await;

    let records = records_for("obs-side");
    assert_eq!(records[0]["start"]["agentName"], "crok/recap");
    assert_eq!(records[0]["start"]["tags"]["call_kind"], "recap");
    assert_eq!(
        records[0]["start"]["metadata"]["crok.call_path"],
        "side_call"
    );
}

#[tokio::test]
async fn a_sub_agent_links_its_first_turn_to_the_parent_turn_that_spawned_it() {
    sink();
    let client = anthropic_client();
    register_session("obs-parent", None, None);
    set_session_title("obs-parent", "Fix the flaky test");
    register_session("obs-child", Some("explore"), Some("obs-parent"));
    run_turn(&client, &turn_request("obs-parent"), CallPath::Turn).await;
    run_turn(&client, &turn_request("obs-child"), CallPath::Turn).await;
    run_turn(&client, &turn_request("obs-child"), CallPath::Turn).await;

    let parent = records_for("obs-parent");
    assert_eq!(
        parent[0]["start"]["conversationTitle"],
        "Fix the flaky test"
    );
    let parent_id = parent[0]["start"]["id"].clone();
    let child = records_for("obs-child");
    assert_eq!(child.len(), 2);
    assert_eq!(child[0]["start"]["agentName"], "crok/explore");
    assert_eq!(child[0]["start"]["tags"]["call_kind"], "subagent_turn");
    assert_eq!(
        child[0]["start"]["conversationTitle"],
        "explore sub-agent · Fix the flaky test"
    );
    assert_eq!(
        child[0]["start"]["parentGenerationIds"],
        serde_json::json!([parent_id])
    );
    assert!(child[1]["start"].get("parentGenerationIds").is_none());
    assert_eq!(
        child[0]["start"]["metadata"]["crok.parent_session_id"],
        "obs-parent"
    );
}

#[test]
fn a_switched_off_sink_gets_no_calls_but_sessions_are_still_registered() {
    sink();
    let client = anthropic_client();
    let request = turn_request("obs-switched-off");
    SWITCHED_OFF.set(true);
    register_session("obs-switched-off", None, None);
    set_session_title("obs-switched-off", "Kept for later");
    let observation = Observation::start(&client, &request, CallPath::Turn);
    SWITCHED_OFF.set(false);
    assert!(observation.is_none(), "nothing is snapshotted while off");
    assert!(records_for("obs-switched-off").is_empty());

    // Switched back on, the next call carries the title registered while it was off
    let observation = Observation::start(&client, &request, CallPath::Turn);
    assert_eq!(
        observation.map(|o| o.call.conversation_title),
        Some(Some("Kept for later".to_owned()))
    );
}

const SAMPLED_TRACEPARENT: &str = "00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01";

/// The caller's trace context, as crok's turns send it.
#[derive(Debug)]
struct SampledTraceparent;

impl crate::config::HeaderInjector for SampledTraceparent {
    fn inject(&self, headers: &mut reqwest::header::HeaderMap) {
        headers.insert(
            "traceparent",
            reqwest::header::HeaderValue::from_static(SAMPLED_TRACEPARENT),
        );
    }
}

/// Stands in for a Messages endpoint: keeps each request's `traceparent`, then refuses the request.
async fn messages_endpoint() -> (String, Arc<Mutex<Vec<Option<String>>>>) {
    use axum::{Router, http::HeaderMap, http::StatusCode, routing::post};

    let seen = Arc::new(Mutex::new(Vec::new()));
    let kept = Arc::clone(&seen);
    let app = Router::new().route(
        "/v1/messages",
        post(move |headers: HeaderMap| {
            let kept = Arc::clone(&kept);
            async move {
                kept.lock().unwrap().push(
                    headers
                        .get("traceparent")
                        .and_then(|value| value.to_str().ok())
                        .map(str::to_owned),
                );
                (
                    StatusCode::BAD_REQUEST,
                    r#"{"type":"error","error":{"type":"invalid_request_error","message":"stand-in"}}"#,
                )
            }
        }),
    );
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    tokio::spawn(async move {
        let _ = axum::serve(listener, app).await;
    });
    (format!("http://{addr}/v1"), seen)
}

fn messages_client(
    base_url: &str,
    anthropic: Option<xai_grok_sampling_types::AnthropicOptions>,
    header_injector: Option<crate::config::SharedHeaderInjector>,
) -> SamplingClient {
    SamplingClient::new(SamplerConfig {
        api_key: Some("test-key".to_owned()),
        base_url: base_url.to_owned(),
        model: "claude-test".to_owned(),
        api_backend: ApiBackend::Messages,
        context_window: 200_000,
        anthropic,
        header_injector,
        ..Default::default()
    })
    .unwrap()
}

#[tokio::test]
async fn a_recorded_call_to_anthropic_goes_out_unsampled_so_claude_platform_does_not_report_it_again()
 {
    sink();
    let (base_url, seen) = messages_endpoint().await;
    let anthropic = Some(Default::default());
    let traced = messages_client(&base_url, anthropic, Some(Arc::new(SampledTraceparent)));
    let untraced = messages_client(&base_url, anthropic, None);
    let other_host = messages_client(&base_url, None, Some(Arc::new(SampledTraceparent)));

    let _ = traced
        .conversation_collect(turn_request("platform-traced"))
        .await;
    let _ = untraced
        .conversation_collect(turn_request("platform-untraced"))
        .await;
    let _ = other_host
        .conversation_collect(turn_request("platform-other-host"))
        .await;
    SWITCHED_OFF.set(true);
    let _ = traced
        .conversation_collect(turn_request("platform-not-recorded"))
        .await;
    SWITCHED_OFF.set(false);

    let seen = seen.lock().unwrap().clone();
    assert_eq!(seen.len(), 4, "one request per call: {seen:?}");
    assert_eq!(
        seen[0].as_deref(),
        Some("00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-00"),
        "the caller's trace, no longer sampled"
    );
    let added = seen[1]
        .as_deref()
        .expect("added where the caller sent none");
    assert!(
        added.starts_with("00-") && added.ends_with("-00"),
        "{added}"
    );
    assert_eq!(
        seen[2].as_deref(),
        Some(SAMPLED_TRACEPARENT),
        "another Messages host is left alone"
    );
    assert_eq!(
        seen[3].as_deref(),
        Some(SAMPLED_TRACEPARENT),
        "a call no sink records keeps its Claude Platform span"
    );
    assert_eq!(records_for("platform-traced").len(), 1);
    assert!(records_for("platform-not-recorded").is_empty());
    // The dashboards count a call's own span in Claude Platform's place only when it says so.
    let unsampled = |id| {
        records_for(id)[0]["spanAttributes"]
            .get("crok.unsampled")
            .cloned()
    };
    assert_eq!(unsampled("platform-traced"), Some(Value::Bool(true)));
    assert_eq!(unsampled("platform-untraced"), Some(Value::Bool(true)));
    assert_eq!(
        unsampled("platform-other-host"),
        None,
        "another host's span is not the call's only trace"
    );
}

#[tokio::test]
async fn an_unsampled_call_carries_the_counts_its_ratios_need_under_claude_platforms_names() {
    sink();
    let client = anthropic_client();
    for (id, unsample) in [("obs-unsampled", true), ("obs-sampled", false)] {
        let request = turn_request(id);
        let observation = Observation::start(&client, &request, CallPath::Turn);
        // What `SamplingClient::post` does for Anthropic's endpoint while the request is built.
        send_recorded(&observation, async {
            if unsample {
                unsample_if_recorded(&mut reqwest::header::HeaderMap::new());
            }
        })
        .await;
        let events = stream::iter(vec![SamplingEvent::Completed {
            request_id: RequestId::from("r"),
            response: Box::new(response("Found it.")),
            metrics: InferenceLatencyStats::default(),
        }]);
        let _: Vec<_> = watch(observation, events).collect().await;
    }

    let span = |id| records_for(id)[0]["spanAttributes"].clone();
    let unsampled = span("obs-unsampled");
    assert_eq!(unsampled["crok.unsampled"], true);
    assert_eq!(unsampled["gen_ai.usage.cache_read.input_tokens"], 1_000);
    assert_eq!(unsampled["gen_ai.usage.reasoning.output_tokens"], 20);
    assert_eq!(
        span("obs-sampled"),
        serde_json::json!({"crok.backend": "messages"}),
        "Claude Platform's own span has these"
    );
}

#[test]
fn unsampling_keeps_the_trace_and_parent_ids_and_mints_them_for_a_missing_or_broken_header() {
    assert_eq!(
        unsampled_traceparent(Some(SAMPLED_TRACEPARENT)),
        "00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-00"
    );
    assert_eq!(
        unsampled_traceparent(Some(
            "00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-03"
        )),
        "00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-02",
        "only the sampled flag is cleared"
    );
    for broken in [
        None,
        Some("not-a-traceparent"),
        Some("00-00000000000000000000000000000000-b7ad6b7169203331-01"),
        Some("00-0AF7651916CD43DD8448EB211C80319C-b7ad6b7169203331-01"),
        Some("00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-+1"),
        Some("01-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01-ff"),
    ] {
        let fresh = unsampled_traceparent(broken);
        let parts = fresh.split('-').collect::<Vec<_>>();
        assert!(
            matches!(parts[..], ["00", trace_id, parent_id, "00"]
                if is_w3c_id(trace_id, 32) && is_w3c_id(parent_id, 16)),
            "{broken:?} gave {fresh}"
        );
        assert!(
            !fresh.contains("0af7651916cd43dd8448eb211c80319c"),
            "{broken:?} is not reused"
        );
    }
}

#[test]
fn side_call_kinds_come_from_synthetic_conversation_ids() {
    let uuid = uuid::Uuid::new_v4();
    assert_eq!(
        side_call_kind(Some(&format!("turn-summary-{uuid}")), Some("s"), None),
        "turn-summary"
    );
    assert_eq!(
        side_call_kind(Some(&format!("dream-v2-{uuid}")), None, None),
        "dream-v2"
    );
    assert_eq!(side_call_kind(Some("s"), Some("s"), None), "side");
    assert_eq!(side_call_kind(Some("btw-test"), Some("s"), None), "side");
    assert_eq!(side_call_kind(None, Some("s"), None), "side");
    assert_eq!(side_call_kind(Some(&format!("{uuid}")), None, None), "side");
    // A call that keeps the session's conversation id (for the prompt cache) is named by its request id.
    assert_eq!(
        side_call_kind(Some("s"), Some("s"), Some(&format!("xai-goal-eval-{uuid}"))),
        "goal-eval"
    );
    assert_eq!(
        side_call_kind(Some(&format!("title-{uuid}")), Some("s"), Some("r1")),
        "title"
    );
    assert_eq!(side_call_kind(Some("s"), Some("s"), Some("r1")), "side");
}

#[test]
fn providers_are_named_by_host_then_backend() {
    assert_eq!(
        provider_name(&ApiBackend::Messages, "https://api.anthropic.com/v1"),
        "anthropic"
    );
    assert_eq!(
        provider_name(&ApiBackend::ChatCompletions, "https://api.x.ai/v1"),
        "xai"
    );
    assert_eq!(
        provider_name(&ApiBackend::OpenRouter, "https://openrouter.ai/api/v1"),
        "openrouter"
    );
    assert_eq!(
        provider_name(&ApiBackend::Messages, "https://api.deepseek.com/anthropic"),
        "deepseek"
    );
    assert_eq!(
        provider_name(&ApiBackend::Glm, "https://open.bigmodel.cn/api/paas/v4"),
        "zai"
    );
    assert_eq!(
        provider_name(&ApiBackend::ChatCompletions, "http://127.0.0.1:8080/v1"),
        "127.0.0.1"
    );
    assert_eq!(
        provider_name(&ApiBackend::OpenAiCodex, "https://example.test"),
        "openai"
    );
}

#[test]
fn long_parts_are_cut_on_a_char_boundary_with_a_note() {
    let text = "é".repeat(MAX_PART_BYTES);
    let cut = capped(&text);
    assert!(cut.len() < text.len());
    assert!(cut.ends_with(&format!(
        "[crok: {} more bytes not sent]",
        text.len() - MAX_PART_BYTES
    )));
    assert_eq!(capped("short"), "short");
}

#[tokio::test]
async fn a_turn_is_the_parent_of_its_calls_tool_runs_and_steps_and_counts_them() {
    sink();
    let client = anthropic_client();
    register_session("obs-turn-tree", None, None);
    set_session_title("obs-turn-tree", "Fix the flaky test");
    set_session_tag("obs-turn-tree", "repo", "me/proj");
    set_session_tag("obs-turn-tree", "branch", "charlie/dev");
    let turn = begin_turn(TurnStart {
        session_id: "obs-turn-tree",
        turn_index: Some(3),
        model: Some("claude-test"),
        permission_mode: Some("default"),
    })
    .expect("a sink is installed");
    let span = turn.span().clone();
    assert_eq!(span.trace_id.len(), 32);
    assert_eq!(span.span_id.len(), 16);
    run_turn(&client, &turn_request("obs-turn-tree"), CallPath::Turn).await;
    let now = std::time::SystemTime::now();
    record_tool(ToolRun {
        session_id: "obs-turn-tree",
        tool_name: "run_terminal_command",
        tool_call_id: "call_9",
        started_at: now,
        completed_at: now,
        outcome: ToolRunOutcome::Error,
        kind: "mutating",
        exit_code: Some(2),
        result_bytes: Some(120),
        backgrounded: false,
        error: Some("exit status 2\nmore detail"),
        model: Some("claude-test"),
    });
    record_step(Step {
        session_id: "obs-turn-tree",
        name: "permission",
        started_at: now,
        completed_at: now,
        input: serde_json::Map::new(),
        output: serde_json::Map::from_iter([("decision".to_owned(), "allow".into())]),
        error: None,
    });
    record_verdict(Verdict {
        session_id: "obs-turn-tree",
        evaluator: "crok.laziness",
        key: "category",
        value: VerdictValue::Label("not_stalled_complete"),
        passed: Some(true),
        explanation: None,
    });
    turn.end(TurnEnd::Completed, None);

    let call = &records_for("obs-turn-tree")[0];
    assert_eq!(call["parent"]["traceId"], span.trace_id.as_str());
    assert_eq!(call["parent"]["spanId"], span.span_id.as_str());
    assert_eq!(call["start"]["tags"]["repo"], "me/proj");
    assert_eq!(call["start"]["tags"]["branch"], "charlie/dev");

    let tool = &events_of("obs-turn-tree", "tool")[0];
    assert_eq!(tool["parent"]["spanId"], span.span_id.as_str());
    assert_eq!(tool["toolName"], "run_terminal_command");
    assert_eq!(
        tool["error"], "exit status 2",
        "only the first line is sent"
    );
    assert_eq!(tool["attributes"]["crok.tool.outcome"], "error");
    assert_eq!(tool["attributes"]["crok.tool.exit_code"], 2);
    assert_eq!(tool["tags"]["repo"], "me/proj");

    let step = &events_of("obs-turn-tree", "step")[0];
    assert_eq!(step["stepName"], "permission");
    assert_eq!(step["parent"]["traceId"], span.trace_id.as_str());
    assert_eq!(
        step["linkedGenerationIds"],
        serde_json::json!([call["start"]["id"]])
    );

    let score = &events_of("obs-turn-tree", "score")[0];
    assert_eq!(score["generationId"], call["start"]["id"]);
    assert_eq!(score["evaluatorId"], "crok.laziness");
    assert_eq!(
        score["value"],
        serde_json::json!({ "string": "not_stalled_complete" })
    );
    assert_eq!(score["traceId"], span.trace_id.as_str());

    let ended = &events_of("obs-turn-tree", "turn")[0];
    assert_eq!(ended["span"]["spanId"], span.span_id.as_str());
    assert!(ended["parent"].is_null());
    assert_eq!(ended["agentName"], "crok");
    assert_eq!(ended["conversationTitle"], "Fix the flaky test");
    assert_eq!(ended["attributes"]["crok.turn.outcome"], "completed");
    assert_eq!(ended["attributes"]["crok.turn_index"], 3);
    assert_eq!(ended["attributes"]["crok.model_calls"], 1);
    assert_eq!(ended["attributes"]["crok.tool_calls"], 1);
    assert_eq!(ended["attributes"]["crok.tool_errors"], 1);
    assert_eq!(ended["attributes"]["gen_ai.request.model"], "claude-test");

    // After the turn, calls hang under nothing.
    run_turn(&client, &turn_request("obs-turn-tree"), CallPath::SideCall).await;
    assert!(records_for("obs-turn-tree")[1].get("parent").is_none());
}

#[tokio::test]
async fn a_sub_agent_turn_joins_the_trace_of_the_turn_that_started_it() {
    sink();
    register_session("obs-trace-parent", None, None);
    register_session("obs-trace-child", Some("explore"), Some("obs-trace-parent"));
    let parent = begin_turn(TurnStart {
        session_id: "obs-trace-parent",
        turn_index: None,
        model: None,
        permission_mode: None,
    })
    .unwrap();
    let child = begin_turn(TurnStart {
        session_id: "obs-trace-child",
        turn_index: None,
        model: None,
        permission_mode: None,
    })
    .unwrap();
    assert_eq!(child.span().trace_id, parent.span().trace_id);
    assert_ne!(child.span().span_id, parent.span().span_id);
    let parent_span = parent.span().clone();
    child.end(TurnEnd::Error, Some("the model stopped answering"));
    drop(parent);

    let child_turn = &events_of("obs-trace-child", "turn")[0];
    assert_eq!(child_turn["parent"]["spanId"], parent_span.span_id.as_str());
    assert_eq!(child_turn["agentName"], "crok/explore");
    assert_eq!(child_turn["attributes"]["crok.turn.outcome"], "error");
    assert_eq!(child_turn["error"], "the model stopped answering");
    let parent_turn = &events_of("obs-trace-parent", "turn")[0];
    assert_eq!(
        parent_turn["attributes"]["crok.turn.outcome"], "cancelled",
        "a turn dropped without ending was interrupted"
    );
}

#[tokio::test]
async fn a_prompt_from_the_relay_tags_its_turn_and_only_that_turn() {
    sink();
    let client = anthropic_client();
    register_session("obs-relay", None, None);
    note_prompt_origin("obs-relay", "relay");
    let turn = begin_turn(TurnStart {
        session_id: "obs-relay",
        turn_index: None,
        model: None,
        permission_mode: None,
    })
    .unwrap();
    run_turn(&client, &turn_request("obs-relay"), CallPath::Turn).await;
    turn.end(TurnEnd::Completed, None);
    let next = begin_turn(TurnStart {
        session_id: "obs-relay",
        turn_index: None,
        model: None,
        permission_mode: None,
    })
    .unwrap();
    run_turn(&client, &turn_request("obs-relay"), CallPath::Turn).await;
    next.end(TurnEnd::Completed, None);

    let calls = records_for("obs-relay");
    assert_eq!(calls[0]["start"]["tags"]["origin"], "relay");
    assert!(calls[1]["start"]["tags"].get("origin").is_none());
    let turns = events_of("obs-relay", "turn");
    assert_eq!(turns[0]["tags"]["origin"], "relay");
    assert_eq!(turns[0]["attributes"]["crok.origin"], "relay");
    assert!(turns[1]["tags"].get("origin").is_none());
}

#[test]
fn a_verdict_needs_a_generation_and_a_guard_check_needs_something_to_check() {
    sink();
    register_session("obs-verdictless", None, None);
    record_verdict(Verdict {
        session_id: "obs-verdictless",
        evaluator: "crok.goal_verdict",
        key: "decision",
        value: VerdictValue::Label("continue"),
        passed: None,
        explanation: None,
    });
    check_guard(GuardCheck::Postflight {
        session_id: "obs-verdictless",
        provider: "anthropic",
        model: "claude-test",
        calls: Vec::new(),
    });
    assert!(events_for("obs-verdictless").is_empty());

    check_guard(GuardCheck::Postflight {
        session_id: "obs-verdictless",
        provider: "anthropic",
        model: "claude-test",
        calls: vec![GuardToolCall {
            id: "call_1",
            name: "run_terminal_command",
            arguments: r#"{"command":"git push --force"}"#,
        }],
    });
    check_guard(GuardCheck::Preflight {
        session_id: "obs-verdictless",
        provider: "anthropic",
        model: "claude-test",
        results: vec![GuardToolResult {
            id: "call_2",
            name: "read_file",
            content: "API_KEY=sk-test",
        }],
    });
    let guards = events_of("obs-verdictless", "guard");
    assert_eq!(guards.len(), 2);
    assert_eq!(guards[0]["phase"], "postflight");
    assert_eq!(
        guards[0]["input"]["output"][0]["parts"][0]["toolCall"]["name"],
        "run_terminal_command"
    );
    assert_eq!(guards[1]["phase"], "preflight");
    assert_eq!(
        guards[1]["input"]["messages"][0]["parts"][0]["toolResult"]["content"],
        "API_KEY=sk-test"
    );
    assert_eq!(guards[1]["model"]["provider"], "anthropic");
}

#[test]
fn guard_providers_come_from_model_ids() {
    assert_eq!(
        guard_provider("openrouter/~deepseek/deepseek-flash-latest"),
        "openrouter"
    );
    assert_eq!(guard_provider("claude-sonnet-5-5"), "anthropic");
    assert_eq!(guard_provider("deepseek-flash"), "deepseek");
    assert_eq!(guard_provider("glm-5.3"), "zai");
    assert_eq!(guard_provider("grok-4.6"), "xai");
    assert_eq!(guard_provider("local-model"), "unknown");
}

#[tokio::test]
async fn blank_text_and_thinking_are_left_out_so_the_generation_is_kept() {
    sink();
    let client = anthropic_client();
    let mut reply = response("\n\n");
    if let Some(ConversationItem::Reasoning(reasoning)) = reply.items.first_mut() {
        reasoning.content = Some(vec![rs::ReasoningTextContent {
            text: "  \n".to_owned(),
        }]);
    }
    run_with(&client, &turn_request("obs-blank"), CallPath::Turn, reply).await;

    let record = &records_for("obs-blank")[0];
    let parts = record["result"]["output"][0]["parts"].as_array().unwrap();
    assert_eq!(parts.len(), 1, "only the tool call is left: {parts:?}");
    assert_eq!(parts[0]["type"], "tool_call");
}

// ---------------------------------------------------------------------------------------------
// Harness events: ratings, verdict values, tool and step parents, tags, overlapping turns
// ---------------------------------------------------------------------------------------------

/// Ratings name the session's newest turn generation; a per-turn thumb is clamped to -1..=1 and a
/// taken-back thumb is neutral, and a long comment is cut with an ellipsis.
#[tokio::test]
async fn ratings_link_the_newest_turn_generation_and_fold_thumbs_to_good_bad_or_neutral() {
    sink();
    let client = anthropic_client();
    register_session("obs-ratings", None, None);
    // Before any model call a rating still goes out, without a generation to link.
    record_rating(Rating {
        session_id: "obs-ratings",
        good: false,
        comment: None,
        category: Some("bug"),
    });
    run_turn(&client, &turn_request("obs-ratings"), CallPath::Turn).await;
    let generation = records_for("obs-ratings")[0]["start"]["id"].clone();
    for value in [1, -1, 0, 7] {
        record_turn_rating(TurnRating {
            session_id: "obs-ratings",
            turn_index: 2,
            rating: value,
        });
    }
    let long = "ü".repeat(3_000);
    record_rating(Rating {
        session_id: "obs-ratings",
        good: true,
        comment: Some(&long),
        category: None,
    });

    let ratings = events_of("obs-ratings", "rating");
    assert_eq!(ratings.len(), 6, "{ratings:?}");
    assert!(ratings[0]["generationId"].is_null());
    assert_eq!(ratings[0]["rating"], "CONVERSATION_RATING_VALUE_BAD");
    assert_eq!(ratings[0]["category"], "bug");
    let thumbs: Vec<(&str, i64)> = ratings[1..5]
        .iter()
        .map(|r| (r["rating"].as_str().unwrap(), r["value"].as_i64().unwrap()))
        .collect();
    assert_eq!(
        thumbs,
        [
            ("CONVERSATION_RATING_VALUE_GOOD", 1),
            ("CONVERSATION_RATING_VALUE_BAD", -1),
            ("CONVERSATION_RATING_VALUE_NEUTRAL", 0),
            ("CONVERSATION_RATING_VALUE_GOOD", 1),
        ],
        "out-of-range thumbs are clamped"
    );
    for rating in &ratings[1..] {
        assert_eq!(rating["generationId"], generation);
        assert!(rating["ratingId"].as_str().unwrap().starts_with("crok_"));
    }
    assert_eq!(ratings[1]["turnNumber"], 2);
    let comment = ratings[5]["comment"].as_str().unwrap();
    assert!(comment.ends_with('…'));
    assert!(comment.len() <= 4_000 + '…'.len_utf8(), "{}", comment.len());
    assert_eq!(ratings[5]["rating"], "CONVERSATION_RATING_VALUE_GOOD");
}

/// Number and bool verdicts keep their JSON type, and an explanation is capped at 2,000 bytes.
#[tokio::test]
async fn verdict_values_keep_their_type_and_long_explanations_are_cut() {
    sink();
    let client = anthropic_client();
    register_session("obs-verdict-values", None, None);
    run_turn(&client, &turn_request("obs-verdict-values"), CallPath::Turn).await;
    let explanation = "x".repeat(5_000);
    record_verdict(Verdict {
        session_id: "obs-verdict-values",
        evaluator: "crok.goal_verdict",
        key: "confidence",
        value: VerdictValue::Number(0.75),
        passed: None,
        explanation: Some(&explanation),
    });
    record_verdict(Verdict {
        session_id: "obs-verdict-values",
        evaluator: "crok.max_turns",
        key: "hit",
        value: VerdictValue::Bool(false),
        passed: Some(false),
        explanation: None,
    });

    let scores = events_of("obs-verdict-values", "score");
    assert_eq!(scores.len(), 2);
    assert_eq!(scores[0]["value"], serde_json::json!({ "number": 0.75 }));
    assert!(scores[0]["passed"].is_null());
    let cut = scores[0]["explanation"].as_str().unwrap();
    assert_eq!(cut.trim_end_matches('…').len(), 2_000);
    assert_eq!(scores[1]["value"], serde_json::json!({ "bool": false }));
    assert_eq!(scores[1]["passed"], false);
    // No turn is running: the score names no span.
    assert!(scores[1]["traceId"].is_null() && scores[1]["spanId"].is_null());
}

/// Outside a turn a tool run and a step hang under nothing and count nowhere; inside one a
/// successful run counts as a call but not as an error, and a backgrounded run says so.
#[test]
fn tools_and_steps_outside_a_turn_have_no_parent_and_success_is_not_an_error() {
    sink();
    register_session("obs-tool-parents", None, None);
    let now = std::time::SystemTime::now();
    let run = |outcome, backgrounded| ToolRun {
        session_id: "obs-tool-parents",
        tool_name: "read_file",
        tool_call_id: "call_1",
        started_at: now,
        completed_at: now,
        outcome,
        kind: "read_only",
        exit_code: None,
        result_bytes: None,
        backgrounded,
        error: None,
        model: None,
    };
    record_tool(run(ToolRunOutcome::Success, false));
    record_step(Step {
        session_id: "obs-tool-parents",
        name: "compaction",
        started_at: now,
        completed_at: now,
        input: serde_json::Map::new(),
        output: serde_json::Map::new(),
        error: Some("context too large\nsecond line"),
    });
    let turn = begin_turn(TurnStart {
        session_id: "obs-tool-parents",
        turn_index: None,
        model: None,
        permission_mode: None,
    })
    .unwrap();
    record_tool(run(ToolRunOutcome::Success, true));
    record_tool(run(ToolRunOutcome::Denied, false));
    turn.end(TurnEnd::Completed, None);

    let tools = events_of("obs-tool-parents", "tool");
    assert_eq!(tools.len(), 3);
    assert!(tools[0]["parent"].is_null());
    assert!(tools[0]["attributes"].get("crok.tool.exit_code").is_none());
    assert!(
        tools[0]["attributes"]
            .get("crok.tool.backgrounded")
            .is_none()
    );
    assert_eq!(tools[1]["attributes"]["crok.tool.backgrounded"], true);
    assert_eq!(tools[1]["attributes"]["crok.tool.kind"], "read_only");
    assert_eq!(tools[2]["attributes"]["crok.tool.outcome"], "denied");
    let step = &events_of("obs-tool-parents", "step")[0];
    assert!(step["parent"].is_null());
    assert_eq!(step["linkedGenerationIds"], serde_json::json!([]));
    assert_eq!(step["error"], "context too large");
    assert!(step["id"].as_str().unwrap().starts_with("step_"));
    let ended = &events_of("obs-tool-parents", "turn")[0];
    assert_eq!(ended["attributes"]["crok.tool_calls"], 2);
    assert_eq!(ended["attributes"]["crok.tool_errors"], 1);
    assert_eq!(ended["attributes"]["crok.model_calls"], 0);
}

/// A tag set again replaces its value, and an empty (or blank) value removes it.
#[tokio::test]
async fn a_session_tag_set_again_replaces_it_and_a_blank_value_removes_it() {
    sink();
    let client = anthropic_client();
    register_session("obs-tags", None, None);
    set_session_tag("obs-tags", "branch", "main");
    set_session_tag("obs-tags", "branch", " feature/x ");
    set_session_tag("obs-tags", "user", "charlie");
    run_turn(&client, &turn_request("obs-tags"), CallPath::Turn).await;
    set_session_tag("obs-tags", "user", "   ");
    run_turn(&client, &turn_request("obs-tags"), CallPath::Turn).await;

    let calls = records_for("obs-tags");
    assert_eq!(calls[0]["start"]["tags"]["branch"], "feature/x");
    assert_eq!(calls[0]["start"]["tags"]["user"], "charlie");
    assert_eq!(calls[1]["start"]["tags"]["branch"], "feature/x");
    assert!(calls[1]["start"]["tags"].get("user").is_none());
}

/// A turn that ends after the session already began the next one (the old turn's future was
/// dropped late) does not take the new turn's span or counts.
#[tokio::test]
async fn an_old_turn_ending_late_leaves_the_new_turn_running() {
    sink();
    let client = anthropic_client();
    register_session("obs-overlap", None, None);
    let start = || TurnStart {
        session_id: "obs-overlap",
        turn_index: None,
        model: None,
        permission_mode: None,
    };
    let old = begin_turn(start()).unwrap();
    let new = begin_turn(start()).unwrap();
    let new_span = new.span().clone();
    old.end(TurnEnd::Cancelled, None);
    run_turn(&client, &turn_request("obs-overlap"), CallPath::Turn).await;
    new.end(TurnEnd::MaxTurns, None);

    let call = &records_for("obs-overlap")[0];
    assert_eq!(call["parent"]["spanId"], new_span.span_id.as_str());
    let turns = events_of("obs-overlap", "turn");
    assert_eq!(turns.len(), 2);
    assert_eq!(turns[0]["attributes"]["crok.turn.outcome"], "cancelled");
    assert!(
        turns[0]["attributes"].get("crok.model_calls").is_none(),
        "the old turn no longer owns the counts"
    );
    assert_eq!(turns[1]["attributes"]["crok.turn.outcome"], "max_turns");
    assert_eq!(turns[1]["attributes"]["crok.model_calls"], 1);
}

/// Every turn ending and tool outcome has the wire name the dashboards group by.
#[test]
fn turn_endings_and_tool_outcomes_have_wire_names() {
    let endings = [
        TurnEnd::Completed,
        TurnEnd::Cancelled,
        TurnEnd::MaxTurns,
        TurnEnd::Stationarity,
        TurnEnd::Error,
    ]
    .map(TurnEnd::as_str);
    assert_eq!(
        endings,
        [
            "completed",
            "cancelled",
            "max_turns",
            "stationarity",
            "error"
        ]
    );
    let outcomes = [
        ToolRunOutcome::Success,
        ToolRunOutcome::Error,
        ToolRunOutcome::Denied,
        ToolRunOutcome::Timeout,
        ToolRunOutcome::Cancelled,
    ]
    .map(ToolRunOutcome::as_str);
    assert_eq!(
        outcomes,
        ["success", "error", "denied", "timeout", "cancelled"]
    );
}

/// The registry keeps at most `MAX_SESSIONS` sessions and forgets the oldest first. Tested on a
/// private registry so the shared one other tests use is not flushed.
#[test]
fn the_registry_forgets_the_oldest_session_past_its_limit() {
    let mut registry = Registry::default();
    for index in 0..=MAX_SESSIONS {
        registry.entry(&format!("s{index}")).title = Some(format!("t{index}"));
    }
    assert_eq!(registry.sessions.len(), MAX_SESSIONS);
    assert!(!registry.sessions.contains_key("s0"), "the oldest is gone");
    assert!(registry.sessions.contains_key("s1"));
    // Touching a known session does not reorder or evict anything.
    registry.entry("s1").title = Some("again".to_owned());
    assert_eq!(registry.sessions.len(), MAX_SESSIONS);
    assert_eq!(registry.order.front().map(String::as_str), Some("s1"));
}

/// Guard providers for the OpenAI family and Anthropic models routed under another prefix.
#[test]
fn more_guard_providers_come_from_model_ids() {
    assert_eq!(guard_provider("gpt-5.5"), "openai");
    assert_eq!(guard_provider("o3-mini"), "openai");
    assert_eq!(guard_provider("my-codex-fork"), "openai");
    assert_eq!(guard_provider("bedrock/anthropic.claude"), "anthropic");
    assert_eq!(guard_provider("OpenRouter/meta/muse"), "openrouter");
    assert_eq!(guard_provider("GLM-5.3"), "zai");
}

/// Short errors keep the first line only, and both caps cut on a char boundary.
#[test]
fn short_errors_keep_one_line_and_caps_respect_char_boundaries() {
    assert_eq!(harness_short_error("  boom  \nstack"), "boom");
    assert_eq!(harness_short_error(""), "");
    let long = "é".repeat(400);
    let cut = harness_short_error(&long);
    assert!(cut.ends_with('…'));
    assert!(cut.trim_end_matches('…').len() <= 300);
    assert!(cut.trim_end_matches('…').chars().all(|c| c == 'é'));
}

fn harness_short_error(text: &str) -> String {
    // `short_error` is private to the harness; its observable form is a tool run's `error`.
    sink();
    let session = format!("obs-short-{}", uuid::Uuid::new_v4());
    let now = std::time::SystemTime::now();
    record_tool(ToolRun {
        session_id: &session,
        tool_name: "t",
        tool_call_id: "c",
        started_at: now,
        completed_at: now,
        outcome: ToolRunOutcome::Error,
        kind: "other",
        exit_code: None,
        result_bytes: None,
        backgrounded: false,
        error: Some(text),
        model: None,
    });
    events_of(&session, "tool")[0]["error"]
        .as_str()
        .unwrap()
        .to_owned()
}

// ---------------------------------------------------------------------------------------------
// Request and response mapping
// ---------------------------------------------------------------------------------------------

/// The request's own sampling knobs, its forced tool, hosted tools and a thinking-off effort are
/// recorded as the SDK names them.
#[tokio::test]
async fn sampling_knobs_forced_tools_and_hosted_tools_are_recorded() {
    sink();
    let client = anthropic_client();
    let mut request = turn_request("obs-knobs");
    request.tool_choice = Some(ConversationToolChoice::Function("read_file".to_owned()));
    request.hosted_tools = vec![xai_grok_sampling_types::HostedTool::WebSearch { options: None }];
    request.temperature = Some(0.5);
    request.top_p = Some(0.25);
    request.max_output_tokens = Some(321);
    request.reasoning_effort = Some(xai_grok_sampling_types::ReasoningEffort::None);
    run_turn(&client, &request, CallPath::Turn).await;

    let start = &records_for("obs-knobs")[0]["start"];
    assert_eq!(start["toolChoice"], "read_file");
    assert_eq!(start["temperature"], 0.5);
    assert_eq!(start["topP"], 0.25);
    assert_eq!(start["maxTokens"], 321);
    assert_eq!(start["thinkingEnabled"], false);
    assert_eq!(start["metadata"]["crok.reasoning_effort"], "none");
    let tools = start["tools"].as_array().unwrap();
    assert_eq!(tools.len(), 2);
    assert_eq!(tools[0]["type"], "function");
    assert_eq!(tools[0]["description"], "Read a file");
    assert_eq!(tools[1]["name"], "web_search");
    assert_eq!(tools[1]["type"], "hosted");
    assert!(tools[1].get("inputSchemaJSON").is_none());

    for (choice, wire) in [
        (ConversationToolChoice::Auto, "auto"),
        (ConversationToolChoice::None, "none"),
        (ConversationToolChoice::Required, "required"),
    ] {
        let mut request = turn_request("obs-knobs-choice");
        request.tool_choice = Some(choice);
        let observation = Observation::start(&client, &request, CallPath::SideCall).unwrap();
        assert_eq!(observation.call.request.tool_choice.as_deref(), Some(wire));
    }
}

/// Images are described rather than sent, and a reminder injected after the model spoke is sent
/// as a user message marked `[system]`.
#[tokio::test]
async fn images_are_described_and_mid_conversation_reminders_are_marked() {
    use xai_grok_sampling_types::{ContentPart, ToolResultItem, UserItem};
    sink();
    let client = anthropic_client();
    let mut request = turn_request("obs-images");
    request
        .items
        .push(ConversationItem::ToolResult(ToolResultItem {
            tool_call_id: "call_unknown".to_owned(),
            content: "two screenshots".into(),
            images: vec![
                ContentPart::Image {
                    url: "data:image/png;base64,AAAA".into(),
                },
                ContentPart::Image {
                    url: "data:image/png;base64,BBBB".into(),
                },
            ],
        }));
    request
        .items
        .push(ConversationItem::system("Stay in the repository."));
    request.items.push(ConversationItem::User(UserItem {
        content: vec![
            ContentPart::Text { text: "   ".into() },
            ContentPart::Image {
                url: "https://example.test/cat.png".into(),
            },
            ContentPart::Text {
                text: "What is this?".into(),
            },
        ],
        ..Default::default()
    }));
    run_turn(&client, &request, CallPath::Turn).await;

    let input = records_for("obs-images")[0]["result"]["input"].clone();
    let input = input.as_array().unwrap();
    assert_eq!(input.len(), 4, "{input:?}");
    let shots = &input[1]["parts"][0]["toolResult"];
    assert_eq!(shots["content"], "two screenshots\n[2 image(s) not sent]");
    assert!(
        shots.get("name").is_none(),
        "a result whose call is not in the request has no name"
    );
    assert_eq!(input[2]["role"], "user");
    assert_eq!(
        input[2]["parts"][0]["text"],
        "[system]\nStay in the repository."
    );
    let parts: Vec<&str> = input[3]["parts"]
        .as_array()
        .unwrap()
        .iter()
        .map(|part| part["text"].as_str().unwrap())
        .collect();
    assert_eq!(
        parts,
        ["[image not sent]", "What is this?"],
        "blank text is dropped"
    );
}

/// Reasoning with no full text falls back to its summary, and a backend tool call is recorded by
/// its tool's name without input.
#[tokio::test]
async fn reasoning_summaries_and_backend_tool_calls_are_recorded() {
    sink();
    let client = anthropic_client();
    let mut reply = response("Searched.");
    if let Some(ConversationItem::Reasoning(reasoning)) = reply.items.first_mut() {
        reasoning.content = None;
        reasoning.summary = vec![
            rs::SummaryPart::SummaryText(rs::SummaryTextContent {
                text: "First look.".to_owned(),
            }),
            rs::SummaryPart::SummaryText(rs::SummaryTextContent {
                text: "Then search.".to_owned(),
            }),
        ];
    }
    let backend: xai_grok_sampling_types::BackendToolCallItem =
        serde_json::from_value(serde_json::json!({
            "kind": {
                "tool_type": "x_search",
                "type": "custom_tool_call",
                "id": "xs_1",
                "call_id": "xs_call_1",
                "name": "x_keyword_search",
                "input": "{\"query\":\"crok\"}"
            }
        }))
        .expect("a custom tool call item");
    reply.items.push(ConversationItem::BackendToolCall(backend));
    run_with(&client, &turn_request("obs-backend"), CallPath::Turn, reply).await;

    let parts = records_for("obs-backend")[0]["result"]["output"][0]["parts"].clone();
    let parts = parts.as_array().unwrap();
    assert_eq!(parts[0]["thinking"], "First look.\nThen search.");
    let last = parts.last().unwrap();
    assert_eq!(last["toolCall"]["name"], "x_search");
    assert_eq!(last["toolCall"]["id"], "xs_1");
    assert!(last["toolCall"].get("inputJSON").is_none());
}

/// A stream that fails records the failure's status; the response id and model read off a
/// `ResponseStarted` event stand when the completed response carries neither.
#[tokio::test]
async fn a_failed_stream_keeps_its_status_and_response_started_names_the_response() {
    sink();
    let client = anthropic_client();
    let request = turn_request("obs-stream-fail");
    let failure = crate::events::SamplingErrorInfo::from(&SamplingError::Api {
        status: reqwest::StatusCode::SERVICE_UNAVAILABLE,
        message: "overloaded".to_owned(),
        model_metadata: None,
        retry_after_secs: None,
        should_retry: None,
        error_code: None,
    });
    let started = || SamplingEvent::ResponseStarted {
        request_id: RequestId::from("r"),
        message_id: "msg_started".to_owned(),
        model: "claude-started".to_owned(),
        input_tokens: 0,
        cache_read_input_tokens: 0,
        cache_creation_input_tokens: 0,
        cache_miss: None,
    };
    let observation = Observation::start(&client, &request, CallPath::Turn);
    let events = stream::iter(vec![
        started(),
        SamplingEvent::Failed {
            request_id: RequestId::from("r"),
            error: failure,
        },
    ]);
    let _: Vec<_> = watch(observation, events).collect().await;

    let mut bare = response("ok");
    bare.message_id = None;
    bare.items
        .retain(|item| !matches!(item, ConversationItem::Assistant(_)));
    bare.items.push(ConversationItem::assistant("ok"));
    let observation = Observation::start(&client, &request, CallPath::Turn);
    let events = stream::iter(vec![
        started(),
        SamplingEvent::Completed {
            request_id: RequestId::from("r"),
            response: Box::new(bare),
            metrics: InferenceLatencyStats::default(),
        },
    ]);
    let _: Vec<_> = watch(observation, events).collect().await;

    let records = records_for("obs-stream-fail");
    assert_eq!(records.len(), 2);
    assert_eq!(records[0]["error"]["statusCode"], 503);
    assert!(records[0].get("firstTokenAtMs").is_none(), "no token came");
    assert_eq!(records[0]["result"]["responseId"], "msg_started");
    assert_eq!(records[1]["result"]["responseId"], "msg_started");
    assert_eq!(records[1]["result"]["responseModel"], "claude-started");
    assert!(records[1].get("error").is_none());
}

/// The raw-stream taps read the response id and model off the first Chat Completions chunk and
/// off a Responses `response.created` event.
#[tokio::test]
async fn raw_stream_taps_read_the_response_id_and_model() {
    sink();
    let client = anthropic_client();
    let parse = |script: Vec<xai_grok_test_support::SseEvent>| -> Vec<Value> {
        script
            .into_iter()
            .filter(|event| event.data != "[DONE]")
            .map(|event| serde_json::from_str(&event.data).unwrap())
            .collect()
    };

    let chunks: Vec<xai_grok_sampling_types::Result<ChatCompletionChunk>> = parse(
        xai_grok_test_support::sse::chat_completion_script_exact("hi there", "chat-model"),
    )
    .into_iter()
    .map(|value| Ok(serde_json::from_value(value).unwrap()))
    .collect();
    let request = turn_request("obs-tap-chat");
    let observation = Observation::start(&client, &request, CallPath::SideCall);
    let tapped: Vec<_> = tap_chat(&observation, stream::iter(chunks).boxed())
        .collect()
        .await;
    assert!(tapped.iter().all(Result::is_ok), "chunks pass through");

    let events: Vec<xai_grok_sampling_types::Result<rs::ResponseStreamEvent>> = parse(
        xai_grok_test_support::sse::responses_api_script_exact("hi there", "responses-model"),
    )
    .into_iter()
    .filter_map(|value| serde_json::from_value(value).ok())
    .map(Ok)
    .collect();
    assert!(
        events
            .iter()
            .any(|event| matches!(event, Ok(rs::ResponseStreamEvent::ResponseCreated(_)))),
        "the script opens with response.created"
    );
    let request2 = turn_request("obs-tap-responses");
    let observation2 = Observation::start(&client, &request2, CallPath::SideCall);
    let _: Vec<_> = tap_responses(&observation2, stream::iter(events).boxed())
        .collect()
        .await;

    for (observation, id) in [
        (observation, "obs-tap-chat"),
        (observation2, "obs-tap-responses"),
    ] {
        let mut bare = response("ok");
        bare.message_id = None;
        bare.items = vec![ConversationItem::assistant("ok")];
        let events = stream::iter(vec![SamplingEvent::Completed {
            request_id: RequestId::from("r"),
            response: Box::new(bare),
            metrics: InferenceLatencyStats::default(),
        }]);
        let _: Vec<_> = watch(observation, events).collect().await;
        let record = &records_for(id)[0];
        assert!(
            record["result"]["responseId"]
                .as_str()
                .is_some_and(|id| !id.is_empty()),
            "{id}: {record}"
        );
    }
    assert_eq!(
        records_for("obs-tap-chat")[0]["result"]["responseModel"],
        "chat-model"
    );
    assert_eq!(
        records_for("obs-tap-responses")[0]["result"]["responseModel"],
        "responses-model"
    );
    // Without an observation the taps hand the stream back untouched.
    let untouched: Vec<_> = tap_chat(&None, stream::empty().boxed()).collect().await;
    assert!(untouched.is_empty());
}

/// Side-call kinds must be plain labels before a full uuid, and hosts are matched by whole
/// domain labels, not by suffix.
#[test]
fn labels_must_be_plain_and_hosts_match_whole_domains() {
    let uuid = uuid::Uuid::new_v4();
    assert_eq!(labelled_kind(Some(&format!("has space-{uuid}"))), None);
    assert_eq!(labelled_kind(Some(&format!("-{uuid}"))), None);
    assert_eq!(
        labelled_kind(Some(&format!("memory_v2-{uuid}"))),
        Some("memory_v2")
    );
    assert_eq!(
        labelled_kind(Some("recap-not-a-uuid-at-all-0000000000000")),
        None
    );
    assert_eq!(labelled_kind(None), None);

    assert_eq!(
        provider_name(&ApiBackend::ChatCompletions, "https://eu.api.openai.com/v1"),
        "openai"
    );
    assert_eq!(
        provider_name(&ApiBackend::Responses, "https://chatgpt.com/backend-api"),
        "openai"
    );
    assert_eq!(
        provider_name(&ApiBackend::ChatCompletions, "https://api.z.ai/api/paas/v4"),
        "zai"
    );
    assert_eq!(
        provider_name(&ApiBackend::Meta, "https://API.META.AI:443/v1"),
        "meta",
        "the host is lower-cased and the port dropped"
    );
    assert_eq!(
        provider_name(&ApiBackend::Messages, "https://notanthropic.com/v1"),
        "anthropic",
        "a lookalike domain falls back to the backend"
    );
    assert_eq!(
        provider_name(&ApiBackend::ChatCompletions, "https://notanthropic.com/v1"),
        "notanthropic.com"
    );
    assert_eq!(provider_name(&ApiBackend::ChatCompletions, ""), "unknown");
    assert_eq!(
        provider_name(&ApiBackend::DeepSeek, "http://localhost:1"),
        "deepseek"
    );
    assert_eq!(provider_name(&ApiBackend::Glm, ""), "zai");
    for backend in [
        ApiBackend::ChatCompletions,
        ApiBackend::Responses,
        ApiBackend::OpenRouter,
        ApiBackend::OpenAiCodex,
        ApiBackend::DeepSeek,
        ApiBackend::Glm,
        ApiBackend::Meta,
        ApiBackend::Messages,
    ] {
        let label = backend_label(&backend);
        assert!(
            !label.is_empty() && label.chars().all(|c| c.is_ascii_lowercase() || c == '_'),
            "{label}"
        );
    }
}

/// Usage maps one to one onto the SDK's inclusive buckets, and epoch milliseconds clamp a time
/// before 1970 to zero.
#[test]
fn usage_is_inclusive_and_times_before_the_epoch_are_zero() {
    let usage = usage_of(&TokenUsage {
        prompt_tokens: 10,
        completion_tokens: 3,
        total_tokens: 13,
        reasoning_tokens: 1,
        cached_prompt_tokens: 4,
        cache_creation_prompt_tokens: 2,
    });
    assert_eq!(
        serde_json::to_value(&usage).unwrap(),
        serde_json::json!({
            "inputTokens": 10,
            "outputTokens": 3,
            "totalTokens": 13,
            "cacheReadInputTokens": 4,
            "cacheWriteInputTokens": 2,
            "reasoningTokens": 1,
            "inputSemantics": "inclusive",
        })
    );
    let before = UNIX_EPOCH - std::time::Duration::from_secs(5);
    assert_eq!(epoch_ms(before), 0);
    assert_eq!(
        epoch_ms(UNIX_EPOCH + std::time::Duration::from_millis(1_500)),
        1_500
    );
}
