---
status: accepted
date: 2026-12-23
decision-makers: Team endue
---

# Her tasks button takes the place of the work map

Takes back the map of [ADR 0804](0804-the-way-to-an-island-glides-and-a-map-shows-every-island.md)
and [ADR 0826](0826-the-work-map-shows-handed-work-and-keeps-what-ended.md); the glide to an island
stays. Builds on [ADR 0729](0729-her-tasks-slide-in-at-the-right-and-the-rail-moves-over.md) (her
task panel) and [ADR 0800](0800-her-works-windows-gather-in-islands-beside-the-persons.md) (islands).

## Context and Problem Statement

Over her islands' cards, in the top right, stood a map button that opened a panel of every island
drawn small: a second place for the same work. Her task panel already lists every task of hers,
with how each goes, and opens the island of one. The person found the map's place odd and asked for
a tasks button in the top right instead, and for no map of its own.

## Decision Drivers

* One place that lists her work: the task panel
* The button over the cards never lies over a window's own controls
* Nothing the person could do with the map is lost: going to an island stays on its card

## Considered Options

* A tasks button in the top right opens her task panel; the map goes
* Keep the map and move its button to the top right
* Keep both buttons

## Decision Outcome

Chosen option: "a tasks button in the top right opens her task panel; the map goes", because the
panel already lists what the map showed, and one button over the cards is all the person asked for.

* **The bar.** It stands over the cards: in the top right while they are at the edge, and at the
  head of the island's column while the person is at an island, as before. It holds "My work" while
  the person is at an island, and "Tasks" with how many of her tasks go on, which opens and closes
  her task panel; at the edge it moves left with the panel as the cards do. The top right is not
  kept at an island: an island's windows reach it, and the bar there lay over their title bars'
  buttons.
* **No map.** `MapPanel.ts`, its tiles and `desk.islands.map` are removed. "work map" typed or
  said opens her tasks.

### Consequences

* Good, because her work is listed in one place, from one button that never covers a window.
* Bad, because the small picture of each island's windows is gone; a card still names its windows,
  and a press on it goes there.
* Bad, because ended islands the map kept until put away are no longer listed apart: the task panel
  lists the last tasks that ended.

## More Information

Code: `packages/runtime/src/islands/Islands.ts`, `card.ts`, `islands.css`;
`packages/runtime/src/shell/task-panel.ts`. Tests: `islands/Islands.test.ts`,
`packages/runtime/e2e/islands.spec.ts`. `docs/ko/desk-structure.md` needs no change.

Amended by [ADR 0969](0969-the-work-map-takes-fleets-place-on-the-agent-bar.md): the map is back, its button first on
the agent bar and not over the cards; "work map" opens it again. Her tasks button stays as decided here.
