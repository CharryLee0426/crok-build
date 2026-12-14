//! `crok remote login | status | logout` end to end, as the `crok` binary runs them (`crok_remote::cli`), against a
//! fake relay on 127.0.0.1, with the credentials in a home folder of the test's own: signing in with a device code
//! that is approved, the saved link checked and found good, revoked or unreachable, and signing out on the relay and
//! here. Read through the JSON lines Crok Desktop reads and the lines a terminal shows.
//!
//! The output is read back with `cli::run_with_output`, the one seam beside `cli::run` (which writes to stdout).

mod common;

use std::time::Duration;

use common::{Capture, FakeRelay, FakeServer, Home, Response, refused, success, unreachable_url};
use crok_remote::cli::{self, Action, Options};
use serde_json::json;

fn login(server: Option<&str>, force: bool) -> Action {
    Action::Login {
        server: server.map(str::to_owned),
        name: Some("Test Computer".into()),
        no_browser: true,
        force,
    }
}

async fn run(action: Action, json: bool) -> (anyhow::Result<()>, Capture) {
    let out = Capture::default();
    let options = Options {
        action,
        json,
        client: "crok 9.9.9".into(),
    };
    let result = cli::run_with_output(options, out.boxed()).await;
    (result, out)
}

/// The whole life of a link: sign in with a code approved on the second poll, check it, sign out. Each step's JSON is
/// what Crok Desktop reads; the credentials are saved owner-only and removed on sign-out, on the relay too.
#[tokio::test]
async fn sign_in_check_and_sign_out() {
    let home = Home::take().await;
    let relay = FakeRelay::signing_in("BCDF-GHJK", "dev-1", "crr_1");

    let (result, out) = run(login(Some(&relay.url()), false), true).await;
    result.unwrap();
    let events = out.events();
    assert_eq!(events.len(), 2, "{events:?}");
    let code = &events[0];
    assert_eq!(code["event"], "code");
    assert_eq!(code["userCode"], "BCDF-GHJK");
    assert_eq!(code["verificationUrl"], "https://crok.example/link");
    assert_eq!(
        code["verificationUrlComplete"],
        "https://crok.example/link?code=BCDF-GHJK"
    );
    assert!(code["expiresAt"].is_i64(), "{code}");
    assert_eq!(code["server"], relay.url());
    assert_eq!(code["deviceName"], "Test Computer");
    assert_eq!(
        events[1],
        json!({
            "event": "signed_in",
            "account": { "name": "Ada Lovelace", "email": "ada@example.com", "imageUrl": "https://img.example/ada.png" },
            "deviceName": "Test Computer",
            "deviceId": "dev-1",
            "server": relay.url(),
        })
    );
    assert_eq!(
        relay.args_of("deviceAuth:start"),
        [json!({
            "kind": "computer",
            "name": "Test Computer",
            "platform": crok_remote::login::platform_label(),
            "client": "crok 9.9.9",
        })]
    );
    assert_eq!(
        relay.args_of("deviceAuth:poll"),
        [
            json!({ "deviceCode": "device-code-BCDF-GHJK" }),
            json!({ "deviceCode": "device-code-BCDF-GHJK" })
        ]
    );

    // Saved where every crok process finds it, readable by its owner only.
    let saved = home.saved().expect("signed in");
    assert_eq!(saved.server, relay.url());
    assert_eq!(saved.device_id, "dev-1");
    assert_eq!(saved.refresh_token, "crr_1");
    assert_eq!(saved.device_name, "Test Computer");
    assert_eq!(saved.account.name.as_deref(), Some("Ada Lovelace"));
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let mode = std::fs::metadata(home.credentials_path())
            .unwrap()
            .permissions()
            .mode();
        assert_eq!(mode & 0o777, 0o600);
    }

    // The link is checked with the relay that issued it.
    let (result, out) = run(Action::Status, true).await;
    result.unwrap();
    assert_eq!(
        out.events(),
        [json!({
            "event": "status",
            "signedIn": true,
            "revoked": false,
            "reachable": true,
            "enabled": true,
            "server": relay.url(),
            "account": { "name": "Ada Lovelace", "email": "ada@example.com", "imageUrl": "https://img.example/ada.png" },
            "deviceName": "Test Computer",
            "deviceId": "dev-1",
            "linkedAt": saved.linked_at,
        })]
    );
    assert_eq!(
        relay.args_of("deviceAuth:refresh"),
        [json!({ "refreshToken": "crr_1" })]
    );

    // Signed out on the relay (the phone stops listing it) and here.
    let (result, out) = run(Action::Logout, true).await;
    result.unwrap();
    assert_eq!(
        out.events(),
        [json!({ "event": "signed_out", "wasSignedIn": true, "unlinked": true })]
    );
    assert_eq!(
        relay.args_of("deviceAuth:logout"),
        [json!({ "refreshToken": "crr_1" })]
    );
    assert!(!home.credentials_path().exists());

    // Nothing left: not signed in, and a second sign-out says so.
    let (result, out) = run(Action::Status, true).await;
    result.unwrap();
    assert_eq!(
        out.events(),
        [json!({
            "event": "status",
            "signedIn": false,
            "enabled": true,
            "server": crok_remote::settings::normalize_url(crok_remote::settings::BUILT_IN_URL),
        })]
    );
    let (result, out) = run(Action::Logout, true).await;
    result.unwrap();
    assert_eq!(
        out.events(),
        [json!({ "event": "signed_out", "wasSignedIn": false })]
    );
    assert_eq!(relay.args_of("deviceAuth:logout").len(), 1);
}

