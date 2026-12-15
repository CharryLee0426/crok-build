//! `crok upgrade` for Crok Desktop for Windows, end to end. The TUI the app carries is
//! `<dir>\resources\crok\crok.exe` with `<dir>\Crok Desktop.exe` beside it; its update is the release's
//! `Crok-Desktop-<version>-<arch>-Windows-Setup.exe` (electron-builder's NSIS installer), downloaded, checked against
//! the signed manifest, and run as `<setup> /S --updated /D=<dir>` once the app has quit. A stand-in installer
//! (`common::fake_crok`) does to the folder what the real one does and records its arguments.
//!
//! The install path is chosen with the `Options::platform` seam, so this runs on every OS: on Windows the stand-in
//! is a real Windows program and the folder a real install layout.

mod common;

use std::path::{Path, PathBuf};

use common::fake_crok::{self, Behaviour};
use common::{Feed, TestKey, World, json_options};

fn windows_options() -> crok_upgrade::Options {
    crok_upgrade::Options {
        platform: Some("windows"),
        ..json_options()
    }
}

/// The installer this machine's Crok Desktop for Windows takes from release 9.9.9.
fn setup_name() -> String {
    crok_upgrade::assets::windows_app_asset_name(
        &semver::Version::new(9, 9, 9),
        crok_upgrade::assets::arch_label(),
    )
}

/// A release 9.9.9 carrying `installer` as the Windows setup.
fn desktop_release(key: &TestKey, installer: &[u8]) -> Feed {
    Feed::release(key, "v9.9.9", &[(&setup_name(), installer)])
}

/// A stand-in installer that records its arguments in `record` and installs the new app and TUI.
fn installer(record: &Path) -> Vec<u8> {
    Behaviour {
        record: Some(record.to_string_lossy().into_owned()),
        install: true,
        ..Behaviour::default()
    }
    .bytes()
}

/// An installed Crok Desktop for Windows in the world's folder (a space in its name, as the real one has), made
/// the upgrade's target the way the bundled TUI would be classified.
fn install_desktop(world: &World) -> PathBuf {
    let folder = world.dir.path().join("Crok Desktop");
    std::fs::create_dir_all(folder.join("resources").join("crok")).unwrap();
    std::fs::write(folder.join("Crok Desktop.exe"), b"old app").unwrap();
    std::fs::write(harness(&folder), b"old crok").unwrap();
    let folder = dunce::canonicalize(&folder).unwrap();
    // SAFETY: under the World's lock; removed when it is dropped.
    unsafe { std::env::set_var("CROK_UPGRADE_TARGET", &folder) };
    folder
}

fn harness(folder: &Path) -> PathBuf {
    folder.join("resources").join("crok").join("crok.exe")
}

fn phases(out: &common::Capture) -> Vec<String> {
    out.named("status")
        .iter()
        .map(|event| event["phase"].as_str().unwrap().to_string())
        .collect()
}

fn recorded_args(record: &Path) -> String {
    std::fs::read_to_string(record)
        .unwrap_or_else(|error| panic!("the installer did not run ({error})"))
        .lines()
        .collect::<Vec<_>>()
        .join(" ")
}

