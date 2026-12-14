//! Component tests of the writer thread: [`start`] and [`Writer::send`] with real harness events,
//! driving a stand-in runtime ([`stub_runtime`]) in place of Node, so the process handling (start,
//! environment, idle close, restart on new settings, crash backoff) is checked without the bundle.

use std::path::Path;

use super::*;
use crate::test_support::{crashes, runs, step_event, stub_runtime, wait_until};

const WAIT: Duration = Duration::from_secs(20);

/// Settings from the environment (no settings file in `home`), as the reporter would hand them over.
fn settings(home: &Path, vars: &[(&str, &str)]) -> Arc<Settings> {
    let vars = vars
        .iter()
        .map(|(key, value)| ((*key).to_owned(), (*value).to_owned()));
    Arc::new(Settings::load(home, None, vars).expect("an endpoint is set"))
}

fn base(home: &Path) -> Base {
    Base {
        home: home.to_owned(),
        log_path: home.join("logs").join("agento11y.log"),
        agent_version: "1.2.3".to_owned(),
    }
}

fn log(home: &Path) -> String {
    std::fs::read_to_string(home.join("logs").join("agento11y.log")).unwrap_or_default()
}

fn conversation(line: &str) -> String {
    let value: serde_json::Value = serde_json::from_str(line).expect("one JSON object per line");
    assert_eq!(value.get("type").and_then(|v| v.as_str()), Some("step"));
    value
        .get("conversationId")
        .and_then(|v| v.as_str())
        .unwrap()
        .to_owned()
}

#[test]
fn records_reach_the_runtime_as_json_lines_with_the_bridge_environment() {
    let home = tempfile::tempdir().unwrap();
    let stub = home.path().join("stub");
    let node = stub_runtime(&stub, false);
    let node = node.to_str().unwrap();
    let writer = start(base(home.path())).unwrap();
    let settings = settings(
        home.path(),
        &[
            ("AGENTO11Y_ENDPOINT", "http://127.0.0.1:9"),
            ("AGENTO11Y_TAGS", "team=me"),
            ("OTEL_EXPORTER_OTLP_ENDPOINT", "http://127.0.0.1:9/otlp"),
            ("CROK_AGENTO11Y_NODE", node),
        ],
    );
    for session in ["writer-1a", "writer-1b", "writer-1c"] {
        writer.send(Record::Event(step_event(session)), settings.clone());
    }
    wait_until("three lines at the runtime", WAIT, || {
        runs(&stub).first().is_some_and(|run| run.lines.len() == 3)
    });
    let all = runs(&stub);
    assert_eq!(all.len(), 1, "one bridge for all three records");
    let run = all.first().unwrap();
    assert_eq!(
        run.lines
            .iter()
            .map(|l| conversation(l))
            .collect::<Vec<_>>(),
        ["writer-1a", "writer-1b", "writer-1c"],
        "in the order they were sent"
    );
    assert_eq!(run.var("AGENTO11Y_ENDPOINT"), Some("http://127.0.0.1:9"));
    assert_eq!(
        run.var("OTEL_EXPORTER_OTLP_ENDPOINT"),
        Some("http://127.0.0.1:9/otlp")
    );
    assert_eq!(
        run.var("AGENTO11Y_PROTOCOL"),
        Some("http"),
        "the cloud default"
    );
    assert_eq!(run.var("AGENTO11Y_AGENT_VERSION"), Some("1.2.3"));
    let tags = run.var("AGENTO11Y_TAGS").unwrap();
    assert!(tags.starts_with("team=me,origin="), "{tags}");
    assert!(tags.contains(",host="), "{tags}");
    assert_eq!(run.var("NODE_OPTIONS"), None);

    let script = PathBuf::from(&run.args);
    assert_eq!(
        script.parent(),
        Some(home.path().join("agento11y").as_path())
    );
    let name = script.file_name().unwrap().to_str().unwrap();
    assert!(
        name.starts_with("bridge-") && name.ends_with(".mjs"),
        "{name}"
    );
    assert_eq!(std::fs::read_to_string(&script).unwrap(), BRIDGE_JS);
    assert_eq!(Path::new(&run.cwd), home.path(), "runs in crok's home");
    assert!(
        log(home.path()).contains(&format!(
            "INFO crok: crok {} starts the bridge with {node}",
            std::process::id()
        )),
        "{}",
        log(home.path())
    );

    // crok exits: the queue closes, and so does the bridge's stdin.
    drop(writer);
    wait_until("the bridge to see its stdin close", WAIT, || {
        runs(&stub).first().is_some_and(|run| run.exited)
    });
}

