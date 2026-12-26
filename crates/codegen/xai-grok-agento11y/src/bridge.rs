//! The bridge process and the thread that feeds it.
//!
//! The sampler hands each finished call to the reporter, which queues it with the settings it is
//! for ([`Writer::send`]). One writer thread owns the bridge: it starts `node agento11y-bridge.mjs`
//! for the first call, writes one JSON line per call to its stdin, and closes that stdin after an
//! idle spell, which makes the bridge flush and exit; the next call starts a new one. A call for
//! other settings (`agento11y.env` was edited) closes the bridge and starts one with the new
//! settings. When crok exits, the pipe closes the same way. The bridge runs in its own session, and on
//! Windows outside crok's process tree ([`DETACHED_START`]), so it can finish that flush.

use std::collections::BTreeMap;
use std::fs::{File, OpenOptions};
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::Arc;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::mpsc::{self, Receiver, RecvTimeoutError, SyncSender, TrySendError};
use std::time::{Duration, Instant};

use xai_grok_sampler::observe::{HarnessEvent, ObservedCall};

use crate::settings::{Settings, is_bridge_var};

/// The bundled bridge (see `bridge/build.mjs`): the agento11y SDK and OpenTelemetry in one file.
const BRIDGE_JS: &str = include_str!("../bridge/dist/agento11y-bridge.mjs");

/// Calls queued for the writer; past this a slow bridge loses records instead of slowing a turn.
const QUEUE_CAPACITY: usize = 256;
/// The bridge log is set aside past this size, keeping one older file.
const MAX_LOG_BYTES: u64 = 5 * 1024 * 1024;
/// A bridge that dies sooner than this after starting is not restarted until [`RESTART_BACKOFF`] has passed.
const MIN_HEALTHY_LIFETIME: Duration = Duration::from_secs(10);
const RESTART_BACKOFF: Duration = Duration::from_secs(60);
/// After the bridge could not be set up (no runtime, a failed Node download), the next try waits this long.
const LAUNCH_RETRY: Duration = Duration::from_secs(15 * 60);
/// Idle time after which the bridge is told to flush and exit; the next call starts a new one.
const DEFAULT_IDLE: Duration = Duration::from_secs(300);
/// Starts the script named after it as a process of its own, on the same stdin and log, and exits.
///
/// This is `setsid` for Windows, where Crok Desktop ends a harness with `taskkill /T`: that follows
/// parent process ids, so a bridge crok started directly would die with it, and with it everything
/// not sent yet. Once the process between them has gone, nothing links the bridge to crok.
const DETACHED_START: &str = "require('node:child_process').spawn(process.execPath, process.argv.slice(1), \
     { detached: true, stdio: 'inherit', windowsHide: true }).unref()";
/// How long a bridge script or a downloaded Node that this crok does not use is kept after its last
/// use. Another crok version may still be running (a terminal left open across an update), and it
/// starts its bridge from them again after every idle spell.
pub(crate) const KEEP_OTHER_VERSIONS: Duration = Duration::from_secs(30 * 24 * 60 * 60);

/// What every bridge of this process shares, whatever the settings.
pub(crate) struct Base {
    pub home: PathBuf,
    pub log_path: PathBuf,
    /// crok's release version, sent as `AGENTO11Y_AGENT_VERSION` unless the settings name one.
    pub agent_version: String,
}

/// Everything needed to start a bridge for one set of settings.
pub(crate) struct Launch {
    pub runtime: PathBuf,
    pub script: PathBuf,
    /// Variables set on the bridge, on top of crok's environment.
    pub env: BTreeMap<String, String>,
    /// The configured `AGENTO11Y_TAGS`, which the bridge gets with `surface` and `host` tags added.
    pub user_tags: String,
    /// Drop the inherited `AGENTO11Y_*` / `OTEL_*` variables first (the settings file or the built-in
    /// destination is the whole configuration).
    pub replace_inherited: bool,
    pub idle: Duration,
}

impl Launch {
    /// Finds the runtime (downloading Node on a machine without one) and writes the script; the
    /// error says, for the bridge log, why it cannot start.
    fn new(settings: &Settings, base: &Base) -> Result<Self, String> {
        let explicit = settings
            .get("CROK_AGENTO11Y_NODE")
            .map(str::to_owned)
            .or_else(|| std::env::var("CROK_AGENTO11Y_NODE").ok());
        let runtime = crate::node::ensure_runtime(
            explicit.as_deref(),
            std::env::var_os("PATH").as_deref(),
            xai_dirs::home_dir().as_deref(),
            &bridge_dir(&base.home),
        )?;
        let script = write_script(&base.home)
            .map_err(|err| format!("could not write the bridge script: {err}"))?;
        Ok(Self {
            runtime,
            script,
            env: bridge_env(settings, &base.agent_version),
            user_tags: settings
                .get("AGENTO11Y_TAGS")
                .unwrap_or_default()
                .to_owned(),
            replace_inherited: settings.replaces_inherited(),
            idle: settings
                .get("CROK_AGENTO11Y_IDLE_SECS")
                .and_then(|secs| secs.parse().ok())
                .map_or(DEFAULT_IDLE, Duration::from_secs),
        })
    }

