//! The `crok upgrade` command.

use std::path::{Path, PathBuf};
use std::time::Duration;

use anyhow::{Context, Result, bail};
use serde_json::json;

use crate::assets::{self, Target};
use crate::install;
use crate::release::{self, Source};
use crate::report::Reporter;
use crate::signature::{self, Permissions};
use crate::sshsig::TrustedKeys;

/// After Crok Desktop quits, how long another copy opened from the same bundle (from the Dock, a
/// moment after the quit) may take to quit as well.
const OTHER_COPIES_TIMEOUT: Duration = Duration::from_secs(30);

#[derive(Debug, Clone, Default)]
pub struct Options {
    /// Report whether a newer release exists and stop.
    pub check_only: bool,
    /// One JSON object per line on stdout, for Crok Desktop.
    pub json: bool,
    /// Install the latest release even when it is not newer.
    pub force: bool,
    /// Wait for this process (Crok Desktop) to exit before the bundle is swapped.
    pub wait_for_pid: Option<u32>,
    /// Open the app again once it is installed.
    pub relaunch: bool,
    /// Install a release signed by a certificate other than the installed copy's, which loses
    /// the permissions macOS gave this copy.
    pub allow_new_signature: bool,
    /// Check a release folder's manifest and signature instead of upgrading.
    pub verify_dir: Option<PathBuf>,
    /// The release version this build carries.
    pub current_release: String,
    /// The platform whose install path is followed (`std::env::consts::OS` when unset). A test seam: the
    /// end-to-end tests run the Windows desktop install, with a stand-in installer, on every OS.
    #[doc(hidden)]
    pub platform: Option<&'static str>,
}

pub async fn run(options: Options) -> Result<()> {
    run_with(options, crate::TRUSTED_KEYS, Box::new(std::io::stdout())).await
}

/// [`run`] trusting `keys` (`ssh-ed25519` lines, as in [`crate::TRUSTED_KEYS`]) and writing its lines and events
/// to `out`. A test seam: the end-to-end tests sign a release with a key they make, and read back what the command
/// said. `crok upgrade` itself always runs [`run`].
#[doc(hidden)]
pub async fn run_with(
    options: Options,
    keys: &str,
    out: Box<dyn std::io::Write + Send>,
) -> Result<()> {
    let mut reporter = Reporter::new(options.json, out);
    let result = match TrustedKeys::parse(keys).context("the built-in release keys") {
        Ok(keys) => run_inner(&options, &keys, &mut reporter).await,
        Err(error) => Err(error),
    };
    if let Err(error) = &result {
        reporter.end_progress();
        reporter.event(json!({ "event": "error", "message": format!("{error:#}") }));
    }
    result
}

