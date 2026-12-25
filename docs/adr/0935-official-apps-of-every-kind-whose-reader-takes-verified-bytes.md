---
status: accepted
date: 2026-12-24
decision-makers: Team endue
---

# Official apps of every kind whose reader takes verified bytes

Amends the kind rule of [ADR 0861](0861-official-apps-install-only-from-the-desks-own-signed-release-list.md)
("the check takes only `ui` and `view` apps"). Builds on
[ADR 0860](0860-official-apps-ship-as-release-signed-digest-named-bundles.md) (release bundles),
[ADR 0091](0091-design-systems-travel-through-the-theme-pipeline.md) (looks) and
[ADR 0108](0108-packs-bring-a-service-as-one-app.md) (packs).

## Context and Problem Statement

An official app is trusted because every byte the desk uses of it is the signed bundle's. The
registry takes the manifest from the bundle's own bytes. `Core::app_file` serves any other file
only as the bundle has it, and the start compares the folder with what the bundle lands. ADR 0861
took only `ui` and `view` apps, the kinds whose code reaches a page through `Core::app_file` alone,
and refused every other kind before anything landed.

The five themes, the three design systems, the Social connection and the GitHub pack are built in.
To leave the installer one day, each needs the check to take its kind and needs a defined install
and removal. The release list could not even say what such a bundle holds: `ReleaseAppKind` knew
only `app`, `view` and `pack`, and a theme's manifest kind does not match `app`.

## Decision Drivers

* No byte of an official app reaches anything but through the checks of ADR 0861
* Take a kind as far as its readers go, and no further
* A refusal names the kind and why
* Removing the look in force leaves the desk on a look it has
* Desks 0.8.1 and older read the release list strictly and must keep reading it

## Considered Options

* Take each kind as far as its readers take verified bytes
* Take every kind at once
* Keep only `ui` and `view` until every reader takes verified bytes

## Decision Outcome

Chosen option: "Take each kind as far as its readers take verified bytes", because it moves the
ten built-ins toward the release now, and leaves out exactly what another host would read from the
folder.

* **What is taken** (`core_official_land::official_kind`, used at landing and at every start):
  * `ui` and `view`, as before.
  * `theme` and `design-system`. A design system is its manifest alone. A theme's fonts and images
    reach a page only through `Core::app_file`, so a font changed on disk is refused like a page.
  * `connector` bound to `http` or `endue`. Its manifest drives it, and nothing else is read from
    its folder.
  * `pack` without nested apps: nothing under `apps/` in its bundle. The apps it names must already
    be on the desk (built in, or official); `desk.github` is built in.
* **What stays refused**, with the reason in the message:
  * a native program;
  * a connector bound to `wasm` or `mcp`, whose code another host reads from the folder;
  * a pack with nested apps, which the registry reads from its folder;
  * a `logic`, `tool`, `library` or `policy` app.
* **The release list.** `specs/update/v0` `ReleaseAppKind` gains `theme` and `design-system`, in the
  words of `MarketKind`. A connector stays `app`, as the market names it. The bake (`appKind` in
  `scripts/release-manifest.mjs`) names a bundle's kind that way. Desks 0.8.1 and older know only
  the three earlier words and refuse the whole list for another, so no release they read lists a
  `theme` or a `design-system`. While these apps stay in the installer, no release lists them at
  all.
* **Install.** Each lands as any official app does. A theme or design system is always on, and
  installing one does not put it in force. A connector loads as a connector of its binding. A pack
  checks that the apps it names are on the desk.
* **Removal.** Each goes through `app.remove`, which takes its kept bundle, grants and connector
  instances as for any app. When the theme or design system in force goes, the desk puts the endue
  one back in force: `desk.theme.active` or `desk.design.active` goes back to empty. This happens in
  the runtime's look policies, at the change of apps, whoever removed it. A look named before the
  apps are read, or one that comes back with them, is kept. Settings › Market removes an official
  look through `app.remove`, after the endue look takes over. A theme market's look still goes
  through `theme.remove`.
* **Not here.** The ten built-ins stay in the installer: nothing sets `installer: false`. Listing
  them in `scripts/release-apps.json` is a later change. #2003 lists the eight looks, still in the
  installer; Social waits until Eris finds it for the lines people say (#2008), and the GitHub pack's
  `desk.` id keeps it off the catalog (#2007).

### Consequences

* Good, because the themes, design systems, Social and the GitHub pack can become official apps
  without any new reader of unchecked bytes.
* Good, because the check says why it refuses a kind, so the next reader to change is named.
* Good, because the desk no longer names a look it has removed, from any screen.
* Bad, because a connector with code and a pack with nested apps still cannot be official. Each
  needs its reader (the connector host, the registry's nested install) to take verified bytes.
* Neutral, because desks 0.8.1 and older never see the new kinds until they update.

### Confirmation

* `crates/desk-core/tests/official_kinds.rs` pins:
  * a theme with a font and a design system installed from the list, always on and passing the
    start, the font served from the bundle and refused once changed on disk;
  * an `http` and an `endue` connector installed and passing the start, a `wasm` one refused before
    anything lands;
  * a pack without nested apps installed and ready, one with nested apps refused;
  * a bundle listed as another kind refused;
  * a start leaving out a kept `wasm` connector and a kept pack with nested apps, and saying why.
* `crates/desk-core/tests/official_apps.rs` keeps a pack with a nested app refused.
* `packages/runtime/src/policies/look-removed.test.ts` pins the endue look back in force when the
  look in force goes, nothing changed for another look, and a look named before the apps kept.
* `packages/runtime/src/settings-ui/market-official-look.test.ts` pins an official look's Remove.
* `scripts/release-manifest.test.mjs` pins `appKind`, and the `specs/update/v0` vectors pin the
  two kinds and refuse `connector`.

## Pros and Cons of the Options

### Take every kind at once

* Good, because every built-in could leave the installer
* Bad, because a `wasm` connector's code and a pack's nested apps would be read from a folder no
  check holds: anyone who can write it changes what runs

### Keep only `ui` and `view`

* Good, because nothing changes
* Bad, because the themes, design systems, Social and the GitHub pack could never leave the
  installer, although their readers already take only verified bytes
