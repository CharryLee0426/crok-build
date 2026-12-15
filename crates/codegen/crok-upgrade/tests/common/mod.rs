//! What the component and end-to-end tests share: an HTTP server on 127.0.0.1 standing in for GitHub, release keys
//! made on the spot with `ssh-keygen -Y sign` signatures, release tarballs, and a writer the tests read back.
#![allow(dead_code)]

use std::collections::BTreeMap;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use base64::Engine;
use ring::signature::KeyPair;
use sha2::Digest;
use tokio::io::{AsyncReadExt, AsyncWriteExt};

/// Stand-ins for a released `crok` and for the Crok Desktop installer: shell scripts on macOS and Linux, a small
/// compiled program on Windows.
#[path = "../../src/fake_crok.rs"]
pub mod fake_crok;

/// The standalone TUI's file name on this platform, in a release archive and installed.
pub const EXE: &str = if cfg!(windows) { "crok.exe" } else { "crok" };

// ---------------------------------------------------------------------------------------------------------------
// HTTP

/// One request as the server read it.
#[derive(Clone, Debug)]
pub struct Request {
    pub method: String,
    pub path: String,
    pub headers: Vec<(String, String)>,
    pub body: Vec<u8>,
}

impl Request {
    pub fn header(&self, name: &str) -> Option<&str> {
        self.headers
            .iter()
            .find(|(key, _)| key.eq_ignore_ascii_case(name))
            .map(|(_, value)| value.as_str())
    }
}

/// What the server answers.
#[derive(Clone, Debug)]
pub struct Response {
    pub status: u16,
    pub headers: Vec<(String, String)>,
    pub body: Vec<u8>,
    /// Waits this long before answering (a relay or server that hangs).
    pub delay: Option<Duration>,
}

impl Response {
    pub fn status(status: u16) -> Self {
        Self {
            status,
            headers: Vec::new(),
            body: Vec::new(),
            delay: None,
        }
    }

    pub fn bytes(body: impl Into<Vec<u8>>) -> Self {
        Self {
            body: body.into(),
            ..Self::status(200)
        }
    }

    pub fn json(value: serde_json::Value) -> Self {
        Self::bytes(serde_json::to_vec(&value).unwrap()).header("Content-Type", "application/json")
    }

    pub fn redirect(location: &str) -> Self {
        Self::status(302).header("Location", location)
    }

    pub fn header(mut self, name: &str, value: &str) -> Self {
        self.headers.push((name.to_string(), value.to_string()));
        self
    }

    pub fn with_body(mut self, body: impl Into<Vec<u8>>) -> Self {
        self.body = body.into();
        self
    }

    pub fn delayed(mut self, delay: Duration) -> Self {
        self.delay = Some(delay);
        self
    }
}

type Handler = Arc<dyn Fn(&Request) -> Response + Send + Sync>;

/// An HTTP/1.1 server on 127.0.0.1:0, on a thread and runtime of its own so it serves whatever the test's own
/// runtime is doing. Each connection takes one request and is closed after the answer.
pub struct FakeServer {
    pub base: String,
    requests: Arc<Mutex<Vec<Request>>>,
    shutdown: Option<tokio::sync::oneshot::Sender<()>>,
}

impl FakeServer {
    pub fn start(handler: impl Fn(&Request) -> Response + Send + Sync + 'static) -> Self {
        let handler: Handler = Arc::new(handler);
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        listener.set_nonblocking(true).unwrap();
        let base = format!("http://{}", listener.local_addr().unwrap());
        let requests = Arc::new(Mutex::new(Vec::new()));
        let (shutdown, mut stopped) = tokio::sync::oneshot::channel::<()>();
        let log = requests.clone();
        std::thread::spawn(move || {
            let runtime = tokio::runtime::Builder::new_current_thread()
                .enable_all()
                .build()
                .unwrap();
            runtime.block_on(async move {
                let listener = tokio::net::TcpListener::from_std(listener).unwrap();
                loop {
                    tokio::select! {
                        _ = &mut stopped => break,
                        accepted = listener.accept() => {
                            let Ok((stream, _)) = accepted else { continue };
                            let handler = handler.clone();
                            let log = log.clone();
                            tokio::spawn(serve(stream, handler, log));
                        }
                    }
                }
            });
        });
        Self {
            base,
            requests,
            shutdown: Some(shutdown),
        }
    }

