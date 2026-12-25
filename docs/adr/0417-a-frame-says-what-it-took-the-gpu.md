---
status: accepted
date: 2026-11-29
decision-makers: Team endue
---

Part of the compositor's hardening (#895, #898). Adds to the frame trace (ADR 0208) and settles the
swapchain's latency that the render thread (ADR 0235) was built with.

# A frame says what it took the GPU, and when it was seen

## Context and Problem Statement

`FrameStats::compose_time` and the frame trace's times are the CPU's. A frame that is late because
the GPU is slow looked the same in them as one that is late because the main thread was. The compose
bench has a time with the GPU done, but only by waiting for the device after each frame, which a
desk cannot do.

The trace also said when a frame was handed to the window, not when the display showed it. Between
the two are the images the swapchain may hold: `desired_maximum_frame_latency` was 2, and no
measurement stood behind it.

What does a trace say of the GPU and of the display, and how many images may wait?

## Decision Drivers

* The render thread waits for nothing more than before
* A desk that writes no trace pays nothing
* An adapter that cannot time says nothing, and nothing fails
* The latency is chosen by what a person sees: frames lost, and the time from a press to its picture

## Considered Options

For the GPU's time:

* Timestamps copied in a submission of their own, once the GPU is done with the frame
* Timestamps resolved and copied by the frame's own commands
* The time from a submit to `on_submitted_work_done`

For the time on the display:

* Metal's `presentedTime`, asked for as each image is taken
* The time `present` returned

## Decision Outcome

Chosen options: "timestamps copied in a submission of their own" and "Metal's `presentedTime`".

* **The frame's own commands could not copy them.** On an M4 Max, most of the stamps at a pass's end
  read 0 that way, and one frame's two stamps were both 0. Metal seems to put nothing in order by its
  counter buffers, so the copy ran before the pass had written them. That is inferred from what was
  read, not tested further. `on_submitted_work_done` is called at a later poll or submit, so it times
  the desk's own pace and not the GPU.
* **A frame is timed when it is asked about.** `Compositor::time_frame(n)` is for the next `render`
  and no other. The pass writes a timestamp where it begins and one where it ends.
  `Compositor::gpu_times` hands over the times that have come, by their frames' numbers, and takes
  the rest a step on: it has the timestamps copied of the frames the GPU is done with. It never
  waits, so a time comes a few frames after its own. Eight frames can be on their way. One more is
  drawn and not timed. A time with either stamp missing is dropped. wgpu can also let go of the call
  that says the GPU is done, without making it (a configure it refuses, ADR 0415). That frame has no
  time, and what it was timed with is made anew for a later one.
* **The device asks for `TIMESTAMP_QUERY` where the adapter has it**, the window's and the headless
  one. Elsewhere there is no time and no error.
* **The trace** has a `gpu` line with the frame's `n` and its `gpuMs`. It is a line of its own
  because the time comes after the frame's line is written. Only a desk that writes a trace asks. The
  motion run's summary has it at p95 (`gpuP95`). The compose bench times frames of its own after the
  ones it is judged on, prints the numbers and records them. Neither judges them.
