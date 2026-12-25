---
status: accepted
date: 2026-12-18
decision-makers: Team endue
---

# When the windows pile up, the desk offers to lay them out

Builds on the desk's tidying and its making room for a new window
([ADR 0803](0803-the-desk-tidies-on-a-word-and-makes-room-for-a-new-window.md)), the passing
notice it says so with, and her work's islands
([ADR 0800](0800-her-works-windows-gather-in-islands-beside-the-persons.md)).

## Context and Problem Statement

Making room moves one new window beside the window in use, and only when there is free room
beside it. Windows that open one after another, or over windows not in use, still pile up: in a
review of the desk four of five windows were hidden behind others, and nothing told the person
that "tidy up" would lay them out. When does the desk call a set of windows a pile, what does it
do about it, and how does it keep from asking again and again?

## Decision Drivers

* The person decides: by default the desk asks, and lays the windows out only on their word
* One press for the answer, one press back, and a way to stop being asked
* Never a question the person already answered, for the same pile
* Nothing new in the compositor or the window manager
* Quiet while the desk comes back, and at an island, which lays out its own windows

## Considered Options

* Read the pile a while after a window opens, and ask in the status line
* Read it on every change of the windows, moves and focus too
* Tidy by itself as soon as there is a pile, with Undo
* Mark the hidden windows on the desk itself, as the mockup's label over the pile drew it

## Decision Outcome

Chosen option: "read the pile a while after a window opens, and ask in the status line".

* **A pile.** A window is hidden when the windows drawn over it (the desktop in front as the window
  manager draws it: each window's rect on screen and its stacking level) cover 60 % of it or more,
  read at 12 × 12 points so two windows over the same part count once. Three or more of the plain
  windows in sight (those desk.windows.tidy lays out) hidden at once are a pile.
* **When.** 1.5 s after the last window opened, so a window that opens settles first, making room
  included. Not while the desk comes back (until its start is over, three seconds after a profile
  comes in, when a profile's places are put back) and not while the person is at an island.
* **How** (`desk.windows.piling`, Settings › Eris voice › Work islands and tidying): `ask` (the
  default) says in the status line how many windows are hidden, with "Side by side" and "Leave
  them"; `tidy` lays them out and says so with Undo; `off` leaves them.
* **The answer** is `desk.windows.pile` (`answer`: `tidy`, `leave` or `always`). Side by side is
  desk.windows.tidy, the window in use the largest; the line after it says how many windows it
  laid out, with Undo (desk.windows.restore-arrangement) and, when the person was asked, "Don't
  ask next time", which sets the setting to `tidy`. Both lines are passing notices of 10 s.
* **Not again.** Each desktop keeps the pile last offered: how many windows it hid and when. The
  same pile is not offered again until two more windows are hidden or 15 minutes have passed; a
  pile that went away is forgotten, so the next is offered afresh.

Reading on every change would ask while the person drags a window across others. Tidying by
itself moves windows the person placed without their word, which they asked the desk never to do;
it stays a choice the person makes once. A label on the desk over the pile would be a second place
for the desk's words beside the status line.

### Consequences

* Good, because a pile is noticed, and the answer is one press, said back with Undo
* Good, because "Leave them" holds until the pile grows, and "Don't ask next time" ends the
  question
* Good, because the reading is the runtime's alone, from what the window manager already publishes
* Bad, because a pile made by moving windows, not by opening one, is not offered until the next
  window opens
* Bad, because a window floating or pinned over others is not counted, as tidy does not move it
* Bad, because the browser test desk turns piling off so its other specs keep the windows they
  open where they are; the pile's own spec turns it on

## More Information

`packages/runtime/src/tidy/pile.ts` (what is hidden), `pile-ask.ts` (when, the line and the
answer), `settings.ts`; the setting's row is in `packages/runtime/src/settings-ui/eris-islands.ts`.
The browser spec is `packages/runtime/e2e/pile.spec.ts`. Issue 1710.
