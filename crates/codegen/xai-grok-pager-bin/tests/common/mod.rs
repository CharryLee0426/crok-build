//! Shared fixtures for the end-to-end suites that drive the real `crok` binary.
//!
//! Everything here is std-only (plus the binary's own `serde_json`/`libc` dependencies, and on Windows
//! the `windows` crate the binary already builds with), so building these suites adds no crates and no
//! feature changes to the binary's dependency graph. The suites run on macOS, Linux and Windows.
//!
//! - [`Sandbox`]: a throwaway `HOME`, `CROK_HOME`, temp dir and project per test, a child
//!   environment built from scratch with every update/telemetry/observability switch off, and an
//!   outbound proxy ([`MockHttp::deny_proxy`]) that refuses and records any request that would leave
//!   loopback.
//! - [`MockHttp`]: a tiny HTTP/1.1 server on `127.0.0.1:0` with a per-request handler and a request log.
//! - [`MockModel`]: an OpenAI-compatible chat-completions model on top of [`MockHttp`], scripted per
//!   request ([`ChatRequest`] -> [`ModelTurn`]).
//! - [`run`] / [`Running`]: child processes in their own process group (a job object on Windows) with
//!   hard deadlines; the whole group is killed on timeout and on drop, so no test can hang or leak a crok.
#![allow(
    dead_code,
    reason = "each suite uses a different part of the shared fixtures"
)]
#![allow(
    clippy::disallowed_methods,
    reason = "e2e fixtures spawn the crok binary; every child is waited on or killed with its process group"
)]

use std::collections::BTreeMap;
use std::ffi::{OsStr, OsString};
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{Shutdown, SocketAddr, TcpListener, TcpStream};
#[cfg(unix)]
use std::os::unix::process::CommandExt as _;
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::mpsc::{Receiver, RecvTimeoutError, channel};
use std::sync::{Arc, Mutex};
use std::thread::JoinHandle;
use std::time::{Duration, Instant};

use serde_json::{Value, json};

/// The crok binary under test, built by cargo for this package.
pub fn crok_bin() -> PathBuf {
    PathBuf::from(env!("CARGO_BIN_EXE_xai-grok-pager"))
}

/// The release number the build stamps into the binary (`VERSION` at the repository root).
pub fn release_version() -> String {
    let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../VERSION");
    std::fs::read_to_string(&path)
        .unwrap_or_else(|e| panic!("read {}: {e}", path.display()))
        .trim()
        .to_owned()
}

/// Budget for one crok invocation that should finish on its own.
pub const RUN_TIMEOUT: Duration = Duration::from_secs(90);

/// The model id the mock serves and the config names.
pub const MOCK_MODEL_ID: &str = "smoke-model";
/// The catalog key `config.toml` gives the mock model.
pub const MOCK_MODEL_KEY: &str = "mock";

/// Whether crok will find a Node 20 or newer on `PATH`, so that it downloads none.
pub fn node_on_path() -> bool {
    Command::new("node")
        .arg("--version")
        .output()
        .ok()
        .and_then(|out| String::from_utf8(out.stdout).ok())
        .and_then(|version| {
            let major = version.trim().strip_prefix('v')?.split('.').next()?;
            major.parse::<u32>().ok()
        })
        .is_some_and(|major| major >= 20)
}

// ── temp dirs ─────────────────────────────────────────────────────────────────

/// A directory removed on drop (kept when `CROK_E2E_KEEP` is set, for debugging).
///
/// It lives under cargo's per-target temp dir rather than the system temp dir: crok leaves sessions
/// whose project is under the system temp dir out of its session lists, and unix socket paths must
/// stay short.
pub struct TempDir(PathBuf);

impl TempDir {
    pub fn new() -> Self {
        static NEXT: AtomicUsize = AtomicUsize::new(0);
        let base = PathBuf::from(env!("CARGO_TARGET_TMPDIR"));
        let nanos = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.subsec_nanos())
            .unwrap_or(0);
        let path = base.join(format!(
            "ce{}-{}-{nanos:x}",
            std::process::id(),
            NEXT.fetch_add(1, Ordering::Relaxed)
        ));
        std::fs::create_dir_all(&path).unwrap_or_else(|e| panic!("mkdir {}: {e}", path.display()));
        // One canonical spelling, so paths compare equal to what crok reports.
        let path = dunce::canonicalize(&path).unwrap_or(path);
        Self(path)
    }

    pub fn path(&self) -> &Path {
        &self.0
    }
}

impl Drop for TempDir {
    fn drop(&mut self) {
        if std::env::var_os("CROK_E2E_KEEP").is_none() {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }
}

// ── HTTP mock ─────────────────────────────────────────────────────────────────

/// One request the mock received.
#[derive(Clone, Debug)]
pub struct HttpRequest {
    pub method: String,
    /// The request target: a path (with query) for origin requests, `host:port` for `CONNECT`, an
    /// absolute URL for plain-HTTP proxy requests.
    pub target: String,
    /// Header names are lower-cased.
    pub headers: Vec<(String, String)>,
    pub body: Vec<u8>,
}

impl HttpRequest {
    pub fn header(&self, name: &str) -> Option<&str> {
        let name = name.to_ascii_lowercase();
        self.headers
            .iter()
            .find(|(key, _)| *key == name)
            .map(|(_, value)| value.as_str())
    }

    /// The path without its query string.
    pub fn path(&self) -> &str {
        self.target.split('?').next().unwrap_or(&self.target)
    }

    pub fn json(&self) -> Option<Value> {
        serde_json::from_slice(&self.body).ok()
    }

