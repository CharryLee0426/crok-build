#!/bin/bash
# Installs the protoc that bin/protoc pins (29.3) on a Linux or Windows job and points PROTOC at it.
# bin/protoc is a DotSlash file, and install-dotslash.sh only serves macOS; the proto build scripts
# use $PROTOC first. Checks the download against the same digests bin/protoc lists (and Windows').
#
#   .github/scripts/install-protoc.sh      (bash; on Windows runners, Git Bash)
set -euo pipefail

version=29.3
case "$(uname -s):$(uname -m)" in
    Linux:x86_64) asset=linux-x86_64 sha256=3e866620c5be27664f3d2fa2d656b5f3e09b5152b42f1bedbf427b333e90021a ;;
    Linux:aarch64 | Linux:arm64) asset=linux-aarch_64 sha256=6427349140e01f06e049e707a58709a4f221ae73ab9a0425bc4a00c8d0e1ab32 ;;
    MINGW*:* | MSYS*:* | CYGWIN*:*) asset=win64 sha256=57ea59e9f551ad8d71ffaa9b5cfbe0ca1f4e720972a1db7ec2d12ab44bff9383 ;;
    *)
        echo "install-protoc.sh: no protoc $version for $(uname -s) $(uname -m)" >&2
        exit 1
        ;;
esac

temp="${RUNNER_TEMP:?}"
command -v cygpath > /dev/null && temp="$(cygpath -u "$temp")" # D:\a\_temp on Windows runners
dir="$temp/protoc-$version"
zip="$dir.zip"
curl -fsSL --retry 3 -o "$zip" "https://github.com/protocolbuffers/protobuf/releases/download/v$version/protoc-$version-$asset.zip"
echo "$sha256  $zip" | sha256sum -c -
rm -rf "$dir"
mkdir -p "$dir"
if command -v unzip > /dev/null; then
    unzip -q "$zip" -d "$dir"
else # Git Bash on a Windows runner may have no unzip
    powershell.exe -NoProfile -NonInteractive -Command "Expand-Archive -LiteralPath '$(cygpath -w "$zip")' -DestinationPath '$(cygpath -w "$dir")'"
fi

exe="$dir/bin/protoc"
[[ "$asset" == win64 ]] && exe="$dir/bin/protoc.exe"
chmod +x "$exe" 2> /dev/null || true
"$exe" --version
if [[ "$asset" == win64 ]] && command -v cygpath > /dev/null; then exe="$(cygpath -w "$exe")"; fi
echo "PROTOC=$exe" >> "${GITHUB_ENV:?}"