    /// Whether the script and the runtime are still where they were found. Another crok version
    /// clears out copies unused for [`KEEP_OTHER_VERSIONS`], and a Node on `PATH` can be uninstalled.
    fn is_intact(&self) -> bool {
        self.script.is_file() && self.runtime.is_file()
    }
}

/// The bridge's variables: the settings and crok's version. `AGENTO11Y_TAGS` is added when the
/// bridge starts, with the surface known by then ([`client_tags`]).
fn bridge_env(settings: &Settings, agent_version: &str) -> BTreeMap<String, String> {
    let mut env = settings.vars.clone();
    env.remove("AGENTO11Y_TAGS");
    if settings.get("AGENTO11Y_AGENT_VERSION").is_none() && !agent_version.is_empty() {
        env.insert(
            "AGENTO11Y_AGENT_VERSION".to_owned(),
            agent_version.to_owned(),
        );
    }
    env
}

/// What the bridge is sent: a model call, or what happened around one.
pub(crate) enum Record {
    /// Boxed: a call is some 750 bytes, an event under 100, and every queued record takes the larger size.
    Call(Box<ObservedCall>),
    Event(HarnessEvent),
}

impl Record {
    fn to_json_line(&self) -> String {
        match self {
            Record::Call(call) => call.to_json_line(),
            Record::Event(event) => event.to_json_line(),
        }
    }

    fn describe(&self) -> String {
        match self {
            Record::Call(call) => call.generation_id().to_owned(),
            Record::Event(event) => event.kind().to_owned(),
        }
    }
}

/// One record and the settings it is to be sent with.
struct Job {
    record: Record,
    settings: Arc<Settings>,
}

/// The queue to the writer thread.
pub(crate) struct Writer {
    tx: SyncSender<Job>,
    dropped: AtomicU64,
}

impl Writer {
    /// Queues one record; never waits.
    pub(crate) fn send(&self, record: Record, settings: Arc<Settings>) {
        match self.tx.try_send(Job { record, settings }) {
            Ok(()) | Err(TrySendError::Disconnected(_)) => {}
            Err(TrySendError::Full(job)) => {
                let dropped = self.dropped.fetch_add(1, Ordering::Relaxed) + 1;
                if dropped == 1 || dropped.is_multiple_of(100) {
                    tracing::warn!(
                        dropped,
                        record = job.record.describe(),
                        "agento11y bridge is behind; records are being dropped"
                    );
                }
            }
        }
    }
}

/// Starts the writer thread and returns the queue that feeds it. No bridge runs until a call comes.
pub(crate) fn start(base: Base) -> io::Result<Writer> {
    let (tx, rx) = mpsc::sync_channel(QUEUE_CAPACITY);
    std::thread::Builder::new()
        .name("agento11y-bridge".to_owned())
        .spawn(move || run_writer(rx, base))?;
    Ok(Writer {
        tx,
        dropped: AtomicU64::new(0),
    })
}

struct Bridge {
    child: Child,
    stdin: ChildStdin,
    started: Instant,
}

/// One set of settings and the bridge that sends with them.
struct Destination {
    settings: Arc<Settings>,
    /// `None` while the bridge cannot start with these settings; the reason is in the bridge log.
    launch: Option<Launch>,
    /// When to try setting the bridge up again, after it could not be.
    retry_launch_at: Option<Instant>,
    bridge: Option<Bridge>,
    paused_until: Option<Instant>,
}

impl Destination {
    fn new(settings: Arc<Settings>, base: &Base) -> Self {
        let mut destination = Self {
            settings,
            launch: None,
            retry_launch_at: None,
            bridge: None,
            paused_until: None,
        };
        destination.set_up(base);
        destination
    }

    /// Sets the bridge up unless it is, or a failed try is too recent.
    fn set_up(&mut self, base: &Base) {
        if self.launch.is_some() || self.retry_launch_at.is_some_and(|at| Instant::now() < at) {
            return;
        }
        match Launch::new(&self.settings, base) {
            Ok(launch) => {
                tracing::info!(
                    "agento11y on: {}; bridge {} with {}",
                    self.settings.describe(),
                    launch.script.display(),
                    launch.runtime.display()
                );
                self.launch = Some(launch);
                self.retry_launch_at = None;
            }
            Err(reason) => {
                log_line(&base.log_path, &reason);
                tracing::warn!("{reason}");
                self.retry_launch_at = Some(Instant::now() + LAUNCH_RETRY);
            }
        }
    }

