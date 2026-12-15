//! Putting a verified download in place. A standalone binary is renamed over the old one, at the
//! same path. Crok Desktop is updated inside its own bundle: the new app is staged beside it and
//! its `Contents` exchanged with the installed one's in a single rename, so the bundle folder
//! stays, with what macOS attached to it, and no second copy of the app is left anywhere.
//!
//! No file is ever overwritten in place. macOS kills a process whose signed executable
//! changes under it, and a rename leaves the running copy's files untouched.
//!
//! Windows does not let a running executable be replaced or deleted, but it can be renamed: a
//! standalone `crok.exe` is moved aside to `crok.exe.old` and the new one moved into its place,
//! and what was moved aside is removed by a later upgrade once nothing runs it. Crok Desktop for
//! Windows is updated by its own installer (electron-builder's NSIS setup), run silently into the
//! installed folder once the app has quit.

use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::{Duration, Instant};

use anyhow::{Context, Result, bail};

/// The new `crok`, extracted beside the binary it replaces and run once. Dropping it removes it.
///
/// Only the path is kept: the handle the extraction wrote through is closed before the probe
/// runs, since Linux refuses to execute a file that is still open for writing (`ETXTBSY`).
pub struct StagedBinary {
    file: tempfile::TempPath,
}

impl StagedBinary {
    pub fn path(&self) -> &Path {
        &self.file
    }

    /// Puts the new binary at `target`: renamed over it where the running copy's file may be
    /// replaced (macOS, Linux), moved into place after the old one is moved aside on Windows.
    pub fn install(self, target: &Path) -> Result<()> {
        if cfg!(windows) {
            return replace_by_moving_aside(self.file, target);
        }
        self.file
            .persist(target)
            .with_context(|| format!("replacing {}", target.display()))?;
        Ok(())
    }
}

/// Whether `name` is the standalone TUI in a release archive: `crok`, or `crok.exe` in the
/// Windows zip.
fn is_crok_executable(name: &std::ffi::OsStr) -> bool {
    name == "crok"
        || name
            .to_str()
            .is_some_and(|name| name.eq_ignore_ascii_case("crok.exe"))
}

/// A file beside `dir`'s binary to extract into: hidden, and ending in `.exe` on Windows, which
/// runs nothing else.
fn staging_file(dir: &Path) -> Result<tempfile::NamedTempFile> {
    tempfile::Builder::new()
        .prefix(".crok-upgrade-")
        .suffix(std::env::consts::EXE_SUFFIX)
        .tempfile_in(dir)
        .with_context(|| format!("writing into {}", dir.display()))
}

/// The `crok` inside a gzipped tarball, extracted into a staging file in `dir`.
fn extract_from_tarball(
    file: std::fs::File,
    dir: &Path,
) -> Result<Option<tempfile::NamedTempFile>> {
    let mut tar = tar::Archive::new(flate2::read::GzDecoder::new(file));
    for entry in tar.entries().context("reading the archive")? {
        let mut entry = entry.context("reading the archive")?;
        if !entry.header().entry_type().is_file() {
            continue;
        }
        let is_crok = entry
            .path()
            .ok()
            .and_then(|path| path.file_name().map(is_crok_executable))
            .unwrap_or(false);
        if !is_crok {
            continue;
        }
        let mut temp = staging_file(dir)?;
        std::io::copy(&mut entry, &mut temp).context("extracting crok")?;
        return Ok(Some(temp));
    }
    Ok(None)
}

/// The `crok.exe` inside a zip (the Windows release archive), extracted into a staging file in `dir`.
fn extract_from_zip(file: std::fs::File, dir: &Path) -> Result<Option<tempfile::NamedTempFile>> {
    let mut zip = zip::ZipArchive::new(file).context("reading the archive")?;
    for index in 0..zip.len() {
        let mut entry = zip.by_index(index).context("reading the archive")?;
        if !entry.is_file() {
            continue;
        }
        // Names that would leave the archive's folder (`..`, absolute paths) are not ours.
        let is_crok = entry
            .enclosed_name()
            .and_then(|path| path.file_name().map(is_crok_executable))
            .unwrap_or(false);
        if !is_crok {
            continue;
        }
        let mut temp = staging_file(dir)?;
        std::io::copy(&mut entry, &mut temp).context("extracting crok")?;
        return Ok(Some(temp));
    }
    Ok(None)
}

/// Whether the file at `path` starts like a zip archive (`PK\x03\x04`, or an empty one's `PK\x05\x06`).
fn is_zip(path: &Path) -> Result<bool> {
    use std::io::Read;
    let mut magic = [0u8; 4];
    let mut file =
        std::fs::File::open(path).with_context(|| format!("opening {}", path.display()))?;
    let read = file.read(&mut magic).context("reading the archive")?;
    Ok(read == 4 && (magic == *b"PK\x03\x04" || magic == *b"PK\x05\x06"))
}

/// Extracts the `crok` executable inside the release archive (a tarball, or the Windows zip)
/// beside `target`, and checks it runs.
pub fn stage_binary(archive: &Path, target: &Path) -> Result<StagedBinary> {
    let dir = target
        .parent()
        .with_context(|| format!("{} has no parent folder", target.display()))?;
    // What an earlier install moved aside on Windows goes once nothing runs it any more.
    sweep_replaced_binaries(target);
    let zip = is_zip(archive)?;
    let file =
        std::fs::File::open(archive).with_context(|| format!("opening {}", archive.display()))?;
    let staged = if zip {
        extract_from_zip(file, dir)?
    } else {
        extract_from_tarball(file, dir)?
    };
    let staged = staged
        .context("the archive holds no crok executable")?
        .into_temp_path();
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(&staged, std::fs::Permissions::from_mode(0o755))?;
    }
    clear_quarantine(&staged);
    let probe = Command::new(&staged)
        .arg("--version")
        .env("CROK_DISABLE_AUTOUPDATER", "1")
        .output()
        .context("running the downloaded crok")?;
    if !probe.status.success() {
        bail!(
            "the downloaded crok does not run on this machine: {}",
            String::from_utf8_lossy(&probe.stderr).trim()
        );
    }
    Ok(StagedBinary { file: staged })
}

/// Windows keeps a running executable's file open without letting it be replaced or deleted, but
/// lets it be renamed. So the installed binary is moved aside to `<name>.old` (or, when an earlier
/// one is still running from there, a unique `<name>.old.<pid>-<n>.old`) and the new one moved into
/// its place. The old file is removed at once when nothing runs it, and otherwise by
/// [`sweep_replaced_binaries`] at a later upgrade. On failure `target` is as it was.
///
/// Used on Windows only; it works the same everywhere, so it is tested everywhere.
fn replace_by_moving_aside(new: tempfile::TempPath, target: &Path) -> Result<()> {
    sweep_replaced_binaries(target);
    let had_target = std::fs::symlink_metadata(target).is_ok();
    let aside = if had_target {
        Some(move_aside(target)?)
    } else {
        None
    };
    if let Err(error) = new.persist(target) {
        if let Some(aside) = &aside {
            let _ = std::fs::rename(aside, target);
        }
        return Err(error.error).with_context(|| format!("replacing {}", target.display()));
    }
    if let Some(aside) = aside {
        // Fails while the old binary still runs (this very upgrade, on Windows); swept later.
        let _ = std::fs::remove_file(aside);
    }
    Ok(())
}

/// Renames `target` to a free `<name>.old` sibling and returns where it went.
fn move_aside(target: &Path) -> Result<PathBuf> {
    let old = replaced_name(target)?;
    let mut aside = old.clone();
    let mut attempt = 0;
    loop {
        // An `.old` that survived the sweep is still running; a fresh name never collides with it.
        if std::fs::symlink_metadata(&aside).is_err() {
            match std::fs::rename(target, &aside) {
                Ok(()) => return Ok(aside),
                Err(error) if attempt >= 3 => {
                    return Err(error).with_context(|| {
                        format!(
                            "moving {} aside; close every running crok and try again",
                            target.display()
                        )
                    });
                }
                Err(_) => {}
            }
        }
        attempt += 1;
        let mut name = old.as_os_str().to_owned();
        name.push(format!(".{}-{attempt}.old", std::process::id()));
        aside = PathBuf::from(name);
        if attempt > 16 {
            bail!("no free name to move {} aside", target.display());
        }
    }
}

