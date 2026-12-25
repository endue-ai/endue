---
status: accepted
date: 2026-12-01
decision-makers: Team endue
---

Part of what the compositor draws (#905, #908). It uses the targets of ADR 0425. A surface's
fragment still reads its texture once (ADR 0419), and a blur reads in passes of its own. Every
window stays opaque (ADR 0184), and the page's `dialogScrimFilter` stays unread, as in ADR 0180.

# A rectangle blurs what is behind it in halves and by a Gaussian

## Context and Problem Statement

A theme's `material.blur` (ADR 0057) reaches the core's token table as the token `blur`. Of the
themes that come with the desk, only Glass sets it (20). A page can blur only what is in its own
surface, and the compositor, which has the windows and the wallpaper, did not read the token. So the
parts that the compositor draws, such as a scrim, were see-through and never blurred what was behind
them.

How should the compositor blur what is behind a part, which parts should it do that for, and what
does it cost?

## Decision Drivers

* The picture is that of a Gaussian, whose standard deviation is the radius, as in CSS's `blur()`:
  at most 4 of 255 from one worked out on the CPU
* What is seen is the frame it is in: no frame shows what was behind in the one before
* A scene in which nothing asks for it draws in the passes and draw calls it did, and makes no
  target
* What a scrim of the whole frame costs is known, at 2560×1440 and at 3840×2160

## Considered Options

* No blur, as before
* **Halves and a Gaussian:** what is behind is halved a few times, each texel the average of four. A
  Gaussian, across and then down, blurs the smallest one. It is then drawn up again, twice as large
  each time, and each of these steps is one bilinear read. How many halves there are is set by how
  large the Gaussian that is left has to be at least, in texels: `LEAST`. Four values of it were
  built and measured
* A Gaussian at full size. At a radius of 40 pixels it reads up to 120 pixels to each side, which is
  60 reads of two texels to each side in each of its two passes over the whole frame. It was not
  built
* Halves down and up, with no Gaussian. With the same reads in each step, each adds a set amount of
  blur, so only some radii can be had. A theme's radius can be any number. It was not built

## Decision Outcome

Halves and a Gaussian, with `LEAST` = 3.

* **The node.** `RectNode::backdrop` is the standard deviation in the node's units, as CSS's
  `blur()` takes it, and 0 is none. On the screen it is multiplied by the root of the product of the
  two sides' scales. A lens's own scale is left out. Under 0.25 pixels there is no blur, as less
  than half of an 8-bit step would change. The most there is is 120 pixels: a theme's most (24) on a
  display of five pixels a point. What is not a number gives none, and so does a fill that hides
  everything, where the stroke, if there is one, hides it too.
* **The chain.** A half takes the variance σ² to (σ² - 1) / 4, in texels of the smaller size. The 1
  stands for what the half and the step up again add, so the whole comes to the radius. There are as
  many halves as leave the Gaussian at least `LEAST` texels. It reads out to 3σ, in taps that take
  in two texels each. With no halves there are two passes and two targets. With N there are 2N + 1
  passes and N + 1 targets. The last step up is the read that shows the result, so it is not a pass.
* **What it reads** is what has been drawn in the frame or, in a layer, in that layer, as far around
  the part as the blur reaches. Past the frame's edge the pixels at its edge are repeated. Its area
  is on a grid that is fixed to the frame, so a part that moves by parts of a pixel does not make
  its halves meet elsewhere.
* **Order.** In the rectangle's rounded box, the blur comes first, then the rectangle's shadow, its
  fill and its stroke. It is drawn over what is there, so the box's soft edge shows what is behind
  unblurred. A rectangle that is drawn later over it blurs it too.
* **The frame.** The frame's own target cannot be read. So up to its last backdrop, a frame that has
  one is drawn into another target of its size. The frame's pass then begins with that, texel for
  texel (`surface_exact`), and draws the rest over it. Each backdrop adds the passes of its blur,
  and one for what is drawn before it.
* **In a layer** (ADR 0425), a backdrop sees only what the layer has drawn, so it blurs the layer
  and not what is behind the group. Backdrops that come first in a layer have nothing to blur and
  are left out. If that leaves one item, there is no layer. A group that fades with only a backdrop
  is no layer either. It sees the frame and fades by itself. A layer with a backdrop gets an empty
  pixel around it, so that what a blur repeats past its edge is empty, as it is outside the layer.
* **Targets** are the shared ones of ADR 0425. A blur's targets can be used again by the next blur.
  If the GPU refuses a target, that backdrop is not drawn and the rest of its rectangle is. If it
  refuses the frame's own, none of the frame's is drawn. What is drawn into is only ever shown if a
  backdrop of the frame was drawn, so no earlier frame's picture shows.
* **When its pipelines are made.** With the compositor. Made with the first frame that has a
  backdrop instead, they would save 0.31 ms of a start and cost that frame 0.32 ms more (below).
* **The theme.** The radius is the `blur` token. `ChromeTheme::backdrop` gives it to a part whose
  fill is see-through, and 0 to any other. The spread's scrim, a modal's scrim and the canvas map's
  box ask for it. Windows do not (ADR 0184).
* **`dialogScrimFilter` stays unread.** The spec's three example tables set it to `blur(8px)`, so it
  would blur the scrim under almost every theme, and not only under one that asks for it.
* **More contrast** takes the blur away, and the part keeps its fill. **Less motion does not:** a
  blur has no motion of its own.
* **What is new in the API:** `RectNode::backdrop`, `ChromeTheme::blur` and `ChromeTheme::backdrop`,
  and `FrameStats::backdrops`. `FrameStats::passes` and `Compositor::layer_targets` now count the
  passes and the targets of backdrops too. `FrameStats::damage` also covers where a blur of what
  changed is seen. Outside the crate's own source, only its demo and its tests read `damage`.

### What was measured

All of this ran on the reference machine (Apple M4 Max, macOS 26.5), headless, in the dev profile,
which is optimized here. No software adapter or other GPU was measured. That is left to #61.

#### Where the halves stop

The rule was written before any blur was built or run. The error E is the largest difference from
the CPU's Gaussian, of 255, over 80 cases: five radii from 3 to 48 pixels, two checkerboards, four
shifts of them, and a box in the middle of the frame and one in its corner. Each candidate's error
was worked out twice, and the two runs were equal. The cost C is the GPU time of a 3840×2160 frame
with a backdrop of 40 pixels all over it, from the first pass to the last. It is the median of five
runs, and each run's number is the median of 120 frames. Of the candidates whose E is at most 4, the
cheapest is chosen, or, if others are within 5 % of it, the one of them with the lowest E.

| `LEAST` | Passes | E, of 255 | C, µs |
| --- | --- | --- | --- |
| 1 | 13 | 10.53 | 612 (612 to 885) |
| 1.5 | 11 | 3.06 | 605 (603 to 606) |
| 2 | 11 | 2.68 | 605 (604 to 606) |
| **3** | 9 | 1.65 | 614 (613 to 615) |

At 1, E is too large. The other three cost the same within 1.5 %, so 3 was chosen for its error. It
also has the fewest passes. One run at 1 took 885 µs, and the other four took 612. It is kept, and
why it took longer is not known. The cost is of one radius, 40 pixels. What a small one costs is
below.

#### The picture

The worst differences in `tests/backdrop.rs`, of 255, at any pixel and in any channel. The tests
allow 4 for the first table, which is also the rule's bound, and 3 for the second, as ADR 0425 does.

| Blur | Worst difference |
| --- | --- |
| 0.6 pixels, two boxes | 1.05 |
| 1 pixels, two boxes | 0.93 |
| 1.7 pixels, two boxes | 0.98 |
| 2.5 pixels, two boxes | 1.07 |
| 4 pixels, two boxes | 1.45 |
| 6.5 pixels, two boxes | 1.28 |
| 10 pixels, two boxes | 0.87 |
| 16 pixels, two boxes | 1.02 |
| 25 pixels, two boxes | 1.34 |
| 40 pixels, two boxes | 1.45 |
| The whole frame, by 9 pixels | 1.35 |
| Past the frame's first corner, off whole pixels, by 9 | 1.28 |
| Past its last corner, by 9 | 1.35 |
| Two pixels high, by 9 | 0.78 |
| At twice the size, by 8 | 1.16 |
| Under a clip, by 7 | 0.87 |
| Over another backdrop, by 8 | 1.15 |

In a fading layer, held to the group drawn alone and then blended at its opacity:

| Case | Worst difference |
| --- | --- |
| On whole pixels | 0.49 |
| Past the frame's corner | 0.50 |
| Under a turned clip | 0.50 |
| Under a straight clip | 0.50 |
| With another in a layer inside it | 0.50 |

**`backdrop.png`** is new: a rounded card with a shadow, a stroke and a white fill at 0.35, over a
checkerboard that is blurred by 6 pixels inside it and sharp around it. No other snapshot was drawn
again. The worst difference of each is 0, except `perspective_over_a_texture_wallpaper`, at 2, as it
was before (ADR 0425).

#### When the pipelines are made

This rule was also written before anything was built. The two new pipelines are made with the
compositor, unless that makes `Compositor::new` more than 1 ms slower than making them with the
first frame that has a backdrop. There were 20 runs a side, in turn, each in a process of its own.
Medians, with the lowest and highest, in µs. The first frame is 3840×2160, with a backdrop of 40
pixels:

|  | With the compositor | With the first frame |
| --- | --- | --- |
| `Compositor::new` | 2042 (1943 to 2496) | 1732 (1624 to 1983) |
| First frame, CPU | 1538 (1454 to 1665) | 1854 (1761 to 2128) |
| First frame, until the GPU is done | 13506 (12891 to 16073) | 13724 (13264 to 14572) |

They are made with the compositor: that adds 0.31 ms to a start, where 1 ms was allowed. It takes
0.32 ms off the CPU time of the first frame with a backdrop. The first run of each binary was told
apart. In µs, for `Compositor::new`, the first frame's CPU time and the time until the GPU is done,
it took 3872, 2462 and 17592 with the compositor, and 2152, 2190 and 14957 with the first frame. So
the first start of a new binary took 1.72 ms more, which is past the 1 ms. It is one run of each,
and why it took longer is not known. The rule goes by the 20 runs. The start gate has the last word.

#### The cost

Two more rules were written before any of this was run. They choose nothing. The desk is four by two
windows with noise in them, under a scrim of the whole frame. "The part" is a rounded box of 480×300
pixels at the lower right, where the map's is, and it blurs by 20 points. The larger frame is taken
as a display of scale 2 and the smaller as one of scale 1, so Glass's 20 is 40 pixels in the larger
and 20 in the smaller. Every frame is drawn anew and waited for. A run's number is the median of 120
frames after the first 10. Below is the median of five runs a side, in turn, with the lowest and
highest, all in µs. The GPU time is from the beginning of the first pass to the end of the last.
Before is CL-02's code, which has only the plain scrim:

| Case | 2560×1440, GPU | 2560×1440, CPU | 3840×2160, GPU | 3840×2160, CPU | Passes |
| --- | --- | --- | --- | --- | --- |
| A plain scrim, before | 139 (139 to 157) | 78 (74 to 90) | 302 (302 to 303) | 78 (77 to 91) | 1 and 1 |
| A plain scrim, after | 139 (139 to 167) | 77 (76 to 88) | 302 (302 to 302) | 86 (78 to 90) | 1 and 1 |
| The scrim blurs by 4 pixels | 508 (508 to 510) | 136 (114 to 149) | 1130 (1129 to 1134) | 139 (128 to 171) | 4 and 4 |
| The scrim blurs by 20 pixels | 303 (302 to 303) | 172 (154 to 183) | 629 (629 to 630) | 174 (168 to 197) | 7 and 7 |
| The scrim blurs by 40 pixels | 296 (296 to 296) | 203 (194 to 213) | 608 (607 to 609) | 204 (187 to 224) | 9 and 9 |
| The scrim blurs by 120 pixels | 317 (317 to 317) | 254 (250 to 284) | 624 (623 to 624) | 263 (249 to 298) | 13 and 13 |
| A plain scrim, and the part blurs | 226 (226 to 227) | 172 (162 to 189) | 455 (455 to 458) | 206 (202 to 220) | 7 and 9 |
| The scrim and the part both blur | 349 (348 to 350) | 261 (244 to 279) | 675 (674 to 675) | 325 (298 to 367) | 13 and 17 |

The first frame is a new compositor's, in a process of its own. Before, it has the plain scrim.
After, it has Glass's blur, 20 points:

|  | Before | After |
| --- | --- | --- |
| `Compositor::new`, 2560×1440 | 1848 (1690 to 2160) | 2193 (1947 to 2554) |
| First frame, CPU, 2560×1440 | 624 (540 to 709) | 1332 (1241 to 1514) |
| First frame, until the GPU is done, 2560×1440 | 10867 (10474 to 11924) | 12408 (11945 to 14007) |
| `Compositor::new`, 3840×2160 | 1935 (1770 to 2290) | 2224 (1984 to 2614) |
| First frame, CPU, 3840×2160 | 635 (601 to 698) | 1629 (1564 to 1874) |
| First frame, until the GPU is done, 3840×2160 | 12182 (11892 to 12832) | 15065 (14265 to 16268) |

* **A scene without a backdrop** costs the same by the rule: for each number of the plain scrim, the
  ranges of the runs before and after overlap. The medians differ most in the CPU time at 3840×2160,
  which is 78 µs before and 86 after.
* **Glass's scrim** adds 164 µs to the GPU time of a frame at 2560×1440 and 306 at 3840×2160, and 95
  and 118 µs of CPU. With the part too, it is 210 and 373 µs of GPU and 184 and 240 of CPU.
* **The first frame** with it takes 709 and 994 µs more of the CPU, and 1541 and 2883 µs more until
  the GPU is done. `Compositor::new` takes 345 and 290 µs more. The 20 runs a side above compare
  only when the pipelines are made, and gave 0.31 ms.
* **From 20 to 120 pixels the radius hardly matters**, because a larger one has more halves: 608 to
  629 µs of GPU at 3840×2160. **A small radius costs the most.** Under about 6.1 pixels nothing is
  halved, so both passes of the Gaussian are over the whole frame. A blur of 4 pixels takes 1130 µs
  at 3840×2160, 1.9 times what 40 pixels takes. The rule for `LEAST` looked only at the cost of 40
  pixels, so this was no part of the choice. Whether a lower `LEAST` makes small blurs cheaper was
  not measured. No theme that comes with the desk has so small a blur.
* **Memory**, worked out and not measured: a scrim of the whole frame with Glass's blur holds 4
  targets, 23.9 MB, at 2560×1440, and 5 targets, 49.5 MB, at 3840×2160. A blur of 4 pixels holds 3,
  106.6 MB, at 3840×2160. The numbers of targets are those the runs held. They go with the last
  frame that has a backdrop. The process may take more than that: the smaller copies of ADR 0424 do.

All of these runs began at a 1-minute load average of 4.80 to 5.39. Another checkout's test run was
going on at the same time, all the way through. Not measured: the release profile, a backdrop in a
layer, other GPUs, software adapters, and what happens when a real GPU refuses a target for a blur
(only the planning of it is tested, without a GPU).

### Consequences

* Good, because a theme that asks for blur gets it behind the parts that can be seen through, from
  the windows and the wallpaper that are there in that frame.
* Good, because a scene without a backdrop draws in the same passes and draw calls, and has no
  target. By the rule, its times did not change either.
* Bad, because each frame with a backdrop is drawn off screen first. At 3840×2160, Glass's scrim
  adds 306 µs of GPU and 118 µs of CPU to a frame, and it holds 49.5 MB of targets. A small blur
  costs more: 4 pixels add 828 µs of GPU there and hold 106.6 MB.
* Bad, because a blur is worked out again in each frame that is drawn, even if nothing behind it
  changed.
* Bad, because the start makes two more pipelines. That adds 0.31 ms by the rule's runs, and 1.72 ms
  in the one first run of a new binary.
* Neutral, because what the page blurs (`dialogScrimFilter`) and what the compositor blurs (`blur`)
  are set by two tokens.

### Confirmation

* `tests/backdrop.rs`. A backdrop is held to a Gaussian made on the CPU (in f64, out to 5σ, with the
  frame's edge pixels repeated), which is blended into the frame by how much of each pixel the
  rounded box covers. This is done for ten radii, each in two boxes, over cells that are larger for
  the larger radii. It is also done for three boxes at the frame's edges or past them, one that is
  two pixels high, one at twice the size, one under a clip, and one over another backdrop. A pixel
  outside the box has to be as it was, to the bit. The tests allow 4 of 255, and the worst found is
  in the table above.
  * A window moves behind a backdrop for 40 frames, and each frame is as a new compositor draws it.
    After the first frame no texture is made. While the window is under the box or within 25 pixels
    of it (the blur is 10), the pixels in the box differ from those of the frame before, and the
    whole box is in the damage. In another scene, the window is far from the box, and the box is not
    in the damage.
  * A scene whose backdrop cannot be seen draws as one without any: the same pixels, passes and draw
    calls, and no targets. That is a blur of 0, under 0.25 pixels, below 0 or not a number. Off the
    screen, behind an opaque fill, and under an opaque fill with an opaque or a zero-width stroke,
    there is no backdrop and one pass. With a see-through stroke there is one.
  * Three backdrops hold as many targets as one, and none are left after the last frame with one.
  * In a layer, a frame is held to the group alone, drawn at 1 over nothing, and then blended at its
    opacity over the checkerboard. Five cases: on whole pixels, past the frame's corner, under a
    turned clip and a straight one, and with a layer inside a layer. A group of one filled rectangle
    with a backdrop is no layer, and it is drawn as one without a backdrop.
  * The `backdrop` snapshot has a rectangle's own shadow, stroke and fill over its blur. To the bit,
    it is the frame of two rectangles: one that only blurs, and over it one that has the rest.
* `tests/theme_snapshots.rs`: only the spread's scrim and the map's box take the blur token, each
  only where its fill is see-through, and `dialogScrimFilter` is not read. In the shell, more
  contrast takes the blur away (`hosted_tests.rs`), and a modal's scrim has it
  (`system_stack_tests.rs`). These two were not run on CL-02's code.
* `tests/gpu_time.rs`: a frame with a backdrop has a time.
* Unit tests without a GPU: what the chain adds up to for every tenth of a pixel from 0.3 to 120,
  its area (which the texels its steps read must lie in), what each step reads, and the weights
  (`blur_tests.rs`). Also what is drawn when there are targets for none, some or all of a frame's
  backdrops, and that a layer's takes no target for the frame (`backdrops_tests.rs`). And that a
  clipped one is worked out for what its clip leaves (`draw_list_tests.rs`).
* The new tests of `backdrop.rs` and the theme test fail on CL-02's code, with stand-ins there that
  give no blur and no backdrops. With the asserts on counts taken out of `backdrop.rs` and its
  support file, three of its five tests still fail: two because nothing is blurred, and one because
  of the damage. The other two, about a scene without a backdrop and about a layer, pass, as they
  hold a scene to itself. The theme test fails either way.
* The code was broken on purpose, one thing at a time. With the first set of these tests, 50 of 60
  faults were caught. Of the ten missed:
  * One was a scissor on each pass of a blur that the viewport already sets the bounds of. It was
    taken out of the code.
  * The other nine showed gaps in the tests, which were filled:
    * Two about opaque fills with a stroke: one that hides nothing of what is behind it, and one
      that is drawn but has no width.
    * A blur worked out for all of a box, and not only for what its clips leave of it, and one whose
      area had no room for what its steps up read. Neither changed a pixel in these tests.
    * A layer without the empty pixel around it. The clip in the old test was turned, so the layer's
      edge was empty already.
    * Targets that were never given back, a layer's backdrop that also took the frame's target, the
      passes of a blur missing from the draw calls, and the time of the last pass missing.
  * The 59 faults that are left were then all run again, on the code and the tests as they are here,
    and all 59 are caught. A control that changes only a comment is not, as it should be.

### Accepted (2026-12-23)

Checked against `main` 64c98210: the decision is in the code. `crates/desk-compositor/src/blur.rs`
(`halve.wgsl`, `blur.wgsl`), checked by `tests/backdrop.rs`.

## Pros and Cons of the Options

### No blur

* Good, because it costs nothing.
* Bad, because a theme that asks for blur gets none in the parts the compositor draws.

### Halves and a Gaussian

* Good, because any radius is blurred by that radius, with few reads at each size.
* Good, because the passes get smaller at each half, so from 20 to 120 pixels, the radius hardly
  changes the cost.
* Bad, because under about 6.1 pixels nothing is halved, so a small radius costs the most.
* Bad, because each half and each step up is a pass, and each pass is a render pass of its own.

### A Gaussian at full size

* Good, because it is the Gaussian itself.
* Bad, because its reads grow with the radius, over the whole frame.

### Halves with no Gaussian

* Good, because none of its passes has many reads.
* Bad, because only some radii can be had. Between them it would have to be blended or chosen
  wrongly.

## Every run

Each number is in µs, in the order of the runs.

**Where the halves stop.** Each number is a run's median of 120 frames. All 20 began within five
seconds of each other, at a load average of 5.90.

| `LEAST` | C of each run |
| --- | --- |
| 1 | 885.0 612.4 611.7 611.9 611.9 |
| 1.5 | 605.6 605.4 603.5 603.4 604.9 |
| 2 | 605.3 606.2 604.9 604.3 606.0 |
| 3 | 613.6 613.5 614.8 613.8 613.3 |

**When the pipelines are made.** 20 runs a side, all within two seconds of each other, at a load
average of 4.12 or 4.13.

|  | With the compositor | With the first frame |
| --- | --- | --- |
| `Compositor::new` | 2496 2031 1960 1956 2147 2068 1990 2084 2021 2141 2102 2072 2046 1952 1984 2143 1943 2036 2177 1980 | 1891 1776 1800 1651 1883 1662 1624 1701 1655 1627 1983 1742 1732 1730 1776 1731 1708 1760 1767 1627 |
| First frame, CPU | 1665 1531 1476 1587 1527 1548 1561 1526 1526 1513 1623 1603 1500 1504 1484 1544 1454 1554 1593 1575 | 1957 1931 1845 1833 2112 1788 1761 1870 1787 1789 1944 1847 1851 1878 1873 1853 1855 1950 2128 1801 |
| First frame, until the GPU is done | 13794 13610 13340 13607 13318 13181 12891 13019 13717 13411 13917 13778 13374 13250 14100 13602 12934 13367 16073 13662 | 13826 13780 14088 13866 14405 13520 13269 13520 13409 14572 13600 13264 13296 13829 14388 13504 13646 14049 13910 13666 |

**The cost.** Each number is a run's median of 120 frames, or for the first frame its time. The load
average was 5.12, 5.12, 4.87, 4.87 and 4.80 when runs 1 to 5 of either side began, and 5.39 for the
first run of each binary.

| Case | Side | Runs |
| --- | --- | --- |
| 2560×1440, a plain scrim, GPU | before | 148 139 157 139 139 |
| 2560×1440, a plain scrim, CPU | before | 83 78 90 77 74 |
| 2560×1440, a plain scrim, GPU | after | 139 139 139 167 140 |
| 2560×1440, a plain scrim, CPU | after | 76 79 88 76 77 |
| 2560×1440, the scrim blurs by 4 pixels, GPU | after | 509 508 508 508 510 |
| 2560×1440, the scrim blurs by 4 pixels, CPU | after | 144 132 149 136 114 |
| 2560×1440, the scrim blurs by 20 pixels, GPU | after | 303 303 303 302 302 |
| 2560×1440, the scrim blurs by 20 pixels, CPU | after | 172 173 167 154 183 |
| 2560×1440, the scrim blurs by 40 pixels, GPU | after | 296 296 296 296 296 |
| 2560×1440, the scrim blurs by 40 pixels, CPU | after | 203 203 196 194 213 |
| 2560×1440, the scrim blurs by 120 pixels, GPU | after | 317 317 317 317 317 |
| 2560×1440, the scrim blurs by 120 pixels, CPU | after | 250 254 253 259 284 |
| 2560×1440, a plain scrim, and the part blurs, GPU | after | 226 226 226 227 227 |
| 2560×1440, a plain scrim, and the part blurs, CPU | after | 162 172 172 189 186 |
| 2560×1440, the scrim and the part both blur, GPU | after | 348 349 349 350 349 |
| 2560×1440, the scrim and the part both blur, CPU | after | 244 259 261 279 274 |
| 2560×1440, first frame, `Compositor::new` | before | 1848 1690 2160 2058 1731 |
| 2560×1440, first frame, `Compositor::new` | after | 2193 1947 2553 1974 2554 |
| 2560×1440, first frame, CPU | before | 585 540 709 631 624 |
| 2560×1440, first frame, CPU | after | 1345 1241 1332 1324 1514 |
| 2560×1440, first frame, until the GPU is done | before | 10978 10474 11924 10847 10867 |
| 2560×1440, first frame, until the GPU is done | after | 12408 11945 13143 12168 14007 |
| 3840×2160, a plain scrim, GPU | before | 302 302 302 302 303 |
| 3840×2160, a plain scrim, CPU | before | 78 80 91 77 78 |
| 3840×2160, a plain scrim, GPU | after | 302 302 302 302 302 |
| 3840×2160, a plain scrim, CPU | after | 90 78 86 89 82 |
| 3840×2160, the scrim blurs by 4 pixels, GPU | after | 1129 1130 1134 1129 1130 |
| 3840×2160, the scrim blurs by 4 pixels, CPU | after | 171 134 128 139 140 |
| 3840×2160, the scrim blurs by 20 pixels, GPU | after | 629 630 630 629 629 |
| 3840×2160, the scrim blurs by 20 pixels, CPU | after | 197 177 168 174 172 |
| 3840×2160, the scrim blurs by 40 pixels, GPU | after | 608 609 608 607 607 |
| 3840×2160, the scrim blurs by 40 pixels, CPU | after | 206 187 224 204 203 |
| 3840×2160, the scrim blurs by 120 pixels, GPU | after | 624 623 624 624 624 |
| 3840×2160, the scrim blurs by 120 pixels, CPU | after | 263 249 280 260 298 |
| 3840×2160, a plain scrim, and the part blurs, GPU | after | 456 455 455 455 458 |
| 3840×2160, a plain scrim, and the part blurs, CPU | after | 202 209 220 206 205 |
| 3840×2160, the scrim and the part both blur, GPU | after | 674 675 675 675 674 |
| 3840×2160, the scrim and the part both blur, CPU | after | 325 298 325 310 367 |
| 3840×2160, first frame, `Compositor::new` | before | 1923 2187 2290 1935 1770 |
| 3840×2160, first frame, `Compositor::new` | after | 2224 2075 2258 1984 2614 |
| 3840×2160, first frame, CPU | before | 601 695 698 635 604 |
| 3840×2160, first frame, CPU | after | 1648 1629 1592 1564 1874 |
| 3840×2160, first frame, until the GPU is done | before | 11892 12832 12734 12182 11903 |
| 3840×2160, first frame, until the GPU is done | after | 15339 15065 14988 14265 16268 |

The first run of each binary, told apart:

| Case | Before | After |
| --- | --- | --- |
| 2560×1440, a plain scrim, GPU | 272 | 271 |
| 2560×1440, a plain scrim, CPU | 96 | 86 |
| 2560×1440, the scrim blurs by 4 pixels, GPU | – | 508 |
| 2560×1440, the scrim blurs by 4 pixels, CPU | – | 152 |
| 2560×1440, the scrim blurs by 20 pixels, GPU | – | 303 |
| 2560×1440, the scrim blurs by 20 pixels, CPU | – | 181 |
| 2560×1440, the scrim blurs by 40 pixels, GPU | – | 296 |
| 2560×1440, the scrim blurs by 40 pixels, CPU | – | 211 |
| 2560×1440, the scrim blurs by 120 pixels, GPU | – | 318 |
| 2560×1440, the scrim blurs by 120 pixels, CPU | – | 273 |
| 2560×1440, a plain scrim, and the part blurs, GPU | – | 226 |
| 2560×1440, a plain scrim, and the part blurs, CPU | – | 170 |
| 2560×1440, the scrim and the part both blur, GPU | – | 350 |
| 2560×1440, the scrim and the part both blur, CPU | – | 258 |
| 2560×1440, first frame, `Compositor::new` | 2148 | 2459 |
| 2560×1440, first frame, CPU | 694 | 1440 |
| 2560×1440, first frame, until the GPU is done | 12580 | 13234 |
| 3840×2160, a plain scrim, GPU | 449 | 302 |
| 3840×2160, a plain scrim, CPU | 114 | 79 |
| 3840×2160, the scrim blurs by 4 pixels, GPU | – | 1132 |
| 3840×2160, the scrim blurs by 4 pixels, CPU | – | 137 |
| 3840×2160, the scrim blurs by 20 pixels, GPU | – | 629 |
| 3840×2160, the scrim blurs by 20 pixels, CPU | – | 181 |
| 3840×2160, the scrim blurs by 40 pixels, GPU | – | 610 |
| 3840×2160, the scrim blurs by 40 pixels, CPU | – | 191 |
| 3840×2160, the scrim blurs by 120 pixels, GPU | – | 624 |
| 3840×2160, the scrim blurs by 120 pixels, CPU | – | 243 |
| 3840×2160, a plain scrim, and the part blurs, GPU | – | 455 |
| 3840×2160, a plain scrim, and the part blurs, CPU | – | 218 |
| 3840×2160, the scrim and the part both blur, GPU | – | 674 |
| 3840×2160, the scrim and the part both blur, CPU | – | 350 |
| 3840×2160, first frame, `Compositor::new` | 2160 | 2282 |
| 3840×2160, first frame, CPU | 734 | 1695 |
| 3840×2160, first frame, until the GPU is done | 14420 | 15796 |
