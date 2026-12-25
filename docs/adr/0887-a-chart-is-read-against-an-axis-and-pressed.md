---
status: accepted
date: 2026-12-22
decision-makers: Team endue
---

# A chart is read against a value axis, and its x positions are pressed

## Context and Problem Statement

Every answer of Eris shows as parts (ADR 0875), and one of them is a chart, drawn by
`<desk-universal-view>` for her answers, kept views and item views alike (ADR 0637). That chart was a
shape without numbers: no value axis, no value on a bar or a point, nothing to press. A person saw
that Saturday was the highest and could not read how high. "Why did it go up here?" had no "here":
Eris was told only "line chart of 14 values". A picture is believed sooner than a sentence, so a
picture that cannot be checked is worse than the sentence it replaced. How does a chart say its
numbers, take a pick and tell Eris what was picked, with no new dependency and no change to the
view language?

## Decision Drivers

* A value can be read: roughly against an axis, exactly at the pointer and from the keyboard
* The person points at the answer instead of describing it, and Eris hears what they picked
* The numbers can be checked and taken out: where they are from, and as text
* One chart for answers, kept views and item views, in the theme's tokens; nothing a brain wrote runs
* No change to `specs/`

## Considered Options

* The desk's own SVG chart, with an axis, a column per x position that says and picks, and a table
* A chart library drawn into the element
* Marks that each take focus, with a floating tooltip

## Decision Outcome

Chosen option: "the desk's own SVG chart", because the chart is small (three kinds, five series) and
already drawn in tokens for both schemes; what it lacked is reading and pressing, which a library
does not bring in the desk's material.

* **A value axis.** `axisOf` (`packages/ui/src/universal/axis.ts`) picks ticks in steps of 1, 2 or 5
  times a power of ten that hold every value, six at most. Each has a hairline across the plot and
  its number beside it, said short in the view's locale (1.5K). A sparkline stays a line alone.
* **A column per x position**, under the marks (`universal-chart.ts`, `universal-chart-pick.ts`).
  Pointed at or in focus, it says its values in a line over the plot ("Tue: Seoul 5, Busan 2 mm"),
  which is also its label for a reader; on a line a dot marks each value. The chart is one stop for
  Tab: the arrows, Home and End move along the positions, a press, Enter or Space picks one, a
  second one or Escape lets go. The chart's keys stop at the chart, so the arrows do not page her
  answers. The picked position is the hover surface, as every selection is. Past twelve positions
  about eight are named under the plot.
* **`desk-point`** carries the pick (`index`, `label`, `values`, `words`; `index` null when let go).
  The element's `point` is the picked index, read or set; its `unit` attribute names the unit.
* **In her answer** (`eris-answer/chart.ts`) the pick is kept with the answer like a ticked box, and
  `BrainDesk.answers` says it with the next line ("picked on the chart: Tue: Seoul 5, Busan 2 mm").
  What a chart shows is said with its series, the x it runs over and its highest and lowest value.
  Both fit the fields and limits the spec has. Under the chart stand its unit and `source`, a new
  field of the chart part (120 characters: where the values are from and as of when), and a switch
  to the same values as a table, which can be selected and copied. The tool's description tells
  her that a chart shows only values she was given or looked up.

### Consequences

* Good, because a value is read at a glance and exactly, by pointer, keyboard and reader.
* Good, because "this one" on a chart reaches Eris, as a ticked box or a chosen option does.
* Good, because kept views and item views get the axis and the said values with no work of theirs.
* Bad, because a chart is a line taller (the said values keep their line while empty) and an axis
  narrower in every view that draws one.
* Bad, because the pick is an x position, not one series' point: on several series it names them all.
* Bad, because `source` is her word; the desk cannot check where a number came from.
* Bad, because a kept card (`desk.eris.card.keep`) does not carry the unit and the source yet.

### Confirmation

`packages/ui/src/universal/axis.test.ts` holds the ticks; `packages/ui/src/elements/universal-chart.test.ts`
the axis, the said values, the pick, the keys and the names; `packages/runtime/src/eris-answer/chart.test.ts`
the table, the foot, the pick kept with the answer and what Eris is told;
`packages/runtime/e2e/eris-card.spec.ts` the chart in the desk.

## Pros and Cons of the Options

### A chart library drawn into the element

* Good, because it brings more kinds (areas, stacks, scatter) and zooming.
* Bad, because it is a dependency of half a megabyte to several that draws in its own colours: the
  tokens, both schemes, forced colours and the words for a reader would be bridged by hand.
* Bad, because the saved views' charts would change their look with it.

### Marks that each take focus, with a floating tooltip

* Good, because it is what most charts do.
* Bad, because 200 marks are 200 stops, or a second way to move among them, and a thin line is
  hard to hit.
* Bad, because a tooltip is one more floating surface, over the marks beside the one it names.

## More Information

Amends ADR 0637 and ADR 0875. It is the first of three steps toward answers built for their
question: next, parts whose values the person changes (a slider, a stepper) with numbers and charts
that follow them; then parts that draw while her answer is still coming.

Amended by ADR 0888: the unit stands over the chart's axis, one series takes the first chart colour.
Amended by ADR 0894: the values are said in a tag over the position, which is lit, and the axis stands at the plot's end.
