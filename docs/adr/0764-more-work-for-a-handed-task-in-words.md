---
status: accepted
date: 2026-12-15
decision-makers: Team endue
---

# More work for a handed task, in words: a follow-up or a hand-over

Builds on [ADR 0761](0761-eris-hands-work-on-in-the-session-that-holds-it.md) (a task continues a
session), [ADR 0762](0762-work-moves-between-agents-with-a-baton.md) (the baton) and
[ADR 0763](0763-a-handed-task-says-its-agent-session-and-why.md) (the panel says agent, session and
why). Epic #1491, issue #1490.

## Context and Problem Statement

While Claude Code or Codex works on a task Eris handed over, the person says "Claude, fix the
settings wording too" or "move that to Codex". Eris could only stop a task and delegate a new one,
which starts a new session for the same agent, loses the place in the queue, and leaves the panel
with two unrelated rows. How does a line reach the same agent's same session, and how does the rest
of a task move to the other program?

## Decision Drivers

* The same agent goes on in the session that knows the work, never in a second writer beside it
* Moving work stops the first task and hands the rest on with what it did (the baton)
* The person reads in the panel which row follows which
* Nothing the person did not ask for runs: a stopped task stops what waits on it

## Considered Options

* Two tools of hers on the scheduler, follow-ups as tasks linked to the task they follow (chosen)
* Type into the agent's own session (its composer)
* Let her stop and delegate again, as before

## Decision Outcome

Chosen option: "two tools on the scheduler", because a follow-up is a task like any other (kept,
listed, stopped, run again), the scheduler already orders tasks by what they wait for, and the
agent's own composer stays the person's.

* **`desk.eris.add-to-task`** (`id`, `text`): a task not started takes the words into its task ("The
  person adds: …"). A running one gets a follow-up for the same agent with the same access, which
  waits for it and then continues the session its run worked in, with the words alone as its prompt
  (no baton, no replies: the session knows); if the task is stopped, the follow-up is stopped too. An
  ended one is continued by a new task in its session, under the one-writer rule; one without a
  session gets the earlier answer as before.
* **`desk.eris.hand-over`** (`id`, `to` claude or codex, `text`, `why`): it stops the task as
  `desk.eris.stop-task` does, and admits one for `to` that waits for it however it ends and takes the
  same task, the same access, a baton of what the first did (ADR 0762) and the person's words as a
  line of it. It continues `to`'s session for the same project when one is found
  (`desk.agents.find-session`, the folder of the first task's session, not one a run works in now);
  otherwise it starts a new session where a new task would. A task cannot go to the program that has
  it, and an endue AI agent's running task cannot be stopped from the desk.
* **Kept.** `BrainDelegationTask.follows` (`task`, `how` add or hand) links the rows.
* **The panel** lists what follows a task right under it, indented, saying "Follow-up" or "Baton from
  {name}", in the task that handed the first one out.
* `desk.eris.stop-task` moves with the new tools to `eris/delegation-control.ts`.

### Consequences

* Good, because the person steers running work in a sentence, and the two programs hand work to each
  other as one agent would.
* Good, because a follow-up never writes a session while its task's run still does.
* Bad, because a hand-over to a program with no session for the project starts in the Local agents
  work folder, not the first task's project; the baton names the folder.
* Bad, because a hand-over waits for the first task's program to stop before the next one starts.

### Confirmation

`eris/delegation-follow.test.ts`, `shell/task-panel.test.ts` (a follow-up and a hand-over under their
task), `eris/delegation-store.test.ts` (kept across a restart); the bridge vectors
`brain-delegations-list-result-follows.json` and `brain-delegations-save-follows-unknown-how.json`. By
hand on a Mac: while Claude Code fixes something, say "this too", then "move it to Codex", and read
both sessions.