#[tokio::test]
async fn the_installer_runs_silently_into_the_installed_folder() {
    let key = TestKey::generate();
    let scratch = tempfile::tempdir().unwrap();
    let record = scratch.path().join("args.txt");
    let world = World::new(desktop_release(&key, &installer(&record))).await;
    let folder = install_desktop(&world);

    let (result, out) = world.upgrade(windows_options(), &key).await;
    result.unwrap();

    // NSIS: silent, an update, and `/D=` last, unquoted, spaces and all.
    assert_eq!(
        recorded_args(&record),
        format!("/S --updated /D={}", folder.display())
    );
    assert_eq!(
        std::fs::read(folder.join("Crok Desktop.exe")).unwrap(),
        b"new app"
    );
    assert_eq!(std::fs::read(harness(&folder)).unwrap(), b"new crok");
    // The TUI moved aside for the installer is gone again.
    let crok_folder: Vec<_> = std::fs::read_dir(folder.join("resources").join("crok"))
        .unwrap()
        .map(|entry| entry.unwrap().file_name().to_string_lossy().into_owned())
        .collect();
    assert_eq!(crok_folder, ["crok.exe"]);

    // What Crok Desktop reads, in order.
    assert_eq!(phases(&out), ["check", "download", "verify", "install"]);
    let check = &out.named("check")[0];
    assert_eq!(check["target"], "app");
    assert_eq!(check["targetPath"], serde_json::json!(folder));
    assert_eq!(check["asset"], setup_name().as_str());
    assert_eq!(check["sdk"], serde_json::Value::Null);
    assert_eq!(check["image"], serde_json::Value::Null);
    assert_eq!(check["unavailable"], serde_json::Value::Null);
    // Without codesign there is no signature whose permissions could carry over or be lost.
    assert_eq!(check["permissionsCarryOver"], false);
    assert!(out.named("permissions").is_empty());
    assert_eq!(
        out.named("ready"),
        [serde_json::json!({ "event": "ready", "version": "9.9.9", "permissions": "none" })]
    );
    assert_eq!(
        out.named("installed"),
        [serde_json::json!({
            "event": "installed",
            "version": "9.9.9",
            "path": folder,
            "inPlace": false,
            "permissions": "none",
        })]
    );
    assert!(out.named("error").is_empty());
    assert_eq!(
        world.github.downloads(),
        [
            crok_upgrade::MANIFEST_NAME,
            crok_upgrade::SIGNATURE_NAME,
            setup_name().as_str()
        ]
    );
    assert!(
        !world.updates().join("v9.9.9").exists(),
        "the installer is cleaned up"
    );
}

/// The way Crok Desktop runs it: `crok upgrade --json --wait-for-pid <its pid>`, then it quits. The install waits for
/// that process, runs the installer, and leaves the outcome in `updates/last-install.json` for the next launch.
#[tokio::test]
async fn the_install_waits_for_the_app_to_quit_and_records_the_outcome() {
    let key = TestKey::generate();
    let scratch = tempfile::tempdir().unwrap();
    let record = scratch.path().join("args.txt");
    let world = World::new(desktop_release(&key, &installer(&record))).await;
    let folder = install_desktop(&world);

    // The app, quitting a moment after it started the upgrade.
    let app = scratch
        .path()
        .join(format!("app{}", std::env::consts::EXE_SUFFIX));
    fake_crok::write_executable(
        &app,
        &Behaviour {
            sleep_ms: 800,
            ..Behaviour::default()
        }
        .bytes(),
    );
    #[allow(clippy::disallowed_methods)] // reaped below
    let mut child = std::process::Command::new(&app).spawn().unwrap();
    let pid = child.id();
    let reaper = std::thread::spawn(move || child.wait());

    let options = crok_upgrade::Options {
        wait_for_pid: Some(pid),
        ..windows_options()
    };
    let (result, out) = world.upgrade(options, &key).await;
    result.unwrap();
    reaper.join().unwrap().unwrap();

    assert_eq!(
        phases(&out),
        ["check", "download", "verify", "install", "waiting"]
    );
    assert_eq!(
        std::fs::read(folder.join("Crok Desktop.exe")).unwrap(),
        b"new app"
    );
    let recorded: serde_json::Value =
        serde_json::from_slice(&std::fs::read(world.updates().join("last-install.json")).unwrap())
            .unwrap();
    assert_eq!(
        recorded,
        serde_json::json!({
            "version": "9.9.9",
            "previous": "1.0.0",
            "installed": true,
            "message": null,
        })
    );
    assert_eq!(out.named("installed").len(), 1);
}

