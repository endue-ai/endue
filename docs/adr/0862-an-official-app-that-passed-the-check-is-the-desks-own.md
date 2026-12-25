---
status: accepted
date: 2026-12-19
decision-makers: Team endue
---

# An official app that passed the check is the desk's own

Builds on [ADR 0861](0861-official-apps-install-only-from-the-desks-own-signed-release-list.md)
(official apps install only from the desk's own signed release list, the start check and the
served-file check). Keeps [ADR 0843](0843-no-market-installs-one-of-the-desks-own-names.md) (no
market installs one of the desk's own names) and
[ADR 0435](0435-an-install-never-takes-an-id-the-desk-holds.md) (no install takes a built-in's id) as
they are.

## Context and Problem Statement

The core trusts an app as the desk's own through `trusted_builtin`: Database's reuse of the review of
its exact destructive operation, Docker's operations and its shell in the Terminal without a second
ask, Explorer's file gestures, Eris's person turn, System, Computer and the Sheets and Browser
delegations. The same bit goes out as `AppInfo.builtIn`, which the runtime and the apps use as trust
too (keys and openers another app may not set, drop grants, `desk.files.attach`, the permissions
app's paired Database prompts). An official app enters the registry through `install_as`, which
registered it "never as a built-in", so the official Database lost every one of these. Should an
official app be the desk's own, and on what condition?

## Decision Drivers

* An official app works as it did when the installer carried it
* The trust holds only for the bytes the desk's own release signed, in this run
* Trust gives no permission: what an official app holds is what its verified list names
* One id, one holder: no folder from elsewhere inherits what the desk's own app was given
* No wire field changes; the runtime and the apps read `builtIn` as they do

## Considered Options

* The app the official check registered is the desk's own while it is the one that passed
* A new bridge field for official apps, read by every reader of `builtIn`
* Keep official apps untrusted and let each trusted path name the official apps it accepts

## Decision Outcome

Chosen option: "the app the official check registered is the desk's own while it is the one that
passed", because an official app is shipped by the same signed release as the installer's, and the
check already proves, at every start, that its folder is that release's bytes.

* The registry knows whose an app is (`apps/origin.rs`, `Origin`): the installer's (`install(dir,
  true)`), the official check's (`install_as`, which only `admit` calls after the check), or from
  anywhere else. The mark is private to the core.
* `AppInfo.builtIn` is true for the installer's and for the official check's, false for the rest. The
  bridge schema's "Shipped with endue." holds for both.
* `trusted_builtin` is true for an enabled installer app, or for an enabled app the official check
  registered while `passed_official_check` names it, and for nothing else. Neither condition alone
  is enough: the registry's mark says how the app entered, the pass says the check held in this run.
* `passed_official_check`, and with it the served-file check (`official_file`) and the hold on
  reloading, apply only while the registry holds the id as the official app of the folder that
  passed. When another folder holds the id, it is served and treated as any app from its source.
* No file of an official app is served unchecked. While the check runs again over a folder that
  passed (an update or a reinstall), the earlier pass stays in place, so a page receives only bytes
  the earlier bundle also has until the new pass replaces it; the pass goes when the check fails. An
  app the official check registered that has no pass in place is refused every file.
* Trust gives no permission. The built-in grant in `Core::installed` stays the installer's
  (`install_app(dir, true)` only); an official app holds what `admit` grants, the verified list's
  permissions, and only the app that passed gets them.
* One id, one holder. The installer's app gives way only to the installer's. An official app gives
  way to the installer's or to the check again (an update or a reinstall through the official list),
  never to a folder from elsewhere (`install_app(dir, false)`: a development folder, a temporary or a
  saved app). When the installer's takes an official app's place, the pass is forgotten. An app from
  elsewhere gives way to any app, as before.
* An official app's registry entry keeps the manifest the check read from its signed bundle: a
  refresh does not read the folder again.
* Every reader of the built-in bit in the core was decided one by one. Those that mean the
  installer's ask the registry (`installer_holds`): the market and official install guards
  (`id_free_for_market`, `id_free_for_official`, so an official app is still updated and reinstalled
  through the official list, and `kept_from_market_folder`), the start's hand-back in
  `start_official`, the replace rule, user themes (`in_folder`) and the `builtin` source of apps.lock,
  which keeps writing the market source (`url:`) for an official app: the lock says where the files
  came from, `builtIn` whose they are. Those that mean the desk's own include the official app:
  `trusted_builtin`, the agent contract of `cmd.register` (`registry.command`), the order of
  `computer_verbs`, Eris's openers in `agents.rs`, and `app.save`, which keeps refusing to save over
  one.

### Why it is safe

The trust rests on ADR 0861's two checks and nothing the desk wrote itself. The start check runs at
every start: the updater key's signature over the kept `release.json` of the running version, the
listed size and sha256 of the kept bundle, and the folder holding exactly what landing that bundle
writes. The served-file check holds every file a page receives to the bundle's digest for the whole
run, and a changed file is neither served nor reloaded. A copy from another version's list, an app
the check left out, an older bundle copied over the current one, an app removed in the run and the
same id from anywhere else are not registered as the official check's, or no longer pass, so they get
none of the trust.

### Consequences

* Good, because an official Database or Docker works as the installer's did.
* Good, because the trust follows the signed bytes of the running release and ends when they do.
* Bad, because the runtime cannot tell an official app from the installer's; nothing needs to yet.
* Neutral, because packs, connectors, logic, tool and native apps stay out: the check does not admit
  them (ADR 0861), so none of them is ever the official check's.

## More Information

`crates/desk-core/src/apps/origin.rs`, `apps/install.rs` (`install_as`, the replace rule),
`core_files_gesture.rs` (`trusted_builtin`), `core_official_start.rs` (`passed_official_check`,
`official_file`, `admit`), `install_guard.rs`, `core_lock.rs`. Tests:
`crates/desk-core/tests/official_trust.rs`. Issue #1832.
