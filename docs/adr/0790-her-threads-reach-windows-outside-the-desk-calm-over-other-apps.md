---
status: accepted
date: 2026-12-17
decision-makers: Team endue
---

# Her threads reach windows outside the desk, calm, over other apps

Extends [ADR 0760](0760-her-work-runs-on-threads-outside-the-windows-it-uses.md) (threads outside
the windows they use) and [ADR 0767](0767-her-work-shows-rich-calm-or-not-and-the-task-panel-points-at-it.md)
(rich, calm or off) past the desk's own window, with the see-through overlay of
[ADR 0635](0635-eris-draws-her-marks-in-a-see-through-window-per-display.md) and the one sharing
rule of [ADR 0632](0632-eris-learns-her-timing-and-one-sharing-rule.md).

## Context and Problem Statement

Her threads end on the windows of the desk she uses. Her work now also happens outside it: in a
desk window popped out into its own OS window (ADR 0294), in the Mac's Mail, Notes, Safari and
Reminders through her own commands (ADR 0765), and in any app the computer app acts in. Those calls
showed a row in her task panel but no thread, so the picture of her work stopped at the desk's edge.
Drawing over other apps is a bigger step than drawing on the desk: it must never cover what the
person reads in those apps, it must not run the GPU hot over the whole screen, and it must never show
while the screen is shared. How does a thread reach a window that is not the desk's?

## Decision Drivers

* The rule the person chose for her work: never over a window's content, only round it
* Calm outside the desk, whatever the strength: nothing moves over other apps
* One overlay for every mark over other apps, hidden by one sharing rule
* The desk's page knows her threads; only the shell can see the OS's windows
* The person can keep her work on the desk only

## Considered Options

* The page names the threads that leave; the shell finds their windows and draws the rest in the overlay
* The page draws everything, in a window grown over the whole screen
* No thread outside the desk: a badge on her row in the task panel

## Decision Outcome

Chosen option: "the page names them, the shell finds and draws", because the shell already owns the
see-through overlay and is the only part that can read where other apps' windows are.

* A call into another app has a row named after that app (`os-apps.ts`): her Mac commands name
  theirs, and a computer call names the app or the OS window its arguments name. Its thread carries
  `os` and `osWindow`; a thread to a window popped out of the desk has its window's frame.
* The page sends the shell `eris_threads`: the threads that leave, their colour and level (at most
  0.5, `OUTSIDE_MOST`), and where she is on the page. Only phases where she is at the window go
  (out, on, waiting, cut). Nothing goes while the strength is `off` or `desk.eris.threads.outside`
  (default on) is off.
* While any thread is out, the shell reads the OS's on-screen windows every 500 ms, finds each
  target (its own window by frame, an app's by OS window number, else its frontmost normal window of
  at least 80×60 by bundle id or name), and gives the overlay a strand: a still rim 3 points outside
  the frame, cut where windows in front cover it, and still dots from the rim toward her that skip
  every window, the desk's own included. It answers the page with where it found each window
  (`eris://threads`), so the page's own part of the thread runs straight toward it and the two meet
  on one line at the desk's edge. With the desk's window hidden the strand starts at her HUD, else
  it is the rim alone.
* The overlay checks the sharing rule each time it draws: while the screen is shared no strand shows.
  Where the shell cannot read the OS's windows, nothing is drawn outside the desk, as the dots could
  not keep off them.

### Consequences

* Good, because her work is drawn where it happens, without a pixel over another app's content.
* Good, because one overlay and one sharing rule cover the numbers, the hand and the threads.
* Bad, because reading the window list twice a second costs a little while a thread is out; nothing
  is read while none is.
* Bad, because an app found by name can pick the wrong window of that app; a call that names the OS
  window avoids it.
* Neutral, because the strand is still and dim: the desk's moving light stays on the desk.

### Confirmation

`packages/runtime/src/eris/os-apps.test.ts`, `outside-threads.test.ts`, `outside-way.test.ts`,
`turn-model.test.ts`, `turn.test.ts`, `threads.test.ts` (the rows, which threads leave, calm level,
the settings, what the page sends and keeps); `desktop/desk/src/shell-threads.test.ts` (the bridge);
`crates/desk-overlay/tests/strands.rs` (rim pieces, dots off every window, red gap, finding windows)
and `tests/draw.rs` (drawn on the GPU, nothing inside the window); `crates/desk-web` sender tests
(only the desk's runtime may send `eris_threads`). By hand on a Mac: ask her to draft a reply in Mail
and see the thread leave the desk to Mail's window, then start sharing the screen and see it go.

## Pros and Cons of the Options

### The page names them, the shell finds and draws

* Good, because each side does what only it can.
* Bad, because the thread is drawn by two painters that must agree on one line.

### The page draws everything in a window over the whole screen

* Good, because one painter draws the whole thread.
* Bad, because a page over every app takes clicks and GPU time from all of them, and still cannot see
  where their windows are.

### A badge on her row only

* Good, because nothing is drawn over other apps.
* Bad, because the picture of her work stops at the desk's edge, which is what P3 of #1493 set out to
  fix.