    /// Before the bridge is started again: a script or runtime that has gone since the last start is
    /// looked for and written again, instead of every later record failing on the missing file.
    fn set_up_again_if_gone(&mut self, base: &Base) {
        if self.bridge.is_none() && self.launch.as_ref().is_some_and(|l| !l.is_intact()) {
            self.launch = None;
            self.set_up(base);
        }
    }

    fn idle(&self) -> Duration {
        self.launch
            .as_ref()
            .map_or(DEFAULT_IDLE, |launch| launch.idle)
    }

    fn close_bridge(&mut self) {
        if let Some(bridge) = self.bridge.take() {
            close(bridge);
        }
    }
}

fn run_writer(rx: Receiver<Job>, base: Base) {
    let mut current: Option<Destination> = None;
    loop {
        let idle = current.as_ref().map_or(DEFAULT_IDLE, Destination::idle);
        match rx.recv_timeout(idle) {
            Ok(Job { record, settings }) => {
                let mut line = record.to_json_line();
                if line.is_empty() {
                    continue;
                }
                line.push('\n');
                // A rewrite that changed nothing (setup.sh run again) keeps the running bridge
                let destination = match current.take() {
                    Some(same) if same.settings.is_same(&settings) => same,
                    other => {
                        if let Some(mut old) = other {
                            old.close_bridge();
                        }
                        Destination::new(settings, &base)
                    }
                };
                let destination = current.insert(destination);
                destination.set_up(&base);
                destination.set_up_again_if_gone(&base);
                if let Some(launch) = &destination.launch {
                    deliver(
                        &mut destination.bridge,
                        &mut destination.paused_until,
                        launch,
                        &base,
                        line.as_bytes(),
                    );
                }
            }
            Err(RecvTimeoutError::Timeout) => {
                if let Some(destination) = current.as_mut() {
                    destination.close_bridge();
                }
            }
            Err(RecvTimeoutError::Disconnected) => {
                if let Some(mut last) = current.take() {
                    last.close_bridge();
                }
                return;
            }
        }
    }
}

/// Writes one line, starting the bridge first if needed and once more if the write fails.
fn deliver(
    bridge: &mut Option<Bridge>,
    paused_until: &mut Option<Instant>,
    launch: &Launch,
    base: &Base,
    line: &[u8],
) {
    for _ in 0..2 {
        if bridge.is_none() {
            if paused_until.is_some_and(|until| Instant::now() < until) {
                return;
            }
            match spawn(launch, base) {
                Ok(started) => {
                    tracing::info!(pid = started.child.id(), "started the agento11y bridge");
                    *bridge = Some(started);
                    *paused_until = None;
                }
                Err(err) => {
                    log_line(
                        &base.log_path,
                        &format!("crok could not start the bridge: {err}"),
                    );
                    tracing::warn!(%err, "could not start the agento11y bridge");
                    *paused_until = Some(Instant::now() + RESTART_BACKOFF);
                    return;
                }
            }
        }
        let Some(running) = bridge.as_mut() else {
            return;
        };
        match running
            .stdin
            .write_all(line)
            .and_then(|()| running.stdin.flush())
        {
            Ok(()) => return,
            Err(err) => {
                let lived = running.started.elapsed();
                tracing::warn!(%err, "the agento11y bridge stopped reading; restarting it");
                if let Some(dead) = bridge.take() {
                    close(dead);
                }
                if lived < MIN_HEALTHY_LIFETIME {
                    log_line(
                        &base.log_path,
                        &format!(
                            "the bridge exited {}s after it started; crok waits {}s before starting another",
                            lived.as_secs(),
                            RESTART_BACKOFF.as_secs()
                        ),
                    );
                    *paused_until = Some(Instant::now() + RESTART_BACKOFF);
                    return;
                }
            }
        }
    }
}

/// Closes the bridge's stdin, which makes it flush and exit, and reaps it off this thread.
fn close(bridge: Bridge) {
    let Bridge {
        mut child, stdin, ..
    } = bridge;
    drop(stdin);
    let _ = std::thread::Builder::new()
        .name("agento11y-bridge-reap".to_owned())
        .spawn(move || {
            let _ = child.wait();
        });
}

