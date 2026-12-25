---
status: accepted
date: 2026-11-30
decision-makers: Team endue
---

Part of the compositor's cost (#900, #902). Measured with the larger desks of #901. Keeps the whole
pixels of ADR 0209.

# A surface's fragment reads its texture once, and items stay one draw each

## Context and Problem Statement

The compositor draws each item of a frame by itself: its block of 256 bytes is a uniform buffer bound
at a dynamic offset, and the call draws six vertices. A desk of 50 windows and 400 chrome nodes takes
500 draws. A surface's fragment also reads its texture twice, filtered and texel for texel, and picks
one of the two (ADR 0209).

The issue (#902) asks for two things: that items next to each other which need the same pipeline and
the same texture are one draw, and that a surface's fragment reads its texture once. Each is kept
only if the numbers of #901 move. Which of them makes a frame cheaper?

## Decision Drivers

* A frame's whole cost, the CPU's and the GPU's: fewer draws are a means
* No frame looks different
* Today's desk of 15 windows is no slower

## Considered Options

* The items in a storage buffer, read by every fragment through the instance's index, in batches
* The items in a storage buffer, read by the vertex stage alone, which hands the fragments what they
  need as flat varyings, in batches
* The items as they are, and two pipelines for surfaces, one filtered and one texel for texel, each
  reading its texture once

The first two have the two pipelines for surfaces too. Items in a vertex buffer with one step an
instance were not tried: they too would reach the fragments as flat varyings, as in the second.

## Decision Outcome

The third. A surface is drawn by `fs_surface` or by `fs_surface_exact`, chosen per item when the draw
list is built, and what they do with the texel is one function. The batches are left out, and their
tests with them, so **the draw calls stay as they were**: of #902's two outcomes, only the second is
reached.

### What was measured

On the reference machine (an M4 Max, macOS 26.5), with the compose bench of #901: the desk of 50
windows at 3840x2160 drawn three ways, and today's 15 windows at 2560x1440. Before is #901's commit.
In each set, before and after ran ten times each, in the order before, after, after, before, five
times over. Each run started at a load average of at most 6 (they were 3.0 to 5.7). The number of
runs, and the rule below, were written down before each set's first run. No run is left out.

The rule: a difference counts where the medians of the ten runs are at least 2 % apart and an exact
two-sided Mann-Whitney test gives p < 0.01. A change is kept where the frame is better in at least
one of the three large cases and worse in none of the four. The batches had to lower the draw calls
as well.

Medians of the ten runs, in ms, before → after:

| Set | Frame: large | Frame: at rest | Frame: covered | Frame: 15 windows | GPU: large | Compose CPU: large | Draw calls: large |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 2.782 → 3.229 (+16.1 %) | 2.782 → 3.233 (+16.2 %) | 2.871 → 3.348 (+16.6 %) | 0.325 → 0.339 (+4.3 %) | 2.236 → 2.758 (+23.3 %) | 0.229 → 0.166 (-27.7 %) | 500 → 200 |
| 2 | 2.780 → 3.602 (+29.5 %) | 2.786 → 3.621 (+30.0 %) | 2.872 → 3.739 (+30.2 %) | 0.327 → 0.354 (+8.4 %) | 2.236 → 3.113 (+39.2 %) | 0.227 → 0.163 (-28.2 %) | 500 → 200 |
| 3 | 2.785 → 2.675 (-4.0 %) | 2.786 → 2.673 (-4.1 %) | 2.878 → 2.753 (-4.3 %) | 0.325 → 0.323 (-0.6 %) | 2.236 → 2.125 (-5.0 %) | 0.229 → 0.227 (-0.6 %) | 500 → 500 |
| 4 | 2.781 → 2.670 (-4.0 %) | 2.786 → 2.679 (-3.8 %) | 2.874 → 2.747 (-4.4 %) | 0.326 → 0.326 (+0.0 %) | 2.235 → 2.124 (-4.9 %) | 0.227 → 0.228 (+0.2 %) | 500 → 500 |

* **Set 1** was the first option, as planned. The compose CPU fell by a quarter or more on the large
  desk, and the GPU's time rose by 23 %. The frame was worse in all four cases.
* **Sets 2 and 3** were to show which part cost the GPU. They were planned after set 1, and their rule
  was written before they ran. Set 2 is the second option. The thought was that reading the storage
  buffer in every fragment was the cost. It was not that alone: without those reads, the GPU's time
  rose by 39 %. Set 3 is the third option. Its frame was better by 4 % in the three large cases, and
  no different with 15 windows. By the rule, the single read was taken and the batches were left out.
* **Set 4** measured the code that is kept, and was the one to decide. The frame was better by 3.8 to
  4.4 % in the three large cases, and the GPU's time by about 5 %. With 15 windows the frame was no
  different, and the GPU's time fell from 0.109 to 0.105 ms.

**Why both kinds of batches made the GPU slower is not known.** Both moved an item's numbers out of
the uniform block, which the fragments read in the code that is kept, but nothing here shows that
this is the cause. Only this GPU was measured. A software adapter cannot be measured on this machine;
that is left to #61.

**The compositor's start to its first frame** was not part of the rule. In set 4 it was 2.6 % longer
(28.9 → 29.6 ms, p = 0.0089), which is past the rule's line. In set 3, which draws the same way, it
was 1.4 % longer (p = 0.089), and in sets 1 and 2, which also make a fourth pipeline, it was +0.9 %
and -0.7 % (p = 0.44 and 0.97). Making a fourth pipeline may cost up to about 0.75 ms. These sets
neither show it nor rule it out. The start's own gate fails past 34.1 ms.

### Consequences

* Good, because a frame of the large desk takes about 4 % less, whether its windows move, rest or are
  covered
* Good, because the filtered read and the read texel for texel are each in a function of their own
* Bad, because the draw calls, and the CPU time they take, stay as they were: 500 and about 0.23 ms on
  the large desk, where the batches took 200 and about 0.17 ms
* Bad, because there is one more pipeline to make at the start

### Confirmation

* `src/pipelines_tests.rs`: each fragment entry point that draws a surface reads its texture once,
  counted in the shaders' text, through the functions it calls. It failed before the change.
* `tests/overlapping.rs`: overlapping translucent shapes, surfaces of both kinds and text look as
  they did before the change, whose code drew the snapshot. No other snapshot is changed.

### Accepted (2026-12-23)

Checked against `main` 64c98210: the decision is in the code.
`crates/desk-compositor/tests/overlapping.rs` and `src/pipelines_tests.rs` check that a fragment reads
its texture once and an item stays one draw.

## Pros and Cons of the Options

### The items in a storage buffer, read by every fragment, in batches

* Good, because the large desk took 200 draws, and the compose CPU 25 to 29 % less in its three cases
* Bad, because the frame was 16 to 17 % slower on the large desk, and 4 % slower with 15 windows

### The items in a storage buffer, read by the vertex stage alone, in batches

* Good, because the large desk took 200 draws, and the compose CPU 26 to 30 % less in its three cases
* Bad, because the frame was 30 % slower on the large desk, and 8 % slower with 15 windows

### The items as they are, and two pipelines for surfaces

* Good, because the frame was about 4 % faster on the large desk, and no slower with 15 windows
* Neutral, because the draw calls stay as they were

## Every run

Each run's median frame in each case, and the compositor's start to its first frame, in ms, in the
order the runs of each side were made.

### Set 1: the storage buffer read by every fragment

| Case | Before, runs 1 to 10 | After, runs 1 to 10 |
| --- | --- | --- |
| large | 2.794 2.776 2.784 2.788 2.783 2.779 2.776 2.781 2.783 2.781 | 3.230 3.234 3.223 3.261 3.229 3.229 3.228 3.240 3.224 3.245 |
| at rest | 2.780 2.776 2.777 2.772 2.783 2.800 2.789 2.806 2.839 2.776 | 3.274 3.232 3.227 3.238 3.237 3.245 3.234 3.226 3.231 3.230 |
| covered | 2.865 2.866 2.867 2.910 2.872 2.869 2.865 2.883 2.945 2.874 | 3.342 3.345 3.353 3.351 3.343 3.375 3.401 3.339 3.343 3.351 |
| 15 windows | 0.390 0.321 0.329 0.320 0.331 0.321 0.328 0.323 0.327 0.320 | 0.340 0.335 0.340 0.337 0.338 0.340 0.341 0.336 0.337 0.340 |
| start to the first frame | 27.4 28.4 27.2 29.2 28.0 28.2 27.9 28.3 27.3 28.4 | 28.2 28.6 28.5 27.0 27.4 27.8 27.5 28.8 29.5 29.6 |

### Set 2: read by the vertex stage, handed on as flat varyings

| Case | Before, runs 1 to 10 | After, runs 1 to 10 |
| --- | --- | --- |
| large | 2.770 2.782 2.792 2.788 2.779 2.776 2.771 2.770 2.788 2.810 | 3.604 3.599 3.610 3.626 3.590 3.633 3.598 3.607 3.587 3.594 |
| at rest | 2.784 2.783 2.790 2.826 2.789 2.779 2.783 2.784 2.796 2.812 | 3.642 3.620 3.616 3.620 3.624 3.650 3.609 3.625 3.622 3.618 |
| covered | 2.866 2.870 2.882 2.872 2.895 2.874 2.873 2.871 2.873 2.872 | 3.759 3.740 3.764 3.731 3.746 3.735 3.733 3.739 3.750 3.737 |
| 15 windows | 0.436 0.328 0.324 0.326 0.321 0.320 0.328 0.327 0.334 0.321 | 0.495 0.355 0.353 0.351 0.360 0.352 0.358 0.353 0.364 0.353 |
| start to the first frame | 29.3 27.7 28.2 29.1 28.0 28.2 29.3 29.5 29.7 29.6 | 29.0 29.0 28.7 29.5 28.2 29.6 28.7 28.4 29.6 29.0 |

### Set 3: the one texture read alone

| Case | Before, runs 1 to 10 | After, runs 1 to 10 |
| --- | --- | --- |
| large | 2.784 2.781 2.787 2.797 2.815 2.810 2.779 2.779 2.782 2.796 | 2.677 2.676 2.665 2.702 2.674 2.660 2.668 2.657 2.676 2.686 |
| at rest | 2.780 2.790 2.813 2.786 2.790 2.772 2.778 2.785 2.795 2.775 | 2.667 2.687 2.669 2.674 2.700 2.710 2.672 2.668 2.678 2.668 |
| covered | 2.877 2.880 2.870 2.882 2.873 2.885 2.870 2.884 2.876 2.891 | 2.743 2.754 2.749 2.767 2.752 2.750 2.755 2.797 2.742 2.756 |
| 15 windows | 0.321 0.324 0.321 0.322 0.327 0.325 0.326 0.317 0.325 0.325 | 0.435 0.318 0.328 0.321 0.326 0.319 0.326 0.323 0.320 0.322 |
| start to the first frame | 28.5 29.1 30.1 29.4 29.1 29.4 29.8 30.0 29.3 29.3 | 29.6 28.7 29.3 30.2 30.5 29.9 30.2 29.4 30.2 29.6 |

### Set 4: the one texture read alone, the code that is kept

| Case | Before, runs 1 to 10 | After, runs 1 to 10 |
| --- | --- | --- |
| large | 2.780 2.781 2.791 2.778 2.781 2.784 2.787 2.779 2.794 2.778 | 2.666 2.671 2.679 2.667 2.675 2.689 2.668 2.670 2.668 2.672 |
| at rest | 2.803 2.774 2.779 2.777 2.783 2.781 2.806 2.789 2.829 2.798 | 2.665 2.679 2.682 2.713 2.686 2.667 2.668 2.680 2.682 2.666 |
| covered | 2.878 2.881 2.865 2.863 2.869 2.871 2.877 2.876 2.898 2.867 | 2.741 2.746 2.747 2.753 2.748 2.754 2.747 2.744 2.773 2.746 |
| 15 windows | 0.335 0.334 0.324 0.326 0.321 0.330 0.325 0.325 0.332 0.323 | 0.444 0.334 0.327 0.321 0.326 0.322 0.328 0.325 0.322 0.316 |
| start to the first frame | 27.8 28.8 29.5 28.6 28.2 29.9 29.1 28.9 29.4 28.5 | 28.7 30.7 29.3 29.8 30.6 29.6 29.6 29.4 29.6 31.3 |
