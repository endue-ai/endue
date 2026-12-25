---
status: accepted
date: 2026-12-19
decision-makers: Team endue
---

# An update carries the official apps the desk holds

Builds on [ADR 0861](0861-official-apps-install-only-from-the-desks-own-signed-release-list.md)
(official apps install only from the desk's own signed release list) and
[ADR 0862](0862-an-official-app-that-passed-the-check-is-the-desks-own.md) (an official app that
passed the check is the desk's own). Keeps
[ADR 0054](0054-releases-on-r2-and-a-staging-updater.md)'s rule that the updater sends nothing
about the desk.

## Context and Problem Statement

An official app holds its id only while the kept list of the running version lists it and its kept
bundle has the listed digest (ADR 0861). After an update the desk runs a new version, whose list may
name another bundle, and the start reads nothing from the network. Without the new bundle on disk the
app is left out until the person is online and installs it again, and an app the installer carried
today may leave the installer in a later build. How does a desk keep every app it had across an
update, offline too?

## Decision Drivers

* The person keeps every app they had after the restart, without the network.
* The update sends nothing about the desk (ADR 0054): no request names what it holds.
* Nothing is trusted that the updater key did not sign; a bundle is taken whole and only as listed.
* A build is installed with its apps or not at all; a failure leaves nothing half-written.

## Considered Options

* Fetch, with the build, the bundles of the listed apps the desk holds.
* Fetch every bundle the build lists.
* Fetch nothing with the build; the new version fetches what it misses at its first start.

## Decision Outcome

Chosen option: "fetch the bundles of the listed apps the desk holds with the build", because it is
the only one that keeps the apps offline at the cost of what the desk uses.

* The updater is told what the desk holds through a port set after it is made (`Updater::hold`,
  `Held`, `HeldApp`): each app under one of the desk's own names (`endue.`, `desk.`) that the
  installer carries, with its manifest's permissions, or that passed the official check, with its
  record's digest and permissions (`Core::held_own_apps`). A turned-off app is held. The boot sets
  the port once the core is shared (`desk_boot::market::tell_held`), holding the core weakly. The
  updater asks when a build downloads, never on a schedule; one nobody told holds nothing.
* What is fetched: the chosen build's `release.json`, read and verified once by the check, is read
  again with every check of `Lookup::reread`. Of its `desk.apps`, each app the desk holds is carried.
  An official app whose held digest is the listed one is named and not fetched (its bundle is already
  kept); an installer's app, or an official one with another digest, has its bundle fetched from the
  listed `url` with `Official::download`: at most its listed size and one byte, then the exact size
  and the sha256 the signed list names. Apps the desk does not hold are not fetched.
* Where the carried files wait: in the build's folder of the updates folder,
  `<data>/updates/<version>/`: `apps/<id>-<sha256>.desk-app`, the list as read, byte for byte
  (`release.json`, `release.json.sig`) with the place it was read at (`release.json.url`), and
  `held.json` (the version and, for each held app the build lists, its id, the permissions it held
  and, for an official one, its digest). Every file is written under a temporary name and renamed.
* A build is staged with its apps or not at all: `staged.json` is written only after the artifact and
  every carried bundle are on disk and checked. A bundle that fails (the network, its size, its
  digest) fails the step as an artifact does: the reason names the app, the build's folder is
  removed, and the next check tries again. `received` and `total` count the bundles with the
  artifact.
* The clean-ups (`Updater::new`, `Stage::discard`, `Stage::put`) leave the carried files of the build
  whose version the desk runs and take its artifact and `staged.json`, as before; every other build's
  folder goes whole.
* What the next start does: see "The first start after an update" below (#1837).
* Nothing else is sent: the index and `release.json` are read as before, and the only new requests
  are the bundles' static files.

### Consequences

* Good, because an update keeps every official app the desk has, offline, and an app can leave the
  installer without leaving the desks that hold it.
* Good, because the bundles are trusted only through the signed list, as an install from it is.
* Bad, because the release's static host can see which official bundles a desk fetches, as it sees
  any download. Fetching every listed bundle would hide that at tens of megabytes per update; that
  trade is not taken.
* Bad, because a bundle that cannot be had holds back the whole build until it can.
* Neutral, because `held.json` is plain data in the data folder: a program that can write there can
  already write the desk's grants, and the next start uses it only to keep from widening what an app
  holds.

## The first start after an update (#1837)

The start takes what the update carried for the version it runs, offline, after the installer's
and the development apps and before the market folder's apps and their official check
(`desk_boot::market::install_apps`, `Core::install_carried_apps`, `core_carry.rs`). The boot tells
the core where the updates folder is with the official source (`OfficialSource::updates`, the
updater's `Config.dir`); a desk without an official source does nothing.

* The carried files are read only by the names `desk_update::carry` defines (`Carried`): the build's
  folder of the running version, its `release.json`, `.sig`, `.url`, `held.json` and the files in
  `apps/`. A link is never followed: a name that is not a plain file or folder is refused. A bundle
  is read only when it is no larger than its listed size, `held.json` up to 1 MiB, the list and its
  signature and place up to 4 MiB.
* The list counts only when it passes `Lookup::reread` as a kept list does: the updater key's
  signature, the running version, every listed app's checks. It is then kept as the running
  version's kept list (`.market/official/<version>/`) under the place the updater read it at when
  that is one of the places this desk reads its list at, else under the first of them. The place
  names the list; the bundles are named by absolute URLs, so it is a base for nothing.
* A carried bundle lands only when all of these hold: the list names it by its file name,
  `<id>-<sha256>.desk-app`; its bytes have the listed size and sha256; `held.json` is the running
  version's and names the id; each permission the list asks for the app is one `held.json` says
  it held (the comparison app.install makes of the accepted permissions, both sides read as the
  bridge's `Permission`; one that does not read refuses the bundle); the installer does not carry
  the id; nothing from elsewhere holds it (`id_free_for_official`); and the bundle is one the
  official check takes (`OfficialBundle`, a manifest that is the listed id, version and kind with
  exactly the listed permissions, a `ui` or `view` app). It lands with app.install's own landing
  (`core_official_land.rs`): the folder, the kept bundle and the record that says the list of the
  running version installed it. Nothing is granted and no grant is taken back: the app keeps its
  enabled flag, settings, stores and lasting grants, which are its id's.
* Why no review: the app was the desk's own before the update, and the list asks for it nothing
  it did not hold. An app whose list asks more is not landed: an installer's app is then not
  installed, an official one stays left out as an update, and market.list offers it with what it
  asks, for the person to review as any install.
* The official check stays the only loader. The carry-in only prepares what it reads; the check
  that follows loads each landed app from its kept list, kept bundle and folder and grants it the
  list's permissions (ADR 0861, ADR 0862). An official app `held.json` names with the listed digest
  needs no bundle: the kept list alone lets the check load it.
* Refused for good, with one log line naming the file or the id: a file the list does not name (by
  id, size or digest), a bundle whose bytes are not the listed ones, an id `held.json` does not
  name, a wider ask, a permission that does not read, an id the installer carries (the installer's
  wins), a bundle the check would not take. Retried: a carried file that cannot be read, a list
  that cannot be kept and a landing the disk refused; those keep the carried files, and what did
  land stays landed. When nothing is left to retry, the carried files go, and the build's folder
  with them once it is empty.
* Nothing lands, with one log line, and nothing is removed, when the carried list does not pass
  (another version, another key, unreadable) or `held.json` is missing, unreadable or another
  version's. A list that does not pass replaces nothing the official check needs. A list that
  passes becomes the kept list before `held.json` is read: the list is the release's word and
  `held.json` only the desk's, so an official app whose bundle did not change loads offline even
  when `held.json` does not read.

The limit: `held.json` is the desk's own word, plain data in the data folder. A program that can
write it can already write the desk's grants and an official app's folder and record, so it is no
new way in; it can only make the carry-in land an app the signed list names, with no more than the
list asks, as the person could install it from market.list. Without it nothing lands.

## More Information

`crates/desk-update/src/carry.rs`, `updater/carry.rs`, `updater/steps.rs` (`download_step`),
`stage.rs`, `ports.rs` (`Held`); `crates/desk-core/src/core_held.rs`; `crates/desk-boot/src/market.rs`
(`tell_held`). Tests: `crates/desk-update/tests/carry.rs`, `crates/desk-core/tests/held_apps.rs`,
`crates/desk-boot/tests/official_source.rs`. Issue #1836.
The first start: `crates/desk-core/src/core_carry.rs`, `core_official_land.rs`,
`crates/desk-update/src/carry.rs` (`Carried`), `crates/desk-boot/src/market.rs`. Tests:
`crates/desk-core/tests/carry_in.rs`, `crates/desk-update/tests/carried.rs`,
`crates/desk-boot/tests/official_source.rs`. Issue #1837.
