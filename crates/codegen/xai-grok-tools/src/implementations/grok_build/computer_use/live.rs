//! Real-time multimodal Live Session (Gemini Live / OpenAI Realtime) and Fast Line-by-Line
//! SSE Streaming Planner for Crok Computer Use.
//!
//! Adapted from Freefall's `live/agent.py`, `live/gemini.py`, `live/openai.py`, and
//! `providers/gemini_live.py` (MIT License, Copyright (c) 2026 Freefall contributors).

use super::commands::{ComputerCommand, LineParseOutcome, parse_command_line};
use super::config::{AppNotesStore, ComputerParams, LiveBackendKind};
use super::prompt::{build_live_session_prompt, build_streaming_planner_prompt};
use super::session::ComputerSession;
use futures_util::{SinkExt, StreamExt};
use serde::{Deserialize, Serialize};
use std::collections::VecDeque;
use std::path::PathBuf;
use std::sync::{Arc, OnceLock};
use std::time::{Duration, Instant};
use tokio::sync::{Mutex, mpsc};
use tokio_tungstenite::tungstenite::Message as WsMessage;
use tokio_tungstenite::tungstenite::client::IntoClientRequest;
use tokio_tungstenite::tungstenite::http::HeaderValue;
use tokio_util::sync::CancellationToken;

const DEFAULT_GEMINI_LIVE_MODEL: &str = "gemini-2.5-flash-native-audio-preview-12-2025";
const DEFAULT_GEMINI_BASE_URL: &str = "https://generativelanguage.googleapis.com/v1beta";
const DEFAULT_OPENAI_REALTIME_MODEL: &str = "gpt-realtime";
const DEFAULT_OPENAI_BASE_URL: &str = "https://api.openai.com/v1";
const DEFAULT_OPENROUTER_FAST_MODEL: &str = "google/gemini-3.5-flash-lite";
const DEFAULT_ANTHROPIC_FAST_MODEL: &str = "claude-sonnet-4-5";
const DEFAULT_OPENAI_FAST_MODEL: &str = "gpt-4.1-mini";
const DEFAULT_GEMINI_FAST_MODEL: &str = "gemini-2.5-flash";
const LIVE_ACT_LINE_LIMIT: usize = 12;
const OPENAI_KEEP_IMAGES: usize = 2;

/// HTTP API format for the Fast Line-by-Line SSE Streaming Planner.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FastStreamApiFormat {
    OpenAICompatible,
    AnthropicMessages,
}

/// Concrete HTTP SSE endpoint resolved from Crok's environment or `$CROK_HOME/provider-auth/`.
#[derive(Debug, Clone)]
pub struct FastStreamEndpoint {
    pub provider_name: String,
    pub api_format: FastStreamApiFormat,
    pub url: String,
    pub api_key: String,
    pub model: String,
    pub extra_headers: Vec<(String, String)>,
}

impl FastStreamEndpoint {
    pub fn label(&self) -> String {
        format!("fast-stream:{}:{}", self.provider_name, self.model)
    }

    fn openrouter_not_found_message(&self, body: &[u8]) -> String {
        let mut message = format!("OpenRouter returned HTTP 404 for {}.", self.model);
        if let Ok(object) = serde_json::from_slice::<serde_json::Value>(body)
            && let Some(detail) = object["error"]["message"].as_str().map(str::trim)
            && !detail.is_empty()
            && !detail.contains(&self.api_key)
        {
            message.push(' ');
            message.extend(detail.chars().take(240));
        }
        message.push_str(" Check fast_stream_model under [toolset.computer] in config.toml and your OpenRouter provider settings.");
        message
    }
}

/// Concrete backend chosen for `/computer-use live` or fast streaming.
#[derive(Debug, Clone)]
pub enum ResolvedLiveBackend {
    GeminiLive {
        api_key: String,
        model: String,
        base_url: String,
    },
    OpenAIRealtime {
        api_key: String,
        model: String,
        base_url: String,
    },
    FastStream(FastStreamEndpoint),
}

impl ResolvedLiveBackend {
    pub fn label(&self) -> String {
        match self {
            Self::GeminiLive { model, .. } => format!("gemini-live:{model}"),
            Self::OpenAIRealtime { model, .. } => format!("openai-realtime:{model}"),
            Self::FastStream(ep) => ep.label(),
        }
    }
}

fn crok_home_dir() -> PathBuf {
    if let Ok(raw) = std::env::var("CROK_HOME")
        && !raw.trim().is_empty()
    {
        return PathBuf::from(raw.trim());
    }
    if let Ok(raw) = std::env::var("GROK_HOME")
        && !raw.trim().is_empty()
    {
        return PathBuf::from(raw.trim());
    }
    if let Some(home) = std::env::var_os("HOME").or_else(|| std::env::var_os("USERPROFILE")) {
        return PathBuf::from(home).join(".crok");
    }
    PathBuf::from(".crok")
}

fn non_empty_env(name: &str) -> Option<String> {
    std::env::var(name)
        .ok()
        .map(|v| v.trim().to_owned())
        .filter(|v| !v.is_empty())
}

fn read_provider_auth_token(provider_id: &str) -> Option<String> {
    let path = crok_home_dir()
        .join("provider-auth")
        .join(format!("{provider_id}.json"));
    let raw = std::fs::read_to_string(path).ok()?;
    let val: serde_json::Value = serde_json::from_str(&raw).ok()?;
    for key in ["access_token", "api_key", "token"] {
        if let Some(tok) = val
            .get(key)
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            return Some(tok.to_owned());
        }
    }
    None
}

fn gemini_api_key() -> Option<String> {
    non_empty_env("GEMINI_API_KEY")
        .or_else(|| non_empty_env("GOOGLE_API_KEY"))
        .or_else(|| read_provider_auth_token("gemini"))
}

fn openai_api_key() -> Option<String> {
    non_empty_env("OPENAI_API_KEY").or_else(|| read_provider_auth_token("openai"))
}

fn openrouter_api_key() -> Option<String> {
    non_empty_env("OPENROUTER_API_KEY").or_else(|| read_provider_auth_token("openrouter"))
}

fn anthropic_api_key() -> Option<String> {
    non_empty_env("ANTHROPIC_API_KEY").or_else(|| read_provider_auth_token("anthropic"))
}

fn openrouter_fast_model(custom: Option<&str>) -> &str {
    let model = custom.unwrap_or(DEFAULT_OPENROUTER_FAST_MODEL);
    // Strip Crok's picker namespace, but preserve API slugs such as openrouter/auto.
    model
        .strip_prefix("openrouter/")
        .filter(|slug| slug.contains('/'))
        .unwrap_or(model)
}

/// Resolve the best HTTP SSE endpoint for the Fast Line-by-Line Streaming Planner.
/// Works with every vision-capable provider configured in Crok (OpenRouter, Anthropic, OpenAI, Gemini).
pub fn resolve_fast_stream_endpoint(params: &ComputerParams) -> Result<FastStreamEndpoint, String> {
    let custom_model = params
        .fast_stream_model
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());

    if let Some(api_key) = openrouter_api_key() {
        let base = non_empty_env("OPENROUTER_BASE_URL")
            .unwrap_or_else(|| "https://openrouter.ai/api/v1".to_owned());
        return Ok(FastStreamEndpoint {
            provider_name: "openrouter".to_owned(),
            api_format: FastStreamApiFormat::OpenAICompatible,
            url: format!("{}/chat/completions", base.trim_end_matches('/')),
            api_key,
            model: openrouter_fast_model(custom_model).to_owned(),
            extra_headers: vec![
                ("HTTP-Referer".to_owned(), "https://crok.build".to_owned()),
                ("X-Title".to_owned(), "Crok Computer Use".to_owned()),
            ],
        });
    }

    if let Some(api_key) = anthropic_api_key() {
        let base = non_empty_env("ANTHROPIC_BASE_URL")
            .unwrap_or_else(|| "https://api.anthropic.com".to_owned());
        return Ok(FastStreamEndpoint {
            provider_name: "anthropic".to_owned(),
            api_format: FastStreamApiFormat::AnthropicMessages,
            url: format!("{}/v1/messages", base.trim_end_matches('/')),
            api_key,
            model: custom_model
                .unwrap_or(DEFAULT_ANTHROPIC_FAST_MODEL)
                .to_owned(),
            extra_headers: vec![("anthropic-version".to_owned(), "2023-06-01".to_owned())],
        });
    }

    if let Some(api_key) = openai_api_key() {
        let base =
            non_empty_env("OPENAI_BASE_URL").unwrap_or_else(|| DEFAULT_OPENAI_BASE_URL.to_owned());
        return Ok(FastStreamEndpoint {
            provider_name: "openai".to_owned(),
            api_format: FastStreamApiFormat::OpenAICompatible,
            url: format!("{}/chat/completions", base.trim_end_matches('/')),
            api_key,
            model: custom_model.unwrap_or(DEFAULT_OPENAI_FAST_MODEL).to_owned(),
            extra_headers: Vec::new(),
        });
    }

    if let Some(api_key) = gemini_api_key() {
        let base =
            non_empty_env("GEMINI_BASE_URL").unwrap_or_else(|| DEFAULT_GEMINI_BASE_URL.to_owned());
        return Ok(FastStreamEndpoint {
            provider_name: "gemini".to_owned(),
            api_format: FastStreamApiFormat::OpenAICompatible,
            url: format!("{}/openai/chat/completions", base.trim_end_matches('/')),
            api_key,
            model: custom_model.unwrap_or(DEFAULT_GEMINI_FAST_MODEL).to_owned(),
            extra_headers: Vec::new(),
        });
    }

    Err(
        "No provider credentials found for fast streaming. Sign in with OpenRouter/Anthropic in Crok or set GEMINI_API_KEY, OPENAI_API_KEY, OPENROUTER_API_KEY, or ANTHROPIC_API_KEY."
            .to_owned(),
    )
}