/// What a person at a terminal sees: the link, the code, a QR code of the link to scan with the phone, and what
/// happened.
#[tokio::test]
async fn a_terminal_gets_the_code_a_qr_code_and_the_outcome() {
    let home = Home::take().await;
    let relay = FakeRelay::signing_in("BCDF-GHJK", "dev-1", "crr_1");
    let (result, out) = run(login(Some(&relay.url()), false), false).await;
    result.unwrap();
    let text = out.text();
    let lines: Vec<&str> = text.lines().collect();
    assert_eq!(lines[0], "Sign in to crok remote control");
    assert_eq!(lines[1], "");
    assert_eq!(
        lines[2],
        "  Open:  https://crok.example/link?code=BCDF-GHJK"
    );
    assert_eq!(lines[3], "  Code:  BCDF-GHJK");
    let qr: Vec<&str> = lines
        .iter()
        .copied()
        .filter(|line| line.contains('█') || line.contains('▀') || line.contains('▄'))
        .collect();
    let expected =
        crok_remote::qr::render("https://crok.example/link?code=BCDF-GHJK", false).unwrap();
    // Whether the QR code is coloured depends on whether stdout is a terminal; its modules do not.
    let plain: Vec<String> = qr
        .iter()
        .map(|line| {
            let line = line.strip_prefix("  ").unwrap_or(line);
            let line = line.strip_prefix("\x1b[38;5;16;48;5;231m").unwrap_or(line);
            line.strip_suffix("\x1b[0m").unwrap_or(line).to_string()
        })
        .filter(|line| !line.trim().is_empty())
        .collect();
    let expected_drawn: Vec<String> = expected
        .into_iter()
        .filter(|line| !line.trim().is_empty())
        .collect();
    assert_eq!(plain, expected_drawn);
    assert!(
        text.contains(
            "  Or scan it with the Crok app on your phone: Settings › Link a computer.\n"
        )
    );
    assert!(text.contains("Waiting for approval… (Ctrl-C to cancel)\n"));
    assert!(
        text.contains(
            "✓ Signed in as Ada Lovelace (ada@example.com). This computer is “Test Computer”.\n"
        ),
        "{text}"
    );
    assert!(
        !text.contains("Opened the page in your browser"),
        "--no-browser"
    );
    assert!(!text.contains('{'), "no JSON for a person: {text}");

    let (result, out) = run(Action::Status, false).await;
    result.unwrap();
    assert_eq!(
        out.text(),
        format!(
            "Remote control: signed in\n  Account:  Ada Lovelace (ada@example.com)\n  Computer: Test Computer\n  Relay:    {}\n  Control:  on\n",
            relay.url()
        )
    );

    let (result, out) = run(Action::Logout, false).await;
    result.unwrap();
    assert_eq!(
        out.text(),
        "✓ Signed out. This computer no longer shares its sessions.\n"
    );
    assert_eq!(home.saved(), None);
}

