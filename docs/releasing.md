# Releasing endue

How a build reaches installed desks, and what a maintainer does at each step. The decisions are ADR
0054 (R2, signed indexes, the staging updater), ADR 0081 (which OS runs where), ADR 0092 (release
lines, candidates on beta, stable in steps) and ADR 0229 (a GitHub Release a person publishes carries
the macOS app). Agents stop at the cherry-pick pull request: every run of the line pipeline waits for
a person in the `stable` environment.

## Install only the CLI

From the release that carries `install-cli.sh` (ADR 0446), `curl -fsSL https://github.com/endue-ai/endue/releases/latest/download/install-cli.sh | sh` installs the Linux x86_64 CLI for one user. It downloads the archive of the version written into it, checks the archive against `SHA256SUMS-cli`, keeps it in `~/.local/share/endue/cli` and runs `bin/activate --profile`. `--version`, `--prefix`, `--bin` and `--no-profile` change those choices. A release-macos run attaches it when the tag has `desktop/desk/shell/packager/cli/install-cli.sh`, and its CLI smoke runs it against the release's own downloads. On macOS, the disk image's `Install endue.command --cli-only` copies the app's signed CLI instead. The steps below verify a download by hand.

## Verify a Linux CLI download

Download `endue-cli_<version>_linux-x86_64.tar.gz` and `SHA256SUMS-cli` from the release into an empty directory. Run `sha256sum -c SHA256SUMS-cli` before extracting the archive.

For a signed channel release, also download the archive's `.sig`. Set `VERSION` to the version on the release without the leading `v`.

1. Verify the build provenance with `gh attestation verify "endue-cli_${VERSION}_linux-x86_64.tar.gz" --repo endue-ai/endue`.
2. Obtain the trusted updater public key from your existing installation or release administrator. Set `DESK_UPDATER_PUBKEY` to its Tauri-encoded public value. From a public source checkout, verify the version-bound signature with `node scripts/release-verify.mjs /path/to/archive.tar.gz --pubkey "$DESK_UPDATER_PUBKEY" --version "$VERSION"`.

Extract the verified archive and open its directory. Run `bin/endue --version` to check the installation. Set `ENDUE_BRAIN_URL` to your brain v0 service and run `bin/endue run "hello"`. To activate both terminal names, run `bin/activate` with your chosen bin directory, or `bin/activate --profile` to use `~/.local/bin` and name it in your shell's startup file.

The Linux desktop build ships the same executable in its installer and the standalone archive. A manual release-macos run for a published tag builds the Linux CLI at the same commit as both macOS images. The archive includes the project license and dependency notices; every desktop package has those of its crates and npm packages in `licenses/THIRD-PARTY-NOTICES.txt`, and none is made while a text is missing (`scripts/package-cli-licenses`, checked for every system by `scripts/package-notices.test.mjs`). The in-app updater selects signed desktop packages.

## Where a release comes from

Development happens in `endue-ai/endue-upstream`, which is private. `endue-ai/endue` is public and holds releases
alone: one commit and one tag per version on `main`, its GitHub Release, and the build that made its downloads
(ADR 1003). A commit there is everything since the release before it, in one. It is made, read and merged upstream,
on the branch `release`, and a workflow there pushes it as it is, creates the GitHub Release and starts
release-macos (ADR 1013). How that is done is in the development repository's `scripts/upstream/README.md`.

The build runs in the public repository: its runners cost nothing, its `signing` environment works on the
free plan, and `gh attestation verify --repo endue-ai/endue` finds what it made. release-macos refuses to run
anywhere else. The desk reads updates and its markets from `endue-ai/endue` alone, so a theme or design system
reaches installed desks with the next release. A change someone proposes there is applied upstream and
comes back with a release.

## Publish a GitHub Release with the macOS app

This is what a release starts when it arrives, and how to run it by hand in `endue-ai/endue`.
Dispatching release-macos for a published version tag builds the macOS disk image. Configuring the updater key also makes
the tag eligible for in-app updates (ADR 0229, ADR 0291).

1. Publish a GitHub Release for a tag `vX.Y.Z` (or `vX.Y.Z-<pre>`) on the commit to ship:
   `gh release create v0.4.0 --target <commit> --title "endue 0.4.0" --notes-file <reviewed-notes>`, or
   Releases → Draft a new release → Publish.
