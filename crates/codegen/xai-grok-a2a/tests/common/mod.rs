//! Helpers shared by the component and end-to-end tests: loopback servers, a scriptable task
//! executor, raw JSON-RPC calls and a small Server-Sent Events reader.
#![allow(
    dead_code,
    reason = "each test binary uses a different subset of these helpers"
)]

use std::collections::BTreeMap;
use std::future::Future;
use std::net::SocketAddr;
use std::pin::Pin;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use async_trait::async_trait;
use axum::body::Body;
use axum::http::{HeaderMap, Method, StatusCode, Uri};
use axum::response::Response;
use futures::StreamExt;
use serde_json::{Value, json};
use xai_grok_a2a::a2a::{A2aTaskExecutor, TaskExecutionContext};
use xai_grok_a2a::{A2aError, Artifact, Message, Part};

/// Upper bound for anything a test waits on, so a hang fails instead of stalling the suite.
pub const WAIT: Duration = Duration::from_secs(10);

/// A plain HTTP client for loopback test servers.
#[allow(
    clippy::disallowed_methods,
    reason = "test client that only connects to servers on 127.0.0.1"
)]
pub fn http() -> reqwest::Client {
    reqwest::Client::new()
}

/// Serve `router` on an ephemeral loopback port until the test's runtime ends.
pub async fn serve(router: axum::Router) -> SocketAddr {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    tokio::spawn(async move {
        axum::serve(listener, router).await.unwrap();
    });
    addr
}

type ExecFn = dyn Fn(Message, TaskExecutionContext) -> Pin<Box<dyn Future<Output = Result<(), A2aError>> + Send>>
    + Send
    + Sync;

/// An executor whose behaviour is the closure a test gives it. `cancels` records the task ids
/// the server asked it to cancel.
pub struct ScriptedExecutor {
    run: Box<ExecFn>,
    pub cancels: std::sync::Mutex<Vec<String>>,
}

impl ScriptedExecutor {
    pub fn new<F, Fut>(run: F) -> Arc<Self>
    where
        F: Fn(Message, TaskExecutionContext) -> Fut + Send + Sync + 'static,
        Fut: Future<Output = Result<(), A2aError>> + Send + 'static,
    {
        Arc::new(Self {
            run: Box::new(move |m, c| Box::pin(run(m, c))),
            cancels: std::sync::Mutex::new(Vec::new()),
        })
    }

    /// Replies with one text artifact `"<prefix><user text>"` and lets the server complete.
    pub fn echo(prefix: &'static str) -> Arc<Self> {
        Self::new(move |message, ctx| async move {
            ctx.add_artifact(
                text_artifact("echo", &format!("{prefix}{}", message.text_content())),
                None,
                Some(true),
            );
            Ok(())
        })
    }

    pub fn cancels(&self) -> Vec<String> {
        self.cancels.lock().unwrap().clone()
    }
}

#[async_trait]
impl A2aTaskExecutor for ScriptedExecutor {
    async fn execute(&self, message: Message, ctx: TaskExecutionContext) -> Result<(), A2aError> {
        (self.run)(message, ctx).await
    }

    async fn cancel(&self, task_id: &str) -> Result<(), A2aError> {
        self.cancels.lock().unwrap().push(task_id.to_string());
        Ok(())
    }
}

pub fn text_artifact(id: &str, text: &str) -> Artifact {
    artifact(id, vec![Part::text(text)])
}

pub fn artifact(id: &str, parts: Vec<Part>) -> Artifact {
    Artifact {
        artifact_id: id.to_string(),
        name: Some(id.to_string()),
        description: None,
        parts,
        metadata: BTreeMap::new(),
        extensions: Vec::new(),
    }
}

/// Wait until the executor sees its task canceled (or `WAIT` passes).
pub async fn until_canceled(ctx: &TaskExecutionContext) {
    let deadline = tokio::time::Instant::now() + WAIT;
    while !ctx.is_canceled() && tokio::time::Instant::now() < deadline {
        tokio::time::sleep(Duration::from_millis(5)).await;
    }
}

/// A `message/send`-style params object for a user text message.
pub fn send_params(text: &str) -> Value {
    json!({
        "message": {"role": "user", "messageId": uuid(), "parts": [{"kind": "text", "text": text}]}
    })
}

pub fn uuid() -> String {
    uuid::Uuid::new_v4().to_string()
}

/// POST a JSON-RPC request and return (HTTP status, body as JSON).
pub async fn rpc_raw(url: &str, body: Value, headers: &[(&str, &str)]) -> (u16, Value) {
    let mut req = http().post(url).json(&body);
    for (k, v) in headers {
        req = req.header(*k, *v);
    }
    let resp = tokio::time::timeout(WAIT, req.send())
        .await
        .unwrap()
        .unwrap();
    let status = resp.status().as_u16();
    let text = resp.text().await.unwrap();
    (
        status,
        serde_json::from_str(&text).unwrap_or(Value::String(text)),
    )
}

