---
status: accepted
date: 2026-12-23
decision-makers: Team endue
---

# A page people work in and an error they can read are the kit's

Extends [ADR 0265](0265-the-endue-look-follows-endue-ai-design.md) (the page patterns) as
[ADR 0895](0895-the-parts-of-an-answer-are-the-design-systems.md) did for answers.

## Context and Problem Statement

The kit had controls, a header, hairline lists and the parts of an answer. A page a person works in
(usage, containers, sessions, accounts) also needs a sidebar, a few numbers over it, a table that sorts and
is picked from, and small marks beside a name; each app drew its own, so they differed in size, selection
and narrow behaviour. A failure had one class, `.desk-error`, a paragraph wholly in the danger colour, mostly
filled with the error's own text. The person said such errors are very hard to read: long red text, a code
first, and what to do somewhere inside. Where do these parts live, and what does an error look like?

## Decision Drivers

* One look for the pages people stay on, for apps Eris makes too
* A long sentence about a failure reads as easily as any other, in every scheme and contrast
* The code and the log stay for whoever needs them, and never come first
* A theme and a design system reach the parts without a page's change (ADR 0090)

## Considered Options

* Kit classes in `packages/ui`, served in `/_desk/base.css`, with a guide that holds their markup
* Custom elements (`<desk-error>`, `<desk-sidebar>`)
* Leave each app its own and only recolour `.desk-error`

## Decision Outcome

Chosen option: "kit classes with a guide", for ADR 0895's reasons: these parts are arrangement and type
around the page's own words.

* **Three sheets** after the patterns: `nav.css` (a sidebar beside its pane, its places), `data.css` (stats,
  a table on its own surface, counts, badges with a tone) and `errors.css`.
* **They read the tokens there are.** A place in a sidebar and a chosen table row take the row's selection,
  a table's wrap the card's corners, so a design system restyles them. No token is new.
* **An error has one order**: what happened, why, what to do, the button that does it, then Details, closed.
  Its words are in `text`; only the icon, the edge and the light surface have the tone. It is a panel in its
  place (`.desk-error-panel`), one line (`.is-compact`), a whole page (`.desk-error-page`) or a line under a
  field (`.desk-field-error`). `attention` is for what goes on once the person acts, apart from a failure.
* **`.desk-error` stays** for pages that have it, its words in `text` now too.
* **A tone colours a surface only for a warning, a failure and what waits for the person**; a badge that
  tells good news colours its word. A stat's change has a tone only when the page says it is good or bad.
* **Guide and sheets are held to each other** by a unit test: `docs/design/pages.md` and
  `docs/design/errors.md` have every class, and none there is not.

### Consequences

* Good, because every error in the desk's apps is readable at once, before a page moves to the panel.
* Good, because a page of these parts needs CSS for its layout only.
* Bad, because `base.css` is larger, for pages that use none of them too.
* Bad, because the class names are a promise to apps: renaming one needs an alias.
* Bad, because a stat (`.desk-stat`) and an answer's number (`.desk-number`) are near each other; the guides
  say which is for a page one works in and which for an answer.

### Confirmation

`packages/ui/src/pages.test.ts` (tokens only, plain words in every tone, both guides against the sheets) and
`packages/runtime/e2e/forced-colors.spec.ts` (the place one is at, a chosen row, a count).

## More Information

`docs/design-system.md`, `docs/design/pages.md`, `docs/design/errors.md`.
