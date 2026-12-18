//! `crok upgrade` end to end, as `crok upgrade [--json] [--force]` runs it: a fake GitHub serves a release whose
//! tarball holds a real `crok` script and whose manifest carries an `ssh-keygen -Y sign` signature made with a key
//! made for the test. The command finds the release, downloads and verifies it, installs it over a `crok` in a
//! temporary folder, and the new `crok` runs. Every way a release can be wrong leaves the installed `crok` as it was.
//!
//! The release key is passed with `crok_upgrade::run_with`, the one seam beside `run` (which trusts only the key
//! compiled in from `release/crok-release.pub`); the repository and target come from `CROK_UPGRADE_REPO_URL` and
//! `CROK_UPGRADE_TARGET`, as for the release check.

mod common;

use common::{Feed, TestKey, World, json_options};

fn phases(out: &common::Capture) -> Vec<String> {
    out.named("status")
        .iter()
        .map(|event| event["phase"].as_str().unwrap().to_string())
        .collect()
}

#[tokio::test]
async fn a_newer_release_is_downloaded_verified_and_installed() {
    let key = TestKey::generate();
    let feed = Feed::crok_release(&key, "9.9.9");
    let asset = common::binary_asset("9.9.9");
    let archive_len = feed.file("v9.9.9", &asset).unwrap().len() as u64;
    let world = World::new(feed).await;
    assert_eq!(world.installed_version(), "crok 1.0.0");

    let (result, out) = world.upgrade(json_options(), &key).await;
    result.unwrap();

    // The new crok is in place and runs.
    assert_eq!(world.installed_version(), "crok 9.9.9");
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let mode = std::fs::metadata(&world.target)
            .unwrap()
            .permissions()
            .mode();
        assert_eq!(mode & 0o777, 0o755);
    }
    assert!(world.strays().is_empty(), "{:?}", world.strays());

    // What Crok Desktop reads, in order.
    assert_eq!(phases(&out), ["check", "download", "verify", "install"]);
    let check = &out.named("check")[0];
    assert_eq!(check["updateAvailable"], true);
    assert_eq!(check["asset"], asset.as_str());
    let progress = out.named("progress");
    assert_eq!(progress.first().unwrap()["bytes"], 0);
    assert_eq!(progress.last().unwrap()["bytes"], archive_len);
    assert_eq!(progress.last().unwrap()["total"], archive_len);
    assert_eq!(
        out.named("installed"),
        [serde_json::json!({
            "event": "installed",
            "version": "9.9.9",
            "path": dunce::canonicalize(&world.target).unwrap(),
            "permissions": "none",
        })]
    );
    assert!(out.named("error").is_empty());

    // Fetched once each, and the download is cleaned up after the install.
    assert_eq!(
        world.github.downloads(),
        [
            crok_upgrade::MANIFEST_NAME,
            crok_upgrade::SIGNATURE_NAME,
            asset.as_str()
        ]
    );
    assert!(
        !world.updates().exists(),
        "the empty updates folder goes too"
    );
}

#[tokio::test]
async fn a_terminal_is_told_each_step() {
    let key = TestKey::generate();
    let world = World::new(Feed::crok_release(&key, "9.9.9")).await;
    let options = crok_upgrade::Options::default();
    let (result, out) = world.upgrade(options, &key).await;
    result.unwrap();
    let path = dunce::canonicalize(&world.target).unwrap();
    assert_eq!(
        out.text(),
        format!(
            "Checking for a newer crok release…\n\
             crok release 9.9.9 is available; this is 1.0.0.\n\
             Release notes: {}/releases/tag/v9.9.9\n\
             Downloading {}…\n\
             Verifying the download…\n\
             Installing…\n\
             Installed crok release 9.9.9 at {}.\n",
            world.github.repo_url(),
            common::binary_asset("9.9.9"),
            path.display()
        )
    );
    assert_eq!(world.installed_version(), "crok 9.9.9");
}

