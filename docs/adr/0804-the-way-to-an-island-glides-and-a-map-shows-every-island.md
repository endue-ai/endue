---
status: accepted
date: 2026-12-18
decision-makers: Team endue
---

# The way to an island glides, and a map shows every island

Builds on her work's islands
([ADR 0800](0800-her-works-windows-gather-in-islands-beside-the-persons.md)), the windows she
closes ([ADR 0802](0802-she-closes-the-windows-her-work-is-done-with.md)), tidying by words
([ADR 0803](0803-the-desk-tidies-on-a-word-and-makes-room-for-a-new-window.md)), the desktops'
overview ([ADR 0117](0117-desktops-are-a-named-open-ended-list.md)) and the modal's scrim
([ADR 0180](0180-a-modals-scrim-is-the-compositors-and-dialogs-lie-over-the-map.md)).

## Context and Problem Statement

A press on an island's card put the canvas there in one frame. The person's own windows were gone
and other windows stood in their place, with nothing to say that the island lies beside their
work, to its right, and that the same way leads back. With three or four requests going, the cards
at the right edge are also the only place that lists them, one under the other, and say nothing of
where each lies or what stands in it. How does the person see where they are going, and how do
they see all of it at once and choose?

## Decision Drivers

* The person sees the direction: the island is beside their work, and the way back is the same way
* Their hand wins: a wheel or a drag during the motion has the canvas at once
* Reduced motion is one step, as before
* Tests see the same frame every run, on the desk's own clock
* Nothing new in the compositor or the window manager, whose motion gate this would have to pass
* One press, one key or one word from the map to any island, and back to the person's own work

## Considered Options

* The page steps the pan on the desk's clock, and the map is a panel of the overview's kind
* A pan animation in the window manager or the compositor
* A CSS transition of the page's layers
* The islands marked on the canvas map
* Zooming the canvas out until every island is in sight

## Decision Outcome

Chosen option: "the page steps the pan on the desk's clock, and the map is a panel of the
overview's kind".

* **The glide** (`glide.ts`). Going to an island and back moves the canvas of the desktop in front
  over 320 ms, fast first and slowing as it arrives (the ease the composer's motion has). The page
  sends one `pan` a frame through the window manager, the next only once the last is in, each
  where the clock says the canvas is by then; a frame that finds a step still on its way sends
  none. The switch to the island's desktop and the zoom to 100% come first, in one step.
* **The hand wins.** A pan that is not the glide's own (a wheel, a Shift + drag, a window brought
  into sight) ends it where it is. A newer glide ends an older one.
* **The way back is kept only on arrival.** The desk remembers where the person was once the
  canvas is at the island; a glide the hand ended leaves no "My work" to go back to, since the
  person is wherever they put the canvas.
* **Reduced motion**, or a canvas already there, is one pan.
* **The map** (`MapPanel.ts`, `map-tiles.ts`) is a panel on a scrim, as the desktops' overview is:
  the person's own work first, then every island in the order they lie on the canvas. Each is
  drawn small in a box of the free area's proportions with its windows to scale, and says its
  request, its number, how it stands (the card's mark) and how many windows it has. The one the
  person is at is marked. The person's own work is the view they came from while they are away,
  else the view they have, with the windows no island owns.
* **Choosing** one goes there, gliding, and closes the map; an island with no window opens its
  task in the task panel, as its card does. The arrow keys move between them, Enter chooses, Esc or
  a press outside closes it and the keys go back to where they were.
* **Opening it.** `desk.islands.map` ("show the map", "work map", "작업 지도") opens it from a key
  the person gives it, the palette, the talk line and Eris; it answers which islands there are, so
  she can say them. It fails with a reason when there is no island, and while the screen is
  shared: the map says what was asked, as the cards do, and closes when sharing starts.
* **The button.** One bar stands over the cards: at the right edge it holds the map's button,
  at an island "My work" and the button beside it. The button is an icon named by its tooltip, a
  part the compositor draws over windows (`desk.floats`), and is there only while an island is.

A pan animation in the window manager would run on the compositor's own clock and be smoother
under load, but it is a change to `desk-wm` and what the compositor draws while the canvas moves,
which has to keep the motion gate
([ADR 0208](0208-the-compositor-is-judged-on-pixels-while-a-window-moves.md)); a pan is an edit the
runtime already has, and a frame's pan costs what one wheel step costs. A CSS transition moves
only the page's own layers: the windows are the compositor's and would jump while the frames and
cards slid. Marks on the canvas map would put the islands where they lie, but the map is drawn by
the compositor from the canvas as it is
([ADR 0161](0161-the-compositor-draws-the-spread-the-map-and-sleeping-windows-from-surface-textures.md)):
islands a screen and more apart would make every window a few pixels, and it has no room for a
request or how it stands. Zooming out shows the real windows, but at four islands each is a
seventh of its size, nothing can be read, and the way back to 100% is one more thing to undo.

### Consequences

* Good, because the person sees the island lies to the right of their work, and comes back the
  same way
* Good, because every request, where it lies and how it stands is on one panel, one press, key or
  word away
* Good, because nothing changed in the compositor or the window manager: the glide is the `pan`
  edit, the map is a modal of the page
* Good, because the glide runs on the desk's clock: a test steps it frame by frame
* Bad, because each frame's pan crosses to the window manager and back; under load a frame is
  skipped and the canvas moves in larger steps, where a compositor animation would not
* Bad, because the map draws windows as boxes with their app's mark, not live pictures: that needs
  the compositor
* Bad, because the map lists the islands of the runtime's state only, as the cards do: after a
  restart there is none to show
* Bad, because 320 ms is a choice by eye in the browser desk, not a measurement on the Mac; it is
  one constant (`GLIDE_MS`) to change after a look there

## More Information

`packages/runtime/src/islands/`: `glide.ts` (the stepped pan), `go.ts` (going there and back),
`map-tiles.ts` (what the map shows), `MapPanel.ts` (the panel and `desk.islands.map`),
`Islands.ts` and `card.ts` (the bar and the button). The button's part is named in
`desktop/desk/src/compositor-system.ts`. Issue 1675. This is the last of the four steps of the
islands. The map draws the work an island with no window handed off, and keeps what ended until it
is put away: [ADR 0826](0826-the-work-map-shows-handed-work-and-keeps-what-ended.md).

Amended by [ADR 0969](0969-the-work-map-takes-fleets-place-on-the-agent-bar.md): the map's button stands first on the
agent bar, not over the cards, and the map opens with no island too.
