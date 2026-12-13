//! `crok upgrade --check` (and the check that starts every upgrade) against a fake release feed: a newer, the
//! same, an older and a prerelease version, a release missing this machine's file, and feeds that must not be
//! believed. Read through the JSON lines Crok Desktop reads, and the lines a terminal shows.

mod common;

use common::{Feed, TestKey, World, json_options};

fn check(current: &str) -> crok_upgrade::Options {
    crok_upgrade::Options {
        check_only: true,
        current_release: current.to_string(),
        ..json_options()
    }
}

fn the_check(out: &common::Capture) -> serde_json::Value {
    let checks = out.named("check");
    assert_eq!(checks.len(), 1, "{}", out.text());
    checks[0].clone()
}

/// A newer release: everything Crok Desktop shows before it offers the update, and only the manifest is
/// downloaded (to see that the release carries this machine's file).
#[tokio::test]
async fn a_newer_release_is_offered() {
    let key = TestKey::generate();
    let mut feed = Feed::crok_release(&key, "9.9.9");
    feed.notes.insert("v9.9.9".into(), "Faster.".into());
    let world = World::new(feed).await;
    let (result, out) = world.upgrade(check("1.0.0"), &key).await;
    result.unwrap();
    let events = out.events();
    assert_eq!(
        events[0],
        serde_json::json!({
            "event": "status",
            "phase": "check",
            "message": "Checking for a newer crok release…",
        })
    );
    let asset = common::binary_asset("9.9.9");
    assert_eq!(
        the_check(&out),
        serde_json::json!({
            "event": "check",
            "current": "1.0.0",
            "latest": "9.9.9",
            "tag": "v9.9.9",
            "page": format!("{}/releases/tag/v9.9.9", world.github.repo_url()),
            "notes": "Faster.",
            "updateAvailable": true,
            "target": "binary",
            "targetPath": dunce::canonicalize(&world.target).unwrap(),
            "asset": asset,
            "sdk": null,
            "image": null,
            "unavailable": null,
            "permissionsCarryOver": false,
        })
    );
    assert_eq!(events.len(), 2, "nothing after the check: {events:?}");
    assert_eq!(
        world.github.downloads(),
        [crok_upgrade::MANIFEST_NAME, crok_upgrade::SIGNATURE_NAME]
    );
    assert_eq!(world.installed_version(), "crok 1.0.0");
}

#[tokio::test]
async fn a_terminal_is_told_about_a_newer_release() {
    let key = TestKey::generate();
    let world = World::new(Feed::crok_release(&key, "9.9.9")).await;
    let options = crok_upgrade::Options {
        json: false,
        ..check("1.0.0")
    };
    let (result, out) = world.upgrade(options, &key).await;
    result.unwrap();
    assert_eq!(
        out.text(),
        format!(
            "Checking for a newer crok release…\n\
             crok release 9.9.9 is available; this is 1.0.0.\n\
             Release notes: {}/releases/tag/v9.9.9\n\
             Run `crok upgrade` to install it.\n",
            world.github.repo_url()
        )
    );
}

/// The same release: up to date, and the manifest is not even fetched.
#[tokio::test]
async fn the_same_release_is_up_to_date() {
    let key = TestKey::generate();
    let world = World::new(Feed::crok_release(&key, "9.9.9")).await;
    let (result, out) = world
        .upgrade(
            crok_upgrade::Options {
                json: false,
                ..check("9.9.9")
            },
            &key,
        )
        .await;
    result.unwrap();
    assert_eq!(
        out.text(),
        "Checking for a newer crok release…\ncrok release 9.9.9 is the latest.\n"
    );
    assert!(world.github.downloads().is_empty());
}

/// A build newer than the latest release (a source build, or a release pulled back) is not offered the older one.
#[tokio::test]
async fn an_older_release_is_not_offered() {
    let key = TestKey::generate();
    let world = World::new(Feed::crok_release(&key, "9.9.9")).await;
    let (result, out) = world.upgrade(check("10.0.0"), &key).await;
    result.unwrap();
    let check = the_check(&out);
    assert_eq!(check["updateAvailable"], false);
    assert_eq!(check["current"], "10.0.0");
    assert_eq!(check["latest"], "9.9.9");
    assert!(world.github.downloads().is_empty());
}