    pub fn url(&self, path: &str) -> String {
        format!("{}{path}", self.base)
    }

    pub fn requests(&self) -> Vec<Request> {
        self.requests.lock().unwrap().clone()
    }

    /// `GET /path` for every request so far.
    pub fn log(&self) -> Vec<String> {
        self.requests()
            .iter()
            .map(|request| format!("{} {}", request.method, request.path))
            .collect()
    }

    pub fn clear(&self) {
        self.requests.lock().unwrap().clear();
    }
}

impl Drop for FakeServer {
    fn drop(&mut self) {
        if let Some(shutdown) = self.shutdown.take() {
            let _ = shutdown.send(());
        }
    }
}

async fn serve(mut stream: tokio::net::TcpStream, handler: Handler, log: Arc<Mutex<Vec<Request>>>) {
    let mut buffer = Vec::new();
    let mut chunk = [0u8; 8192];
    let head_end = loop {
        if let Some(at) = buffer.windows(4).position(|window| window == b"\r\n\r\n") {
            break at;
        }
        match stream.read(&mut chunk).await {
            Ok(0) | Err(_) => return,
            Ok(read) => buffer.extend_from_slice(&chunk[..read]),
        }
    };
    let head = String::from_utf8_lossy(&buffer[..head_end]).into_owned();
    let mut lines = head.split("\r\n");
    let mut first = lines.next().unwrap_or_default().split(' ');
    let method = first.next().unwrap_or_default().to_string();
    let path = first.next().unwrap_or_default().to_string();
    let headers: Vec<(String, String)> = lines
        .filter_map(|line| line.split_once(':'))
        .map(|(key, value)| (key.trim().to_string(), value.trim().to_string()))
        .collect();
    let length = headers
        .iter()
        .find(|(key, _)| key.eq_ignore_ascii_case("content-length"))
        .and_then(|(_, value)| value.parse::<usize>().ok())
        .unwrap_or(0);
    let mut body = buffer[head_end + 4..].to_vec();
    while body.len() < length {
        match stream.read(&mut chunk).await {
            Ok(0) | Err(_) => break,
            Ok(read) => body.extend_from_slice(&chunk[..read]),
        }
    }
    let request = Request {
        method,
        path,
        headers,
        body,
    };
    log.lock().unwrap().push(request.clone());
    let response = handler(&request);
    if let Some(delay) = response.delay {
        tokio::time::sleep(delay).await;
    }
    let mut head = format!("HTTP/1.1 {} Fake\r\n", response.status);
    for (key, value) in &response.headers {
        head.push_str(&format!("{key}: {value}\r\n"));
    }
    head.push_str(&format!(
        "Content-Length: {}\r\nConnection: close\r\n\r\n",
        response.body.len()
    ));
    if stream.write_all(head.as_bytes()).await.is_ok() {
        let _ = stream.write_all(&response.body).await;
    }
    let _ = stream.shutdown().await;
}

// ---------------------------------------------------------------------------------------------------------------
// Release keys and signatures

fn put_string(out: &mut Vec<u8>, value: &[u8]) {
    out.extend_from_slice(&(value.len() as u32).to_be_bytes());
    out.extend_from_slice(value);
}

/// An ed25519 release key made for one test.
pub struct TestKey(ring::signature::Ed25519KeyPair);

impl TestKey {
    pub fn generate() -> Self {
        let rng = ring::rand::SystemRandom::new();
        let pkcs8 = ring::signature::Ed25519KeyPair::generate_pkcs8(&rng).unwrap();
        Self(ring::signature::Ed25519KeyPair::from_pkcs8(pkcs8.as_ref()).unwrap())
    }