    /// The host this request was for, when it came in as a proxy request.
    pub fn proxied_host(&self) -> String {
        if self.method == "CONNECT" {
            return self.target.clone();
        }
        self.target
            .split("://")
            .nth(1)
            .and_then(|rest| rest.split('/').next())
            .unwrap_or(&self.target)
            .to_owned()
    }
}

/// What the mock answers with.
pub enum HttpReply {
    Json {
        status: u16,
        body: Value,
    },
    Text {
        status: u16,
        content_type: &'static str,
        body: String,
    },
    Redirect {
        status: u16,
        location: String,
    },
    /// A `text/event-stream` body: each item is written as is, `delay` apart, then the connection closes.
    Sse {
        events: Vec<String>,
        delay: Duration,
    },
    /// Written verbatim, then the connection closes.
    Raw(Vec<u8>),
    /// Close the connection without answering.
    Hangup,
}

impl HttpReply {
    pub fn json(body: Value) -> Self {
        Self::Json { status: 200, body }
    }

    pub fn status(status: u16, body: Value) -> Self {
        Self::Json { status, body }
    }

    pub fn not_found() -> Self {
        Self::status(
            404,
            json!({"error": {"message": "not served by the e2e mock"}}),
        )
    }
}

type Handler = dyn Fn(&HttpRequest) -> HttpReply + Send + Sync;

/// An HTTP/1.1 server on `127.0.0.1:0`; every request is logged, then answered by the handler on a
/// thread of its own. One request per connection (`Connection: close`). Stops on drop.
pub struct MockHttp {
    addr: SocketAddr,
    log: Arc<Mutex<Vec<HttpRequest>>>,
    stop: Arc<AtomicBool>,
    accept: Option<JoinHandle<()>>,
}

impl MockHttp {
    pub fn start(handler: impl Fn(&HttpRequest) -> HttpReply + Send + Sync + 'static) -> Self {
        let listener = TcpListener::bind("127.0.0.1:0").expect("bind mock http");
        let addr = listener.local_addr().expect("mock http addr");
        let log = Arc::new(Mutex::new(Vec::new()));
        let stop = Arc::new(AtomicBool::new(false));
        let handler: Arc<Handler> = Arc::new(handler);
        let accept = {
            let log = Arc::clone(&log);
            let stop = Arc::clone(&stop);
            std::thread::Builder::new()
                .name("e2e-mock-http".into())
                .spawn(move || {
                    for stream in listener.incoming() {
                        if stop.load(Ordering::SeqCst) {
                            break;
                        }
                        let Ok(stream) = stream else { continue };
                        let log = Arc::clone(&log);
                        let handler = Arc::clone(&handler);
                        let _ = std::thread::Builder::new()
                            .name("e2e-mock-conn".into())
                            .spawn(move || serve_connection(stream, &log, handler.as_ref()));
                    }
                })
                .expect("spawn mock http accept thread")
        };
        Self {
            addr,
            log,
            stop,
            accept: Some(accept),
        }
    }

    /// A proxy that refuses every request with 403 and records where it was going. Pointed to by
    /// `HTTP(S)_PROXY` in every [`Sandbox`], so anything crok sends past loopback is caught here.
    pub fn deny_proxy() -> Self {
        Self::start(|_| HttpReply::Text {
            status: 403,
            content_type: "text/plain",
            body: "blocked by the crok e2e proxy: tests stay offline".into(),
        })
    }

    /// `http://127.0.0.1:<port>`
    pub fn url(&self) -> String {
        format!("http://{}", self.addr)
    }

    pub fn port(&self) -> u16 {
        self.addr.port()
    }

    pub fn requests(&self) -> Vec<HttpRequest> {
        self.log.lock().expect("mock log").clone()
    }

    /// Requests whose path is `path` (query ignored).
    pub fn requests_to(&self, path: &str) -> Vec<HttpRequest> {
        self.requests()
            .into_iter()
            .filter(|r| r.path() == path)
            .collect()
    }

    /// Hosts a proxy saw, in arrival order (for [`MockHttp::deny_proxy`]).
    pub fn proxied_hosts(&self) -> Vec<String> {
        self.requests()
            .iter()
            .map(HttpRequest::proxied_host)
            .collect()
    }
}

impl Drop for MockHttp {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::SeqCst);
        // Wake the blocking accept so the thread sees the flag.
        let _ = TcpStream::connect_timeout(&self.addr, Duration::from_secs(1));
        if let Some(accept) = self.accept.take() {
            let _ = accept.join();
        }
    }
}

fn serve_connection(mut stream: TcpStream, log: &Mutex<Vec<HttpRequest>>, handler: &Handler) {
    let _ = stream.set_read_timeout(Some(Duration::from_secs(10)));
    let Some(request) = read_request(&mut stream) else {
        return;
    };
    log.lock().expect("mock log").push(request.clone());
    let reply = handler(&request);
    let _ = write_reply(&mut stream, reply);
    let _ = stream.flush();
    let _ = stream.shutdown(Shutdown::Both);
}

fn read_request(stream: &mut TcpStream) -> Option<HttpRequest> {
    let mut buf = Vec::new();
    let mut chunk = [0u8; 8192];
    let head_end = loop {
        if let Some(pos) = find(&buf, b"\r\n\r\n") {
            break pos;
        }
        let n = stream.read(&mut chunk).ok()?;
        if n == 0 {
            return None;
        }
        buf.extend_from_slice(&chunk[..n]);
        if buf.len() > 1 << 20 {
            return None;
        }
    };
    let head = String::from_utf8_lossy(&buf[..head_end]).into_owned();
    let mut lines = head.split("\r\n");
    let mut first = lines.next()?.split_whitespace();
    let method = first.next()?.to_owned();
    let target = first.next()?.to_owned();
    let headers: Vec<(String, String)> = lines
        .filter_map(|line| line.split_once(':'))
        .map(|(k, v)| (k.trim().to_ascii_lowercase(), v.trim().to_owned()))
        .collect();
    let header = |name: &str| {
        headers
            .iter()
            .find(|(k, _)| k == name)
            .map(|(_, v)| v.clone())
    };
    if header("expect").is_some_and(|v| v.eq_ignore_ascii_case("100-continue")) {
        let _ = stream.write_all(b"HTTP/1.1 100 Continue\r\n\r\n");
    }
    let mut body = buf[head_end + 4..].to_vec();
    if let Some(length) = header("content-length").and_then(|v| v.parse::<usize>().ok()) {
        while body.len() < length {
            let n = stream.read(&mut chunk).ok()?;
            if n == 0 {
                break;
            }
            body.extend_from_slice(&chunk[..n]);
        }
        body.truncate(length);
    } else if header("transfer-encoding").is_some_and(|v| v.eq_ignore_ascii_case("chunked")) {
        loop {
            if let Some(decoded) = decode_chunked(&body) {
                body = decoded;
                break;
            }
            let n = stream.read(&mut chunk).ok()?;
            if n == 0 {
                break;
            }
            body.extend_from_slice(&chunk[..n]);
        }
    }
    Some(HttpRequest {
        method,
        target,
        headers,
        body,
    })
}

