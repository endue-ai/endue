---
status: accepted
date: 2026-12-22
decision-makers: Team endue
---

# Her answer's parts stand on the design system's components, and one series is the first chart colour

## Context and Problem Statement

Her answer's parts (ADR 0875) were drawn on theme tokens alone: a tile, an option and the steps
each had a border and a radius of their own, a table its own cell padding, a progress bar its own
6px. A design system (ADR 0090) that makes cards rounder or tables striped changed the rest of the
desk and left her answers as they were. In the dark scheme the tiles' hairline all but vanished on
the popover they stand on, a column of numbers stood at the end of its cells under a name at the
start, three options side by side broke a Korean title into one syllable a line in a window of its
own, and a chart of one series was a block of ink where a chart of two was in the chart colours.
How do the parts follow the design system, and read better, without a new component or dependency?

## Decision Drivers

* A design system restyles her answers with the rest of the desk
* What the person came to read is larger and clearer: the lead sentence, a number, a chart's values
* One chart look for one series and for several
* Long and Korean words stay inside their part, down to a window of 360px
* Every value a token; no new kit class, no chart library

## Considered Options

* The parts read the design system's component tokens, and the chart is retuned in its own SVG
* The parts become the kit's elements (`<desk-card>`, `<desk-table>`, `<desk-progress>`)
* A chart library for the new look

## Decision Outcome

Chosen option: "the parts read the design system's component tokens", because it changes the
stylesheet and not the parts' markup, which her answers, their tests and what Eris is told rest on.

* **Card, table, progress, badge.** A tile, an option and the steps take `--desk-card-*` (border,
  radius, surface, shadow, padding), a table `--desk-table-*` (row border, stripe, header, cell
  padding), a progress bar `--desk-progress-*`, and the best option's label `--desk-badge-*` in
  place of a chip, which is a control. The card's surface also sets a tile apart on the popover.
* **What is read first.** The lead sentence is `text-lg`, a number alone `text-4xl`, a tile's
  number `text-xl`. A column whose cells are all numbers names itself at the end, where they stand.
* **Options** stand as many in a row as have room to be read (144px each): three in her place, two
  in a window of its own.
* **The chart** (`packages/ui`, so kept views and item views too). One series takes
  `--desk-chart-1`, as the first of several does; one series' line stands over its area down to
  zero; a bar's corners are its stroke's round joins, which keep their size however the plot is
  stretched; a sparkline is 48px tall. Over the plot one line holds the said values, else the unit
  the axis counts in, and the series' names at its end; her answer's foot keeps the source.
  A picked position keeps an edge in forced colours.

### Consequences

* Good, because the soft, compact and blueprint design systems now reach her answers.
* Good, because a chart reads the same with one series and with five, and shows what it counts in.
* Good, because the parts hold at 360px with long Korean words and 16-digit numbers.
* Bad, because every chart of one series on the desk changes from ink to the first chart colour.
* Bad, because the tiles are darker than the popover in Stone, which a theme may not expect.

### Confirmation

`packages/runtime/src/eris-answer/parts.test.ts` holds the component tokens, the numbers' column,
the badge and the rules that keep long words in; `packages/ui/src/elements/universal-chart.test.ts`
"its look" the chart's head, area, colours and sparkline; `packages/runtime/e2e/eris-card.spec.ts`
the parts in a window of their own with long Korean words and numbers.

## Pros and Cons of the Options

### The parts become the kit's elements

* Good, because one implementation draws a table or a progress bar everywhere.
* Bad, because the elements keep their own state and markup: the parts' checks, what the person did
  in an answer and its words for Eris would be written again around them.

### A chart library for the new look

* Good, because areas, curves and more kinds come at once.
* Bad, because the look asked for is an area, a colour and round corners, a few lines of SVG and
  CSS; the library would draw outside the tokens (ADR 0887).

## More Information

Amends ADR 0875 and ADR 0887 (the chart's unit moved from her answer's foot to over its axis).
Amended by ADR 0894: a tile, an option and the steps are no longer outlined cards, and the chart's look.
