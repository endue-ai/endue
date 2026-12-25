---
status: accepted
date: 2026-12-19
decision-makers: Team endue
---

# The core names the official apps a desk had from its previous apps.lock

Builds on [ADR 0079](0079-desk-folder-yaml-data-folder-json.md) (apps.lock),
[ADR 0861](0861-official-apps-install-only-from-the-desks-own-signed-release-list.md) (official
installs from the signed release list),
[ADR 0862](0862-an-official-app-that-passed-the-check-is-the-desks-own.md) (the start's official
check) and [ADR 0864](0864-an-update-carries-the-official-apps-the-desk-holds.md) (the carry).

## Context and Problem Statement

Once a release's installer leaves official apps out (ADR 0860), a desk installed over an older one
starts without apps the person had and used. The carry (ADR 0864) brings back what the updater held,
but only on a desk the updater brought; an installer run over the old desk carries nothing. The
first start of that version is the only moment the desk can still tell what it had: from then on
apps.lock names only what this run holds, and nothing else on disk says an official app was there.
The desk needs, at that start and offline, the list of the official apps it had and lacks, so that
the runtime can offer them back in one review (part two). Which trace says what the desk had, what
counts as had, and where is the list answered?

## Decision Drivers

* Worked out without the network, at a start that may be offline, and before the person asks
* No new file: older desks have only what they always wrote, and the list must come from that
* An app the person turned off or removed is never offered back
* The answer reaches the runtime on a method it already calls, and changes nothing for a desk that
  lost nothing

## Considered Options

* The previous run's apps.lock, read once when the core is given it, answered on `app.list` as `lost`
* A field on `market.list`'s official entries
* A record the runtime keeps of the official apps it saw installed
* A new bridge method, or a field on the boot's start message

## Decision Outcome

Chosen option: "the previous apps.lock, answered on `app.list`", because every desk since ADR 0079
writes the lock with each app's id and source, the core is given it before anything can rewrite it,
and `app.list` is local.

* `with_lock_file`, the first thing the boot gives the core after `Core::new`, reads the file once as
  it stands with `lock::parse`. A missing file, one that is not a file, larger than 1 MiB, not text,
  not YAML, of a newer version or not the schema's shape counts as no previous lock. How and when the
  lock is written does not change.
* `install_at_start`, once its installs return and before the hashing thread starts, works the list
  out once. A line is had when its id is under `endue.` or `desk.`, is an id an app can have (the
  spec's `AppId`), and its source is `builtin` (the installer's) or `url:` (an official install's; a
  market app's id is never the desk's own). A `folder:` line is a development or saved app and is
  never had. A had app is lost when the registry does not hold it after the start's installs (on or
  off, failed or not), the official check neither left it out nor keeps it waiting
  (`official_kept_out`: it has a folder and comes back without a download), and the person did not
  turn it off.
* Turned off is the choice `apps.json` keeps for the id, not the lock's `enabled`: eight official
  apps are autoload and stay off in the lock until they first activate, which is not the person's
  choice. An official app removed with `app.remove` left the lock at once; an installer's app cannot
  be removed, only turned off.
* A desk without an official source (a development build), a first start and a lock that names none
  have no lost apps. Duplicate lines count once; the list is sorted by id and holds at most 256.
* `app.list` answers `lost`, the lost apps the registry still does not hold, absent when there are
  none (`specs/bridge/v0/apps.schema.json`). An app the registry takes later in the run (a review,
  the official check of a list read later) leaves it for good; removing it again does not bring it
  back.
* The lock the start writes says what the registry holds, so the next start names nothing. Keeping
  the list across starts, and filtering it by the build's catalog (ADR 0866), is the runtime's.
* The carry installs before the list is worked out, so an app it carried is never lost; an app it
  refused (its list asks for more than it held) is lost, and the review offers it.
* An app that comes back through an official install finds its settings, its store and its on/off
  choice under its id. Its lasting grants do not come back: `install_official` revokes every grant of
  the id before the check grants the list's, so what the person allowed it `always` is asked again.

### Consequences

* Good, because every desk that ever wrote apps.lock gives the list, offline, with no new file.
* Good, because nothing is offered that the person turned off or removed, or that comes back by
  itself from its folder.
* Good, because `app.list` is unchanged for a desk that lost nothing, and older callers ignore the
  optional field.
* Neutral, because every `app:manage` holder sees `lost`; it names only the desk's own ids, and those
  holders already see every installed app.
* Bad, because the list lives one run in the core: the runtime keeps it in its store (Offering them
  back, below), and a desk whose store is lost loses it.
* Bad, because `always` grants are asked again after the app comes back.
* Bad, because a carry that failed for the disk names its app lost for one start, though the next
  start lands it.

## Offering them back (#1848)

The runtime keeps the list and offers it once per start, in one review, and never on its own.

* **The kept list.** `official/lost.ts`, installed by `installStart`, reads `app.list` (scope
  `app:manage`) and the store's `official.lost` once, at the first listing of the apps. The list it
  keeps is the stored ids and `lost` together, only the ids the build's catalog lists (ADR 0866), in
  the catalog's order, without any id `app.list` holds now, on or off. It is written back as
  `{ apps, never? }` when it changed; a stored value of another shape counts as an empty list, and
  a read that fails shows and writes nothing for that start. The store is what carries the list to
  the next start, because the core names the apps only once.
* **The notice.** While the list is not empty and `never` is not set, one status-line notice
  (`caller: desk`, `info`, ADR 0061) names the apps by their catalog names in the desk's language,
  three at most and "and N more" (`someText`), and offers Get them, Not now and Don't ask again. No
  name comes from a market, a publisher or the core. It shows after the first run's window has
  opened and gone (or at once where the first run is not on), once per start, not after Get them
  already ran in that start, and not in safe mode, which keeps the list.
* **The answers.** Each button runs `desk.apps.lost { answer }` as the person; a button of an older
  notice in the history runs against the list as it is now, never against ids written into it.
  `later` changes nothing, so the next start offers again (Dismiss means the same); `never` writes
  `{ apps: [], never: true }`, and from then on nothing is kept or offered, also for apps a later
  version loses, while Settings › Market and the launcher still offer every official app. Without an
  answer (the palette's run of its title) the command gets them. `desk.apps.lost` answers only a run
  without a caller: an agent, an app, a routine and the desk's own apps are refused before anything
  is read or written. It is no agent's tool.
* **No network before Get them.** Until then the module calls `app.list`, `store.get` and
  `store.set` and nothing else, so an offline desk shows the notice the same way. Get them runs
  `desk.market.get { apps }` with the kept list (ADR 0865, "Installing a group"): Settings › Market
  opens at one review of exactly those apps, made of the release's own listings, whose Install is
  the only yes, pinned as every group review is. With an empty list it opens Settings › Market.
  The notice itself downloads, installs and grants nothing.

## More Information

Issue #1847 (part one of two: part two is the runtime's card and Settings › Market's review of
exactly those apps). Tests: `crates/desk-core/tests/official_lost.rs` and the unit tests in
`crates/desk-core/src/core_lost.rs`; vectors `specs/bridge/v0/vectors/valid/app-list-result-lost.json`
and `specs/bridge/v0/vectors/invalid/app-list-result-lost-not-an-id.json`. Part two (#1848):
`packages/runtime/src/official/lost.ts` with `lost.test.ts`, and Settings › Market's review in
`settings-ui/market-had.test.ts` and `market-get.test.ts`.
