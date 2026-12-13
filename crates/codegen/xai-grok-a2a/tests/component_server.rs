//! Component tests for the A2A HTTP server: `a2a_router` mounted in-process on a loopback port
//! with scripted executors, exercised with raw HTTP requests (JSON-RPC, REST and SSE).

mod common;

use std::net::SocketAddr;
use std::sync::Arc;
use std::time::Duration;

use common::{
    ScriptedExecutor, WAIT, http, rpc, rpc_raw, send_params, serve, sse_events, text_artifact,
    until_canceled, wait_for_state,
};
use serde_json::{Value, json};
use tokio::sync::Notify;
use xai_grok_a2a::a2a::{A2aTaskExecutor, a2a_router};
use xai_grok_a2a::{A2aError, A2aServerConfig, AgentCard, Message, TaskState};

fn card_for(addr: SocketAddr, token: Option<&str>) -> AgentCard {
    A2aServerConfig {
        agent_name: "Component Agent".into(),
        auth_token: token.map(str::to_owned),
        ..A2aServerConfig::default()
    }
    .build_agent_card(addr)
}

/// Mount the router with `executor` and return the server's base URL and JSON-RPC URL.
async fn start(executor: Arc<dyn A2aTaskExecutor>, token: Option<&str>) -> (String, String) {
    // The card must name the real port, so bind first and build the router afterwards.
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    let router = a2a_router(card_for(addr, token), executor, token.map(str::to_owned));
    tokio::spawn(async move { axum::serve(listener, router).await.unwrap() });
    let base = format!("http://{addr}");
    let rpc_url = format!("{base}/a2a/v1");
    (base, rpc_url)
}

fn state_of(task: &Value) -> &str {
    task["status"]["state"].as_str().unwrap_or_default()
}

/// The Agent Card is served at the v0.3.0 well-known path, the legacy path and `/v1/card`,
/// identically and without authentication even when the server requires a token.
#[tokio::test]
async fn agent_card_is_discoverable_at_every_path() {
    let (base, _) = start(ScriptedExecutor::echo(""), Some("tok")).await;
    let mut cards = Vec::new();
    for path in [
        "/.well-known/agent-card.json",
        "/.well-known/agent.json",
        "/v1/card",
    ] {
        let resp = http().get(format!("{base}{path}")).send().await.unwrap();
        assert_eq!(resp.status(), 200, "{path}");
        assert!(
            resp.headers()["content-type"]
                .to_str()
                .unwrap()
                .starts_with("application/json")
        );
        cards.push(resp.json::<Value>().await.unwrap());
    }
    assert!(cards.windows(2).all(|w| w[0] == w[1]));
    let card: AgentCard = serde_json::from_value(cards[0].clone()).unwrap();
    assert_eq!(card.name, "Component Agent");
    assert_eq!(card.url, format!("{base}/a2a/v1"));
    assert!(card.security_schemes.contains_key("bearerAuth"));
    assert_eq!(cards[0]["protocolVersion"], "0.3.0");
}

/// Blocking `message/send` waits for the executor and returns the finished task with its
/// artifacts and history, echoing the request id whatever its JSON type.
#[tokio::test]
async fn blocking_send_returns_the_completed_task() {
    let (_, rpc_url) = start(ScriptedExecutor::echo("echo: "), None).await;
    for id in [json!(1), json!("req-a"), Value::Null] {
        let resp = rpc(&rpc_url, id.clone(), "message/send", send_params("hello")).await;
        assert_eq!(resp["jsonrpc"], "2.0");
        assert_eq!(resp["id"], id);
        assert!(resp.get("error").is_none(), "{resp}");
        let task = &resp["result"];
        assert_eq!(task["kind"], "task");
        assert_eq!(state_of(task), "completed");
        assert_eq!(task["artifacts"][0]["parts"][0]["text"], "echo: hello");
        assert_eq!(task["history"][0]["parts"][0]["text"], "hello");
        assert!(task["status"]["timestamp"].is_string());
    }
}