    fn public_blob(&self) -> Vec<u8> {
        let mut blob = Vec::new();
        put_string(&mut blob, b"ssh-ed25519");
        put_string(&mut blob, self.0.public_key().as_ref());
        blob
    }

    /// The key as a line of a `.pub` file, as `release/crok-release.pub` holds the real one.
    pub fn public_line(&self) -> String {
        let encoded = base64::engine::general_purpose::STANDARD.encode(self.public_blob());
        format!("ssh-ed25519 {encoded} crok release test key\n")
    }

    /// What `ssh-keygen -Y sign -n <namespace>` writes for `message`.
    pub fn sign(&self, message: &[u8], namespace: &str) -> String {
        let mut signed = Vec::new();
        signed.extend_from_slice(b"SSHSIG");
        put_string(&mut signed, namespace.as_bytes());
        put_string(&mut signed, b"");
        put_string(&mut signed, b"sha512");
        put_string(&mut signed, &sha2::Sha512::digest(message));
        let mut signature = Vec::new();
        put_string(&mut signature, b"ssh-ed25519");
        put_string(&mut signature, self.0.sign(&signed).as_ref());

        let mut blob = Vec::new();
        blob.extend_from_slice(b"SSHSIG");
        blob.extend_from_slice(&1u32.to_be_bytes());
        put_string(&mut blob, &self.public_blob());
        put_string(&mut blob, namespace.as_bytes());
        put_string(&mut blob, b"");
        put_string(&mut blob, b"sha512");
        put_string(&mut blob, &signature);
        let encoded = base64::engine::general_purpose::STANDARD.encode(blob);
        let mut out = String::from("-----BEGIN SSH SIGNATURE-----\n");
        for line in encoded.as_bytes().chunks(70) {
            out.push_str(std::str::from_utf8(line).unwrap());
            out.push('\n');
        }
        out.push_str("-----END SSH SIGNATURE-----\n");
        out
    }

    /// A release manifest signature, as `release/publish.sh` makes it.
    pub fn sign_manifest(&self, manifest: &[u8]) -> String {
        self.sign(manifest, crok_upgrade::SIGNATURE_NAMESPACE)
    }
}

// ---------------------------------------------------------------------------------------------------------------
// Releases

pub fn sha256_hex(bytes: &[u8]) -> String {
    format!("{:x}", sha2::Sha256::digest(bytes))
}

/// A gzipped tarball holding `files` (path, contents), each executable.
pub fn tarball(files: &[(&str, &[u8])]) -> Vec<u8> {
    let encoder = flate2::write::GzEncoder::new(Vec::new(), flate2::Compression::fast());
    let mut builder = tar::Builder::new(encoder);
    for (name, contents) in files {
        let mut header = tar::Header::new_gnu();
        header.set_size(contents.len() as u64);
        header.set_mode(0o755);
        header.set_cksum();
        builder.append_data(&mut header, name, *contents).unwrap();
    }
    builder.into_inner().unwrap().finish().unwrap()
}

/// A zip holding `files` (path, contents), as the Windows release carries `crok.exe`.
pub fn zip(files: &[(&str, &[u8])]) -> Vec<u8> {
    let mut zip = zip::ZipWriter::new(std::io::Cursor::new(Vec::new()));
    let options = zip::write::SimpleFileOptions::default()
        .compression_method(zip::CompressionMethod::Deflated);
    for (name, contents) in files {
        zip.start_file(*name, options).unwrap();
        zip.write_all(contents).unwrap();
    }
    zip.finish().unwrap().into_inner()
}

/// This platform's standalone release archive holding `files`: a zip on Windows, a gzipped tarball elsewhere.
pub fn archive(files: &[(&str, &[u8])]) -> Vec<u8> {
    if cfg!(windows) {
        zip(files)
    } else {
        tarball(files)
    }
}

