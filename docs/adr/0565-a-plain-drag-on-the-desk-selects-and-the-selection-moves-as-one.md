---
status: accepted
date: 2026-12-12
decision-makers: Team endue
---

# A plain drag on the empty desk selects windows and profiles, and the selection moves as one

Amends ADR 0296 (the sweep: a plain drag selects too, and Select picks the agents' profiles) and
ADR 0153 (the window manager runs a group's move). Continues ADR 0460 (profiles float on the desk)
and ADR 0550 (a zoomed canvas).

## Context and Problem Statement

On a desktop people expect a drag on the empty background to draw a selection rectangle, pick
everything it touches, and let them move it all at once. On the desk a plain drag on the empty
canvas did nothing. Only Cmd + drag selected, in the sweep's Select mode, and only windows. The
sweep also found windows in the desk's page DOM, which in the app holds no window (ADR 0201), and
it read them where they are laid out, not where a zoomed canvas draws them (ADR 0550). A title bar
moved its own window alone, and each agent profile moved alone. How does a plain drag select, what
does it pick, and how does a selection move?

## Decision Drivers

* A drag on the empty desk selects, as on any desktop; Shift + drag and the middle button still pan
* Windows and the agents' floating profiles are picked by the same area
* The area, the rings and the group's move match what the screen shows, zoomed or not
* The window manager still runs every window gesture (ADR 0153); nothing else moves a window
* One selection: the sweep's bar, its commands and what Eris reads stay as they were

## Considered Options

* A plain drag is the sweep's Select, whatever its mode; the window manager gets a `group` gesture
  that moves the picked windows, and the page moves the picked profiles with the held window
* A new selection of its own beside the sweep's
* Move a selection with window commands after the drop (`desk.display.move` for each window)

## Decision Outcome

Chosen option: "a plain drag is the sweep's Select, with a group gesture", because it reuses the
sweep's area, rings, bar and state, and the windows move live with the pointer.

* **Selecting.** A plain drag (no modifier) from the empty canvas draws the sweep's area and,
  let go, selects what it touches: windows of the desktop in front where they are drawn, read from
  the window manager's desk (a normal window at the zoom, a floating one as laid out, a held one
  where it is held), and the floating profiles, kept in `DeskState.sweep.floats` by view. It
  replaces the selection whatever the sweep's mode is. Cmd + drag keeps the modes, and in Select
  Cmd + Shift + drag still adds. Escape or a plain click on the empty canvas clears the selection.
  A window that leaves the desktop in front and a profile put away leave it.
* **Showing it.** A picked window has the sweep's ring, placed where it is drawn. In the app the
  compositor draws it in the window's own group, 2 px outside its frame and 2 px wide on screen at
  any zoom, from the page's report (`picked`): it is drawn in the same frame as the window, so a
  zoom, a pan or a move never leaves it behind, as the page's ring in `desk.sweep-marks` was a few
  frames late and trailed a Command + wheel zoom (ADR 0550). The page drawn alone keeps its own
  ring. A picked profile is marked on its own box (`data-picked`, in `desk.floats`). The bar
  counts both. Arrange, Snapshot, Ask Eris and Close show while a window is picked; Put away puts
  windows and profiles away.
* **Moving it.** A press on a picked window's title bar grabs `group { window, with }` instead of
  `move`. A press on a picked profile does the same for the first picked window that can move.
  desk-wm moves the grabbed window as a move does, without a snap, and draws the other picked
  windows the same distance on screen away (their units are the zoom's or the screen's). At the
  drop it places them all, each title bar within reach, and publishes once. Escape puts them all
  back. A pinned window and a filled one stay, and a filled grabbed window comes off its fill
  alone. The page reads the distance from the held window and moves the picked profiles and the
  rings by it. They stay where the published desk says the window landed. With no desk soon after
  (250 ms), the move counts as put back. With only profiles picked, the page drags them together.

### Consequences

* Good, because the empty desk behaves as people expect, and the sweep's commands work on what a
  plain drag picked.
* Good, because a group moves at the window manager's frame rate: no window command or publish per
  step, and one publish at the drop.
* Good, because the sweep now finds windows in the app and on a zoomed canvas.
* Bad, because a plain drag on the empty desk can no longer start anything else.
* Bad, because the page learns where a group landed from the next published desk: a drop whose
  desk takes longer than 250 ms puts the profiles back first and then moves them.
* Bad, because the other windows are drawn by the window manager while only the grabbed one is
  held, so the page lays them out at their old places until the drop. What the page draws of them
  is moved to where they are drawn, as for a glide (`host::Places`).

## More Information

Issue #1224. `crates/desk-wm/src/interact/gesture/group.rs`, `interact/pointer.rs`;
`packages/runtime/src/sweep/{Sweep,picked,group}.ts`, `shell/agent-floats.ts`,
`surface/host-gestures.ts`; the ring in `crates/desk-compositor/src/chrome/picked.rs` and
`desktop/desk/shell/src/compositor_window/draw_glow.rs`.
