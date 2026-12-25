---
status: accepted
date: 2026-12-23
decision-makers: Team endue
---

# A market app keeps the version an update replaced, to go back to

Builds on [ADR 0061](0061-safe-mode-and-quarantine.md) (a UI app whose frame fails three starts in a
row is quarantined), [ADR 0836](0836-code-apps-install-from-a-market-whose-signature-the-desk-checks.md) (a signed market's withdrawn list turns a
version off) and [ADR 0861](0861-official-apps-install-only-from-the-desks-own-signed-release-list.md)
(official apps install only from the desk's release list).

## Context and Problem Statement

An update of a market app replaces its folder. When the new version is bad, the desk has nothing to go
back to:

* A version that fails to start is quarantined after three starts (ADR 0061). The person is left with
  the app off and no way to get the version that worked, short of finding it on the market again. The
  market may not list it any more.
* A version that starts but is worse leaves the same choice: keep it or remove the app.

The market cannot be asked for the old version either. Its index lists one version per app, and the
desk may be offline. Automatic updates (planned next) make this sharper: an update the person did not
press can break an app they rely on.

How does the desk go back after a bad update, by itself when the new version cannot start, and by the
person's hand, without going back to a version that must not run?

## Decision Drivers

* No network to go back, and no market's help
* Never a version its market withdrew
* Bounded: one kept version per app, gone with the app
* Official apps follow the desk's release list, which already says which version a desk runs
* The version gone back from must not come straight back as an offered update (or an automatic one)

## Considered Options

* Keep the replaced version on disk, one per app, and put it back on `app.go_back`
* Keep the replaced version's bundle bytes and land them again
* Download the previous version again from the market when going back

## Decision Outcome

Chosen option: "Keep the replaced version on disk", because only it works offline and without the
market. Keeping the bundle bytes would work offline too, but the desk would have to land them again,
and a bundle is not what the person ran: the folder is, and its hash is already recorded (ADR 0836).
Downloading again needs the market to still serve that version, which an index of latest versions
does not promise.

* **What is kept.** `app.install` over a market app of another version first copies the folder
  installed into the market folder's hidden `.previous/<id>/`, with its record as `<id>.json`. The copy
  is put in place only once the new version landed; when the new one does not land, the copy goes.
  Nothing is kept when:
  * the app is official (its record names a desk version);
  * its market withdrew the version installed;
  * its folder no longer matches the hash it landed with;
  * the same version installs again.
* **One per app.** A newer update replaces the kept version. `app.remove` takes it with the app.
* **Withdrawn.** When a signed market's withdrawn list is read (every `market.list`), a kept version
  whose bundle it names is dropped. `app.go_back` reads the list again (or the copy last served)
  before it puts anything back, and refuses a withdrawn version with `permission_denied`.
* **Going back.** `app.go_back { app, scope }` (`app:manage`) puts the kept folder back in place of the
  installed one, after checking its hash. The record becomes the kept version's, so the app gets the
  permissions that version was given and loses what the newer one added. It answers the app, `from`
  and `to`. It is `not_found` when nothing is kept, and `permission_denied` for an official app.
* **Not offered again.** The record keeps `back_from`, the version gone back from. `market.list`
  answers `installed`, not `update`, while the market lists that version, and `update` again once it
  lists another. Going back by hand holds it back too: otherwise an automatic update would take the
  app forward at once.
* **The listing.** `MarketListing.previous` names the version kept, for an installed app that is not
  official.
* **By itself.** When the quarantine takes a version off (the third failed start in a row), the runtime
  asks the core to go back (`start-back.ts`). When one is kept, the app goes back, its quarantine lets
  go, and a notice in the desk's language names the version it went back to and the one that failed.
  When none is, the quarantine notice is as before.
* **By hand.** Settings › Market shows "Go back to 1.2.0" on such a row. It asks first, saying the
  version installed is not offered again until a newer one comes out.

### Consequences

* Good, because a bad update no longer leaves the person with an app that is off and no way back.
* Good, because going back needs no network, and never brings back a withdrawn version.
* Good, because the version gone back from does not return as an update until there is a newer one.
* Bad, because each updated app holds a second copy of its folder on disk. Market bundles are small,
  and the copy goes with the app.
* Bad, because the app's data is not rolled back. A newer version that changed its stored data leaves
  it changed for the version put back.
* Neutral, because a version that starts but fails later is not caught by itself: the quarantine
  counts failed starts only. The person can go back by hand.

### Confirmation

* `crates/desk-core/tests/market_back.rs`:
  * keeping, one per app, going back with its own permissions;
  * the version gone back from as no update until a newer one;
  * removal, a withdrawn, changed or official version, and `app:manage`.
* `packages/runtime/src/start-back.test.ts`: the third failed start goes back, or keeps the
  quarantine notice when nothing is kept.
* `packages/runtime/src/settings-ui/market-back.test.ts`: the row's Go back and its question, in every
  language.
* `packages/runtime/e2e/market.spec.ts`: going back on the views page.

## More Information

The spec change is additive: `app.go_back` (`AppGoBackRequest`, `AppGoBackParams`, `AppGoBackResult`)
and `MarketListing.previous` in `specs/bridge/v0/market.schema.json`.