/// The tarball on the server is not the one the signed manifest lists: refused after the download, which is
/// deleted, and nothing is installed.
#[tokio::test]
async fn a_tampered_archive_is_refused_and_the_old_crok_stays() {
    let key = TestKey::generate();
    let mut feed = Feed::crok_release(&key, "9.9.9");
    let asset = common::binary_asset("9.9.9");
    let evil = common::archive(&[(common::EXE, &common::crok_script("6.6.6"))]);
    feed.put("v9.9.9", &asset, evil);
    let world = World::new(feed).await;

    let (result, out) = world.upgrade(json_options(), &key).await;
    let error = result.unwrap_err();
    assert_eq!(
        error.to_string(),
        format!("{asset} does not match the checksum in the signed SHA256SUMS.txt")
    );
    assert_eq!(world.installed_version(), "crok 1.0.0");
    assert!(world.strays().is_empty());
    assert!(
        !world.updates().join("v9.9.9").join(&asset).exists(),
        "the bad download is deleted"
    );
    assert_eq!(phases(&out), ["check", "download", "verify"]);
    assert_eq!(out.events().last().unwrap()["event"], "error");
    assert!(out.named("installed").is_empty());
}

/// A release signed by a key this crok does not trust: nothing past the manifest is downloaded.
#[tokio::test]
async fn a_release_signed_by_another_key_is_refused() {
    let key = TestKey::generate();
    let attacker = TestKey::generate();
    let world = World::new(Feed::crok_release(&attacker, "9.9.9")).await;
    let (result, _) = world.upgrade(json_options(), &key).await;
    let error = result.unwrap_err();
    let text = format!("{error:#}");
    assert!(
        text.contains("is not signed by a crok release key"),
        "{text}"
    );
    assert!(text.contains("does not trust"), "{text}");
    assert_eq!(world.installed_version(), "crok 1.0.0");
    assert_eq!(
        world.github.downloads(),
        [crok_upgrade::MANIFEST_NAME, crok_upgrade::SIGNATURE_NAME]
    );
}

/// The manifest was changed after it was signed to list another tarball (with its matching checksum): the
/// signature no longer matches, so the other tarball is never fetched.
#[tokio::test]
async fn a_manifest_changed_after_signing_is_refused() {
    let key = TestKey::generate();
    let mut feed = Feed::crok_release(&key, "9.9.9");
    let asset = common::binary_asset("9.9.9");
    let evil = common::archive(&[(common::EXE, &common::crok_script("6.6.6"))]);
    feed.put(
        "v9.9.9",
        crok_upgrade::MANIFEST_NAME,
        common::manifest_for(&[(&asset, &evil)]),
    );
    feed.put("v9.9.9", &asset, evil);
    let world = World::new(feed).await;
    let (result, _) = world.upgrade(json_options(), &key).await;
    let error = result.unwrap_err();
    assert!(
        format!("{error:#}").contains("does not match the file"),
        "{error:#}"
    );
    assert_eq!(world.installed_version(), "crok 1.0.0");
    assert!(!world.github.downloads().contains(&asset));
}

/// A release published without its signature cannot be installed.
#[tokio::test]
async fn a_release_without_a_signature_is_refused() {
    let key = TestKey::generate();
    let mut feed = Feed::crok_release(&key, "9.9.9");
    feed.files.remove(&(
        "v9.9.9".to_string(),
        crok_upgrade::SIGNATURE_NAME.to_string(),
    ));
    let world = World::new(feed).await;
    let (result, _) = world.upgrade(json_options(), &key).await;
    let error = result.unwrap_err();
    assert!(error.to_string().contains("answered 404"), "{error}");
    assert_eq!(world.installed_version(), "crok 1.0.0");
}

#[tokio::test]
async fn a_release_without_this_machines_file_installs_nothing() {
    let key = TestKey::generate();
    let feed = Feed::release(
        &key,
        "v9.9.9",
        &[("Crok-Desktop-9.9.9-arm64-macOS26-SDK.dmg", b"disk image")],
    );
    let world = World::new(feed).await;
    let (result, _) = world.upgrade(json_options(), &key).await;
    let error = result.unwrap_err();
    assert_eq!(
        error.to_string(),
        format!(
            "Release 9.9.9 has no {} for this machine.",
            common::binary_asset("9.9.9")
        )
    );
    assert_eq!(world.installed_version(), "crok 1.0.0");
    assert_eq!(
        world.github.downloads(),
        [crok_upgrade::MANIFEST_NAME, crok_upgrade::SIGNATURE_NAME]
    );
}

