---
status: accepted
date: 2026-12-24
decision-makers: Team endue
---

# What stands over a page is the browser's own dialog with the kit's parts

Extends [ADR 0265](0265-the-endue-look-follows-endue-ai-design.md) (the kit) as
[ADR 0955](0955-forms-and-their-controls-are-the-browsers-own-with-the-kits-classes.md) did for forms.

## Context and Problem Statement

The kit had the surface of a dialog and of a toast, and two elements that show them, but nothing for what is
in them. So fifteen apps built their own dialogs, eight of them a layer over the page with a trap for the
focus or with none. Their titles, their paddings and the place of their buttons differed; one asked "Are you
sure?" and one answered "OK". Five had a panel beside a list, each as wide as it liked and closed in its own
way, and each app said what it had just done at a place of its own. What are these parts made of, and when is
which one used?

## Decision Drivers

* The focus goes in, stays in and comes back, and Escape is a no, in every app alike
* What cannot be undone is not pressed by accident
* One look in the apps, in the desk's own windows and in the apps Eris makes
* A window of the desk may be 360px wide or 240px high, and a person still answers in it
* The compositor goes on finding the desk's own dialogs and the scrim it paints (ADR 0180)

## Considered Options

* Kit classes on the browser's `<dialog>`, and three functions that draw what is asked and said most
* `<desk-dialog>` and `<desk-toast>` with a slot for each part
* An overlay and a focus trap of our own, as most web design kits have
* Leave each app its own

## Decision Outcome

Chosen option: "kit classes and three functions", because the browser's dialog already holds the focus, takes
Escape, puts what is behind it out of reach and stands over everything, and a page that has one needs classes
only. A slot hides a form's fields from the page's own form, and a trap of our own is what the apps had.

* **One sheet**, `overlays.css`, after the forms: a dialog's head, body and foot, the sheet, the banner and
  the corner where toasts stand. No token is new. The shell imports it too.
* **Three functions.** `confirmDialog` answers yes or no, and whatever is not a yes is a no; what takes
  something away starts on Cancel. `openDialog` is for a form or a thing to look at. `toast` says what was
  just done: one that went through leaves by itself, a failure stays, three stand at most.
* **Ask only what cannot be undone.** The rest is done at once and its toast has "Undo". The title is the
  question with what and how many, and the button has its verb.
* **The parts are plain `<div>`s.** A `<header>` or a `<footer>` in a dialog took what a page says of its own,
  and is a landmark to a reader.
* **A sheet has the row, not the page.** It is the last thing beside the list (`.desk-columns`). Under 640px it
  takes the list's place while the toolbar stays, and what it covers is `visibility: hidden`: neither the eye
  nor Tab gets there, without a trap and without a line of script. A pane that is always there, or that only
  follows the selection, is no sheet: it stays a `.desk-details`.
* **A window too short for a head and a foot** has all three parts in one scroll.
* **The desk's own questions** stand on the shell's scrim, as its overview and its studios do, with the same
  parts (`shell/question.ts`).
* **The line under a dialog's head** shows once something has gone under it, by an animation the scroll drives.
  Such an animation runs as long as the dialog is there, so the compositor's page no longer takes one for a
  part on its way (`compositor-desk.ts`).
* `<desk-dialog>` and `<desk-toast>` stay for the pages that have one.

### Consequences

* Good, because eighteen apps ask, show and say in one way, with about 1,000 lines less of their own.
* Good, because a dialog can be answered at 360px and in a window 240px high.
* Bad, because `base.css` is larger, for pages that ask nothing too.
* Bad, because the class names are a promise to apps: renaming one needs an alias.
* Bad, because a page's own rule for a bare tag still reaches into a dialog of that page.

### Confirmation

`packages/ui/src/overlays.test.ts` (tokens only, narrow and short windows, less motion, the guide against the
sheet), the tests beside `controls/dialog.ts`, `controls/toast.ts` and `shell/question.ts`,
`packages/runtime/e2e/overlays.spec.ts` (a question, a form, a sheet and the toasts in an app, by keys and by
pointer, at 360px) and `forced-colors.spec.ts`.

## More Information

`docs/design-system.md`, `docs/design/overlays.md`.
