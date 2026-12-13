//! What the component and end-to-end tests share: an HTTP server on 127.0.0.1 standing in for the relay (a Convex
//! deployment's HTTP API: `POST /api/mutation` and `/api/query`), a home folder of the test binary's own, and a
//! writer the tests read back.
#![allow(dead_code)]

use std::collections::{HashMap, VecDeque};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde_json::{Value, json};
use tokio::io::{AsyncReadExt, AsyncWriteExt};

// ---------------------------------------------------------------------------------------------------------------
// HTTP

/// One request as the server read it.
#[derive(Clone, Debug)]
pub struct Request {
    pub method: String,
    pub path: String,
    pub headers: Vec<(String, String)>,
    pub body: Vec<u8>,
}

impl Request {
    pub fn header(&self, name: &str) -> Option<&str> {
        self.headers
            .iter()
            .find(|(key, _)| key.eq_ignore_ascii_case(name))
            .map(|(_, value)| value.as_str())
    }
}

/// What the server answers.
#[derive(Clone, Debug)]
pub struct Response {
    pub status: u16,
    pub headers: Vec<(String, String)>,
    pub body: Vec<u8>,
    /// Waits this long before answering (a relay or server that hangs).
    pub delay: Option<Duration>,
    /// Sends no `Content-Length`: the body ends when the connection closes.
    pub no_length: bool,
}

impl Response {
    pub fn status(status: u16) -> Self {
        Self {
            status,
            headers: Vec::new(),
            body: Vec::new(),
            delay: None,
            no_length: false,
        }
    }

    pub fn bytes(body: impl Into<Vec<u8>>) -> Self {
        Self {
            body: body.into(),
            ..Self::status(200)
        }
    }

    pub fn json(value: serde_json::Value) -> Self {
        Self::bytes(serde_json::to_vec(&value).unwrap()).header("Content-Type", "application/json")
    }

    pub fn redirect(location: &str) -> Self {
        Self::status(302).header("Location", location)
    }

    pub fn header(mut self, name: &str, value: &str) -> Self {
        self.headers.push((name.to_string(), value.to_string()));
        self
    }

    pub fn with_body(mut self, body: impl Into<Vec<u8>>) -> Self {
        self.body = body.into();
        self
    }

    pub fn delayed(mut self, delay: Duration) -> Self {
        self.delay = Some(delay);
        self
    }

    pub fn with_status(mut self, status: u16) -> Self {
        self.status = status;
        self
    }

    pub fn without_length(mut self) -> Self {
        self.no_length = true;
        self
    }
}

type Handler = Arc<dyn Fn(&Request) -> Response + Send + Sync>;

/// An HTTP/1.1 server on 127.0.0.1:0, on a thread and runtime of its own so it serves whatever the test's own
/// runtime is doing. Each connection takes one request and is closed after the answer.
pub struct FakeServer {
    pub base: String,
    requests: Arc<Mutex<Vec<Request>>>,
    shutdown: Option<tokio::sync::oneshot::Sender<()>>,
}

impl FakeServer {
    pub fn start(handler: impl Fn(&Request) -> Response + Send + Sync + 'static) -> Self {
        let handler: Handler = Arc::new(handler);
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        listener.set_nonblocking(true).unwrap();
        let base = format!("http://{}", listener.local_addr().unwrap());
        let requests = Arc::new(Mutex::new(Vec::new()));
        let (shutdown, mut stopped) = tokio::sync::oneshot::channel::<()>();
        let log = requests.clone();
        std::thread::spawn(move || {
            let runtime = tokio::runtime::Builder::new_current_thread()
                .enable_all()
                .build()
                .unwrap();
            runtime.block_on(async move {
                let listener = tokio::net::TcpListener::from_std(listener).unwrap();
                loop {
                    tokio::select! {
                        _ = &mut stopped => break,
                        accepted = listener.accept() => {
                            let Ok((stream, _)) = accepted else { continue };
                            let handler = handler.clone();
                            let log = log.clone();
                            tokio::spawn(serve(stream, handler, log));
                        }
                    }
                }
            });
        });
        Self {
            base,
            requests,
            shutdown: Some(shutdown),
        }
    }

    pub fn url(&self, path: &str) -> String {
        format!("{}{path}", self.base)
    }

    pub fn requests(&self) -> Vec<Request> {
        self.requests.lock().unwrap().clone()
    }

