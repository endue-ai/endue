---
status: accepted
date: 2026-12-18
decision-makers: Team endue
---

# A calendar turned on in the walk is connected, and she says tomorrow

Builds on [ADR 0813](0813-after-the-first-run-she-walks-through-the-permissions-by-herself.md)
(her walk through the permissions after the first run) and
[ADR 0809](0809-one-press-in-the-first-run-sets-up-what-eris-suggests.md) (the first run's one
press, which grants the desk the microphone itself).

## Context and Problem Statement

When the person turns the calendar on in her walk, she says "Now I can read and add calendar
events", but nothing reads it yet: the system's calendar and reminders reach the desk through the
built-in connectors (`desk.calendar`, `desk.reminders`), which are connected only in Settings ›
Connections. Her calendar tools, the rail's clock and the morning briefing stay empty, and the
desk asks once more before it reads the events. The first run showed a sample day ("two meetings
overlap tomorrow"); the person's own day is never said, so the surprise ends when they notice it
was not theirs.

## Decision Drivers

* What she says she can do works from the moment it is on
* No second question for what the person just turned on in her walk
* The person's own day, not a sample, right after the calendar is allowed

## Considered Options

* On the calendar's yes in the walk: connect its source, let the desk read the events, and say
  tomorrow from them
* Connect the source only, and let the desk's own prompt ask before reading
* Leave it to Settings › Connections

## Decision Outcome

Chosen option: "connect its source, let the desk read the events, and say tomorrow", because the
person turned the calendar on in a walk they kept for this, and a second prompt for the same thing
is what the walk set out to remove.

* When calendar or reminders turn on in the walk (or are found on after a restart), she connects
  the built-in connector unless it is connected, and syncs it at once (`connector.connect`,
  `connector.sync`, `packages/runtime/src/eris/setup-day.ts`).
* For the calendar the runtime (`desk`) is granted `data:read` of events, always, unless it holds
  it (`perm.grant`, as ADR 0809 grants the microphone). Apps and agents gain nothing: they still
  ask for their own.
* She reads tomorrow (local midnight to midnight) and says it after "Calendar is on": how many, the
  first timed one, and two that overlap ("At 10:30, Design review and Call with Sam overlap"); a
  clear day is said too. Then she goes on with the walk.
* "Eris 설정" (ADR 0644) and Settings › Connections are unchanged.

### Consequences

* Good, because her calendar and reminder tools, the rail and the briefing work after the walk
* Good, because the first real thing she says is from the person's own calendar
* Bad, because the runtime reads the calendar without the desk's own prompt once the walk turned
  it on; Settings › Permissions takes it back
* Bad, because a large calendar makes the first sync take a moment before the next step opens
