//! Provider-specific wire adaptation. Authentication is resolved by the caller.
use std::collections::{BTreeMap, HashMap};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{LazyLock, Mutex, PoisonError};

use crate::config::OpenRouterCapabilities;
use base64::{Engine as _, engine::general_purpose::URL_SAFE_NO_PAD};
use serde_json::{Value, json};
use xai_grok_sampling_types::{
    AnthropicOptions, ApiBackend, PromptCacheTtl, Result, SamplingError, messages, rs,
};

/// Codex's sticky-routing token. The first response of a turn carries it; every later request of
/// that turn echoes it so the turn stays on the backend holding its prompt cache. Another turn
/// must not send it.
pub(crate) const CODEX_TURN_STATE_HEADER: &str = "x-codex-turn-state";

/// Every request builds a new sampling client, so the tokens outlive clients here.
pub(crate) static CODEX_TURN_STATES: LazyLock<CodexTurnStates> =
    LazyLock::new(CodexTurnStates::default);

/// A token is only ever read back for its session's current turn, so a full map is cleared
/// rather than pruned.
const CODEX_TURN_STATE_SESSIONS: usize = 256;

/// The turn-state token each Codex session received, with the turn it belongs to.
#[derive(Default)]
pub(crate) struct CodexTurnStates(Mutex<HashMap<String, (String, String)>>);

impl CodexTurnStates {
    /// The token `session` received during `turn`. One from an earlier turn is forgotten.
    pub(crate) fn get(&self, session: &str, turn: &str) -> Option<String> {
        let mut states = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        match states.get(session) {
            Some((stored_turn, token)) if stored_turn == turn => Some(token.clone()),
            Some(_) => {
                states.remove(session);
                None
            }
            None => None,
        }
    }

    /// The first token a turn receives wins, as in the Codex CLI.
    pub(crate) fn remember(&self, session: &str, turn: &str, token: &str) {
        let mut states = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        if states
            .get(session)
            .is_some_and(|(stored_turn, _)| stored_turn == turn)
        {
            return;
        }
        if states.len() >= CODEX_TURN_STATE_SESSIONS && !states.contains_key(session) {
            states.clear();
        }
        states.insert(session.to_owned(), (turn.to_owned(), token.to_owned()));
    }
}

/// Read a routing claim from the bearer sent on this request. This is not JWT
/// validation; authorization remains the subscription server's responsibility.
pub(crate) fn codex_account_id(bearer: &str) -> Option<String> {
    let payload = bearer.split('.').nth(1)?;
    let claims: Value =
        serde_json::from_slice(&URL_SAFE_NO_PAD.decode(payload.trim_end_matches('=')).ok()?)
            .ok()?;
    claims
        .get("https://api.openai.com/auth")?
        .get("chatgpt_account_id")?
        .as_str()
        .filter(|id| !id.is_empty())
        .map(str::to_owned)
}

pub(crate) fn codex_base_url(base_url: &str) -> String {
    let Ok(mut url) = reqwest::Url::parse(base_url) else {
        return base_url.to_owned();
    };
    let path = url.path().trim_end_matches('/');
    let path = path.strip_suffix("/responses").unwrap_or(path);
    let path = if path.ends_with("/codex") {
        path.to_owned()
    } else {
        format!("{path}/codex")
    };
    url.set_path(&path);
    url.to_string()
}

pub(crate) fn prepare_codex_request(body: &mut Value) {
    let Some(body) = body.as_object_mut() else {
        return;
    };
    body.insert("store".into(), json!(false));
    body.insert("stream".into(), json!(true));
    // Subscription inference does not accept the general Responses API's
    // output limit, stateful response lookup or xAI streaming extension.
    for key in [
        "max_output_tokens",
        "max_tool_calls",
        "temperature",
        "top_p",
        "stream_tool_calls",
        "previous_response_id",
        "conversation",
        "truncation",
        "prompt_cache_retention",
    ] {
        body.remove(key);
    }
    let mut instructions = body
        .remove("instructions")
        .and_then(|v| v.as_str().map(str::to_owned))
        .unwrap_or_default();
    if let Some(input) = body.get_mut("input").and_then(Value::as_array_mut) {
        // The initial system prompt belongs in `instructions`. Later system
        // reminders retain their position as developer messages.
        while input
            .first()
            .and_then(|item| item.get("role"))
            .and_then(Value::as_str)
            == Some("system")
        {
            let item = input.remove(0);
            let content = item.get("content");
            let text = content
                .and_then(Value::as_str)
                .map(str::to_owned)
                .unwrap_or_else(|| {
                    content
                        .and_then(Value::as_array)
                        .into_iter()
                        .flatten()
                        .filter_map(|part| part.get("text").and_then(Value::as_str))
                        .collect::<Vec<_>>()
                        .join("\n")
                });
            if !instructions.is_empty() && !text.is_empty() {
                instructions.push_str("\n\n");
            }
            instructions.push_str(&text);
        }
        for item in input.iter_mut() {
            if item.get("role").and_then(Value::as_str) == Some("system") {
                item["role"] = json!("developer");
            }
        }
        // Plaintext reasoning synthesized by a different provider has no
        // server-issued identity/signature and cannot be replayed to Codex.
        input.retain(|item| {
            item.get("type").and_then(Value::as_str) != Some("reasoning")
                || item
                    .get("encrypted_content")
                    .and_then(Value::as_str)
                    .is_some_and(|s| !s.is_empty())
        });
    }
    if instructions.is_empty() {
        instructions = "You are a helpful assistant.".into();
    }
    body.insert("instructions".into(), json!(instructions));
    body.entry("parallel_tool_calls").or_insert(json!(true));
    body.entry("tool_choice").or_insert(json!("auto"));
    if let Some(tools) = body.get_mut("tools").and_then(Value::as_array_mut) {
        for tool in tools {
            if tool.get("type").and_then(Value::as_str) == Some("function") {
                // Coding tool schemas have optional fields; do not opt them
                // into Responses' stricter required-field interpretation.
                tool["strict"] = Value::Null;
            }
        }
    }
}

/// OpenRouter's documented limit for `session_id`.
const OPENROUTER_SESSION_ID_MAX_CHARS: usize = 256;

/// The least output a request to a model that reasons is given on OpenRouter. The reasoning is
/// spent from the same budget, and some models (Muse Spark) cannot be told not to reason, so a call
/// sized for its answer alone (a session title asks for 100 tokens) ends before it answers.
const OPENROUTER_REASONING_MIN_TOKENS: u64 = 4096;

/// `cache_key` names the conversation whose prompt cache this request should reuse.
/// `context_window` is the model's, from the catalog; `0` (unknown) leaves `max_tokens` as it is.
pub(crate) fn prepare_openrouter_request(
    body: &mut Value,
    cache_key: Option<&str>,
    context_window: u64,
    capabilities: &OpenRouterCapabilities,
) {
    let Some(body) = body.as_object_mut() else {
        return;
    };
    if let Some(effort) = body.remove("reasoning_effort")
        && capabilities.supports_reasoning != Some(false)
        && (capabilities.supported_efforts.is_empty()
            || capabilities
                .supported_efforts
                .iter()
                .any(|name| Some(name.as_str()) == effort.as_str()))
    {
        body.insert("reasoning".into(), json!({"effort": effort}));
    }
    body.remove("search_parameters");
    if capabilities.supports_tools == Some(false) {
        for key in ["tools", "tool_choice", "parallel_tool_calls"] {
            body.remove(key);
        }
    }
    ask_for_forced_tool_in_words(body);
    if let Some(parameters) = &capabilities.supported_parameters {
        // A provider may accept tools but reject an explicit tool_choice.
        // Never turn a caller's "none" into permission to call a tool.
        for key in [
            "temperature",
            "top_p",
            "frequency_penalty",
            "presence_penalty",
            "tool_choice",
            "parallel_tool_calls",
        ] {
            if parameters.iter().any(|p| p == key) {
                continue;
            }
            if key == "tool_choice" && body.get(key).and_then(Value::as_str) == Some("none") {
                body.remove("tools");
                body.remove("parallel_tool_calls");
            }
            body.remove(key);
        }
    }
    leave_room_to_reason(body, capabilities);
    prepare_chat_images(body, capabilities.image_input);
    // Without a session OpenRouter pins a provider only after it has seen a cache hit, so the first
    // requests of a conversation can land on providers that each keep their own cache.
    // OpenAI and Meta route on `prompt_cache_key` themselves.
    if let Some(key) = cache_key
        .filter(|key| !key.is_empty() && key.chars().count() <= OPENROUTER_SESSION_ID_MAX_CHARS)
    {
        body.insert("session_id".into(), json!(key));
        body.insert("prompt_cache_key".into(), json!(key));
    }
    let explicit_cache = body
        .get("model")
        .and_then(Value::as_str)
        .is_some_and(caches_only_at_breakpoints);
    if let Some(messages) = body.get_mut("messages").and_then(Value::as_array_mut) {
        for message in messages.iter_mut() {
            if let Some(message) = message.as_object_mut() {
                message.remove("model_id");
                if let Some(reasoning) = message.remove("reasoning_content")
                    && message
                        .get("reasoning_details")
                        .and_then(Value::as_array)
                        .is_none_or(Vec::is_empty)
                {
                    message.insert("reasoning".into(), reasoning);
                }
            }
        }
        if explicit_cache {
            mark_cache_breakpoints(messages);
        }
    }
    hold_to_learned_output_limit(body);
    fit_output_to_context(body, context_window);
}

/// Make one conservative retry when a route rejects sampling options. The
/// public catalog describes a model, not every endpoint that may serve it.
/// Keep the model, tool contract, history and signed reasoning intact.
pub(crate) fn relax_openrouter_options(body: &mut Value, message: &str) -> bool {
    let Some(body) = body.as_object_mut() else {
        return false;
    };
    let text = message.trim().to_ascii_lowercase();
    let opaque = text.rsplit(": ").next() == Some("provider returned error");
    // A model switch or restored history can contain a tool call made
    // without reasoning. Never invent the missing thought or signature.
    if text.contains("reasoning_content")
        && ["missing", "required", "must be passed"]
            .iter()
            .any(|term| text.contains(term))
        && body.get("reasoning") != Some(&json!({"enabled":false}))
    {
        body.insert("reasoning".into(), json!({"enabled":false}));
        return true;
    }
    if !opaque
        && (![
            "unsupported",
            "not support",
            "invalid",
            "only",
            "not allowed",
            "must be",
            "must equal",
            "fixed",
            "not permitted",
            "not available",
        ]
        .iter()
        .any(|term| text.contains(term))
            || xai_grok_sampling_types::is_context_length_error(message))
    {
        return false;
    }
    let mut changed = false;
    for key in [
        "temperature",
        "top_p",
        "frequency_penalty",
        "presence_penalty",
        "reasoning",
        "parallel_tool_calls",
        "prompt_cache_key",
        "tool_choice",
    ] {
        if key == "tool_choice" && body.get(key).and_then(Value::as_str) != Some("auto") {
            continue;
        }
        if (opaque || text.contains(key)) && body.remove(key).is_some() {
            changed = true;
        }
    }
    // Some routes hide their true output ceiling. Never raise a caller's
    // budget or teach the shared limit cache a guessed value.
    if opaque
        && body
            .get("max_tokens")
            .and_then(Value::as_u64)
            .is_some_and(|n| n > 8192)
    {
        body.insert("max_tokens".into(), json!(8192));
        changed = true;
    }
    changed
}

/// The name a model's learned output limit is kept under: the picker's id for the model.
fn output_limit_key(model: &str) -> String {
    format!("openrouter/{model}")
}

/// Ask for no more output than the model's provider has already refused more than.
fn hold_to_learned_output_limit(body: &mut serde_json::Map<String, Value>) {
    let (Some(model), Some(limit)) = (
        body.get("model").and_then(Value::as_str),
        body.get("max_tokens").and_then(Value::as_u64),
    ) else {
        return;
    };
    if let Some(learned) = xai_grok_models::output_limits::learned(&output_limit_key(model))
        && learned < limit
    {
        body.insert("max_tokens".into(), json!(learned));
    }
}

/// The output limit an OpenRouter request went out with, kept to read a refusal of it against.
#[derive(Clone, Debug, PartialEq)]
pub(crate) struct SentOutputLimit {
    model: String,
    max_tokens: u64,
}

impl SentOutputLimit {
    /// What `body`, as it is sent, asks for. `None` when it names no limit: then a refusal is not
    /// about one.
    pub(crate) fn of(body: &Value) -> Option<Self> {
        Some(Self {
            model: body.get("model")?.as_str()?.to_owned(),
            max_tokens: body.get("max_tokens")?.as_u64()?,
        })
    }
}

/// The least limit a refusal is believed to name. Below it a number in an error message is more
/// likely something else, and no model worth a coding turn stops there.
const LEARNED_OUTPUT_LIMIT_MIN: u64 = 1024;

/// The least limit arrived at by halving, when a refusal names no number.
const HALVED_OUTPUT_LIMIT_MIN: u64 = 4096;

/// Learn from an error response to a request that asked for `sent`. `body` is the response as it
/// arrived: OpenRouter wraps the provider's own message, which is where the limit is named.
/// Returns the limit the same request asks for when sent again, if that is now lower.
pub(crate) fn learn_output_limit_from_response(
    sent: &SentOutputLimit,
    status: reqwest::StatusCode,
    body: &str,
) -> Option<u64> {
    // A 402 names what the account can afford and a 429 what the rate allows: neither is the model's limit.
    if !matches!(status.as_u16(), 400 | 422) {
        return None;
    }
    learn_refused_output_limit(sent, body)
}

