---
status: accepted
date: 2026-12-23
decision-makers: Team endue
---

# Market apps update by themselves when nothing changes for the person

Builds on [ADR 0836](0836-code-apps-install-from-a-market-whose-signature-the-desk-checks.md) (a signed
market's key), [ADR 0912](0912-a-market-app-keeps-the-version-an-update-replaced-to-go-back-to.md)
(going back after an update) and [ADR 0913](0913-the-desk-reads-its-markets-by-itself-and-tells-new-versions-quietly.md)
(the desk reads its markets by itself and tells new versions). Answers the automatic update choice
and version pin of MKT-04 in the requirements.

## Context and Problem Statement

Since ADR 0913 the desk tells the person when a market app has a new version, but every update
still needs their hand. Most updates change nothing they must judge: the same publisher ships a fix
under the same key and asks for nothing new. Asking for each of those trains people to say yes
without reading, which weakens the question that matters: a new permission or another publisher.

Which updates may install without asking, who decides it, and how does the person stay in charge of
each app?

## Decision Drivers

* Only an update that changes nothing the person must judge installs without asking
* The rule sits next to the install it allows, so no caller can widen it
* Nothing changes under the person's hands: an app in use is not replaced
* Every update installed this way is said, and can be undone
* Each app can be set to ask or to stay at its version, and one setting turns it all off

## Considered Options

* The core marks each listing `automatic`; the runtime installs those with no open window
* The runtime decides from the listing's fields
* No automatic updates: every update asks

## Decision Outcome

Chosen option: "the core marks each listing". The runtime would need the record of what was
installed (its market and publisher), which only the core holds, and a rule in the runtime is one
more place to keep in step. Without automatic updates, the questions that matter drown among the
ones that do not.

* **The rule** (`core_market_updates.rs`). `market.list` sets `automatic: true` on an app's listing
  when all of these hold:
  * a signed market's key checked it (`signer` market, `verified`);
  * it comes from the market the installed version came from, and names the same publisher;
  * its version is higher (the same version published again asks);
  * it asks for no permission the installed version was not given (`added` empty);
  * this desk can run it (no `needs`);
  * the installed version was not withdrawn;
  * the app's updates are automatic.

  Official apps follow the desk's release list and never carry it. Themes, design systems, views and
  packs do not either, because the desk does not check their windows.
* **The publisher.** An install keeps the entry's publisher in the app's market record. A record from
  before this change has none, so that app's next update asks once.
* **The runtime** (`market-auto.ts`). After each read of ADR 0913, it installs the automatic updates
  of apps with no open window, with the bundle and permissions the listing names. An app in use is
  left for a later read. Each update is noted (info) with Go back, which runs `desk.market.go-back`
  (`app.go_back`). Only the person runs Go back: from the notice, or from the palette, which with no
  app opens Settings › Market. A failed install is left to ADR 0913's notice, which asks. ADR 0913's
  notice leaves out what installed by itself and pinned apps.
* **Told as updated.** A market update and `app.go_back` now tell `app.changed` as `updated`, as
  `app.save` does for a new version (ADR 0807), no longer as `installed`. The runtime opens a window
  for an installed app, which would wake one asleep since the start or bring back one the person
  closed. An open window loads the new version.
* **Each app** (`app.set_updates`, `MarketListing.updates`). Automatic (the default), ask first, or
  keep this version (pinned: neither installed nor told, though the person can still update it by
  hand). The choice is kept in the app's market record, across updates and going back, and set from
  the app's detail in Settings › Market.
* **Off.** `desk.market.auto-update` (on by default, declared by `desk.market`) is a checkbox beside
  ADR 0913's in Settings › Market. Off, and in safe mode, nothing installs by itself, and every update
  is told.

### Consequences

* Good, because routine fixes reach the person without a question, and the questions left are the
  ones worth reading.
* Good, because the rule is in one place in the core, next to `app.install`, and the runtime only
  adds "not in use".
* Good, because a bad update goes back from its notice, or by itself once it keeps failing
  (ADR 0912).
* Bad, because a market's key now lets its publisher change code on the desk without a question,
  within what the person already allowed. The same key could already offer that code. A withdrawn
  list still stops a version.
* Bad, because an app used all day, with its window always open, never updates by itself. It is told
  instead.
* Neutral, because an app installed before this change asks once more, then updates by itself.

### Confirmation

* `crates/desk-core/tests/market_updates.rs`:
  * what lists as automatic and what asks;
  * the publisher kept;
  * `app.set_updates`: its refusals, its choice across an update and going back;
  * an update and going back told as updated.
* `crates/desk-core/tests/market_versions.rs`: an update this desk cannot run is not automatic.
* `packages/runtime/src/market-auto.test.ts`:
  * the install as listed, and its notice with Go back;
  * an app in use left for later;
  * a failed install;
  * safe mode and the setting;
  * Go back for the person only;
  * Korean.
* `packages/runtime/src/market-watch.test.ts`: pinned and self-installed updates are not told.
* `packages/runtime/src/settings-ui/market-notices-row.test.ts` and `market-updates.test.ts`: the
  checkbox and the detail's choice, in every language.
* `packages/runtime/e2e/market.spec.ts`: the checkbox, and an app's detail keeping its version.

## More Information

Spec change, additive (`specs/bridge/v0/market.schema.json`):
* `MarketUpdates`;
* `MarketListing.updates` and `.automatic`;
* `app.set_updates`.
