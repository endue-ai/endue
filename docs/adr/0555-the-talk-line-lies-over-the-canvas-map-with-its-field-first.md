---
status: accepted
date: 2026-12-12
decision-makers: Team endue
---

# The talk line lies over the canvas map with its field first, and the agent bar does not unfold

Amends ADR 0180 (each part of the desk's page has a level; the bars go under the canvas map) and
ADR 0407 (the open talk line's two rows). Removes Show names and the unfolded list of #294.

## Context and Problem Statement

The compositor draws the canvas map over the page's `Bar` parts, the talk pill among them
(`desk.bottom`, ADR 0180). A talk pill moved near the bottom right and opened (640 wide) lies under
the map: its "who answers", agents, microphone and key disappear under the map's window icons,
which read as a broken popover over the line. Open, the pill's first row was the chip and "who
answers" and the field its second (ADR 0407), and the list above it showed "Tell Eris · <line>"
for every line, so two rows stood above what the person types. The agent bar's first control,
Show names, unfolded the bar into a list of names with a Keep open pin (#294); the person asked
for it to go. What draws the line the person types in, and what stands above it?

## Decision Drivers

* Nothing the desk draws of its own covers the line the person types in, wherever it was moved
* A modal still dims the whole desk, the line included (ADR 0180)
* The field is the line's first row, and the tab order reads as the rows do
* Above the field, only what offers a choice: Enter alone already sends a plain line
* No change in `compositor_window`: the motion gate (ADR 0208) stays as it is

## Considered Options

* The pill as a part of its own at the front level, which the page leaves out while a scrim is open
* A new level between the map and the scrims, drawn by `compositor_window/system.rs`
* Keep the pill a bar and push a moved pill clear of the map's box when it opens
* Hide the map while the line is open over it

## Decision Outcome

Chosen option: "the pill as a part of its own at the front level", because the compositor already
draws `Front` parts above the map and its hit test follows the drawing, so the line and its presses
are the page's with no change to the compositor.

* **The part** (`desk_web::sender::PARTS`, `desktop/desk/src/compositor-system.ts`): `desk.talk`,
  the `.talk-pill`, the first part of the front, right after the scrims. The bottom edge still names
  the pill in `desk.bottom`; where the two boxes meet, the box is the front part's (ADR 0180). While a
  modal's scrim is open the page does not name `desk.talk`, so the pill is a bar under the scrim.
* **The rows**: `[orb] [field] [agents] [microphone] [key]` over `[grip] [chip] … [who answers ▾]`,
  still 96 high. The DOM, and so the tab order, follows; at rest the chip keeps its place before the
  key by CSS order.
* **The list above the line** shows when it offers a choice: a command, Make with Eris, a look or
  design request, the helpers. A plain line to Eris or to an agent shows no list; Enter sends it.
  With an agent chosen, the line's own option names the agent (`shell.sayToAgent`), not Eris.
* **The agent bar** has no Show names and no Keep open, and never unfolds. The list's rows and
  captions, `bar-unfold.ts`, `DeskState.agentsPinned` and its place in `desk.session` go. A session
  saved pinned opens folded and is saved without the pin.

### Consequences

* Good, because nothing the desk draws of its own covers the field: only what the person opens over
  it (a dialog, the palette, the first run) does.
* Good, because the compositor's drawing and hit test are untouched: the change is a part's level.
* Good, because the bar is one form again, with less to keep in step (two forms, a fold timer, a pin).
* Bad, because a pill moved over the map covers the part of the map under it while it shows, and a
  press there is the pill's.
* Bad, because the page decides when the line goes under a scrim: a scrim the page does not name
  in `desk.scrim` leaves the line above it.
* Bad, because the names, goals and times the unfolded list showed all at once are now one tooltip
  at a time.

## More Information

Issue #1187. Code: `crates/desk-web/src/sender/system.rs`, `desktop/desk/src/compositor-system.ts`,
`packages/runtime/src/shell/{TalkChrome,Composer,SideBar,SideBarEndue,bar-avatar,bar-new,link,state}.ts`,
`packages/runtime/src/shell/{bottom,chrome,scale}.css`, `packages/runtime/src/system/system.css`. The
pill above the map is checked in the app on macOS; the cloud cannot build the CEF shell. No section of
`docs/ko/desk-structure.md` changes.
