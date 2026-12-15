#!/bin/bash
# Builds Crok Desktop for Windows (desktop/windows, Electron) around the release crok.exe: the per-user
# installer that `crok upgrade` runs (/S --updated /D=<folder>) and a portable zip, then checks that the
# app it packed carries that crok and this release's version.
#
#   .github/scripts/release/build-desktop-windows.sh TUI_DIR OUT
# Runs in Git Bash on a Windows runner. TUI_DIR holds build-tui-windows.sh's zip. Writes
# OUT/Crok-Desktop-<version>-x64-Windows-Setup.exe, OUT/Crok-Desktop-<version>-x64-Windows.zip and
# OUT/facts-desktop-windows.env (for the notes).
set -euo pipefail

repo="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../../.." && pwd)"
cd "$repo"
# shellcheck source=release/lib.sh
source release/lib.sh

tui_dir="${1:?usage: build-desktop-windows.sh TUI_DIR OUT}"
out="${2:?usage: build-desktop-windows.sh TUI_DIR OUT}"
version="$(tr -d '[:space:]' < VERSION)"
temp="$(cygpath -u "${RUNNER_TEMP:?}")"
mkdir -p "$out"
out="$(cd -- "$out" && pwd)"
win() { cygpath -w "$1"; }
unzip_to() { # ZIP DIR
    rm -rf "$2"
    mkdir -p "$2"
    powershell.exe -NoProfile -NonInteractive -Command "Expand-Archive -LiteralPath '$(win "$1")' -DestinationPath '$(win "$2")'"
}

runtime_dir="$temp/crok-runtime"
unzip_to "$tui_dir/$(release_windows_zip "$version")" "$runtime_dir"
runtime="$runtime_dir/crok.exe"
[[ -f "$runtime" ]] || fail "$(release_windows_zip "$version") has no crok.exe"
[[ "$(crok_version_field "$runtime" release)" == "$version" ]] || fail "the crok.exe to bundle is not release $version"

cd desktop/windows
node --version
node -e 'process.exit(+process.versions.node.split(".")[0] >= 22 ? 0 : 1)' || fail "the app needs Node.js 22 or later"
npm ci --no-audit --no-fund
CROK_VERSION="$version" CROK_RUNTIME="$(win "$runtime")" CROK_REQUIRE_RUNTIME=1 npm run dist

setup="release/$(release_windows_setup "$version")"
portable="release/$(release_windows_portable "$version")"
[[ -f "$setup" ]] || fail "electron-builder made no $setup"
[[ -f "$portable" ]] || fail "electron-builder made no $portable"

# The portable zip is what the installer installs: check the app and the crok inside it.
check_dir="$temp/crok-desktop-check"
unzip_to "$portable" "$check_dir"
[[ -f "$check_dir/Crok Desktop.exe" ]] || fail "$(basename "$portable") has no Crok Desktop.exe (crok upgrade looks for it)"
bundled="$check_dir/resources/crok/crok.exe"
[[ -f "$bundled" ]] || fail "$(basename "$portable") has no resources/crok/crok.exe"
cmp -s "$bundled" "$runtime" || fail "the crok.exe in $(basename "$portable") is not the release's"
check_destination "$bundled"
check_relay "$bundled"

mv -f "$setup" "$out/"
mv -f "$portable" "$out/"
printf 'WINDOWS_ELECTRON=%s\n' "$(node -p 'require("electron/package.json").version')" > "$out/facts-desktop-windows.env"
cat "$out/facts-desktop-windows.env"
ls -l "$out"
