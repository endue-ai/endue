---
status: accepted
date: 2026-12-24
decision-makers: Team endue
---

# An app missing at a start keeps what the person had with it

Amends [ADR 0869](0869-the-desk-names-the-official-apps-it-lost-and-offers-them-back.md) (the
desk names the apps it lost from the previous run's apps.lock, once) and
[ADR 0929](0929-eris-updates-and-removes-apps-for-the-persons-words-and-a-removal-can-be-undone.md)
(a removal can be undone for seven days).

## Context and Problem Statement

An app can be missing at a start: a build that does not carry it, a folder that is gone, an install
that failed. The desk then went on as if the person had never had it. Five things went for good at
the first save or start without it:

* its free windows, as the window manager keeps the slots of the windows it holds;
* the files open in it, which the restore could not open and the next save left out;
* its line in apps.lock, as the start rewrites the lock with what it holds, and with it the fact
  that it was lost (named once, on that start alone);
* the note that a file turned it on (`files.autoloaded`), dropped as for an app turned off;
* its place in the list of apps a profile turned off, dropped on the next switch, so it stayed off
  when it came back.

Its grants, store, settings, shortcuts and the windows placed in layouts were already kept. How
does the desk keep the five, for how long, and who may clear them?

## Decision Drivers

* An app that comes back finds what the person had with it, at a start or within a removal's seven
  days.
* Only the person's own removal clears it. Nothing is kept for ever.
* One rule, in one place, for every piece: what is missing is the core's answer, not each policy's
  own guess.
* The lock's format stays, so a desk before this one reads it after a step back.
* A window of a missing app is simply not drawn.

## Considered Options

* The core keeps the missing apps beside the lock, and `app.list` names them
* Lines for missing apps in apps.lock itself
* Each policy keeps what it had until the app is back, with its own clock

## Decision Outcome

Chosen option: "The core keeps the missing apps beside the lock, and `app.list` names them",
because the core already reads the previous lock at start and knows what the person removed, and a
file of its own leaves the lock as every desk reads it.

* **Missing.** At start, every line of the previous run's apps.lock, and every line kept as missing,
  whose app the start does not hold is missing: any source, on or off. `apps.missing.json` beside
  the lock keeps each one's lock line and when the start that first lacked it ran. A start that
  holds it again, or an install during the run, takes it out; 90 days after it went missing it goes.
  A file that does not read counts as none.
* **Lost.** The lost apps are worked out from the same lines, so an app that went missing is still
  named lost at the next starts, for as long as it is kept.
* **app.list** answers `missing`: these, and the apps removed with keep until their seven days end
  or they are put back (`removed` says until when). The person's removal for good takes an app out
  of the lock and is never missing.
* **The runtime** keeps, while an app is missing (`PolicyHub.missing`):
  * the files open in it and its free windows with their slots, in the session record: not opened
    or drawn, named again at every save, and kept, once the app is back, until they open again;
    what was open as its app went missing (a removal with keep) is kept the same way;
  * the note that a file turned it on;
  * its place in the list of apps a profile turned off, so the next profile that leaves it on turns
    it back on.

  Each goes once `app.list` names the app neither installed nor missing.

### Consequences

* Good, because a build without some apps, started once, no longer costs the person their windows,
  files and profile choices for those apps.
* Good, because one answer of the core decides for every piece, and its 90 days are counted once.
* Bad, because an app that returns during a run (an Undo, an install) gets its kept windows and
  files at the next start, not at once.
* Bad, because what a build without the fix already dropped is not brought back.
* Neutral, because the desk writes one more small file beside the lock, and only while an app is
  missing.

### Confirmation

`crates/desk-core/tests/apps_missing.rs` (kept with the day it went missing, until a start holds it;
90 days; an install takes it in; the person's removal is not missing; a file that does not read),
`app_held.rs` (a removal with keep is missing until put back or its days end) and
`official_lost.rs` (still lost at the third start). In the runtime: `session-kept.test.ts`,
`files-autoload.test.ts`, `profiles-autoload.test.ts`, `hub.test.ts` and `apps-missing.test.ts`.

## Pros and Cons of the Options

### Lines for missing apps in apps.lock itself

* Good, because the lock would say everything in one file.
* Bad, because every desk before this one, `desk app sync` and the lock's schema read every line
  as an installed app.

### Each policy keeps what it had until the app is back, with its own clock

* Good, because no core change.
* Bad, because five clocks would drift apart, and no policy can tell a missing app from one the
  person removed.
