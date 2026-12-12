---
status: accepted
date: 2026-12-12
decision-makers: Team endue
---

# Eris offers a habit as a routine

## Context and Problem Statement

A person who opens the same apps and runs the same commands every weekday morning does it by
hand each time, though a routine (ADR 0500) could do it for them; Eris never notices (#1285,
JV-14 of epic #1289). How does she find repeated work from what this computer already knows,
offer it once in words, and make the routine on a spoken or typed yes?

## Decision Drivers

* From the command log only: no content of documents or mail.
* Offered once, in words, through her feed (ADR 0625), so its tact holds; a no is remembered.
* Only what a routine can do as it is: Eris's run calls tools, without the person's arguments.
* Never a routine suggesting itself, and never Eris or an agent's work counted as the person's.
* Data kept locally for now: command ids and times only.

## Considered Options

* Read the core's `cmd.recent` on a timer and keep the person's runs in the shell storage.
* Hear only the runs the runtime starts (`Commands.onRun`): keys and the palette.
* A new core log of every invocation, kept on disk by the core.

## Decision Outcome

Chosen option: read `cmd.recent`, because it holds every invocation the core saw with its caller
(the runtime holds `perm:manage`), so runs from apps count as well as the desk's, and it needs no
change to the bridge. Runs the runtime starts alone would miss what the person does in apps; a
core log would be a spec change for what the runtime can keep itself.

* **The log** (`feed/habit-source.ts`): every five minutes the runtime reads `cmd.recent` (its
  last 200 invocations) and `cmd.list`, and keeps the new runs that count under `eris-habits` in
  the shell storage: command id and time, 28 days, at most 3,000.
* **What counts**: runs by the desk (keys, the palette, the shell) and by apps, whose caller ids
  hold no colon; never `eris`, `agent:*`, `routine:*`, `mcp:*` or `local:*`. Only commands
  offered to agents, not read-only, not irreversible, with no required arguments (the log holds
  none), and not failed.
* **A habit** (`feed/habit.ts`): runs at most ten minutes apart on one day are one sitting; the
  same two to five steps in a sitting starting within one hour on at least three days of the last
  21. Its time is the middle start to five minutes; its days are that weekday when all fall on
  one, weekdays when all fall Monday to Friday, weekends when all fall on Saturday or Sunday,
  else every day. A habit inside a bigger one seen as often is the bigger one.
* **The offer**: within an hour after the sitting that makes a habit, an item of the feed's
  source `habits` (high, so the default manner says it; lapsing after two hours), "평일 오전
  9:00쯤이면 늘 이걸 하시네요: 메일 열기, 캘린더 열기 및 창 정리. 루틴으로 만들까요?". Once told it
  is never offered again; "later" is the feed's 15 minutes; a no is kept as declined. A routine
  that already allows the steps at a time within 30 minutes holds it back.
* **A yes** runs `desk.habits.make` (the desk's own, not offered to agents, and only for a habit
  she offered): `routines.set` with the time, the days and this computer's time zone, a line
  naming each step with its id in the person's language, `allow` holding the steps, output
  `notice`, missed `skip`, enabled. The routine is the person's from then on.
* **The way in** (`feed/entry.ts`): while the feed is mounted, `feedEntry(store)` takes an item
  with hooks that hear when it was told and when the person said no. The habits use it; so may
  promises, timers and progress lines, said by the same rules.
* **Settings**: `desk.eris.feed.habits`, on by default like the feed's other sources, in
  Settings › Eris voice › Speaking first.

### Consequences

* Good, because repeated work turns into a routine with one word, and a no is never asked again.
* Good, because nothing but command ids and times is kept, and nothing leaves the computer.
* Bad, because a command that needs arguments never makes a habit, and a habit's steps run in a
  routine through the brain rather than as recorded.
* Bad, because more than 200 invocations within five minutes would lose the oldest of them.
* Bad, because until JV-11's attention state (#1281) feeds the feed's moment, a meeting or a
  shared screen does not hold the offer; a locked screen and do-not-disturb do.

## More Information

* ADR 0500 (routines), ADR 0625 (the feed), ADR 0627 (pace, the feed's other watch on the person).
* Overturn: the thresholds are constants in `feed/habit.ts`; the switch turns the source off.
