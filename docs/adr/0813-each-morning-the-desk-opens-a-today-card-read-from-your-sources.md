---
status: accepted
date: 2026-12-18
decision-makers: Team endue
---

# Each morning the desk opens a Today card read from your own sources

Builds on [ADR 0036](0036-the-core-serves-the-integration-layer.md) (the system calendar and reminders
are built-in connectors of the index), [ADR 0626](0626-eris-opens-the-day-and-closes-it.md)
(her morning briefing) and [ADR 0630](0630-eris-reads-the-room-before-she-speaks.md) (what the desk knows of the
person's moment).

## Context and Problem Statement

After the first run the desk is empty: the cards the first run builds are sample data, and the day
the person actually has (their calendar, reminders and mail) shows nowhere unless they open the
full-screen Today view or wait for her spoken briefing, whose card leaves after three minutes. A
desk that opens on the person's real day is the reason to open it again tomorrow. Where nothing is
connected yet, nothing says that connecting a calendar is what fills the desk in.

## Decision Drivers

* The real day, read on the computer from the index, never sample data
* Small enough to sit beside the work: a window, not an overlay over the desk
* A part with no source says what connecting brings, with the button, instead of "nothing today"
* Opens by itself once a morning at a moment that allows it, never under the first run, and the
  person can turn that off from the card itself

## Considered Options

* A built-in card app, `endue.day`, that the desk opens once each morning
* Opening the existing full-screen Today view (`desk.today`) each morning
* Keeping the morning briefing's card on screen longer

## Decision Outcome

Chosen option: "a built-in card app", because a window stays where the person puts it, keeps
updating while the day goes on, and leaves the desk usable; the full view stays one press away.

* `apps/day` is a UI app with `data:read` of `event`, `task` and `message`, granted at install as
  every built-in app's declarations are (ADR 0260). It shows the date, the sources it read ("Mac
  Calendar · Reminders · your messages"), today's events with how many overlap, the open tasks due
  by tonight (late ones first) and the unread messages, newest on top; four rows a part, the rest
  counted. A kind the index holds nothing of counts as not connected and offers
  `desk.connectors.open { kinds }`. "See all" runs `desk.today.open`. It reads again on a change of
  the index for its kinds, when its window gets the focus, and when the day turns over.
* The shell's `day/morning.ts` opens it with `desk.apps.open` once a day from 05:00 until noon, and
  the first time at any hour (right after the first run, or after the update that brings it). It
  waits for the desk's start, then until no overlay has shown for six seconds, and holds while the
  screen is locked or away, shared, presented, in a meeting, or while the person talks or writes to
  Eris. It never tries when the app is not installed or is off.
* `desk.day.morning { on? }` switches the morning opening and answers whether it is on; the card's
  footer is its switch. The shell's storage keeps `day-card` = `{ opened, off }`.
* Messages are named "messages", not "mail": the index's `message` kind holds chat too.

### Consequences

* Good, because the first thing the desk shows each morning is the person's own day, and an empty
  part leads to the connection that fills it.
* Good, because nothing new reaches the network: the card reads the local index only.
* Neutral, because the morning briefing still speaks and shows its card; the two say the day in
  words and in a list.
* Bad, because "not connected" is read as "the index holds none of this kind", so a connected
  calendar that has never held an event offers its connection again.
