//! Finding a JavaScript runtime for the bridge, and fetching one for a machine that has none.
//!
//! Crok Desktop starts from Finder with launchd's short PATH (plus Homebrew's), so a Node
//! installed by nvm is not on it: the usual install places are searched too, on Windows its own
//! ([`windows_install_places`]). A machine with no
//! Node 20 or newer (or Bun) gets the official Node build pinned below, downloaded once into
//! `~/.crok/agento11y/` and checked against its SHA-256, so every install can report.

use std::ffi::{OsStr, OsString};
use std::fs::File;
use std::io::{self, Read, Seek, Write};
use std::path::{Component, Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::Duration;

use sha2::{Digest, Sha256};

/// The oldest Node the bundled bridge runs on.
const MIN_NODE_MAJOR: u32 = 20;
/// The Node a machine without one gets: an active LTS release.
const NODE_VERSION: &str = "v24.21.0";
const NODE_DIST: &str = "https://nodejs.org/dist";
/// The file name of Node.js on this system.
const NODE_EXE: &str = if cfg!(windows) { "node.exe" } else { "node" };
/// SHA-256 of each `node-<version>-<platform>.tar.gz` (`.zip` for Windows, the only archive both it
/// and crok unpack), from the release's SHASUMS256.txt.
const NODE_SHA256: [(&str, &str); 6] = [
    (
        "darwin-arm64",
        "bed7eea5325e1108f32ce5228ddd6a5f0f08a499ee42aa7442aea583702f6057",
    ),
    (
        "darwin-x64",
        "1462cb3b3046b815cf8ea436d3da450ec1a9f11dac7e5a46b0ada5305d7e8097",
    ),
    (
        "linux-arm64",
        "724282c3b43aec998aa9527380465b45d229e021b58035f5f4f63095eabfe5d5",
    ),
    (
        "linux-x64",
        "6e1db87ef58b8819e5d5402eff1536491b18edd8eb7bee5ef7897876e88dc5ff",
    ),
    (
        "win-arm64",
        "8779b1bde1d39f8d420e3b57aa657b39891af434d3de44a919044cec06785921",
    ),
    (
        "win-x64",
        "158f7685b44de51f6c0df1d153526cbcd3e1bc739a8dfc607721cef75de9e541",
    ),
];

/// A runtime for the bridge: `explicit` (`CROK_AGENTO11Y_NODE`) when set, else one on this machine
/// ([`find_runtime`]), else the pinned Node, downloaded into `dir` the first time.
pub(crate) fn ensure_runtime(
    explicit: Option<&str>,
    path: Option<&OsStr>,
    home: Option<&Path>,
    dir: &Path,
) -> Result<PathBuf, String> {
    if let Some(explicit) = explicit.filter(|p| !p.trim().is_empty()) {
        return find_runtime(Some(explicit), None, None).ok_or_else(|| {
            format!(
                "CROK_AGENTO11Y_NODE names {explicit}, which is not Node {MIN_NODE_MAJOR}+ or Bun"
            )
        });
    }
    if let Some(found) = find_runtime(None, path, home) {
        return Ok(found);
    }
    let build = NodeBuild::pinned(NODE_DIST).ok_or_else(|| {
        format!(
            "no Node.js {MIN_NODE_MAJOR}+ on this machine and no Node build to download for {}-{}: install Node {MIN_NODE_MAJOR}+ or set CROK_AGENTO11Y_NODE",
            std::env::consts::OS,
            std::env::consts::ARCH
        )
    })?;
    build.fetch_into(dir)
}

/// The runtime on this machine to start the bridge with: `explicit` when set, else the first of
/// `node` on `path`, the newest nvm Node, the Homebrew and Volta ones (on Windows,
/// [`windows_install_places`]), then Bun. A Node older than [`MIN_NODE_MAJOR`] is passed over.
pub fn find_runtime(
    explicit: Option<&str>,
    path: Option<&OsStr>,
    home: Option<&Path>,
) -> Option<PathBuf> {
    if let Some(explicit) = explicit.filter(|p| !p.trim().is_empty()) {
        let explicit = PathBuf::from(explicit.trim());
        return is_usable(&explicit).then_some(explicit);
    }
    if let Some(found) = path.and_then(|path| {
        std::env::split_paths(path)
            .map(|dir| dir.join(NODE_EXE))
            .find(|candidate| is_usable(candidate))
    }) {
        return Some(found);
    }
    if cfg!(windows) {
        return windows_install_places(|name| std::env::var_os(name), home)
            .into_iter()
            .find(|candidate| is_usable(candidate));
    }
    if let Some(found) = home
        .and_then(newest_nvm_node)
        .filter(|node| is_usable(node))
    {
        return Some(found);
    }
    let mut fallbacks = vec![
        PathBuf::from("/opt/homebrew/bin/node"),
        PathBuf::from("/usr/local/bin/node"),
    ];
    if let Some(home) = home {
        fallbacks.push(home.join(".volta/bin/node"));
        fallbacks.push(home.join(".asdf/shims/node"));
        fallbacks.push(home.join(".bun/bin/bun"));
    }
    fallbacks.into_iter().find(|candidate| is_usable(candidate))
}

/// Where Node is on Windows when it is not on `PATH` (installed since Crok Desktop started, say):
/// the installer's folder, the newest nvm-windows Node, Volta's and Scoop's, then Bun.
fn windows_install_places(
    var: impl Fn(&str) -> Option<OsString>,
    home: Option<&Path>,
) -> Vec<PathBuf> {
    let folder = |name: &str| var(name).filter(|v| !v.is_empty()).map(PathBuf::from);
    let mut places = Vec::new();
    places.extend(folder("ProgramFiles").map(|dir| dir.join("nodejs").join("node.exe")));
    let nvm = folder("NVM_HOME").or_else(|| folder("APPDATA").map(|dir| dir.join("nvm")));
    places.extend(nvm.and_then(|dir| newest_node_in(&dir, Path::new("node.exe"))));
    places.extend(folder("LOCALAPPDATA").map(|dir| dir.join("Volta").join("bin").join("node.exe")));
    if let Some(home) = home {
        for app in ["nodejs", "nodejs-lts"] {
            let current = home.join("scoop").join("apps").join(app).join("current");
            places.push(current.join("node.exe"));
        }
        places.push(home.join(".bun").join("bin").join("bun.exe"));
    }
    places
}

/// Runs, and is Bun or a Node new enough for the bridge.
fn is_usable(runtime: &Path) -> bool {
    if !is_executable(runtime) {
        return false;
    }
    let is_bun = runtime
        .file_stem()
        .and_then(OsStr::to_str)
        .is_some_and(|stem| stem.starts_with("bun"));
    is_bun || node_major(runtime).is_some_and(|major| major >= MIN_NODE_MAJOR)
}

/// The major version `node --version` prints.
fn node_major(node: &Path) -> Option<u32> {
    let mut cmd = Command::new(node);
    cmd.arg("--version")
        .env_remove("NODE_OPTIONS")
        .stdin(Stdio::null())
        .stderr(Stdio::null());
    // No console window flashes up on Windows.
    xai_tty_utils::detach_std_command(&mut cmd);
    let output = cmd.output().ok()?;
    if !output.status.success() {
        return None;
    }
    let printed = String::from_utf8_lossy(&output.stdout);
    let (major, _, _) = parse_version(printed.trim())?;
    Some(major)
}

/// One official Node build: where it is, and what it must hash to.
pub(crate) struct NodeBuild {
    /// `node-<version>-<platform>`, the archive's top folder and the one it is unpacked as.
    name: String,
    url: String,
    sha256: String,
}

impl NodeBuild {
    /// The pinned build for this machine, from `dist` (`https://nodejs.org/dist`).
    fn pinned(dist: &str) -> Option<Self> {
        let platform = match (std::env::consts::OS, std::env::consts::ARCH) {
            ("macos", "aarch64") => "darwin-arm64",
            ("macos", "x86_64") => "darwin-x64",
            ("linux", "aarch64") => "linux-arm64",
            ("linux", "x86_64") => "linux-x64",
            ("windows", "aarch64") => "win-arm64",
            ("windows", "x86_64") => "win-x64",
            _ => return None,
        };
        Self::pinned_for(platform, dist)
    }

    /// The pinned build for nodejs.org's `platform`.
    fn pinned_for(platform: &str, dist: &str) -> Option<Self> {
        let (_, sha256) = NODE_SHA256.iter().find(|(p, _)| *p == platform)?;
        let name = format!("node-{NODE_VERSION}-{platform}");
        let archive = if platform.starts_with("win-") {
            "zip"
        } else {
            "tar.gz"
        };
        Some(Self {
            url: format!("{dist}/{NODE_VERSION}/{name}.{archive}"),
            name,
            sha256: (*sha256).to_owned(),
        })
    }

    fn is_zip(&self) -> bool {
        self.url.ends_with(".zip")
    }

    /// Node's place in the archive and under the folder it is unpacked to: `<name>/bin/node`, or
    /// `<name>/node.exe` in a Windows build.
    fn member(&self) -> PathBuf {
        let folder = PathBuf::from(&self.name);
        if self.is_zip() {
            folder.join("node.exe")
        } else {
            folder.join("bin").join("node")
        }
    }

    /// The build's `node` under `dir`, whether or not it is there yet.
    fn node_in(&self, dir: &Path) -> PathBuf {
        dir.join(self.member())
    }

    /// The build's `node` under `dir`, downloaded and unpacked first unless an earlier run did.
    /// Crok processes take turns (Crok Desktop runs one per conversation), and builds long unused go.
    pub(crate) fn fetch_into(&self, dir: &Path) -> Result<PathBuf, String> {
        let node = self.node_in(dir);
        if is_executable(&node) {
            crate::bridge::mark_used(&dir.join(&self.name));
            return Ok(node);
        }
        let failed = |e: &dyn std::fmt::Display| {
            format!(
                "no Node.js {MIN_NODE_MAJOR}+ on this machine, and crok could not download {}: {e}",
                self.url
            )
        };
        std::fs::create_dir_all(dir).map_err(|e| failed(&e))?;
        let lock = File::create(dir.join(".node-download.lock")).map_err(|e| failed(&e))?;
        lock.lock().map_err(|e| failed(&e))?;
        if is_executable(&node) {
            return Ok(node);
        }
        // A crok that exited while unpacking left its staging folder; with the lock held, none is in use.
        remove_staging(dir);
        tracing::info!(url = %self.url, "downloading Node.js for Agent Observability");
        let mut archive = tempfile::tempfile_in(dir).map_err(|e| failed(&e))?;
        let digest = self.download(&mut archive).map_err(|e| failed(&e))?;
        if digest != self.sha256 {
            return Err(failed(&format!(
                "its SHA-256 is {digest}, not the pinned {}",
                self.sha256
            )));
        }
        archive
            .seek(io::SeekFrom::Start(0))
            .map_err(|e| failed(&e))?;
        self.unpack(archive, dir).map_err(|e| failed(&e))?;
        remove_other_builds(dir, &self.name);
        Ok(node)
    }

    /// Streams the archive into `out` and returns its SHA-256.
    fn download(&self, out: &mut File) -> Result<String, String> {
        let client = xai_grok_extra_ca::build_blocking_reqwest_client(|builder| {
            builder
                .timeout(Duration::from_secs(600))
                .connect_timeout(Duration::from_secs(15))
        })
        .map_err(|e| e.to_string())?;
        let mut response = client
            .get(&self.url)
            .send()
            .and_then(reqwest::blocking::Response::error_for_status)
            .map_err(|e| e.to_string())?;
        let mut hashing = Hashing {
            inner: out,
            hasher: Sha256::new(),
        };
        response.copy_to(&mut hashing).map_err(|e| e.to_string())?;
        hashing.inner.flush().map_err(|e| e.to_string())?;
        Ok(format!("{:x}", hashing.hasher.finalize()))
    }

    /// Unpacks [`NodeBuild::member`] from the archive into `dir/<name>`, replacing a partial one.
    fn unpack(&self, archive: File, dir: &Path) -> io::Result<()> {
        let staging = tempfile::Builder::new().prefix(".node-").tempdir_in(dir)?;
        let wanted = self.member();
        let unpacked = staging.path().join(&self.name);
        let out = staging.path().join(&wanted);
        std::fs::create_dir_all(out.parent().unwrap_or(&unpacked))?;
        let found = if self.is_zip() {
            unzip_member(archive, &wanted, &out)?
        } else {
            untar_member(archive, &wanted, &out)?
        };
        if !found {
            return Err(io::Error::other(format!(
                "the archive has no {}",
                wanted.display()
            )));
        }
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(&out, std::fs::Permissions::from_mode(0o755))?;
        }
        let target = dir.join(&self.name);
        if target.exists() {
            std::fs::remove_dir_all(&target)?;
        }
        std::fs::rename(&unpacked, &target)
    }
}

