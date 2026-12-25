---
status: accepted
date: 2026-11-29
decision-makers: Team endue
---

Part of the compositor's hardening (#895, #897). Refines the render thread (ADR 0235) and the
waits of ADR 0415.

# A copy is waited for without the compositor

## Context and Problem Statement

An engine's texture is valid only until its paint callback returns, so the damage is copied into a
texture of the surface's own and the GPU's copy is waited for in the callback. That wait was made
under the one lock over the compositor, which the render thread takes to draw and every other surface
takes to attach. A copy the GPU came to late, behind other work or on a GPU that had gone to sleep
(3 to 12 ms, ADR 0162), held up a frame that had nothing to do with it.

Letting go of that lock is not enough. wgpu 30.0.1 keeps a lock of its own (`snatchable_lock`) for
as long as it polls. A present takes it alone, and once a present waits for it, so does everything
else asked of the device. On an M4 Max, one thread waited for 110 ms of copies. Another thread
acquired an image and drew into it in half a millisecond, and its `present` returned as the wait
ended, 104 ms later.

What may a paint hold up while the GPU makes its copy?

## Decision Drivers

* A slow copy delays the paint that asked for it and nothing else
* The producer may write its texture again when the attach returns, as today
* A copy that is quick costs what it did
* A wait uses little of a core
* Several threads wait at once: paint callbacks, native apps and captures

## Considered Options

* Submit under the lock and wait without it, looking now and then whether the GPU is done
* Submit under the lock and wait without it, in short polls that wait
* Submit under the lock and wait without it, in one poll
* Keep the producer's texture until a later frame and wait for nothing
* Wait on Metal's own command buffer, past wgpu

## Decision Outcome

Chosen option: "submit under the lock and wait without it, looking now and then whether the GPU is
done". One poll would hold the next frame all the same, as measured. Short polls that wait were built
first, and panic (below). CEF takes its texture back when its callback returns, so there is something
to wait for. Metal's own wait would need unsafe code for one platform, and the same again on the
others.

* **Two steps.** `Frames::submit` does what needs the compositor: it makes the copy and submits it,
  puts the texture in its place and counts the frame. `Submitted::wait` waits for that copy and needs
  nothing of the compositor. The queue runs what it is given in order, so a frame drawn in between
  samples the finished copy. The frames a producer may write again are known only from the wait, so
  none is released early. `Frames::attach` is the two in one call, for a caller no one waits for.
* **The shell** (`Shared::attach`) locks for the first step and lets go for the second. Nothing is
  locked again after it, so there is nothing for another thread to have changed meanwhile: a surface
  destroyed, a picture shown from aside or a device made again (ADR 0415) finds the frame taken, or
  takes it away.
* **A wait that fails** means a lost device. The frame was already taken, and the pictures of that
  device go when the next one is made. The error carries the releases, so a native app that had
  another frame sampled gets both back.
* **What is waited for says itself that it is done** (`faults::submit`, `Given::wait`). wgpu is given
  a call to make once the GPU is done, which holds one end of a channel. A wait looks with polls that
  wait for nothing, and rests on the other end in between, so a poll of another thread's that finds
  the work done ends the rest at once. The channel also ends where wgpu drops the call without making
  it. It does when it refuses to configure a surface (ADR 0415), which it can only once the work is
  done. Should another thread submit between the submit and the call, its work is waited for too.
* **A rest is a sixteenth of the wait so far, between 0.1 and 0.5 ms.** A copy is mostly done within
  a millisecond, and a long wait need not look often.
* **A lost device has nothing left to do**, so a wait on it ends as any other. The compositor
  therefore has what watches its device (`Compositor::watch`), and the wait asks it at the end whether
  the device was lost. A readback needs none: the buffer it reads was not mapped.
* **A wait for everything submitted stays one poll** (`faults::wait`): what other threads submit
  meanwhile would put its end off. The render thread's off-screen frame uses it, and nothing is
  presented then. A readback waits for its own copy, so a capture holds up no present.
* **A snapshot** draws its texture with the lock, and reads it back without it (`draw_texture`,
  `Drawn::read`).
* **The frame trace** has `lockMs` and `waitMs` for each attach in place of `copyMs`, and the motion
  run's summary has both at p95.

