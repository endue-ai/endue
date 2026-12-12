---
status: accepted
date: 2026-12-12
decision-makers: Team endue
---

# Eris asks on the phone, and tells it while the person is away

## Context and Problem Statement

A paired phone talks to Eris (ADR 0645) and lists what waits, but the person can only answer at the
desk: a tier 3 act that cannot be taken back needs the number on the desk's screen (ADR 0444), and
her questions (ADR 0621) are asked aloud at the desk. While the person is away from the desk
(ADR 0631) what she would say first is held until they come back, even when their phone has the
page open. How does the phone answer her questions, including one that cannot be taken back,
without a button that approves and without a second place that decides, and how do her lines
reach the person who is away with their phone?

## Decision Drivers

* Approvals are answered in words, never by a button (#1288); a word alone never approves a tier 3
  act (ADR 0444)
* One place decides: the runtime's queue of questions (ADR 0621), with the answers the cards offer
  (ADR 0623)
* A line typed on the phone that is not an answer goes to Eris as before, and loses no time
* What reached the phone is not said again at the desk; with no page open nothing is lost

## Considered Options

* Approve and Deny buttons on the phone page
* Show the desk's own number on the phone
* The phone shows the questions; its lines are read by the runtime first, with a number of its own
  for a tier 3 question

## Decision Outcome

Chosen option: "the runtime reads the phone's lines first, with a number of its own", because the
other two either approve by button or let the number shown on the desk's screen be read away from
the desk, where it no longer proves the person saw that screen.

* `phone.asks { items }` (runtime only) publishes her questions to every open page and every page
  that opens; the list replaces the one before and an empty list clears it. Each item has its line
  (what will happen), its tier and, for tier 3, a two-digit number made for the phone, not the one
  on the desk's screen. The page shows them first; a tier 3 one shows its number and the hint to
  type it, or to send "at the desk".
* While questions are published, a line from the phone goes to the runtime first as the event
  `phone.line { deviceId, lineId, text }`. The runtime reads it with the queue's rules and answers
  `phone.lineTaken { lineId, taken, reply? }`: taken, the phone shows her reply and no turn starts;
  not taken, the line goes to Eris as the person's. With no verdict in 2 seconds it goes to Eris
  too. With no questions published there is no detour.
* On the phone a tier 3 question takes only its phone number; "응", "yes" or a wrong number keeps it
  waiting and the reply asks for the number. "책상에서", "at the desk", "デスクで", "在桌前", "au
  bureau" or "am Schreibtisch" leaves it for the desk and takes it off the phone. A tier 2 question
  takes the spoken answers of ADR 0623 (yes, for this conversation, no, later).
* `phone.tell { text, kind }` (runtime only) says her line to every open page now and answers how
  many it reached; nothing is kept for a page that opens later. While the person is away, a line
  the gate (ADR 0630) holds, or held before they went away, is told to the open pages; one a page
  took leaves the held list, so the return's catch-up neither says nor counts it. With no page open
  it stays held as ADR 0631 says. A question still unanswered is still asked at the desk, because it
  still waits.

### Consequences

* Good, because the person answers from the sofa as at the desk, in words, and an act that cannot be
  taken back still needs a number shown only on their own paired screen.
* Good, because the queue stays the one place that decides; the page only shows and forwards.
* Bad, because a line typed while questions wait can take up to 2 seconds longer to reach Eris when
  the runtime does not answer.
* Bad, because a part of the desk that speaks first reaches the phone only through the gate; one
  that keeps its own moment logic must call it to get there.

## More Information

Issue #1311, epic #1289. The phone page: ADR 0645. Questions in words: ADR 0621, ADR 0623. The
number for acts that cannot be taken back: ADR 0444. Reading the room and away: ADR 0630, ADR 0631.
