---
status: accepted
date: 2026-12-15
decision-makers: Team endue
---

# Handed work's thread ends on the agent, and the baton passes through Eris

Amends [ADR 0760](0760-her-work-runs-on-threads-outside-the-windows-it-uses.md) (threads of her
work) for work she hands to an agent. Builds on [ADR 0460](0460-the-talk-line-goes-to-an-agent-and-agents-float.md)
(agents' profiles float on the desk), [ADR 0762](0762-work-moves-between-agents-with-a-baton.md)
(the baton) and [ADR 0764](0764-more-work-for-a-handed-task-in-words.md) (a follow-up, a
hand-over). Epic #1514, issues #1508 and #1510.

## Context and Problem Statement

Eris's threads of light (ADR 0760) and her work handed to Claude Code and Codex (epic #1491) were
built side by side. The desk drew a thread to an agent twice over: the canvas drew none, and her
moons drew their own thread from her body to the agent's profile or window, over any window in the
way, or left the agent's face beside her when it was on screen nowhere. The person should see one
picture: her work goes out to the agent that has it, and when the work moves on to the next agent,
it is seen moving. Where does a thread to an agent end, and how is a baton seen passing?

## Decision Drivers

* One thread per agent at work, drawn by the one canvas that keeps threads off windows (ADR 0760)
* It ends on the agent itself, on screen, never beside her
* Nothing the person floated, called up or dragged is moved or taken away
* The baton passes through her, as she is the one who passes it (ADR 0762)

## Considered Options

* The canvas draws threads to agents too, ending on the agent's window, profile or bar row (chosen)
* Keep her moons for agents and only route their thread round windows
* Leave agents to the moons, and draw only the baton

## Decision Outcome

Chosen option: "the canvas draws threads to agents", because it already bends threads round
windows, keeps them off window content, and lights, fades and colours them by the state of the work;
a second drawing of the same thread would have to learn all of that again.

* **Where it ends**, in this order: the agent's window on the desktop in front; else the ring of its
  floating profile that faces her (ADR 0460); else its row on the agent bar. `threads-mount.ts` says
  which (`on`: `float` or `bar`); the canvas finds it on screen each frame (`agentEndIn`).
* **A profile raised for the work**: while an agent has handed work queued, running or waiting for
  the person, its profile floats beside its bar row, as a call-up floats it (`raised`). It goes when
  the agent's last handed task ends. Once the person calls it up or drags it, it is theirs and stays.
* **Her moons yield**: an agent a canvas thread reaches on screen has no moon and no moon thread.
  Agents no thread of hers reaches keep their moons as before.
* **One thread per agent session** (issue #1512): work that goes on in the same session, a follow-up
  or a run again, lights the same thread again; what waits shows how it waits (issue #1511): its
  turn is faint grey, a baton or an approval waiting for the person is amber.
* **The baton** (issue #1510): when work moves from one agent to the next, the baton rides back on
  the first agent's thread into her and out on the next one's, as one chip; it stays amber at her
  while the person's yes is awaited (`desk.eris.baton-hold`).
* **Colours**: those of ADR 0760, blue for all handed work, kept unless the person decides on a
  colour per agent.

### Consequences

* Good, because each agent at work has one thread, off every window, ending on its face or window.
* Good, because an agent's work is on screen even while its window is closed.
* Bad, because a raised profile takes room on the desk while the work runs; it floats where a
  call-up would, beside the bar.
* Bad, because the moons' message running along their thread is no longer shown for these agents;
  the canvas thread's running light and the baton chip stand for it.
* Neutral: an agent with no window, profile or bar row on screen keeps its moon beside her, as
  before, until one of them shows.

### Confirmation

`eris/threads-mount.test.ts` (window, profile, bar row), `shell/agent-floats.test.ts` (raised and
gone, the person's stays), `eris/thread-canvas.test.ts` (the ends on screen, the ring),
`eris/moon-windows.test.ts` (no moon where the canvas draws). By hand on a Mac: hand Claude Code a
task with its window closed, watch the thread reach its profile, open its window, and see the thread
move to the window.