2. Run `gh workflow run release-macos --ref main -f tag=v0.4.0` with the published tag. It builds the app at the tag's commit for Apple silicon
   (`release-build.yml`; Intel is not released, ADR 0402), runs the install smoke on the package, and
   attaches `endue_<version>_darwin-aarch64.dmg` and `SHA256SUMS-macos` to the release. Only the
   build and the Linux CLI hold the `signing` environment, and they start together, so a maintainer
   approves the run once; the build also writes and signs `release.json` and `UPGRADE_PATH.json`,
   and attach publishes them with the run's token and no secret. The notes get a macOS section with the links.
3. With `APPLE_CERTIFICATE`, `APPLE_CERTIFICATE_PASSWORD`, `APPLE_SIGNING_IDENTITY` and the
   notarisation secrets in `signing` (below), the app and the disk image are signed with the Developer
   ID, notarised and stapled, and a build that is not fails. Without them the build is ad-hoc signed
   and still attached: the run warns, and the notes tell the person to allow the app once in System
   Settings > Privacy & Security.
4. To build a release again (a failed run, new secrets, a release from before this workflow):
   `gh workflow run release-macos -f tag=v0.1.0`. It replaces what the earlier run attached.
5. A build uploads its signed packages (`endue-app-<target>`) before it tests them, so a test that
   fails on a slow hosted runner leaves them on the run. The smoke prints the end of the app's output
   when it fails. Read why it failed; when the packages are sound, publish them without building
   again: `gh workflow run release-macos -f tag=v0.1.0 -f artifacts-from=<run id>`. The gate takes
   only a release-macos run on `main` that started after the release was published and still holds
   its packages (seven days); `verify` checks each disk image's and app's code signature,
   notarisation and staple (a Developer ID build only), and the updates' signatures, before attach.
   That run needs no approval: it publishes what an approved build signed.

For in-app upgrades, set the repository variable `ENDUE_UPDATER_PUBLIC_KEY` and its matching signing
key in the protected environment. The release then includes the signed updater archives,
`release.json` and `UPGRADE_PATH.json` with their signatures. To require a stepping stone, set
`DESK_UPDATE_MIN_FROM` before publishing or supply `min-from` on a workflow dispatch. For example,
a tag with `minFrom` of `1.3.0` can be installed by Desk 1.3.0 or later. Older installations
stage the highest earlier release whose own path accepts them. Mark version tags with prerelease
suffixes as GitHub prereleases. Existing installer-only tags are skipped by the updater.

### Move installed Desk clients to endue

1. Publish the signed transition build in the original repository, now named `endue-ai/endue`.
   Set its `minFrom` to a supported update-capable Desk version and make it available to all of
   those installations before publishing the first branded app. Verify the signed index and
   manifest through the old Desk URLs. Keep the tag, signatures and GitHub redirect throughout the
   compatibility window in [ADR 0333](adr/0333-endue-product-and-installation-identity.md).
2. For the first endue tag, set `minFrom` to the transition version. On **both tags** the signed
   `UPGRADE_PATH.json` must point to `https://github.com/endue-ai/Desk/releases/download/v<V>/release.json`.
   Desk checks that exact address even for a tag above its own version floor. The signed manifest
   can name artifacts at the new repository. Keep the same updater signing identity.
3. Run `e2e/smoke/update-two-hops.sh --github-rename` from a checkout with the history of #516.
   It uses the unchanged pre-transition updater for the first hop and the current updater for the
   second. Both see the same signed publisher output and both tags from the start. It also checks
   that a bad signature leaves the transition install usable. It uses an ephemeral test key.
4. Before rolling out, run the package-level two-hop smoke described below on the three builds.
   From an isolated, update-capable Desk installation with the release key, check for updates
   with both production tags visible. Record the installed version after each restart. Verify the
   old API and tag download URLs still resolve after the rename. A Desk installation from an
   installer-only release can install the official endue package over its existing installation
   and reopen its workspace. Keep its application data in place.

New installations discover releases at `https://github.com/endue-ai/endue/releases`. If a renamed
release fails verification, keep the signed transition tag available. Withdraw the new offer using
the signed empty tag path below and verify both repository addresses before resuming rollout.

