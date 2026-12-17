---
status: accepted
date: 2026-12-18
decision-makers: Team endue
---

# The desk tidies on a word and makes room for a new window

Builds on tile, cascade and restore
([ADR 0116](0116-windows-tile-cascade-and-spread-from-the-right-edge.md)), undo as a property of
the command registry ([ADR 0077](0077-undo-is-a-property-of-the-command-registry.md)), her work's
islands ([ADR 0800](0800-her-works-windows-gather-in-islands-beside-the-persons.md)) and the
windows she closes ([ADR 0802](0802-she-closes-the-windows-her-work-is-done-with.md)).

## Context and Problem Statement

Islands keep Eris's own windows out of the person's way. The person's own windows still pile up:
a new window opens over the one in use, tile shrinks every window to the same small cell, and
only tile and cascade can be put back. The person asked that windows be tidied by a spoken word,
by a typed one, and by the desk itself when it is needed. What may the desk move by itself, how
does it say so, and how is all of it put back?

## Decision Drivers

* A window the person placed is never moved for them without their word
* Whatever the desk moved goes back with one word or one press
* The window in use stays the largest, and stays in sight
* One "as before", whoever arranged last: the window manager or the desk
* Nothing new in the compositor or the window manager, whose motion gate this would have to pass

## Considered Options

* Three commands of the runtime that keep what they replace, restore asking the runtime first
* New arrangement kinds in the window manager (`desk-wm` `Arranger`)
* Making room by putting another window in the drawer, as the round-5 mockup drew it
* A line of its own above the talk line for what the desk did

## Decision Outcome

Chosen option: "three commands of the runtime that keep what they replace", with the desk running
one of them by itself for a new window.

* **Tidy** (`desk.windows.tidy`). The plain windows the person sees (not floating, not filled, not
  pinned; a third of each or more on screen) are laid out in the free area without overlap, the
  window in use first: two share the width six to four, up to four stand as one large window with
  the rest stacked at its right, up to seven as one half beside a grid of two columns, and more
  take equal cells. At a work island the island lays all its windows out again, those the person
  had moved too.
* **Only these** (`desk.windows.feature`). The windows named, the window in use when none is, take
  the view by the same layout; every other plain window in sight goes into the drawer. A window of
  an island it touches is the person's to place from then on.
* **Make room** (`desk.windows.make-room`). A window moves beside the one it overlaps: into the
  strip right of it, left of it, below or above, where it covers the least of the other windows,
  then where it keeps the most of its size. It shrinks to the strip, never under 400 × 300, and
  stays when no strip is that large or it still overlaps after the move.
* **As before.** Each of the three answers what it replaced (`Tidied`: where every window it moved
  was, and which it put in the drawer) and names `desk.windows.restore-arrangement` as its undo.
  The store keeps these, twenty a desktop, in the order they happened, with a mark for each tile
  and cascade. Restore puts back the latest of the desktop in front: the desk's own from its
  entry, the window manager's by the window manager. The rail's Restore is offered for both.
* **By itself.** When one new window appears over the window in use, the desk runs make-room for
  it. It leaves alone a window an island took, a window back in the place it left, a tab pulled
  out into a window of its own, windows that appear several at once, the desk coming back (until
  its start is over, for three seconds after a profile comes in, and when a profile's places are
  put back), and every window while the person is at an island. Nothing but the new window moves.
* **How** (`desk.windows.making-room`, Settings › Eris voice › Work islands and tidying): `tell`
  (the default) moves it and says so with Undo, `ask` says which windows overlap with a button that
  puts the new one beside, `quiet` moves it without a word, `off` leaves it.
* **The line is a passing notice.** A notice with `passes` shows in the status line for that long,
  actions and all, then goes; the history, the unread count and those who hear notices never have
  it. A notice with actions otherwise stays until dismissed, which a move of one window is not
  worth.

New kinds in the window manager would arrange in one place, but every change there has to keep
the motion gate
([ADR 0208](0208-the-compositor-is-judged-on-pixels-while-a-window-moves.md)), and nothing here
needs it to know more than a window's geometry. Putting another window in the drawer to make room
moves a window the person placed, which they asked the desk never to do by itself. A line of its
own above the talk line would be a second place for notices beside the status line.

### Consequences

* Good, because "tidy up", "only these, large" and "as before" work said, typed, from the palette
  and from Eris's own judgment, and each is one step back
* Good, because the window in use is not left covered when there is room beside it
* Good, because nothing the person placed moves without their word
* Bad, because a new window may land over a window that is not in use when no strip is free
* Bad, because a new window stays where it opened when the window in use fills the view or is
  snapped to a part of it
* Bad, because the runtime and the window manager each keep arrangements; the order between them
  is the runtime's marks, lost on a reload
* Bad, because the browser test desk turns making-room off so its other specs keep the places
  windows open at; the app-level tests run with the default

## More Information

`packages/runtime/src/tidy/`: `layout.ts` (where tidied windows go), `room.ts` (room beside a
window), `commands.ts`, `log.ts` (as before), `auto.ts` (by itself), `settings.ts`. Restore asks
it first in `packages/runtime/src/arrange/commands.ts`; `packages/runtime/src/notify.ts` has the
passing notice. Issue 1673. Followed by the glide to an island and the map of them
([ADR 0804](0804-the-way-to-an-island-glides-and-a-map-shows-every-island.md)).
