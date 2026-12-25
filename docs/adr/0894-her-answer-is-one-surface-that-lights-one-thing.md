---
status: accepted
date: 2026-12-22
decision-makers: Team endue
---

# Her answer is one surface that lights one thing

## Context and Problem Statement

Her answer's parts stood on the design system's components (ADR 0888) and still looked plain and
dated. Everything had one weight: a box around each number, option and step, a slider and checks as
the engine draws them, a chart of wide bars all in one colour with a heavy switch under it. Nothing
said what to look at first. Latin letters and digits were in the Korean face, because Chromium does
not know `-apple-system` and the stack went on to "Apple SD Gothic Neo". And a chart whose values
changed (a slider moved, her words still came) was drawn anew, so the change itself was not seen.
How does an answer look current and say what matters, inside the design system, with no dependency?

## Decision Drivers

* What the person came to read is seen first: a sentence, a number, one bar
* Fewer lines and boxes, soft corners, room around (ADR 0699: one material, no boxes in boxes)
* A change is seen as a change
* Every value a token, every control the kit's; keys, readers and forced colours lose nothing

## Considered Options

* One surface, size and room for order, one thing lit
* Retune the outlined boxes: rounder, lighter lines, more colour
* A chart library with its own look for the charts

## Decision Outcome

Chosen option: "one surface, size and room for order, one thing lit", because the plainness came
from everything being equal, which rounder boxes or a library's chart would keep.

* **Surface.** The answer is the only card, with 20px corners. What belongs together (numbers in a
  row, an option, what the person sets) shares a pane: `--desk-muted` with the card's corners and no
  edge. The rest stands on the answer itself, with 20px between parts.
* **Order by size.** The lead is `text-xl`, a number alone `text-4xl`, a tile's `text-2xl`; numbers
  in a row are one size, which the longest of them sets.
* **One position lit.** A chart part takes `highlight`, the x the answer is about (its title or
  start). That bar keeps the colour, the others are grey, and a tag over it says the value; the
  position pointed at, in focus or picked takes the light while it lasts. With several series the
  tag waits for the person, as it would stand over the marks beside it. `<desk-universal-view>` has
  the position as an index, `highlight`, so kept views and item views can use it.
* **The chart.** Bars are at most 24px with an end round at any width; a line is a curve that passes
  through every value and past none (a monotone cubic); the axis stands at the end; the switch to
  the table is one quiet button.
* **Drawn in place.** A chart of the same kind and series keeps its marks and moves them over the
  motion tokens. Her words still coming, a changed part and a slider all do this.
* **Controls.** The slider and the checks are the engine's and the kit's, drawn over; in forced
  colours they show as they are. Steps are one line down, the one the person is on open.
* **Sheets.** The app's bundle puts the kit's sheets after hers, the test page before, so a rule of
  hers on a kit element names both classes. Before, the app gave her place a popover's corners and
  showed the folded pill under an open answer.
* **Type.** The desk's stack names `BlinkMacSystemFont` after `-apple-system`, as endue.ai/design's
  does, so Latin letters and digits are the system's own. This reaches the whole desk.

### Consequences

* Good, because an answer names what it is about and the eye lands there first.
* Good, because a slider's effect is seen as bars and lines moving, not as a new picture.
* Good, because no dependency and no kit class was added, and charts everywhere look the same.
* Bad, because an answer is about a tenth taller, so its place scrolls sooner.
* Bad, because a design system's outlined or raised card no longer shapes her tiles, only its
  corners and padding do.
* Bad, because every Latin letter on a Mac changes face and a little width, in English and Korean
  (the other languages named the system's font already).

### Confirmation

`universal-chart-look.test.ts` and `universal-chart-marks.test.ts` in `packages/ui` hold the lit
position, the marks kept through a change and the curve; `chart-lit.test.ts`, `live.test.ts` and
`parts.test.ts` in `packages/runtime` the part's `highlight`, the steps, checks and panes;
`sheets.test.ts` the weight of her rules; `packages/runtime/e2e/eris-look.spec.ts` the tag on the
plot, the glide, reduced motion, forced colours and the app's order of sheets.

## More Information

Amends ADR 0888 (tiles, options and steps are no longer outlined cards; the switch, the readout and
the axis' side) and ADR 0887 (the said values are a tag over the position, not a line over the plot).
Amended by ADR 0895: the parts are the design system's, for every page, and a pane is `.desk-well`.