The app checks the public release list on startup and periodically. It verifies the available package
and offers **Restart to update**, **Install on next restart** and **Later**. The restart choice
belongs to that exact version and is consumed before installation. The staged package works offline.
**Settings > General > Version and updates** shows the running version, its commit, its channel and when
the desk last looked. A local `just package-shell` build carries no updater key: it says there that it does
not update itself, and a release has to be installed over it.
The beta and canary feeds are signed snapshots on the `desk-updates-beta` and `desk-updates-canary`
prereleases. The release line continues to serve its earlier clients from R2.

A release made by `release-final` publishes its own GitHub assets and signed stable path. The tag
counts as a release for the line pipeline's versions (`scripts/release-version.mjs`). On a Mac,
`just package-shell 0.1.0` makes the same `.app` and `.dmg` for that machine's architecture in
`target/packager/<triple>/bundle` (cargo-packager 0.11.8 on the `PATH`). A release's version leaves out the
official apps its signed list offers, as the release does; a package to try on a computer keeps the
default `0.0.0` or a version with build metadata (`0.9.0+local`), and carries every app (ADR 0962). Its disk image step lays
the window out through Finder, which times out in a locked session; with `CI=true` it skips that,
as it does on the runners.

## Branches and channels

`main` is the only trunk. A release line `release/vX.Y` is cut from it once per minor version and
carries every candidate and patch of X.Y. A change reaches a line only as a cherry-pick of a commit
already on `main`.

| Channel | Fed by | Version | When |
| --- | --- | --- | --- |
| canary | `main` | the next line's .0, `-pre.<run>` (`0.5.0-pre.212`) | dispatch `canary.yml` on `main` |
| beta | `release/vX.Y` | `X.Y.Z-rc.<run>` (`0.4.0-rc.31`), then `X.Y.Z` | dispatch `release.yml` on the line |
| stable | the candidate three days on beta | `X.Y.Z` (`0.4.0`) | `release-final.yml`, then `rollout.yml` |

Versions live in no file: the workflows write them into the build (`scripts/release-version.mjs`).
Desks never move down, so a desk that switches from canary to stable waits for a newer stable build.

A desk follows the channel its `desk.update.channel` names. Without it, a desk follows the channel
its build came from (`Channel::of_version` in `crates/desk-update`): a `-pre.<run>` build canary, an
`-rc.<run>` candidate beta, a final stable. A desk that installs its line's final from beta follows
stable from then on; a beta tester who wants the next line's candidates keeps
`desk.update.channel: beta`.

## Cut a line

1. Run **release-cut** on `main` (Actions → release-cut → Run workflow). Leave both inputs empty to cut
   the next line at the commit of the newest canary build that has been on canary three days; give a
   line (`release/v1.0`) or a `main` commit to choose.
2. Approve it in `stable`. The release app creates the branch and the milestone `vX.Y`.
3. Run `gh workflow run release --ref release/vX.Y`. It checks every OS and publishes the line's first candidate on
   beta. Its notes are the commit page.

## Fix a line

1. Merge the fix into `main` first, as any change.
2. On a branch from the line, `git cherry-pick -x <commit>` and open a pull request into
   `release/vX.Y` titled `[vX.Y] <the original title>`. Its body keeps the original `Closes #N`, so
   `scope-check` reads that issue's Scope.
3. Run `gh workflow run ci --ref main -f pr=<PR-number>` to check every OS. The `release` ruleset asks for a review and a branch up to date with the line.
   After merging, dispatch `release` on the line to build the next candidate (`X.Y.Z-rc.<run>`, Z one past the line's newest tag).
4. A problem that must hold the final back gets an issue with the label `release-blocker` on the
   milestone `vX.Y`.

## Ship the final

1. Run **release-final** on the line (`gh workflow run release-final --ref release/vX.Y`). It needs the
   line's newest candidate to have been on beta three days (the `soak-days` input lowers it for an
   urgent fix) and no open `release-blocker` issue on the milestone. A newer candidate restarts the
   wait, so the final always ships the newest one.
2. It builds the candidate's commit again as `X.Y.Z`; approve the publish in `stable`.
3. The publish uploads the build (listed nowhere yet), tags `vX.Y.Z` with its GitHub Release through
   the release app, and only then lists it: on stable for 10% of the desks, on beta for all. If a step
   fails, re-run the publish job: what is done already is kept.