/// Learn from an error that arrived inside a response stream; see [`learn_output_limit_from_response`].
pub(crate) fn learn_output_limit_from_stream(
    sent: &SentOutputLimit,
    error: &SamplingError,
) -> Option<u64> {
    match error {
        SamplingError::StreamError { message, .. } => learn_refused_output_limit(sent, message),
        _ => None,
    }
}

fn learn_refused_output_limit(sent: &SentOutputLimit, message: &str) -> Option<u64> {
    let limit = refused_output_limit(message, sent.max_tokens)?;
    let key = output_limit_key(&sent.model);
    if xai_grok_models::output_limits::learn(&key, limit) {
        tracing::warn!(
            model = %sent.model,
            sent = sent.max_tokens,
            limit,
            "the provider refused the output limit; this model is asked for less from here on"
        );
    }
    // Another request may have learned the limit first. Either way this one now asks for less.
    xai_grok_models::output_limits::learned(&key).filter(|known| *known < sent.max_tokens)
}

/// The output limit to ask for after `message` refused a request that asked for `sent`, or `None`
/// when the message is about something else.
///
/// Providers word this each their own way and none sends a code for it:
/// MiniMax "does not support max tokens > 262144", OpenAI "max_tokens is too large: 100000. This
/// model supports at most 16384 completion tokens", Anthropic "max_tokens: 200000 > 64000, which
/// is the maximum allowed number of output tokens", DeepSeek "the valid range of max_tokens is
/// [1, 8192]". So this reads for the parameter's name, words that set a bound, and the largest
/// number below what was sent. A refusal that names no number halves the limit. A wrong reading
/// only ever asks for less, and is forgotten after `output_limits::LEARNED_LIMIT_TTL`.
fn refused_output_limit(message: &str, sent: u64) -> Option<u64> {
    if xai_grok_sampling_types::is_context_length_error(message) {
        return None;
    }
    let text: String = message
        .chars()
        .map(|c| match c {
            '_' | '-' => ' ',
            c => c.to_ascii_lowercase(),
        })
        .collect();
    let has = |words: &[&str]| words.iter().any(|word| text.contains(word));
    if !has(&[
        "max tokens",
        "max completion tokens",
        "max output tokens",
        "max new tokens",
        "maxtokens",
        "maxoutputtokens",
        "maxcompletiontokens",
    ]) {
        return None;
    }
    // What the account can pay for or the rate allows is not what the model takes.
    if has(&[
        "credit",
        "afford",
        "balance",
        "quota",
        "rate limit",
        "per minute",
    ]) {
        return None;
    }
    let named = standalone_numbers(message)
        .into_iter()
        .filter(|number| (LEARNED_OUTPUT_LIMIT_MIN..sent).contains(number))
        .max();
    match named {
        Some(limit) => has(&[
            ">",
            "<",
            "≤",
            "too large",
            "too high",
            "too big",
            "exceed",
            "at most",
            "no more than",
            "maximum",
            "less than",
            "greater than",
            "larger than",
            "above",
            "up to",
            "limit",
            "range",
            "not support",
            "cannot be",
        ])
        // Vertex: "the supported range is from 1 (inclusive) to 65537 (exclusive)".
        .then(|| limit - u64::from(text.contains("(exclusive)"))),
        // Only wording that can mean nothing but "too much": a request can also be refused for
        // a limit that is too low for the reasoning it asks for.
        None => (sent / 2 >= HALVED_OUTPUT_LIMIT_MIN
            && has(&[
                "too large",
                "too high",
                "too big",
                "at most",
                "no more than",
                "less than or equal",
            ]))
        .then_some(sent / 2),
    }
}

/// The whole numbers in `message` that stand alone: "262144" and "1,048,576", but not the digits
/// of a model name, a version or a date ("MiniMax-M4", "gpt-4o-2024-08-06", "v4.1").
fn standalone_numbers(message: &str) -> Vec<u64> {
    let bytes = message.as_bytes();
    let digit = |at: usize| bytes.get(at).is_some_and(u8::is_ascii_digit);
    let mut numbers = Vec::new();
    let mut at = 0;
    while at < bytes.len() {
        if !digit(at) {
            at += 1;
            continue;
        }
        let start = at;
        let mut value = Some(0u64);
        let mut first_group = None;
        loop {
            while let Some(byte) = bytes.get(at).filter(|byte| byte.is_ascii_digit()) {
                value = value
                    .and_then(|value| value.checked_mul(10))
                    .and_then(|value| value.checked_add(u64::from(byte - b'0')));
                at += 1;
            }
            // A thousands separator: after at most three digits, a comma, exactly three digits,
            // and then no fourth.
            let separator = bytes.get(at) == Some(&b',')
                && *first_group.get_or_insert(at - start) <= 3
                && digit(at + 1)
                && digit(at + 2)
                && digit(at + 3)
                && !digit(at + 4);
            if !separator {
                break;
            }
            at += 1;
        }
        let joins = |byte: &u8| byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_' | b'/');
        let joined_before = start
            .checked_sub(1)
            .and_then(|before| bytes.get(before))
            .is_some_and(|byte| joins(byte) || *byte == b'.');
        let joined_after =
            bytes.get(at).is_some_and(joins) || (bytes.get(at) == Some(&b'.') && digit(at + 1));
        if let Some(value) = value.filter(|_| !joined_before && !joined_after) {
            numbers.push(value);
        }
    }
    numbers
}

/// Turn a forced tool call into `auto` and ask for the call in words.
///
/// Which tool choices a model takes depends on the provider OpenRouter routes it to, and the
/// catalog lists `tool_choice` either way: Meta's endpoints refuse anything but `auto` with a 400,
/// and models refuse a forced call while they reason. The caller already copes with no call.
fn ask_for_forced_tool_in_words(body: &mut serde_json::Map<String, Value>) {
    let instruction = match body.get("tool_choice") {
        Some(Value::String(choice)) if choice == "required" => tool_call_instruction(None),
        Some(choice @ Value::Object(_)) => {
            tool_call_instruction(choice.pointer("/function/name").and_then(Value::as_str))
        }
        _ => return,
    };
    body.insert("tool_choice".into(), json!("auto"));
    if let Some(content) = body
        .get_mut("messages")
        .and_then(Value::as_array_mut)
        .and_then(|messages| messages.last_mut())
        .filter(|message| message.get("role").and_then(Value::as_str) == Some("user"))
        .and_then(|message| message.get_mut("content"))
    {
        match content {
            Value::String(text) => {
                text.push_str("\n\n");
                text.push_str(&instruction);
            }
            Value::Array(parts) => parts.push(json!({"type": "text", "text": instruction})),
            other => *other = Value::String(instruction),
        }
    }
}

/// What a request that was meant to force a tool call asks for in words; `None` is any tool.
fn tool_call_instruction(name: Option<&str>) -> String {
    match name {
        Some(name) => format!("Answer by calling the `{name}` tool."),
        None => "Answer by calling one of the tools.".to_owned(),
    }
}

/// Give a model that reasons room to answer a call with a small output budget.
///
/// Such a call is sized for its answer alone, so it is given [`OPENROUTER_REASONING_MIN_TOKENS`],
/// and unless it names an effort it asks for the least the model takes: left to the model's
/// default, Muse Spark spent over 1,000 tokens reasoning about a session title.
fn leave_room_to_reason(
    body: &mut serde_json::Map<String, Value>,
    capabilities: &OpenRouterCapabilities,
) {
    let short = body
        .get("max_tokens")
        .and_then(Value::as_u64)
        .is_some_and(|limit| limit < OPENROUTER_REASONING_MIN_TOKENS);
    if !short || capabilities.supports_reasoning == Some(false) {
        return;
    }
    let floor =
        OPENROUTER_REASONING_MIN_TOKENS.min(capabilities.max_output_tokens.unwrap_or(u64::MAX));
    if body
        .get("max_tokens")
        .and_then(Value::as_u64)
        .is_some_and(|n| n < floor)
    {
        body.insert("max_tokens".into(), json!(floor));
    }
    if !body.contains_key("reasoning")
        && let Some(effort) = capabilities.lightest_reasoning_effort
    {
        body.insert("reasoning".into(), json!({"effort": effort}));
    }
}

/// What an inline attachment (a `data:` URL) counts for in [`estimated_prompt_tokens`]: a large
/// image costs a few thousand tokens on most models, whatever the size of its encoding.
const ATTACHMENT_TOKENS: u64 = 5_000;

/// Shrink `max_tokens` so the prompt and the output fit in the window together.
///
/// OpenRouter refuses a request whose prompt plus `max_tokens` exceeds the window. Its catalog
/// lists many models (every 1M-token `~…-latest` alias among them) with an output ceiling of 90%
/// of the window, so sent as it is, that ceiling refused every prompt over about a tenth of it.
fn fit_output_to_context(body: &mut serde_json::Map<String, Value>, context_window: u64) {
    let Some(limit) = body.get("max_tokens").and_then(Value::as_u64) else {
        return;
    };
    if context_window == 0 {
        return;
    }
    let prompt = estimated_prompt_tokens(body);
    // Room for a tokenizer that splits the prompt finer than OpenRouter's count does.
    let reserved = prompt.saturating_add(prompt / 8);
    // An estimate that leaves no room still leaves enough to answer with: the estimate runs high,
    // and a prompt that really fills the window is refused whatever the output limit.
    let fit = context_window
        .saturating_sub(reserved)
        .max(context_window / 16)
        .max(1);
    if limit > fit {
        body.insert("max_tokens".into(), json!(fit));
    }
}

/// About the tokens OpenRouter counts for `body`: an ASCII byte is a quarter of one, as its count
/// of English and code comes out, and any other byte a third, which makes a CJK character one.
/// Each inline attachment counts [`ATTACHMENT_TOKENS`].
fn estimated_prompt_tokens(body: &serde_json::Map<String, Value>) -> u64 {
    #[derive(Default)]
    struct Count {
        ascii: u64,
        other: u64,
        attachments: u64,
    }
    impl Count {
        fn text(&mut self, text: &str) {
            if text.starts_with("data:") {
                self.attachments += 1;
                return;
            }
            let ascii = text.bytes().filter(u8::is_ascii).count();
            self.ascii += ascii as u64;
            self.other += (text.len() - ascii) as u64;
        }
        fn value(&mut self, value: &Value) {
            match value {
                Value::String(text) => self.text(text),
                Value::Array(items) => items.iter().for_each(|item| self.value(item)),
                Value::Object(map) => {
                    for (key, child) in map {
                        self.text(key);
                        self.value(child);
                    }
                }
                Value::Null | Value::Bool(_) | Value::Number(_) => {}
            }
        }
    }
    let mut count = Count::default();
    for (key, value) in body {
        count.text(key);
        count.value(value);
    }
    count.ascii / 4 + count.other / 3 + count.attachments.saturating_mul(ATTACHMENT_TOKENS)
}

/// Only Claude needs marked breakpoints to cache at all. Other models on OpenRouter cache prefixes
/// by themselves, and marking them would only add cache writes (GPT-5.6 and later bill those).
fn caches_only_at_breakpoints(model: &str) -> bool {
    model
        .strip_prefix('~')
        .unwrap_or(model)
        .starts_with("anthropic/")
}

/// Marks the system prompt, the newest message, and where the previous request ended: three of the
/// four breakpoints Anthropic allows. The last one keeps a turn that appended more than the 20-block
/// lookback reading the previous request's entry instead of writing the whole prefix again.
fn mark_cache_breakpoints(messages: &mut [Value]) {
    fn role(message: &Value) -> Option<&str> {
        message.get("role").and_then(Value::as_str)
    }
    fn carries_breakpoint(message: &Value) -> bool {
        matches!(role(message), Some("user" | "tool"))
    }
    if let Some(system) = messages
        .iter_mut()
        .find(|message| role(message) == Some("system"))
    {
        mark_cache_breakpoint(system);
    }
    let Some(tip) = messages.iter().rposition(carries_breakpoint) else {
        return;
    };
    let previous = messages.get(..tip).and_then(|before_tip| {
        let assistant = before_tip
            .iter()
            .rposition(|message| role(message) == Some("assistant"))?;
        before_tip
            .get(..assistant)?
            .iter()
            .rposition(carries_breakpoint)
    });
    for index in std::iter::once(tip).chain(previous) {
        if let Some(message) = messages.get_mut(index) {
            mark_cache_breakpoint(message);
        }
    }
}

/// A tool result takes the marker on the message, as OpenRouter's own SDK sends it; other roles
/// take it on their last text part, so plain-string content becomes a one-part array.
fn mark_cache_breakpoint(message: &mut Value) {
    let marker = json!({"type": "ephemeral"});
    let Some(message) = message.as_object_mut() else {
        return;
    };
    if message.get("role").and_then(Value::as_str) == Some("tool") {
        message.insert("cache_control".into(), marker);
        return;
    }
    let Some(content) = message.get_mut("content") else {
        return;
    };
    match content {
        // Anthropic rejects an empty text block, so an empty message stays as it is.
        Value::String(text) if !text.is_empty() => {
            let text = std::mem::take(text);
            *content = json!([{"type": "text", "text": text, "cache_control": marker}]);
        }
        Value::Array(parts) => {
            let last_text = parts
                .iter()
                .rposition(|part| part.get("type").and_then(Value::as_str) == Some("text"));
            if let Some(part) = last_text
                .or_else(|| parts.len().checked_sub(1))
                .and_then(|index| parts.get_mut(index))
                .and_then(Value::as_object_mut)
            {
                part.insert("cache_control".into(), marker);
            }
        }
        _ => {}
    }
}