/// `<target>.old`, the name a replaced binary is moved aside to.
fn replaced_name(target: &Path) -> Result<PathBuf> {
    let name = target
        .file_name()
        .with_context(|| format!("{} has no name", target.display()))?;
    let mut old = name.to_owned();
    old.push(".old");
    Ok(target.with_file_name(old))
}

/// Removes the binaries earlier upgrades moved aside beside `target` (`<name>.old` and
/// `<name>.old.<pid>-<n>.old`). One that is still running stays until a later sweep. Best effort.
pub fn sweep_replaced_binaries(target: &Path) {
    let (Ok(old), Some(dir)) = (replaced_name(target), target.parent()) else {
        return;
    };
    let _ = std::fs::remove_file(&old);
    let Some(old_name) = old.file_name().and_then(|name| name.to_str()) else {
        return;
    };
    let prefix = format!("{old_name}.");
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };
    for entry in entries.filter_map(|entry| entry.ok()) {
        let name = entry.file_name();
        let Some(name) = name.to_str() else { continue };
        if name.starts_with(&prefix) && name.ends_with(".old") {
            let _ = std::fs::remove_file(entry.path());
        }
    }
}

/// How the hidden staging folder beside the installed bundle is named.
const STAGING_PREFIX: &str = ".crok-upgrade-";
/// In the name of a replaced bundle moved aside: `.<bundle name>.old-<pid>`.
const REPLACED_MARK: &str = ".old-";

/// A copy of the new app, staged in a hidden folder beside the installed bundle so the final
/// exchange is a rename on the same volume. Dropping it removes the folder, and with it the old
/// contents once they have been exchanged for the new.
pub struct StagedApp {
    _folder: tempfile::TempDir,
    pub app: PathBuf,
    pub version: String,
}

/// Mounts the disk image, copies its app beside `bundle`, and checks the copy.
pub fn stage_app(dmg: &Path, bundle: &Path, expected_version: &str) -> Result<StagedApp> {
    let parent = bundle
        .parent()
        .with_context(|| format!("{} has no parent folder", bundle.display()))?;
    sweep_stale_staging(parent);
    let folder = tempfile::Builder::new()
        .prefix(STAGING_PREFIX)
        .tempdir_in(parent)
        .with_context(|| format!("staging in {}", parent.display()))?;
    let mount = MountedImage::attach(dmg)?;
    let source = std::fs::read_dir(&mount.path)
        .with_context(|| format!("reading {}", mount.path.display()))?
        .filter_map(|entry| entry.ok())
        .map(|entry| entry.path())
        .find(|path| path.extension().is_some_and(|ext| ext == "app"))
        .context("the disk image holds no app")?;
    let app = folder.path().join(
        bundle
            .file_name()
            .with_context(|| format!("{} has no name", bundle.display()))?,
    );
    let status = Command::new("/usr/bin/ditto")
        .arg(&source)
        .arg(&app)
        .status()
        .context("running ditto")?;
    if !status.success() {
        bail!("copying {} failed", source.display());
    }
    drop(mount);

    let version = bundle_version(&app)?;
    if version != expected_version {
        bail!("the disk image holds Crok Desktop {version}, not {expected_version}");
    }
    let verify = Command::new("/usr/bin/codesign")
        .args(["--verify", "--deep", "--strict"])
        .arg(&app)
        .output()
        .context("running codesign")?;
    if !verify.status.success() {
        bail!(
            "the downloaded app's signature is damaged: {}",
            String::from_utf8_lossy(&verify.stderr).trim()
        );
    }
    clear_quarantine(&app);
    Ok(StagedApp {
        _folder: folder,
        app,
        version,
    })
}

struct MountedImage {
    path: PathBuf,
    _dir: tempfile::TempDir,
}

impl MountedImage {
    fn attach(dmg: &Path) -> Result<Self> {
        let dir = tempfile::Builder::new()
            .prefix("crok-upgrade-")
            .tempdir()
            .context("creating a mount point")?;
        let path = dir.path().join("image");
        std::fs::create_dir(&path)?;
        let output = Command::new("/usr/bin/hdiutil")
            .args([
                "attach",
                "-nobrowse",
                "-readonly",
                "-noautoopen",
                "-mountpoint",
            ])
            .arg(&path)
            .arg(dmg)
            .output()
            .context("running hdiutil")?;
        if !output.status.success() {
            bail!(
                "opening the disk image failed: {}",
                String::from_utf8_lossy(&output.stderr).trim()
            );
        }
        Ok(Self { path, _dir: dir })
    }
}

impl Drop for MountedImage {
    fn drop(&mut self) {
        for attempt in 0..5 {
            if attempt > 0 {
                std::thread::sleep(Duration::from_secs(1));
            }
            let detached = Command::new("/usr/bin/hdiutil")
                .args(["detach", "-quiet"])
                .arg(&self.path)
                .status()
                .is_ok_and(|status| status.success());
            if detached {
                return;
            }
        }
        let _ = Command::new("/usr/bin/hdiutil")
            .args(["detach", "-force", "-quiet"])
            .arg(&self.path)
            .status();
    }
}

/// `CFBundleShortVersionString` of an app.
pub fn bundle_version(bundle: &Path) -> Result<String> {
    plist_value(bundle, "CFBundleShortVersionString")
        .with_context(|| format!("{} has no version", bundle.display()))
}

/// Workspace test apps carry `GrokDesktopTestBuild`; an upgrade would turn one into the real app.
pub fn is_test_build(bundle: &Path) -> bool {
    plist_value(bundle, "GrokDesktopTestBuild").is_some_and(|value| value == "true")
}

pub(crate) fn plist_value(bundle: &Path, key: &str) -> Option<String> {
    if !cfg!(target_os = "macos") {
        return None;
    }
    let output = Command::new("/usr/libexec/PlistBuddy")
        .arg("-c")
        .arg(format!("Print :{key}"))
        .arg(bundle.join("Contents/Info.plist"))
        .output()
        .ok()?;
    if !output.status.success() {
        return None;
    }
    Some(String::from_utf8_lossy(&output.stdout).trim().to_string())
}

/// Processes running an executable from inside `bundle`, other than this one. On Windows,
/// `bundle` is the install folder, and every program under it counts (the app's own processes and
/// the TUIs it started), since the installer can replace none of their files while they run.
pub fn running_pids(bundle: &Path) -> Vec<u32> {
    #[cfg(windows)]
    {
        windows_processes::running_under(bundle)
    }
    #[cfg(not(windows))]
    {
        running_pids_from_ps(bundle)
    }
}

#[cfg(not(windows))]
fn running_pids_from_ps(bundle: &Path) -> Vec<u32> {
    let Ok(output) = Command::new("/bin/ps")
        .args(["-axo", "pid=,comm="])
        .output()
    else {
        return Vec::new();
    };
    let needle = format!("{}/Contents/MacOS/", bundle.display());
    let me = std::process::id();
    String::from_utf8_lossy(&output.stdout)
        .lines()
        .filter_map(|line| {
            let (pid, command) = line.trim().split_once(char::is_whitespace)?;
            let pid: u32 = pid.parse().ok()?;
            (pid != me && command.trim_start().starts_with(&needle)).then_some(pid)
        })
        .collect()
}

/// Waits until `pid` has exited, for at most `timeout` when one is given. A SIGTERM (Crok
/// Desktop cancelling the install) ends the wait with an error, so the staged copy is dropped
/// and removed on the way out. Once the wait is over, SIGTERM no longer stops this process, so
/// a swap that has begun is not cut in half. On Windows, Ctrl-C and Ctrl-Break (what a console
/// parent can send) cancel the same way.
pub async fn wait_for_exit(pid: u32, timeout: Option<Duration>) -> Result<()> {
    #[cfg(unix)]
    let mut terminate = tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate())
        .context("listening for SIGTERM")?;
    #[cfg(windows)]
    let mut interrupt = tokio::signal::windows::ctrl_c().context("listening for Ctrl-C")?;
    #[cfg(windows)]
    let mut ctrl_break =
        tokio::signal::windows::ctrl_break().context("listening for Ctrl-Break")?;
    let started = Instant::now();
    while process_exists(pid) {
        if let Some(timeout) = timeout
            && started.elapsed() > timeout
        {
            bail!(
                "process {pid} is still running after {} seconds",
                timeout.as_secs()
            );
        }
        #[cfg(unix)]
        tokio::select! {
            _ = terminate.recv() => bail!("the install was cancelled"),
            _ = tokio::time::sleep(Duration::from_millis(200)) => {}
        }
        #[cfg(windows)]
        tokio::select! {
            _ = interrupt.recv() => bail!("the install was cancelled"),
            _ = ctrl_break.recv() => bail!("the install was cancelled"),
            _ = tokio::time::sleep(Duration::from_millis(200)) => {}
        }
        #[cfg(not(any(unix, windows)))]
        tokio::time::sleep(Duration::from_millis(200)).await;
    }
    Ok(())
}

