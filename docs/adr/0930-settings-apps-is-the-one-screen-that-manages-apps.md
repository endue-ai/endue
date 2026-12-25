---
status: accepted
date: 2026-12-24
decision-makers: Team endue
---

# Settings › Apps is the one screen that manages apps

Supersedes part of [ADR 0187](0187-a-start-names-a-run-that-did-not-quit-the-apps-it-holds-and-the-settings-it-skips.md)
(⇧⌘X opened the Apps list). Builds on [ADR 0107](0107-one-market-format-for-every-kind.md)
(Settings › Market), [ADR 0862](0862-an-official-app-that-passed-the-check-is-the-desks-own.md)
(the installer's and the official list's apps), [ADR 0912](0912-a-market-app-keeps-the-version-an-update-replaced-to-go-back-to.md)
(Go back) and [ADR 0914](0914-market-apps-update-by-themselves-when-nothing-changes-for-the-person.md)
(how an app is updated).

## Context and Problem Statement

Apps were managed in three places. Settings › Apps and ⇧⌘X led to the Apps list (`endue.sidebar`),
which only turned apps on and off. Getting, updating, going back and removing were in Settings ›
Market. What the person never saw anywhere was where an installed app came from (the desk's own,
the release's official list, a market, Eris, a development folder) and when and why its version
came: installed by the person, by Eris for their words, by an automatic update, or put back.

The person asks "where did this app come from, and can I get rid of it?" and had no one place to
answer it.

## Decision Drivers

* One screen answers, for every installed app: on or off, where it came from, its version, when and
  why that version came, what it may do, and update, go back, pin and remove where they apply
* The way back to turning apps on cannot itself be turned off (ADR 0187)
* One way to update, go back and remove: the market's own review and question, not a copy
* The core says where an app came from; the runtime does not guess it from ids
* Only the desk's own runtime may say an install was Eris's or automatic

## Considered Options

* Settings › Apps lists every installed app with its detail; app.list says origin and installed
* Grow the Apps list app (`endue.sidebar`) into the manager
* Add an Installed tab to Settings › Market

## Decision Outcome

Chosen option: "Settings › Apps lists every installed app", because Settings is the runtime's own
window: it is there when every app is off, in safe mode and with the dock and the palette off, so ⇧⌘X
needs nothing turned on first.

* **What app.list says.** `AppInfo` gains `origin`: `base` (the installer's, ADR 0862), `official`
  (an app of the release's list the check holds, or a market record that names the list), `market` (a
  market record, or a pack's nested app in the market folder), `made` (the local apps folder, an app
  Eris made with app.save) and `developer` (any other folder). It gains `installed {at, why?}` for a
  market or official app whose record kept them, and `at` alone for a made app (when its manifest was
  saved). `why` is `release` (the release carried it or its list installed it), `person`, `eris`,
  `automatic` (ADR 0914) or `back` (app.go_back). A record from before this keeps neither, and says
  no `installed`.
* **Who says why.** `app.install` gains `why` (`person`, `eris`, `automatic`). The core keeps `eris`
  or `automatic` only from the caller `desk`, the runtime; any other caller's install is kept as
  `person`. The runtime says `automatic` for the automatic update, and `eris` for Eris's update and
  for her official install; the person's press on a missing app's button says nothing, so `person`.
* **The list.** Settings › Apps first lists every installed app by its window's name, each row
  saying where it came from, its version, an update its market offers and why it is off (off, held
  off for this start, did not load), with its switch (`app.setEnabled`). The window's search finds an
  app by name or id. Eris's tools and every enabled app's settings follow, as before; the row that
  led to the Apps list is gone.
* **The detail.** A name opens the app's detail: its switch; where it came from, with the market's
  host or the folder; its version and an update offered; when and why that version came; and what it
  may do now, each grant since when (`perm.list`). An app a market lists keeps Settings › Market's
  own buttons and question through one shared control (`market-control.ts`): Update with the review
  of what it would be allowed and the bundle reviewed (ADR 0863), Go back (ADR 0912), Remove, and the
  Updates choice that pins it (ADR 0914). A made app, or a market app its market no longer lists, is
  removed after a question that says its folder goes for good. The installer's app says it can be
  turned off, not removed; a folder's app names the folder to remove.
* **⇧⌘X** opens Settings › Apps from any desk, through `desk.settings.apps` ("Manage apps"), a command
  of its own as `desk.settings.keyboard` and `desk.market.open` are, so the keyboard list never names
  it beside ⌘, as "Open settings". The Apps list stays a quick list of switches, and its status line
  names the key and Settings › Apps.

### Consequences

* Good, because one screen answers where every app came from and what it may do, and does every act
  on it.
* Good, because the market's review and question are the same code in both screens, so an update
  from Settings › Apps asks what an update from the Market asks.
* Good, because ⇧⌘X works when every app is off, since Settings is the runtime's.
* Bad, because the list is long (every app, the desk's own included); the window's search narrows it.
* Neutral, because an app installed before this desk says where it came from but not when.

### Confirmation

`crates/desk-core/tests/app_origin.rs` pins each origin, when and why for an install, an update, an
automatic update and going back, that only the runtime says `eris` or `automatic`, a pack's nested
app and a record from before. `crates/desk-core/tests/carry_in.rs` pins `release` for a carried
app. `packages/runtime/src/settings-ui/apps-manage.test.ts` pins the list, the switch and its
failure, the detail, the market's update and Updates choice, a made app's question, the installer's
and a folder's notes. `packages/runtime/e2e/settings-apps.spec.ts` pins ⇧⌘X, the screen in Korean
and its layout at 360px in light and dark; `packages/runtime/e2e/market.spec.ts` pins the market
detail's buttons at 360px.

## Pros and Cons of the Options

### Grow the Apps list app into the manager

* Good, because the list is already where apps are turned on and off
* Bad, because it is an app: it can be off or fail, and the way back must not be (ADR 0187)
* Bad, because the market's review would be written twice, once in an app over the public bridge

### An Installed tab in Settings › Market

* Good, because the market's actions are already there
* Bad, because the desk's own apps, made apps and folders' apps are not the market's, and turning
  apps on and off would still live elsewhere
