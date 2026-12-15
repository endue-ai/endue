---
status: accepted
date: 2026-12-15
decision-makers: Team endue
---

# Her work runs on threads of light outside the windows it uses

Amends [ADR 0271](0271-a-window-eris-is-at-glows-and-her-errands-run-along-a-thread.md) and
[ADR 0275](0275-a-window-glows-only-while-eris-uses-it-and-her-errand-shows-each-step.md) (what an
errand draws, and where). Builds on [ADR 0408](0408-what-is-handed-over-is-seen-going.md) (handed
work is seen going), [ADR 0632](0632-eris-learns-her-timing-and-one-sharing-rule.md) (one sharing
rule), [ADR 0635](0635-eris-draws-her-marks-in-a-see-through-window-per-display.md) (marks over
other apps) and [ADR 0758](0758-each-task-of-hers-unfolds-to-how-it-goes.md) (each task unfolds).

## Context and Problem Statement

The person wants Eris's work to be worth watching: one picture of work flowing from her to every app
and agent she uses, and back. Of five looks drawn on the real desk (threads, orbits, flying values, a
rail of steps, a stage), they chose threads of her dots that run out to each window and agent, light
going out and values coming back. They set one rule with it: nothing is drawn over a window's
content. The person keeps reading and typing in any window while she works in it.

Her errands already run along a thread to a window, and the compositor lights the window's frame
(ADR 0271, ADR 0275). What the desk cannot know is where in a window her call read or wrote, or what
came back: a step names a command, its app and its title, nothing more (`specs/bridge`). So a thread
can only end on the window, and an answer can only fly back as the command's name. Drawing where
she reads by guessing from pixels, or from a command's arguments and result, would mean the desk
reading what it was never given. How does the desk learn where in a window her work lies, and what
it found, so it can show both without covering anything?

## Decision Drivers

* Nothing is drawn over a window's content; the window the person is using stays plain to read
* The app says where: the desk cannot see into an app's page, and must not guess
* What came back is one short line the provider chose, never the raw result
* One signal for every place that draws: the desk's page, the compositor's frame, the overlay over
  other apps, the task panel
* No new method and no new scope; apps that say nothing still get the thread and the frame
* Reduced motion and screen sharing hold as they do (ADR 0164, ADR 0632)

## Considered Options

* The provider says it in its answer: `cmd.answer` takes an optional `focus` (a surface of its
  manifest and up to eight regions of it, each read or written) and `gist` (one line, at most 40
  characters), and the brain turn's `tool-result` step carries both
* A new method `ui.focus` an app calls while it works, under a scope of its own
* The desk works it out: it snapshots the window and finds what changed, or reads the call's
  arguments and result itself

## Decision Outcome

Chosen option: the first, because an app answers each invocation it runs and that answer is the
moment it knows what it read or wrote; it needs no method, no scope and no pixels, and the desk shows
only what the provider chose to give.

* **The contract** (`specs/bridge/v0/cmd.schema.json`, `brain.schema.json`): `CmdFocus` is a
  `surface` (the manifest's surface id, `main` when absent) and `regions`, one to eight
  `CmdFocusRegion`s: `x`, `y`, `width`, `height` in the surface's CSS pixels from its top left
  corner, and `kind`, `read` or `write`. `CmdGist` is a string of one to 40 characters. Both are
  optional on `CmdAnswerParams`; a gist goes with a result only. `BrainTurnTool` carries the
  provider's `focus` on a `tool-result`, and its `gist` when `ok` is true; the core copies them from
  the answer it waited for.
* **Nothing over a window**: no wash, scan line, brackets or highlight is drawn over a window's
  content. A thread ends on the window's frame, at the point that faces Eris (ADR 0271), and goes
  round another window rather than across it.
* **The frame, from outside**: a thin rim three pixels outside the frame and one light running round
  it, slowly, drawn by the compositor where it draws the glow (ADR 0271), with a smaller halo.
* **Where she is in it**: a short tick in the margin just outside the frame, beside each region of
  the focus; regions already read stay as small dots while the task runs. A window too close to
  another for a margin shows no tick.
* **What she is doing there**: a small tag in the empty part of the window's title bar, such as
  "Eris · reading 2/4"; never over the title or the window's own buttons.
* **The window the person is using** (focused, or typed in recently, ADR 0632): a faint rim only, no
  running light, and the tag says she is working quietly.
* **What came back**: the gist rides the thread back to her over open desk only; while the screen
  is shared it is not drawn (ADR 0632). Her reading a message does not mark it read.
* **Colours**: the star's gold for her own work, blue for work handed to an agent (ADR 0408), grey
  for another task's thread, amber while a call waits for the person, red where one failed.
* **How many**: at most six threads at once; calls to the same app share one thread, and light runs
  along it once per call. A task's threads stay while it runs and draw back into her when it ends.
* **How much**: a setting, rich, calm or off. Reduced motion keeps the marks and moves nothing.
* **Outside the desk**: windows popped out of the desk and other apps' windows get their thread and
  frame from the overlay of ADR 0635. Where another app's window is read through `computer.*`, a
  later decision gives that read a focus in screen points.

### Consequences

* Good, because the person can keep reading and working in every window she uses
* Good, because one step feeds the desk's thread, the frame, the overlay and the task panel alike
* Good, because no method, scope or permission is added, and an app that fills neither field loses
  nothing: its window still gets the thread and the frame
* Bad, because ticks and values show only for apps that fill `focus` and `gist`; the built-in
  calendar, mail, sheets, docs and notes fill them first, other apps when they choose to
* Bad, because a provider decides what its gist says: the desk shows it on the person's screen and
  keeps it with the step, so an app that puts something private there shows it. The schema keeps it
  to one short line, and sharing hides it
* Neutral: the core copying `focus` and `gist` into the step, and the drawing (thread conductor,
  canvas threads, frame light, ticks, tags, the setting, the overlay's threads), land in later
  changes; this one fixes the contract and the rules they follow, and the core leaves both fields
  empty until then

### Confirmation

* Contract vectors: `cmd-answer-request-focus.json` and `brain-turn-tool-result-focus.json` are
  valid; a gist over 40 characters, a region of another kind and a focus with no region are not
  (`specs/bridge/v0/vectors`). `just codegen` leaves no drift.
* The changes that draw add a runtime end-to-end test that nothing of hers is drawn inside a
  window's rectangle, and keep `just perf-motion` green for the compositor's part.

## More Information

* The five looks and the one chosen, with the rules above drawn on the real desk, were reviewed as
  pictures and short clips before this decision.