/// A non-blocking send returns at once with the submitted task, which later completes.
#[tokio::test]
async fn non_blocking_send_then_poll() {
    let gate = Arc::new(Notify::new());
    let opened = gate.clone();
    let executor = ScriptedExecutor::new(move |_m, ctx| {
        let gate = opened.clone();
        async move {
            gate.notified().await;
            ctx.add_artifact(text_artifact("late", "done"), None, None);
            Ok(())
        }
    });
    let (_, rpc_url) = start(executor, None).await;
    let mut params = send_params("later");
    params["configuration"] = json!({"blocking": false});
    let resp = rpc(&rpc_url, json!(1), "message/send", params).await;
    let task = &resp["result"];
    assert_eq!(state_of(task), "submitted");
    let id = task["id"].as_str().unwrap().to_string();

    gate.notify_one();
    let done = wait_for_state(&rpc_url, &id, "completed").await;
    assert_eq!(done["artifacts"][0]["parts"][0]["text"], "done");
}

/// `tasks/get` keeps only the newest `historyLength` messages and reports unknown tasks with
/// the A2A TaskNotFound code.
#[tokio::test]
async fn get_task_history_and_not_found() {
    let executor = ScriptedExecutor::new(|_m, ctx| async move {
        ctx.update_status(
            TaskState::Working,
            Some(Message::agent_text("thinking")),
            false,
        );
        ctx.update_status(
            TaskState::Completed,
            Some(Message::agent_text("answer")),
            true,
        );
        Ok(())
    });
    let (_, rpc_url) = start(executor, None).await;
    let task = rpc(&rpc_url, json!(1), "message/send", send_params("q")).await["result"].clone();
    let id = task["id"].as_str().unwrap();
    assert_eq!(task["history"].as_array().unwrap().len(), 3);

    let full = rpc(&rpc_url, json!(2), "tasks/get", json!({"id": id})).await;
    assert_eq!(full["result"]["history"].as_array().unwrap().len(), 3);
    let last = rpc(
        &rpc_url,
        json!(3),
        "tasks/get",
        json!({"id": id, "historyLength": 1}),
    )
    .await;
    let history = last["result"]["history"].as_array().unwrap();
    assert_eq!(history.len(), 1);
    assert_eq!(history[0]["parts"][0]["text"], "answer");
    let none = rpc(
        &rpc_url,
        json!(4),
        "tasks/get",
        json!({"id": id, "historyLength": 0}),
    )
    .await;
    assert!(none["result"].get("history").is_none(), "{none}");

    let missing = rpc(&rpc_url, json!(5), "tasks/get", json!({"id": "nope"})).await;
    assert_eq!(missing["error"]["code"], -32001);
    assert!(
        missing["error"]["message"]
            .as_str()
            .unwrap()
            .contains("nope")
    );
    assert_eq!(missing["id"], 5);
    assert!(missing.get("result").is_none());
}

/// Canceling a running task: the executor's cancel hook runs, the task is canceled, and the
/// executor sees it. Unknown tasks are TaskNotFound.
#[tokio::test]
async fn cancel_a_running_task() {
    let executor = ScriptedExecutor::new(|_m, ctx| async move {
        until_canceled(&ctx).await;
        Ok(())
    });
    let (_, rpc_url) = start(executor.clone(), None).await;
    let mut params = send_params("long job");
    params["configuration"] = json!({"blocking": false});
    let id = rpc(&rpc_url, json!(1), "message/send", params).await["result"]["id"]
        .as_str()
        .unwrap()
        .to_string();
    wait_for_state(&rpc_url, &id, "working").await;

    let canceled = rpc(&rpc_url, json!(2), "tasks/cancel", json!({"id": id})).await;
    assert_eq!(state_of(&canceled["result"]), "canceled");
    assert_eq!(executor.cancels(), std::slice::from_ref(&id));
    // The executor returns after noticing; the task stays canceled rather than completing.
    tokio::time::sleep(Duration::from_millis(50)).await;
    assert_eq!(
        state_of(&wait_for_state(&rpc_url, &id, "canceled").await),
        "canceled"
    );

    let missing = rpc(&rpc_url, json!(3), "tasks/cancel", json!({"id": "nope"})).await;
    assert_eq!(missing["error"]["code"], -32001);
}