fn spawn(launch: &Launch, base: &Base) -> io::Result<Bridge> {
    let log = open_log(&base.log_path)?;
    log_line(
        &base.log_path,
        &format!(
            "crok {} starts the bridge with {}",
            std::process::id(),
            launch.runtime.display()
        ),
    );
    let mut cmd = Command::new(&launch.runtime);
    if cfg!(windows) {
        cmd.args(["-e", DETACHED_START]);
    }
    cmd.arg(&launch.script)
        .current_dir(&base.home)
        .stdin(Stdio::piped())
        .stdout(log.try_clone()?)
        .stderr(log);
    if launch.replace_inherited {
        for (name, _) in std::env::vars_os() {
            if name.to_str().is_some_and(is_bridge_var) {
                cmd.env_remove(&name);
            }
        }
    }
    // A user's NODE_OPTIONS (--require hooks, inspectors) has no business in the bridge.
    cmd.env_remove("NODE_OPTIONS");
    cmd.envs(&launch.env);
    let surface = xai_grok_sampler::observe::surface();
    let eval = EvalRun::from_env();
    cmd.env(
        "AGENTO11Y_TAGS",
        client_tags(
            &launch.user_tags,
            &process_tags(surface.as_deref(), host_name().as_deref(), eval.as_ref()),
        ),
    );
    xai_tty_utils::detach_std_command(&mut cmd);
    // Detached on purpose: when crok exits, the bridge outlives it only to flush, and exits
    // when its stdin closes. A bridge crok closes itself is reaped in `close`.
    #[allow(clippy::disallowed_methods)]
    let mut child = cmd.spawn()?;
    let stdin = child
        .stdin
        .take()
        .ok_or_else(|| io::Error::other("bridge started without a stdin pipe"))?;
    Ok(Bridge {
        child,
        stdin,
        started: Instant::now(),
    })
}

/// The experiment trial this crok runs in, from the runner's `CROK_EVAL_RUN` and `CROK_EVAL_TRIAL`
/// (`evals/run.py`): its traffic is tagged `origin=eval`, so production rules and dashboards can
/// leave it out.
pub(crate) struct EvalRun {
    run: String,
    trial: Option<String>,
}

impl EvalRun {
    fn from_env() -> Option<Self> {
        let clean = |value: String| {
            let value: String = value
                .trim()
                .chars()
                .map(|c| if c == ',' || c == '=' { '-' } else { c })
                .collect();
            (!value.is_empty()).then_some(value)
        };
        let run = std::env::var("CROK_EVAL_RUN").ok().and_then(clean)?;
        let trial = std::env::var("CROK_EVAL_TRIAL").ok().and_then(clean);
        Some(Self { run, trial })
    }
}

/// What this process adds to the configured tags: `surface`, `host`, and `origin` (`local` for the
/// TUI and Crok Desktop, `headless` for `crok -p`, `eval` with `eval_run` and `eval_trial` under the
/// experiment runner). A turn started from the web or a phone says `origin=relay` on its own records.
pub(crate) fn process_tags<'a>(
    surface: Option<&'a str>,
    host: Option<&'a str>,
    eval: Option<&'a EvalRun>,
) -> Vec<(&'static str, &'a str)> {
    let origin = match (eval, surface) {
        (Some(_), _) => "eval",
        (None, Some("headless")) => "headless",
        (None, _) => "local",
    };
    let mut tags = vec![("origin", origin)];
    tags.extend(surface.map(|surface| ("surface", surface)));
    tags.extend(host.map(|host| ("host", host)));
    if let Some(eval) = eval {
        tags.push(("eval_run", eval.run.as_str()));
        tags.extend(eval.trial.as_deref().map(|trial| ("eval_trial", trial)));
    }
    tags
}

/// The bridge's client tags: the configured ones plus the process's own ([`process_tags`]), each
/// unless the configured ones set it. Client tags reach the spans and metrics too, so the
/// Performance view can split TUI from desktop, one machine from another now that every install
/// reports to one stack, and real work from experiment runs.
pub(crate) fn client_tags(user_tags: &str, process: &[(&str, &str)]) -> String {
    let mut tags: Vec<String> = user_tags
        .split(',')
        .map(str::trim)
        .filter(|pair| !pair.is_empty())
        .map(str::to_owned)
        .collect();
    for (key, value) in process {
        let named = tags
            .iter()
            .any(|pair| pair.split('=').next().map(str::trim) == Some(*key));
        if !named {
            tags.push(format!("{key}={value}"));
        }
    }
    tags.join(",")
}

/// This machine's name, as a tag value: `gethostname` without `.local`, and without the `,` and
/// `=` that separate tags.
fn host_name() -> Option<String> {
    let name = gethostname::gethostname().to_string_lossy().into_owned();
    let name = name.strip_suffix(".local").unwrap_or(&name);
    let name: String = name
        .chars()
        .map(|c| if c == ',' || c == '=' { '-' } else { c })
        .collect();
    (!name.trim().is_empty()).then(|| name.trim().to_owned())
}

/// Where the bridge script and a downloaded Node live: `home/agento11y/`.
fn bridge_dir(home: &Path) -> PathBuf {
    home.join("agento11y")
}