/// A `crok` that answers `--version` (and anything else) with `crok <version>`.
pub fn crok_script(version: &str) -> Vec<u8> {
    fake_crok::crok(version)
}

/// The standalone tarball this machine's crok takes from a release of `version`.
pub fn binary_asset(version: &str) -> String {
    let version = semver::Version::parse(version).unwrap();
    crok_upgrade::assets::binary_asset_name(&version, crok_upgrade::assets::arch_label())
        .expect("releases carry a crok for this platform")
}

/// `SHA256SUMS.txt` for `files`.
pub fn manifest_for(files: &[(&str, &[u8])]) -> Vec<u8> {
    files
        .iter()
        .map(|(name, contents)| format!("{}  {name}\n", sha256_hex(contents)))
        .collect::<String>()
        .into_bytes()
}

/// What GitHub serves for the fork: the newest release's tag behind `releases/latest`, the files of each release,
/// and release notes from the API.
#[derive(Clone, Debug, Default)]
pub struct Feed {
    /// The tag `releases/latest` redirects to; `None` answers 404 (no release yet).
    pub latest: Option<String>,
    /// Instead of the redirect: this status, or a redirect to this location.
    pub latest_status: Option<u16>,
    pub latest_location: Option<String>,
    /// Files by tag and name.
    pub files: BTreeMap<(String, String), Vec<u8>>,
    /// Release notes by tag, from `GET <api>/releases/tags/<tag>`.
    pub notes: BTreeMap<String, String>,
}

impl Feed {
    /// A release `tag` carrying `assets`, with a manifest of all of them signed by `key`.
    pub fn release(key: &TestKey, tag: &str, assets: &[(&str, &[u8])]) -> Self {
        let mut feed = Feed {
            latest: Some(tag.to_string()),
            ..Feed::default()
        };
        feed.add_release(key, tag, assets);
        feed
    }

    pub fn add_release(&mut self, key: &TestKey, tag: &str, assets: &[(&str, &[u8])]) {
        let manifest = manifest_for(assets);
        for (name, contents) in assets {
            self.put(tag, name, contents.to_vec());
        }
        self.put(
            tag,
            crok_upgrade::SIGNATURE_NAME,
            key.sign_manifest(&manifest).into_bytes(),
        );
        self.put(tag, crok_upgrade::MANIFEST_NAME, manifest);
    }

    /// A release whose archive for this machine holds `crok` printing `crok <version>`.
    pub fn crok_release(key: &TestKey, version: &str) -> Self {
        let archive = archive(&[(EXE, &crok_script(version))]);
        Self::release(
            key,
            &format!("v{version}"),
            &[(&binary_asset(version), &archive)],
        )
    }

    pub fn put(&mut self, tag: &str, name: &str, contents: Vec<u8>) {
        self.files
            .insert((tag.to_string(), name.to_string()), contents);
    }

    pub fn file(&self, tag: &str, name: &str) -> Option<&Vec<u8>> {
        self.files.get(&(tag.to_string(), name.to_string()))
    }
}

/// The path GitHub's repository pages live under, on the fake server.
pub const REPO_PATH: &str = "/CharryLee0426/crok-build";

/// A fake github.com and api.github.com in one, serving whatever feed it is given.
pub struct FakeGitHub {
    pub server: FakeServer,
    feed: Arc<Mutex<Feed>>,
}

impl FakeGitHub {
    pub fn start(feed: Feed) -> Self {
        let feed = Arc::new(Mutex::new(feed));
        let shared = feed.clone();
        let base = Arc::new(Mutex::new(String::new()));
        let base_for_handler = base.clone();
        let server = FakeServer::start(move |request| {
            let feed = shared.lock().unwrap().clone();
            let base = base_for_handler.lock().unwrap().clone();
            github(&feed, &base, request)
        });
        *base.lock().unwrap() = server.base.clone();
        Self { server, feed }
    }

    pub fn set(&self, feed: Feed) {
        *self.feed.lock().unwrap() = feed;
    }

