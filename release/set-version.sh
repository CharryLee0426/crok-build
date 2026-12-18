#!/bin/bash
# Sets the release number every Crok build carries, or puts VERSION back into the copies that keep it.
#
#   release/set-version.sh 2.2.3    VERSION becomes 2.2.3, and every copy follows
#   release/set-version.sh          every copy follows VERSION as it is
#
# VERSION, at the repository's root, is the number crok, Crok Desktop (macOS and Windows), the web app and the iOS
# and Android apps show, and the one a release is made for (release/README.md). Most builds read the file. Two places
# cannot, so they keep a copy that this writes too: the iOS app's MARKETING_VERSION and CURRENT_PROJECT_VERSION
# (mobile/iOS/Config/Shared.xcconfig; the build number is major, then minor and patch as two digits each, so 2.2.3 is
# 20203), and the web app's version in relay/package.json and relay/package-lock.json. CI's check-parity.py
# (.github/scripts/) fails when a copy differs from VERSION.
set -euo pipefail

usage() { awk 'NR > 1 && /^#/ { sub(/^# ?/, ""); print; next } NR > 1 { exit }' "$0"; }
fail() { printf 'set-version: %s\n' "$*" >&2; exit 1; }

case "${1:-}" in
    -h|--help) usage; exit 0 ;;
esac
[[ $# -le 1 ]] || { usage >&2; exit 2; }

repo="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
if [[ $# -eq 1 ]]; then
    version="${1#v}"
else
    version="$(tr -d '[:space:]' < "$repo/VERSION")"
fi
[[ "$version" =~ ^([0-9]+)\.([0-9]{1,2})\.([0-9]{1,2})$ ]] \
    || fail "\"$version\" is not a release number: MAJOR.MINOR.PATCH, with minor and patch below 100"
build=$(( 10#${BASH_REMATCH[1]} * 10000 + 10#${BASH_REMATCH[2]} * 100 + 10#${BASH_REMATCH[3]} ))

python3 - "$repo" "$version" "$build" << 'PY'
import pathlib
import re
import sys

repo, version, build = pathlib.Path(sys.argv[1]), sys.argv[2], sys.argv[3]
# Each file: what to replace, as (pattern whose groups 1 and 2 surround the value, the new value). Every pattern must
# match exactly once, so a file whose layout changed stops this before anything is written.
EDITS = {
    "VERSION": [(r"(\A)[^\n]*(\n?\Z)", version)],
    "mobile/iOS/Config/Shared.xcconfig": [(r"(^MARKETING_VERSION[ \t]*=[ \t]*)\S*([ \t]*$)", version),
                                          (r"(^CURRENT_PROJECT_VERSION[ \t]*=[ \t]*)\S*([ \t]*$)", build)],
    "relay/package.json": [(r'(\A\{\n  "name": "[^"\n]*",\n  "version": ")[^"\n]*(")', version)],
    "relay/package-lock.json": [(r'(\A\{\n  "name": "[^"\n]*",\n  "version": ")[^"\n]*(")', version),
                                (r'(^  "packages": \{\n    "": \{\n      "name": "[^"\n]*",\n      "version": ")[^"\n]*(")', version)],
}

texts = {}
for path, edits in EDITS.items():
    file = repo / path
    if not file.is_file():
        sys.exit(f"set-version: {path} is not there")
    text = file.read_text(encoding="utf-8")
    for pattern, value in edits:
        text, count = re.subn(pattern, lambda m: m.group(1) + value + m.group(2), text, flags=re.M)
        if count != 1:
            sys.exit(f"set-version: {path}: found {count} places for the version, not one (pattern {pattern!r})")
    texts[path] = text if text.endswith("\n") else text + "\n"

for path, text in texts.items():
    file = repo / path
    if file.read_text(encoding="utf-8") != text:
        file.write_text(text, encoding="utf-8")
        print(f"{path}: written")
    else:
        print(f"{path}: already {version}")
PY
printf 'Crok %s (build number %s) in VERSION and every copy.\n' "$version" "$build"
