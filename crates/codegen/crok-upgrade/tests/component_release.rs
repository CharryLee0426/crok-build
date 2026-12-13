//! The release side of `crok upgrade` against a fake GitHub on 127.0.0.1: finding the newest release from the
//! `releases/latest` redirect, its notes from the API, the signed manifest, and streaming a download. Also where the
//! command looks for its repository and what it replaces (`CROK_UPGRADE_*`).

mod common;

use std::path::Path;

use common::{FakeGitHub, FakeServer, Feed, REPO_PATH, Response, TestKey};
use crok_upgrade::release::{self, Source};
use crok_upgrade::sshsig::TrustedKeys;

fn trusting(key: &TestKey) -> TrustedKeys {
    TrustedKeys::parse(&key.public_line()).unwrap()
}

/// The version comes from where `releases/latest` redirects, which is not followed (GitHub's release page is not
/// needed, and the redirect is not rate limited the way the API is).
#[tokio::test]
async fn the_newest_release_is_read_from_the_redirect() {
    let key = TestKey::generate();
    let github = FakeGitHub::start(Feed::crok_release(&key, "9.9.9"));
    let release = release::latest(&github.source(false), false).await.unwrap();
    assert_eq!(release.tag, "v9.9.9");
    assert_eq!(release.version, semver::Version::new(9, 9, 9));
    assert_eq!(
        release.page_url,
        format!("{}/releases/tag/v9.9.9", github.repo_url())
    );
    assert_eq!(release.notes, None);
    assert_eq!(
        github.server.log(),
        [format!("GET {REPO_PATH}/releases/latest")]
    );
    let request = &github.server.requests()[0];
    assert!(
        request
            .header("user-agent")
            .is_some_and(|agent| agent.starts_with("crok-upgrade/")),
        "{request:?}"
    );
}

/// The historical `desktop-v` tags, percent-encoded build metadata and a trailing slash all still name a version.
#[tokio::test]
async fn historical_and_encoded_tags_are_versions() {
    let github = FakeGitHub::start(Feed::default());
    github.set(Feed {
        latest_location: Some(format!(
            "{}/releases/tag/desktop-v1.4.0%2Bmac/",
            github.repo_url()
        )),
        ..Feed::default()
    });
    let release = release::latest(&github.source(false), false).await.unwrap();
    assert_eq!(release.tag, "desktop-v1.4.0+mac");
    assert_eq!(
        release.version,
        semver::Version::parse("1.4.0+mac").unwrap()
    );
}

/// Notes are fetched only when asked for (`--check`), from the API, and are trimmed; any failure leaves them out.
#[tokio::test]
async fn release_notes_are_decoration() {
    let key = TestKey::generate();
    let mut feed = Feed::crok_release(&key, "9.9.9");
    feed.notes
        .insert("v9.9.9".into(), "\n## What's new\n\n- Faster\n\n".into());
    let github = FakeGitHub::start(feed.clone());

    let release = release::latest(&github.source(true), true).await.unwrap();
    assert_eq!(release.notes.as_deref(), Some("## What's new\n\n- Faster"));
    let api = github
        .server
        .requests()
        .into_iter()
        .find(|request| request.path == "/api/releases/tags/v9.9.9")
        .expect("the API was asked");
    assert_eq!(api.header("accept"), Some("application/vnd.github+json"));

    // Not asked for, or no API configured: not fetched.
    github.server.clear();
    assert_eq!(
        release::latest(&github.source(true), false)
            .await
            .unwrap()
            .notes,
        None
    );
    assert_eq!(
        release::latest(&github.source(false), true)
            .await
            .unwrap()
            .notes,
        None
    );
    assert!(
        !github
            .server
            .log()
            .iter()
            .any(|line| line.contains("/api/"))
    );

    // A release without notes, or with only whitespace: none.
    feed.notes.insert("v9.9.9".into(), "  \n".into());
    github.set(feed.clone());
    assert_eq!(
        release::latest(&github.source(true), true)
            .await
            .unwrap()
            .notes,
        None
    );
    feed.notes.clear();
    github.set(feed);
    assert_eq!(
        release::latest(&github.source(true), true)
            .await
            .unwrap()
            .notes,
        None
    );

    // An API that answers something other than JSON.
    let html = FakeServer::start(|_| Response::bytes("<html>rate limited</html>"));
    let source = Source {
        repo_url: github.repo_url(),
        api_url: Some(html.base.clone()),
    };
    assert_eq!(release::latest(&source, true).await.unwrap().notes, None);
}

