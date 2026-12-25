---
status: accepted
date: 2026-11-29
decision-makers: Team endue
---

Part of the compositor's hardening (#895, #899). Takes the step ADR 0235 left for a measurement: the
beat of the frame clock on a screen. The times below are from the trace of ADR 0417.

# The desk's frames keep to the display's refreshes

## Context and Problem Statement

A frame is due a display interval after the last, counted on `Instant` (ADR 0235). The render thread
draws a frame of a run three quarters of an interval behind its slot, and the swapchain hands it to
the display at the next refresh it can. Nothing tied the slots to the refreshes. ADR 0235 left a
display link for when a measurement showed that the two drift apart. They do:

* **They drift.** `frames::interval(60)` is rounded to a whole microsecond, 16.667 ms. The display
  measured here refreshes every 16.66650 to 16.66663 ms. The desk's beat falls behind it by 1.35 to
  1.78 ms a minute, so in nine to twelve minutes it has passed every place in a refresh.
* **They start apart by chance.** Every run of frames starts its beat from its first frame, so each
  has a place in the refresh of its own.
* **What the place does.** The display shows a frame by the refresh it was handed over before. One
  handed over beside a refresh makes it or misses it. When it misses, one refresh shows no new frame,
  and every later frame of the run waits behind it, a refresh longer than before. The frames come as
  fast as the display takes them, so nothing ever makes up for it: the steps in a trace are all up.

Measured with the trace of ADR 0417, on an M4 Max (macOS 26.5.1) with its one display, 4K at 60 Hz,
before the link was built (2026-11-29). A window was shaken for 68 s, once at each latency of the
swapchain:

| Swapchain latency | Drift a minute | Refreshes with no new frame, of about 4,080 | Refreshes with two | Layout to the display, median | Press to the display, median |
| --- | --- | --- | --- | --- | --- |
| 2 | 1.58 ms | 0 | 0 | 80.23 ms | 86.53 ms |
| 1 | 1.58 ms | 0 | 0 | 47.22 ms | 57.06 ms |

Over those whole traces, the time from a frame's slot to the display grew by a refresh 9 times at 2
and 5 times at 1, and never shrank. In four runs of 18 s on 2026-11-30 with the link switched off,
the beat drifted 1.77 to 1.78 ms a minute, and two refreshes in all had no new frame.

How do the desk's frames keep to the display's refreshes?

## Decision Drivers

* One new frame a refresh in a run of frames, however long it lasts and wherever it starts
* The layout stays on the main thread (ADR 0235 rejected a link that lays out)
* A frame from rest waits for nothing, so a key's paint is as soon as it was
* The desk at rest wakes no more than before
* A window moved to another display, or a display whose rate changes, is followed
* A headless run needs no screen

## Considered Options

* A display link that tells the refreshes, which the slots keep to
* The interval in nanoseconds instead of whole microseconds
* A display link that wakes the main thread for each frame
* The time each frame was shown (ADR 0417) in place of a link

## Decision Outcome

Chosen option: "a display link that tells the refreshes, which the slots keep to". An interval in
nanoseconds would drift by 0.1 to 0.6 ms a minute on this display, and by more on one whose rate is no
whole number (1 ms a second at 59.94 Hz). Each run would still start wherever it starts. A link that
wakes the main thread ties each frame to a wake-up that CEF's work may hold back, where a slot named
ahead is kept however late the main thread comes to it. The time a frame was shown comes two
refreshes late, and only while frames are shown.

* **The link** (`compositor_window/link.rs`) is the view's own (`NSView.displayLink`, macOS 14 on),
  so it follows the window to another display by itself. It tells each refresh and how long it is
  until the next, and decides nothing. It runs on a thread of its own, so the main thread wakes no
  more for it, and only in a run of frames: it pauses 100 ms after the last one, and a lone frame, as
  a caret's blink is, does not wake it. Its thread ends before the window goes.
* **The slots** (`compositor_window/beat.rs`) fall a quarter of a frame before a refresh. A frame of a
  run is drawn three quarters of a frame behind its slot, so halfway between two refreshes. It is
  handed over about 2 ms later. It can come about 6 ms late, or 10 early, and still be handed over
  between the same two.
  * The next slot is the one nearest to a frame after the last, whatever the last was. So the slots
    move onto the refreshes of another display, or another rate, in one step of half to one and a
    half frames, and each step after it is one frame.
  * A frame from rest is drawn at once. It counts as the frame of the refresh it is handed over in,
    about an eighth of a frame on. The next one is drawn in the next refresh, so the beat asks for
    one frame a refresh from the first on. How far behind its slot the display shows that first
    frame is not the beat's: 20 of the 30 long shakes below began one to three refreshes behind.
  * From the last refresh told, the slots go on by its interval. They need no link to keep telling.
* **The rate** is still the screen's (`display.rs`), which is read again when the refreshes come at
  another interval. A link may tell only some of a display's refreshes. The slots then divide what it
  tells, or take every second one, by what comes within a sixteenth of the rate's interval. Where
  nothing does, the beat is the desk's own until the rate is read again.
* **The pages' begin frames** (`web_host/frames.rs`) are counted from a time of their own, at the
  rate. They move by what each slot moved from where the rate had it (under a millisecond, so not a
  new start), so that their place between two slots stays as it was. Otherwise the drift would have
  moved from between the desk and the display to between the pages and the desk.