    pub fn repo_url(&self) -> String {
        self.server.url(REPO_PATH)
    }

    pub fn api_url(&self) -> String {
        self.server.url("/api")
    }

    pub fn source(&self, with_api: bool) -> crok_upgrade::release::Source {
        crok_upgrade::release::Source {
            repo_url: self.repo_url(),
            api_url: with_api.then(|| self.api_url()),
        }
    }

    /// The files downloaded so far, by name.
    pub fn downloads(&self) -> Vec<String> {
        self.server
            .requests()
            .iter()
            .filter_map(|request| {
                request
                    .path
                    .strip_prefix(&format!("{REPO_PATH}/releases/download/"))
                    .and_then(|rest| rest.split_once('/'))
                    .map(|(_, name)| name.to_string())
            })
            .collect()
    }
}

fn github(feed: &Feed, base: &str, request: &Request) -> Response {
    let path = request.path.as_str();
    if path == format!("{REPO_PATH}/releases/latest") {
        if let Some(status) = feed.latest_status {
            return Response::status(status).with_body("<html>GitHub</html>");
        }
        if let Some(location) = &feed.latest_location {
            return Response::redirect(location);
        }
        return match &feed.latest {
            Some(tag) => Response::redirect(&format!("{base}{REPO_PATH}/releases/tag/{tag}")),
            None => Response::status(404).with_body("Not Found"),
        };
    }
    if let Some(rest) = path.strip_prefix(&format!("{REPO_PATH}/releases/download/"))
        && let Some((tag, name)) = rest.split_once('/')
    {
        return match feed.file(tag, name) {
            Some(contents) => {
                Response::bytes(contents.clone()).header("Content-Type", "application/octet-stream")
            }
            None => Response::status(404).with_body("Not Found"),
        };
    }
    if let Some(tag) = path.strip_prefix("/api/releases/tags/") {
        return match feed.notes.get(tag) {
            Some(body) => Response::json(serde_json::json!({ "tag_name": tag, "body": body })),
            None => Response::status(404).with_body("{\"message\":\"Not Found\"}"),
        };
    }
    Response::status(404).with_body("Not Found")
}

// ---------------------------------------------------------------------------------------------------------------
// The command's environment

/// A writer the tests read back: what `crok upgrade` printed.
#[derive(Clone, Default)]
pub struct Capture(Arc<Mutex<Vec<u8>>>);

impl Capture {
    pub fn text(&self) -> String {
        String::from_utf8(self.0.lock().unwrap().clone()).unwrap()
    }

    /// Every line, parsed as JSON (what Crok Desktop reads from `crok upgrade --json`).
    pub fn events(&self) -> Vec<serde_json::Value> {
        self.text()
            .lines()
            .map(|line| {
                serde_json::from_str(line).unwrap_or_else(|error| panic!("{line:?}: {error}"))
            })
            .collect()
    }

    /// The events named `name`.
    pub fn named(&self, name: &str) -> Vec<serde_json::Value> {
        self.events()
            .into_iter()
            .filter(|event| event["event"] == name)
            .collect()
    }

    pub fn boxed(&self) -> Box<dyn Write + Send> {
        Box::new(self.clone())
    }
}

impl Write for Capture {
    fn write(&mut self, bytes: &[u8]) -> std::io::Result<usize> {
        self.0.lock().unwrap().extend_from_slice(bytes);
        Ok(bytes.len())
    }

    fn flush(&mut self) -> std::io::Result<()> {
        Ok(())
    }
}

/// Every test of a binary that runs the command holds this: the command reads its repository, target and home
/// from the process's environment.
static LOCK: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

