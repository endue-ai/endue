---
status: accepted
date: 2026-12-12
decision-makers: Team endue
---

# Eris draws her marks in a see-through window per display

## Context and Problem Statement

Hands-free use (ADR 0444) numbers what can be pressed in the window in front and lays a 3x3 grid
over the main display, and the core sends those numbers to the runtime as `voice.numbers`; nothing
draws them, so "press 4" has nothing to point at. Eris also cannot show where something is: asked
"where is the Save button?", she can only describe it. How does the desk draw over every app,
without taking a click or the focus from the app in front, and how does Eris ask for it?

## Decision Drivers

* Over every app, Space and full-screen Space, on every display, at each display's own scale
* Never takes a click, a key or the focus; hidden while there is nothing to show
* Left out of screen captures where the OS allows
* Drawn in the theme's colours, and testable without a browser engine
* Eris finds a control by its name first, and by what she sees only when the interface says nothing

## Considered Options

* A web page in a floating CEF window, as the HUD (ADR 0604)
* Native drawing per OS (Core Animation layers on macOS, a layered window on Windows)
* desk-compositor drawing into a see-through wgpu window per display

## Decision Outcome

Chosen option: "desk-compositor in a see-through window per display", because a windowed CEF
browser cannot be transparent (CEF paints its background opaque), native layers would be three
drawing codes to keep alike, and the compositor already sets text, rounded boxes, strokes and
shadows from the theme's tokens and renders headless in tests.

* A new crate, `desk-overlay`, says what each display draws: `plan` puts each tag on the display
  holding its centre and the ring on the one it overlaps most, in that display's points, kept on
  it; a tag of at least 120 by 80 points is a grid cell (outlined, its number in its middle),
  smaller ones get a badge at their top left corner. The ring stands 6 points outside its frame
  with a caption of one line below it, above it at the display's bottom. `Look` takes `primary`,
  `primaryForeground`, `accent`, `tooltip` and `tooltipText`, keeping 4.5:1 for words; `scene`
  builds it as a desk-compositor scene on a clear background.
* The shell (`eris_overlay.rs`) hears the core's `voice.numbers`, `computer.point` and
  `computer.activity` itself; the runtime and the HUD are not involved. Each display gets a
  borderless window made when first needed: transparent, hit test off, joined to every Space,
  over the menu bar on macOS, out of captures (`float`). Its surface goes to one drawing thread
  with a device of its own, which draws only when the marks change. A surface that offers no
  see-through mode draws nothing, and its window hides, rather than cover the display. Windows
  draws through DirectComposition (`DxgiFromVisual`), the one way DX12 draws see-through.
* The bridge gains `computer.point` under `computer:see`: a frame in global points, a caption of at
  most 80 characters cut to one line, and 1 to 15 seconds, 4 by default; the core checks it and
  sends the event `computer.point` to the runtime. It reaches nothing of the computer, so it needs
  no driver and no approval. A new ring replaces the last; Stop takes the ring and the numbers away.
* Eris asks through `endue.computer.point`, a read-only tool: by title and role it finds the
  control in the accessibility tree of the app in front (or the app named) and rings its frame;
  when nothing is found it says so and asks her to look at the screen (`endue.computer.look`) and
  pass the frame she saw. The core runs no vision model, and the grammar gets no phrase: the line
  is her turn's.

### Consequences

* Good, because "press 4" and the grid have numbers to look at, and "where is …" is answered on
  the screen.
* Good, because the windows cannot take a press, so a mark never gets in the way of the app.
* Bad, because the overlay holds a second GPU device beside the compositor's while it has drawn.
* Bad, because macOS 15.4 and later still capture windows marked `sharingType = none` through
  ScreenCaptureKit, so a shared Mac screen shows the marks.
* Bad, because the windows sit at the floating level on Windows and Linux, under other always-on-top
  windows, and Windows and Linux are only type-checked: their see-through surfaces and click-through
  are checked by hand later.
* Neutral, because on Windows with displays of different scales, the points the computer driver
  gives and the shell's logical points can differ, as for the HUD (ADR 0604).

## More Information

Issue #1276 (JV-07a), epic #1289. Related: ADR 0444 (hands-free use), ADR 0120 (floating
windows), ADR 0146 (the compositor's tokens), ADR 0604 (the HUD).