/// Copies the file `wanted` of a `.tar.gz` to `out`; `false` when it has none.
fn untar_member(archive: impl Read, wanted: &Path, out: &Path) -> io::Result<bool> {
    let mut tar = tar::Archive::new(flate2::read::GzDecoder::new(archive));
    for entry in tar.entries()? {
        let mut entry = entry?;
        let path: PathBuf = entry
            .path()?
            .components()
            .filter(|c| !matches!(c, Component::CurDir))
            .collect();
        if path == wanted && entry.header().entry_type().is_file() {
            write_member(&mut entry, out)?;
            return Ok(true);
        }
    }
    Ok(false)
}

/// Copies the file `wanted` of a `.zip` to `out`; `false` when it has none.
fn unzip_member(archive: impl Read + Seek, wanted: &Path, out: &Path) -> io::Result<bool> {
    let mut zip = zip::ZipArchive::new(archive)?;
    for index in 0..zip.len() {
        let mut entry = zip.by_index(index)?;
        if entry.is_file() && entry.enclosed_name().as_deref() == Some(wanted) {
            write_member(&mut entry, out)?;
            return Ok(true);
        }
    }
    Ok(false)
}

fn write_member(entry: &mut impl Read, out: &Path) -> io::Result<()> {
    let mut file = File::create(out)?;
    io::copy(entry, &mut file)?;
    file.flush()
}

