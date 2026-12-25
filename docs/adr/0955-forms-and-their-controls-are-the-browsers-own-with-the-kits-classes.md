---
status: accepted
date: 2026-12-24
decision-makers: Team endue
---

# Forms and their controls are the browser's own with the kit's classes

Extends [ADR 0265](0265-the-endue-look-follows-endue-ai-design.md) (the kit) as
[ADR 0943](0943-a-page-people-work-in-and-an-error-they-can-read-are-the-kits.md) did for the pages a person
works in.

## Context and Problem Statement

The kit had a button, a field and a check. Everything between them each app drew for itself: a name over a
field or beside it, a check with its words, a switch, the search icon, a list to pick from, a row of settings.
So names stood at five sizes, a check was sometimes pressed by its box alone, and some switches were buttons
that a reader called buttons. A long list was a `<datalist>`, which no page can style: it opened light over a
dark window. The desk's own windows had none of it, since they never read the kit's sheet. Where do these
parts live, and what are they made of?

## Decision Drivers

* The keys, a reader, autofill and the system's own menus work as they do everywhere
* One look in the apps, in the desk's own windows and in the apps Eris makes
* A theme and a design system reach the parts without a page's change (ADR 0090)
* A list or a month is whole, whatever scrolls or clips the field that opens it

## Considered Options

* Kit classes on the browser's own controls, and a few functions for what it has no part to style
* Custom elements (`<desk-field>`, `<desk-switch>`, `<desk-select>`)
* A component library, as most web design kits do
* Leave each app its own

## Decision Outcome

Chosen option: "kit classes and a few functions", because a native control brings its keys, its name and its
state to a reader without a line of script, and a page that already has one needs a class only. An element
would have to pass on every one of these, and a library brings a framework to pages that have none.

* **Two sheets.** `controls.css` has a button's sizes and states, the switch, the check with its words, the
  icons of a search field and a select, a unit on a field's edge, and the place for files. `form.css` has the
  field with its name, hint and error, how a form sets fields out, a row of settings, the month. No token is
  new.
* **The desk's own windows read them too.** The kit's classes moved from `base.css` into `components.css`,
  without the rules a whole page needs, and the shell imports it with these two, `marks.css` and
  `forced-colors.css`. `base.css` is still one file with all of them for an app.
* **A switch acts now, a check waits.** A switch is a check with `role="switch"` for what turns on or off as
  it is pressed and stays so. A check is a pick: a row to act on, an option its button reads.
* **A name is over its field**, and beside it (`.is-side`) only where a window is short of height.
* **Five functions.** `combobox` gives a field a list, `dateField` a month (`monthPicker` alone), `popover` a
  button its panel, `fileDrop` a part the files dropped on it. A list and a panel open in the browser's top
  layer, so a dialog or a pane that scrolls does not cut them. The date field stays the browser's: a date is
  typed in the order the person's system writes one, and only the button is ours.
* **An icon in a field is drawn as lines** (gradients): an input holds no element, and a picture in a sheet
  cannot have a theme's colour.
* **`data-desk-drop` is one mark** for where a drag would land, files from outside and things from another
  window (ADR 0119) alike.

### Consequences

* Good, because a page writes a form without CSS, and the desk's apps dropped about 500 lines of theirs.
* Good, because a list in a dark theme is dark, finds what holds the words typed and says a second fact.
* Bad, because `base.css` is larger, for pages without a form too.
* Bad, because the class names are a promise to apps: renaming one needs an alias.
* Bad, because the shell still has its own `.btn`, `.input` and `.segment` beside these until each window
  moves over.

### Confirmation

`packages/ui/src/forms.test.ts` (tokens only, narrow windows, less motion, the guide against the sheets), the
tests beside each function, `packages/runtime/e2e/forms.spec.ts` (a list and a month over a dialog, by keys
and by pointer, in an app and in the desk's own window) and `forced-colors.spec.ts`.

## More Information

`docs/design-system.md`, `docs/design/forms.md`.