## Widen, stop, take off

| To | Run | Effect |
| --- | --- | --- |
| widen | **rollout** `version`, `50` then `100` | more stable desks see it; a desk's bucket never changes, so it only adds desks |
| stop | **rollout** `version`, `0` | no new desk takes it; desks that staged it keep it |
| take off | **rollback** `channel`, `version` | off the index; desks that staged it drop it; recovery is the next patch |

Suggested pace: 10% on the day of the final, 50% two days later, 100% two days after that, each step
after reading the issues filed against the version. Desks send nothing (no telemetry), so the issue
tracker is the signal.

## The CEF desk

Since Stage 1 of #32 ended (#97) the desk is the CEF desk (`desktop/desk/shell`, ADR 0143), and its
executable is `endue-desk`, as the Tauri desk's was. `release-build.yml` builds it and refuses any
other desk; a line builds what `.github/release-shell` names at its commit, its final what the
candidate's commit names. The file says `cef`, so dispatching canary builds the CEF app from the selected default-branch commit, and the next line cut from `main` carries it to beta, then stable (ADR 0145). Lines cut before
then build the Tauri desk from their own commits. Rehearse a line with **release-dry-run** and the
update smoke below on every OS.

The CEF desk installs its own updates (#47, ADR 0147) from the same artifacts, so a Tauri desk on
beta installs the line's first CEF candidate as it installs any build, restarts into it, and from
then on updates as a CEF desk: the `.app.tar.gz` swapped in on macOS, the NSIS `-setup.exe` or the
`.msi` run silently once the desk has quit on Windows, the AppImage rewritten or the `.deb` installed
with `pkexec` on Linux. The `.msi` is an updater artifact too (`windows-x86_64-msi`), for desks
installed from it. With the Tauri desk's executable name, what a Tauri install points at finds the
CEF desk: its shortcuts, its start at login, and the program a Tauri desk restarts after the update
(`endue Desk.app/Contents/MacOS/endue-desk` on macOS, `endue-desk.exe` in the same folder on
Windows, and on Linux the `.deb`'s launcher `/usr/bin/endue-desk`, which starts the desk in
`/usr/lib/endue-desk` beside `libcef.so`). Packages carry the built-in apps beside the shell. A CEF
candidate without `desk.update.channel` follows beta, as every `-rc` build does (above). Tauri `-rc`
desks released before #98 follow canary when no channel is set, and canary builds the CEF desk now,
so they update into CEF canary builds. Canary keeps listing its Tauri builds from before #97 until
the two-week pruning drops them, so a desk set to canary can still meet one with a newer version
until then.

Where the desk may not write its app's folder, the OS asks once (#99, ADR 0163): macOS's
administrator prompt, then a short step as root that installs its own checked copy of the archive;
`pkexec` for a `.deb`; UAC for an MSI, and for a per-user NSIS install in a folder the person may
not write. An AppImage there says how to update it by hand. A declined prompt keeps the build
staged and the update row says so once. The tests never show a real prompt, so on each OS (#61) try
it by hand: an app in `/Applications` owned by another user (`sudo chown -R root:wheel`) applied,
declined, then applied again; a `.deb` with the polkit dialog dismissed, then approved; an NSIS
install in a folder the person may not write with UAC declined (the next start says so), then
approved; an MSI with UAC approved.

The update smoke, two hops: `e2e/smoke/update-two-hops.sh <dist> <dist> <dist>`, an older build (the
last Tauri build, from a commit before Stage 1 ended, or a CEF one) and two CEF builds, each a release
folder (`release-collect.mjs`), all three built with a
throwaway key's public half (`DESK_UPDATER_PUBKEY`) and `DESK_UPDATE_URL=http://127.0.0.1:19846/desk`.
With the private half in `TAURI_SIGNING_PRIVATE_KEY` it writes and serves the R2 tree on
127.0.0.1, installs the first build with a temp HOME that follows beta, and drives `desk update
check` and `apply` until the desk on the socket reports the second, then the third version. A Tauri
debug build reads the key and the origin at run time and needs the updater app's
`dangerousInsecureTransportProtocol`; give it an identifier of its own where another Tauri desk runs,
since Tauri's single-instance lock is machine-wide. macOS and Linux; Windows waits for the desk
socket's Windows transport, so its hops are made from the update row by hand.

| Step | What runs | Where |
| --- | --- | --- |
| CEF | the archive `desktop/desk/shell/packager/cef.json` pins, refused unless size, SHA-256 and the CDN's SHA-1 match | `node scripts/cef-fetch.mjs --target <triple>` |
| Build | `cargo build -p desk-shell --bins --release` with `CEF_PATH`; on Linux `-rpath $ORIGIN` | the workflow, `just package-shell` |
| Package | cargo-packager 0.11.8: `.app` + `.dmg`, NSIS + MSI, `.deb` + AppImage | `node scripts/cef-package.mjs` |
| Sign | macOS: framework, five helpers (each its own entitlements), app; hardened runtime; notarised and stapled; Windows: every unsigned PE file, the installers | `scripts/cef-sign-macos.sh`, `DESK_WINDOWS_SIGN_COMMAND` |
| Smoke | each package installed, its signatures checked, launched to `desk ready`, quit | `e2e/smoke/install-and-launch.sh <package>` |
| Update | the last Tauri build into a CEF build into a newer one, through `update.check` and `update.apply` | `e2e/smoke/update-two-hops.sh` (below), the signing runner (#61) |

To bump CEF: change the `cef` crate (its version names the CEF build), then every field of
`cef.json` from the CDN's `index.json` (name, size, sha1) and a SHA-256 of each archive you
downloaded; `scripts/cef-fetch.test.mjs` fails until the two agree. A CEF bump with Chromium security
fixes reaches beta within two weeks (ADR 0140).

Chromium's sandbox (ADR 0148) is on for the macOS desk: every helper enters it before it loads the
framework, through `libcef_sandbox.dylib` in the framework's `Libraries`, which the signing step signs
with the framework; `e2e/specs/sandbox.spec.ts` proves it on the development bundle. Linux and Windows
run without it (`desktop/desk/shell/src/sandbox.rs`) until #61 proves each on its OS:

- **Linux.** `chrome-sandbox` (shipped beside `libcef.so`) needs root and the set-uid bit, which
  neither a cargo-packager `.deb` nor an AppImage can carry, so the desk uses the namespace sandbox,
  which needs unprivileged user namespaces; Ubuntu 23.10 and later grant them only through an
  AppArmor profile. The `.deb` installs such a profile for `/usr/lib/endue-desk/endue-desk`
  (`abi <abi/4.0>`, `userns`, `flags=(unconfined)`, as Ubuntu's own profile for Chrome) and loads it in
  `postinst`; the AppImage relies on user namespaces being open. A desk that finds neither stops
  with Chromium's "No usable sandbox" instead of running without. #61 turns `no_sandbox` to 0 on Linux
  and runs the sandbox spec there (on Linux it checks `Seccomp: 2` in `/proc/<pid>/status` and a user
  namespace apart from the desk's).
- **Windows.** CEF 156 sandboxes only an app built as a client DLL that its `bootstrap.exe` loads
  (`CEF_USE_BOOTSTRAP`): the desk becomes `endue-desk.dll` (a `cdylib`) beside `bootstrap.exe`
  renamed `endue-desk.exe`, the layout the `cef` crate's `sandbox` feature makes. NSIS and the
  MSI install both, `DESK_WINDOWS_SIGN_COMMAND` signs both, and the spec checks each renderer's
  token (restricted, at untrusted integrity) on Windows.

Sizes (CEF 156.0.26), MiB:

| Target | Download | Installed | Of which CEF | Measured |
| --- | --- | --- | --- | --- |
| darwin-aarch64 | 168 (`.app.tar.gz`; 162 before the built-in apps, 6 compressed) | 423 (the apps 16) | 326 (the framework) | 2026-11-10, an ad-hoc build on macOS 26.5 |
| darwin-x86_64 | not measured | not measured | 135 (the archive) | #61 |
| windows-x86_64 | not measured | not measured | 405 beside the exe | #61 |
| linux-x86_64 | not measured | not measured | 366 (`libcef.so` 265 stripped, 1,412 as shipped by CEF) | #61 |

The release workflow adds each run's numbers to its summary (`smoke-sizes.txt`).

## The stepping stone for official apps

A release whose packages leave official apps out (`installer: false` in `scripts/release-apps.json`,
ADR 0860) lists them as bundles in `release.json` instead: each a `.desk-app` of specs/market/v0
`OfficialBundle` shape (up to 2,000 files, ADR 0861), as `scripts/release-apps.mjs` bakes and
`verify` checks it. A desk that takes such a release must
carry its official apps over the update, or it loses them. The stepping stone is the first build
that carries official apps over an update. `carryFrom`, at the top of `scripts/release-apps.json`,
names its version: a SemVer without `v`. It is `0.8.1` (#1979, ADR 0939): 0.8.0 carried official
apps over first (#1864), but its release has no files, so no desk can update into it.

An update carries an app over only while the list asks nothing for it that the app held on the desk
it updates from (`core_carry.rs`); an app that asks for more is offered in the market instead, and the
person loses it until they review it. So an app leaves the installer only when a desk at `carryFrom`
already holds every permission it asks: `scripts/release-apps-compat.test.mjs` checks each leaving app
against its permissions at that tag, frozen in `scripts/release-apps-compat/desk-<carryFrom>/`. Ports
and Traffic stay in the installer for that reason: they ask for a `cmd:invoke` that 0.8.1 did not
hold (#1945).

- **Choosing `carryFrom`.** It is the first canary build of `main` with the carry-over, such as
  `0.6.0-pre.140`. A canary orders below its line's candidates (`0.6.0-rc.N`) and final (`0.6.0`),
  as the updater orders versions, so one `carryFrom` serves every channel: a beta or stable desk
  reaches the stepping stone through the line's candidate or final. The change that first sets
  `installer: false` sets `carryFrom`, with the owner's confirmation.
- **The floor.** The bake writes `carryFrom` into `official-apps.json` beside the bundles, so a
  release folder says it for the commit it was cut from. `release-manifest.mjs release` and
  `github-upgrade-path.mjs manifest` floor `minFrom` at it whenever the release lists an official
  app: no `min-from` becomes `carryFrom`, a lower one fails the release with both versions named,
  and a higher one is kept. A release that lists none keeps `minFrom` as given. A release that lists
  an app without a `carryFrom` cannot be built: the list's check refuses an `installer: false` app
  without one. Older desks first move to a build at or above the stepping stone, as any `minFrom`
  makes them do. The workflows pass `min-from` as before; the scripts enforce the floor.
- **Where a new desk reads them.** A new desk downloads the apps a release leaves out from the tag's
  GitHub release files, which cannot be read without credentials while the repository is private.
  So `release-final` and `release-macos` stop before they build a release that leaves any app out
  while that is so (#2031): `scripts/release-reach.mjs`, which `release-version.mjs --final` and
  `release-assets.mjs version` call in GitHub Actions, reads the run's event (else asks GitHub
  without credentials) and says why it stopped. Either make the release files readable (the
  repository public), or put those apps back into the installer (`installer: true`) for that
  release. Canary and candidate builds serve theirs from the release bucket and are not stopped.
- **The check.** Before the first build that leaves apps out is published, run the update smoke
  over three builds on the release candidate itself:
  `e2e/smoke/update-two-hops.sh <before> <stepping stone> <the candidate>`, the first a build before
  the stepping stone and the third the candidate's own release folder, built from the commit that
  ships; each is a release folder from `release-collect.mjs`, set up as above. A run on an earlier
  commit does not count: what carries the apps over (`core_carry.rs`, the market reader, the bake
  and the list) may have changed since. Run it again on a newer candidate when one of those changed.
  It prints the desk's official app ids (`endue.`, `desk.`) after each hop and fails when one present
  before a hop is missing after it. On a Mac where endue is installed for the same user, its temporary
  `HOME` keeps the keychain apart but not Foundation's home, the preferences daemon, Launch Services,
  notifications or privacy prompts, which go by the bundle id: run it in a macOS user account of its
  own or a virtual machine, or build the three with an identifier of their own. A release reads its
  settings only from `~/.desk/init.yaml` (`DESK_INIT` is a development variable), which the smoke
  writes in its temporary `HOME`.

## Settings outside the repository

Nothing below is in git, and nothing checks it; set it once, and keep it in step with the workflows. The
environments, their secrets and the variables are those of `endue-ai/endue`, where releases are built
(ADR 1003).

| Where | Setting |
| --- | --- |
| Environment `signing` | deployment branches: custom, `main` only (every workflow that uses it is dispatched on `main`; add `release/v*` only with a ruleset that guards who creates those branches, before running a line); required reviewers (maintainers, self-review allowed while there is one), a wait timer, administrators cannot bypass |
| Environment `stable` | deployment branches: custom, `main` and `release/v*`; required reviewers (maintainers), prevent self-review |
| `signing` secrets | `ENDUE_UPDATER_PRIVATE_KEY`, `ENDUE_UPDATER_PRIVATE_KEY_PASSWORD`, `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`; for macOS `APPLE_CERTIFICATE`, `APPLE_CERTIFICATE_PASSWORD`, `APPLE_SIGNING_IDENTITY` and either `APPLE_API_ISSUER`, `APPLE_API_KEY`, `APPLE_API_KEY_P8` (preferred) or `APPLE_ID`, `APPLE_PASSWORD`, `APPLE_TEAM_ID` |
| `stable` secrets | the updater key and its password, the R2 secrets (a token of its own), `RELEASE_APP_KEY` |
| Variables | `ENDUE_UPDATER_PUBLIC_KEY` (repository), `RELEASE_APP_ID` (repository or `stable`); `R2_BUCKET` and `DESK_RELEASES_URL` only to change the defaults; `DESK_WINDOWS_SIGN_COMMAND` (`signing`) once Windows signing is chosen: the command that signs one file, `%1` the file, no spaces inside an argument; its credentials go in `signing` secrets and the packaging step's `env` in `release-build.yml` |
| Release GitHub App | owned by the organisation, installed on this repository only; permissions Contents read and write, Issues read and write, Metadata read; its private key is `RELEASE_APP_KEY` |
| Rulesets of `endue-ai/endue` | `scripts/sync-rulesets.sh public` applies `.github/rulesets/public/`: only an administrator creates, moves or deletes a branch or a tag there |
| Rulesets | `RELEASE_APP_ID=<id> scripts/sync-rulesets.sh` applies `.github/rulesets/`: `main`, `release` (who creates lines, review and checks on them) and `protect-release-tags` (who creates `v*`) |
| Labels | `scripts/sync-labels.sh` adds `release-blocker` |

Make the updater key with `pnpm --filter @endue-ai/desk-app exec tauri signer generate -w endue-updater.key`,
put the private key (the file's text) in `ENDUE_UPDATER_PRIVATE_KEY` and its password in
`ENDUE_UPDATER_PRIVATE_KEY_PASSWORD` in the two environments, and the public key (`endue-updater.key.pub`) in
`ENDUE_UPDATER_PUBLIC_KEY`. `tauri signer` is only the tool: steps that run it hand it the key as
`TAURI_SIGNING_PRIVATE_KEY(_PASSWORD)`, and the build reads the public key as `DESK_UPDATER_PUBKEY`. Each
R2 token is scoped to the one bucket with object read and write, so each can be revoked alone. A secret goes
to the steps that use it and never to a job's environment, where what installs packages would see it
(`scripts/ci-release-secrets.test.mjs`).

Windows builds are unsigned until Authenticode signing is chosen. The candidate is Azure Artifact
Signing, which accepts organisations in South Korea; wiring it is a task of its own.

## What stops a run

| Message | Why | Do |
| --- | --- | --- |
| `is not a release tag` | **release-macos** met a release whose tag is not `vX.Y.Z` or `vX.Y.Z-<pre>` | publish the release under such a tag |
| `has no GitHub Release` | **release-macos** was run by hand for a tag without a release | publish the release first |
| `builds no candidate: … not set` | a secret or variable is missing in `signing` | set it and dispatch the workflow again |
| `is not a release line` | the branch is `release/vX.Y.Z` or another name | lines are `release/vX.Y` only |
| `No candidate of … has been on beta N days` | the newest candidate is younger | wait, or lower `soak-days` |
| `Open release-blocker issues` | the milestone holds the final | close or move the issues |
| `is released already` | the tag exists | cherry-pick a fix and ship the next patch |
| `is not above every line that exists` | the line was cut before, or is older | cut the line the message names |