#[test]
fn an_idle_bridge_is_closed_and_the_next_record_starts_another() {
    let home = tempfile::tempdir().unwrap();
    let stub = home.path().join("stub");
    let node = stub_runtime(&stub, false);
    let writer = start(base(home.path())).unwrap();
    let settings = settings(
        home.path(),
        &[
            ("AGENTO11Y_ENDPOINT", "http://127.0.0.1:9"),
            ("CROK_AGENTO11Y_NODE", node.to_str().unwrap()),
            ("CROK_AGENTO11Y_IDLE_SECS", "1"),
        ],
    );
    writer.send(Record::Event(step_event("idle-1")), settings.clone());
    wait_until("the idle bridge to be closed", WAIT, || {
        runs(&stub).first().is_some_and(|run| run.exited)
    });
    writer.send(Record::Event(step_event("idle-2")), settings);
    wait_until("a second bridge with the next record", WAIT, || {
        runs(&stub).get(1).is_some_and(|run| run.lines.len() == 1)
    });
    let all = runs(&stub);
    assert_eq!(all.len(), 2);
    assert_eq!(
        conversation(all.first().unwrap().lines.first().unwrap()),
        "idle-1"
    );
    assert_eq!(
        conversation(all.get(1).unwrap().lines.first().unwrap()),
        "idle-2"
    );
}

#[test]
fn new_settings_close_the_bridge_and_start_one_with_them() {
    let home = tempfile::tempdir().unwrap();
    let stub = home.path().join("stub");
    let node = stub_runtime(&stub, false);
    let node = node.to_str().unwrap();
    let writer = start(base(home.path())).unwrap();
    let first = settings(
        home.path(),
        &[
            ("AGENTO11Y_ENDPOINT", "http://first.invalid"),
            ("CROK_AGENTO11Y_NODE", node),
        ],
    );
    let second = settings(
        home.path(),
        &[
            ("AGENTO11Y_ENDPOINT", "http://second.invalid"),
            ("AGENTO11Y_AGENT_VERSION", "own-version"),
            ("CROK_AGENTO11Y_NODE", node),
        ],
    );
    writer.send(Record::Event(step_event("switch-1")), first);
    writer.send(Record::Event(step_event("switch-2")), second);
    wait_until("the bridge for the new settings", WAIT, || {
        runs(&stub).get(1).is_some_and(|run| run.lines.len() == 1)
    });
    wait_until("the old bridge to be closed", WAIT, || {
        runs(&stub).first().is_some_and(|run| run.exited)
    });
    let all = runs(&stub);
    assert_eq!(
        all.first().unwrap().var("AGENTO11Y_ENDPOINT"),
        Some("http://first.invalid")
    );
    assert_eq!(
        conversation(all.first().unwrap().lines.first().unwrap()),
        "switch-1"
    );
    assert_eq!(
        all.get(1).unwrap().var("AGENTO11Y_ENDPOINT"),
        Some("http://second.invalid")
    );
    assert_eq!(
        all.get(1).unwrap().var("AGENTO11Y_AGENT_VERSION"),
        Some("own-version"),
        "a configured version wins over crok's"
    );
    assert_eq!(
        conversation(all.get(1).unwrap().lines.first().unwrap()),
        "switch-2"
    );
}

#[test]
fn the_same_settings_read_again_keep_the_running_bridge() {
    let home = tempfile::tempdir().unwrap();
    let stub = home.path().join("stub");
    let node = stub_runtime(&stub, false);
    let vars = [
        ("AGENTO11Y_ENDPOINT", "http://127.0.0.1:9"),
        ("CROK_AGENTO11Y_NODE", node.to_str().unwrap()),
    ];
    let writer = start(base(home.path())).unwrap();
    // Two reads of an unchanged file (setup.sh run again) are two values, the same settings.
    writer.send(
        Record::Event(step_event("same-1")),
        settings(home.path(), &vars),
    );
    writer.send(
        Record::Event(step_event("same-2")),
        settings(home.path(), &vars),
    );
    wait_until("both lines", WAIT, || {
        runs(&stub).iter().map(|run| run.lines.len()).sum::<usize>() == 2
    });
    assert_eq!(runs(&stub).len(), 1);
}

#[test]
fn a_bridge_that_dies_at_once_is_not_restarted_for_a_while() {
    let home = tempfile::tempdir().unwrap();
    let crashing = stub_runtime(&home.path().join("crashing"), true);
    let healthy_dir = home.path().join("healthy");
    let healthy = stub_runtime(&healthy_dir, false);
    let writer = start(base(home.path())).unwrap();
    let broken = settings(
        home.path(),
        &[
            ("AGENTO11Y_ENDPOINT", "http://127.0.0.1:9"),
            ("CROK_AGENTO11Y_NODE", crashing.to_str().unwrap()),
        ],
    );
    writer.send(Record::Event(step_event("crash-1")), broken.clone());
    wait_until("the bridge to crash", WAIT, || {
        crashes(&home.path().join("crashing")) == 1
    });
    // Let it finish exiting, so its end of the pipe is closed.
    std::thread::sleep(Duration::from_millis(300));
    writer.send(Record::Event(step_event("crash-2")), broken.clone());
    writer.send(Record::Event(step_event("crash-3")), broken);
    // Records are handled in order: once this one arrives, the three before it have been handled.
    let barrier = settings(
        home.path(),
        &[
            ("AGENTO11Y_ENDPOINT", "http://127.0.0.1:9"),
            ("CROK_AGENTO11Y_NODE", healthy.to_str().unwrap()),
        ],
    );
    writer.send(Record::Event(step_event("crash-barrier")), barrier);
    wait_until("the record after the crash", WAIT, || {
        runs(&healthy_dir)
            .first()
            .is_some_and(|run| run.lines.len() == 1)
    });
    assert_eq!(
        crashes(&home.path().join("crashing")),
        1,
        "not restarted during the backoff"
    );
    let log = log(home.path());
    assert_eq!(
        log.matches("crok waits 60s before starting another")
            .count(),
        1,
        "{log}"
    );
    assert!(
        log.contains("the bridge exited 0s after it started"),
        "{log}"
    );
}