/// Waits until nothing runs from inside `bundle`. False when something still does after `timeout`.
pub async fn wait_for_bundle_to_close(bundle: &Path, timeout: Duration) -> bool {
    let started = Instant::now();
    loop {
        if running_pids(bundle).is_empty() {
            return true;
        }
        if started.elapsed() > timeout {
            return false;
        }
        tokio::time::sleep(Duration::from_millis(250)).await;
    }
}

/// What became of an install that finished after Crok Desktop quit, for its next launch to show.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
pub struct InstallResult {
    pub version: String,
    pub previous: String,
    pub installed: bool,
    pub message: Option<String>,
}

/// `$CROK_HOME/updates/last-install.json`, which Crok Desktop reads and removes when it opens.
pub fn result_path() -> PathBuf {
    xai_dirs::grok_home()
        .join("updates")
        .join("last-install.json")
}

/// Writes the result where the next launch finds it. Best effort.
pub fn record_result(result: &InstallResult) {
    let path = result_path();
    let Some(dir) = path.parent() else { return };
    let _ = std::fs::create_dir_all(dir);
    let Ok(text) = serde_json::to_vec_pretty(result) else {
        return;
    };
    if let Ok(mut file) = tempfile::NamedTempFile::new_in(dir) {
        use std::io::Write;
        if file.write_all(&text).is_ok() {
            let _ = file.persist(&path);
        }
    }
}

/// What an earlier install left beside the app: its staging folder when it was killed outright, and
/// the replaced bundle ([`swap_app`]) when that could not be removed or the install ended first.
fn sweep_stale_staging(parent: &Path) {
    let Ok(entries) = std::fs::read_dir(parent) else {
        return;
    };
    let day = Duration::from_secs(24 * 60 * 60);
    for entry in entries.filter_map(|entry| entry.ok()) {
        let name = entry.file_name();
        let name = name.to_string_lossy();
        let left_over = name.starts_with(STAGING_PREFIX)
            || (name.starts_with('.') && name.contains(REPLACED_MARK));
        let stale = left_over
            && entry
                .metadata()
                .and_then(|meta| meta.modified())
                .ok()
                .and_then(|modified| modified.elapsed().ok())
                .is_some_and(|age| age > day);
        if stale {
            let _ = std::fs::remove_dir_all(entry.path());
        }
    }
}

#[cfg(unix)]
fn process_exists(pid: u32) -> bool {
    // SAFETY: kill with signal 0 only probes for the process; it sends nothing.
    let result = unsafe { libc::kill(pid as libc::pid_t, 0) };
    result == 0 || std::io::Error::last_os_error().raw_os_error() == Some(libc::EPERM)
}

#[cfg(windows)]
fn process_exists(pid: u32) -> bool {
    windows_processes::exists(pid)
}

#[cfg(not(any(unix, windows)))]
fn process_exists(_pid: u32) -> bool {
    false
}

/// Processes on Windows: whether one is still running, and which run a program from a folder.
#[cfg(windows)]
mod windows_processes {
    use std::path::Path;

    use windows::Win32::Foundation::{CloseHandle, HANDLE, WAIT_TIMEOUT};
    use windows::Win32::System::Diagnostics::ToolHelp::{
        CreateToolhelp32Snapshot, PROCESSENTRY32W, Process32FirstW, Process32NextW,
        TH32CS_SNAPPROCESS,
    };
    use windows::Win32::System::Threading::{
        OpenProcess, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_SYNCHRONIZE,
        QueryFullProcessImageNameW, WaitForSingleObject,
    };

    /// Closes the handle when dropped.
    struct Owned(HANDLE);

    impl Drop for Owned {
        fn drop(&mut self) {
            // SAFETY: the handle was opened by this module and is closed once.
            let _ = unsafe { CloseHandle(self.0) };
        }
    }

    pub fn exists(pid: u32) -> bool {
        // SAFETY: OpenProcess returns Err when there is no such process (or no right to see it);
        // SYNCHRONIZE is the least right WaitForSingleObject needs.
        let Ok(handle) = (unsafe { OpenProcess(PROCESS_SYNCHRONIZE, false, pid) }) else {
            return false;
        };
        let handle = Owned(handle);
        // SAFETY: a valid handle; a zero timeout polls without blocking.
        unsafe { WaitForSingleObject(handle.0, 0) == WAIT_TIMEOUT }
    }

    /// The full path of the program `pid` runs, when this process may read it.
    fn image_path(pid: u32) -> Option<std::path::PathBuf> {
        // SAFETY: as in `exists`; the limited right is enough to read the image name.
        let handle =
            Owned(unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) }.ok()?);
        let mut buffer = vec![0u16; 32 * 1024];
        let mut length = buffer.len() as u32;
        // SAFETY: `buffer` holds `length` UTF-16 units and outlives the call.
        unsafe {
            QueryFullProcessImageNameW(
                handle.0,
                PROCESS_NAME_WIN32,
                windows::core::PWSTR(buffer.as_mut_ptr()),
                &mut length,
            )
        }
        .ok()?;
        use std::os::windows::ffi::OsStringExt;
        Some(std::ffi::OsString::from_wide(buffer.get(..length as usize)?).into())
    }

    /// Every process other than this one whose program is inside `dir`.
    pub fn running_under(dir: &Path) -> Vec<u32> {
        let me = std::process::id();
        // SAFETY: a snapshot of the process list, closed when `snapshot` drops.
        let Ok(snapshot) = (unsafe { CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) }) else {
            return Vec::new();
        };
        let snapshot = Owned(snapshot);
        let mut entry = PROCESSENTRY32W {
            dwSize: std::mem::size_of::<PROCESSENTRY32W>() as u32,
            ..Default::default()
        };
        let mut pids = Vec::new();
        // SAFETY: `entry` is a PROCESSENTRY32W with its size set, as the API requires.
        let mut more = unsafe { Process32FirstW(snapshot.0, &mut entry) }.is_ok();
        while more {
            pids.push(entry.th32ProcessID);
            // SAFETY: as above.
            more = unsafe { Process32NextW(snapshot.0, &mut entry) }.is_ok();
        }
        pids.into_iter()
            .filter(|pid| *pid != me && *pid != 0)
            .filter(|pid| image_path(*pid).is_some_and(|path| super::is_inside(&path, dir)))
            .collect()
    }
}

/// Whether `path` is inside `dir`, comparing components without case as Windows does.
#[cfg_attr(not(windows), allow(dead_code))]
pub(crate) fn is_inside(path: &Path, dir: &Path) -> bool {
    let fold = |path: &Path| -> Vec<String> {
        path.components()
            .map(|part| part.as_os_str().to_string_lossy().to_lowercase())
            .collect()
    };
    let (path, dir) = (fold(path), fold(dir));
    path.len() > dir.len() && path.starts_with(&dir)
}

/// How the new version was put in place.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Installed {
    /// Into the installed bundle: the folder stayed and only its `Contents` changed.
    InPlace,
    /// macOS refused changes inside the bundle, so the whole bundle was replaced at its path.
    Replaced,
}

/// Puts the staged app into the installed bundle. The bundle's `Contents` and the staged app's are
/// exchanged in one atomic rename, so the bundle folder keeps its identity and what macOS attached
/// to it, and the old contents end up in the staging folder, which goes when `staged` is dropped.
/// The old version is not kept as a second app, which LaunchServices would know as another Crok
/// Desktop. On failure the installed bundle is as it was.
pub fn update_bundle(staged: &StagedApp, bundle: &Path) -> Result<Installed> {
    let how = match exchange(&bundle.join("Contents"), &staged.app.join("Contents")) {
        Ok(()) => Installed::InPlace,
        // App Management can refuse changes inside an app bundle and still allow replacing the
        // bundle as a whole; the permissions follow the signature either way.
        Err(error) if error.kind() == std::io::ErrorKind::PermissionDenied => {
            let old = swap_app(staged, bundle)?;
            let _ = std::fs::remove_dir_all(old);
            Installed::Replaced
        }
        Err(error) => return Err(error).with_context(|| format!("updating {}", bundle.display())),
    };
    // A copy dragged in from a downloaded disk image keeps the quarantine flag on its folder,
    // which would make macOS assess the new code as a fresh download.
    clear_quarantine(bundle);
    // Finder and the Dock refresh an app's icon and version from its modification time, and
    // LaunchServices rereads the bundle's Info.plist when told that it changed.
    let _ = Command::new("/usr/bin/touch").arg(bundle).status();
    register(bundle);
    Ok(how)
}

