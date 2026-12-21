//! End-to-end checks of `crok agent stdio`, the Agent Client Protocol (JSON-RPC over stdin/stdout)
//! that editors drive crok with: the handshake, a prompt streamed back as `session/update`
//! notifications, permission requests answered by the client, cancelling a turn mid-stream,
//! reloading a saved session in a new process, protocol errors, a clean exit when stdin closes, and
//! usage reports that survive Crok Desktop killing the agent.
//! Runs on macOS, Linux and Windows (where the agent's shell is PowerShell).

mod common;

use std::path::Path;
use std::time::{Duration, Instant};

use common::*;
use serde_json::{Value, json};

/// How long one JSON-RPC exchange may take.
const RPC_TIMEOUT: Duration = Duration::from_secs(60);

/// How the client answers `session/request_permission`.
#[derive(Clone, Copy, Debug)]
enum Answer {
    AllowOnce,
    RejectOnce,
}

impl Answer {
    fn kind(self) -> &'static str {
        match self {
            Self::AllowOnce => "allow_once",
            Self::RejectOnce => "reject_once",
        }
    }
}

/// A minimal ACP client over a running `crok agent stdio`.
struct Acp {
    agent: Running,
    next_id: u64,
    /// Every message the agent sent, in order.
    seen: Vec<Value>,
    answer: Answer,
    /// Permission requests the agent made.
    permission_requests: Vec<Value>,
}

impl Acp {
    fn start(sandbox: &Sandbox) -> Self {
        Self {
            agent: Running::spawn(sandbox.command(&["agent", "stdio"])),
            next_id: 1,
            seen: Vec::new(),
            answer: Answer::RejectOnce,
            permission_requests: Vec::new(),
        }
    }

    fn send(&mut self, message: &Value) {
        self.agent.write_line(&message.to_string());
    }

    /// Send a request; returns its id.
    fn send_request(&mut self, method: &str, params: Value) -> u64 {
        let id = self.next_id;
        self.next_id += 1;
        self.send(&json!({"jsonrpc": "2.0", "id": id, "method": method, "params": params}));
        id
    }

    fn notify(&mut self, method: &str, params: Value) {
        self.send(&json!({"jsonrpc": "2.0", "method": method, "params": params}));
    }

    /// Read messages until one matches `pred`, answering the agent's own requests on the way.
    fn wait_for(&mut self, what: &str, pred: impl Fn(&Value) -> bool) -> Value {
        let deadline = Instant::now() + RPC_TIMEOUT;
        loop {
            let left = deadline.saturating_duration_since(Instant::now());
            let Some(line) = self.agent.next_line(left) else {
                panic!(
                    "no {what} from crok within {RPC_TIMEOUT:?}\nlast messages:\n{}\nstderr:\n{}",
                    self.recent(8),
                    tail(&self.agent.stderr(), 4000)
                );
            };
            let message: Value = serde_json::from_str(&line)
                .unwrap_or_else(|e| panic!("crok wrote a non-JSON line on stdout ({e}): {line}"));
            assert_eq!(message["jsonrpc"], "2.0", "{message}");
            self.handle_agent_request(&message);
            self.seen.push(message.clone());
            if pred(&message) {
                return message;
            }
        }
    }

    fn handle_agent_request(&mut self, message: &Value) {
        let (Some(method), Some(id)) = (message["method"].as_str(), message.get("id")) else {
            return;
        };
        let id = id.clone();
        if method == "session/request_permission" {
            self.permission_requests.push(message.clone());
            let options = message["params"]["options"]
                .as_array()
                .cloned()
                .unwrap_or_default();
            let option = options
                .iter()
                .find(|option| option["kind"] == self.answer.kind())
                .unwrap_or_else(|| panic!("no {:?} option offered: {message}", self.answer));
            let reply = json!({"jsonrpc": "2.0", "id": id, "result": {
                "outcome": {"outcome": "selected", "optionId": option["optionId"]}}});
            self.send(&reply);
        } else {
            // This client offers no fs or terminal capabilities.
            let reply = json!({"jsonrpc": "2.0", "id": id,
                               "error": {"code": -32601, "message": "Method not found"}});
            self.send(&reply);
        }
    }

    /// The response to request `id` (its `result` or `error` object, as sent).
    fn response(&mut self, id: u64) -> Value {
        self.wait_for(&format!("response to request {id}"), |message| {
            message.get("method").is_none() && message["id"] == id
        })
    }

