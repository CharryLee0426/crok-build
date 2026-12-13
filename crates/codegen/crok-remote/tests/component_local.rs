//! What remote control keeps on this computer and reads from its environment, in a home folder of the test's own:
//! the credentials file, `[remote]` in config.toml and the `CROK_REMOTE_*` overrides with their order of
//! precedence, whether a browser can be opened, and the attachments folder. Also moving files to and from the
//! relay's storage, against a fake storage server.

mod common;

use std::time::Duration;

use common::{FakeServer, Home, Response};
use crok_remote::link::{CallKind, ToRelay};
use crok_remote::{credentials, files, settings};
use serde_json::json;
use tokio::sync::mpsc;

/// The credentials live in `$CROK_HOME/remote/`, under this build's file name, owner-only; removing them is
/// reported once.
#[tokio::test]
async fn credentials_are_kept_in_the_home() {
    let home = Home::take().await;
    assert_eq!(
        credentials::path(),
        home.path.join("remote").join(credentials::file_name())
    );
    assert_eq!(credentials::load().unwrap(), None);
    assert_eq!(credentials::modified(), None);

    let saved = home.sign_in("http://127.0.0.1:3210", "dev-1", "crr_1");
    assert_eq!(credentials::load().unwrap(), Some(saved));
    assert!(credentials::modified().is_some());
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let mode = std::fs::metadata(credentials::path())
            .unwrap()
            .permissions()
            .mode();
        assert_eq!(mode & 0o777, 0o600);
        let dir_mode = std::fs::metadata(credentials::dir())
            .unwrap()
            .permissions()
            .mode();
        assert_eq!(dir_mode & 0o777, 0o700);
    }
    assert!(credentials::remove().unwrap());
    assert!(!credentials::remove().unwrap());
    assert_eq!(credentials::load().unwrap(), None);
}

/// Each environment's sign-in has its own file: a sign-in to the other environment's relay found in this build's
/// file is handed over to that file instead of being used.
#[tokio::test]
async fn a_sign_in_to_the_other_environments_relay_is_handed_over() {
    let home = Home::take().await;
    let Some((other, other_url)) = settings::ENVIRONMENTS
        .iter()
        .find(|(name, _)| *name != settings::BUILT_IN_ENV)
    else {
        return;
    };
    home.sign_in(other_url, "dev-other", "crr_other");
    assert_eq!(credentials::load().unwrap(), None);
    let moved = credentials::dir().join(credentials::file_name_for(other));
    assert!(moved.exists(), "{}", moved.display());
    assert!(!credentials::path().exists());
}

/// `enabled` defaults to on, is written to `[remote]` by `save_enabled`, and either env name overrides the file,
/// `CROK_` first.
#[tokio::test]
async fn remote_control_is_on_unless_turned_off() {
    let home = Home::take().await;
    assert_eq!(settings::config_path(), home.path.join("config.toml"));
    assert!(settings::load().enabled);
    settings::save_enabled(false).unwrap();
    assert!(!settings::load().enabled);
    let text = std::fs::read_to_string(settings::config_path()).unwrap();
    assert!(text.contains("[remote]\nenabled = false"), "{text}");

    home.set_env("CROK_REMOTE_CONTROL", "1");
    assert!(
        settings::load().enabled,
        "the environment wins over the file"
    );
    home.set_env("GROK_REMOTE_CONTROL", "off");
    assert!(settings::load().enabled, "CROK_ is read before GROK_");
    // SAFETY: under the home's lock.
    unsafe { std::env::remove_var("CROK_REMOTE_CONTROL") };
    assert!(!settings::load().enabled);

    settings::save_enabled(true).unwrap();
    // SAFETY: under the home's lock.
    unsafe { std::env::remove_var("GROK_REMOTE_CONTROL") };
    assert!(settings::load().enabled);
}