/// Canceling a task that already finished leaves it as it was (the server answers with the
/// task rather than an error).
#[tokio::test]
async fn cancel_a_finished_task_leaves_it_unchanged() {
    let (_, rpc_url) = start(ScriptedExecutor::echo(""), None).await;
    let id = rpc(&rpc_url, json!(1), "message/send", send_params("x")).await["result"]["id"]
        .as_str()
        .unwrap()
        .to_string();
    let resp = rpc(&rpc_url, json!(2), "tasks/cancel", json!({"id": id})).await;
    assert_eq!(state_of(&resp["result"]), "completed");
}

/// Terminal states are final: an executor that ignores a cancellation and later reports
/// completion (or fails) must not move the task out of `canceled`.
#[tokio::test]
async fn a_canceled_task_stays_canceled() {
    let release = Arc::new(Notify::new());
    let gate = release.clone();
    let executor = ScriptedExecutor::new(move |_m, ctx| {
        let gate = gate.clone();
        async move {
            gate.notified().await;
            ctx.add_artifact(text_artifact("late", "too late"), None, None);
            ctx.update_status(
                TaskState::Completed,
                Some(Message::agent_text("done anyway")),
                true,
            );
            Err(A2aError::Server("and then it failed".into()))
        }
    });
    let (_, rpc_url) = start(executor, None).await;
    let mut params = send_params("x");
    params["configuration"] = json!({"blocking": false});
    let id = rpc(&rpc_url, json!(1), "message/send", params).await["result"]["id"]
        .as_str()
        .unwrap()
        .to_string();
    wait_for_state(&rpc_url, &id, "working").await;
    rpc(&rpc_url, json!(2), "tasks/cancel", json!({"id": id})).await;
    release.notify_one();
    tokio::time::sleep(Duration::from_millis(100)).await;
    let task = rpc(&rpc_url, json!(3), "tasks/get", json!({"id": id})).await["result"].clone();
    assert_eq!(state_of(&task), "canceled", "{task}");
}

/// An executor error fails the task with a status message that says why.
#[tokio::test]
async fn executor_errors_fail_the_task() {
    let executor =
        ScriptedExecutor::new(|_m, _ctx| async move { Err(A2aError::Server("disk full".into())) });
    let (_, rpc_url) = start(executor, None).await;
    let task = rpc(&rpc_url, json!(1), "message/send", send_params("x")).await["result"].clone();
    assert_eq!(state_of(&task), "failed");
    let reason = task["status"]["message"]["parts"][0]["text"]
        .as_str()
        .unwrap();
    assert!(
        reason.contains("Task execution failed") && reason.contains("disk full"),
        "{reason}"
    );
    assert_eq!(task["status"]["message"]["role"], "agent");
}

/// An executor that asks for input leaves the task `input-required` (the server must not mark
/// it completed when the executor returns), and a follow-up message on the same task id
/// resumes it with the history kept.
#[tokio::test]
async fn input_required_then_resume() {
    let executor = ScriptedExecutor::new(|message, ctx| async move {
        if message.text_content().contains("prod") {
            ctx.add_artifact(text_artifact("deploy", "deployed to prod"), None, None);
            Ok(())
        } else {
            ctx.update_status(
                TaskState::InputRequired,
                Some(Message::agent_text("Which environment?")),
                false,
            );
            Ok(())
        }
    });
    let (_, rpc_url) = start(executor, None).await;
    let first =
        rpc(&rpc_url, json!(1), "message/send", send_params("deploy")).await["result"].clone();
    assert_eq!(state_of(&first), "input-required", "{first}");
    let id = first["id"].as_str().unwrap().to_string();
    let context = first["contextId"].as_str().unwrap().to_string();

    tokio::time::sleep(Duration::from_millis(50)).await;
    let later = rpc(&rpc_url, json!(2), "tasks/get", json!({"id": id})).await["result"].clone();
    assert_eq!(state_of(&later), "input-required", "{later}");

    let mut follow_up = send_params("prod please");
    follow_up["message"]["taskId"] = json!(id);
    follow_up["message"]["contextId"] = json!(context);
    let done = rpc(&rpc_url, json!(3), "message/send", follow_up).await["result"].clone();
    assert_eq!(state_of(&done), "completed", "{done}");
    assert_eq!(done["id"], first["id"]);
    assert_eq!(done["contextId"], first["contextId"]);
    let texts: Vec<_> = done["history"]
        .as_array()
        .unwrap()
        .iter()
        .map(|m| m["parts"][0]["text"].as_str().unwrap().to_string())
        .collect();
    assert_eq!(texts, ["deploy", "Which environment?", "prod please"]);
}

