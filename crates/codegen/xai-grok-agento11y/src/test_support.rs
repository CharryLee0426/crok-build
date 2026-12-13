//! Shared helpers for this crate's unit and component tests: real [`HarnessEvent`]s to send, and a
//! stand-in JavaScript runtime that records what crok starts it with instead of running the bridge.

use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant, SystemTime};

use xai_grok_sampler::observe::{GenerationSink, HarnessEvent, ObservedCall, Step};

/// Collects the harness events the sampler emits; installed once for this test process.
struct Capture(Mutex<Vec<HarnessEvent>>);

impl GenerationSink for Capture {
    fn record(&self, _call: ObservedCall) {}

    fn record_event(&self, event: HarnessEvent) {
        self.0
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
            .push(event);
    }
}

fn capture() -> &'static Capture {
    static CAPTURE: OnceLock<Arc<Capture>> = OnceLock::new();
    CAPTURE.get_or_init(|| {
        let capture = Arc::new(Capture(Mutex::new(Vec::new())));
        xai_grok_sampler::observe::install_sink(capture.clone(), "crok");
        capture
    })
}

/// A real `step` event for `session_id`, made by the sampler the way a session reports a
/// permission decision. `HarnessEvent` has no public constructor, so it is caught on its way out.
pub(crate) fn step_event(session_id: &str) -> HarnessEvent {
    let capture = capture();
    let now = SystemTime::now();
    xai_grok_sampler::observe::record_step(Step {
        session_id,
        name: "permission",
        started_at: now,
        completed_at: now,
        input: serde_json::Map::new(),
        output: serde_json::Map::from_iter([("decision".to_owned(), "allow".into())]),
        error: None,
    });
    let mut events = capture
        .0
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner);
    let needle = format!("\"conversationId\":\"{session_id}\"");
    let index = events
        .iter()
        .position(|event| event.to_json_line().contains(&needle))
        .expect("the sampler emitted the step");
    events.remove(index)
}

/// Polls `done` until it holds, failing the test with `what` after `timeout`.
pub(crate) fn wait_until(what: &str, timeout: Duration, mut done: impl FnMut() -> bool) {
    let deadline = Instant::now() + timeout;
    while !done() {
        assert!(Instant::now() < deadline, "timed out waiting for {what}");
        std::thread::sleep(Duration::from_millis(20));
    }
}

/// What one start of the stand-in runtime saw.
#[derive(Debug)]
pub(crate) struct Run {
    pub(crate) env: Vec<(String, String)>,
    pub(crate) args: String,
    pub(crate) cwd: String,
    pub(crate) lines: Vec<String>,
    /// Its stdin was closed (crok closed the pipe) and it exited.
    pub(crate) exited: bool,
}

impl Run {
    pub(crate) fn var(&self, name: &str) -> Option<&str> {
        self.env
            .iter()
            .find(|(key, _)| key == name)
            .map(|(_, value)| value.as_str())
    }
}

/// A stand-in for `node` in `dir`: `--version` says v22, and a run records its environment,
/// arguments and working directory, then copies stdin to a file until crok closes it. With
/// `crash`, a run exits at once instead (after leaving a `<id>.crashed` marker).
pub(crate) fn stub_runtime(dir: &Path, crash: bool) -> PathBuf {
    use std::os::unix::fs::PermissionsExt;
    std::fs::create_dir_all(dir).unwrap();
    let runs = dir.join("runs");
    std::fs::create_dir_all(&runs).unwrap();
    let body = if crash {
        "touch \"$out.crashed\"\nexit 3\n"
    } else {
        "env > \"$out.env\"\necho \"$@\" > \"$out.args\"\npwd > \"$out.cwd\"\ncat > \"$out.lines\"\ntouch \"$out.exited\"\n"
    };
    let script = format!(
        "#!/bin/sh\nif [ \"$1\" = \"--version\" ]; then echo v22.9.0; exit 0; fi\nout=\"{}/$$\"\n{body}",
        runs.display()
    );
    let path = dir.join("node");
    std::fs::write(&path, script).unwrap();
    std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755)).unwrap();
    path
}

/// The runs of the stand-in runtime in `dir` that have started, oldest first.
pub(crate) fn runs(dir: &Path) -> Vec<Run> {
    let runs = dir.join("runs");
    let mut ids: Vec<(SystemTime, String)> = std::fs::read_dir(&runs)
        .map(|entries| {
            entries
                .flatten()
                .filter_map(|entry| {
                    let name = entry.file_name().into_string().ok()?;
                    let id = name.strip_suffix(".cwd")?.to_owned();
                    Some((entry.metadata().ok()?.modified().ok()?, id))
                })
                .collect()
        })
        .unwrap_or_default();
    ids.sort();
    ids.into_iter()
        .map(|(_, id)| {
            let read = |ext: &str| std::fs::read_to_string(runs.join(format!("{id}.{ext}")));
            Run {
                env: read("env")
                    .unwrap_or_default()
                    .lines()
                    .filter_map(|line| line.split_once('='))
                    .map(|(k, v)| (k.to_owned(), v.to_owned()))
                    .collect(),
                args: read("args").unwrap_or_default().trim().to_owned(),
                cwd: read("cwd").unwrap_or_default().trim().to_owned(),
                lines: read("lines")
                    .unwrap_or_default()
                    .lines()
                    .map(str::to_owned)
                    .collect(),
                exited: runs.join(format!("{id}.exited")).exists(),
            }
        })
        .collect()
}

/// How many crashing runs of the stand-in runtime in `dir` have started.
pub(crate) fn crashes(dir: &Path) -> usize {
    std::fs::read_dir(dir.join("runs"))
        .map(|entries| {
            entries
                .flatten()
                .filter(|entry| entry.file_name().to_string_lossy().ends_with(".crashed"))
                .count()
        })
        .unwrap_or_default()
}
