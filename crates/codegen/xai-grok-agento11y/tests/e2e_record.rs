//! End to end: crok's public API ([`xai_grok_agento11y::install`]) with the committed bridge bundle
//! running on the machine's real Node, a model call made by the sampler actor against a fake model,
//! and a fake Agent Observability stack that must receive the generation, the trace and the
//! metrics with crok's attributes and credentials. Then the settings file is pointed at a second
//! stack while crok runs, and the next turn must go there.
//!
//! This binary installs the process-wide sink and sets `GROK_HOME`, so it holds a single test.
#![cfg(unix)]

mod support;

use std::time::Duration;

use support::{BASIC_AUTH, BUNDLE, FakeServer, TENANT, TOKEN};

const WAIT: Duration = Duration::from_secs(45);

#[test]
fn a_model_call_reaches_the_stack_as_a_generation_a_trace_and_metrics() {
    let Some(node) = support::node_on_path() else {
        eprintln!("skipped: no Node 20+ on PATH, and this test must not download one");
        return;
    };
    let home = tempfile::tempdir().unwrap();
    let home = home.path();
    // SAFETY: the only test in this binary, before any thread or runtime starts.
    unsafe {
        support::isolate_process(home);
        // Inherited settings that would send nowhere, and a NODE_OPTIONS that stops Node from
        // starting: the settings file replaces the first and crok drops the second, so records
        // still arriving at the stack proves both.
        std::env::set_var("AGENTO11Y_ENDPOINT", "http://127.0.0.1:1");
        std::env::set_var("OTEL_EXPORTER_OTLP_ENDPOINT", "http://127.0.0.1:1");
        std::env::set_var("OTEL_EXPORTER_OTLP_HEADERS", "x-inherited=1");
        std::env::set_var("OTEL_SERVICE_NAME", "inherited");
        std::env::set_var(
            "NODE_OPTIONS",
            "--require /nonexistent/agento11y-e2e-hook.js",
        );
    }
    let stack = FakeServer::stack();
    let model = FakeServer::model("main.rs opens with fn main.");
    support::write_settings(
        home,
        &support::stack_settings(
            &stack.url,
            &[
                ("AGENTO11Y_TAGS", "team=e2e"),
                ("CROK_AGENTO11Y_IDLE_SECS", "1"),
            ],
        ),
    );

    let status = xai_grok_agento11y::install(xai_grok_agento11y::InstallOptions {
        agent_version: "9.8.7-e2e",
        surface: "tui",
    })
    .expect("crok has a home");
    let settings_path = home.join("agento11y.env");
    assert!(
        status.starts_with(&format!(
            "agento11y switch on; settings from {}; generations to {}, auth basic; otlp to {}, headers set",
            settings_path.display(),
            stack.url,
            stack.url
        )),
        "{status}"
    );
    assert!(!status.contains(TOKEN), "the status never shows the token");

    let outcome = support::turn(&model.url, "e2e-record");
    assert_eq!(
        outcome.reply.as_deref(),
        Ok("main.rs opens with fn main."),
        "the agent works as without recording"
    );
    let (trace_id, turn_span_id) = outcome.span.expect("the installed sink records turns");
    support::wait_until(
        "the generation, the trace and the metrics",
        WAIT,
        || {
            !stack.generations_for("e2e-record").is_empty()
                && stack
                    .spans()
                    .iter()
                    .any(|span| span.span_id == turn_span_id)
                && !stack.metrics().is_empty()
        },
        || support::log(home),
    );
    support::wait_for_bridges_to_stop(home, WAIT);
    let log = support::log(home);

    // The model call as a generation, with crok's credentials, version, tags and ids.
    let export = stack.requests("/api/v1/generations:export");
    let export = export.first().unwrap();
    assert_eq!(export.header("authorization"), Some(BASIC_AUTH));
    assert_eq!(export.header("x-scope-orgid"), Some(TENANT));
    let generations = stack.generations_for("e2e-record");
    assert_eq!(generations.len(), 1, "{generations:?}");
    let generation = &generations[0];
    assert_eq!(generation["mode"], "GENERATION_MODE_STREAM");
    assert_eq!(generation["agent_name"], "crok");
    assert_eq!(generation["agent_version"], "9.8.7-e2e");
    assert_eq!(generation["model"]["provider"], "127.0.0.1");
    assert_eq!(generation["model"]["name"], "fake-model");
    assert_eq!(generation["response_model"], "fake-model-2026");
    assert_eq!(generation["trace_id"], trace_id.as_str());
    assert_eq!(generation["usage"]["input_tokens"], "42");
    assert_eq!(generation["usage"]["output_tokens"], "7");
    assert_eq!(generation["input"][0]["parts"][0]["text"], "Open main.rs");
    assert_eq!(generation["tags"]["call_kind"], "turn");
    assert_eq!(generation["tags"]["backend"], "chat_completions");
    assert_eq!(generation["tags"]["origin"], "local");
    assert_eq!(generation["tags"]["surface"], "tui");
    assert_eq!(generation["tags"]["team"], "e2e");
    assert_eq!(generation["metadata"]["crok.call_path"], "turn");
    assert_eq!(
        generation["metadata"]["crok.request_id"],
        "prompt-e2e-record"
    );

    // One trace: the turn, and the model call and tool run under it, on crok's resource.
    let traces = stack.requests("/v1/traces");
    for request in &traces {
        assert_eq!(request.header("authorization"), Some(BASIC_AUTH));
        assert_eq!(
            request.header("x-inherited"),
            None,
            "inherited OTLP headers are dropped"
        );
    }
    let spans = stack.spans();
    let root = spans
        .iter()
        .find(|span| span.span_id == turn_span_id)
        .unwrap();
    assert_eq!(root.name, "invoke_agent crok");
    assert_eq!(root.trace_id, trace_id);
    assert_eq!(root.parent_span_id, None);
    assert_eq!(root.attributes["gen_ai.conversation.id"], "e2e-record");
    assert_eq!(root.attributes["gen_ai.agent.version"], "9.8.7-e2e");
    assert_eq!(root.attributes["crok.turn.outcome"], "completed");
    assert_eq!(root.attributes["crok.model_calls"], 1);
    assert_eq!(root.attributes["crok.tool_calls"], 1);
    let call = spans
        .iter()
        .find(|span| span.name.starts_with("streamText"))
        .unwrap_or_else(|| panic!("a model call span in {spans:#?}"));
    assert_eq!(call.parent_span_id.as_deref(), Some(turn_span_id.as_str()));
    assert_eq!(call.attributes["gen_ai.provider.name"], "127.0.0.1");
    assert_eq!(call.attributes["gen_ai.request.model"], "fake-model");
    assert_eq!(call.attributes["crok.backend"], "chat_completions");
    assert_eq!(call.attributes["agento11y.tag.origin"], "local");
    assert_eq!(call.attributes["agento11y.tag.surface"], "tui");
    assert_eq!(call.attributes["agento11y.tag.team"], "e2e");
    assert!(call.attributes.contains_key("agento11y.tag.host"));
    let tool = spans
        .iter()
        .find(|span| span.name == "execute_tool read_file")
        .unwrap_or_else(|| panic!("a tool span in {spans:#?}"));
    assert_eq!(tool.parent_span_id.as_deref(), Some(turn_span_id.as_str()));
    assert_eq!(tool.attributes["crok.tool.outcome"], "success");
    for span in &spans {
        assert_eq!(span.resource["service.name"], "crok", "{span:?}");
        assert_eq!(span.resource["service.version"], "9.8.7-e2e", "{span:?}");
    }

    // The SDK's gen_ai.client.* metrics and crok's own, tagged like the spans.
    let metrics = stack.metrics();
    for name in [
        "gen_ai.client.operation.duration",
        "gen_ai.client.token.usage",
        "crok.turns",
        "crok.tool.runs",
    ] {
        assert!(
            metrics.iter().any(|metric| metric.name == name),
            "{name} in {:?}",
            metrics.iter().map(|m| &m.name).collect::<Vec<_>>()
        );
    }
    let duration = metrics
        .iter()
        .find(|metric| metric.name == "gen_ai.client.operation.duration")
        .unwrap();
    assert_eq!(duration.resource["service.name"], "crok");
    let point = duration
        .points
        .iter()
        .find(|point| point["gen_ai.request.model"] == "fake-model")
        .unwrap_or_else(|| panic!("a point for fake-model in {duration:?}"));
    assert_eq!(point["agento11y.tag.origin"], "local");

    // What crok left on disk: the bundle it ran, and a log of it that holds no secret.
    let scripts: Vec<_> = std::fs::read_dir(home.join("agento11y"))
        .unwrap()
        .flatten()
        .map(|entry| entry.path())
        .filter(|path| path.extension().is_some_and(|ext| ext == "mjs"))
        .collect();
    assert_eq!(scripts.len(), 1, "{scripts:?}");
    assert!(
        std::fs::read_to_string(&scripts[0]).unwrap() == BUNDLE,
        "the script is the committed bundle"
    );
    assert!(
        log.contains(&format!(
            "crok {} starts the bridge with {}",
            std::process::id(),
            node.display()
        )),
        "the first usable Node on PATH runs the bridge:\n{log}"
    );
    assert!(log.contains("INFO started: pid "), "{log}");
    assert!(!log.contains(" WARN ") && !log.contains(" ERROR "), "{log}");
    assert!(!log.contains(TOKEN), "the token is never logged");

    // Pointed at another stack while crok runs: the next turn goes there, and only there.
    let second = FakeServer::stack();
    support::write_settings(
        home,
        &support::stack_settings(
            &second.url,
            &[
                ("AGENTO11Y_TAGS", "team=e2e,phase=moved"),
                ("CROK_AGENTO11Y_IDLE_SECS", "1"),
            ],
        ),
    );
    let outcome = support::turn(&model.url, "e2e-record-moved");
    assert!(outcome.reply.is_ok(), "{:?}", outcome.reply);
    support::wait_until(
        "the turn at the second stack",
        WAIT,
        || !second.generations_for("e2e-record-moved").is_empty(),
        || support::log(home),
    );
    support::wait_for_bridges_to_stop(home, WAIT);
    assert_eq!(
        second.generations_for("e2e-record-moved")[0]["tags"]["phase"],
        "moved"
    );
    assert!(stack.generations_for("e2e-record-moved").is_empty());
    assert!(second.generations_for("e2e-record").is_empty());
    assert_eq!(support::bridges(home), (2, 2), "{}", support::log(home));
}