#[test]
fn a_missing_runtime_is_logged_once_and_not_looked_for_again_at_once() {
    let home = tempfile::tempdir().unwrap();
    let healthy_dir = home.path().join("healthy");
    let healthy = stub_runtime(&healthy_dir, false);
    let writer = start(base(home.path())).unwrap();
    let missing = settings(
        home.path(),
        &[
            ("AGENTO11Y_ENDPOINT", "http://127.0.0.1:9"),
            ("CROK_AGENTO11Y_NODE", "/nonexistent/crok-test/node"),
        ],
    );
    for session in ["missing-1", "missing-2", "missing-3"] {
        writer.send(Record::Event(step_event(session)), missing.clone());
    }
    let barrier = settings(
        home.path(),
        &[
            ("AGENTO11Y_ENDPOINT", "http://127.0.0.1:9"),
            ("CROK_AGENTO11Y_NODE", healthy.to_str().unwrap()),
        ],
    );
    writer.send(Record::Event(step_event("missing-barrier")), barrier);
    wait_until("the record after the failed setup", WAIT, || {
        runs(&healthy_dir)
            .first()
            .is_some_and(|run| run.lines.len() == 1)
    });
    let log = log(home.path());
    assert_eq!(
        log.matches(
            "CROK_AGENTO11Y_NODE names /nonexistent/crok-test/node, which is not Node 20+ or Bun"
        )
        .count(),
        1,
        "{log}"
    );
    assert_eq!(
        conversation(runs(&healthy_dir).first().unwrap().lines.first().unwrap()),
        "missing-barrier"
    );
}

#[test]
fn a_script_removed_while_idle_is_written_again_before_the_next_start() {
    let home = tempfile::tempdir().unwrap();
    let stub = home.path().join("stub");
    let node = stub_runtime(&stub, false);
    let writer = start(base(home.path())).unwrap();
    let settings = settings(
        home.path(),
        &[
            ("AGENTO11Y_ENDPOINT", "http://127.0.0.1:9"),
            ("CROK_AGENTO11Y_NODE", node.to_str().unwrap()),
            ("CROK_AGENTO11Y_IDLE_SECS", "1"),
        ],
    );
    writer.send(Record::Event(step_event("gone-1")), settings.clone());
    wait_until("the idle bridge to be closed", WAIT, || {
        runs(&stub).first().is_some_and(|run| run.exited)
    });
    let script = PathBuf::from(&runs(&stub).first().unwrap().args);
    // Another crok version cleared it out as unused.
    std::fs::remove_file(&script).unwrap();
    writer.send(Record::Event(step_event("gone-2")), settings);
    wait_until("a bridge for the next record", WAIT, || {
        runs(&stub).get(1).is_some_and(|run| run.lines.len() == 1)
    });
    assert_eq!(std::fs::read_to_string(&script).unwrap(), BRIDGE_JS);
    assert_eq!(runs(&stub).get(1).unwrap().args, script.to_str().unwrap());
}

#[test]
fn a_full_queue_drops_records_instead_of_waiting() {
    let home = tempfile::tempdir().unwrap();
    let (tx, rx) = mpsc::sync_channel(QUEUE_CAPACITY);
    let writer = Writer {
        tx,
        dropped: AtomicU64::new(0),
    };
    let settings = settings(home.path(), &[("AGENTO11Y_ENDPOINT", "http://127.0.0.1:9")]);
    let started = Instant::now();
    for n in 0..QUEUE_CAPACITY + 3 {
        writer.send(
            Record::Event(step_event(&format!("full-{n}"))),
            settings.clone(),
        );
    }
    assert!(
        started.elapsed() < Duration::from_secs(10),
        "send never waits"
    );
    assert_eq!(writer.dropped.load(Ordering::Relaxed), 3);
    let first = rx.recv().unwrap();
    assert_eq!(first.record.describe(), "step");
    assert!(first.record.to_json_line().contains("\"full-0\""));
    // The writer thread is gone (crok is exiting): records are let go without counting them.
    drop(rx);
    writer.send(Record::Event(step_event("full-after")), settings);
    assert_eq!(writer.dropped.load(Ordering::Relaxed), 3);
}
