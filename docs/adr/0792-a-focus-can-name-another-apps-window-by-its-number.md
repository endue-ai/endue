---
status: accepted
date: 2026-12-17
decision-makers: Team endue
---

# A focus can name another app's window by its number

Extends [ADR 0760](0760-her-work-runs-on-threads-outside-the-windows-it-uses.md) (an answer's
`focus` and the ticks in a window's margin) to the windows of other apps that her threads reach
([ADR 0790](0790-her-threads-reach-windows-outside-the-desk-calm-over-other-apps.md)), through
the computer app ([ADR 0123](0123-eris-uses-the-computer-under-computer-grants-and-approvals.md)).

## Context and Problem Statement

On the desk, a tick in a window's margin shows where in that window her answer lies: the app says
which regions of its own page it read or wrote (`CmdFocus`), and the desk marks them from outside.
When she works in another app through `computer.*` (finds a button in Mail, presses it, types in a
field of Safari), her thread reaches that app's window, but its margin stays bare: `CmdFocus` can
only name a surface of the provider's own manifest, so the computer app has no way to say "these
points of that window". ADR 0760 left this to a later decision. How does an answer say where in
another app's window it lies, and who draws it?

## Decision Drivers

* The same picture as on the desk: ticks beside the regions, dots for earlier reads
* Nothing drawn over any window, the app's own content included
* Regions measured where they are true: the window an element lies in moves, the screen does not
* A spec change that leaves every existing answer valid

## Considered Options

* `CmdFocus.window`: the number the OS gives the window, with regions in its points
* No ticks on other apps' windows: the thread and its rim alone

## Decision Outcome

Chosen option: "`CmdFocus.window`", because the OS's window number is what `computer.windows`
already lists and what her threads already reach (ADR 0790), and points from the window's corner
stay true while it moves.

* `CmdFocus` gains `window`, an integer at least 0, and never with `surface`. Its regions are then
  in points from that window's top left corner. The SDK's `fitShown` keeps it; a bad number falls
  back to the provider's own surface.
* The computer app answers a focus from `endue.computer.find`, `point` (read), `click` and `type`
  (write): the elements' accessibility frames, a 12-point box round a click by point, the field she
  last pressed for typing; in the front ordinary window on the screen that holds the first one's
  middle (of the element's app when known), cut to it, eight at most. An element's title or
  description is the gist, never its value. When no window holds it, or the windows can't be read,
  the answer goes alone.
* A computer call that names no app takes the app its answer says it reached, so its thread goes to
  that app's window.
* The desk's page sends a thread's regions and earlier reads with the thread (`outside-threads.ts`)
  only for the window its latest answer names, and only once the thread is at the window; the desk's
  own canvas draws no ticks from such a focus.
* The overlay (`desk-overlay` `ticks`) draws them as on the desk: seven points outside the frame on
  the side facing her (the right when she is not on the screen), at least six points long, cut to
  the window, a three-point dot for an earlier read, none where another window lies in that margin;
  each by the display that holds it, hidden while the screen is shared like every mark (ADR 0632).

### Consequences

* Good, because her work in Mail or Safari is placed as precisely as in a desk app.
* Good, because answers without `window` are unchanged.
* Bad, because a window that moves between the answer and the next look of the overlay (500 ms)
  shows its ticks late, as its rim already does.
* Bad, because typing marks the field she last pressed, which a key that moved the focus (Tab)
  makes wrong until her next press.
* Neutral, because Mail, Notes and Safari reads through scripting (ADR 0765) read data, not the
  screen, and mark nothing.

### Confirmation

Contract vectors `cmd-answer-request-focus-window.json` (valid) and
`cmd-answer-focus-window-and-surface.json`, `cmd-answer-focus-window-negative.json` (invalid);
`packages/app-sdk/src/answer-with.test.ts`; `apps/computer/tests/focus.test.ts`;
`packages/runtime/src/eris/outside-threads.test.ts`, `os-apps.test.ts`, `turn.test.ts`;
`crates/desk-overlay/tests/ticks.rs` and `draw.rs`; the shell's `outside.rs` tests. By hand on a Mac:
`docs/qa/eris-light-threads.md`.

## Pros and Cons of the Options

### `CmdFocus.window`

* Good, because one optional field carries it, in a unit the OS and the overlay share.
* Bad, because the spec grows a field only the computer app sends today.

### No ticks on other apps' windows

* Good, because nothing changes.
* Bad, because the thread says which window but not where in it, unlike every desk window.
