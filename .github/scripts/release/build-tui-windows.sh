#!/bin/bash
# Builds the release crok.exe for Windows (x64, MSVC) with what `make build` sets on a Mac (production relay,
# the Agent Observability destination built in) and packs the standalone zip. Windows binaries are not
# Authenticode-signed: SHA256SUMS.txt, signed with the release key, is what `crok upgrade` checks.
#
#   .github/scripts/release/build-tui-windows.sh OUT
# Runs in Git Bash on a Windows runner (there is no make there, so it calls cargo as the Makefile does).
# Writes OUT/crok-<version>-x86_64-pc-windows-msvc.zip, with crok.exe at its root.
# Environment: CROK_AGENTO11Y_ENV, the contents of the ~/.crok/agento11y.env to build in; PROTOC.
set -euo pipefail

repo="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../../.." && pwd)"
cd "$repo"
# shellcheck source=release/lib.sh
source release/lib.sh

out="${1:?usage: build-tui-windows.sh OUT}"
version="$(tr -d '[:space:]' < VERSION)"
temp="$(cygpath -u "${RUNNER_TEMP:?}")"
mkdir -p "$out"
out="$(cd -- "$out" && pwd)"

[[ -n "${CROK_AGENTO11Y_ENV:-}" ]] \
    || fail "the release environment has no CROK_AGENTO11Y_ENV secret (the ~/.crok/agento11y.env every release builds in); run release/ci-secrets.sh"
agento11y_env="$temp/agento11y.env"
(umask 077 && printf '%s\n' "$CROK_AGENTO11Y_ENV" > "$agento11y_env")
check_agento11y_env "$agento11y_env"

CROK_RELAY_ENV=prod CROK_AGENTO11Y_BUILTIN_ENV="$(cygpath -w "$agento11y_env")" \
    cargo build --locked -p xai-grok-pager-bin --release
harness=target/release/xai-grok-pager.exe
built="$(crok_version_field "$harness" release)"
[[ "$built" == "$version" ]] || fail "the built crok carries release $built, not $version"
check_destination "$harness"
check_relay "$harness"

staging="$temp/crok-zip"
rm -rf "$staging"
mkdir -p "$staging"
cp "$harness" "$staging/crok.exe"
zip="$out/$(release_windows_zip "$version")"
rm -f "$zip"
powershell.exe -NoProfile -NonInteractive -Command \
    "Compress-Archive -Path '$(cygpath -w "$staging/crok.exe")' -DestinationPath '$(cygpath -w "$zip")'"
[[ -f "$zip" ]] || fail "no $zip"
ls -l "$out"