    /// Send a request and return its `result`, failing the test on an error response.
    fn call(&mut self, method: &str, params: Value) -> Value {
        let id = self.send_request(method, params);
        let response = self.response(id);
        assert!(
            response.get("error").is_none(),
            "{method} failed: {response}\nstderr:\n{}",
            tail(&self.agent.stderr(), 4000)
        );
        response["result"].clone()
    }

    /// Send a request that must fail; returns its `error` object.
    fn call_err(&mut self, method: &str, params: Value) -> Value {
        let id = self.send_request(method, params);
        let response = self.response(id);
        assert!(
            response.get("result").is_none(),
            "{method} should have failed: {response}"
        );
        response["error"].clone()
    }

    fn initialize(&mut self) -> Value {
        self.call(
            "initialize",
            json!({
                "protocolVersion": 1,
                "clientCapabilities": {
                    "fs": {"readTextFile": false, "writeTextFile": false},
                    "terminal": false,
                },
                "clientInfo": {"name": "crok-e2e", "version": "0"},
            }),
        )
    }

    fn new_session(&mut self, cwd: &Path) -> String {
        let result = self.call(
            "session/new",
            json!({"cwd": cwd.display().to_string(), "mcpServers": []}),
        );
        result["sessionId"]
            .as_str()
            .unwrap_or_else(|| panic!("session/new without sessionId: {result}"))
            .to_owned()
    }

    fn send_prompt(&mut self, session: &str, text: &str) -> u64 {
        self.send_request(
            "session/prompt",
            json!({"sessionId": session, "prompt": [{"type": "text", "text": text}]}),
        )
    }

    /// Run one prompt to the end; returns its stop reason.
    fn prompt(&mut self, session: &str, text: &str) -> String {
        let id = self.send_prompt(session, text);
        let response = self.response(id);
        assert!(
            response.get("error").is_none(),
            "session/prompt failed: {response}"
        );
        response["result"]["stopReason"]
            .as_str()
            .unwrap_or_else(|| panic!("prompt result without stopReason: {response}"))
            .to_owned()
    }

    /// The `session/update` payloads seen so far for `session`, of the given kind.
    fn updates(&self, session: &str, kind: &str) -> Vec<Value> {
        self.seen
            .iter()
            .filter(|message| {
                message["method"] == "session/update"
                    && message["params"]["sessionId"] == session
                    && message["params"]["update"]["sessionUpdate"] == kind
            })
            .map(|message| message["params"]["update"].clone())
            .collect()
    }

    /// The text of every `kind` chunk for `session`, joined.
    fn chunk_text(&self, session: &str, kind: &str) -> String {
        self.updates(session, kind)
            .iter()
            .filter_map(|update| update["content"]["text"].as_str())
            .collect()
    }

    /// Forget what was seen so far (to read one turn's updates on their own).
    fn clear(&mut self) {
        self.seen.clear();
    }

    fn recent(&self, n: usize) -> String {
        let start = self.seen.len().saturating_sub(n);
        self.seen[start..]
            .iter()
            .map(|message| {
                let text = message.to_string();
                text.chars().take(400).collect::<String>()
            })
            .collect::<Vec<_>>()
            .join("\n")
    }

    /// Close stdin and expect crok to exit 0 by itself.
    fn finish(mut self) {
        self.agent.close_stdin();
        let code = self.agent.wait_exit(Duration::from_secs(30));
        assert_eq!(
            code,
            Some(0),
            "crok agent stdio should exit 0 once stdin closes\nstderr:\n{}",
            tail(&self.agent.stderr(), 4000)
        );
    }
}