#[tokio::test]
async fn a_repository_without_releases_or_with_odd_answers_is_an_error() {
    let github = FakeGitHub::start(Feed::default());
    let error = release::latest(&github.source(false), false)
        .await
        .unwrap_err();
    assert_eq!(
        error.to_string(),
        format!("no release has been published at {}", github.repo_url())
    );

    for status in [200, 500, 403] {
        github.set(Feed {
            latest_status: Some(status),
            ..Feed::default()
        });
        let error = release::latest(&github.source(false), false)
            .await
            .unwrap_err();
        assert!(
            error
                .to_string()
                .starts_with(&format!("unexpected answer {status}")),
            "{error}"
        );
    }

    // A redirect to a sign-in page, not a release.
    github.set(Feed {
        latest_location: Some("https://github.com/login".into()),
        ..Feed::default()
    });
    let error = release::latest(&github.source(false), false)
        .await
        .unwrap_err();
    assert!(
        error.to_string().contains("unexpected release redirect"),
        "{error}"
    );

    // A tag that is not a version.
    github.set(Feed {
        latest: Some("nightly".into()),
        ..Feed::default()
    });
    let error = release::latest(&github.source(false), false)
        .await
        .unwrap_err();
    assert!(
        error.to_string().contains("\"nightly\" is not a version"),
        "{error}"
    );

    // A redirect with nothing after the tag path.
    github.set(Feed {
        latest_location: Some(format!("{}/releases/tag/", github.repo_url())),
        ..Feed::default()
    });
    assert!(release::latest(&github.source(false), false).await.is_err());

    // A redirect without a location at all.
    let bare = FakeServer::start(|_| Response::status(302));
    let source = Source {
        repo_url: bare.base.clone(),
        api_url: None,
    };
    let error = release::latest(&source, false).await.unwrap_err();
    assert!(error.to_string().contains("has no location"), "{error}");
}

#[tokio::test]
async fn an_unreachable_repository_is_an_error() {
    let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let address = listener.local_addr().unwrap();
    drop(listener);
    let source = Source {
        repo_url: format!("http://{address}/owner/repo"),
        api_url: None,
    };
    let error = release::latest(&source, true).await.unwrap_err();
    assert!(
        error.to_string().contains("reaching the release page"),
        "{error}"
    );
}

/// The manifest and its signature come from the release's downloads, and nothing in the manifest is believed
/// until the signature checks against a trusted key.
#[tokio::test]
async fn the_manifest_is_fetched_and_verified() {
    let key = TestKey::generate();
    let feed = Feed::crok_release(&key, "9.9.9");
    let github = FakeGitHub::start(feed.clone());
    let manifest = release::fetch_manifest(&github.source(false), "v9.9.9", &trusting(&key))
        .await
        .unwrap();
    let asset = common::binary_asset("9.9.9");
    assert_eq!(manifest.names().collect::<Vec<_>>(), [asset.as_str()]);
    let archive = feed.file("v9.9.9", &asset).unwrap();
    assert_eq!(
        manifest.find(&asset).map(|(_, hash)| hash.to_string()),
        Some(common::sha256_hex(archive))
    );
    assert_eq!(
        github.downloads(),
        [crok_upgrade::MANIFEST_NAME, crok_upgrade::SIGNATURE_NAME]
    );
}

#[tokio::test]
async fn a_manifest_the_release_key_did_not_sign_is_refused() {
    let key = TestKey::generate();
    let attacker = TestKey::generate();
    let source_feed = Feed::crok_release(&attacker, "9.9.9");
    let github = FakeGitHub::start(source_feed.clone());
    let error = release::fetch_manifest(&github.source(false), "v9.9.9", &trusting(&key))
        .await
        .unwrap_err();
    let text = format!("{error:#}");
    assert!(
        text.contains("SHA256SUMS.txt is not signed by a crok release key"),
        "{text}"
    );
    assert!(text.contains("does not trust"), "{text}");

    // Signed by the release key, then changed: the signature no longer matches.
    let mut feed = Feed::crok_release(&key, "9.9.9");
    let mut changed = feed
        .file("v9.9.9", crok_upgrade::MANIFEST_NAME)
        .unwrap()
        .clone();
    changed.extend_from_slice(format!("{}  evil.tar.gz\n", "0".repeat(64)).as_bytes());
    feed.put("v9.9.9", crok_upgrade::MANIFEST_NAME, changed);
    github.set(feed.clone());
    let error = release::fetch_manifest(&github.source(false), "v9.9.9", &trusting(&key))
        .await
        .unwrap_err();
    assert!(
        format!("{error:#}").contains("does not match the file"),
        "{error:#}"
    );

    // No signature published.
    feed.files.remove(&(
        "v9.9.9".to_string(),
        crok_upgrade::SIGNATURE_NAME.to_string(),
    ));
    github.set(feed);
    let error = release::fetch_manifest(&github.source(false), "v9.9.9", &trusting(&key))
        .await
        .unwrap_err();
    assert!(
        error
            .to_string()
            .contains("SHA256SUMS.txt.sig answered 404"),
        "{error}"
    );
}

