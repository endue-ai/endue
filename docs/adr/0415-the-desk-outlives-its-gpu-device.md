---
status: accepted
date: 2026-11-29
decision-makers: Team endue
---

Part of the compositor's hardening (#895, #896). Keeps ADR 0202, 0227, 0233 and 0235.

# The desk outlives an error on the GPU, and the GPU's device

## Context and Problem Statement

The compositor window asked for an adapter and a device once, at start, and kept clones of them in
its compositor, its surfaces' textures, its render thread and its glyph atlas. Nothing watched that
device:

- wgpu's own handler ends the process at the first error nobody catches. A surface's frame with a
  size the GPU refuses, an allocation that fails, or a mistake in one of the desk's own passes
  closed every window with it.
- A device that is lost (a driver that resets or is updated, a GPU taken away) draws nothing more.
  The desk would have stayed on its last picture, its next wait for the GPU ending the process.
- `Swapchain::frame` had `_ => None` for every answer it did not name, so a window that handed out
  no image said nothing.

What does the desk do when its GPU fails it?

## Decision Drivers

* No error on the GPU ends the desk
* A surface whose frame is refused goes on showing its last one
* What the person has open stays: its pages, native apps' processes and the runtime
* A frame with no error costs nothing more
* A GPU that fails again and again does not keep the desk making devices
* Each error is in the log once, with what the compositor was doing

## Considered Options

* Watch the device, make an error the answer to what caused it where that is known, and make a lost
  device again
* Watch the device, and start the desk again (ADR 0202) once it is lost
* Start the desk again at any error

## Decision Outcome

Chosen option: "watch the device, and make a lost one again". A start closes every page, and is
refused while anything is unsaved, which is when a desk that draws nothing costs the most. Every
page and native app has its picture in a process of its own, so a new device needs one paint from
each, as a first frame does.

* **An error is told** (`desk_compositor::faults`). `Health::watch` takes the place of wgpu's handler
  on the window's device. It counts each error and tells each different one once: its kind and its
  message, with the label of what was being done, in one line of at most 600 bytes. It tells at most
  32 for one device, so an error at every frame cannot fill the log. The frame trace has the count
  (`faults`). One mistake can be two errors: the commands that came of it are refused too when they
  are submitted. The headless devices of the tests and the bench keep wgpu's handler, so a mistake
  still fails them.
* **An error is an answer where input decides** (`faults::scoped`). An error scope holds a surface's
  import, the texture it is copied into, the copy and the bind group it is drawn with. A refused frame
  is `AttachError::Gpu`, counted and released as any other refused frame. Nothing it made takes the
  place of what is drawn until all of it was accepted, so the surface keeps its last frame and the
  texture its next damage goes into. A software paint's upload is held the same way. So is the glyph
  atlas's growth: a page the GPU will not make larger says so in the log, is at its limit from then
  on and drops the glyphs the frame does not use, as at the device's own limit. It grows again on the
  next device.
* **What a refused frame changed is copied with the next.** A frame's damage counts from the frame
  before it. When that one was refused or never came, the next is copied whole. The surface protocol's
  `frame` "counts up with every attach of this surface", which is read as by one: a frame that is not
  the one after the last taken tells it. A software frame that was not uploaded, and a popup's, are
  made good in the same way. A paint CEF gave without a shared texture takes no number, as before, so
  what it changed is not copied until those pixels change again.
* **A wait answers** (`faults`). On a device error `Device::poll` ends the thread itself
  (`handle_error_fatal` in wgpu 30.0.1), whatever handler is set. Every poll in the desk's own code
  goes through one function that catches that and answers. wgpu has told the loss and let go of its
  locks by then. The crash reporter still writes a report for it, since its hook runs before the
  catch, so a desk that recovered this way names the caught panic at its next start. How a copy is
  waited for is ADR 0416.
