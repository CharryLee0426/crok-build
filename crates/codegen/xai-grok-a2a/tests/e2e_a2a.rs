//! End-to-end tests: the real `A2aClient` talking to a real `A2aServerHandle` over a loopback
//! socket. Discovery, blocking and streaming sends, the task lifecycle (submitted → working →
//! completed / failed / canceled / input-required), artifacts of every part kind, both
//! transports, authentication and shutdown.

mod common;

use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use common::{ScriptedExecutor, WAIT, artifact, text_artifact, until_canceled};
use futures::StreamExt;
use serde_json::json;
use xai_grok_a2a::a2a::types::{
    MessageSendConfiguration, MessageSendParams, SendMessageResult, StreamEvent,
};
use xai_grok_a2a::a2a::{A2aAuth, A2aTaskExecutor};
use xai_grok_a2a::{
    A2aClient, A2aError, A2aServerConfig, A2aServerHandle, FileContent, Message, Part, Task,
    TaskState, TransportProtocol,
};

async fn start(executor: Arc<dyn A2aTaskExecutor>, token: Option<&str>) -> A2aServerHandle {
    A2aServerHandle::start(
        A2aServerConfig {
            bind_addr: "127.0.0.1:0".into(),
            agent_name: "E2E Agent".into(),
            auth_token: token.map(str::to_owned),
            ..A2aServerConfig::default()
        },
        executor,
    )
    .await
    .unwrap()
}

fn base(server: &A2aServerHandle) -> String {
    format!("http://{}", server.local_addr)
}

fn params(text: &str) -> MessageSendParams {
    MessageSendParams {
        message: Message::user_text(text),
        configuration: None,
        metadata: Default::default(),
    }
}

fn expect_task(result: SendMessageResult) -> Task {
    match result {
        SendMessageResult::Task(task) => task,
        SendMessageResult::Message(m) => panic!("expected a task, got message {m:?}"),
    }
}

/// An executor that answers with text, data and file parts and a closing status message.
fn rich_executor() -> Arc<ScriptedExecutor> {
    ScriptedExecutor::new(|message, ctx| async move {
        let saw_caps = message.metadata.contains_key("a2uiRendererCapabilities");
        ctx.update_status(
            TaskState::Working,
            Some(Message::agent_text("on it")),
            false,
        );
        ctx.add_artifact(
            artifact(
                "report",
                vec![
                    Part::text(format!("Report for: {}", message.text_content())),
                    Part::data(json!({"lines": 42, "rendererCaps": saw_caps})),
                    Part::File {
                        file: FileContent {
                            name: Some("report.txt".into()),
                            mime_type: Some("text/plain".into()),
                            bytes: Some("aGVsbG8=".into()),
                            uri: None,
                        },
                        metadata: Default::default(),
                    },
                ],
            ),
            None,
            Some(true),
        );
        ctx.update_status(
            TaskState::Completed,
            Some(Message::agent_text("all done")),
            true,
        );
        Ok(())
    })
}

/// Discover the card, pick the JSON-RPC endpoint from it, send a blocking message and read
/// the finished task back with `tasks/get`.
#[tokio::test]
async fn discover_send_and_get_over_json_rpc() {
    let server = start(rich_executor(), None).await;
    let client = A2aClient::with_default_config().unwrap();
    let card = client
        .discover_agent_card(&base(&server), None)
        .await
        .unwrap();
    assert_eq!(card, server.agent_card);
    assert_eq!(card.name, "E2E Agent");
    let (endpoint, transport) = A2aClient::select_endpoint(&card);
    assert_eq!(endpoint, format!("{}/a2a/v1", base(&server)));
    assert_eq!(transport, TransportProtocol::JsonRpc);

    let task = expect_task(
        client
            .send_message(&endpoint, &transport, params("Q3 numbers"), None)
            .await
            .unwrap(),
    );
    assert_eq!(task.status.state, TaskState::Completed);
    assert_eq!(
        task.status.message.as_ref().unwrap().text_content(),
        "all done"
    );
    let parts = &task.artifacts[0].parts;
    assert_eq!(parts[0], Part::text("Report for: Q3 numbers"));
    assert_eq!(
        parts[1],
        Part::data(json!({"lines": 42, "rendererCaps": true}))
    );
    assert!(
        matches!(&parts[2], Part::File { file, .. } if file.bytes.as_deref() == Some("aGVsbG8="))
    );
    assert_eq!(task.summary_text(), "Report for: Q3 numbers");

    let texts: Vec<_> = task.history.iter().map(Message::text_content).collect();
    assert_eq!(texts, ["Q3 numbers", "on it", "all done"]);

    let fetched = client
        .get_task(&endpoint, &transport, &task.id, Some(1), None)
        .await
        .unwrap();
    assert_eq!(fetched.id, task.id);
    assert_eq!(fetched.history.len(), 1);
    assert_eq!(fetched.artifacts, task.artifacts);

    let err = client
        .get_task(&endpoint, &transport, "no-such-task", None, None)
        .await
        .unwrap_err();
    assert!(matches!(err, A2aError::Rpc { code: -32001, .. }), "{err}");
}

