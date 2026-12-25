---
status: accepted
date: 2026-12-22
decision-makers: Team endue
---

# The parts of an answer are the design system's

## Context and Problem Statement

Her answers have a look of their own now (ADR 0894): one surface, wells, order by size, one thing lit.
All of it was in the shell, under her own class names. An app page that shows a number, options, a
slider or a chart had the kit's card, field and table and drew the rest itself, and the apps Eris makes
drew their charts by hand, so an app beside her answer looked like another product. Nothing wrote down
how to compose such a page either. Where do these parts live, so that an app, an app Eris makes and
her own answers are drawn with the same ones?

## Decision Drivers

* One look, wherever an answer stands: her place, a conversation, an app, an app she makes
* A page is written in HTML by people and by models of every size, so a part is markup to copy
* A theme and a design system reach the parts as they reach every component (ADR 0090)
* What is said about a part and what is drawn cannot drift apart

## Considered Options

* Kit classes in `packages/ui`, served in `/_desk/base.css`, which her answers use too
* Custom elements, a tag per part (`<desk-number>`, `<desk-options>`)
* Keep hers in the shell and copy the sheets for apps

## Decision Outcome

Chosen option: "kit classes her answers use too", because most parts are arrangement and type around the
page's own words, which a class gives without a script, a shadow tree or a property to learn, and
because sheets that are copied part ways.

* **Three sheets.** `answer.css` (the answer, the lead, wells, numbers, facts, points, options, a
  meter), `answer-figures.css` (a chart's figure, a table, a day) and `answer-controls.css` (a slider, a
  stepper, ticks, steps, replies, tabs). They are in the served `base.css` before the forced colours.
  Every value is a token, and card corners, the badge, the table's lines and the meter's bar follow the
  design system in force.
* **Named `desk-`, and `well`.** A pane already scrolls in the kit (`.desk-pane`), so the sunken surface
  that holds what belongs together is `.desk-well`.
* **The shell draws hers with them.** Her classes keep only what is hers: her place, its windows, how
  an answer comes in. In the app's bundle the shell's own kit comes later than these sheets, so a rule
  on an element both know outranks one class.
* **An answer looks the same wherever it stands.** It sets its own text size and line, and gives its
  parts no margin. Her prose styles end where a part begins (`@scope`): in a conversation her ticks had
  bullets and her steps a second number, and the last hour of a day broke into a column.
* **What CSS cannot do is one function.** `fillRange` keeps a slider's fill; the chart is
  `<desk-universal-view>`, which takes `--chart-height` from a page that gives it more room.
* **Guide and test are one.** `docs/design/answers.md` has the rules, which part shows what, and each
  part's markup. A browser test draws that markup in a page and compares every element with hers; a
  unit test holds the guide to the sheets' names. `examples/app-hello-answer` is a working page.
* **Eris's maker.** A page she makes has the elements, its sliders fill by themselves, and her tools name
  the parts. The checklist, counter and chart templates are drawn with them.

### Consequences

* Good, because an app page, an app she makes and her answer are one family, and a change to a part
  reaches all of them.
* Good, because the comparison found three flaws in a conversation that nobody had reported.
* Good, because no bridge, spec or permission changed, and no app that exists looks different.
* Bad, because `base.css` is 26 KB larger, for pages that show no answer too.
* Bad, because the new class names are a promise to apps: renaming one now needs an alias.
* Bad, because an app she made before keeps its hand-drawn chart until it is changed.

### Confirmation

`packages/ui/src/answer.test.ts` (tokens only, wells, sizes, fills with their words, forced colours, the
guide's names) and `range.test.ts`; `packages/runtime/e2e/answer-kit.spec.ts` (the guide's markup and a
conversation against her place, 320 and 240px wide, the example following its controls) and
`forced-colors.spec.ts`; `sheets.test.ts` in `eris-answer` (the weight of a rule); the maker's
`templates.test.ts` and `specs.test.ts`.

## More Information

Amends ADR 0894 (its panes are `.desk-well`, its parts the kit's) and ADR 0807 (what a made page has).
Builds on ADR 0090 and ADR 0265. `docs/design-system.md`, `docs/design/answers.md`.
