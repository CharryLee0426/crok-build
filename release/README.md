# Releases and updates

## The signing key

Release signing uses the `ssh-keygen` every Mac ships; no other tool or service is needed.

```sh
ssh-keygen -t ed25519 -f ~/.ssh/crok-release -C 'crok release signing'
cat ~/.ssh/crok-release.pub >> release/crok-release.pub   # then commit
```

Keep `~/.ssh/crok-release` private and backed up: without it no release can be published, and
with it anyone can publish a release every crok will install. Add a passphrase with
`ssh-keygen -p -f ~/.ssh/crok-release` if you like; `publish.sh` prompts for it when signing.
To rotate, add the new public key to `crok-release.pub`, ship a release signed by the old key
(so installed copies learn the new one), then remove the old line.

Anyone can check a release by hand:

```sh
printf 'release namespaces="crok-release" %s\n' "$(cut -d ' ' -f 1,2 release/crok-release.pub)" > allowed
ssh-keygen -Y verify -f allowed -I release -n crok-release -s SHA256SUMS.txt.sig < SHA256SUMS.txt
shasum -a 256 -c SHA256SUMS.txt
```

## The code signing certificate

macOS keeps Screen Recording, Accessibility, the microphone and its other privacy permissions
for the code signature it gave them to, by that signature's designated requirement. An ad hoc
signature's requirement is the one build's hash (`cdhash H"…"`), so every update, and every test
build, would lose them. [`codesign.sh`](codesign.sh) therefore signs everything with one
self-signed certificate, "Crok Code Signing".

The identity is made on first use in `~/.crok-codesign` (`CROK_CODESIGN_DIR`): a keychain of its
own, which is never added to a Mac's keychain search list (the release workflow adds it on its
runners, see [Releases from GitHub Actions](#releases-from-github-actions)), and the password
that unlocks it. Its public certificate is [`crok-codesign.pem`](crok-codesign.pem).

Keep `~/.crok-codesign` private and backed up, like `~/.ssh/crok-release`: anyone with it can sign
code that macOS treats as Crok Desktop, with Crok Desktop's permissions. To build releases on
another Mac, copy the folder there (`ditto ~/.crok-codesign <the other Mac's home>/.crok-codesign`).
Without it a Mac makes a certificate of its own, which is fine for local builds (they keep their
permissions from build to build on that Mac) but not for a release. To change certificates on
purpose, for example to a Developer ID one with `SIGN_IDENTITY`, replace `crok-codesign.pem`;
users then allow the permissions once more, and since the updater refuses such a release, say in
its notes to install it from the disk image or with `crok upgrade --allow-new-signature`.

The TUI in a terminal is not involved: there macOS asks for the terminal app's permissions
(Ghostty, Terminal, iTerm…), which a crok update never changes.

The first release signed by this certificate meets none of the old ad hoc grants. System
Settings may then show Crok Desktop switched on while Crok says it is not allowed: remove it
from the list with **−** and allow it again, once. `tccutil reset Accessibility
dev.chenli.crok.desktop` and `tccutil reset ScreenCapture dev.chenli.crok.desktop` do the same.

## Releases from GitHub Actions

[`.github/workflows/release.yml`](../.github/workflows/release.yml) runs on every push to `main`,
which the "Protect main" ruleset allows only by merging a pull request. A merge that leaves
`VERSION` alone releases nothing.

**Mac runner capacity.** [Retry unassigned macOS jobs](../.github/workflows/retry-macos.yml)
can retry a completed Release up to three times when GitHub could not allocate a
hosted Mac and no other build failed. The original run keeps its successful artifacts.
For example, if iOS never got a runner, GitHub retries iOS and then evaluates
**Publish** with the original dependencies, signing environment and release plan.
The retry stops if the branch has moved or this version or a newer one has already
been released. A failed signing or publishing step needs investigation. See the
retry workflow's summary for its decision and the link to the original run.

**The version.** `VERSION` is the one number every client carries: crok, Crok Desktop for macOS
and Windows, the web app (Profile › Version) and the iOS and Android apps (Profile, and the
version the phone's settings show). Most builds read the file; the two that cannot keep a copy:
the iOS app's `MARKETING_VERSION` and `CURRENT_PROJECT_VERSION` in
[`Shared.xcconfig`](../mobile/iOS/Config/Shared.xcconfig), and the web app's version in
[`relay/package.json`](../relay/package.json) and its lock file, for a Vercel build that sees
`relay/` alone. Bump them together with [`set-version.sh`](set-version.sh):

```sh
release/set-version.sh 2.2.3
```

CI's checks ([`check-parity.py`](../.github/scripts/check-parity.py)) fail while a copy differs
from `VERSION`, and `release/set-version.sh` with no number puts `VERSION` back into the copies.

**Code signing on the runners.**
[`import-codesign.sh`](../.github/scripts/release/import-codesign.sh) adds the keychain from the
secrets to the runner's keychain search list. That matters on macOS 26: there codesign finds no
identity in the keychain `--keychain` names while it is off the list, where macOS 27 signs from it
all the same. A Mac on macOS 26 may need its `~/.crok-codesign` keychain on the list the same way
to sign.

**Secrets.** The signing material is in the repository's `release` environment, which only `main`
may use, so pull requests and other branches never see it. Set it up, or update it, with
[`ci-secrets.sh`](ci-secrets.sh) on the Mac that publishes releases; `--help` lists the secrets.

**Linux and Windows.** From version 2.3.0 (`release_has_pc_builds` in [`lib.sh`](lib.sh)), a
release also carries the TUI for Linux, `crok-<version>-x86_64-unknown-linux-gnu.tar.gz` and
`crok-<version>-aarch64-unknown-linux-gnu.tar.gz` (built on Ubuntu runners by
[`build-tui-linux.sh`](../.github/scripts/release/build-tui-linux.sh)), the TUI for Windows,
`crok-<version>-x86_64-pc-windows-msvc.zip` with `crok.exe` at its root
([`build-tui-windows.sh`](../.github/scripts/release/build-tui-windows.sh)), and Crok Desktop for
Windows, `Crok-Desktop-<version>-x64-Windows-Setup.exe` and the portable
`Crok-Desktop-<version>-x64-Windows.zip`, which bundle that same `crok.exe`
([`build-desktop-windows.sh`](../.github/scripts/release/build-desktop-windows.sh)). They need no
secrets: the Windows files are not code-signed, and `SHA256SUMS.txt` and its signature cover them
like every other file, which is what `crok upgrade` checks. `assemble.sh` checks each archive's
contents, architecture and version before anything is signed. The release notes must name these
files too (`release/notes/check.sh` lists what it expects); the notes' `{{LINUX_GLIBC_X86_64}}`,
`{{LINUX_GLIBC_AARCH64}}` and `{{WINDOWS_ELECTRON}}` placeholders are filled from the builds. Releases
up to 2.2.2 stay macOS only.

Android installs an APK over another only when the same key signed both, so keep `~/.crok-android`,
which that script makes on first use, private and backed up like the other two. APKs built by
`mobile/scripts/build-apps.sh` are signed with a Mac's debug key and must be uninstalled once
before a released one installs. iOS apps for devices need an Apple team to be signed, which the
person installing brings, so the `.ipa` is unsigned.

## Publishing from a Mac

The workflow above is how releases are made. `publish.sh` makes the same Mac files on a Mac, for a
release GitHub Actions cannot build; it does not build the phone apps. Do not use both for one
version: whichever publishes first wins, and the other refuses.