/// `message/stream` answers with SSE: the submitted task first, then every status and
/// artifact event in order, all under the request's id, and the stream closes after the final
/// event.
#[tokio::test]
async fn stream_delivers_events_in_order_and_closes() {
    let executor = ScriptedExecutor::new(|_m, ctx| async move {
        for (i, chunk) in ["one ", "two ", "three"].iter().enumerate() {
            ctx.add_artifact(text_artifact("out", chunk), Some(i > 0), Some(i == 2));
            tokio::time::sleep(Duration::from_millis(5)).await;
        }
        Ok(())
    });
    let (_, rpc_url) = start(executor, None).await;
    let resp = http()
        .post(&rpc_url)
        .header("accept", "text/event-stream")
        .json(&json!({"jsonrpc": "2.0", "id": "s-1", "method": "message/stream", "params": send_params("go")}))
        .send()
        .await
        .unwrap();
    assert_eq!(resp.status(), 200);
    assert!(
        resp.headers()["content-type"]
            .to_str()
            .unwrap()
            .starts_with("text/event-stream")
    );
    let events = sse_events(resp, usize::MAX).await;
    assert!(
        events
            .iter()
            .all(|e| e["id"] == "s-1" && e["jsonrpc"] == "2.0")
    );
    let kinds: Vec<_> = events
        .iter()
        .map(|e| {
            let r = &e["result"];
            match r["kind"].as_str().unwrap() {
                "status-update" => format!("status:{}", r["status"]["state"].as_str().unwrap()),
                "artifact-update" => format!(
                    "artifact:{}",
                    r["artifact"]["parts"][0]["text"].as_str().unwrap()
                ),
                other => format!("{other}:{}", state_of(r)),
            }
        })
        .collect();
    assert_eq!(
        kinds,
        [
            "task:submitted",
            "status:working",
            "artifact:one ",
            "artifact:two ",
            "artifact:three",
            "status:completed"
        ]
    );
    let last = &events.last().unwrap()["result"];
    assert_eq!(last["final"], true);
    let task_id = events[0]["result"]["id"].clone();
    assert!(events[1..].iter().all(|e| e["result"]["taskId"] == task_id));
    assert_eq!(events[3]["result"]["append"], true);
    assert_eq!(events[4]["result"]["lastChunk"], true);
    let stored = wait_for_state(&rpc_url, task_id.as_str().unwrap(), "completed").await;
    assert_eq!(stored["artifacts"][0]["parts"].as_array().unwrap().len(), 3);
}

