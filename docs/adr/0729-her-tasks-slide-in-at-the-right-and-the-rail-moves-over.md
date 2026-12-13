---
status: accepted
date: 2026-12-13
decision-makers: Team endue
---

# Her tasks slide in at the right, and the rail moves over

Continues [ADR 0728](0728-her-requests-are-tasks-she-keeps-hearing-while-they-run.md) (her requests
are tasks) and [ADR 0710](0710-the-rail-shows-live-tiles.md) (the rail shows live tiles).

## Context and Problem Statement

Eris now works on several requests at once, and each is a numbered task in the store. Her card
follows only the newest, and the rail's work tile counts endue AI's tasks and the local runs, not
hers. The person asked to see what she works on at the right edge: a button there, and a panel that
comes in from the right when pressed, with the buttons at the right moving left with it rather than
being covered. Where does the panel sit, what does it show, and how do the rail and its cards make
room?

## Decision Drivers

* One press shows every task of hers, what it does and for how long, and stops one
* The rail stays usable while the panel is out: nothing of it lies under the panel
* No new part for the compositor to learn: what the page draws over the windows is already a part
* The canvas map at the bottom right keeps its place

## Considered Options

* A button over the rail and a panel at the right edge; the rail, its cards and the button slide
  left by the panel's width
* A new tile in the rail whose card lists the tasks
* Her card lists every task

## Decision Outcome

Chosen option: "a button over the rail and a panel at the right edge", because a card beside a tile
is too small for several tasks with their buttons, a new tile would make the rail taller than the
canvas map under it counts on (draw_map.rs), and her card is hers for the turn she speaks about.

* `shell/task-panel.ts`: a button in a floating capsule over the rail, in its column, with how many
  tasks are at work (hers and the work she handed to other agents) and the warning tone while one
  waits for the person. A press, or `desk.eris.tasks`, slides the panel in from the right edge;
  its close button and Escape put it away. Both are overlays (`.popover`), so the compositor draws
  them above every window and lets them hear the pointer (`desk.overlays`, ADR 0160).
* The panel lists what waits for the person, what is at work (its number, its line, what it works
  with now and for how long, Stop), the tasks handed to other agents (Stop through
  `desk.eris.stop-task`) and the last tasks that ended, with their answer's first line. A task that
  waits has Answer, which puts the caret in the talk line: answers are words (ADR 0725).
* While it is out the mode layer carries `data-task-panel="open"`: the rail, the button and the
  rail's cards `translate` left by the panel's width plus a gap, with the curve the rail goes away
  with (ADR 0221); a part sent away keeps its own translate. The panel ends above the canvas map.

### Consequences

* Good, because every task of hers can be seen and stopped in one place, beside the rail.
* Good, because the compositor learns nothing new: the panel and the button are overlays.
* Bad, because a canvas map made taller than the default reaches under the panel's foot.
* Neutral: the panel does not come out by itself; the button's count says that something runs.

### Confirmation

`packages/runtime/src/shell/task-panel.test.ts` (the count, the slide, the groups, Stop, the empty
state). By hand: ask Eris two things in a row, press the button over the rail, stop one.