**Why no poll may wait for so long only.** Such a poll reads how far the GPU is, then looks at what
is left to do. When another thread's poll finds the GPU done between the two, nothing is left, while
the number read is too low. wgpu-core 30.0.1 takes that for a mistake of its own and panics
(`Device::maintain`). The copy was made, yet the wait said the device failed, the crash hook wrote a
report, and the calls that poll had in hand were dropped. Every submit polls, so no lock around the
waits alone would keep it from happening. Four threads that attached together met it in 5 of 10 runs
of 4,000 attaches, and in none of 10 with polls that had no limit. A poll that waits is no way to ask
again at the end either. Just after a copy is done, wgpu-hal's wait on Metal can take the device for
lost if another thread is submitting at that moment. This one was read in its source and not seen.

Measured on an M4 Max at load averages of 4 to 5. The page's copy is 1400×900 pixels, one every 8 ms,
300 times each. The long wait is for about 108 ms of copies, 7 times, and the present beside it is
three runs of 9, with their medians. CPU is the waiting thread's.

| How it waits | A page's copy | Its CPU | The long wait's CPU | Looks | `present` beside it | Its slowest |
| --- | --- | --- | --- | --- | --- | --- |
| One poll | 0.85 ms | 0.03 ms | 0.02 ms | 1 | 85 to 87 ms | 91 ms |
| Polls of 0.5 ms (they panic) | 0.83 ms | 0.04 ms | 1.2 ms | 143 | 0.37 to 0.47 ms | 0.81 ms |
| Looks, 0.05 ms apart | 0.86 ms | 0.10 ms | 5.0 ms | 1,349 | 0.04 ms | 0.25 ms |
| Looks, 0.1 ms apart | 0.86 ms | 0.07 ms | 2.7 ms | 698 | 0.04 ms | 0.06 ms |
| Looks, 0.25 ms apart | 1.10 ms | 0.05 ms | 1.2 ms | 285 | 0.04 ms | 0.10 ms |
| Looks, 0.5 ms apart | 1.54 ms | 0.05 ms | 1.1 ms | 143 | 0.03 ms | 0.06 ms |
| **Looks, a sixteenth apart** | **0.85 ms** | **0.07 ms** | **1.1 ms** | 161 | **0.04 ms** | **0.14 ms** |

A copy of 3840×2160 pixels took 1.24 ms in one poll and 1.28 ms with these looks. With nothing
between two copies, when a page's copy takes 0.18 ms, it took 0.32 ms: the first rest ends late.
Windows and Linux are not measured (#61).

### Consequences

* Good, because a frame and other surfaces' paints no longer wait for a copy of one surface
* Good, because a producer cannot be told to write its texture again before its copy is made
* Neutral, because the wait itself is as long as it was
* Good, because a present waits for no more than a look, and several threads may wait at once
* Neutral, because a wait can end up to a rest after the GPU does. At the median that added 0 to
  0.04 ms at a desk's pace, and 0.14 ms to a page's copy where copies follow each other at once
* Bad, because a wait wakes its thread for each look: 0.04 ms more CPU than one poll for a page's
  copy, 0.06 ms more for one of 3840×2160 pixels, and 1 % of a core in a long wait
* Bad, because the wait has no end of its own. A device that says neither that it is lost nor that
  its work is done would be waited for for good. The tests lose a device by destroying it, on Metal.
  How Vulkan and Direct3D 12 end what a lost device had is not measured (#61)

### Confirmation

* `crates/desk-compositor/tests/attach_wait.rs`: a frame submitted and not waited for is drawn, two
  waits end in any order without the compositor, a `when-replaced` frame has nothing to wait for, the
  one call returns after the copy, and a copy that never ran says what may be written again. Four
  threads attach together 1,000 times and every wait ends well: with polls of half a millisecond it
  failed in 7 of 10 runs.
* `crates/desk-compositor/tests/faults.rs`: a wait on a lost device ends, and says the device is lost.
* `crates/desk-compositor/tests/thumbnails.rs`: a texture drawn to be read is read after the surface
  has another picture and the compositor is gone.
* `compositor_window/composed_attach_tests.rs`: with one copy's wait held open, another thread draws
  a frame with that picture and a second surface attaches. With the lock kept through the wait it
  fails.
* `compositor_window/gpu_layer_tests.rs`: a frame is presented to a layer before half of another
  thread's wait is over. On one poll it failed three times out of three: presented after 109, 113 and
  114 ms of waits as long.
* `compositor_window/gpu_resize_tests.rs`: pages attach while a window is resized. wgpu refuses some
  of the configures (ADR 0415), and every attach returns.
* `e2e/perf/lib/motion.test.ts`: the summary has the lock's time and the wait's.

### Accepted (2026-12-23)

Checked against `main` 64c98210: the decision is in the code.
`crates/desk-compositor/tests/attach_wait.rs` checks that a copy is waited for without the compositor.