/// The decoded body once the terminating zero-size chunk has arrived, else `None`.
fn decode_chunked(raw: &[u8]) -> Option<Vec<u8>> {
    let mut out = Vec::new();
    let mut rest = raw;
    loop {
        let line_end = find(rest, b"\r\n")?;
        let size_text = String::from_utf8_lossy(&rest[..line_end]);
        let size = usize::from_str_radix(size_text.split(';').next()?.trim(), 16).ok()?;
        rest = &rest[line_end + 2..];
        if size == 0 {
            return Some(out);
        }
        if rest.len() < size + 2 {
            return None;
        }
        out.extend_from_slice(&rest[..size]);
        rest = &rest[size + 2..];
    }
}

fn find(haystack: &[u8], needle: &[u8]) -> Option<usize> {
    haystack.windows(needle.len()).position(|w| w == needle)
}

fn reason(status: u16) -> &'static str {
    match status {
        200 => "OK",
        302 => "Found",
        400 => "Bad Request",
        401 => "Unauthorized",
        403 => "Forbidden",
        404 => "Not Found",
        429 => "Too Many Requests",
        500 => "Internal Server Error",
        503 => "Service Unavailable",
        _ => "Status",
    }
}

fn write_reply(stream: &mut TcpStream, reply: HttpReply) -> std::io::Result<()> {
    let simple = |stream: &mut TcpStream, status: u16, content_type: &str, body: &[u8]| {
        let head = format!(
            "HTTP/1.1 {status} {}\r\nContent-Type: {content_type}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
            reason(status),
            body.len()
        );
        stream.write_all(head.as_bytes())?;
        stream.write_all(body)
    };
    match reply {
        HttpReply::Json { status, body } => simple(
            stream,
            status,
            "application/json",
            body.to_string().as_bytes(),
        ),
        HttpReply::Text {
            status,
            content_type,
            body,
        } => simple(stream, status, content_type, body.as_bytes()),
        HttpReply::Redirect { status, location } => {
            let head = format!(
                "HTTP/1.1 {status} {}\r\nLocation: {location}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n",
                reason(status)
            );
            stream.write_all(head.as_bytes())
        }
        HttpReply::Sse { events, delay } => {
            stream.write_all(
                b"HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nCache-Control: no-cache\r\nConnection: close\r\n\r\n",
            )?;
            for event in events {
                if !delay.is_zero() {
                    std::thread::sleep(delay);
                }
                stream.write_all(event.as_bytes())?;
                stream.flush()?;
            }
            Ok(())
        }
        HttpReply::Raw(bytes) => stream.write_all(&bytes),
        HttpReply::Hangup => Ok(()),
    }
}

// ── mock model ────────────────────────────────────────────────────────────────

/// A chat-completions request as the mock model sees it.
pub struct ChatRequest {
    pub http: HttpRequest,
    pub body: Value,
}

impl ChatRequest {
    pub fn messages(&self) -> &[Value] {
        self.body["messages"].as_array().map_or(&[], Vec::as_slice)
    }

    pub fn streaming(&self) -> bool {
        self.body["stream"].as_bool().unwrap_or(false)
    }

    pub fn offered_tools(&self) -> Vec<String> {
        self.body["tools"]
            .as_array()
            .map(|tools| {
                tools
                    .iter()
                    .filter_map(|t| t["function"]["name"].as_str().map(str::to_owned))
                    .collect()
            })
            .unwrap_or_default()
    }

    pub fn offers(&self, tool: &str) -> bool {
        self.offered_tools().iter().any(|t| t == tool)
    }

    /// The JSON schema of an offered tool's parameters.
    pub fn tool_parameters(&self, tool: &str) -> Option<&Value> {
        self.body["tools"]
            .as_array()?
            .iter()
            .find(|t| t["function"]["name"] == tool)
            .map(|t| &t["function"]["parameters"])
    }

    pub fn last_role(&self) -> Option<&str> {
        self.messages().last().and_then(|m| m["role"].as_str())
    }

    /// The person's words this turn: the last user message carrying `<user_query>` (crok's own
    /// reminders also arrive as user messages), else the last user message.
    pub fn user_query(&self) -> String {
        let users: Vec<String> = self
            .messages()
            .iter()
            .filter(|m| m["role"] == "user")
            .map(message_text)
            .collect();
        users
            .iter()
            .rev()
            .find(|text| text.contains("<user_query>"))
            .or(users.last())
            .cloned()
            .unwrap_or_default()
    }

    /// The text of every `tool` message, oldest first.
    pub fn tool_results(&self) -> Vec<String> {
        self.messages()
            .iter()
            .filter(|m| m["role"] == "tool")
            .map(message_text)
            .collect()
    }

    /// Whether this is a turn of the agent loop rather than an auxiliary call such as the session
    /// title (which offers only `session_title`, then retries as plain text).
    pub fn is_agent_turn(&self) -> bool {
        self.offered_tools()
            .iter()
            .any(|tool| tool != "session_title")
    }