async fn run_inner(options: &Options, keys: &TrustedKeys, reporter: &mut Reporter) -> Result<()> {
    if let Some(dir) = &options.verify_dir {
        return verify_local(dir, keys, reporter);
    }

    let os = options.platform.unwrap_or(std::env::consts::OS);
    let current = semver::Version::parse(options.current_release.trim())
        .unwrap_or_else(|_| semver::Version::new(0, 0, 0));
    let exe = std::env::current_exe().context("locating this executable")?;
    let target = assets::detect_target(&exe)?;
    let source = Source::from_env();

    reporter.status(
        "check",
        msg(
            "upgrade.checking",
            "Checking for a newer crok release…",
            &[],
        ),
    );
    let release = release::latest(&source, options.check_only).await?;
    let update_available = release.version > current;
    let latest_text = release.version.to_string();
    let (wanted, mut no_asset_reason) = match wanted_asset_on(os, &target, &release.version) {
        Ok(wanted) => (Some(wanted), None),
        Err(error) => (None, Some(format!("{error:#}"))),
    };
    // The signed manifest is the list of what the release carries. A release without the file
    // this copy takes (the disk image for the SDK it was built with) is not offered.
    let manifest = match &wanted {
        Some(_) if update_available || options.force => {
            Some(release::fetch_manifest(&source, &release.tag, keys).await?)
        }
        _ => None,
    };
    if let (Some(manifest), Some(wanted)) = (&manifest, &wanted)
        && manifest.find(&wanted.name).is_none()
    {
        no_asset_reason = Some(missing_asset(wanted, &latest_text));
    }
    reporter.event(json!({
        "event": "check",
        "current": current.to_string(),
        "latest": latest_text,
        "tag": release.tag,
        "page": release.page_url,
        "notes": release.notes,
        "updateAvailable": update_available,
        "target": target.kind(),
        "targetPath": target.path(),
        "asset": wanted.as_ref().map(|wanted| &wanted.name),
        "sdk": wanted.as_ref().and_then(|wanted| wanted.linked_sdk).map(|(major, minor)| format!("{major}.{minor}")),
        "image": wanted.as_ref().and_then(|wanted| wanted.image).map(assets::DiskImage::sdk),
        "unavailable": no_asset_reason,
        // This copy is signed by a certificate, so an update either keeps the permissions macOS
        // gave it or is refused.
        "permissionsCarryOver": signature::carries_over(target.path()),
    }));
    let current_text = current.to_string();
    if update_available {
        reporter.text(msg(
            "upgrade.available",
            "crok release {latest} is available; this is {current}.",
            &[("latest", &latest_text), ("current", &current_text)],
        ));
        reporter.text(msg(
            "upgrade.notes",
            "Release notes: {url}",
            &[("url", &release.page_url)],
        ));
        if let Some(reason) = &no_asset_reason {
            reporter.text(reason);
        } else if options.check_only {
            reporter.text(msg(
                "upgrade.check_hint",
                "Run `crok upgrade` to install it.",
                &[],
            ));
        }
    } else {
        reporter.text(msg(
            "upgrade.up_to_date",
            "crok release {current} is the latest.",
            &[("current", &current_text)],
        ));
    }
    if options.check_only || (!update_available && !options.force) {
        return Ok(());
    }

    let (asset_name, manifest) = match (wanted, manifest, no_asset_reason) {
        (Some(wanted), Some(manifest), None) => (wanted.name, manifest),
        (_, _, reason) => bail!("{}", reason.unwrap_or_default()),
    };
    assets::check_target(&target)?;
    if let Target::App { bundle } = &target {
        if install::is_test_build(bundle)
            && std::env::var_os("CROK_UPGRADE_ALLOW_TEST_BUILD").is_none()
        {
            bail!(
                "{} is a workspace test build; rebuild it with make build-test-desktop",
                bundle.display()
            );
        }
        if options.wait_for_pid.is_none() && !install::running_pids(bundle).is_empty() {
            bail!("{}", desktop_running());
        }
    }

    let Some((name, expected_hash)) = manifest.find(&asset_name) else {
        let listed: Vec<&str> = manifest.names().collect();
        bail!(
            "release {} has no {asset_name} for this machine (it carries: {})",
            release.tag,
            listed.join(", ")
        );
    };
    let name = name.to_string();
    let expected_hash = expected_hash.to_string();

    let updates = xai_dirs::grok_home().join("updates");
    // An install that failed or was interrupted leaves its download for the next try. Once another
    // release is the one to install, that download (hundreds of megabytes) has no use left.
    prune_other_downloads(&updates, &release.tag);
    let cache = updates.join(&release.tag);
    let download = cache.join(&name);
    let cached = download.is_file()
        && release::sha256_file(&download).ok().as_deref() == Some(expected_hash.as_str());
    if !cached {
        reporter.status(
            "download",
            msg(
                "upgrade.downloading",
                "Downloading {asset}…",
                &[("asset", &name)],
            ),
        );
        let url = source.asset_url(&release.tag, &name);
        release::download(&url, &download, |received, total| {
            reporter.progress(received, total)
        })
        .await?;
        reporter.end_progress();
        reporter.status(
            "verify",
            msg("upgrade.verifying", "Verifying the download…", &[]),
        );
        let actual = release::sha256_file(&download)?;
        if actual != expected_hash {
            let _ = std::fs::remove_file(&download);
            bail!(
                "{name} does not match the checksum in the signed {}",
                crate::MANIFEST_NAME
            );
        }
    }

    let version_text = release.version.to_string();
    match &target {
        Target::Binary { path } => {
            reporter.status("install", msg("upgrade.installing", "Installing…", &[]));
            let staged = install::stage_binary(&download, path)?;
            let permissions = keep_permissions(
                signature::compare(path, staged.path()),
                options,
                &version_text,
                reporter,
            )?;
            staged.install(path)?;
            reporter.event(json!({
                "event": "installed",
                "version": version_text,
                "path": path,
                "permissions": permissions.label(),
            }));
            reporter.text(msg(
                "upgrade.installed_binary",
                "Installed crok release {version} at {path}.",
                &[
                    ("version", &version_text),
                    ("path", &path.display().to_string()),
                ],
            ));
        }
        Target::App { bundle } if os == "windows" => {
            install_windows_app(options, reporter, bundle, &download, &version_text).await?;
        }
        Target::App { bundle } => {
            reporter.status("install", msg("upgrade.installing", "Installing…", &[]));
            let staged = install::stage_app(&download, bundle, &version_text)?;
            let permissions = keep_permissions(
                signature::compare_app(bundle, &staged.app),
                options,
                &version_text,
                reporter,
            )?;
            let previous =
                install::bundle_version(bundle).unwrap_or_else(|_| "previous".to_string());
            reporter.event(json!({ "event": "ready", "version": version_text, "permissions": permissions.label() }));
            let installed = if let Some(pid) = options.wait_for_pid {
                // Crok Desktop installs the update whenever it quits, however long that takes;
                // it cancels with SIGTERM.
                reporter.status(
                    "waiting",
                    msg("upgrade.waiting", "Waiting for Crok Desktop to quit…", &[]),
                );
                install::wait_for_exit(pid, None).await?;
                // Nobody reads this output any more. What happens next is written down for the
                // app's next launch, and the app is opened again even when the update failed, so
                // the person is never left without it.
                let outcome = install_when_closed(&staged, bundle).await;
                install::record_result(&install::InstallResult {
                    version: version_text.clone(),
                    previous: previous.clone(),
                    installed: outcome.is_ok(),
                    message: outcome.as_ref().err().map(|error| format!("{error:#}")),
                });
                if options.relaunch {
                    reporter.status(
                        "relaunch",
                        msg("upgrade.relaunching", "Opening Crok Desktop…", &[]),
                    );
                    let _ = install::relaunch(bundle);
                }
                outcome?
            } else {
                if !install::running_pids(bundle).is_empty() {
                    bail!("{}", desktop_running());
                }
                let installed = install_when_closed(&staged, bundle).await?;
                if options.relaunch {
                    reporter.status(
                        "relaunch",
                        msg("upgrade.relaunching", "Opening Crok Desktop…", &[]),
                    );
                    install::relaunch(bundle)?;
                }
                installed
            };
            reporter.event(json!({
                "event": "installed",
                "version": version_text,
                "path": bundle,
                "inPlace": installed == install::Installed::InPlace,
                "permissions": permissions.label(),
            }));
            reporter.text(msg(
                "upgrade.installed_app",
                "Installed Crok Desktop {version} at {path}. Its crok command is updated with it.",
                &[
                    ("version", &version_text),
                    ("path", &bundle.display().to_string()),
                ],
            ));
            reporter.text(match permissions {
                Permissions::Kept => msg(
                    "upgrade.permissions_kept",
                    "macOS keeps the permissions it gave Crok Desktop (Accessibility, Screen Recording and the rest): the new version is signed by the same certificate.",
                    &[],
                ),
                Permissions::NothingToKeep => msg(
                    "upgrade.permissions_ad_hoc",
                    "The replaced copy of Crok Desktop was signed ad hoc, so macOS asks once more for the permissions it gave it (Accessibility, Screen Recording and the rest).",
                    &[],
                ),
                Permissions::Lost { .. } => msg(
                    "upgrade.permissions_lost",
                    "The new version is signed by another certificate, so macOS asks once more for the permissions it gave Crok Desktop (Accessibility, Screen Recording and the rest).",
                    &[],
                ),
            });
        }
    }
    let _ = std::fs::remove_dir_all(&cache);
    if let Some(updates) = cache.parent() {
        // Only when nothing else is cached; a non-empty folder makes this fail, which is fine.
        let _ = std::fs::remove_dir(updates);
    }
    Ok(())
}