/// `tasks/resubscribe` re-attaches to a running task (current snapshot first, then live
/// events), answers a finished task with one snapshot, and reports unknown tasks as JSON.
#[tokio::test]
async fn resubscribe_to_running_and_finished_tasks() {
    let gate = Arc::new(Notify::new());
    let opened = gate.clone();
    let executor = ScriptedExecutor::new(move |_m, ctx| {
        let gate = opened.clone();
        async move {
            gate.notified().await;
            ctx.add_artifact(text_artifact("r", "after resubscribe"), None, None);
            Ok(())
        }
    });
    let (_, rpc_url) = start(executor, None).await;
    let mut params = send_params("x");
    params["configuration"] = json!({"blocking": false});
    let id = rpc(&rpc_url, json!(1), "message/send", params).await["result"]["id"]
        .as_str()
        .unwrap()
        .to_string();
    wait_for_state(&rpc_url, &id, "working").await;

    let resp = http()
        .post(&rpc_url)
        .json(&json!({"jsonrpc": "2.0", "id": 9, "method": "tasks/resubscribe", "params": {"id": id}}))
        .send()
        .await
        .unwrap();
    let reader = tokio::spawn(sse_events(resp, usize::MAX));
    tokio::time::sleep(Duration::from_millis(50)).await;
    gate.notify_one();
    let events = reader.await.unwrap();
    assert_eq!(events[0]["result"]["kind"], "task");
    assert_eq!(state_of(&events[0]["result"]), "working");
    assert_eq!(events[1]["result"]["kind"], "artifact-update");
    assert_eq!(
        events.last().unwrap()["result"]["status"]["state"],
        "completed"
    );
    assert!(events.iter().all(|e| e["id"] == 9));

    let finished = http()
        .post(&rpc_url)
        .json(&json!({"jsonrpc": "2.0", "id": 10, "method": "tasks/resubscribe", "params": {"id": id}}))
        .send()
        .await
        .unwrap();
    let events = sse_events(finished, usize::MAX).await;
    assert_eq!(events.len(), 1);
    assert_eq!(state_of(&events[0]["result"]), "completed");

    let missing = rpc(
        &rpc_url,
        json!(11),
        "tasks/resubscribe",
        json!({"id": "nope"}),
    )
    .await;
    assert_eq!(missing["error"]["code"], -32001);
}

/// Protocol errors are JSON-RPC error responses with the spec's codes: unparseable JSON is a
/// parse error with a null id, a non-request is an invalid request, a wrong version is invalid
/// (with the id echoed), unknown methods are not found and bad params are invalid params.
#[tokio::test]
async fn protocol_errors_use_json_rpc_codes() {
    let (_, rpc_url) = start(ScriptedExecutor::echo(""), None).await;
    let raw = |body: &'static str| {
        let url = rpc_url.clone();
        async move {
            let resp = http()
                .post(&url)
                .header("content-type", "application/json")
                .body(body)
                .send()
                .await
                .unwrap();
            let status = resp.status().as_u16();
            (status, resp.json::<Value>().await.unwrap())
        }
    };

    let (status, parse) = raw("{not json").await;
    assert_eq!(status, 200);
    assert_eq!(parse["error"]["code"], -32700, "{parse}");
    assert_eq!(parse["id"], Value::Null);

    for body in [r#"[]"#, r#"{"jsonrpc": "2.0", "id": 1}"#, r#""text""#] {
        let (_, invalid) = raw(body).await;
        assert_eq!(invalid["error"]["code"], -32600, "{body}: {invalid}");
    }

    let (_, version) = rpc_raw(
        &rpc_url,
        json!({"jsonrpc": "1.0", "id": "v", "method": "tasks/get", "params": {"id": "x"}}),
        &[],
    )
    .await;
    assert_eq!(version["error"]["code"], -32600);
    assert_eq!(version["id"], "v");

    let unknown = rpc(
        &rpc_url,
        json!(7),
        "tasks/pushNotificationConfig/set",
        json!({}),
    )
    .await;
    assert_eq!(unknown["error"]["code"], -32601);
    assert!(
        unknown["error"]["message"]
            .as_str()
            .unwrap()
            .contains("pushNotificationConfig")
    );
    assert_eq!(unknown["id"], 7);

    let (_, missing) = rpc_raw(
        &rpc_url,
        json!({"jsonrpc": "2.0", "id": 8, "method": "message/send"}),
        &[],
    )
    .await;
    assert_eq!(missing["error"]["code"], -32602);
    for (method, params) in [
        ("message/send", json!({"message": {"parts": []}})),
        ("message/stream", json!({"message": "hi"})),
        ("tasks/get", json!({"id": 1})),
        ("tasks/cancel", json!({})),
        ("tasks/resubscribe", json!([])),
    ] {
        let bad = rpc(&rpc_url, json!(9), method, params).await;
        assert_eq!(bad["error"]["code"], -32602, "{method}: {bad}");
    }

    // The root path is a JSON-RPC endpoint too; GET is not allowed on it.
    let root = rpc(
        &rpc_url.replace("/a2a/v1", "/"),
        json!(1),
        "nope",
        json!({}),
    )
    .await;
    assert_eq!(root["error"]["code"], -32601);
    let get = http().get(&rpc_url).send().await.unwrap();
    assert_eq!(get.status(), 405);
    let nowhere = http()
        .get(rpc_url.replace("/a2a/v1", "/nowhere"))
        .send()
        .await
        .unwrap();
    assert_eq!(nowhere.status(), 404);
}