/// The listed file cannot be downloaded (pulled from the release): nothing changes.
#[tokio::test]
async fn an_archive_that_cannot_be_downloaded_installs_nothing() {
    let key = TestKey::generate();
    let mut feed = Feed::crok_release(&key, "9.9.9");
    let asset = common::binary_asset("9.9.9");
    feed.files.remove(&("v9.9.9".to_string(), asset.clone()));
    let world = World::new(feed).await;
    let (result, _) = world.upgrade(json_options(), &key).await;
    let error = result.unwrap_err();
    assert!(error.to_string().contains("answered 404"), "{error}");
    assert_eq!(world.installed_version(), "crok 1.0.0");
    assert!(world.strays().is_empty());
}

/// A correctly signed release whose crok does not run here (another architecture, a broken build) is caught by
/// running it once before it replaces anything.
#[tokio::test]
async fn a_crok_that_does_not_run_is_not_installed() {
    let key = TestKey::generate();
    let asset = common::binary_asset("9.9.9");
    let broken = common::archive(&[(
        common::EXE,
        &common::fake_crok::Behaviour::failing("cannot execute binary file", 126).bytes(),
    )]);
    let world = World::new(Feed::release(&key, "v9.9.9", &[(&asset, &broken)])).await;
    let (result, _) = world.upgrade(json_options(), &key).await;
    let error = result.unwrap_err();
    let text = format!("{error:#}");
    assert!(text.contains("does not run on this machine"), "{text}");
    assert!(text.contains("cannot execute binary file"), "{text}");
    assert_eq!(world.installed_version(), "crok 1.0.0");
    assert!(world.strays().is_empty(), "{:?}", world.strays());
}

#[tokio::test]
async fn an_archive_without_crok_is_not_installed() {
    let key = TestKey::generate();
    let asset = common::binary_asset("9.9.9");
    let archive = common::archive(&[("README.md", b"no binary here")]);
    let world = World::new(Feed::release(&key, "v9.9.9", &[(&asset, &archive)])).await;
    let (result, _) = world.upgrade(json_options(), &key).await;
    let error = result.unwrap_err();
    assert!(
        error.to_string().contains("holds no crok executable"),
        "{error}"
    );
    assert_eq!(world.installed_version(), "crok 1.0.0");
}

/// Up to date: nothing is downloaded or replaced. `--force` reinstalls the same release.
#[tokio::test]
async fn the_same_release_is_installed_again_only_when_forced() {
    let key = TestKey::generate();
    let world = World::new(Feed::crok_release(&key, "9.9.9")).await;
    let current = crok_upgrade::Options {
        current_release: "9.9.9".into(),
        ..json_options()
    };
    let (result, out) = world.upgrade(current.clone(), &key).await;
    result.unwrap();
    assert!(world.github.downloads().is_empty());
    assert!(out.named("installed").is_empty());
    assert_eq!(world.installed_version(), "crok 1.0.0", "untouched");

    let forced = crok_upgrade::Options {
        force: true,
        ..current
    };
    let (result, out) = world.upgrade(forced, &key).await;
    result.unwrap();
    assert_eq!(world.installed_version(), "crok 9.9.9");
    assert_eq!(out.named("installed").len(), 1);
}

/// `--force` also goes back to an older release (the way back from a bad one).
#[tokio::test]
async fn force_installs_an_older_release() {
    let key = TestKey::generate();
    let world = World::new(Feed::crok_release(&key, "9.9.9")).await;
    let options = crok_upgrade::Options {
        current_release: "10.0.0".into(),
        force: true,
        ..json_options()
    };
    let (result, out) = world.upgrade(options, &key).await;
    result.unwrap();
    assert_eq!(out.named("check")[0]["updateAvailable"], false);
    assert_eq!(world.installed_version(), "crok 9.9.9");
}

