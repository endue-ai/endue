---
status: accepted
date: 2026-12-18
decision-makers: Team endue
---

# Her work's windows gather in islands beside the person's

Builds on her tasks and their lines
([ADR 0728](0728-her-requests-are-tasks-she-keeps-hearing-while-they-run.md),
[ADR 0779](0779-her-work-runs-in-lines-and-a-line-that-follows-waits-in-its-session.md)), the task
panel's sentences
([ADR 0769](0769-her-tasks-read-as-a-time-line-and-what-needs-the-person-comes-first.md)), the
canvas's pan and zoom
([ADR 0550](0550-command-wheel-zooms-the-canvas-and-the-middle-button-pans-it.md)) and the threads
of her work ([ADR 0760](0760-her-work-runs-on-threads-outside-the-windows-it-uses.md)).

## Context and Problem Statement

When Eris and the agents work on a request, the apps their tools reach open windows. Each opened
where every window opens: stepped down and to the right of the last, over the window the person
was working in, and took the keys. With a few requests running, the desk was a pile in which the
person could not tell their own windows from her work's, which request a window belonged to, or
how far each piece of work was without opening the task panel.

## Decision Drivers

* Her work never opens over the window the person works in, and never takes the keys from it
* The person sees, without opening anything, what each request's work does now and how it stands
* One press shows a request's windows together, one press goes back
* A window the person asked her to open is the person's, where they would expect it
* No change to the compositor or the window manager: their motion gate cannot be run in the cloud

## Considered Options

* Islands on the canvas beside the person's view, each with a card (runtime only)
* A stage for the person's windows and a wall of her work's, laid out by the window manager
* A desktop of its own for each request's windows

## Decision Outcome

Chosen option: "Islands on the canvas beside the person's view, each with a card", the blend the
person asked for after five rounds of mockups: it needs no new geometry in the window manager, uses
the canvas the desk already pans, and keeps a request's windows a press away.

* **An island is a line of her work** (a request and what follows it) that has a window of its
  own or work that lasts: work handed to an agent, an agent she asks, a place that waits for the
  person or failed. It is listed while its work goes on, while it has windows, and a minute after
  it ended with none.
* **Whose a window is.** A window that first appears while one of her tools is at its app (a row
  of an open task at work or waiting there, or within 1.5 s after) is that line's. It is the
  person's when no call of hers was at its app, when she opened it for the person (`desk.apps.open`,
  `desk.windows.focus`, `desk.views.open`, `desk.agents.open`, any app's `*.open`), and when it
  floats, fills the app or is pinned. A window the island took stays in it until it closes or the
  person puts the island away.
* **Where an island lies.** One screen and 160 px to the right of the person's view for the first,
  each next as far again, on the canvas of the desktop in front, as large as the free area of the
  app. Its windows are laid out there without overlap, the one that waits for the person first and
  largest: one at the size an app opens with, two side by side, three as one large and two stacked,
  then a grid. The window the person used keeps the keys. A window the person then moves or
  resizes is theirs to place: the island lays it out no more. Once no island is left, the row
  starts again beside wherever the person is.
* **The card** says the request, how it stands (the task panel's mark and its one sentence), how
  far her plan is, and a row per piece of work: whose, what it does now, how it stands, and a
  button that opens its window. It is a part the compositor draws over windows (`desk.floats`).
  While the islands are out of sight the cards stand at the right edge of the app, beside the rail;
  at an island, its card stands in the island's own column with the others' under it, so none lies
  over the island's windows. A press on the request pans the canvas there at 100%
  (`desk.islands.show`); "My work" pans back to where the person was (`desk.islands.home`). A card
  with no window opens its task in the task panel. An ended island can be put away: its windows
  are ordinary again.
* **A thread** to a window out of sight in an island ends on the island's card, instead of the
  chip at the screen's edge.
* **The frame** of an island's region is the page's own pixels, under the windows.
* The cards are not shown while the screen is shared: they say what was asked.
* `desk.islands.on` (Settings › Eris voice › Work islands, on) turns the gathering off.

### Consequences

* Good, because her work no longer covers the person's window or takes its keys, and each request's
  windows are together
* Good, because how each piece of work stands is on the desk, by request, without the task panel
* Good, because nothing changed in the compositor or the window manager: the islands are edits the
  runtime already had (`set-geometry`, `pan`, `zoom`, `focus`)
* Bad, because the islands live in the runtime's state only: after a restart the windows stay where
  they were laid out, as ordinary windows, and no island shows
* Bad, because whose a window is, is inferred from when it appeared; a window the person opens by
  hand in the same app within 1.5 s of her call is taken for hers
* Bad, because the pan to an island jumps: the window manager glides a window only when its fill
  changes, so a glide has to be stepped from the page
  ([ADR 0804](0804-the-way-to-an-island-glides-and-a-map-shows-every-island.md) does)
* Bad, because a row shows its app's mark, not a live picture of its window: that needs the
  compositor

## More Information

`packages/runtime/src/islands/`: `own.ts` (whose a window is), `place.ts` (regions and layouts),
`mount.ts` (keeps the account), `model.ts` (what a card says), `card.ts` and `Islands.ts` (the
cards and frames), `go.ts` (going there and back, the commands), `thread-end.ts`. Issue 1662.
Followed by closing the windows her work is done with
([ADR 0802](0802-she-closes-the-windows-her-work-is-done-with.md)) and tidying by words
([ADR 0803](0803-the-desk-tidies-on-a-word-and-makes-room-for-a-new-window.md)), and by the glide
to an island and the map of them
([ADR 0804](0804-the-way-to-an-island-glides-and-a-map-shows-every-island.md)).
