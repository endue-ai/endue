---
status: accepted
date: 2026-12-11
decision-makers: Team endue
---

# Routines run on this computer, and nobody approves for an empty chair

## Context and Problem Statement

Only a typed or a spoken line started a turn of Eris's. endue AI's routines run on its server, and the
desk only lists them. The desk already stays when its windows go and can start at login, but nothing
used that to do work (#1117, ED-17 of #1094). "Every weekday at nine, tell me what is on today and
which runs failed overnight" should happen with no line typed. A turn that starts by itself has nobody
to answer its approval cards: who approves what cannot be taken back?

## Decision Drivers

* Nobody approves for a person who is not there (#1094): a run's own setup never approves an act of
  tier 3
* A routine does less than Eris can: what it may do is its own, narrower list
* A run is bounded: calls and minutes per run, runs per day
* Times of the day mean the person's time zone, across daylight-saving changes
* What a run did, and what waits, is one list away when the person comes back

## Considered Options

* Run a routine's line as an ordinary turn, and card what it asks for
* Refuse every irreversible call of a run
* Hold an irreversible call while the person is away, run it when they approve, lapse it after a day

## Decision Outcome

Chosen option: "hold, approve later, lapse", because a card shown to an empty chair waits for
nobody, and refusing outright loses the errand the person set up.

* **Data.** A routine (`specs/bridge/v0/routines.schema.json`) is data in the desk's folder
  (`routines/routines.json`, `runs.json`, `held.json`, the last 200 runs): a name; `at` times of the
  day in a `zone` on the `days` named, or `every` so many minutes (at least 5) from when it was set;
  the `line`; the `brain`; `allow`, command ids or `prefix.*`; `output` (`notice`, `note`, a
  `mail-draft`); `missed` (`once` or `skip`); `enabled`; and `limits` (20 calls, 10 minutes, 6 runs
  in any 24 hours by default). Times come from the system's time zone database through jiff; a time
  a daylight-saving change skips runs at the moment after the gap.
* **Scheduler.** The core's book (`desk-core/src/routines`) is handed the time, so its tests run on a
  fake clock. The core ticks it on the connector scheduler's thread (1 s in the app). A time more than
  two minutes old when it is seen was missed: `once` starts one run marked `missed`, however many
  times went by; `skip` waits for the next. A time that comes while a run of the routine goes on
  starts nothing. Past its runs per day a time is recorded as `skipped` with the limit.
* **A run.** The line goes to the brain as Eris, in a session of the routine's own beside the desk's
  conversation, so it never enters the person's thread. The brain is told the person is not
  watching. Its calls are only commands on the routine's list, counted against its calls; past the
  minutes, the core stops the turn as brain.stop does. The run's answer is what Eris said.
* **Nobody approves for an empty chair.** The person counts as there for five minutes after the
  runtime last said `present` (on their input in the desk, at most once a minute); the runtime says
  away when the desk goes out of sight. While they are away, a call that would wait for approval is
  held instead, even one their approval level or an always grant would let through: the call answers
  that it waits, the run goes on and ends saying what waits, and the notice offers Approve and Deny.
  Approving runs the call then, as Eris, once; a held call lapses 24 hours after it was held. Only a
  command call can be held; any other act that needs the person is refused while they are away.
  With the person there, the call waits on a card as in any turn.
* **Standing configuration.** Adding, changing and removing a routine are irreversible desk commands
  (`desk.routines.*`), and an agent's add or change is never let through by the approval level or a
  grant: the card shows the whole routine.
* **Who calls.** The runtime alone calls `routines.*` and hears `routines.changed` (as `voice.*`), so
  no new permission scope; apps and agents reach routines through `desk.routines.*`, and the window is
  `endue.routines`.
* **Notices.** A run that ends posts its answer; a held call posts Approve and Deny. Do-not-disturb
  holds the notices, never the runs. Coming back, one notice lists the runs that ended while the
  person was away.

### Consequences

* Good, because an errand set up for a morning runs whether or not anyone watches, and nothing that
  cannot be taken back happens without the person.
* Good, because the book is plain data on a handed-in time: every rule above has a test on a fake
  clock.
* Bad, because presence is the desk's own: input in another app does not count until system-wide
  idle time is read, so a person working outside the desk counts as away and their routine's calls
  are held rather than carded.
* Bad, because the routine's `brain` is kept but the desk's chosen brain answers for now; choosing per
  routine follows with the brain choice's own work.
* Bad, because a routine's run still offers the brain all of Eris's tools; the list is enforced when
  a call is made, not when tools are offered.
* Neutral: ED-23 (#1123) confines what an agent starts. A routine cannot run a program unattended
  before it lands, because every spawn is irreversible and is held.