* **When a frame was seen** (`compositor_window/shown.rs`, macOS). The trace has a `shown` line with
  the frame's `n` and the time Metal says the display showed it, or null for a frame it never
  showed. wgpu hands out no drawable. While a trace runs, the window's layer is therefore given a
  class made from the one it has. Its one method, `nextDrawable`, adds a presented handler to the
  image it hands out. The class cannot be a fixed subclass of `CAMetalLayer`, because wgpu puts a
  subclass with variables of its own in the window (`raw-window-metal`'s). A desk that writes no
  trace keeps its layer as it was. The other platforms have no such line.

### How many images may wait

`desired_maximum_frame_latency` is how many frames may wait for the display. wgpu gives the layer
one image more than that. **It is 1 on macOS, and 2 elsewhere.** Two is wgpu's own, and it has not
been compared with 1 on Windows or Linux (#61).

Measured on an M4 Max (macOS 26.5.1) with its one display, 4K at 60 Hz, on 2026-11-30, by
`just perf-motion --screen`. In each run a window is shaken for 68 s, and then the title bars of two
windows are pressed 24 times. Each row is two gates of three runs. The first and the third set ran
one optimized build, with the display link (ADR 0418), that took its latency from its environment,
which the desk itself cannot do. The second ran this change's own build. Each set's order and number
of runs were fixed before it began. But the second and the third were added once the results before
them had been seen. The second was to run this change's own build beside `main`. One of those first
results was a gap of 91.7 ms between two frames at 1 (ADR 0418). Why the third was added is below:

* **First**: latency 1, 2, `main`, `main`, 2, 1
* **Second**: this change (1), `main`, `main`, this change
* **Third**: latency 2, 1, 1, 2

Times are in milliseconds: the least, the median and the most of the six runs' medians. Steps are
how often the wait for the display grew by a refresh in the long shakes. It never shrank.

| Set | Latency | A press to its picture on the display | Layout to the display in the long shake | Refreshes with no new frame | Steps | Frames lost in `busy` |
| --- | --- | --- | --- | --- | --- | --- |
| First | 1 | 44.2, 61.6, 93.9 | 52.9, 53.8, 70.0 | 13 of 24,484 | 12 | 0 of 90 |
| First | 2 | 91.0, 94.9, 106.0 | 69.4, 86.4, 87.0 | 18 of 24,485 | 17 | 0 of 90 |
| Second | 1 | 78.7, 85.4, 91.9 | 37.2, 69.4, 70.6 | 22 of 24,485 | 22 | 0 of 90 |
| Third | 1 | 60.0, 75.3, 83.7 | 53.9, 70.1, 70.8 | 27 of 24,481 | 26 | 0 of 90 |
| Third | 2 | 75.3, 81.8, 100.1 | 69.4, 78.8, 100.8 | 23 of 24,485 | 23 | 1 of 90 |

No refresh had two new frames, and every frame was shown.

* **Why 1.** The first set was clearly for 1. In the second, 1 was slower than in the first, and 2
  was not run. So the third set was run, with its rule written first: keep 1 if its median is lower
  than 2's for a press and `busy` loses no frame at 1, and otherwise go back to 2. Both held. Where
  both latencies were run, the first and the third set, a press was seen 21 ms sooner at 1 and the
  long shake's frames 19 ms sooner, by the mean of the two sets' differences between their runs'
  mean medians. Shuffling the runs within each set gives p = 0.0002 and 0.0004. That takes the runs
  of a gate as independent, so it is only a guide.
* **How much sooner is not known.** It was 33 ms in the first set and 6.5 ms in the third, by the
  medians, and at 1 the median moved by 24 ms between sets. The third set's ranges overlap. Why the
  sets differ is not known.
* **Refreshes were lost as often at both**: 40 of 48,965 at 1 and 41 of 48,970 at 2, in the two sets
  that had both.
* **`sway-smooth`** (intervals over 25 ms, at most 1 % of them) failed in two of the six gates at 1
  (2.3 % and 1.5 %) and in one of the four at 2 (2.1 %). Such a gap was 25 to 30 ms long in the runs
  looked into, one for each failed gate. In those gaps, the time the render thread took to get an
  image (`acquireMs`) was 25 to 53 ms. Six gates and four cannot show whether the latency matters to it.
* **What is not known.** Why a frame misses its refresh, which is what makes the wait grow. Only one
  machine and one display were measured, and only at 60 Hz. The issue asks for 120 Hz too, and no
  such display was at hand.
* **On macOS 13, which has no display link**, 1 is not shown to be better. Two short runs of each
  setting, with the link switched off, had a mean time from layout to the display of 63.5 ms at 1
  and 59.9 ms at 2, and a mean press median of 86.0 and 77.7 ms. The two runs of one setting
  differed by 9 ms at 1 and 15 ms at 2. One 68 s run of each on 2026-11-29, before the link was
  built, went the other way: a median of 47.2 ms at 1 and 80.2 ms at 2 in the shake, and 57.1 and
  86.5 ms for a press. They disagree, so neither shows which is better there. One value for macOS is
  simpler.

### Consequences

* Good, because a late frame can be told from a slow GPU, on any adapter that can time
* Good, because the time from a press to the display is a number, where it ended at the hand-over
* Neutral, because a traced frame has one more submission, a resolve and two small copies
* Bad, because a time comes some frames late, so the last frames of a trace may have none
* Bad, because the latency was measured on one display of 60 Hz. The issue asks for 120 Hz too, and
  no such display was at hand
* Bad, because the layer's class is changed while a trace runs, which is unsafe code that has to stay
  right for the Metal layer wgpu makes

### Confirmation

* `crates/desk-compositor/tests/gpu_time.rs`: a frame that was asked about says which it is and what
  it took the GPU, and one not drawn or not asked about says nothing. Frames whose times nobody reads
  are let go of, and later ones are timed again. A device that cannot time gives none and no fault. A
  compositor that moves to another device times its frames there.
* `gpu_layer_tests.rs` (macOS): a layer that is asked when its images are shown hands them out as
  before. How the trace's `shown` and `refresh` lines are read: `e2e/perf/lib/motion-beat.test.ts`.
* By hand, `just perf-motion --screen`: the trace's `gpu` lines were 0.5 to 0.6 ms at p95 in the
  first set, and each of the 720 presses in the table was seen. The compose bench prints the GPU's own time
  of its frames, too.
* The compositor has no unit test for the chosen latency. It is one constant in `gpu.rs`, and the
  table above is what stands behind it.

### Accepted (2026-12-23)

Checked against `main` 64c98210: the decision is in the code. `crates/desk-compositor/src/gpu_time.rs`
and `desktop/desk/shell/src/compositor_window/shown.rs` say what each frame took the GPU and when it was
seen.