/// Removes the Node builds other crok versions downloaded into `dir` and none has started from for
/// [`KEEP_OTHER_VERSIONS`](crate::bridge::KEEP_OTHER_VERSIONS): one still running starts its bridge
/// with its own build.
fn remove_other_builds(dir: &Path, keep: &str) {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let name = entry.file_name();
        let Some(name) = name.to_str() else {
            continue;
        };
        if name != keep
            && name.starts_with("node-v")
            && entry.path().is_dir()
            && crate::bridge::is_unused(&entry.path())
        {
            let _ = std::fs::remove_dir_all(entry.path());
        }
    }
}

/// Removes the `.node-*` staging folders [`NodeBuild::unpack`] makes; call with the download lock held.
fn remove_staging(dir: &Path) {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let is_staging = entry
            .file_name()
            .to_str()
            .is_some_and(|name| name.starts_with(".node-") && name != ".node-download.lock");
        if is_staging && entry.path().is_dir() {
            let _ = std::fs::remove_dir_all(entry.path());
        }
    }
}

/// A writer that hashes what passes through it.
struct Hashing<'a> {
    inner: &'a mut File,
    hasher: Sha256,
}

impl Write for Hashing<'_> {
    fn write(&mut self, buf: &[u8]) -> io::Result<usize> {
        let written = self.inner.write(buf)?;
        self.hasher.update(buf.get(..written).unwrap_or_default());
        Ok(written)
    }

    fn flush(&mut self) -> io::Result<()> {
        self.inner.flush()
    }
}