/// initialize → session/new → session/prompt: the answer arrives as `agent_message_chunk` updates,
/// the prompt ends with `end_turn`, and crok exits 0 when the client closes stdin.
#[test]
fn prompt_streams_message_chunks_and_ends_turn() {
    let model = MockModel::echo();
    let sandbox = Sandbox::with_model(&model);
    let mut acp = Acp::start(&sandbox);

    let init = acp.initialize();
    assert_eq!(init["protocolVersion"], 1, "{init}");
    assert_eq!(init["agentCapabilities"]["loadSession"], true, "{init}");
    let methods: Vec<&str> = init["authMethods"]
        .as_array()
        .map(|methods| methods.iter().filter_map(|m| m["id"].as_str()).collect())
        .unwrap_or_default();
    assert!(methods.contains(&"xai.api_key"), "{init}");
    acp.call("authenticate", json!({"methodId": "xai.api_key"}));

    let session = acp.new_session(&sandbox.project);
    let stop = acp.prompt(&session, "hello over acp");
    assert_eq!(stop, "end_turn");
    let chunks = acp.updates(&session, "agent_message_chunk");
    assert!(
        chunks.len() > 1,
        "the answer should stream in pieces: {chunks:?}"
    );
    assert_eq!(
        acp.chunk_text(&session, "agent_message_chunk"),
        "Echo: hello over acp"
    );

    let calls = model.agent_requests();
    assert_eq!(calls.len(), 1, "one prompt, one agent turn");
    assert_eq!(
        calls[0].http.header("authorization"),
        Some("Bearer e2e-test-key")
    );
    assert!(
        sandbox.session_dir(&session).is_some(),
        "session {session} not saved under CROK_HOME"
    );
    acp.finish();
    sandbox.assert_offline();
}

/// A tool that needs permission makes crok ask the client; a rejection fails the tool call and
/// ends the turn as cancelled without running it, an approval runs it and the turn finishes.
#[test]
fn permission_requests_follow_the_client_answer() {
    let sandbox = Sandbox::new();
    let marker = sandbox.project.join("marker.txt");
    let command = format!("echo marker > '{}'", marker.display());
    let model = MockModel::start(move |request| {
        if !request.is_agent_turn() {
            return ModelTurn::text("Mock title");
        }
        if request.last_role() == Some("tool") {
            let result = request.tool_results().pop().unwrap_or_default();
            return ModelTurn::text(format!("TOOL RESULT >>> {result}"));
        }
        let args = request.tool_args("run_terminal_command", json!({"command": command}));
        ModelTurn::tool("run_terminal_command", args)
    });
    sandbox.write_config(&model_config(&model.base_url(), ""));
    let mut acp = Acp::start(&sandbox);
    acp.initialize();
    let session = acp.new_session(&sandbox.project);

    acp.answer = Answer::RejectOnce;
    let stop = acp.prompt(&session, "write the marker file");
    assert_eq!(stop, "cancelled", "a rejected tool ends the turn");
    assert_eq!(acp.permission_requests.len(), 1, "one permission request");
    let request = &acp.permission_requests[0]["params"];
    assert_eq!(request["sessionId"], session.as_str());
    let kinds: Vec<&str> = request["options"]
        .as_array()
        .map(|options| options.iter().filter_map(|o| o["kind"].as_str()).collect())
        .unwrap_or_default();
    for kind in ["allow_once", "allow_always", "reject_once"] {
        assert!(kinds.contains(&kind), "missing {kind} option: {request}");
    }
    assert!(
        request["toolCall"].to_string().contains("marker.txt"),
        "the request should show the command: {request}"
    );
    let failed = acp
        .updates(&session, "tool_call_update")
        .into_iter()
        .any(|update| update["status"] == "failed");
    assert!(
        failed,
        "the rejected tool call should be reported as failed"
    );
    assert!(!marker.exists(), "a rejected command must not run");
    assert_eq!(
        model.agent_calls(),
        1,
        "the turn ends without asking the model again"
    );

    acp.clear();
    acp.answer = Answer::AllowOnce;
    let stop = acp.prompt(&session, "write the marker file");
    assert_eq!(stop, "end_turn");
    assert_eq!(acp.permission_requests.len(), 2, "allow-once asks again");
    assert_eq!(
        read_lf(&marker).as_deref(),
        Some("marker\n"),
        "an approved command runs in the project"
    );
    let completed = acp
        .updates(&session, "tool_call_update")
        .into_iter()
        .any(|update| update["status"] == "completed");
    assert!(completed, "the approved tool call should complete");
    assert!(
        acp.chunk_text(&session, "agent_message_chunk")
            .starts_with("TOOL RESULT >>>"),
        "the model's answer after the tool should stream back"
    );
    acp.finish();
    sandbox.assert_offline();
}