/// Crok Desktop for Windows: its installer (the verified download) is run silently into the
/// installed folder once the app has quit, and the app opened again. Nothing is staged first (the
/// installer carries the app), and there is no code signature whose permissions could be lost, so
/// nothing to keep: the signed manifest is what vouches for the installer.
async fn install_windows_app(
    options: &Options,
    reporter: &mut Reporter,
    folder: &Path,
    installer: &Path,
    version: &str,
) -> Result<()> {
    reporter.status("install", msg("upgrade.installing", "Installing…", &[]));
    let permissions = Permissions::NothingToKeep;
    reporter
        .event(json!({ "event": "ready", "version": version, "permissions": permissions.label() }));
    if let Some(pid) = options.wait_for_pid {
        reporter.status(
            "waiting",
            msg("upgrade.waiting", "Waiting for Crok Desktop to quit…", &[]),
        );
        install::wait_for_exit(pid, None).await?;
        // As on macOS: nobody reads this output any more, so the outcome is written down for the
        // app's next launch, and the app is opened again even when the install failed.
        let outcome = install_windows_when_closed(installer, folder).await;
        install::record_result(&install::InstallResult {
            version: version.to_string(),
            previous: options.current_release.trim().to_string(),
            installed: outcome.is_ok(),
            message: outcome.as_ref().err().map(|error| format!("{error:#}")),
        });
        if options.relaunch {
            reporter.status(
                "relaunch",
                msg("upgrade.relaunching", "Opening Crok Desktop…", &[]),
            );
            let _ = install::relaunch(folder);
        }
        outcome?;
    } else {
        if !install::running_pids(folder).is_empty() {
            bail!("{}", desktop_running());
        }
        install_windows_when_closed(installer, folder).await?;
        if options.relaunch {
            reporter.status(
                "relaunch",
                msg("upgrade.relaunching", "Opening Crok Desktop…", &[]),
            );
            install::relaunch(folder)?;
        }
    }
    reporter.event(json!({
        "event": "installed",
        "version": version,
        "path": folder,
        "inPlace": false,
        "permissions": permissions.label(),
    }));
    reporter.text(msg(
        "upgrade.installed_app",
        "Installed Crok Desktop {version} at {path}. Its crok command is updated with it.",
        &[
            ("version", version),
            ("path", &folder.display().to_string()),
        ],
    ));
    Ok(())
}

