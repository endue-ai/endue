---
status: accepted
date: 2026-12-14
decision-makers: Team endue
---

Amends ADR 0273 (a window's icon came from a table in the shell). Extends ADR 0265 (the endue look
follows endue.ai/design).

# One icon set serves the shell and every app page, and an app names its icon

## Context and Problem Statement

endue.ai/design has one set of line icons: a 24 grid, a 2px stroke, round caps, in the colour of the
text around them. The shell's set follows it (`packages/runtime/src/shell/icons.ts`), but an app page
cannot reach it, so each app drew its own SVG, with strokes from 1.0 to 1.75. Which icon stood for an
app was a table inside the shell (ADR 0273): a built-in app had one, any other app got the box, and
the launcher drew the first letter of an app's name. How does a page draw the desk's icons, and how
does an app say which one stands for it?

## Decision Drivers

* One set, one specification: the shell, the compositor and every page draw the same paths
* An app's icon is the app's to say, built-in or not, in the place its name already is
* Data only: no file an app brings is drawn in the desk's chrome
* The set must be able to grow without breaking apps written for another desk

## Considered Options

* The set in `@endue-ai/ui` with a `<desk-icon>` element, and a manifest field `icon` that names one
* A manifest field that points at an SVG file in the app's folder
* Keep the shell's table and add built-in apps to it as they come

## Decision Outcome

Chosen option: "the set in `@endue-ai/ui`, and a manifest field that names one", because the chrome
then draws only paths the desk ships, every app page can draw the same icons, and a community app
gets a face the same way a built-in one does.

* **The set.** `packages/ui/src/icons.ts` holds each icon as path data by name (`ICONS`, `hasIcon`,
  `iconPath`). The shell's `icons.ts` draws from it and keeps its exports; the compositor strokes the
  same paths (ADR 0273). A missing icon is added there, to the same grid and stroke.
* **The element.** `<desk-icon name size label>` draws one in a page: 16 across, or the 12, 14 or 20
  its control asks for, in the text colour, hidden from assistive technology unless it has a label.
* **The manifest.** `icon` in `app.json` is a name of the set (`specs/app/v0/app.schema.json`,
  `IconName`): lowercase words joined by hyphens. It is a name, not an enum: a name the set lacks
  validates and shows the box.
* **The shell.** `appIcon(id)` reads the manifest of the app as the runtime lists it. The table is
  gone; the 46 built-in apps it named carry their icons in their manifests. The title bar, the
  canvas map, the shortcut bar and the talk line's search follow.
* **The launcher.** A tile shows the app's icon in a square avatar (card surface, 1px border), and
  the app's letters when it names none: the box would be the same for every such app.

### Consequences

* Good, because an app page no longer has a reason to draw its own icons
* Good, because a community app has an icon in the title bar and the launcher
* Good, because a new icon needs no spec change, and an older desk still loads a newer app
* Bad, because an app cannot bring an icon of its own: it asks for one in the set
* Bad, because a typo in a manifest's `icon` is not an error; the app shows the box

## More Information

Issue 1466. `docs/design-system.md` (Icons), `specs/app/v0/README.md`. Moving the apps' own SVG to
the set, and a lint that counts what is left, are later tasks of the same plan.
