//! Which file in a release this installation needs, and where it goes.

use std::path::{Path, PathBuf};

use anyhow::{Context, Result, bail};

/// What `crok upgrade` replaces.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Target {
    /// This crok is the TUI Crok Desktop carries: the whole app is replaced, which carries the
    /// TUI with it. On macOS `bundle` is the `.app` whose `Contents/Resources/crok` this is; on
    /// Windows it is the install folder holding `Crok Desktop.exe`, whose
    /// `resources\crok\crok.exe` this is.
    App { bundle: PathBuf },
    /// A standalone `crok` binary (for example `~/.local/bin/crok` from `make deploy`, or a
    /// `crok.exe` unpacked from a release zip).
    Binary { path: PathBuf },
}

/// The executable of Crok Desktop for Windows, at the root of its install folder.
pub const WINDOWS_APP_EXECUTABLE: &str = "Crok Desktop.exe";

/// The standalone TUI's file name inside a release archive and once installed.
pub fn binary_executable_name(os: &str) -> &'static str {
    if os == "windows" { "crok.exe" } else { "crok" }
}

impl Target {
    pub fn path(&self) -> &Path {
        match self {
            Target::App { bundle } => bundle,
            Target::Binary { path } => path,
        }
    }

    pub fn kind(&self) -> &'static str {
        match self {
            Target::App { .. } => "app",
            Target::Binary { .. } => "binary",
        }
    }
}

/// Classifies the running executable. `CROK_UPGRADE_TARGET` names another bundle or binary to
/// upgrade instead, which the tests and the release check use.
pub fn detect_target(exe: &Path) -> Result<Target> {
    if let Some(forced) = std::env::var_os("CROK_UPGRADE_TARGET").filter(|v| !v.is_empty()) {
        let forced = dunce::canonicalize(&forced)
            .with_context(|| format!("CROK_UPGRADE_TARGET {}", Path::new(&forced).display()))?;
        // A macOS bundle, or the install folder of Crok Desktop for Windows.
        let is_app = forced.extension().is_some_and(|ext| ext == "app")
            || (forced.is_dir() && forced.join(WINDOWS_APP_EXECUTABLE).is_file());
        return Ok(if is_app {
            Target::App { bundle: forced }
        } else {
            Target::Binary { path: forced }
        });
    }
    let exe = dunce::canonicalize(exe).with_context(|| format!("locating {}", exe.display()))?;
    Ok(classify_on(std::env::consts::OS, &exe, |path| {
        path.is_file()
    }))
}

#[cfg(test)]
fn classify(exe: &Path) -> Target {
    classify_on("macos", exe, |_| false)
}

/// Classifies `exe` as it would be on `os` (`std::env::consts::OS`), with `is_file` standing in
/// for the file system, so every platform's rules are tested everywhere.
pub fn classify_on(os: &str, exe: &Path, is_file: impl Fn(&Path) -> bool) -> Target {
    if os == "windows" {
        return match windows_app_dir(exe, is_file) {
            Some(bundle) => Target::App { bundle },
            None => Target::Binary {
                path: exe.to_path_buf(),
            },
        };
    }
    // <bundle>.app/Contents/Resources/crok
    if exe.file_name().is_some_and(|name| name == "crok")
        && let Some(resources) = exe.parent()
        && resources
            .file_name()
            .is_some_and(|name| name == "Resources")
        && let Some(contents) = resources.parent()
        && contents.file_name().is_some_and(|name| name == "Contents")
        && let Some(bundle) = contents.parent()
        && bundle.extension().is_some_and(|ext| ext == "app")
    {
        return Target::App {
            bundle: bundle.to_path_buf(),
        };
    }
    Target::Binary {
        path: exe.to_path_buf(),
    }
}

/// `<dir>` when `exe` is `<dir>\resources\crok\crok.exe` and `<dir>\Crok Desktop.exe` exists:
/// the TUI that Crok Desktop for Windows carries (electron-builder puts extra resources under
/// `resources`). Windows file names compare without case.
fn windows_app_dir(exe: &Path, is_file: impl Fn(&Path) -> bool) -> Option<PathBuf> {
    fn named(path: &Path, name: &str) -> bool {
        path.file_name()
            .and_then(|own| own.to_str())
            .is_some_and(|own| own.eq_ignore_ascii_case(name))
    }
    if !named(exe, "crok.exe") {
        return None;
    }
    let crok = exe.parent().filter(|dir| named(dir, "crok"))?;
    let resources = crok.parent().filter(|dir| named(dir, "resources"))?;
    let dir = resources.parent().filter(|dir| dir.file_name().is_some())?;
    is_file(&dir.join(WINDOWS_APP_EXECUTABLE)).then(|| dir.to_path_buf())
}