/// `$CROK_HOME` (`GROK_HOME` by the time crok reads it) of this test binary: crok reads it once per process, so
/// it is one folder, emptied at the start of each test. Under the target folder, so nothing is left in /tmp.
pub fn home() -> &'static Path {
    static HOME: std::sync::OnceLock<PathBuf> = std::sync::OnceLock::new();
    HOME.get_or_init(|| {
        let home = Path::new(env!("CARGO_TARGET_TMPDIR"))
            .join(format!("crok-upgrade-{}-home", env!("CARGO_CRATE_NAME")));
        let _ = std::fs::remove_dir_all(&home);
        std::fs::create_dir_all(&home).unwrap();
        // SAFETY: set under LOCK before any test of this binary reads the environment.
        unsafe { std::env::set_var("GROK_HOME", &home) };
        home
    })
}

/// One `crok upgrade` world: a fake GitHub, an installed `crok` to replace in a folder of its own, and an empty
/// home. The environment points the command at them until the next test takes the lock.
pub struct World {
    _guard: tokio::sync::MutexGuard<'static, ()>,
    pub github: FakeGitHub,
    pub dir: tempfile::TempDir,
    pub target: PathBuf,
    pub home: &'static Path,
}

impl World {
    pub async fn new(feed: Feed) -> Self {
        let guard = LOCK.lock().await;
        let home = home();
        for entry in std::fs::read_dir(home).unwrap().flatten() {
            let _ = std::fs::remove_dir_all(entry.path());
            let _ = std::fs::remove_file(entry.path());
        }
        let github = FakeGitHub::start(feed);
        let dir = tempfile::Builder::new()
            .prefix("crok-upgrade-test-")
            .tempdir()
            .unwrap();
        let target = dir.path().join(EXE);
        fake_crok::write_executable(&target, &crok_script("1.0.0"));
        // SAFETY: under LOCK; no other test of this binary runs.
        unsafe {
            std::env::set_var("CROK_UPGRADE_REPO_URL", github.repo_url());
            std::env::set_var("CROK_UPGRADE_API_URL", github.api_url());
            std::env::set_var("CROK_UPGRADE_TARGET", &target);
        }
        Self {
            _guard: guard,
            github,
            dir,
            target,
            home,
        }
    }

    /// `crok upgrade` with `options`, trusting `key`, from an installed release 1.0.0 unless the options say.
    pub async fn upgrade(
        &self,
        options: crok_upgrade::Options,
        key: &TestKey,
    ) -> (anyhow::Result<()>, Capture) {
        let out = Capture::default();
        let options = crok_upgrade::Options {
            current_release: if options.current_release.is_empty() {
                "1.0.0".to_string()
            } else {
                options.current_release
            },
            ..options
        };
        let result = crok_upgrade::run_with(options, &key.public_line(), out.boxed()).await;
        (result, out)
    }

    /// What the installed `crok --version` says.
    pub fn installed_version(&self) -> String {
        run_version(&self.target)
    }

    /// The files beside the installed crok other than it (staged copies left behind).
    pub fn strays(&self) -> Vec<String> {
        std::fs::read_dir(self.dir.path())
            .unwrap()
            .flatten()
            .map(|entry| entry.file_name().to_string_lossy().into_owned())
            .filter(|name| name != EXE)
            .collect()
    }

    pub fn updates(&self) -> PathBuf {
        self.home.join("updates")
    }
}

impl Drop for World {
    fn drop(&mut self) {
        // SAFETY: still under LOCK (the guard is dropped after this).
        unsafe {
            std::env::remove_var("CROK_UPGRADE_REPO_URL");
            std::env::remove_var("CROK_UPGRADE_API_URL");
            std::env::remove_var("CROK_UPGRADE_TARGET");
        }
    }
}

/// Runs `<path> --version` and returns what it printed.
pub fn run_version(path: &Path) -> String {
    let output = std::process::Command::new(path)
        .arg("--version")
        .output()
        .unwrap_or_else(|error| panic!("running {}: {error}", path.display()));
    assert!(output.status.success(), "{} failed", path.display());
    String::from_utf8_lossy(&output.stdout).trim().to_string()
}

/// `crok upgrade` options, JSON on.
pub fn json_options() -> crok_upgrade::Options {
    crok_upgrade::Options {
        json: true,
        ..crok_upgrade::Options::default()
    }
}
