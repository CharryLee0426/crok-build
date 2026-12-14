//! Unit tests for the provider wire helpers the inline tests in `provider_compat.rs` leave out:
//! Codex routing claims, request defaults and stream reassembly; dialect selection; Anthropic's
//! cache diagnostics.

use super::*;

/// A JWT-shaped bearer whose payload is `claims` (header and signature are not read).
fn bearer(claims: Value, padded: bool) -> String {
    let mut payload = URL_SAFE_NO_PAD.encode(claims.to_string());
    if padded {
        payload.push_str("==");
    }
    format!("e30.{payload}.sig")
}

/// The ChatGPT account id is read from the bearer's claims, tolerating base64 padding; anything
/// else (no claim, an empty id, not a JWT, bad base64) reads as no account.
#[test]
fn codex_account_ids_come_from_the_bearers_auth_claim() {
    let claims = json!({"https://api.openai.com/auth": {"chatgpt_account_id": "acct-123"}});
    assert_eq!(
        codex_account_id(&bearer(claims.clone(), false)).as_deref(),
        Some("acct-123")
    );
    assert_eq!(
        codex_account_id(&bearer(claims, true)).as_deref(),
        Some("acct-123")
    );
    for refused in [
        bearer(json!({"sub": "user"}), false),
        bearer(
            json!({"https://api.openai.com/auth": {"chatgpt_account_id": ""}}),
            false,
        ),
        bearer(
            json!({"https://api.openai.com/auth": {"chatgpt_account_id": 7}}),
            false,
        ),
        "sk-plain-api-key".to_owned(),
        "a.%%%not-base64%%%.c".to_owned(),
        format!("a.{}.c", URL_SAFE_NO_PAD.encode("not json")),
    ] {
        assert_eq!(codex_account_id(&refused), None, "{refused}");
    }
}

/// Past its session limit the turn-state map starts over rather than growing; a session already
/// in the map is updated in place.
#[test]
fn codex_turn_states_start_over_when_full() {
    let states = CodexTurnStates::default();
    for n in 0..CODEX_TURN_STATE_SESSIONS {
        states.remember(&format!("s{n}"), "1", "token");
    }
    states.remember("s0", "2", "newer");
    assert_eq!(states.get("s0", "2").as_deref(), Some("newer"));
    assert_eq!(
        states.get("s1", "1").as_deref(),
        Some("token"),
        "updating a known session clears nothing"
    );
    states.remember("brand-new", "1", "fresh");
    assert_eq!(states.get("brand-new", "1").as_deref(), Some("fresh"));
    assert_eq!(states.get("s1", "1"), None, "the full map was cleared");
}

/// A Codex request with no system prompt gets a default instruction, the subscription's own
/// defaults, and function tools without strict schemas; leading system prompts given as content
/// parts join the instructions already set.
#[test]
fn codex_requests_get_instructions_and_defaults() {
    let mut bare = json!({"input": [{"role": "user", "content": "hi"}], "temperature": 0.2});
    prepare_codex_request(&mut bare);
    assert_eq!(bare["instructions"], "You are a helpful assistant.");
    assert_eq!(bare["store"], false);
    assert_eq!(bare["stream"], true);
    assert_eq!(bare["parallel_tool_calls"], true);
    assert_eq!(bare["tool_choice"], "auto");
    assert!(bare.get("temperature").is_none());

    let mut body = json!({
        "instructions": "Base rules",
        "input": [
            {"role": "system", "content": [{"type": "input_text", "text": "Part one"}, {"type": "input_text", "text": "Part two"}]},
            {"role": "system", "content": "Second prompt"},
            {"role": "user", "content": "go"}
        ],
        "tools": [
            {"type": "function", "name": "read", "strict": true, "parameters": {}},
            {"type": "web_search"}
        ],
        "tool_choice": "required",
        "parallel_tool_calls": false,
        "previous_response_id": "resp_1",
        "prompt_cache_retention": "24h"
    });
    prepare_codex_request(&mut body);
    assert_eq!(
        body["instructions"],
        "Base rules\n\nPart one\nPart two\n\nSecond prompt"
    );
    assert_eq!(body["input"].as_array().unwrap().len(), 1);
    assert_eq!(body["tools"][0]["strict"], Value::Null);
    assert!(
        body["tools"][1].get("strict").is_none(),
        "hosted tools are left alone"
    );
    assert_eq!(
        body["tool_choice"], "required",
        "the caller's choice stands"
    );
    assert_eq!(body["parallel_tool_calls"], false);
    assert!(body.get("previous_response_id").is_none());
    assert!(body.get("prompt_cache_retention").is_none());

    let mut not_an_object = json!(["untouched"]);
    prepare_codex_request(&mut not_an_object);
    assert_eq!(not_an_object, json!(["untouched"]));
}

