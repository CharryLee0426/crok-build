//! End to end: the hidden switch and the settings file's own kill switch, followed while crok runs.
//! `[features] agent_observability = false` in crok's `config.toml` stops recording at the next
//! call and removing it resumes; so does `AGENTO11Y_ENABLED=false` in `agento11y.env`. Model calls
//! work the same either way, and nothing made while switched off reaches the stack.
//!
//! This binary installs the process-wide sink and sets `GROK_HOME`, so it holds a single test.
#![cfg(unix)]

mod support;

use std::time::Duration;

use support::FakeServer;

const WAIT: Duration = Duration::from_secs(45);

#[test]
fn switching_off_and_on_while_crok_runs_stops_and_resumes_recording() {
    if support::node_on_path().is_none() {
        eprintln!("skipped: no Node 20+ on PATH, and this test must not download one");
        return;
    }
    let home = tempfile::tempdir().unwrap();
    let home = home.path();
    // SAFETY: the only test in this binary, before any thread or runtime starts.
    unsafe { support::isolate_process(home) };
    let stack = FakeServer::stack();
    let model = FakeServer::model("Done.");
    let settings = support::stack_settings(&stack.url, &[("CROK_AGENTO11Y_IDLE_SECS", "1")]);
    support::write_settings(home, &settings);
    let config = home.join("config.toml");
    std::fs::write(&config, "[features]\nagent_observability = false\n").unwrap();

    let status = xai_grok_agento11y::install(xai_grok_agento11y::InstallOptions {
        agent_version: "9.8.7-e2e",
        surface: "tui",
    })
    .expect("crok has a home");
    assert!(status.starts_with("agento11y switch off;"), "{status}");

    let turn = |session: &str| {
        let outcome = support::turn(&model.url, session);
        assert_eq!(outcome.reply.as_deref(), Ok("Done."), "{session}");
    };
    let arrived = |session: &str| {
        support::wait_until(
            &format!("the generation of {session}"),
            WAIT,
            || !stack.generations_for(session).is_empty(),
            || support::log(home),
        );
    };

    turn("switched-off-at-start");
    std::fs::remove_file(&config).unwrap();
    turn("switched-on");
    arrived("switched-on");
    std::fs::write(&config, "[features]\nagent_observability = false\n").unwrap();
    turn("switched-off-again");
    std::fs::remove_file(&config).unwrap();
    support::write_settings(home, &format!("{settings}AGENTO11Y_ENABLED=false\n"));
    turn("turned-off-in-the-settings-file");
    support::write_settings(home, &settings);
    turn("on-again");
    arrived("on-again");
    support::wait_for_bridges_to_stop(home, WAIT);

    for session in [
        "switched-off-at-start",
        "switched-off-again",
        "turned-off-in-the-settings-file",
    ] {
        assert!(stack.generations_for(session).is_empty(), "{session}");
        assert!(
            !stack
                .spans()
                .iter()
                .any(|span| span.attributes.get("gen_ai.conversation.id")
                    == Some(&serde_json::Value::from(session))),
            "no span of {session}"
        );
    }
    for session in ["switched-on", "on-again"] {
        assert_eq!(stack.generations_for(session).len(), 1, "{session}");
    }
}