/// Resolve the Live Session backend according to `[toolset.computer].live_backend` and available keys.
pub fn resolve_live_backend(params: &ComputerParams) -> Result<ResolvedLiveBackend, String> {
    let custom_live_model = params
        .live_model
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_owned);

    let make_gemini = |api_key: String| ResolvedLiveBackend::GeminiLive {
        api_key,
        model: custom_live_model
            .clone()
            .unwrap_or_else(|| DEFAULT_GEMINI_LIVE_MODEL.to_owned()),
        base_url: non_empty_env("GEMINI_BASE_URL")
            .unwrap_or_else(|| DEFAULT_GEMINI_BASE_URL.to_owned()),
    };
    let make_openai = |api_key: String| ResolvedLiveBackend::OpenAIRealtime {
        api_key,
        model: custom_live_model
            .clone()
            .unwrap_or_else(|| DEFAULT_OPENAI_REALTIME_MODEL.to_owned()),
        base_url: non_empty_env("OPENAI_BASE_URL")
            .unwrap_or_else(|| DEFAULT_OPENAI_BASE_URL.to_owned()),
    };

    match params.live_backend {
        LiveBackendKind::Gemini => gemini_api_key()
            .map(make_gemini)
            .ok_or_else(|| "Gemini Live requires GEMINI_API_KEY (or GOOGLE_API_KEY).".to_owned()),
        LiveBackendKind::Openai => openai_api_key()
            .map(make_openai)
            .ok_or_else(|| "OpenAI Realtime requires OPENAI_API_KEY.".to_owned()),
        LiveBackendKind::Fast => {
            resolve_fast_stream_endpoint(params).map(ResolvedLiveBackend::FastStream)
        }
        LiveBackendKind::Auto => {
            if let Some(key) = gemini_api_key() {
                return Ok(make_gemini(key));
            }
            if let Some(key) = openai_api_key() {
                return Ok(make_openai(key));
            }
            resolve_fast_stream_endpoint(params).map(ResolvedLiveBackend::FastStream)
        }
    }
}

/// Buffers incoming SSE text deltas and yields complete command lines the instant `\n` arrives,
/// stripping accidental Markdown code fences so line 1 executes mid-stream.
#[derive(Debug, Default)]
pub struct StreamingLineSplitter {
    buf: String,
    in_fence_header: bool,
}

impl StreamingLineSplitter {
    pub fn push(&mut self, delta: &str) -> Vec<String> {
        let mut ready = Vec::new();
        self.buf.push_str(delta);
        while let Some(pos) = self.buf.find('\n') {
            let line = self.buf[..pos].trim().to_owned();
            self.buf.drain(..=pos);
            if let Some(clean) = self.filter_line(line) {
                ready.push(clean);
            }
        }
        ready
    }

    pub fn finish(&mut self) -> Option<String> {
        let tail = self.buf.trim().to_owned();
        self.buf.clear();
        self.filter_line(tail)
    }

    fn filter_line(&mut self, line: String) -> Option<String> {
        if line.is_empty() {
            return None;
        }
        if line.starts_with("```") {
            self.in_fence_header = !self.in_fence_header;
            return None;
        }
        // Strip leading bullet/numbering if a model adds "- " or "1. "
        let trimmed = line
            .trim_start_matches(|c: char| c == '-' || c == '*' || c == '•')
            .trim();
        if trimmed.is_empty() {
            None
        } else {
            Some(trimmed.to_owned())
        }
    }
}

/// Guards the fast streaming loop against infinite retries and repeated refusals.
#[derive(Debug, Default)]
pub struct LiveLoopGuard {
    last_command: Option<String>,
    repeat_count: usize,
    consecutive_refused_turns: usize,
}

impl LiveLoopGuard {
    pub fn record_action(&mut self, line: &str) -> Option<String> {
        let normalized = line.trim().to_ascii_lowercase();
        if normalized.starts_with("wait ") || normalized == "wait" {
            return None;
        }
        if self.last_command.as_deref() == Some(normalized.as_str()) {
            self.repeat_count += 1;
        } else {
            self.last_command = Some(normalized);
            self.repeat_count = 1;
        }
        if self.repeat_count >= 3 {
            Some(format!(
                "stopped after repeating `{}` 3 times without progress",
                line.trim()
            ))
        } else {
            None
        }
    }

    pub fn record_turn_outcome(&mut self, executed: usize, refused: usize) -> Option<String> {
        if executed == 0 && refused > 0 {
            self.consecutive_refused_turns += 1;
        } else if executed > 0 {
            self.consecutive_refused_turns = 0;
        }
        if self.consecutive_refused_turns >= 3 {
            Some("stopped after 3 consecutive turns with every action refused".to_owned())
        } else {
            None
        }
    }
}

/// Extract text delta from one `data: ...` SSE payload line across OpenAI/OpenRouter and Anthropic.
pub fn extract_sse_delta(data: &str, format: FastStreamApiFormat) -> Option<String> {
    decode_stream_data(data, format).ok()?.0
}

// Decode only complete SSE lines. A chunk boundary can fall in the middle of
// the UTF-8 bytes that the model wants us to type into another application.
fn take_sse_line(buffer: &mut Vec<u8>) -> Result<Option<String>, String> {
    let Some(nl) = buffer.iter().position(|&byte| byte == b'\n') else {
        return Ok(None);
    };
    let line = String::from_utf8(buffer.drain(..=nl).collect())
        .map_err(|_| "Invalid UTF-8 in computer-use stream.".to_owned())?;
    Ok(Some(line))
}

// Only a normal provider stop can commit a final command without a newline.
// A transport EOF, a token limit or a malformed delta could leave a valid
// but unintended prefix such as "press cmd" or "click #1" instead of "#12".
fn decode_stream_data(
    data: &str,
    format: FastStreamApiFormat,
) -> Result<(Option<String>, bool), String> {
    let data = data.trim();
    if data.is_empty() {
        return Ok((None, false));
    }
    if data == "[DONE]" {
        return Ok((None, true));
    }
    let val: serde_json::Value = serde_json::from_str(data)
        .map_err(|_| "Invalid event in computer-use stream.".to_owned())?;
    if val.get("error").is_some_and(|e| !e.is_null()) || val["type"] == "error" {
        return Err("Provider reported a computer-use stream error.".to_owned());
    }
    let (text, reason, ended) = match format {
        FastStreamApiFormat::OpenAICompatible => (
            val.pointer("/choices/0/delta/content"),
            val.pointer("/choices/0/finish_reason"),
            false,
        ),
        FastStreamApiFormat::AnthropicMessages => (
            (val["type"] == "content_block_delta").then(|| &val["delta"]["text"]),
            val.pointer("/delta/stop_reason"),
            val["type"] == "message_stop",
        ),
    };
    let complete = match reason.and_then(|v| v.as_str()) {
        Some("stop" | "end_turn") => true,
        Some(_) => return Err("Provider interrupted the computer-use stream.".to_owned()),
        None => ended,
    };
    let delta = text
        .and_then(|v| v.as_str())
        .filter(|s| !s.is_empty())
        .map(str::to_owned);
    Ok((delta, complete))
}

