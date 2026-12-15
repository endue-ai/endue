---
status: accepted
date: 2026-12-16
decision-makers: Team endue
---

# Her work shows rich, calm or not at all, and the task panel and her threads point at each other

Amends [ADR 0760](0760-her-work-runs-on-threads-outside-the-windows-it-uses.md) (threads of her
work). Builds on [ADR 0271](0271-a-window-eris-is-at-glows-and-her-errands-run-along-a-thread.md) (the windows she uses glow),
[ADR 0728](0728-her-requests-are-tasks-she-keeps-hearing-while-they-run.md) (her tasks), [ADR 0758](0758-each-task-of-hers-unfolds-to-how-it-goes.md)
(the task panel in detail) and [ADR 0766](0766-handed-work-threads-end-on-the-agent.md) (threads to
agents). Epic #1493, issue #1534.

## Context and Problem Statement

Her threads, the glow on the frames she uses, the ticks in their margins and the chips with their
latest line make her work easy to follow and good to watch. For someone working beside her all day
the same picture can be too much, and some people want none of it. The threads also say a lot that
the task panel says in words, but the two did not know of each other: nothing on the desk said which
task a thread belongs to. How strongly should her work show, who decides, and how do the panel and
the threads point at each other?

## Decision Drivers

* The person decides how much moves on their screen, as they do for motion (`desk.theme.motion`)
* Turning the picture down never hides that someone is at work in a window
* A chip can carry a value the person may not want seen: it can be turned off on its own
* The panel and the threads name the same things: a task, a step's place, a handed task

## Considered Options

* Three strengths and a switch for chips, in Settings (chosen)
* One on/off switch
* Leave it to reduced motion

## Decision Outcome

Chosen option: "three strengths and a switch for chips", because reduced motion is about motion
across the whole desk, and one switch leaves no middle between everything and nothing.

* `desk.eris.threads.intensity`, Settings › Eris voice › Work display, default `rich`:
  * `rich`: as ADR 0760 draws it: threads grow out, a light runs along them, her errands' sparks fly,
    frames glow fully.
  * `calm`: threads stand still and at 60% of their clearness; nothing grows, runs or breathes; her
    errands go as with reduced motion (her label beside her, nothing flies); a frame glows at most
    half.
  * `off`: no thread, margin tick, chip or frame glow from her work. The tag in a window's title bar
    and her label beside her stay, so the person still sees who works where. The threads are still
    worked out, for the tag and the panel.
* `desk.eris.threads.chips`, default on: off, no line chip and no baton chip shows.
* Reduced motion keeps its meaning: with it on, nothing moves at any strength.
* **Panel to threads**: pointing at a task in the panel, or focusing it, lights its threads (clear,
  bolder dots) and dims the rest to 30%; a step lights the thread to its place, handed work the
  thread it runs on (`helpers`, ADR 0766). The desk keeps what is pointed at (`erisThreadLit`).
* **Threads to panel**: a click on a thread over the open desk, within 8 px, or on its chip opens the
  panel, unfolds the task and its group, brings the row into view and marks it on the hover surface
  for 1.6 s (`erisThreadPicked`). A drag that ends there, as a marquee does, opens nothing; with a
  modifier key held it is the pan's.

### Consequences

* Good, because the person sets how much of her work they see without losing who works where.
* Good, because a thread on the desk and a line in the panel now point at each other.
* Bad, because a chip over the open desk now takes the pointer; it is only ever over open desk.
* Neutral: the compositor's light running round a frame (ADR 0760, W-04b) runs only at `rich` once
  the shell drives it.

### Confirmation

`eris/threads-settings.test.ts`, `eris/thread-canvas.test.ts` (each strength, chips off, lit and
dimmed, a press), `eris/thread-draw.test.ts` (faint and lit dots), `eris/threads-mount.test.ts`
(nothing grows unless rich), `eris/visiting.test.ts` (the glow cap), `eris/errand-quiet.test.ts`
(nothing flies unless rich), `eris/thread-link.test.ts` (the match, the nearest way),
`shell/task-threads.test.ts` (pointing and opening), `settings-ui/eris-threads.test.ts`, and
`e2e/eris-threads.spec.ts`. By hand on a Mac: ask Eris for
something across two apps at each strength, point at the task in the panel, and press its thread.
