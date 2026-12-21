//! Shared pieces of the end-to-end tests: a fake Agent Observability stack (the generation, step,
//! score, rating and hook APIs, and OTLP/HTTP JSON traces and metrics) and a fake OpenAI-compatible
//! model, both plain HTTP/1.1 on 127.0.0.1, plus the settings file, process environment and model
//! turn each test starts from. Everything stays on this machine.

#![allow(dead_code)]

use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use serde_json::{Map, Value, json};
use xai_grok_sampler::observe::{self, ToolRun, ToolRunOutcome, TurnEnd, TurnStart};
use xai_grok_sampler::{RequestId, RetryPolicy, SamplerActor, SamplerConfig};
use xai_grok_sampling_types::{ConversationItem, ConversationRequest};

pub const TENANT: &str = "123456";
/// Shaped like a Grafana Cloud token, so the SDK's redactor recognises it.
pub const TOKEN: &str = "glc_eyJvIjoiMTIzNDU2IiwibiI6ImNyb2stdGVzdCJ9AAAA";
/// `Basic base64(TENANT:TOKEN)`, as `setup.sh` writes `OTEL_EXPORTER_OTLP_HEADERS`.
pub const BASIC_AUTH: &str =
    "Basic MTIzNDU2OmdsY19leUp2SWpvaU1USXpORFUySWl3aWJpSTZJbU55YjJzdGRHVnpkQ0o5QUFBQQ==";
/// The bundle crok embeds and writes out for Node to run.
pub const BUNDLE: &str = include_str!("../../bridge/dist/agento11y-bridge.mjs");

/// One request a fake server was sent.
#[derive(Clone, Debug)]
pub struct Received {
    pub method: String,
    pub path: String,
    /// Names lowercased.
    pub headers: Vec<(String, String)>,
    /// The JSON body (gunzipped); `Null` when it was empty or not JSON.
    pub body: Value,
}

impl Received {
    pub fn header(&self, name: &str) -> Option<&str> {
        self.headers
            .iter()
            .find(|(key, _)| key == name)
            .map(|(_, value)| value.as_str())
    }
}

/// What a fake server answers: status, content type and body.
pub type Answer = Arc<dyn Fn(&Received) -> (u16, &'static str, String) + Send + Sync>;

/// A keep-alive HTTP/1.1 server on 127.0.0.1 that records every request and answers with `answer`.
/// Its threads live until the test process exits.
pub struct FakeServer {
    pub url: String,
    received: Arc<Mutex<Vec<Received>>>,
}

impl FakeServer {
    pub fn start(answer: Answer) -> Self {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}", listener.local_addr().unwrap());
        let received = Arc::new(Mutex::new(Vec::new()));
        let seen = Arc::clone(&received);
        std::thread::spawn(move || {
            for stream in listener.incoming().flatten() {
                let seen = Arc::clone(&seen);
                let answer = Arc::clone(&answer);
                std::thread::spawn(move || serve(stream, &seen, &answer));
            }
        });
        Self { url, received }
    }

    /// A stand-in for Agent Observability that accepts everything, as the real APIs answer.
    pub fn stack() -> Self {
        Self::start(Arc::new(|request: &Received| {
            (
                200,
                "application/json",
                stack_answer(&request.path, &request.body).to_string(),
            )
        }))
    }

    /// A model that streams `text` as an OpenAI-compatible chat completion to every request.
    pub fn model(text: &str) -> Self {
        let sse = chat_sse(text);
        Self::start(Arc::new(move |_: &Received| {
            (200, "text/event-stream", sse.clone())
        }))
    }

    pub fn received(&self) -> Vec<Received> {
        self.received
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
            .clone()
    }

    pub fn requests(&self, path_suffix: &str) -> Vec<Received> {
        self.received()
            .into_iter()
            .filter(|request| request.path.ends_with(path_suffix))
            .collect()
    }

    /// Every generation exported to the stack.
    pub fn generations(&self) -> Vec<Value> {
        self.requests("/generations:export")
            .iter()
            .flat_map(|request| {
                request.body["generations"]
                    .as_array()
                    .cloned()
                    .unwrap_or_default()
            })
            .collect()
    }

    pub fn generations_for(&self, conversation_id: &str) -> Vec<Value> {
        self.generations()
            .into_iter()
            .filter(|generation| generation["conversation_id"] == conversation_id)
            .collect()
    }

    pub fn spans(&self) -> Vec<Span> {
        self.requests("/v1/traces")
            .iter()
            .flat_map(|request| otlp_spans(&request.body))
            .collect()
    }

    pub fn metrics(&self) -> Vec<Metric> {
        self.requests("/v1/metrics")
            .iter()
            .flat_map(|request| otlp_metrics(&request.body))
            .collect()
    }
}