/// A manifest that is not a list of checksums is refused before its signature is even looked at.
#[tokio::test]
async fn a_malformed_manifest_is_refused() {
    let key = TestKey::generate();
    let mut feed = Feed::default();
    let text = b"<html>not a manifest</html>\n".to_vec();
    feed.put(
        "v9.9.9",
        crok_upgrade::SIGNATURE_NAME,
        key.sign_manifest(&text).into_bytes(),
    );
    feed.put("v9.9.9", crok_upgrade::MANIFEST_NAME, text);
    let github = FakeGitHub::start(feed);
    let error = release::fetch_manifest(&github.source(false), "v9.9.9", &trusting(&key))
        .await
        .unwrap_err();
    assert!(error.to_string().contains("SHA256SUMS.txt:1"), "{error}");
}

/// A download streams into the cache folder (made on the way), reporting progress from 0 to the full size.
#[tokio::test]
async fn a_download_streams_to_disk_with_progress() {
    let body: Vec<u8> = (0..3_000_000u32).map(|n| (n % 251) as u8).collect();
    let served = body.clone();
    let server = FakeServer::start(move |_| Response::bytes(served.clone()));
    let dir = tempfile::tempdir().unwrap();
    let dest = dir.path().join("updates/v9.9.9/crok.tar.gz");
    let mut seen = Vec::new();
    release::download(&server.url("/asset"), &dest, |received, total| {
        seen.push((received, total));
    })
    .await
    .unwrap();
    assert_eq!(std::fs::read(&dest).unwrap(), body);
    let total = Some(body.len() as u64);
    assert_eq!(seen.first(), Some(&(0, total)));
    assert_eq!(seen.last(), Some(&(body.len() as u64, total)));
    assert!(seen.windows(2).all(|pair| pair[0].0 <= pair[1].0));
    // Only the finished file is left: the partial one was a temporary file beside it.
    assert_eq!(
        std::fs::read_dir(dest.parent().unwrap()).unwrap().count(),
        1
    );
}

/// GitHub serves release files by redirecting to its storage; the download follows.
#[tokio::test]
async fn a_download_follows_the_redirect_to_storage() {
    let server = FakeServer::start(|request| match request.path.as_str() {
        "/releases/download/v9.9.9/crok.tar.gz" => Response::redirect("/storage/abc123"),
        "/storage/abc123" => Response::bytes("archive bytes"),
        _ => Response::status(404),
    });
    let dir = tempfile::tempdir().unwrap();
    let dest = dir.path().join("crok.tar.gz");
    release::download(
        &server.url("/releases/download/v9.9.9/crok.tar.gz"),
        &dest,
        |_, _| {},
    )
    .await
    .unwrap();
    assert_eq!(std::fs::read(&dest).unwrap(), b"archive bytes");
    assert_eq!(
        server.log(),
        [
            "GET /releases/download/v9.9.9/crok.tar.gz",
            "GET /storage/abc123"
        ]
    );
}

/// A failed download leaves nothing where the file would go, and replaces nothing that was there.
#[tokio::test]
async fn a_failed_download_leaves_no_file() {
    let server = FakeServer::start(|_| Response::status(404).with_body("Not Found"));
    let dir = tempfile::tempdir().unwrap();
    let dest = dir.path().join("crok.tar.gz");
    let error = release::download(&server.url("/asset"), &dest, |_, _| {})
        .await
        .unwrap_err();
    assert!(error.to_string().contains("answered 404"), "{error}");
    assert!(!dest.exists());

    // A file from an earlier, finished download stays as it was.
    std::fs::write(&dest, b"earlier").unwrap();
    assert!(
        release::download(&server.url("/asset"), &dest, |_, _| {})
            .await
            .is_err()
    );
    assert_eq!(std::fs::read(&dest).unwrap(), b"earlier");
}

/// A later download replaces an earlier file at the same path.
#[tokio::test]
async fn a_download_replaces_an_earlier_file() {
    let server = FakeServer::start(|_| Response::bytes("fresh"));
    let dir = tempfile::tempdir().unwrap();
    let dest = dir.path().join("crok.tar.gz");
    std::fs::write(&dest, b"stale and longer").unwrap();
    release::download(&server.url("/asset"), &dest, |_, _| {})
        .await
        .unwrap();
    assert_eq!(std::fs::read(&dest).unwrap(), b"fresh");
}

/// The environment-variable tests change the process's environment; they take turns.
static ENV: std::sync::Mutex<()> = std::sync::Mutex::new(());