/// Incremental progress events emitted by the Fast Line-by-Line Streaming Planner.
#[derive(Debug, Clone)]
pub enum FastStreamEvent {
    TurnStarted {
        turn: usize,
    },
    LineDispatched {
        turn: usize,
        line: String,
        ok: bool,
        summary: String,
        first_action_ms: Option<u64>,
    },
    Answer {
        text: String,
    },
}

/// Final summary returned when [`run_fast_stream_task`] completes.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FastStreamSummary {
    pub done: bool,
    pub answer: String,
    pub turns: usize,
    pub actions_executed: usize,
    pub first_action_ms: Option<u64>,
    pub total_ms: u64,
    pub backend_label: String,
    pub stopped_reason: Option<String>,
}

/// Run a multi-turn Freefall Fast Line-by-Line SSE Streaming loop directly against `ComputerSession`.
/// Dispatches each command line the millisecond `\n` arrives while the model is still streaming.
pub async fn run_fast_stream_task<F>(
    session: Arc<ComputerSession>,
    goal: &str,
    max_turns: usize,
    mut on_event: F,
) -> Result<FastStreamSummary, String>
where
    F: FnMut(FastStreamEvent) + Send,
{
    let started = Instant::now();
    let params = session.params().await;
    let endpoint = resolve_fast_stream_endpoint(&params)?;
    let notes_store = params
        .app_notes
        .then(|| AppNotesStore::load(&AppNotesStore::default_path()));

    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(45))
        .build()
        .map_err(|e| format!("failed to build HTTP client: {e}"))?;

    let mut history: Vec<(String, String)> = Vec::new();
    let mut guard = LiveLoopGuard::default();
    let mut first_action_ms: Option<u64> = None;
    let mut total_actions = 0usize;
    let mut final_answer = String::new();
    let mut done = false;
    let mut stopped_reason: Option<String> = None;
    let max_turns = max_turns.clamp(1, 10);
    let mut turns_run = 0usize;

    session.reset_stop().await;

    for turn in 1..=max_turns {
        if session.is_stopped() {
            stopped_reason = Some("emergency stop requested".to_owned());
            break;
        }
        turns_run = turn;
        on_event(FastStreamEvent::TurnStarted { turn });

        let snap = session.observe_for_live(true).await?;
        let prev_seq = snap.seq;
        let active_app = snap
            .frontmost_app
            .as_deref()
            .or(params.target_app.as_deref());
        let app_notes = match (&notes_store, active_app) {
            (Some(store), Some(app)) => store.notes_for(app),
            _ => Vec::new(),
        };
        let system_prompt = build_streaming_planner_prompt(
            &params,
            !snap.elements.is_empty(),
            active_app,
            &app_notes,
            None,
        );
        let user_text = build_fast_stream_user_turn(goal, turn, &snap.summary, &history);
        let body = build_fast_stream_request_body(
            &endpoint,
            &system_prompt,
            &user_text,
            snap.image_base64.as_deref(),
            &snap.mime_type,
        );

        let mut req = client.post(&endpoint.url).json(&body);
        match endpoint.api_format {
            FastStreamApiFormat::OpenAICompatible => {
                req = req.bearer_auth(&endpoint.api_key);
            }
            FastStreamApiFormat::AnthropicMessages => {
                req = req.header("x-api-key", &endpoint.api_key);
            }
        }
        for (k, v) in &endpoint.extra_headers {
            req = req.header(k.as_str(), v.as_str());
        }

        let mut resp = req
            .send()
            .await
            .map_err(|e| format!("{} stream request failed: {e}", endpoint.provider_name))?;
        if !resp.status().is_success() {
            let status = resp.status();
            if endpoint.provider_name == "openrouter" && status == reqwest::StatusCode::NOT_FOUND {
                const MAX_ERROR_BYTES: usize = 8192;
                let mut body = Vec::new();
                while body.len() < MAX_ERROR_BYTES
                    && let Ok(Some(chunk)) = resp.chunk().await
                {
                    body.extend_from_slice(&chunk[..chunk.len().min(MAX_ERROR_BYTES - body.len())]);
                }
                return Err(endpoint.openrouter_not_found_message(&body));
            }
            let err_body = resp.text().await.unwrap_or_default();
            let snippet: String = err_body.chars().take(240).collect();
            return Err(format!(
                "{} returned HTTP {status}: {snippet}",
                endpoint.provider_name
            ));
        }

        let mut sse_buf = Vec::new();
        let mut splitter = StreamingLineSplitter::default();
        let mut turn_ctx = FastStreamTurnState {
            turn,
            started,
            guard: &mut guard,
            first_action_ms: &mut first_action_ms,
            total_actions: &mut total_actions,
            turn_executed: 0,
            turn_refused: 0,
            any_mutating: false,
            turn_outputs: Vec::new(),
            done: &mut done,
            final_answer: &mut final_answer,
            stopped_reason: &mut stopped_reason,
        };

        'stream: loop {
            let Some(chunk) = resp
                .chunk()
                .await
                .map_err(|e| format!("SSE chunk error: {e}"))?
            else {
                *turn_ctx.stopped_reason =
                    Some("Computer-use stream ended unexpectedly.".to_owned());
                break;
            };
            sse_buf.extend_from_slice(&chunk);
            while let Some(line) = take_sse_line(&mut sse_buf)? {
                let Some(data) = line.strip_prefix("data:") else {
                    continue;
                };
                let (delta, complete) = decode_stream_data(data, endpoint.api_format)?;
                if let Some(delta) = delta {
                    for cmd_line in splitter.push(&delta) {
                        if !dispatch_stream_line(&session, &cmd_line, &mut turn_ctx, &mut on_event)
                            .await
                        {
                            break 'stream;
                        }
                    }
                }
                if complete {
                    break 'stream;
                }
            }
        }

        if !*turn_ctx.done
            && turn_ctx.stopped_reason.is_none()
            && let Some(tail) = splitter.finish()
        {
            let _ = dispatch_stream_line(&session, &tail, &mut turn_ctx, &mut on_event).await;
        }

        let FastStreamTurnState {
            turn_executed,
            turn_refused,
            any_mutating,
            turn_outputs,
            ..
        } = turn_ctx;

        if stopped_reason.is_none() {
            stopped_reason = guard.record_turn_outcome(turn_executed, turn_refused);
        }

        history.push((format!("turn {turn}"), turn_outputs.join("\n")));
        if history.len() > 6 {
            history.remove(0);
        }

        if done || stopped_reason.is_some() {
            break;
        }
        if turn_executed == 0 && turn_refused == 0 {
            if final_answer.is_empty() {
                stopped_reason = Some("Stream ended without a command or answer.".to_owned());
            } else {
                done = true;
            }
            break;
        }
        if any_mutating {
            let _ = session.wait_screen_change(prev_seq, 420, 60).await;
        }
    }

    if !done && stopped_reason.is_none() {
        stopped_reason = Some(format!(
            "Reached the limit of {max_turns} turns without a final answer."
        ));
    }
    if let Some(reason) = &stopped_reason {
        final_answer = reason.clone();
    }

    Ok(FastStreamSummary {
        done,
        answer: final_answer,
        turns: turns_run,
        actions_executed: total_actions,
        first_action_ms,
        total_ms: started.elapsed().as_millis() as u64,
        backend_label: endpoint.label(),
        stopped_reason,
    })
}

struct FastStreamTurnState<'a> {
    turn: usize,
    started: Instant,
    guard: &'a mut LiveLoopGuard,
    first_action_ms: &'a mut Option<u64>,
    total_actions: &'a mut usize,
    turn_executed: usize,
    turn_refused: usize,
    any_mutating: bool,
    turn_outputs: Vec<String>,
    done: &'a mut bool,
    final_answer: &'a mut String,
    stopped_reason: &'a mut Option<String>,
}