/// A relay without a web address gives no link: the QR code holds the code itself, for the phone app.
#[tokio::test]
async fn without_a_web_address_the_code_is_approved_from_the_phone() {
    let _home = Home::take().await;
    let relay = FakeRelay::signing_in("BCDF-GHJK", "dev-1", "crr_1");
    relay.answer(
        "deviceAuth:start",
        vec![success(common::login_start("BCDF-GHJK", false))],
    );
    let (result, out) = run(login(Some(&relay.url()), false), false).await;
    result.unwrap();
    let text = out.text();
    assert!(!text.contains("Open:"), "{text}");
    assert!(text.contains(
        "This relay has no web address set (CROK_WEB_URL), so approve the code from the Crok app on your phone.\n"
    ));
    let qr_of_code = crok_remote::qr::render("BCDF-GHJK", false).unwrap();
    let dark_line = qr_of_code.iter().find(|line| line.contains('█')).unwrap();
    assert!(text.contains(dark_line.as_str()), "{text}");
}

/// A denied or expired code signs nothing in, and the reason is the error (and the last JSON line).
#[tokio::test]
async fn a_denied_or_expired_code_saves_nothing() {
    let home = Home::take().await;
    for (status, message) in [
        ("denied", "The sign-in was denied."),
        (
            "expired",
            "The code expired before it was approved. Run the sign-in again.",
        ),
    ] {
        let relay = FakeRelay::signing_in("BCDF-GHJK", "dev-1", "crr_1");
        relay.answer(
            "deviceAuth:poll",
            vec![success(json!({ "status": status }))],
        );
        let (result, out) = run(login(Some(&relay.url()), false), true).await;
        assert_eq!(result.unwrap_err().to_string(), message);
        let events = out.events();
        assert_eq!(events[0]["event"], "code");
        assert_eq!(
            events.last().unwrap(),
            &json!({ "event": "error", "message": message })
        );
        assert_eq!(home.saved(), None);
    }
}

#[tokio::test]
async fn a_sign_in_the_relay_will_not_start_says_why() {
    let home = Home::take().await;
    let relay = FakeRelay::start();
    relay.answer(
        "deviceAuth:start",
        vec![refused(
            "RATE_LIMITED",
            "Too many sign-ins; try again in a minute.",
        )],
    );
    let (result, out) = run(login(Some(&relay.url()), false), true).await;
    let error = result.unwrap_err();
    assert_eq!(
        format!("{error:#}"),
        "could not start the sign-in: Too many sign-ins; try again in a minute."
    );
    assert_eq!(out.events().len(), 1, "only the error: {}", out.text());
    assert_eq!(relay.paths(), ["deviceAuth:start"]);
    assert_eq!(home.saved(), None);
}

/// A relay address that is not http(s) is refused before anything is sent or saved.
#[tokio::test]
async fn a_relay_address_that_is_not_http_is_refused() {
    let home = Home::take().await;
    let (result, out) = run(login(Some("ftp://relay.example"), false), true).await;
    let error = result.unwrap_err();
    assert!(
        error.to_string().contains("must start with https://"),
        "{error}"
    );
    assert_eq!(out.events()[0]["event"], "error");
    assert_eq!(home.saved(), None);
}