    /// `GET /path` for every request so far.
    pub fn log(&self) -> Vec<String> {
        self.requests()
            .iter()
            .map(|request| format!("{} {}", request.method, request.path))
            .collect()
    }

    pub fn clear(&self) {
        self.requests.lock().unwrap().clear();
    }
}

impl Drop for FakeServer {
    fn drop(&mut self) {
        if let Some(shutdown) = self.shutdown.take() {
            let _ = shutdown.send(());
        }
    }
}

async fn serve(mut stream: tokio::net::TcpStream, handler: Handler, log: Arc<Mutex<Vec<Request>>>) {
    let mut buffer = Vec::new();
    let mut chunk = [0u8; 8192];
    let head_end = loop {
        if let Some(at) = buffer.windows(4).position(|window| window == b"\r\n\r\n") {
            break at;
        }
        match stream.read(&mut chunk).await {
            Ok(0) | Err(_) => return,
            Ok(read) => buffer.extend_from_slice(&chunk[..read]),
        }
    };
    let head = String::from_utf8_lossy(&buffer[..head_end]).into_owned();
    let mut lines = head.split("\r\n");
    let mut first = lines.next().unwrap_or_default().split(' ');
    let method = first.next().unwrap_or_default().to_string();
    let path = first.next().unwrap_or_default().to_string();
    let headers: Vec<(String, String)> = lines
        .filter_map(|line| line.split_once(':'))
        .map(|(key, value)| (key.trim().to_string(), value.trim().to_string()))
        .collect();
    let length = headers
        .iter()
        .find(|(key, _)| key.eq_ignore_ascii_case("content-length"))
        .and_then(|(_, value)| value.parse::<usize>().ok())
        .unwrap_or(0);
    let mut body = buffer[head_end + 4..].to_vec();
    while body.len() < length {
        match stream.read(&mut chunk).await {
            Ok(0) | Err(_) => break,
            Ok(read) => body.extend_from_slice(&chunk[..read]),
        }
    }
    let request = Request {
        method,
        path,
        headers,
        body,
    };
    log.lock().unwrap().push(request.clone());
    let response = handler(&request);
    if let Some(delay) = response.delay {
        tokio::time::sleep(delay).await;
    }
    let mut head = format!("HTTP/1.1 {} Fake\r\n", response.status);
    for (key, value) in &response.headers {
        head.push_str(&format!("{key}: {value}\r\n"));
    }
    if !response.no_length {
        head.push_str(&format!("Content-Length: {}\r\n", response.body.len()));
    }
    head.push_str("Connection: close\r\n\r\n");
    if stream.write_all(head.as_bytes()).await.is_ok() {
        let _ = stream.write_all(&response.body).await;
    }
    let _ = stream.shutdown().await;
}

// ---------------------------------------------------------------------------------------------------------------
// The relay

/// A Convex function's answer, as the HTTP API wraps it.
pub fn success(value: Value) -> Response {
    Response::json(json!({ "status": "success", "value": value, "logLines": [] }))
}

/// A function that threw `ConvexError({ code, message })`.
pub fn refused(code: &str, message: &str) -> Response {
    Response::json(json!({
        "status": "error",
        "errorMessage": format!("Uncaught ConvexError: {message}"),
        "errorData": { "code": code, "message": message },
        "logLines": [],
    }))
}

/// One call the relay received.
#[derive(Clone, Debug)]
pub struct Call {
    /// `mutation` or `query`.
    pub kind: String,
    pub path: String,
    pub args: Value,
    pub bearer: Option<String>,
}

#[derive(Default)]
struct Script {
    /// Answers by function path, in order; the last one repeats.
    answers: HashMap<String, VecDeque<Response>>,
}

/// A relay that answers each function with what the test scripted, and records every call.
pub struct FakeRelay {
    pub server: FakeServer,
    script: Arc<Mutex<Script>>,
}

