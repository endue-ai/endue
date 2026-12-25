---
status: accepted
date: 2026-12-17
decision-makers: Team endue
---

# Her teaching marks stay on the screen until the person clears them

Amends [ADR 0635](0635-eris-draws-her-marks-in-a-see-through-window-per-display.md) (Eris draws over
other apps) and [ADR 0604](0604-a-small-hud-over-other-apps-shows-what-eris-heard.md) (her HUD
over other apps).

## Context and Problem Statement

`computer.point` rings one thing for a few seconds: enough for "where is Save?", not for "how do I
export this as a PDF?", where the person does three or four steps in order and looks back at the
screen between them. A ring that is gone after four seconds, and replaced by the next, leaves them
to remember the order. How can Eris leave the steps on the screen while the person follows them,
and how do they go away again?

## Decision Drivers

* The person does the steps themselves: nothing is pressed for them
* The order reads at a glance: a number on each mark and a line from one to the next
* The marks stay while the person works in the app, and go when they say so
* Clearing is one word, a button over other apps, or the stop; never a brain turn
* Nothing new is asked of the OS, and the overlay still takes no clicks

## Considered Options

* `computer.point` gains `stay` and `step`; `computer.point.clear` takes them away
* A new set of methods for lessons, with their own store in the core
* Longer seconds on the ring that is there now

## Decision Outcome

Chosen option: "`stay` and `step` on `computer.point`", because a teaching mark is a ring that
stays, and the overlay, its window per display and its look are already there. Longer seconds would
still keep one ring and no order.

* `computer.point` with `stay: true` keeps its ring until it is cleared; its seconds are ignored and
  the answer says 0. `step` (1 to 9) puts the number on a round badge at the ring's top left corner;
  a mark with the same step replaces the one there, and at most nine stay, the oldest going first.
  The caption is the step's note. Without `stay` the ring passes as before, and may carry a step.
* The overlay joins each numbered mark to the next step there is with a dotted arrow in the ring's
  colour, from just outside one ring to just outside the next, with a chevron of dots at its tip.
  Each dot is drawn on the display that holds it, under the captions. Dots need no turned shapes.
* `computer.point.clear` (computer:see) tells the runtime and the shell with the event of the same
  name; the shell drops the marks that stay. The stop takes them away with everything else.
* The runtime counts the marks from those events. `desk.eris.unmark` clears them and says so, or
  that there are none. "표시 지워", "clear the marks" and their kind in the six languages clear them,
  typed or spoken, without a brain; a bare "지워" or "clear" does only while marks stay, since alone
  it could mean anything. Her HUD shows how many stay, with Clear, as it shows her timers (with
  Listening off too, unless the HUD is off). They go on their own an hour after the last one.
* Eris's tool `endue.computer.point` takes `stay` and `step`, and `endue.computer.clear-marks`
  clears them; both only read.

### Consequences

* Good, because the person follows numbered steps at their own pace, in any app, and clears them in
  one word or one press.
* Good, because the marks are drawn by what draws her rings already: no new window, no new
  permission, hidden while the screen is shared (ADR 0632).
* Bad, because the marks are where the controls were: if the app scrolls or moves, they do not
  follow it.
* Bad, because the HUD's Clear is the only button for them: the overlay itself takes no clicks.
* Neutral, because a bare "지워" goes to her brain when no marks stay, as any other line does.

### Confirmation

`crates/desk-core/tests/computer/point.rs` (a mark that stays with its step, its seconds ignored,
steps out of range refused, the clear for the runtime alone and under computer:see);
`crates/desk-overlay/tests/steps.rs` (one per step and nine at most, the step's badge on the corner,
the arrow's dots between steps and its chevron, none for marks without steps or too close, dots on
two displays), `tests/draw.rs` (the badge and a dot rendered headless, what is ringed showing
through), `tests/look.rs` (the step's number readable); `apps/computer/tests/point.test.ts`;
`packages/runtime/src/eris/marks.test.ts` (the count, the words, the clear and its lines, the hour,
the spoken and typed routes) and `hud-marks.test.ts`; `apps/eris/tests/hud.test.ts` (the HUD's row
and Clear); `desktop/desk/src/shell-hud.test.ts`. By hand on a Mac: ask Eris how to export a page
as a PDF, see numbered marks with arrows over the app, then say "지워" and press Clear on the HUD.
