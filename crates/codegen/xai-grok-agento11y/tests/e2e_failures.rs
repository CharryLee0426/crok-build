//! End to end: what can go wrong outside crok must not reach the agent. With no usable Node, with
//! the bridge killed under crok, and with the stack down, every model call still answers at once,
//! and the bridge log says what happened.
//!
//! This binary installs the process-wide sink and sets `GROK_HOME`, so it holds a single test.

mod support;

use std::path::Path;
use std::time::{Duration, Instant};

use support::FakeServer;

const WAIT: Duration = Duration::from_secs(60);

/// What the bridge log gained since it was `offset` bytes long.
fn log_since(home: &Path, offset: usize) -> String {
    support::log(home)
        .get(offset..)
        .unwrap_or_default()
        .to_owned()
}

/// A turn, which must answer as if nothing were recorded, and quickly.
fn turn_works(model_url: &str, session: &str) {
    let started = Instant::now();
    let outcome = support::turn(model_url, session);
    assert_eq!(outcome.reply.as_deref(), Ok("Still here."), "{session}");
    assert!(
        started.elapsed() < Duration::from_secs(10),
        "{session} took {:?}",
        started.elapsed()
    );
}

/// The pid the newest bridge logged when it started.
fn bridge_pid(log: &str) -> u32 {
    let (_, rest) = log
        .rsplit_once("INFO started: pid ")
        .expect("a bridge started");
    rest.split(|c: char| !c.is_ascii_digit())
        .next()
        .and_then(|pid| pid.parse().ok())
        .expect("a pid")
}

/// Whether `pid` has exited (gone, or a zombie crok has not reaped yet).
fn has_exited(pid: u32) -> bool {
    if cfg!(windows) {
        let out = std::process::Command::new("tasklist")
            .args(["/NH", "/FI", &format!("PID eq {pid}")])
            .output()
            .unwrap();
        return !String::from_utf8_lossy(&out.stdout).contains(&pid.to_string());
    }
    let out = std::process::Command::new("ps")
        .args(["-o", "stat=", "-p", &pid.to_string()])
        .output()
        .unwrap();
    let stat = String::from_utf8_lossy(&out.stdout);
    stat.trim().is_empty() || stat.trim().starts_with('Z')
}

#[test]
fn a_missing_node_a_crashed_bridge_and_a_stack_that_is_down_leave_the_agent_working() {
    if support::node_on_path().is_none() {
        eprintln!("skipped: no Node 20+ on PATH, and this test must not download one");
        return;
    }
    let home = tempfile::tempdir().unwrap();
    let home = home.path();
    // SAFETY: the only test in this binary, before any thread or runtime starts.
    unsafe { support::isolate_process(home) };
    let stack = FakeServer::stack();
    let model = FakeServer::model("Still here.");

    // No usable Node: the reason is logged once, and nothing is downloaded or retried at once.
    let missing = "/nonexistent/agento11y-e2e/node";
    support::write_settings(
        home,
        &support::stack_settings(&stack.url, &[("CROK_AGENTO11Y_NODE", missing)]),
    );
    let status = xai_grok_agento11y::install(xai_grok_agento11y::InstallOptions {
        agent_version: "9.8.7-e2e",
        surface: "tui",
    })
    .expect("crok has a home");
    assert!(status.starts_with("agento11y switch on;"), "{status}");
    turn_works(&model.url, "no-node-1");
    turn_works(&model.url, "no-node-2");
    let reason = format!("CROK_AGENTO11Y_NODE names {missing}, which is not Node 20+ or Bun");
    support::wait_until(
        "the reason in the bridge log",
        WAIT,
        || support::log(home).contains(&reason),
        || support::log(home),
    );
    let log = support::log(home);
    assert_eq!(log.matches(&reason).count(), 1, "{log}");
    assert_eq!(support::bridges(home), (0, 0), "{log}");
    assert!(
        !home.join("agento11y").exists(),
        "nothing is written or downloaded for a runtime that is not there"
    );

    // The bridge killed under crok soon after it started: the next record finds it gone, and crok
    // waits before starting another instead of restarting it on every record.
    let offset = support::log(home).len();
    support::write_settings(
        home,
        &support::stack_settings(&stack.url, &[("CROK_AGENTO11Y_IDLE_SECS", "30")]),
    );
    turn_works(&model.url, "crash-1");
    support::wait_until(
        "the bridge to start",
        WAIT,
        || log_since(home, offset).contains("INFO started: pid "),
        || support::log(home),
    );
    let pid = bridge_pid(&log_since(home, offset));
    let mut kill = if cfg!(windows) {
        let mut kill = std::process::Command::new("taskkill");
        kill.args(["/F", "/PID"]);
        kill
    } else {
        let mut kill = std::process::Command::new("kill");
        kill.arg("-9");
        kill
    };
    assert!(kill.arg(pid.to_string()).status().unwrap().success());
    support::wait_until(
        "the bridge to die",
        WAIT,
        || has_exited(pid),
        || support::log(home),
    );
    turn_works(&model.url, "crash-2");
    support::wait_until(
        "the restart to be held back",
        WAIT,
        || log_since(home, offset).contains("crok waits 60s before starting another"),
        || support::log(home),
    );
    turn_works(&model.url, "crash-3");
    std::thread::sleep(Duration::from_millis(500));
    assert_eq!(
        log_since(home, offset)
            .matches("starts the bridge with")
            .count(),
        1,
        "no bridge is started while crok waits:\n{}",
        support::log(home)
    );

    // The stack down: the bridge gives up on its exports and exits; crok never waits for it.
    let offset = support::log(home).len();
    let closed = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let down = format!("http://{}", closed.local_addr().unwrap());
    drop(closed);
    support::write_settings(
        home,
        &support::stack_settings(&down, &[("CROK_AGENTO11Y_IDLE_SECS", "1")]),
    );
    turn_works(&model.url, "stack-down-1");
    turn_works(&model.url, "stack-down-2");
    support::wait_until(
        "the bridge to give up and exit",
        WAIT,
        || log_since(home, offset).contains("INFO stopped"),
        || support::log(home),
    );
    let log = log_since(home, offset);
    assert!(log.contains("starts the bridge with"), "{log}");
    assert!(
        log.contains("WARN sdk: agento11y generation export") && log.contains("fetch failed"),
        "the failed export is logged:\n{log}"
    );
    assert!(
        stack.generations_for("stack-down-1").is_empty(),
        "nothing went to the old stack"
    );
}
