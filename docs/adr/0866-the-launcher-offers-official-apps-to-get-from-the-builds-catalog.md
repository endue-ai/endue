---
status: accepted
date: 2026-12-19
decision-makers: Team endue
---

# The launcher offers the official apps to get from the build's catalog

Amends [ADR 0829](0829-the-launcher-shows-everyday-apps-and-finds-the-rest-by-name.md) (the
launcher's two parts) with a third, and builds on
[ADR 0860](0860-official-apps-ship-as-release-signed-digest-named-bundles.md) (the official apps
and the release list) and
[ADR 0865](0865-the-market-says-who-signed-an-entry-from-the-key-never-from-its-words.md)
(`desk.market.get`, the detail and the groups in Settings › Market).

## Context and Problem Statement

The launcher listed and found only what `app.list` answers: the installed apps. Once official apps
leave the installer (ADR 0860), an app a person may want, such as Docker or the developer tools, can
be neither seen nor found where apps are opened. Every build carries the catalog of the official
apps a desk can download, with each one's name in six languages, icon and groups, and Settings ›
Market opens at an app's detail or a group's row with `desk.market.get`, but nothing joined them. How
does the launcher show what can be had, without the network, without a second place to install
from, and without letting an app or a market pass itself off as the desk's own?

## Decision Drivers

* Opening the launcher to open Mail never reaches the network
* What a person reads as an official app to get follows the build's own catalog, never a name
* One place installs: Settings › Market, with its detail and its review (ADR 0865)
* The part stays short, and a desk with an older runtime keeps working

## Considered Options

* A third part, "Get more apps", from a runtime command that answers the build's catalog
* The same part from `market.list` (the network on every opening, and publishers' words)
* The catalog read by the launcher itself (the launcher is a community-format app: it reads only the
  public bridge and commands)
* Nothing in the launcher: the person goes to Settings › Market

## Decision Outcome

Chosen option: "a third part from a runtime command", because it draws offline from what the build
itself carries, and every press leads to the one place that installs.

* The runtime answers `desk.apps.official` (owner desk, no agent description,
  `packages/runtime/src/official/official-apps.ts`): each official app of the catalog with its id,
  its name in the desk's language, its icon, its group ids and whether `app.list` holds it
  (`installed`, whatever its state); and each group with its id, its name as Settings › Market says
  it (`settingsUi.market.group.*`, its id when the catalogs do not name it) and its app ids, in the
  catalog's order. It reads `app.list` and nothing else: never the network, never `market.list`.
* With nothing typed, "Get more apps" stands last, after "Every day" and "More apps": first each
  group that holds an app not installed, its tile saying how many are still to get; then each
  official app not installed that is in no group with a tile, by name; then "Browse the market". An
  app in a group that has a tile is not listed alone, so the part holds at most the groups, the
  ungrouped apps and Browse. An installed official app stays where it is today and is never here.
* What is typed goes over every official app not installed, in a group or not, after the installed
  matches. The line that says a name finds the apps without a tile counts none of them.
* Only `desk.apps.official` makes a tile to get or a group tile. An `app.list` entry whose name says
  "official", a market's entry or an app that calls itself official never gets one; it is a
  community app in "More apps" when installed. The answer's entries are checked (an app id, a name,
  group ids, `installed`) and every name is set as text. A desk that does not answer the command, or
  answers it with a failure, has no tile to get and no group tile, keeps its two parts and Browse,
  and shows no error.
* A tile to get carries the set's `download` icon at its face's corner, its name cut inside the tile
  as the others, and says "get" in words for assistive technology ("Docker Studio, get"; a group
  "Developer tools, 8 apps, get"). The arrows walk the part as the others; Escape and a press on the
  ground close as before.
* A press, or Enter, on an app's tile runs `desk.market.get { app }`, on a group's
  `desk.market.get { group }`, on Browse `desk.market.open`; the launcher goes away. Nothing
  installs from the launcher: the person reviews and installs in Settings › Market. These presses are
  not kept in Recent, since nothing was opened. A press whose command fails is said on the desk.
* The part's model is `apps/launcher/ui/get.js`, beside `model.js`; the launcher asks for the
  commands it runs by id in its manifest (`cmd:invoke`).

### Consequences

* Good, because an app that left the installer is seen and found where apps are opened, offline.
* Good, because nothing an index or an app writes can make a tile to get: the catalog comes with the
  build, as signed as the build is.
* Good, because the install stays in one place, with its detail and its review.
* Neutral, because on today's desks every official app is in the installer, so the part holds only
  Browse until a release leaves apps out.
* Bad, because the catalog is as old as the build: an app a later release adds is not offered until
  the desk updates; Browse the market reaches it.
* Bad, because a group's tile does not say which of its apps are installed; its row in Settings does.

## More Information

Issue #1839. Tests: `packages/runtime/src/official/official-apps.test.ts` (the answer, no network,
no agent description), `apps/launcher/tests/get.test.ts` (the part, groups, search, the catalog
alone) and `apps/launcher/tests/get-page.test.ts` (the page: presses, Recent, an older runtime, the
words in English and Korean, the arrows).
