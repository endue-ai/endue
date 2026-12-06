---
status: accepted
date: 2026-12-06
decision-makers: Team endue
---

# Halves and quarters keep clear of the side bars, and tile and cascade share their edges

Amends ADR 0132 for halves and quarters. A maximized window still takes the whole app.

## Context and Problem Statement

Since ADR 0132 every fill takes the whole app, and the bars float above it. For a maximized window
that is the point: the bars slide away while it fills the app (ADR 0221). A half or a quarter keeps
the bars, though, so the agent bar on the left and the rail on the right lie over its outer edge: a
left half's list starts under the agent bar, and a right half's scroll bar sits under the rail
(#1018). Tile and cascade place windows in the free area, 104 px from each side, so a tiled window
and a half have different edges on the same desk. Where should a half or a quarter end, and how do
tile and cascade line up with it?

## Decision Drivers

* Nothing a half or a quarter shows lies under a bar that stays on screen
* A hidden rail leaves its side to the windows
* Tile, cascade and the eight snaps share one left and one right edge
* A maximized window keeps the whole app, and the bars still slide away for it
* The window manager does not read the page's density (#975 and #976 hold that report)

## Considered Options

* The app between the side bars, 8 px clear of each that shows, at the app's full height
* Keep the whole app (ADR 0132 as it was)
* The free area for every fill (ADR 0128 as it was)

## Decision Outcome

Chosen option: "the app between the side bars", because it keeps the size ADR 0132 gave halves and
quarters except the strips under the bars that stay on screen.

* **The area** (`crates/desk-wm/src/geometry.rs`, `between_bars`): from 76 px, the side bars' edge
  (`BAR_EDGE`, 68: the bar's 16 px inset and 52 px width at the default density) plus 8, to 76 px
  before the right edge while the desktop shows the rail (`layout.rail.visible`), else to the right
  edge. The app's whole height: the top and bottom bars float over a half as before.
* **Fills** (`fill.rs`, `snap_rect`; `coordinates.rs`, `screen_rect`): halves and quarters divide
  that area, a 12 px gap between them. `Full` keeps the whole app. Each caller reads the rail of the
  desktop it draws, the window menu's Floating mode too (`toggle_floating`), so a half taken out of
  its fill keeps the size it is drawn at. A drag still snaps at the app's edges (`snap_for`).
* **Arranging** (`arrange.rs`, `tile_area`): tile and cascade fill the same width, from under the top
  bars (or under Eris at home) to above the dock. New windows still open in the free area (`SAFE`,
  `FREE`), and `arrange_area` keeps placing the windows the desk adopts there.
* **Density**: the edge is a constant. At the compact and comfortable densities the 8 px clearance is
  12 or 4 px.

### Consequences

* Good, because a half or a quarter shows all of itself beside the bars: at 1440 × 900 a left half is
  76 to 714 and a right half 726 to 1364.
* Good, because a tiled window, a cascaded one and a half start at the same x.
* Neutral: a half is 638 px wide instead of 714 while the rail shows, 676 while it is hidden.
* Bad, because the clearance follows the default density only, until the window manager hears the
  page's density.

## More Information

Amends ADR 0132 ("Parts") and ADR 0116 (the area tile and cascade fill). `crates/desk-wm/src/{geometry,
fill,coordinates,arrange}.rs`, `crates/desk-wm/src/desk/arrange.rs` (`Desk::rail_shown`),
`crates/desk-wm/src/desk/windows.rs` (`Desk::toggle_floating`); the contract's scene vector
(`specs/bridge/v0/vectors/valid/desk-windows-list-scene.json`: Mail's right half is 638 wide); tests
`crates/desk-wm/tests/{fill,arrange,first_layout,scene}.rs`, e2e `packages/runtime/e2e/arrange.spec.ts`.
