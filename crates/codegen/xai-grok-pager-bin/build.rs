use std::path::Path;
use std::process::Command;
fn git_stdout(args: &[&str]) -> Option<String> {
    Command::new("git")
        .args(args)
        .output()
        .ok()
        .filter(|o| o.status.success())
        .and_then(|o| String::from_utf8(o.stdout).ok())
        .map(|s| s.trim().to_string())
}
fn main() {
    // Windows gives a program's main thread 1 MiB of stack, where Linux and macOS give 8 MiB, and
    // `crok agent stdio` overflowed it on Windows before answering its first request. Ask the MSVC
    // linker for the same 8 MiB the other systems give.
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("windows")
        && std::env::var("CARGO_CFG_TARGET_ENV").as_deref() == Ok("msvc")
    {
        println!("cargo:rustc-link-arg-bins=/STACK:8388608");
    }
    println!("cargo:rerun-if-env-changed=GROK_VERSION");
    println!("cargo:rerun-if-env-changed=CROK_VERSION");
    let mut watch_paths = Vec::new();
    watch_paths.extend(git_stdout(&["rev-parse", "--git-path", "HEAD"]));
    watch_paths.extend(git_stdout(&["rev-parse", "--git-path", "logs/HEAD"]));
    if let Some(head_ref) = git_stdout(&["symbolic-ref", "-q", "HEAD"]) {
        watch_paths.extend(git_stdout(&["rev-parse", "--git-path", &head_ref]));
    }
    for path in watch_paths.iter().filter(|p| Path::new(p).exists()) {
        println!("cargo:rerun-if-changed={path}");
    }
    let commit = git_stdout(&["rev-parse", "HEAD"])
        .map(|s| s.chars().take(12).collect::<String>())
        .filter(|s| s.len() == 12)
        .unwrap_or_else(|| "unknown".to_string());
    // The fork's release number, shared by this binary and Crok Desktop: VERSION at the repository
    // root. `crok upgrade` compares it with the latest GitHub release. A tree without the file
    // (an upstream checkout) gets 0.0.0 for CROK_RELEASE_VERSION and falls back to GROK_VERSION /
    // CARGO_PKG_VERSION for VERSION_WITH_COMMIT.
    let release_file = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../VERSION");
    println!("cargo:rerun-if-changed={}", release_file.display());
    let file_release_version = std::fs::read_to_string(&release_file)
        .map(|text| text.trim().to_string())
        .ok()
        .filter(|text| !text.is_empty());
    let release_version = file_release_version
        .clone()
        .unwrap_or_else(|| "0.0.0".to_string());
    println!("cargo:rustc-env=CROK_RELEASE_VERSION={release_version}");
    let display_version = std::env::var("CROK_VERSION")
        .ok()
        .filter(|text| !text.is_empty())
        .or(file_release_version)
        .or_else(|| std::env::var("GROK_VERSION").ok())
        .or_else(|| std::env::var("CARGO_PKG_VERSION").ok())
        .unwrap_or_else(|| "0.0.0".to_string());
    println!("cargo:rustc-env=VERSION_WITH_COMMIT={display_version} ({commit})");
    // What Agent Observability groups by (gen_ai.agent.version): the release plus the commit, as
    // semver build metadata, so a dev build or an experiment run is told apart from the release.
    let short_commit = commit.get(..8).unwrap_or(&commit);
    println!("cargo:rustc-env=CROK_AGENT_VERSION={release_version}+{short_commit}");
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("windows")
        && std::env::var("CARGO_CFG_TARGET_ENV").as_deref() == Ok("msvc")
    {
        println!("cargo:rustc-link-arg=/DELAYLOAD:ProjectedFSLib.dll");
        println!("cargo:rustc-link-arg=delayimp.lib");
    }
}
