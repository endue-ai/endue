---
status: accepted
date: 2026-12-01
decision-makers: Team endue
---

Part of what the compositor draws (#905, #909). It changes one thing in ADR 0151, whose desk had the
theme's `background` as its wallpaper whatever its `backdrop` was. Every other backdrop is still not
drawn.

# A rectangle's shadow lies only around it, and its fill is one colour or two

## Context and Problem Statement

A rectangle had one radius for all four corners, and one colour. A surface could already have square
corners. A gradient was drawn only as the wallpaper, from top to bottom, and nothing but tests made
one. A rectangle's shadow was drawn whole, with the rectangle over it. So a see-through fill or
stroke showed the shadow under it, which CSS never draws.

It could be seen, too. A card over a pane (an app that has no frame, does not answer or sleeps) is a
square rectangle, and it covered the window's round bottom corners. Before this change, that was
rendered for all three, headless, with this crate's frames and cards and a plain box in place of a
surface. The shell's own rounding is held by its unit test.

How should a rectangle draw its corners, its fill and its shadow, and what does it cost?

## Decision Drivers

* Inside a rectangle there is what is behind it, its fill and its stroke, and nothing of its shadow
* Outside it, the shadow is as it was
* Its edge is right too, where a pixel is partly covered, at any scale and with any stroke
* A gradient is the one CSS draws for the same angle in the same box
* A rectangle of one colour with a shadow is at most two draws, as before, and its block is as large
* What is drawn is used by the desk, and not only by a test

## Considered Options

For the shadow:

* As before: it is drawn whole, under the rectangle
* **Cut out in its own fragment.** It is multiplied by how much of each pixel the rectangle leaves
  open, and corrected at the edge for what the rectangle then draws over it
* Multiplied by how much is left open, and not corrected at the edge. This is simpler. It was built
  only as one of the faults below, and the tests catch it
* A mask: the rectangle's shape is drawn first, into a stencil. That needs an attachment of its own
  in each pass, and has no soft edge. It was not built

For the gradient:

* A fill of its own for the wallpaper, and another for rectangles
* **One fill for both:** a colour, or two along an angle
* A list of colours, each with a place. No theme that comes with the desk has a backdrop of two
  colours. Two of them have one of more (Fjord three, Glass four). That would not fit the item's
  block, so it would take a texture or a block of its own. It was not built

## Decision Outcome

The shadow is cut out in its own fragment, and there is one fill for both.

* **The node.** `RectNode::fill` is a `Fill`: `Solid(Color)` or `Linear(Gradient)`. A `Gradient` is
  `from`, `to` and `angle`, which is CSS's, in degrees: 0 is up and 90 is to the right. The two
  colours are mixed premultiplied, as in CSS. An angle that is no number, or a box of no size, gives
  the colour halfway between them. `RectNode::corners` are the corners that take the radius, the
  same type as a surface's, and all four unless it is said. The shadow and the backdrop (ADR 0426)
  have the same square corners.
* **The shadow.** Its fragment is also given its rectangle's box, corners, radius, stroke's width
  and alphas, and works out how much of the pixel the rectangle covers (`coverage`) and how opaque
  what it draws there is (`alpha`: of the fill at that point of its gradient, mixed with the stroke
  by how much of the pixel is stroke). It is multiplied by `(1 - coverage) / (1 - coverage *
  alpha)`. What is drawn over it lets `1 - coverage * alpha` of it through, so `1 - coverage` is
  left: as much as lies outside the rectangle. Inside, that is nothing. Outside, it is 1. Where what
  covers it is opaque, it is 1 at the edge too, so the edge is as it was.
* **The block** stays 256 bytes. A shape's second colour takes the place of the texture's corners
  (`uv`), which only a surface had. The square corners and the gradient's two numbers take the rest
  of `mode`. A shadow puts its rectangle's box in `uv`. It has no stroke of its own, so the radius
  and the three alphas go there, and the stroke's width goes where a shape's is. A rectangle with a
  shadow is still at most two draws. One of one colour has it as both its colours. Its gradient is
  worked out like any other, and gives that colour back to the bit.
* **The wallpaper** is `Wallpaper::Gradient(Gradient)`, the same shape over the whole frame. Its own
  mode in the shader is gone. `ChromeTheme::wallpaper` is now a `Wallpaper`.
* **The theme.** `backdrop` is read where it is one `linear-gradient()` of two colours, with an
  angle in degrees or none (180). Both colours are laid over `background`. Where that gives one
  colour, as a theme's plain colour does (it is written as one colour twice), the wallpaper is that
  colour. A backdrop of any other form (an image, more colours, a place in it, `to right`) leaves
  the `background`, as before. **So the desk changes under a theme that has such a backdrop.** None
  that comes with the desk does. `desk.wallpaper.scene` is still not read.
* **The cards.** `inside_corners` (the shell) rounds a rectangle too, if it has no radius of its own
  and reaches a corner of the window, as it rounds a surface there. The frame and a card's buttons
  have their own radius and keep it.

What else now looks different, each shown before and after in the pull request:

* A see-through rectangle with a shadow: `overlapping.png` and `backdrop.png` were rewritten. Every
  pixel that changed is inside such a rectangle or at most one pixel outside it, and is lighter or
  the same in every channel.
* The rim around a window that Eris is at is a little fainter, as its halo no longer lies under it.
* The pill that follows a drag (filled at 0.92) is a little lighter.

### What was measured

All of this ran on the reference machine (Apple M4 Max, macOS 26.5), headless, in the dev profile,
which is optimized here. No software adapter or other GPU was measured. That is left to #61.

#### The picture

`tests/shapes.rs` holds a rectangle to its picture worked out on the CPU, in f64: what is inside it
and what is outside it, mixed by how much of each pixel it covers. The shadow is only in what is
outside. These are the worst differences, of 255, at any pixel and in any channel. The tests allow
2.

| Card | Worst difference |
| --- | --- |
| Half filled | 1.11 |
| Almost opaque | 0.99 |
| Opaque | 0.99 |
| No fill | 0.99 |
| No fill in a see-through stroke | 0.99 |
| A see-through stroke round an opaque fill | 1.14 |
| An opaque stroke round a see-through fill | 0.99 |
| A stroke of less than a pixel | 1.00 |
| A stroke of no width | 1.11 |
| A stroke that cannot be seen | 1.11 |
| Two colours | 1.15 |
| Two colours, and its shadow far to the right | 1.29 |
| Off whole pixels | 1.12 |
| No blur | 0.92 |
| Smaller than its card | 1.31 |
| Square at the top | 1.11 |
| Two corners across | 0.99 |
| Square all round | 0.98 |
| Twice as large | 1.04 |

To the bit, what is inside each of these is the card without its shadow, and what is outside is the
shadow of an opaque card.

| Gradient | Worst difference |
| --- | --- |
| At 11 angles, in a box of 150×80 | 0.77 |
| At 11 angles, in a box of 40×140.3 | 0.97 |
| Seen through, at 0.8 of its size | 0.97 |
| Seen through, at 1 of its size | 0.92 |
| Seen through, at 1.5 of its size | 0.93 |
| 1.5 pixels wide, off whole pixels | 0.62 |

**Snapshots.** `panel.png` is new. `overlapping.png` and `backdrop.png` were drawn again: 10,424
pixels of the first changed, by at most 37 of 255 in a channel, and 15,703 of the second, by at most
83. None of them is more than one pixel outside a rectangle that has a shadow and can be seen
through, and none is darker in any channel. On these, the worst difference of every other snapshot
is 0, but for two:

* `perspective_over_a_texture_wallpaper`, at 2, as it was before (ADR 0425).
* `map_and_asleep`, at 1. Blue goes from 38 to 39 in 24 pixels of one row, at the top edge of a
  window. The window's border covers three quarters of that row, so blue there works out to 25 + 18
  × 0.75 = 38.5, and either is as near. Most likely the shader's new form rounds it the other way,
  but that was not looked into.

**The rim and the pill.** A scene with a window that is lit and two pills that are drawn as the
drag's is, rendered before and after: 22,542 of its pixels changed, by at most 31 of 255.

#### The cost

The frame is 3840×2160 with eight windows of 900×1000 on it, four across and two down. Each window
is a rectangle with a radius of 24 and a stroke of 2, and has an opaque texture of 900×940 laid
texel for texel over it. Each case is a compositor of its own: 10 frames, then 120 timed ones, drawn
again in full each time. Each number is the median over five runs of a run's median, with the lowest
and the highest of the five in brackets, in µs. The runs of the sides were taken in turn, and a run
only began when the 1-minute load average was at most 6. Two sides differ where their five medians
do not overlap. The rule for all this was written before any of the code was built.

**The first set.** Before is CL-03's code, and after is this change's.

| Case | GPU, before | GPU, after | CPU, before | CPU, after |
| --- | --- | --- | --- | --- |
| No shadow (`plain`) | 197 (197 to 198) | 202 (201 to 202) | 74 (72 to 74) | 73 (71 to 76) |
| Shadows, opaque fills (`shadows`) | 316 (316 to 316) | 349 (349 to 349) | 81 (79 to 84) | 80 (78 to 82) |
| Shadows, fills at 0.8 (`clear`) | 316 (316 to 316) | 349 (349 to 349) | 81 (78 to 88) | 80 (77 to 82) |
| `shadows`, over a wallpaper of two colours (`wallpaper`) | 416 (416 to 417) | 457 (457 to 458) | 83 (82 to 91) | 80 (79 to 81) |
| `shadows`, each window of two colours (`filled`) | – | 349 (349 to 349) | – | 81 (79 to 81) |

Each case's passes and draws are the same on both sides. CPU time did not rise in any case, and in
`wallpaper` it fell from 83 to 80 µs. Between windows of two colours and windows of one, neither
time differs. The start, in the same five runs of the same binary, each a process of its own, does
not differ:

|  | Before | After |
| --- | --- | --- |
| `Compositor::new` | 2008 (1969 to 2333) | 2159 (2063 to 2286) |
| First frame, CPU | 594 (555 to 641) | 602 (560 to 651) |
| First frame, until the GPU is done | 9974 (9377 to 10172) | 9928 (9887 to 10132) |

**GPU time rose in every case that has a before.** With shadows it rose from 316 to 349 µs, 33 µs or
about 10 %, and without any from 197 to 202. From reading the shader, two causes seemed likely:
every pixel inside a shadow's rectangle is worked out in full, though none of the shadow is there,
and a fill of one colour works out its gradient too. A second set tried two changes to the shader.
**E** works out how much is outside the rectangle first, and ends the fragment where that is
nothing. **G** works out a gradient only where the two colours differ. **EG** has both. The rule was
written before any of them was built: one is kept only if it lowers the GPU time of the case it is
for and raises no case's GPU or CPU time. That is `shadows` for E and `plain` for G. There was to be
no third set.

**The second set.** GPU time. Before and after are the same two binaries as in the first set.

| Case | Before | After | E | G | EG |
| --- | --- | --- | --- | --- | --- |
| No shadow (`plain`) | 197 (197 to 198) | 201 (201 to 201) | 202 (202 to 203) | 205 (204 to 205) | 205 (205 to 206) |
| Shadows, opaque fills (`shadows`) | 316 (316 to 316) | 349 (348 to 349) | 328 (328 to 328) | 352 (352 to 352) | 331 (331 to 331) |
| Shadows, fills at 0.8 (`clear`) | 316 (316 to 316) | 349 (348 to 349) | 328 (328 to 328) | 352 (352 to 352) | 331 (331 to 331) |
| `shadows`, over a wallpaper of two colours (`wallpaper`) | 417 (416 to 417) | 458 (457 to 458) | 437 (437 to 438) | 464 (464 to 464) | 444 (444 to 444) |
| `shadows`, each window of two colours (`filled`) | – | 349 (348 to 349) | 328 (328 to 328) | 352 (352 to 352) | 331 (331 to 331) |

* E lowers `shadows` from 349 to 328 µs but raises `plain` from 201 to 202, so it is not kept.
* G raises every case, `plain` from 201 to 205 µs, so it is not kept, and why `plain` rose in the
  first set is not known.
* EG raises `plain` too, from 201 to 205 µs.
* In none of the three does CPU time differ from the change's, in any case. Passes and draws are the
  same.
* E takes back 21 of the 33 µs that `shadows` rose by. Where the rest comes from is not known.
* So the code stays as it is (A), and what it costs is the second set's:

| Case | GPU, before | GPU, after | CPU, before | CPU, after |
| --- | --- | --- | --- | --- |
| No shadow (`plain`) | 197 (197 to 198) | 201 (201 to 201) | 77 (74 to 79) | 76 (73 to 88) |
| Shadows, opaque fills (`shadows`) | 316 (316 to 316) | 349 (348 to 349) | 82 (80 to 83) | 83 (80 to 89) |
| Shadows, fills at 0.8 (`clear`) | 316 (316 to 316) | 349 (348 to 349) | 82 (79 to 87) | 83 (79 to 88) |
| `shadows`, over a wallpaper of two colours (`wallpaper`) | 417 (416 to 417) | 458 (457 to 458) | 84 (82 to 131) | 83 (82 to 86) |
| `shadows`, each window of two colours (`filled`) | – | 349 (348 to 349) | – | 81 (80 to 84) |

E saves more with shadows than it costs without them, so a maintainer may still want it. All 263 of
the crate's tests pass on E. Its snapshots are as far off as the change's, and so is each worst
difference from a picture worked out on the CPU. The tests were not run on G and EG.

### Consequences

* Good, because a see-through part shows what is behind it, and not its own shadow.
* Good, because a card no longer covers the round corners of its window.
* Good, because a theme's backdrop of two colours is the desk's wallpaper.
* Bad, because each shadow's fragment does more. In a 3840×2160 frame with eight windows that have
  shadows, the GPU takes 33 µs more (316 to 349, about 10 %). Without a shadow it takes 4 µs more
  (197 to 201), and why is not known. CPU time, passes and draws do not rise. E would take 21 µs of
  the shadows' cost back, for 1 µs more without a shadow.
* Bad, because the desk changes, with no setting, under a theme that has such a backdrop.
* Bad, because the shadow of a square corner has a crease, which can be seen in `panel.png`. The
  likely cause is that a shadow's blur is worked out from the distance to the edge of its box.
  Inside the box, that distance changes direction along the line from the corner, and where the
  shadow is offset, some of this shows outside the rectangle. This was reasoned, not tested. A blur
  of the shape itself, as in CSS, would not have it. A shadow that reaches past a box of radius 0 in
  all four corners still has round ones, as before.
* Neutral, because a backdrop of three colours or more, or an image, is still not drawn.

### Confirmation

* `tests/shapes.rs`. A card with a shadow is held to its picture on the CPU (above) in 19 cases:
  fills that are opaque, see-through, nearly opaque and not there. Strokes that are see-through,
  opaque, thinner than a pixel, of no width and not seen. A gradient, also with its shadow far to
  the right. A shadow with no blur, and one smaller than its card. Corners that are square at the
  top, at two that lie across from each other, and all round. And a card off whole pixels, and one
  at twice its size.
  * A gradient is held to the one CSS describes, at 11 angles in each of two boxes, with a stroke.
    Some angles are below 0 or past a full turn. It is also held at three scales where it can be
    seen through, and in a box 1.5 pixels wide that is off whole pixels, where its ends are seen.
  * To the bit, a wallpaper is a rectangle of the same gradient over the whole frame. A gradient at
    an angle that is no number is the colour halfway, to one step.
  * A rectangle with a shadow is at most two draws in one pass. One whose colours are all clear is
    not drawn, and one with a single clear colour is.
  * The `panel` snapshot has a panel with two square corners that comes out of the frame's edge, and
    a see-through tab that is square where it meets what is below it.
* `tests/backdrop.rs`: a backdrop in a box with two square corners is held to the same CPU Gaussian
  as the others. Two opaque colours hide a backdrop, and one see-through colour does not.
* `tests/theme_snapshots.rs`: a theme's backdrop of two colours is the wallpaper, and one of any
  other form leaves the `background`. Which forms are read is also a unit test (`theme/css.rs`).
* In the shell, `draw_pixels.rs`: a card is rounded where it reaches the window's corners, and the
  frame, and a rectangle with a radius of its own, keep theirs.
* With CL-03's behaviour put back behind the new API (the shadow drawn whole, only the first colour
  used, all four corners round, and the theme's backdrop not read), four of the five tests of
  `shapes.rs` fail, and so does the new theme test. The fifth, on the number of draws, passes, as it
  holds a rule that was kept already.
* The code was broken on purpose, one thing at a time. The compositor's faults ran against its unit
  tests and `tests/{shapes,backdrop,layers,overlapping,snapshots,theme_snapshots}.rs`, and the
  shell's against its 168 `compositor_window::` tests.
  * In the compositor, the first run had 51 faults. Two did not apply, as the text to change was in
    its file twice. Of the other 49, 46 were caught. The three that were missed showed gaps in the
    tests, which were filled:
    * A gradient that went on past its end colours. Now there is the box 1.5 pixels wide.
    * A shadow whose edge used the gradient of its own box, and not of its rectangle's. Now there is
      the one with its shadow far to the right.
    * A backdrop of four colours that was read as its first and last. Now `css.rs` has one.
  * The two were made to apply, and one more was added: a list of more than two colours with an
    angle, read as its ends. All 52 were then run on the code and the tests as they are here, and
    all are caught. A control that changes only a comment is not, as it should be.
  * In the shell, 4 of 5 faults in `draw_pixels.rs` were caught at first. The one that was missed
    rounded what has a radius of its own too. It had the same radius as the frame, so nothing
    changed. Now there is one whose radius is 5. Run again, all 5 are caught, and a control is not.

### Accepted (2026-12-23)

Checked against `main` 64c98210: the decision is in the code. `crates/desk-compositor/tests/shapes.rs`
and `theme_snapshots.rs` check the shadow and the fill of one colour or two.

## Pros and Cons of the Options

### The shadow drawn whole

* Good, because its fragment does less.
* Bad, because a see-through fill or stroke shows it.

### Cut out in its own fragment

* Good, because it takes no pass, no attachment and no draw more.
* Good, because its edge is right with any stroke or gradient.
* Bad, because each shadow's fragment works out a second box. Ending it early where that box hides
  all of it was built and measured, and was not kept (E, above).
* Bad, because the shadow has to be told what its rectangle draws.

### Cut out, with no correction at the edge

* Good, because it needs none of the alphas.
* Bad, because by its arithmetic, an opaque rectangle, such as a window, would get a lighter line
  along its edge than before. No picture of that was made.

### A mask

* Good, because it works for any shape.
* Bad, because its edges are hard, and each pass would need one more attachment.

### A fill for the wallpaper and another for rectangles

* Good, because nothing changes for the wallpaper.
* Bad, because the same thing is drawn by two paths, which could draw it differently.

### A list of colours

* Good, because it could draw the backdrops of Fjord and Glass.
* Bad, because it does not fit the item's block.

## Every run

Each number is in µs, in the order of the runs, and is a run's median of 120 frames. A first frame
is that frame's own time.

**The first set.** Runs 1 to 5 began at a load average of 5.43, 5.43, 5.43, 5.43, 5.24 on the side
before and 5.43, 5.43, 5.43, 5.43, 5.24 on the side after. The first runs of the binaries, which are
told apart below, began at 5.90 and 5.90.

| Case | Side | Runs |
| --- | --- | --- |
| No shadow, GPU | before | 198 197 197 197 198 |
| No shadow, GPU | after | 202 202 201 202 202 |
| No shadow, CPU | before | 74 74 73 72 74 |
| No shadow, CPU | after | 71 75 73 71 76 |
| Shadows, opaque fills, GPU | before | 316 316 316 316 316 |
| Shadows, opaque fills, GPU | after | 349 349 349 349 349 |
| Shadows, opaque fills, CPU | before | 81 81 84 79 79 |
| Shadows, opaque fills, CPU | after | 80 81 79 78 82 |
| Shadows, fills at 0.8, GPU | before | 316 316 316 316 316 |
| Shadows, fills at 0.8, GPU | after | 349 349 349 349 349 |
| Shadows, fills at 0.8, CPU | before | 88 78 87 81 79 |
| Shadows, fills at 0.8, CPU | after | 82 80 77 80 82 |
| `shadows`, over a wallpaper of two colours, GPU | before | 417 416 416 416 417 |
| `shadows`, over a wallpaper of two colours, GPU | after | 457 458 458 457 457 |
| `shadows`, over a wallpaper of two colours, CPU | before | 83 82 84 91 82 |
| `shadows`, over a wallpaper of two colours, CPU | after | 81 81 80 80 79 |
| Filled, GPU | after | 349 349 349 349 349 |
| Filled, CPU | after | 81 81 79 79 81 |
| `Compositor::new` | before | 1972 2333 2103 2008 1969 |
| `Compositor::new` | after | 2201 2159 2286 2121 2063 |
| first frame, CPU | before | 597 555 582 641 594 |
| first frame, CPU | after | 601 651 610 602 560 |
| first frame, until the GPU is done | before | 9434 10142 9974 10172 9377 |
| first frame, until the GPU is done | after | 10001 9887 9928 9892 10132 |

The first run of each binary, told apart. The cause of the high GPU times in some of these is not
known.

| Case | Before | After |
| --- | --- | --- |
| plain, GPU | 390 | 398 |
| plain, CPU | 94 | 86 |
| shadows, GPU | 382 | 420 |
| shadows, CPU | 90 | 94 |
| clear, GPU | 316 | 349 |
| clear, CPU | 80 | 80 |
| wallpaper, GPU | 416 | 458 |
| wallpaper, CPU | 81 | 81 |
| filled, GPU | – | 349 |
| filled, CPU | – | 82 |
| first frame, new | 2026 | 2060 |
| first frame, cpu | 611 | 587 |
| first frame, until | 9690 | 9960 |

**The second set.** before: 4.83, 4.52, 4.52, 4.40, 4.40; after: 4.83, 4.52, 4.52, 4.40, 4.37; E:
4.83, 4.52, 4.40, 4.40, 4.37; G: 4.52, 4.52, 4.40, 4.40, 4.37; EG: 4.52, 4.52, 4.40, 4.40, 4.37.
Those are the load averages at which each side's runs 1 to 5 began. The first runs of the binaries
began at 4.56, 4.56, 4.83, 4.83, 4.83, in the same order.

| Case | Side | Runs |
| --- | --- | --- |
| No shadow, GPU | before | 197 197 197 198 198 |
| No shadow, GPU | after | 201 201 201 201 201 |
| No shadow, GPU | E | 202 202 203 202 203 |
| No shadow, GPU | G | 205 205 204 205 204 |
| No shadow, GPU | EG | 205 206 205 205 205 |
| No shadow, CPU | before | 77 74 77 79 74 |
| No shadow, CPU | after | 74 73 77 88 76 |
| No shadow, CPU | E | 78 75 80 75 77 |
| No shadow, CPU | G | 78 74 80 76 80 |
| No shadow, CPU | EG | 80 75 74 73 75 |
| Shadows, opaque fills, GPU | before | 316 316 316 316 316 |
| Shadows, opaque fills, GPU | after | 348 349 349 349 349 |
| Shadows, opaque fills, GPU | E | 328 328 328 328 328 |
| Shadows, opaque fills, GPU | G | 352 352 352 352 352 |
| Shadows, opaque fills, GPU | EG | 331 331 331 331 331 |
| Shadows, opaque fills, CPU | before | 82 82 82 83 80 |
| Shadows, opaque fills, CPU | after | 80 83 84 89 80 |
| Shadows, opaque fills, CPU | E | 84 78 82 83 82 |
| Shadows, opaque fills, CPU | G | 83 100 87 82 91 |
| Shadows, opaque fills, CPU | EG | 82 82 82 81 82 |
| Shadows, fills at 0.8, GPU | before | 316 316 316 316 316 |
| Shadows, fills at 0.8, GPU | after | 348 349 349 349 349 |
| Shadows, fills at 0.8, GPU | E | 328 328 328 328 328 |
| Shadows, fills at 0.8, GPU | G | 352 352 352 352 352 |
| Shadows, fills at 0.8, GPU | EG | 331 331 331 331 331 |
| Shadows, fills at 0.8, CPU | before | 82 80 87 84 79 |
| Shadows, fills at 0.8, CPU | after | 79 83 82 83 88 |
| Shadows, fills at 0.8, CPU | E | 94 81 85 79 82 |
| Shadows, fills at 0.8, CPU | G | 83 102 90 82 94 |
| Shadows, fills at 0.8, CPU | EG | 83 83 83 82 83 |
| `shadows`, over a wallpaper of two colours, GPU | before | 417 417 417 417 416 |
| `shadows`, over a wallpaper of two colours, GPU | after | 457 458 457 458 458 |
| `shadows`, over a wallpaper of two colours, GPU | E | 437 437 437 438 437 |
| `shadows`, over a wallpaper of two colours, GPU | G | 464 464 464 464 464 |
| `shadows`, over a wallpaper of two colours, GPU | EG | 444 444 444 444 444 |
| `shadows`, over a wallpaper of two colours, CPU | before | 84 82 84 131 84 |
| `shadows`, over a wallpaper of two colours, CPU | after | 82 83 84 86 83 |
| `shadows`, over a wallpaper of two colours, CPU | E | 93 81 86 84 103 |
| `shadows`, over a wallpaper of two colours, CPU | G | 83 89 84 83 93 |
| `shadows`, over a wallpaper of two colours, CPU | EG | 83 81 86 82 84 |
| Filled, GPU | after | 348 349 349 349 349 |
| Filled, GPU | E | 328 328 328 328 328 |
| Filled, GPU | G | 352 352 352 352 352 |
| Filled, GPU | EG | 331 331 331 331 331 |
| Filled, CPU | after | 80 82 80 84 81 |
| Filled, CPU | E | 85 82 132 82 91 |
| Filled, CPU | G | 78 83 84 83 87 |
| Filled, CPU | EG | 78 83 84 81 77 |
| `Compositor::new` | before | 2061 2255 2118 2292 2026 |
| `Compositor::new` | after | 2086 2047 2147 2125 2111 |
| `Compositor::new` | E | 2474 2222 2262 2118 2266 |
| `Compositor::new` | G | 2065 2140 2192 2135 2192 |
| `Compositor::new` | EG | 2044 2546 2089 2145 2006 |
| first frame, CPU | before | 648 655 606 697 586 |
| first frame, CPU | after | 585 573 627 588 617 |
| first frame, CPU | E | 652 621 630 582 657 |
| first frame, CPU | G | 614 616 659 596 597 |
| first frame, CPU | EG | 564 630 589 584 608 |
| first frame, until the GPU is done | before | 9835 10646 9741 10660 9730 |
| first frame, until the GPU is done | after | 9440 9498 11098 9818 9918 |
| first frame, until the GPU is done | E | 10730 9657 10076 10493 10976 |
| first frame, until the GPU is done | G | 10144 9812 9840 9896 10439 |
| first frame, until the GPU is done | EG | 9651 9951 9598 10171 9784 |

The first run of each binary, told apart:

| Case | Before | After | E | G | EG |
| --- | --- | --- | --- | --- | --- |
| plain, GPU | 387 | 202 | 396 | 404 | 403 |
| plain, CPU | 99 | 74 | 86 | 85 | 88 |
| shadows, GPU | 623 | 349 | 488 | 470 | 652 |
| shadows, CPU | 96 | 82 | 97 | 95 | 98 |
| clear, GPU | 381 | 349 | 328 | 352 | 653 |
| clear, CPU | 94 | 87 | 81 | 84 | 99 |
| wallpaper, GPU | 417 | 458 | 437 | 464 | 475 |
| wallpaper, CPU | 83 | 86 | 84 | 84 | 87 |
| filled, GPU | – | 349 | 328 | 352 | 331 |
| filled, CPU | – | 82 | 82 | 80 | 78 |
| first frame, new | 1968 | 2056 | 2273 | 2029 | 2058 |
| first frame, cpu | 593 | 588 | 621 | 589 | 554 |
| first frame, until | 9794 | 9894 | 9793 | 10023 | 9889 |