/// Writes the embedded bridge under `home/agento11y/`, named by its content hash, and removes the
/// copies of other crok versions that none has used for [`KEEP_OTHER_VERSIONS`].
pub(crate) fn write_script(home: &Path) -> io::Result<PathBuf> {
    let dir = bridge_dir(home);
    std::fs::create_dir_all(&dir)?;
    let hash = blake3::hash(BRIDGE_JS.as_bytes()).to_hex();
    let name = format!("bridge-{}.mjs", hash.get(..12).unwrap_or(hash.as_str()));
    let path = dir.join(&name);
    let current = std::fs::metadata(&path).is_ok_and(|m| m.len() == BRIDGE_JS.len() as u64);
    if current {
        mark_used(&path);
    } else {
        let partial = dir.join(format!("{name}.{}.partial", std::process::id()));
        std::fs::write(&partial, BRIDGE_JS)?;
        std::fs::rename(&partial, &path)?;
    }
    if let Ok(entries) = std::fs::read_dir(&dir) {
        for entry in entries.flatten() {
            let file_name = entry.file_name();
            let Some(file_name) = file_name.to_str() else {
                continue;
            };
            if file_name != name
                && file_name.starts_with("bridge-")
                && file_name.ends_with(".mjs")
                && is_unused(&entry.path())
            {
                let _ = std::fs::remove_file(entry.path());
            }
        }
    }
    Ok(path)
}

/// Records that a crok uses `path` now (its modification time), so other versions keep it.
pub(crate) fn mark_used(path: &Path) {
    if let Ok(file) = open_attributes(path) {
        let _ = file.set_modified(std::time::SystemTime::now());
    }
}

/// Opens the file or folder at `path` to change its times.
fn open_attributes(path: &Path) -> io::Result<File> {
    let mut options = OpenOptions::new();
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        const FILE_WRITE_ATTRIBUTES: u32 = 0x100;
        // Without it Windows opens no folder.
        const FILE_FLAG_BACKUP_SEMANTICS: u32 = 0x0200_0000;
        options
            .access_mode(FILE_WRITE_ATTRIBUTES)
            .custom_flags(FILE_FLAG_BACKUP_SEMANTICS);
    }
    #[cfg(not(windows))]
    options.read(true);
    options.open(path)
}

/// Whether no crok has written or [`mark_used`] `path` for [`KEEP_OTHER_VERSIONS`]. One whose age
/// cannot be read stays.
pub(crate) fn is_unused(path: &Path) -> bool {
    std::fs::metadata(path)
        .and_then(|meta| meta.modified())
        .ok()
        .and_then(|modified| modified.elapsed().ok())
        .is_some_and(|age| age > KEEP_OTHER_VERSIONS)
}

fn open_log(path: &Path) -> io::Result<File> {
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir)?;
    }
    if std::fs::metadata(path).is_ok_and(|m| m.len() > MAX_LOG_BYTES) {
        let _ = std::fs::rename(path, path.with_extension("log.1"));
    }
    let mut options = OpenOptions::new();
    options.create(true).append(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    options.open(path)
}

/// Appends a line from crok itself to the bridge log, so the log alone explains a quiet bridge.
pub(crate) fn log_line(path: &Path, message: &str) {
    if let Ok(mut log) = open_log(path) {
        let now = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap_or_default();
        let _ = writeln!(log, "{} INFO crok: {message}", utc_timestamp(now));
    }
}

