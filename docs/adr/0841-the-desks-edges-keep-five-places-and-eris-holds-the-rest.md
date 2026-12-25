---
status: accepted
date: 2026-12-19
decision-makers: Team endue
---

# The desk's edges keep five places, and Eris holds the rest

Builds on each thing keeping one place on the edges
([ADR 0816](0816-each-thing-keeps-one-place-on-the-desks-edges.md)), Eris's task panel
([ADR 0729](0729-her-tasks-slide-in-at-the-right-and-the-rail-moves-over.md)), her island over
other apps ([ADR 0832](0832-eris-rests-as-an-island-over-other-apps.md)) and the parts the
compositor draws of the desk's own page (ADR 0160).

## Context and Problem Statement

The desk is the canvas where the agents Eris directs put what they make. With one place each
(ADR 0816) its edges still hold eight parts: the status line with its bell, the profile chip, the
desktops, the shortcuts and the agents, the launcher and the person, the rail, her task button and
the talk line with the canvas map. Three of them say how the work stands in three ways (the rail's
work tile, her task button, the run chips), and the rail's clock, sound and battery repeat what the
computer already shows. Over other apps her island already says the same in one sentence. Which
parts does the desk keep, and where does the rest go?

## Decision Drivers

* Eris directs the agents: how the work stands is hers to say, in one place and one sentence
* The windows people already know keep their shape; only the edges change
* The same sentence on the desk as on her island, from one function
* A person can go back with one setting
* Nothing new in the compositor or the window manager

## Considered Options

* A third value of `desk.shell.edges`, `eris`: five places stay, a seat of hers at the top centre
  says how the work stands and opens her tasks, and the person's menu holds the rest
* Take the rail, the bell and the profile chip out of the code
* A new profile whose layout hides the rail

## Decision Outcome

Chosen option: "a third value of `desk.shell.edges`", because the setting and its stylesheet
already send parts aside and the two older values stay as they are. It is the default (see "The
default" below).

* **Five places stay**, as with `all`: the shortcuts and the agents (Fleet's control with them),
  the launcher and the person, the talk line, the canvas map with its strip and the desktop's name,
  and the desktops.
* **Her seat** (`Seat.ts`) is one capsule at the top centre, level with the desktops: her orb and
  the sentence her island says (`eris/island.ts` `islandNow`), whose question waits in the warning
  tone, else who works with how much of it has ended, else that she rests. A press runs
  `desk.eris.tasks`, and her task panel drops from the seat, as tall as what it lists. The seat is
  an overlay part, so the compositor draws it above every window and lets it hear the pointer.
* **What steps aside**: the rail and its cards, her task button, the run chips, the profile chip
  and the bell. A notice's card and the panel of past notices stand under the seat. So does all else
  that drops there: a proposal, her tasks, a sweep's bar, her answers (ADR 0875), her briefing and
  last the notice stand in one column, none on another (`under-seat.ts`), and past notices over it.
* **The person's menu** holds what the bell and the chip opened: Notifications with how many are
  unread (the avatar's dot and name count them too), and the profile in force as a row that opens
  the profile menu in the menu's place.

Taking the parts out of the code leaves no way back, and the app-level tests still press the
rail. A profile can hide the rail but not move what it said to her, and every profile would need
the same change.

### The default

`eris` is the default since issue 1808: a desk with no value for the setting, or whose settings
cannot be read, keeps five places, and Settings › Appearance offers it first. It began as a
choice beside `one`, which stayed the default until the browser tests had run with it
(`packages/runtime/e2e/five-places.spec.ts`). The tests that press the rail, the bell or the
profile chip name the value they are about: the browser fixture's desk keeps `all`, and the
app-level specs start with `desk.shell.edges: one` in their `init.yaml` fixtures, all but the
template's, which the launch spec, the install smoke test and the rest's frame times use.

### Consequences

* Good, because how the work stands is said once, by her, in the words the island uses
* Good, because the canvas has its right edge and its top left back
* Good, because it is one setting: `one` and `all` draw as before, and going back is one choice
* Good, because a new desk starts with the fewest parts on its edges
* Bad, because the clock, the timer, the sound and the battery have no place with `eris`; the
  computer's own menu bar shows them. Arrange's commands and Listening's
  (`desk.eris.listen`) stay in the palette and on their keys
* Bad, because her panel is mounted with the rail: while another app holds `role:rail` the seat
  still says how she stands, and a press opens nothing
* Bad, because the parts that step aside are still built and kept up to date while hidden
* Bad, because the window manager still keeps the rail's room: while a desktop's layout shows the
  rail, halves, quarters and tiled windows stop 76 px before the app's right edge (ADR 0447),
  where nothing stands with `eris`. It reads the layout, not this setting
* Bad, because what stands under the seat (a notice, her task panel) is in the top of the place
  Eris has on a desk that shows her at the top centre (no talk pill, or a layout that puts her
  there): it lies over her while it shows. At rest in the talk line she is out of its way
* Bad, because the first run still draws a rail in the desk it switches on (`apps/onboarding`),
  which the desk that follows no longer shows
* Bad, because the app-level specs run on `one`, the desk they press: at that level only the
  launch spec, the install smoke test and the rest's frame times see the default

## More Information

`packages/runtime/src/shell/edges.ts` and `edges.css` (the value and what steps aside),
`Seat.ts` and `seat.css`, `system/layer.ts` (where the seat mounts), `away.ts` (the seat goes with
the top edge while a window fills the app), `Modes.ts` (the profile menu without its chip),
`system/AccountBar.ts` and `account-menu.ts`, `settings-ui/panels.ts`. Issue 1791; the default,
issue 1808 (`e2e/fixtures/init*.yaml`, `e2e/support/init.test.ts`). The section of
`docs/ko/desk-structure.md` on the shell's edges should name the third value and the default when
it is next revised. Teaching the window manager the setting, moving the app-level specs to the
default and redrawing the first run's desk are later tasks.

Amended by ADR 0871: during her spoken turn the seat says the turn (what she hears, how far along
she is, her answer, question or failure), then how the work stands again.