/// A download left by an interrupted install is used again when its checksum is right: the release file is not
/// fetched a second time.
#[tokio::test]
async fn a_finished_download_is_used_again() {
    let key = TestKey::generate();
    let mut feed = Feed::crok_release(&key, "9.9.9");
    let asset = common::binary_asset("9.9.9");
    let archive = feed.file("v9.9.9", &asset).unwrap().clone();
    // The server no longer has it: only the cached copy can be installed.
    feed.files.remove(&("v9.9.9".to_string(), asset.clone()));
    let world = World::new(feed).await;
    let cached = world.updates().join("v9.9.9").join(&asset);
    std::fs::create_dir_all(cached.parent().unwrap()).unwrap();
    std::fs::write(&cached, &archive).unwrap();

    let (result, out) = world.upgrade(json_options(), &key).await;
    result.unwrap();
    assert_eq!(world.installed_version(), "crok 9.9.9");
    assert_eq!(phases(&out), ["check", "install"]);
    assert!(!world.github.downloads().contains(&asset));
    assert!(!cached.exists());
}

/// A cached file whose checksum is wrong (cut short, or changed) is downloaded again.
#[tokio::test]
async fn a_damaged_cached_download_is_replaced() {
    let key = TestKey::generate();
    let world = World::new(Feed::crok_release(&key, "9.9.9")).await;
    let asset = common::binary_asset("9.9.9");
    let cached = world.updates().join("v9.9.9").join(&asset);
    std::fs::create_dir_all(cached.parent().unwrap()).unwrap();
    std::fs::write(&cached, b"cut sh").unwrap();

    let (result, _) = world.upgrade(json_options(), &key).await;
    result.unwrap();
    assert_eq!(world.installed_version(), "crok 9.9.9");
    assert!(world.github.downloads().contains(&asset));
}

/// Downloads of other releases are removed once another release is the one to install; the record of the last
/// install (which Crok Desktop reads) stays, and so does the updates folder holding it.
#[tokio::test]
async fn downloads_of_other_releases_are_pruned() {
    let key = TestKey::generate();
    let world = World::new(Feed::crok_release(&key, "9.9.9")).await;
    let abandoned = world.updates().join("v8.0.0");
    std::fs::create_dir_all(&abandoned).unwrap();
    std::fs::write(abandoned.join("crok-8.0.0.tar.gz"), b"old download").unwrap();
    let record = world.updates().join("last-install.json");
    std::fs::write(&record, b"{}").unwrap();

    let (result, _) = world.upgrade(json_options(), &key).await;
    result.unwrap();
    assert!(!abandoned.exists());
    assert!(record.exists());
    assert!(!world.updates().join("v9.9.9").exists());
}

/// Without `CROK_UPGRADE_TARGET`, the running executable is the target, and this test binary is a build in a
/// source checkout: refused before anything is downloaded, whatever the release says.
#[tokio::test]
async fn a_build_in_a_source_checkout_is_never_replaced() {
    let key = TestKey::generate();
    let mut feed = Feed::crok_release(&key, "9.9.9");
    // Belt and braces: the release file is not there to be installed even if the guard failed.
    feed.files
        .remove(&("v9.9.9".to_string(), common::binary_asset("9.9.9")));
    let world = World::new(feed).await;
    // SAFETY: under the World's lock; restored when it is dropped.
    unsafe { std::env::remove_var("CROK_UPGRADE_TARGET") };
    let exe = std::env::current_exe().unwrap();
    let before = std::fs::metadata(&exe).unwrap().len();

    let (result, out) = world.upgrade(json_options(), &key).await;
    let error = result.unwrap_err();
    assert!(
        error
            .to_string()
            .contains("is a build in a source checkout"),
        "{error}"
    );
    assert_eq!(
        out.named("check")[0]["targetPath"],
        serde_json::json!(dunce::canonicalize(&exe).unwrap())
    );
    assert_eq!(std::fs::metadata(&exe).unwrap().len(), before);
    assert!(
        !world
            .github
            .downloads()
            .contains(&common::binary_asset("9.9.9"))
    );
}
