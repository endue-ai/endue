---
status: accepted
date: 2026-12-15
decision-makers: Team endue
---

# A handed task says its agent, the session it continues, and why

Builds on [ADR 0758](0758-each-task-of-hers-unfolds-to-how-it-goes.md) (each task of hers unfolds to
how it goes), [ADR 0761](0761-eris-hands-work-on-in-the-session-that-holds-it.md) (a task continues a
session) and [ADR 0762](0762-work-moves-between-agents-with-a-baton.md) (the baton). Epic #1491, issue
#1489.

## Context and Problem Statement

When Eris hands work to Claude Code or Codex, the person should be able to read the two programs as
one agent: which program took a piece, whether it went on with yesterday's session, why Eris chose it,
and what it was handed. The task panel listed a handed task as a name, a state and its words. How does
the panel say the rest, and how does Eris choose the agent?

## Decision Drivers

* The person reads who and why at a glance, and the rest on demand
* The session's time is when it was last active before this task, not after
* Eris's reason is hers, short, and kept with the task across a restart
* Opening the session is one press, on the agent's own screen

## Considered Options

* Kept on the task's row, drawn by the panel (chosen)
* Asked of the program each time the panel draws
* A line in her spoken receipt only

## Decision Outcome

Chosen option: "kept on the task's row", because the panel draws every second while work runs, the
session's last activity changes as soon as the run starts, and a reason said once is gone after a
restart.

* **Why.** `desk.eris.delegate` tasks take `why` (1 to 140 characters). Her tool's description gives the
  order she chooses in: the agent whose session holds the work (`desk.agents.find-session`), else the one
  better suited, else the one with more of its limit left (`desk.agents.limits`).
* **The session as it was.** Just before a task that continues a session starts, the desk reads that
  session's title and last activity from the program's files (`agents.transcript`, one turn) and keeps
  them on the row (`sessionTitle`, `sessionAt`); a session that cannot be read leaves them out and the
  task starts. Run again reads them anew.
* **Kept.** `BrainDelegationTask` gains `why`, `sessionTitle` and `sessionAt`.
* **The panel.** A handed task shows the program's mark before its name and, for a continued session,
  "continues yesterday 22:40's session" with the title on hover. It unfolds (folded at first) to why,
  the session's title, the baton it received and Open session; a task with none of these does not
  unfold.
* **Open session.** `desk.agents.open` takes `session`: the agent's screen opens on that session,
  drawn already or not (`selectLocalAgent`, `hearSessions`).

### Consequences

* Good, because the person sees the two programs' work as parts of one, and can steer by its reason.
* Good, because nothing is asked of the programs while the panel draws.
* Bad, because three more fields on a kept task; an older desk skips batches that hold them.
* Bad, because a title kept at the start does not follow a rename in the program.

### Confirmation

`shell/task-panel.test.ts` (a handed row's mark, session line and unfold), `shell/task-detail.test.ts`
(when a session was active), `eris/delegation-why.test.ts`, `eris/delegation-store.test.ts` (kept across
a restart), `system/local-agent-open.test.ts`; the bridge vectors `brain-delegations-list-result-why.json`
and `brain-delegations-save-why-too-long.json`. By hand on a Mac: have Eris continue yesterday's Claude
Code session, open the task panel, unfold the handed row and press Open session.
