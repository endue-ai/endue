---
status: accepted
date: 2026-12-25
decision-makers: Team endue
---

# A page opens on its ways in, and does not draw its window's title again

Builds on [ADR 0818](0818-the-macs-mail-connects-to-the-desks-mail-in-one-press.md) (Mail shows the ways to connect while no
account is) and amends [ADR 0265](0265-the-endue-look-follows-endue-ai-design.md) (the page header: a title and a
sentence).

## Context and Problem Statement

A pass over the built-in apps on a new desk found four things a person meets in their first minutes.

* The Calendar with nothing open said "No calendar open. Open an .ics file, or run Open my calendar." It had
  nothing to press: a person had to know a command's name to go on. Mail, in the same state, shows the ways to
  connect as cards.
* A window titled "Mail" opened on a page headed "Mail": the app's name twice, one right under the other, in
  seventeen apps.
* In Notes, Delete stood in the toolbar filled red, the loudest control on the page for the act to be most
  careful with.
* Git Studio, API Studio and Docker Studio opened on washes of purple and gradient marks, while every other app
  opens on the desk's plain surfaces. The Notes editor drew its focus ring twice.

What does a page show before it has anything of the person's, and what of its window does it repeat?

## Decision Drivers

* A page that has nothing yet offers what to do next as something to press
* What the window says once the page does not say again
* The loudest control is not the one to be most careful with
* One material for every app

## Considered Options

* Ways in as cards, as Mail has them; the repeated title kept for readers only; Delete in a menu
* A sentence and two buttons in the Calendar; the title kept; Delete as a quiet button that turns red when pressed
* Leave the pages as they are and write the commands' names into the first run

## Decision Outcome

Chosen option: "ways in as cards, the repeated title kept for readers only, Delete in a menu". Each was the design
picked where two were shown.

* **The Calendar's ways in** (`apps/calendar/ui/connect.js`, `connect-view.js`). While nothing is open the grid's
  place holds a title, a line and a card for each way, each with one button: the Mac's own Calendar first and
  Recommended, which one press connects (the desk's built-in `desk.calendar`; macOS asks once), a calendar file
  to pick in the desk's own picker, and a new calendar of one's own. One button is filled: Connect, or Create
  where the Mac's Calendar is connected already or is not on this computer. A connect that macOS refused says
  where to allow it. Connected, the layer of the system's events is read anew. The app declares
  `connector:manage` for it, as Mail does.
* **A title that repeats the window's** is kept in the page for those who read it by its headings and is not drawn
  (`.sr-only`): the window's title bar says it already. The header keeps its sentence and its actions. A title
  that says something else (the note's name, the month on screen, the file that is open) is content, and is
  drawn. `scripts/app-page-titles.test.mjs` holds every built-in app to it.
* **Notes' Rename and Delete** are in More, a `<desk-menu>` at the end of the toolbar. Delete is a word there. Once
  picked, the press that confirms shows in the toolbar, red, holding the keys, for as long as it waited before;
  the second press moves the note to the Trash with its Undo, as it did, and Escape keeps the note at once.
* **One material.** The Studio apps' start screens are on the page's own ground, and their marks are the desk's
  app mark: a quiet tile with its line in the text's colour. The Notes editor draws one focus ring, its box's.

### Consequences

* Good: the Calendar's first screen is three things to press, in the shape Mail's is.
* Good: a window says its app's name once.
* Good: red in Notes shows only while a delete waits for its confirmation.
* Neutral: Delete in Notes is one press further away, behind More.
* Bad: the Calendar's cards and Mail's are two copies of one look, each in its app's stylesheet, until the kit
  holds the pattern.

## More Information

Unit: `apps/calendar/tests/{connect,connect-view,view,layer}.test.ts`, `apps/notes/tests/{shelf-view,focus-ring}.test.ts`,
`scripts/app-page-titles.test.mjs`.
