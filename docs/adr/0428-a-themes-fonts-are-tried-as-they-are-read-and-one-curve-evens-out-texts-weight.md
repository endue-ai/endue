---
status: accepted
date: 2026-12-01
decision-makers: Team endue
---

Part of what the compositor draws (#905, #910). Text is still set and kept as ADR 0146 says. This
adds a theme's fonts to it, changes how a glyph's coverage is blended, and leaves more space around
a glyph in the atlas. What a theme says of its fonts is ADR 0057's, and does not change.

# A theme's fonts are tried as they are read, and one curve evens out text's weight

## Context and Problem Statement

A theme can bring fonts (`theme.type.fonts`, ADR 0057), and the pages use them. The compositor's
text, such as window titles, used only the machine's fonts. So under a theme such as Amber, on a
machine without IBM Plex Mono, a title was in another font than the pages.

A glyph is kept as how much of each pixel it covers. That is blended with what is behind it in the
encoded values of the target. So the soft edges of light text on a dark fill come out too dark, and
so do those of dark text on a light fill: light text looks thin and dark text heavy. In the same
string, white on black had as little as 0.48 times the ink of black on white (below).

How should the compositor use a theme's fonts, what can a bad font do to the desk, and how can text
look equally heavy both ways?

Two more things were found on the way, and are part of the decision:

* Some damaged fonts could be read, and then made the crates that draw glyphs panic. That would have
  been on the thread that draws frames.
* Text that is drawn larger or smaller than its own size showed texels at its edges that were not
  its own. After a change of fonts, they could be those of the font before.

## Decision Drivers

* A title is in the font a theme brings, and a character that font lacks is in one of the machine's
* Nothing of a theme's fonts is drawn after it goes, down to the pixel, and the atlas does not grow
* A font is not read on a thread that draws frames or takes input, or under the compositor's lock
* A font that cannot be used leaves its text in the fonts behind it, and the desk goes on
* The decoder has a licence that `deny.toml` allows, and no `unsafe` code of its own
* The same string is about as dark white on black as black on white. One constant does that for
  every size, weight and script, and it is measured by a rule written first
* A pixel that a glyph covers whole has the text's exact colour, and emoji stay as they are

## Considered Options

To read the fonts:

* Use only the machine's fonts, as before
* **Decode the theme's WOFF2 file with `wuff` 0.2.10** (MIT, in Rust). It adds two more crates:
  `brotli-decompressor` (BSD-3-Clause or MIT) and `alloc-no-stdlib` (BSD-3-Clause)
* Decode it with `woff2` 0.3.0, its fork `woff2-patched` 0.4.0, or `allsorts` 0.17.0, which also
  shapes text. All are under Apache-2.0, which is allowed as well. None of them was built
* Have themes bring TrueType files too. That would change what a theme is (`specs/`), which is the
  maintainers', and is outside this work

Against damaged fonts:

* Trust a font that can be read. This was built first, and it panicked (below)
* Catch a panic in each frame, as it is drawn. What the text system holds then has to be made again,
  and the frame has no text. It was not built
* **Try each font as it is read**, by drawing each of its glyphs once

For the weight:

* Leave coverage as it is
* **A curve on the coverage**, by how light the text's colour is
* Blend in linear light. The target would have to be an sRGB one, which would change everything that
  is blended and not just text. It was not built

For the space around a glyph:

* A column and a row of empty texels after each glyph, as before
* Empty the atlas's textures when the fonts change. That would take away what the font before left,
  but not what is wrong without a change of fonts. It was not built
* **An empty texel on all four sides of each glyph**

## Decision Outcome

The theme's fonts are decoded with `wuff`, tried, and put in a set with the machine's, on a thread
of their own. A curve with `TEXT_CURVE` = 0.95 changes the coverage. Each glyph has an empty texel
on all four sides.

### A theme's fonts

* **Reading.** `ThemeFont::read` takes the family, the weights and the style that the manifest gives
  a font, and its WOFF2 file. It says why a font cannot be used. `Fonts::themed` gives a new set:
  the machine's fonts with a theme's, without those of the theme before. `Compositor::set_fonts`
  puts a set in use and gives back the one before, as it can take a moment to go.
* **Which font a text is in.** A generic name (`sans-serif` and so on) is still the desk's. Any
  other family is looked for in the theme first, and then among the machine's. The theme's family is
  the one its manifest gives it, whatever its file says: Amber's file calls itself "IBM Plex Mono
  Var". Case does not matter. Within a family, the weight picks the font as CSS does. Of two for the
  same weight it is the last, as in CSS. Where a font is for a weight it is not drawn in, it is
  drawn in the nearest one it has.
* **What is left out.** All text is upright. A family's italic is used only where the family has no
  upright font, and is drawn as it is. Nothing is made bold or slanted that is not. A font's optical
  size (`opsz`) is not set, so it stays at what its file says (12 in Literata).
* **What a font lacks** falls back as before (ADR 0146). cosmic-text 0.19 looks in its lists for the
  script and for all scripts first, and then in every font there is. So if none on those lists has a
  character, one of a theme's can be used for it in text of another family too.
* **In the shell**, `compositor_window/theme_fonts.rs` takes the fonts from the manifest of the
  theme in force (`Core::apps`, `Core::app_file`) when the window opens and when a new table of
  tokens comes. If the app, its revision and its list of fonts are as before, nothing happens.
  Otherwise, a thread (`desk-fonts`) reads them and makes the new set. It hands that to the event
  loop, which puts it in use unless other fonts have been asked for since. A font that cannot be
  used is told once, and left out. Until the new set is in use, text stays in the fonts it was in.
  The set before is let go outside the compositor's lock.
* **Two sets.** From the first theme that brings fonts on, the machine's own set is kept as well, so
  that it is not looked up on the disk at each change.
* **After a lost GPU** the compositor is made again with the text system it had. So by its code the
  fonts stay. That was not tried.

### A damaged font

* **What happened.** `wuff` alone took 26,000 damaged WOFF2 files without a panic. But damage inside
  a packed file is mostly refused as it is decoded, so those that are left say little about drawing.
  When the decoded tables were damaged instead, 22 of 16,000 fonts were read and then panicked as
  they were drawn (below). In 13 of them, a font's heaviest weight is lighter than its lightest. In
  the other 9, the first point of a glyph with none is read. In the desk that would be on the thread
  that draws frames. By its code, that thread then ends and nothing more is drawn. That was not
  tried, and neither was a release build. By their code, the checks that panic are in one too.
* **What `ThemeFont::read` does.** Reading, decoding and trying a font are inside one
  `catch_unwind`. A panic there refuses the font. Every glyph is drawn once, at 16 pixels, as a
  frame draws it. That is done in each weight that is a hundred and at both ends of the font's
  weights. So a face that can be used has drawn each of its glyphs in those weights.
* **How large a glyph may be.** One damaged font took 269 ms to read, lay out and draw. Why is not
  known. But by their code, the crates that draw a glyph make its whole picture, however large, and
  if there is no memory for it, the process ends. So a font is refused, before it is drawn, if a
  point of a glyph's outline is more than 32 em from its origin or is not a number. One whose file
  has `CBDT` or `sbix` tables is refused as well, as the size of their pictures is not in an
  outline.
* **What this does not cover.** Glyphs are tried at one size, and on whole pixels. Weights between
  the hundreds are not tried. Neither laying out text nor drawing a frame is guarded by itself. The
  machine's own fonts are not tried, so by the code a damaged one could still panic. Whether
  pictures in `EBDT` or `SVG ` tables are ever drawn was not looked at.
* **A caught panic still writes a crash report.** `desk-crash`'s hook runs before it is caught, and
  that crate is outside this work. Whether a report like that shows the user something at the next
  start was not looked at.

### The weight

A glyph's coverage `c` becomes `c + K (2 L - 1) c (1 - c)`. `L` is the luma of the text's colour, as
it is encoded (0.2126 R + 0.7152 G + 0.0722 B), and `K` is `TEXT_CURVE`. Light text gets more than
it covers, and dark text less. Coverage of 0 and of 1 stay as they are, and so does all of a text
whose luma is 0.5. With `K` at most 1, more coverage never gives less. Emoji do not take it.

**This is a strong change, and it can be seen in every text the compositor draws.** Light text gets
heavier and dark text thinner, close to what blending in linear light would give. Text of a middling
luma hardly changes.

### The space around a glyph

Bilinear filtering reads at most one texel past a glyph's box. What a glyph's mask is there is zero,
and so it is now on every side, as the zeros are written with the glyph.

Before, they were only after it. What was before it was whatever the atlas held there, so after a
change of fonts, or once glyphs are let go for others, that could be another glyph's. And at the
atlas's first column and row nothing is before it. There the sampler repeats the edge, so the top or
the left of a glyph was read once more, as if it went on. The second part needs no change of fonts.
It is in every text that is drawn larger or smaller than its own size, as titles are in the spread.

A glyph takes one more column and one more row of the atlas. How much sooner the atlas grows or lets
glyphs go was not measured.

### What was measured

All of this ran on the reference machine (Apple M4 Max, macOS 26.5), headless, in the dev profile,
which is optimized here. No software adapter or other GPU was measured. That is left to #61. Three
rules were each written before what they judge was run: the one for the curve, the one for the last
runs of damaged fonts, and the one for the space around a glyph. The last came after the control had
shown that six snapshots change with the space. The second was changed once, as it says below.

#### The weight

The text is "Settings — Files" and a Korean title, in the fonts of `tests/fonts`, flat and on whole
pixels. The sizes are 12 and 14 and the weights 400 and 500, all of which the desk's text has, at
scales of 1 and 2. A pixel's ink is worked out in linear light: `lin(v)` for white on black, and `1
- lin(v)` for black on white. A text's darkness is the mean over the pixels that any glyph covers. W
is that of white on black, B that of black on white, and D is `(W - B) / ((W + B) / 2)`.

`K` is where the mean of the 8 cases' D is 0. It was found by halving between 0 and 1 until both
ends round to the same 0.01. They ended at 0.9453125 and 0.953125, so it is 0.95.

| Size | Weight | Scale | W before | B before | D before | W after | B after | D after |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 12 | 400 | 1 | 0.302 | 0.627 | -0.701 | 0.461 | 0.461 | +0.0004 |
| 12 | 400 | 2 | 0.506 | 0.761 | -0.401 | 0.633 | 0.633 | -0.0003 |
| 12 | 500 | 1 | 0.355 | 0.682 | -0.631 | 0.518 | 0.518 | +0.0004 |
| 12 | 500 | 2 | 0.554 | 0.765 | -0.321 | 0.656 | 0.656 | +0.0005 |
| 14 | 400 | 1 | 0.333 | 0.650 | -0.645 | 0.487 | 0.487 | +0.0004 |
| 14 | 400 | 2 | 0.545 | 0.772 | -0.344 | 0.657 | 0.657 | -0.0003 |
| 14 | 500 | 1 | 0.393 | 0.694 | -0.554 | 0.534 | 0.534 | +0.0002 |
| 14 | 500 | 2 | 0.596 | 0.810 | -0.304 | 0.699 | 0.698 | +0.0004 |

The largest |D| goes from 0.7015 to 0.0005. `tests/text_weight.rs` allows the value halfway between
them, 0.35, which holds the direction of the curve and about half its strength. The same pixels are
covered at every `K`. At `K` = 0 the numbers are those of the code without the curve.

A second test there holds the formula and the constant. It takes a glyph's coverage from text whose
luma is 0.4987, which the curve changes by less than a fifth of a step. Then it works out every
pixel of text in seven colours: white, black, grey, red, green, blue and purple, each on black or on
white. The most any channel is off is 0.50 of 255, which is rounding (1 allowed). Its letters are
set apart. With the text above they were up to 5.19 off, in two pixels that two letters share. There
each letter has the curve, and one after the other is not the curve of both together. A third test
draws the same emoji in white and in black text. They may differ by 2 at most.

As a control, the curve was put in with `K` = 0, and every snapshot was compared. Each differed by 0
but `perspective_over_a_texture_wallpaper` (2) and `map_and_asleep` (1). Both also differed by that
much before the curve. The 1 came with CL-04 (ADR 0427). The 2 was there before CL-02.

#### The space around a glyph

Each snapshot was drawn at `K` = 0.95 with four kinds of space: texels to the left and above, and
texels to the right and below. They are compared with the fourth, 4 and 4. That is more than
bilinear filtering can reach, so a glyph there has only its own mask around it. The table has the
worst difference of 255 and, in brackets, how many pixels differ by more than 8. The other 10
snapshots are the same in all four.

| Snapshot | 0 and 1 (before) | 1 and 0 | 1 and 1 (now) |
| --- | ---: | ---: | ---: |
| `desk_fifteen` | 72 (125) | 1 (0) | 1 (0) |
| `overlapping` | 43 (29) | 0 (0) | 0 (0) |
| `spread_19_3s` | 30 (22) | 0 (0) | 0 (0) |
| `spread_3_0s` | 53 (18) | 0 (0) | 0 (0) |
| `spread_8_8s` | 2 (0) | 0 (0) | 0 (0) |
| `window_fading` | 13 (2) | 0 (0) | 0 (0) |

* One texel on every side is enough. It is at most 1 from "4 and 4", the rounding of coordinates, as
  a glyph then lies elsewhere in the atlas.
* Before, there were as many empty texels as with "1 and 0", only on the other side. "1 and 0" is as
  good as "1 and 1" here. So what was wrong in an atlas that nothing had been let go from comes from
  its first column and row.
* "1 and 0" does not do for a change of fonts. Then what is to the right of a glyph and below it can
  be what was there before, and the test of that fails.

After a change of fonts, a compositor that kept its atlas was compared with a new one, in 36 cases:
two themes' fonts in both orders, three sizes, and six combinations of scale and shift. Before, 24
of them differed, all but the 12 at a scale of 1, by up to 202 of 255 and in up to 824 pixels. Now
none does. At scale 1 there was nothing to see, so a test of this needs another scale. Amber's and
Paper's fonts are used, and `nothing_of_the_font_before_shows_at_the_edges_of_text` uses three
scales.

Text whose scale changes was also drawn with a kept compositor and a new one, with no change of
fonts: 40 frames of a glide between 1 and about half. Before, all 40 differed, by up to 77 and in up
to 303 pixels. Now 10 do, by up to 2 and in up to 20 pixels. That is the size of rounding, but what
makes it was not looked for.

#### What changed in the snapshots

Nine snapshots were rewritten, and `theme_fonts.png` is new. The table has the worst difference of
255 from the one before and, in brackets, how many pixels differ by more than 8. The second column
is the curve and the space together. The third is the space alone, with `K` = 0.

| Snapshot | Both, at its worst pixel (pixels past 8) | The space alone, with the curve off |
| --- | ---: | ---: |
| `chrome_amber` | 28 (1622) | 0 (0) |
| `chrome_endue_dark` | 46 (2211) | 0 (0) |
| `desk_fifteen` | 46 (5678) | 71 (106) |
| `map_and_asleep` | 46 (727) | 1 (0) |
| `overlapping` | 53 (1515) | 40 (28) |
| `spread_19_3s` | 47 (661) | 35 (19) |
| `spread_3_0s` | 46 (645) | 45 (15) |
| `spread_8_8s` | 47 (493) | 2 (0) |
| `window_fading` | 23 (85) | 15 (2) |

With the old space and `K` = 0, only the 1 in `map_and_asleep` is left. It is CL-04's. The pictures
were written again by name, and each is the same to the bit as the one that was checked against "4
and 4" above. The other six that were there did not change.

#### Reading a font

Each font of Amber and Paper was read 7 times, one after another, in a test. That is on the thread
that reads them, and not on one that draws frames. Both fonts of a theme are read, also its italic,
which is not used. With trying only the lightest and the heaviest weight, an earlier form took 7.5
to 15.2 ms. How long a whole change of theme takes was not measured.

| Font | WOFF2, bytes | Decoded, bytes | Each read, in ms, from the shortest |
| --- | ---: | ---: | --- |
| `ibm-plex-mono` | 83,488 | 206,188 | 34.9, 35.0, 35.2, 35.4, 37.2, 40.1, 57.8 |
| `ibm-plex-mono-italic` | 96,788 | 229,308 | 36.6, 36.7, 36.7, 36.7, 37.0, 37.0, 37.2 |
| `literata` | 396,224 | 956,052 | 60.3, 60.6, 60.9, 61.4, 61.5, 63.0, 65.0 |
| `literata-italic` | 396,760 | 903,648 | 59.9, 59.9, 60.0, 60.1, 60.1, 60.9, 61.2 |

#### Damaged fonts

Every copy is of Amber's or Paper's upright font.

*Packed.* `wuff` alone decoded 26,000 damaged WOFF2 files, and nothing panicked. In turn, a file was
cut short, had 1 to 4 random bytes in its first 200, had 1 to 16 anywhere, or had 1 to 3 bytes of
its first 60 set to 255. Of 20,000 copies of Amber's, 1,789 were decoded, and the slowest copy took
1.0 ms. Of 6,000 of Paper's, 505 were, and the slowest took 4.0 ms. Then 3,000 of each had 1 to 8
random bytes, in turn in their first 200 and after them. They were read without being tried, laid
out and drawn. Only 88 of Amber's and 104 of Paper's got that far, and nothing panicked.

*Untried.* The decoded tables of 8,000 copies of each font were damaged, each table as often as the
others, in 1 to 8 bytes. Each byte is set to 255, to 0 or to a random value. About half are taken
from the table's first 64, where counts and offsets are. A copy that could be read was laid out and
drawn in four sizes and weights. The runs below damage fonts in the same way.

| Font | Refused | Drawn | Panicked as they were drawn |
| --- | ---: | ---: | --- |
| Amber | 181 | 7,806 | 13: 11 damaged in `fvar`, 2 in `loca` |
| Paper | 173 | 7,818 | 9: 2 in `fvar`, 4 in `glyf`, 3 in `loca` |

By their counts, the 13 panics with damage in `fvar` come from `f32::clamp`, which panics if its
lower bound is above its upper one. The other 9 come from `read-fonts` 0.41.0
(`tables/glyf.rs:244`), which reads the first of no points. Where each is called from was looked up
for Paper only. Both go through the call that makes a glyph's picture.

*Tried in the lightest and the heaviest weight, with no limit on size.* This run was stopped after
8,000 copies of Amber's. 201 were refused and 7,799 drawn. 20 panics were caught as a font was read,
and none came as one was drawn. The slowest copy took 269 ms to read, lay out and draw, which led to
the limit on size and to trying every hundred. Those changes were made, and the rule's note on them
was written, before the runs below. Only the time of day in that note was corrected, just after they
had started.

*As it is now.* A makes the same copies as the untried run, as it has the same seed and code for the
damage, and draws them in the same sizes and weights. B has another seed. Its sizes (9, 12, 14 and
40), its weights (100, 333, 612 and 700) and its scale (1.37) are not all ones a font was tried in.
The rule: if a font that was read panics as it is drawn, drawing has to be guarded too.

| Run | Copies | No face | A glyph is too large | Panic caught | Drawn | Panicked as they were drawn |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| A, Amber | 8,000 | 181 | 34 | 20 | 7,765 | 0 |
| A, Paper | 8,000 | 173 | 25 | 38 | 7,764 | 0 |
| B, Amber | 20,000 | 426 | 103 | 53 | 19,418 | 0 |
| B, Paper | 20,000 | 393 | 61 | 117 | 19,429 | 0 |

So none of the 54,376 fonts that were drawn panicked, and drawing has no guard of its own.

*The 22 of the untried run.* Its logs do not say which copies they were. So A was made again, and
each copy that is refused for a panic or for a glyph that is too large was read once more without
being tried, and drawn. The numbers were those of the untried run: 181 and 173 refused, 7,806 and
7,818 drawn, and 13 and 9 that panicked, with the same tables damaged. All 22 are among the 58 that
are refused now for a panic. The other 36 of those were drawn, and so were the 59 whose glyph is too
large. So this text can be drawn in them without a panic. Which of their glyphs or weights fail when
they are tried was not looked for.

**This is no proof.** The damage is random and only in these two fonts. Fonts made to cause trouble
were not tried, such as ones whose glyphs are made of each other many times over, or whose text
grows as it is laid out. The four runs used a build from before the space around a glyph was changed
and before two small changes to the code that reads a font, which were meant to change nothing.

The slowest copy took 654, 467, 975 and 500 ms to read, lay out and draw, in the order of the table.
Of those that were drawn, the slowest took 361, 42, 42 and 123 ms for that alone, with making a
compositor. Builds and other tests ran at the same time, so these times say little. When A was made
again, nothing else of this work ran beside it, but what else the machine did was not recorded. Of
those that were drawn, the slowest then took 41 ms for each font. That was also with the space
around a glyph as it is now. Why a copy is slow was not looked into.

#### The decoder

* In the features used here, `wuff` has no `unsafe` code, and `brotli-decompressor` and
  `alloc-no-stdlib` are built with `forbid(unsafe_code)`. `bytes`, which `wuff` uses too, does have
  some, and was already in the tree. These are the features cargo lists for the shell. `wuff` has a
  few `expect` and `unwrap` calls. It decodes no more than 128 MiB, and no more than 100 times the
  size of the file.
* `cargo deny check` passes for licences, bans and sources. It fails for one advisory, which is not
  new: RUSTSEC-2026-0620 in `curve25519-dalek` 5.0.0, which comes in through `russh`. `main`'s
  `Cargo.lock` has the same version. The check was not run on `main`.

### Consequences

* Good, because a title is in the font of its theme, on any machine, and the pages and the
  compositor use the same one.
* Good, because light text on dark and dark text on light are about as heavy.
* Good, because in the cases tried, a frame of text no longer depends on what was drawn before it,
  to within 2 steps, and scaled text shows no texels at its edges that are not its own.
* Bad, because a damaged font may still end drawing, in the ways under "What this does not cover".
  This guards against broken files. It was not tried with files made to do harm.
* Bad, because a damaged font that can be used may be slow to draw, and that is not limited.
* Bad, because reading a font takes about 35 to 65 ms on its thread. The slowest damaged one took
  about a second to read and draw, while other work ran. Text stays in the fonts it was in until
  then.
* Bad, because from the first theme that brings fonts, the machine's fonts are kept twice: in use,
  and as the set a theme's are added to. How much that takes was not measured. Nothing that the
  compose gate (`just perf-compositor`) runs sets a theme's fonts, so it cannot see any of this but
  the curve and the space in the atlas.
* Bad, because how the desk's text looks changes. Light text is heavier, which shows most in text
  drawn smaller than its own size, as titles are in the spread.
* Neutral, because there are new dependencies, and their licences are allowed.

### Confirmation

* `tests/theme_fonts.rs`, with Amber's and Paper's own fonts:
  * A title is set in the font a theme brings. The machine lacks its family, the set has one more
    face for each font, and Amber's letters are equally wide in four weights, one of them heavier
    than it has. The `theme_fonts` snapshot has both fonts in two weights.
  * Four characters that Amber's font lacks are missing without other fonts, and are drawn with
    them.
  * Through Amber, Paper, Amber again and no theme, the number of faces, the glyphs the atlas holds
    and, to the bit, the frame are those of a new compositor. The atlas is no larger than after the
    first theme or than a new compositor's, and after the third it is as large as after the first.
    This is at a scale of 1.
  * At three other scales and off whole pixels, text in one font after the other is, to the bit,
    that of a new compositor.
* `tests/text_weight.rs` has the three tests above.
* `src/text/fonts/theme_tests.rs` has seven. With faces made up for it: which face and weight a text
  takes, also where weights are to both sides of a range, where two fonts are for one weight, and
  where a font is not for a weight or not drawn in it. An italic is used only where its family has
  nothing else. With real fonts: a family the machine has too is the theme's. What is no WOFF2 font
  is refused. So are a font whose heaviest weight is lighter than its lightest, one whose first
  glyph has a point it should not have, also where its only weight is 450, one that is too large (in
  all its weights, or only in its heavier ones), and one with `CBDT` or `sbix` pictures. Which
  weights are tried, and how far each kind of part of a glyph may reach, are tested by themselves.
* In the shell, `theme_fonts_tests.rs`: the fonts of Amber and Paper come and go as the theme
  changes, and come back. They are asked for once, and again if the app's revision changes. An empty
  list, or a theme that is not there, brings none. A file that is missing, cut short, empty or no
  font leaves its text in the machine's fonts, and a font after one that cannot be read is still
  read. Weights and styles are read from the manifest. The thread, the swap in the window, a late
  result from an older theme and a lost GPU were not tested on a window.
* With what came before put back behind the new API (a theme's fonts are not found, coverage has no
  curve, and the space in the atlas is only after a glyph), four of the seven tests in
  `theme_fonts.rs` and `text_weight.rs` fail: the title, what shows at the edges after a change of
  fonts, the weight, and the curve. The other three pass, so they do not tell the two apart: emoji
  as they are, what a font lacks, and the switch through themes and back. The emoji test holds what
  was so before. The other two build only with this change, as they use its API.
* The compositor's code was broken on purpose, one thing at a time. The faults ran against its unit
  tests and `tests/{theme_fonts,text_weight,text,theme_snapshots,desk_snapshot,overlapping}.rs`.
  * In the first run, 47 of 56 were caught. Of the nine missed, seven showed gaps in the tests,
    which were filled:
    * A theme's font that was found only after the machine's of the same name.
    * A weight's nearest one that was looked for only at the lightest end of each font, and a text
      that kept a weight its font is not for.
    * A font that was tried only in its lightest weight.
    * The curve missing from dark text, and its luma from equal parts of each channel, or from green
      alone.
  * Of the other two, one is that glyphs are not drawn when a font is tried. The damaged fonts in
    the tests panic, or are found to be too large, as their outlines are read, and that comes first.
    Whether some other damage panics only as a glyph is drawn is not known, so both are done.
  * The other is an emoji that takes the curve by its own colour. The curve by the text's colour was
    added as a fault of its own. The test of emoji catches that one, and not this one. As the curve
    leaves what is covered whole as it is, only an emoji's soft edges would differ. To see that, an
    emoji would have to be compared with its own picture, and no test does that.
  * Then all 57 were run on the code and the tests as they are here: 55 are caught, and these two
    are missed. A control that changes only a comment is missed, as it should be.
* In the shell, 16 faults in `theme_fonts.rs` ran against its two tests. Reading the tests had shown
  three gaps, which were filled first. All 16 are caught, and a control is missed.

### Accepted (2026-12-23)

Checked against `main` 64c98210: the decision is in the code.
`desktop/desk/shell/src/compositor_window/theme_fonts.rs`, checked by
`crates/desk-compositor/tests/text_weight.rs` and `theme_fonts.rs`.

## Pros and Cons of the Options

### Decode the theme's WOFF2 with `wuff`

* Good, because themes do not change.
* Good, because it has no `unsafe` code of its own, and adds two crates that have none here.
* Bad, because it is at 0.2, so its API can change.

### Other decoders

* Good, because their licences are allowed too.
* Bad, because `woff2-patched` says that it is a fork of `woff2` with some fixes, so `woff2` would
  have to be checked for those first. `allsorts` shapes text as well, which cosmic-text does here.

### Trust a font that can be read

* Good, because a font then only has to be decoded, which took 1.1 to 4.1 ms, once a font.
* Bad, because a few of the damaged ones panicked as they were drawn.

### Catch a panic in each frame

* Good, because it would also cover what trying a font does not, such as sizes that were not tried.
* Bad, because the text system would have to be made again after one, and whatever panicked would
  panic again in the next frame unless it is left out.

### Try each font as it is read

* Good, because what can be drawn is known before a frame is.
* Bad, because it costs 35 to 65 ms a font, and says nothing about sizes and weights that were not
  tried.

### A curve on the coverage

* Good, because only text changes, with one constant, in one short function of the shader.
* Bad, because it is right only on average. It knows the text's colour and not what is behind it.
  `K` comes from white and black. How even text of other colours looks on other fills was not
  measured. Where two glyphs share a pixel, each has the curve.

### Blend in linear light

* Good, because edges of everything would be right, and not only those of text.
* Bad, because it would change everything that is blended.

### An empty texel on all sides

* Good, because nothing else has to know when the fonts change.
* Bad, because each glyph takes one more column and row.

### Empty the atlas's textures when the fonts change

* Good, because it costs nothing in between.
* Bad, because it leaves what is wrong without a change of fonts, at the atlas's first column and
  row.

## Every run

The search for `K`:

| K | Mean of the 8 cases' D | Largest \|D\| |
| ---: | ---: | ---: |
| 0 | -0.48766 | 0.70145 |
| 1 | +0.03090 | 0.04382 |
| 0.5 | -0.25545 | 0.36729 |
| 0.75 | -0.11885 | 0.17035 |
| 0.875 | -0.04600 | 0.06668 |
| 0.9375 | -0.00816 | 0.01204 |
| 0.96875 | +0.01136 | 0.01583 |
| 0.953125 | +0.00185 | 0.00286 |
| 0.9453125 | -0.00350 | 0.00527 |
| **0.95** | +0.00021 | 0.00053 |

Every other run that is counted is above, and there is one set of each. The run of damaged fonts
that was stopped is above too, but the rule does not count it. The first tries of the two tests for
what is left in the atlas are not counted at all, as their counts were cut off as they were printed.
Nor are the runs of the tests while this was being written. Both runs of the compositor's faults,
and the one of the shell's, are under Confirmation.
