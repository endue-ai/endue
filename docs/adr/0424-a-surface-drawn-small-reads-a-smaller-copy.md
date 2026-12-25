---
status: accepted
date: 2026-11-30
decision-makers: Team endue
---

Part of what the compositor draws (#905, #906). Keeps the whole pixels and the cut parts of ADR 0209,
and the one read a fragment of ADR 0419.

# A surface drawn small reads a smaller copy of its texture

## Context and Problem Statement

A surface that is not on whole pixels is read with one bilinear read of its texture, which takes in
four texels. Drawn at half its size, a pixel covers four texels, and at a third it covers nine. What
the read skips depends on where the surface lies, so small text and one-pixel lines break up, and
they come and go while the surface moves. The spread draws many windows on one screen, through a
perspective camera.

`Thumbnails` already shrinks by halves, each step an average of four texels, but no frame of the desk
uses it. Which smaller copy should a frame read, and what does it cost?

## Decision Drivers

* Closer to the area average of the texture, and less shimmer, each by a number
* One texture read a fragment (ADR 0419), and texel for texel at rest (ADR 0209)
* A surface that is never drawn small pays nothing
* Nothing is written to a texture the compositor does not own

## Considered Options

* One bilinear read of the texture, as before
* **Pick:** a copy in halves, with one level picked for each surface: the largest that is drawn at
  less than two texels a pixel. One bilinear read of it
* **Blend, by pixel:** the same copy. The GPU picks two levels at each pixel and blends them
* **Blend, by surface:** the same copy. The draw list gives each surface one level, which may lie
  between two, and the sampler blends them

The issue names two ways: mip levels for a surface's own texture, and the halves that `Thumbnails`
makes. A surface's texture may belong to another process, so in all three the levels are in a texture
of the compositor's own. Pick stands for the second way, and the blends for the first.
Anisotropic filtering was not tried.

## Decision Outcome

Blend, by surface. A surface is read from its copy where about two or more texels lie along a pixel's
side (2 - 1/16, for float error), measured at its middle. Where the two sides differ, as in a pose,
this is the root of the texels a pixel takes in, so the level follows their geometric mean.

* **The copy** has up to four levels, from a half to a sixteenth of the size. Each is exactly half the
  one before. For that, the first is rounded up, and past the texture's edge it repeats the last
  texels. The averages are of the stored values, as in `Thumbnails`. It is `Rgba8Unorm`. Surfaces
  that apps attach are 8 bits a channel and not sRGB, so it has as many bits as they do.
* **The read** is one `textureSampleLevel`. Which level is read is known when the draw list is built.
  A part cut from a texture is therefore kept clear of what is beside it at that level. If no texel of
  the level is wholly inside the part, the surface reads its texture.
* **When it is drawn.** The first frame that shows the surface small makes the copy. A frame draws
  the levels it reads and those before them, each from the one before, and no others. Each level
  knows what changed in the texture since it was drawn, and only that is drawn again. For a frame the
  compositor copies (`after-copy`) into a texture it already has, that is the box around its damage.
  Otherwise it is the whole texture. The copy is drawn in passes before the frame's own, in the same
  encoder, and the GPU time that is measured covers them all. At first, every level was drawn
  ([below](#only-the-levels-that-are-read)).
* **When it goes.** A copy is let go as soon as the last frame of no scene shows it. Keeping it for
  some frames more was left out: an idle desk draws no frames, so it would keep the memory.
* If the GPU refuses a copy, the surface reads its texture. It is not asked for again until the
  texture's size changes or the texture goes.
* The passes that make thumbnails use no copies.

### What was measured

All of this ran on the reference machine (Apple M4 Max, macOS 26.5), headless, in the dev profile,
which is optimized here. No software adapter or other GPU was measured. That is left to #61.

#### The picture

The fixture is small text and one-pixel lines, as an opaque texture. There are five numbers:

* **Error**, in three cases: the root mean square difference from an area average made on the CPU
  (0 to 255, over red, green and blue), at least two pixels inside the surface's edge. The cases are
  half size, a third, and one of the spread's poses. The first two are taken over 16 places, a quarter
  of a pixel apart. The average takes 8 × 8 points a texel.
* **Shimmer**, in two cases, half size and a third: the surface is panned by (0.23, 0.13) pixels a
  frame for 60 frames. It is the root mean square change of a block's mean brightness from one frame
  to the next. The blocks are 4 × 4 pixels and move with the content.

The half on whole pixels is reported on its own. Each way ran twice, and the two runs were equal.
"Before" is f38b9142a. The code as committed was run again, and its numbers are those of the last
column. Lower is better:

| Number | Before | Pick | Blend, by pixel | **Blend, by surface** |
| --- | --- | --- | --- | --- |
| Error, half | 24.9835 | 19.7232 | 19.7232 | **19.7232** |
| Error, third | 32.8680 | 14.3524 | 12.9793 | **12.9226** |
| Error, pose | 29.6044 | 14.7979 | 14.3943 | **13.9090** |
| Shimmer, half | 6.5263 | 1.7496 | 1.7496 | **1.7496** |
| Shimmer, third | 18.2521 | 4.8109 | 2.0659 | **2.1046** |
| Mean of the five ratios to before | 1 | 0.4515 | 0.4104 | **0.4072** |
| Error, half on whole pixels | 0.1745 | 0.1745 | 0.1745 | **0.1745** |

Each bound in the tests is halfway between before and the last column: 22.3534, 22.8953 and 21.7567
for the error, and 4.1380 and 10.1784 for the shimmer. The half on whole pixels may be 0.5 worse than
before, for rounding to 8 bits.

**The rules, and what had been seen when each was written:**

1. **The first rule**, written before any number was seen: a way counts only if it is better than
   before in all five numbers, and the smaller mean ratio is kept. Where two means are within 5 % of
   each other, the GPU time decides. If no way counts, nothing is built.
2. **The correction.** That rule could only fail. Its half case lay on whole pixels at exactly two
   texels a pixel. There, one bilinear read falls between four texels and is already their average.
   When this was found, the numbers of before and two of its pictures (half and pose) had been seen,
   but neither way had been built. (The rule's file names the numbers, and not the pictures.) With the first rule's fixture, before was: error 0.1745 (half),
   43.6414 (third) and 29.6190 (pose), and shimmer 6.5263 and 18.2521. The correction took half and
   third over 16 places, one of which is the whole-pixel one, and 8 points a texel instead of 6. It
   set the half on whole pixels apart, where a way may be at most 0.5 worse. Nothing else changed.
3. **The choice.** Pick and blend, by pixel, were both better than before in all five numbers. Their
   means are 10 % apart, so blend was kept, and the GPU time was not needed.
4. **By pixel or by surface.** With blend by pixel, the draw list cannot know the level, and so cannot
   keep a cut part clear of what is beside it. Blend by surface can. Its rule was written after pick
   and blend by pixel had been seen, and before blend by surface was run. It had to be better than
   before in all five numbers, at most 0.5 worse in the half on whole pixels, at most 5 % above blend
   by pixel in the mean (at most 0.4309), and below pick's mean. It met all four. The rule gives
   pick's mean as 0.4516; it is 0.4515, which changes nothing.

That a pixel's two sides are joined by their geometric mean was chosen before any way was measured.
The rules do not set it, and no other choice was measured.

#### The cost

Eight opaque surfaces of 2560x1600 in a frame of 3840x2160, at 0.36 of their size, where two levels
are read. "Never small" draws them at 0.9, overlapping. Each case is 10 frames, and then 120 that are
timed, one at a time. The first frame is that of a new compositor. A number is the median of five
runs' medians, with the lowest and highest of the five, in µs. Before and after took turns. The
number of runs was written down first. The cost was not part of the choice between the ways. The load average was recorded in set 1
(3.4 to 3.8) and set 4 (4.8 to 5.8).

**Set 4 is the cost.** "Main" is f38b9142a, without copies. "Every level" is faa23abe2, and "now" draws
only the levels that are read. Both have #907 to #910 too. Their own costs are in ADR 0425 to 0428,
as far as they were measured:

| Case | Main | Every level | Now |
| --- | --- | --- | --- |
| First frame, CPU | 613 (577 to 648) | 4872 (4725 to 5131) | 3070 (3009 to 3135) |
| First frame, until the GPU is done | 14557 (13998 to 15496) | 24258 (23841 to 25975) | 20741 (20472 to 20973) |
| All eight changed, GPU | 259 (258 to 260) | 724 (610 to 937) | 423 (421 to 470) |
| All eight changed, CPU | 54 (53 to 56) | 498 (476 to 562) | 265 (262 to 274) |
| One changed, GPU | 257 (256 to 257) | 162 (161 to 211) | 149 (148 to 151) |
| One changed, CPU | 51 (49 to 55) | 106 (104 to 121) | 79 (76 to 85) |
| None changed, GPU | 257 (256 to 258) | 101 (100 to 103) | 101 (100 to 102) |
| None changed, CPU | 53 (50 to 55) | 52 (50 to 71) | 53 (51 to 57) |
| Never small, GPU | 364 (364 to 364) | 365 (365 to 365) | 365 (365 to 365) |
| Never small, CPU | 52 (52 to 61) | 52 (50 to 60) | 53 (51 to 56) |

* A surface that is never drawn small takes as long as on main.
* Small surfaces that did not change take about 61 % less of the GPU's time a frame than on main, and
  with one of the eight changed about 42 % less. With one changed, the CPU takes about 0.03 ms more.
* **Where all eight change, a frame takes about 0.16 ms more on the GPU and 0.21 ms more on the CPU.**
* **The first frame with small surfaces takes about 2.5 ms more on the CPU, and about 6.2 ms longer
  until the GPU is done.** Each binary ran once on its own before the set. That run of the code now
  took 4.4 ms on the CPU and 25.6 ms until the GPU was done.

**Set 3 is the code of #906's first commit,** in which every level was drawn:

| Case | Before | As committed |
| --- | --- | --- |
| First frame, CPU | 638 (594 to 667) | 4832 (4644 to 5213) |
| First frame, until the GPU is done | 15930 (15814 to 16117) | 25727 (25161 to 26465) |
| All eight changed, GPU | 260 (260 to 262) | 621 (595 to 930) |
| All eight changed, CPU | 52 (50 to 53) | 480 (475 to 609) |
| One changed, GPU | 259 (258 to 261) | 162 (161 to 211) |
| One changed, CPU | 52 (50 to 59) | 104 (100 to 118) |
| None changed, GPU | 259 (258 to 259) | 102 (102 to 103) |
| None changed, CPU | 50 (49 to 54) | 50 (49 to 56) |
| Never small, GPU | 364 (364 to 364) | 365 (364 to 365) |
| Never small, CPU | 51 (50 to 54) | 50 (48 to 61) |

* There, a frame with all eight changed took about 0.36 ms more on the GPU and 0.43 ms more on the
  CPU. The first frame took about 4.2 ms more on the CPU, and about 9.8 ms longer until the GPU was
  done. A run of that binary before set 3, its first, took 6.2 ms on the CPU and 29.3 ms until the GPU
  was done.
* **Once, in the first run of set 1, the first frame took 44.4 ms on the CPU and 67.3 ms until the GPU
  was done.** It was the first run of that binary. Its other four took 4.9 to 5.4 ms. The cause is not
  known. Metal compiling the shader may be it, but that was not tested, and no other run was as slow.

**Where the first frame's time goes,** when every level was drawn. After set 1, the first frame was
taken apart, in five runs of one process each (in ms, CPU):

| First frame's CPU time | Median (lowest to highest) | Runs 1 to 5 |
| --- | --- | --- |
| The process's first compositor: pipeline and copies | 5.248 (4.796 to 6.537) | 6.537 5.263 4.904 4.796 5.248 |
| A second compositor: pipeline and copies | 1.896 (1.791 to 2.163) | 2.099 2.163 1.877 1.896 1.791 |
| The second one's copies made again: no pipeline | 0.978 (0.920 to 1.141) | 1.141 1.087 0.963 0.920 0.978 |
| A frame after that, every texture changed: nothing made | 0.616 (0.542 to 0.946) | 0.616 0.946 0.656 0.542 0.569 |

In the second compositor, the pipeline was about half of the time: 0.958 ms, and the larger part in
one run of five. The process's first compositor took 3.100 ms more than its second (2.900 to 4.438).
Why is not known.

**The halving pipeline is made with the compositor.** It was made with the first copy in set 1. A rule
written before the breakdown said to make it at the start if it was the larger part of the second
compositor's time, or if the first frame was "ever 8 ms or more", and if that adds no more than 1 ms
to a start. It was the larger part in only one run of five, and the first frame in the breakdown took
4.8 to 6.5 ms. Whether the 44.4 ms that was already known counts as "ever" was not clear. It was
counted, which is the stricter reading, so the second condition was met. Then 20 processes a side ran
in turn, after one more run of each binary on its own:

* `Compositor::new` took 1.688 ms (1.618 to 2.056) with the pipeline made at the first copy, and
  1.849 ms (1.738 to 2.010) with it made at the start. That is 0.16 ms more, under the limit of 1 ms.
* The first frame took 5.040 ms (4.800 to 5.492) and 4.815 ms (4.615 to 5.488).
* The runs on their own took 2.304 and 6.308 ms (`Compositor::new` and the first frame) with it made
  at the first copy, and 2.741 and 6.089 ms with it made at the start.

The start gate (`just perf-compositor`) has the last word on the start.

**Clearing a level that is drawn whole was not kept.** It would save loading it. The rule, written
before it ran, was to keep it if it makes neither the first frame nor the case of eight changed
surfaces slower, on the CPU or the GPU. In 20 runs a side, the first frame went from 4.842 ms (4.552
to 5.477) to 4.554 ms (4.259 to 4.795), and `Compositor::new` took 1.840 and 1.831 ms. In set 2, the
CPU time with all eight changed went from 497 to 518 µs. That is slower, so levels are loaded. Set 2
does not show the effect of clearing alone: its other side still made the pipeline with the first
copy. The first runs of the new binaries were kept apart. In the comparison of 20 a side, clearing's took
2.724 ms (`Compositor::new`) and 6.476 ms (the first frame), but its log was not kept. Set 2's took
6.05 ms on the CPU and 28.5 ms until the GPU was done.

#### Only the levels that are read

In the runs of `just perf-compositor` on faa23abe2, the memory per live surface was 134.3 to 136.9 MB,
against 119.9 to 122.7 MB on main. That is inside the gate's band. The probe lays out views of 800x600
in rectangles of 464x272. At one device pixel to one of theirs, only the first level is read there.
The size of their textures was not checked. A trial, whose numbers were not kept, followed most of the
rise to the number of passes the copies were drawn in. Then a rule was written, with the trial's
numbers known but before this code and its runs. The change was to be kept if

* no pixel differs, and no snapshot is rewritten.
* with one level read, the median is at least 20 MB lower than before, and with one, two or four it
  is at most the highest of the five runs before.
* no median of the cost above is higher than the highest of the five runs before.

It met all three. The memory is the process's footprint after frame 60, in MB. Ten textures of 800x600
are shown in a frame of 1920x1080, all marked as changed in each frame, in a new scene. The three
sides took turns, five runs each, one process a run, at load averages of 4.8 to 5.8:

| Levels read | Main | Every level | Now |
| --- | --- | --- | --- |
| One | 436.6 (436.2 to 436.7) | 552.3 (552.2 to 555.4) | 473.6 (473.5 to 473.8) |
| Two | 436.6 (436.5 to 436.8) | 552.4 (552.1 to 556.4) | 499.7 (499.4 to 501.3) |
| Four | 436.4 (436.3 to 436.5) | 552.2 (552.1 to 555.9) | 555.7 (552.2 to 556.1) |

* For ten copies that is 37 MB more than main with one level read, 63 MB with two and 119 MB with
  four. When every level was drawn, it was 116 MB in all three.
* **With four levels read the median is 3.5 MB higher than before, and met the rule by only 0.2 MB.**
  The runs of both sides were at about 552 or about 556 MB. Why is not known.
* **The copies' textures are only a small part of it:** their texels take about 0.6 MB each. The rest
  rises with the passes they are drawn in, by 2.6 to 2.8 MB for each. Metal may keep some memory for
  each pass, but that was not looked into. Splitting the passes among more command buffers was in the
  trial only. There, it took more memory.

### What is not known

* Why one pass takes 2.6 to 2.8 MB, whether it is given back once a copy goes, and how much the
  copies take in the desk beyond what the gate's probe shows
* Why one first frame took 44.4 ms, and why a process's first compositor takes about 3 ms more
* How it does on a software adapter or another GPU, and in a release build
* How it goes when the GPU refuses a copy. The code for it has no test
* Nothing tests that the GPU time covers every pass. In each run of the cost, all 120 frames of each
  case were timed

### Consequences

* Good, because at a half, at a third and in the spread's pose a small surface is closer to its area
  average (21 to 61 % less error), and it shimmers less when it moves (73 and 88 % less)
* Good, because a small surface that does not change costs the GPU less than before
* Good, because a surface that is never drawn small has no copy, and its frame costs the same
* Bad, because when a surface is first shown small, that frame takes longer. With eight large ones it
  is about 2.5 ms more on the CPU. When every level was drawn, it was once far more
* Bad, because a copy takes more memory than its texels. For a texture of 800x600 it is about 3.7 MB
  with one level read and 11.9 MB with four. Small surfaces that change in each frame cost more than
  before
* Bad, because the last level is a sixteenth: at less than about a thirty-second of its size, one read
  of it skips texels again. That was not measured
* Neutral, because a surface between half its size and its full size is read as before, as #906 says
* Neutral, because the error at half size falls by only 21 %. The likely reason is that a bilinear
  read of a level blurs it where the surface is not on whole pixels, but that was not looked into

### Confirmation

* `tests/shrunken.rs` has the two measurements against their bounds, and four more tests. They check
  that:
  * only a surface shown small has a copy. One outside the frame has none, and neither do the passes
    that make thumbnails. The copy goes when no scene shows it.
  * after a repaint, a copy is to the byte what a new one is. All red, it looks like a red rectangle
    (within 1 of 255) up to its edges.
  * a frame the compositor does not own is not written to.
  * a cut part shows nothing from beside it.

  On f38b9142a's code, with a `smaller_copies` that returns 0, all but the last fail.
* `tests/shrunken_levels.rs` has two tests. One counts a frame's passes for the levels that it reads,
  also with two scenes, and with two surfaces of one texture in a scene. In the other, levels are read
  only after several changes, and each frame is to the byte one of a new copy. On faa23abe2 both stop
  at `FrameStats::draw_calls`, which left out the copies' draws. With those counted, the first fails
  (4 passes, not 1). The second passes: it keeps this change from changing the picture. All 24 faults
  tried in the code that draws only the levels that are read are caught by these and
  `tests/shrunken.rs`.
* `src/smaller.rs` has unit tests of how a copy is laid out, and `src/attach/copy.rs` one of the box
  around a frame's damage.
* The tests were checked by breaking the code on purpose. Some faults got past their first version,
  which was then changed. Now they fail for every fault that was tried but one: a repaint that draws
  the whole copy again, which only costs time.
* `tests/whole_pixels.rs` and the test that a surface's fragment reads its texture once are unchanged.

### Accepted (2026-12-23)

Checked against `main` 64c98210: the decision is in the code. `crates/desk-compositor/src/smaller.rs`,
checked by `tests/shrunken.rs` and `tests/shrunken_levels.rs`.

## Pros and Cons of the Options

### One bilinear read of the texture, as before

* Good, because it needs no copy
* Bad, because text and lines break up, and shimmer as they move

### Pick

* Good, because it needs no sampler of its own
* Bad, because at a third its shimmer was more than twice that of either blend (4.81 to 2.07 and 2.10)

### Blend, by pixel

* Good, because each pixel of a pose gets its own level. Even so, its error there was a little higher
  than by surface (14.39 to 13.91)
* Bad, because the level is not known when the draw list is built, so a cut part cannot be kept clear
  at the level that is read

### Blend, by surface

* Good, because its mean was the lowest, and the level is known when the draw list is built
* Bad, because a tilted surface has one level for all of it, and that of its middle

## Every run

### The cost, in µs

Runs 1 to 5 of each side, in the order they were made.

#### Set 1: the pipeline made with the first copy

| Case | Before | Made with the first copy |
| --- | --- | --- |
| First frame, CPU | 785.2 625.1 657.8 616.2 602.6 | 44394.8 4929.8 5070.3 5390.2 4976.7 |
| First frame, until the GPU is done | 16352.5 16835.3 16558.9 16563.9 16378.9 | 67325.5 26294.2 26200.9 27003.1 27732.0 |
| All eight changed, GPU | 291.6 259.0 262.5 259.3 263.9 | 1006.8 748.6 609.9 684.7 617.5 |
| All eight changed, CPU | 58.0 58.7 52.2 49.9 60.8 | 477.5 471.2 525.8 523.3 515.9 |
| One changed, GPU | 265.0 258.4 258.0 258.8 260.1 | 211.3 161.0 160.7 161.6 161.5 |
| One changed, CPU | 59.2 56.2 49.7 50.0 66.9 | 105.5 112.0 102.2 103.4 107.1 |
| None changed, GPU | 259.7 258.0 258.5 258.4 262.7 | 103.0 104.7 102.6 102.3 102.9 |
| None changed, CPU | 55.0 54.5 49.1 52.0 80.1 | 49.9 57.7 50.6 49.8 56.0 |
| Never small, GPU | 364.5 364.4 364.4 364.4 364.7 | 364.8 364.5 364.6 364.8 364.7 |
| Never small, CPU | 56.4 55.3 52.6 56.2 63.2 | 64.7 52.8 51.2 54.1 52.7 |

#### Set 2: the same, and then with both changes tried later

The second side is the code of set 1. The third makes the pipeline at the start and clears the levels.

| Case | Before | Made with the first copy | Made at the start, levels cleared |
| --- | --- | --- | --- |
| First frame, CPU | 685.3 585.0 640.2 613.8 735.0 | 5072.4 4926.5 4950.1 4816.6 5299.4 | 4414.8 4527.9 4321.2 4282.1 4611.3 |
| First frame, until the GPU is done | 16097.8 16072.0 16045.2 16277.8 17611.2 | 26680.2 25376.1 25892.3 25016.1 26607.0 | 24359.2 25308.5 23858.4 24791.0 24798.2 |
| All eight changed, GPU | 260.9 261.0 261.1 259.1 262.0 | 651.7 629.6 653.0 598.5 635.0 | 610.8 612.1 622.7 624.7 608.5 |
| All eight changed, CPU | 51.7 55.2 53.1 51.3 57.8 | 508.4 513.1 484.0 494.6 497.0 | 517.8 497.9 555.8 560.0 507.3 |
| One changed, GPU | 257.7 257.4 258.9 259.2 258.1 | 163.1 163.6 161.6 161.3 162.0 | 162.6 160.0 162.8 160.3 161.9 |
| One changed, CPU | 51.2 56.0 55.0 51.2 55.2 | 107.6 107.0 103.7 110.9 107.3 | 105.8 118.0 143.7 110.3 108.1 |
| None changed, GPU | 258.2 258.1 258.2 257.8 257.8 | 101.7 102.2 103.4 101.9 102.3 | 102.1 102.8 102.9 101.7 103.1 |
| None changed, CPU | 51.0 52.4 50.3 50.8 52.2 | 53.5 52.9 55.2 50.6 51.0 | 54.1 54.1 60.8 54.5 56.4 |
| Never small, GPU | 364.5 364.5 364.6 364.5 364.3 | 364.7 364.8 364.7 364.7 364.6 | 364.7 364.7 364.7 364.8 364.7 |
| Never small, CPU | 49.3 53.8 54.2 52.0 50.9 | 54.2 51.2 55.8 51.6 54.1 | 50.7 53.2 55.5 52.1 52.0 |

#### Set 3: the code as committed

| Case | Before | As committed |
| --- | --- | --- |
| First frame, CPU | 597.4 667.1 637.5 640.4 593.7 | 4831.7 4644.2 4963.9 4709.6 5212.6 |
| First frame, until the GPU is done | 15864.5 15814.0 16043.8 15929.6 16117.0 | 25632.5 25161.1 26205.5 25726.9 26465.2 |
| All eight changed, GPU | 259.9 259.9 260.5 262.0 260.4 | 594.8 606.7 620.8 930.5 638.9 |
| All eight changed, CPU | 51.6 51.8 49.9 52.7 49.6 | 475.1 478.7 480.2 482.0 609.1 |
| One changed, GPU | 260.9 260.6 258.8 258.3 258.9 | 160.8 210.8 161.5 161.7 183.3 |
| One changed, CPU | 59.0 52.0 55.4 51.1 50.3 | 102.2 100.4 118.1 104.5 117.3 |
| None changed, GPU | 258.6 258.8 257.5 258.5 259.0 | 101.8 101.6 102.4 101.8 103.1 |
| None changed, CPU | 51.0 50.5 49.5 49.4 53.8 | 50.4 49.4 50.2 49.6 56.4 |
| Never small, GPU | 364.4 364.3 364.5 364.5 364.5 | 364.5 364.7 364.5 364.7 364.7 |
| Never small, CPU | 50.9 50.6 54.4 50.4 49.8 | 50.9 49.2 48.5 49.9 61.0 |

#### Set 4: main, every level drawn, and only the levels that are read

| Case | Main | Every level | Now |
| --- | --- | --- | --- |
| First frame, CPU | 648.1 596.8 577.1 612.9 624.5 | 4817.0 4725.3 5130.9 4872.0 4905.9 | 3069.7 3134.9 3070.5 3102.3 3008.7 |
| First frame, until the GPU is done | 14554.6 14682.5 14557.0 13998.3 15496.2 | 23841.0 23898.4 25974.9 24257.9 25772.1 | 20741.2 20973.1 20472.3 20508.5 20830.7 |
| All eight changed, GPU | 258.8 259.6 258.2 259.3 258.5 | 640.3 937.0 610.3 723.6 837.2 | 422.7 422.8 423.0 421.1 470.0 |
| All eight changed, CPU | 55.2 53.7 56.0 52.9 54.3 | 498.5 476.0 498.7 490.5 562.3 | 262.5 262.9 265.2 265.0 273.5 |
| One changed, GPU | 256.3 256.9 256.6 257.2 257.3 | 161.4 210.2 210.6 161.0 162.2 | 149.0 150.0 148.0 151.4 149.0 |
| One changed, CPU | 54.7 54.6 50.5 49.4 51.4 | 106.3 104.2 121.4 104.7 108.3 | 83.6 84.9 79.2 78.5 76.0 |
| None changed, GPU | 256.4 256.9 257.5 257.5 257.4 | 100.5 100.0 102.9 100.8 100.6 | 101.4 101.0 100.4 101.8 101.8 |
| None changed, CPU | 50.1 50.9 54.6 52.8 53.2 | 51.5 51.9 70.9 50.0 51.6 | 56.8 55.7 52.8 51.3 52.3 |
| Never small, GPU | 364.5 364.5 364.5 364.4 364.5 | 364.8 364.7 364.7 364.8 364.9 | 364.7 364.6 364.7 364.7 364.9 |
| Never small, CPU | 52.0 51.6 51.6 61.0 53.4 | 50.1 52.1 60.1 52.5 54.7 | 55.9 51.2 53.8 51.7 53.0 |

### The memory, in MB

After frame 60, with one, two and four levels read. Runs 1 to 5 of each side, which took turns.

| Levels read | Main | Every level | Now |
| --- | --- | --- | --- |
| One | 436.6 436.7 436.4 436.2 436.6 | 552.7 552.3 555.4 552.3 552.2 | 473.6 473.6 473.6 473.5 473.8 |
| Two | 436.8 436.6 436.5 436.6 436.6 | 556.4 552.4 552.1 555.3 552.3 | 499.4 499.6 499.7 501.3 499.9 |
| Four | 436.4 436.5 436.5 436.4 436.3 | 552.2 555.9 552.1 552.7 552.1 | 555.8 555.7 556.1 552.2 555.5 |

### The start, in ms

Runs 1 to 20 of each side.

#### Where the pipeline is made

| | With the first copy | At the start |
| --- | --- | --- |
| `Compositor::new` | 1.631 1.794 1.669 1.707 1.857 1.618 1.790 1.856 2.056 1.745 1.626 1.638 1.643 1.659 1.736 1.639 1.736 1.634 1.734 1.632 | 1.879 1.751 1.861 1.868 1.811 1.920 1.852 1.773 1.882 1.944 1.845 1.782 1.768 1.738 2.010 1.909 1.787 1.833 1.905 1.771 |
| First frame | 4.800 4.938 4.816 4.976 5.244 4.994 5.160 4.882 5.120 4.827 5.086 5.133 4.926 5.492 4.951 5.103 5.111 4.891 5.242 5.130 | 5.488 4.771 5.024 4.784 4.719 5.155 4.935 4.615 4.895 5.273 4.814 5.481 4.816 4.802 4.856 4.765 4.823 4.746 4.699 4.720 |

#### Loading or clearing the levels

| | Levels loaded | Levels cleared |
| --- | --- | --- |
| `Compositor::new` | 2.139 1.862 1.799 1.874 1.839 1.721 1.941 1.943 1.753 1.791 1.860 1.981 1.799 1.969 1.867 1.809 1.841 1.750 1.787 1.816 | 1.873 1.761 1.907 1.746 1.777 1.801 1.925 2.016 1.883 1.825 1.800 1.846 1.872 1.836 1.753 1.818 1.822 1.901 1.757 1.840 |
| First frame | 5.477 4.756 4.842 4.726 5.006 4.816 5.062 4.854 4.735 4.761 4.708 4.974 5.044 4.951 4.972 4.552 4.773 5.155 4.731 4.843 | 4.369 4.356 4.684 4.592 4.304 4.457 4.588 4.795 4.643 4.267 4.551 4.687 4.599 4.557 4.306 4.259 4.464 4.630 4.702 4.508 |
