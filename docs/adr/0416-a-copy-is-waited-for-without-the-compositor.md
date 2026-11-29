---
status: proposed
date: 2026-11-29
decision-makers: Team endue
---

Part of the compositor's hardening (#895, #897). Refines the render thread (ADR 0235) and uses the
one wait of ADR 0415.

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

## Considered Options

* Submit under the lock, wait without it, and wait in short polls
* Submit under the lock and wait without it, in one poll
* Keep the producer's texture until a later frame and wait for nothing
* Wait on Metal's own command buffer, past wgpu

## Decision Outcome

Chosen option: "submit under the lock, wait without it, and wait in short polls". One poll would hold
the next frame all the same, as measured. CEF takes its texture back when its callback returns, so
there is something to wait for. Metal's own wait would need unsafe code for one platform, and the
same again on the others.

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
* **A wait for a submission is made of polls of half a millisecond** (`faults::wait`). Each ends as
  soon as the GPU is done, so a quick copy takes one, as before. Between two of them a present that
  waits has its turn. A wait for everything submitted stays one poll: what other threads submit
  meanwhile would put its end off. The render thread's off-screen frame uses that one, and nothing is
  presented then. A readback waits for its own copy now, so a capture holds up no present either.
* **The frame trace** has `lockMs` and `waitMs` for each attach in place of `copyMs`, and the motion
  run's summary has both at p95.

Half a millisecond is the shortest that costs no more than longer ones. On an M4 Max, at a load
average of 6, seven turns of each, medians: one thread waits for about 110 ms of copies, another
presents a frame meanwhile.

| A poll lasts at most | `present` | Its slowest | The waiting thread's CPU | Polls |
| --- | --- | --- | --- | --- |
| as long as the wait | 103.7 ms | 105.0 ms | 0.3 ms | 1 |
| 2 ms | 1.11 ms | 2.57 ms | 2.8 ms | 47 |
| 1 ms | 0.86 ms | 1.36 ms | 2.3 ms | 87 |
| **0.5 ms** | **0.44 ms** | **0.47 ms** | **2.6 ms** | 169 |
| 0.25 ms | 0.33 ms | 0.38 ms | 4.8 ms | 333 |
| 0.1 ms | 0.18 ms | 0.20 ms | 8.3 ms | 787 |

On Windows it is 2 ms. wgpu's DX12 wait drops what is not a whole millisecond of the time that is
left, so a poll of 1 ms would return at once and the wait would spin. That is read in its source, not
measured (#61).

### Consequences

* Good, because a frame and other surfaces' paints no longer wait for a copy of one surface
* Good, because a producer cannot be told to write its texture again before its copy is made
* Neutral, because the wait itself is as long as it was
* Bad, because a present can still wait for one poll, half a millisecond at most
* Bad, because a wait of some milliseconds wakes its thread for each poll (2.4 % of a core meanwhile)

### Confirmation

* `crates/desk-compositor/tests/attach_wait.rs`: a frame submitted and not waited for is drawn, two
  waits end in any order without the compositor, a `when-replaced` frame has nothing to wait for, the
  one call returns after the copy, and a copy that never ran says what may be written again.
* `compositor_window/composed_attach_tests.rs`: with one copy's wait held open, another thread draws
  a frame with that picture and a second surface attaches. With the lock kept through the wait it
  fails.
* `compositor_window/gpu_layer_tests.rs`: a frame is presented to a layer before half of another
  thread's wait is over. On one poll it failed three times out of three: presented after 109, 113 and
  114 ms of waits as long.
* `e2e/perf/lib/motion.test.ts`: the summary has the lock's time and the wait's.