/// The replies of the real APIs (and `devtools/fake_stack.py`), so the SDK accepts every one.
fn stack_answer(path: &str, body: &Value) -> Value {
    let ids = |list: &str, id: &str| -> Vec<Value> {
        body[list]
            .as_array()
            .map(|items| items.iter().map(|item| item[id].clone()).collect())
            .unwrap_or_default()
    };
    if path.ends_with("/generations:export") {
        let results: Vec<Value> = ids("generations", "id")
            .into_iter()
            .map(|id| json!({"generationId": id, "accepted": true}))
            .collect();
        return json!({ "results": results });
    }
    if path.ends_with("/workflow-steps:export") {
        let results: Vec<Value> = ids("workflow_steps", "id")
            .into_iter()
            .map(|id| json!({"stepId": id, "accepted": true}))
            .collect();
        return json!({ "results": results });
    }
    if path.ends_with("/scores:export") {
        let results: Vec<Value> = ids("scores", "score_id")
            .into_iter()
            .map(|id| json!({"score_id": id, "status": "accepted"}))
            .collect();
        return json!({ "results": results });
    }
    if path.ends_with("/hooks:evaluate") {
        return json!({"action": "allow", "evaluations": []});
    }
    json!({})
}

fn serve(stream: TcpStream, seen: &Mutex<Vec<Received>>, answer: &Answer) {
    let Ok(mut writer) = stream.try_clone() else {
        return;
    };
    let mut reader = BufReader::new(stream);
    loop {
        let mut request_line = String::new();
        if reader.read_line(&mut request_line).unwrap_or(0) == 0 {
            return;
        }
        let mut parts = request_line.split_whitespace();
        let method = parts.next().unwrap_or_default().to_owned();
        let path = parts.next().unwrap_or_default().to_owned();
        let mut headers = Vec::new();
        loop {
            let mut line = String::new();
            if reader.read_line(&mut line).unwrap_or(0) == 0 {
                return;
            }
            let line = line.trim_end();
            if line.is_empty() {
                break;
            }
            if let Some((name, value)) = line.split_once(':') {
                headers.push((name.trim().to_ascii_lowercase(), value.trim().to_owned()));
            }
        }
        let header = |name: &str| {
            headers
                .iter()
                .find(|(key, _)| key == name)
                .map(|(_, value)| value.clone())
        };
        let mut body = Vec::new();
        if header("transfer-encoding").is_some_and(|value| value.contains("chunked")) {
            loop {
                let mut size = String::new();
                if reader.read_line(&mut size).unwrap_or(0) == 0 {
                    return;
                }
                let size = usize::from_str_radix(size.trim().split(';').next().unwrap_or("0"), 16)
                    .unwrap_or(0);
                let mut chunk = vec![0; size + 2];
                if reader.read_exact(&mut chunk).is_err() {
                    return;
                }
                if size == 0 {
                    break;
                }
                body.extend_from_slice(&chunk[..size]);
            }
        } else if let Some(length) = header("content-length").and_then(|v| v.parse().ok()) {
            body = vec![0; length];
            if reader.read_exact(&mut body).is_err() {
                return;
            }
        }
        if header("content-encoding").as_deref() == Some("gzip") {
            let mut plain = Vec::new();
            if flate2::read::GzDecoder::new(body.as_slice())
                .read_to_end(&mut plain)
                .is_ok()
            {
                body = plain;
            }
        }
        let close = header("connection").is_some_and(|value| value.eq_ignore_ascii_case("close"));
        let request = Received {
            method,
            path,
            body: serde_json::from_slice(&body).unwrap_or(Value::Null),
            headers,
        };
        let (status, content_type, reply) = answer(&request);
        seen.lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
            .push(request);
        let head = format!(
            "HTTP/1.1 {status} {}\r\ncontent-type: {content_type}\r\ncontent-length: {}\r\n\r\n",
            if status == 200 { "OK" } else { "Error" },
            reply.len()
        );
        if writer.write_all(head.as_bytes()).is_err()
            || writer.write_all(reply.as_bytes()).is_err()
            || writer.flush().is_err()
        {
            return;
        }
        if close {
            return;
        }
    }
}