/// `~/.nvm/versions/node/v<major>.<minor>.<patch>/bin/node` with the highest version.
fn newest_nvm_node(home: &Path) -> Option<PathBuf> {
    newest_node_in(&home.join(".nvm/versions/node"), Path::new("bin/node"))
}

/// `versions/v<major>.<minor>.<patch>/<node>` with the highest version.
fn newest_node_in(versions: &Path, node: &Path) -> Option<PathBuf> {
    std::fs::read_dir(versions)
        .ok()?
        .filter_map(Result::ok)
        .filter_map(|entry| {
            let name = entry.file_name().into_string().ok()?;
            let version = parse_version(&name)?;
            let node = entry.path().join(node);
            is_executable(&node).then_some((version, node))
        })
        .max_by_key(|(version, _)| *version)
        .map(|(_, node)| node)
}

fn parse_version(name: &str) -> Option<(u32, u32, u32)> {
    let mut parts = name.strip_prefix('v')?.splitn(3, '.');
    let major = parts.next()?.parse().ok()?;
    let minor = parts.next()?.parse().ok()?;
    let patch = parts.next()?.parse().ok()?;
    Some((major, minor, patch))
}

#[cfg(unix)]
fn is_executable(path: &Path) -> bool {
    use std::os::unix::fs::PermissionsExt;
    std::fs::metadata(path).is_ok_and(|m| m.is_file() && m.permissions().mode() & 0o111 != 0)
}

#[cfg(not(unix))]
fn is_executable(path: &Path) -> bool {
    path.is_file()
}

/// What holds on every system, Windows included: these run there too.
#[cfg(test)]
mod any_system_tests {
    use super::*;

