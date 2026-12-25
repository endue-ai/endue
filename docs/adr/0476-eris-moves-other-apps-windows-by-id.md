---
status: accepted
date: 2026-12-11
decision-makers: Team endue
---

# Eris moves, sizes, minimises and closes other apps' windows by their id, in a display's work area

Since [ADR 0885](0885-several-acts-in-one-app-are-asked-once.md) a close a plan listed needs no
card of its own; any other close still asks at every call.

## Context and Problem Statement

Eris could list every app's windows (`computer.windows`, ADR 0123) but not change one. "Put Safari
on the left" meant the Window menu's Move & Resize items, found by title and pressed in the
person's language, or a drag of the title bar; a spoken "left half" pressed a chord that only some
apps answer (ADR 0444). Neither knows where the menu bar and the Dock end, so a "half" covered one
of them. Eris's desktop epic (#1094, ED-07, #1101) asks that she arrange other apps' windows on any
display, as she arranges the desk's own (`desk.windows.*`). How does an agent name a window and
what it does to it, and what does each act ask of the person?

## Decision Drivers

* One way to name a window: the id `computer.windows` already lists
* A place lands inside what windows may use, on the display the person means
* Closing loses what a window holds, so it never runs on an earlier answer
* Hands-free and Eris do the same act the same way

## Considered Options

* Keep pressing the Window menu's items and chords, found by title
* Drag the title bar with `computer.input.drag`
* One bridge method, `computer.windows.act`, that acts on a window by id over Accessibility

## Decision Outcome

Chosen: `computer.windows.act`, offered to Eris as `endue.computer.windows` (reads),
`endue.computer.place` and `endue.computer.window`.

* **By id.** The act names a window from `computer.windows`; on macOS the core finds its AX window
  by frame and title in the owning app and sets `AXPosition` and `AXSize`, `AXMinimized` or
  `AXFullScreen`, or presses its close button. The answer is the window after the act, none once it
  is closed.
* **Work areas.** `ComputerDisplay.work` is the display without the menu bar and the Dock
  (`NSScreen.visibleFrame`, the bounds when it cannot be read). `place` (halves, quarters, fill,
  centre) and `display` resolve in the core to a frame inside that work area; an explicit frame
  is taken as given. A window that keeps its own size, or is in a full-screen space, is an error
  that says so, rather than a frame half applied.
* **Cards.** Every act is a computer act of the app that owns the window (`perm.approval` action
  `computer.windows.act`), under the app allowance of ADR 0375; `close` asks at every call and
  offers only once or deny, as `quit` and a `confirm` verb do (ADR 0475).
* **Hands-free.** The spoken "left half", "full screen", "minimise" and "close window" act on the
  front window the same way; next and previous window keep their chords.

### Consequences

* Good, because "Safari left, Mail right" is two calls with no screenshot, and lands under the menu
  bar on whichever display holds the window.
* Good, because the act does not depend on the language of the app's menus.
* Bad, because an AX window is matched by frame and title: two windows of one app with the same
  frame and no title can be confused, and the first is taken.
* Bad, because the Accessibility attributes need the Accessibility permission, and a window's title
  needs Screen Recording; without them only frame matching is left.

## More Information

Issue #1101. Hands-free's spoken window commands (ADR 0444) now take this act. Not here: Spaces (moving a window to another
desktop), stage manager, and the desk's own windows, which stay with `desk.windows.*`.