impl FakeRelay {
    pub fn start() -> Self {
        let script = Arc::new(Mutex::new(Script::default()));
        let shared = script.clone();
        let server = FakeServer::start(move |request| {
            let Some(kind) = request.path.strip_prefix("/api/") else {
                return Response::status(404).with_body("Not Found");
            };
            if request.method != "POST" || !matches!(kind, "mutation" | "query") {
                return Response::status(404).with_body("Not Found");
            }
            let Ok(body) = serde_json::from_slice::<Value>(&request.body) else {
                return Response::status(400).with_body("bad JSON");
            };
            let path = body["path"].as_str().unwrap_or_default().to_string();
            let mut script = shared.lock().unwrap();
            match script.answers.get_mut(&path) {
                Some(queue) if queue.len() > 1 => queue.pop_front().unwrap(),
                Some(queue) => queue.front().cloned().unwrap(),
                None => Response::json(json!({
                    "status": "error",
                    "errorMessage": format!("Could not find public function for '{path}'"),
                })),
            }
        });
        Self { server, script }
    }

    pub fn url(&self) -> String {
        self.server.base.clone()
    }

    /// Answers `path` with each of `answers` in turn, the last one from then on.
    pub fn answer(&self, path: &str, answers: Vec<Response>) {
        self.script
            .lock()
            .unwrap()
            .answers
            .insert(path.to_string(), answers.into());
    }

    /// Every call so far, parsed.
    pub fn calls(&self) -> Vec<Call> {
        self.server
            .requests()
            .iter()
            .filter_map(|request| {
                let kind = request.path.strip_prefix("/api/")?.to_string();
                let body: Value = serde_json::from_slice(&request.body).ok()?;
                assert_eq!(body["format"], "json", "{body}");
                Some(Call {
                    kind,
                    path: body["path"].as_str()?.to_string(),
                    args: body["args"].clone(),
                    bearer: request
                        .header("authorization")
                        .and_then(|value| value.strip_prefix("Bearer "))
                        .map(str::to_owned),
                })
            })
            .collect()
    }

    /// The functions called so far, in order.
    pub fn paths(&self) -> Vec<String> {
        self.calls().into_iter().map(|call| call.path).collect()
    }

    /// The arguments of the calls to `path`.
    pub fn args_of(&self, path: &str) -> Vec<Value> {
        self.calls()
            .into_iter()
            .filter(|call| call.path == path)
            .map(|call| call.args)
            .collect()
    }

    /// A relay that signs a computer in: a code that is approved on the second poll.
    pub fn signing_in(code: &str, device_id: &str, refresh_token: &str) -> Self {
        let relay = Self::start();
        relay.answer("deviceAuth:start", vec![success(login_start(code, true))]);
        relay.answer(
            "deviceAuth:poll",
            vec![
                success(json!({ "status": "pending" })),
                success(approved(device_id, refresh_token)),
            ],
        );
        relay.answer("deviceAuth:refresh", vec![success(access_token(device_id))]);
        relay.answer("deviceAuth:logout", vec![success(Value::Null)]);
        relay
    }
}

/// `deviceAuth:start`'s answer: a code good for ten minutes, polled every second.
pub fn login_start(code: &str, with_web: bool) -> Value {
    let expires_at = chrono::Utc::now().timestamp_millis() as f64 + 600_000.0;
    json!({
        "deviceCode": format!("device-code-{code}"),
        "userCode": code,
        "verificationUrl": with_web.then_some("https://crok.example/link"),
        "verificationUrlComplete": with_web.then(|| format!("https://crok.example/link?code={code}")),
        "expiresAt": expires_at,
        "interval": 1,
    })
}

/// `deviceAuth:poll`'s answer once a person approved the code.
pub fn approved(device_id: &str, refresh_token: &str) -> Value {
    json!({
        "status": "approved",
        "deviceId": device_id,
        "refreshToken": refresh_token,
        "accessToken": format!("jwt-{device_id}"),
        "accessTokenExpiresAt": chrono::Utc::now().timestamp_millis() as f64 + 3_600_000.0,
        "user": { "name": "Ada Lovelace", "email": "ada@example.com", "imageUrl": "https://img.example/ada.png" },
    })
}

/// `deviceAuth:refresh`'s answer.
pub fn access_token(device_id: &str) -> Value {
    json!({
        "deviceId": device_id,
        "accessToken": format!("jwt-{device_id}"),
        "accessTokenExpiresAt": chrono::Utc::now().timestamp_millis() as f64 + 3_600_000.0,
    })
}

/// An address nothing listens on.
pub fn unreachable_url() -> String {
    let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let address = listener.local_addr().unwrap();
    drop(listener);
    format!("http://{address}")
}

// ---------------------------------------------------------------------------------------------------------------
// Home and environment