/// A stream that ends with `response.done` and no output gets the items completed along the way,
/// in output order, and usage totals the parser needs.
#[test]
fn codex_done_without_output_is_rebuilt_from_completed_items() {
    let mut decoder = CodexEventDecoder::default();
    let message = json!({
        "type": "message", "id": "msg_1", "role": "assistant", "status": "completed",
        "content": [{"type": "output_text", "text": "Done.", "annotations": []}]
    });
    let call = json!({
        "type": "function_call", "id": "fc_1", "call_id": "call_1", "name": "read",
        "arguments": "{}", "status": "completed"
    });
    // Completed out of order: the rebuilt output follows `output_index`.
    for (index, item) in [(1, &call), (0, &message)] {
        let event = decoder
            .decode(
                &json!({"type": "response.output_item.done", "output_index": index, "item": item})
                    .to_string(),
            )
            .unwrap();
        assert!(matches!(
            event,
            Some(rs::ResponseStreamEvent::ResponseOutputItemDone(_))
        ));
    }
    let done = decoder
        .decode(
            &json!({"type": "response.done", "response": {
                "id": "resp_1", "status": "completed", "model": "gpt-codex",
                "usage": {"input_tokens": 12, "output_tokens": 3}
            }})
            .to_string(),
        )
        .unwrap()
        .unwrap();
    let rs::ResponseStreamEvent::ResponseCompleted(completed) = done else {
        panic!("response.done with a completed status is a completion: {done:?}");
    };
    let output = serde_json::to_value(&completed.response.output).unwrap();
    assert_eq!(output[0]["id"], "msg_1");
    assert_eq!(output[1]["call_id"], "call_1");
    let usage = completed.response.usage.expect("usage is kept");
    assert_eq!(usage.total_tokens, 15);
}