/// Swaps what two paths on one volume name: atomically where the volume can (`renamex_np` with
/// `RENAME_SWAP`, which APFS does), otherwise with three renames that are undone on failure.
fn exchange(a: &Path, b: &Path) -> std::io::Result<()> {
    #[cfg(target_os = "macos")]
    {
        use std::os::unix::ffi::OsStrExt;
        let from = std::ffi::CString::new(a.as_os_str().as_bytes())?;
        let to = std::ffi::CString::new(b.as_os_str().as_bytes())?;
        // SAFETY: both are NUL-terminated paths that outlive the call.
        if unsafe { libc::renamex_np(from.as_ptr(), to.as_ptr(), libc::RENAME_SWAP) } == 0 {
            return Ok(());
        }
        let error = std::io::Error::last_os_error();
        if !matches!(error.raw_os_error(), Some(libc::ENOTSUP | libc::EINVAL)) {
            return Err(error);
        }
    }
    let aside = b.with_file_name(format!(".exchange-{}", std::process::id()));
    std::fs::rename(a, &aside)?;
    if let Err(error) = std::fs::rename(b, a) {
        let _ = std::fs::rename(&aside, a);
        return Err(error);
    }
    if let Err(error) = std::fs::rename(&aside, b) {
        let _ = std::fs::rename(a, b);
        let _ = std::fs::rename(&aside, a);
        return Err(error);
    }
    Ok(())
}

/// Moves the installed bundle aside and the staged app into its place. Returns where the old
/// bundle went; on failure the old bundle is back where it was.
fn swap_app(staged: &StagedApp, bundle: &Path) -> Result<PathBuf> {
    let parent = bundle
        .parent()
        .with_context(|| format!("{} has no parent folder", bundle.display()))?;
    let name = bundle
        .file_name()
        .and_then(|name| name.to_str())
        .with_context(|| format!("{} has no name", bundle.display()))?;
    let old = parent.join(format!(".{name}{REPLACED_MARK}{}", std::process::id()));
    std::fs::rename(bundle, &old).with_context(|| format!("moving {} aside", bundle.display()))?;
    if let Err(error) = std::fs::rename(&staged.app, bundle) {
        let _ = std::fs::rename(&old, bundle);
        return Err(error).with_context(|| format!("moving the new app to {}", bundle.display()));
    }
    Ok(old)
}

/// Tells LaunchServices that the app changed. Best effort.
fn register(bundle: &Path) {
    const LSREGISTER: &str = "/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister";
    if cfg!(target_os = "macos") && bundle.join("Contents/Info.plist").is_file() {
        let _ = Command::new(LSREGISTER).arg("-f").arg(bundle).output();
    }
}

/// Opens the app, as a fresh process: `open` on macOS; on Windows `Crok Desktop.exe` in the
/// install folder, detached from this process.
pub fn relaunch(bundle: &Path) -> Result<()> {
    if cfg!(windows) {
        return launch_detached(&bundle.join(crate::assets::WINDOWS_APP_EXECUTABLE), bundle);
    }
    let status = Command::new("/usr/bin/open")
        .arg(bundle)
        .status()
        .context("running open")?;
    if !status.success() {
        bail!("opening {} failed", bundle.display());
    }
    Ok(())
}

/// Starts `program` in `cwd` with no console and outside this process's job, so it outlives the
/// upgrade. The variables Crok Desktop sets to run its bundled Electron as Node are not passed on.
#[cfg(windows)]
fn launch_detached(program: &Path, cwd: &Path) -> Result<()> {
    use std::os::windows::process::CommandExt;
    const DETACHED_PROCESS: u32 = 0x0000_0008;
    const CREATE_NEW_PROCESS_GROUP: u32 = 0x0000_0200;
    const CREATE_BREAKAWAY_FROM_JOB: u32 = 0x0100_0000;
    let spawn = |flags: u32| {
        let mut command = Command::new(program);
        command
            .current_dir(cwd)
            .env_remove("ELECTRON_RUN_AS_NODE")
            .env_remove("ELECTRON_NO_ATTACH_CONSOLE")
            .stdin(std::process::Stdio::null())
            .stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::null())
            .creation_flags(flags);
        #[allow(
            clippy::disallowed_methods,
            reason = "the relaunched app is meant to outlive this process"
        )]
        command.spawn().map(drop)
    };
    match spawn(DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP | CREATE_BREAKAWAY_FROM_JOB) {
        Ok(()) => Ok(()),
        // The job this process runs in does not allow breaking away (ERROR_ACCESS_DENIED).
        Err(error) if error.raw_os_error() == Some(5) => {
            spawn(DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP)
                .with_context(|| format!("starting {}", program.display()))
        }
        Err(error) => Err(error).with_context(|| format!("starting {}", program.display())),
    }
}

#[cfg(not(windows))]
fn launch_detached(program: &Path, _cwd: &Path) -> Result<()> {
    bail!("{} can only be started on Windows", program.display())
}

/// The flags electron-builder's NSIS installer takes for a silent update into `dir`. NSIS reads
/// `/D=` only as the last argument and unquoted, to the end of the command line, so it is kept
/// apart from the rest and passed as it is.
pub const WINDOWS_INSTALLER_FLAGS: [&str; 2] = ["/S", "--updated"];

/// `/D=<dir>`, the install folder argument of an NSIS installer.
pub fn windows_installer_folder_arg(dir: &Path) -> String {
    format!("/D={}", dir.display())
}

/// The command line the installer runs with: `"<setup.exe>" /S --updated /D=<dir>`, as Windows
/// builds it (the program quoted, `/D=` last and unquoted even with spaces in it).
pub fn windows_installer_command_line(installer: &Path, dir: &Path) -> String {
    let mut line = format!("\"{}\"", installer.display());
    for flag in WINDOWS_INSTALLER_FLAGS {
        line.push(' ');
        line.push_str(flag);
    }
    line.push(' ');
    line.push_str(&windows_installer_folder_arg(dir));
    line
}

/// The TUI Crok Desktop for Windows carries, inside its install folder.
pub fn windows_app_harness(dir: &Path) -> PathBuf {
    dir.join("resources").join("crok").join("crok.exe")
}

/// Runs the Crok Desktop installer silently into `dir` and waits for it. The TUI inside `dir` may
/// be what runs this upgrade, and a running program cannot be overwritten, so it is moved aside
/// first (and put back if the install fails); what is left of it is removed by a later upgrade.
pub fn run_windows_installer(installer: &Path, dir: &Path) -> Result<()> {
    let harness = windows_app_harness(dir);
    sweep_replaced_binaries(&harness);
    let aside = if harness.is_file() {
        Some(move_aside(&harness)?)
    } else {
        None
    };
    let result = run_installer_process(installer, dir).and_then(|()| {
        let app = dir.join(crate::assets::WINDOWS_APP_EXECUTABLE);
        if !app.is_file() {
            bail!(
                "the installer left no {} in {}",
                app.display(),
                dir.display()
            );
        }
        Ok(())
    });
    match (&result, aside) {
        (Ok(()), Some(aside)) => {
            // Fails while the old TUI still runs (this upgrade); swept by a later one.
            let _ = std::fs::remove_file(aside);
        }
        (Err(_), Some(aside)) if std::fs::symlink_metadata(&harness).is_err() => {
            let _ = std::fs::rename(aside, &harness);
        }
        _ => {}
    }
    result
}

/// Runs `installer` with [`WINDOWS_INSTALLER_FLAGS`] and the install folder, and waits for it.
fn run_installer_process(installer: &Path, dir: &Path) -> Result<()> {
    // Windows runs any program file; elsewhere (the tests' stand-in installer) it must be executable.
    #[cfg(unix)]
    if installer.is_file() {
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(installer, std::fs::Permissions::from_mode(0o755));
    }
    let mut command = Command::new(installer);
    command
        .args(WINDOWS_INSTALLER_FLAGS)
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.raw_arg(windows_installer_folder_arg(dir));
    }
    #[cfg(not(windows))]
    command.arg(windows_installer_folder_arg(dir));
    let status = command
        .status()
        .with_context(|| format!("running {}", installer.display()))?;
    if !status.success() {
        bail!(
            "the Crok Desktop installer for {} failed ({status})",
            dir.display()
        );
    }
    Ok(())
}