* **Where nothing is told**, the beat is the desk's own (`Due::beat`), as before: off screen, so the
  gates need no screen, on macOS 13, and on Windows and Linux, which keep 60 a second (#61). A link
  that ends takes what it told with it, so the beat is the desk's own again.

### What the link changed, and what it did not

The same machine and display, 2026-11-30. One build, with its link or without it, had two runs of
each setting: a window shaken for 18 s and 8 presses. A video was playing in a browser.

| Setting | Drift a minute | Mean layout to the display | Mean of the press medians | Refreshes with no new frame | Steps up by a refresh |
| --- | --- | --- | --- | --- | --- |
| Link, latency 1 | −0.01 ms | 54.9 ms | 67.3 ms | 1 | 10 |
| Link, latency 2 | −0.01 ms | 68.7 ms | 92.5 ms | 2 | 13 |
| No link, latency 1 | 1.77 to 1.78 ms | 63.5 ms | 86.0 ms | 1 | 18 |
| No link, latency 2 | 1.77 to 1.78 ms | 59.9 ms | 77.7 ms | 1 | 16 |

* **The drift is gone**, and nothing else here is shown to have changed. Two runs of one setting
  without the link differed by up to 15 ms, which is as much as the table's settings do. No refresh
  had two new frames, and every frame was shown. The link at latency 1 had the lowest mean, and at
  latency 2 the highest. That may be chance.
* **It does not keep a refresh from being missed.** Refreshes with no new frame came with the link
  as without it, and so did the steps of one refresh in the time to the display. There were none
  down. Two causes are not ruled out: an image that comes late (`acquireMs` is about 12.5 ms when
  nothing waits, and about 20 or 37 ms when something does) and a delay after the hand-over. Neither
  was proven.
* **The 30 long shakes of ADR 0417's table** were all with the link, 68 s each, 18 at a latency of 1
  and 12 at 2. The drift was 0 ms a minute in 29 of them and 0.11 in one, with the display's refresh
  at 16.66650 to 16.66659 ms. 103 of 122,420 refreshes had no new frame, and none had two. The time
  from a frame's slot to the display stepped up by a refresh 100 times, and never down. At the tenth
  frame it was about 37.5 ms in 10 of the shakes, one refresh more in 14, two more in 3 and three
  more in 3.

### Consequences

* Good, because the beat no longer drifts through the refreshes, so a frame's place between two of
  them stays the same however long its run lasts
* Good, because the desk follows the display's refreshes and not the number its rate is rounded to
* Neutral, because in a run of frames one more thread wakes, once a refresh
* Bad, because a frame that does miss its refresh (a render thread held more than 6 ms, a late
  compositor of the OS's) still makes the later ones of its run a refresh later. Only a rest or a
  missed slot ends that. The swapchain's latency bounds it (ADR 0417)
* Bad, because the first frames of a run long after the last one may find the last refresh told a
  fraction of a millisecond off for each minute since, until the link tells the next
* Bad, because only a display of 60 Hz was measured. At 120 Hz a frame is handed over as long after
  its draw, so it has about 2 ms to spare rather than 6

### Confirmation

* `compositor_window/beat_tests.rs`, with refreshes that are told and no screen: a frame of a run is
  drawn halfway between two refreshes, however long the run. From 60 to 120 Hz, or on another
  display, the slots follow in one step. A run from rest has one frame a refresh wherever it starts.
  A missed frame starts again on the refreshes. A link that tells only some changes no rate. What is
  no refresh of the display is not told.
* `compositor_window/link_tests.rs`: when the link tells, sleeps and ends, that a caret's blink does
  not wake it, and that a window with no link is told nothing. `clock.rs`:
  `a_frame_is_due_on_the_displays_refreshes_where_they_are_told`.
* Off screen the beat is the desk's own. In the last four headless gates (`just perf-motion`), two
  of each tree, only `sway-settled` failed, on both.
* By hand, on the screen described above, `just perf-motion --screen`: the six gates of this change
  at a latency of 1 in ADR 0417's table (18 runs), and four of `main` (12 runs) from its first two
  sets:

  | Check | This change | `main` | Limit |
  | --- | --- | --- | --- |
  | `busy`, frames lost | 0 of 270 | 1 of 180 | 0 |
  | `fps`, least of a run | 58.9 | 59.6 | 58 |
  | `smooth`, most of a run | 0.43 % | 0.42 % | 1 % |
  | `sway-fps`, least of a run | 59.8 | 4.6 | 58 |
  | `sway-smooth`, most of a run | 2.3 % | 0.93 % | 1 % |
  | `sway-own-pixels`, gates that failed, each by one frame | 2 of 6 | 2 of 4 | 0 |

  * `main`'s sways cannot be compared with these. In 11 of its 12 runs the desk stopped drawing
    (ADR 0415), and only 4 of its sways ran to their end. Two gates of this change failed
    `sway-smooth`, at 2.3 % and 1.5 %, in one run each. Why those frames waited for an image is not
    known (ADR 0417). So on a screen it is not shown that `sway-smooth` is no worse than `main`'s.
    Off screen it was no worse: 0 % against up to 0.21 % in the four gates above.
  * The least `fps` is one run's of the first set, with one gap of 91.7 ms. The display link told one
    refresh in it, where there were about five. Its cause is not known. In the shake `fps` is taken
    from, no other run of either tree had a gap over 33 ms (the next is 32.1 ms, on `main`), and this
    change's next least is 59.7. Elsewhere there were a few: 39.3 ms in `busy` in that same run, and
    38.2 ms in another run's sway. So on a screen it is not shown either that `fps` is no worse than
    `main`'s.
  * The most of `smooth` is one interval over 25 ms in a run, on both trees. 3 of this change's 18
    runs had one, and 2 of `main`'s 12.
  * `sway-settled` fails in every gate on both trees.

### Accepted (2026-12-23)

Checked against `main` 64c98210: the decision is in the code.
`desktop/desk/shell/src/compositor_window/beat.rs` and `link.rs` keep the desk's frames to the display's
refreshes.