/// One span from an OTLP/HTTP JSON export.
#[derive(Clone, Debug)]
pub struct Span {
    pub name: String,
    pub trace_id: String,
    pub span_id: String,
    pub parent_span_id: Option<String>,
    pub attributes: Map<String, Value>,
    pub resource: Map<String, Value>,
}

/// One metric from an OTLP/HTTP JSON export, with each data point's attributes.
#[derive(Clone, Debug)]
pub struct Metric {
    pub name: String,
    pub resource: Map<String, Value>,
    pub points: Vec<Map<String, Value>>,
}

/// An OTLP/JSON `AnyValue` as a plain value (64-bit integers come as strings).
fn any_value(value: &Value) -> Value {
    if let Some(text) = value.get("stringValue") {
        return text.clone();
    }
    if let Some(flag) = value.get("boolValue") {
        return flag.clone();
    }
    if let Some(int) = value.get("intValue") {
        return int
            .as_str()
            .and_then(|text| text.parse::<i64>().ok())
            .map_or_else(|| int.clone(), Value::from);
    }
    if let Some(double) = value.get("doubleValue") {
        return double.clone();
    }
    if let Some(array) = value.get("arrayValue") {
        return Value::Array(
            array["values"]
                .as_array()
                .map(|values| values.iter().map(any_value).collect())
                .unwrap_or_default(),
        );
    }
    value.clone()
}

fn attributes(list: &Value) -> Map<String, Value> {
    list.as_array()
        .map(|list| {
            list.iter()
                .filter_map(|attribute| {
                    Some((
                        attribute["key"].as_str()?.to_owned(),
                        any_value(&attribute["value"]),
                    ))
                })
                .collect()
        })
        .unwrap_or_default()
}

fn each<'a>(value: &'a Value, key: &str) -> impl Iterator<Item = &'a Value> {
    value[key].as_array().into_iter().flatten()
}

fn otlp_spans(body: &Value) -> Vec<Span> {
    let mut spans = Vec::new();
    for resource_spans in each(body, "resourceSpans") {
        let resource = attributes(&resource_spans["resource"]["attributes"]);
        for scope_spans in each(resource_spans, "scopeSpans") {
            for span in each(scope_spans, "spans") {
                spans.push(Span {
                    name: span["name"].as_str().unwrap_or_default().to_owned(),
                    trace_id: span["traceId"].as_str().unwrap_or_default().to_owned(),
                    span_id: span["spanId"].as_str().unwrap_or_default().to_owned(),
                    parent_span_id: span["parentSpanId"]
                        .as_str()
                        .filter(|id| !id.is_empty())
                        .map(str::to_owned),
                    attributes: attributes(&span["attributes"]),
                    resource: resource.clone(),
                });
            }
        }
    }
    spans
}

fn otlp_metrics(body: &Value) -> Vec<Metric> {
    let mut metrics = Vec::new();
    for resource_metrics in each(body, "resourceMetrics") {
        let resource = attributes(&resource_metrics["resource"]["attributes"]);
        for scope_metrics in each(resource_metrics, "scopeMetrics") {
            for metric in each(scope_metrics, "metrics") {
                let data = ["sum", "histogram", "gauge", "exponentialHistogram"]
                    .iter()
                    .find_map(|kind| metric.get(*kind))
                    .cloned()
                    .unwrap_or(Value::Null);
                metrics.push(Metric {
                    name: metric["name"].as_str().unwrap_or_default().to_owned(),
                    resource: resource.clone(),
                    points: each(&data, "dataPoints")
                        .map(|point| attributes(&point["attributes"]))
                        .collect(),
                });
            }
        }
    }
    metrics
}