    /// Arguments for `tool` with `given` fields set and every other required field filled from its
    /// schema type, so a call survives the tool's validation whatever its exact schema.
    pub fn tool_args(&self, tool: &str, given: Value) -> Value {
        let mut args = given.as_object().cloned().unwrap_or_default();
        if let Some(schema) = self.tool_parameters(tool) {
            let required = schema["required"].as_array().cloned().unwrap_or_default();
            for name in required.iter().filter_map(Value::as_str) {
                if args.contains_key(name) {
                    continue;
                }
                let value = match schema["properties"][name]["type"].as_str() {
                    Some("boolean") => json!(false),
                    Some("integer" | "number") => json!(30),
                    Some("array") => json!([]),
                    Some("object") => json!({}),
                    _ => json!("e2e"),
                };
                args.insert(name.to_owned(), value);
            }
        }
        Value::Object(args)
    }
}

pub fn message_text(message: &Value) -> String {
    match &message["content"] {
        Value::String(text) => text.clone(),
        Value::Array(parts) => parts
            .iter()
            .filter_map(|p| p["text"].as_str())
            .collect::<Vec<_>>()
            .join(" "),
        _ => String::new(),
    }
}

/// What the mock model answers one request with.
pub enum ModelTurn {
    /// Streamed text, then `finish_reason: stop` and usage.
    Text(String),
    /// One tool call, then `finish_reason: tool_calls`.
    Tool { name: String, args: Value },
    /// Any HTTP answer (an error status, a broken stream, a hang-up).
    Http(HttpReply),
}

impl ModelTurn {
    pub fn text(text: impl Into<String>) -> Self {
        Self::Text(text.into())
    }

    pub fn tool(name: &str, args: Value) -> Self {
        Self::Tool {
            name: name.to_owned(),
            args,
        }
    }
}

/// Usage the mock reports for every streamed answer.
pub const MOCK_PROMPT_TOKENS: u64 = 1200;
pub const MOCK_COMPLETION_TOKENS: u64 = 34;

/// An OpenAI-compatible model: `GET /v1/models` lists [`MOCK_MODEL_ID`], `POST /v1/chat/completions`
/// answers with what the script returns for the request. Anything else is a 404.
pub struct MockModel {
    http: MockHttp,
    calls: Arc<AtomicUsize>,
}

impl MockModel {
    pub fn start(script: impl Fn(&ChatRequest) -> ModelTurn + Send + Sync + 'static) -> Self {
        let calls = Arc::new(AtomicUsize::new(0));
        let counter = Arc::clone(&calls);
        let http = MockHttp::start(move |request| {
            match (request.method.as_str(), request.path()) {
                ("GET", "/v1/models") => HttpReply::json(json!({
                    "object": "list",
                    "data": [{"id": MOCK_MODEL_ID, "object": "model", "owned_by": "e2e"}],
                })),
                ("POST", "/v1/chat/completions") => {
                    counter.fetch_add(1, Ordering::SeqCst);
                    let Some(body) = request.json() else {
                        return HttpReply::status(
                            400,
                            json!({"error": {"message": "the e2e mock reads only plain JSON bodies"}}),
                        );
                    };
                    let chat = ChatRequest {
                        http: request.clone(),
                        body,
                    };
                    let streaming = chat.streaming();
                    render_turn(script(&chat), streaming)
                }
                _ => HttpReply::not_found(),
            }
        });
        Self { http, calls }
    }

    /// Echoes the person's words back: `Echo: <last line of the query>`.
    pub fn echo() -> Self {
        Self::start(|request| {
            if !request.is_agent_turn() {
                return ModelTurn::text("Mock title");
            }
            ModelTurn::text(format!("Echo: {}", query_line(&request.user_query())))
        })
    }

    /// `http://127.0.0.1:<port>/v1`
    pub fn base_url(&self) -> String {
        format!("{}/v1", self.http.url())
    }

    pub fn http(&self) -> &MockHttp {
        &self.http
    }

    /// The chat-completion request bodies received so far.
    pub fn chat_bodies(&self) -> Vec<Value> {
        self.http
            .requests_to("/v1/chat/completions")
            .iter()
            .filter_map(HttpRequest::json)
            .collect()
    }

    /// Every chat-completion call, auxiliary ones (titles) included.
    pub fn chat_calls(&self) -> usize {
        self.calls.load(Ordering::SeqCst)
    }

    /// The requests of agent-loop turns (see [`ChatRequest::is_agent_turn`]), in order.
    pub fn agent_requests(&self) -> Vec<ChatRequest> {
        self.http
            .requests_to("/v1/chat/completions")
            .into_iter()
            .filter_map(|http| {
                let body = http.json()?;
                Some(ChatRequest { http, body })
            })
            .filter(ChatRequest::is_agent_turn)
            .collect()
    }

    /// How many agent-loop turns reached the model.
    pub fn agent_calls(&self) -> usize {
        self.agent_requests().len()
    }
}

/// The person's words inside crok's `<user_query>` wrapper, without the wrapper.
pub fn query_line(query: &str) -> String {
    let inner = query
        .split("<user_query>")
        .nth(1)
        .and_then(|rest| rest.split("</user_query>").next())
        .unwrap_or(query);
    inner.trim().to_owned()
}

fn chunk(delta: Value, finish: Option<&str>) -> String {
    let obj = json!({
        "id": "chatcmpl-e2e",
        "object": "chat.completion.chunk",
        "created": 1_700_000_000,
        "model": MOCK_MODEL_ID,
        "choices": [{"index": 0, "delta": delta, "finish_reason": finish}],
    });
    format!("data: {obj}\n\n")
}

fn usage_chunk(completion: u64) -> String {
    let obj = json!({
        "id": "chatcmpl-e2e",
        "object": "chat.completion.chunk",
        "created": 1_700_000_000,
        "model": MOCK_MODEL_ID,
        "choices": [],
        "usage": {
            "prompt_tokens": MOCK_PROMPT_TOKENS,
            "completion_tokens": completion,
            "total_tokens": MOCK_PROMPT_TOKENS + completion,
        },
    });
    format!("data: {obj}\n\n")
}