* **A lost device is made again** (`compositor_window/recover.rs`). A lost device's errors reach no
  handler and no scope, only its own callback, which marks it lost and wakes the event loop. The
  next tick, in this order:
  1. stops the render thread, which hands the window's swapchain back to go on the main thread;
  2. makes the surface, adapter, device and swapchain again, on the **same** instance. wgpu keeps
     what it makes in lists an instance owns, under numbers. Such a number means nothing in another
     instance, which ends the process, or means another thing there. On one instance, a texture of
     the lost device that some thread still holds is an error, which a scope catches;
  3. has the compositor go on on them (`Compositor::remake`, `Composed::remade`). The fonts, the
     laid-out text, the theme and each surface's texture id stay. The glyphs, the map's icons, every
     surface's picture, the pictures held aside (ADR 0215, 0227, 0233) and those retired (ADR 0235)
     go. A `when-replaced` frame's number stays, so the app's next frame releases it;
  4. starts the render thread on the new swapchain;
  5. has what is in sight paint. Each shown page, the desk's own page and an open popup are
     invalidated and given desk frames. Each live native app is told its size again. A page out of
     sight is invalidated when it shows, as before, and so is the desk's own when its window is seen
     again. A native app out of sight paints nothing until it shows;
  6. on macOS, takes the lost device's layer out of the window once the new one has presented a
     frame (`compositor_window/layers.rs`). Each surface made for a window adds a layer to its view,
     which stays when the surface goes, so every recovery would have left one more there. Until then
     it holds the last picture.
  The thread that wakes the GPU's copies (#133) makes its textures again on the new device.
* **When it gives up.** A loss less than a minute after the one before counts as one more in a row. A
  device that cannot be made counts as a loss too. The first is made again on any adapter. The second
  takes the software adapter (WARP, lavapipe) where the backend has one and the desk is not on it
  already. Otherwise, and at the third, the desk starts again as ADR 0202 does: the page is asked
  first, nothing unsaved is lost, and at most one such start happens in ten minutes. macOS has no
  software adapter, so there the second loss is the restart. A desk that does not start again draws
  nothing and tries for a device a minute later.
* **Every answer of the swapchain has a name.** `Success` and `Suboptimal` are drawn. `Occluded`
  waits a second, as before. `Outdated`, `Lost`, `Timeout` and `Validation` configure the swapchain
  again. All but `Outdated`, which a resize causes, are logged once for as long as the answer stays
  the same. With no wildcard arm, a new answer in a wgpu update does not compile until it is handled.
* **A swapchain the GPU would not configure is asked again** (`Swapchain::fit`). wgpu configures a
  surface once the GPU is done, and refuses if another thread submitted meanwhile, as pages that paint
  do. With wgpu's default handler that ended the render thread (below). With errors told instead,
  wgpu had taken the new size all the same, so the desk drew the next frame for a size its images
  did not have, and nothing asked again. Now each ask is in an error scope and is made up to three times.
  If all are refused, the render thread makes them once more with the compositor's lock, so that most
  others submit nothing. Until one is taken the window hands out no image, says why once and waits a
  second. A window refused its first configuration is a device that could not be made.
* **The swapchain is chosen by a rule**: `Bgra8Unorm`, then `Rgba8Unorm`, then the first format that
  is not sRGB, then the first; `Opaque`, then `PreMultiplied`, then the first. On macOS that is what
  the desk already took. What was chosen is in the log each time a device is made.
* **A device is lost on purpose** with `compositor_input { lose: true }` (development builds):
  `Device::destroy`, and a wait for it to take. `compositor_stats` has the devices made and the errors
  counted (`gpu`).

### How often a configure is refused

A layer in no window was given 300 sizes beside threads that submit, on an M4 Max on 2026-11-29:

| Submitted meanwhile | Refused at first | Asks it took | p50 | p95 | Longest |
| --- | --- | --- | --- | --- | --- |
| One 1400 px copy at a time, 1 ms apart | 77 | 2 at most | 0.50 ms | 1.44 ms | 8.06 ms |
| The same, 0.2 ms apart | 116 | 2 at most | 0.31 ms | 0.56 ms | 18.63 ms |
| Two such threads, 0.2 ms apart | 119 | 2, and 3 for 12 sizes | 0.21 ms | 0.51 ms | 13.01 ms |
| Two threads, 20 copies of 1024 px with no rest | 186 | over 200 for 64 sizes | 15.56 ms | 72.38 ms | 79.96 ms |

Three asks are enough beside pages that paint. Where the GPU never rests none may be, and the ask with
the lock is for that. Before the asks were made again, 87 of 100 sizes were refused beside two pages
that attach whole frames of 2048 px, in both of two runs. All 100 images were handed out as if they
had the new size.