/// An OpenAI-compatible streamed reply: the text, then a usage-only chunk and `[DONE]`.
pub fn chat_sse(text: &str) -> String {
    let chunk = |choices: Value, usage: Option<Value>| {
        let mut chunk = json!({
            "id": "chatcmpl-e2e",
            "object": "chat.completion.chunk",
            "created": 1,
            "model": "fake-model-2026",
            "choices": choices,
        });
        if let Some(usage) = usage {
            chunk["usage"] = usage;
        }
        chunk.to_string()
    };
    [
        chunk(
            json!([{
                "index": 0,
                "delta": { "role": "assistant", "content": text },
                "finish_reason": "stop"
            }]),
            None,
        ),
        chunk(
            json!([]),
            Some(json!({"prompt_tokens": 42, "completion_tokens": 7, "total_tokens": 49})),
        ),
        "[DONE]".to_owned(),
    ]
    .iter()
    .map(|line| format!("data: {line}\n\n"))
    .collect()
}

/// Polls `done` until it holds, failing with `what` and `context()` after `timeout`.
pub fn wait_until(
    what: &str,
    timeout: Duration,
    mut done: impl FnMut() -> bool,
    context: impl Fn() -> String,
) {
    let deadline = Instant::now() + timeout;
    while !done() {
        assert!(
            Instant::now() < deadline,
            "timed out waiting for {what}\n{}",
            context()
        );
        std::thread::sleep(Duration::from_millis(50));
    }
}

/// A usable Node (20 or newer) on `PATH`, as crok would find it; the end-to-end tests that need the
/// real bridge are skipped without one rather than letting crok download Node.
pub fn node_on_path() -> Option<PathBuf> {
    let path = std::env::var_os("PATH")?;
    std::env::split_paths(&path)
        .map(|dir| dir.join(if cfg!(windows) { "node.exe" } else { "node" }))
        .find(|node| {
            std::process::Command::new(node)
                .arg("--version")
                .env_remove("NODE_OPTIONS")
                .output()
                .ok()
                .and_then(|out| String::from_utf8(out.stdout).ok())
                .and_then(|version| {
                    version
                        .trim()
                        .strip_prefix('v')?
                        .split('.')
                        .next()?
                        .parse::<u32>()
                        .ok()
                })
                .is_some_and(|major| major >= 20)
        })
}

/// Sets up this test process before anything reads its environment: crok's home is `home`, nothing
/// is proxied (every server is on 127.0.0.1), and nothing from the machine running the tests turns
/// recording off or tags it as an experiment run.
///
/// # Safety
/// Only from the single test of an end-to-end binary, before it starts a thread or a runtime.
pub unsafe fn isolate_process(home: &Path) {
    // SAFETY: the caller guarantees no other thread reads or writes the environment yet.
    unsafe {
        std::env::set_var("GROK_HOME", home);
        for name in [
            "HTTP_PROXY",
            "HTTPS_PROXY",
            "ALL_PROXY",
            "http_proxy",
            "https_proxy",
            "all_proxy",
            "GROK_AGENT_OBSERVABILITY",
            "CROK_EVAL_RUN",
            "CROK_EVAL_TRIAL",
            "CROK_AGENTO11Y_NODE",
        ] {
            std::env::remove_var(name);
        }
        for (name, _) in std::env::vars_os() {
            if name.to_str().is_some_and(|name| {
                name.starts_with("AGENTO11Y_")
                    || name.starts_with("OTEL_")
                    || name.starts_with("CROK_AGENTO11Y_")
            }) {
                std::env::remove_var(name);
            }
        }
    }
}

/// The settings for a stack at `url`, in the `agento11y.env` format `setup.sh` writes.
pub fn stack_settings(url: &str, extra: &[(&str, &str)]) -> String {
    let mut text = format!(
        "# written by the end-to-end test\n\
         AGENTO11Y_ENDPOINT={url}\n\
         AGENTO11Y_AUTH_TENANT_ID={TENANT}\n\
         AGENTO11Y_AUTH_TOKEN={TOKEN}\n\
         OTEL_EXPORTER_OTLP_ENDPOINT={url}\n\
         OTEL_EXPORTER_OTLP_HEADERS=Authorization={BASIC_AUTH}\n"
    );
    for (key, value) in extra {
        text.push_str(&format!("{key}={value}\n"));
    }
    text
}

