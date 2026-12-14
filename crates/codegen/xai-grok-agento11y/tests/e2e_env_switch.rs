//! End to end: `GROK_AGENT_OBSERVABILITY=0` as crok starts (what test runs against stand-in models
//! set) keeps recording off for the whole process, whatever `config.toml` says, with a destination
//! set up; model calls work and no bridge is ever started.
//!
//! This binary installs the process-wide sink and sets `GROK_HOME`, so it holds a single test.
#![cfg(unix)]

mod support;

use std::time::Duration;

use support::FakeServer;

#[test]
fn the_environment_switch_outranks_the_config_file_for_the_whole_process() {
    let home = tempfile::tempdir().unwrap();
    let home = home.path();
    // SAFETY: the only test in this binary, before any thread or runtime starts.
    unsafe {
        support::isolate_process(home);
        std::env::set_var("GROK_AGENT_OBSERVABILITY", "0");
    }
    let stack = FakeServer::stack();
    let model = FakeServer::model("Done.");
    support::write_settings(
        home,
        &support::stack_settings(&stack.url, &[("CROK_AGENTO11Y_IDLE_SECS", "1")]),
    );
    let config = home.join("config.toml");
    std::fs::write(&config, "[features]\nagent_observability = true\n").unwrap();

    let status = xai_grok_agento11y::install(xai_grok_agento11y::InstallOptions {
        agent_version: "9.8.7-e2e",
        surface: "headless",
    })
    .expect("crok has a home");
    assert!(status.starts_with("agento11y switch off;"), "{status}");

    let outcome = support::turn(&model.url, "env-off-1");
    assert_eq!(outcome.reply.as_deref(), Ok("Done."));
    std::fs::write(&config, "[features]\nagent_observability = true # still\n").unwrap();
    let outcome = support::turn(&model.url, "env-off-2");
    assert_eq!(outcome.reply.as_deref(), Ok("Done."));
    // A record would have started a bridge within milliseconds; give it far longer.
    std::thread::sleep(Duration::from_secs(2));
    assert!(
        stack.received().is_empty(),
        "{:?}",
        stack
            .received()
            .iter()
            .map(|request| &request.path)
            .collect::<Vec<_>>()
    );
    assert_eq!(support::bridges(home), (0, 0), "{}", support::log(home));
}
