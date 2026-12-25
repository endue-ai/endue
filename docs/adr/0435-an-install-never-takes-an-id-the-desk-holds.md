---
status: accepted
date: 2026-11-21
decision-makers: Team endue
---

Status: amended by ADR 0843: no market, the endue index included, installs a `desk.` or `endue.` id, and
the start leaves a market folder that names one uninstalled; an id under the desk's own names is held
only by the installer's app or by the official app of the release the desk runs.

# An install never takes an id the desk holds, and a bundle's files never stand for its manifest

## Context and Problem Statement

Grants, settings and stores are keyed by app id (ADR 0029, ADR 0127). An install from a market,
an app a pack brings, a theme import and the start's reinstall of the market folder each put a
folder in the registry under the id its manifest names, and the registry replaced whatever held that
id. A bundle's files land beside the manifest the install wrote, under names the bundle chooses. And
whether an index is endue's, the only one code installs from (ADR 0107), was a prefix of its URL.
What keeps an install to its own name?

## Decision Drivers

* An app's id is what its grants, settings and store follow
* A built-in is the desk's own: nothing from a market replaces it
* The manifest the install checked is the one that lands
* Code installs only from endue's own index (ADR 0107)

## Considered Options

* Sign every bundle (ADR 0005) and trust what is signed
* Check the id and the files of every install at each place one lands

## Decision Outcome

Chosen option: "check the id and the files of every install at each place one lands", because
signing is still to come (ADR 0005) and an id check costs nothing to the apps people install.

* The registry never replaces a built-in with an app that is not built in.
* `app.install` refuses an id the desk holds from elsewhere (a built-in's, or another app's
  outside the install's folder), for the entry and every app its pack brings; a market that is not
  endue's may not name `desk.*` or `endue.*`. The start skips a market folder that names a built-in.
* No file of a bundle lands as `app.json` in any spelling; a theme bundle is read against its
  schema (`ThemeBundle`) before anything of it lands.
* A market pack's every `app.json` under `apps/`, at any depth and in any spelling, is read as
  the installer reads it: one that does not read, a pack in the pack or one deeper than
  `apps/<folder>/` refuses the pack, and a library counts as code.
* An index is endue's only under its prefix with no `..`, `.`, encoded dot or slash, backslash, empty
  segment, query or fragment after it.

### Consequences

* Good, because an app's grants stay with the app the person installed under that id
* Good, because what a market pack carries is checked as the installer will read it
* Bad, because a market cannot ship a newer build of a built-in; built-ins update with the desk

## More Information

`crates/desk-core/src/install_guard.rs`, `apps.rs` (`install`), `app_landing.rs`,
`core_packs.rs` (`nested_manifests`), `core_marketplace.rs`, `marketplace.rs` (`verified`).
