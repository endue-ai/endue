---
status: accepted
date: 2026-12-09
decision-makers: Team endue
---

Amends ADR 0134 (a window counts in sight by its content, not by its title bar) and ADR 0246 (a desk
in sight no longer keeps an overlay that was never shown).

# Pages nobody sees stop painting, and overlays start when first shown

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

* The GPU process: hide the pages nobody sees and keep their last picture; also let that picture go;
  or leave it
* The desk's own process: let the copy of a hidden surface go, or keep it
* The windows: count a window in sight by its content; lower `desk.surfaces.live`; or leave them
* The overlays: start each when it is first shown, all of them or those the person waits on aside;
  open Search endue's window at its first key press

## Decision Outcome

* **The GPU process: cut in part.** An app's surface was hidden while its window is wholly covered
  or off the screen. It is now hidden too while its window shows its title bar alone, once the
  compositor has a picture of it and after five seconds out of sight
  (`compositor_window/hosted_unseen.rs`). A hidden page makes no frames, and Chromium lets go of its
  tiles. The compositor keeps its last picture, so a surface that comes into sight is drawn at once
  and paints again in its next frame; one never painted has none, so it stays in sight. The five
  seconds are the start's: its windows lie over each other while their apps open the session's
  files, and hidden at once, `session restore` took 347 ms where it takes 222. While a window is
  held or glides, what was shown stays shown, and what comes into sight shows at once. The spread
  shows every window, and the window with the keys is always in sight. A window's own page stays
  shown, even wholly covered: one hidden and shown again may never paint again (ADR 0201,
  `web_host/popup_room.rs`). Hidden while covered, five were replaced in the 300 turns of the motion
  gate's loop, and none on `main`.
* **The desk's own process: explained, kept.** Its copies are what a window that comes into sight is
  drawn from at once, and what a sleeping window shows. Without them a window uncovered would be drawn
  empty until its page paints. Fewer pages paint now, but every surface still has its picture.
* **The windows: cut in part.** For the live budget, a window is in sight when part of its content is,
  not its title bar alone, by the same rule and time. Brought forward past the budget, such a window wakes as any other does.
  The eight most recent out of sight stay: that is the person's own setting (ADR 0134), which ADR
  0246 kept. ADR 0246 already set aside lowering it for everyone.
* **The overlays: cut in part.** A hidden overlay never shown since the desk started sleeps
  (`frames/install.ts`): the launcher, Universal View and Views, 109.2 MB of footprint and 359.0 MB
  of RSS. It loads when it is shown, or when something waits on its answer, as ADR 0246's sleeping
  overlays do. Once shown, it stays while the desk is in sight. Three are kept from the start. The
  palette's app: Mod+K is the desk's most used key, and a first press that loaded its page first
  would take far longer than its budget. The permissions app: its question comes while the person
  waits on what they just did. Search endue's window: its key opens it over any app, where no desk
  is in sight to load it first. An overlay that shows takes the keys at once, its page loading again
  or not (`surfaces.ts`).

The cut is what the run tells apart: three overlays, 109.2 MB of footprint and 359.0 MB of RSS, a
renderer of about 41 MB footprint and 130 MB RSS for each window counted by its title bar alone, and
the frames of the surfaces hidden. The three overlays mounted at every start, inside `profile start`
(ADR 0454); asleep, they may leave the start sooner too. The main session measures the run again on
the same machine and build kinds, and the PR shows both runs; `idleMemory` is recorded again from
them.

### What was measured

The same run on the same machine, with window pages still hidden while covered: a release bundle
held 3,482.0 MB RSS, from 4,191.9 MB, in 22 renderers, from 27; a debug build 3,598.8 MB, from
4,268.4 MB. Three overlays and two windows counted by their title bars left; the GPU process held
619.7 MB of footprint, from 644.6 (debug 600.3, from 646.2), so window pages kept shown give back at
most that much. A second start was ready in 1,083 ms (its limit 1,279 ms).

### Consequences

* Good, because what a person cannot see stops holding a renderer, or stops painting.
* Good, because the run names each holder, so the next cut starts from the table.
* Bad, because the first launcher, Universal View or Views after start loads its page first, as
  after a desk out of sight (ADR 0246).
* Bad, because a window brought forward by its title bar, past the budget, shows its last frame
  greyed until its first paint, where it showed at once before.
* Bad, because a surface shown again draws its tiles anew. A window uncovered shows its app's last
  picture until then, one or two frames.

## More Information

#932, part of #930; ADR 0070, ADR 0134, ADR 0142, ADR 0201, ADR 0208, ADR 0246, ADR 0454;
`e2e/perf/memory.perf.ts`, `e2e/perf/lib/holders.ts`, `docs/qa/TESTING.md` ("Performance: what each
process holds").