/// The same exchange over the HTTP+JSON binding the card also offers.
#[tokio::test]
async fn send_get_and_cancel_over_rest() {
    let server = start(rich_executor(), None).await;
    let client = A2aClient::with_default_config().unwrap();
    let card = client
        .discover_agent_card(&base(&server), None)
        .await
        .unwrap();
    let rest = card
        .additional_interfaces
        .iter()
        .find(|i| i.transport == TransportProtocol::HttpJson)
        .expect("card offers REST");
    let task = expect_task(
        client
            .send_message(&rest.url, &rest.transport, params("over rest"), None)
            .await
            .unwrap(),
    );
    assert_eq!(task.status.state, TaskState::Completed);
    let fetched = client
        .get_task(&rest.url, &rest.transport, &task.id, None, None)
        .await
        .unwrap();
    assert_eq!(fetched.summary_text(), "Report for: over rest");
    let canceled = client
        .cancel_task(&rest.url, &rest.transport, &task.id, None)
        .await
        .unwrap();
    assert_eq!(
        canceled.status.state,
        TaskState::Completed,
        "finished tasks stay finished"
    );
    let err = client
        .get_task(&rest.url, &rest.transport, "missing", None, None)
        .await
        .unwrap_err();
    assert!(
        matches!(err, A2aError::HttpStatus { status: 404, .. }),
        "{err}"
    );
}

fn describe(event: &StreamEvent) -> String {
    match event {
        StreamEvent::Task(t) => format!("task:{:?}", t.status.state),
        StreamEvent::StatusUpdate(s) => format!("status:{:?}:{}", s.status.state, s.is_final),
        StreamEvent::ArtifactUpdate(a) => format!(
            "artifact:{}:{:?}",
            a.artifact
                .parts
                .iter()
                .map(|p| match p {
                    Part::Text { text, .. } => text.clone(),
                    _ => String::new(),
                })
                .collect::<String>(),
            a.append
        ),
        StreamEvent::Message(m) => format!("message:{}", m.text_content()),
    }
}

async fn collect(
    stream: std::pin::Pin<Box<dyn futures::Stream<Item = Result<StreamEvent, A2aError>> + Send>>,
) -> Vec<StreamEvent> {
    tokio::time::timeout(WAIT, stream.map(Result::unwrap).collect())
        .await
        .expect("stream ends")
}

/// Streaming: every event arrives in the order the agent produced it, the stream ends after
/// the final status, and the stored task holds the appended artifact.
#[tokio::test]
async fn streaming_updates_arrive_in_order() {
    let executor = ScriptedExecutor::new(|_m, ctx| async move {
        for (i, word) in ["alpha ", "beta ", "gamma"].into_iter().enumerate() {
            ctx.add_artifact(text_artifact("words", word), Some(i > 0), Some(i == 2));
            tokio::time::sleep(Duration::from_millis(5)).await;
        }
        Ok(())
    });
    let server = start(executor, None).await;
    let client = A2aClient::with_default_config().unwrap();
    let card = client
        .discover_agent_card(&base(&server), None)
        .await
        .unwrap();
    let stream = client
        .stream_message(&card.url, params("stream it"), None)
        .await
        .unwrap();
    let events = collect(stream).await;
    let seen: Vec<_> = events.iter().map(describe).collect();
    assert_eq!(
        seen,
        [
            "task:Submitted",
            "status:Working:false",
            "artifact:alpha :Some(false)",
            "artifact:beta :Some(true)",
            "artifact:gamma:Some(true)",
            "status:Completed:true"
        ]
    );
    let StreamEvent::Task(first) = &events[0] else {
        unreachable!()
    };
    let stored = client
        .get_task(
            &card.url,
            &TransportProtocol::JsonRpc,
            &first.id,
            None,
            None,
        )
        .await
        .unwrap();
    assert_eq!(stored.artifacts.len(), 1);
    assert_eq!(stored.summary_text(), "alpha \n\nbeta \n\ngamma");
}

