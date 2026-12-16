---
status: accepted
date: 2026-12-16
decision-makers: Team endue
---

# A thread stays in sight, the talk line sends to agents, and windows glow in whose colour

Amends [ADR 0760](0760-her-work-runs-on-threads-outside-the-windows-it-uses.md) and [ADR
0770](0770-her-threads-find-their-target-and-she-hears-while-she-works.md) (where a thread runs and
ends), [ADR 0729](0729-the-talk-line-stays-a-capsule-open.md) (who the talk line can hand a line),
[ADR 0460](0460-the-talk-line-goes-to-an-agent-and-agents-float.md) (a line to an agent opened its
window) and [ADR 0271](0271-a-window-eris-is-at-glows-and-her-errands-run-along-a-thread.md) (the
colour a window she uses glows in). Issue #1555.

## Context and Problem Statement

A second run on a Mac showed three things. A thread to a window sometimes could not be seen at all.
The desk's page, where threads are drawn, lies under every window, so a thread is seen only where
no window is. On a crowded desk, with windows touching, no way between them was found and the
thread took its bow under them, so only its last piece showed; and its end was chosen on the side
of the frame facing Eris even when a window in front covered that side. In the talk line's list
(`@`), an endue agent could not be chosen ("Talk in its window"), and a line to Claude Code or Codex
opened the agent's window first. And the person asked that a window Eris or an agent uses glow
softly in that one's colour; it glowed for Eris only, in the star's lavender.

## Decision Drivers

* A thread is in sight from Eris to its end, or says where it goes under a window (ADR 0760)
* No effect is drawn over a window's content
* A line to an agent reaches the agent, with nothing opened that was not asked for
* What a window glows in says whose work it is, as the threads do (gold hers, blue the agents')

## Considered Options

For the hidden thread, three ways were drawn: go round the group of touching windows outside and
mark where it still goes under one (chosen), go straight under windows with marks only, or draw it
faintly over windows. For the talk line: send straight away and answer by the agent's face
(chosen), send and open its window, or put the line into the window's own input.

## Decision Outcome

* **End**: a thread ends on a part of its window's frame that shows: the side facing Eris when no
  window in front covers it, else the nearest open point of the frame (`openBorder`), else the
  facing side (`thread-dive.ts`). Window boxes are read back to front by `z`.
* **Route**: when the way between windows (ADR 0770) still crosses one, windows that touch are
  taken as one group (`clustersOf`), and the thread leaves its own group and enters its target's
  through a door just outside each, going round the groups between. Routes are kept by their
  ends, so a still desk works one out once.
* **Dives**: where a thread still goes under a window, a ring marks where it goes in and comes out
  (`divesOf`, drawn by `thread-draw.ts`).
* **Talk line**: an endue agent can be chosen as well as a local agent (`canTake`). A line to a
  local agent runs `desk.agents.ask` with its approval; to an endue agent it goes into the
  conversation its window opens on (its most recently active of its own), a new one when it has
  none, and its run is followed to its end (`talk-send.ts`). No window opens. The agent's face
  shows the answer, "? asks you" when it asks the person something, or why it failed; a press
  opens the session or the agent's window, and the bubble goes. An agent of the directory is still
  written to in its window.
* **Glow**: the windows an agent at work uses (`agentLooksAt`: the window its work shows in, and a
  program's Git and terminal windows on its folder) glow at 0.6 in their own account
  (`agentWindows`, `shell/agent-glow.ts`), so nothing that reads where Eris is takes them for hers.
  The page tells the compositor `by: "agent"` for those (`lit`); a window both use is hers. Hers
  glow in her gold (`eris` token), the agents' in their blue (`info` token), as the threads to them
  are (one blue for every agent, ADR 0766). The window the person uses and the strength of her
  work display cap both as before (ADR 0767).

### Consequences

* Good, because a thread is in sight on a crowded desk, and where it cannot be, it says so.
* Good, because the person talks to any agent on the bar from the talk line, without a window.
* Good, because a glowing frame says whose work it is, in the colours the threads use.
* Bad, because a line to an endue agent from the talk line lands in a conversation the person may
  not have open; the bubble's press opens it.
* Bad, because a thread round a group is longer than one straight under it.
* Neutral: the compositor change is a colour per lit window and no new motion; `just perf-motion`
  is run on a Mac as for any compositor change (ADR 0208).

### Confirmation

`eris/thread-dive.test.ts`, `eris/thread-canvas.test.ts`, `shell/talk-send.test.ts`,
`shell/agent-said.test.ts`, `shell/talk-address.test.ts`, `shell/Composer.test.ts`,
`shell/agent-glow.test.ts`, `eris/visiting.test.ts`, `desktop/desk` `compositor-desk.test.ts`,
desk-compositor `chrome/glow_tests.rs`, and the shell's `report.rs` and `report_lit_tests.rs`. By
hand on a Mac: a thread on a desk full of agent windows, `@Codex` and an endue agent on the talk
line, a window an agent uses glowing blue.
