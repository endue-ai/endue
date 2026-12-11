---
status: accepted
date: 2026-12-11
decision-makers: Team endue
---

# Ports stops a process after a review, through its owner first

Amends ADR 0448 (Ports ends nothing). Builds on ADR 0412 (process owners) and ADR 0078 (approvals).

## Context and Problem Statement

Ports says who holds a port, and the person still opens a terminal to end it with a pid read by eye.
An agent that starts a server meets the same wall. Ending a process is the one thing Ports does that
cannot be undone: a pid is used again, a tab's shell hides the server it started, a run belongs to an
agent, and the desk's own helpers look like any other process.

## Decision Drivers

* The person knows beforehand exactly what will get a signal, and afterwards which ports are free
* The wrong process is never signalled, and nothing is forced without a second yes
* What the desk started stops the way its owner stops it
* An agent's stop is the person's decision, never the agent's alone

## Considered Options

* `proc.kill` on any pid from the core (a new bridge method)
* The signal program run by Ports under a narrow `proc:spawn`, after a review in its window
* Owners only: stop runs, tabs and containers, and nothing else

## Decision Outcome

Chosen option: "the signal program after a review", because it needs no new bridge method and keeps
every check in one app the person can see.

* `proc:spawn` gains `/bin/kill` by full path. Its arguments are `-s`, `TERM` or `KILL`, and decimal
  pids of 2 or more, checked before anything runs; never a group, init or -1.
* The review lists every process that will get the signal (with everything it started, on the person's
  choice, as the table holds it then), each with its ports, owner and memory, and the ports then free.
  One filled button: Stop. Right before the signal the table is read again: a pid whose start time or
  command changed is not signalled, and a process that joined the tree after the review is reported.
* A run stops through `desk.agents.stop` (new, the runtime's own, not offered to agents), a tab through
  `endue.terminal.interrupt`, a container through `endue.docker-studio.stop`. Any other process gets
  `TERM`. After `endue.ports.grace` seconds (5, 1 to 60) a new sample decides: what still runs is
  offered Force stop (`KILL`), or, when its owner's way failed, Stop directly (`TERM`), each its own press.
* Refused in the model, with a sentence: the init process, the desk (the parent of the reader's own ps,
  or `endue-desk`) and what it runs that no run or tab holds, another user's process, a `system` one.
* `endue.ports.stop` (`pid`, `started`, `tree`) is `irreversible`: the core's card comes first, then the
  same review opens in Ports, and nothing is signalled before its Stop. A `started` that is not the
  process's is refused before any review. An agent's stop thus takes two answers; a person's one.
* Every stop, refused and cancelled ones too, is written to the app's log and kept (the newest 200) in
  its store, under "Stopped". Start again opens a desk terminal in the folder with the masked line
  typed, each hidden value a `<NAME>` placeholder, and never presses Enter.

### Consequences

* Good, because a stop says what it reaches before it reaches anything, in the window and to an agent.
* Good, because a reused pid or a changed program is never signalled.
* Bad, because an agent's stop asks the person twice: the card cannot show a provider's own review.
* Bad, because a tab's interrupt reaches its shell's foreground program, so a server the shell started
  in the background needs Stop directly.
* Bad, because what the desk runs for other apps (their `proc:spawn`) counts as the desk's own and is
  refused; the app that started it ends it.

## More Information

[Issue #850](https://github.com/endue-ai/endue/issues/850), part of
[#847](https://github.com/endue-ai/endue/issues/847); `apps/ports/README.md`.