async fn dispatch_stream_line<F>(
    session: &Arc<ComputerSession>,
    line: &str,
    ctx: &mut FastStreamTurnState<'_>,
    on_event: &mut F,
) -> bool
where
    F: FnMut(FastStreamEvent) + Send,
{
    if session.is_stopped() {
        *ctx.stopped_reason = Some("emergency stop requested".to_owned());
        return false;
    }
    if let Some(halt) = ctx.guard.record_action(line) {
        *ctx.stopped_reason = Some(halt);
        return false;
    }
    let line_owned = line.to_owned();
    if let LineParseOutcome::Command(parsed) = parse_command_line(line, None) {
        match &parsed {
            ComputerCommand::Done { text } => {
                let msg = if text.trim().is_empty() {
                    "Done.".to_owned()
                } else {
                    text.clone()
                };
                *ctx.final_answer = msg.clone();
                *ctx.done = true;
                on_event(FastStreamEvent::Answer { text: msg });
                return false;
            }
            ComputerCommand::Say { text } => {
                let _ = session
                    .run_freefall_lines(std::slice::from_ref(&line_owned), false, true)
                    .await;
                *ctx.final_answer = text.clone();
                on_event(FastStreamEvent::Answer { text: text.clone() });
                ctx.turn_outputs.push(format!("say: {text}"));
                return true;
            }
            other => {
                if other.is_mutating() {
                    ctx.any_mutating = true;
                }
            }
        }
    }
    if ctx.first_action_ms.is_none() {
        *ctx.first_action_ms = Some(ctx.started.elapsed().as_millis() as u64);
    }
    let res = session
        .run_freefall_lines(std::slice::from_ref(&line_owned), false, true)
        .await;
    let ok = !res.is_error;
    if ok {
        *ctx.total_actions += 1;
        ctx.turn_executed += 1;
    } else {
        ctx.turn_refused += 1;
    }
    on_event(FastStreamEvent::LineDispatched {
        turn: ctx.turn,
        line: line_owned.clone(),
        ok,
        summary: res.text.clone(),
        first_action_ms: *ctx.first_action_ms,
    });
    ctx.turn_outputs.push(format!(
        "{line_owned} -> {}: {}",
        if ok { "ok" } else { "err" },
        res.text
    ));
    // Later lines assume this one succeeded. A refusal, failed action or unanswered
    // confirmation must return control immediately, even if "done" is already buffered.
    if !ok {
        *ctx.stopped_reason = Some(res.text);
        return false;
    }
    true
}

fn build_fast_stream_user_turn(
    goal: &str,
    turn: usize,
    observe_summary: &str,
    history: &[(String, String)],
) -> String {
    let mut out = format!("Goal: {goal}\nTurn: {turn}\n");
    if !history.is_empty() {
        out.push_str("\nPrevious steps:\n");
        for (label, outcome) in history {
            if !outcome.is_empty() {
                out.push_str(&format!("[{label}]\n{outcome}\n"));
            }
        }
    }
    out.push_str("\nCurrent screen & Accessibility elements:\n");
    out.push_str(observe_summary);
    out.push_str(
        "\n\nEmit the next Freefall command line(s) now (or `done \"...\"` when finished):",
    );
    out
}

fn build_fast_stream_request_body(
    endpoint: &FastStreamEndpoint,
    system_prompt: &str,
    user_text: &str,
    image_b64: Option<&str>,
    mime_type: &str,
) -> serde_json::Value {
    match endpoint.api_format {
        FastStreamApiFormat::OpenAICompatible => {
            let mut content = vec![serde_json::json!({
                "type": "text",
                "text": user_text,
            })];
            if let Some(b64) = image_b64 {
                content.push(serde_json::json!({
                    "type": "image_url",
                    "image_url": {
                        "url": format!("data:{mime_type};base64,{b64}"),
                        "detail": "low"
                    }
                }));
            }
            let mut body = serde_json::json!({
                "model": endpoint.model,
                "stream": true,
                "max_tokens": 450,
                "messages": [
                    { "role": "system", "content": system_prompt },
                    { "role": "user", "content": content }
                ]
            });
            // Some OpenRouter routes require their own fixed temperature.
            if endpoint.provider_name != "openrouter" {
                body["temperature"] = serde_json::json!(0.1);
            }
            body
        }
        FastStreamApiFormat::AnthropicMessages => {
            let mut content = Vec::new();
            if let Some(b64) = image_b64 {
                content.push(serde_json::json!({
                    "type": "image",
                    "source": {
                        "type": "base64",
                        "media_type": mime_type,
                        "data": b64,
                    }
                }));
            }
            content.push(serde_json::json!({
                "type": "text",
                "text": user_text,
            }));
            serde_json::json!({
                "model": endpoint.model,
                "stream": true,
                "max_tokens": 450,
                "temperature": 0.1,
                "system": system_prompt,
                "messages": [
                    { "role": "user", "content": content }
                ]
            })
        }
    }
}

/// Freefall-compatible function declarations shared by Gemini Live and OpenAI Realtime.
pub fn live_tool_specs() -> Vec<serde_json::Value> {
    vec![
        serde_json::json!({
            "name": "act",
            "description": "Run Freefall command lines in order (click @\"target\", type \"text\", press KEY, scroll, open \"App\", wait). Prefer @\"target\" or #N over raw pixel coordinates.",
            "parameters": {
                "type": "object",
                "properties": {
                    "lines": {
                        "type": "array",
                        "items": { "type": "string" },
                        "description": format!("One Freefall command per item, up to {LIVE_ACT_LINE_LIMIT}.")
                    }
                },
                "required": ["lines"]
            }
        }),
        serde_json::json!({
            "name": "find",
            "description": "Locate a visible UI element by semantic description. Returns a ref (@t1, @t2...) for act/draw or found=false.",
            "parameters": {
                "type": "object",
                "properties": {
                    "target": { "type": "string" }
                },
                "required": ["target"]
            }
        }),
        serde_json::json!({
            "name": "draw",
            "description": "Draw read-only visual marks on the screen (point, circle, box, arrow, step, label, answer, clear). Never acts.",
            "parameters": {
                "type": "object",
                "properties": {
                    "lines": {
                        "type": "array",
                        "items": { "type": "string" }
                    }
                },
                "required": ["lines"]
            }
        }),
        serde_json::json!({
            "name": "say",
            "description": "Show a short spoken/written status message to the user.",
            "parameters": {
                "type": "object",
                "properties": {
                    "text": { "type": "string" }
                },
                "required": ["text"]
            }
        }),
        serde_json::json!({
            "name": "stop",
            "description": "Emergency stop: immediately release held keys/buttons and halt pending actions.",
            "parameters": {
                "type": "object",
                "properties": {
                    "reason": { "type": "string" }
                }
            }
        }),
    ]
}

/// Build the Gemini Live `BidiGenerateContent` WebSocket URL from a REST base URL.
pub fn build_gemini_live_ws_url(base_url: &str, api_key: &str) -> String {
    let trimmed = base_url.trim().trim_end_matches('/');
    let (scheme, rest) = if let Some(r) = trimmed.strip_prefix("http://") {
        ("ws", r)
    } else if let Some(r) = trimmed.strip_prefix("https://") {
        ("wss", r)
    } else if let Some(r) = trimmed.strip_prefix("ws://") {
        ("ws", r)
    } else if let Some(r) = trimmed.strip_prefix("wss://") {
        ("wss", r)
    } else {
        ("wss", "generativelanguage.googleapis.com/v1beta")
    };
    let (host, path) = match rest.split_once('/') {
        Some((h, p)) => (h, p),
        None => (rest, "v1beta"),
    };
    let version = path
        .split('/')
        .find(|s| s.starts_with('v'))
        .unwrap_or("v1beta");
    format!(
        "{scheme}://{host}/ws/google.ai.generativelanguage.{version}.GenerativeService.BidiGenerateContent?key={api_key}"
    )
}

/// Construct the initial Gemini Live `setup` JSON payload with barge-in, compression, and tools.
pub fn build_gemini_setup_payload(
    model: &str,
    system_prompt: &str,
    audio_out: bool,
) -> serde_json::Value {
    let model_resource = if model.starts_with("models/") {
        model.to_owned()
    } else {
        format!("models/{model}")
    };
    let modalities = if audio_out {
        vec!["AUDIO"]
    } else {
        vec!["TEXT"]
    };
    let mut setup = serde_json::json!({
        "model": model_resource,
        "generationConfig": {
            "responseModalities": modalities,
            "mediaResolution": "MEDIA_RESOLUTION_LOW"
        },
        "systemInstruction": {
            "parts": [{ "text": system_prompt }]
        },
        "tools": [{
            "functionDeclarations": live_tool_specs()
        }],
        "realtimeInputConfig": {
            "activityHandling": "START_OF_ACTIVITY_INTERRUPTS",
            "automaticActivityDetection": {
                "silenceDurationMs": 300
            }
        },
        "contextWindowCompression": {
            "slidingWindow": {}
        },
        "sessionResumption": {}
    });
    if audio_out {
        setup["outputAudioTranscription"] = serde_json::json!({});
        setup["inputAudioTranscription"] = serde_json::json!({});
    }
    serde_json::json!({ "setup": setup })
}