/// Refuses targets an upgrade must not touch.
pub fn check_target(target: &Target) -> Result<()> {
    let path = target.path();
    if path
        .components()
        .any(|component| component.as_os_str() == "target")
        && path.ancestors().any(|dir| dir.join("Cargo.toml").is_file())
    {
        bail!(
            "{} is a build in a source checkout. Upgrade a source build with `git pull` and `make deploy`.",
            path.display()
        );
    }
    if path.to_string_lossy().contains("/AppTranslocation/") {
        bail!(
            "Crok Desktop runs from a translocated copy. Move it to Applications and open it again."
        );
    }
    let parent = path
        .parent()
        .with_context(|| format!("{} has no parent folder", path.display()))?;
    let probe = tempfile::Builder::new()
        .prefix(".crok-upgrade-")
        .tempfile_in(parent);
    if probe.is_err() {
        bail!(
            "{} is not writable, so the upgrade cannot replace {}",
            parent.display(),
            path.display()
        );
    }
    Ok(())
}

/// `arm64` or `x86_64`, as the release file names spell it.
pub fn arch_label() -> &'static str {
    match std::env::consts::ARCH {
        "aarch64" => "arm64",
        other => other,
    }
}

/// Which of a release's two disk images a copy of Crok Desktop takes. Liquid Glass needs an app
/// built with the macOS 26 SDK, so a release carries one image per SDK, and an installed copy
/// stays on the SDK it was built with whatever macOS it runs on.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DiskImage {
    MacOS26Sdk,
    MacOS15Sdk,
}

impl DiskImage {
    /// The image for an app linked against SDK `major`. A newer toolchain stamps a macOS 26 SDK
    /// build as 27 or later, the way `release/publish.sh` accepts it.
    pub fn for_linked_sdk(major: u32) -> Self {
        if major >= 26 {
            Self::MacOS26Sdk
        } else {
            Self::MacOS15Sdk
        }
    }

    /// `26` or `15`, as the image names spell it.
    pub fn sdk(self) -> u32 {
        match self {
            Self::MacOS26Sdk => 26,
            Self::MacOS15Sdk => 15,
        }
    }
}

/// The disk image a copy built against `image`'s SDK installs.
pub fn app_asset_name(version: &semver::Version, arch: &str, image: DiskImage) -> String {
    format!("Crok-Desktop-{version}-{arch}-macOS{}-SDK.dmg", image.sdk())
}

/// The macOS SDK (major, minor) the app in `bundle` was linked against, from its executable.
pub fn app_linked_sdk(bundle: &Path) -> Result<(u32, u32)> {
    let name = crate::install::plist_value(bundle, "CFBundleExecutable")
        .with_context(|| format!("{} names no executable", bundle.display()))?;
    let executable = bundle.join("Contents/MacOS").join(name);
    linked_sdk(&executable)
        .with_context(|| format!("reading the SDK version of {}", executable.display()))
}

const MH_MAGIC_64: u32 = 0xfeed_facf;
const MH_MAGIC: u32 = 0xfeed_face;
const FAT_MAGIC: u32 = 0xcafe_babe;
const FAT_MAGIC_64: u32 = 0xcafe_babf;
const LC_VERSION_MIN_MACOSX: u32 = 0x24;
const LC_BUILD_VERSION: u32 = 0x32;
const CPU_TYPE_ARM64: u32 = 0x0100_000c;
const CPU_TYPE_X86_64: u32 = 0x0100_0007;

/// The SDK a Mach-O executable was linked against: `LC_BUILD_VERSION` (or the older
/// `LC_VERSION_MIN_MACOSX`) of the slice for this machine.
pub fn linked_sdk(executable: &Path) -> Result<(u32, u32)> {
    let bytes = std::fs::read(executable)?;
    let slice = mach_slice(&bytes).context("not a Mach-O executable")?;
    let sdk = sdk_of_slice(slice).context("no LC_BUILD_VERSION")?;
    Ok((sdk >> 16, (sdk >> 8) & 0xff))
}