/// Runs the Windows installer once nothing runs from the installed folder any more.
async fn install_windows_when_closed(installer: &Path, folder: &Path) -> Result<()> {
    if !install::wait_for_bundle_to_close(folder, OTHER_COPIES_TIMEOUT).await {
        bail!("{}", desktop_running());
    }
    install::run_windows_installer(installer, folder)
}

/// Removes the download folders of every release but `keep` from `updates`. Its files stay (the
/// record of the last install lives there).
fn prune_other_downloads(updates: &Path, keep: &str) {
    let Ok(entries) = std::fs::read_dir(updates) else {
        return;
    };
    for entry in entries.filter_map(|entry| entry.ok()) {
        let is_folder = entry.file_type().is_ok_and(|kind| kind.is_dir());
        if is_folder && entry.file_name() != std::ffi::OsStr::new(keep) {
            let _ = std::fs::remove_dir_all(entry.path());
        }
    }
}

/// Puts the staged app into the installed bundle once no copy of the installed one runs any more.
async fn install_when_closed(
    staged: &install::StagedApp,
    bundle: &Path,
) -> Result<install::Installed> {
    if !install::wait_for_bundle_to_close(bundle, OTHER_COPIES_TIMEOUT).await {
        bail!("{}", desktop_running());
    }
    install::update_bundle(staged, bundle)
}

/// Refuses new code that would lose the permissions macOS gave the installed copy, unless the
/// person asked for it with `--allow-new-signature`.
fn keep_permissions(
    permissions: Permissions,
    options: &Options,
    version: &str,
    reporter: &mut Reporter,
) -> Result<Permissions> {
    if let Permissions::Lost {
        requirement,
        reason,
    } = &permissions
    {
        reporter.event(json!({
            "event": "permissions",
            "permissions": permissions.label(),
            "requirement": requirement,
            "reason": reason,
        }));
        if !options.allow_new_signature {
            bail!(
                "{}",
                msg(
                    "upgrade.signature_changed",
                    "Release {version} is not signed by the certificate this copy is signed by, so macOS would ask again for every permission it gave this copy (Accessibility, Screen Recording and the rest). Nothing was installed. To install it anyway, run `crok upgrade --allow-new-signature`, or install it from the release page.",
                    &[("version", version)],
                )
            );
        }
    }
    Ok(permissions)
}

/// The release file this installation takes.
struct Wanted {
    name: String,
    /// For Crok Desktop: the SDK its executable was linked against, and so its disk image.
    linked_sdk: Option<(u32, u32)>,
    image: Option<assets::DiskImage>,
}