/// A streamed text answer sent as `pieces`, `delay` apart (a slow model when `delay` is long).
pub fn streamed_text(pieces: &[String], delay: Duration) -> HttpReply {
    let mut events = vec![chunk(json!({"role": "assistant", "content": ""}), None)];
    events.extend(
        pieces
            .iter()
            .map(|piece| chunk(json!({"content": piece}), None)),
    );
    events.push(chunk(json!({}), Some("stop")));
    events.push(usage_chunk(MOCK_COMPLETION_TOKENS));
    events.push("data: [DONE]\n\n".to_owned());
    HttpReply::Sse { events, delay }
}

fn render_turn(turn: ModelTurn, streaming: bool) -> HttpReply {
    match turn {
        ModelTurn::Http(reply) => reply,
        ModelTurn::Text(text) if !streaming => HttpReply::json(json!({
            "id": "chatcmpl-e2e",
            "object": "chat.completion",
            "created": 1_700_000_000,
            "model": MOCK_MODEL_ID,
            "choices": [{"index": 0, "message": {"role": "assistant", "content": text}, "finish_reason": "stop"}],
            "usage": {"prompt_tokens": MOCK_PROMPT_TOKENS, "completion_tokens": MOCK_COMPLETION_TOKENS,
                      "total_tokens": MOCK_PROMPT_TOKENS + MOCK_COMPLETION_TOKENS},
        })),
        ModelTurn::Text(text) => {
            let chars: Vec<char> = text.chars().collect();
            let pieces: Vec<String> = chars
                .chunks(8)
                .map(|piece| piece.iter().collect())
                .collect();
            streamed_text(&pieces, Duration::from_millis(5))
        }
        ModelTurn::Tool { name, args } => {
            static CALL: AtomicUsize = AtomicUsize::new(0);
            let id = format!("call_e2e_{}", CALL.fetch_add(1, Ordering::Relaxed));
            if !streaming {
                return HttpReply::json(json!({
                    "id": "chatcmpl-e2e",
                    "object": "chat.completion",
                    "created": 1_700_000_000,
                    "model": MOCK_MODEL_ID,
                    "choices": [{"index": 0, "finish_reason": "tool_calls", "message": {
                        "role": "assistant", "content": null,
                        "tool_calls": [{"id": id, "type": "function",
                                        "function": {"name": name, "arguments": args.to_string()}}]}}],
                }));
            }
            let events = vec![
                chunk(
                    json!({"role": "assistant", "content": null, "tool_calls": [{
                        "index": 0, "id": id, "type": "function",
                        "function": {"name": name, "arguments": args.to_string()}}]}),
                    None,
                ),
                chunk(json!({}), Some("tool_calls")),
                usage_chunk(8),
                "data: [DONE]\n\n".to_owned(),
            ];
            HttpReply::Sse {
                events,
                delay: Duration::from_millis(5),
            }
        }
    }
}

// ── sandbox ───────────────────────────────────────────────────────────────────

/// What Windows programs need from the environment to start and find the system (PowerShell, git and
/// crok itself), passed through to the child as they are. Nothing on other platforms.
const WINDOWS_SYSTEM_ENV: &[&str] = if cfg!(windows) {
    &[
        "SystemRoot",
        "windir",
        "SystemDrive",
        "ComSpec",
        "PATHEXT",
        "ProgramFiles",
        "ProgramFiles(x86)",
        "ProgramW6432",
        "ProgramData",
        "CommonProgramFiles",
        "NUMBER_OF_PROCESSORS",
        "PROCESSOR_ARCHITECTURE",
        "OS",
    ]
} else {
    &[]
};

/// One test's world: `HOME`, `CROK_HOME`, a temp dir and a project directory under one temp root,
/// and the child environment crok runs with.
pub struct Sandbox {
    pub home: PathBuf,
    pub crok_home: PathBuf,
    pub project: PathBuf,
    pub tmp: PathBuf,
    env: BTreeMap<OsString, OsString>,
    /// Refuses and records anything crok tries to reach past loopback.
    pub proxy: MockHttp,
    root: TempDir,
}

