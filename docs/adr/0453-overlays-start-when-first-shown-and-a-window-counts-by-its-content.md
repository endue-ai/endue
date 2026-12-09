---
status: accepted
date: 2026-12-09
decision-makers: Team endue
---

# Overlays start when first shown, and a window counts in sight by its content

Amends ADR 0134 (a window counts in sight by its content, not by its title bar) and ADR 0246 (a desk
in sight no longer keeps an overlay that was never shown).

## Context and Problem Statement

`idleMemory` sums the RSS of the desk's processes five minutes after start, with the apps' windows
open. Since #932 the same run says what each process holds (`e2e/perf/lib/holders.ts`). Each row
names a process's surfaces and how much of each is in sight. It gives the footprint, the RSS, the
script and Blink heaps, and what Chromium's own memory dump says each part of Chromium holds.

We read it on 2026-12-09 on `main` with #932's table: a release bundle with debug assertions,
headless, with a frame trace so that it draws as a desk in sight does. It held 4,191.9 MB RSS in 32
processes and 2,456.3 MB of footprint, 3,570.2 MB of it in 27 renderers. A debug build read
4,268.4 MB. By holder, largest footprint first:

| Holder | Processes | Footprint (MB) | RSS (MB) | What the dump says |
| --- | ---: | ---: | ---: | --- |
| The GPU process | 1 | 644.6 | 150.6 | gpu 694.2, iosurface 169.7 |
| The desk's own process (CEF's browser) | 1 | 614.6 | 322.9 | malloc 119.2 |
| App windows with none of their content in sight | 12 | 521.3 | 1,633.7 | 36 to 69 each |
| App windows in sight | 5 | 197.0 | 651.9 | |
| Overlays never shown | 5 | 182.1 | 601.6 | 34.5 to 37.7 each |
| The desk's page, with every window's own page | 1 | 104.8 | 238.3 | |
| Search endue's window: its page and its frame | 2 | 71.5 | 236.6 | |

* The GPU process holds what the pages paint. Headless without the frame trace, the desk drew nothing
  and its pages made no frames (2026-12-08, the same kind of run). Then it held 378 MB (gpu 170,
  iosurface 42). Two kinds of page paint while nobody sees them. Every window's own page (ADR 0201)
  is shown, even one wholly covered (`place_window_pages`). An app's surface paints while its
  window counts in sight, and a title bar alone makes it count (`desk_wm::covered_apps`).
* `footprint` on the desk's own process read 410 MB of graphics memory in 91 regions (2026-12-08).
  That is the compositor's own copy of each surface's last picture. On macOS, CEF's texture is
  valid only while its paint callback runs, so every frame is copied (`after-copy`,
  `desk-compositor/src/attach.rs`).
* 19 app windows are open. The live budget put the two least recent to sleep. Of the 17 live ones,
  12 show none of their content: the eight most recent out of sight (`desk.surfaces.live`), and
  windows that count in sight by part of their frame, their title bar.
* An overlay that was never shown keeps a renderer for as long as the desk is in sight (ADR 0246):
  the launcher, the palette's app, permissions, universal and views.

Which of these can the desk let go without a person noticing?

## Decision Drivers

* A window that comes into sight paints at once, or as fast as the live budget's wake does today:
  its last frame greyed until its first paint (ADR 0142)
* The palette opens within `inputLatency.paletteP95Ms`
* Nothing a person typed or scrolled is lost: a surface that sleeps hands its state over (ADR 0070)
* Nothing goes out of sight while a gesture is under way, so the motion gate's windows repaint no more
  than today (ADR 0208)

## Considered Options