/// Writes `home/agento11y.env` with mode 0600, as `setup.sh` does.
pub fn write_settings(home: &Path, text: &str) {
    let path = home.join("agento11y.env");
    std::fs::write(&path, text).unwrap();
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o600)).unwrap();
    }
}

pub fn log(home: &Path) -> String {
    std::fs::read_to_string(home.join("logs").join("agento11y.log")).unwrap_or_default()
}

/// How many bridges crok started, and how many of them have stopped, by the bridge log.
pub fn bridges(home: &Path) -> (usize, usize) {
    let log = log(home);
    (
        log.matches("starts the bridge with").count(),
        log.matches("INFO stopped").count(),
    )
}

/// Waits until every bridge crok started has flushed and exited (they close after the idle time
/// the settings give), so the stack has everything they were sent.
pub fn wait_for_bridges_to_stop(home: &Path, timeout: Duration) {
    wait_until(
        "every bridge to stop",
        timeout,
        || {
            let (started, stopped) = bridges(home);
            stopped == started
        },
        || log(home),
    );
}

/// A sampler config for the fake model at `base_url` (the server root).
pub fn sampler_config(base_url: &str) -> SamplerConfig {
    SamplerConfig {
        api_key: Some("fake-key".into()),
        base_url: format!("{base_url}/v1"),
        model: "fake-model".into(),
        max_completion_tokens: Some(1024),
        context_window: 128_000,
        max_retries: Some(1),
        idle_timeout_secs: Some(10),
        ..Default::default()
    }
}

/// What a turn of the agent left behind.
pub struct TurnOutcome {
    /// The model's reply, or why there is none.
    pub reply: Result<String, String>,
    /// The turn's trace and span ids; `None` when no sink was recording.
    pub span: Option<(String, String)>,
}

/// One agent turn the way a session runs it: the turn opens, the sampler actor makes the model call
/// against `model_url`, a tool runs, and the turn ends. Gives up after 30 seconds.
pub async fn run_turn(model_url: &str, session_id: &str) -> TurnOutcome {
    observe::register_session(session_id, None, None);
    let turn = observe::begin_turn(TurnStart {
        session_id,
        turn_index: Some(0),
        model: Some("fake-model"),
        permission_mode: Some("default"),
    });
    let span = turn
        .as_ref()
        .map(|turn| (turn.span().trace_id.clone(), turn.span().span_id.clone()));
    let (event_tx, _event_rx) = tokio::sync::mpsc::unbounded_channel();
    let handle = SamplerActor::spawn(sampler_config(model_url), RetryPolicy::default(), event_tx);
    let request = ConversationRequest {
        items: vec![
            ConversationItem::system("You are crok."),
            ConversationItem::user("Open main.rs"),
        ],
        x_grok_session_id: Some(session_id.to_owned()),
        x_grok_conv_id: Some(session_id.to_owned()),
        x_grok_req_id: Some(format!("prompt-{session_id}")),
        ..Default::default()
    };
    let reply = match tokio::time::timeout(
        Duration::from_secs(30),
        handle.submit_and_collect(RequestId::from(format!("{session_id}-1")), request),
    )
    .await
    {
        Err(_) => Err("the model call did not finish in 30s".to_owned()),
        Ok(Err(err)) => Err(err.to_string()),
        Ok(Ok((response, _metrics))) => response
            .assistant()
            .map(|assistant| assistant.content.to_string())
            .ok_or_else(|| "no assistant reply".to_owned()),
    };
    let now = std::time::SystemTime::now();
    observe::record_tool(ToolRun {
        session_id,
        tool_name: "read_file",
        tool_call_id: "call_e2e",
        started_at: now,
        completed_at: now,
        outcome: ToolRunOutcome::Success,
        kind: "read_only",
        exit_code: None,
        result_bytes: Some(12),
        backgrounded: false,
        error: None,
        model: Some("fake-model"),
    });
    if let Some(turn) = turn {
        turn.end(TurnEnd::Completed, None);
    }
    TurnOutcome { reply, span }
}

/// [`run_turn`] on a runtime of its own, from a plain test thread.
pub fn turn(model_url: &str, session_id: &str) -> TurnOutcome {
    tokio::runtime::Builder::new_multi_thread()
        .worker_threads(2)
        .enable_all()
        .build()
        .unwrap()
        .block_on(run_turn(model_url, session_id))
}