#[cfg(test)]
fn wanted_asset(target: &Target, version: &semver::Version) -> Result<Wanted> {
    wanted_asset_on(std::env::consts::OS, target, version)
}

/// [`wanted_asset`] as it would be on `os` (`std::env::consts::OS`).
fn wanted_asset_on(os: &str, target: &Target, version: &semver::Version) -> Result<Wanted> {
    let arch = assets::arch_label();
    match target {
        // Crok Desktop for Windows takes its installer; there is no SDK to choose by.
        Target::App { .. } if os == "windows" => Ok(Wanted {
            name: assets::windows_app_asset_name(version, arch),
            linked_sdk: None,
            image: None,
        }),
        Target::App { bundle } => {
            let linked = assets::app_linked_sdk(bundle)?;
            let image = assets::DiskImage::for_linked_sdk(linked.0);
            Ok(Wanted {
                name: assets::app_asset_name(version, arch, image),
                linked_sdk: Some(linked),
                image: Some(image),
            })
        }
        Target::Binary { .. } => {
            let name = assets::binary_asset_name_for(os, version, arch).with_context(|| {
                format!("releases carry no crok for {os} {arch}; build it from source")
            })?;
            Ok(Wanted {
                name,
                linked_sdk: None,
                image: None,
            })
        }
    }
}

/// Why a newer release cannot be installed here: it lacks this copy's file.
fn missing_asset(wanted: &Wanted, version: &str) -> String {
    match wanted.image {
        Some(image) => msg(
            "upgrade.no_image",
            "Release {version} has no {asset}. This copy of Crok Desktop was built with the macOS {sdk} SDK and only installs that disk image.",
            &[
                ("version", version),
                ("asset", &wanted.name),
                ("sdk", &image.sdk().to_string()),
            ],
        ),
        None => msg(
            "upgrade.no_binary",
            "Release {version} has no {asset} for this machine.",
            &[("version", version), ("asset", &wanted.name)],
        ),
    }
}

fn desktop_running() -> String {
    msg(
        "upgrade.desktop_running",
        "Crok Desktop is running. Quit it and run `crok upgrade` again, or use Crok Desktop › Check for Updates…",
        &[],
    )
}

/// Checks a release folder the way an installing crok would, before it is published.
fn verify_local(dir: &Path, keys: &TrustedKeys, reporter: &mut Reporter) -> Result<()> {
    let manifest_path = dir.join(crate::MANIFEST_NAME);
    let signature_path = dir.join(crate::SIGNATURE_NAME);
    let text = std::fs::read(&manifest_path)
        .with_context(|| format!("reading {}", manifest_path.display()))?;
    let signature = std::fs::read_to_string(&signature_path)
        .with_context(|| format!("reading {}", signature_path.display()))?;
    let manifest = release::Manifest::parse(text)?;
    manifest.verify(&signature, keys)?;
    reporter.text(format!(
        "{} is signed by a key this crok trusts ({} trusted).",
        crate::MANIFEST_NAME,
        keys.len()
    ));
    let mut checked = Vec::new();
    for name in manifest.names() {
        let path = dir.join(name);
        if !path.is_file() {
            bail!(
                "{} lists {name}, which is not in {}",
                crate::MANIFEST_NAME,
                dir.display()
            );
        }
        let actual = release::sha256_file(&path)?;
        let (_, expected) = manifest.find(name).context("listed file")?;
        if actual != expected {
            bail!("{name} does not match its checksum");
        }
        reporter.text(format!("ok  {name}"));
        checked.push(name.to_string());
    }
    reporter.event(json!({ "event": "verified", "files": checked }));
    Ok(())
}