impl Sandbox {
    pub fn new() -> Self {
        let root = TempDir::new();
        let home = root.path().join("home");
        let crok_home = root.path().join("crok-home");
        let project = root.path().join("project");
        let tmp = root.path().join("tmp");
        for dir in [&home, &crok_home, &project, &tmp] {
            std::fs::create_dir_all(dir).unwrap_or_else(|e| panic!("mkdir {}: {e}", dir.display()));
        }
        let proxy = MockHttp::deny_proxy();
        let mut env = BTreeMap::new();
        for key in ["PATH", "LANG", "LC_ALL"].iter().chain(WINDOWS_SYSTEM_ENV) {
            if let Some(value) = std::env::var_os(key) {
                env.insert((*key).into(), value);
            }
        }
        let proxy_url = proxy.url();
        let paths: [(&str, &Path); 5] = [
            ("HOME", &home),
            ("CROK_HOME", &crok_home),
            ("TMPDIR", &tmp),
            ("TMP", &tmp),
            ("TEMP", &tmp),
        ];
        for (key, value) in paths {
            env.insert(key.into(), value.as_os_str().to_owned());
        }
        // Windows keeps the user's folders in these, not in `HOME`.
        if cfg!(windows) {
            let roaming = home.join("AppData").join("Roaming");
            let local = home.join("AppData").join("Local");
            for dir in [&roaming, &local] {
                std::fs::create_dir_all(dir)
                    .unwrap_or_else(|e| panic!("mkdir {}: {e}", dir.display()));
            }
            env.insert("USERPROFILE".into(), home.clone().into_os_string());
            env.insert("APPDATA".into(), roaming.into_os_string());
            env.insert("LOCALAPPDATA".into(), local.into_os_string());
            env.insert("USERNAME".into(), "crok-e2e".into());
        } else {
            env.insert("SHELL".into(), "/bin/sh".into());
        }
        let switches = [
            ("TERM", "dumb"),
            ("USER", "crok-e2e"),
            // Updates, telemetry, error reports, Agent Observability, trace upload: all off.
            ("CROK_DISABLE_AUTOUPDATER", "1"),
            ("CROK_AGENT_OBSERVABILITY", "0"),
            ("GROK_TELEMETRY_ENABLED", "false"),
            ("GROK_TELEMETRY_MIXPANEL_ENABLED", "false"),
            ("GROK_TELEMETRY_MIXPANEL_TOKEN", ""),
            ("GROK_TELEMETRY_EVENTS_URL", ""),
            ("GROK_TELEMETRY_EVENTS_API_KEY", ""),
            ("GROK_TELEMETRY_TRACE_UPLOAD", "false"),
            ("GROK_TRACE_UPLOAD", "false"),
            ("GROK_FEEDBACK_ENABLED", "false"),
            ("GROK_INSTRUMENTATION", "disabled"),
            ("OTEL_SDK_DISABLED", "true"),
            ("DISABLE_TELEMETRY", "1"),
            ("DISABLE_ERROR_REPORTING", "1"),
            ("DISABLE_FEEDBACK_COMMAND", "1"),
            // No extra model calls beyond the ones a test scripts.
            ("GROK_PROMPT_SUGGESTIONS", "false"),
            ("GROK_TURN_SUMMARY", "0"),
            // A fixed id: an empty home would otherwise derive one from the machine.
            ("GROK_AGENT_ID", "crok-e2e-sandbox"),
            ("GIT_CONFIG_NOSYSTEM", "1"),
            ("GIT_TERMINAL_PROMPT", "0"),
            ("GIT_AUTHOR_NAME", "Crok E2E"),
            ("GIT_AUTHOR_EMAIL", "e2e@crok.invalid"),
            ("GIT_COMMITTER_NAME", "Crok E2E"),
            ("GIT_COMMITTER_EMAIL", "e2e@crok.invalid"),
            ("PAGER", "cat"),
            ("GIT_PAGER", "cat"),
            ("NO_PROXY", "127.0.0.1,localhost,::1"),
            ("no_proxy", "127.0.0.1,localhost,::1"),
        ];
        for (key, value) in switches {
            env.insert(key.into(), value.into());
        }
        for key in [
            "HTTP_PROXY",
            "HTTPS_PROXY",
            "ALL_PROXY",
            "http_proxy",
            "https_proxy",
            "all_proxy",
        ] {
            env.insert(key.into(), proxy_url.clone().into());
        }
        env.insert(
            "GIT_CONFIG_GLOBAL".into(),
            root.path().join("gitconfig").into_os_string(),
        );
        env.insert(
            "GROK_FILE_LOCK_SLOT_DIR".into(),
            tmp.join("lock-slots").into_os_string(),
        );
        Self {
            home,
            crok_home,
            project,
            tmp,
            env,
            proxy,
            root,
        }
    }

    /// A sandbox whose `config.toml` makes `model` the default model.
    pub fn with_model(model: &MockModel) -> Self {
        let sandbox = Self::new();
        sandbox.write_config(&model_config(&model.base_url(), ""));
        sandbox
    }

    pub fn root(&self) -> &Path {
        self.root.path()
    }

    pub fn set_env(&mut self, key: impl AsRef<OsStr>, value: impl AsRef<OsStr>) -> &mut Self {
        self.env
            .insert(key.as_ref().to_owned(), value.as_ref().to_owned());
        self
    }

    pub fn remove_env(&mut self, key: impl AsRef<OsStr>) -> &mut Self {
        self.env.remove(key.as_ref());
        self
    }

    pub fn config_path(&self) -> PathBuf {
        self.crok_home.join("config.toml")
    }

    pub fn write_config(&self, toml: &str) {
        std::fs::write(self.config_path(), toml).expect("write config.toml");
    }

    /// `crok <args>` in the project directory with this sandbox's environment and nothing else.
    pub fn command(&self, args: &[&str]) -> Command {
        let mut cmd = Command::new(crok_bin());
        cmd.args(args)
            .current_dir(&self.project)
            .env_clear()
            .envs(&self.env);
        cmd
    }

    /// Run `crok <args>` to completion (stdin closed) within [`RUN_TIMEOUT`].
    pub fn run(&self, args: &[&str]) -> Finished {
        run(self.command(args), None, RUN_TIMEOUT)
    }

    /// Run `crok <args>` with `stdin` piped in.
    pub fn run_with_stdin(&self, args: &[&str], stdin: &[u8]) -> Finished {
        run(self.command(args), Some(stdin.to_vec()), RUN_TIMEOUT)
    }

    /// Make the project a git repository with one commit.
    pub fn git_init(&self) {
        std::fs::write(self.project.join("README.md"), "e2e project\n").expect("write README");
        for args in [
            &["init", "-q"][..],
            &["add", "-A"][..],
            &["commit", "-q", "-m", "init", "--no-gpg-sign"][..],
        ] {
            let out = Command::new("git")
                .args(args)
                .current_dir(&self.project)
                .env_clear()
                .envs(&self.env)
                .stdin(Stdio::null())
                .output()
                .expect("run git");
            assert!(
                out.status.success(),
                "git {args:?}: {}",
                String::from_utf8_lossy(&out.stderr)
            );
        }
    }

    /// Hosts crok tried to reach past loopback (each one refused by the sandbox proxy).
    pub fn escaped_hosts(&self) -> Vec<String> {
        self.proxy.proxied_hosts()
    }

    /// Assert that crok never tried to leave loopback.
    pub fn assert_offline(&self) {
        let hosts = self.escaped_hosts();
        assert!(
            hosts.is_empty(),
            "crok tried to reach hosts past loopback (refused by the e2e proxy): {hosts:?}"
        );
    }

    /// Every session directory under `CROK_HOME/sessions` named `session_id`.
    pub fn session_dir(&self, session_id: &str) -> Option<PathBuf> {
        find_dir_named(&self.crok_home.join("sessions"), session_id)
    }
}