fn with_env<T>(vars: &[(&str, Option<&str>)], body: impl FnOnce() -> T) -> T {
    let _guard = ENV.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    let saved: Vec<(String, Option<std::ffi::OsString>)> = vars
        .iter()
        .map(|(name, _)| (name.to_string(), std::env::var_os(name)))
        .collect();
    // SAFETY: under ENV; nothing else in this test binary reads these variables.
    unsafe {
        for (name, value) in vars {
            match value {
                Some(value) => std::env::set_var(name, value),
                None => std::env::remove_var(name),
            }
        }
    }
    let result = body();
    // SAFETY: as above.
    unsafe {
        for (name, value) in saved {
            match value {
                Some(value) => std::env::set_var(&name, value),
                None => std::env::remove_var(&name),
            }
        }
    }
    result
}

/// Releases come from the fork on GitHub unless `CROK_UPGRADE_REPO_URL` says otherwise; the API base follows a
/// GitHub repository and is replaced or turned off with `CROK_UPGRADE_API_URL`.
#[test]
fn the_release_source_comes_from_the_environment() {
    let source = with_env(
        &[
            ("CROK_UPGRADE_REPO_URL", None),
            ("CROK_UPGRADE_API_URL", None),
        ],
        Source::from_env,
    );
    assert_eq!(source.repo_url, release::DEFAULT_REPO_URL);
    assert_eq!(
        source.api_url.as_deref(),
        Some("https://api.github.com/repos/CharryLee0426/crok-build")
    );

    let source = with_env(
        &[
            (
                "CROK_UPGRADE_REPO_URL",
                Some("https://github.com/someone/fork/"),
            ),
            ("CROK_UPGRADE_API_URL", None),
        ],
        Source::from_env,
    );
    assert_eq!(source.repo_url, "https://github.com/someone/fork");
    assert_eq!(
        source.api_url.as_deref(),
        Some("https://api.github.com/repos/someone/fork")
    );

    // Not on GitHub: no API unless one is named.
    let source = with_env(
        &[
            (
                "CROK_UPGRADE_REPO_URL",
                Some("http://127.0.0.1:8080/releases-mirror"),
            ),
            ("CROK_UPGRADE_API_URL", None),
        ],
        Source::from_env,
    );
    assert_eq!(source.repo_url, "http://127.0.0.1:8080/releases-mirror");
    assert_eq!(source.api_url, None);

    let source = with_env(
        &[
            ("CROK_UPGRADE_REPO_URL", Some("http://127.0.0.1:8080/r")),
            ("CROK_UPGRADE_API_URL", Some("http://127.0.0.1:8080/api/")),
        ],
        Source::from_env,
    );
    assert_eq!(source.api_url.as_deref(), Some("http://127.0.0.1:8080/api"));

    // Empty turns the notes off; a blank repository is the default.
    let source = with_env(
        &[
            ("CROK_UPGRADE_REPO_URL", Some("   ")),
            ("CROK_UPGRADE_API_URL", Some(" ")),
        ],
        Source::from_env,
    );
    assert_eq!(source.repo_url, release::DEFAULT_REPO_URL);
    assert_eq!(source.api_url, None);
}

/// `CROK_UPGRADE_TARGET` names what to replace (an `.app` is a bundle); without it, the running executable is the
/// target.
#[test]
fn the_target_comes_from_the_environment_or_the_executable() {
    use crok_upgrade::assets::{Target, detect_target};
    let dir = tempfile::tempdir().unwrap();
    let bundle = dir.path().join("Crok Desktop.app");
    std::fs::create_dir(&bundle).unwrap();
    let binary = dir.path().join("crok");
    std::fs::write(&binary, b"").unwrap();
    let exe = Path::new("/nonexistent/crok");

    let target = with_env(
        &[("CROK_UPGRADE_TARGET", Some(bundle.to_str().unwrap()))],
        || detect_target(exe).unwrap(),
    );
    assert_eq!(
        target,
        Target::App {
            bundle: dunce::canonicalize(&bundle).unwrap()
        }
    );
    let target = with_env(
        &[("CROK_UPGRADE_TARGET", Some(binary.to_str().unwrap()))],
        || detect_target(exe).unwrap(),
    );
    assert_eq!(
        target,
        Target::Binary {
            path: dunce::canonicalize(&binary).unwrap()
        }
    );
    let missing = dir.path().join("missing");
    let error = with_env(
        &[("CROK_UPGRADE_TARGET", Some(missing.to_str().unwrap()))],
        || detect_target(exe).unwrap_err(),
    );
    assert!(error.to_string().contains("CROK_UPGRADE_TARGET"), "{error}");

    // Unset (or empty): the executable, which must exist.
    let target = with_env(&[("CROK_UPGRADE_TARGET", Some(""))], || {
        detect_target(&binary).unwrap()
    });
    assert_eq!(target.kind(), "binary");
    let error = with_env(&[("CROK_UPGRADE_TARGET", None)], || {
        detect_target(exe).unwrap_err()
    });
    assert!(error.to_string().contains("locating"), "{error}");
}