/// `session/cancel` while the model is still streaming ends the prompt with `cancelled` at once,
/// and the session takes the next prompt normally.
#[test]
fn cancel_stops_a_streaming_turn() {
    let model = MockModel::start(|request| {
        if !request.is_agent_turn() {
            return ModelTurn::text("Mock title");
        }
        let query = query_line(&request.user_query());
        if query.contains("slow") {
            let pieces: Vec<String> = (0..80).map(|i| format!("word{i} ")).collect();
            return ModelTurn::Http(streamed_text(&pieces, Duration::from_millis(250)));
        }
        ModelTurn::text(format!("Echo: {query}"))
    });
    let sandbox = Sandbox::with_model(&model);
    let mut acp = Acp::start(&sandbox);
    acp.initialize();
    let session = acp.new_session(&sandbox.project);

    let id = acp.send_prompt(&session, "answer slow please");
    acp.wait_for("first agent_message_chunk", |message| {
        message["params"]["update"]["sessionUpdate"] == "agent_message_chunk"
    });
    let cancelled_at = Instant::now();
    acp.notify("session/cancel", json!({"sessionId": session}));
    let response = acp.response(id);
    assert_eq!(response["result"]["stopReason"], "cancelled", "{response}");
    assert!(
        cancelled_at.elapsed() < Duration::from_secs(10),
        "cancel took {:?}; the stream alone would run ~20s",
        cancelled_at.elapsed()
    );
    let streamed = acp.updates(&session, "agent_message_chunk").len();
    assert!(
        streamed < 40,
        "the stream should stop early, got {streamed} chunks"
    );

    acp.clear();
    assert_eq!(acp.prompt(&session, "are you still there"), "end_turn");
    assert_eq!(
        acp.chunk_text(&session, "agent_message_chunk"),
        "Echo: are you still there"
    );
    acp.finish();
    sandbox.assert_offline();
}

/// A session saved by one `crok agent stdio` loads in the next: `session/load` replays the earlier
/// prompt and answer, and a new prompt sends the old turns to the model as history.
#[test]
fn session_load_replays_history_in_a_new_process() {
    let model = MockModel::echo();
    let sandbox = Sandbox::with_model(&model);

    let mut first = Acp::start(&sandbox);
    first.initialize();
    let session = first.new_session(&sandbox.project);
    assert_eq!(first.prompt(&session, "remember PELICAN-42"), "end_turn");
    first.finish();

    let mut second = Acp::start(&sandbox);
    second.initialize();
    second.call(
        "session/load",
        json!({"sessionId": session, "cwd": sandbox.project.display().to_string(), "mcpServers": []}),
    );
    assert!(
        second
            .chunk_text(&session, "user_message_chunk")
            .contains("remember PELICAN-42"),
        "the earlier prompt should be replayed: {}",
        second.recent(10)
    );
    assert_eq!(
        second.chunk_text(&session, "agent_message_chunk"),
        "Echo: remember PELICAN-42"
    );

    second.clear();
    assert_eq!(second.prompt(&session, "what did I say"), "end_turn");
    let last = model.agent_requests().pop();
    let history = last.expect("an agent turn after the load").body.to_string();
    assert!(
        history.contains("PELICAN-42") && history.contains("what did I say"),
        "the loaded history should reach the model: {history}"
    );
    second.finish();
    sandbox.assert_offline();
}

/// Unknown methods get -32601, a prompt for an unknown session gets -32602, loading a session that
/// does not exist fails, and the agent keeps serving afterwards.
#[test]
fn protocol_errors_are_reported_and_survived() {
    let model = MockModel::echo();
    let sandbox = Sandbox::with_model(&model);
    let mut acp = Acp::start(&sandbox);
    acp.initialize();

    let error = acp.call_err("no/such/method", json!({}));
    assert_eq!(error["code"], -32601, "{error}");

    let error = acp.call_err(
        "session/prompt",
        json!({"sessionId": "no-such-session", "prompt": [{"type": "text", "text": "hi"}]}),
    );
    assert_eq!(error["code"], -32602, "{error}");

    let error = acp.call_err(
        "session/load",
        json!({"sessionId": "00000000-0000-7000-8000-000000000000",
               "cwd": sandbox.project.display().to_string(), "mcpServers": []}),
    );
    assert!(error["code"].is_i64(), "{error}");

    let session = acp.new_session(&sandbox.project);
    assert_eq!(acp.prompt(&session, "still serving"), "end_turn");
    assert_eq!(
        acp.chunk_text(&session, "agent_message_chunk"),
        "Echo: still serving"
    );
    assert_eq!(
        model.agent_calls(),
        1,
        "failed requests never reach the model"
    );
    acp.finish();
    sandbox.assert_offline();
}