* The GPU process: hide the pages nobody sees and keep their last picture (the window's own page,
  the app's surface of a window whose title bar alone shows); also let that picture go; or leave it
* The desk's own process: let the copy of a hidden surface go, or keep it
* The windows: count a window in sight by its content; lower `desk.surfaces.live`; or leave them
* The overlays: start each when it is first shown, all of them or those the person waits on aside;
  open Search endue's window at its first key press

## Decision Outcome

* **The GPU process: not cut.** As before, an app's surface is hidden while its window is wholly
  covered or off the screen, and its window's own page stays shown. Hiding more bought little and
  cost what a person feels. A hidden page makes no frames and Chromium lets go of its tiles, but one
  shown again paints them all anew: hiding the app's surface of a window whose title bar alone
  shows took the GPU process's footprint from 644.6 to 618.6 MB (−26 MB, RSS 150.6 to 147.8), and
  in one run of three the motion gate's sway had 1.3 to 1.5 % long frames, over its 1 %, where
  `main` stays at or under 0.9 %. A window's own page hidden and shown again may never paint again
  (ADR 0201, `web_host/popup_room.rs`): hidden while covered, five were replaced in the 300 turns of
  the motion gate's loop, and none on `main`.
* **The desk's own process: explained, kept.** Its copies are what a window that comes into sight is
  drawn from at once, and what a sleeping window shows. Without them a window uncovered would be drawn
  empty until its page paints. Fewer surfaces are live now, and each still has its picture.
* **The windows: cut in part.** For the live budget, a window is in sight when part of its content is,
  not its title bar alone (`compositor_window/hosted_unseen.rs`); its surface paints on. It counts
  out of sight only once the compositor has a picture of it, so a window that never painted is never
  put to sleep, and after five seconds: a start's windows lie over each other while their apps open
  the session's files. While a window is held or glides nothing goes out of sight, the spread shows
  every window, and the window with the keys is always in sight. Brought forward past the budget,
  such a window wakes as any other does. The eight most recent out of sight stay: that is the
  person's own setting (ADR 0134), which ADR 0246 kept. ADR 0246 already set aside lowering it for
  everyone.
* **The overlays: cut in part.** A hidden overlay never shown since the desk started sleeps
  (`frames/install.ts`): the launcher, Universal View and Views, 109.2 MB of footprint and 359.0 MB
  of RSS. It loads when it is shown, or when something waits on its answer, as ADR 0246's sleeping
  overlays do. Once shown, it stays while the desk is in sight. Three are kept from the start. The
  palette's app: Mod+K is the desk's most used key, and a first press that loaded its page first
  would take far longer than its budget. The permissions app: its question comes while the person
  waits on what they just did. Search endue's window: its key opens it over any app, where no desk
  is in sight to load it first. An overlay that shows takes the keys at once, its page loading again
  or not (`surfaces.ts`).

The cut is what the run tells apart: three overlays, 109.2 MB of footprint and 359.0 MB of RSS, and
a renderer of about 41 MB footprint and 130 MB RSS for each window counted by its title bar alone.
The three overlays mounted at every start, inside `profile start` (ADR 0454); asleep, they leave the
start sooner too. `idleMemory` is recorded again from the runs below.

### What was measured

The same run on the same machine, before and after, each a release bundle and a debug build off
screen with a frame trace, the apps' windows open, five minutes after start:

| Run | Release (MB RSS) | Debug (MB RSS) | Renderers | Second start, ready (ms) |
| --- | ---: | ---: | ---: | ---: |
| `main` | 4,191.9 | 4,268.4 | 27 | 1,019.1, 1,041.2, 1,023.3 |
| This change | 3,497.3 and 3,503.8 | 3,614.2 | 22 | 970.6 and 962.3 |

`idleMemory`'s baseline is now 3,500.6 MB, the median of the two release runs. The palette opened in
112.1 ms (p95, its baseline 119.9) and the focus switched in 51.1 ms (46.0, limit 57.5). The motion
gate passed twice, its loop with no page that stopped painting.

### Consequences

* Good, because an overlay nobody opened, and a window nobody sees the content of past the budget,
  stop holding a renderer.
* Good, because the run names each holder, so the next cut starts from the table.
* Bad, because the first launcher, Universal View or Views after start loads its page first, as
  after a desk out of sight (ADR 0246).
* Bad, because a window brought forward by its title bar, past the budget, shows its last frame
  greyed until its first paint, where it showed at once before.
* Bad, because the GPU process holds what it held: what every surface paints, but those of windows
  wholly covered.

## More Information

#932, part of #930; ADR 0070, ADR 0134, ADR 0142, ADR 0201, ADR 0208, ADR 0246, ADR 0454;
`e2e/perf/memory.perf.ts`, `e2e/perf/lib/holders.ts`, `docs/qa/TESTING.md` ("Performance: what each
process holds").