/// A failing agent: the stream ends with a final `failed` status whose message says why.
#[tokio::test]
async fn failure_is_reported_through_the_stream() {
    let executor = ScriptedExecutor::new(|_m, ctx| async move {
        ctx.update_status(
            TaskState::Working,
            Some(Message::agent_text("trying")),
            false,
        );
        Err(A2aError::Server("compiler crashed".into()))
    });
    let server = start(executor, None).await;
    let client = A2aClient::with_default_config().unwrap();
    let url = server.agent_card.url.clone();
    let events = collect(
        client
            .stream_message(&url, params("build"), None)
            .await
            .unwrap(),
    )
    .await;
    let StreamEvent::StatusUpdate(last) = events.last().unwrap() else {
        panic!("expected a final status");
    };
    assert_eq!(last.status.state, TaskState::Failed);
    assert!(last.is_final);
    assert!(
        last.status
            .message
            .as_ref()
            .unwrap()
            .text_content()
            .contains("compiler crashed")
    );
    let blocking = expect_task(
        client
            .send_message(&url, &TransportProtocol::JsonRpc, params("again"), None)
            .await
            .unwrap(),
    );
    assert_eq!(blocking.status.state, TaskState::Failed);
}

/// Canceling from the client ends a live stream with a final `canceled` status, the agent
/// observes the cancellation, and the task stays canceled.
#[tokio::test]
async fn cancel_ends_a_live_stream() {
    let noticed = Arc::new(AtomicBool::new(false));
    let flag = noticed.clone();
    let executor = ScriptedExecutor::new(move |_m, ctx| {
        let flag = flag.clone();
        async move {
            ctx.add_artifact(text_artifact("progress", "started"), None, None);
            until_canceled(&ctx).await;
            flag.store(ctx.is_canceled(), Ordering::SeqCst);
            ctx.update_status(TaskState::Completed, None, true);
            Ok(())
        }
    });
    let server = start(executor.clone(), None).await;
    let client = A2aClient::with_default_config().unwrap();
    let url = server.agent_card.url.clone();
    let mut stream = client
        .stream_message(&url, params("long"), None)
        .await
        .unwrap();

    let mut task_id = None;
    let mut events = Vec::new();
    while let Some(event) = tokio::time::timeout(WAIT, stream.next()).await.unwrap() {
        let event = event.unwrap();
        if let StreamEvent::Task(t) = &event {
            task_id = Some(t.id.clone());
        }
        let started = matches!(&event, StreamEvent::ArtifactUpdate(_));
        events.push(event);
        if started {
            let id = task_id.clone().unwrap();
            let canceled = client
                .cancel_task(&url, &TransportProtocol::JsonRpc, &id, None)
                .await
                .unwrap();
            assert_eq!(canceled.status.state, TaskState::Canceled);
        }
    }
    let StreamEvent::StatusUpdate(last) = events.last().unwrap() else {
        panic!("expected a final status: {events:?}");
    };
    assert_eq!(last.status.state, TaskState::Canceled);
    assert!(last.is_final);

    let id = task_id.unwrap();
    assert_eq!(executor.cancels(), std::slice::from_ref(&id));
    tokio::time::sleep(Duration::from_millis(50)).await;
    assert!(noticed.load(Ordering::SeqCst));
    let stored = client
        .get_task(&url, &TransportProtocol::JsonRpc, &id, None, None)
        .await
        .unwrap();
    assert_eq!(stored.status.state, TaskState::Canceled);
}

/// A multi-turn task: the agent asks for input, the client answers on the same task and
/// context, and the task completes with the whole conversation in its history.
#[tokio::test]
async fn multi_turn_input_required() {
    let executor = ScriptedExecutor::new(|message, ctx| async move {
        match message.text_content().as_str() {
            "book a flight" => {
                ctx.update_status(
                    TaskState::InputRequired,
                    Some(Message::agent_text("Where to?")),
                    true,
                );
            }
            destination => {
                ctx.add_artifact(
                    text_artifact("ticket", &format!("Booked to {destination}")),
                    None,
                    None,
                );
            }
        }
        Ok(())
    });
    let server = start(executor, None).await;
    let client = A2aClient::with_default_config().unwrap();
    let url = server.agent_card.url.clone();
    let rpc = TransportProtocol::JsonRpc;
    let first = expect_task(
        client
            .send_message(&url, &rpc, params("book a flight"), None)
            .await
            .unwrap(),
    );
    assert_eq!(first.status.state, TaskState::InputRequired);
    assert_eq!(
        first.status.message.as_ref().unwrap().text_content(),
        "Where to?"
    );

    let mut answer = params("Lisbon");
    answer.message.task_id = Some(first.id.clone());
    answer.message.context_id = Some(first.context_id.clone());
    let done = expect_task(client.send_message(&url, &rpc, answer, None).await.unwrap());
    assert_eq!(done.id, first.id);
    assert_eq!(done.context_id, first.context_id);
    assert_eq!(done.status.state, TaskState::Completed);
    assert_eq!(done.summary_text(), "Booked to Lisbon");
    let texts: Vec<_> = done.history.iter().map(Message::text_content).collect();
    assert_eq!(texts, ["book a flight", "Where to?", "Lisbon"]);
}