/// `config.toml` text that makes the mock at `base_url` the default model, followed by `extra`.
pub fn model_config(base_url: &str, extra: &str) -> String {
    format!(
        r#"[models]
default = "{MOCK_MODEL_KEY}"

[model.{MOCK_MODEL_KEY}]
model = "{MOCK_MODEL_ID}"
base_url = "{base_url}"
name = "E2E Mock"
api_key = "e2e-test-key"
api_backend = "chat_completions"
context_window = 128000

[features]
agent_observability = false
{extra}"#
    )
}

fn find_dir_named(root: &Path, name: &str) -> Option<PathBuf> {
    let entries = std::fs::read_dir(root).ok()?;
    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_dir() {
            continue;
        }
        if entry.file_name() == name {
            return Some(path);
        }
        if let Some(found) = find_dir_named(&path, name) {
            return Some(found);
        }
    }
    None
}

// ── processes ─────────────────────────────────────────────────────────────────

/// A finished (or killed) child.
pub struct Finished {
    pub code: Option<i32>,
    pub stdout: String,
    pub stderr: String,
    pub timed_out: bool,
    pub elapsed: Duration,
}

impl Finished {
    pub fn success(&self) -> bool {
        !self.timed_out && self.code == Some(0)
    }

    /// Everything worth printing when an assertion about this run fails.
    pub fn describe(&self) -> String {
        format!(
            "exit={:?} timed_out={} elapsed={:?}\n--- stdout ---\n{}\n--- stderr ---\n{}",
            self.code,
            self.timed_out,
            self.elapsed,
            tail(&self.stdout, 4000),
            tail(&self.stderr, 4000)
        )
    }

    #[track_caller]
    pub fn assert_success(&self) -> &Self {
        assert!(self.success(), "crok failed:\n{}", self.describe());
        self
    }

    pub fn stdout_json(&self) -> Value {
        serde_json::from_str(self.stdout.trim()).unwrap_or_else(|e| {
            panic!(
                "stdout is not one JSON document ({e}):\n{}",
                self.describe()
            )
        })
    }

    /// stdout as one JSON value per line (blank lines skipped).
    pub fn stdout_json_lines(&self) -> Vec<Value> {
        self.stdout
            .lines()
            .filter(|l| !l.trim().is_empty())
            .map(|l| {
                serde_json::from_str(l)
                    .unwrap_or_else(|e| panic!("not a JSON line ({e}): {l}\n{}", self.describe()))
            })
            .collect()
    }
}

/// A text file a shell command wrote, with Windows line endings (PowerShell's `>` writes `\r\n`)
/// read as `\n`; `None` when it cannot be read.
pub fn read_lf(path: &Path) -> Option<String> {
    std::fs::read_to_string(path)
        .ok()
        .map(|text| text.replace("\r\n", "\n"))
}

pub fn tail(text: &str, max: usize) -> &str {
    let start = text.len().saturating_sub(max);
    let start = (start..=text.len())
        .find(|&i| text.is_char_boundary(i))
        .unwrap_or(text.len());
    &text[start..]
}

/// A child and everything it starts: a process group on unix, a job object on Windows (closed, and so
/// killed, on drop).
struct Group {
    #[cfg(unix)]
    leader: u32,
    #[cfg(windows)]
    job: job::Job,
}

impl Group {
    /// Kill every process in the group.
    fn kill(&self) {
        #[cfg(unix)]
        // SAFETY: killpg has no memory-safety preconditions; `leader` leads a group this fixture created.
        unsafe {
            libc::killpg(self.leader as libc::pid_t, libc::SIGKILL);
        }
        #[cfg(windows)]
        self.job.kill();
    }
}

/// Spawn `cmd` in a process group of its own with piped stdout/stderr.
fn spawn_group(mut cmd: Command, stdin: bool) -> (Child, Group) {
    #[cfg(unix)]
    cmd.process_group(0);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt as _;
        // Its own console process group, so a Ctrl+C meant for the test runner never reaches it.
        const CREATE_NEW_PROCESS_GROUP: u32 = 0x0000_0200;
        cmd.creation_flags(CREATE_NEW_PROCESS_GROUP);
    }
    cmd.stdin(if stdin { Stdio::piped() } else { Stdio::null() })
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    let child = cmd
        .spawn()
        .unwrap_or_else(|e| panic!("spawn {:?}: {e}", cmd.get_program()));
    #[cfg(unix)]
    let group = Group { leader: child.id() };
    #[cfg(windows)]
    let group = Group {
        job: job::Job::holding(&child).unwrap_or_else(|e| panic!("job object: {e}")),
    };
    (child, group)
}

/// Windows has no process groups to kill: a job object holds the child and everything it starts
/// (unless crok moves a child into a job of its own, which the job allows), and is killed as one.
#[cfg(windows)]
mod job {
    use std::os::windows::io::AsRawHandle as _;
    use std::process::Child;

    use windows::Win32::Foundation::{CloseHandle, HANDLE};
    use windows::Win32::System::JobObjects::{
        AssignProcessToJobObject, CreateJobObjectW, JOB_OBJECT_LIMIT_BREAKAWAY_OK,
        JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE, JOBOBJECT_EXTENDED_LIMIT_INFORMATION,
        JobObjectExtendedLimitInformation, SetInformationJobObject, TerminateJobObject,
    };
    use windows::core::PCWSTR;

    pub struct Job(HANDLE);

    // SAFETY: a job handle may be used and closed from any thread.
    unsafe impl Send for Job {}
    // SAFETY: as above; TerminateJobObject is safe to call concurrently.
    unsafe impl Sync for Job {}

    impl Job {
        /// A job that holds `child`, killed when it is dropped.
        pub fn holding(child: &Child) -> windows::core::Result<Self> {
            // SAFETY: plain FFI; the handle is owned by the returned `Job`, which closes it.
            let job = Self(unsafe { CreateJobObjectW(None, PCWSTR::null()) }?);
            let mut info = JOBOBJECT_EXTENDED_LIMIT_INFORMATION::default();
            info.BasicLimitInformation.LimitFlags =
                JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE | JOB_OBJECT_LIMIT_BREAKAWAY_OK;
            // SAFETY: `info` is a valid JOBOBJECT_EXTENDED_LIMIT_INFORMATION of the size given.
            unsafe {
                SetInformationJobObject(
                    job.0,
                    JobObjectExtendedLimitInformation,
                    (&raw const info).cast(),
                    size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
                )
            }?;
            // SAFETY: both handles are valid for the call; `child` owns its process handle.
            unsafe { AssignProcessToJobObject(job.0, HANDLE(child.as_raw_handle())) }?;
            Ok(job)
        }