/// The API version every request to Anthropic's endpoint names.
pub(crate) const ANTHROPIC_VERSION: &str = "2023-06-01";

/// Lets a request say what the API does with a replayed thinking block whose conversation has since been edited.
/// The request body names a field this beta defines, so the two always travel together.
pub(crate) const ANTHROPIC_THINKING_BINDING_BETA: &str = "thinking-binding-controls-2026-08-01";

/// Set once Anthropic has refused the beta itself. Betas are renamed and retired, and a refused header
/// fails every request, so from then on this process sends neither the header nor its field.
/// Every request builds a new sampling client, so the flag lives here.
static ANTHROPIC_THINKING_BINDING_REFUSED: AtomicBool = AtomicBool::new(false);

/// Whether requests still carry the thinking-binding beta and the field it defines.
pub(crate) fn anthropic_sends_thinking_binding() -> bool {
    !ANTHROPIC_THINKING_BINDING_REFUSED.load(Ordering::Relaxed)
}

/// Whether a 400 from Anthropic refuses the beta header's value or the field it defines.
/// A block that fails the check the beta controls is a different 400: it names the beta too, as
/// the remedy, and must not turn the remedy off.
fn anthropic_refuses_thinking_binding(status: reqwest::StatusCode, message: &str) -> bool {
    status == reqwest::StatusCode::BAD_REQUEST
        && !message.contains("bound to a different conversation")
        && ((message.contains("anthropic-beta")
            && message.contains(ANTHROPIC_THINKING_BINDING_BETA))
            || (message.contains("block_binding") && message.contains("Extra inputs")))
}

/// Set once Anthropic has refused the `diagnostics` field, for the reason the beta above has its flag:
/// a refused field fails every request that carries it.
static ANTHROPIC_CACHE_DIAGNOSTICS_REFUSED: AtomicBool = AtomicBool::new(false);

/// Whether a 400 from Anthropic refuses the request's `diagnostics` object or the id inside it.
/// The API names the field it refuses by its path, as in `thinking.block_binding: Extra inputs are not permitted`.
fn anthropic_refuses_cache_diagnostics(status: reqwest::StatusCode, message: &str) -> bool {
    status == reqwest::StatusCode::BAD_REQUEST
        && (message.starts_with("diagnostics:")
            || message.contains(" diagnostics:")
            || message.contains("diagnostics.previous_message_id"))
}

/// Called with every error Anthropic's endpoint answers. Returns what to tell the user when the
/// error made this process give something up, in which case the same request sent again goes without it.
pub(crate) fn note_anthropic_error(
    status: reqwest::StatusCode,
    message: &str,
) -> Option<&'static str> {
    if anthropic_refuses_thinking_binding(status, message) {
        if !ANTHROPIC_THINKING_BINDING_REFUSED.swap(true, Ordering::Relaxed) {
            tracing::warn!(
                beta = ANTHROPIC_THINKING_BINDING_BETA,
                "Anthropic refused the thinking-binding beta; requests go without it from here on"
            );
        }
        return Some(" Crok has stopped sending that beta; send the message again.");
    }
    if anthropic_refuses_cache_diagnostics(status, message) {
        if !ANTHROPIC_CACHE_DIAGNOSTICS_REFUSED.swap(true, Ordering::Relaxed) {
            tracing::warn!(
                "Anthropic refused the cache diagnostics field; requests go without it from here on"
            );
        }
        return Some(" Crok has stopped asking for cache diagnostics; send the message again.");
    }
    None
}

/// Names the response before this request, so the API answers with where the two requests first
/// differ. Called last, on the request as it will be sent.
pub(crate) fn attach_cache_diagnostics(
    request: &mut messages::MessagesRequest,
    options: AnthropicOptions,
    chain: Option<&xai_grok_sampling_types::CacheChain>,
) -> bool {
    let Some(chain) = chain.filter(|_| {
        options.cache_diagnostics && !ANTHROPIC_CACHE_DIAGNOSTICS_REFUSED.load(Ordering::Relaxed)
    }) else {
        return false;
    };
    request.diagnostics = Some(messages::DiagnosticsParam {
        previous_message_id: chain.previous_message_id(),
    });
    true
}

/// Logs what a response's `diagnostics` says and returns the one finding worth showing the user:
/// a change the API located. `cache_read_input_tokens` is what the same response says it did read,
/// which stays high when the change came late in the prompt.
pub(crate) fn note_cache_diagnostics(
    diagnostics: Option<&messages::CacheDiagnostics>,
    cache_read_input_tokens: u64,
) -> Option<xai_grok_sampling_types::PromptCacheMiss> {
    use messages::CacheMissKind;
    use xai_grok_sampling_types::{PromptCacheChange, PromptCacheMiss};

    // No object: nothing was asked, there was nothing to compare, or the two requests match.
    let diagnostics = diagnostics?;
    let Some(reason) = &diagnostics.cache_miss_reason else {
        tracing::debug!(
            "cache diagnostics: the comparison was still running as the response began"
        );
        return None;
    };
    let changed = match &reason.r#type {
        CacheMissKind::ModelChanged => PromptCacheChange::Model,
        CacheMissKind::SystemChanged => PromptCacheChange::System,
        CacheMissKind::ToolsChanged => PromptCacheChange::Tools,
        CacheMissKind::MessagesChanged => PromptCacheChange::Messages,
        // None of these says the request changed: the API had nothing to compare, or did not compare.
        kind @ (CacheMissKind::PreviousMessageNotFound
        | CacheMissKind::Unavailable
        | CacheMissKind::Unknown(_)) => {
            tracing::info!(
                kind = kind.wire_str(),
                cache_read_input_tokens,
                "cache diagnostics: no comparison with the previous request"
            );
            return None;
        }
    };
    let missed_input_tokens = reason.cache_missed_input_tokens.unwrap_or_default();
    tracing::warn!(
        kind = reason.r#type.wire_str(),
        missed_input_tokens,
        cache_read_input_tokens,
        "cache diagnostics: this request differs from the previous one, whose prompt cache is read only up to the difference"
    );
    Some(PromptCacheMiss {
        changed,
        missed_input_tokens,
    })
}

/// The least output a call that was meant to force a tool is given. Current models think before they
/// answer and cannot be told not to, and the thinking is spent from the same budget.
const ANTHROPIC_FORCED_TOOL_MIN_TOKENS: u32 = 4096;

/// Shape a Messages request for Anthropic's own endpoint, which refuses fields that other Messages
/// hosts accept and has cache controls they lack.
pub(crate) fn prepare_anthropic_request(
    request: &mut messages::MessagesRequest,
    options: AnthropicOptions,
) {
    use messages::{
        CacheControl, ContentBlock, MessageContent, MessageRole, PrefixMismatchBehavior,
        SystemParam, ThinkingBlockBinding, ThinkingConfig, ToolChoiceParam,
    };

    // Opus 4.7 and later refuse sampling parameters with a 400; earlier models answer the same without them.
    request.temperature = None;
    request.top_p = None;
    request.top_k = None;

    // A forced tool call is refused by Opus 5.5, Sonnet 5.5 and Fable 5.1, and by every model while it thinks.
    // Ask for the call in words and leave room to think before it; the caller already copes with no call.
    let forced = match request.tool_choice.take() {
        Some(ToolChoiceParam::Tool { name }) => Some(tool_call_instruction(Some(&name))),
        Some(ToolChoiceParam::Any) => Some(tool_call_instruction(None)),
        other => {
            request.tool_choice = other;
            None
        }
    };
    if let Some(instruction) = forced {
        request.tool_choice = Some(ToolChoiceParam::Auto);
        request.max_tokens = request.max_tokens.max(ANTHROPIC_FORCED_TOOL_MIN_TOKENS);
        if let Some(last) = request
            .messages
            .last_mut()
            .filter(|message| matches!(message.role, MessageRole::User))
        {
            match &mut last.content {
                MessageContent::Text(text) => {
                    text.push_str("\n\n");
                    text.push_str(&instruction);
                }
                MessageContent::Blocks(blocks) => blocks.push(ContentBlock::Text {
                    text: instruction,
                    cache_control: None,
                }),
            }
        }
    }

    // A thinking block is signed over the conversation that produced it. Compaction, a rewind and the
    // pruning of old tool results all change that conversation, and an account opened since
    // 2026-08-31 then gets a 400 for the turn. Ask for the block to be left out instead.
    if anthropic_sends_thinking_binding()
        && let Some(ThinkingConfig::Adaptive { block_binding, .. }) = &mut request.thinking
    {
        *block_binding = Some(ThinkingBlockBinding {
            prefix_mismatch_behavior: PrefixMismatchBehavior::DropBlock,
        });
    }

    // A thinking block without a signature is another provider's reasoning, kept as text. The API refuses it.
    for message in &mut request.messages {
        if matches!(message.role, MessageRole::Assistant)
            && let MessageContent::Blocks(blocks) = &mut message.content
        {
            blocks.retain(|block| {
                !matches!(block, ContentBlock::Thinking { signature, .. } if signature.is_empty())
            });
        }
    }
    request.messages.retain(|message| {
        !matches!(message.role, MessageRole::Assistant)
            || !matches!(&message.content, MessageContent::Blocks(blocks) if blocks.is_empty())
    });

    let marker = CacheControl {
        ttl: (options.cache_ttl == PromptCacheTtl::OneHour)
            .then(|| options.cache_ttl.as_str().to_owned()),
        ..CacheControl::ephemeral()
    };
    // Tools are rendered ahead of the system prompt. Marked on their own they are read back by every
    // request with the same tools, whatever its system prompt: another session, a subagent, a side call.
    // This is the fourth and last breakpoint a request may carry.
    if let Some(last_tool) = request.tools.as_mut().and_then(|tools| tools.last_mut()) {
        last_tool.cache_control = Some(marker.clone());
    }
    // One lifetime for every entry: the API refuses a longer-lived breakpoint after a shorter-lived one.
    if let Some(SystemParam::Blocks(blocks)) = &mut request.system {
        for block in blocks {
            if block.cache_control.is_some() {
                block.cache_control = Some(marker.clone());
            }
        }
    }
    for message in &mut request.messages {
        let MessageContent::Blocks(blocks) = &mut message.content else {
            continue;
        };
        for block in blocks {
            if let ContentBlock::Text { cache_control, .. }
            | ContentBlock::Image { cache_control, .. }
            | ContentBlock::ToolUse { cache_control, .. }
            | ContentBlock::ToolResult { cache_control, .. } = block
                && cache_control.is_some()
            {
                *cache_control = Some(marker.clone());
            }
        }
    }
}

/// A Chat Completions host whose requests and responses differ from the OpenAI shape.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum ChatDialect {
    DeepSeek,
    Glm,
    Meta,
}

impl ChatDialect {
    pub(crate) fn of(backend: &ApiBackend) -> Option<Self> {
        match backend {
            ApiBackend::DeepSeek => Some(Self::DeepSeek),
            ApiBackend::Glm => Some(Self::Glm),
            ApiBackend::Meta => Some(Self::Meta),
            ApiBackend::ChatCompletions
            | ApiBackend::Responses
            | ApiBackend::OpenRouter
            | ApiBackend::OpenAiCodex
            | ApiBackend::Messages => None,
        }
    }

    fn name(self) -> &'static str {
        match self {
            Self::DeepSeek => "DeepSeek",
            Self::Glm => "GLM",
            Self::Meta => "Meta",
        }
    }

    /// The largest `max_tokens` the host accepts.
    fn max_output_tokens(self) -> u64 {
        match self {
            Self::DeepSeek => 393_216,
            Self::Glm => 131_072,
            Self::Meta => 131_072,
        }
    }
}

/// The least output a forced tool call is given on GLM, whose reasoning cannot be turned off.
const GLM_FORCED_TOOL_MIN_TOKENS: u64 = 1024;

/// The least output a request to Meta is given: its models always reason, and the
/// reasoning comes out of the same budget, so a title-sized request would never answer.
const META_REASONING_MIN_TOKENS: u64 = 4096;

