---
status: accepted
date: 2026-12-19
decision-makers: Team endue
---

# Official apps install only from the desk's own signed release list

Amends [ADR 0843](0843-no-market-installs-one-of-the-desks-own-names.md) (no market installs one of the
desk's own names). Keeps [ADR 0435](0435-an-install-never-takes-an-id-the-desk-holds.md) (no install
takes a built-in's id) and [ADR 0836](0836-code-apps-install-from-a-market-whose-signature-the-desk-checks.md)
(the signed markets) as they are.

## Context and Problem Statement

ADR 0843 keeps every `endue.` and `desk.` id from every market, so an official app that is not built
in cannot be installed at all. Each release now publishes, in its signed `release.json`
(`specs/update/v0`, `desk.apps`), the official apps built with it: id, version, kind, bundle URL,
sha256, size and the permissions each asks (#1803). The Database app is one, and it holds more than the
500 files a market's `.desk-app` may. Where may a desk take an official app from, and what must it
check before the app lands under one of the desk's own names?

## Decision Drivers

* The desk's own names keep meaning the desk's own apps: what the person gave one stays with it
* No new key and no new trust: the release is already signed with the updater key
* The person reviews and installs an official app the way they install any market app
* A refused or interrupted install leaves what was installed as it was

## Considered Options

* The official list of the desk's own release, checked with the updater key
* A signed market for official apps, with a key of its own
* The endue index, with the desk's own names allowed for it

## Decision Outcome

Chosen option: "the official list of the desk's own release, checked with the updater key", because
the release already carries the list under the signature the desk trusts for its own code, and a list
tied to the desk's version cannot offer an app built for another one.

* `Core::with_official_apps` gives the core the updater key, the desk's version, the updater's origin
  and a transport. Without it nothing official is listed and nothing else changes.
* market.list lists the list's apps before every market, `verified`, with the list's URL as their
  market, publisher `endue` and licence `Apache-2.0`. A list that cannot be had (offline with no kept
  copy, another key, another version, a permission the desk cannot read) is a problem with its reason;
  the markets list as before.
* The list is read only through `desk_update::official`, which checks the signature before it reads
  a byte. It is kept with its signature and the URL it came from under the market folder's
  `.market/official/<version>/` and checked again, as a fetched one is, each time it is read; a kept
  copy that fails is fetched again.
* app.install of a listed id needs every listed permission accepted, downloads the bundle through the
  transport and takes it only with the listed size and digest, read as `OfficialBundle`
  (`specs/market/v0`, up to 2,000 files; a market's `AppBundle` stays at 500), with a manifest that is
  the listed id, version and kind and declares exactly the listed permissions. It lands through the
  landing every market install uses. An installed copy with the listed digest is not downloaded again.
* Amendment to ADR 0843: an `endue.` or `desk.` id that is not built in is installed only from the
  official list of the desk's own release. `id_free_for_market` is unchanged, so every market, also one
  named in `app.install` for an id the official list holds, still refuses the desk's own names; the
  official path has its own guard, `id_free_for_official`: no built-in's id, and the id free or held by
  an earlier official install in the same folder.
* The record of an official install is a market record with `official` set to the desk version whose
  list installed it; apps.lock shows it as `url:<bundle URL>` and app.remove takes it with its grants.

### Consequences

* Good, because the desk's own names gain one way in, signed by the key that already signs the desk.
* Good, because the list is the desk's own version's, so a list for another version is refused.
* Bad, because an official app updates only with the desk: a fix to one ships as a release.
* Neutral, because the start loads an official install only through the check below (#1825); before it,
  a restart left an official install's folder and record on disk and did not load it.

## Amendment (#1825): the start check and the served-file check

An official install loaded until the desk restarted, because ADR 0843's start rule leaves every `endue.`
and `desk.` folder out. Its record and folder hash (ADR 0836) live beside the app, so a program that can
change the app can write a new hash: they cannot be what lets an official app load.

* The install keeps the bundle as downloaded at `.market/official/bundles/<id>-<sha256>.desk-app`, named
  as the release names it. A reinstall or an update removes the bundle the app no longer uses, and
  app.remove removes the app's bundles with it.
* At start (`install_market_apps`) a market folder whose declared id or folder name is `endue.` or
  `desk.` goes to the official check (`core_official_start.rs`) when the desk has an official source and
  no built-in holds the id; otherwise ADR 0843's rule leaves it out as before. It loads only when all of
  these hold: its folder is named for the id it declares; the kept `release.json` of the running desk
  version passes `desk_update::official::Lookup::reread` (the updater key's signature, the version, every
  listed app's checks); the list names the id; the kept bundle has the listed size and sha256; read as
  `OfficialBundle`, its manifest is the listed id, version and kind with exactly the listed permissions;
  and the folder holds exactly what landing that bundle writes (`app_landing::landed_files`, the one
  function the landing writes with): every file, `app.json` as the landing serialises the manifest
  included, with the same bytes, none missing and none added. The record has to say the official list
  installed the app; that only narrows.
* The folder comparison (`official_folder.rs`) walks the folder without following links. A link of any
  kind fails, so does anything that is neither file nor folder, a folder no landed file needs (an empty
  one included), and a name that is not the landed path byte for byte (a name differing only in case
  fails too: the disk reports the name as stored). The one added file it lets be is a plain file named
  `.DS_Store`, which Finder leaves in a folder a person looked at: no bundle has a dot file, so it is
  never served, and nothing reads it. Every other added file fails.
* The registry takes the app in as the manifest the check read from the bundle's own bytes (the landed
  `app.json`, validated as every `app.json` is; `Core::install_app_as`), not as whatever the folder's
  `app.json` holds a moment later: one swapped between the check and the install never loads.
* The check takes only `ui` and `view` apps, without a native program, and app.install refuses any
  other kind before anything lands. Their code reaches a page only through `Core::app_file`. A pack's
  nested apps are read from its folder by the registry, and a connector's, a logic app's, a tool's and
  a native app's code by other hosts; those kinds wait until their readers take verified bytes too. All
  sixteen apps `scripts/release-apps.json` will name are `ui` apps.
* The permissions an official app gets at start are the verified list's, whatever its record says.
* An app that fails is not installed for this run: no commands, no process, no grants. The desk logs one
  line with the app and the reason; market.list shows the entry as not installed (`update` when the list
  names another digest than the one installed) with a problem naming the app and the reason. Its folder,
  record and kept files stay for a reinstall to replace.
* The start makes no network request. With no kept list that passes, every official app is left out;
  when market.list reads the list later in the run, those apps are checked then and loaded when they
  pass. After a desk update an app whose digest the new version's kept list still names loads without a
  download (the updater keeping the next version's list is a later task).
* The check holds, in memory, the sha256 of every file of an app that passed, by path. Only the check
  sets it (at start, when a waiting app is checked, and after app.install lands); app.remove clears it.
  `Core::app_file` for such an app reads the file, hashes it and answers the bytes only when they are
  the bundle's for that path; a changed file, an added one or a path the bundle lacks is refused for as
  long as the desk runs. An official-named app that did not pass is not installed, so nothing of it is
  served. Every other app is served as before, after one map lookup. A file watcher's change to a passed
  app is not reloaded.
* `Core::passed_official_check` answers whether an app passed in this run. No bridge field carries
  it.

Neither check trusts anything the desk wrote itself: the record, its folder hash and its permissions,
apps.lock and the registry are all writable by whoever can write the app's folder. The root of both is
the updater key's signature over the kept `release.json`, checked again at every start; the kept bundle
counts only because its size and sha256 are the ones that list names, and it alone defines every file.
This costs about the apps' size again on disk; a list carrying a digest per file (a change to
`specs/update/v0`) would remove the copy.

Measured on the task's Linux build machine (4 vCPU Intel Xeon at 2.1 GHz, shared with other work, the
dev profile: `desk-core` at opt-level 1, its dependencies at 2), with the sixteen apps
`scripts/release-apps.json` will name built into bundles from this repository's app folders (tracked
files without tests and dot files: 1,825 files, 22.1 MB landed, 29.3 MB of bundles kept): a start of
the market folder with the check took 183 to 310 ms over twenty-five runs in three sittings (medians
of 195, 220 and 290 ms as the machine's load changed); installing the same sixteen folders with no
check took 65 to 103 ms in the same sittings, so the check adds about 130 to 200 ms there, mostly
reading and hashing the bundles and folders and validating the bundles against their schema.
`measures_the_start_with_sixteen_official_apps` in `crates/desk-core/tests/official_start.rs` (ignored;
run with `-- --ignored --nocapture`) repeats it. No threshold is set.

Open: hot reload of an official app's folder, trusting an official app as a built-in is trusted (decided
in [ADR 0862](0862-an-official-app-that-passed-the-check-is-the-desks-own.md), #1832) and the
updater keeping the next version's list and bundles are later tasks (the source is wired since #1828), and so are official packs and official apps of the kinds the check does not take yet.
Whatever reads a file of a `ui` or `view` app other than through `Core::app_file` (the entry's and a
theme's files are looked for, not read, when the manifest is validated) reads the folder the start
checked, without the served-file check.

## Amendment (#1828): which desks have an official source

* A desk has an official source exactly when its boot has an updater (`BootInput.updater`): the shell
  makes one when the desk was installed from a release package. `desk_boot::market::with_markets` gives
  the core the updater's key, version, origin and transport (`Updater::official_source`, which exposes
  nothing else of the updater) before the market folder's apps load. A development build (`just dev`)
  has no updater, carries every app under `apps/` and has no official source; nor has a desk that holds
  an updater key but was not installed from a package, because the shell makes it no updater and the
  shell is not changed here. Giving such a desk a source is a change in the shell.
* The start's order is unchanged (`desk_boot::market::install_apps`): built-ins, development apps, then
  the market folder with the official check, so a built-in still wins over an official folder of its id.
* The list is read where the updater reads: `Lookup::at(origin)`. endue's GitHub releases look at the
  tag, then the bucket; any other origin, such as an `http://` one on this machine for a rehearsal
  against a local file server, is the only place looked.
* A bundle's download is bounded: `Official::download` asks the transport
  (`Transport::download_at_most`) for at most the listed size and one byte. `Https` stops reading once
  the body runs past the limit (and refuses a declared length past it before reading), so a wrong or
  hostile server cannot make the desk hold a gigabyte before the size check refuses it; the default body
  of the method, for other transports, downloads and then measures. The size and digest checks stay.
  The updater's own downloads keep `MAX_ARTIFACT`.
* A list that could not be had is not asked for again for a minute (`core_official_minute.rs`):
  market.list names the same problem meanwhile and makes no request, so a desk offline or behind a
  refusing origin does not ask on every listing. The minute is held in memory only, so a restart asks
  at once; a kept copy that passes is still read at once, and app.install of an official id asks again
  whatever the minute. A minute is long enough to keep a market screen's repeated listings from
  repeating the request and short enough that a person who reconnects sees the list soon; it is no
  measured threshold. Tests let it pass through a seam that exists in debug builds only.
* `DESK_UPDATER_PUBKEY` and `DESK_UPDATE_URL` govern the official apps too.

## More Information

`crates/desk-core/src/core_official.rs`, `install_guard.rs` (`id_free_for_official`),
`marketplace.rs` (`read_official_bundle`), `crates/desk-update/src/official.rs`,
`specs/market/v0` (`OfficialBundle`). Tests: `crates/desk-core/tests/official_apps.rs`. Issue #1820.
The start and served-file checks: `crates/desk-core/src/core_official_start.rs`, `official_folder.rs`,
`app_landing.rs` (`landed_files`), `apps/install.rs` (`install_as`); tests
`crates/desk-core/tests/official_start.rs`. Issue #1825.
The source at boot: `crates/desk-boot/src/market.rs`, `crates/desk-update/src/updater/mod.rs`
(`official_source`), `ports.rs` and `https.rs` (`download_at_most`), `core_official_minute.rs`; tests
`crates/desk-boot/tests/official_source.rs`, `crates/desk-update/tests/official.rs`, `https.rs`,
`updater.rs`, `crates/desk-core/tests/official_minute.rs`. Issue #1828.