/// The relay: `--server`, then `CROK_REMOTE_URL` (or `GROK_REMOTE_URL`), then `[remote] url`, then the relay the saved
/// credentials came from, then the one built in.
#[tokio::test]
async fn the_relay_is_chosen_in_order_of_precedence() {
    let home = Home::take().await;
    let signed_in = home.sign_in("https://from-credentials.example", "d", "r");
    let built_in = settings::normalize_url(settings::BUILT_IN_URL);
    assert_eq!(settings::server_url(None, None), built_in);
    assert_eq!(
        settings::server_url(None, Some(&signed_in)),
        "https://from-credentials.example"
    );
    home.config("[remote]\nurl = \"https://from-config.example/\"\n");
    assert_eq!(
        settings::server_url(None, Some(&signed_in)),
        "https://from-config.example"
    );
    home.set_env("GROK_REMOTE_URL", "https://from-grok-env.example");
    assert_eq!(
        settings::server_url(None, Some(&signed_in)),
        "https://from-grok-env.example"
    );
    home.set_env("CROK_REMOTE_URL", " https://from-crok-env.example/ ");
    assert_eq!(
        settings::server_url(None, Some(&signed_in)),
        "https://from-crok-env.example"
    );
    assert_eq!(
        settings::server_url(Some("https://explicit.example/"), Some(&signed_in)),
        "https://explicit.example"
    );
    // An empty `--server` is no choice at all.
    assert_eq!(
        settings::server_url(Some("  "), Some(&signed_in)),
        "https://from-crok-env.example"
    );
}

/// Crok Desktop turns the bridge off for its helper processes with `CROK_REMOTE_BRIDGE=0`.
#[tokio::test]
async fn helper_processes_can_be_kept_off_the_relay() {
    let home = Home::take().await;
    assert!(settings::bridge_allowed());
    home.set_env("CROK_REMOTE_BRIDGE", "0");
    assert!(!settings::bridge_allowed());
    home.set_env("CROK_REMOTE_BRIDGE", "1");
    assert!(settings::bridge_allowed());
    // SAFETY: under the home's lock.
    unsafe { std::env::remove_var("CROK_REMOTE_BRIDGE") };
    home.set_env("GROK_REMOTE_BRIDGE", "false");
    assert!(!settings::bridge_allowed());
}

/// A browser is opened only where one can be: not over SSH, and on Linux only with a display.
#[tokio::test]
async fn a_browser_is_opened_only_where_there_is_one() {
    let home = Home::take().await;
    const VARS: [&str; 4] = ["SSH_CONNECTION", "SSH_TTY", "DISPLAY", "WAYLAND_DISPLAY"];
    let saved: Vec<_> = VARS.iter().map(std::env::var_os).collect();
    // SAFETY: under the home's lock; restored below.
    unsafe {
        for name in VARS {
            std::env::remove_var(name);
        }
    }
    let local = crok_remote::login::can_open_browser();
    assert_eq!(local, !cfg!(target_os = "linux"));
    home.set_env("DISPLAY", ":0");
    assert!(crok_remote::login::can_open_browser());
    home.set_env("SSH_CONNECTION", "10.0.0.1 22 10.0.0.2 51000");
    assert!(!crok_remote::login::can_open_browser());
    // SAFETY: as above.
    unsafe { std::env::remove_var("SSH_CONNECTION") };
    home.set_env("SSH_TTY", "/dev/pts/1");
    assert!(!crok_remote::login::can_open_browser());
    // SAFETY: as above.
    unsafe {
        std::env::remove_var("SSH_TTY");
        std::env::remove_var("DISPLAY");
    }
    home.set_env("WAYLAND_DISPLAY", "wayland-0");
    assert!(crok_remote::login::can_open_browser());
    // SAFETY: as above.
    unsafe {
        for (name, value) in VARS.iter().zip(saved) {
            match value {
                Some(value) => std::env::set_var(name, value),
                None => std::env::remove_var(name),
            }
        }
    }
}

/// A prompt's files from other devices go to `remote/attachments/<session>/<command>/`, each part made safe.
#[tokio::test]
async fn attachments_are_saved_per_session_and_command() {
    let home = Home::take().await;
    assert_eq!(
        files::attachments_dir("../../etc", "cmd 1"),
        home.path
            .join("remote")
            .join("attachments")
            .join("etc")
            .join("cmd_1")
    );
}