/// A localized message with `{name}` placeholders filled in.
fn msg(key: &str, fallback: &str, values: &[(&str, &str)]) -> String {
    let mut text = xai_grok_i18n::t_or(key, fallback).to_string();
    for (name, value) in values {
        text = text.replace(&format!("{{{name}}}"), value);
    }
    text
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn downloads_of_other_releases_go_and_the_install_record_stays() {
        let updates = tempfile::tempdir().unwrap();
        let wanted = updates.path().join("crok-v2.1.1");
        let abandoned = updates.path().join("crok-v2.1.0");
        for folder in [&wanted, &abandoned] {
            std::fs::create_dir(folder).unwrap();
            std::fs::write(folder.join("Crok-Desktop.dmg"), "bytes").unwrap();
        }
        let record = updates.path().join("last-install.json");
        std::fs::write(&record, "{}").unwrap();

        prune_other_downloads(updates.path(), "crok-v2.1.1");
        assert!(
            wanted.join("Crok-Desktop.dmg").exists(),
            "a download to resume from stays"
        );
        assert!(!abandoned.exists());
        assert!(record.exists());
        // No updates folder yet: nothing to do.
        prune_other_downloads(&updates.path().join("missing"), "crok-v2.1.1");
    }

    #[test]
    fn placeholders_are_filled() {
        assert_eq!(
            msg(
                "upgrade.nonexistent",
                "{a} and {b}",
                &[("a", "1"), ("b", "2")]
            ),
            "1 and 2"
        );
    }

    #[test]
    fn built_in_keys_parse() {
        let keys = TrustedKeys::parse(crate::TRUSTED_KEYS).unwrap();
        assert!(!keys.is_empty());
    }

    use crate::report::Capture;
    use crate::sshsig::test_keys;

    #[test]
    fn placeholders_are_filled_everywhere_and_unknown_ones_kept() {
        assert_eq!(msg("upgrade.nonexistent", "{a}/{a}", &[("a", "x")]), "x/x");
        assert_eq!(msg("upgrade.nonexistent", "{b}", &[("a", "x")]), "{b}");
        assert_eq!(msg("upgrade.nonexistent", "plain", &[]), "plain");
    }

    #[test]
    fn a_standalone_crok_takes_its_platforms_tarball() {
        let version = semver::Version::new(9, 9, 9);
        let target = Target::Binary {
            path: PathBuf::from("/usr/local/bin/crok"),
        };
        match wanted_asset(&target, &version) {
            Ok(wanted) => {
                assert_eq!(
                    Some(wanted.name),
                    assets::binary_asset_name(&version, assets::arch_label())
                );
                assert_eq!(wanted.linked_sdk, None);
                assert_eq!(wanted.image, None);
            }
            Err(error) => {
                // Only where releases carry no binary at all.
                assert!(
                    assets::binary_asset_name(&version, assets::arch_label()).is_none(),
                    "{error}"
                );
                assert!(
                    error.to_string().contains("build it from source"),
                    "{error}"
                );
            }
        }
    }

    /// Without its Info.plist (or off macOS), an app's SDK cannot be read, so no disk image is chosen for it.
    #[test]
    fn an_app_without_a_readable_executable_takes_no_image() {
        let dir = tempfile::tempdir().unwrap();
        let target = Target::App {
            bundle: dir.path().join("Crok Desktop.app"),
        };
        // As on a Mac: Crok Desktop for Windows takes its installer whatever the folder holds.
        let error = wanted_asset_on("macos", &target, &semver::Version::new(9, 9, 9))
            .err()
            .expect("no image");
        assert!(error.to_string().contains("names no executable"), "{error}");
    }

    #[test]
    fn a_missing_file_is_explained_for_binaries_and_disk_images() {
        let binary = Wanted {
            name: "crok-9.9.9-x86_64-unknown-linux-gnu.tar.gz".into(),
            linked_sdk: None,
            image: None,
        };
        assert_eq!(
            missing_asset(&binary, "9.9.9"),
            "Release 9.9.9 has no crok-9.9.9-x86_64-unknown-linux-gnu.tar.gz for this machine."
        );
        let app = Wanted {
            name: "Crok-Desktop-9.9.9-arm64-macOS26-SDK.dmg".into(),
            linked_sdk: Some((26, 0)),
            image: Some(assets::DiskImage::MacOS26Sdk),
        };
        let text = missing_asset(&app, "9.9.9");
        assert!(
            text.starts_with("Release 9.9.9 has no Crok-Desktop-9.9.9-arm64-macOS26-SDK.dmg."),
            "{text}"
        );
        assert!(text.contains("macOS 26 SDK"), "{text}");
        assert!(desktop_running().contains("Quit it"));
    }

    fn lost() -> Permissions {
        Permissions::Lost {
            requirement: "certificate leaf = H\"00\"".into(),
            reason: "code failed to satisfy".into(),
        }
    }

    #[test]
    fn permissions_that_carry_over_or_cannot_are_not_asked_about() {
        let out = Capture::default();
        let mut reporter = out.reporter(true);
        let options = Options::default();
        for permissions in [Permissions::Kept, Permissions::NothingToKeep] {
            assert_eq!(
                keep_permissions(permissions.clone(), &options, "9.9.9", &mut reporter).unwrap(),
                permissions
            );
        }
        assert_eq!(out.text(), "");
    }

    /// A release signed by another certificate is refused unless `--allow-new-signature` says otherwise; Crok
    /// Desktop is told why either way.
    #[test]
    fn a_new_signer_needs_permission() {
        let out = Capture::default();
        let mut reporter = out.reporter(true);
        let error =
            keep_permissions(lost(), &Options::default(), "9.9.9", &mut reporter).unwrap_err();
        let text = error.to_string();
        assert!(text.contains("Release 9.9.9 is not signed"), "{text}");
        assert!(text.contains("--allow-new-signature"), "{text}");
        assert!(text.contains("Nothing was installed"), "{text}");
        let allowed = Options {
            allow_new_signature: true,
            ..Options::default()
        };
        assert_eq!(
            keep_permissions(lost(), &allowed, "9.9.9", &mut reporter).unwrap(),
            lost()
        );
        let expected = serde_json::json!({
            "event": "permissions",
            "permissions": "lost",
            "requirement": "certificate leaf = H\"00\"",
            "reason": "code failed to satisfy",
        });
        assert_eq!(out.events(), [expected.clone(), expected]);
    }

    /// A release folder as `release/publish.sh` lays it out: the files, their manifest and its signature.
    fn release_folder(
        key: &ring::signature::Ed25519KeyPair,
        files: &[(&str, &[u8])],
    ) -> tempfile::TempDir {
        let dir = tempfile::tempdir().unwrap();
        let mut manifest = String::new();
        for (name, contents) in files {
            std::fs::write(dir.path().join(name), contents).unwrap();
            let hash = release::sha256_file(&dir.path().join(name)).unwrap();
            manifest.push_str(&format!("{hash}  {name}\n"));
        }
        std::fs::write(dir.path().join(crate::MANIFEST_NAME), &manifest).unwrap();
        std::fs::write(
            dir.path().join(crate::SIGNATURE_NAME),
            test_keys::sign(key, manifest.as_bytes(), crate::SIGNATURE_NAMESPACE),
        )
        .unwrap();
        dir
    }

    #[test]
    fn a_release_folder_is_verified_file_by_file() {
        let key = test_keys::generate();
        let keys = TrustedKeys::parse(&test_keys::public_line(&key)).unwrap();
        let dir = release_folder(&key, &[("a.tar.gz", b"aaa"), ("b.dmg", b"bbb")]);
        let out = Capture::default();
        verify_local(dir.path(), &keys, &mut out.reporter(false)).unwrap();
        assert_eq!(
            out.text(),
            "SHA256SUMS.txt is signed by a key this crok trusts (1 trusted).\nok  a.tar.gz\nok  b.dmg\n"
        );
        let out = Capture::default();
        verify_local(dir.path(), &keys, &mut out.reporter(true)).unwrap();
        assert_eq!(
            out.events(),
            [serde_json::json!({ "event": "verified", "files": ["a.tar.gz", "b.dmg"] })]
        );
    }

    #[test]
    fn a_release_folder_with_a_changed_or_missing_file_fails() {
        let key = test_keys::generate();
        let keys = TrustedKeys::parse(&test_keys::public_line(&key)).unwrap();

        let dir = release_folder(&key, &[("a.tar.gz", b"aaa")]);
        std::fs::write(dir.path().join("a.tar.gz"), b"tampered").unwrap();
        let error =
            verify_local(dir.path(), &keys, &mut Capture::default().reporter(false)).unwrap_err();
        assert_eq!(error.to_string(), "a.tar.gz does not match its checksum");

        std::fs::remove_file(dir.path().join("a.tar.gz")).unwrap();
        let error =
            verify_local(dir.path(), &keys, &mut Capture::default().reporter(false)).unwrap_err();
        assert!(
            error
                .to_string()
                .contains("lists a.tar.gz, which is not in"),
            "{error}"
        );

        std::fs::remove_file(dir.path().join(crate::SIGNATURE_NAME)).unwrap();
        let error =
            verify_local(dir.path(), &keys, &mut Capture::default().reporter(false)).unwrap_err();
        assert!(error.to_string().contains("SHA256SUMS.txt.sig"), "{error}");

        std::fs::remove_file(dir.path().join(crate::MANIFEST_NAME)).unwrap();
        let error =
            verify_local(dir.path(), &keys, &mut Capture::default().reporter(false)).unwrap_err();
        assert!(error.to_string().contains("reading"), "{error}");
    }

    /// A folder signed by a key this crok does not trust is refused before any file in it is looked at.
    #[test]
    fn a_release_folder_signed_by_a_stranger_fails() {
        let stranger = test_keys::generate();
        let dir = release_folder(&stranger, &[("a.tar.gz", b"aaa")]);
        let trusted = test_keys::generate();
        let keys = TrustedKeys::parse(&test_keys::public_line(&trusted)).unwrap();
        let out = Capture::default();
        let error = verify_local(dir.path(), &keys, &mut out.reporter(false)).unwrap_err();
        assert!(
            format!("{error:#}").contains("is not signed by a crok release key"),
            "{error:#}"
        );
        assert_eq!(out.text(), "");
    }

    /// `crok upgrade --verify-dir` needs no network: it runs end to end here, and reports a failure as the last
    /// JSON event.
    #[tokio::test]
    async fn verify_dir_runs_through_the_command() {
        let key = test_keys::generate();
        let dir = release_folder(&key, &[("a.tar.gz", b"aaa")]);
        let options = Options {
            json: true,
            verify_dir: Some(dir.path().to_path_buf()),
            ..Options::default()
        };
        let out = Capture::default();
        run_with(
            options.clone(),
            &test_keys::public_line(&key),
            Box::new(out.clone()),
        )
        .await
        .unwrap();
        assert_eq!(out.events()[0]["event"], "verified");

        let out = Capture::default();
        let other = test_keys::generate();
        let error = run_with(
            options,
            &test_keys::public_line(&other),
            Box::new(out.clone()),
        )
        .await
        .unwrap_err();
        let events = out.events();
        assert_eq!(events.len(), 1);
        assert_eq!(events[0]["event"], "error");
        assert_eq!(events[0]["message"], format!("{error:#}"));
    }

    #[tokio::test]
    async fn unusable_release_keys_stop_the_command() {
        let out = Capture::default();
        let error = run_with(
            Options {
                json: true,
                ..Options::default()
            },
            "# no keys at all\n",
            Box::new(out.clone()),
        )
        .await
        .unwrap_err();
        assert!(
            format!("{error:#}").contains("no trusted release keys"),
            "{error:#}"
        );
        assert_eq!(out.events()[0]["event"], "error");
    }

    /// Which release file each kind of installation takes on each platform, whatever this machine is.
    #[test]
    fn each_platform_takes_its_own_file() {
        let version = semver::Version::new(9, 9, 9);
        let arch = assets::arch_label();
        let triple_arch = if arch == "arm64" { "aarch64" } else { arch };
        let binary = Target::Binary {
            path: PathBuf::from("/opt/crok/crok"),
        };
        for (os, expected) in [
            (
                "linux",
                format!("crok-9.9.9-{triple_arch}-unknown-linux-gnu.tar.gz"),
            ),
            (
                "macos",
                format!("crok-9.9.9-{triple_arch}-apple-darwin.tar.gz"),
            ),
            (
                "windows",
                format!("crok-9.9.9-{triple_arch}-pc-windows-msvc.zip"),
            ),
        ] {
            let wanted = wanted_asset_on(os, &binary, &version).unwrap();
            assert_eq!(wanted.name, expected, "{os}");
            assert_eq!((wanted.linked_sdk, wanted.image), (None, None));
        }
        let error = wanted_asset_on("freebsd", &binary, &version)
            .err()
            .expect("no FreeBSD build");
        assert_eq!(
            error.to_string(),
            format!("releases carry no crok for freebsd {arch}; build it from source")
        );

        // Crok Desktop for Windows takes its installer, named by electron-builder's architecture.
        let app = Target::App {
            bundle: PathBuf::from("C:/Users/me/AppData/Local/Programs/Crok Desktop"),
        };
        let wanted = wanted_asset_on("windows", &app, &version).unwrap();
        let electron_arch = if arch == "arm64" { "arm64" } else { "x64" };
        assert_eq!(
            wanted.name,
            format!("Crok-Desktop-9.9.9-{electron_arch}-Windows-Setup.exe")
        );
        assert_eq!((wanted.linked_sdk, wanted.image), (None, None));
        assert_eq!(
            missing_asset(&wanted, "9.9.9"),
            format!("Release 9.9.9 has no {} for this machine.", wanted.name)
        );
    }
}
