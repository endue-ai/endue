---
status: accepted
date: 2026-12-12
decision-makers: Team endue
---

# Eris looks after the person's pace, when asked to

## Context and Problem Statement

A person at the desk for hours without a break, or still working well past midnight, hears nothing
from Eris about it (#1286, JV-15 of epic #1289). A short, gentle line at the right moment helps;
a line at the wrong moment, or a watch on the person they did not ask for, does not. How does she
notice a long stretch and a late night, and tell it, with what she knows from this computer only?

## Decision Drivers

* Input activity only: no health data, no camera, nothing about what was typed.
* Said through her feed (ADR 0625), so its tact holds: never while she listens or thinks, the
  person writes to her, the screen is locked or do-not-disturb holds a warning.
* A watch on the person is theirs to turn on: off by default.
* Data kept locally for now; times only.
* A line, never a step to approve: approvals stay in words, and here there is nothing to approve.

## Considered Options

* A source of the feed (`pace`) fed by the desk's own input, off by default.
* A routine (ADR 0500) on a timer that asks the brain whether to nudge.
* The operating system's idle time read through a new bridge call.

## Decision Outcome

Chosen option: a source of the feed, because the feed already decides when a line may be said and
lapses what waited too long, the computer can count minutes without the brain, and the desk's own
input needs no new bridge call or permission.

* **Activity.** Keys, presses and the wheel on the desk (`keydown`, `pointerdown`, `wheel`,
  captured, passive) and Eris listening or thinking, counted at most once every ten seconds
  (`feed/pace-source.ts`). Five minutes without any is a break (`feed/pace.ts`).
* **The stretch** is the time since the last break. It is told when it reaches
  `desk.eris.feed.pace-stretch` (minutes, 90; Settings offers 45, 60, 90 and 120) and again after
  each further stretch of that length.
* **The night** runs from `desk.eris.feed.pace-night` (HH:MM, 23:00; Settings offers 21:00 to
  01:00) until 05:00, and is told once a night, by the day it began, while the person is active.
* **The items** are of the feed's source `pace`, high so the default manner says them, with one
  line ("1시간 30분째 쉬지 않고 일하고 계세요. 잠깐 쉬어 가세요."), no step, and lapse after 30
  minutes so a held nudge is never said late. The pace is looked at once a minute.
* **Off by default.** `desk.eris.feed.pace` is false, unlike the feed's other sources; while it is
  off no input is counted. Settings › Eris voice › Speaking first holds the switch, the stretch and
  the night hour.
* **Kept** in the shell storage under `eris-pace`: when the stretch began, the last input, how many
  stretch lengths were told, and the night last told. Times only.

### Consequences

* Good, because the nudge comes in her voice at a moment the feed allows, and only for a person who
  turned it on.
* Good, because nothing about the input is kept or leaves the computer.
* Bad, because work in another app outside the desk is not seen until JV-11's (#1281) idle reading
  of input anywhere on the computer feeds `input` the same way.
* Bad, because until JV-11's attention state feeds the feed's moment, a meeting or a shared screen
  does not hold the nudge; a locked screen and do-not-disturb do.

## More Information

* ADR 0625 (the feed, its moment, lapses and sources), ADR 0502 (speak-up and the manner).
* Overturn: the stretch, night hour and switch are settings; another activity signal is another
  caller of `Pace.input`.