/// An installer that fails: the error reaches Crok Desktop's next launch, and the TUI is where it was.
#[tokio::test]
async fn a_failing_installer_is_recorded_and_the_tui_stays() {
    let key = TestKey::generate();
    let broken = Behaviour::failing("installation aborted", 2).bytes();
    let world = World::new(desktop_release(&key, &broken)).await;
    let folder = install_desktop(&world);
    let options = crok_upgrade::Options {
        // An already finished process: nothing to wait for.
        wait_for_pid: Some(u32::MAX - 7),
        ..windows_options()
    };
    let (result, out) = world.upgrade(options, &key).await;
    let error = result.unwrap_err();
    assert!(format!("{error:#}").contains("installer"), "{error:#}");
    assert_eq!(std::fs::read(harness(&folder)).unwrap(), b"old crok");
    assert_eq!(
        std::fs::read(folder.join("Crok Desktop.exe")).unwrap(),
        b"old app"
    );
    let recorded: serde_json::Value =
        serde_json::from_slice(&std::fs::read(world.updates().join("last-install.json")).unwrap())
            .unwrap();
    assert_eq!(recorded["installed"], false);
    assert!(
        recorded["message"].as_str().unwrap().contains("installer"),
        "{recorded}"
    );
    assert_eq!(out.events().last().unwrap()["event"], "error");
    assert!(out.named("installed").is_empty());
}

/// A setup that is not the one the signed manifest lists is never run.
#[tokio::test]
async fn a_tampered_installer_is_never_run() {
    let key = TestKey::generate();
    let scratch = tempfile::tempdir().unwrap();
    let record = scratch.path().join("args.txt");
    let mut feed = desktop_release(&key, &installer(&record));
    feed.put(
        "v9.9.9",
        &setup_name(),
        installer(&scratch.path().join("evil.txt")),
    );
    let world = World::new(feed).await;
    let folder = install_desktop(&world);
    let (result, _) = world.upgrade(windows_options(), &key).await;
    let error = result.unwrap_err();
    assert!(
        error.to_string().contains("does not match the checksum"),
        "{error}"
    );
    assert!(!record.exists() && !scratch.path().join("evil.txt").exists());
    assert_eq!(
        std::fs::read(folder.join("Crok Desktop.exe")).unwrap(),
        b"old app"
    );
}

/// A release without the Windows setup offers nothing to the app, and says why.
#[tokio::test]
async fn a_release_without_the_windows_setup_installs_nothing() {
    let key = TestKey::generate();
    let world = World::new(Feed::crok_release(&key, "9.9.9")).await;
    let folder = install_desktop(&world);
    let check = crok_upgrade::Options {
        check_only: true,
        ..windows_options()
    };
    let (result, out) = world.upgrade(check, &key).await;
    result.unwrap();
    let expected = format!("Release 9.9.9 has no {} for this machine.", setup_name());
    assert_eq!(out.named("check")[0]["unavailable"], expected.as_str());

    let (result, _) = world.upgrade(windows_options(), &key).await;
    assert_eq!(result.unwrap_err().to_string(), expected);
    assert_eq!(
        std::fs::read(folder.join("Crok Desktop.exe")).unwrap(),
        b"old app"
    );
}

/// `CROK_UPGRADE_TARGET` naming an install folder with `Crok Desktop.exe` in it is an app; one without is not.
#[tokio::test]
async fn an_install_folder_is_an_app_target() {
    let key = TestKey::generate();
    let world = World::new(Feed::crok_release(&key, "9.9.9")).await;
    let folder = install_desktop(&world);
    let target = crok_upgrade::assets::detect_target(Path::new("unused")).unwrap();
    assert_eq!(
        target,
        crok_upgrade::assets::Target::App {
            bundle: folder.clone()
        }
    );
    std::fs::remove_file(folder.join("Crok Desktop.exe")).unwrap();
    let target = crok_upgrade::assets::detect_target(Path::new("unused")).unwrap();
    assert_eq!(target.kind(), "binary");
}
