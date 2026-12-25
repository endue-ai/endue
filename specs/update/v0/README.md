# endue update v0

endue discovers updates in the published GitHub Releases of `endue-ai/endue`. Signed tag paths
retain the original manifest address for installed clients (ADR 0333). The same signed formats
also serve earlier clients on R2 (ADR 0054). `index.schema.json` is a channel's index, and
`release.schema.json` is one build's manifest. v0 may break on any minor release (ADR 0004).

| Path on the origin | What it is |
| --- | --- |
| GitHub release asset `UPGRADE_PATH.json` (+ `.sig`) | A signed `ReleaseIndex`. A version tag lists its own version at most once. An empty index withdraws that offer. |
| GitHub release asset `release.json` (+ `.sig`) | The signed manifest for the version in that tag, with the URLs of its signed update packages. |
| `desk/channels/<channel>/index.json` (+ `.sig`) | `ReleaseIndex`: the builds on `canary`, `beta` or `stable`, newest first, with a `serial` every write raises |
| `desk/releases/<version>/release.json` (+ `.sig`) | `ReleaseManifest`: the Tauri updater's static format plus a `desk` block of per-target `sha256` and `size` |
| `desk/releases/<version>/<artifact>` (+ `.sig`) | The updater artifact of a target, as `platforms.<target>.url` names it |

**Signatures.** One minisign key (`tauri signer generate`) signs the index, the manifests and the
artifacts. A `.sig` file and a `signature` field hold the same text: the base64 of a minisign
signature file whose trusted comment names the signed version (`version:<v>`), as `tauri signer sign`
writes it. A desk checks the signature before it reads a document.

**Upload order.** Artifacts and their `.sig` go first, then `release.json`, then the index. A listed
build therefore always has its files. `releases/*` never change once written. Taking a build down
removes its listing and leaves its files.

**Decisions.** A desk at version `current`, running as `targets` (most specific first), chooses:

1. Candidates are the listings newer than `current` (SemVer precedence) that name one of its targets.
2. The newest candidate whose `minFrom` is at or below `current` is next. A newer candidate waits for
   the check after the restart, so the desk walks the update path itself.
3. A listing with `rollout` below 100 is seen only when this desk's bucket for its version is below
   `rollout`. The bucket is the first two bytes of `sha256(salt ‖ version)`, read as a big-endian u16,
   modulo 100. The salt is random, made once per install, and never leaves the device.
4. Never a downgrade, and never the same version again.
5. A staged build stays only while it is still next. It is dropped when the index no longer lists it,
   and replaced when a newer build is next.

An index served for another channel is refused, and so is one whose `serial` is below one already seen.

**GitHub discovery.** Read all pages of the public Releases API. Ignore drafts and installer-only
tags. For each newer `v<SemVer>` tag on the chosen channel, verify its tagged path, then apply the
rules above across tags. A stable tag must be a final. A prerelease tag must also be marked as a
GitHub prerelease. The serial of each signed path is tracked separately. Version tags link to
`release.json` on the same tag. The `desk-updates-beta` and `desk-updates-canary` prereleases
carry their channel's signed snapshot, with absolute manifest URLs for release-line builds.
Discovery needs no credential and sends no installed version or platform to GitHub.

**Installation.** A downloaded build waits for a person to install it immediately or select that
version for their next endue start. Consume the restart choice before installation and verify the
staged bytes again. A failed installation or a replacement version needs a new choice.

**Official apps.** `desk.apps` in `release.json` lists the official apps a build offers for
download instead of shipping them in the installer, keyed by app id (`ReleaseApp`). Only the desk's
own names (`endue.` and `desk.`) are keys, so an id is listed once. Each entry gives the app's own
`version`, its `kind` (`app`, `view`, `pack`, `theme` or `design-system`, as `specs/market/v0`
names them; a connector is an `app`), its `name`, the bundle's absolute `https` `url`, `sha256`
and `size` (16 MiB at most), the `permissions` its manifest declares, and optional `groups` such as
`dev-tools` that bundle several apps for one review. The list is part of `release.json`, so the
same updater signature covers it. A desk installs only the apps that the `release.json` of its own
version lists. A bundle is named by its digest, `<id>-<sha256>.desk-app`, so an unchanged app keeps
one file across releases. A `release.json` without `apps` offers none. Desks 0.8.1 and older know
only `app`, `view` and `pack`, and read the whole list strictly, so a release they read lists no
`theme` or `design-system` (ADR 0935).

`vectors/` holds valid and invalid documents for the contract tests. `decisions/` holds one case per
rule: the running version, the targets, the salt, the index and the staged build in, and the next
build and the staged build's fate out, with the expected bucket of every listed version.