    /// Serves `body` to each of `requests` GETs on a local port; returns the base URL.
    pub(super) fn serve(body: Vec<u8>, requests: usize) -> String {
        use std::io::{BufRead, BufReader};
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}", listener.local_addr().unwrap());
        std::thread::spawn(move || {
            for stream in listener.incoming().take(requests) {
                let mut stream = stream.unwrap();
                let mut reader = BufReader::new(stream.try_clone().unwrap());
                let mut line = String::new();
                while reader.read_line(&mut line).unwrap() > 2 {
                    line.clear();
                }
                let head = format!(
                    "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                    body.len()
                );
                stream.write_all(head.as_bytes()).unwrap();
                stream.write_all(&body).unwrap();
            }
        });
        url
    }

    /// A `node-<version>-win-<arch>.zip` like nodejs.org's: `node.exe` at the top of the folder.
    fn windows_archive(name: &str, files: &[&str]) -> Vec<u8> {
        let mut zip = zip::ZipWriter::new(io::Cursor::new(Vec::new()));
        let options = zip::write::SimpleFileOptions::default();
        zip.add_directory(format!("{name}/"), options).unwrap();
        for file in files {
            zip.start_file(format!("{name}/{file}"), options).unwrap();
            zip.write_all(file.as_bytes()).unwrap();
        }
        zip.finish().unwrap().into_inner()
    }

    #[test]
    fn windows_has_pinned_builds_as_zip_archives_with_node_exe() {
        for platform in ["win-x64", "win-arm64"] {
            let build = NodeBuild::pinned_for(platform, "https://mirror.example/dist").unwrap();
            let name = format!("node-{NODE_VERSION}-{platform}");
            assert_eq!(
                build.url,
                format!("https://mirror.example/dist/{NODE_VERSION}/{name}.zip")
            );
            assert_eq!(
                build.node_in(Path::new("x")),
                Path::new("x").join(&name).join("node.exe")
            );
        }
        assert!(NodeBuild::pinned_for("win-x86", NODE_DIST).is_none());
        assert!(
            NodeBuild::pinned(NODE_DIST).is_some(),
            "this machine can get a Node"
        );
    }

    #[test]
    fn a_windows_build_is_downloaded_checked_and_unpacked_once() {
        let dir = tempfile::tempdir().unwrap();
        let name = "node-v99.0.0-win-test".to_owned();
        let archive = windows_archive(
            &name,
            &["README.md", "node_modules/npm/bin/node.exe", "node.exe"],
        );
        let sha256 = format!("{:x}", Sha256::digest(&archive));
        let url = format!("{}/{name}.zip", serve(archive, 2));

        let tampered = NodeBuild {
            name: name.clone(),
            url: url.clone(),
            sha256: "0".repeat(64),
        };
        let err = tampered.fetch_into(dir.path()).unwrap_err();
        assert!(err.contains("not the pinned"), "{err}");

        let build = NodeBuild { name, url, sha256 };
        let node = build.fetch_into(dir.path()).unwrap();
        assert_eq!(
            node,
            dir.path().join("node-v99.0.0-win-test").join("node.exe")
        );
        assert_eq!(
            std::fs::read_to_string(&node).unwrap(),
            "node.exe",
            "the one at the top, not a deeper file of that name"
        );
        // The server answered its two requests; a third would fail, and none is made.
        assert_eq!(build.fetch_into(dir.path()).unwrap(), node);
    }

    #[test]
    fn a_windows_archive_without_node_exe_is_an_error_and_leaves_nothing() {
        let dir = tempfile::tempdir().unwrap();
        let name = "node-v99.0.0-win-test".to_owned();
        let archive = windows_archive(&name, &["README.md"]);
        let sha256 = format!("{:x}", Sha256::digest(&archive));
        let url = format!("{}/{name}.zip", serve(archive, 1));
        let err = NodeBuild { name, url, sha256 }
            .fetch_into(dir.path())
            .unwrap_err();
        assert!(err.contains("the archive has no"), "{err}");
        let left: Vec<_> = std::fs::read_dir(dir.path())
            .unwrap()
            .map(|e| e.unwrap().file_name())
            .filter(|n| n != ".node-download.lock")
            .collect();
        assert!(left.is_empty(), "{left:?}");
    }

    #[test]
    fn the_windows_install_places_are_searched_in_order() {
        let root = tempfile::tempdir().unwrap();
        let at = |name: &str| root.path().join(name);
        let nvm = at("roaming").join("nvm");
        for version in ["v18.1.0", "v24.2.0", "v22.9.0"] {
            let node = nvm.join(version).join("node.exe");
            std::fs::create_dir_all(node.parent().unwrap()).unwrap();
            std::fs::write(&node, "").unwrap();
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                std::fs::set_permissions(&node, std::fs::Permissions::from_mode(0o755)).unwrap();
            }
        }
        let var = |name: &str| match name {
            "ProgramFiles" => Some(at("programs").into_os_string()),
            "APPDATA" => Some(at("roaming").into_os_string()),
            "LOCALAPPDATA" => Some(at("local").into_os_string()),
            _ => None,
        };
        let home = at("home");
        let scoop = home.join("scoop").join("apps");
        let expected = [
            at("programs").join("nodejs").join("node.exe"),
            nvm.join("v24.2.0").join("node.exe"),
            at("local").join("Volta").join("bin").join("node.exe"),
            scoop.join("nodejs").join("current").join("node.exe"),
            scoop.join("nodejs-lts").join("current").join("node.exe"),
            home.join(".bun").join("bin").join("bun.exe"),
        ];
        assert_eq!(windows_install_places(var, Some(&home)), expected);

        // NVM_HOME wins over the default folder; unset or empty variables name no place.
        let nvm_home = |name: &str| match name {
            "NVM_HOME" => Some(at("elsewhere").into_os_string()),
            "ProgramFiles" => Some(OsString::new()),
            other => var(other).filter(|_| other == "APPDATA"),
        };
        assert!(windows_install_places(nvm_home, None).is_empty());
    }

    /// The report of a machine that has Node: `node.exe` on `PATH` was looked for as `node`, so no
    /// Windows install ever started the bridge.
    #[cfg(windows)]
    #[test]
    fn node_exe_on_path_is_found() {
        let path = std::env::var_os("PATH").unwrap();
        let on_path = std::env::split_paths(&path).any(|dir| dir.join("node.exe").is_file());
        if !on_path {
            eprintln!("skipped: no node.exe on PATH");
            return;
        }
        let found = find_runtime(None, Some(&path), None).expect("node.exe on PATH");
        assert_eq!(found.file_name(), Some(OsStr::new("node.exe")));
        assert!(node_major(&found).is_some_and(|major| major >= MIN_NODE_MAJOR));
    }

    /// Downloads the real pinned build. Run with `--ignored` when NODE_VERSION or a hash changes.
    #[test]
    #[ignore = "downloads about 50 MB from nodejs.org"]
    fn the_pinned_build_downloads_and_runs() {
        let dir = tempfile::tempdir().unwrap();
        let build = NodeBuild::pinned(NODE_DIST).expect("a pinned build for this platform");
        let node = build.fetch_into(dir.path()).unwrap();
        assert_eq!(node_major(&node), Some(24));
    }
}

#[cfg(all(test, unix))]
mod tests {
    use super::any_system_tests::serve;
    use super::*;
    use std::os::unix::fs::PermissionsExt;

