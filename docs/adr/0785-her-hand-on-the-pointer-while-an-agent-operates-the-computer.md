---
status: accepted
date: 2026-12-17
decision-makers: Team endue
---

# Her hand on the pointer while an agent operates the computer

Amends [ADR 0635](0635-eris-draws-her-marks-in-a-see-through-window-per-display.md) (Eris draws over other
apps) and goes with [ADR 0784](0784-the-persons-hands-win-an-agents-input-waits-while-they-use-the-computer.md)
(the person's hands win).

## Context and Problem Statement

When Eris or another agent operates the computer, the banner at the top says so, but the person's
eye is on the pointer, and the pointer looks the same whoever moves it. Between her acts it stands
still where she left it, and a person who reaches for it cannot tell whether it is about to move
again. How should the pointer say whose it is, without a second cursor and without a new
permission?

## Decision Drivers

* The mark is where the eye is: on the pointer, over every app
* It does not blink between the acts of one piece of work
* It is never on the person's pointer: not while they use it, not after they move it
* Nothing more is read from the computer than the pointer's position, and only while it matters
* Testable without a window or a pointer

## Considered Options

* The overlay draws a ring round the pointer's tip and the agent's name on a pill beside it,
  following the pointer it reads while an act runs
* Each act's `computer.activity` carries the point it acts at, and the mark is drawn there
* Change the system cursor's image while an agent acts

## Decision Outcome

Chosen option: "the overlay follows the pointer it reads", because the see-through window per
display is already there for her numbers and rings (ADR 0635) and reading the pointer needs no
permission. A point carried by the event would miss key and text acts, which act where the pointer
already is, and a drag's path; changing the system cursor touches every app and is not allowed on
every system.

* `desk_overlay::Hand { at, who }` in `Marks`; `plan` puts it on the display that holds the tip: a
  ring round the tip and the name's pill below and right of it, flipped left or up where the
  display ends, in her gold (the theme's `eris`, words kept readable on it).
* `desk_overlay::Follow` holds when it shows. `computer.activity` `acting` from an agent starts
  it and the pointer is read every 50 ms; `done` or `failed` keeps it where it is for 10 s, as long
  as the banner stays, so the next act takes it on without a blink; `waiting` (the person's hands,
  ADR 0784) takes it away until the act goes on; a pointer moved more than 3 points while no act
  runs is the person's, and it goes; the stop takes it away. Acts with no agent never show it.
* The shell's overlay thread reads the pointer through desk-computer only while an act runs or the
  hand shows, and draws only when the hand changed. Where the pointer cannot be read, no hand is
  drawn. While the screen is shared it hides with the other marks (ADR 0632).

### Consequences

* Good, because the person sees at a glance that the pointer is hers, and that it is theirs again
  once they move it.
* Good, because nothing new is asked of the OS and nothing is read while no agent acts.
* Bad, because the mark jumps with the pointer rather than gliding, and lags it by up to 50 ms.
* Bad, because on a busy act the display's overlay is redrawn up to 20 times a second while the
  pointer moves (a drag).
* Neutral, because the name comes from the agent's id (Eris, or the id with a capital), as the
  banner says it.

### Confirmation

`crates/desk-overlay/tests/follow.rs` (following, staying, the person's move, waiting, the stop,
when the pointer is read), `tests/layout.rs` (the pill's place, its flips, the display, a long name)
and `tests/draw.rs` (the gold pill beside a tip that shows through, rendered headless). By hand on a
Mac: ask Eris to click something in another app, see her name ride the pointer, and move the mouse
to see it go.
