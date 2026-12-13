---
status: accepted
date: 2026-12-11
decision-makers: Team endue
---

# Command + wheel zooms the canvas about the pointer, and the middle button pans it from anywhere

## Context and Problem Statement

The canvas pans (ADR 0082): Shift + drag on the background or a title bar, a wheel over the
empty background, the map. It never zooms, so a canvas wider than the screen is seen only through
the map, and a pan needs a free spot of background or Shift. People asked for the gestures of
design tools: Command + wheel zooms in and out about the pointer, and a drag with the middle button
held pans from anywhere, over a window too. How is a zoomed canvas drawn, and where does the
pointer meet a window on it?

## Decision Drivers

* A zoom step is one frame, with no page laid out again and no app told a new size
* The canvas point under the pointer stays under it, as in any zoomable canvas
* A press, a grip, a drop and the map meet each window where it is drawn
* Floating and filled windows, the bars, Eris and the map keep their size: they are the screen's
* Nothing else changes for a person who never zooms

## Considered Options

* The compositor scales normal windows' pictures; their layout stays as it is
* Lay normal windows out at the zoomed size, their pages too
* Each page zooms its own content (CSS `zoom`)

## Decision Outcome

Chosen option: "The compositor scales normal windows' pictures", because it keeps every page
and app as it is and costs one scene: each normal window is drawn through a group scaled by the
zoom about the screen's corner, its popups with it.

The zoom is per desktop, in `Desk.zoom` (`desk-wm`), 25% to 200%, and is not saved: the desk
starts at 100%, which stores nothing. A canvas point `c` is drawn at `zoom × (c + pan)`; the plan
keeps each window's rect as laid out, and `HostWindow::seen` / `on_screen` give where it is drawn.
Command + wheel (Windows or Super elsewhere; Control + wheel stays the pages' own) steps the zoom
by `exp(-dy / 200)`, the spread's factor, about the pointer; a step that crosses 100% stops on it,
so windows come back to their own pixels on the way through. A press of the middle button pans
from anywhere as a gesture of the window manager: the canvas moves with the mouse, Escape puts it
back, and a middle click that never moved is handed on to what lies under the pointer. While the
button is held the OS's pointer stays where it went down, as in design tools: each move pans the
canvas by how far the pointer went and puts it back there (`Window::set_cursor_position`), so it
has not wandered off when the pan ends. winit's `CursorGrabMode::Locked` was tried first and let
the pointer wander on a Mac now and then although the OS said it held it. Where the OS cannot put
the pointer anywhere (Wayland), and for a check's input or a headless desk, the canvas follows the
pointer instead. The window losing the keys ends a held pan, so the pointer is never put back
while another app has it. The map's
origin button takes the canvas back to its origin at 100% (a `pan` and a `zoom` edit).

### Consequences

* Good, because a zoom step moves no page, no web view and no app: the compositor draws the same
  textures through another transform, and the motion gate's paths are untouched at 100%.
* Good, because the window manager reads the pointer in each window's units (`Gesture::zoom`):
  moves, resizes, drops, reach, reveals and the cursor all work zoomed.
* Bad, because a zoomed-in window is its picture magnified, softer than at 100%; zoomed out, small
  text is hard to read (smaller copies keep it from shimmering, ADR 0424).
* Bad, because Command + wheel and the middle button's drag no longer reach apps; a middle click
  still does, at its release.
* Bad, because `desk.windows.list` and the brain's snapshot still give windows as laid out, at 100%;
  a press Eris works out from them misses a zoomed window until they say where it is drawn.

## More Information

Issue #1169. `crates/desk-wm/src/zoom.rs`, `crates/desk-wm/src/interact/zoom.rs`,
`desktop/desk/shell/src/compositor_window/zoom.rs`; drawing in `draw.rs` and `draw_popup.rs`.
