---
status: accepted
date: 2026-11-30
decision-makers: Team endue
---

Part of the compositor's cost (#900, #904). Follows ADR 0420, which found the same on this GPU.

# What opaque items cover is still drawn: leaving it out could not be made exact

## Context and Problem Statement

The compositor draws every item back to front, also one that opaque items in front cover wholly. #904
asks that such an item be left out, where a surface or a rectangle says that it is opaque, and that
the pixels then equal those of the whole scene, in a property test over random stacks.

ADR 0420 found that on the reference machine a whole frame's pixel can depend on items that do not
touch it. Leaving an item out is such a change. So before any of #904 was built, a test on today's
compositor, which leaves nothing out, asked: is leaving covered items out exact at all?

## Decision Drivers

* The pixels with covered items left out equal the pixels without, as #904 asks
* A test that finds a difference is not loosened to pass
* Then a frame's cost, by the covered case of #901

## Considered Options

* Leave out covered shapes, surfaces and text
* Leave out covered shapes and surfaces, and never text
* Draw every item, as today

## Decision Outcome

Every item is drawn, as today. Both ways of leaving items out changed pixels. **None of #904's code was
written, none of its tests is kept, and what it asks for is not delivered.** No frame was timed, so
nothing here says what it would save.

### The test

Each case is a random stack of shapes (with strokes and shadows), surfaces and text. Some are in
groups that are turned, stretched or tilted. One opaque cover lies flat: a rectangle or a surface,
with square or round corners. The scene is seen without perspective. A node counts as covered where

* it is drawn before the cover,
* its group is only moved, or scaled alike both ways, and
* its `screen_bounds`, grown by one more pixel, lie wholly inside the cover's opaque part. That is the
  cover less one pixel, and less its radius where its corners are round.

The scene is drawn whole twice, each time by a compositor of its own: once with the covered nodes and
once without them. Every pixel must be equal. A seed runs 3,000 cases in which something is covered,
and ends at its first failure. All of it ran on the reference machine (an M4 Max, macOS 26.5).

| Run | Left out | Seeds | Seeds that failed |
| --- | --- | --- | --- |
| 1 | Covered shapes, surfaces and text | 301 to 340 | all 40 |
| 2 | Covered shapes and surfaces | 301 to 340 | 305 |
| 2 | Covered shapes and surfaces | 341 to 380 | 347, 359, 372 and 379 |

### Run 1: text, and a rule not followed to the letter

In every scene that run 1's failures shrank to, a covered text was left out, and another text, not
covered, was still drawn. The first pixel that differed was 1 to 7 steps off. Glyphs are packed into
the atlas in the order their texts are queued, so leaving a text out can move the glyphs of others,
and a filtered glyph may then read slightly different values. Run 1 was replayed, and it failed in the
same way on each of the 40 seeds. That tried 4,171 failing scenes, counting those it tried while
shrinking:

* Drawn one after the other by one compositor, which keeps the glyphs in place, the two scenes were
  the same in all of them.
* Drawn again by a compositor each, they differed again in all of them.
* The whole scene drawn twice, by a compositor each, was the same in all of them.

So here the cause is the compositor's atlas, not the GPU. It can be avoided by never leaving text out.
Run 1 was also stricter about text than it had to be: it left a text out only where its bounds, grown
by 20 units, lay inside the cover. This ADR first gave the reason that a line of text is not cut to
its box, so that it can paint outside its `screen_bounds`. That was wrong. It came from the layout
alone, and `fs_glyph` in `shaders.wgsl` draws nothing outside the text node's rectangle. Nothing
decided here depends on it. Run 1 failed because of the atlas, and run 2 never left a text out.

**The rule written before run 1 said that any seed that failed would end the task, because then
nothing that could be built would be exact on this GPU.** Its only exception was a fault of the test,
and the one it named was a node wrongly taken for covered. Run 1's failures are not that, and they do
not show what the rule gave as its reason. Going on to run 2 was a judgement made after run 1 was
seen, and not what the rule says. Run 2's own rule was written before run 2 ran. It asked for the same
exact pixels, ran the 40 seeds again with 40 new ones, and said that any failure but a node wrongly
taken for covered would end the task, with no third rule. Run 2 failed, so both rules end in the same
place.

### Run 2: shapes and surfaces

The five failures were replayed as well, and each failed in the same way. To see whether the test had
wrongly taken a node for covered, each node left out was drawn by itself, on a dark and on a light
wallpaper, to find every pixel it paints. That was done in all 734 failing scenes, counting those
tried while shrinking:

* No node left out painted a pixel beside the cover's opaque part, or one of those that differed. The
  nearest pixel that differed was at least 12 pixels away from any it painted.
* Drawn one after the other by one compositor, the two scenes differed too, so the atlas is not the
  cause.
* The whole scene drawn twice, by a compositor each, was the same in all ten tries.

In the scenes the failures shrank to, each pixel that differed was one step off in one channel, and
ten tries in a row differed in the same number of pixels:

| Seed | Left out | Pixels that differ | Nearest to what the node paints | Where they are |
| --- | --- | --- | --- | --- |
| 305 | A shape | 1 | 23 pixels | On the cover's antialiased edge |
| 347 | A shape | 1 | 32 pixels | Outside the cover |
| 359 | A shape | 5 | 20 pixels | On the cover's antialiased edge |
| 372 | A surface | 1 | 13 pixels | Outside the cover |
| 379 | A surface | 1 | 19 pixels | Outside the cover |

Where they are was worked out by hand from each cover's place. What is drawn at the three outside the
cover was not looked into. This is like ADR 0420's seeds 101 and 225: a pixel changes with an item
that does not touch it. Why this GPU does that is not known.

### Consequences

* Good, because no frame looks different from before
* Good, because no node needs to say that it is opaque, and no one has to keep that true
* Bad, because windows that a maximized one covers are still drawn. In the large desk's covered case,
  a frame takes about 2.75 ms with ADR 0419's change (set 4 there). There is no after to compare

### Not settled

* Whether a difference of one step in a channel would be acceptable. That changes what #904 asks for,
  so it is for the maintainers to decide. In the five scenes of run 2 no difference was larger, but
  nothing here shows that none can be.
* Whether stricter conditions would hold. The rule allowed no third try, so none was made.
* Whether a web view's texture is always opaque. The shell gives its web views an opaque white
  background, but that was only read in the code, and the textures were not checked. No surface gets a
  hint, so nothing depends on it.
* Other GPUs, and a software adapter, which this machine does not have (#61)

### Confirmation

No code changes, so there is nothing new to test. The tests that were run are not in the tree. The
acceptance tests that #900 names for #904 are left out with the code they would have tested.

### Accepted (2026-12-23)

Checked against `main` 64c98210: the decision is in the code. Covered items are drawn
(`crates/desk-compositor/src/shaders.wgsl`); nothing leaves them out.

## Pros and Cons of the Options

### Leave out covered shapes, surfaces and text

* Bad, because all 40 seeds failed. Leaving a text out moves other texts' glyphs in the atlas

### Leave out covered shapes and surfaces, and never text

* Good, because the atlas stays as it is, and 75 of the 80 seeds found no difference in 3,000 cases
  each
* Bad, because five seeds found pixels that change. In the scenes they shrank to, those are 13 to 32
  pixels away from anything the node left out paints

### Draw every item, as today

* Good, because nothing changes
* Bad, because nothing gets faster