/// A download made by crok carries no quarantine, but a copy made by hand might; the flag
/// would make macOS judge the new app as a fresh download. Best effort.
pub fn clear_quarantine(path: &Path) {
    if cfg!(target_os = "macos") {
        let _ = Command::new("/usr/bin/xattr")
            .args(["-d", "-r", "-s", "com.apple.quarantine"])
            .arg(path)
            .output();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::fake_crok::{self, Behaviour};

    /// `name` as an executable is named here (`crok.exe` on Windows).
    fn exe(name: &str) -> String {
        format!("{name}{}", std::env::consts::EXE_SUFFIX)
    }

    /// What `<path> --version` prints.
    fn version_of(path: &Path) -> String {
        let output = Command::new(path)
            .arg("--version")
            .output()
            .unwrap_or_else(|error| panic!("running {}: {error}", path.display()));
        assert!(output.status.success(), "{} failed", path.display());
        String::from_utf8_lossy(&output.stdout).trim().to_string()
    }

    /// Sets a file's or folder's modification time (Windows opens a folder only with backup semantics).
    fn set_modified(path: &Path, time: std::time::SystemTime) {
        filetime::set_file_mtime(path, filetime::FileTime::from_system_time(time)).unwrap();
    }

    #[test]
    fn binary_install_extracts_crok_and_replaces_the_target() {
        let dir = tempfile::tempdir().unwrap();
        let target = dir.path().join(exe("crok"));
        std::fs::write(&target, b"old").unwrap();
        let archive = dir.path().join("crok.tar.gz");
        {
            let file = std::fs::File::create(&archive).unwrap();
            let encoder = flate2::write::GzEncoder::new(file, flate2::Compression::fast());
            let mut builder = tar::Builder::new(encoder);
            let script = fake_crok::crok("9.9.9");
            let mut header = tar::Header::new_gnu();
            header.set_size(script.len() as u64);
            header.set_mode(0o755);
            header.set_cksum();
            builder
                .append_data(&mut header, "crok", &script[..])
                .unwrap();
            builder.into_inner().unwrap().finish().unwrap();
        }
        stage_binary(&archive, &target)
            .unwrap()
            .install(&target)
            .unwrap();
        assert_eq!(version_of(&target), "crok 9.9.9");
        assert!(
            std::fs::read_dir(dir.path())
                .unwrap()
                .filter_map(|entry| entry.ok())
                .all(|entry| !entry
                    .file_name()
                    .to_string_lossy()
                    .starts_with(".crok-upgrade-"))
        );
    }

    #[test]
    fn binary_install_refuses_an_archive_without_crok() {
        let dir = tempfile::tempdir().unwrap();
        let archive = dir.path().join("other.tar.gz");
        {
            let file = std::fs::File::create(&archive).unwrap();
            let encoder = flate2::write::GzEncoder::new(file, flate2::Compression::fast());
            let mut builder = tar::Builder::new(encoder);
            let mut header = tar::Header::new_gnu();
            header.set_size(1);
            header.set_mode(0o644);
            header.set_cksum();
            builder
                .append_data(&mut header, "README", &b"x"[..])
                .unwrap();
            builder.into_inner().unwrap().finish().unwrap();
        }
        let target = dir.path().join("crok");
        std::fs::write(&target, b"old").unwrap();
        assert!(stage_binary(&archive, &target).is_err());
        assert_eq!(std::fs::read(&target).unwrap(), b"old");
    }

    /// An installed bundle with one marker file, and a staged app beside it with another.
    fn bundle_and_staged(dir: &Path) -> (PathBuf, StagedApp) {
        let bundle = dir.join("Crok Desktop.app");
        std::fs::create_dir_all(bundle.join("Contents/MacOS")).unwrap();
        std::fs::write(bundle.join("Contents/MacOS/GrokDesktop"), b"old").unwrap();
        let folder = tempfile::Builder::new()
            .prefix(".crok-upgrade-")
            .tempdir_in(dir)
            .unwrap();
        let app = folder.path().join("Crok Desktop.app");
        std::fs::create_dir_all(app.join("Contents/MacOS")).unwrap();
        std::fs::write(app.join("Contents/MacOS/GrokDesktop"), b"new").unwrap();
        let staged = StagedApp {
            _folder: folder,
            app,
            version: "9.9.9".to_string(),
        };
        (bundle, staged)
    }

    #[cfg(unix)]
    #[test]
    fn an_update_goes_into_the_installed_bundle_and_leaves_no_old_copy() {
        use std::os::unix::fs::MetadataExt;
        let dir = tempfile::tempdir().unwrap();
        let (bundle, staged) = bundle_and_staged(dir.path());
        let inode = std::fs::metadata(&bundle).unwrap().ino();
        if cfg!(target_os = "macos") {
            let status = Command::new("/usr/bin/xattr")
                .args(["-w", "dev.chenli.crok.unit-test", "kept"])
                .arg(&bundle)
                .status()
                .unwrap();
            assert!(status.success());
        }

        assert_eq!(update_bundle(&staged, &bundle).unwrap(), Installed::InPlace);
        assert_eq!(
            std::fs::read(bundle.join("Contents/MacOS/GrokDesktop")).unwrap(),
            b"new"
        );
        assert_eq!(std::fs::metadata(&bundle).unwrap().ino(), inode);
        if cfg!(target_os = "macos") {
            let output = Command::new("/usr/bin/xattr")
                .args(["-p", "dev.chenli.crok.unit-test"])
                .arg(&bundle)
                .output()
                .unwrap();
            assert_eq!(String::from_utf8_lossy(&output.stdout).trim(), "kept");
        }
        // The old contents wait in the staging folder until it is dropped.
        assert_eq!(
            std::fs::read(staged.app.join("Contents/MacOS/GrokDesktop")).unwrap(),
            b"old"
        );
        drop(staged);
        let left: Vec<_> = std::fs::read_dir(dir.path())
            .unwrap()
            .map(|entry| entry.unwrap().file_name())
            .collect();
        assert_eq!(left, vec![std::ffi::OsString::from("Crok Desktop.app")]);
    }

    #[test]
    fn a_failed_update_leaves_the_installed_bundle_as_it_was() {
        let dir = tempfile::tempdir().unwrap();
        let (bundle, staged) = bundle_and_staged(dir.path());
        std::fs::remove_dir_all(staged.app.join("Contents")).unwrap();
        assert!(update_bundle(&staged, &bundle).is_err());
        assert_eq!(
            std::fs::read(bundle.join("Contents/MacOS/GrokDesktop")).unwrap(),
            b"old"
        );
    }

    #[test]
    fn exchange_swaps_two_folders() {
        let dir = tempfile::tempdir().unwrap();
        let a = dir.path().join("a");
        let b = dir.path().join("b");
        for (path, marker) in [(&a, "from a"), (&b, "from b")] {
            std::fs::create_dir(path).unwrap();
            std::fs::write(path.join("marker"), marker).unwrap();
        }
        exchange(&a, &b).unwrap();
        assert_eq!(std::fs::read_to_string(a.join("marker")).unwrap(), "from b");
        assert_eq!(std::fs::read_to_string(b.join("marker")).unwrap(), "from a");
    }

    #[tokio::test]
    async fn this_process_exists_and_a_dead_pid_does_not() {
        assert!(process_exists(std::process::id()));
        wait_for_exit(u32::MAX - 7, Some(Duration::from_secs(1)))
            .await
            .unwrap();
        wait_for_exit(u32::MAX - 7, None).await.unwrap();
    }

    #[tokio::test]
    async fn the_wait_ends_when_the_process_quits() {
        let dir = tempfile::tempdir().unwrap();
        let sleeper = dir.path().join(exe("sleeper"));
        fake_crok::write_executable(
            &sleeper,
            &Behaviour {
                sleep_ms: 1000,
                ..Behaviour::default()
            }
            .bytes(),
        );
        #[allow(clippy::disallowed_methods)] // a one-second sleep, reaped below
        let mut child = std::process::Command::new(&sleeper).spawn().unwrap();
        let pid = child.id();
        let reaper = std::thread::spawn(move || child.wait());
        let started = Instant::now();
        wait_for_exit(pid, None).await.unwrap();
        assert!(started.elapsed() >= Duration::from_millis(500));
        reaper.join().unwrap().unwrap();
        let error = wait_for_exit(std::process::id(), Some(Duration::from_millis(300)))
            .await
            .unwrap_err();
        assert!(error.to_string().contains("still running"), "{error}");
    }

    #[tokio::test]
    async fn a_bundle_with_nothing_running_from_it_is_closed() {
        let dir = tempfile::tempdir().unwrap();
        assert!(
            wait_for_bundle_to_close(
                &dir.path().join("Crok Desktop.app"),
                Duration::from_millis(10)
            )
            .await
        );
    }

    #[test]
    fn old_staging_folders_are_swept_and_fresh_ones_kept() {
        let dir = tempfile::tempdir().unwrap();
        let old = dir.path().join(".crok-upgrade-old");
        let fresh = dir.path().join(".crok-upgrade-fresh");
        let other = dir.path().join("Crok Desktop.app");
        // The bundle an earlier install replaced and could not remove, and one being replaced now.
        let replaced = dir.path().join(".Crok Desktop.app.old-4242");
        let replacing = dir.path().join(".Crok Desktop.app.old-4343");
        // Not ours: no leading dot.
        let kept_copy = dir.path().join("Notes.app.old-1");
        for path in [&old, &fresh, &other, &replaced, &replacing, &kept_copy] {
            std::fs::create_dir(path).unwrap();
        }
        let two_days_ago = std::time::SystemTime::now() - Duration::from_secs(2 * 24 * 60 * 60);
        for path in [&old, &other, &replaced, &kept_copy] {
            set_modified(path, two_days_ago);
        }
        sweep_stale_staging(dir.path());
        assert!(!old.exists());
        assert!(fresh.exists());
        assert!(other.exists());
        assert!(!replaced.exists(), "a replaced bundle left behind goes");
        assert!(replacing.exists());
        assert!(kept_copy.exists());
    }

    /// A gzipped tarball at `path` holding `files` (name, contents, mode) and the folders in `folders`.
    fn tarball(path: &Path, folders: &[&str], files: &[(&str, &[u8], u32)]) {
        let file = std::fs::File::create(path).unwrap();
        let encoder = flate2::write::GzEncoder::new(file, flate2::Compression::fast());
        let mut builder = tar::Builder::new(encoder);
        for folder in folders {
            let mut header = tar::Header::new_gnu();
            header.set_entry_type(tar::EntryType::Directory);
            header.set_size(0);
            header.set_mode(0o755);
            header.set_cksum();
            builder
                .append_data(&mut header, folder, std::io::empty())
                .unwrap();
        }
        for (name, contents, mode) in files {
            let mut header = tar::Header::new_gnu();
            header.set_size(contents.len() as u64);
            header.set_mode(*mode);
            header.set_cksum();
            builder.append_data(&mut header, name, *contents).unwrap();
        }
        builder.into_inner().unwrap().finish().unwrap();
    }

    fn staging_left_in(dir: &Path) -> Vec<String> {
        std::fs::read_dir(dir)
            .unwrap()
            .filter_map(|entry| entry.ok())
            .map(|entry| entry.file_name().to_string_lossy().into_owned())
            .filter(|name| name.starts_with(".crok-upgrade-"))
            .collect()
    }

    /// Release tarballs put `crok` in a versioned folder; a folder that happens to be called `crok` is not it.
    #[test]
    fn the_crok_file_is_found_inside_folders() {
        let dir = tempfile::tempdir().unwrap();
        let archive = dir.path().join("release.tar.gz");
        tarball(
            &archive,
            &["crok", "crok-9.9.9-x86_64-unknown-linux-gnu"],
            &[
                (
                    "crok-9.9.9-x86_64-unknown-linux-gnu/README.md",
                    b"read me",
                    0o644,
                ),
                (
                    "crok-9.9.9-x86_64-unknown-linux-gnu/crok",
                    &fake_crok::crok("9.9.9"),
                    0o644,
                ),
            ],
        );
        let target = dir.path().join(exe("crok-installed"));
        std::fs::write(&target, b"old").unwrap();
        let staged = stage_binary(&archive, &target).unwrap();
        // Staged beside the target, so the install is a rename on one volume, and executable whatever the
        // archive said.
        assert_eq!(staged.path().parent(), target.parent());
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = std::fs::metadata(staged.path())
                .unwrap()
                .permissions()
                .mode();
            assert_eq!(mode & 0o777, 0o755);
        }
        assert_eq!(
            std::fs::read(&target).unwrap(),
            b"old",
            "nothing replaced yet"
        );
        staged.install(&target).unwrap();
        assert_eq!(version_of(&target), "crok 9.9.9");
        assert!(staging_left_in(dir.path()).is_empty());
    }

    /// A download that does not run here (another architecture, a broken build) is refused before anything is
    /// replaced, with what it printed, and its staged copy is removed.
    #[test]
    fn a_crok_that_does_not_run_is_refused_and_removed() {
        let dir = tempfile::tempdir().unwrap();
        let archive = dir.path().join("broken.tar.gz");
        tarball(
            &archive,
            &[],
            &[(
                "crok",
                &Behaviour::failing("exec format error", 3).bytes(),
                0o755,
            )],
        );
        let target = dir.path().join(exe("crok"));
        std::fs::write(&target, b"old").unwrap();
        let error = stage_binary(&archive, &target).err().expect("refused");
        let text = format!("{error:#}");
        assert!(text.contains("does not run on this machine"), "{text}");
        assert!(text.contains("exec format error"), "{text}");
        assert_eq!(std::fs::read(&target).unwrap(), b"old");
        assert!(staging_left_in(dir.path()).is_empty());
    }

    /// The probe runs `crok --version` with the auto-updater off, so the new binary does not update itself.
    #[test]
    fn the_probe_asks_for_the_version_with_the_updater_off() {
        let dir = tempfile::tempdir().unwrap();
        let archive = dir.path().join("strict.tar.gz");
        let script = Behaviour {
            require_arg: Some("--version".into()),
            require_env: Some(("CROK_DISABLE_AUTOUPDATER".into(), "1".into())),
            ..Behaviour::version("9.9.9")
        }
        .bytes();
        tarball(&archive, &[], &[("crok", &script, 0o755)]);
        let target = dir.path().join(exe("crok"));
        std::fs::write(&target, b"old").unwrap();
        stage_binary(&archive, &target).unwrap();
    }

    #[test]
    fn a_staged_binary_that_is_not_installed_is_removed() {
        let dir = tempfile::tempdir().unwrap();
        let archive = dir.path().join("release.tar.gz");
        tarball(&archive, &[], &[("crok", &fake_crok::crok("9.9.9"), 0o755)]);
        let target = dir.path().join(exe("crok"));
        let staged = stage_binary(&archive, &target).unwrap();
        let path = staged.path().to_path_buf();
        assert!(path.exists());
        drop(staged);
        assert!(!path.exists());
        assert!(!target.exists());
    }

    #[test]
    fn unreadable_archives_are_errors() {
        let dir = tempfile::tempdir().unwrap();
        let target = dir.path().join("crok");
        let error = stage_binary(&dir.path().join("missing.tar.gz"), &target)
            .err()
            .expect("missing");
        assert!(error.to_string().contains("opening"), "{error}");
        let garbage = dir.path().join("garbage.tar.gz");
        std::fs::write(&garbage, b"this is not gzip").unwrap();
        let error = stage_binary(&garbage, &target).err().expect("garbage");
        assert!(
            format!("{error:#}").contains("reading the archive"),
            "{error:#}"
        );
        let error = stage_binary(&garbage, Path::new("/"))
            .err()
            .expect("no parent");
        assert!(error.to_string().contains("no parent folder"), "{error}");
    }

    #[test]
    fn install_results_round_trip_as_the_app_reads_them() {
        let result = InstallResult {
            version: "9.9.9".into(),
            previous: "1.0.0".into(),
            installed: false,
            message: Some("Crok Desktop is running".into()),
        };
        let json = serde_json::to_value(&result).unwrap();
        assert_eq!(
            json,
            serde_json::json!({
                "version": "9.9.9",
                "previous": "1.0.0",
                "installed": false,
                "message": "Crok Desktop is running",
            })
        );
        assert_eq!(
            serde_json::from_value::<InstallResult>(json).unwrap(),
            result
        );
    }

    /// The fallback when macOS refuses changes inside the bundle: the whole bundle is moved aside and the new one
    /// put in its place; the old one is named so a later install sweeps it if it is left behind.
    #[test]
    fn swapping_the_whole_bundle_moves_the_old_one_aside() {
        let dir = tempfile::tempdir().unwrap();
        let (bundle, staged) = bundle_and_staged(dir.path());
        let old = swap_app(&staged, &bundle).unwrap();
        assert_eq!(
            std::fs::read(bundle.join("Contents/MacOS/GrokDesktop")).unwrap(),
            b"new"
        );
        assert_eq!(
            std::fs::read(old.join("Contents/MacOS/GrokDesktop")).unwrap(),
            b"old"
        );
        let name = old.file_name().unwrap().to_string_lossy().into_owned();
        assert!(name.starts_with(".Crok Desktop.app.old-"), "{name}");
    }

    #[test]
    fn a_failed_swap_puts_the_old_bundle_back() {
        let dir = tempfile::tempdir().unwrap();
        let (bundle, staged) = bundle_and_staged(dir.path());
        std::fs::remove_dir_all(&staged.app).unwrap();
        assert!(swap_app(&staged, &bundle).is_err());
        assert_eq!(
            std::fs::read(bundle.join("Contents/MacOS/GrokDesktop")).unwrap(),
            b"old"
        );
    }

    #[test]
    fn a_failed_exchange_leaves_both_sides_as_they_were() {
        let dir = tempfile::tempdir().unwrap();
        let a = dir.path().join("a");
        std::fs::create_dir(&a).unwrap();
        std::fs::write(a.join("marker"), "from a").unwrap();
        assert!(exchange(&a, &dir.path().join("missing")).is_err());
        assert_eq!(std::fs::read_to_string(a.join("marker")).unwrap(), "from a");
        assert_eq!(std::fs::read_dir(dir.path()).unwrap().count(), 1);
    }

    #[test]
    fn sweeping_a_folder_that_is_not_there_does_nothing() {
        let dir = tempfile::tempdir().unwrap();
        sweep_stale_staging(&dir.path().join("missing"));
    }

    /// Without macOS's tools, a bundle has no readable version, is not a test build, and nothing runs from it.
    #[cfg(not(target_os = "macos"))]
    #[test]
    fn bundle_queries_without_macos_tools() {
        let dir = tempfile::tempdir().unwrap();
        let (bundle, _staged) = bundle_and_staged(dir.path());
        assert!(!is_test_build(&bundle));
        let error = bundle_version(&bundle).unwrap_err();
        assert!(error.to_string().contains("has no version"), "{error}");
        assert!(running_pids(&bundle).is_empty());
        clear_quarantine(&bundle);
    }

    /// A zip at `path` holding `files` (name, contents).
    fn zip_file(path: &Path, files: &[(&str, &[u8])]) {
        use std::io::Write;
        let mut zip = zip::ZipWriter::new(std::fs::File::create(path).unwrap());
        let options = zip::write::SimpleFileOptions::default()
            .compression_method(zip::CompressionMethod::Deflated);
        for (name, contents) in files {
            zip.start_file(*name, options).unwrap();
            zip.write_all(contents).unwrap();
        }
        zip.finish().unwrap();
    }

    /// The Windows release zip holds `crok.exe` at its root; it is found, extracted beside the target, run once
    /// and put in place, whatever the file is called inside (any case).
    #[test]
    fn the_windows_zip_is_extracted_and_installed() {
        for name in ["crok.exe", "CROK.EXE", "crok-1.2.3/crok.exe", "crok"] {
            let dir = tempfile::tempdir().unwrap();
            let archive = dir.path().join("crok-9.9.9-x86_64-pc-windows-msvc.zip");
            zip_file(
                &archive,
                &[("README.md", b"read me"), (name, &fake_crok::crok("9.9.9"))],
            );
            assert!(is_zip(&archive).unwrap());
            let target = dir.path().join(exe("crok"));
            std::fs::write(&target, b"old").unwrap();
            let staged = stage_binary(&archive, &target).unwrap();
            assert_eq!(staged.path().parent(), target.parent(), "{name}");
            let staged_name = staged
                .path()
                .file_name()
                .unwrap()
                .to_string_lossy()
                .into_owned();
            assert!(staged_name.starts_with(".crok-upgrade-"), "{staged_name}");
            assert!(
                staged_name.ends_with(std::env::consts::EXE_SUFFIX),
                "{staged_name}"
            );
            staged.install(&target).unwrap();
            assert_eq!(version_of(&target), "crok 9.9.9", "{name}");
            assert!(staging_left_in(dir.path()).is_empty(), "{name}");
        }
    }

    /// A zip without crok, with only a folder of that name, or whose crok would land outside the folder, installs
    /// nothing; a damaged zip is an error.
    #[test]
    fn a_zip_without_a_usable_crok_installs_nothing() {
        let dir = tempfile::tempdir().unwrap();
        let target = dir.path().join(exe("crok"));
        std::fs::write(&target, b"old").unwrap();
        for files in [
            &[("README.md", &b"no binary"[..])][..],
            &[("crok.exe/", &b""[..])][..],
            &[("../crok.exe", &b"escapes"[..])][..],
        ] {
            let archive = dir.path().join("release.zip");
            zip_file(&archive, files);
            let error = stage_binary(&archive, &target).err().expect("refused");
            assert!(
                error.to_string().contains("holds no crok executable"),
                "{files:?}: {error:#}"
            );
            assert_eq!(std::fs::read(&target).unwrap(), b"old");
        }
        let broken = dir.path().join("broken.zip");
        std::fs::write(&broken, b"PK\x03\x04 and then nothing a zip needs").unwrap();
        let error = stage_binary(&broken, &target).err().expect("damaged");
        assert!(
            format!("{error:#}").contains("reading the archive"),
            "{error:#}"
        );
        assert!(staging_left_in(dir.path()).is_empty());
        assert!(!is_zip(&dir.path().join(exe("crok"))).unwrap());
    }

    /// What Windows does with a running crok.exe: it is moved aside to `crok.exe.old`, the new one takes its name,
    /// and the old one goes when nothing runs it. Here nothing does, so nothing is left.
    #[test]
    fn moving_aside_replaces_the_target_and_removes_the_old_one() {
        let dir = tempfile::tempdir().unwrap();
        let target = dir.path().join("crok.exe");
        std::fs::write(&target, b"old").unwrap();
        let new = dir.path().join(".crok-upgrade-new.exe");
        std::fs::write(&new, b"new").unwrap();
        replace_by_moving_aside(tempfile::TempPath::try_from_path(&new).unwrap(), &target).unwrap();
        assert_eq!(std::fs::read(&target).unwrap(), b"new");
        let left: Vec<_> = std::fs::read_dir(dir.path())
            .unwrap()
            .map(|entry| entry.unwrap().file_name().to_string_lossy().into_owned())
            .collect();
        assert_eq!(left, ["crok.exe"]);

        // A first install, with nothing at the target yet.
        let fresh = dir.path().join("fresh.exe");
        let new = dir.path().join(".crok-upgrade-fresh.exe");
        std::fs::write(&new, b"first").unwrap();
        replace_by_moving_aside(tempfile::TempPath::try_from_path(&new).unwrap(), &fresh).unwrap();
        assert_eq!(std::fs::read(&fresh).unwrap(), b"first");
    }

    /// An `.old` left by an earlier upgrade that cannot be removed (on Windows: its crok still runs; here: a
    /// folder, which `remove_file` cannot remove) is not reused: the target goes to a fresh `.old` name instead.
    #[test]
    fn a_stuck_old_copy_is_not_reused() {
        let dir = tempfile::tempdir().unwrap();
        let target = dir.path().join("crok.exe");
        std::fs::write(&target, b"old").unwrap();
        let stuck = dir.path().join("crok.exe.old");
        std::fs::create_dir(&stuck).unwrap();
        std::fs::write(stuck.join("still running"), b"").unwrap();
        let aside = move_aside(&target).unwrap();
        let name = aside.file_name().unwrap().to_string_lossy().into_owned();
        assert!(
            name.starts_with(&format!("crok.exe.old.{}-", std::process::id()))
                && name.ends_with(".old"),
            "{name}"
        );
        assert_eq!(std::fs::read(&aside).unwrap(), b"old");
        assert!(!target.exists());
        assert!(stuck.is_dir());
        // The sweep removes the copy it can and leaves the stuck one.
        sweep_replaced_binaries(&target);
        assert!(!aside.exists());
        assert!(stuck.is_dir());
    }

    /// When the new binary cannot be put in place, the old one is moved back.
    #[test]
    fn a_failed_replacement_puts_the_old_binary_back() {
        let dir = tempfile::tempdir().unwrap();
        let target = dir.path().join("crok.exe");
        std::fs::write(&target, b"old").unwrap();
        // The staged file is gone before it is moved into place.
        let new = dir.path().join(".crok-upgrade-missing.exe");
        let error =
            replace_by_moving_aside(tempfile::TempPath::try_from_path(&new).unwrap(), &target)
                .expect_err("nothing to install");
        assert!(error.to_string().contains("replacing"), "{error:#}");
        assert_eq!(std::fs::read(&target).unwrap(), b"old");
        assert!(!dir.path().join("crok.exe.old").exists());
    }

    /// Only this binary's `.old` copies are swept: not the binary, not other programs' copies, not look-alikes.
    #[test]
    fn the_sweep_removes_only_this_binarys_old_copies() {
        let dir = tempfile::tempdir().unwrap();
        let target = dir.path().join("crok.exe");
        let names = [
            "crok.exe",
            "crok.exe.old",
            "crok.exe.old.4242-1.old",
            "crok.exe.older",
            "crok.exe.old.backup",
            "grok.exe.old",
            "notes.txt",
        ];
        for name in names {
            std::fs::write(dir.path().join(name), name).unwrap();
        }
        sweep_replaced_binaries(&target);
        let mut left: Vec<_> = std::fs::read_dir(dir.path())
            .unwrap()
            .map(|entry| entry.unwrap().file_name().to_string_lossy().into_owned())
            .collect();
        left.sort();
        assert_eq!(
            left,
            [
                "crok.exe",
                "crok.exe.old.backup",
                "crok.exe.older",
                "grok.exe.old",
                "notes.txt"
            ]
        );
        // Nothing to sweep, or no folder at all: nothing happens.
        sweep_replaced_binaries(&dir.path().join("missing").join("crok.exe"));
        sweep_replaced_binaries(Path::new("/"));
    }

    /// NSIS takes `/D=` last and unquoted, spaces and all; the installer itself is quoted.
    #[test]
    fn the_installer_command_line_ends_with_the_unquoted_folder() {
        let installer =
            Path::new("C:/Users/me/.crok/updates/v1.6.0/Crok-Desktop-1.6.0-x64-Windows-Setup.exe");
        let dir = Path::new("C:/Users/me/AppData/Local/Programs/Crok Desktop");
        assert_eq!(
            windows_installer_command_line(installer, dir),
            "\"C:/Users/me/.crok/updates/v1.6.0/Crok-Desktop-1.6.0-x64-Windows-Setup.exe\" /S --updated /D=C:/Users/me/AppData/Local/Programs/Crok Desktop"
        );
        assert_eq!(WINDOWS_INSTALLER_FLAGS, ["/S", "--updated"]);
        assert_eq!(
            windows_installer_folder_arg(dir),
            "/D=C:/Users/me/AppData/Local/Programs/Crok Desktop"
        );
        assert_eq!(
            windows_app_harness(dir),
            dir.join("resources").join("crok").join("crok.exe")
        );
    }

    /// An installed Crok Desktop for Windows: the app and its TUI, in a folder with a space in its name.
    fn windows_install(dir: &Path) -> PathBuf {
        let folder = dir.join("Crok Desktop");
        std::fs::create_dir_all(folder.join("resources").join("crok")).unwrap();
        std::fs::write(
            folder.join(crate::assets::WINDOWS_APP_EXECUTABLE),
            b"old app",
        )
        .unwrap();
        std::fs::write(windows_app_harness(&folder), b"old crok").unwrap();
        folder
    }

    /// The installer runs with `/S --updated /D=<folder>` and puts the new app and TUI in place; the TUI it
    /// replaces (which may be this very upgrade) was moved aside first and is gone afterwards.
    #[test]
    fn the_installer_runs_silently_into_the_installed_folder() {
        let dir = tempfile::tempdir().unwrap();
        let folder = windows_install(dir.path());
        // An earlier upgrade's leftover is swept.
        std::fs::write(folder.join("resources/crok/crok.exe.old"), b"older").unwrap();
        let record = dir.path().join("args.txt");
        let installer = dir.path().join(exe("Crok-Desktop-9.9.9-x64-Windows-Setup"));
        fake_crok::write_executable(
            &installer,
            &Behaviour {
                record: Some(record.to_string_lossy().into_owned()),
                install: true,
                ..Behaviour::default()
            }
            .bytes(),
        );
        run_windows_installer(&installer, &folder).unwrap();
        let args = std::fs::read_to_string(&record).unwrap();
        assert_eq!(
            args.lines().collect::<Vec<_>>().join(" "),
            format!("/S --updated /D={}", folder.display())
        );
        assert_eq!(
            std::fs::read(folder.join(crate::assets::WINDOWS_APP_EXECUTABLE)).unwrap(),
            b"new app"
        );
        assert_eq!(
            std::fs::read(windows_app_harness(&folder)).unwrap(),
            b"new crok"
        );
        let crok_folder: Vec<_> = std::fs::read_dir(folder.join("resources/crok"))
            .unwrap()
            .map(|entry| entry.unwrap().file_name().to_string_lossy().into_owned())
            .collect();
        assert_eq!(crok_folder, ["crok.exe"]);
    }

    /// A failing installer is an error, and the TUI it would have replaced is back in place.
    #[test]
    fn a_failing_installer_leaves_the_tui_in_place() {
        let dir = tempfile::tempdir().unwrap();
        let folder = windows_install(dir.path());
        let installer = dir.path().join(exe("setup"));
        fake_crok::write_executable(&installer, &Behaviour::failing("disk full", 2).bytes());
        let error = run_windows_installer(&installer, &folder).unwrap_err();
        assert!(error.to_string().contains("installer"), "{error:#}");
        assert_eq!(
            std::fs::read(windows_app_harness(&folder)).unwrap(),
            b"old crok"
        );
        assert!(!folder.join("resources/crok/crok.exe.old").exists());

        // An installer that is not there at all.
        let error = run_windows_installer(&dir.path().join("missing.exe"), &folder).unwrap_err();
        assert!(format!("{error:#}").contains("running"), "{error:#}");
        assert_eq!(
            std::fs::read(windows_app_harness(&folder)).unwrap(),
            b"old crok"
        );

        // An installer that succeeds but leaves no app behind is a failure too.
        let empty = dir.path().join(exe("empty-setup"));
        fake_crok::write_executable(&empty, &Behaviour::default().bytes());
        std::fs::remove_file(folder.join(crate::assets::WINDOWS_APP_EXECUTABLE)).unwrap();
        let error = run_windows_installer(&empty, &folder).unwrap_err();
        assert!(error.to_string().contains("left no"), "{error:#}");
        assert_eq!(
            std::fs::read(windows_app_harness(&folder)).unwrap(),
            b"old crok"
        );
    }

    /// Paths inside a folder, compared without case the way Windows names files.
    #[test]
    fn insideness_ignores_case_and_needs_a_real_child() {
        let dir = Path::new("/Users/me/AppData/Local/Programs/Crok Desktop");
        assert!(is_inside(
            Path::new("/Users/me/AppData/Local/Programs/Crok Desktop/Crok Desktop.exe"),
            dir
        ));
        assert!(is_inside(
            Path::new("/users/ME/appdata/local/programs/crok desktop/resources/crok/crok.exe"),
            dir
        ));
        assert!(!is_inside(dir, dir));
        assert!(!is_inside(
            Path::new("/Users/me/AppData/Local/Programs/Crok Desktop Beta/Crok Desktop.exe"),
            dir
        ));
        assert!(!is_inside(Path::new("/Users/me/crok.exe"), dir));
    }

    /// Without a Windows desktop to start, relaunching there is an error, not a silent success.
    #[cfg(not(windows))]
    #[test]
    fn launching_detached_is_for_windows() {
        let error =
            launch_detached(Path::new("/nowhere/Crok Desktop.exe"), Path::new("/")).unwrap_err();
        assert!(
            error.to_string().contains("only be started on Windows"),
            "{error}"
        );
    }

    /// The processes running from a folder: none from an empty one, and this process is never one of them.
    #[test]
    fn nothing_runs_from_an_empty_folder() {
        let dir = tempfile::tempdir().unwrap();
        assert!(running_pids(dir.path()).is_empty());
        let own_folder = std::env::current_exe().unwrap();
        assert!(!running_pids(own_folder.parent().unwrap()).contains(&std::process::id()));
    }
}