fn read_u32(bytes: &[u8], offset: usize, big_endian: bool) -> Option<u32> {
    let word: [u8; 4] = bytes.get(offset..offset.checked_add(4)?)?.try_into().ok()?;
    Some(if big_endian {
        u32::from_be_bytes(word)
    } else {
        u32::from_le_bytes(word)
    })
}

fn read_u64_be(bytes: &[u8], offset: usize) -> Option<u64> {
    let word: [u8; 8] = bytes.get(offset..offset.checked_add(8)?)?.try_into().ok()?;
    Some(u64::from_be_bytes(word))
}

/// The thin Mach-O inside `bytes`: the file itself, or this machine's slice of a universal one.
fn mach_slice(bytes: &[u8]) -> Option<&[u8]> {
    let magic = read_u32(bytes, 0, true)?;
    if magic != FAT_MAGIC && magic != FAT_MAGIC_64 {
        return Some(bytes);
    }
    let wanted = if cfg!(target_arch = "x86_64") {
        CPU_TYPE_X86_64
    } else {
        CPU_TYPE_ARM64
    };
    let count = read_u32(bytes, 4, true)? as usize;
    let (entry_size, wide) = if magic == FAT_MAGIC_64 {
        (32, true)
    } else {
        (20, false)
    };
    let mut slices = Vec::new();
    for index in 0..count.min(16) {
        let entry = 8 + index * entry_size;
        let cpu = read_u32(bytes, entry, true)?;
        let (offset, size) = if wide {
            (
                read_u64_be(bytes, entry + 8)? as usize,
                read_u64_be(bytes, entry + 16)? as usize,
            )
        } else {
            (
                read_u32(bytes, entry + 8, true)? as usize,
                read_u32(bytes, entry + 12, true)? as usize,
            )
        };
        slices.push((cpu, bytes.get(offset..offset.checked_add(size)?)?));
    }
    slices
        .iter()
        .find(|(cpu, _)| *cpu == wanted)
        .or_else(|| slices.first())
        .map(|(_, slice)| *slice)
}

fn sdk_of_slice(slice: &[u8]) -> Option<u32> {
    let header = match read_u32(slice, 0, false)? {
        MH_MAGIC_64 => 32,
        MH_MAGIC => 28,
        _ => return None,
    };
    let count = read_u32(slice, 16, false)?;
    let mut offset = header;
    let mut older = None;
    for _ in 0..count {
        let command = read_u32(slice, offset, false)?;
        let size = read_u32(slice, offset + 4, false)? as usize;
        match command {
            // build_version_command: cmd, cmdsize, platform, minos, sdk, ntools
            LC_BUILD_VERSION => return read_u32(slice, offset + 16, false),
            // version_min_command: cmd, cmdsize, version, sdk
            LC_VERSION_MIN_MACOSX => older = read_u32(slice, offset + 12, false),
            _ => {}
        }
        if size < 8 {
            return older;
        }
        offset = offset.checked_add(size)?;
    }
    older
}

/// The standalone TUI archive for this platform, when releases carry one.
pub fn binary_asset_name(version: &semver::Version, arch: &str) -> Option<String> {
    binary_asset_name_for(std::env::consts::OS, version, arch)
}

/// The standalone TUI archive for `os` (`std::env::consts::OS`) and `arch` ([`arch_label`]):
/// a tarball with `crok` at its root on macOS and Linux, a zip with `crok.exe` at its root on
/// Windows, named by the Rust target triple the release built it for.
pub fn binary_asset_name_for(os: &str, version: &semver::Version, arch: &str) -> Option<String> {
    let (platform, extension) = match os {
        "macos" => ("apple-darwin", "tar.gz"),
        "linux" => ("unknown-linux-gnu", "tar.gz"),
        "windows" => ("pc-windows-msvc", "zip"),
        _ => return None,
    };
    let arch = if arch == "arm64" { "aarch64" } else { arch };
    Some(format!("crok-{version}-{arch}-{platform}.{extension}"))
}

