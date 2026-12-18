#!/bin/bash
# Builds the release crok for Linux the way build-tui.sh does on a Mac (make build, production relay, the
# Agent Observability destination built in) and packs the standalone tarball. Linux binaries are not
# code-signed: SHA256SUMS.txt, signed with the release key, is what `crok upgrade` checks.
#
#   .github/scripts/release/build-tui-linux.sh OUT
# Runs on the architecture it builds for (x86_64 or aarch64). Writes
# OUT/crok-<version>-<arch>-unknown-linux-gnu.tar.gz and OUT/facts-tui-linux-<arch>.env (for the notes).
# Environment: CROK_AGENTO11Y_ENV, the contents of the ~/.crok/agento11y.env to build in; PROTOC.
set -euo pipefail

repo="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../../.." && pwd)"
cd "$repo"
# shellcheck source=release/lib.sh
source release/lib.sh

out="${1:?usage: build-tui-linux.sh OUT}"
version="$(tr -d '[:space:]' < VERSION)"
case "$(uname -m)" in
    x86_64 | amd64) arch=x86_64 ;;
    aarch64 | arm64) arch=aarch64 ;;
    *) fail "no Linux release for $(uname -m)" ;;
esac
mkdir -p "$out"

[[ -n "${CROK_AGENTO11Y_ENV:-}" ]] \
    || fail "the release environment has no CROK_AGENTO11Y_ENV secret (the ~/.crok/agento11y.env every release builds in); run release/ci-secrets.sh"
agento11y_env="$RUNNER_TEMP/agento11y.env"
(umask 077 && printf '%s\n' "$CROK_AGENTO11Y_ENV" > "$agento11y_env")
check_agento11y_env "$agento11y_env"

make build CARGO="cargo --locked" CROK_RELAY_ENV=prod CROK_AGENTO11Y_BUILTIN_ENV="$agento11y_env"
harness=target/release/xai-grok-pager
built="$(crok_version_field "$harness" release)"
[[ "$built" == "$version" ]] || fail "the built crok carries release $built, not $version"
check_destination "$harness"
check_relay "$harness"

staging="$RUNNER_TEMP/crok-tarball"
rm -rf "$staging"
mkdir -p "$staging"
cp "$harness" "$staging/crok"
chmod 755 "$staging/crok"
tarball="$(release_linux_tarball "$version" "$arch")"
tar -czf "$out/$tarball" -C "$staging" crok

glibc="$(ldd --version 2>&1 | head -n 1 | awk '{ print $NF }')"
printf 'LINUX_GLIBC_%s=%s\n' "$(tr '[:lower:]' '[:upper:]' <<< "$arch")" "$glibc" > "$out/facts-tui-linux-$arch.env"
cat "$out/facts-tui-linux-$arch.env"
ls -l "$out"