/// A non-blocking send returns the submitted task at once; polling shows it complete.
#[tokio::test]
async fn non_blocking_send_and_poll() {
    let executor = ScriptedExecutor::new(|_m, ctx| async move {
        tokio::time::sleep(Duration::from_millis(50)).await;
        ctx.add_artifact(text_artifact("slow", "eventually"), None, None);
        Ok(())
    });
    let server = start(executor, None).await;
    let client = A2aClient::with_default_config().unwrap();
    let url = server.agent_card.url.clone();
    let rpc = TransportProtocol::JsonRpc;
    let mut p = params("go");
    p.configuration = Some(MessageSendConfiguration {
        blocking: Some(false),
        ..MessageSendConfiguration::default()
    });
    let submitted = expect_task(client.send_message(&url, &rpc, p, None).await.unwrap());
    assert_eq!(submitted.status.state, TaskState::Submitted);
    let deadline = tokio::time::Instant::now() + WAIT;
    loop {
        let task = client
            .get_task(&url, &rpc, &submitted.id, None, None)
            .await
            .unwrap();
        if task.status.state == TaskState::Completed {
            assert_eq!(task.summary_text(), "eventually");
            break;
        }
        assert!(tokio::time::Instant::now() < deadline, "never completed");
        tokio::time::sleep(Duration::from_millis(10)).await;
    }
}

/// A token-protected server: the card is public and declares bearer auth; calls without the
/// token are refused with 401, and a bearer token or an `X-API-Key` header is accepted.
#[tokio::test]
async fn authentication_end_to_end() {
    let server = start(ScriptedExecutor::echo("secure: "), Some("let-me-in")).await;
    let client = A2aClient::with_default_config().unwrap();
    let card = client
        .discover_agent_card(&base(&server), None)
        .await
        .unwrap();
    assert!(card.security_schemes.contains_key("bearerAuth"));
    let rpc = TransportProtocol::JsonRpc;

    let denied = client
        .send_message(&card.url, &rpc, params("x"), None)
        .await
        .unwrap_err();
    assert!(
        matches!(denied, A2aError::HttpStatus { status: 401, .. }),
        "{denied}"
    );
    let wrong = client
        .send_message(&card.url, &rpc, params("x"), Some(&A2aAuth::bearer("nope")))
        .await
        .unwrap_err();
    assert!(
        matches!(wrong, A2aError::HttpStatus { status: 401, .. }),
        "{wrong}"
    );
    assert!(matches!(
        client.stream_message(&card.url, params("x"), None).await,
        Err(A2aError::HttpStatus { status: 401, .. })
    ));

    let ok = expect_task(
        client
            .send_message(
                &card.url,
                &rpc,
                params("hi"),
                Some(&A2aAuth::bearer("let-me-in")),
            )
            .await
            .unwrap(),
    );
    assert_eq!(ok.summary_text(), "secure: hi");
    let mut api_key = A2aAuth::default();
    api_key
        .headers
        .insert("X-API-Key".into(), "let-me-in".into());
    let events = collect(
        client
            .stream_message(&card.url, params("s"), Some(&api_key))
            .await
            .unwrap(),
    )
    .await;
    assert!(
        matches!(events.last(), Some(StreamEvent::StatusUpdate(s)) if s.status.state == TaskState::Completed)
    );
}

/// Shutting the server down stops it serving; binding an address already in use is a clear
/// server error.
#[tokio::test]
async fn shutdown_and_bind_errors() {
    let mut server = start(ScriptedExecutor::echo(""), None).await;
    let addr = server.local_addr;
    let taken = A2aServerHandle::start(
        A2aServerConfig {
            bind_addr: addr.to_string(),
            ..A2aServerConfig::default()
        },
        ScriptedExecutor::echo(""),
    )
    .await;
    assert!(matches!(taken, Err(A2aError::Server(ref m)) if m.contains("failed to bind")));

    server.shutdown();
    server.shutdown(); // A second shutdown is harmless.
    let deadline = tokio::time::Instant::now() + WAIT;
    loop {
        // A fresh client each time, so no pooled connection outlives the server.
        let client = A2aClient::with_default_config().unwrap();
        if client
            .discover_agent_card(&format!("http://{addr}"), None)
            .await
            .is_err()
        {
            break;
        }
        assert!(
            tokio::time::Instant::now() < deadline,
            "server kept serving"
        );
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
}
