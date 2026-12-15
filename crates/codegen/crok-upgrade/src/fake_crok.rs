//! Stand-ins for a released `crok` (and for the Crok Desktop installer) that the tests put into release
//! archives and run: a shell script on macOS and Linux, a small Windows program on Windows.
//!
//! The Windows program is compiled once per test binary with the `rustc` that builds the tests, and reads what to
//! do from a few lines appended to its own file, so one compile serves every behaviour. Shared by the unit tests and
//! (through `#[path]`) the integration tests.
#![allow(dead_code)]

use std::path::Path;

/// What a fake does when it runs.
#[derive(Debug, Clone, Default)]
pub struct Behaviour {
    /// A line printed to stdout.
    pub stdout: Option<String>,
    /// A line printed to stderr.
    pub stderr: Option<String>,
    /// The exit code (0 when unset).
    pub exit: i32,
    /// Exit with 9 unless the first argument is this.
    pub require_arg: Option<String>,
    /// Exit with 9 unless this variable has this value.
    pub require_env: Option<(String, String)>,
    /// Sleep this long first.
    pub sleep_ms: u64,
    /// Write the arguments, one per line, to this file.
    pub record: Option<String>,
    /// Act as the Crok Desktop installer: put a new `Crok Desktop.exe` and `resources/crok/crok.exe`
    /// into the folder named by the last argument, `/D=<dir>` (which may hold spaces).
    pub install: bool,
}

impl Behaviour {
    /// `crok --version` printing `crok <version>`.
    pub fn version(version: &str) -> Self {
        Self {
            stdout: Some(format!("crok {version}")),
            ..Self::default()
        }
    }

    /// Fails with `stderr` and `code`, as a binary for another machine or a broken build would.
    pub fn failing(stderr: &str, code: i32) -> Self {
        Self {
            stderr: Some(stderr.to_string()),
            exit: code,
            ..Self::default()
        }
    }

    pub fn bytes(&self) -> Vec<u8> {
        program(self)
    }
}

/// A fake `crok` answering `--version` (and anything else) with `crok <version>`.
pub fn crok(version: &str) -> Vec<u8> {
    Behaviour::version(version).bytes()
}

/// Writes `bytes` to `path` and makes it executable.
pub fn write_executable(path: &Path, bytes: &[u8]) {
    std::fs::write(path, bytes).unwrap_or_else(|error| panic!("{}: {error}", path.display()));
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o755)).unwrap();
    }
}

#[cfg(not(windows))]
fn program(behaviour: &Behaviour) -> Vec<u8> {
    fn quote(text: &str) -> String {
        format!("'{}'", text.replace('\'', r"'\''"))
    }
    let mut script = String::from("#!/bin/sh\n");
    if let Some(arg) = &behaviour.require_arg {
        script.push_str(&format!("[ \"$1\" = {} ] || exit 9\n", quote(arg)));
    }
    if let Some((name, value)) = &behaviour.require_env {
        script.push_str(&format!("[ \"${name}\" = {} ] || exit 9\n", quote(value)));
    }
    if let Some(record) = &behaviour.record {
        script.push_str(&format!("printf '%s\\n' \"$@\" > {}\n", quote(record)));
    }
    if behaviour.install {
        script.push_str(
            "for last in \"$@\"; do :; done\n\
             dir=\"${last#/D=}\"\n\
             mkdir -p \"$dir/resources/crok\" || exit 1\n\
             printf 'new app' > \"$dir/Crok Desktop.exe\"\n\
             printf 'new crok' > \"$dir/resources/crok/crok.exe\"\n",
        );
    }
    if behaviour.sleep_ms > 0 {
        script.push_str(&format!(
            "sleep {}.{:03}\n",
            behaviour.sleep_ms / 1000,
            behaviour.sleep_ms % 1000
        ));
    }
    if let Some(line) = &behaviour.stdout {
        script.push_str(&format!("printf '%s\\n' {}\n", quote(line)));
    }
    if let Some(line) = &behaviour.stderr {
        script.push_str(&format!("printf '%s\\n' {} >&2\n", quote(line)));
    }
    script.push_str(&format!("exit {}\n", behaviour.exit));
    script.into_bytes()
}

/// Marks where the behaviour starts in a compiled fake.
#[cfg(windows)]
const SPEC_MARKER: &str = "\n#CROK-FAKE-SPEC#\n";