/// Construct the OpenAI Realtime `session.update` JSON payload with server VAD barge-in and tools.
pub fn build_openai_session_update(system_prompt: &str, audio_out: bool) -> serde_json::Value {
    let tools: Vec<serde_json::Value> = live_tool_specs()
        .into_iter()
        .map(|mut spec| {
            if let Some(obj) = spec.as_object_mut() {
                obj.insert("type".to_owned(), serde_json::json!("function"));
            }
            spec
        })
        .collect();
    serde_json::json!({
        "type": "session.update",
        "session": {
            "type": "realtime",
            "instructions": system_prompt,
            "output_modalities": if audio_out { vec!["audio"] } else { vec!["text"] },
            "audio": {
                "input": {
                    "format": { "type": "audio/pcm", "rate": 24000 },
                    "turn_detection": {
                        "type": "server_vad",
                        "silence_duration_ms": 300,
                        "create_response": true,
                        "interrupt_response": true
                    },
                    "transcription": { "model": "gpt-4o-mini-transcribe" }
                }
            },
            "tools": tools,
            "tool_choice": "auto"
        }
    })
}

enum LiveControlMsg {
    SendText(String),
}

#[derive(Debug, Default)]
struct LiveRuntimeStats {
    active: bool,
    websocket_connected: bool,
    backend_label: String,
    started_at: Option<Instant>,
    frames_sent: u64,
    tool_calls: u64,
    last_reply: String,
    last_error: Option<String>,
}

#[derive(Default)]
struct LiveManagerInner {
    // A TUI agent can be rebound to another session without changing its id.
    owner: Option<(usize, u32)>,
    cancel: CancellationToken,
    worker: Option<tokio::task::JoinHandle<()>>,
    tx: Option<mpsc::UnboundedSender<LiveControlMsg>>,
    stats: Arc<Mutex<LiveRuntimeStats>>,
}

/// Global manager for a persistent always-on Live Session used by TUI `/computer-use live`.
pub struct LiveSessionManager {
    // Serialize /do, connection establishment and configuration, but never queue a
    // new desktop action behind one that could be waiting for a human to decide.
    operation: Mutex<()>,
    inner: Mutex<LiveManagerInner>,
}

impl LiveSessionManager {
    fn new() -> Self {
        Self {
            operation: Mutex::new(()),
            inner: Mutex::new(LiveManagerInner::default()),
        }
    }

    /// Check ownership *before* configuring the shared desktop, including for instant commands.
    /// Stop remains accessible from every session, including after the owning tab is closed.
    pub async fn with_owner<T>(
        &self,
        owner: Option<(usize, u32)>,
        command: impl Future<Output = T>,
    ) -> Result<T, String> {
        let _operation = self.operation.try_lock().map_err(|_| {
            "Computer use is busy. Wait for it to finish or run /computer-use stop.".to_owned()
        })?;
        let cancel = {
            let mut guard = self.inner.lock().await;
            if guard.stats.lock().await.active && guard.owner != owner {
                return Err("Live computer use belongs to another session. Return there or run /computer-use stop.".to_owned());
            }
            guard.owner = owner;
            guard.cancel.clone()
        };
        tokio::select! {
            biased;
            _ = cancel.cancelled() => Err("Computer use stopped.".to_owned()),
            result = command => Ok(result),
        }
    }

    pub async fn is_websocket_active(&self) -> bool {
        let guard = self.inner.lock().await;
        if guard.tx.is_none() {
            return false;
        }
        guard.stats.lock().await.websocket_connected
    }

    pub async fn status_report(&self) -> String {
        let stats = {
            let guard = self.inner.lock().await;
            Arc::clone(&guard.stats)
        };
        let s = stats.lock().await;
        if !s.active {
            return "Live session: stopped. Run `/computer-use live start` (or `/computer-use do <goal>` for instant/fast-stream execution).".to_owned();
        }
        let uptime = s
            .started_at
            .map(|t| format!("{:.1}s", t.elapsed().as_secs_f64()))
            .unwrap_or_else(|| "0.0s".to_owned());
        let mut lines = vec![
            format!("Live session: ACTIVE ({})", s.backend_label),
            format!(
                "  transport: {}",
                if s.websocket_connected {
                    "persistent WebSocket (1 fps screen stream + instant tool calls)"
                } else {
                    "fast line-by-line SSE streaming (on-demand per `/computer-use do`)"
                }
            ),
            format!("  uptime: {uptime}"),
            format!(
                "  frames pushed: {}, tool calls: {}",
                s.frames_sent, s.tool_calls
            ),
        ];
        if !s.last_reply.is_empty() {
            lines.push(format!("  last reply: {}", s.last_reply));
        }
        if let Some(ref err) = s.last_error {
            lines.push(format!("  last error: {err}"));
        }
        lines.join("\n")
    }

    pub async fn stop(&self, session: &ComputerSession, emergency: bool) -> String {
        // Cancel even an in-flight handshake or SSE read. Wait until it has dropped
        // its operation before installing a fresh token for the next owner.
        let busy = self.operation.try_lock().is_err();
        self.inner.lock().await.cancel.cancel();
        let _operation = self.operation.lock().await;
        let previous = std::mem::take(&mut *self.inner.lock().await);
        if let Some(worker) = previous.worker {
            let _ = worker.await;
        }
        let stats = previous.stats.lock().await;
        if emergency {
            return session
                .emergency_stop("stopped via /computer-use stop")
                .await;
        }
        if busy || stats.active {
            session.release_input("live session stopped").await;
        }
        if stats.active {
            format!(
                "Stopped live computer-use session ({}).",
                stats.backend_label
            )
        } else if busy {
            "Computer use stopped.".to_owned()
        } else {
            "Live computer-use session was not running.".to_owned()
        }
    }

    pub async fn send_text(&self, text: &str) -> Result<String, String> {
        let (tx, label) = {
            let guard = self.inner.lock().await;
            let s = guard.stats.lock().await;
            if !s.websocket_connected {
                return Err("no active WebSocket live session".to_owned());
            }
            (guard.tx.clone(), s.backend_label.clone())
        };
        let Some(tx) = tx else {
            return Err("no active WebSocket live session".to_owned());
        };
        tx.send(LiveControlMsg::SendText(text.to_owned()))
            .map_err(|_| "live session channel closed".to_owned())?;
        Ok(format!("Sent to live session ({label}): {text}"))
    }

