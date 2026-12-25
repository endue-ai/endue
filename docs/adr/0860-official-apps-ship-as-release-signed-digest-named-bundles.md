---
status: accepted
date: 2026-12-19
decision-makers: Team endue
---

# Official apps ship as release-signed, digest-named bundles

Builds on [ADR 0054](0054-releases-on-r2-and-a-staging-updater.md) (releases on R2, `release.json`
signed with the updater key), [ADR 0107](0107-one-market-format-for-every-kind.md) (one bundle
format for every kind) and [ADR 0435](0435-an-install-never-takes-an-id-the-desk-holds.md) (an install
never takes an id the desk holds). Takes the "release-signed path" that
[ADR 0836](0836-code-apps-install-from-a-market-whose-signature-the-desk-checks.md) leaves to official
apps.

## Context and Problem Statement

Every package carries every app under `apps/` as files beside the shell. Sixteen of them (Docker,
Docker Studio, Database, API Studio, Projects, Ports, Network, Traffic, Local models, Knowledge,
Screens, Android Emulator, Astronomy, Social Studio, Image Studio, System map) are features a person
may never open; they are to leave the installer and be fetched when wanted. They are the desk's own
apps under `endue.` names, built from this repository and released with it. How does a desk get them,
and how does it know the bytes are the ones the release made?

## Decision Drivers

* A desk runs an official app only as the release that built it made it, checked with a key the desk
  already trusts
* A stolen app market key cannot put code under the desk's own names
* One commit gives the same bytes on every runner, and an app that did not change keeps its file
* No new format: what the desk already reads from a market

## Considered Options

* Bundles listed in the signed `release.json`, named by digest, built from git at the release commit
* Publish them to the app market and sign them with its key (ADR 0836)
* Keep shipping them inside every package

## Decision Outcome

Chosen option: "bundles listed in the signed `release.json`", because the updater key already
decides which desk code runs, and an app is part of the same release.

* **The list.** `scripts/release-apps.json` names the official apps: each id once (`endue.` or
  `desk.`), its folder under `apps/`, the groups a review bundles it in (`dev-tools`), and
  `installer: false` once the desk's packages no longer carry the app (left out, it is true).
* **Only apps that left the installer.** A release bakes and lists only the apps whose `installer`
  is `false`: an app the package carries is not a download yet, and a desk refuses to install over a
  built-in (ADR 0435). While every app is in the package, a release's folder holds no bundle and its
  `release.json` has no `apps`, so what a release publishes changes only when an app leaves.
* **The bundle.** Each app is a `.desk-app` (`desk-app/1`, specs/market/v0 `OfficialBundle`): its
  `app.json` as the manifest and every file a package carries for it (`appFiles`: what git tracks,
  without `tests/`), without dot files, base64, keys in one order. 16 MiB at most, as the desk reads it.
  The bake refuses an app whose bundle would hold more files than `OfficialBundle` allows (2,000, read
  from the schema), naming the app and the count, so no release lists a bundle no desk would install.
* **From git.** `scripts/release-apps.mjs bake` reads the files from git at `HEAD` (`git ls-tree`,
  `git cat-file`), never from the working tree, so line-end conversion, untracked files, mtimes and
  file order on disk change nothing. A symbolic link or a submodule in an app folder fails the bake.
* **Named by digest.** A bundle is `<id>-<sha256>.desk-app` on R2, as a GitHub asset and on disk: an
  app that did not change between two releases keeps its name, so it is uploaded and fetched once.
* **Signed by the release.** The release's `release.json` lists each bundle as a specs/update/v0
  `ReleaseApp` (version, kind, name, url, sha256, size, permissions, groups), so the updater's
  signature covers the digests. A desk installs only what its own version's `release.json` lists.
* **Baked where the packages are collected.** `scripts/release-collect.mjs` bakes the bundles into
  `dist/` beside the CEF desk's updater packages, in the job that built them from the same commit,
  with the bake's list (`official-apps.json`: each app's entry and groups) so the publishing job
  takes groups from the build's commit, not its own checkout. Two targets give the same names and
  bytes, so their merged folders hold one copy; two bundles for one id fail `check-files`. The list
  is not uploaded on its own: `release.json` carries it.
* **Where bundles live.** On the release bucket a bundle is stored once under its digest,
  `desk/apps/<id>-<sha256>.desk-app`, immutable, uploaded after the packages and before
  `release.json`, so a listed app always has its file. A key the bucket already holds is not
  uploaded again (`aws s3api head-object`, asked for every bundle before anything is uploaded; any
  answer but found or not found stops the release): the digest in the key makes the object that is
  there the same file. Removing a build (`remove --version`, canary pruning) deletes only
  `desk/releases/<version>/` and never reaches `desk/apps/`. The bucket's `release.json` gives each
  bundle's url as `<base>/apps/<id>-<sha256>.desk-app`.
* **A tag holds its own copy.** On a GitHub release the bundles are assets of the tag, uploaded
  after the packages and before its `release.json`, whose urls point at that tag
  (`https://github.com/<repo>/releases/download/v<version>/<id>-<sha256>.desk-app`). Assets cannot
  be shared across tags, and `release-macos.yml` publishes a tag with no bucket credentials, so one
  release page holds everything an offline install needs. Only the bucket deduplicates; a desk never
  fetches a bundle it already has, because it compares digests.