/// `2026-10-16T06:08:26.269Z`, the format the bridge's own lines use.
fn utc_timestamp(since_epoch: Duration) -> String {
    let secs = since_epoch.as_secs();
    let days = i64::try_from(secs / 86_400).unwrap_or_default();
    let rem = secs % 86_400;
    // Civil date from days since 1970-01-01 (Howard Hinnant's algorithm).
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1_460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = yoe + era * 400 + i64::from(month <= 2);
    format!(
        "{year:04}-{month:02}-{day:02}T{:02}:{:02}:{:02}.{:03}Z",
        rem / 3_600,
        rem % 3_600 / 60,
        rem % 60,
        since_epoch.subsec_millis()
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Sets `path`'s modification time to `age` ago.
    fn age(path: &Path, age: Duration) {
        let file = open_attributes(path).unwrap();
        file.set_modified(std::time::SystemTime::now() - age)
            .unwrap();
    }

    #[test]
    fn the_script_is_written_once_and_copies_long_unused_go() {
        let home = tempfile::tempdir().unwrap();
        let dir = home.path().join("agento11y");
        std::fs::create_dir_all(&dir).unwrap();
        // Another crok version's script, last used long ago, and one a running crok may start again.
        let stale = dir.join("bridge-000000000000.mjs");
        let in_use = dir.join("bridge-111111111111.mjs");
        std::fs::write(&stale, "old").unwrap();
        std::fs::write(&in_use, "other version").unwrap();
        age(&stale, KEEP_OTHER_VERSIONS + Duration::from_secs(60));
        age(&in_use, KEEP_OTHER_VERSIONS - Duration::from_secs(3600));

        let path = write_script(home.path()).unwrap();
        assert_eq!(std::fs::read_to_string(&path).unwrap(), BRIDGE_JS);
        assert_eq!(write_script(home.path()).unwrap(), path);
        let mut names: Vec<_> = std::fs::read_dir(&dir)
            .unwrap()
            .map(|e| e.unwrap().file_name())
            .collect();
        names.sort();
        let mut expected = [
            in_use.file_name().unwrap().to_owned(),
            path.file_name().unwrap().to_owned(),
        ];
        expected.sort();
        assert_eq!(names, expected);
    }

    #[test]
    fn using_the_script_again_keeps_it_from_other_versions() {
        let home = tempfile::tempdir().unwrap();
        let path = write_script(home.path()).unwrap();
        age(&path, KEEP_OTHER_VERSIONS + Duration::from_secs(60));
        assert!(is_unused(&path));
        assert_eq!(write_script(home.path()).unwrap(), path);
        assert!(!is_unused(&path), "a start counts as a use");
        assert!(!is_unused(&home.path().join("agento11y/none.mjs")));
    }

    #[test]
    fn a_launch_whose_script_or_runtime_has_gone_is_not_intact() {
        let home = tempfile::tempdir().unwrap();
        let script = write_script(home.path()).unwrap();
        let runtime = home.path().join("node");
        std::fs::write(&runtime, "").unwrap();
        let launch = Launch {
            runtime: runtime.clone(),
            script: script.clone(),
            env: BTreeMap::new(),
            user_tags: String::new(),
            replace_inherited: false,
            idle: DEFAULT_IDLE,
        };
        assert!(launch.is_intact());
        std::fs::remove_file(&script).unwrap();
        assert!(
            !launch.is_intact(),
            "another crok version removed the script"
        );
        write_script(home.path()).unwrap();
        std::fs::remove_file(&runtime).unwrap();
        assert!(!launch.is_intact(), "the Node it found was uninstalled");
    }

    #[test]
    fn process_tags_join_the_configured_tags_unless_they_name_them() {
        let tags =
            |user: &str, surface, host| client_tags(user, &process_tags(surface, host, None));
        assert_eq!(
            tags("", Some("desktop"), None),
            "origin=local,surface=desktop"
        );
        assert_eq!(
            tags("team=me,", Some("tui"), Some("mbp")),
            "team=me,origin=local,surface=tui,host=mbp"
        );
        assert_eq!(
            tags("surface=laptop", Some("tui"), Some("mbp")),
            "surface=laptop,origin=local,host=mbp"
        );
        assert_eq!(
            tags("host=build-box", None, Some("mbp")),
            "host=build-box,origin=local"
        );
        assert_eq!(
            tags("team=me", Some("headless"), None),
            "team=me,origin=headless,surface=headless"
        );
    }

    #[test]
    fn an_experiment_trial_is_tagged_as_eval_traffic() {
        let eval = EvalRun {
            run: "nightly-1".to_owned(),
            trial: Some("s2-fix-test-3".to_owned()),
        };
        assert_eq!(
            client_tags(
                "",
                &process_tags(Some("headless"), Some("mbp"), Some(&eval))
            ),
            "origin=eval,surface=headless,host=mbp,eval_run=nightly-1,eval_trial=s2-fix-test-3"
        );
    }

    #[test]
    fn the_host_name_is_a_tag_value() {
        let host = host_name().expect("this machine has a name");
        assert!(!host.contains([',', '=']));
        assert!(!host.ends_with(".local"));
    }

    #[test]
    fn log_timestamps_match_the_bridge_format() {
        let at = |secs: u64, millis: u64| {
            utc_timestamp(Duration::from_secs(secs) + Duration::from_millis(millis))
        };
        assert_eq!(at(0, 0), "1970-01-01T00:00:00.000Z");
        assert_eq!(at(1_792_130_906, 269), "2026-10-16T06:08:26.269Z");
        assert_eq!(at(951_782_400, 5), "2000-02-29T00:00:00.005Z");
    }

    #[test]
    fn the_embedded_bridge_is_the_built_bundle() {
        assert!(BRIDGE_JS.starts_with("// Generated by build.mjs"));
        assert!(BRIDGE_JS.contains("startStreamingGeneration"));
    }

    fn env_settings(vars: &[(&str, &str)]) -> Settings {
        let home = tempfile::tempdir().unwrap();
        let vars = vars
            .iter()
            .map(|(key, value)| ((*key).to_owned(), (*value).to_owned()));
        Settings::load(home.path(), None, vars).unwrap()
    }

    /// The tags are added when the bridge starts, and crok's version only when the settings name none.
    #[test]
    fn the_bridge_environment_is_the_settings_plus_crok_version() {
        let settings = env_settings(&[
            ("AGENTO11Y_ENDPOINT", "https://a.example"),
            ("AGENTO11Y_TAGS", "team=me"),
            ("OTEL_EXPORTER_OTLP_ENDPOINT", "https://otlp.example"),
        ]);
        let env = bridge_env(&settings, "2.3.4");
        assert_eq!(env.get("AGENTO11Y_TAGS"), None);
        assert_eq!(
            env.get("AGENTO11Y_AGENT_VERSION").map(String::as_str),
            Some("2.3.4")
        );
        assert_eq!(
            env.get("AGENTO11Y_ENDPOINT").map(String::as_str),
            Some("https://a.example")
        );
        assert_eq!(
            env.get("AGENTO11Y_PROTOCOL").map(String::as_str),
            Some("http")
        );
        assert_eq!(env.len(), 4, "{env:?}");

        let own = env_settings(&[
            ("AGENTO11Y_ENDPOINT", "https://a.example"),
            ("AGENTO11Y_AGENT_VERSION", "pinned"),
        ]);
        assert_eq!(
            bridge_env(&own, "2.3.4")
                .get("AGENTO11Y_AGENT_VERSION")
                .map(String::as_str),
            Some("pinned")
        );
        let unversioned = bridge_env(&env_settings(&[("AGENTO11Y_ENDPOINT", "x")]), "");
        assert_eq!(unversioned.get("AGENTO11Y_AGENT_VERSION"), None);
    }

    /// A stand-in `node` that says it is v22, so a launch needs no real runtime.
    #[cfg(unix)]
    fn fake_node(dir: &Path) -> PathBuf {
        use std::os::unix::fs::PermissionsExt;
        let path = dir.join("node");
        std::fs::write(&path, "#!/bin/sh\necho v22.1.0\n").unwrap();
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755)).unwrap();
        path
    }

    #[cfg(unix)]
    #[test]
    fn a_launch_takes_its_runtime_tags_and_idle_time_from_the_settings() {
        let home = tempfile::tempdir().unwrap();
        let node = fake_node(home.path());
        let base = Base {
            home: home.path().to_owned(),
            log_path: home.path().join("logs/agento11y.log"),
            agent_version: "1.0.0".to_owned(),
        };
        let settings = env_settings(&[
            ("AGENTO11Y_ENDPOINT", "https://a.example"),
            ("AGENTO11Y_TAGS", "team=me,env=dev"),
            ("CROK_AGENTO11Y_NODE", node.to_str().unwrap()),
            ("CROK_AGENTO11Y_IDLE_SECS", "7"),
        ]);
        let launch = Launch::new(&settings, &base).unwrap();
        assert_eq!(launch.runtime, node);
        assert_eq!(launch.script, write_script(home.path()).unwrap());
        assert_eq!(launch.user_tags, "team=me,env=dev");
        assert_eq!(launch.idle, Duration::from_secs(7));
        assert!(!launch.replace_inherited, "settings from the environment");
        assert!(launch.is_intact());

        for idle in ["soon", "-1", "1.5", ""] {
            let settings = env_settings(&[
                ("AGENTO11Y_ENDPOINT", "https://a.example"),
                ("CROK_AGENTO11Y_NODE", node.to_str().unwrap()),
                ("CROK_AGENTO11Y_IDLE_SECS", idle),
            ]);
            assert_eq!(
                Launch::new(&settings, &base).unwrap().idle,
                DEFAULT_IDLE,
                "{idle:?} is not a number of seconds"
            );
        }

        std::fs::write(
            home.path().join(crate::settings::ENV_FILE_NAME),
            format!(
                "AGENTO11Y_ENDPOINT=https://a.example\nCROK_AGENTO11Y_NODE={}\n",
                node.display()
            ),
        )
        .unwrap();
        let from_file = Settings::load(home.path(), None, Vec::new()).unwrap();
        assert!(
            Launch::new(&from_file, &base).unwrap().replace_inherited,
            "the settings file is the whole configuration"
        );
    }

    #[test]
    fn a_launch_without_a_usable_runtime_says_why() {
        let home = tempfile::tempdir().unwrap();
        let base = Base {
            home: home.path().to_owned(),
            log_path: home.path().join("logs/agento11y.log"),
            agent_version: String::new(),
        };
        let settings = env_settings(&[
            ("AGENTO11Y_ENDPOINT", "https://a.example"),
            ("CROK_AGENTO11Y_NODE", "/nonexistent/node"),
        ]);
        let Err(reason) = Launch::new(&settings, &base) else {
            panic!("a launch with no runtime");
        };
        assert_eq!(
            reason,
            "CROK_AGENTO11Y_NODE names /nonexistent/node, which is not Node 20+ or Bun"
        );
        assert!(
            !home.path().join("agento11y").exists(),
            "no script is written for a bridge that cannot start"
        );
    }

    #[test]
    fn client_tags_ignore_blank_pairs_and_match_keys_loosely() {
        let process = [("origin", "local"), ("surface", "tui")];
        assert_eq!(client_tags("", &[]), "");
        assert_eq!(client_tags(" , ,", &process), "origin=local,surface=tui");
        assert_eq!(
            client_tags(" team = me , surface =desktop", &process),
            "team = me,surface =desktop,origin=local",
            "a configured key with spaces around it still counts as set"
        );
        assert_eq!(
            client_tags("origin=eval-local", &process),
            "origin=eval-local,surface=tui"
        );
        assert_eq!(
            client_tags("flag", &process),
            "flag,origin=local,surface=tui"
        );
    }

    #[test]
    fn process_tags_say_headless_only_for_headless_and_eval_wins() {
        let eval = EvalRun {
            run: "r".to_owned(),
            trial: None,
        };
        assert_eq!(process_tags(None, None, None), [("origin", "local")]);
        assert_eq!(
            process_tags(Some("agent"), None, None),
            [("origin", "local"), ("surface", "agent")]
        );
        assert_eq!(
            process_tags(None, Some("box"), Some(&eval)),
            [("origin", "eval"), ("host", "box"), ("eval_run", "r")],
            "a trial without a number has no eval_trial"
        );
    }

    #[test]
    fn crok_lines_in_the_bridge_log_are_timestamped_and_appended() {
        let home = tempfile::tempdir().unwrap();
        let path = home.path().join("logs").join("agento11y.log");
        log_line(&path, "first");
        log_line(&path, "second");
        let text = std::fs::read_to_string(&path).unwrap();
        let lines: Vec<_> = text.lines().collect();
        assert_eq!(lines.len(), 2);
        for (line, message) in lines.iter().zip(["first", "second"]) {
            let (stamp, rest) = line.split_once(' ').unwrap();
            assert_eq!(rest, format!("INFO crok: {message}"));
            assert_eq!(stamp.len(), "2026-10-16T06:08:26.269Z".len(), "{stamp}");
            assert!(stamp.ends_with('Z') && stamp.as_bytes().get(10) == Some(&b'T'));
        }
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = std::fs::metadata(&path).unwrap().permissions().mode();
            assert_eq!(mode & 0o777, 0o600, "the log can hold prompts: owner only");
        }
    }

    #[test]
    fn a_log_past_its_size_is_set_aside_keeping_one_older_file() {
        let home = tempfile::tempdir().unwrap();
        let path = home.path().join("agento11y.log");
        let older = home.path().join("agento11y.log.1");
        std::fs::write(&older, "the oldest").unwrap();
        std::fs::write(&path, vec![b'x'; MAX_LOG_BYTES as usize + 1]).unwrap();
        log_line(&path, "fresh");
        assert_eq!(
            std::fs::metadata(&older).unwrap().len(),
            MAX_LOG_BYTES + 1,
            "the full log replaced the older one"
        );
        assert!(
            std::fs::read_to_string(&path)
                .unwrap()
                .ends_with("INFO crok: fresh\n")
        );
        // At the limit exactly, the log is kept.
        std::fs::write(&path, vec![b'y'; MAX_LOG_BYTES as usize]).unwrap();
        log_line(&path, "kept");
        assert!(std::fs::metadata(&path).unwrap().len() > MAX_LOG_BYTES);
        assert_eq!(std::fs::metadata(&older).unwrap().len(), MAX_LOG_BYTES + 1);
    }

    #[test]
    fn a_log_that_cannot_be_opened_is_skipped_quietly() {
        let home = tempfile::tempdir().unwrap();
        // The log's directory is a file: nothing can be written, and nothing panics.
        let blocked = home.path().join("logs");
        std::fs::write(&blocked, "").unwrap();
        log_line(&blocked.join("agento11y.log"), "lost");
        assert!(open_log(&blocked.join("agento11y.log")).is_err());
    }

    #[test]
    fn log_timestamps_handle_century_and_leap_days() {
        let at = |secs: u64| utc_timestamp(Duration::from_secs(secs));
        assert_eq!(at(1_709_164_800), "2024-02-29T00:00:00.000Z");
        assert_eq!(at(1_735_689_599), "2024-12-31T23:59:59.000Z");
        assert_eq!(
            at(4_107_542_400),
            "2100-03-01T00:00:00.000Z",
            "2100 is no leap year"
        );
        assert_eq!(at(13_574_563_200), "2400-02-29T00:00:00.000Z");
    }

    #[cfg(unix)]
    #[test]
    fn a_record_describes_itself_by_its_kind() {
        let event = crate::test_support::step_event("describe-1");
        let record = Record::Event(event);
        assert_eq!(record.describe(), "step");
        let line: serde_json::Value = serde_json::from_str(&record.to_json_line()).unwrap();
        assert_eq!(line.get("type").and_then(|v| v.as_str()), Some("step"));
        assert_eq!(
            line.get("conversationId").and_then(|v| v.as_str()),
            Some("describe-1")
        );
        assert_eq!(
            line.get("stepName").and_then(|v| v.as_str()),
            Some("permission")
        );
    }
}

#[cfg(test)]
#[cfg(unix)]
#[path = "bridge_writer_tests.rs"]
mod writer_tests;