/// `agent/getAuthenticatedExtendedCard` returns the card over JSON-RPC.
#[tokio::test]
async fn extended_card_over_json_rpc() {
    let (_, rpc_url) = start(ScriptedExecutor::echo(""), None).await;
    let resp = rpc(
        &rpc_url,
        json!(1),
        "agent/getAuthenticatedExtendedCard",
        Value::Null,
    )
    .await;
    assert_eq!(resp["result"]["name"], "Component Agent");
}

/// With a token, JSON-RPC and REST calls need it (Bearer or X-API-Key); refusals are HTTP 401,
/// with a JSON-RPC error body on the JSON-RPC endpoint.
#[tokio::test]
async fn token_protects_every_call_but_discovery() {
    let (base, rpc_url) = start(ScriptedExecutor::echo(""), Some("s3cret")).await;
    let body =
        json!({"jsonrpc": "2.0", "id": "a", "method": "message/send", "params": send_params("x")});

    let (status, denied) = rpc_raw(&rpc_url, body.clone(), &[]).await;
    assert_eq!(status, 401);
    assert_eq!(denied["error"]["code"], -32000);
    assert_eq!(denied["id"], "a");
    let (status, _) = rpc_raw(&rpc_url, body.clone(), &[("authorization", "Bearer wrong")]).await;
    assert_eq!(status, 401);

    for header in [("authorization", "Bearer s3cret"), ("x-api-key", "s3cret")] {
        let (status, ok) = rpc_raw(&rpc_url, body.clone(), &[header]).await;
        assert_eq!(status, 200, "{header:?}");
        assert_eq!(state_of(&ok["result"]), "completed");
    }

    for (method, path) in [
        ("POST", "/v1/message:send"),
        ("POST", "/v1/message:stream"),
        ("GET", "/v1/tasks"),
        ("GET", "/v1/tasks/x"),
        ("POST", "/v1/tasks/x:cancel"),
    ] {
        let req = match method {
            "GET" => http().get(format!("{base}{path}")),
            _ => http().post(format!("{base}{path}")).json(&send_params("x")),
        };
        assert_eq!(req.send().await.unwrap().status(), 401, "{method} {path}");
    }
}