#[cfg(windows)]
fn program(behaviour: &Behaviour) -> Vec<u8> {
    let mut bytes = compiled().to_vec();
    let mut spec = String::from(SPEC_MARKER);
    let mut line = |key: &str, value: &str| spec.push_str(&format!("{key}={value}\n"));
    if let Some(value) = &behaviour.stdout {
        line("stdout", value);
    }
    if let Some(value) = &behaviour.stderr {
        line("stderr", value);
    }
    line("exit", &behaviour.exit.to_string());
    if let Some(value) = &behaviour.require_arg {
        line("require_arg", value);
    }
    if let Some((name, value)) = &behaviour.require_env {
        line("require_env", &format!("{name}={value}"));
    }
    if behaviour.sleep_ms > 0 {
        line("sleep_ms", &behaviour.sleep_ms.to_string());
    }
    if let Some(value) = &behaviour.record {
        line("record", value);
    }
    if behaviour.install {
        line("install", "1");
    }
    bytes.extend_from_slice(spec.as_bytes());
    bytes
}

/// The program every Windows fake is: it finds its behaviour after the last marker in its own file. A PE file
/// runs the same with bytes appended to it.
#[cfg(any(windows, test))]
pub const SOURCE: &str = r#"
use std::time::Duration;
fn main() {
    let me = std::fs::read(std::env::current_exe().unwrap()).unwrap();
    let marker = b"\n#CROK-FAKE-SPEC#\n";
    let at = me.windows(marker.len()).rposition(|w| w == marker).expect("no behaviour");
    let spec = String::from_utf8_lossy(&me[at + marker.len()..]).into_owned();
    let get = |key: &str| {
        spec.lines()
            .find_map(|line| line.strip_prefix(key).and_then(|rest| rest.strip_prefix('=')))
            .map(str::to_string)
    };
    let args: Vec<String> = std::env::args().skip(1).collect();
    if let Some(arg) = get("require_arg") {
        if args.first() != Some(&arg) {
            std::process::exit(9);
        }
    }
    if let Some(pair) = get("require_env") {
        let (name, value) = pair.split_once('=').unwrap();
        if std::env::var(name).ok().as_deref() != Some(value) {
            std::process::exit(9);
        }
    }
    if let Some(path) = get("record") {
        let mut text = String::new();
        for arg in &args {
            text.push_str(arg);
            text.push('\n');
        }
        std::fs::write(path, text).unwrap();
    }
    if get("install").is_some() {
        let at = args.iter().position(|arg| arg.starts_with("/D=")).expect("no /D=");
        let dir = args[at..].join(" ");
        let dir = std::path::PathBuf::from(&dir[3..]);
        std::fs::create_dir_all(dir.join("resources").join("crok")).unwrap();
        std::fs::write(dir.join("Crok Desktop.exe"), "new app").unwrap();
        std::fs::write(dir.join("resources").join("crok").join("crok.exe"), "new crok").unwrap();
    }
    if let Some(ms) = get("sleep_ms") {
        std::thread::sleep(Duration::from_millis(ms.parse().unwrap()));
    }
    if let Some(line) = get("stdout") {
        println!("{line}");
    }
    if let Some(line) = get("stderr") {
        eprintln!("{line}");
    }
    std::process::exit(get("exit").and_then(|code| code.parse().ok()).unwrap_or(0));
}
"#;

/// The fake program, compiled once per test binary. `CROK_UPGRADE_FAKE_EXE` names one built beforehand instead
/// (from [`SOURCE`]), for a machine that runs the tests without a Rust toolchain (a cross-built test under Wine).
#[cfg(windows)]
fn compiled() -> &'static [u8] {
    static EXE: std::sync::OnceLock<Vec<u8>> = std::sync::OnceLock::new();
    EXE.get_or_init(|| {
        if let Some(prebuilt) = std::env::var_os("CROK_UPGRADE_FAKE_EXE") {
            return std::fs::read(&prebuilt).expect("reading CROK_UPGRADE_FAKE_EXE");
        }
        let dir = tempfile::Builder::new()
            .prefix("crok-upgrade-fake-")
            .tempdir()
            .unwrap();
        let source = dir.path().join("fake_crok.rs");
        let exe = dir.path().join("fake_crok.exe");
        std::fs::write(&source, SOURCE).unwrap();
        let rustc = std::env::var_os("RUSTC").unwrap_or_else(|| "rustc".into());
        // From the crate's folder, so rustup picks the toolchain the repository pins.
        let output = std::process::Command::new(rustc)
            .current_dir(env!("CARGO_MANIFEST_DIR"))
            .args([
                "--edition",
                "2021",
                "-C",
                "opt-level=0",
                "-C",
                "debuginfo=0",
                "-o",
            ])
            .arg(&exe)
            .arg(&source)
            .output()
            .expect("running rustc to build the fake crok");
        assert!(
            output.status.success(),
            "building the fake crok failed: {}",
            String::from_utf8_lossy(&output.stderr)
        );
        std::fs::read(&exe).unwrap()
    })
}
