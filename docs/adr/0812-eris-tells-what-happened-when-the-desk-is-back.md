---
status: accepted
date: 2026-12-18
decision-makers: Team endue
---

# Eris tells what happened when the desk is back

Builds on [ADR 0507](0507-erises-work-survives-a-restart.md) (a turn
the stop cut short is never run again by itself), [ADR 0625](0625-eris-tells-what-matters-from-one-local-feed.md)
(her offers answered in words) and [ADR 0637](0637-eris-answers-with-a-card-beside-her-and-charts-draw-a-few-series.md) (her
card beside her).

## Context and Problem Statement

When the desk starts again it puts the windows back and greets by the hour for four seconds. What
happened while it was away is not said: runs that ended, her turn and her delegated tasks the stop
cut short (one warning notice for the turn, nothing for the tasks), today's next event, or a new
version after an update. Picking the cut work up means finding it in the task panel. The person
wants the restart to say, in one place, where things stand, and to go on with one word.

## Decision Drivers

* One card, once per start, only when something happened; windows alone are not news
* Nothing runs again by itself (ADR 0507): going on takes the person's word
* No question to the person at start: the calendar is read only where it was already allowed
* The screen may be shared: nothing private shows then

## Considered Options

* One card of hers a little after start, with an offer to go on
* A notice per kind (ended, cut, stopped, update)
* The first run's welcome-back scene telling it inside its overlay

## Decision Outcome

Chosen option: "one card of hers a little after start", because it is one place, it sits beside
her where her other answers show, and the desk is already in view under it.

* The runtime keeps `eris.back` (when the desk was last seen running, written at start and every
  minute, and its version from `update.status`). Five seconds after the desk is ready (after the
  first run's greeting), `packages/runtime/src/eris/back.ts` gathers: the windows on the desk, the
  index's runs that ended after the last sighting, her untold cut turn, her delegated tasks left
  `interrupted` and not yet told (`eris.back.told`), today's next event where `perm.query` shows
  the runtime may already read events, and the version when it changed.
* With something that ended, stopped or a new version, her card (`desk.eris.card`, 30 seconds)
  shows "Welcome back" (or "Now on 0.8.0"), a line per fact, at most three of a kind; she says one
  line (what stopped, else the version) as her voice setting allows.
* What stopped is offered: the next line "continue", "이어서" (or any yes) runs her stopped tasks
  again (`desk.eris.run-again`) and runs her cut turn's request again as a line of hers, with what
  it had already done. `desk.eris.continue` does the same from the palette. An offer can now name
  its own yes words (`Offer.words`).
* While the screen is shared her card is not shown; the cut turn keeps its notice then.

### Consequences

* Good, because after a restart or an update the person sees in one card what ended, what stopped
  and what comes, and goes on with one word
* Good, because the cut turn's notice is no longer the only word on it, and stopped tasks are told
* Bad, because "ended while away" rests on the last minute the desk was seen: a run ending in the
  minute before a crash may be told again
* Bad, because the hour greeting of the first run still plays first; the card follows it

## More Information

Not in this change: release notes for the new version ("what changed?"), and resuming the
permission walk after a "Quit & Reopen".