/// The HTTP+JSON binding: send, list, get (with historyLength), cancel and stream, with 404s
/// for unknown tasks and actions.
#[tokio::test]
async fn rest_binding() {
    let gate = Arc::new(Notify::new());
    let opened = gate.clone();
    let executor = ScriptedExecutor::new(move |message, ctx| {
        let gate = opened.clone();
        async move {
            if message.text_content() == "wait" {
                gate.notified().await;
            }
            ctx.add_artifact(text_artifact("rest", "rest reply"), None, None);
            Ok(())
        }
    });
    let (base, _) = start(executor, None).await;
    let client = http();

    let task: Value = client
        .post(format!("{base}/v1/message:send"))
        .json(&send_params("hi"))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(state_of(&task), "completed");
    let id = task["id"].as_str().unwrap();

    let got: Value = client
        .get(format!("{base}/v1/tasks/{id}?historyLength=1"))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(got["id"], task["id"]);
    assert_eq!(got["history"].as_array().unwrap().len(), 1);

    let list: Value = client
        .get(format!("{base}/v1/tasks"))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(list["tasks"].as_array().unwrap().len(), 1);

    assert_eq!(
        client
            .get(format!("{base}/v1/tasks/nope"))
            .send()
            .await
            .unwrap()
            .status(),
        404
    );
    assert_eq!(
        client
            .post(format!("{base}/v1/tasks/nope:cancel"))
            .send()
            .await
            .unwrap()
            .status(),
        404
    );
    assert_eq!(
        client
            .post(format!("{base}/v1/tasks/{id}"))
            .send()
            .await
            .unwrap()
            .status(),
        404
    );
    assert_eq!(
        client
            .post(format!("{base}/v1/tasks/{id}:pause"))
            .send()
            .await
            .unwrap()
            .status(),
        404
    );

    let mut params = send_params("wait");
    params["configuration"] = json!({"blocking": false});
    let pending: Value = client
        .post(format!("{base}/v1/message:send"))
        .json(&params)
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(state_of(&pending), "submitted");
    let pending_id = pending["id"].as_str().unwrap();
    let canceled: Value = client
        .post(format!("{base}/v1/tasks/{pending_id}:cancel"))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(state_of(&canceled), "canceled");
    gate.notify_one();

    let stream = client
        .post(format!("{base}/v1/message:stream"))
        .json(&send_params("streamed"))
        .send()
        .await
        .unwrap();
    let events = sse_events(stream, usize::MAX).await;
    let first_task_id = events[0]["result"]["id"].clone();
    assert_eq!(
        events[0]["id"], first_task_id,
        "REST streams use the task id as the event id"
    );
    assert_eq!(
        events.last().unwrap()["result"]["status"]["state"],
        "completed"
    );
}

/// Many concurrent sends each get their own task and all complete.
#[tokio::test]
async fn concurrent_sends_are_independent() {
    let (_, rpc_url) = start(ScriptedExecutor::echo("#"), None).await;
    let calls = (0..16).map(|i| {
        let url = rpc_url.clone();
        async move { rpc(&url, json!(i), "message/send", send_params(&i.to_string())).await }
    });
    let results = tokio::time::timeout(WAIT, futures::future::join_all(calls))
        .await
        .unwrap();
    let mut ids = std::collections::HashSet::new();
    for (i, resp) in results.iter().enumerate() {
        assert_eq!(resp["id"], i);
        assert_eq!(state_of(&resp["result"]), "completed");
        assert_eq!(
            resp["result"]["artifacts"][0]["parts"][0]["text"],
            format!("#{i}")
        );
        ids.insert(resp["result"]["id"].as_str().unwrap().to_string());
    }
    assert_eq!(ids.len(), 16);
}

/// The router can be served by any listener; `serve` here proves the helper works with it.
#[tokio::test]
async fn router_serves_on_any_listener() {
    let addr = serve(a2a_router(
        card_for("127.0.0.1:9".parse().unwrap(), None),
        ScriptedExecutor::echo(""),
        None,
    ))
    .await;
    let card: AgentCard = http()
        .get(format!("http://{addr}/.well-known/agent-card.json"))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    // The card says what it was built with, not where it happens to be served.
    assert_eq!(card.url, "http://127.0.0.1:9/a2a/v1");
}

/// A stream ends when the task stops to wait for the client: the input-required update is the
/// final event, even if the executor did not mark it final.
#[tokio::test]
async fn stream_ends_when_input_is_required() {
    let executor = ScriptedExecutor::new(|_m, ctx| async move {
        ctx.update_status(
            TaskState::InputRequired,
            Some(Message::agent_text("Need a branch name")),
            false,
        );
        Ok(())
    });
    let (_, rpc_url) = start(executor, None).await;
    let resp = http()
        .post(&rpc_url)
        .json(&json!({"jsonrpc": "2.0", "id": 1, "method": "message/stream", "params": send_params("go")}))
        .send()
        .await
        .unwrap();
    let events = sse_events(resp, usize::MAX).await;
    let last = &events.last().unwrap()["result"];
    assert_eq!(last["status"]["state"], "input-required");
    assert_eq!(last["final"], true);
    let id = events[0]["result"]["id"].as_str().unwrap();
    tokio::time::sleep(Duration::from_millis(50)).await;
    assert_eq!(
        state_of(&rpc(&rpc_url, json!(2), "tasks/get", json!({"id": id})).await["result"]),
        "input-required"
    );
}