    /// A stand-in runtime that prints `version` for `--version`.
    fn fake_runtime(path: &Path, version: &str) {
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, format!("#!/bin/sh\necho {version}\n")).unwrap();
        std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o755)).unwrap();
    }

    #[test]
    fn path_wins_then_the_newest_nvm_node() {
        let home = tempfile::tempdir().unwrap();
        for version in ["v16.15.0", "v22.22.0", "v20.12.0"] {
            fake_runtime(
                &home
                    .path()
                    .join(format!(".nvm/versions/node/{version}/bin/node")),
                version,
            );
        }
        let newest = home.path().join(".nvm/versions/node/v22.22.0/bin/node");
        let empty_path = std::ffi::OsString::from("/nonexistent");
        assert_eq!(
            find_runtime(None, Some(&empty_path), Some(home.path())),
            Some(newest.clone())
        );

        let on_path = home.path().join("bin/node");
        fake_runtime(&on_path, "v24.21.0");
        let path = std::env::join_paths([home.path().join("bin")]).unwrap();
        assert_eq!(
            find_runtime(None, Some(&path), Some(home.path())),
            Some(on_path.clone())
        );

        fake_runtime(&on_path, "v18.20.4");
        assert_eq!(
            find_runtime(None, Some(&path), Some(home.path())),
            Some(newest),
            "a Node too old for the bridge is passed over"
        );
    }

    #[test]
    fn an_explicit_runtime_is_used_only_when_it_runs() {
        let home = tempfile::tempdir().unwrap();
        let bun = home.path().join("tools/bun");
        fake_runtime(&bun, "1.2.3");
        assert_eq!(find_runtime(bun.to_str(), None, None), Some(bun.clone()));
        assert_eq!(
            find_runtime(Some("/nonexistent/node"), None, Some(home.path())),
            None
        );
        let dir = home.path().join("agento11y");
        assert_eq!(
            ensure_runtime(bun.to_str(), None, None, &dir),
            Ok(bun),
            "an explicit runtime needs no download"
        );
        assert!(ensure_runtime(Some("/nonexistent/node"), None, None, &dir).is_err());
        assert!(!dir.exists());
    }

    /// A `node-<version>-<platform>.tar.gz` like nodejs.org's: the binary plus other files.
    fn node_archive(name: &str) -> Vec<u8> {
        let mut gz = flate2::write::GzEncoder::new(Vec::new(), flate2::Compression::fast());
        {
            let mut tar = tar::Builder::new(&mut gz);
            let mut add = |path: String, body: &[u8], mode: u32| {
                let mut header = tar::Header::new_gnu();
                header.set_size(body.len() as u64);
                header.set_mode(mode);
                header.set_cksum();
                tar.append_data(&mut header, path, body).unwrap();
            };
            add(format!("{name}/README.md"), b"Node.js", 0o644);
            add(
                format!("{name}/bin/node"),
                b"#!/bin/sh\necho v24.21.0\n",
                0o644,
            );
            add(format!("{name}/include/node/node.h"), b"", 0o644);
            tar.finish().unwrap();
        }
        gz.finish().unwrap()
    }

    #[test]
    fn a_download_is_used_only_when_its_hash_matches() {
        let dir = tempfile::tempdir().unwrap();
        let name = "node-v99.0.0-test-arch".to_owned();
        let archive = node_archive(&name);
        let sha256 = format!("{:x}", Sha256::digest(&archive));
        let url = format!("{}/{name}.tar.gz", serve(archive, 2));

        let tampered = NodeBuild {
            name: name.clone(),
            url: url.clone(),
            sha256: "0".repeat(64),
        };
        let err = tampered.fetch_into(dir.path()).unwrap_err();
        assert!(err.contains("not the pinned"), "{err}");
        assert!(!tampered.node_in(dir.path()).exists());

        // Two other versions' builds: one no crok has started from in a long time, one in use.
        let old = dir.path().join("node-v1.0.0-test-arch/bin/node");
        fake_runtime(&old, "v1.0.0");
        let long_ago = std::time::SystemTime::now()
            - crate::bridge::KEEP_OTHER_VERSIONS
            - std::time::Duration::from_secs(60);
        File::open(dir.path().join("node-v1.0.0-test-arch"))
            .unwrap()
            .set_modified(long_ago)
            .unwrap();
        let in_use = dir.path().join("node-v2.0.0-test-arch/bin/node");
        fake_runtime(&in_use, "v2.0.0");
        let interrupted = dir.path().join(".node-AbCd12/node-v99.0.0-test-arch/bin");
        std::fs::create_dir_all(&interrupted).unwrap();
        let build = NodeBuild { name, url, sha256 };
        let node = build.fetch_into(dir.path()).unwrap();
        assert_eq!(node, dir.path().join("node-v99.0.0-test-arch/bin/node"));
        assert!(is_usable(&node), "unpacked executable");
        assert!(!old.exists(), "a download long unused goes");
        assert!(
            in_use.exists(),
            "one another crok version may be running stays"
        );
        assert!(
            !dir.path().join(".node-AbCd12").exists(),
            "an interrupted unpack's staging folder goes"
        );
        let leftovers: Vec<_> = std::fs::read_dir(dir.path())
            .unwrap()
            .map(|e| e.unwrap().file_name().into_string().unwrap())
            .filter(|n| n.starts_with(".node-") && n != ".node-download.lock")
            .collect();
        assert!(leftovers.is_empty(), "{leftovers:?}");
        // The server answered its two requests; a third would fail, and none is made.
        assert_eq!(build.fetch_into(dir.path()).unwrap(), node);
    }

    #[test]
    fn versions_parse_only_as_node_prints_them() {
        assert_eq!(parse_version("v22.22.0"), Some((22, 22, 0)));
        assert_eq!(parse_version("v20.0.1"), Some((20, 0, 1)));
        for bad in [
            "22.22.0",
            "v22.22",
            "v22",
            "vx.1.2",
            "",
            "v",
            "v22.1.2-rc.1",
            "node v22.1.2",
        ] {
            assert_eq!(parse_version(bad), None, "{bad}");
        }
        // Compared as numbers, not text.
        assert!(parse_version("v20.10.0") > parse_version("v20.9.9"));
    }

    #[test]
    fn a_runtime_is_usable_only_if_it_runs_and_is_new_enough_or_is_bun() {
        let home = tempfile::tempdir().unwrap();
        let dir = home.path();
        let at = |name: &str, script: &str, mode: u32| {
            let path = dir.join(name);
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
            std::fs::write(&path, script).unwrap();
            std::fs::set_permissions(&path, std::fs::Permissions::from_mode(mode)).unwrap();
            path
        };
        assert!(is_usable(&at(
            "ok/node",
            "#!/bin/sh\necho v20.0.0\n",
            0o755
        )));
        assert!(!is_usable(&at(
            "old/node",
            "#!/bin/sh\necho v19.9.0\n",
            0o755
        )));
        assert!(
            !is_usable(&at("noexec/node", "#!/bin/sh\necho v22.0.0\n", 0o644)),
            "not executable"
        );
        assert!(
            !is_usable(&at(
                "fails/node",
                "#!/bin/sh\necho v22.0.0\nexit 1\n",
                0o755
            )),
            "exits non-zero"
        );
        assert!(
            !is_usable(&at("odd/node", "#!/bin/sh\necho hello\n", 0o755)),
            "prints no version"
        );
        assert!(
            !is_usable(&at("stderr/node", "#!/bin/sh\necho v22.0.0 >&2\n", 0o755)),
            "version on stderr"
        );
        // Bun is taken on its name; its `--version` prints its own numbering.
        assert!(is_usable(&at("bun/bun", "#!/bin/sh\necho 1.1.0\n", 0o755)));
        assert!(is_usable(&at(
            "bun/bun-canary",
            "#!/bin/sh\nexit 1\n",
            0o755
        )));
        assert!(!is_usable(&at("bun/bun-noexec", "", 0o644)));
        std::fs::create_dir_all(dir.join("adir/node")).unwrap();
        assert!(!is_usable(&dir.join("adir/node")), "a directory");
        assert!(!is_usable(&dir.join("missing/node")));
    }

    #[test]
    fn the_first_usable_node_on_path_wins_and_an_explicit_one_is_trimmed() {
        let home = tempfile::tempdir().unwrap();
        let first = home.path().join("a");
        let second = home.path().join("b");
        let third = home.path().join("c");
        fake_runtime(&first.join("node"), "v18.0.0");
        fake_runtime(&second.join("node"), "v21.1.0");
        fake_runtime(&third.join("node"), "v24.0.0");
        let path =
            std::env::join_paths([&first, &home.path().join("empty"), &second, &third]).unwrap();
        assert_eq!(
            find_runtime(None, Some(&path), Some(home.path())),
            Some(second.join("node")),
            "PATH order, skipping the old one, not the newest"
        );
        let padded = format!("  {}  ", third.join("node").display());
        assert_eq!(
            find_runtime(Some(&padded), Some(&path), None),
            Some(third.join("node"))
        );
        assert_eq!(
            find_runtime(Some("   "), Some(&path), None),
            Some(second.join("node")),
            "a blank CROK_AGENTO11Y_NODE is no setting"
        );
        let dir = home.path().join("agento11y");
        assert_eq!(
            ensure_runtime(Some(" "), Some(&path), None, &dir),
            Ok(second.join("node")),
            "found on PATH: nothing to download"
        );
        assert!(!dir.exists());
    }

    #[test]
    fn nvm_folders_that_are_not_node_versions_are_passed_over() {
        let home = tempfile::tempdir().unwrap();
        let versions = home.path().join(".nvm/versions/node");
        fake_runtime(&versions.join("v20.11.1/bin/node"), "v20.11.1");
        // A higher version without an executable node, and folders nvm does not name this way.
        std::fs::create_dir_all(versions.join("v23.0.0/bin")).unwrap();
        std::fs::write(versions.join("v23.0.0/bin/node"), "").unwrap();
        fake_runtime(&versions.join("system/bin/node"), "v99.0.0");
        fake_runtime(&versions.join("v99/bin/node"), "v99.0.0");
        std::fs::write(versions.join("v98.0.0"), "a file").unwrap();
        assert_eq!(
            newest_nvm_node(home.path()),
            Some(versions.join("v20.11.1/bin/node"))
        );
        assert_eq!(newest_nvm_node(&home.path().join("nobody")), None);
    }

    /// Homebrew's and /usr/local's Node come before the per-user installs (Volta, asdf, Bun).
    #[test]
    fn the_user_install_places_are_searched_after_the_system_ones() {
        let home = tempfile::tempdir().unwrap();
        let nothing = std::ffi::OsString::from("/nonexistent");
        let system = ["/opt/homebrew/bin/node", "/usr/local/bin/node"]
            .into_iter()
            .map(PathBuf::from)
            .find(|node| is_usable(node));
        let bun = home.path().join(".bun/bin/bun");
        fake_runtime(&bun, "1.2.0");
        let volta = home.path().join(".volta/bin/node");
        fake_runtime(&volta, "v22.3.0");
        let found = find_runtime(None, Some(&nothing), Some(home.path()));
        match &system {
            Some(system) => {
                assert_eq!(found.as_ref(), Some(system), "a system Node outranks Volta")
            }
            None => assert_eq!(found, Some(volta.clone()), "Volta before Bun"),
        }
        std::fs::remove_file(&volta).unwrap();
        let found = find_runtime(None, Some(&nothing), Some(home.path()));
        if system.is_none() {
            assert_eq!(found, Some(bun), "Bun as the last resort");
        }
    }

    #[test]
    fn the_pinned_build_names_this_platform_and_a_sha256() {
        for (platform, sha256) in NODE_SHA256 {
            assert_eq!(sha256.len(), 64, "{platform}");
            assert!(
                sha256
                    .bytes()
                    .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b)),
                "{platform}: lowercase hex"
            );
        }
        let Some(build) = NodeBuild::pinned("https://mirror.example/dist") else {
            // No pinned build for this platform: ensure_runtime explains instead.
            return;
        };
        assert!(build.name.starts_with(&format!("node-{NODE_VERSION}-")));
        assert_eq!(
            build.url,
            format!(
                "https://mirror.example/dist/{NODE_VERSION}/{}.tar.gz",
                build.name
            )
        );
        let platform = build
            .name
            .strip_prefix(&format!("node-{NODE_VERSION}-"))
            .unwrap();
        assert!(NODE_SHA256.contains(&(platform, build.sha256.as_str())));
        assert_eq!(
            build.node_in(Path::new("/x")),
            Path::new("/x").join(&build.name).join("bin/node")
        );
    }

    /// Answers one request with `status` and `body`; returns the base URL.
    fn serve_status(status: &'static str, body: Vec<u8>) -> String {
        use std::io::{BufRead, BufReader};
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}", listener.local_addr().unwrap());
        std::thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let mut reader = BufReader::new(stream.try_clone().unwrap());
            let mut line = String::new();
            while reader.read_line(&mut line).unwrap() > 2 {
                line.clear();
            }
            let head = format!(
                "HTTP/1.1 {status}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                body.len()
            );
            stream.write_all(head.as_bytes()).unwrap();
            stream.write_all(&body).unwrap();
        });
        url
    }

    #[test]
    fn a_failed_download_says_what_could_not_be_fetched_and_leaves_nothing() {
        let dir = tempfile::tempdir().unwrap();
        let name = "node-v99.0.0-test-arch".to_owned();
        let not_found = NodeBuild {
            name: name.clone(),
            url: format!(
                "{}/{name}.tar.gz",
                serve_status("404 Not Found", b"no".to_vec())
            ),
            sha256: "0".repeat(64),
        };
        let err = not_found.fetch_into(dir.path()).unwrap_err();
        assert!(
            err.starts_with("no Node.js 20+ on this machine, and crok could not download http://"),
            "{err}"
        );
        assert!(err.contains("404"), "{err}");

        let closed = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let port = closed.local_addr().unwrap().port();
        drop(closed);
        let unreachable = NodeBuild {
            name: name.clone(),
            url: format!("http://127.0.0.1:{port}/{name}.tar.gz"),
            sha256: "0".repeat(64),
        };
        assert!(unreachable.fetch_into(dir.path()).is_err());

        // The right hash, but the archive holds no node binary.
        let mut gz = flate2::write::GzEncoder::new(Vec::new(), flate2::Compression::fast());
        {
            let mut tar = tar::Builder::new(&mut gz);
            let mut header = tar::Header::new_gnu();
            header.set_size(2);
            header.set_mode(0o644);
            header.set_cksum();
            tar.append_data(&mut header, format!("{name}/README.md"), b"hi".as_slice())
                .unwrap();
            tar.finish().unwrap();
        }
        let archive = gz.finish().unwrap();
        let sha256 = format!("{:x}", Sha256::digest(&archive));
        let empty = NodeBuild {
            name: name.clone(),
            url: format!("{}/{name}.tar.gz", serve_status("200 OK", archive)),
            sha256,
        };
        let err = empty.fetch_into(dir.path()).unwrap_err();
        assert!(
            err.ends_with(&format!("the archive has no {name}/bin/node")),
            "{err}"
        );

        let left: Vec<_> = std::fs::read_dir(dir.path())
            .unwrap()
            .map(|e| e.unwrap().file_name().into_string().unwrap())
            .filter(|n| n != ".node-download.lock")
            .collect();
        assert!(
            left.is_empty(),
            "no partial build or staging folder: {left:?}"
        );
    }
}
