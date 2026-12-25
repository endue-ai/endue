---
status: accepted
date: 2026-12-22
decision-makers: Team endue
---

# A slider and a stepper name numbers that her answer's formulas read

## Context and Problem Statement

Her answer's parts (ADR 0875) each showed what her brain wrote into them, and none knew another.
"What if I save 800,000 a month?" after an answer about 500,000 was a new turn: a wait, a new
answer, the old one behind a dot. The answers people try values in (a budget, a loan, a recipe for
more people) are arithmetic the desk can do itself the moment a number changes. How does the
person change a number in an answer and see the others follow, when what a brain writes must
never run as code?

## Decision Drivers

* A change shows at once, with no turn and no network
* Nothing a brain wrote runs: no `eval`, no script, no markup
* A wrong formula is refused when the card is made, with a reason the brain can act on
* Eris knows where the controls stand, as she knows a ticked box (ADR 0875)
* No change to `specs/`, no dependency

## Considered Options

* Two control parts that name a number, and values that may be formulas over those names
* A new turn per change, with buttons that send a line (`actions`)
* A sketch page with her own script (ADR 0807) for every answer of this kind

## Decision Outcome

Chosen option: "two control parts that name a number, and values that may be formulas", because
the desk works the numbers out itself, and a formula is data it reads, not code it runs.

* **Controls.** `slider {name, label, value, min, max, step?, unit?}` and `stepper` (the same; it
  counts from 0 by ones unless told otherwise) are parts like the others. A name is a word of
  letters, digits and `_`; six controls an answer at most, each name once. A value stands on its
  steps, within its ends. The slider is the engine's range in the check's accent; the stepper's
  buttons are the kit's, named for a reader ("기간: 늘리기").
* **Formulas** (`formula.ts`). The value of a stat, a row, a table cell, a progress bar or a chart
  entry may be text that starts with `=`: numbers, the controls' names, `+ - * / % ^`, brackets,
  comparisons, and `min max round floor ceil abs sqrt if`. It is read into a tree by a parser of
  its own and worked out over the names' values; a name or a function is looked up among the
  desk's own entries only. At most 160 characters, nested 24 deep. A formula that does not read,
  or reads a name no control has, refuses the card with where and why.
* **A chart over a range.** In place of entries a chart takes `each {name, from, to, step?, unit?}`
  and up to five `lines [{group?, value: formula}]`: the desk draws each line over the range, in
  wider steps when the range has more points than a chart holds entries (200).
* **Following.** Each drawing of an answer keeps its names and values (`resolve.ts`, `varsOf`). A
  part that reads a formula is drawn again when a value changes; a chart follows inside its own
  element and tabs leave it to their parts, so a pick, a switch and the tab shown stay. A formula
  with no number (a division by zero, a result too large) shows a dash; a chart leaves it out.
* **Kept and told.** Where a control stands is kept with the answer (`Did`), a slider once it
  rests 200 ms. `BrainDesk.answers` says each control with its value and ends, the numbers as they
  stand, and "set 기간 to 5 년". A kept card (`desk.eris.card.keep`) holds the numbers where the
  controls start.
* **The quick tier** has a template, `calc`: inputs, then one number large or a row of them, then
  a chart.

### Consequences

* Good, because trying another value takes no turn, works offline and costs nothing.
* Good, because a formula cannot reach the page: it has no way to name anything but numbers.
* Good, because the person's value reaches Eris, so "make that the plan" needs no retelling.
* Bad, because the formulas are a small language of the desk's own, to keep and to explain to
  every brain in the tool's description (about 100 words more).
* Bad, because a brain can write a formula that reads well and is wrong; the desk checks that it
  reads, not that it is right.
* Bad, because a kept card loses its controls: a universal view holds numbers only.

### Confirmation

`packages/runtime/src/eris-answer/formula.test.ts` holds the arithmetic, the refusals and that
nothing is looked up or called outside the formula's own entries; `vars.test.ts` the controls, the
names, the range, what is kept and what Eris is told; `controls.test.ts` the parts following in
the page; `packages/runtime/e2e/eris-calc.spec.ts` the calc template in the desk.

## Pros and Cons of the Options

### A new turn per change

* Good, because it exists (`actions`, `choices`).
* Bad, because every value costs a wait and a call, and leaves an answer per value behind.

### A sketch page with her own script

* Good, because a page can do anything.
* Bad, because it runs code she wrote, in a window of its own, and takes a second call to make;
  too much for "what if it were 800,000".

## More Information

The second of the three steps of ADR 0887. Amends ADR 0875 (two parts more, a template more).
