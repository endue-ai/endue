---
status: accepted
date: 2026-12-24
decision-makers: Team endue
---

# Ways, trees, pages, finders, faces and histories are classes over the page's own rows

Extends [ADR 0265](0265-the-endue-look-follows-endue-ai-design.md) (the kit) as
[ADR 0956](0956-what-stands-over-a-page-is-the-browsers-own-dialog-with-the-kits-parts.md) did for dialogs.

## Context and Problem Statement

Nine apps had a tree, and each drew its own: five signs for "this opens", four ways to step in, and arrows that
did different things or nothing. Six drew who someone was, two of them in a colour computed from the name,
which looked like a state and was none. Two said "page 2 of 12" and one "‹ rows ›" with letters for arrows. The
palette and the model picker found one of many in two ways. What was done and when stood in tables, in lines
joined by dots, and once as a raw time stamp. What are these parts, and who draws them?

## Decision Drivers

* One key does one thing in every tree, and one row of it is a stop for Tab
* A list of a hundred thousand rows draws only those in sight, so a part cannot own the rows
* A colour means something, or is not there
* One look in the apps, in the desk's own windows and in the apps Eris makes

## Considered Options

* Classes over the rows the page draws, and small functions for what a sheet cannot do
* Elements (`<desk-tree>`, `<desk-timeline>`) that take data and draw it
* Nested lists for a tree, with `<details>`
* Leave each app its own

## Decision Outcome

Chosen option: "classes and small functions", because four of the nine trees draw only the rows in sight and all
of them put columns, menus, drags or marks in a row, which an element would have to let through one by one.

* **Two sheets**: `browse.css` for the way, the tree, the pages and the finder, and `record.css` for the avatar,
  the history and the stages. No token is new. The shell imports them too.
* **A tree is flat.** Its rows stand under one another and say their depth (`aria-level`, `--desk-depth`); the
  sheet draws the step in, the hairlines and the twisty, so a row needs no icon of its own for that.
* **`treeKeys` has the keys** and draws nothing. It presses the page's own rows, and gives the focus back to the
  row that stands where the last one stood when a page has drawn its rows again.
* **Four functions**: `treeKeys`, `pageNumbers`, `initials` and `timeOf`, the time at the end of a history's row.
* **A finder keeps the typing.** The focus is in the field, one row is lit and Enter takes it. It opens without
  a movement: it is opened with a key many times a day. As a dialog it is the browser's own.
* **The palette shows whose a thing is.** `desk.apps.names` answers each app's icon beside its name, so an app,
  what is in it and what it does have its mark.
* **A person is round; an agent, a program and a group have corners**, and letters stand on a quiet surface. The
  agents of endue have faces and stay round, as the left bar has them.
* **A page that has everything shows no pages.** Where the title of a place stands right under the way, the way
  ends at what is over it.
* **Eris knows the parts a small app needs.** What her tools say a page may use names the history, the stages, the
  tabs, a switch, a toast and the question before something is deleted, and a test holds each name to the kit.

What stays as it is, on purpose:

* The list over the talk line ([ADR 0755](0755-the-talk-line-asks-what-the-palette-asked.md)) follows a finder's
  rules, in the line's own pills.
* The first run's five dots are part of her scene.
* The task panel's steps, a build's steps and the steps of an answer are lists to read or to go through, longer
  than five. They are no stages.
* The timeline of a universal view is an agenda by days, with a line for now.

### Consequences

* Good, because the arrows, Home and End work in all nine trees. The three that had no keys use `treeKeys`, one
  piece of code with its tests; the six with a table of keys of their own, commands among them, keep it.
* Good, because about 700 lines of the apps' own sheets are gone, and a new app has these parts without writing any.
* Bad, because a page still writes a row's attributes itself, and can forget one.
* Bad, because `base.css` is larger, for pages that have none of these too.
* Bad, because the class names are a promise to apps: renaming one needs an alias.

### Confirmation

`packages/ui/src/browse.test.ts` and `record.test.ts` (the functions, with Korean names, pages out of the list and
rows drawn again under the focus), `browse-guide.test.ts` (tokens only, the guide against the sheets),
`packages/runtime/src/eris-make/specs.test.ts` (what Eris is told against the kit),
`packages/runtime/e2e/browse.spec.ts` (narrow pages, the focus in a tree, the finder) and `forced-colors.spec.ts`.

## More Information

`docs/design-system.md`, `docs/design/browse.md`.