/// A writer the tests read back: what `crok remote` printed.
#[derive(Clone, Default)]
pub struct Capture(Arc<Mutex<Vec<u8>>>);

impl Capture {
    pub fn text(&self) -> String {
        String::from_utf8(self.0.lock().unwrap().clone()).unwrap()
    }

    /// Every line, parsed as JSON (what Crok Desktop reads from `crok remote … --json`).
    pub fn events(&self) -> Vec<Value> {
        self.text()
            .lines()
            .map(|line| {
                serde_json::from_str(line).unwrap_or_else(|error| panic!("{line:?}: {error}"))
            })
            .collect()
    }

    pub fn boxed(&self) -> Box<dyn Write + Send> {
        Box::new(self.clone())
    }
}

impl Write for Capture {
    fn write(&mut self, bytes: &[u8]) -> std::io::Result<usize> {
        self.0.lock().unwrap().extend_from_slice(bytes);
        Ok(bytes.len())
    }

    fn flush(&mut self) -> std::io::Result<()> {
        Ok(())
    }
}

/// The environment variables that steer remote control; each test starts without them.
pub const REMOTE_ENVS: [&str; 6] = [
    "CROK_REMOTE_URL",
    "GROK_REMOTE_URL",
    "CROK_REMOTE_CONTROL",
    "GROK_REMOTE_CONTROL",
    "CROK_REMOTE_BRIDGE",
    "GROK_REMOTE_BRIDGE",
];

static LOCK: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

/// `$CROK_HOME` (`GROK_HOME` by the time crok reads it) of this test binary. crok reads it once per process, so it
/// is one folder, emptied by each test that uses it. Under the target folder, so nothing is left in /tmp.
pub fn home() -> &'static Path {
    static HOME: std::sync::OnceLock<PathBuf> = std::sync::OnceLock::new();
    HOME.get_or_init(|| {
        let home = Path::new(env!("CARGO_TARGET_TMPDIR"))
            .join(format!("crok-remote-{}-home", env!("CARGO_CRATE_NAME")));
        let _ = std::fs::remove_dir_all(&home);
        std::fs::create_dir_all(&home).unwrap();
        // SAFETY: set once, before anything in this binary resolves the home.
        unsafe { std::env::set_var("GROK_HOME", &home) };
        home
    })
}

/// Exclusive use of the home and the environment, both emptied, for one test.
pub struct Home {
    _guard: tokio::sync::MutexGuard<'static, ()>,
    pub path: &'static Path,
}

impl Home {
    pub async fn take() -> Self {
        let guard = LOCK.lock().await;
        let path = home();
        for entry in std::fs::read_dir(path).unwrap().flatten() {
            let _ = std::fs::remove_dir_all(entry.path());
            let _ = std::fs::remove_file(entry.path());
        }
        // SAFETY: under LOCK; the tests that read these variables all hold it.
        unsafe {
            for name in REMOTE_ENVS {
                std::env::remove_var(name);
            }
        }
        Self {
            _guard: guard,
            path,
        }
    }

    /// Sets an environment variable until the next test takes the home.
    pub fn set_env(&self, name: &str, value: &str) {
        // SAFETY: under LOCK.
        unsafe { std::env::set_var(name, value) };
    }

    pub fn config(&self, text: &str) {
        std::fs::write(self.path.join("config.toml"), text).unwrap();
    }

    /// This build's credentials file.
    pub fn credentials_path(&self) -> PathBuf {
        crok_remote::credentials::path()
    }

    pub fn saved(&self) -> Option<crok_remote::Credentials> {
        crok_remote::credentials::load_from(&self.credentials_path()).unwrap()
    }

    /// Saves a sign-in to `server` as if `crok remote login` had.
    pub fn sign_in(
        &self,
        server: &str,
        device_id: &str,
        refresh_token: &str,
    ) -> crok_remote::Credentials {
        let credentials = crok_remote::Credentials {
            server: server.to_string(),
            device_id: device_id.to_string(),
            refresh_token: refresh_token.to_string(),
            device_name: "Test Computer".to_string(),
            account: crok_remote::credentials::Account {
                name: Some("Ada Lovelace".into()),
                email: Some("ada@example.com".into()),
                image_url: None,
            },
            linked_at: 1_700_000_000_000,
        };
        crok_remote::credentials::save(&credentials).unwrap();
        credentials
    }
}
