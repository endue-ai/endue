---
status: accepted
date: 2026-12-16
decision-makers: Team endue
---

# Her threads find their target, and she hears while she works

Amends [ADR 0760](0760-her-work-runs-on-threads-outside-the-windows-it-uses.md) (threads of her
work), [ADR 0766](0766-handed-work-threads-end-on-the-agent.md) (where an agent's thread ends),
[ADR 0460](0460-the-talk-line-goes-to-an-agent-and-agents-float.md) (her link to an agent's window)
and [ADR 0612](0612-she-can-be-stopped-while-she-works-and-picked-up-again.md) (her ear while she
works). Issue #1539.

## Context and Problem Statement

A run on a Mac with Claude Code and Codex at work showed seven faults at once. She did not hear the
person while she worked: her shortcut did nothing while a spoken line thought, and her work ear
dropped every sentence that was not a cut-in. Threads were cut by windows, and at a zoom other than
100% they went to the wrong place, because window boxes were read unscaled. A message to an agent
went through the Local Agents app's command, so the thread ended on that app's window, she focused a
window first, and her old dashed link to the agent's window was drawn beside the thread. What an
agent answered could not be seen. Three tool errors came back (`notHere` for a window that was not
open, `invalid id` for an agent window given to `desk.views.open`, a Codex failure with no reason),
and her own tools were labelled "Desk". How does a thread reach its target every time, and how does
the person see and talk to the work as it runs?

## Decision Drivers

* A thread reaches its target on screen, at any zoom, without crossing a window (ADR 0760)
* A message to an agent goes to the agent, not to a window
* What an agent answered, or why it failed, is seen where the agent is
* The person can talk to her while she works, as they would to a colleague

## Considered Options

For each fault three ways were drawn and the person picked one set:

* Threads: route between windows (chosen), portals through windows, or faint over them
* Zoom: follow zoom and pan with an arrow at the screen's edge for a window off it (chosen), or
  dim while the view moves
* Agents: a thread straight to the agent's face (chosen), or also a branch to its window, or to its
  bar row
* Answers: a bubble beside the agent's face (chosen), rows on her card, or a board to compare
* Errors: the tools handle it and say the raw reason (chosen), more tools exposed, or fix buttons
* Listening: her ear stays open while she works (chosen), only the shortcut fixed, or a mic button
* Label: "Tool" (chosen), a word per language, or what the tool does

## Decision Outcome

* **Routes** (`thread-way.ts`): a thread keeps its bow when the bow clears every window; else it
  goes round them on the corners of the gaps between them (a visibility graph over grown corners,
  shortest first), with rounded turns; shut in, it takes the best bow. Her errand sparks fly the
  same routes.
* **Zoom**: a window's box is scaled by the desk's zoom unless it floats (`scaleOf`, ADR 0550), for
  threads, sparks, ticks and window pages (`window-docs.ts`). The canvas redraws on zoom and pan. A
  window off screen gets the thread to the edge and a chip "→ Terminal · off screen"; pressing it
  brings the window into view (`desk.windows.focus`).
* **Agents**: a thread to an agent ends on its floating face (raised while the thread lasts) or its
  bar row, never on its window (amends ADR 0766). While threads are on, she draws no dashed link to
  an agent's window (amends ADR 0460); with threads off, the link is as before. The core leaves the
  Local Agents app's `ask` and `work` out of her turn when the desk's own `desk.agents.ask` and
  `desk.agents.work` are offered, so she sends straight to the agent.
* **Answers**: an agent's last answer shows beside its face, "✓ answered · 18 s" or "✕ failed" with
  its first line, until the next one; a press opens that session. Answers carry a `gist`
  (`CommandSpec.gist`, cmd.answer `gist`, ADR 0760) and a failed ask says the raw reason.
* **Errors**: `desk.windows.focus` opens a window that is open nowhere (an agent's, an app's, a
  shell view's); `desk.views.open` given a window id focuses that window; `desk.agents.open` is one
  of her tools and answers with the window id.
* **Listening**: her shortcut works while a line thinks (that line goes on, its answer later, ADR
  0728). With Listening on, her work ear takes any near sentence that is no cut-in as a line to her
  (three words, or two that stood 400 ms): the work goes on, and her spoken turn takes the ear from
  where the sentence began. She shows "Listening · task 1 goes on". A line naming a task goes to that
  task (`task-control.ts`); any other is a new one. Her name inside a line she already hears starts
  no second one.
* **Label**: her own tools are called "Tool" in rows and sparks.

### Consequences

* Good, because a thread reaches its window or agent at any zoom and never crosses a window.
* Good, because a message to an agent goes to it with no window opened, and its answer is seen.
* Good, because the person can add work or ask how a task stands while she works.
* Bad, because a sentence said to someone else in the room while she works, with Listening on,
  becomes a line to her; a near voice and a few words are the only guard.
* Bad, because routing costs more per thread; it is worked out only when a bow is blocked.
* Neutral: the wake capture and the work ear both listen while she thinks with Listening on, as
  under ADR 0612; whether a Mac's recogniser runs both at once is checked by hand.

### Confirmation

`eris/thread-way.test.ts` (round windows), `eris/thread-edge.test.ts` (zoom, edge chip),
`surface/window-docs.test.ts`, `eris/threads-mount.test.ts`, `shell/agent-links.test.ts`,
`shell/agent-said.test.ts`, `arrange/focus-desktop.test.ts`, `apps/views/tests/engine.test.ts`,
`eris/errand.test.ts`, `eris/work-ear.test.ts`, `eris/talk.work.test.ts`, `eris/push.test.ts`, and
desk-core `eris_check` tests. By hand on a Mac: zoom out with a thread running, hand Codex a task
with its window closed, say a line while she works.

Amended by ADR 0853: a line of hers that sounds through the desk, said in the turn or not, is her
voice on the ear while she works, never an aside.