/// Signing in again is refused while signed in; `--force` signs the old link out on its relay first.
#[tokio::test]
async fn a_second_sign_in_needs_force_and_replaces_the_first() {
    let home = Home::take().await;
    let relay = FakeRelay::signing_in("WXYZ-2345", "dev-2", "crr_2");
    home.sign_in(&relay.url(), "dev-1", "crr_1");

    let (result, _) = run(login(Some(&relay.url()), false), true).await;
    assert_eq!(
        result.unwrap_err().to_string(),
        format!(
            "Already signed in as Ada Lovelace (ada@example.com) on {}. Run `crok remote logout` first, or pass --force.",
            relay.url()
        )
    );
    assert!(relay.calls().is_empty());
    assert_eq!(home.saved().unwrap().device_id, "dev-1");

    let (result, _) = run(login(Some(&relay.url()), true), true).await;
    result.unwrap();
    assert_eq!(
        relay.paths(),
        [
            "deviceAuth:logout",
            "deviceAuth:start",
            "deviceAuth:poll",
            "deviceAuth:poll"
        ]
    );
    assert_eq!(
        relay.args_of("deviceAuth:logout"),
        [json!({ "refreshToken": "crr_1" })]
    );
    let saved = home.saved().unwrap();
    assert_eq!(saved.device_id, "dev-2");
    assert_eq!(saved.refresh_token, "crr_2");
}

/// Without `--server`, the sign-in goes to `CROK_REMOTE_URL`, then `[remote] url`.
#[tokio::test]
async fn the_relay_comes_from_the_environment_or_the_config() {
    let home = Home::take().await;
    let from_config = FakeRelay::signing_in("CONF-1234", "dev-c", "crr_c");
    home.config(&format!("[remote]\nurl = \"{}/\"\n", from_config.url()));
    let (result, _) = run(login(None, false), true).await;
    result.unwrap();
    assert_eq!(home.saved().unwrap().server, from_config.url());

    let from_env = FakeRelay::signing_in("ENVV-1234", "dev-e", "crr_e");
    home.set_env("CROK_REMOTE_URL", &from_env.url());
    let (result, _) = run(login(None, true), true).await;
    result.unwrap();
    assert_eq!(home.saved().unwrap().server, from_env.url());
    assert_eq!(from_env.paths()[0], "deviceAuth:start");
    // The old link was signed out on the relay that issued it.
    assert_eq!(from_config.paths().last().unwrap(), "deviceAuth:logout");
}

/// Signed out from the phone: the next status finds the link revoked and removes the credentials here.
#[tokio::test]
async fn a_link_revoked_elsewhere_is_removed_by_the_next_status() {
    let home = Home::take().await;
    let relay = FakeRelay::start();
    relay.answer(
        "deviceAuth:refresh",
        vec![refused("REVOKED", "This device was signed out.")],
    );
    home.sign_in(&relay.url(), "dev-1", "crr_1");
    let (result, out) = run(Action::Status, true).await;
    result.unwrap();
    let event = &out.events()[0];
    assert_eq!(event["signedIn"], false);
    assert_eq!(event["revoked"], true);
    assert_eq!(event["reachable"], true);
    assert_eq!(home.saved(), None);

    home.sign_in(&relay.url(), "dev-1", "crr_1");
    let (result, out) = run(Action::Status, false).await;
    result.unwrap();
    assert_eq!(
        out.text(),
        "Remote control: this computer was signed out from another device.\n  Run `crok remote login` to sign in again.\n"
    );
    assert_eq!(home.saved(), None);
}