/// The Crok Desktop for Windows installer (electron-builder's NSIS setup) for `arch`
/// ([`arch_label`]): `x64` or `arm64`, as electron-builder names its architectures.
pub fn windows_app_asset_name(version: &semver::Version, arch: &str) -> String {
    let arch = match arch {
        "x86_64" | "x64" => "x64",
        "aarch64" | "arm64" => "arm64",
        other => other,
    };
    format!("Crok-Desktop-{version}-{arch}-Windows-Setup.exe")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bundled_harness_is_an_app_target() {
        let exe = Path::new("/Applications/Crok Desktop.app/Contents/Resources/crok");
        assert_eq!(
            classify(exe),
            Target::App {
                bundle: PathBuf::from("/Applications/Crok Desktop.app")
            }
        );
        let exe = Path::new("/Users/me/.local/bin/crok");
        assert_eq!(
            classify(exe),
            Target::Binary {
                path: exe.to_path_buf()
            }
        );
        let exe = Path::new("/Applications/Crok Desktop.app/Contents/Resources/bin/crok");
        assert!(matches!(classify(exe), Target::Binary { .. }));
    }

    #[test]
    fn asset_names_follow_the_linked_sdk() {
        let version = semver::Version::new(1, 5, 0);
        assert_eq!(
            app_asset_name(&version, "arm64", DiskImage::for_linked_sdk(26)),
            "Crok-Desktop-1.5.0-arm64-macOS26-SDK.dmg"
        );
        assert_eq!(
            app_asset_name(&version, "arm64", DiskImage::for_linked_sdk(27)),
            "Crok-Desktop-1.5.0-arm64-macOS26-SDK.dmg"
        );
        assert_eq!(
            app_asset_name(&version, "arm64", DiskImage::for_linked_sdk(15)),
            "Crok-Desktop-1.5.0-arm64-macOS15-SDK.dmg"
        );
        assert_eq!(
            app_asset_name(&version, "arm64", DiskImage::for_linked_sdk(14)),
            "Crok-Desktop-1.5.0-arm64-macOS15-SDK.dmg"
        );
        if cfg!(target_os = "macos") {
            assert_eq!(
                binary_asset_name(&version, "arm64").unwrap(),
                "crok-1.5.0-aarch64-apple-darwin.tar.gz"
            );
        }
    }

    /// A thin 64-bit Mach-O with a segment command and then `LC_BUILD_VERSION`.
    fn thin_macho(cpu: u32, sdk: (u32, u32)) -> Vec<u8> {
        let mut out = Vec::new();
        let segment_size = 72u32;
        let build_size = 24u32;
        for word in [MH_MAGIC_64, cpu, 0, 2, 2, segment_size + build_size, 0, 0] {
            out.extend_from_slice(&word.to_le_bytes());
        }
        out.extend_from_slice(&0x19u32.to_le_bytes()); // LC_SEGMENT_64
        out.extend_from_slice(&segment_size.to_le_bytes());
        out.extend(std::iter::repeat_n(0u8, segment_size as usize - 8));
        let encoded = (sdk.0 << 16) | (sdk.1 << 8);
        for word in [LC_BUILD_VERSION, build_size, 1, 14 << 16, encoded, 0] {
            out.extend_from_slice(&word.to_le_bytes());
        }
        out
    }

    fn universal(slices: &[(u32, Vec<u8>)]) -> Vec<u8> {
        let mut out = Vec::new();
        out.extend_from_slice(&FAT_MAGIC.to_be_bytes());
        out.extend_from_slice(&(slices.len() as u32).to_be_bytes());
        let mut offset = 4096u32;
        let mut bodies = Vec::new();
        for (cpu, body) in slices {
            for word in [*cpu, 0, offset, body.len() as u32, 12] {
                out.extend_from_slice(&word.to_be_bytes());
            }
            bodies.push((offset, body));
            offset += 4096 * (1 + body.len() as u32 / 4096);
        }
        for (at, body) in bodies {
            out.resize(at as usize, 0);
            out.extend_from_slice(body);
        }
        out
    }

    #[test]
    fn linked_sdk_reads_thin_and_universal_executables() {
        let dir = tempfile::tempdir().unwrap();
        let thin = dir.path().join("thin");
        std::fs::write(&thin, thin_macho(CPU_TYPE_ARM64, (26, 0))).unwrap();
        assert_eq!(linked_sdk(&thin).unwrap(), (26, 0));

        let fat = dir.path().join("fat");
        std::fs::write(
            &fat,
            universal(&[
                (CPU_TYPE_X86_64, thin_macho(CPU_TYPE_X86_64, (15, 4))),
                (CPU_TYPE_ARM64, thin_macho(CPU_TYPE_ARM64, (26, 2))),
            ]),
        )
        .unwrap();
        let expected = if cfg!(target_arch = "x86_64") {
            (15, 4)
        } else {
            (26, 2)
        };
        assert_eq!(linked_sdk(&fat).unwrap(), expected);

        let text = dir.path().join("script");
        std::fs::write(&text, b"#!/bin/sh\necho hi\n").unwrap();
        assert!(linked_sdk(&text).is_err());
    }

    #[test]
    fn an_app_takes_the_image_of_the_sdk_it_was_built_with() {
        if !cfg!(target_os = "macos") {
            return;
        }
        let dir = tempfile::tempdir().unwrap();
        for (sdk, image) in [
            ((15, 4), DiskImage::MacOS15Sdk),
            ((26, 0), DiskImage::MacOS26Sdk),
        ] {
            let bundle = dir.path().join(format!("Crok Desktop {}.app", sdk.0));
            std::fs::create_dir_all(bundle.join("Contents/MacOS")).unwrap();
            std::fs::write(
                bundle.join("Contents/Info.plist"),
                "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<plist version=\"1.0\"><dict>\
                 <key>CFBundleExecutable</key><string>GrokDesktop</string></dict></plist>\n",
            )
            .unwrap();
            std::fs::write(
                bundle.join("Contents/MacOS/GrokDesktop"),
                thin_macho(CPU_TYPE_ARM64, sdk),
            )
            .unwrap();
            assert_eq!(app_linked_sdk(&bundle).unwrap(), sdk);
            assert_eq!(DiskImage::for_linked_sdk(sdk.0), image);
        }
        // This test binary itself was linked against some macOS SDK.
        let own = linked_sdk(&std::env::current_exe().unwrap()).unwrap();
        assert!(own.0 >= 11, "{own:?}");
    }

    #[test]
    fn source_builds_are_refused() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join("Cargo.toml"), "[workspace]\n").unwrap();
        let exe = dir.path().join("target/release/xai-grok-pager");
        std::fs::create_dir_all(exe.parent().unwrap()).unwrap();
        std::fs::write(&exe, b"").unwrap();
        let error = check_target(&Target::Binary { path: exe }).unwrap_err();
        assert!(error.to_string().contains("source checkout"), "{error}");

        let plain = dir.path().join("bin/crok");
        std::fs::create_dir_all(plain.parent().unwrap()).unwrap();
        std::fs::write(&plain, b"").unwrap();
        check_target(&Target::Binary { path: plain }).unwrap();
    }

    #[test]
    fn targets_name_their_path_and_kind() {
        let app = Target::App {
            bundle: PathBuf::from("/Applications/Crok Desktop.app"),
        };
        assert_eq!(app.kind(), "app");
        assert_eq!(app.path(), Path::new("/Applications/Crok Desktop.app"));
        let binary = Target::Binary {
            path: PathBuf::from("/usr/local/bin/crok"),
        };
        assert_eq!(binary.kind(), "binary");
        assert_eq!(binary.path(), Path::new("/usr/local/bin/crok"));
    }

    /// Only `Contents/Resources/crok` of a folder ending in `.app` is the bundled TUI; look-alikes are binaries.
    #[test]
    fn look_alike_paths_are_binaries() {
        for path in [
            "/Applications/Crok Desktop/Contents/Resources/crok",
            "/Applications/Crok Desktop.app/Contents/MacOS/crok",
            "/Applications/Crok Desktop.app/Resources/crok",
            "/Applications/Crok Desktop.app/Contents/Resources/crok-test",
            "crok",
        ] {
            assert!(
                matches!(classify(Path::new(path)), Target::Binary { .. }),
                "{path}"
            );
        }
    }

    #[test]
    fn architecture_labels_follow_the_release_names() {
        let label = arch_label();
        if cfg!(target_arch = "aarch64") {
            assert_eq!(label, "arm64");
        } else {
            assert_eq!(label, std::env::consts::ARCH);
        }
        let version = semver::Version::new(2, 0, 1);
        let name = binary_asset_name(&version, "arm64");
        let x86 = binary_asset_name(&version, "x86_64");
        match std::env::consts::OS {
            "linux" => {
                assert_eq!(
                    name.as_deref(),
                    Some("crok-2.0.1-aarch64-unknown-linux-gnu.tar.gz")
                );
                assert_eq!(
                    x86.as_deref(),
                    Some("crok-2.0.1-x86_64-unknown-linux-gnu.tar.gz")
                );
            }
            "macos" => {
                assert_eq!(
                    x86.as_deref(),
                    Some("crok-2.0.1-x86_64-apple-darwin.tar.gz")
                );
            }
            "windows" => {
                assert_eq!(
                    x86.as_deref(),
                    Some("crok-2.0.1-x86_64-pc-windows-msvc.zip")
                );
                assert_eq!(
                    name.as_deref(),
                    Some("crok-2.0.1-aarch64-pc-windows-msvc.zip")
                );
            }
            _ => assert_eq!(name, None),
        }
        // A prerelease keeps its suffix in the file name, as `release/publish.sh` writes it.
        let rc = semver::Version::parse("2.1.0-rc.1").unwrap();
        assert_eq!(
            app_asset_name(&rc, "x86_64", DiskImage::MacOS15Sdk),
            "Crok-Desktop-2.1.0-rc.1-x86_64-macOS15-SDK.dmg"
        );
        assert_eq!(DiskImage::MacOS26Sdk.sdk(), 26);
        assert_eq!(DiskImage::MacOS15Sdk.sdk(), 15);
    }

    #[test]
    fn translocated_copies_and_folders_without_a_parent_are_refused() {
        let target = Target::App {
            bundle: PathBuf::from(
                "/private/var/folders/xy/AppTranslocation/ABC/d/Crok Desktop.app",
            ),
        };
        let error = check_target(&target).unwrap_err();
        assert!(error.to_string().contains("translocated"), "{error}");
        let error = check_target(&Target::Binary {
            path: PathBuf::from("/"),
        })
        .unwrap_err();
        assert!(error.to_string().contains("no parent folder"), "{error}");
        // A folder named `target` outside any Cargo checkout is a fine place to install to.
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("target/crok");
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        check_target(&Target::Binary { path }).unwrap();
        // And the probe it writes is gone again.
        assert_eq!(
            std::fs::read_dir(dir.path().join("target"))
                .unwrap()
                .count(),
            0
        );
    }

    /// A folder that does not exist cannot be written to.
    #[test]
    fn a_missing_folder_is_not_writable() {
        let dir = tempfile::tempdir().unwrap();
        let error = check_target(&Target::Binary {
            path: dir.path().join("missing/crok"),
        })
        .unwrap_err();
        assert!(error.to_string().contains("is not writable"), "{error}");
    }

    /// Older toolchains wrote `LC_VERSION_MIN_MACOSX`; 32-bit headers and 64-bit universal headers parse too.
    #[test]
    fn older_load_commands_and_headers() {
        let mut thin = Vec::new();
        for word in [MH_MAGIC, CPU_TYPE_X86_64, 0, 2, 1, 16, 0] {
            thin.extend_from_slice(&word.to_le_bytes());
        }
        // version_min_command: cmd, cmdsize, version, sdk (10.15)
        for word in [LC_VERSION_MIN_MACOSX, 16, 10 << 16, (10 << 16) | (15 << 8)] {
            thin.extend_from_slice(&word.to_le_bytes());
        }
        assert_eq!(sdk_of_slice(&thin), Some((10 << 16) | (15 << 8)));

        let mut fat = Vec::new();
        fat.extend_from_slice(&FAT_MAGIC_64.to_be_bytes());
        fat.extend_from_slice(&1u32.to_be_bytes());
        fat.extend_from_slice(&CPU_TYPE_X86_64.to_be_bytes());
        fat.extend_from_slice(&0u32.to_be_bytes());
        fat.extend_from_slice(&64u64.to_be_bytes());
        fat.extend_from_slice(&(thin.len() as u64).to_be_bytes());
        fat.extend_from_slice(&0u64.to_be_bytes());
        fat.resize(64, 0);
        fat.extend_from_slice(&thin);
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("fat64");
        std::fs::write(&path, &fat).unwrap();
        // The only slice is taken whatever this machine is.
        assert_eq!(linked_sdk(&path).unwrap(), (10, 15));
    }

    /// Damaged executables give no SDK instead of a panic or a read past the end.
    #[test]
    fn damaged_executables_have_no_sdk() {
        assert_eq!(mach_slice(&[]), None);
        assert_eq!(sdk_of_slice(&[0, 1, 2]), None);
        // A load command claiming fewer bytes than its own header stops the walk.
        let mut bad = Vec::new();
        for word in [MH_MAGIC_64, CPU_TYPE_ARM64, 0, 2, 3, 0, 0, 0] {
            bad.extend_from_slice(&word.to_le_bytes());
        }
        for word in [0x19u32, 4] {
            bad.extend_from_slice(&word.to_le_bytes());
        }
        assert_eq!(sdk_of_slice(&bad), None);
        // A universal header whose slice runs past the end of the file.
        let mut fat = Vec::new();
        for word in [FAT_MAGIC, 1, CPU_TYPE_ARM64, 0, 4096, 4096, 12] {
            fat.extend_from_slice(&word.to_be_bytes());
        }
        assert_eq!(mach_slice(&fat), None);
        let dir = tempfile::tempdir().unwrap();
        let missing = dir.path().join("missing");
        assert!(linked_sdk(&missing).is_err());
    }

    /// Every platform's standalone archive, whatever this machine is: a tarball on macOS and Linux, a zip on
    /// Windows, named by the Rust target triple; `arm64` is spelled `aarch64` there.
    #[test]
    fn standalone_archives_are_named_by_target_triple_on_every_platform() {
        let version = semver::Version::new(3, 1, 4);
        let cases = [
            (
                "linux",
                "x86_64",
                "crok-3.1.4-x86_64-unknown-linux-gnu.tar.gz",
            ),
            (
                "linux",
                "arm64",
                "crok-3.1.4-aarch64-unknown-linux-gnu.tar.gz",
            ),
            (
                "linux",
                "aarch64",
                "crok-3.1.4-aarch64-unknown-linux-gnu.tar.gz",
            ),
            ("macos", "arm64", "crok-3.1.4-aarch64-apple-darwin.tar.gz"),
            ("macos", "x86_64", "crok-3.1.4-x86_64-apple-darwin.tar.gz"),
            ("windows", "x86_64", "crok-3.1.4-x86_64-pc-windows-msvc.zip"),
            ("windows", "arm64", "crok-3.1.4-aarch64-pc-windows-msvc.zip"),
        ];
        for (os, arch, expected) in cases {
            assert_eq!(
                binary_asset_name_for(os, &version, arch).as_deref(),
                Some(expected),
                "{os} {arch}"
            );
        }
        for os in ["freebsd", "android", "ios", ""] {
            assert_eq!(binary_asset_name_for(os, &version, "x86_64"), None, "{os}");
        }
        // This machine's name is the one for its own OS.
        assert_eq!(
            binary_asset_name(&version, "x86_64"),
            binary_asset_name_for(std::env::consts::OS, &version, "x86_64")
        );
        let rc = semver::Version::parse("3.2.0-rc.2").unwrap();
        assert_eq!(
            binary_asset_name_for("windows", &rc, "x86_64").as_deref(),
            Some("crok-3.2.0-rc.2-x86_64-pc-windows-msvc.zip")
        );
        assert_eq!(binary_executable_name("windows"), "crok.exe");
        assert_eq!(binary_executable_name("linux"), "crok");
        assert_eq!(binary_executable_name("macos"), "crok");
    }

    /// The Windows desktop installer uses electron-builder's architecture names.
    #[test]
    fn the_windows_installer_is_named_by_electron_builder_architecture() {
        let version = semver::Version::new(1, 6, 0);
        assert_eq!(
            windows_app_asset_name(&version, "x86_64"),
            "Crok-Desktop-1.6.0-x64-Windows-Setup.exe"
        );
        assert_eq!(
            windows_app_asset_name(&version, "arm64"),
            "Crok-Desktop-1.6.0-arm64-Windows-Setup.exe"
        );
        assert_eq!(
            windows_app_asset_name(&version, "aarch64"),
            "Crok-Desktop-1.6.0-arm64-Windows-Setup.exe"
        );
        let rc = semver::Version::parse("1.7.0-beta.1").unwrap();
        assert_eq!(
            windows_app_asset_name(&rc, "x86_64"),
            "Crok-Desktop-1.7.0-beta.1-x64-Windows-Setup.exe"
        );
    }

    /// On Windows, `<dir>\resources\crok\crok.exe` is Crok Desktop's TUI when `<dir>\Crok Desktop.exe` exists;
    /// file names compare without case. Forward slashes stand in for backslashes so this runs on any OS.
    #[test]
    fn the_windows_desktop_harness_is_an_app_target() {
        let dir = "/Users/me/AppData/Local/Programs/Crok Desktop";
        let app_exe = format!("{dir}/Crok Desktop.exe");
        let exists = |path: &Path| path == Path::new(&app_exe);
        for exe in [
            format!("{dir}/resources/crok/crok.exe"),
            format!("{dir}/Resources/Crok/CROK.EXE"),
        ] {
            assert_eq!(
                classify_on("windows", Path::new(&exe), exists),
                Target::App {
                    bundle: PathBuf::from(dir)
                },
                "{exe}"
            );
        }
        // Without the app beside it, the same layout is a standalone crok.
        let exe = format!("{dir}/resources/crok/crok.exe");
        assert_eq!(
            classify_on("windows", Path::new(&exe), |_| false),
            Target::Binary {
                path: PathBuf::from(&exe)
            }
        );
        // Look-alikes are standalone binaries.
        for exe in [
            format!("{dir}/resources/crok.exe"),
            format!("{dir}/resources/bin/crok.exe"),
            format!("{dir}/app/crok/crok.exe"),
            format!("{dir}/resources/crok/crok-test.exe"),
            format!("{dir}/resources/crok/crok"),
            "/Users/me/.local/bin/crok.exe".to_string(),
            "crok.exe".to_string(),
            "resources/crok/crok.exe".to_string(),
        ] {
            assert!(
                matches!(
                    classify_on("windows", Path::new(&exe), |_| true),
                    Target::Binary { .. }
                ),
                "{exe}"
            );
        }
        // A macOS bundle path is not an app on Windows, and a Windows layout is not one on macOS or Linux.
        assert!(matches!(
            classify_on(
                "windows",
                Path::new("/Applications/Crok Desktop.app/Contents/Resources/crok"),
                |_| true
            ),
            Target::Binary { .. }
        ));
        for os in ["macos", "linux"] {
            assert!(matches!(
                classify_on(os, Path::new(&exe), |_| true),
                Target::Binary { .. }
            ));
        }
        // macOS bundles keep their rule on macOS and Linux.
        assert_eq!(
            classify_on(
                "linux",
                Path::new("/Applications/Crok Desktop.app/Contents/Resources/crok"),
                |_| false
            ),
            Target::App {
                bundle: PathBuf::from("/Applications/Crok Desktop.app")
            }
        );
    }

    /// The real file system decides on this machine: a Windows-style install folder made on disk.
    #[test]
    fn a_windows_install_folder_on_disk_is_classified_by_its_files() {
        let dir = tempfile::tempdir().unwrap();
        let install = dir.path().join("Crok Desktop");
        let exe = install.join("resources").join("crok").join("crok.exe");
        std::fs::create_dir_all(exe.parent().unwrap()).unwrap();
        std::fs::write(&exe, b"crok").unwrap();
        let on_disk = |path: &Path| path.is_file();
        assert!(matches!(
            classify_on("windows", &exe, on_disk),
            Target::Binary { .. }
        ));
        std::fs::write(install.join(WINDOWS_APP_EXECUTABLE), b"app").unwrap();
        assert_eq!(
            classify_on("windows", &exe, on_disk),
            Target::App {
                bundle: install.clone()
            }
        );
        assert_eq!(Target::App { bundle: install }.kind(), "app");
    }
}
