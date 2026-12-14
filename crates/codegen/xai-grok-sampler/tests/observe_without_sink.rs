//! Without an installed sink every observation hook is a no-op: no turn scope is opened and the
//! sampler still answers. A separate binary, because a sink, once installed, stays for the process.

use axum::Router;
use axum::routing::post;
use serde_json::json;
use tokio::net::TcpListener;
use xai_grok_sampler::observe::{
    self, GuardCheck, GuardToolCall, Rating, Step, ToolRun, ToolRunOutcome, TurnRating, TurnStart,
    Verdict, VerdictValue,
};
use xai_grok_sampler::{SamplerConfig, SamplingClient};
use xai_grok_sampling_types::{ConversationItem, ConversationRequest};

#[tokio::test]
async fn hooks_do_nothing_until_a_sink_is_installed() {
    assert!(!observe::is_enabled());
    observe::register_session("no-sink", Some("explore"), Some("parent"));
    observe::set_session_title("no-sink", "ignored");
    observe::set_session_tag("no-sink", "repo", "me/proj");
    observe::note_prompt_origin("no-sink", "relay");
    assert!(
        observe::begin_turn(TurnStart {
            session_id: "no-sink",
            turn_index: Some(1),
            model: None,
            permission_mode: None,
        })
        .is_none()
    );
    let now = std::time::SystemTime::now();
    observe::record_tool(ToolRun {
        session_id: "no-sink",
        tool_name: "read_file",
        tool_call_id: "c",
        started_at: now,
        completed_at: now,
        outcome: ToolRunOutcome::Success,
        kind: "read_only",
        exit_code: None,
        result_bytes: None,
        backgrounded: false,
        error: None,
        model: None,
    });
    observe::record_step(Step {
        session_id: "no-sink",
        name: "permission",
        started_at: now,
        completed_at: now,
        input: Default::default(),
        output: Default::default(),
        error: None,
    });
    observe::record_verdict(Verdict {
        session_id: "no-sink",
        evaluator: "crok.laziness",
        key: "k",
        value: VerdictValue::Bool(true),
        passed: None,
        explanation: None,
    });
    observe::record_rating(Rating {
        session_id: "no-sink",
        good: true,
        comment: None,
        category: None,
    });
    observe::record_turn_rating(TurnRating {
        session_id: "no-sink",
        turn_index: 0,
        rating: 1,
    });
    observe::check_guard(GuardCheck::Postflight {
        session_id: "no-sink",
        provider: "xai",
        model: "grok",
        calls: vec![GuardToolCall {
            id: "c",
            name: "n",
            arguments: "{}",
        }],
    });
    // The surface is process state of its own, readable without a sink.
    observe::set_surface("desktop");
    assert_eq!(observe::current_surface().as_deref(), Some("desktop"));

    // A side call goes through unobserved.
    let sse = format!(
        "data: {}\n\ndata: [DONE]\n\n",
        json!({
            "id": "c1", "object": "chat.completion.chunk", "created": 1, "model": "m",
            "choices": [{"index": 0, "delta": {"role": "assistant", "content": "ok"}, "finish_reason": "stop"}]
        })
    );
    let app = Router::new().route(
        "/v1/chat/completions",
        post(move || {
            let sse = sse.clone();
            async move { ([("content-type", "text/event-stream")], sse) }
        }),
    );
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    tokio::spawn(async move {
        let _ = axum::serve(listener, app).await;
    });
    let client = SamplingClient::new(SamplerConfig {
        api_key: Some("k".into()),
        base_url: format!("http://{addr}/v1"),
        model: "m".into(),
        ..Default::default()
    })
    .unwrap();
    let response = client
        .conversation_collect(ConversationRequest {
            items: vec![ConversationItem::user("hi")],
            x_grok_session_id: Some("no-sink".into()),
            ..Default::default()
        })
        .await
        .unwrap();
    assert_eq!(response.assistant().unwrap().content.as_ref(), "ok");
    assert!(!observe::is_enabled());
}