On a screen it ended the desk's frames. `just perf-motion --screen` resizes the app window while its
pages paint. It was run on `main` (`4c63c7bdd`) and on this change on 2026-11-30. In 11 of `main`'s
12 runs a configure was refused ("Failed to wait for GPU to come idle before reconfiguring the
Surface"), wgpu's default handler panicked on the render thread, and the desk drew nothing for the
last 12 to 40 seconds of the run. Its process and its pages went on. In 30 runs of this change, 18
with a latency of 1 and 12 of 2 (ADR 0417), nothing panicked and frames were drawn to the end.

### What a recovery loses

* The picture of every window asleep. It has no page to paint, so it draws its placeholder until it
  wakes.
* Frames, until each page has painted: the windows are drawn as ones that have not painted yet.
* A paint on its way at that moment. Its attach is refused, and the page is asked for another.
* A native app that draws only for a size it did not have shows its next picture when it next
  changes. The surface protocol has no message that asks for a frame alone. One out of sight attaches
  nothing whatever it is told. It paints when it shows, where the same holds.

### Consequences

* Good, because no error on the GPU ends the desk, and each one is in its log with what was being done
* Good, because pages, native apps and the runtime go on through a lost device
* Good, because a frame the GPU refuses leaves the one before it on screen
* Bad, because an error in one of the desk's own passes is now a wrong picture and a line in the log,
  where it was a crash report
* Bad, because on Metal a command buffer that ends in an error counts as finished (wgpu-hal 30.0.1).
  A GPU that hung there is not reported as lost, so this does not see it
* Bad, because DX12 is not checked, and two things may differ there. The instance keeps one DXGI
  factory, which may not list a GPU added since the start. And a device whose GPU was removed may
  refuse to be made again while the lost one is still held, which it is until the new one exists: the
  first try would then fail and the second take the software adapter. Windows and Linux are checked
  with #61
* Bad, because a glyph page the GPU refused to grow once, for want of memory, stays at its size until
  the next device or the next start
* Bad, because a frame after a refused one is copied whole, and a window with no swapchain shows
  nothing new for a second at a time
* Bad, because a recovery waits for the render thread to end, and nothing says for how long. That
  thread may be waiting for an image, and wgpu-hal has Metal wait for one without a limit. A desk that
  quits waits for it too. After three images in a row that came late, the desk asks for none for ten
  seconds

### Confirmation

* `crates/desk-compositor/tests/faults.rs`, each test on a device of its own: what is told and how
  often, a refused frame whose surface keeps its last one, the frame after one that never came copied
  whole, a wait on a lost device that answers, and a wallpaper, text and a surface that draw byte for
  byte the same on the next device. `src/text/atlas_tests.rs`: a glyph page that cannot grow keeps its
  glyphs.
* In the shell: `recover_tests.rs` (what the window does, loss by loss), `composed_lost_tests.rs`
  (nothing held aside on a lost device is shown, and each surface's next paint is its picture),
  `gpu_tests.rs` (the swapchain's rule, and an answer told once), `gpu_layer_tests.rs` (a layer
  presents again on the next device, and the layers of the surfaces before the last go and no others)
  and `gpu_resize_tests.rs` (a size the GPU refuses hands out no image until one it takes, and a
  window resized while two pages attach shows each of 100 sizes). That the desk's own page paints
  whole when its window is seen again is a call to CEF and has no unit test.
* `e2e/specs/gpu-lost.spec.ts`, on the CEF desk: with the device lost on purpose, the windows are as
  they were, in the same process and the same pages, a page that changes after it is drawn anew, and
  on macOS the window has one layer of wgpu's.
* Measured on an M4 Max on 2026-11-29, with other builds running (load 15 to 22): an optimized desk
  with the Default profile's 13 windows, off screen, lost its device once. This was done three
  times, each time on a new desk. Times are from the tick that began the recovery:

  | Run | Device made | Next frame laid out | Every picture back |
  | --- | --- | --- | --- |
  | 1 | 2.2 ms | 12.7 ms | 12.1 ms (23 surfaces) |
  | 2 | 3.3 ms | 11.0 ms | 15.0 ms (21 surfaces) |
  | 3 | 2.3 ms | 9.6 ms | 14.8 ms (23 surfaces) |

  The desk's own page was the last to paint each time. In runs 2 and 3, one frame was laid out
  before its picture was back. A capture two seconds after the loss differed from the one before it
  in 369 to 375 of 1,024,000 pixels. All but 6 at most are Eris's figure, which moves. No desk
  started again, and no other fault was counted.
* Not measured: the time on a screen, where the swapchain is made again too. A driver that really
  reset, a GPU taken away, Windows and Linux are not tested. The last two are left to #61.

### Accepted (2026-12-23)

Checked against `main` 64c98210: the decision is in the code.
`desktop/desk/shell/src/compositor_window/recover.rs` and `crates/desk-compositor/tests/faults.rs` keep
the desk through a lost GPU device, and `e2e/specs/gpu-lost.spec.ts` checks it in the app.