/// A relay that cannot be reached, or does not answer in time, says nothing about the link: it is kept.
#[tokio::test]
async fn an_unreachable_or_silent_relay_keeps_the_link() {
    let home = Home::take().await;
    let saved = home.sign_in(&unreachable_url(), "dev-1", "crr_1");
    let (result, out) = run(Action::Status, true).await;
    result.unwrap();
    let event = &out.events()[0];
    assert_eq!(event["signedIn"], true);
    assert_eq!(event["revoked"], false);
    assert_eq!(event["reachable"], false);
    assert_eq!(home.saved(), Some(saved.clone()));
    let (result, out) = run(Action::Status, false).await;
    result.unwrap();
    assert!(
        out.text()
            .ends_with("  The relay could not be reached right now.\n"),
        "{}",
        out.text()
    );

    // A relay that takes longer than the status check waits (8 s).
    let silent = FakeServer::start(|_| Response::status(200).delayed(Duration::from_secs(30)));
    home.sign_in(&silent.base, "dev-1", "crr_1");
    let began = std::time::Instant::now();
    let (result, out) = run(Action::Status, true).await;
    result.unwrap();
    assert!(
        began.elapsed() < Duration::from_secs(20),
        "{:?}",
        began.elapsed()
    );
    assert_eq!(out.events()[0]["reachable"], false);
    assert!(home.saved().is_some());
}

/// Signing out works offline: the credentials go here, and the person is told to remove the computer on the phone.
#[tokio::test]
async fn signing_out_offline_still_signs_out_here() {
    let home = Home::take().await;
    home.sign_in(&unreachable_url(), "dev-1", "crr_1");
    let (result, out) = run(Action::Logout, true).await;
    result.unwrap();
    assert_eq!(
        out.events(),
        [json!({ "event": "signed_out", "wasSignedIn": true, "unlinked": false })]
    );
    assert_eq!(home.saved(), None);

    // A relay that refuses the sign-out (already signed out there) is the same.
    let relay = FakeRelay::start();
    relay.answer(
        "deviceAuth:logout",
        vec![refused("REVOKED", "This device was signed out.")],
    );
    home.sign_in(&relay.url(), "dev-1", "crr_1");
    let (result, out) = run(Action::Logout, false).await;
    result.unwrap();
    assert_eq!(
        out.text(),
        "✓ Signed out. This computer no longer shares its sessions.\n  The relay could not be reached; remove this computer from Devices on your phone or the web.\n"
    );
    assert_eq!(home.saved(), None);
}

/// `[remote] enabled = false` is shown by status and mentioned after a sign-in.
#[tokio::test]
async fn remote_control_turned_off_is_shown() {
    let home = Home::take().await;
    home.config("[remote]\nenabled = false\n");
    let relay = FakeRelay::signing_in("BCDF-GHJK", "dev-1", "crr_1");
    let (result, out) = run(login(Some(&relay.url()), false), false).await;
    result.unwrap();
    assert!(
        out.text().ends_with(
            "  Remote control is turned off in [remote] enabled; turn it on to share sessions.\n"
        ),
        "{}",
        out.text()
    );
    let (result, out) = run(Action::Status, true).await;
    result.unwrap();
    assert_eq!(out.events()[0]["enabled"], false);
    let (result, out) = run(Action::Status, false).await;
    result.unwrap();
    assert!(
        out.text()
            .contains("  Control:  off ([remote] enabled = false)\n"),
        "{}",
        out.text()
    );
}

/// Signed out with no relay set anywhere: status names the relay built into this build, or the one the environment
/// names.
#[tokio::test]
async fn status_signed_out_names_the_relay_it_would_use() {
    let home = Home::take().await;
    let (result, out) = run(Action::Status, false).await;
    result.unwrap();
    assert_eq!(
        out.text(),
        "Remote control: not signed in\n  Run `crok remote login` to follow and steer this computer's sessions from your phone.\n"
    );
    home.set_env("CROK_REMOTE_URL", "http://127.0.0.1:3210/");
    let (result, out) = run(Action::Status, true).await;
    result.unwrap();
    assert_eq!(out.events()[0]["server"], "http://127.0.0.1:3210");
}
