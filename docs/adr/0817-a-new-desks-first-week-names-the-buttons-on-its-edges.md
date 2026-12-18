---
status: accepted
date: 2026-12-18
decision-makers: Team endue
---

# A new desk's first week names the buttons on its edges

Builds on each thing keeping one place on the desk's edges
([ADR 0816](0816-each-thing-keeps-one-place-on-the-desks-edges.md)), the shortcut bar
([ADR 0274](0274-a-shortcut-bar-above-the-agent-bar.md)) and the first week's lines to try
([ADR 0811](0811-a-new-desk-offers-three-lines-to-try-for-a-week.md)). Keeps the agent bar folded, as
[ADR 0555](0555-the-talk-line-lies-over-the-canvas-map-with-its-field-first.md) left it.

## Context and Problem Statement

Of the 31 buttons on an empty desk's edges, 7 had words. The left bars are icons and initials: a
magnifier, a "+", a letter in a circle for each agent and each space, another "+", a grid, a
person. A tooltip names each, but only to a person who hovers, and a person new to the desk does
not know what to hover. The review that counted them drew a wide panel of names at the left for
the first week. How does a new desk name its edges' buttons, and for how long?

## Decision Drivers

* A person learns the icons by sight in the first days, then needs the words no more
* The windows' area is not narrowed: it starts 76 px from the left (`islands/place.ts` INSETS), and
  tidying, islands and making room all lay windows out from there
* The agent bar never unfolds into a list: the person asked for its Show names to go (ADR 0555)
* A person who wants the words for good, or never, can say so

## Considered Options

* A word under each button, inside the bar's own width, for a desk's first seven days
* A wide panel of names at the left for the first week, as the review drew it
* The tooltips alone, shown sooner

## Decision Outcome

Chosen option: "a word under each button", `desk.shell.names`: `week` (the default), `always` or
`off`. Settings › Appearance › Desk edges writes it.

* The desk's store keeps when its week began (`edge-names`, `{ since }`), written the first time
  the shell starts with none; the names show from then for seven days, and the shell's root says
  so (`data-names`). The week ends by itself at its time, with the desk running.
* Each bar puts a word after its button, hidden from screen readers (the button is named already)
  and shown only while the root says so (`names.css`): the shortcut bar's shortcuts, All apps and
  "+" (Add); on the agent bar each agent's and space's name, Fleet, and its "+" buttons and Browse;
  at the bottom left the launcher (Apps) and the person (their name, else Me); on the rail, which
  has words on its tiles already, Arrange.
* A word is as small as the rail's tiles' words and as wide as its bar; a longer one ends in an
  ellipsis, and the fixed words are chosen to fit (Korean's "+" under the agents and spaces says
  추가). Each word adds a line to its bar; the shortcut bar tells the agent bar under it
  (`--bar-name-room`, system.css), and the agent bar scrolls as it did when it outgrows its room.
* A button that steps aside with each thing in one place (ADR 0816) takes its word with it.

A wide panel would lie over the windows' area, or push it right for a week and then back, moving
every island, tidy and window the person placed; it is also the unfolded list ADR 0555 removed.
Tooltips shown sooner still ask the person to find each button first.

### Consequences

* Good, because the words stand where the buttons are, the first time the person looks
* Good, because nothing moves when the week ends: the words go and the bars grow shorter
* Good, because the tooltips and the buttons' names for screen readers are unchanged
* Bad, because a bar of many agents and spaces is taller for a week, and scrolls sooner
* Bad, because a long agent's or space's name is cut short under its avatar
* Bad, because the browser test desk turns the names off, so its other specs and snapshots keep
  the edges they test; the spec of this change turns them on

## More Information

`packages/runtime/src/shell/names.ts` (the setting, the week, `withName`), `names.css`,
`SideBar.ts`, `SideBarEndue.ts`, `Rail.ts`, `packages/runtime/src/system/ShortcutBar.ts`,
`AccountBar.ts`, `system.css`, `packages/runtime/src/settings-ui/panels.ts`,
`packages/runtime/src/keeps/registry.ts`. The browser spec is
`packages/runtime/e2e/edge-names.spec.ts`. Issue 1718.