/// Rewrite a serialized Chat Completions request into what `dialect` accepts.
/// `supports_images` is the model's catalog capability; `Some(false)` replaces every image with a note.
pub(crate) fn prepare_dialect_request(
    dialect: ChatDialect,
    body: &mut Value,
    supports_images: Option<bool>,
) {
    let Some(body) = body.as_object_mut() else {
        return;
    };
    body.remove("search_parameters");
    // DeepSeek and GLM take `json_object` only; a schema is enforced through the StructuredOutput tool instead.
    if dialect != ChatDialect::Meta {
        let response_format = body.get("response_format").and_then(|f| f.get("type"));
        if response_format.and_then(Value::as_str) == Some("json_schema") {
            body.remove("response_format");
        }
    }
    if let Some(limit) = body.get("max_tokens").and_then(Value::as_u64)
        && limit > dialect.max_output_tokens()
    {
        body.insert("max_tokens".into(), json!(dialect.max_output_tokens()));
    }
    let mut has_tools = body
        .get("tools")
        .and_then(Value::as_array)
        .is_some_and(|tools| !tools.is_empty());
    let tool_choice = body.get("tool_choice").cloned();
    // `required`, or an object naming one function.
    let forced_tool = has_tools
        && tool_choice
            .as_ref()
            .is_some_and(|choice| choice.is_object() || choice.as_str() == Some("required"));
    let effort = body
        .remove("reasoning_effort")
        .and_then(|effort| effort.as_str().map(str::to_owned));
    // Whether earlier assistant turns must each carry `reasoning_content`, even an empty one.
    let mut reasoning_required = false;
    match dialect {
        ChatDialect::DeepSeek => {
            // Thinking mode answers a forced tool call with HTTP 400, so such a request runs without it.
            if forced_tool || effort.as_deref() == Some("none") {
                body.insert("thinking".into(), json!({"type": "disabled"}));
            } else {
                if let Some(effort) = effort.as_deref() {
                    let effort = match effort {
                        "minimal" | "low" => "low",
                        "max" => "max",
                        _ => "high",
                    };
                    body.insert("reasoning_effort".into(), json!(effort));
                }
                // With tools, DeepSeek rejects a history in which any assistant turn lacks the field.
                reasoning_required = has_tools;
            }
        }
        ChatDialect::Glm => {
            // The plan's models always reason. Keep earlier turns' reasoning in context, since it is sent back.
            body.insert(
                "thinking".into(),
                json!({"type": "enabled", "clear_thinking": false}),
            );
            let effort = if forced_tool {
                // A forced call is a mechanical step; `auto` is the only choice the host accepts.
                Some("low")
            } else {
                effort.as_deref().map(|effort| match effort {
                    "none" | "minimal" | "low" => "low",
                    "xhigh" | "max" => "max",
                    _ => "high",
                })
            };
            if let Some(effort) = effort {
                body.insert("reasoning_effort".into(), json!(effort));
            }
            // A forced call is asked for with a budget sized for its arguments alone (a session title gets 100 tokens).
            // Here the reasoning comes out of the same budget, so leave room for it.
            if forced_tool
                && body
                    .get("max_tokens")
                    .and_then(Value::as_u64)
                    .is_some_and(|limit| limit < GLM_FORCED_TOOL_MIN_TOKENS)
            {
                body.insert("max_tokens".into(), json!(GLM_FORCED_TOOL_MIN_TOKENS));
            }
            match tool_choice.as_ref().and_then(Value::as_str) {
                Some("auto") => {}
                Some("none") => {
                    // The only way to rule tool calls out.
                    body.remove("tools");
                    body.remove("tool_choice");
                    has_tools = false;
                }
                _ if tool_choice.is_some() => {
                    body.insert("tool_choice".into(), json!("auto"));
                }
                _ => {}
            }
            // Without this a tool call arrives whole at the end, after a silence long enough to look stalled.
            if has_tools && body.get("stream").and_then(Value::as_bool) == Some(true) {
                body.insert("tool_stream".into(), json!(true));
            }
            if let Some(temperature) = body.get("temperature").and_then(Value::as_f64)
                && !(0.0..=1.0).contains(&temperature)
            {
                body.insert("temperature".into(), json!(temperature.clamp(0.0, 1.0)));
            }
        }
        ChatDialect::Meta => {
            // Meta's models always reason and refuse `none`; `minimal` is as little as they take.
            let effort = effort.as_deref().map(|effort| match effort {
                "none" | "minimal" => "minimal",
                other => other,
            });
            if forced_tool {
                // Only `auto` is accepted, so the call is asked for in words.
                ask_for_forced_tool_in_words(body);
            }
            match body.get("tool_choice").and_then(Value::as_str) {
                Some("auto") => {}
                Some("none") => {
                    // With no tools named, the model cannot call one.
                    body.remove("tools");
                    body.remove("tool_choice");
                }
                _ if tool_choice.is_some() => {
                    body.insert("tool_choice".into(), json!("auto"));
                }
                _ => {}
            }
            if let Some(effort) = effort {
                body.insert("reasoning_effort".into(), json!(effort));
            }
            if body
                .get("max_tokens")
                .and_then(Value::as_u64)
                .is_some_and(|limit| limit < META_REASONING_MIN_TOKENS)
            {
                body.insert("max_tokens".into(), json!(META_REASONING_MIN_TOKENS));
                body.entry("reasoning_effort")
                    .or_insert_with(|| json!("minimal"));
            }
            // Unsupported, and a request that sets them can be refused.
            body.remove("frequency_penalty");
            body.remove("presence_penalty");
        }
    }
    if let Some(messages) = body.get_mut("messages").and_then(Value::as_array_mut) {
        for message in messages {
            if let Some(message) = message.as_object_mut() {
                message.remove("model_id");
                if dialect == ChatDialect::Meta {
                    // Chat Completions carries no reasoning across turns, and the field is not one Meta takes.
                    message.remove("reasoning_content");
                }
                if reasoning_required
                    && message.get("role").and_then(Value::as_str) == Some("assistant")
                {
                    message
                        .entry("reasoning_content")
                        .or_insert_with(|| json!(""));
                }
            }
        }
    }
    prepare_chat_images(body, supports_images);
}

/// Chat providers commonly accept images only in user messages. Keep tool
/// results contiguous so every tool_call_id still follows its assistant turn.
fn prepare_chat_images(body: &mut serde_json::Map<String, Value>, supports_images: Option<bool>) {
    let model = body
        .get("model")
        .and_then(Value::as_str)
        .unwrap_or("This model")
        .to_owned();
    if let Some(messages) = body.get_mut("messages").and_then(Value::as_array_mut) {
        if !messages
            .iter()
            .any(|msg| msg.get("content").is_some_and(Value::is_array))
        {
            return;
        }
        let mut prepared = Vec::with_capacity(messages.len());
        let mut tool_images = Vec::new();
        for mut message in std::mem::take(messages) {
            let role = message.get("role").and_then(Value::as_str);
            if role != Some("tool") {
                flush_tool_images(&mut prepared, &mut tool_images);
            }
            let remove = role != Some("user") || supports_images == Some(false);
            if let Some(content) = message.get_mut("content") {
                let images = take_images(content, remove);
                if supports_images != Some(false) {
                    tool_images.extend(images);
                } else if !images.is_empty() {
                    append_text(
                        content,
                        &format!(
                            "[{} image(s) left out: {model} reads text only.]",
                            images.len()
                        ),
                    );
                }
            }
            prepared.push(message);
        }
        flush_tool_images(&mut prepared, &mut tool_images);
        *messages = prepared;
    }
}

/// Follow a run of tool results with the images they returned, as a user message.
fn flush_tool_images(messages: &mut Vec<Value>, images: &mut Vec<Value>) {
    if images.is_empty() {
        return;
    }
    let mut content =
        vec![json!({"type": "text", "text": "Images returned by the tool call(s) above:"})];
    content.append(images);
    messages.push(json!({"role": "user", "content": content}));
}

/// Remove the image parts from a message's content when `remove` is set and return them.
/// Content left with text only becomes a plain string, the one form every role accepts.
fn take_images(content: &mut Value, remove: bool) -> Vec<Value> {
    let Some(parts) = content.as_array_mut() else {
        return Vec::new();
    };
    if !remove {
        return Vec::new();
    }
    let (images, text): (Vec<Value>, Vec<Value>) = std::mem::take(parts)
        .into_iter()
        .partition(|part| part.get("type").and_then(Value::as_str) == Some("image_url"));
    let text = text
        .iter()
        .filter_map(|part| part.get("text").and_then(Value::as_str))
        .collect::<Vec<_>>()
        .join("\n");
    *content = Value::String(text);
    images
}

fn append_text(content: &mut Value, note: &str) {
    match content {
        Value::String(text) if text.is_empty() => *text = note.to_owned(),
        Value::String(text) => {
            text.push('\n');
            text.push_str(note);
        }
        other => *other = Value::String(note.to_owned()),
    }
}

/// Bring one stream chunk, or a whole non-streaming reply, into the shape the shared parser reads.
/// A reply the host cut short is returned as the error it is.
pub(crate) fn normalize_dialect_response(dialect: ChatDialect, data: &str) -> Result<String> {
    let Ok(Value::Object(mut reply)) = serde_json::from_str::<Value>(data) else {
        // Let the shared parser report what is wrong with it.
        return Ok(data.to_owned());
    };
    let streaming = reply
        .get("choices")
        .and_then(Value::as_array)
        .and_then(|choices| choices.first())
        .is_none_or(|choice| choice.get("message").is_none());
    // GLM replies carry no `object`, and the parser requires these four.
    reply.entry("id").or_insert_with(|| json!(""));
    reply.entry("object").or_insert_with(|| {
        json!(if streaming {
            "chat.completion.chunk"
        } else {
            "chat.completion"
        })
    });
    reply.entry("created").or_insert_with(|| json!(0));
    reply.entry("model").or_insert_with(|| json!(""));
    if !reply.get("choices").is_some_and(Value::is_array) {
        reply.insert("choices".into(), json!([]));
    }
    let choices = reply.get_mut("choices").and_then(Value::as_array_mut);
    for (position, choice) in choices.into_iter().flatten().enumerate() {
        let Some(choice) = choice.as_object_mut() else {
            continue;
        };
        choice.entry("index").or_insert_with(|| json!(position));
        if streaming {
            choice.entry("delta").or_insert_with(|| json!({}));
        }
        let reason = choice
            .get("finish_reason")
            .and_then(Value::as_str)
            .map(str::to_owned);
        let finish = match reason.as_deref() {
            None => continue,
            Some("") => Value::Null,
            Some("stop" | "length" | "tool_calls" | "content_filter" | "function_call") => continue,
            Some("sensitive") => json!("content_filter"),
            Some("model_context_window_exceeded") => {
                return Err(SamplingError::StreamError {
                    error_type: "model_context_window_exceeded".into(),
                    message: format!(
                        "{} stopped: the conversation is over the model's maximum context length",
                        dialect.name()
                    ),
                    code: Some(xai_grok_sampling_types::ApiErrorCode::parse(
                        "context_length_exceeded",
                    )),
                });
            }
            Some(reason @ ("insufficient_system_resource" | "aborted" | "network_error")) => {
                return Err(SamplingError::StreamError {
                    error_type: reason.to_owned(),
                    message: format!(
                        "{} cut the response short ({reason}). Try again.",
                        dialect.name()
                    ),
                    code: None,
                });
            }
            Some(other) => {
                tracing::warn!(
                    finish_reason = other,
                    provider = dialect.name(),
                    "unknown finish reason; treating it as stop"
                );
                json!("stop")
            }
        };
        choice.insert("finish_reason".into(), finish);
    }
    if let Some(usage) = reply.get_mut("usage").and_then(Value::as_object_mut) {
        let count = |usage: &serde_json::Map<String, Value>, key: &str| {
            usage.get(key).and_then(Value::as_u64).unwrap_or(0)
        };
        let (prompt, completion) = (
            count(usage, "prompt_tokens"),
            count(usage, "completion_tokens"),
        );
        usage
            .entry("prompt_tokens")
            .or_insert_with(|| json!(prompt));
        usage
            .entry("completion_tokens")
            .or_insert_with(|| json!(completion));
        usage
            .entry("total_tokens")
            .or_insert_with(|| json!(prompt + completion));
        // DeepSeek also reports its cache hits under its own name.
        if usage
            .get("prompt_tokens_details")
            .and_then(|details| details.get("cached_tokens"))
            .is_none()
            && let Some(hits) = usage.get("prompt_cache_hit_tokens").and_then(Value::as_u64)
        {
            usage.insert(
                "prompt_tokens_details".into(),
                json!({"cached_tokens": hits}),
            );
        }
    }
    Ok(Value::Object(reply).to_string())
}

/// Codex sometimes ends with `response.done` and omits output on the final
/// response. Reassemble completed items without losing tool calls or reasoning.
#[derive(Default)]
pub(crate) struct CodexEventDecoder {
    output: BTreeMap<u64, Value>,
}

