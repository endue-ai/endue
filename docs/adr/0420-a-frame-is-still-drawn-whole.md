---
status: accepted
date: 2026-11-30
decision-makers: Team endue
---

Part of the compositor's cost (#900, #903). Follows ADR 0419.

# A frame is still drawn whole: one drawn in part could not be made to equal it

## Context and Problem Statement

A frame that is drawn at all is drawn whole, so a caret's blink costs as much as every window on the
desk. #903 asks that the compositor keep a target, draw in it only where the scene changed, and show
all of it on the swapchain's image. It also asks that the kept target then equal a whole redraw of
the same scene **pixel for pixel**, in a property test over random scenes and edits.

The rule for this task was written before any of its code. Its last line: if that property cannot be
made to hold, nothing is kept, whatever the numbers say. Can it be made to hold?

## Decision Drivers

* A frame drawn in part equals a whole one, pixel for pixel, as #903 asks
* A test that finds a difference is not loosened to pass
* Then a frame's cost, by the numbers of #901

## Considered Options

* A kept target, drawn where the scene changed
* The same, with the part rounded out to a grid of 2 or 8 pixels
* The same, but only for scenes that lie flat, seen without perspective. All others are drawn whole
* Every frame drawn whole, as today

## Decision Outcome

Every frame is drawn whole, as today. A prototype of the first option was built, and the property
test found frames that differ from a whole redraw. Neither rounding the part out nor drawing flat
scenes alone made it hold. **None of #903's code or tests is kept, and what it asks for is not
delivered.** The bounds, the one cause found that could be fixed, are described below; that fix is
left out too.

**No frame was timed.** The rule for the times was written beforehand too (two variants of the
prototype, ten runs a side), but it was never used, so nothing here says what drawing in part would
cost or save. The prototype did draw less. In the large desk's case at rest (#901), a smoke run of
the bench drew 2 nodes with 5 draw calls, in place of 450 nodes and 500 draw calls.

### What was found

All of it on the reference machine (an M4 Max, macOS 26.5). Each case of the property makes up to six
frames, each shown through the kept target by one compositor and drawn whole by another, and the two
must be the same. A seed ends at its first failure.

| Run | Seeds | Cases a seed | Seeds that failed |
| --- | --- | --- | --- |
| The prototype | 1 to 3 | 1,500 | 1, 2 and 3 |
| With the bounds fixed | 1 to 3 | 1,500 | none |
| With the bounds fixed | 11 to 22 | 3,000 | 16 |
| With the bounds fixed, the part on whole pixels, as before | 101 to 140 | 3,000 | 101, 116, 122 and 134 |
| The same, rounded out to 2 pixels | 101 to 140 | 3,000 | 101, 122 and 134 |
| The same, rounded out to 8 pixels | 101 to 140 | 3,000 | 101, 122 and 134 |
| Flat scenes alone, orthographic | 201 to 240 | 3,000 | 225 and 234 |
| Flat scenes alone, in perspective | 201 to 240 | 3,000 | 234 |

The property's own seed, with 96 cases, passed before the bounds were fixed too. It finds none of
this by itself.

In each failure but those of seeds 1 to 3, the first pixel that differed was one step off, in one or
two channels. No other pixel's values were kept. A flat scene here is one whose groups are moved, and
scaled alike both ways. Its shapes, surfaces and text may still lie between pixels. The rules for the
grids and for the flat scenes were written before those runs:

* The grids were to show whether cutting the GPU's 2x2 blocks of pixels was the cause. It would be
  only if grids of 2 and 8 pixels never failed. If all three grids failed, rounding out was no fix.
* One seed that failed with flat scenes seen without perspective was to end the task.

What the failures come from, as far as it was looked into:

* **The bounds were too small (seeds 1 to 3).** A stretched or tilted node's antialiased edge reaches
  further than `Scene::screen_bounds` says, so a change could be missed. In a check of 120 placements
  (shapes and surfaces at five scales, three turns, two tilts and two places), `main` at `46665dd85`
  painted pixels outside those bounds in 50, up to 3.5 pixels beyond. With the prototype's fix, none
  of the 120 did. Today a frame that is drawn is drawn whole, wherever the change was, so bounds that
  are too small leave nothing stale in it. But the shell takes the places of the spread's field, its
  options and the cards' buttons from `screen_bounds`, so the fix would change those too. Without
  drawing in part, #903 does not need the fix, so it is left out.
* **Whole frames differ from each other too.** In seed 101's scene, a pixel on the antialiased edge of
  a tilted surface is one step different when a rectangle drawn before it, which does not touch that
  pixel, is somewhere else. Each of the two frames came out the same in all 200 repeats, and the
  pixel did not depend on the items drawn after the surface. Seed 225 shows this in a flat scene
  seen without perspective. A node is removed, and a pixel outside the part drawn again differs
  between the whole frame before and the whole frame after, drawn by the same compositor. A frame
  drawn in part keeps the old pixel there, so it cannot equal the new one. Why this GPU does that is
  not known.
* **A part can also differ from a whole frame inside the part.** In seeds 16 (tilted) and 234 (flat),
  the pixel is in the column of the part's left edge, at an odd position. Seed 16 passed with every
  grid tried but 1 (2, 4, 8 and 32 pixels). This fits blocks cut by the edge, but does not show it.
* **Glyphs land elsewhere in the atlas.** In seed 122's scene, text is stretched unevenly. When its
  glyphs go into the atlas in another order, two whole frames, each by its own compositor, differ in
  8 pixels, as many as in the failure. Drawn again by the same compositor, they are the same. A part
  draws only what meets it, so its glyphs may go in in another order. The same check found no
  difference in four flat cases. How many other failures come from this was not checked.
* Seeds 116 and 134 were not looked into. Seed 116 failed only without rounding out, like seed 16, and
  seed 134's pixel is outside the part.

### Consequences

* Good, because no frame looks different from before
* Good, because no target is kept, and no pass is added to copy it to the screen
* Bad, because a caret's blink still costs a whole frame. On the large desk at rest, that is about
  2.68 ms with ADR 0419's change (set 4 there)
* Bad, because `screen_bounds` is still too small for stretched and tilted nodes

### Not settled

* Whether a difference of one step in a channel would be acceptable. If it were, drawing in part might
  be possible, and its times would still have to be measured. But that changes what #903 asks for, so
  it is for the maintainers to decide, and nothing here shows how far apart the frames can be.
* Whether other rules for which scenes to draw in part would hold. Once the flat scenes failed, none
  was tried: the rule written beforehand ended the task there.
* Other GPUs, and a software adapter, which this machine does not have (#61). A frame drawn in part
  may equal a whole one there.

### Confirmation

No code changes, so there is nothing new to test. `tests/render_loop.rs` still checks when a frame is
drawn and when it is skipped. No test checks that a frame which is drawn is drawn whole. The prototype
and its tests are not in the tree.

### Accepted (2026-12-23)

Checked against `main` 64c98210: the decision is in the code.
`crates/desk-compositor/tests/render_loop.rs` checks that every frame is drawn whole.

## Pros and Cons of the Options

### A kept target, drawn where the scene changed

* Good, because it drew 2 nodes with 5 draw calls for a caret's blink, in place of 450 and 500
* Bad, because seed 16 and four of the 40 seeds from 101 to 140 found a frame that differs from a
  whole one, with the bounds already fixed

### The part rounded out to a grid of 2 or 8 pixels

* Bad, because three of the 40 seeds failed with each grid. The same three failed without one, and so
  did a fourth

### Flat scenes alone, seen without perspective

* Good, because the shell draws the desk at rest without perspective, its root scaled alike both
  ways. How much of what it draws lies flat was not measured
* Bad, because two of the 40 seeds failed, and in one of them whole frames differ too

### Every frame drawn whole, as today

* Good, because nothing changes
* Bad, because nothing gets faster
