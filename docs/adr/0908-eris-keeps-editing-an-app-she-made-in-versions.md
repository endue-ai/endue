---
status: accepted
date: 2026-12-23
decision-makers: Team endue
---

# Eris keeps editing an app she made, in versions

Amends [ADR 0807](0807-eris-makes-apps-and-sketches-with-the-desks-own-tools.md) (Eris makes apps
and sketches with the desk's own tools).

## Context and Problem Statement

ADR 0807 lets Eris make a local app and change it by writing the whole page again. A person who
asks for one more column or a different colour gets a whole new page, written from what she
remembers of the old one, which loses what she does not remember and costs as many tokens as making
it did. She cannot even read what she made: nothing the runtime can call reads an app's files, and
the desk holds no `fs` grant on the apps folder. Every save is version 0.1.0, and Undo of a change
brings the earlier page back only from what the runtime remembered in this session. How does she
change part of an app she made, safely, and how does the person go back?

## Decision Drivers

* A change is made to what she read, and to nothing else: a stale or ambiguous edit saves nothing
* Earlier versions survive a restart, are bounded, and go with the app
* Going back is as safe as going forward: no version is ever overwritten
* Only her own apps; no new permission; the specs change only where nothing else can do it

## Considered Options

* Versions kept by the core on every `app.save`, read with a new bridge method, and changes as exact
  replacements in the runtime
* Versions kept by the runtime in its store
* A core method that applies the replacements itself (`app.edit`)
* Only whole pages, as today, with the earlier page kept for Undo

## Decision Outcome

Chosen option: "Versions kept by the core on every `app.save`, read with a new bridge method, and
changes as exact replacements in the runtime".

* **Versions, in the core.** A save of new files over an app `app.save` wrote copies the folder it
  replaces to the apps folder's hidden `.versions/<id>/<version>/` (the launcher and the market skip
  hidden folders, as they skip `.temporary`), and raises the new version past it: the given version
  when it is higher, otherwise the next patch (`0.1.0` → `0.1.1`). The rule holds whoever calls
  `app.save`. The last ten earlier versions are kept, the lowest go first. Keeping a temporary app as
  it is (no files) is not a new version. `app.remove` takes the versions with the app, and so does
  the end of a temporary app's week. A save that fails takes back the copy it made.
* **SemVer, once.** `crates/desk-core/src/apps/semver.rs` parses versions strictly and orders them
  by precedence (a pre-release below its release, numeric identifiers below text, build metadata
  left out). It is also what keeps a version a folder name inside `.versions`: `app.source` refuses
  `../x` as not a version.
* **`app.source`, the one spec change.** `{ app, version?, scope }` (`app:manage`) answers
  `{ app, version, manifest, files, versions }` for an app `app.save` wrote: every file but
  `app.json`, at the current version or a kept one, and the kept versions, newest first. An app from
  elsewhere is `invalid_params`, a version it does not keep `not_found`. It is additive: no existing
  type changes, and `app.save` keeps its parameters.
* **Her tools.** `desk.eris.app.read` reads an app or sketch she made (on her list, or her temporary
  sketch; ADR 0807's rule). `desk.eris.app.edit` takes the version she read and exact replacements
  (`find`, `replace`, an optional file `path`, at most 50), applies them in order, each on what the
  one before left, and saves only when every one is found exactly once and the app is still at that
  version; otherwise it says which edit failed and what to do (read it again, give more of the text).
  A sketch she edits stays temporary. The make tool's description points to the two for a small
  change.
* **Going back is a new version.** `desk.eris.app.edit` with `restore` saves an earlier version's
  files and manifest as the newest, when the person asks. Undo of a change, from a make with `app`,
  an edit or a restore, names the version before it and brings that back the same way, so it works
  after a restart and never overwrites a version.

### Consequences

* Good, because a small change costs a small edit, and an edit that no longer matches what is there
  saves nothing.
* Good, because the person can always go back, after a restart too, and going back is undone like
  any change.
* Good, because the version on an app Eris made now says something, and every save is told apart.
* Bad, because each kept version is a whole copy of the app's folder: at most ten times what
  `app.save` takes (2 MiB of text) per app.
* Bad, because the bridge gains a method, which maintainers own.
* Neutral: what is hers stays the runtime's rule; the core reads any app `app.save` wrote for a
  caller with `app:manage`, which only the desk holds today.

## Pros and Cons of the Options

### Versions kept by the runtime in its store

* Good, because no spec changes.
* Bad, because a store value holds 64 KiB and a page up to 500 KB, and the runtime still could not
  read a page saved before it started remembering.

### A core method that applies the replacements itself (`app.edit`)

* Good, because the check that the app has not moved on and the save are one step.
* Bad, because it puts Eris's editing rules in the bridge contract, a larger change to specs than
  reading files, for a check the runtime makes one call before it saves.

### Only whole pages, as today, with the earlier page kept for Undo

* Good, because nothing changes.
* Bad, because every change rewrites the app from memory, and Undo forgets across a restart.

## More Information

Issue #1935. Tests: `crates/desk-core/tests/app_versions.rs`, the unit tests of
`crates/desk-core/src/apps/semver.rs`, `packages/runtime/src/eris-make/edit.test.ts`,
`packages/runtime/src/eris-make/commands.test.ts`, and the `app.source` vectors in
`specs/bridge/v0/vectors`.
