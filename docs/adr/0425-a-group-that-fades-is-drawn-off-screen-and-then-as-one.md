---
status: accepted
date: 2026-11-30
decision-makers: Team endue
---

Part of what the compositor draws (#905, #907). Keeps the whole pixels of ADR 0209, the one read a
fragment of ADR 0419 and the copies drawn before the frame (ADR 0424). Its bounds are not
`Scene::screen_bounds`, for the reason in ADR 0420.

# A group that fades is drawn off screen and then as one

## Context and Problem Statement

A group's opacity was multiplied into each of its items. Where two of them overlap, each was blended
by itself, so the one behind showed through the one in front: a window's frame through its page, and
its shadow through its frame. In the shell, only the spread's windows are in a group that fades, as
the filter hides or shows them.

How should a group fade as one picture, and which groups need that?

## Decision Drivers

* At every pixel, the frame with a group at opacity `o` is the frame without it mixed with the frame
  that has it at 1, by `o`
* A scene in which nothing fades draws in the passes and draw calls it did
* Text and texel-for-texel surfaces are as sharp in a group that fades as in one that does not
* A long fade makes no texture a frame

## Considered Options

* Each item at the group's opacity, as before
* **On the frame's pixels:** the group is drawn at full opacity into a target that stands for a box of
  the frame's whole pixels. That box is composited texel for texel at the group's opacity
* In the group's own space: the group is drawn flat into a target of its own, which is then placed by
  the group's transform. Its picture would be drawn at some scale and then filtered, so its text and
  its surfaces would change as a fade begins. This was not built

Only the second was built, so there was nothing to choose between by a measurement.

## Decision Outcome

On the frame's pixels.

* **When a group is a layer.** Its opacity is under 1 - 1/512 and it draws more than one item. An item
  is a draw, whichever group in it draws it, so a rectangle with a shadow is two. A layer inside the
  group is one. From 1 - 1/512 up, less than half of an 8-bit step would show through, so a group
  that settles at almost 1 makes no layer.
* **Every other group** is drawn as before: its opacity is multiplied into its items. So is a layer
  for which there is no target, because the GPU refused one, or of which nothing is on the screen.
* **How a layer is drawn.** It is drawn into a target of its own, cleared to transparent, with the
  same items, transforms and clips as in the frame. Only the viewport and the scissors are moved, by
  whole pixels. What reads its texture by the pixel it is on (a surface on whole pixels, or a layer
  in a layer) is told of the move. So nothing in a layer is filtered that is not filtered in the
  frame.
* **How it is composited.** As one quad over its box, with `surface_exact`, the pipeline for
  texel-for-texel surfaces. There is no new pipeline or shader. The target's format is the frame's.
* **Its box** is the union of what its items are drawn on. For each item, that is its geometry with
  the room its shadow and soft edge take, through its own matrix, cut to its scissor and to the frame,
  and rounded out to whole pixels. If a corner is behind the eye, it is the whole frame. This is not
  `Scene::screen_bounds`, which lacks that room at some scales and tilts (ADR 0420) and stays as it
  is.
* **Clips above the group** are applied to its items inside the layer, and not to the composited box.
  A clip's soft edge is then the same at every opacity.
* **Order.** The smaller copies come first, then the layers, inner ones before the ones they are in,
  and then the frame, all in one encoder. The measured GPU time runs from the first pass to the last.
* **Targets** are kept from one frame to the next and shared by all scenes, which are drawn one after
  another. A target's sides are multiples of 128, up to the device's limit. A layer takes the smallest
  free one it fits in, if that has at most twice the area a new one would have. Otherwise it gets a
  new one. A target goes when the last frame of no scene used it, as the smaller copies do (ADR 0424).
  Once the GPU has refused one, no other is asked for in that frame.
* **What is new in the API:** `FrameStats::layers` and `FrameStats::passes`, and
  `Compositor::layer_targets`, which says how many targets are held and how many were ever made.

### What was measured

All of this ran on the reference machine (Apple M4 Max, macOS 26.5), headless, in the dev profile,
which is optimized here. No software adapter or other GPU was measured. That is left to #61.

#### The picture

The tests (`tests/layers.rs`) need no reference picture. They hold each frame to the first decision
driver, at every pixel and in each channel. The tests allow 3 of 255, as each thing blended into a
layer, the layer itself and the three frames are rounded to 8 bits. The group has a frame with a
shadow and an outline, a line across it, a texel-for-texel page and a title. The worst differences:

| Case | Worst difference, of 255 |
| --- | --- |
| On whole pixels, at 0.6 | 0.80 |
| Off them, past the frame's edge, at 0.35 | 0.75 |
| Turned, with a clip of its own, at 0.5 | 1.00 |
| Turned, under a clip above it, at 0.5 | 1.00 |
| With a group in it whose clip hides all it has, at 0.5 | 1.00 |
| Tilted twice, through a lens, at 0.5 | 1.50 |
| Four layers, one in another to a depth of three, and a rectangle over them, at 0.7 | 1.70 |
| Seven stretched, turned or near places, two of them near or partly behind the eye, each with and without a lens, at 0.5 | 1.00 in each |

Each frame is drawn by a compositor of its own, whose targets have nothing in them.

**Two opaque rectangles that overlap**, red on red or red on green, at 0.5: every pixel inside has one
colour, and every pixel outside is the background.

**`window_fading.png`** is new: a titled window in one of the spread's poses, at half its opacity, over
two bands.

**`overlapping.png` was drawn again.** Its six groups are at 0.85, so the old picture differs by design:
1013 of its pixels were past the tolerance of 8 (204 may be), by up to 24. The new one was checked
against the old code (e653ed68b) and not only against the code that drew it. A frame is linear in each
group's opacity. So the old code drew the 64 frames in which each of the six groups is at 0 or at 1,
where it has nothing to blend by a group's opacity, and they were mixed by their weights. The new
picture is at most 2.41 from that mix, and the old one up to 23.95, with 7101 pixels more than 3 away.
Every other snapshot's worst difference is 0, except `perspective_over_a_texture_wallpaper`, at 2,
which is also what e653ed68b gives.

#### The targets

Three fades of a thousand frames were drawn, each with a frame of another scene in between. One stayed
where it was, one moved by parts of a pixel, and one grew and shrank between 0.05 and 1.25. Each held
one target in every frame and none after the fade. The tests allow 1, 2 and 12 targets in all. Every
frame in which a target was made, and every 333rd, was equal to that of a new compositor. So nothing
of an earlier frame was left in a target, and a new one was drawn into.

That comparison has no title. At a scale that changes, some of a title's pixels depend on the frames
before. The same happens with no layer at all: e653ed68b, with the group at 1, gave 2 to 28 such
pixels in five of the 13 frames checked of the fade that grows and shrinks. Why is not known. It is
left as it is here.

#### The cost

A frame of 3840x2160 with eight windows of 900x1000, four by two. Each is a group with a frame with a
shadow, a title bar, an opaque noise texture of 900x940 texel for texel, and a line across the two.
"Before" is e653ed68b. Where they fade, a group's opacity changes a little at every frame, between
0.3 and 0.7. "Eight layers" fades every window, "one layer of eight windows" fades one, "one layer
with all eight" is one group at such an opacity with all of them in it, and "no layer" has them all at
1. Each of these is 10 frames, and then 120 that are timed, one at a time and waited for. The first
frame is that of a new compositor, with eight windows fading. A number is the median of five runs'
medians, with the lowest and highest of the five, in µs. Before and after took turns. The rule was
written before any of this ran, and it decides nothing: what makes a layer follows from the first
decision driver, and the threshold of 1 - 1/512 from 8 bits.

| Case | Before | After |
| --- | --- | --- |
| First frame, CPU | 677 (602 to 738) | 1643 (1556 to 1733) |
| First frame, until the GPU is done | 13196 (12531 to 13938) | 15525 (15020 to 16047) |
| Eight layers, GPU | 322 (322 to 322) | 423 (419 to 424) |
| Eight layers, CPU | 100 (96 to 109) | 214 (211 to 249) |
| One layer of eight windows, GPU | 322 (322 to 322) | 317 (316 to 318) |
| One layer of eight windows, CPU | 97 (94 to 104) | 114 (113 to 127) |
| One layer with all eight, GPU | 322 (321 to 322) | 430 (429 to 430) |
| One layer with all eight, CPU | 97 (96 to 99) | 112 (110 to 126) |
| No layer, GPU | 322 (321 to 322) | 321 (321 to 322) |
| No layer, CPU | 97 (95 to 101) | 98 (96 to 102) |

So eight fading windows take 0.10 ms more on the GPU and 0.11 ms more on the CPU. One layer with all
eight takes 0.11 ms and 0.02 ms more. With no layer, both times are the same. One fading window took
0.005 ms less on the GPU than before, and 0.02 ms more on the CPU. Why it took less is not known. The
first frame takes 0.97 ms more on the CPU and 2.3 ms more until the GPU is done. It makes the eight
targets, each of 1024 × 1152 texels (4.7 MB). Together they are 38 MB, which is held while the windows
fade. "One layer with all eight" needs one target of 3840 × 2176 (33 MB). The sizes are worked out from
the rule for targets, not read from the GPU. The process may take more than that: the smaller copies
of ADR 0424 do.

Each binary was also run once before the five, as a first run may be slower (it was in CL-01). There,
the first frame took 969 µs (before) and 2616 µs (after) on the CPU, and 15790 µs and 19540 µs until
the GPU was done. The other numbers are in the table below.

Not measured: the release profile, other GPUs and software adapters, and what happens when the GPU
refuses a target (only the draw list's side of that is tested, without a GPU).

### Consequences

* Good, because a group fades as one picture, whatever is in it, with nothing filtered.
* Good, because a scene without a fading group draws in the same passes and draw calls.
* Good, because there is no new pipeline or shader, so the start makes none.
* Bad, because each layer costs a pass and a target of its size, for as long as it fades.
  Eight of them cost 0.10 ms on the GPU, 0.11 ms on the CPU, and 38 MB.
* Bad, because a group of one item becomes a layer when it gets a second one. If the two do not
  overlap, the layer is not needed, but overlap is not looked for.
* Neutral, because a target is kept while any scene's last frame used it, and an idle desk draws no
  frame. A scene that stops in the middle of a fade keeps its targets until its next frame.

### Confirmation

* `tests/layers.rs`: the colour where two rectangles overlap, 13 cases of what makes a layer, the
  three long fades, the rule above for clips, tilts, a lens, nested layers and seven places where a
  layer's edges are hard to find, with and without a lens, and the snapshot.
* All six of these tests fail on e653ed68b's code, with stand-ins there for the new numbers that say
  there are no layers. Four still fail when the count of layers is not looked at, by their pixels
  alone: 54.80 and 27.50 of 255 off in the first case of each of the two tests of the rule, one
  colour where two are drawn, and 13955 pixels of the snapshot. The other two are about counts.
* `draw_list_tests.rs`: what is drawn when there are targets for both of two nested layers, for one,
  and for none. Also how large a target a layer asks for, and that one item asks for none. This needs
  no GPU. Two unit tests in `targets.rs` cover which target is used and how large a new one is.
* `tests/gpu_time.rs`: a frame with layers has a time. It would have none if no pass began the time.
* The code was broken on purpose in 36 ways, one at a time, and these tests and the unit tests caught
  34 of them. In the first run 29 were caught. Five of the seven missed ones showed gaps in the tests,
  which were filled, and then they were caught. They were: the outer layer drawn before the inner one,
  targets let go before they are drawn into, a single item that did not fade, scissors not cut to a
  layer, and a layer's box that was its items' scissors alone. The two still missed are:
  * A layer's quad without its extra pixel. In these tests its picture is the same, so they cannot
    tell the two apart.
  * The last pass also writing the time at which the frame begins, so that the passes before it are
    not counted. Only a comparison of times would catch this, and that would be a test that fails by
    chance.
* `tests/hit_test.rs` and `tests/hit_properties.rs` are unchanged and pass.

### Accepted (2026-12-23)

Checked against `main` 64c98210: the decision is in the code. `crates/desk-compositor/tests/layers.rs`
checks that a fading group is drawn off screen and then as one.

## Pros and Cons of the Options

### Each item at the group's opacity

* Good, because it has no target and no extra pass.
* Bad, because what is behind shows through what is in front.

### On the frame's pixels

* Good, because what is in a layer is drawn on the pixels it is drawn on without one.
* Good, because the composite reads one texel a pixel and filters nothing.
* Bad, because the layer is drawn again in every frame, even if only its opacity changed.

### In the group's own space

* Good, because the same picture could serve several frames of a fade.
* Bad, because it is drawn at some scale and then filtered, so its text and its surfaces change as a
  fade begins and ends.
* Bad, because a tilt would be applied to a flat picture. What a group holds may be tilted by itself,
  which that cannot show.

## Every run

Each number is a run's median (the first frame's is its time), in µs, in the order of the runs. The
two sides took turns. The 1-minute load average when each run started was 3.90 for the first runs and
for runs 1 and 2 of each side, and 3.67 for the others.

| Case | Before | After |
| --- | --- | --- |
| First frame, CPU | 677.4 738.5 647.0 602.0 681.1 | 1733.2 1555.8 1643.3 1610.8 1725.4 |
| First frame, until the GPU is done | 13196.0 13937.5 12531.3 13060.1 13698.0 | 15596.8 15525.2 15255.2 15019.8 16046.6 |
| Eight layers, GPU | 321.5 321.5 321.8 321.6 321.7 | 424.3 419.4 424.0 419.8 423.0 |
| Eight layers, CPU | 100.2 108.7 96.8 96.3 99.8 | 248.8 214.2 211.3 213.5 217.0 |
| One layer of eight windows, GPU | 321.5 321.6 321.5 321.5 321.6 | 316.5 317.2 317.5 316.8 316.2 |
| One layer of eight windows, CPU | 93.8 104.2 97.2 97.1 98.2 | 124.0 113.8 112.7 114.1 127.0 |
| One layer with all eight, GPU | 321.6 321.5 321.5 321.4 321.5 | 429.1 429.7 430.2 429.8 429.1 |
| One layer with all eight, CPU | 95.5 98.8 97.1 97.3 96.9 | 125.5 113.5 112.4 109.5 111.8 |
| No layer, GPU | 321.6 321.4 321.8 321.4 321.6 | 321.3 321.5 321.4 321.4 321.1 |
| No layer, CPU | 95.0 100.8 96.2 98.8 97.2 | 99.7 96.9 98.0 96.3 102.0 |

The first run of each binary, told apart:

| Case | Before | After |
| --- | --- | --- |
| First frame, CPU | 969.0 | 2616.2 |
| First frame, until the GPU is done | 15790.0 | 19540.1 |
| Eight layers, GPU | 635.0 | 808.9 |
| Eight layers, CPU | 158.8 | 260.2 |
| One layer of eight windows, GPU | 321.8 | 316.3 |
| One layer of eight windows, CPU | 115.0 | 111.1 |
| One layer with all eight, GPU | 321.4 | 429.3 |
| One layer with all eight, CPU | 98.2 | 109.0 |
| No layer, GPU | 321.7 | 321.6 |
| No layer, CPU | 100.3 | 95.5 |