    async fn attach_socket<F: Future<Output = ()> + Send + 'static>(
        &self,
        label: String,
        stats: Arc<Mutex<LiveRuntimeStats>>,
        run: impl FnOnce(mpsc::UnboundedReceiver<LiveControlMsg>, Arc<Mutex<LiveRuntimeStats>>) -> F,
    ) -> Result<(), String> {
        let mut guard = self.inner.lock().await;
        if guard.cancel.is_cancelled() || !Arc::ptr_eq(&guard.stats, &stats) {
            return Err("Live startup cancelled.".to_owned());
        }
        let (tx, rx) = mpsc::unbounded_channel();
        *stats.lock().await = LiveRuntimeStats {
            active: true,
            websocket_connected: true,
            backend_label: label,
            started_at: Some(Instant::now()),
            ..Default::default()
        };
        let cancel = guard.cancel.clone();
        let task = run(rx, stats);
        guard.tx = Some(tx);
        guard.worker = Some(tokio::spawn(async move {
            tokio::select! {
                biased;
                _ = cancel.cancelled() => (),
                _ = task => (),
            }
        }));
        Ok(())
    }

    pub async fn start(&self, session: Arc<ComputerSession>) -> Result<String, String> {
        let stats = {
            let mut guard = self.inner.lock().await;
            if guard.stats.lock().await.active {
                return Err(
                    "Live computer use is already active. Stop it before restarting.".to_owned(),
                );
            }
            // A previous socket must never write into the new session's stats.
            guard.stats = Arc::default();
            Arc::clone(&guard.stats)
        };
        session.reset_stop().await;

        let params = session.params().await;
        let backend = resolve_live_backend(&params)?;
        let label = backend.label();
        let notes_store = params
            .app_notes
            .then(|| AppNotesStore::load(&AppNotesStore::default_path()));
        let active_app = params.target_app.as_deref();
        let app_notes = match (&notes_store, active_app) {
            (Some(store), Some(app)) => store.notes_for(app),
            _ => Vec::new(),
        };
        let system_prompt = build_live_session_prompt(&params, active_app, &app_notes);

        match backend {
            ResolvedLiveBackend::FastStream(_) => {
                let mut s = stats.lock().await;
                s.active = true;
                s.websocket_connected = false;
                s.backend_label = label.clone();
                s.started_at = Some(Instant::now());
                s.frames_sent = 0;
                s.tool_calls = 0;
                s.last_reply.clear();
                s.last_error = None;
                Ok(format!(
                    "Live companion armed in Fast Line-by-Line Streaming mode ({label}). Send tasks with `/computer-use do <goal>`."
                ))
            }
            ResolvedLiveBackend::GeminiLive {
                api_key,
                model,
                base_url,
            } => {
                let ws_url = build_gemini_live_ws_url(&base_url, &api_key);
                let req = ws_url
                    .into_client_request()
                    .map_err(|e| format!("invalid Gemini Live URL: {e}"))?;
                let connector =
                    tokio_tungstenite::Connector::Rustls(xai_grok_extra_ca::rustls_client_config());
                let (mut ws, _) = tokio::time::timeout(
                    Duration::from_secs(12),
                    tokio_tungstenite::connect_async_tls_with_config(
                        req,
                        None,
                        false,
                        Some(connector),
                    ),
                )
                .await
                .map_err(|_| "timed out connecting to Gemini Live WebSocket".to_owned())?
                .map_err(|e| format!("Gemini Live WebSocket connect failed: {e}"))?;

                let setup = build_gemini_setup_payload(&model, &system_prompt, false);
                ws.send(WsMessage::Text(setup.to_string().into()))
                    .await
                    .map_err(|e| format!("Gemini Live setup send failed: {e}"))?;

                self.attach_socket(label.clone(), stats, |rx, stats| {
                    run_gemini_live_loop(ws, session, rx, stats)
                })
                .await?;

                Ok(format!(
                    "Connected Gemini Live session ({label}). Streaming live screen at 1 fps; send commands with `/computer-use do <request>` or stop with `/computer-use live stop`."
                ))
            }
            ResolvedLiveBackend::OpenAIRealtime {
                api_key,
                model,
                base_url,
            } => {
                let ws_base = base_url
                    .trim_end_matches('/')
                    .replacen("https://", "wss://", 1)
                    .replacen("http://", "ws://", 1);
                let ws_url = format!("{ws_base}/realtime?model={}", urlencoding::encode(&model));
                let mut req = ws_url
                    .into_client_request()
                    .map_err(|e| format!("invalid OpenAI Realtime URL: {e}"))?;
                let auth = HeaderValue::from_str(&format!("Bearer {api_key}"))
                    .map_err(|e| format!("invalid OpenAI API key header: {e}"))?;
                req.headers_mut().insert("Authorization", auth);

                let connector =
                    tokio_tungstenite::Connector::Rustls(xai_grok_extra_ca::rustls_client_config());
                let (mut ws, _) = tokio::time::timeout(
                    Duration::from_secs(12),
                    tokio_tungstenite::connect_async_tls_with_config(
                        req,
                        None,
                        false,
                        Some(connector),
                    ),
                )
                .await
                .map_err(|_| "timed out connecting to OpenAI Realtime WebSocket".to_owned())?
                .map_err(|e| format!("OpenAI Realtime WebSocket connect failed: {e}"))?;

                let init = build_openai_session_update(&system_prompt, false);
                ws.send(WsMessage::Text(init.to_string().into()))
                    .await
                    .map_err(|e| format!("OpenAI Realtime session.update failed: {e}"))?;

                self.attach_socket(label.clone(), stats, |rx, stats| {
                    run_openai_realtime_loop(ws, session, rx, stats)
                })
                .await?;

                Ok(format!(
                    "Connected OpenAI Realtime session ({label}). Streaming live screen with rolling item pruning; send commands with `/computer-use do <request>` or stop with `/computer-use live stop`."
                ))
            }
        }
    }
}

/// Process-wide singleton for the active Live Session.
pub fn shared_live_manager() -> &'static LiveSessionManager {
    static MANAGER: OnceLock<LiveSessionManager> = OnceLock::new();
    MANAGER.get_or_init(LiveSessionManager::new)
}

async fn execute_live_tool_call(
    session: &Arc<ComputerSession>,
    name: &str,
    args: &serde_json::Value,
    stats: &Arc<Mutex<LiveRuntimeStats>>,
) -> serde_json::Value {
    {
        let mut s = stats.lock().await;
        s.tool_calls += 1;
    }
    match name {
        "act" => {
            let lines: Vec<String> = args
                .get("lines")
                .and_then(|v| v.as_array())
                .map(|arr| {
                    arr.iter()
                        .filter_map(|v| v.as_str().map(str::to_owned))
                        .take(LIVE_ACT_LINE_LIMIT)
                        .collect()
                })
                .unwrap_or_default();
            if lines.is_empty() {
                return serde_json::json!({ "ok": false, "error": "lines array was empty" });
            }
            let res = session.run_freefall_lines(&lines, false, true).await;
            serde_json::json!({
                "ok": !res.is_error,
                "result": res.text,
            })
        }
        "find" => {
            let query = args.get("target").and_then(|v| v.as_str()).unwrap_or("");
            match session.find_target(query).await {
                Ok((ref_id, resolved)) => serde_json::json!({
                    "found": true,
                    "ref": ref_id,
                    "element_id": resolved.element_id,
                    "x": resolved.x,
                    "y": resolved.y,
                    "via": resolved.via,
                    "label": resolved.label,
                }),
                Err(err) => serde_json::json!({
                    "found": false,
                    "error": err,
                }),
            }
        }
        "draw" => {
            let lines: Vec<String> = args
                .get("lines")
                .and_then(|v| v.as_array())
                .map(|arr| {
                    arr.iter()
                        .filter_map(|v| v.as_str().map(str::to_owned))
                        .collect()
                })
                .unwrap_or_default();
            let res = session.run_freefall_lines(&lines, false, true).await;
            serde_json::json!({ "ok": !res.is_error, "result": res.text })
        }
        "say" => {
            let text = args.get("text").and_then(|v| v.as_str()).unwrap_or("");
            {
                let mut s = stats.lock().await;
                s.last_reply = text.to_owned();
            }
            let line = format!("say {}", serde_json::to_string(text).unwrap_or_default());
            let _ = session.run_freefall_lines(&[line], false, true).await;
            serde_json::json!({ "ok": true })
        }
        "stop" => {
            let reason = args
                .get("reason")
                .and_then(|v| v.as_str())
                .unwrap_or("live stop tool");
            let msg = session.emergency_stop(reason).await;
            serde_json::json!({ "ok": true, "result": msg })
        }
        other => {
            serde_json::json!({ "ok": false, "error": format!("unknown live tool `{other}`") })
        }
    }
}

type TlsWsStream =
    tokio_tungstenite::WebSocketStream<tokio_tungstenite::MaybeTlsStream<tokio::net::TcpStream>>;