/// Call `method` with `params` and return the whole JSON-RPC response.
pub async fn rpc(url: &str, id: Value, method: &str, params: Value) -> Value {
    let (status, body) = rpc_raw(
        url,
        json!({"jsonrpc": "2.0", "id": id, "method": method, "params": params}),
        &[],
    )
    .await;
    assert_eq!(status, 200, "{body}");
    body
}

/// Read Server-Sent Events from `resp` until the stream ends or `max` events arrived, returning
/// each event's `data` parsed as JSON.
pub async fn sse_events(resp: reqwest::Response, max: usize) -> Vec<Value> {
    let mut events = Vec::new();
    let mut buffer = String::new();
    let mut body = resp.bytes_stream();
    let read = async {
        while let Some(chunk) = body.next().await {
            buffer.push_str(&String::from_utf8_lossy(&chunk.unwrap()));
            while let Some(end) = buffer.find("\n\n") {
                let block: String = buffer.drain(..end + 2).collect();
                let data: Vec<&str> = block
                    .lines()
                    .filter_map(|line| line.strip_prefix("data:"))
                    .map(str::trim_start)
                    .collect();
                if !data.is_empty() {
                    events.push(serde_json::from_str(&data.join("\n")).unwrap());
                    if events.len() >= max {
                        return;
                    }
                }
            }
        }
    };
    tokio::time::timeout(WAIT, read)
        .await
        .expect("SSE stream stalled");
    events
}

/// Poll `tasks/get` over JSON-RPC until the task's state is `state`.
pub async fn wait_for_state(rpc_url: &str, task_id: &str, state: &str) -> Value {
    let deadline = tokio::time::Instant::now() + WAIT;
    loop {
        let resp = rpc(rpc_url, json!("poll"), "tasks/get", json!({"id": task_id})).await;
        if resp["result"]["status"]["state"] == state {
            return resp["result"].clone();
        }
        assert!(
            tokio::time::Instant::now() < deadline,
            "task {task_id} never reached {state}: {resp}"
        );
        tokio::time::sleep(Duration::from_millis(10)).await;
    }
}

/// One request as the fake server saw it.
#[derive(Clone, Debug)]
pub struct Seen {
    pub method: Method,
    pub path: String,
    pub query: Option<String>,
    pub headers: HeaderMap,
    pub body: Value,
}

/// What the fake server answers: status, content type, body and an optional delay.
#[derive(Clone)]
pub struct Reply {
    pub status: u16,
    pub content_type: &'static str,
    pub body: String,
    pub delay: Duration,
}

impl Reply {
    pub fn json(body: Value) -> Self {
        Self::status_json(200, body)
    }

    pub fn status_json(status: u16, body: Value) -> Self {
        Self {
            status,
            content_type: "application/json",
            body: body.to_string(),
            delay: Duration::ZERO,
        }
    }

    pub fn sse(body: &str) -> Self {
        Self {
            status: 200,
            content_type: "text/event-stream",
            body: body.to_string(),
            delay: Duration::ZERO,
        }
    }

    pub fn text(status: u16, body: &str) -> Self {
        Self {
            status,
            content_type: "text/plain",
            body: body.to_string(),
            delay: Duration::ZERO,
        }
    }
}

type Script = dyn Fn(&Seen) -> Reply + Send + Sync;

pub struct Fake {
    pub base: String,
    pub seen: Arc<Mutex<Vec<Seen>>>,
}

impl Fake {
    pub async fn start(script: impl Fn(&Seen) -> Reply + Send + Sync + 'static) -> Self {
        let seen = Arc::new(Mutex::new(Vec::new()));
        let log = seen.clone();
        let script: Arc<Script> = Arc::new(script);
        let router = axum::Router::new().fallback(
            move |method: Method, uri: Uri, headers: HeaderMap, body: axum::body::Bytes| {
                let log = log.clone();
                let script = script.clone();
                async move {
                    let request = Seen {
                        method,
                        path: uri.path().to_string(),
                        query: uri.query().map(str::to_owned),
                        headers,
                        body: serde_json::from_slice(&body).unwrap_or(Value::Null),
                    };
                    let reply = script(&request);
                    log.lock().unwrap().push(request);
                    tokio::time::sleep(reply.delay).await;
                    Response::builder()
                        .status(StatusCode::from_u16(reply.status).unwrap())
                        .header("content-type", reply.content_type)
                        .body(Body::from(reply.body))
                        .unwrap()
                }
            },
        );
        let addr = serve(router).await;
        Self {
            base: format!("http://{addr}"),
            seen,
        }
    }

    pub fn seen(&self) -> Vec<Seen> {
        self.seen.lock().unwrap().clone()
    }

    pub fn paths(&self) -> Vec<String> {
        self.seen().into_iter().map(|s| s.path).collect()
    }
}