/// Ends the agent the way Crok Desktop does (`killTree` in `desktop/windows/src/main/harness-host.ts`):
/// the whole process tree by force on Windows, the process itself elsewhere.
fn kill_as_desktop_does(pid: u32) {
    let pid = pid.to_string();
    let (program, args) = if cfg!(windows) {
        ("taskkill", vec!["/pid", &pid, "/T", "/F"])
    } else {
        ("kill", vec!["-TERM", &pid])
    };
    let killed = std::process::Command::new(program)
        .args(args)
        .output()
        .unwrap_or_else(|e| panic!("{program}: {e}"));
    assert!(killed.status.success(), "{program}: {killed:?}");
}

/// Crok Desktop's model calls reach Agent Observability with their token usage, tagged as the
/// desktop's, and closing the conversation does not lose the ones still waiting to be sent.
#[test]
fn desktop_usage_is_reported_even_when_the_agent_is_killed() {
    if !node_on_path() {
        eprintln!("skipped: no Node 20+ on PATH, and this test must not download one");
        return;
    }
    let stack = MockHttp::start(|request| {
        let ids: Vec<Value> = request
            .json()
            .and_then(|body| body["generations"].as_array().cloned())
            .unwrap_or_default()
            .iter()
            .map(|generation| json!({"generationId": generation["id"], "accepted": true}))
            .collect();
        HttpReply::json(json!({"results": ids}))
    });
    let model = MockModel::echo();
    let mut sandbox = Sandbox::with_model(&model);
    let config = model_config(&model.base_url(), "")
        .replace("agent_observability = false", "agent_observability = true");
    sandbox.write_config(&config);
    sandbox.remove_env("CROK_AGENT_OBSERVABILITY");
    std::fs::write(
        sandbox.crok_home.join("agento11y.env"),
        format!(
            "AGENTO11Y_ENDPOINT={0}\nOTEL_EXPORTER_OTLP_ENDPOINT={0}\n",
            stack.url()
        ),
    )
    .expect("write agento11y.env");
    let log = || {
        std::fs::read_to_string(sandbox.crok_home.join("logs").join("agento11y.log"))
            .unwrap_or_default()
    };
    let wait_for_log = |text: &str| {
        let deadline = Instant::now() + Duration::from_secs(60);
        while !log().contains(text) {
            assert!(Instant::now() < deadline, "no {text:?} in:\n{}", log());
            std::thread::sleep(Duration::from_millis(50));
        }
    };

    let mut acp = Acp::start(&sandbox);
    acp.call(
        "initialize",
        json!({
            "protocolVersion": 1,
            "clientInfo": {"name": "grok-desktop", "title": "Crok Desktop", "version": "0.0.0"},
            "clientCapabilities": {"fs": {"readTextFile": false, "writeTextFile": false}, "terminal": false},
        }),
    );
    let session = acp.new_session(&sandbox.project);
    assert_eq!(acp.prompt(&session, "first"), "end_turn");
    wait_for_log("INFO started: pid ");
    assert_eq!(acp.prompt(&session, "second"), "end_turn");
    // The record leaves crok for the bridge's pipe right after the turn.
    std::thread::sleep(Duration::from_millis(500));
    kill_as_desktop_does(acp.agent.pid());
    wait_for_log("INFO stopping (stdin closed)");
    wait_for_log("INFO stopped");

    let turns: Vec<Value> = stack
        .requests_to("/api/v1/generations:export")
        .iter()
        .filter_map(HttpRequest::json)
        .flat_map(|body| body["generations"].as_array().cloned().unwrap_or_default())
        .filter(|generation| {
            generation["conversation_id"] == session.as_str()
                && generation["tags"]["call_kind"] == "turn"
        })
        .collect();
    assert_eq!(turns.len(), 2, "one report per turn: {turns:#?}\n{}", log());
    for turn in &turns {
        assert_eq!(turn["tags"]["surface"], "desktop", "{turn}");
        assert_eq!(turn["model"]["name"], MOCK_MODEL_ID, "{turn}");
        assert_eq!(
            turn["usage"]["input_tokens"],
            MOCK_PROMPT_TOKENS.to_string(),
            "{turn}"
        );
        assert_eq!(
            turn["usage"]["output_tokens"],
            MOCK_COMPLETION_TOKENS.to_string(),
            "{turn}"
        );
    }
    sandbox.assert_offline();
}