async fn run_gemini_live_loop(
    mut ws: TlsWsStream,
    session: Arc<ComputerSession>,
    mut rx: mpsc::UnboundedReceiver<LiveControlMsg>,
    stats: Arc<Mutex<LiveRuntimeStats>>,
) {
    let mut frame_tick = tokio::time::interval(Duration::from_millis(1000));
    let mut last_seq = 0u64;

    while !session.is_stopped() {
        tokio::select! {
            _ = frame_tick.tick() => {
                let snap = match session.observe_for_live(false).await {
                    Ok(snap) => snap,
                    Err(reason) => {
                        stats.lock().await.last_error = Some(reason);
                        break;
                    }
                };
                if snap.seq != last_seq
                    && let Some(b64) = snap.image_base64
                {
                    last_seq = snap.seq;
                    let payload = serde_json::json!({
                        "realtimeInput": {
                            "mediaChunks": [{
                                "mimeType": snap.mime_type,
                                "data": b64,
                            }]
                        }
                    });
                    if ws.send(WsMessage::Text(payload.to_string().into())).await.is_err() {
                        break;
                    }
                    stats.lock().await.frames_sent += 1;
                }
            }
            ctrl = rx.recv() => {
                match ctrl {
                    Some(LiveControlMsg::SendText(text)) => {
                        let payload = serde_json::json!({
                            "clientContent": {
                                "turns": [{
                                    "role": "user",
                                    "parts": [{ "text": text }]
                                }],
                                "turnComplete": true
                            }
                        });
                        if ws.send(WsMessage::Text(payload.to_string().into())).await.is_err() {
                            break;
                        }
                    }
                    None => {
                        let _ = ws.close(None).await;
                        break;
                    }
                }
            }
            incoming = ws.next() => {
                let Some(Ok(msg)) = incoming else {
                    break;
                };
                let text = match msg {
                    WsMessage::Text(t) => t.to_string(),
                    WsMessage::Binary(b) => String::from_utf8_lossy(&b).into_owned(),
                    WsMessage::Close(_) => break,
                    _ => continue,
                };
                let Ok(val) = serde_json::from_str::<serde_json::Value>(&text) else {
                    continue;
                };
                if let Some(err) = val.get("error") {
                    stats.lock().await.last_error = Some(err.to_string());
                }
                if let Some(calls) = val.pointer("/toolCall/functionCalls").and_then(|v| v.as_array()) {
                    let mut responses = Vec::new();
                    for fc in calls {
                        if session.is_stopped() {
                            break;
                        }
                        let id = fc.get("id").and_then(|v| v.as_str()).unwrap_or("");
                        let name = fc.get("name").and_then(|v| v.as_str()).unwrap_or("");
                        let args = fc.get("args").cloned().unwrap_or_else(|| serde_json::json!({}));
                        let response = execute_live_tool_call(&session, name, &args, &stats).await;
                        responses.push(serde_json::json!({
                            "id": id,
                            "name": name,
                            "response": response,
                        }));
                    }
                    let reply = serde_json::json!({
                        "toolResponse": { "functionResponses": responses }
                    });
                    if ws.send(WsMessage::Text(reply.to_string().into())).await.is_err() {
                        break;
                    }
                }
                if let Some(sc) = val.get("serverContent") {
                    if let Some(tx) = sc.pointer("/outputTranscription/text").and_then(|v| v.as_str())
                        && !tx.is_empty()
                    {
                        stats.lock().await.last_reply = tx.to_owned();
                    } else if let Some(parts) = sc.pointer("/modelTurn/parts").and_then(|v| v.as_array()) {
                        for p in parts {
                            if let Some(t) = p.get("text").and_then(|v| v.as_str())
                                && !t.is_empty()
                            {
                                stats.lock().await.last_reply = t.to_owned();
                            }
                        }
                    }
                }
            }
        }
    }

    let mut s = stats.lock().await;
    s.active = false;
    s.websocket_connected = false;
}