/// Versions compare as semver: a release candidate of 2.0.0 is older than 2.0.0 and newer than 1.9.0.
#[tokio::test]
async fn a_prerelease_compares_as_semver() {
    let key = TestKey::generate();
    let world = World::new(Feed::crok_release(&key, "2.0.0-rc.1")).await;
    let (result, out) = world.upgrade(check("2.0.0"), &key).await;
    result.unwrap();
    assert_eq!(the_check(&out)["updateAvailable"], false);

    let (result, out) = world.upgrade(check("1.9.0"), &key).await;
    result.unwrap();
    let check = the_check(&out);
    assert_eq!(check["updateAvailable"], true);
    assert_eq!(check["latest"], "2.0.0-rc.1");
    assert_eq!(check["asset"], common::binary_asset("2.0.0-rc.1"));
}

/// A build that does not know its own release (a dev build) counts as 0.0.0, so any release is newer.
#[tokio::test]
async fn an_unknown_current_release_is_older_than_any() {
    let key = TestKey::generate();
    let world = World::new(Feed::crok_release(&key, "0.0.1")).await;
    let (result, out) = world.upgrade(check("dev"), &key).await;
    result.unwrap();
    let check = the_check(&out);
    assert_eq!(check["current"], "0.0.0");
    assert_eq!(check["updateAvailable"], true);
}

/// A newer release that does not carry this machine's file is reported as unavailable, with the reason, rather
/// than offered.
#[tokio::test]
async fn a_release_without_this_machines_file_is_unavailable() {
    let key = TestKey::generate();
    let feed = Feed::release(
        &key,
        "v9.9.9",
        &[("Crok-Desktop-9.9.9-arm64-macOS26-SDK.dmg", b"disk image")],
    );
    let world = World::new(feed).await;
    let (result, out) = world.upgrade(check("1.0.0"), &key).await;
    result.unwrap();
    let asset = common::binary_asset("9.9.9");
    let reason = format!("Release 9.9.9 has no {asset} for this machine.");
    let event = the_check(&out);
    assert_eq!(event["updateAvailable"], true);
    assert_eq!(event["asset"], asset.as_str());
    assert_eq!(event["unavailable"], reason.as_str());

    // A terminal gets the reason instead of the hint to install.
    let (result, out) = world
        .upgrade(
            crok_upgrade::Options {
                json: false,
                ..check("1.0.0")
            },
            &key,
        )
        .await;
    result.unwrap();
    let text = out.text();
    assert!(text.contains(&reason), "{text}");
    assert!(!text.contains("Run `crok upgrade`"), "{text}");
}

/// A manifest the release key did not sign stops even a check: Crok Desktop must not offer what it cannot
/// verify. The failure is the last JSON line.
#[tokio::test]
async fn an_unsigned_feed_stops_the_check() {
    let key = TestKey::generate();
    let attacker = TestKey::generate();
    let world = World::new(Feed::crok_release(&attacker, "9.9.9")).await;
    let (result, out) = world.upgrade(check("1.0.0"), &key).await;
    let error = result.unwrap_err();
    assert!(
        format!("{error:#}").contains("is not signed by a crok release key"),
        "{error:#}"
    );
    let events = out.events();
    assert!(out.named("check").is_empty(), "{events:?}");
    assert_eq!(
        events.last().unwrap(),
        &serde_json::json!({ "event": "error", "message": format!("{error:#}") })
    );
}

#[tokio::test]
async fn a_repository_without_releases_is_an_error() {
    let key = TestKey::generate();
    let world = World::new(Feed::default()).await;
    let (result, out) = world.upgrade(check("1.0.0"), &key).await;
    let error = result.unwrap_err();
    assert!(
        error
            .to_string()
            .starts_with("no release has been published at"),
        "{error}"
    );
    assert_eq!(out.events().last().unwrap()["event"], "error");
}
