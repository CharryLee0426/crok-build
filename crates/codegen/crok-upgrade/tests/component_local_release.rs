//! A whole release as `release/publish.sh` lays it out on disk, for every platform the fork ships: the standalone
//! archives (tarballs for Linux and macOS, zips for Windows, `crok`/`crok.exe` at their root), the Crok Desktop for
//! Windows installer, `SHA256SUMS.txt` and its signature. `crok upgrade --verify-dir` checks the folder the way an
//! installing crok would; then the same folder is served as the GitHub release, and a standalone crok in a temporary
//! folder upgrades from it, taking only this machine's archive (the zip on Windows, the tarball on Linux).

mod common;

use std::path::Path;

use common::{Feed, TestKey, World, json_options};

const VERSION: &str = "9.9.9";

/// Every file of release 9.9.9, by name: each platform's archive holds a crok printing `crok <platform>`, so the
/// test can tell which one was installed. This machine's archive holds a crok that runs here.
fn release_files() -> Vec<(String, Vec<u8>)> {
    let version = semver::Version::parse(VERSION).unwrap();
    let mut files = Vec::new();
    for (os, arch) in [
        ("linux", "x86_64"),
        ("linux", "arm64"),
        ("macos", "arm64"),
        ("macos", "x86_64"),
        ("windows", "x86_64"),
        ("windows", "arm64"),
    ] {
        let name = crok_upgrade::assets::binary_asset_name_for(os, &version, arch).unwrap();
        let exe = crok_upgrade::assets::binary_executable_name(os);
        let here = os == std::env::consts::OS && arch == crok_upgrade::assets::arch_label();
        let crok = if here {
            common::crok_script(VERSION)
        } else {
            format!("crok for {os} {arch}").into_bytes()
        };
        let archive = if name.ends_with(".zip") {
            common::zip(&[(exe, &crok)])
        } else {
            common::tarball(&[(exe, &crok)])
        };
        files.push((name, archive));
    }
    for arch in ["x86_64", "arm64"] {
        files.push((
            crok_upgrade::assets::windows_app_asset_name(&version, arch),
            b"NSIS installer".to_vec(),
        ));
    }
    files
}

/// The release folder: the files, their manifest and its signature by `key`.
fn release_folder(key: &TestKey, files: &[(String, Vec<u8>)]) -> tempfile::TempDir {
    let dir = tempfile::tempdir().unwrap();
    let pairs: Vec<(&str, &[u8])> = files
        .iter()
        .map(|(name, contents)| (name.as_str(), contents.as_slice()))
        .collect();
    let manifest = common::manifest_for(&pairs);
    for (name, contents) in &pairs {
        std::fs::write(dir.path().join(name), contents).unwrap();
    }
    std::fs::write(
        dir.path().join(crok_upgrade::SIGNATURE_NAME),
        key.sign_manifest(&manifest),
    )
    .unwrap();
    std::fs::write(dir.path().join(crok_upgrade::MANIFEST_NAME), manifest).unwrap();
    dir
}

/// The release folder as GitHub would serve it.
fn feed_from(key: &TestKey, folder: &Path) -> Feed {
    let mut files: Vec<(String, Vec<u8>)> = std::fs::read_dir(folder)
        .unwrap()
        .map(|entry| entry.unwrap())
        .filter(|entry| {
            let name = entry.file_name();
            name != crok_upgrade::MANIFEST_NAME && name != crok_upgrade::SIGNATURE_NAME
        })
        .map(|entry| {
            (
                entry.file_name().to_string_lossy().into_owned(),
                std::fs::read(entry.path()).unwrap(),
            )
        })
        .collect();
    files.sort();
    let pairs: Vec<(&str, &[u8])> = files
        .iter()
        .map(|(name, contents)| (name.as_str(), contents.as_slice()))
        .collect();
    Feed::release(key, &format!("v{VERSION}"), &pairs)
}

#[tokio::test]
async fn a_release_folder_for_every_platform_verifies_and_installs_this_machines_archive() {
    let key = TestKey::generate();
    let files = release_files();
    let folder = release_folder(&key, &files);

    // `crok upgrade --verify-dir`, before publishing.
    let world = World::new(feed_from(&key, folder.path())).await;
    let verify = crok_upgrade::Options {
        verify_dir: Some(folder.path().to_path_buf()),
        ..json_options()
    };
    let (result, out) = world.upgrade(verify, &key).await;
    result.unwrap();
    let mut listed: Vec<String> = files.iter().map(|(name, _)| name.clone()).collect();
    listed.sort();
    let verified = out.named("verified");
    let mut reported: Vec<String> = verified[0]["files"]
        .as_array()
        .unwrap()
        .iter()
        .map(|name| name.as_str().unwrap().to_string())
        .collect();
    reported.sort();
    assert_eq!(reported, listed);

    // The same folder, published: a standalone crok here takes only its own archive.
    let (result, out) = world.upgrade(json_options(), &key).await;
    result.unwrap();
    assert_eq!(world.installed_version(), format!("crok {VERSION}"));
    let asset = common::binary_asset(VERSION);
    if cfg!(windows) {
        assert!(asset.ends_with("-pc-windows-msvc.zip"), "{asset}");
    } else if cfg!(target_os = "linux") {
        assert!(asset.ends_with("-unknown-linux-gnu.tar.gz"), "{asset}");
    }
    assert_eq!(out.named("check")[0]["asset"], asset.as_str());
    assert_eq!(
        world.github.downloads(),
        [
            crok_upgrade::MANIFEST_NAME,
            crok_upgrade::SIGNATURE_NAME,
            asset.as_str()
        ]
    );
    assert!(world.strays().is_empty(), "{:?}", world.strays());
}

/// A changed archive in the folder fails the check before publishing, naming the file.
#[tokio::test]
async fn a_changed_archive_fails_the_folder_check() {
    let key = TestKey::generate();
    let files = release_files();
    let folder = release_folder(&key, &files);
    let windows_zip = crok_upgrade::assets::binary_asset_name_for(
        "windows",
        &semver::Version::parse(VERSION).unwrap(),
        "x86_64",
    )
    .unwrap();
    std::fs::write(folder.path().join(&windows_zip), b"PK\x03\x04 tampered").unwrap();
    let world = World::new(Feed::default()).await;
    let verify = crok_upgrade::Options {
        verify_dir: Some(folder.path().to_path_buf()),
        ..json_options()
    };
    let (result, out) = world.upgrade(verify, &key).await;
    assert_eq!(
        result.unwrap_err().to_string(),
        format!("{windows_zip} does not match its checksum")
    );
    assert_eq!(out.events().last().unwrap()["event"], "error");
}
