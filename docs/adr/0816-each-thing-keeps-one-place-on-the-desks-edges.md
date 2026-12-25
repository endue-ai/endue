---
status: accepted
date: 2026-12-18
decision-makers: Team endue
---

# Each thing keeps one place on the desk's edges

Builds on the right rail's live tiles ([ADR 0710](0710-the-rail-shows-live-tiles.md)), Eris's
task panel ([ADR 0729](0729-her-tasks-slide-in-at-the-right-and-the-rail-moves-over.md)), Fleet on the
agent bar ([ADR 0542](0542-needs-you-is-an-attention-view-fleet-counts.md)), the shortcut bar
([ADR 0274](0274-a-shortcut-bar-above-the-agent-bar.md)) and the notification centre (#307).

## Context and Problem Statement

A count of the edges of an empty desk found 31 buttons, 7 of them with words, and the same thing
reached from several places: the notifications from the status line's bell and the rail's tile;
the work from Fleet on the agent bar, Eris's task button over the rail, the rail's work tile and
the run chips at the bottom; opening an app from the shortcut bar's Search, its "+", the launcher
at the bottom left and the talk line; the desktop in front named at the top right and the bottom
right. Fleet and Eris's tasks wear the same list icon for two different things. A person new to
the desk does not learn which one to use. Which place does each thing keep, and what of the
others?

## Decision Drivers

* One place per thing, where the person already looks for it
* Nothing lost: every count and every way in survives in the place that stays
* A person who liked every way there can have it back
* Nothing new in the compositor, the window manager or the stores of state

## Considered Options

* A setting, one place each by default, that the shell's root carries and the stylesheet follows,
  with the places that stay taking over what the others showed
* Remove the second ways from the code
* Keep every way there and only give each button words

## Decision Outcome

Chosen option: "a setting the shell's root carries", `desk.shell.edges`: `one` (the default
then) or `all`. Settings › Appearance › Desk edges writes it. Since issue 1808 the default is a
third value, `eris` ([ADR 0841](0841-the-desks-edges-keep-five-places-and-eris-holds-the-rest.md)),
and `one` is a choice.

* **The work** is the rail's work tile. With `one` it counts Eris's work as her task panel does
  (each line of work once, what waits for the person and what is at work) and the runs Fleet says
  need the person, takes the warning tone while any of it waits, and shows while nothing runs,
  with its own glyph, as the way in. Its card lists the tasks (a press opens the agent, as a run
  chip did), the runs, her work and Fleet's, and opens her task panel (desk.eris.tasks) and Fleet.
  Fleet's control on the agent bar, her task button over the rail and the run chips step aside.
* **The notifications** are the rail's tile; the status line's bell steps aside while the rail
  shows that tile, and comes back when the rail is hidden or another app holds `role:rail`.
* **Opening an app** is the shortcut bar's: the launcher's button follows the person's shortcuts
  unless one of them is the launcher, and the launcher at the bottom left steps aside.
* **The desktops** are the top right's; the map strip keeps its place, not the desktop's name.
* With `all` every way there shows, as before.

Taking the second ways out of the code would leave no way back for a person who used them, and
each was asked for in its time. Words on every button alone keep two places for each thing.

### Consequences

* Good, because each thing has one place, and the rail's work tile is always there to press
* Good, because the counts that went with a button that stepped aside (Fleet's, Eris's) live on
  the work tile
* Good, because it is one setting and one stylesheet: the parts keep drawing as they did
* Bad, because the parts that step aside are still built and kept up to date while hidden
* Bad, because the rail's work tile and her task button count her work in two places in code,
  one function shared by both
* Bad, because the browser test desk shows every way there so its other specs keep the edges they
  test; the spec of this change turns `one` on, and the app-level specs name it in their
  `init.yaml` fixtures since the default moved (ADR 0841)

## More Information

`packages/runtime/src/shell/edges.ts` (the setting and the root's `data-edges`), `edges.css`,
`rail-tiles.ts`, `rail-cards.ts`, `Rail.ts`, `task-detail.ts` (`herWork`),
`packages/runtime/src/system/ShortcutBar.ts`, `packages/runtime/src/settings-ui/panels.ts`. The
browser spec is `packages/runtime/e2e/one-place.spec.ts`. Issue 1714. Followed by the names on the edges for a
new desk's first week.

Amended by [ADR 0969](0969-the-work-map-takes-fleets-place-on-the-agent-bar.md): the work map stands where Fleet did on the
agent bar and steps aside with `one` as Fleet did; the rail's work card opens the map.
