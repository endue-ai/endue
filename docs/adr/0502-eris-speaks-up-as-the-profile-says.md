---
status: accepted
date: 2026-12-11
decision-makers: Team endue
---

# Eris speaks up as the profile says, and a profile switches only by hand

## Context and Problem Statement

Every profile holds `eris.manner { interrupt, voice, greeting }` and `triggers { manual, time?,
calendar? }`, but only `manner.voice` was read: the triggers were copied from profile to profile and
never fired, and the heads-up pose had one use, the brain offline in the Eris app (#1119, ED-19 of
#1094). Since ED-17 (ADR 0500) a routine runs while the person is away and holds what cannot be
taken back, so something can wait on the person while nothing on the desk says so. When does Eris
speak first, how does she show what waits, and what becomes of the triggers?

## Decision Drivers

* The profile, not each app, decides how much she interrupts
* Do-not-disturb means what the person set: only the levels they let through come through
* What waits on the person is visible at a glance and first when they ask
* One scheduler: times, zones, missed times and daylight saving live in the core's book (ADR 0500)

## Considered Options

* Triggers through ED-17's scheduler: the runtime keeps a routine per triggered profile
* A second scheduler in the runtime for profile times, and a calendar watcher
* Triggers leave the type; a time to switch is a routine the person sets up

## Decision Outcome

Chosen option: "triggers leave the type", because a routine's run is a line for the brain, not a
desk command: switching a profile through it would cost a turn, fail offline, and fill the person's
routines and their notices with runs they never made. ED-17 and ED-18 have no calendar start, and a
second scheduler would repeat the book the core keeps. `manual` goes with them: alone it says
nothing. A recipe saved with `triggers` still loads; the field is not read or written back, and the
shipped profiles drop it. "Every weekday at seven, switch to Morning" is a routine whose line says
so, with `desk.profiles.switch` on its list.

* **What waits** (`eris/waiting.ts`): a routine's held call until it is answered or lapses; a helper
  whose run needs input (`needs_input`); a routine run that ended `failed` or `limited`, until
  summoning her has listed it. A ready result is a routine run or a helper that ended `done`.
* **Speaking first** (`eris/manner.ts`): `none`, never (results wait in the notice centre, as they
  already do); `attention-only`, only of what waits; `all`, of results too. Her line goes on her card
  and is spoken aloud only when `manner.voice` is on. A line that comes while she listens or thinks
  waits until she is idle.
* **Do-not-disturb**: what waits counts as a warning, a result as info; a line whose level is not in
  `desk.notify.dnd-allows` is held. When do-not-disturb ends she says, in one line, what still waits
  and the results she held.
* **The greeting**: once a local calendar day, at the first show of the desk once its profiles are
  in (or when it comes back into sight, or do-not-disturb ends), aloud when her voice is on. The day
  is kept in the shell storage (`eris-greeted`), so a restart that day does not greet again. The
  base greets with nothing; a profile names its greeting.
* **The pose**: idle with something waiting, she stands heads-up with how many on her
  (`data-waiting`) and in her label; while she works, her own state shows. Summoning her
  (`desk.eris.summon`) says the list before the talk line opens.

### Consequences

* Good, because every field of `manner` now changes what she does, and nothing in a profile claims a
  behaviour the desk does not have.
* Good, because a held call or a failed run is on her, not only in a notice that went by.
* Bad, because switching a profile at a time is a routine through the brain, which needs a brain
  and a turn; a profile cannot say it by itself any more.
* Bad, because the calendar no longer switches profiles at all, until a calendar start exists for
  routines.
* Bad, because a failed run stops counting once listed, even if the person did nothing about it;
  its notice stays in the centre.
* Neutral: `eris.scope.folders`, `calendar` and `mail` (what she may see) are not decided here.

## More Information

Issue #1119; ADR 0500 (routines and held calls); ADR 0503 (`scope.mic`, "Hey Eris").