impl CodexEventDecoder {
    pub(crate) fn decode(&mut self, data: &str) -> Result<Option<rs::ResponseStreamEvent>> {
        let mut value: Value = serde_json::from_str(data).map_err(SamplingError::Serialization)?;
        let Some(kind) = value.get("type").and_then(Value::as_str).map(str::to_owned) else {
            return Ok(None);
        };
        if kind == "response.output_item.done"
            && let (Some(index), Some(item)) = (
                value.get("output_index").and_then(Value::as_u64),
                value.get("item"),
            )
        {
            self.output.insert(index, item.clone());
        }
        let terminal = matches!(
            kind.as_str(),
            "response.done" | "response.completed" | "response.incomplete" | "response.failed"
        );
        if kind == "response.done" {
            let named = match value.pointer("/response/status").and_then(Value::as_str) {
                Some("incomplete") => "response.incomplete",
                Some("failed" | "cancelled") => "response.failed",
                _ => "response.completed",
            };
            if let Some(object) = value.as_object_mut() {
                object.insert("type".to_owned(), json!(named));
            }
        }
        if let Some(object) = value.as_object_mut() {
            object.entry("sequence_number").or_insert(json!(0));
        }
        if let Some(response) = value.get_mut("response").and_then(Value::as_object_mut) {
            response.entry("object").or_insert(json!("response"));
            response.entry("created_at").or_insert(json!(0));
            response.entry("model").or_insert(json!(""));
            response.entry("id").or_insert(json!(""));
            if terminal
                && response
                    .get("output")
                    .and_then(Value::as_array)
                    .is_none_or(Vec::is_empty)
            {
                response.insert(
                    "output".into(),
                    Value::Array(self.output.values().cloned().collect()),
                );
            } else {
                response.entry("output").or_insert(json!([]));
            }
            if let Some(usage) = response.get_mut("usage").and_then(Value::as_object_mut) {
                usage
                    .entry("input_tokens_details")
                    .or_insert(json!({"cached_tokens": 0}));
                usage
                    .entry("output_tokens_details")
                    .or_insert(json!({"reasoning_tokens": 0}));
                let total = usage
                    .get("input_tokens")
                    .and_then(Value::as_u64)
                    .unwrap_or(0)
                    + usage
                        .get("output_tokens")
                        .and_then(Value::as_u64)
                        .unwrap_or(0);
                usage.entry("total_tokens").or_insert(json!(total));
            }
        }
        // New auxiliary events should not break otherwise valid generations.
        if !kind.starts_with("response.") && kind != "error" {
            return Ok(None);
        }
        match super::client::deserialize_response_event(&value.to_string()) {
            Ok(event) => Ok(Some(event)),
            Err(SamplingError::Serialization(error))
                if error
                    .to_string()
                    .contains(&format!("unknown variant `{kind}`"))
                    && !terminal =>
            {
                Ok(None)
            }
            Err(error) => Err(error),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn codex_endpoint_accepts_base_codex_and_full_endpoint_with_query() {
        for input in [
            "https://chatgpt.com/backend-api",
            "https://chatgpt.com/backend-api/codex/",
            "https://chatgpt.com/backend-api/codex/responses",
        ] {
            assert_eq!(
                codex_base_url(input),
                "https://chatgpt.com/backend-api/codex"
            );
        }
        assert_eq!(
            codex_base_url("https://example.test/backend-api?tenant=one"),
            "https://example.test/backend-api/codex?tenant=one"
        );
    }

    #[test]
    fn codex_preserves_reminder_position_and_native_encrypted_reasoning() {
        let mut body = json!({"input":[
            {"role":"system","content":"Initial rules"},
            {"role":"user","content":"Task"},
            {"role":"system","content":"Later reminder"},
            {"type":"reasoning","id":"","summary":[]},
            {"type":"reasoning","id":"rs_123","encrypted_content":"opaque","summary":[]}
        ],"store":true,"max_output_tokens":100,"top_p":0.5});
        prepare_codex_request(&mut body);
        assert_eq!(body.get("instructions"), Some(&json!("Initial rules")));
        assert_eq!(body.pointer("/input/1/role"), Some(&json!("developer")));
        assert_eq!(
            body.pointer("/input/2/encrypted_content"),
            Some(&json!("opaque"))
        );
        assert_eq!(body.get("input").unwrap().as_array().unwrap().len(), 3);
        assert!(body.get("max_output_tokens").is_none());
    }

    #[test]
    fn a_codex_turn_keeps_its_first_token_and_never_lends_it_to_another_turn() {
        let states = CodexTurnStates::default();
        assert_eq!(states.get("session", "1"), None);
        states.remember("session", "1", "first");
        states.remember("session", "1", "second");
        assert_eq!(states.get("session", "1").as_deref(), Some("first"));
        assert_eq!(states.get("other-session", "1"), None);
        assert_eq!(states.get("session", "2"), None);
        assert_eq!(
            states.get("session", "1"),
            None,
            "asking for a later turn forgets the earlier token"
        );
        states.remember("session", "2", "next");
        assert_eq!(states.get("session", "2").as_deref(), Some("next"));
    }

    #[test]
    fn openrouter_omits_tools_for_models_without_tool_support() {
        let mut body = json!({"messages":[],"tools":[{"type":"function"}],"tool_choice":"auto","parallel_tool_calls":true});
        prepare_openrouter_request(
            &mut body,
            None,
            0,
            &OpenRouterCapabilities {
                supports_tools: Some(false),
                ..Default::default()
            },
        );
        assert!(body.get("tools").is_none());
        assert!(body.get("tool_choice").is_none());
        assert!(body.get("parallel_tool_calls").is_none());
    }

    #[test]
    fn openrouter_new_models_use_only_advertised_options_without_dropping_tools() {
        let caps = OpenRouterCapabilities {
            supports_tools: Some(true),
            supports_reasoning: Some(true),
            supported_parameters: Some(vec!["tools".into(), "reasoning".into(), "top_p".into()]),
            supported_efforts: vec!["high".into()],
            max_output_tokens: Some(1024),
            ..Default::default()
        };
        let mut body = title_request();
        body["model"] = json!("future/chat:free");
        body["reasoning_effort"] = json!("none");
        body["top_p"] = json!(0.9);
        prepare_openrouter_request(&mut body, None, 4096, &caps);
        assert_eq!(body["tools"], title_request()["tools"]);
        assert_eq!(body["max_tokens"], 1024);
        assert_eq!(body["top_p"], 0.9);
        for key in [
            "temperature",
            "reasoning_effort",
            "reasoning",
            "tool_choice",
        ] {
            assert!(body.get(key).is_none(), "{key}");
        }
        assert!(
            body["messages"][1]["content"]
                .as_str()
                .unwrap()
                .contains("session_title")
        );
        let mut forbidden = title_request();
        forbidden["tool_choice"] = json!("none");
        forbidden["reasoning_effort"] = json!("high");
        prepare_openrouter_request(&mut forbidden, None, 0, &caps);
        assert!(forbidden.get("tools").is_none());
        assert_eq!(forbidden["reasoning"]["effort"], "high");
    }

    #[test]
    fn openrouter_preserves_tool_order_and_signed_reasoning_across_image_adaptation() {
        for vision in [Some(false), Some(true), None] {
            let mut body = with_images();
            let details = json!([{"type":"reasoning.encrypted","data":"signed"}]);
            body["messages"][1]["reasoning_details"] = details.clone();
            body["messages"][1]["reasoning_content"] = json!("summary");
            body["reasoning_effort"] = json!("high");
            let caps = OpenRouterCapabilities {
                image_input: vision,
                supports_reasoning: Some(false),
                ..Default::default()
            };
            prepare_openrouter_request(&mut body, None, 0, &caps);
            assert!(body.get("reasoning").is_none());
            assert_eq!(body["messages"][1]["reasoning_details"], details);
            assert!(body["messages"][1].get("reasoning").is_none());
            assert_eq!(body["messages"][2]["tool_call_id"], "call-1");
            assert_eq!(body["messages"][3]["tool_call_id"], "call-2");
            assert!(body["messages"][2]["content"].is_string());
            if vision == Some(false) {
                assert!(!body.to_string().contains("base64"));
                assert!(
                    body["messages"][0]["content"]
                        .as_str()
                        .unwrap()
                        .contains("reads text only")
                );
            } else {
                assert_eq!(body["messages"][4]["role"], "user");
                assert_eq!(body["messages"][4]["content"].as_array().unwrap().len(), 3);
            }
        }
    }

    #[test]
    fn openrouter_missing_reasoning_on_old_tool_calls_uses_non_thinking_retry() {
        let mut body = with_images();
        body["reasoning"] = json!({"effort":"high"});
        let history = body["messages"].clone();
        let rejection =
            "thinking is enabled but reasoning_content is missing in assistant tool call message";
        assert!(relax_openrouter_options(&mut body, rejection));
        assert_eq!(body["reasoning"], json!({"enabled":false}));
        assert_eq!(body["messages"], history);
        assert!(!relax_openrouter_options(&mut body, rejection));
    }

    #[test]
    fn openrouter_retry_keeps_explicit_constraints_and_is_a_noop_when_unchanged() {
        let mut body = json!({"model":"p/m","tool_choice":"none","max_tokens":1000,
            "messages":[],"response_format":{"type":"json_schema"}});
        let original = body.clone();
        assert!(!relax_openrouter_options(
            &mut body,
            "Provider returned error"
        ));
        assert_eq!(body, original);
        body["temperature"] = json!(0.1);
        assert!(!relax_openrouter_options(&mut body, "top_p is unsupported"));
        assert!(relax_openrouter_options(&mut body, "invalid temperature"));
        assert_eq!(body, original);
    }

    /// The session-title request: a forced `session_title` call with a 100-token budget.
    fn title_request() -> Value {
        json!({
            "model": "meta/muse-spark-1.3-contributor",
            "messages": [
                {"role": "system", "content": "Generate the session title."},
                {"role": "user", "content": "<user_query>\nfix the release signing\n</user_query>"}
            ],
            "tools": [{"type": "function", "function": {"name": "session_title", "parameters": {}}}],
            "tool_choice": {"type": "function", "function": {"name": "session_title"}},
            "max_tokens": 100,
            "temperature": 1.0,
            "stream": true
        })
    }

    fn muse_spark() -> OpenRouterCapabilities {
        OpenRouterCapabilities {
            supports_reasoning: Some(true),
            lightest_reasoning_effort: Some(xai_grok_sampling_types::ReasoningEffort::Minimal),
            ..Default::default()
        }
    }

    #[test]
    fn openrouter_asks_for_a_forced_tool_call_in_words() {
        // Meta's endpoints answer anything but `auto` with a 400.
        let mut body = title_request();
        prepare_openrouter_request(&mut body, None, 0, &muse_spark());
        assert_eq!(body.get("tool_choice"), Some(&json!("auto")));
        assert_eq!(
            body.pointer("/messages/1/content").and_then(Value::as_str),
            Some(
                "<user_query>\nfix the release signing\n</user_query>\n\n\
                 Answer by calling the `session_title` tool."
            )
        );
        assert_eq!(
            body.pointer("/messages/0/content"),
            Some(&json!("Generate the session title.")),
            "only the last user message asks"
        );

        let mut any = title_request();
        any["tool_choice"] = json!("required");
        any["messages"][1]["content"] = json!([{"type": "text", "text": "fix it"}]);
        prepare_openrouter_request(&mut any, None, 0, &muse_spark());
        assert_eq!(any.get("tool_choice"), Some(&json!("auto")));
        assert_eq!(
            any.pointer("/messages/1/content/1"),
            Some(&json!({"type": "text", "text": "Answer by calling one of the tools."}))
        );

        for choice in ["auto", "none"] {
            let mut free = title_request();
            free["tool_choice"] = json!(choice);
            prepare_openrouter_request(&mut free, None, 0, &muse_spark());
            assert_eq!(free.get("tool_choice"), Some(&json!(choice)));
            assert_eq!(
                free.pointer("/messages/1/content"),
                title_request().pointer("/messages/1/content"),
                "{choice} is sent as it is"
            );
        }
    }

    #[test]
    fn openrouter_gives_a_reasoning_model_room_to_answer_a_short_call() {
        // Muse Spark cannot stop reasoning: 100 tokens ended in reasoning with no title.
        let mut body = title_request();
        prepare_openrouter_request(&mut body, None, MILLION_TOKEN_WINDOW, &muse_spark());
        assert_eq!(
            body.get("max_tokens"),
            Some(&json!(OPENROUTER_REASONING_MIN_TOKENS))
        );
        assert_eq!(body.get("reasoning"), Some(&json!({"effort": "minimal"})));

        // An effort the caller chose is kept.
        let mut chosen = title_request();
        chosen["reasoning_effort"] = json!("high");
        prepare_openrouter_request(&mut chosen, None, 0, &muse_spark());
        assert_eq!(
            chosen.get("max_tokens"),
            Some(&json!(OPENROUTER_REASONING_MIN_TOKENS))
        );
        assert_eq!(chosen.get("reasoning"), Some(&json!({"effort": "high"})));

        // A model the catalog doesn't know may reason: it gets the room but no effort.
        let mut unknown = title_request();
        prepare_openrouter_request(&mut unknown, None, 0, &OpenRouterCapabilities::default());
        assert_eq!(
            unknown.get("max_tokens"),
            Some(&json!(OPENROUTER_REASONING_MIN_TOKENS))
        );
        assert!(unknown.get("reasoning").is_none());
    }

    #[test]
    fn openrouter_leaves_the_budget_of_a_long_call_or_a_model_that_does_not_reason() {
        let mut long = title_request();
        long["max_tokens"] = json!(8_192);
        prepare_openrouter_request(&mut long, None, 0, &muse_spark());
        assert_eq!(long.get("max_tokens"), Some(&json!(8_192)));
        assert!(long.get("reasoning").is_none());

        let mut plain = title_request();
        let no_reasoning = OpenRouterCapabilities {
            supports_reasoning: Some(false),
            ..Default::default()
        };
        prepare_openrouter_request(&mut plain, None, 0, &no_reasoning);
        assert_eq!(plain.get("max_tokens"), Some(&json!(100)));
        assert!(plain.get("reasoning").is_none());

        let mut unlimited = title_request();
        unlimited.as_object_mut().unwrap().remove("max_tokens");
        prepare_openrouter_request(&mut unlimited, None, 0, &muse_spark());
        assert!(unlimited.get("max_tokens").is_none());
        assert!(unlimited.get("reasoning").is_none());
    }

    fn cache_markers(body: &Value) -> Vec<String> {
        fn walk(value: &Value, path: String, found: &mut Vec<String>) {
            match value {
                Value::Object(map) => {
                    for (key, child) in map {
                        if key == "cache_control" {
                            found.push(path.clone());
                        } else {
                            walk(child, format!("{path}/{key}"), found);
                        }
                    }
                }
                Value::Array(items) => {
                    for (index, child) in items.iter().enumerate() {
                        walk(child, format!("{path}/{index}"), found);
                    }
                }
                _ => {}
            }
        }
        let mut found = Vec::new();
        walk(body, String::new(), &mut found);
        found
    }

    /// The second request of a tool loop, plus a reminder the turn appended after the result.
    fn claude_tool_loop(model: &str) -> Value {
        json!({
            "model": model,
            "messages": [
                {"role": "system", "content": "Be precise."},
                {"role": "user", "content": "Read hello.txt"},
                {"role": "assistant", "content": "", "tool_calls": [
                    {"id": "call-1", "type": "function", "function": {"name": "read", "arguments": "{}"}}]},
                {"role": "tool", "tool_call_id": "call-1", "content": "hello"},
                {"role": "assistant", "content": "", "tool_calls": [
                    {"id": "call-2", "type": "function", "function": {"name": "read", "arguments": "{}"}},
                    {"id": "call-3", "type": "function", "function": {"name": "read", "arguments": "{}"}}]},
                {"role": "tool", "tool_call_id": "call-2", "content": "a"},
                {"role": "tool", "tool_call_id": "call-3", "content": "b"},
                {"role": "user", "content": [
                    {"type": "text", "text": "<system-reminder>Keep going.</system-reminder>"},
                    {"type": "image_url", "image_url": {"url": "data:image/png;base64,AA"}}]}
            ]
        })
    }

    #[test]
    fn claude_on_openrouter_caches_at_the_system_prompt_the_tip_and_the_previous_tip() {
        for model in [
            "anthropic/claude-opus-5.5",
            "~anthropic/claude-haiku-latest",
        ] {
            let mut body = claude_tool_loop(model);
            prepare_openrouter_request(
                &mut body,
                Some("session-1"),
                0,
                &OpenRouterCapabilities::default(),
            );
            assert_eq!(
                cache_markers(&body),
                [
                    "/messages/0/content/0",
                    // The previous request ended on the last result of the first tool call.
                    "/messages/3",
                    // The newest message carries its marker on its last text part, not on the image.
                    "/messages/7/content/0",
                ],
                "{model}"
            );
            assert_eq!(
                body.pointer("/messages/0/content/0/text"),
                Some(&json!("Be precise."))
            );
            assert_eq!(
                body.pointer("/messages/3/cache_control"),
                Some(&json!({"type": "ephemeral"}))
            );
            assert_eq!(body.pointer("/messages/3/content"), Some(&json!("hello")));
        }

        // The first request: no assistant turn yet, so only the system prompt and the prompt itself.
        let mut first = json!({"model": "anthropic/claude-sonnet-5.5", "messages": [
            {"role": "system", "content": "Be precise."},
            {"role": "user", "content": "Read hello.txt"}]});
        prepare_openrouter_request(&mut first, None, 0, &OpenRouterCapabilities::default());
        assert_eq!(
            cache_markers(&first),
            ["/messages/0/content/0", "/messages/1/content/0"]
        );

        // A tool result as the newest message; an empty message gets no empty text block.
        let mut tool_tip = json!({"model": "anthropic/claude-sonnet-5.5", "messages": [
            {"role": "system", "content": ""},
            {"role": "user", "content": "Read it"},
            {"role": "assistant", "content": "", "tool_calls": [
                {"id": "call-1", "type": "function", "function": {"name": "read", "arguments": "{}"}}]},
            {"role": "tool", "tool_call_id": "call-1", "content": "hello"}]});
        prepare_openrouter_request(&mut tool_tip, None, 0, &OpenRouterCapabilities::default());
        assert_eq!(
            cache_markers(&tool_tip),
            ["/messages/1/content/0", "/messages/3"]
        );
        assert_eq!(tool_tip.pointer("/messages/0/content"), Some(&json!("")));
    }

    #[test]
    fn models_that_cache_on_their_own_get_no_markers_but_every_model_gets_a_session() {
        for model in [
            "openai/gpt-5.6-sol",
            "meta/muse-spark-1.3",
            "x-ai/grok-4.6",
            "openrouter/auto",
        ] {
            let mut body = claude_tool_loop(model);
            prepare_openrouter_request(
                &mut body,
                Some("session-1"),
                0,
                &OpenRouterCapabilities::default(),
            );
            assert!(cache_markers(&body).is_empty(), "{model}");
            assert_eq!(
                body.pointer("/messages/0/content"),
                Some(&json!("Be precise."))
            );
            assert_eq!(body.get("session_id"), Some(&json!("session-1")), "{model}");
            assert_eq!(body.get("prompt_cache_key"), Some(&json!("session-1")));
        }

        // OpenRouter rejects a session id over 256 characters, and an empty one routes nowhere.
        for key in ["", &"k".repeat(257)] {
            let mut body = claude_tool_loop("openai/gpt-5.6-sol");
            prepare_openrouter_request(&mut body, Some(key), 0, &OpenRouterCapabilities::default());
            assert!(body.get("session_id").is_none());
            assert!(body.get("prompt_cache_key").is_none());
        }
    }

    const MILLION_TOKEN_WINDOW: u64 = 1_048_576;

    /// `~deepseek/deepseek-flash-latest`'s output ceiling in OpenRouter's catalog.
    const FLASH_LATEST_CEILING: u64 = 943_718;

    /// A request whose prompt is `content`, asking for `max_tokens`.
    fn openrouter_request(model: &str, content: &str, max_tokens: u64) -> Value {
        json!({
            "model": model,
            "messages": [
                {"role": "system", "content": "Be precise."},
                {"role": "user", "content": content}
            ],
            "max_tokens": max_tokens,
            "stream": true
        })
    }

    /// The `max_tokens` OpenRouter receives for `body` on a model with `context_window`.
    fn sent_max_tokens(mut body: Value, context_window: u64) -> Option<u64> {
        prepare_openrouter_request(
            &mut body,
            Some("session-1"),
            context_window,
            &OpenRouterCapabilities::default(),
        );
        body.get("max_tokens").and_then(Value::as_u64)
    }

    /// ASCII text of about `tokens` tokens.
    fn ascii_prompt(tokens: u64) -> String {
        "x".repeat(usize::try_from(tokens * 4).unwrap())
    }

    #[test]
    fn openrouter_output_limit_leaves_room_for_the_prompt() {
        // The refused request: 85,872 tokens of text and 19,062 of tools, with 943,718 more asked for as output.
        for prompt in [104_934, 300_000, 800_000] {
            let sent = sent_max_tokens(
                openrouter_request(
                    "~deepseek/deepseek-flash-latest",
                    &ascii_prompt(prompt),
                    FLASH_LATEST_CEILING,
                ),
                MILLION_TOKEN_WINDOW,
            )
            .unwrap();
            let reserved = prompt + prompt / 8;
            assert!(sent + reserved <= MILLION_TOKEN_WINDOW, "{prompt}: {sent}");
            assert!(
                sent + reserved > MILLION_TOKEN_WINDOW - 100,
                "{prompt}: the rest of the window stays available ({sent})"
            );
        }
    }

    #[test]
    fn openrouter_output_limit_that_fits_is_sent_as_it_is() {
        let short = openrouter_request(
            "~deepseek/deepseek-flash-latest",
            "Hello",
            FLASH_LATEST_CEILING,
        );
        assert_eq!(
            sent_max_tokens(short, MILLION_TOKEN_WINDOW),
            Some(FLASH_LATEST_CEILING)
        );
        let claude = |prompt| {
            sent_max_tokens(
                openrouter_request(
                    "~anthropic/claude-opus-latest",
                    &ascii_prompt(prompt),
                    128_000,
                ),
                1_000_000,
            )
        };
        assert_eq!(claude(500_000), Some(128_000));
        // Near the auto-compact threshold even a 128K ceiling no longer fits.
        let near_full = claude(850_000).unwrap();
        assert!(
            near_full < 128_000 && near_full + 850_000 < 1_000_000,
            "{near_full}"
        );
    }

    #[test]
    fn openrouter_output_limit_keeps_a_floor_when_the_prompt_fills_the_window() {
        let full = openrouter_request(
            "~deepseek/deepseek-flash-latest",
            &ascii_prompt(1_000_000),
            FLASH_LATEST_CEILING,
        );
        assert_eq!(
            sent_max_tokens(full, MILLION_TOKEN_WINDOW),
            Some(MILLION_TOKEN_WINDOW / 16)
        );
        // A ceiling under the floor is never raised.
        let small = openrouter_request("fixture/small", &ascii_prompt(1_000_000), 4_096);
        assert_eq!(sent_max_tokens(small, MILLION_TOKEN_WINDOW), Some(4_096));
    }

    #[test]
    fn openrouter_output_limit_is_left_alone_without_a_window_or_a_limit() {
        let body = openrouter_request(
            "~deepseek/deepseek-flash-latest",
            &ascii_prompt(500_000),
            FLASH_LATEST_CEILING,
        );
        assert_eq!(sent_max_tokens(body, 0), Some(FLASH_LATEST_CEILING));
        let mut unlimited = openrouter_request("fixture/model", "Hello", 1);
        unlimited.as_object_mut().unwrap().remove("max_tokens");
        assert_eq!(sent_max_tokens(unlimited, MILLION_TOKEN_WINDOW), None);
    }

    #[test]
    fn openrouter_prompt_estimate_counts_cjk_by_character_and_attachments_by_count() {
        let estimate = |body: Value| estimated_prompt_tokens(body.as_object().unwrap());
        let overhead = estimate(json!({"content": ""}));
        assert_eq!(
            estimate(json!({"content": "x".repeat(4_000)})) - overhead,
            1_000
        );
        // OpenRouter counts a common CJK character as one token.
        assert_eq!(
            estimate(json!({"content": "汉".repeat(1_000)})) - overhead,
            1_000
        );
        // A 3 MB image counts as an image, not as 750K tokens of base64.
        let image = format!("data:image/png;base64,{}", "A".repeat(3_000_000));
        let with_image = json!({"content": [
            {"type": "image_url", "image_url": {"url": image}}
        ]});
        assert!(estimate(with_image) < ATTACHMENT_TOKENS + 100);
    }

    /// What MiniMax answered inside the stream when asked for the 524,288 tokens OpenRouter listed.
    const MINIMAX_REFUSAL: &str = "Minimax midstream error: invalid params, model[MiniMax-M4] does not support max tokens > 262144";

    #[test]
    fn a_refusal_of_the_output_limit_names_the_limit_in_each_providers_words() {
        for (message, sent, limit) in [
            (MINIMAX_REFUSAL, 524_288, 262_144),
            (
                "max_tokens is too large: 100000. This model supports at most 16384 completion tokens, whereas you provided 100000.",
                100_000,
                16_384,
            ),
            (
                "max_tokens: 200000 > 64000, which is the maximum allowed number of output tokens for claude-opus-5-5-20261001",
                200_000,
                64_000,
            ),
            (
                "Invalid max_tokens value, the valid range of max_tokens is [1, 8192]",
                131_072,
                8_192,
            ),
            (
                "Unable to submit request because it has a maxOutputTokens value of 131072 but the supported range is from 1 (inclusive) to 65537 (exclusive).",
                131_072,
                65_536,
            ),
            (
                "`max_completion_tokens` must be less than or equal to `1,048,576`, got 2,000,000 for gpt-4o-2024-08-06",
                2_000_000,
                1_048_576,
            ),
            (
                // OpenRouter's wrapping of a provider's 400, as the response body carries it.
                r#"{"error":{"message":"Provider returned error","code":400,"metadata":{"raw":"{\"error\":{\"message\":\"max_tokens (131072) exceeds the limit of 32768.\"}}","provider_name":"Fixture"}}}"#,
                131_072,
                32_768,
            ),
            // No number below what was sent: half as much.
            ("max_tokens is too large", 131_072, 65_536),
            (
                "The max_new_tokens value is too high for this model.",
                32_768,
                16_384,
            ),
        ] {
            assert_eq!(
                refused_output_limit(message, sent),
                Some(limit),
                "{message}"
            );
        }
    }

    #[test]
    fn other_errors_are_not_read_as_a_refusal_of_the_output_limit() {
        for (message, sent) in [
            // The prompt and the output together: fitting the output is `fit_output_to_context`'s job.
            (
                "This endpoint's maximum context length is 1048576 tokens. However, you requested about 1048652 tokens (85872 of text input, 19062 of tool input, 943718 in the output). Please reduce the length of either one, or use the \"transforms\" parameter.",
                943_718,
            ),
            // What the account can pay for is not what the model takes.
            (
                "This request requires more credits, or fewer max_tokens. You requested up to 131072 tokens, but can only afford 23532.",
                131_072,
            ),
            (
                "Rate limit reached: Limit 30000, Requested 131500 tokens per minute. Lower max_tokens.",
                131_072,
            ),
            // Too little, not too much.
            (
                "`max_tokens` must be greater than `thinking.budget_tokens`.",
                131_072,
            ),
            ("max_tokens must be a positive integer", 131_072),
            // Nothing about the output limit.
            ("Provider returned error", 131_072),
            (
                "Model fixture-4096 is overloaded, at most 2000 requests",
                131_072,
            ),
            // The number is the one that was sent, and nothing says it is too much.
            ("Could not parse request: max_tokens=131072", 131_072),
            // Halving would leave too little to answer with.
            ("max_tokens is too large", 4_096),
        ] {
            assert_eq!(refused_output_limit(message, sent), None, "{message}");
        }
    }

    #[test]
    fn numbers_that_are_part_of_a_name_or_a_date_are_not_limits() {
        assert_eq!(
            standalone_numbers(
                "model[MiniMax-M4] gpt-4o-2024-08-06 v4.1 glm-4.6 16k limit 262144, 1,048,576 or [1, 8192]; 2026-12-06 at 3.5x (64000)."
            ),
            vec![262_144, 1_048_576, 1, 8_192, 64_000]
        );
        assert_eq!(standalone_numbers("99999999999999999999999 12"), vec![12]);
        assert_eq!(
            standalone_numbers("1234,567 and 12,34"),
            vec![1234, 567, 12, 34]
        );
    }

    #[test]
    fn a_learned_output_limit_is_what_the_model_is_asked_for_from_then_on() {
        // Learned limits are shared by the process, so this model is this test's alone.
        let model = "fixture-learns/m4";
        let sent = |limit: u64| {
            sent_max_tokens(
                openrouter_request(model, "Count the branches.", limit),
                1_000_000,
            )
        };
        assert_eq!(sent(524_288), Some(524_288));

        let refused = SentOutputLimit::of(&json!({"model": model, "max_tokens": 524_288})).unwrap();
        let stream_error = |message: &str| SamplingError::StreamError {
            error_type: "unknown".into(),
            message: message.into(),
            code: None,
        };
        assert_eq!(
            learn_output_limit_from_stream(&refused, &stream_error("Provider disconnected")),
            None
        );
        assert_eq!(sent(524_288), Some(524_288));
        assert_eq!(
            learn_output_limit_from_stream(&refused, &stream_error(MINIMAX_REFUSAL)),
            Some(262_144)
        );
        // A second request that was refused at the same moment is sent again too.
        assert_eq!(
            learn_output_limit_from_stream(&refused, &stream_error(MINIMAX_REFUSAL)),
            Some(262_144)
        );
        assert_eq!(sent(524_288), Some(262_144));
        assert_eq!(sent(131_072), Some(131_072), "a lower limit is left alone");
        assert_eq!(
            sent_max_tokens(
                openrouter_request("fixture-learns/other", "Count the branches.", 524_288),
                1_000_000,
            ),
            Some(524_288),
            "another model is asked for what it lists"
        );

        // A request that already asked for no more than the limit learns nothing from it.
        let within = SentOutputLimit::of(&json!({"model": model, "max_tokens": 262_144})).unwrap();
        assert_eq!(
            learn_output_limit_from_stream(&within, &stream_error(MINIMAX_REFUSAL)),
            None
        );
    }

    #[test]
    fn only_a_bad_request_teaches_an_output_limit() {
        let model = "fixture-learns/by-status";
        let sent = SentOutputLimit::of(&json!({"model": model, "max_tokens": 131_072})).unwrap();
        let body = r#"{"error":{"message":"max_tokens is too large: 131072. This model supports at most 16384 completion tokens."}}"#;
        for status in [401, 402, 403, 429, 500, 503] {
            assert_eq!(
                learn_output_limit_from_response(
                    &sent,
                    reqwest::StatusCode::from_u16(status).unwrap(),
                    body
                ),
                None,
                "{status}"
            );
        }
        assert_eq!(
            learn_output_limit_from_response(&sent, reqwest::StatusCode::BAD_REQUEST, body),
            Some(16_384)
        );
        assert_eq!(SentOutputLimit::of(&json!({"model": model})), None);
    }

    fn set(body: &mut Value, key: &str, value: Value) {
        body.as_object_mut().unwrap().insert(key.into(), value);
    }

    fn messages(body: &Value) -> &Vec<Value> {
        body.get("messages").and_then(Value::as_array).unwrap()
    }

    /// A tool loop as the shared mapping serializes it: xAI's `model_id` on assistant turns,
    /// reasoning on the turn that had some, and a later assistant turn that had none.
    fn tool_loop() -> Value {
        json!({
            "model": "fixture-model",
            "messages": [
                {"role": "system", "content": "Be precise."},
                {"role": "user", "content": "Read hello.txt"},
                {"role": "assistant", "content": "", "model_id": "fixture-model", "reasoning_content": "Need the file.",
                 "tool_calls": [{"id": "call-1", "type": "function", "function": {"name": "read", "arguments": "{}"}}]},
                {"role": "tool", "tool_call_id": "call-1", "content": "hello"},
                {"role": "assistant", "content": "It says hello.", "model_id": "another-model"},
                {"role": "user", "content": "And again?"}
            ],
            "tools": [{"type": "function", "function": {"name": "read", "parameters": {"type": "object"}}}],
            "tool_choice": "auto",
            "search_parameters": {"mode": "off"},
            "stream": true,
            "stream_options": {"include_usage": true}
        })
    }

    fn prepared(dialect: ChatDialect, mut body: Value) -> Value {
        prepare_dialect_request(dialect, &mut body, None);
        body
    }

    #[test]
    fn deepseek_tool_loop_carries_reasoning_on_every_assistant_turn() {
        let mut body = tool_loop();
        set(&mut body, "reasoning_effort", json!("medium"));
        let body = prepared(ChatDialect::DeepSeek, body);
        assert_eq!(body.get("reasoning_effort"), Some(&json!("high")));
        assert!(body.get("thinking").is_none(), "thinking is on by default");
        assert!(body.get("search_parameters").is_none());
        assert_eq!(
            body.pointer("/stream_options/include_usage"),
            Some(&json!(true))
        );
        // Sent back as given where there was reasoning, and present but empty where there was none.
        assert_eq!(
            body.pointer("/messages/2/reasoning_content"),
            Some(&json!("Need the file."))
        );
        assert_eq!(
            body.pointer("/messages/4/reasoning_content"),
            Some(&json!(""))
        );
        for message in messages(&body) {
            assert!(message.get("model_id").is_none());
            if message.get("role") != Some(&json!("assistant")) {
                assert!(message.get("reasoning_content").is_none());
            }
        }

        // Without tools nothing has to be sent back, so nothing is invented.
        let mut chat = tool_loop();
        chat.as_object_mut().unwrap().remove("tools");
        let chat = prepared(ChatDialect::DeepSeek, chat);
        assert!(chat.pointer("/messages/4/reasoning_content").is_none());
    }

    #[test]
    fn deepseek_turns_thinking_off_for_effort_none_and_for_a_forced_tool() {
        let mut off = tool_loop();
        set(&mut off, "reasoning_effort", json!("none"));
        let off = prepared(ChatDialect::DeepSeek, off);
        assert_eq!(off.pointer("/thinking/type"), Some(&json!("disabled")));
        assert!(off.get("reasoning_effort").is_none());
        assert!(off.pointer("/messages/4/reasoning_content").is_none());

        // Thinking mode answers a named or required tool with HTTP 400.
        for choice in [
            json!("required"),
            json!({"type": "function", "function": {"name": "read"}}),
        ] {
            let mut forced = tool_loop();
            set(&mut forced, "reasoning_effort", json!("max"));
            set(&mut forced, "tool_choice", choice.clone());
            let forced = prepared(ChatDialect::DeepSeek, forced);
            assert_eq!(forced.pointer("/thinking/type"), Some(&json!("disabled")));
            assert_eq!(forced.get("tool_choice"), Some(&choice));
            assert!(forced.get("reasoning_effort").is_none());
        }
        for (asked, sent) in [
            ("minimal", "low"),
            ("low", "low"),
            ("xhigh", "high"),
            ("max", "max"),
        ] {
            let mut body = tool_loop();
            set(&mut body, "reasoning_effort", json!(asked));
            let body = prepared(ChatDialect::DeepSeek, body);
            assert_eq!(body.get("reasoning_effort"), Some(&json!(sent)), "{asked}");
        }
    }

    #[test]
    fn glm_always_reasons_and_only_ever_asks_for_auto_tools() {
        let mut body = tool_loop();
        set(&mut body, "reasoning_effort", json!("none"));
        set(&mut body, "temperature", json!(1.5));
        set(&mut body, "max_tokens", json!(500_000));
        set(
            &mut body,
            "response_format",
            json!({"type": "json_schema", "json_schema": {"name": "out"}}),
        );
        let body = prepared(ChatDialect::Glm, body);
        // Reasoning cannot be turned off; the lowest effort stands in, and earlier reasoning stays in context.
        assert_eq!(body.pointer("/thinking/type"), Some(&json!("enabled")));
        assert_eq!(
            body.pointer("/thinking/clear_thinking"),
            Some(&json!(false))
        );
        assert_eq!(body.get("reasoning_effort"), Some(&json!("low")));
        assert_eq!(body.get("tool_stream"), Some(&json!(true)));
        assert_eq!(body.get("tool_choice"), Some(&json!("auto")));
        assert_eq!(body.get("temperature"), Some(&json!(1.0)));
        assert_eq!(body.get("max_tokens"), Some(&json!(131_072)));
        for dropped in ["search_parameters", "response_format"] {
            assert!(body.get(dropped).is_none(), "{dropped}");
        }
        // Usage is asked for, as every OpenAI client of this endpoint does.
        assert_eq!(
            body.pointer("/stream_options/include_usage"),
            Some(&json!(true))
        );
        // Reasoning goes back exactly as it came, and none is made up.
        assert_eq!(
            body.pointer("/messages/2/reasoning_content"),
            Some(&json!("Need the file."))
        );
        assert!(body.pointer("/messages/4/reasoning_content").is_none());
        assert!(body.pointer("/messages/2/model_id").is_none());

        // A forced call becomes `auto`, the only choice there is. Its budget, sized for the
        // arguments alone, is raised so that reasoning does not use all of it.
        let mut forced = tool_loop();
        set(&mut forced, "reasoning_effort", json!("max"));
        set(&mut forced, "max_tokens", json!(100));
        set(
            &mut forced,
            "tool_choice",
            json!({"type": "function", "function": {"name": "read"}}),
        );
        let forced = prepared(ChatDialect::Glm, forced);
        assert_eq!(forced.get("tool_choice"), Some(&json!("auto")));
        assert_eq!(forced.get("reasoning_effort"), Some(&json!("low")));
        assert_eq!(forced.get("max_tokens"), Some(&json!(1024)));
        // An ordinary turn keeps the budget it asked for, however small.
        let mut small = tool_loop();
        set(&mut small, "max_tokens", json!(100));
        let small = prepared(ChatDialect::Glm, small);
        assert_eq!(small.get("max_tokens"), Some(&json!(100)));

        // "No tools" can only be said by sending none.
        let mut none = tool_loop();
        set(&mut none, "tool_choice", json!("none"));
        let none = prepared(ChatDialect::Glm, none);
        for dropped in ["tools", "tool_choice", "tool_stream"] {
            assert!(none.get(dropped).is_none(), "{dropped}");
        }
        for (asked, sent) in [("medium", "high"), ("high", "high"), ("xhigh", "max")] {
            let mut body = tool_loop();
            set(&mut body, "reasoning_effort", json!(asked));
            let body = prepared(ChatDialect::Glm, body);
            assert_eq!(body.get("reasoning_effort"), Some(&json!(sent)), "{asked}");
        }
        // A non-streaming request has no tool stream to ask for, and no effort is sent unasked.
        let mut unary = tool_loop();
        unary.as_object_mut().unwrap().remove("stream");
        let unary = prepared(ChatDialect::Glm, unary);
        assert!(unary.get("tool_stream").is_none());
        assert!(unary.get("reasoning_effort").is_none());
    }

    #[test]
    fn meta_keeps_native_schemas_and_turns_every_effort_it_accepts() {
        let mut body = tool_loop();
        set(&mut body, "reasoning_effort", json!("medium"));
        set(&mut body, "frequency_penalty", json!(0.2));
        set(
            &mut body,
            "response_format",
            json!({"type": "json_schema", "json_schema": {"name": "out"}}),
        );
        let body = prepared(ChatDialect::Meta, body);
        // Meta enforces a JSON schema itself, so the request keeps it.
        assert!(body.get("response_format").is_some());
        assert_eq!(body.get("reasoning_effort"), Some(&json!("medium")));
        assert!(body.get("frequency_penalty").is_none());
        assert!(body.get("search_parameters").is_none());
        // Chat Completions carries no reasoning across turns, and the field is not taken.
        for message in messages(&body) {
            assert!(message.get("reasoning_content").is_none());
            assert!(message.get("model_id").is_none());
        }
        // A forced call becomes `auto`, the only choice there is, and is asked for in words.
        let mut forced = tool_loop();
        set(&mut forced, "max_tokens", json!(100));
        set(
            &mut forced,
            "tool_choice",
            json!({"type": "function", "function": {"name": "read"}}),
        );
        let forced = prepared(ChatDialect::Meta, forced);
        assert_eq!(forced.get("tool_choice"), Some(&json!("auto")));
        // The model always reasons from the same budget, so a title-sized request is given room.
        assert_eq!(
            forced.get("max_tokens"),
            Some(&json!(META_REASONING_MIN_TOKENS))
        );
        assert_eq!(forced.get("reasoning_effort"), Some(&json!("minimal")));
        assert!(
            messages(&forced)
                .last()
                .and_then(|message| message.get("content"))
                .and_then(Value::as_str)
                .is_some_and(|text| text.contains("`read`")),
            "the forced call is asked for in words"
        );

        // "No tools" can only be said by sending none.
        let mut none = tool_loop();
        set(&mut none, "tool_choice", json!("none"));
        let none = prepared(ChatDialect::Meta, none);
        for dropped in ["tools", "tool_choice"] {
            assert!(none.get(dropped).is_none(), "{dropped}");
        }

        // `none` is a 400 on every Muse reasoning model; `minimal` is as little as they take.
        for (asked, sent) in [
            ("none", "minimal"),
            ("minimal", "minimal"),
            ("low", "low"),
            ("max", "max"),
        ] {
            let mut body = tool_loop();
            set(&mut body, "reasoning_effort", json!(asked));
            let body = prepared(ChatDialect::Meta, body);
            assert_eq!(body.get("reasoning_effort"), Some(&json!(sent)), "{asked}");
        }
        // No effort is sent unasked on a request with room to answer.
        let mut unary = tool_loop();
        unary.as_object_mut().unwrap().remove("stream");
        let unary = prepared(ChatDialect::Meta, unary);
        assert!(unary.get("reasoning_effort").is_none());
        assert_eq!(unary.get("max_tokens"), None);
    }

    fn with_images() -> Value {
        let image = |name: &str| json!({"type": "image_url", "image_url": {"url": format!("data:image/png;base64,{name}")}});
        json!({
            "model": "fixture-model",
            "messages": [
                {"role": "user", "content": [{"type": "text", "text": "What is this?"}, image("pasted")]},
                {"role": "assistant", "content": "", "tool_calls": [
                    {"id": "call-1", "type": "function", "function": {"name": "view", "arguments": "{}"}},
                    {"id": "call-2", "type": "function", "function": {"name": "view", "arguments": "{}"}}]},
                {"role": "tool", "tool_call_id": "call-1", "content": [{"type": "text", "text": "a.png"}, image("first")]},
                {"role": "tool", "tool_call_id": "call-2", "content": [{"type": "text", "text": "b.png"}, image("second")]},
                {"role": "assistant", "content": "Two screenshots."}
            ]
        })
    }

    #[test]
    fn images_from_tools_follow_their_results_in_a_user_message() {
        let mut body = with_images();
        prepare_dialect_request(ChatDialect::DeepSeek, &mut body, Some(true));
        let messages = messages(&body);
        let roles: Vec<_> = messages
            .iter()
            .map(|m| m.get("role").and_then(Value::as_str).unwrap())
            .collect();
        // Both results stay next to the call that asked for them; their images come right after.
        assert_eq!(
            roles,
            ["user", "assistant", "tool", "tool", "user", "assistant"]
        );
        assert_eq!(
            body.pointer("/messages/0/content/1/type"),
            Some(&json!("image_url")),
            "a user's own image is sent as it is"
        );
        assert_eq!(body.pointer("/messages/2/content"), Some(&json!("a.png")));
        assert_eq!(body.pointer("/messages/3/content"), Some(&json!("b.png")));
        let urls: Vec<_> = (1..=2)
            .map(|part| {
                body.pointer(&format!("/messages/4/content/{part}/image_url/url"))
                    .and_then(Value::as_str)
                    .unwrap()
            })
            .collect();
        assert_eq!(
            urls,
            [
                "data:image/png;base64,first",
                "data:image/png;base64,second"
            ]
        );
    }

    #[test]
    fn a_text_only_model_gets_a_note_in_place_of_each_image() {
        let mut body = with_images();
        prepare_dialect_request(ChatDialect::Glm, &mut body, Some(false));
        let sent = body.to_string();
        assert!(!sent.contains("image_url"), "{sent}");
        assert_eq!(messages(&body).len(), 5);
        let user = body
            .pointer("/messages/0/content")
            .and_then(Value::as_str)
            .unwrap();
        assert!(
            user.starts_with("What is this?\n[1 image(s) left out"),
            "{user}"
        );
        assert!(user.contains("fixture-model reads text only"), "{user}");
        let tool = body
            .pointer("/messages/2/content")
            .and_then(Value::as_str)
            .unwrap();
        assert!(tool.starts_with("a.png\n[1 image(s) left out"), "{tool}");
    }

    fn chunk(
        reply: &str,
        dialect: ChatDialect,
    ) -> Result<xai_grok_sampling_types::ChatCompletionChunk> {
        let reply = normalize_dialect_response(dialect, reply)?;
        serde_json::from_str(&reply).map_err(SamplingError::Serialization)
    }

    #[test]
    fn glm_chunks_parse_without_the_fields_the_service_leaves_out() {
        // As the service sends them: no `object`, and a reason of its own.
        let delta = r#"{"id":"2026","created":1,"model":"glm-5.3","choices":[{"index":0,"delta":{"role":"assistant","reasoning_content":"Hm."}}]}"#;
        let parsed = chunk(delta, ChatDialect::Glm).unwrap();
        assert_eq!(parsed.object, "chat.completion.chunk");
        let choice = parsed.choices.first().unwrap();
        assert_eq!(choice.delta.reasoning_content.as_deref(), Some("Hm."));
        assert!(choice.finish_reason.is_none());

        let last = r#"{"id":"2026","created":1,"model":"glm-5.3","choices":[{"index":0,"delta":{},"finish_reason":"sensitive"}],"usage":{"prompt_tokens":10,"completion_tokens":5,"prompt_tokens_details":{"cached_tokens":4}}}"#;
        let parsed = chunk(last, ChatDialect::Glm).unwrap();
        assert_eq!(
            parsed.choices.first().unwrap().finish_reason,
            Some(xai_grok_sampling_types::FinishReason::ContentFilter)
        );
        let usage = parsed.usage.unwrap();
        assert_eq!(usage.total_tokens, 15);
        assert_eq!(usage.prompt_tokens_details.unwrap().cached_tokens, 4);

        // A reason this build has never seen ends the turn rather than failing it.
        let odd = r#"{"choices":[{"delta":{"content":"Done."},"finish_reason":"something_new"}]}"#;
        let parsed = chunk(odd, ChatDialect::Glm).unwrap();
        assert_eq!(
            parsed.choices.first().unwrap().finish_reason,
            Some(xai_grok_sampling_types::FinishReason::Stop)
        );
    }

    #[test]
    fn a_reply_the_provider_cut_short_is_an_error_not_an_answer() {
        let ended = |reason: &str| {
            format!(
                r#"{{"id":"1","object":"chat.completion.chunk","created":1,"model":"m","choices":[{{"index":0,"delta":{{}},"finish_reason":"{reason}"}}]}}"#
            )
        };
        for (dialect, reason) in [
            (ChatDialect::DeepSeek, "insufficient_system_resource"),
            (ChatDialect::DeepSeek, "aborted"),
            (ChatDialect::Glm, "network_error"),
        ] {
            let Err(SamplingError::StreamError {
                error_type, code, ..
            }) = chunk(&ended(reason), dialect)
            else {
                panic!("{reason} must not read as a finished answer");
            };
            assert_eq!(error_type, reason);
            assert_eq!(code, None);
        }
        // Over the context window: reported the way the session already knows how to handle.
        let Err(SamplingError::StreamError { message, code, .. }) =
            chunk(&ended("model_context_window_exceeded"), ChatDialect::Glm)
        else {
            panic!("an overflow must not read as a finished answer");
        };
        assert!(matches!(
            code,
            Some(xai_grok_sampling_types::ApiErrorCode::ContextOverflow(_))
        ));
        assert!(
            xai_grok_sampling_types::is_context_length_error(&message),
            "{message}"
        );
    }

    #[test]
    fn deepseek_cache_hits_count_and_whole_replies_are_normalized_too() {
        let last = r#"{"id":"1","object":"chat.completion.chunk","created":1,"model":"deepseek-flash","choices":[{"index":0,"delta":{"content":""},"finish_reason":"stop"}],"usage":{"prompt_tokens":100,"completion_tokens":7,"total_tokens":107,"prompt_cache_hit_tokens":64,"prompt_cache_miss_tokens":36}}"#;
        let usage = chunk(last, ChatDialect::DeepSeek).unwrap().usage.unwrap();
        assert_eq!(usage.prompt_tokens_details.unwrap().cached_tokens, 64);

        let whole = r#"{"id":"2026","created":1,"model":"glm-5.3","choices":[{"message":{"role":"assistant","content":"Hi"},"finish_reason":"stop"}],"usage":{"prompt_tokens":3,"completion_tokens":1,"total_tokens":4}}"#;
        let reply = normalize_dialect_response(ChatDialect::Glm, whole).unwrap();
        let parsed: xai_grok_sampling_types::ChatCompletionResponse =
            serde_json::from_str(&reply).unwrap();
        assert_eq!(parsed.object, "chat.completion");
        assert_eq!(
            parsed.choices.first().unwrap().message.content.as_deref(),
            Some("Hi")
        );
        // Something that is not a reply at all is left for the shared parser to report.
        assert_eq!(
            normalize_dialect_response(ChatDialect::Glm, "not json").unwrap(),
            "not json"
        );
    }

    #[test]
    fn codex_incomplete_terminal_remains_incomplete() {
        let mut decoder = CodexEventDecoder::default();
        let event = decoder.decode(&json!({"type":"response.done","response":{"status":"incomplete","incomplete_details":{"reason":"max_output_tokens"}}}).to_string()).unwrap().unwrap();
        assert!(matches!(
            event,
            rs::ResponseStreamEvent::ResponseIncomplete(_)
        ));
    }

    /// What `build_messages_request` produces for `items`, shaped for Anthropic's endpoint.
    fn anthropic_wire(items: Vec<xai_grok_sampling_types::ConversationItem>) -> Value {
        let mut request = xai_grok_sampling_types::build_messages_request(
            &xai_grok_sampling_types::ConversationRequest {
                items,
                reasoning_effort: Some(xai_grok_sampling_types::ReasoningEffort::High),
                ..Default::default()
            },
        );
        prepare_anthropic_request(&mut request, AnthropicOptions::default());
        serde_json::to_value(&request).unwrap()
    }

    fn reasoning(text: &str, signature: Option<&str>) -> xai_grok_sampling_types::ConversationItem {
        let mut item = xai_grok_sampling_types::synthesized_reasoning_item(text);
        item.encrypted_content = signature.map(str::to_owned);
        xai_grok_sampling_types::ConversationItem::Reasoning(item)
    }

    /// Reasoning another provider wrote arrives as text with no signature. Anthropic refuses a
    /// thinking block it did not sign, so the block is left out and the rest of the turn is sent.
    #[test]
    fn anthropic_requests_leave_out_reasoning_the_api_did_not_sign() {
        use xai_grok_sampling_types::ConversationItem;
        let wire = anthropic_wire(vec![
            ConversationItem::user("first"),
            reasoning("another provider's reasoning", None),
            ConversationItem::assistant("an answer"),
            ConversationItem::user("second"),
            reasoning("signed here", Some("sig")),
            ConversationItem::assistant("another answer"),
            ConversationItem::user("third"),
        ]);
        let kinds = |index: usize| -> Vec<&str> {
            wire["messages"][index]["content"]
                .as_array()
                .unwrap()
                .iter()
                .map(|block| block["type"].as_str().unwrap())
                .collect()
        };
        assert_eq!(kinds(1), ["text"]);
        assert_eq!(kinds(3), ["thinking", "text"]);
        assert_eq!(wire["messages"].as_array().unwrap().len(), 5);
    }

    /// Only a refusal of the beta itself gives it up. The error it exists to prevent names the beta
    /// too, as the remedy, and must leave it on.
    #[test]
    fn only_a_refusal_of_the_thinking_binding_beta_gives_it_up() {
        let bad_request = reqwest::StatusCode::BAD_REQUEST;
        for refusal in [
            "Unexpected value(s) `thinking-binding-controls-2026-08-01` for the `anthropic-beta` header. Please consult our documentation or try again without the header.",
            "thinking.block_binding: Extra inputs are not permitted",
        ] {
            assert!(
                anthropic_refuses_thinking_binding(bad_request, refusal),
                "{refusal}"
            );
        }
        for other in [
            "messages.5.content.0: Invalid `signature` in `thinking` block. The block is bound to a different conversation. Remove the block, or set `thinking.block_binding.prefix_mismatch_behavior` to \"drop_block\". That setting requires the `thinking-binding-controls-2026-08-01` value in the `anthropic-beta` header.",
            "Unexpected value(s) `context-1m-2025-08-07` for the `anthropic-beta` header.",
            "tool_choice: type \"tool\" and \"any\" are not supported for this model.",
        ] {
            assert!(
                !anthropic_refuses_thinking_binding(bad_request, other),
                "{other}"
            );
        }
        // The same words on another status are not this refusal.
        assert!(!anthropic_refuses_thinking_binding(
            reqwest::StatusCode::INTERNAL_SERVER_ERROR,
            "thinking.block_binding: Extra inputs are not permitted"
        ));
    }

    /// Only an error about the `diagnostics` object itself turns it off. A tool or a message that
    /// happens to use the word is a different error and must leave it on.
    #[test]
    fn only_a_refusal_of_the_diagnostics_field_gives_it_up() {
        let bad_request = reqwest::StatusCode::BAD_REQUEST;
        for refusal in [
            "diagnostics: Extra inputs are not permitted",
            "Invalid request: diagnostics: Extra inputs are not permitted",
            "diagnostics.previous_message_id: Input should be a valid string",
        ] {
            assert!(
                anthropic_refuses_cache_diagnostics(bad_request, refusal),
                "{refusal}"
            );
        }
        for other in [
            "tools.3.custom.name: `run_diagnostics` is not a valid tool name",
            "messages.5.content.0: text content blocks must be non-empty",
            "thinking.block_binding: Extra inputs are not permitted",
        ] {
            assert!(
                !anthropic_refuses_cache_diagnostics(bad_request, other),
                "{other}"
            );
        }
        assert!(!anthropic_refuses_cache_diagnostics(
            reqwest::StatusCode::INTERNAL_SERVER_ERROR,
            "diagnostics: Extra inputs are not permitted"
        ));
    }
}

#[cfg(test)]
#[path = "provider_compat_tests.rs"]
mod compat_tests;