async fn run_openai_realtime_loop(
    mut ws: TlsWsStream,
    session: Arc<ComputerSession>,
    mut rx: mpsc::UnboundedReceiver<LiveControlMsg>,
    stats: Arc<Mutex<LiveRuntimeStats>>,
) {
    let mut frame_tick = tokio::time::interval(Duration::from_millis(400));
    let mut last_seq = 0u64;
    let mut last_frame_push = Instant::now() - Duration::from_secs(10);
    let mut burst_until = Instant::now();
    let mut image_ids: VecDeque<String> = VecDeque::new();
    let mut img_counter = 0u64;

    while !session.is_stopped() {
        tokio::select! {
            _ = frame_tick.tick() => {
                let min_gap = if Instant::now() < burst_until {
                    Duration::from_millis(400) // 2.5 fps burst right after an act
                } else {
                    Duration::from_millis(2000) // 0.5 fps idle keepalive
                };
                if last_frame_push.elapsed() < min_gap {
                    continue;
                }
                let snap = match session.observe_for_live(false).await {
                    Ok(snap) => snap,
                    Err(reason) => {
                        stats.lock().await.last_error = Some(reason);
                        break;
                    }
                };
                if snap.seq != last_seq
                    && let Some(b64) = snap.image_base64
                {
                    last_seq = snap.seq;
                    last_frame_push = Instant::now();
                    img_counter += 1;
                    let item_id = format!("img_{img_counter:06}");
                    let create = serde_json::json!({
                        "type": "conversation.item.create",
                        "item": {
                            "id": item_id,
                            "type": "message",
                            "role": "user",
                            "content": [{
                                "type": "input_image",
                                "image_url": format!("data:{};base64,{b64}", snap.mime_type)
                            }]
                        }
                    });
                    if ws.send(WsMessage::Text(create.to_string().into())).await.is_err() {
                        break;
                    }
                    // Prune old image items so context stays lean (`keep_images = 2`).
                    while image_ids.len() >= OPENAI_KEEP_IMAGES {
                        if let Some(old_id) = image_ids.pop_front() {
                            let del = serde_json::json!({
                                "type": "conversation.item.delete",
                                "item_id": old_id
                            });
                            let _ = ws.send(WsMessage::Text(del.to_string().into())).await;
                        }
                    }
                    image_ids.push_back(item_id);
                    stats.lock().await.frames_sent += 1;
                }
            }
            ctrl = rx.recv() => {
                match ctrl {
                    Some(LiveControlMsg::SendText(text)) => {
                        let create = serde_json::json!({
                            "type": "conversation.item.create",
                            "item": {
                                "type": "message",
                                "role": "user",
                                "content": [{ "type": "input_text", "text": text }]
                            }
                        });
                        if ws.send(WsMessage::Text(create.to_string().into())).await.is_err() {
                            break;
                        }
                        let resp = serde_json::json!({ "type": "response.create" });
                        if ws.send(WsMessage::Text(resp.to_string().into())).await.is_err() {
                            break;
                        }
                    }
                    None => {
                        let _ = ws.close(None).await;
                        break;
                    }
                }
            }
            incoming = ws.next() => {
                let Some(Ok(msg)) = incoming else {
                    break;
                };
                let text = match msg {
                    WsMessage::Text(t) => t.to_string(),
                    WsMessage::Close(_) => break,
                    _ => continue,
                };
                let Ok(val) = serde_json::from_str::<serde_json::Value>(&text) else {
                    continue;
                };
                let kind = val.get("type").and_then(|v| v.as_str()).unwrap_or("");
                match kind {
                    "response.output_text.delta" | "response.output_audio_transcript.delta" => {
                        if let Some(delta) = val.get("delta").and_then(|v| v.as_str()) {
                            stats.lock().await.last_reply.push_str(delta);
                        }
                    }
                    "response.output_item.done" => {
                        let Some(item) = val.get("item") else { continue; };
                        if item.get("type").and_then(|v| v.as_str()) != Some("function_call")
                            || item.get("status").and_then(|v| v.as_str()) != Some("completed")
                        {
                            continue;
                        }
                        let call_id = item.get("call_id").and_then(|v| v.as_str()).unwrap_or("");
                        let name = item.get("name").and_then(|v| v.as_str()).unwrap_or("");
                        let args_str = item.get("arguments").and_then(|v| v.as_str()).unwrap_or("{}");
                        let args: serde_json::Value = serde_json::from_str(args_str)
                            .unwrap_or_else(|_| serde_json::json!({}));
                        let result = execute_live_tool_call(&session, name, &args, &stats).await;
                        if name == "act" {
                            burst_until = Instant::now() + Duration::from_secs(2);
                        }
                        let output_msg = serde_json::json!({
                            "type": "conversation.item.create",
                            "item": {
                                "type": "function_call_output",
                                "call_id": call_id,
                                "output": result.to_string()
                            }
                        });
                        if ws.send(WsMessage::Text(output_msg.to_string().into())).await.is_err() {
                            break;
                        }
                        let resp_create = serde_json::json!({ "type": "response.create" });
                        if ws.send(WsMessage::Text(resp_create.to_string().into())).await.is_err() {
                            break;
                        }
                    }
                    "error" => {
                        let err_msg = val
                            .pointer("/error/message")
                            .and_then(|v| v.as_str())
                            .unwrap_or("realtime error");
                        stats.lock().await.last_error = Some(err_msg.to_owned());
                    }
                    _ => {}
                }
            }
        }
    }

    let mut s = stats.lock().await;
    s.active = false;
    s.websocket_connected = false;
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn openrouter_fast_stream_uses_api_slugs() {
        assert_eq!(openrouter_fast_model(None), "google/gemini-3.5-flash-lite");
        for (configured, expected) in [
            ("openrouter/google/custom", "google/custom"),
            ("google/custom", "google/custom"),
            ("openrouter/openrouter/auto", "openrouter/auto"),
            ("openrouter/auto", "openrouter/auto"),
        ] {
            assert_eq!(openrouter_fast_model(Some(configured)), expected);
        }
    }

    #[test]
    fn openrouter_fast_stream_leaves_sampling_to_the_routed_model() {
        for provider in ["openrouter", "openai"] {
            let endpoint = FastStreamEndpoint {
                provider_name: provider.into(),
                api_format: FastStreamApiFormat::OpenAICompatible,
                url: "https://unused.invalid".into(),
                api_key: "unused".into(),
                model: "moonshotai/kimi-k3.2-flash".into(),
                extra_headers: vec![],
            };
            let body = build_fast_stream_request_body(
                &endpoint,
                "system",
                "goal",
                Some("AA=="),
                "image/jpeg",
            );
            assert_eq!(body.get("temperature").is_some(), provider != "openrouter");
            assert_eq!(body["model"], endpoint.model);
            assert_eq!(body["stream"], true);
            assert_eq!(body["messages"][1]["content"][1]["type"], "image_url");
        }
    }

    #[test]
    fn openrouter_404_identifies_model_without_echoing_raw_errors_or_keys() {
        let endpoint = FastStreamEndpoint {
            provider_name: "openrouter".into(),
            api_format: FastStreamApiFormat::OpenAICompatible,
            url: "https://openrouter.ai/api/v1/chat/completions".into(),
            api_key: "test-key".into(),
            model: "google/custom".into(),
            extra_headers: vec![],
        };
        let message = endpoint.openrouter_not_found_message(
            br#"{"error":{"message":"No endpoints match your data policy.","metadata":{"raw":"private"}}}"#,
        );
        assert!(message.contains("HTTP 404 for google/custom"));
        assert!(message.contains("No endpoints match your data policy."));
        assert!(message.contains("fast_stream_model"));
        assert!(!message.contains("private"));
        for body in ["<html>", r#"{"error":{"message":"Bearer test-key"}}"#] {
            let message = endpoint.openrouter_not_found_message(body.as_bytes());
            assert!(!message.contains("<html>") && !message.contains("test-key"));
        }
    }

    #[tokio::test]
    async fn live_owner_rejects_another_agent_and_a_rebound_tab_until_stop() {
        let manager = LiveSessionManager::new();
        let session = ComputerSession::default();
        let owner = Some((3, 2));
        let stats = manager.inner.lock().await.stats.clone();
        manager
            .with_owner(owner, async {
                manager
                    .attach_socket("test".into(), stats.clone(), |_rx, _stats| {
                        std::future::pending()
                    })
                    .await
                    .unwrap();
            })
            .await
            .unwrap();
        assert!(manager.with_owner(owner, async {}).await.is_ok());
        for other in [Some((4, 2)), Some((3, 3)), None] {
            let denied = manager
                .with_owner(other, async { panic!("ran a foreign command") })
                .await;
            assert!(denied.is_err());
        }
        manager.stop(&session, false).await;
        assert!(!manager.is_websocket_active().await);
        assert!(manager.with_owner(Some((4, 2)), async {}).await.is_ok());
        assert!(
            manager
                .attach_socket("stale".into(), stats, |_, _| async {})
                .await
                .is_err()
        );
    }

    #[tokio::test]
    async fn live_stop_interrupts_startup_and_busy_actions_do_not_queue() {
        let manager = LiveSessionManager::new();
        let session = ComputerSession::default();
        let owner = Some((3, 2));
        let starting = manager.with_owner(owner, std::future::pending::<()>());
        tokio::pin!(starting);
        assert!(futures_util::poll!(&mut starting).is_pending());
        assert!(manager.with_owner(owner, async {}).await.is_err());
        let (started, _) = tokio::time::timeout(Duration::from_secs(2), async {
            tokio::join!(starting, manager.stop(&session, false))
        })
        .await
        .unwrap();
        assert!(started.is_err());
        assert!(manager.with_owner(None, async {}).await.is_ok());
    }

    #[test]
    fn streaming_line_splitter_emits_mid_stream_and_strips_fences() {
        let mut s = StreamingLineSplitter::default();
        assert!(s.push("```text\nclick @\"Sea").is_empty());
        let batch1 = s.push("rch\"\ntype \"hello\"\npress re");
        assert_eq!(batch1, vec!["click @\"Search\"", "type \"hello\""]);
        let batch2 = s.push("turn\n```\n");
        assert_eq!(batch2, vec!["press return"]);
        assert_eq!(s.finish(), None);
    }

    #[test]
    fn stream_never_commits_corrupt_text_or_an_interrupted_command() {
        use FastStreamApiFormat::*;
        let line = "data: {\"choices\":[{\"delta\":{\"content\":\"type 你好\"}}]}\r\n";
        let split = line.find('好').unwrap() + 1;
        let mut buf = line.as_bytes()[..split].to_vec();
        assert_eq!(take_sse_line(&mut buf).unwrap(), None);
        buf.extend_from_slice(&line.as_bytes()[split..]);
        let complete = take_sse_line(&mut buf).unwrap().unwrap();
        assert_eq!(
            decode_stream_data(&complete[5..], OpenAICompatible).unwrap(),
            (Some("type 你好".to_owned()), false)
        );
        assert!(take_sse_line(&mut vec![0xff, b'\n']).is_err());
        assert!(decode_stream_data("{", OpenAICompatible).is_err());
        assert!(
            decode_stream_data(
                r#"{"choices":[{"finish_reason":"length"}]}"#,
                OpenAICompatible
            )
            .is_err()
        );
        assert!(
            decode_stream_data(
                r#"{"delta":{"stop_reason":"max_tokens"}}"#,
                AnthropicMessages
            )
            .is_err()
        );
        assert_eq!(
            decode_stream_data("[DONE]", OpenAICompatible).unwrap(),
            (None, true)
        );
        assert_eq!(
            decode_stream_data(r#"{"type":"message_stop"}"#, AnthropicMessages).unwrap(),
            (None, true)
        );
    }

    #[test]
    fn extract_sse_delta_parses_openai_and_anthropic_formats() {
        let oa = r#"{"choices":[{"delta":{"content":"click #4\n"}}]}"#;
        assert_eq!(
            extract_sse_delta(oa, FastStreamApiFormat::OpenAICompatible).as_deref(),
            Some("click #4\n")
        );
        assert_eq!(
            extract_sse_delta("[DONE]", FastStreamApiFormat::OpenAICompatible),
            None
        );

        let anth = r#"{"type":"content_block_delta","delta":{"type":"text_delta","text":"press enter\n"}}"#;
        assert_eq!(
            extract_sse_delta(anth, FastStreamApiFormat::AnthropicMessages).as_deref(),
            Some("press enter\n")
        );
    }

    #[test]
    fn live_loop_guard_catches_repeats_and_all_refused_turns() {
        let mut g = LiveLoopGuard::default();
        assert!(g.record_action("click #4").is_none());
        assert!(g.record_action("click #4").is_none());
        assert!(g.record_action("click #4").is_some());

        // `wait` never trips repeat guard.
        assert!(g.record_action("wait 300").is_none());
        assert!(g.record_action("wait 300").is_none());
        assert!(g.record_action("wait 300").is_none());

        assert!(g.record_turn_outcome(0, 2).is_none());
        assert!(g.record_turn_outcome(0, 1).is_none());
        assert!(g.record_turn_outcome(0, 1).is_some());
    }

    #[test]
    fn gemini_and_openai_protocol_payloads_include_tools_and_barge_in() {
        let ws =
            build_gemini_live_ws_url("https://generativelanguage.googleapis.com/v1beta", "k123");
        assert!(ws.starts_with("wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=k123"));

        let g = build_gemini_setup_payload("gemini-4-live", "SYSTEM", true);
        assert_eq!(g["setup"]["model"], "models/gemini-4-live");
        assert_eq!(
            g["setup"]["realtimeInputConfig"]["activityHandling"],
            "START_OF_ACTIVITY_INTERRUPTS"
        );
        assert_eq!(
            g["setup"]["tools"][0]["functionDeclarations"]
                .as_array()
                .unwrap()
                .len(),
            5
        );

        let o = build_openai_session_update("SYSTEM", true);
        assert_eq!(o["type"], "session.update");
        assert_eq!(
            o["session"]["audio"]["input"]["turn_detection"]["interrupt_response"],
            true
        );
        assert_eq!(o["session"]["tools"].as_array().unwrap().len(), 5);
    }
}