/// A failed or cancelled `response.done` is a failure; events that are not part of the Responses
/// stream, carry no type, or are new non-terminal kinds are skipped; broken JSON is an error.
#[test]
fn codex_decoder_maps_failures_and_skips_what_it_does_not_know() {
    let mut decoder = CodexEventDecoder::default();
    for status in ["failed", "cancelled"] {
        let event = decoder
            .decode(&json!({"type": "response.done", "response": {"status": status}}).to_string())
            .unwrap()
            .unwrap();
        assert!(
            matches!(event, rs::ResponseStreamEvent::ResponseFailed(_)),
            "{status}: {event:?}"
        );
    }
    assert!(
        decoder
            .decode(r#"{"type":"codex.rate_limits","limits":[]}"#)
            .unwrap()
            .is_none()
    );
    assert!(decoder.decode(r#"{"no_type":true}"#).unwrap().is_none());
    assert!(
        decoder
            .decode(r#"{"type":"response.brand_new_event","sequence_number":3}"#)
            .unwrap()
            .is_none()
    );
    assert!(matches!(
        decoder.decode("not json"),
        Err(SamplingError::Serialization(_))
    ));
}

/// Only DeepSeek, GLM and Meta speak a Chat Completions dialect; the cap each puts on output.
#[test]
fn chat_dialects_are_chosen_by_backend() {
    assert_eq!(
        ChatDialect::of(&ApiBackend::DeepSeek),
        Some(ChatDialect::DeepSeek)
    );
    assert_eq!(ChatDialect::of(&ApiBackend::Glm), Some(ChatDialect::Glm));
    assert_eq!(ChatDialect::of(&ApiBackend::Meta), Some(ChatDialect::Meta));
    for plain in [
        ApiBackend::ChatCompletions,
        ApiBackend::Responses,
        ApiBackend::OpenRouter,
        ApiBackend::OpenAiCodex,
        ApiBackend::Messages,
    ] {
        assert_eq!(ChatDialect::of(&plain), None, "{plain:?}");
    }
    for (dialect, cap) in [
        (ChatDialect::DeepSeek, 393_216),
        (ChatDialect::Glm, 131_072),
        (ChatDialect::Meta, 131_072),
    ] {
        let mut body = json!({"messages": [], "max_tokens": 10_000_000});
        prepare_dialect_request(dialect, &mut body, None);
        assert_eq!(body["max_tokens"], cap, "{dialect:?}");
    }
}

/// A JSON schema response format is dropped for DeepSeek and GLM (which take `json_object` only)
/// and kept for Meta; `search_parameters` never goes out.
#[test]
fn dialects_drop_what_they_refuse() {
    let body = || {
        json!({
            "messages": [{"role": "user", "content": "hi"}],
            "response_format": {"type": "json_schema", "json_schema": {"name": "x", "schema": {}}},
            "search_parameters": {"mode": "auto"}
        })
    };
    for dialect in [ChatDialect::DeepSeek, ChatDialect::Glm] {
        let mut request = body();
        prepare_dialect_request(dialect, &mut request, None);
        assert!(request.get("response_format").is_none(), "{dialect:?}");
        assert!(request.get("search_parameters").is_none());
    }
    let mut meta = body();
    prepare_dialect_request(ChatDialect::Meta, &mut meta, None);
    assert_eq!(meta["response_format"]["type"], "json_schema");
    assert!(meta.get("search_parameters").is_none());

    let mut json_object = json!({"messages": [], "response_format": {"type": "json_object"}});
    prepare_dialect_request(ChatDialect::DeepSeek, &mut json_object, None);
    assert_eq!(json_object["response_format"]["type"], "json_object");
}

/// Of a response's cache diagnostics, only a change the API located is worth showing; a missing
/// comparison, or one still running, is not.
#[test]
fn only_a_located_change_is_reported_as_a_cache_miss() {
    let diagnostics =
        |value: Value| -> messages::CacheDiagnostics { serde_json::from_value(value).unwrap() };
    assert!(note_cache_diagnostics(None, 0).is_none());
    assert!(note_cache_diagnostics(Some(&diagnostics(json!({}))), 10).is_none());
    for kind in [
        "previous_message_not_found",
        "unavailable",
        "some_future_kind",
    ] {
        let found = diagnostics(json!({"cache_miss_reason": {"type": kind}}));
        assert!(note_cache_diagnostics(Some(&found), 10).is_none(), "{kind}");
    }
    for (kind, changed) in [
        (
            "model_changed",
            xai_grok_sampling_types::PromptCacheChange::Model,
        ),
        (
            "system_changed",
            xai_grok_sampling_types::PromptCacheChange::System,
        ),
        (
            "tools_changed",
            xai_grok_sampling_types::PromptCacheChange::Tools,
        ),
        (
            "messages_changed",
            xai_grok_sampling_types::PromptCacheChange::Messages,
        ),
    ] {
        let found = diagnostics(
            json!({"cache_miss_reason": {"type": kind, "cache_missed_input_tokens": 1234}}),
        );
        let miss = note_cache_diagnostics(Some(&found), 50).expect(kind);
        assert_eq!(miss.changed, changed);
        assert_eq!(miss.missed_input_tokens, 1234);
    }
    let unsized_miss = diagnostics(json!({"cache_miss_reason": {"type": "tools_changed"}}));
    assert_eq!(
        note_cache_diagnostics(Some(&unsized_miss), 0)
            .unwrap()
            .missed_input_tokens,
        0
    );
}