/// Saved files untouched for 30 days go, and a session folder left empty goes with them.
#[tokio::test]
async fn old_attachments_are_pruned() {
    let _home = Home::take().await;
    files::prune_saved();
    let old_time = std::time::SystemTime::now() - Duration::from_secs(31 * 24 * 60 * 60);
    let make = |session: &str, command: &str, old: bool| {
        let dir = files::attachments_dir(session, command);
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("photo.png"), b"png").unwrap();
        if old {
            std::fs::File::open(&dir)
                .unwrap()
                .set_modified(old_time)
                .unwrap();
        }
        dir
    };
    let kept_old = make("s1", "old", true);
    let kept_new = make("s1", "new", false);
    let gone = make("s2", "old", true);
    files::prune_saved();
    assert!(!kept_old.exists());
    assert!(kept_new.join("photo.png").exists());
    assert!(!gone.exists());
    assert!(
        !gone.parent().unwrap().exists(),
        "the empty session folder goes too"
    );
}

/// Downloads stop at the size limit, whether the server says how large the file is or not.
#[tokio::test]
async fn downloads_are_read_whole_up_to_a_limit() {
    let server = FakeServer::start(|request| match request.path.as_str() {
        "/small" => Response::bytes("photo bytes"),
        "/large" => Response::bytes(vec![b'x'; 4096]),
        "/large-unsized" => Response::bytes(vec![b'x'; 4096]).without_length(),
        "/gone" => Response::status(404),
        _ => Response::status(500),
    });
    assert_eq!(
        files::download(&server.url("/small"), 1024).await.unwrap(),
        b"photo bytes"
    );
    for path in ["/large", "/large-unsized"] {
        let error = files::download(&server.url(path), 1024 * 1024 / 512)
            .await
            .unwrap_err();
        assert!(
            error.to_string().contains("it is larger than"),
            "{path}: {error}"
        );
    }
    let error = files::download(&server.url("/gone"), 1024)
        .await
        .unwrap_err();
    assert!(error.to_string().contains("404"), "{error}");
}

/// A link that answers `files:uploadUrl` with `url`.
fn link_to(url: String) -> mpsc::UnboundedSender<ToRelay> {
    let (link, mut sent) = mpsc::unbounded_channel();
    tokio::spawn(async move {
        while let Some(message) = sent.recv().await {
            if let ToRelay::Call {
                kind, path, reply, ..
            } = message
            {
                assert_eq!(kind, CallKind::Mutation);
                assert_eq!(path, "files:uploadUrl");
                let _ = reply.send(Ok(json!({ "url": url })));
            }
        }
    });
    link
}

/// An upload asks the relay where to go, posts the bytes there with their type, and returns the storage id.
#[tokio::test]
async fn an_upload_posts_the_bytes_where_the_relay_says() {
    let storage = FakeServer::start(|request| match request.path.as_str() {
        "/upload" => common::Response::json(json!({ "storageId": "kg2abc" })),
        "/no-id" => common::Response::json(json!({ "ok": true })),
        _ => common::Response::status(500),
    });
    let link = link_to(storage.url("/upload"));
    let id = files::upload(&link, b"\x89PNG data".to_vec(), "image/png")
        .await
        .unwrap();
    assert_eq!(id, "kg2abc");
    let request = &storage.requests()[0];
    assert_eq!(request.method, "POST");
    assert_eq!(request.header("content-type"), Some("image/png"));
    assert_eq!(request.body, b"\x89PNG data");

    let error = files::upload(&link_to(storage.url("/no-id")), b"x".to_vec(), "text/plain")
        .await
        .unwrap_err();
    assert_eq!(error.to_string(), "the upload answered no storage id");
    let error = files::upload(
        &link_to(storage.url("/broken")),
        b"x".to_vec(),
        "text/plain",
    )
    .await
    .unwrap_err();
    assert!(error.to_string().contains("500"), "{error}");
}