        pub fn kill(&self) {
            // SAFETY: `self.0` is a job handle this value owns.
            let _ = unsafe { TerminateJobObject(self.0, 1) };
        }
    }

    impl Drop for Job {
        fn drop(&mut self) {
            // SAFETY: closes the handle this value owns; KILL_ON_JOB_CLOSE ends what is left in it.
            let _ = unsafe { CloseHandle(self.0) };
        }
    }
}

fn read_all_in_thread(mut pipe: impl Read + Send + 'static) -> Receiver<Vec<u8>> {
    let (tx, rx) = channel();
    std::thread::spawn(move || {
        let mut bytes = Vec::new();
        let _ = pipe.read_to_end(&mut bytes);
        let _ = tx.send(bytes);
    });
    rx
}

/// Run `cmd` to completion within `timeout`; on timeout the whole process group is killed. Anything
/// the child left running in its group is killed once it exits too.
pub fn run(cmd: Command, stdin: Option<Vec<u8>>, timeout: Duration) -> Finished {
    let started = Instant::now();
    let (mut child, group) = spawn_group(cmd, stdin.is_some());
    if let (Some(input), Some(mut pipe)) = (stdin, child.stdin.take()) {
        std::thread::spawn(move || {
            let _ = pipe.write_all(&input);
        });
    }
    let stdout = read_all_in_thread(child.stdout.take().expect("stdout piped"));
    let stderr = read_all_in_thread(child.stderr.take().expect("stderr piped"));
    let deadline = started + timeout;
    let mut timed_out = false;
    let status = loop {
        match child.try_wait() {
            Ok(Some(status)) => break Some(status),
            Ok(None) if Instant::now() >= deadline => {
                timed_out = true;
                group.kill();
                break child.wait().ok();
            }
            Ok(None) => std::thread::sleep(Duration::from_millis(20)),
            Err(_) => break None,
        }
    };
    // Stragglers (an agent subprocess, a tool's child) must not outlive the test.
    group.kill();
    let collect = |rx: Receiver<Vec<u8>>| {
        String::from_utf8_lossy(&rx.recv_timeout(Duration::from_secs(5)).unwrap_or_default())
            .into_owned()
    };
    Finished {
        code: status.and_then(|s| s.code()),
        stdout: collect(stdout),
        stderr: collect(stderr),
        timed_out,
        elapsed: started.elapsed(),
    }
}

/// A long-running child: write to its stdin, read its stdout line by line. Its process group is
/// killed on drop.
pub struct Running {
    child: Child,
    group: Group,
    stdin: Option<ChildStdin>,
    lines: Receiver<String>,
    stderr: Arc<Mutex<Vec<u8>>>,
}

impl Running {
    pub fn spawn(cmd: Command) -> Self {
        let (mut child, group) = spawn_group(cmd, true);
        let stdin = child.stdin.take();
        let stdout = child.stdout.take().expect("stdout piped");
        let (tx, lines) = channel();
        std::thread::spawn(move || {
            for line in BufReader::new(stdout).lines() {
                let Ok(line) = line else { break };
                if tx.send(line).is_err() {
                    break;
                }
            }
        });
        let stderr = Arc::new(Mutex::new(Vec::new()));
        {
            let stderr = Arc::clone(&stderr);
            let mut pipe = child.stderr.take().expect("stderr piped");
            std::thread::spawn(move || {
                let mut buf = [0u8; 4096];
                while let Ok(n) = pipe.read(&mut buf) {
                    if n == 0 {
                        break;
                    }
                    stderr
                        .lock()
                        .expect("stderr buffer")
                        .extend_from_slice(&buf[..n]);
                }
            });
        }
        Self {
            child,
            group,
            stdin,
            lines,
            stderr,
        }
    }

    pub fn pid(&self) -> u32 {
        self.child.id()
    }

    pub fn write_line(&mut self, line: &str) {
        let stdin = self.stdin.as_mut().expect("stdin still open");
        stdin
            .write_all(line.as_bytes())
            .and_then(|()| stdin.write_all(b"\n"))
            .and_then(|()| stdin.flush())
            .unwrap_or_else(|e| panic!("write to crok stdin: {e}\nstderr:\n{}", self.stderr()));
    }

    /// Close stdin (end of input for the child).
    pub fn close_stdin(&mut self) {
        self.stdin.take();
    }

    /// The next stdout line within `timeout`; `None` on timeout or end of output.
    pub fn next_line(&self, timeout: Duration) -> Option<String> {
        match self.lines.recv_timeout(timeout) {
            Ok(line) => Some(line),
            Err(RecvTimeoutError::Timeout | RecvTimeoutError::Disconnected) => None,
        }
    }

    pub fn stderr(&self) -> String {
        String::from_utf8_lossy(&self.stderr.lock().expect("stderr buffer")).into_owned()
    }

    /// Wait up to `timeout` for the child to exit on its own; `None` if it is still running.
    pub fn wait_exit(&mut self, timeout: Duration) -> Option<i32> {
        let deadline = Instant::now() + timeout;
        loop {
            match self.child.try_wait() {
                Ok(Some(status)) => return Some(status.code().unwrap_or(-1)),
                Ok(None) if Instant::now() >= deadline => return None,
                Ok(None) => std::thread::sleep(Duration::from_millis(20)),
                Err(_) => return None,
            }
        }
    }
}

impl Drop for Running {
    fn drop(&mut self) {
        self.group.kill();
        let _ = self.child.wait();
    }
}