* **Not in the sums.** Bundles are not in `SHA256SUMS` or the build provenance: their digest is
  their name and is signed in `release.json`.
* **Not through the app market.** The market's key signs community apps and installs no `endue.` or
  `desk.` id (ADR 0435, ADR 0836). Signing official apps with it would let one stolen market key
  replace the desk's own apps, and would tie an app to a market's review instead of the commit it
  was built from.

### The carry floor

A release that lists official apps leaves them out of its packages, so a desk that takes it keeps
them only if it carries its official apps over the update. The list names, once, `carryFrom`: the
lowest version that does, a SemVer without `v`, left out until it exists. The bake writes it into
`official-apps.json`, so a release folder says it for its own commit and never for a later
checkout's. `scripts/release-min-from.mjs` floors the release's `minFrom` at it whenever the release
lists an app: none given becomes `carryFrom`, a lower one is refused, a higher one is kept. A release
that lists an app without `carryFrom` is refused, and the list's check refuses an `installer: false`
app without it. An older desk first moves to a build at or above `carryFrom` (the stepping stone),
as any `minFrom` makes it do.

* **The scripts, not the workflows, enforce it.** The workflows pass `min-from` from a dispatch
  input or a variable, which a person can forget or mistype. The scripts write every
  `release.json`, for the bucket and for a tag alike (`releaseFromDist`), so a build that drops apps
  cannot ship without the floor whatever the workflow passes, and the rule is tested with the rest
  of the release scripts.
* **One `carryFrom` serves every channel.** Versions order as SemVer, as the updater orders them
  (`crates/desk-update` `policy`): a canary `X.Y.Z-pre.N` is below the line's candidates
  `X.Y.Z-rc.N` and its final `X.Y.Z`. The first canary with the carry-over is the floor; a beta or
  stable desk reaches it through the line's candidate or final, which carry the same code. A floor
  per channel would be one more value to keep in step and to get wrong.
* **Checked by hand once.** Before the first build that leaves apps out, the two-hop update smoke
  runs over a build before the stepping stone, the stepping stone and that build, and fails when an
  official app is missing after a hop (`docs/releasing.md`).

### The package reads the same list

A package leaves out exactly the apps a release bakes. `scripts/cef-package/apps.mjs` `stageApps`
reads `scripts/release-apps.json` of the checkout it packages, runs the list's own check, and stages
every app git tracks under `apps/` (`appFiles`, without `tests/`) except the folders whose app has
`installer: false`. The bake reads the same file at the same commit, so an app is in the package or
on the release, never in both and never in neither, and taking an app out is one edit to the list.

* **One source.** The list is read by its field, never by ids written in the packaging code. A
  second list for the package could drift from the bake's and ship an app twice or not at all.
* **One commit.** The package is built from the same checkout as the bundles beside it in `dist/`,
  so the list both read is the same file. A list that takes an app out without `carryFrom`, or with
  a wrong one, stops the package as it stops the bake.
* **No silent typo.** A folder the list takes out that git does not track under `apps/` with an
  `app.json` stops the package and is named: otherwise the package would still carry the app.
* **Development is unchanged.** `just dev`, the app e2e and the motion gate point `DESK_APP_DIRS`
  at `apps/` and read no list, so every app stays built in there.

### Consequences

* Good, because official apps are as trustworthy as the desk build that lists them, with no new key.
* Good, because a bake is reproducible: anyone can check a published bundle against the commit.
* Good, because unchanged apps cost nothing in the next release.
* Bad, because an official app changes only with a desk release; a fix to one app needs a release.
* Bad, because an official bundle holds 2,000 files at most (`OfficialBundle`, ADR 0861; a market's
  `AppBundle` holds 500): Database holds 881 today, and an app that grows past the limit fails the
  bake until its files are packed into fewer.
* Bad, because bundles no release lists any more stay on the bucket (about 30 MB for a release in
  which every app changed); collecting them is a later decision.
* Neutral, because no workflow file changed: the bake runs inside `release-collect.mjs`, which every
  release build already calls. A maintainer may add `dist/*.desk-app` to the provenance subjects and
  a `node scripts/release-apps.mjs verify dist` line to `release-dry-run.yml`; neither is needed.

## More Information

`scripts/release-apps.mjs` (`bake --out <dir> [--release]`, `verify <dir>`),
`scripts/release-apps.json`, tests in `scripts/release-apps.test.mjs`; the carry floor in
`scripts/release-min-from.mjs`; what a package leaves out in `scripts/cef-package/apps.mjs`, tests
in `scripts/cef-package-apps.test.mjs`. The release steps:
`scripts/release-collect.mjs` (the bake), `scripts/release-manifest.mjs` (`check-files`,
`release`), `scripts/release-publish.mjs` (the bucket), `scripts/github-upgrade-path.mjs` and
`scripts/publish-upgrade-path.sh` (a tag), with their tests. The `ReleaseApp` format is in
`specs/update/v0/release.schema.json`.
