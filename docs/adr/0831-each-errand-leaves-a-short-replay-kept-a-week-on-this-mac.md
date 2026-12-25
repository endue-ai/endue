---
status: accepted
date: 2026-12-19
decision-makers: Team endue
---

# Each errand leaves a short replay, kept a week on this Mac

Builds on [ADR 0123](0123-eris-uses-the-computer-under-computer-grants-and-approvals.md) (her acts
are runs with a screenshot after each), [ADR 0769](0769-her-tasks-read-as-a-time-line-and-what-needs-the-person-comes-first.md)
(her tasks as a time line) and [ADR 0830](0830-she-works-behind-the-persons-window-without-taking-their-hands.md)
(she works behind the person). Issue 1734.

## Context and Problem Statement

When Eris works on the computer, the person learns what she did from words: the task panel's steps
and a screenshot of the whole main display after each act, which the panel never shows. Work done
while they were away, or behind their window, cannot be watched, checked or shown to someone. How
does each errand leave something the person can watch in seconds and share, without filming the
screen all the time?

## Decision Drivers

* Watchable in seconds: the steps, not the minutes the work took
* Only the windows she acted in, never the whole screen or the person's own work
* What a step changed is pointed out; addresses and amounts can be hidden before sharing
* Kept on this Mac only, for a short time, and the person can turn it off and forget it
* No new OS permission: the Screen Recording grant computer use already has

## Considered Options

* A picture of the act's window before and after each act, played as a time line
* A screen recording of the whole errand at a few frames a second
* The steps in words only, as today

## Decision Outcome

Chosen option: "a picture before and after each act", because a step is what the person wants to
see, two pictures show what it changed, and they cost two window captures an act instead of a
recording that runs while nothing happens.

* **Recording.** Each act of an agent (its own, or an app's on its invocation) is recorded into the
  replay of the turn it served, or of its run when it acts on its own. Before the act, a picture of
  the window it reaches (under its point, else its app's front window, else the main display), at
  most 1280×800 pixels; after it, another. Each frame keeps where the act went (the element's frame,
  else a box round its point) and, as masks, the frames of the window's Accessibility text that
  holds an email address or an amount. No OCR.
* **Kept.** `replays/<id>/` beside the screenshots folder, in the desk's data folder: `replay.json` and its PNGs. A replay last
  written more than 7 days ago goes at the next new replay. The desk setting `computer.replays`
  (on unless false) records nothing while off.
* **Bridge.** `computer.replays.list`, `.get` and `.frame` read them under `computer:see` over every
  app (a narrower scope is refused: a replay pictures any app). `.export` writes an H.264 MP4 to the
  Movies folder, each frame on one canvas, the mark outlined and the masks filled unless `mask` is
  false; `.forget` removes one or all. Both are the person's: an agent's call is refused.
* **Video.** desk-sys `video` writes pictures held for their times with AVFoundation's
  AVAssetWriter; elsewhere it is `unsupported`. A frame before an act holds 0.8 s and one after it
  1.2 s, so a step plays two seconds.
* **Watching.** `endue.replay`, a built-in app in the community format, plays a replay at 1×, 2× or
  4× on the same time line, jumps to a step from its list, outlines each step's mark, covers the
  masks while "Hide addresses and amounts" is on, and saves the video. A task in the task panel
  that went to another app's window offers Replay, which opens it on the task's turn.

### Consequences

* Good, because what she did behind the person, or while they were away, is a few seconds to watch.
* Good, because a replay to share is one press, with addresses and amounts hidden.
* Bad, because two window captures and a read of the app's interface slow each act a little.
* Bad, because masks come from Accessibility text: text an app draws without exposing it is not
  hidden.
* Bad, because "do again from this step" is not part of it yet.
* Neutral, because a replay's id is the turn's id the core gives, which the task panel already holds.

### Confirmation

`crates/desk-core/tests/computer/replay.rs` records an errand, masks addresses and amounts, keeps a
week, forgets, refuses an agent, records nothing while off and saves an MP4 on macOS;
`crates/desk-sys/tests/video.rs` writes a real MP4 on macOS; `apps/replay/tests/player.test.ts` plays,
jumps, outlines, hides and saves; `packages/runtime/src/shell/task-replay.test.ts` the panel's Replay.
